import { staffVisibleText } from '../../../shared/utils/staff-html';
/**
 * Server-side input assembly for the J27 read model (plan C7, tier 1).
 *
 * Shared by request resolution and the dashboard proposal list: the SELECT
 * widening, the per-row `request` and memo-presence keys, the two batch facts
 * (any suggestion, latest integrity state) and the calendar key. Every read
 * failure becomes an `unavailable` key; nothing here throws past its caller.
 * Memo columns are selected only when the matching schema helper says the
 * wave is provisioned, so a column absent from a target never breaks a query.
 * A memo whose wave is off reads `not-provisioned`, not `unavailable`: nothing
 * was attempted and nothing failed, so it must not mark the row degraded.
 */
import { listRecommendationsByRequest, listTriagePlacementsByRequest } from './triage-recommendation-service';
import { findByIds as findRequestsByIds } from '../../dataverse/adapters/grant-request';
import { isGuid } from '../../utils/guid';
import { deriveJ27Obligations } from './j27-obligations';
import { classifyStatus, STATUS_CLASS } from '../dataverse-export/constants';
import { linkedCycleCode } from '../../dataverse/adapters/operations-grant-cycle';
import { isReadinessOnlyRow } from '../../../shared/config/workbenchVisibility.js';
import { rationaleFieldReady, reviewSummaryFieldsReady, rosterFieldReady } from '../../utils/workbench-field-readiness';
import { currentDataverseHost, j27IntegrityTarget, j27ChairsRecommendationEnabled, isJ27IntegritySimulationRequest } from '../../utils/j27-integrity-readiness';
import { readLatestIntegrityStates, readJ27IntegrityDetails } from './j27-integrity-jobs';
import { resolvePreviewReadOnly } from './preview-read-only';
import { deriveJ27Stage, deriveOutcome, deriveRecorded, isJ27ScopeCycle, j27ListStanding } from './j27-read-model';

export { j27ListStanding };
import { J27_LATER_REQUEST_FIELDS, J27_READ_CONCURRENCY } from './j27-later-facts';

export const J27_MEMO_COLUMNS = Object.freeze({
  rationale: 'wmkf_initialassessmentrationale',
  reviewSummary: 'wmkf_staffreviewsummary',
  visitAssessment: 'wmkf_staffvisitassessment',
  rosterMemo: 'wmkf_confirmedmeetingroster',
});

const REQUEST_FIELDS = Object.freeze([
  'akoya_requeststatus', 'wmkf_phaseistatus', 'wmkf_phaseiistatus', 'wmkf_readyforreview',
  'wmkf_triagestatus', '_wmkf_grantprogram_value',
  // The later-phase facts read the request's current draft and Final pointers (j27-later-facts.js).
  ...J27_LATER_REQUEST_FIELDS,
]);
// `wmkf_istestrequest` is read when the isolation select already carries it;
// the read model never adds it (the isolation wave owns that projection).

/** Which memo waves are provisioned on this deployment and target. */
export function j27MemoAvailability() {
  const summaryWave = reviewSummaryFieldsReady();
  return {
    rationale: rationaleFieldReady(),
    reviewSummary: summaryWave,
    // The visit assessment column has no helper of its own; the page renders
    // it only inside the review-summary block, so it shares that gate.
    visitAssessment: summaryWave,
    rosterMemo: rosterFieldReady(),
  };
}

/** Add the read model's request fields and the provisioned memo columns to a projection. */
export function withJ27ReadModelSelect(select, availability = j27MemoAvailability()) {
  const memo = Object.entries(J27_MEMO_COLUMNS).filter(([key]) => availability[key]).map(([, column]) => column);
  return [...new Set([...select.split(','), ...REQUEST_FIELDS, ...memo])].join(',');
}

export function j27RequestInput(row) {
  return {
    status: 'present',
    requestStatus: row.akoya_requeststatus || null,
    statusClass: row.akoya_requeststatus
      ? (classifyStatus(row.akoya_requeststatus)?.class || STATUS_CLASS.UNCLASSIFIED)
      : null,
    phaseIStatus: row.wmkf_phaseistatus ?? null,
    phaseIStatusLabel: row.wmkf_phaseistatus_formatted || null,
    phaseIIStatus: row.wmkf_phaseiistatus ?? null,
    readyForReview: row.wmkf_readyforreview === true,
    cycleCode: linkedCycleCode(row),
    grantProgramId: row._wmkf_grantprogram_value ? String(row._wmkf_grantprogram_value).toLowerCase() : null,
    triageStatus: typeof row.wmkf_triagestatus === 'number' ? row.wmkf_triagestatus : null,
    isTestRequest: row.wmkf_istestrequest === true,
  };
}

