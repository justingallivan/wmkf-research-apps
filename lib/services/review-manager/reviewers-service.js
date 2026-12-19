/**
 * Review Manager — reviewers listing service
 * (Route→Service Consolidation Plan, Stage 2 wave; Reviewer Lifecycle
 * Stage 3C partial-file extraction).
 *
 * Owns `getReviewers`: the staff-shared reviewer GET DTO ({ success,
 * proposals, totalReviewers, liveQuestions } or the empty/PD-null early
 * shapes) and its projections. The route is a thin shell (auth BEFORE
 * method dispatch — preserved from the original route — input validation,
 * DAL context, HTTP mapping).
 *
 * `patchReviewers` / `ReviewerStatusMutationError` are compatibility
 * re-exports of `lib/services/reviewer-engagement/correct-status.js`
 * (Stage 3C) — the route's import path is unchanged, but the sequential
 * stop-on-first-failure correction contract and its outcome arrays
 * (savedIds/failedIds/notAttemptedIds) are documented there, not here.
 *
 * Contract (plan Decision 3):
 *   - getReviewers takes a plain argument object, never req/res;
 *   - getReviewers throws ServiceHttpError 400 when an all-request listing
 *     omits its required cycleCode; other read failures propagate untyped;
 *   - ASSUMES a trusted DAL context already exists — never establishes one.
 *
 * Read data is staff-shared. The route enforces the lead-PD/superuser boundary
 * before invoking either single or batch PATCH behavior (delegated to
 * `reviewer-engagement/correct-status.js`).
 */

import { createHash } from 'node:crypto';
import { resolveByEmail as resolvePD } from '../program-director-resolver.js';
import { cycleCodeToLabel } from '../../utils/cycle-code.js';
import * as suggestionAdapter from '../../dataverse/adapters/reviewer-suggestion.js';
import { getById as getRequestById, queryRequests } from '../../dataverse/adapters/grant-request.js';
import { linkedCycleBoardDate, linkedCycleBoardDateExpand, linkedCycleCode } from '../../dataverse/adapters/operations-grant-cycle.js';
import * as odata from '../../dataverse/core/odata.js';
import { queryReviewers } from '../../dataverse/adapters/potential-reviewer.js';
import { ratingsFromAnswers } from '../../external/review-answer-snapshot.js';
import { getActiveQuestionSet } from '../../external/review-question-fetcher.js';
// Answer-snapshot reader hoisted to a shared module (also used by the thank-you sweep).
import { fetchAnswersBySuggestion } from '../review-answers.js';
import { readReminderHistory } from '../reviewer-engagement/reminder-events-store.js';
import { chunk as chunked } from '../../utils/chunk.js';
import { TERMINAL_REVIEW_STATUS_VALUES } from '../../../shared/config/reviewerStatus.js';
import { ENDED_BY_BY_VALUE } from '../../../shared/config/reviewerOutcome.js';
import { ServiceHttpError } from '../service-http-error.js';
import {
  buildReviewSynthesisDigest,
  hashReviewSynthesisDigest,
} from '../review-synthesis-content.js';
import { evaluateReviewSynthesisReadiness } from '../review-synthesis-readiness.js';
import { compareReviewersByName } from '../../../shared/utils/review-writeup-paragraphs.js';
import { isCandidateOnlyRow } from '../../../shared/utils/reviewer-engagement-policy.js';
import { getReviewSynthesisJobState } from '../review-synthesis-job-service.js';
import { resolveEffectiveReviewDueDate } from '../../external/reviewer-due-date.js';
import { deriveReviewerTokenState } from '../../external/reviewer-token-state.js';
import { evaluateReviewDueReminderEligibility } from '../reviewer-reminder-eligibility.js';
import { classifyReviewFileProvenance } from '../../../shared/utils/review-file-provenance.js';
import { resolveWorkbenchProgramScope } from '../workbench/program-scope-service.js';
import { withSyntheticReviewerMarkerSelect, syntheticReviewerVisibilityDto } from '../test-requests/isolation.js';
import { loadApplicantAkasOrNone } from '../institution-names.js';

const REQUEST_FIELDS = [
  'akoya_requestid',
  'akoya_requestnum',
  'akoya_title',
  'wmkf_reviewduedate',
  'wmkf_respondoffsetdays',
  'wmkf_abstract',
  'wmkf_organizationname',
  '_akoya_applicantid_value',
  '_wmkf_projectleader_value',
  '_wmkf_grantprogram_value',
  '_wmkf_programareaserved_value',
  '_wmkf_programdirector_value',
  // Phase 4: stored AI synthesis of submitted reviews (fail-soft JSON parse below).
  'wmkf_reviewsynthesisjson',
];

// Legacy review_status optionset → string (mirror of REVIEW_STATUS_MAP).
// The UI keeps using the string codes; we translate on read.
const REVIEW_STATUS_BY_VALUE = {
  100000000: 'accepted',
  100000001: 'materials_sent',
  100000002: 'under_review',
  100000003: 'review_received',
  100000004: 'complete',
  [TERMINAL_REVIEW_STATUS_VALUES.withdrew]: 'withdrew',
  [TERMINAL_REVIEW_STATUS_VALUES.released]: 'released',
  [TERMINAL_REVIEW_STATUS_VALUES.did_not_submit]: 'did_not_submit',
};

