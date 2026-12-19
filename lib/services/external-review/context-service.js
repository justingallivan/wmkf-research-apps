/**
 * External Reviewer Portal — landing-page context service
 * (Route→Service Consolidation Plan, Stage 5, fail-closed batch).
 *
 * Holds the post-verification business logic for
 * GET /api/external/review/[token]/context; the route is a thin shell that
 * keeps the ENTIRE token boundary byte-untouched (rate limit → verify →
 * outcome recording → failure envelopes) and calls this with the verified
 * { suggestion, request, reviewer }.
 *
 * Contract (plan Decision 3):
 *   - plain argument object, never req/res;
 *   - returns the exact 200 body ({ ok:true, ... });
 *   - throws ServiceHttpError with the explicit { ok:false, reason } body for
 *     the fail-closed policy path (500 policy_misconfigured); everything else
 *     propagates raw to the shell's { ok:false, reason:'server_error' } 500;
 *   - DAL contexts: the historical route established five narrow,
 *     branch-specific withDalContext scopes (first-access stamp, etag
 *     re-read, file listing, co-PI fetch, contact prefill) with the
 *     lib/external fetchers self-managing their own. Those scopes move here
 *     VERBATIM (labels kept, boundaries identical) — a DECLARED deviation
 *     from "services never establish a context", preserved because widening
 *     one context over the whole assembly would change the historical
 *     branch-specific trust boundaries (P1m caveat). Later scoped reads
 *     (rating snapshot and post-accept Program Director contact) follow the
 *     same narrow-sibling doctrine rather than widening that trust boundary.
 */

import { withDalContext } from '../../dataverse/core/context';
import { listReviewerMaterials } from '../../external/reviewer-materials';
import { getActivePolicies } from '../../external/policy-fetcher';
import { normalizeCountryToIso2 } from '../../../shared/config/countries';
import { fetchCoPIs } from '../proposal-participants';
import { computeEngagementState } from '../../external/review-engagement-state';
import { getActiveQuestionSet, questionSetVersion } from '../../external/review-question-fetcher';
import { readRatingsBySuggestion } from '../../external/review-answer-snapshot';
import { getForEtagRefresh, stampProposalFirstAccessed } from '../../dataverse/adapters/reviewer-suggestion';
import { getByIdWithSelect as getContactByIdWithSelect } from '../../dataverse/adapters/contact';
import { getByIdWithSelect as getSystemUserByIdWithSelect } from '../../dataverse/adapters/system-user';
import { ServiceHttpError } from '../service-http-error';
import { loadApplicantAkasOrNone } from '../institution-names.js';
import { institutionNameOf, looksLikeByline } from '../../../shared/utils/review-writeup-paragraphs';
import { resolveEffectiveReviewDueDate } from '../../external/reviewer-due-date.js';
import { isGeneratedReviewFile } from '../../../shared/utils/review-file-provenance.js';

// Slots Stage 2a renders. Hardcoded per build plan §4a.
const STAGE_2A_POLICY_SLOTS = ['reviewer-coi', 'reviewer-ai-use'];

/**
 * Assemble the landing-page context payload for a VERIFIED token.
 *
 * @param {Object} args - the verifier's { suggestion, request, reviewer }
 * @returns {Promise<Object>} the historical 200 body
 * @throws {ServiceHttpError} 500 { ok:false, reason:'policy_misconfigured' }
 */