/** Presence only; a sparse row reads an omitted selected column as absent. */
export function j27MemoInputs(row, availability = j27MemoAvailability()) {
  const out = {};
  for (const [key, column] of Object.entries(J27_MEMO_COLUMNS)) {
    if (!availability[key]) { out[key] = { status: 'not-provisioned' }; continue; }
    const value = row[column];
    out[key] = { status: typeof value === 'string' && (key === 'rationale' ? staffVisibleText(value) : value).trim() ? 'present' : 'absent' };
  }
  return out;
}

/**
 * The two batch facts: one Dataverse read and one Postgres read for the
 * whole id list. Each failure yields `null`, which `composeJ27Tier1` maps to
 * `unavailable` on every row.
 */
// A failed batch read is shown to staff only as "Some details could not be
// read.", so the cause is logged here; nothing else records it.
function logFailedFact(name) {
  return (error) => {
    console.warn(`[j27-read-model] ${name} read failed:`, error?.code || '', error?.message || error);
    return null;
  };
}

export async function loadJ27Facts(requestIds) {
  const host = currentDataverseHost();
  // The ask model's three reads (PR 1) are separate from the two above and from the
  // request read, so each failure marks only its own key: never the list, never the page.
  // `isolated` also catches a read that throws before returning a promise, and gives
  // each optional read a deadline: one that has not answered by then is unavailable,
  // so it never holds up the facts today's screens already show.
  const isolated = (name, read) => withDeadline(Promise.resolve().then(read), J27_OPTIONAL_READ_DEADLINE_MS, name)
    .catch(logFailedFact(name));
  const [integrity, recommendations, placements, dropReasons, integrityDetails] = await Promise.all([
    readLatestIntegrityStates(host, requestIds).catch(logFailedFact('integrity states')),
    listRecommendationsByRequest(requestIds).catch(logFailedFact('triage recommendations')),
    isolated('triage placements', () => listTriagePlacementsByRequest(requestIds)),
    isolated('drop reasons', () => loadJ27DropReasons(requestIds)),
    isolated('integrity details', () => readJ27IntegrityDetails(host, requestIds)),
  ]);
  return { integrity, recommendations, placements, dropReasons, integrityDetails };
}

/** Ask model PR 1: how long an optional read may take before its fact is unavailable. */
export const J27_OPTIONAL_READ_DEADLINE_MS = 3000;