// Canonical read map (numeric → string), derived from the adapter's write map so the
// two can't drift and `held`/`withdrawn_sufficient` are always covered (audit #7).
const RESPONSE_TYPE_BY_VALUE = suggestionAdapter.RESPONSE_TYPE_BY_VALUE;

// Whole days elapsed since `iso` (floor, never negative). Used for the
// "days outstanding" figure in the workbench Reviews tab outstanding section.
function daysSince(iso) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return null;
  const days = Math.floor((Date.now() - then) / (24 * 60 * 60 * 1000));
  return days < 0 ? 0 : days;
}

function isNoResponseHistoryEligible(row) {
  return RESPONSE_TYPE_BY_VALUE[row?.wmkf_responsetype] === 'no_response'
    && row?.wmkf_accepted !== true
    && !row?.wmkf_reviewreceivedat;
}

function hasMappedValue(map, value) {
  return value == null || Object.prototype.hasOwnProperty.call(map, value);
}

function projectRequest(r) {
  if (!r) return null;
  const cycleCode = linkedCycleCode(r);
  return {
    requestId: r.akoya_requestid,
    grantProgramId: r._wmkf_grantprogram_value || null,
    requestNumber: r.akoya_requestnum,
    title: r.akoya_title || null,
    abstract: r.wmkf_abstract || null,
    respondOffsetDays: r.wmkf_respondoffsetdays ?? null,
    reviewDeadline: r.wmkf_reviewduedate || null,
    cycleCode,
    cycleLabel: cycleCode ? cycleCodeToLabel(cycleCode) : null,
    cycleBoardDate: linkedCycleBoardDate(r),
    applicantId: r._akoya_applicantid_value || null,
    applicant: r._akoya_applicantid_value_formatted || null,
    projectLeader: r._wmkf_projectleader_value_formatted || null,
    grantProgram: r._wmkf_grantprogram_value_formatted || null,
    programArea: r._wmkf_programareaserved_value_formatted || null,
    organizationName: r.wmkf_organizationname || null,
    reviewSynthesisJson: r.wmkf_reviewsynthesisjson || null,
  };
}

/**
 * Fail-soft parse of the stored AI review synthesis (Phase 4). Never throws —
 * a malformed/legacy value degrades to null rather than 500ing the whole DTO.
 *
 * Shape-sanitized, not just JSON-parsed: the Executor's validationSchema bounds
 * what IT writes, but the column is hand-editable in Dynamics and intended for
 * Power Automate later, so this read is the trust boundary for the tab. Every
 * value the client renders as a React child is guaranteed a string here (a
 * non-string array item would otherwise crash the component tree). Tolerates
 * both the bare synthesis object and a {synthesis: {...}} envelope.
 */
function parseReviewSynthesis(raw) {
  if (!raw || typeof raw !== 'string' || raw.trim().length === 0) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const s = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? ((parsed.synthesis && typeof parsed.synthesis === 'object' && !Array.isArray(parsed.synthesis))
      ? parsed.synthesis
      : parsed)
    : null;
  if (!s) return null;
  const strArray = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  return {
    consensus: strArray(s.consensus),
    disagreements: strArray(s.disagreements),
    keyConcerns: strArray(s.keyConcerns),
    ratingSummaries: (Array.isArray(s.ratingSummaries) ? s.ratingSummaries : [])
      .filter((rs) => rs && typeof rs === 'object' && !Array.isArray(rs))
      .map((rs) => ({
        questionKey: typeof rs.questionKey === 'string' ? rs.questionKey : '',
        questionText: typeof rs.questionText === 'string' ? rs.questionText : '',
        summary: typeof rs.summary === 'string' ? rs.summary : '',
      })),
    overall: typeof s.overall === 'string' ? s.overall : '',
    // Slice 2 (Reviews Tab Phase II, docs/plans/REVIEWS_TAB_WRITEUP_PARAGRAPHS_PLAN_2026-09-14.md
    // §4.3): read-boundary pass-through only. Provenance (is this quote
    // actually in a submitted review's answer text?) is verified downstream
    // by `composeWriteupParagraphs`, not here — this function only guards
    // against a non-object/non-string shape reaching the client.
    writeupThemes: typeof s.writeupThemes === 'string' ? s.writeupThemes : '',
    writeupQuotations: (Array.isArray(s.writeupQuotations) ? s.writeupQuotations : [])
      .filter((q) => q && typeof q === 'object' && !Array.isArray(q) && typeof q.quote === 'string')
      .map((q) => ({
        questionKey: typeof q.questionKey === 'string' ? q.questionKey : '',
        quote: q.quote,
      })),
  };
}

/**
 * Build the reviewers-by-proposal DTO.
 *
 * @param {Object} args
 * @param {string|undefined} args.proposalId - request GUID (already validated by the shell)
 * @param {string|undefined} args.requestNumber
 * @param {string|undefined} args.cycleCode
 * @param {string|undefined} args.status - post-filter (single value or 'all')
 * @param {'my'|'all'|undefined} args.scope - listing scope; ignored for a specific proposal
 * @param {string|undefined} args.azureEmail - authenticated user's email for the PD default scope
 * @returns {Promise<Object>} the exact 200 body (incl. the empty and PD-null early shapes)
 */