export async function buildReviewContext({ suggestion, request, reviewer }) {
  // Engagement state — drives which view the page renders.
  const engagementState = computeEngagementState(suggestion);

  // Post-accept and post-submit guidance names the assigned, active Program
  // Director: the accepted confirmation page, and the "Review received"
  // notices in stage2b/submitted (stage2b is load-bearing — the immediate
  // post-submit banner renders from client state without refetching context).
  // Keep the lookup best-effort: missing/incomplete staff data must not
  // prevent a reviewer from reopening their page.
  let programDirector = null;
  // The applicant institution by its AKA; a display label only, so an
  // unreadable account shows the formal name (AKA plan, 2026-12-19).
  const formalInstitution = request?.['_akoya_applicantid_value@OData.Community.Display.V1.FormattedValue']
    || request?._akoya_applicantid_value_formatted
    || null;
  const applicantAkas = await withDalContext('external-context-applicant-aka', () =>
    loadApplicantAkasOrNone(request ? [request] : [], { label: 'reviewer portal' }));
  const applicantAka = applicantAkas.get(String(request?._akoya_applicantid_value || '').toLowerCase()) || null;

  const programDirectorId = request?._wmkf_programdirector_value || null;
  const viewNamesProgramDirector = ['accepted-pre-materials', 'stage2b', 'submitted']
    .includes(engagementState.view);
  if (viewNamesProgramDirector && programDirectorId) {
    try {
      const staff = await withDalContext('external-context-program-director', () =>
        getSystemUserByIdWithSelect(programDirectorId, [
          'systemuserid', 'fullname', 'internalemailaddress', 'isdisabled',
        ]),
      );
      const name = String(staff?.fullname || '').trim();
      const email = String(staff?.internalemailaddress || '').trim();
      if (staff?.isdisabled === false && name && email) {
        programDirector = { name, email };
      }
    } catch (e) {
      console.error('[external context] program director lookup failed:', e.message);
    }
  }

  // Optimistic-lock token returned to the client (round-tripped as If-Match
  // on /respond). Starts as the row's etag at verify time.
  let etag = suggestion._etag || null;

  // Best-effort first-access stamp. (Existing behavior preserved.)
  if (!suggestion.wmkf_proposalfirstaccessed) {
    try {
      await withDalContext('external-first-access', () =>
        stampProposalFirstAccessed(suggestion.wmkf_appreviewersuggestionid),
      );
    } catch (e) {
      console.error('[external context] failed to stamp first-accessed:', e.message);
    }
    // Our stamp or a concurrent winner may have changed the row, even when
    // our conditional attempt failed. Never return the verification snapshot's
    // potentially stale ETag. Preserve the existing null-on-refresh-failure
    // response contract rather than claim the old token is current.
    try {
      const fresh = await withDalContext('external-context-refetch-etag', () =>
        getForEtagRefresh(suggestion.wmkf_appreviewersuggestionid),
      );
      etag = fresh?._etag || null;
    } catch (e2) {
      console.error('[external context] etag re-read after first-access failed:', e2.message);
      etag = null;
    }
  }

  // Co-PIs: read from the wmkf_apprequestperson junction (role=Co-PI).
  // Per docs/INTAKE_PORTAL_SCHEMA_CHANGES.md, only the PI lookup keeps a
  // UNION with the projectleader field; the legacy `wmkf_copi1..5_value`
  // slots are obsolete read-only legacy. Junction is the sole source for
  // co-PIs. Only consumed by Stage2aView's proposal card, so gate the
  // fetch to views that render that card (matches `needStage2aData`
  // computed below). Non-fatal: a failed fetch returns an empty list.
  let coPIs = [];

  // For Stage 2b (materials view), continue listing files. For pre-materials
  // states, files are not surfaced — and we save the Graph round trip.
  let files = [];
  if (engagementState.view === 'stage2b' || engagementState.view === 'submitted') {
    try {
      files = await withDalContext('external-list-files', () =>
        listReviewerMaterials(request.akoya_requestid, request.akoya_requestnum),
      );
    } catch (e) {
      console.error('[external context] file listing failed:', e.message);
      // Non-fatal — page still renders, file list shows the error.
    }
  }

  // The authoring form's question set (Dataverse-authored). Needed only in the
  // stage2b authoring view; the client renders from `questions` and echoes
  // `questionSetVersion` back on submit so a mid-edit question change is caught
  // (submit → 409 set_changed). Fail-closed: if the set can't load, the whole
  // context 500s — the form cannot render against an unknown question set.
  let questions = null;
  let questionSetVer = null;
  if (engagementState.view === 'stage2b') {
    const set = await getActiveQuestionSet();
    questions = set;
    questionSetVer = questionSetVersion(set);
  }

  // Phase D: the three ratings now live in the wmkf_appreviewanswer snapshot,
  // not the parent columns. Read them for the prefill so a returning/submitted
  // reviewer still sees their prior ratings. No snapshot row → null, identical
  // to the old parent-column read for an unrated review.
  // S333 Stage 4b: trust-model tightening — this is the sole caller of
  // readRatingsBySuggestion, which ran as a SIBLING to (not inside) this
  // file's other branch-specific scopes; the wrap moves here as a sixth
  // narrow scope, matching this file's own declared P1m doctrine (label
  // 'read-ratings-by-suggestion' byte-preserved).
  const ratingPrefill = await withDalContext('read-ratings-by-suggestion', () =>
    readRatingsBySuggestion(suggestion.wmkf_appreviewersuggestionid),
  );

  // Stage 2a data (policies + prefill) is needed whenever the reviewer
  // could re-render Stage2aView. That includes the initial stage2a view
  // AND the declined view when canFlipState is still true (re-accept path
  // — dispatcher pushes a 'stage2a' override that renders Stage2aView with
  // the cached /context payload). Without this, the re-accept page loses
  // its prefilled contact fields.
  let policies = null;
  let contactPrefill = null;
  const needStage2aData =
    engagementState.view === 'stage2a'
    || (engagementState.view === 'declined' && engagementState.canFlipState);
  if (needStage2aData) {
    try {
      coPIs = await withDalContext('external-context-copis', () =>
        fetchCoPIs(request.akoya_requestid),
      );
    } catch (e) {
      console.error('[external context] co-PI fetch failed:', e.message);
    }

    try {
      policies = await getActivePolicies(STAGE_2A_POLICY_SLOTS);
    } catch (e) {
      console.error('[external context] policy fetch failed:', e.message);
      throw new ServiceHttpError('policy_misconfigured', {
        httpStatus: 500,
        body: { ok: false, reason: 'policy_misconfigured' },
      });
    }

    // Conditional contact lookup: only if the reviewer has been promoted
    // to a contact (rare today). Used as the lowest-priority prefill source.
    const contactId = reviewer?._wmkf_contact_value;
    if (contactId) {
      try {
        contactPrefill = await withDalContext('external-context-contact', () =>
          getContactByIdWithSelect(contactId, [
            'firstname', 'lastname', 'nickname', 'jobtitle', 'emailaddress1',
            'wmkf_orcid', 'adx_organizationname', '_parentcustomerid_value',
            // Payment mailing address — prefills the Stage 2a address card
            // (chunk 5). Only populated when the reviewer is already a
            // promoted contact; new reviewers type it fresh.
            'address1_line1', 'address1_line2', 'address1_city',
            'address1_stateorprovince', 'address1_postalcode', 'address1_country',
          ]),
        );
      } catch (e) {
        console.error('[external context] contact lookup failed:', e.message);
        // Non-fatal; prefill falls through without contact data.
      }
    }
  }

  return {
    ok: true,
    engagementState,
    // Optimistic-concurrency token: the suggestion row's _etag at page-load
    // time (processAnnotations renames @odata.etag → _etag). The client
    // round-trips this as an If-Match header on /respond so a concurrent
    // staff edit (e.g. materials-sent) is caught with a 412 instead of being
    // silently clobbered. Null-safe: a missing etag just disables the check.
    // Reflects the post-first-access-stamp row (re-read above) so first
    // visits don't false-412.
    etag,
    proposal: {
      title: request.akoya_title || 'Untitled proposal',
      abstract: request.wmkf_abstract || null,
      applicantInstitution: applicantAka || formalInstitution,
      projectLeader: request['_wmkf_projectleader_value@OData.Community.Display.V1.FormattedValue']
        || request._wmkf_projectleader_value_formatted
        || null,
      coPIs,
    },
    reviewer: {
      name: reviewer?.wmkf_name || null,
      email: reviewer?.wmkf_emailaddress || null,
      organization: reviewer?.wmkf_primaryaffiliation || reviewer?.wmkf_organizationname || null,
    },
    programDirector,
    // The communicated operational deadline (per-engagement override, then
    // request campaign date). This is what the page shows as "Submission
    // deadline"; the token expiry below is deliberately later and is NOT shown
    // as a deadline. Accepted materials links retain the intentional 90-day
    // post-due cushion through the Board meeting.
    reviewDeadline: resolveEffectiveReviewDueDate({
      overrideDate: suggestion.wmkf_reviewduedateoverride,
      defaultDate: request.wmkf_reviewduedate,
    }),
    // Technical wall-clock cutoff for self-serve submission (magic-link
    // expiry; review due + grace days per reviewer-token-ttl.js).
    tokenExpiresAt: suggestion.wmkf_externaltokenexpires || null,
    submission: {
      receivedAt: suggestion.wmkf_reviewreceivedat || null,
      filename: isGeneratedReviewFile(suggestion.wmkf_reviewsharepointfolder)
        ? null
        : (suggestion.wmkf_reviewfilename || null),
    },
    // Review-form prefill: affiliation plus the two canonical rating snapshots.
    // doesn't break. Stage-2a-specific fields (firstName, etc.) are added
    // when the engagement is in pre-materials state.
    prefill: {
      affiliation:
        suggestion.wmkf_revieweraffiliation || reviewer?.wmkf_primaryaffiliation || reviewer?.wmkf_organizationname || '',
      riskLevel: ratingPrefill.riskLevel,
      overallAssessment: ratingPrefill.overallAssessment,
      ...(needStage2aData
        ? buildStage2aPrefill(suggestion, reviewer, contactPrefill)
        : {}),
    },
    // Stage 2a-only: active policy text payloads.
    policies: policies ? Object.fromEntries(
      Object.entries(policies).map(([k, p]) => [k, {
        slotCode: p.slotCode,
        activeVersionId: p.activeVersionId,
        versionLabel: p.versionLabel,
        title: p.title,
        body: p.body,
      }])
    ) : null,
    files,
    // stage2b authoring: the live question set + its version tag. null outside
    // the authoring view (the form isn't rendered there).
    questions,
    questionSetVersion: questionSetVer,
  };
}