/** Resolve with `promise`, or reject once `ms` have passed. The timer never keeps the process alive. */
export function withDeadline(promise, ms, name = 'read') {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${name} timed out after ${ms} ms`)), ms);
    timer.unref?.();
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

const DROP_REASON_CHUNK = 25;

/**
 * The drop reason (`wmkf_declinereason`) for many requests, in chunks of 25,
 * outside the base request select so a failure cannot empty the list or turn
 * the request page into "not found" (plan section 2). A failed chunk marks
 * only its own requests unavailable. Lower-case id → `{ status, value }`.
 */
export async function loadJ27DropReasons(requestIds) {
  const ids = [...new Set((requestIds || []).filter(isGuid).map((id) => id.toLowerCase()))];
  const out = new Map();
  const chunks = [];
  for (let i = 0; i < ids.length; i += DROP_REASON_CHUNK) chunks.push(ids.slice(i, i + DROP_REASON_CHUNK));
  // At most J27_READ_CONCURRENCY chunks in flight, as the later-phase reads (j27-later-facts.js);
  // these run beside them, so a large cycle adds at most four more Dataverse queries.
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) await readChunk(chunks[next++]);
  };
  const readChunk = async (chunk) => {
    try {
      const { records } = await findRequestsByIds(chunk, { select: 'akoya_requestid,wmkf_declinereason' });
      const byId = new Map((records || []).map((r) => [String(r.akoya_requestid).toLowerCase(), r]));
      for (const id of chunk) {
        const record = byId.get(id);
        out.set(id, record ? { status: 'present', value: record.wmkf_declinereason ?? null } : { status: 'unavailable' });
      }
    } catch (error) {
      logFailedFact('drop reasons')(error);
      for (const id of chunk) out.set(id, { status: 'unavailable' });
    }
  };
  await Promise.all(Array.from({ length: Math.min(J27_READ_CONCURRENCY, chunks.length) }, worker));
  return out;
}

const time = (value) => {
  const t = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};
const recommendationFact = (r) => (r ? { value: r.recommendation, reason: r.reason ?? null, updatedAt: r.updatedAt ?? null } : null);

/**
 * The lead PD's recommendation with its date, and the most recent other PD's
 * ("Previous lead: Triage, Dec 12", ask model 2.5). No PD ids: the key reaches
 * the browser on the request page.
 */
function recommendationHistoryInput(byPd, leadPd) {
  if (!byPd) return { status: 'unavailable' };
  const lead = leadPd ? byPd.get(leadPd) : null;
  let previous = null;
  for (const [pd, r] of byPd) {
    if (pd === leadPd) continue;
    if (!previous || (time(r.updatedAt) ?? -Infinity) > (time(previous.updatedAt) ?? -Infinity)) previous = r;
  }
  return { status: 'present', lead: recommendationFact(lead), previousLead: recommendationFact(previous) };
}

/**
 * The meeting band, by the meeting's own precedence (`deriveBand`,
 * triage-meeting-service.js; parity pinned in tests/unit/j27-obligations.test.js):
 * a stored placement wins; with none, a Triage recommendation is Below and
 * anything else Above. Only for a request a meeting still places (the
 * meeting's `isLivingRow` rule); `absent` otherwise. Never made up: a failed
 * placement read, or no placement and a failed recommendation read, is
 * `unavailable`.
 */
function bandInput(request, placements, recommendations, id, leadRecommendation) {
  const recorded = deriveRecorded(request.phaseIStatus, request.phaseIStatusLabel);
  const placedByMeeting = !recorded.unmapped && ['unset', 'scored'].includes(recorded.scoring)
    && deriveOutcome(request.statusClass, recorded, request.phaseIIStatus) === 'none';
  if (!placedByMeeting) return { status: 'absent' };
  if (!placements) return { status: 'unavailable' };
  const placement = placements.get(id);
  if (placement) {
    const changed = !recommendations ? null : Boolean(leadRecommendation?.updatedAt && placement.placedAt
      && time(leadRecommendation.updatedAt) > time(placement.placedAt));
    return { status: 'present', band: placement.band, reason: placement.reason, placed: true, recommendationChanged: changed };
  }
  if (!recommendations) return { status: 'unavailable' };
  if (leadRecommendation?.recommendation === 'triage') {
    return { status: 'present', band: 'below', reason: leadRecommendation.reason ?? null, placed: false, recommendationChanged: false };
  }
  return { status: 'present', band: 'above', reason: null, placed: false, recommendationChanged: false };
}

export function j27CalendarInput(cycle, today) {
  if (!cycle) return { status: 'unavailable' };
  return {
    status: 'present',
    offrampMeetingDate: cycle.wmkf_researchofframpmeetingdate || null,
    reviewsDueDate: cycle.wmkf_researchreviewsduedate || null,
    today,
  };
}

export function isoDate(today = new Date()) {
  return today instanceof Date ? today.toISOString().slice(0, 10) : String(today).slice(0, 10);
}

/**
 * Tier 1 input for one row. `counts` is the per-request reviewer rollup when
 * the caller has it (dashboard) or omitted (request page, loaded later).
 */
export function composeJ27Tier1(row, facts, { calendar, counts, later, admission = null, availability = j27MemoAvailability(), env = process.env } = {}) {
  const id = String(row.akoya_requestid || '').toLowerCase();
  // Reviewer rows never set the phase (owner, 2026-12-05); only the counts feed
  // tasks. The key holds no read of its own, so it is always present.
  const reviewers = { status: 'present', counts: counts ? { status: 'present', ...counts } : { status: 'not-loaded' } };
  const integrity = facts?.integrity
    ? (facts.integrity.get(id) || { status: 'present', latest: null })
    : { status: 'unavailable' };
  // The lead PD's triage recommendation (D83 slice 1): Postgres working state.
  const leadPd = row._wmkf_programdirector_value ? String(row._wmkf_programdirector_value).toLowerCase() : null;
  const leadRecommendation = leadPd ? facts?.recommendations?.get(id)?.get(leadPd) : null;
  const recommendation = facts?.recommendations
    ? { status: 'present', recorded: Boolean(leadRecommendation), value: leadRecommendation?.recommendation ?? null }
    : { status: 'unavailable' };
  const request = j27RequestInput(row);
  const integrityDetail = facts?.integrityDetails ? facts.integrityDetails.get(id) : null;
  return {
    request,
    ...j27MemoInputs(row, availability),
    reviewers,
    integrity,
    recommendation,
    calendar,
    capabilities: { status: 'present', readOnly: resolvePreviewReadOnly(env) },
    features: { status: 'present', chairsRecommendationEnabled: j27ChairsRecommendationEnabled() },
    // The later-phase facts for this row (`loadJ27LaterFacts`), each a whole
    // key; a caller that did not load them leaves all four `not-loaded`.
    presentation: later?.presentation || { status: 'not-loaded' },
    roster: later?.roster || { status: 'not-loaded' },
    boardDraft: later?.boardDraft || { status: 'not-loaded' },
    transition: later?.transition || { status: 'not-loaded' },
    // Ask model PR 1: read beside the keys above and consulted only by
    // `deriveJ27Obligations`; `deriveJ27Stage` never reads them. No ids.
    lead: { status: 'present', assigned: Boolean(leadPd) },
    recommendationHistory: recommendationHistoryInput(facts?.recommendations ? (facts.recommendations.get(id) || new Map()) : null, leadPd),
    band: bandInput(request, facts?.placements || null, facts?.recommendations || null, id, leadRecommendation),
    dropReason: facts?.dropReasons ? (facts.dropReasons.get(id) || { status: 'unavailable' }) : { status: 'unavailable' },
    integrityJob: integrityDetail || { status: 'unavailable' },
    admission: admission ? { status: 'present', value: admission } : { status: 'not-loaded' },
    // A designated integrity rehearsal request: the review route refuses it (409).
    integrityRehearsal: { status: 'present', value: isJ27IntegritySimulationRequest(id) },
  };
}

/**
 * Derive for an in-scope row, or `null` for a pre-2027 or unlinked row, or a
 * row outside the readiness-only program scope (Research, resolved from the
 * live catalog by name; plan F1). The model describes the Research workflow,
 * so a J27 Southern California row carries no stage. An empty scope yields
 * no stage anywhere: fail closed, never a wrong task list.
 */
/** True for a row the stage model describes: a 2027-or-later cycle in the Research scope. */
export function isJ27StageRow(row, scope) {
  return isJ27ScopeCycle(linkedCycleCode(row)) && isReadinessOnlyRow(row, scope);
}

const NO_MEMOS = Object.freeze({ rationale: false, reviewSummary: false, visitAssessment: false, rosterMemo: false });

/**
 * `options.phaseAdmission` is the caller's per-request admission
 * (`loadPhaseAdmission` in phase-admission.js, one rollout read per server
 * read). A row it does not admit, or every row when it is missing, derives
 * with the new fields "not provisioned", exactly as before the release: the
 * values are selected by the shared list query but never used for that row.
 */
export function deriveJ27ForRow(row, facts, options = {}) {
  if (!isJ27StageRow(row, options.scope)) return null;
  const id = String(row.akoya_requestid || '').toLowerCase();
  let later = options.later instanceof Map ? options.later.get(id) : options.later;
  const admitted = typeof options.phaseAdmission === 'function'
    && options.phaseAdmission(id, linkedCycleCode(row)) === true;
  if (!admitted) later = later && { ...later, roster: { status: 'not-provisioned' } };
  // The admission diagnostic (phase-admission.js) tells a failed rollout read from
  // "off"; the predicate above, which every write follows, is unchanged.
  const admission = typeof options.phaseAdmission?.diagnose === 'function'
    ? options.phaseAdmission.diagnose(id, linkedCycleCode(row))
    : (typeof options.phaseAdmission === 'function' ? (admitted ? 'admitted' : 'off') : null);
  const input = composeJ27Tier1(row, facts, { ...options, later, admission, ...(admitted ? {} : { availability: NO_MEMOS }) });
  const stage = deriveJ27Stage(input);
  return { ...stage, ask: deriveJ27Obligations(input, stage), input };
}

/** The dashboard's slim projection of a derived stage. */
export function j27DashboardDto(stage) {
  const { phase, basis, primaryTask, taskKeys, blockerKeys, recorded, outcome } = stage;
  const recommendation = stage.input?.recommendation;
  // 'unknown' when the batch read failed: never counted as "No recommendation yet".
  const triageRecommendation = recommendation?.status === 'present' ? recommendation.value : 'unknown';
  return {
    phase, basis, primaryTask, taskKeys, blockerKeys, recorded, outcome, triageRecommendation, ...j27ListStanding(stage.input),
    // Why "Identify reviewers" is owed, for the row's explanation (D94); null when it is not.
    reviewerShortfall: stage.tasks?.find((task) => task.key === 'identify-reviewers')?.detail ?? null,
    // Ask model PR 1: not rendered yet (PR 2 switches the list). Null outside Initial Assessment.
    ask: stage.ask ?? null,
  };
}