export async function getReviewers({ proposalId, requestNumber, cycleCode, status, scope = 'my', azureEmail, programId, callerSystemId }) {
  let suggestions = [];
  let requestById = {};
  const lifecycleByRequest = {};
  const isSingleProposal = !!(proposalId || requestNumber);

  if (isSingleProposal) {
    const request = await fetchRequestByIdOrNumber({ requestId: proposalId, requestNumber });
    if (!request) {
      return { success: true, proposals: [], totalReviewers: 0 };
    }
    if (programId) {
      const programScope = await resolveWorkbenchProgramScope({ callerSystemId, programId });
      if (!request.grantProgramId
        || String(request.grantProgramId).trim().toLowerCase() !== programScope.programId) {
        return { success: true, proposals: [], totalReviewers: 0 };
      }
    }
    requestById = { [request.requestId]: request };
    const rows = await suggestionAdapter.findByRequest(request.requestId, {
      selectedOnly: true,
      requireComplete: true,
    });
    lifecycleByRequest[request.requestId] = rows;
    // The ordinary reviewer roster remains accepted/review-received only.
    // no_response rows are projected separately below for history, so they do
    // not affect status buckets, counts, selection, or synthesis DTOs.
    // Staff-ended Withdrew / Did not submit rows (unselected, unaccepted) are
    // listed too so Track shows them; they stay out of lifecycleByRequest, so
    // synthesis readiness is unchanged, and their terminal status keeps them
    // out of release, reminders and work-remaining.
    const ended = await suggestionAdapter.findEndedAfterAcceptanceByRequest(request.requestId);
    suggestions = [
      ...rows.filter((r) => r.wmkf_accepted === true || !!r.wmkf_reviewreceivedat),
      ...ended,
    ];
  } else {
    let result;
    if (scope === 'all') {
      if (!cycleCode) {
        throw new ServiceHttpError('cycleCode is required when scope=all', { httpStatus: 400 });
      }
      const programScope = await resolveWorkbenchProgramScope({ programId });
      result = await suggestionAdapter.findAcceptedByCycle(cycleCode, { programId: programScope.programId });
    } else {
      const pd = await resolvePD(azureEmail);
      if (!pd?.systemuserid) {
        return { success: true, proposals: [], totalReviewers: 0, programDirector: null };
      }
      const programScope = await resolveWorkbenchProgramScope({
        callerSystemId: pd.systemuserid,
        programId,
      });
      result = await suggestionAdapter.findAcceptedByPD(pd.systemuserid, {
        cycleCode,
        programId: programScope.programId,
      });
    }
    suggestions = result.suggestions;
    // Both listing scopes use the adapter's accepted-reviewer request shape.
    // Normalize it once so My and All cannot drift at the response boundary.
    for (const [id, r] of Object.entries(result.requestById)) {
      requestById[id] = {
        requestId: r.requestId,
        requestNumber: r.requestNumber,
        title: r.title,
        abstract: r.abstract,
        reviewDeadline: r.reviewDeadline,
        cycleCode: r.cycleCode,
        cycleLabel: r.cycleCode ? cycleCodeToLabel(r.cycleCode) : null,
        cycleBoardDate: r.cycleBoardDate ?? null,
        applicantId: r.applicantId ?? null,
        applicant: r.applicant,
        projectLeader: r.projectLeader,
        grantProgram: r.grantProgram,
        programArea: r.programArea,
        organizationName: r.organizationName,
      };
    }
  }

  if (suggestions.length === 0 && !isSingleProposal) {
    return { success: true, proposals: [], totalReviewers: 0 };
  }

  // Institutions by AKA (owner rule, 2026-12-19); formal names if accounts cannot be read.
  const akas = await loadApplicantAkasOrNone(
    Object.values(requestById).map((request) => ({ _akoya_applicantid_value: request.applicantId })),
    { label: 'review manager' },
  );
  const institutionOf = (request) => (request.applicantId && akas.get(String(request.applicantId).toLowerCase())) || request.applicant || null;

  // Lifecycle rows include invited-but-unaccepted participants that the
  // reviewer list excludes; their names are needed to say WHO blocks synthesis.
  const historySuggestions = isSingleProposal
    ? (lifecycleByRequest[Object.keys(requestById)[0]] || []).filter(isNoResponseHistoryEligible)
    : [];
  const personIds = [...new Set([
    ...suggestions.map((s) => s._wmkf_potentialreviewer_value),
    ...historySuggestions.map((s) => s._wmkf_potentialreviewer_value),
    ...Object.values(lifecycleByRequest).flat().map((s) => s._wmkf_potentialreviewer_value),
  ].filter(Boolean))];
  const personById = await fetchPotentialReviewers(personIds);

  // Group by request, build response
  const byRequest = {};
  if (isSingleProposal) {
    const request = Object.values(requestById)[0];
    byRequest[request.requestId] = {
      proposalId: request.requestId,
      proposalTitle: request.title || `Request ${request.requestNumber || ''}`.trim(),
      proposalAbstract: request.abstract,
      proposalAuthors: request.projectLeader || request.applicant,
      proposalInstitution: institutionOf(request),
      requestNumber: request.requestNumber,
      programArea: request.programArea,
      grantCycleCode: request.cycleCode,
      cycleLabel: request.cycleLabel,
      respondOffsetDays: request.respondOffsetDays,
      reviewDeadline: request.reviewDeadline || null,
      reviewSynthesis: parseReviewSynthesis(request.reviewSynthesisJson),
      reviewSynthesisState: null,
      reviewers: [],
      noResponseHistory: [],
    };
  }
  for (const s of [...suggestions, ...historySuggestions]) {
    const reqId = s._wmkf_request_value;
    const request = requestById[reqId];
    if (!request) continue;

    const responseType = RESPONSE_TYPE_BY_VALUE[s.wmkf_responsetype] || null;
    const mappedReviewStatus = REVIEW_STATUS_BY_VALUE[s.wmkf_reviewstatus] || null;
    // Preserve an explicit, non-PII validity signal instead of allowing an
    // unknown Dataverse option value to look like a pending/accepted row.
    // The UI can then fail closed without exposing the raw value.
    const lifecycleValid = hasMappedValue(RESPONSE_TYPE_BY_VALUE, s.wmkf_responsetype)
      && hasMappedValue(REVIEW_STATUS_BY_VALUE, s.wmkf_reviewstatus);
    const historyOnly = isNoResponseHistoryEligible(s);
    const reviewStatus = historyOnly ? null : (mappedReviewStatus || 'accepted');

    // Optional post-filter by status (single value, not 'all')
    if (!historyOnly && status && status !== 'all' && reviewStatus !== status) continue;

    if (!byRequest[reqId]) {
      byRequest[reqId] = {
        proposalId: request.requestId,
        proposalTitle: request.title || `Request ${request.requestNumber || ''}`.trim(),
        proposalAbstract: request.abstract,
        proposalAuthors: request.projectLeader || request.applicant,
        proposalInstitution: institutionOf(request),
        requestNumber: request.requestNumber,
        programArea: request.programArea,
        grantCycleCode: request.cycleCode,
        cycleLabel: request.cycleLabel,
        reviewDeadline: request.reviewDeadline || null,
        reviewSynthesis: parseReviewSynthesis(request.reviewSynthesisJson),
        reviewSynthesisState: null,
        reviewers: [],
        noResponseHistory: [],
      };
    }

    const person = personById[s._wmkf_potentialreviewer_value] || {};
    const researcher = personById[s._wmkf_potentialreviewer_value] || null;
    const effectiveReviewDeadline = resolveEffectiveReviewDueDate({
      overrideDate: s.wmkf_reviewduedateoverride,
      defaultDate: request.reviewDeadline,
    });
    const reviewDueReminderEligibility = evaluateReviewDueReminderEligibility({
      row: s,
      effectiveReviewDueDate: effectiveReviewDeadline,
    });

    const projectedReviewer = {
      suggestionId: s.wmkf_appreviewersuggestionid,
      potentialReviewerId: s._wmkf_potentialreviewer_value || null,
      name: person.wmkf_name || null,
      affiliation: researcher?.wmkf_primaryaffiliation || person.wmkf_organizationname || null,
      email: person.wmkf_emailaddress || null,
      // 6c-ii Stage A, plan item (a) read-side display: derived boolean only,
      // never the raw field; gated exactly like testRequestVisibilityDto, so
      // this key is absent entirely while the isolation switch is off.
      ...syntheticReviewerVisibilityDto(person),
      // Writeup paragraphs (Reviews Tab Phase II Slice 1): board-writeup
      // identity + expertise fields, read-time only — not added to
      // digestReviewers below, so stored syntheses stay current.
      lastName: person.wmkf_lastname || null,
      academicRank: person.wmkf_academicrank || null,
      mainInstitution: person.wmkf_maininstitution || null,
      areaOfExpertise: person.wmkf_areaofexpertise || null,
      keywords: person.wmkf_keywords || null,
      website: researcher?.wmkf_website || null,
      hIndex: researcher?.wmkf_hindex ?? null,
      totalCitations: researcher?.wmkf_totalcitations ?? null,
      notes: s.wmkf_notes || null,
      reviewStatus,
      responseType,
      lifecycleValid,
      // The linked cycle's calendar Board date (a trusted request projection),
      // the same date the stale-invite sweep closes on. Carried onto each row
      // so no_response attribution can distinguish a pre-meeting staff release
      // from a post-meeting automated sweep.
      meetingDate: request.cycleBoardDate,
      // Pre-response lifecycle stamps. Added for the Phase 1 activity-history
      // drawer (`shared/components/reviewers/reviewer-activity-history.js`);
      // all three are already in the entity registry's FIELD_SELECT, so this
      // widens the projection only, not the query.
      emailSentAt: s.wmkf_emailsentat || null,
      invited: s.wmkf_invited === true,
      canRemove: isCandidateOnlyRow(s),
      respondReminderSentAt: s.wmkf_respondremindersentat || null,
      responseReceivedAt: s.wmkf_responsereceivedat || null,
      // Terminal transition stamps. Same rationale: already selected, projected
      // here for the drawer.
      withdrawnSufficientAt: s.wmkf_withdrawnsufficientat || null,
      // Wave 35: who ended the engagement (string key, null when open or legacy)
      // and when that ending was recorded.
      endedBy: ENDED_BY_BY_VALUE[s.wmkf_endedby] || null,
      endedAt: s.wmkf_endedat || null,
      // Decline reason (key) and note, already selected. Activity history uses
      // them to tell a staff-recorded conflict of interest or Foundation
      // ending apart from a reviewer withdrawal.
      declineReason: suggestionAdapter.DECLINE_REASON_BY_VALUE[s.wmkf_declinereasonpicklist] || null,
      declineReasonText: s.wmkf_declinereason || null,
      completedAt: s.wmkf_completedat || null,
      honorariumEligibility: s.wmkf_honorariumeligibility == null
        ? null
        : (suggestionAdapter.HONORARIUM_ELIGIBILITY_BY_VALUE[s.wmkf_honorariumeligibility] || 'unknown'),
      honorariumOptOut: s.wmkf_honorariumoptout === true,
      honorariumRequestId: s._wmkf_honorariumrequest_value || null,
      materialsSentAt: s.wmkf_materialssentat || null,
      // Outstanding tracking (workbench Reviews tab Phase 1): whole days since
      // materials went out, for an accepted-but-not-submitted reviewer. null
      // when materials haven't been sent yet — "days outstanding" isn't
      // meaningful before that.
      daysSinceMaterialsSent: s.wmkf_materialssentat ? daysSince(s.wmkf_materialssentat) : null,
      reminderSentAt: s.wmkf_remindersentat || null,
      reminderCount: s.wmkf_remindercount ?? 0,
      reviewDueDateOverride: s.wmkf_reviewduedateoverride || null,
      reviewDueDateExtensionGrantedAt: s.wmkf_reviewduedateextensiongrantedat || null,
      effectiveReviewDeadline,
      reviewDueReminderEligibility: reviewDueReminderEligibility.eligible
        ? 'eligible'
        : reviewDueReminderEligibility.reason,
      reviewReceivedAt: s.wmkf_reviewreceivedat || null,
      // Submission status among accepted reviewers (workbench Reviews tab
      // Phase 1). Same signal ReviewsTab already uses client-side
      // (reviewReceivedAt truthy), surfaced explicitly for the outstanding
      // section's filter.
      submitted: !!s.wmkf_reviewreceivedat,
      reviewFilename: s.wmkf_reviewfilename || null,
      thankyouSentAt: s.wmkf_thankyousentat || null,
      // External magic-link token state is pure liveness only. Reminder
      // deadline coverage is projected separately above so a live token still
      // exposes compromise-response actions such as Revoke.
      tokenIssuedAt: s.wmkf_externaltokenissued || null,
      tokenExpiresAt: s.wmkf_externaltokenexpires || null,
      // Preserve the source boolean's tri-state so history attribution can
      // distinguish revoked (staff), explicitly live (automated), and absent
      // evidence (neutral) without treating a missing value as false.
      tokenRevoked: s.wmkf_externaltokenrevoked == null
        ? null
        : s.wmkf_externaltokenrevoked === true,
      tokenState: deriveReviewerTokenState(s),
      proposalFirstAccessedAt: s.wmkf_proposalfirstaccessed || null,
      reviewSharePointFolder: s.wmkf_reviewsharepointfolder || null,
      reviewFileProvenance: classifyReviewFileProvenance(s.wmkf_reviewsharepointfolder),
      reviewUploadedByStaff: s.wmkf_reviewuploadedbystaff === true,
      // Structured review form values. Ratings are sourced from the answer
      // snapshot below (the snapshot is the system of record); only
      // affiliation remains a parent column (identity field, never snapshotted).
      reviewerAffiliation: s.wmkf_revieweraffiliation || null,
      reviewerRiskLevel: null,
      reviewerOverallAssessment: null,
      answers: [],
    };
    (historyOnly ? byRequest[reqId].noResponseHistory : byRequest[reqId].reviewers).push(projectedReviewer);
  }

  // Phase 4: attach the narrative answer snapshot. Child rows are QUERIED only
  // for submitted reviewers (only they have rows), but EVERY reviewer in the
  // DTO gets an `answers` array (empty for non-submitted) so the shape is
  // uniform for the client. One keyed child read for the whole page.
  const submittedIds = [];
  for (const p of Object.values(byRequest)) {
    for (const r of p.reviewers) {
      if (r.reviewReceivedAt) submittedIds.push(r.suggestionId);
    }
  }
  const answersBySuggestion = await fetchAnswersBySuggestion([...new Set(submittedIds)]);
  for (const p of Object.values(byRequest)) {
    for (const r of p.reviewers) {
      r.answers = answersBySuggestion[r.suggestionId] || [];
      // Derive the two ratings from the snapshot (system of record)
      // rather than the parent columns. A rating with no snapshot row → null,
      // identical to the old parent-column read for an unrated review.
      const ratings = ratingsFromAnswers(r.answers);
      r.reviewerRiskLevel = ratings.riskLevel;
      r.reviewerOverallAssessment = ratings.overallAssessment;
    }
  }

  // Per-reminder history for the Activity history drawer (one bounded read for
  // the page; docs/plans/PER_REMINDER_HISTORY_PLAN_2026-11-03.md §4). Only
  // invited rows can have history. `reminderHistory` is null when the read
  // failed (the drawer then uses the Dataverse stamps alone), [] when none.
  const invitedIds = [];
  for (const p of Object.values(byRequest)) {
    for (const r of p.reviewers) {
      if (r.invited || r.emailSentAt) invitedIds.push(r.suggestionId);
    }
  }
  const reminderHistoryById = await readReminderHistory(invitedIds);
  for (const p of Object.values(byRequest)) {
    for (const r of p.reviewers) {
      r.reminderHistory = reminderHistoryById
        ? (reminderHistoryById.get(String(r.suggestionId || '').toLowerCase()) || [])
        : null;
    }
  }

  const proposalList = await Promise.all(Object.values(byRequest).map(async (p) => {
    const statusCounts = {};
    for (const r of p.reviewers) {
      statusCounts[r.reviewStatus] = (statusCounts[r.reviewStatus] || 0) + 1;
    }
    if (lifecycleByRequest[p.proposalId]) {
      const digestReviewers = p.reviewers
        .filter((reviewer) => reviewer.reviewReceivedAt)
        .map((reviewer) => ({
          name: reviewer.name,
          affiliation: reviewer.reviewerAffiliation || null,
          answers: reviewer.answers,
        }));
      const digest = buildReviewSynthesisDigest(digestReviewers);
      const contentHash = hashReviewSynthesisDigest(digest);
      const submittedEvidence = p.reviewers
        .filter(reviewer => reviewer.reviewReceivedAt)
        .map(reviewer => [
          reviewer.suggestionId, reviewer.reviewReceivedAt, reviewer.name,
          reviewer.reviewerAffiliation, reviewer.academicRank, reviewer.reviewerOverallAssessment,
          buildReviewSynthesisDigest([reviewer]),
        ])
        .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
      p.staffReviewEvidenceHash = createHash('sha256')
        .update(JSON.stringify(submittedEvidence)).digest('hex');
      const readiness = evaluateReviewSynthesisReadiness(
        lifecycleByRequest[p.proposalId],
        { contentHash },
      );
      let jobState;
      try {
        jobState = await getReviewSynthesisJobState(p.proposalId, readiness.inputHash);
      } catch (error) {
        console.error('[review-manager reviewers] synthesis job state unavailable:', error);
        jobState = {
          current: false,
          status: 'unavailable',
          mode: null,
          runId: null,
          attempts: 0,
          lastError: 'Synthesis status is temporarily unavailable.',
          createdAt: null,
          updatedAt: null,
          startedAt: null,
          completedAt: null,
          currentRunId: null,
          currentCompletedAt: null,
        };
      }
      const lifecycleById = new Map(
        lifecycleByRequest[p.proposalId].map((row) => [row.wmkf_appreviewersuggestionid, row]),
      );
      p.reviewSynthesisState = {
        ready: readiness.ready,
        canRunManually: readiness.canRunManually,
        participantCount: readiness.participantCount,
        submittedCount: readiness.submittedCount,
        resolvedCount: readiness.resolvedCount,
        blockingCount: readiness.blockingCount,
        // Who is blocking and why, so the Reviews tab can name the open
        // invitation instead of reporting a bare count. Names only — no
        // email, token, or answer content.
        blockers: readiness.blockers.map((blocker) => {
          const row = lifecycleById.get(blocker.suggestionId) || {};
          const person = personById[row._wmkf_potentialreviewer_value] || {};
          return {
            suggestionId: blocker.suggestionId,
            reason: blocker.reason,
            name: person.wmkf_name || null,
            ...syntheticReviewerVisibilityDto(person),
            accepted: row.wmkf_accepted === true,
            emailSentAt: row.wmkf_emailsentat || null,
          };
        }),
        current: !!p.reviewSynthesis && jobState.current,
        status: jobState.status,
        mode: jobState.mode,
        runId: jobState.runId,
        attempts: jobState.attempts,
        lastError: jobState.lastError,
        createdAt: jobState.createdAt,
        updatedAt: jobState.updatedAt,
        startedAt: jobState.startedAt,
        completedAt: jobState.completedAt,
        currentRunId: jobState.currentRunId,
        currentCompletedAt: jobState.currentCompletedAt,
      };
    }
    return { ...p, statusSummary: statusCounts };
  }));

  return {
    success: true,
    proposals: proposalList,
    totalReviewers: proposalList.reduce((n, p) => n + p.reviewers.length, 0),
    liveQuestions: await fetchLiveQuestions(),
  };
}