/**
 * Stage 2a contact-form prefill. Priority per build plan §3:
 *   1. Suggestion engagement-row value (most recent input)
 *   2. PotentialReviewer snapshot (directory entry)
 *   3. Contact authoritative field (when promoted)
 *   4. For affiliation only: parent-customer account name as a fallback hint
 *   5. Empty
 *
 * Returns the prefill values the form's text inputs render with. The
 * `affiliationHint` field is set when we fall back to parentcustomerid so
 * the UI can show "From your prior role as PI on a {hint} grant".
 */
function buildStage2aPrefill(suggestion, reviewer, contact) {
  const firstNonEmpty = (...vals) => {
    for (const v of vals) {
      if (v !== null && v !== undefined && String(v).trim() !== '') return v;
    }
    return '';
  };

  let affiliation = firstNonEmpty(
    suggestion.wmkf_revieweraffiliation,
    reviewer?.wmkf_primaryaffiliation,
    reviewer?.wmkf_organizationname,
    contact?.adx_organizationname,
  );
  let affiliationHint = null;
  if (!affiliation && contact?.['_parentcustomerid_value@OData.Community.Display.V1.FormattedValue']) {
    affiliationHint = contact['_parentcustomerid_value@OData.Community.Display.V1.FormattedValue'];
  }

  return {
    firstName: firstNonEmpty(suggestion.wmkf_reviewerfirstname, reviewer?.wmkf_firstname, contact?.firstname),
    lastName: firstNonEmpty(suggestion.wmkf_reviewerlastname, reviewer?.wmkf_lastname, contact?.lastname),
    nickname: firstNonEmpty(suggestion.wmkf_reviewernickname, contact?.nickname),
    title: firstNonEmpty(suggestion.wmkf_reviewertitle, reviewer?.wmkf_title, contact?.jobtitle),
    affiliation,
    affiliationHint,
    email: firstNonEmpty(suggestion.wmkf_revieweremail, reviewer?.wmkf_emailaddress, contact?.emailaddress1),
    orcid: firstNonEmpty(suggestion.wmkf_reviewerorcid, contact?.wmkf_orcid),
    // S308 board-writeup identity (person-level confirmed). Prefer the reviewer's own
    // prior confirmed value; seed department/institution from the enrichment fields
    // (wmkf_department / wmkf_primaryaffiliation) so the three required fields aren't
    // friction. Rank has no enrichment source → starts blank. NOT sourced from the
    // engagement-level wmkf_revieweraffiliation (that's legacy per-request).
    // `wmkf_primaryaffiliation` is a raw PubMed byline for a reviewer enriched
    // from PubMed (request 1002852, 2026-09-21): a reviewer who submits the
    // pre-filled seed unchanged carries the whole byline into the stored,
    // confirmed `wmkf_maininstitution`. Seed with the reduced institution
    // name only when the enrichment value still looks byline-shaped
    // (`looksLikeByline` — an echoed email, a geographic segment, or a
    // department lead); a clean enrichment affiliation ("Weill Cornell
    // Medicine, Cornell University") is seeded unchanged, since it may
    // legitimately be a multi-part institution name of its own (Codex round
    // 4 finding, 2026-09-21). A prior confirmed `wmkf_maininstitution` is
    // never touched here — it is the reviewer's own value, used as-is (the
    // composer gates its own reduction the same way for display).
    academicRank: firstNonEmpty(reviewer?.wmkf_academicrank),
    primaryDepartment: firstNonEmpty(reviewer?.wmkf_primarydepartment, reviewer?.wmkf_department),
    mainInstitution: firstNonEmpty(
      reviewer?.wmkf_maininstitution,
      (() => {
        const seed = firstNonEmpty(reviewer?.wmkf_primaryaffiliation, reviewer?.wmkf_organizationname);
        return seed && looksLikeByline(seed) ? institutionNameOf(seed) : seed;
      })(),
    ),
    honorariumOptOut: suggestion.wmkf_honorariumoptout === true,
    // Payment-address prefill (chunk 5). Sourced from the promoted contact only
    // (no address fields exist on the potentialreviewer snapshot), so this is
    // empty for not-yet-promoted reviewers. `country` is coerced to ISO-2: the
    // stored value is historically a full name ("United States"), but the form
    // picker and the downstream BILL contract are strict ISO-2.
    address: {
      line1: contact?.address1_line1 || '',
      line2: contact?.address1_line2 || '',
      city: contact?.address1_city || '',
      state: contact?.address1_stateorprovince || '',
      postalCode: contact?.address1_postalcode || '',
      country: normalizeCountryToIso2(contact?.address1_country),
    },
  };
}