/**
 * Slice 4 (Reviews Tab Phase II,
 * docs/plans/REVIEWS_TAB_WRITEUP_PARAGRAPHS_PLAN_2026-09-14.md §4.5):
 * request-scoped reviewer roster + blocker list for the Pre-Site Visit
 * `[[STAFF:RefereeSection]]` fill. Unlike `getReviewers`, this takes no
 * caller `scope`/`azureEmail` — the Pre-Site Visit route already establishes
 * DAL context and access control (`requireAppAccess('reviewers')` inside
 * `withDalContext`, `pages/api/workbench/pre-site-visit.js:70,75`) before
 * `loadPreSiteVisitInputs` calls this. ASSUMES a trusted DAL context already
 * exists — never establishes one (same contract as `getReviewers`, module
 * header).
 *
 * Reuses the SAME query functions `getReviewers` uses for a single proposal
 * — `suggestionAdapter.findByRequest` (`selectedOnly`+`requireComplete`),
 * `fetchPotentialReviewers` (the shared person select, including the five
 * Slice 1 writeup fields), `fetchAnswersBySuggestion` +
 * `ratingsFromAnswers`, and `evaluateReviewSynthesisReadiness` — so this and
 * `getReviewers` cannot silently diverge on who counts as a submitted
 * reviewer or an outstanding blocker. The per-reviewer projection here is a
 * NARROWER, writeup-only subset (no engagement/token/honorarium tracking
 * fields — the referee-section composer doesn't consume them) rather than
 * the full `getReviewers` DTO, kept as a separate literal so this addition
 * cannot change `getReviewers`'s own projection or behavior.
 *
 * @param {{requestId: string}} args
 * @returns {Promise<{reviewers: Array<Object>, blockers: Array<{suggestionId:string, reason:string, name:(string|null), accepted:boolean}>}>}
 */
export async function getWriteupRoster({ requestId }) {
  if (!requestId) return { reviewers: [], blockers: [] };

  const lifecycleRows = await suggestionAdapter.findByRequest(requestId, {
    selectedOnly: true,
    requireComplete: true,
  });
  // Same accepted-or-submitted roster filter `getReviewers` applies for a
  // single proposal (:219) — no_response history rows are excluded, same as
  // there.
  const suggestions = lifecycleRows.filter((r) => r.wmkf_accepted === true || !!r.wmkf_reviewreceivedat);

  const personIds = [...new Set(
    lifecycleRows.map((r) => r._wmkf_potentialreviewer_value).filter(Boolean),
  )];
  const personById = await fetchPotentialReviewers(personIds);

  const reviewers = suggestions.map((s) => {
    const person = personById[s._wmkf_potentialreviewer_value] || {};
    return {
      suggestionId: s.wmkf_appreviewersuggestionid,
      name: person.wmkf_name || null,
      email: person.wmkf_emailaddress || null,
      ...syntheticReviewerVisibilityDto(person),
      reviewerAffiliation: s.wmkf_revieweraffiliation || null,
      affiliation: person.wmkf_primaryaffiliation || person.wmkf_organizationname || null,
      lastName: person.wmkf_lastname || null,
      academicRank: person.wmkf_academicrank || null,
      mainInstitution: person.wmkf_maininstitution || null,
      areaOfExpertise: person.wmkf_areaofexpertise || null,
      keywords: person.wmkf_keywords || null,
      reviewReceivedAt: s.wmkf_reviewreceivedat || null,
      // Retained-file pointers (Codex adversarial review round 2, Step C):
      // `s` already carries these — `wmkf_reviewsharepointfolder`/
      // `wmkf_reviewfilename` are part of the SAME shared entity-registry
      // SELECT (`lib/dataverse/core/entity-registry.js` wmkf_appreviewersuggestions)
      // that `suggestionAdapter.findByRequest` always applies, so no new
      // $select is needed — this was a missing projection, not a missing
      // fetch. `loadPreRpBriefInputs` passes this roster's `reviews` straight
      // into `assembleReviewBundle`, which requires both fields on every
      // received review (fail-closed, no silent skip); without them every
      // Pre-RP Brief share would 409 `review_bundle_incomplete`.
      reviewSharePointFolder: s.wmkf_reviewsharepointfolder || null,
      reviewFilename: s.wmkf_reviewfilename || null,
      reviewerOverallAssessment: null,
      answers: [],
    };
  });

  // Answer snapshot only for submitted rows — same as `getReviewers` (:441-462).
  const submittedIds = reviewers.filter((r) => r.reviewReceivedAt).map((r) => r.suggestionId);
  const answersBySuggestion = await fetchAnswersBySuggestion([...new Set(submittedIds)]);
  for (const r of reviewers) {
    if (!r.reviewReceivedAt) continue;
    r.answers = answersBySuggestion[r.suggestionId] || [];
    r.reviewerOverallAssessment = ratingsFromAnswers(r.answers).overallAssessment;
  }

  // No `contentHash` needed here (unlike `getReviewers`'s job-currentness
  // fingerprint) — only `.blockers` is consumed.
  const readiness = evaluateReviewSynthesisReadiness(lifecycleRows);
  const lifecycleById = new Map(lifecycleRows.map((row) => [row.wmkf_appreviewersuggestionid, row]));
  const blockers = readiness.blockers.map((blocker) => {
    const row = lifecycleById.get(blocker.suggestionId) || {};
    const person = personById[row._wmkf_potentialreviewer_value] || {};
    return {
      suggestionId: blocker.suggestionId,
      reason: blocker.reason,
      name: person.wmkf_name || null,
      ...syntheticReviewerVisibilityDto(person),
      accepted: row.wmkf_accepted === true,
    };
  });

  // Sort canonically (Codex adversarial review, wrap-up 2026-09-14): the tab
  // and the export roster both name-sort via `compareReviewersByName` before
  // composing, and the composer keeps CALLER order for equal ratings (see
  // that composer's doc comment) — so an unsorted adapter-fetch-order roster
  // here could tie-break differently from the tab for the SAME reviewers
  // (W6/plan §4.2 parity). Sorting here, once, keeps every downstream
  // composer call (composeRefereeSection, etc.) order-identical to the tab
  // without each one having to re-sort defensively.
  reviewers.sort(compareReviewersByName);

  return { reviewers, blockers };
}

/**
 * Compatibility re-export. The implementation moved to
 * `lib/services/reviewer-engagement/correct-status.js` (Stage 3C). This
 * module re-exports the same objects — `instanceof` and reference identity
 * (`toBe`) hold across both import paths.
 */
export { ReviewerStatusMutationError, patchReviewers } from '../reviewer-engagement/correct-status.js';

async function fetchRequestByIdOrNumber({ requestId, requestNumber }) {
  if (requestId) {
    // Built outside the catch so a restriction refusal is not reported as a missing request.
    const expand = linkedCycleBoardDateExpand();
    try {
      const r = await getRequestById(requestId, { select: REQUEST_FIELDS, expand });
      return projectRequest(r);
    } catch (e) {
      return null;
    }
  }
  if (requestNumber) {
    const { records } = await queryRequests({
      select: odata.select(REQUEST_FIELDS),
      expand: linkedCycleBoardDateExpand(),
      filter: odata.eq('akoya_requestnum', requestNumber),
      top: 1,
    });
    return records[0] ? projectRequest(records[0]) : null;
  }
  return null;
}

// S213 appresearcher collapse: bibliometrics live on the person, not the
// wmkf_appresearcher sidecar. Query the person rows (keyed by id) so downstream
// `researcher?.X` reads resolve against the same person record.
//
// Stage 2 read coalescing: this select is the union of the former
// fetchPotentialReviewers projection (wmkf_potentialreviewersid, wmkf_name,
// wmkf_emailaddress, wmkf_organizationname) and the former
// fetchResearchersByPerson projection (wmkf_potentialreviewersid,
// wmkf_primaryaffiliation, wmkf_website, wmkf_hindex, wmkf_totalcitations) —
// same entity, same 25-id OR-chain filter, disjoint fields — merged into one
// chunked read. Every field consumed downstream (getReviewers' person/researcher
// lookups) must remain in this select. A third clause (Reviews Tab Phase II
// Slice 1, docs/plans/REVIEWS_TAB_WRITEUP_PARAGRAPHS_PLAN_2026-09-14.md §4.2)
// adds the board-writeup identity + expertise fields the writeup paragraph
// composer needs: wmkf_lastname, wmkf_academicrank, wmkf_maininstitution,
// wmkf_areaofexpertise, wmkf_keywords.
async function fetchPotentialReviewers(ids) {
  if (!ids?.length) return {};
  const out = {};
  const CHUNK = 25;
  for (const chunk of chunked(ids, CHUNK)) {
    const orChain = chunk.map((id) => `wmkf_potentialreviewersid eq ${id}`).join(' or ');
    const { records } = await queryReviewers({
      select: withSyntheticReviewerMarkerSelect(
        'wmkf_potentialreviewersid,wmkf_name,wmkf_emailaddress,wmkf_organizationname,wmkf_primaryaffiliation,wmkf_website,wmkf_hindex,wmkf_totalcitations,wmkf_lastname,wmkf_academicrank,wmkf_maininstitution,wmkf_areaofexpertise,wmkf_keywords',
      ),
      filter: orChain,
      top: 500,
    });
    for (const p of records) out[p.wmkf_potentialreviewersid] = p;
  }
  return out;
}

/**
 * Fetch the live admin-panel question set for the workbench Reviews-tab
 * comparison matrix (Phase 2, plan §"Comparison matrix"). Projects the
 * fetcher's normalized fields into the minimal shape the matrix derivation
 * (`shared/utils/review-matrix.js`) needs: `{key, order, text, type}`.
 *
 * Fail-soft by design: `getActiveQuestionSet()` fails CLOSED (throws) on any
 * Dataverse/shape problem, which is correct for the reviewer-facing form but
 * wrong here — a workbench read of past submissions must not 500 just because
 * the LIVE question set is momentarily unavailable. On throw, log and return
 * null; the matrix derivation module treats null as "unknown live set" and
 * falls back to snapshot-order-only with nothing marked retired.
 *
 * @returns {Promise<Array<{key:string, order:number, text:string, type:string}>|null>}
 */
async function fetchLiveQuestions() {
  try {
    const questions = await getActiveQuestionSet();
    return questions.map((q) => ({ key: q.key, order: q.order, text: q.label, type: q.type }));
  } catch (error) {
    console.error('Review Manager GET: live question set fetch failed, falling back to snapshot-order-only:', error);
    return null;
  }
}
