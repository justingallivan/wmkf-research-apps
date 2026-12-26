import { pilotLayout } from './peer-review-pilot';
/**
 * PD discovery also requires Power Automate readiness for linked J27+ requests;
 * see shared/config/requestReadiness.js. Earlier linked cycles are unchanged.
 *
 * Workbench — Tier-2 Request Workbench dashboard feed service
 * (Route→Service Consolidation Plan, Stage 4 wave).
 *
 * Holds ALL business logic for GET /api/workbench/dashboard; the route is a
 * thin shell (method dispatch, auth, session-email validation, DAL context,
 * HTTP mapping).
 *
 * Two modes (mirrors my-proposals.js):
 *   no cycleCode → { cycles, defaultCycleCode } the user can pick.
 *   cycleCode    → { proposals, rollup } for that cycle.
 *
 * TRIAGE-DRIVEN VISIBILITY (S261 — replaced the d26Allowlist union): the default
 * view shows the going-forward set (`wmkf_triagestatus = Advancing`) plus the
 * normal reviewer-finding surface (`akoya_requeststatus = 'Phase II Pending'`).
 * `Set aside` is hidden unless includeSetAside. An UNTRIAGED row shows ONLY if
 * it is `Phase II Pending` (the normal reviewer-finding surface); untriaged
 * NON-Phase-II rows — notably every Concept-stage row the
 * cycle filter also matches — are never shown (not reviewer-finding targets).
 * The cycle picker derives organization-wide cycles from the same visibility
 * predicate and selected broad Grant Program scope as the proposal feed. It still prefers the caller's newest active
 * assignment as its default. my-proposals.js is untouched.
 *
 * Contract (plan Decision 3):
 *   - takes a plain argument object, never req/res;
 *   - returns the plain 200 response body;
 *   - throws ServiceHttpError 404 (no active systemuser) / 400 (bad cycleCode)
 *     with the default `{ error: message }` envelope;
 *   - ASSUMES a trusted DAL context already exists — never establishes one.
 */

import { enrichReviewSignals } from './j27-review-signals.js';
import { workbenchPhaseReleaseAdmitted } from '../../utils/workbench-phase-release.js';
import { measureWorkbenchLoad } from './load-timing.js';

import { getUserRole } from '../../utils/auth';
import { resolveByEmail } from '../program-director-resolver';
import { parseCycleCode, cycleCodeToLabel, resolveLandingCycle, resolveLastDecidedCycle } from '../../utils/cycle-code';
import { getLandingCycle } from '../landing-cycle-service.js';
import { TRIAGE_STATUS } from '../../../shared/config/triageStatus';
import { withRequestReadinessSelect } from '../../../shared/config/requestReadiness.js';
import { buildVisibilityFilter, buildDiscoveryFilter, isDiscoverableRequestRow, withDiscoverySelect } from '../../../shared/config/workbenchVisibility.js';
import { resolveWorkbenchProgramScope, buildProgramScopeFilter } from './program-scope-service.js';
// Reviewer rollup + work-remaining derivation are shared with the per-request
// Overview tab (via /api/workbench/reviewer-rollup); single source of truth.
import { fetchReviewerRollup, deriveWorkRemaining, emptyCounts, REVIEWERS_NEEDED } from '../reviewer-rollup';
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request.js';
import {
  LINKED_CYCLE_ID_FIELD,
  getCycleDatesById,
  linkedCycleCode,
  linkedCycleExpand,
  linkedCycleFilter,
  listBoardDatesOrNone,
} from '../../dataverse/adapters/operations-grant-cycle.js';
import { ServiceHttpError } from '../service-http-error';
import { withDisplayInstitutions, shownInstitution } from '../institution-names.js';
import {
  testRequestVisibilityDto,
  testRequestCountsAsOrdinary,
  withTestRequestIsolationSelect,
} from '../test-requests/isolation.js';
import { isJ27ScopeCycle } from './j27-read-model';
import { deriveJ27ForRow, isJ27StageRow, j27CalendarInput, j27DashboardDto, loadJ27Facts, isoDate, withJ27ReadModelSelect } from './j27-read-model-inputs';
import { loadJ27LaterFacts } from './j27-later-facts';
import { loadPhaseAdmission } from './phase-admission';
import { isLeadPd, loadJ27Viewer } from './j27-viewer';
import * as keywordAdapter from '../../dataverse/adapters/keyword.js';
import { buildKeywordIndex } from '../proposal-lists/list-snapshot-service.js';

const PROPOSAL_SELECT = [
  'akoya_requestid',
  'akoya_requestnum',
  // Request title for the J27 cycle page rows (build plan slice 1).
  'akoya_title',
  'akoya_requeststatus',
  'wmkf_phaseiistatus',
  'wmkf_organizationname',
  '_akoya_applicantid_value',
  '_wmkf_projectleader_value',
  '_akoya_programid_value',
  '_wmkf_grantprogram_value',
  '_wmkf_programareaserved_value',
  '_wmkf_programdirector_value',
  'wmkf_triagestatus',
  // Cycle id for the read model's one calendar read per page (plan C7).
  LINKED_CYCLE_ID_FIELD,
].join(',');

/**
 * Build the dashboard feed (cycle-list mode or proposal-list mode).
 *
 * @param {Object} args
 * @param {string} args.azureEmail - session email (shell already 400s when absent)
 * @param {string|number|null} args.profileId
 * @param {string|null} args.callerSystemId - session-minted Dynamics systemuser id
 * @param {string|undefined} args.cycleCode - omit → cycle-list mode
 * @param {'my'|'all'} args.scope
 * @param {boolean} args.includeSetAside
 * @returns {Promise<Object>} the 200 response body
 * @throws {ServiceHttpError} 404 no active systemuser; 400 invalid cycleCode
 */
export async function loadDashboard({ azureEmail, profileId, callerSystemId, cycleCode, scope, includeSetAside, programId, today = new Date() }) {
  const { pd, isSuperuser, programScope } = await resolveDashboardContext({
    azureEmail, profileId, callerSystemId, programId,
  });
  if (!cycleCode) {
    return measureWorkbenchLoad('cycle_list', () => listCycles(pd, programScope, today));
  }
  return listProposals(pd, String(cycleCode), scope, includeSetAside, isSuperuser, callerSystemId, programScope, today, profileId);
}

/**
 * Meeting Tracker's schedule projection uses the Workbench's eligibility
 * selection and metadata, without computing reviewer progress that it does not
 * display. The ordinary Workbench dashboard contract remains unchanged.
 */
export async function loadMeetingTrackerSelection({ azureEmail, profileId, callerSystemId, cycleCode, scope, includeSetAside, programId, today = new Date() }) {
  const { pd, programScope } = await resolveDashboardContext({
    azureEmail, profileId, callerSystemId, programId,
  });
  if (!cycleCode) return measureWorkbenchLoad('cycle_list', () => listCycles(pd, programScope, today));
  return listMeetingTrackerProposals(pd, String(cycleCode), scope, includeSetAside, programScope);
}

/**
 * The J27 triage meeting's rows (D83 slice 2a): the Workbench's Research
 * selection for a cycle (the filter the Initial Assessment list uses), limited
 * to rows the J27 stage model describes. The caller decides which are alive.
 */
export async function selectTriageMeetingRecords({ cycleCode }) {
  const programScope = await loadTriageMeetingScope();
  const records = await selectProposalRecords(null, String(cycleCode), 'all', false, programScope);
  return records.filter((row) => isTriageMeetingRow(row, programScope, cycleCode));
}

/** The meeting's program scope: the Workbench default (Research), not a caller's. */
export function loadTriageMeetingScope() {
  return resolveWorkbenchProgramScope({ callerSystemId: null });
}

/**
 * The list's membership predicate, for a fresh single-row read before a move or
 * a close write (Codex review of slice 2a): the scope's program, the cycle, the
 * Workbench visibility rule and the J27 stage model. Read the row with
 * `proposalListQueryShape()` so every field these need is present.
 */
export function isTriageMeetingRow(row, programScope, cycleCode) {
  return String(row?._wmkf_grantprogram_value || '').toLowerCase() === String(programScope.programId).toLowerCase()
    && linkedCycleCode(row) === cycleCode
    && isDiscoverableRequestRow(row, false, programScope.discoveryScope)
    && isJ27StageRow(row, programScope.discoveryScope);
}

async function resolveDashboardContext({ azureEmail, profileId, callerSystemId, programId }) {
  const pd = await measureWorkbenchLoad('pd_resolution', () => resolveByEmail(azureEmail));
  if (!pd?.systemuserid) {
    throw new ServiceHttpError(`No active Dynamics systemuser found for ${azureEmail}.`, { httpStatus: 404 });
  }
  const isSuperuser = (await measureWorkbenchLoad('role', () => getUserRole(profileId))) === 'superuser';
  const programScope = await measureWorkbenchLoad('program_scope', () => resolveWorkbenchProgramScope({ callerSystemId, programId }));
  return { pd, isSuperuser, programScope };
}

// Kept as a named export for existing callers; the shared predicate intentionally
// contains lifecycle/set-aside rules only. Program scope is composed separately.
export { buildVisibilityFilter };

/**
 * Cycle-picker source: every organization-wide cycle containing a Workbench-
 * eligible request. Scope narrows the proposal list, never the picker.
 *
 * A request's cycle is its Grant Cycle link only; each cycle's date is its
 * calendar Board date (docs/plans/MEETING_DATE_RETIREMENT_PLAN_2026-10-29.md).
 *
 * Default cycle (owner decision 2026-09-08): a pure function of the calendar
 * and this list — `defaultCycleCode` is the WORKING cycle (earliest meeting
 * on/after today) and `lastDecidedCycleCode` the newest meeting before today.
 * Neither depends on the caller's assignments or on what is visible to them.
 * INVARIANT (precise form): two callers viewing the SAME Grant Program on the
 * same day open on the same cycle. The list is program-scoped on purpose
 * (PR #183 owner decision: the Workbench has a Grant Program selector and a
 * per-caller default program); programs may hold different cycles, so the
 * default is per program, not per organization. `myCount` still tells the
 * client whether the caller has anything in it.
 */
async function listCycles(pd, programScope, today = new Date()) {
  // The Grants Manager's landing cycle wins when it is one of these cycles
  // (docs/plans/LANDING_CYCLE_PLAN_2026-10-29.md). Bounded and never throws.
  const landingRead = getLandingCycle();
  const [result, boardDates] = await Promise.all([grantRequestAdapter.queryAllRequests({
    // Test requests stay in cycle discovery so a cycle holding only test
    // ready/legacy requests remains navigable; they are left out of counts.
    select: withDiscoverySelect(withRequestReadinessSelect(withTestRequestIsolationSelect([
      'akoya_requestid',
      'akoya_requeststatus',
      '_wmkf_grantprogram_value',
      '_wmkf_programdirector_value',
      'wmkf_triagestatus',
    ].join(',')))),
    expand: linkedCycleExpand(),
    // Plan F2: the discovery superset (legacy clause, or a ready J27+ Research row) across every linked cycle.
    filter: `${LINKED_CYCLE_ID_FIELD} ne null and ${buildProgramScopeFilter(programScope.programId)} and ${buildDiscoveryFilter(true, programScope.discoveryScope)}`,
    // Cycles are grouped and ordered in code below; this order only keeps
    // paging deterministic.
    orderby: 'akoya_requestnum desc',
  }), listBoardDatesOrNone()]);
  if (result.capped || result.hasMore || !Array.isArray(result.records)) {
    throw new ServiceHttpError('The cycle list is temporarily incomplete. Please try again later.', {
      httpStatus: 503,
    });
  }
  const records = (result.records || []).filter((r) => isDiscoverableRequestRow(r, true, programScope.discoveryScope));

  // Calendar Board date per code: the exact day the default flips. A cycle the
  // calendar has no date for keeps month-granularity resolution.
  const boardDateByCode = new Map(boardDates.map((row) => [row.wmkf_cyclecode, row.wmkf_meetingdate || null]));
  const seen = new Map(); // code → { code, label, year, month, count, setAsideCount, myCount, mySetAsideCount }
  // Test requests keep their cycle in the list but never pick the default.
  const ordinaryCodes = new Set();
  for (const r of records) {
    const code = linkedCycleCode(r);
    if (!code) continue;
    let existing = seen.get(code);
    if (!existing) {
      const { year, month } = parseCycleCode(code);
      existing = {
        code,
        label: cycleCodeToLabel(code),
        year,
        month,
        meetingDate: boardDateByCode.get(code) || null,
        count: 0,
        setAsideCount: 0,
        myCount: 0,
        mySetAsideCount: 0,
      };
      seen.set(code, existing);
    }

    if (!testRequestCountsAsOrdinary(r)) continue;
    ordinaryCodes.add(code);
    // D1: a row the default view admits counts as active even when triaged Set
    // aside (a ready J27 Research row); every other admitted row is Set-aside-only.
    // The query ran with includeSetAside, so each row lands in exactly one bucket.
    const setAside = !isDiscoverableRequestRow(r, false, programScope.discoveryScope);
    const belongsToCaller = pd.systemuserid
      && r._wmkf_programdirector_value
      && String(r._wmkf_programdirector_value).toLowerCase() === String(pd.systemuserid).toLowerCase();
    if (setAside) {
      existing.setAsideCount += 1;
      if (belongsToCaller) existing.mySetAsideCount += 1;
    } else {
      existing.count += 1;
      if (belongsToCaller) existing.myCount += 1;
    }
  }

  const cycles = Array.from(seen.values()).sort((a, b) => {
    if (a.year !== b.year) return b.year - a.year;
    return b.month - a.month;
  });
  const ordinaryCycles = cycles.filter((cycle) => ordinaryCodes.has(cycle.code));

  return {
    success: true,
    programDirector: { systemuserid: pd.systemuserid, fullName: pd.fullName },
    programs: programScope.programs,
    programId: programScope.programId,
    defaultProgramId: programScope.defaultProgramId,
    programName: programScope.programName,
    stageProgramIds: stageProgramIds(programScope),
    cycles,
    defaultCycleCode: ordinaryCycles.length ? resolveLandingCycle(ordinaryCycles, (await landingRead).code, today) : null,
    lastDecidedCycleCode: ordinaryCycles.length ? resolveLastDecidedCycle(ordinaryCycles, today) : null,
  };
}

async function listProposals(pd, cycleCode, scope, includeSetAside, isSuperuser, callerSystemId, programScope, today = new Date(), profileId = null) {
  const phaseRelease = workbenchPhaseReleaseAdmitted();
  const records = await selectProposalRecords(pd, cycleCode, scope, includeSetAside, programScope, {
    includeGeography: phaseRelease && isJ27ScopeCycle(cycleCode),
  });

  const requestIds = records.map((r) => r.akoya_requestid).filter(Boolean);
  // J27 read model (plan C7): per page, one Postgres read, one calendar read
  // and one suggestion query beside today's rollup; never a per-row read. A
  // failed batch read marks its key unavailable on every row; the list renders.
  // Merge-dark: no J27 reads or stage until the release is admitted (lib/utils/workbench-phase-release.js).
  const scoped = phaseRelease ? records.filter((r) => isJ27ScopeCycle(linkedCycleCode(r))) : [];
  // Later-phase facts (presentation, attendance, Board draft, review stage):
  // three more batched reads, only for rows the stage model describes. The
  // loader reports a failed read as `unavailable` keys and never rejects.
  const staged = scoped.filter((r) => isJ27StageRow(r, programScope.discoveryScope));
  const [counts, facts, later, cycle, phaseAdmission, viewer, disciplineIndex] = await Promise.all([
    fetchReviewerRollup(requestIds),
    scoped.length ? loadJ27Facts(scoped.map((r) => r.akoya_requestid)) : null,
    staged.length ? loadJ27LaterFacts(staged, { now: () => today.getTime() }) : null,
    scoped.length && scoped[0][LINKED_CYCLE_ID_FIELD]
      ? getCycleDatesById(scoped[0][LINKED_CYCLE_ID_FIELD]).catch(() => null)
      : null,
    // One rollout read for the page: a row the request page does not admit derives
    // without the new fields, as before the release (phase-admission.js). Never rejects.
    staged.length ? loadPhaseAdmission() : null,
    // Ask model PR 1: the response-wide viewer facts (no ids), only for a staged list. Never rejects.
    staged.length ? loadJ27Viewer({ profileId, callerSystemId, isSuperuser }) : null,
    // Group by discipline (owner, 2026-12-09): the keyword table, once per page, only
    // for a staged list. Never rejects: a failed read is `null` and rows say 'unknown'.
    staged.length ? loadDisciplineIndex() : null,
  ]);
  const j27Options = { calendar: j27CalendarInput(cycle, isoDate(today)), later, phaseAdmission };

  const proposals = records.map((row) => {
    const proposal = projectProposal(row, counts[row.akoya_requestid], isSuperuser, callerSystemId, pd.systemuserid, phaseRelease ? { facts, j27Options, scope: programScope.discoveryScope } : null);
    if (process.env.J27_PEER_REVIEW_PILOT && cycleCode === 'J27' && pilotLayout(callerSystemId, row, linkedCycleCode(row), phaseAdmission?.(row.akoya_requestid, cycleCode))) {
      proposal.peerReviewPilot = true;
    }
    if (staged.length) {
      proposal.discipline = disciplineFor(row, disciplineIndex);
      if (row.institutionGeography) proposal.institutionGeography = row.institutionGeography;
    }
    return proposal;
  });

  if (phaseRelease && cycleCode === 'J27') {
    const rows = ['development', 'test'].includes(process.env.NODE_ENV) ? proposals : proposals.filter(p => p.peerReviewPilot);
    if (rows.length) await enrichReviewSignals(rows, today);
  }

  // Stable order: number ascending.
  proposals.sort((a, b) => String(a.requestNumber).localeCompare(String(b.requestNumber)));

  return {
    ...dashboardCycleMetadata(pd, programScope, cycleCode, scope, includeSetAside),
    rollup: summarize(proposals, records),
    proposals,
    ...(viewer ? { viewer } : {}),
  };
}

async function listMeetingTrackerProposals(pd, cycleCode, scope, includeSetAside, programScope) {
  const records = await selectProposalRecords(pd, cycleCode, scope, includeSetAside, programScope);
  const proposals = records.map((row) => ({
    requestId: row.akoya_requestid,
    requestNumber: row.akoya_requestnum,
    institution: shownInstitution(row),
    programDirector: row._wmkf_programdirector_value_formatted || null,
    projectLeader: row._wmkf_projectleader_value_formatted || null,
    // The selector still reads the role above, and applies the exact same
    // Workbench visibility predicate. Keep only the Tracker's test-row marker.
    ...testRequestVisibilityDto(row),
  }));
  proposals.sort((a, b) => String(a.requestNumber).localeCompare(String(b.requestNumber)));
  return {
    ...dashboardCycleMetadata(pd, programScope, cycleCode, scope, includeSetAside),
    proposals,
  };
}

/**
 * Programs whose 2027-or-later cycles carry a J27 stage on each row (the
 * readiness-only scope, Research). The shell needs this before any row loads
 * to choose its tab layout; the ids are already in `programs`.
 */
function stageProgramIds(programScope) {
  return [...(programScope?.discoveryScope?.readinessOnlyProgramIds || [])];
}

function dashboardCycleMetadata(pd, programScope, cycleCode, scope, includeSetAside) {
  return {
    success: true,
    programDirector: { systemuserid: pd.systemuserid, fullName: pd.fullName },
    programs: programScope.programs,
    programId: programScope.programId,
    defaultProgramId: programScope.defaultProgramId,
    programName: programScope.programName,
    stageProgramIds: stageProgramIds(programScope),
    cycleCode: cycleCode.toUpperCase(),
    cycleLabel: cycleCodeToLabel(cycleCode),
    scope,
    includeSetAside: !!includeSetAside,
  };
}

/**
 * The request list's columns and cycle expand. Exported so
 * scripts/time-j27-large-reads.cjs times the same read.
 */
export function proposalListQueryShape() {
  return {
    select: withDiscoverySelect(withJ27ReadModelSelect(withRequestReadinessSelect(withTestRequestIsolationSelect(PROPOSAL_SELECT)))),
    expand: linkedCycleExpand(),
  };
}

async function selectProposalRecords(pd, cycleCode, scope, includeSetAside, programScope, { includeGeography = false } = {}) {
  if (!parseCycleCode(cycleCode)) {
    throw new ServiceHttpError(`Invalid cycleCode: ${cycleCode}`, { httpStatus: 400 });
  }
  const cycleFilter = linkedCycleFilter(cycleCode.trim().toUpperCase());

  // ── Triage-driven visibility (S261 — replaces the d26Allowlist union) ──
  // Default view = the going-forward set (`wmkf_triagestatus = Advancing`) plus
  // the normal reviewer-finding surface (`akoya_requeststatus = 'Phase II Pending'`).
  // `Set aside` is hidden unless includeSetAside. An UNTRIAGED row shows only via
  // the Phase II Pending status branch; untriaged NON-Phase-II rows — every
  // Concept-stage row the cycle filter also matches — are never
  // shown (not reviewer-finding targets). The OR groups are parenthesized so they
  // can't leak past the cycle/scope ANDs.
  //
  // Hide-Set-aside uses the null-inclusive pattern (`eq null or ne <Set aside>`,
  // mirroring reviewer-suggestion.js notExcludedFilter) so a Set-aside row is hidden
  // even when it also matches the Phase II Pending status clause (Set aside wins).
  // Plan F2 / D1: J27+ Research rows are admitted by readiness alone; every other row keeps the legacy clause.
  const visibility = buildDiscoveryFilter(includeSetAside, programScope.discoveryScope);

  const filters = [`(${cycleFilter})`, buildProgramScopeFilter(programScope.programId), visibility];
  if (scope === 'my') filters.push(`_wmkf_programdirector_value eq ${pd.systemuserid}`);

  const result = await grantRequestAdapter.queryAllRequests({
    ...proposalListQueryShape(),
    filter: filters.join(' and '),
    orderby: 'akoya_requestnum asc',
  });
  if (result.capped || result.hasMore || !Array.isArray(result.records)) {
    throw new ServiceHttpError('The proposal list is temporarily incomplete. Please try again later.', { httpStatus: 503 });
  }
  // Institution labels by AKA (owner rule, 2026-12-19); formal names if accounts cannot be read.
  return withDisplayInstitutions(
    result.records.filter((r) => isDiscoverableRequestRow(r, includeSetAside, programScope.discoveryScope)),
    { label: 'workbench proposals', includeGeography },
  );
}

/**
 * Keyword id -> { branch, group } for Discipline keywords (the proposal-list rule,
 * list-snapshot-service.js), or null when the table cannot be read in full.
 */
export async function loadDisciplineIndex() {
  try {
    const read = await keywordAdapter.listAll();
    if (!Array.isArray(read?.records) || read.capped || read.records.length === 0) return null;
    return buildKeywordIndex(read.records);
  } catch {
    return null;
  }
}

/**
 * A row's discipline from its primary keyword (`_wmkf_programareaserved_value`, the
 * lookup intake fills): `{ branch, group }`, `null` when it has no Discipline
 * keyword, or `'unknown'` when the keyword table could not be read.
 */
export function disciplineFor(row, index) {
  if (!index) return 'unknown';
  const id = String(row?._wmkf_programareaserved_value || '').trim().toLowerCase();
  return (id && index.get(id)) || null;
}

function projectProposal(r, c, isSuperuser, callerSystemId, pdSystemId, j27 = null) {
  const counts = c || emptyCounts();
  const stage = j27 ? deriveJ27ForRow(r, j27.facts, { ...j27.j27Options, counts, scope: j27.scope }) : null;
  const cycleCode = linkedCycleCode(r);
  const triageStatus = typeof r.wmkf_triagestatus === 'number' ? r.wmkf_triagestatus : null;
  const canChangeDeadline = !!callerSystemId && !!r._wmkf_programdirector_value
    && String(r._wmkf_programdirector_value).toLowerCase() === String(callerSystemId).toLowerCase();
  const canManage = isSuperuser || (
    !!callerSystemId
    && !!r._wmkf_programdirector_value
    && String(r._wmkf_programdirector_value).toLowerCase() === String(callerSystemId).toLowerCase()
  );
  const isMine = !!pdSystemId
    && !!r._wmkf_programdirector_value
    && String(r._wmkf_programdirector_value).toLowerCase() === String(pdSystemId).toLowerCase();
  return {
    requestId: r.akoya_requestid,
    requestNumber: r.akoya_requestnum,
    title: r.akoya_title || null,
    cycleCode,
    cycleLabel: cycleCode ? cycleCodeToLabel(cycleCode) : null,
    requestStatus: r.akoya_requeststatus || null,
    phaseIIStatus: r.wmkf_phaseiistatus_formatted || null,
    institution: shownInstitution(r),
    applicant: r._akoya_applicantid_value_formatted || null,
    projectLeader: r._wmkf_projectleader_value_formatted || null,
    grantProgram: r._wmkf_grantprogram_value_formatted || null,
    programArea: r._wmkf_programareaserved_value_formatted || null,
    programDirector: r._wmkf_programdirector_value_formatted || null,
    // Server-computed visible gate for the per-row triage flip. Matches the
    // authoritative POST /api/workbench/triage lead-PD/superuser gate.
    canManage,
    isMine,
    canChangeDeadline,
    deadlineActorContext: `${callerSystemId}:${r._wmkf_programdirector_value}`,
    // Triage state (S261, replaces `allowlisted`). `advancing` = the going-forward
    // pill; `setAside` rows only appear when includeSetAside.
    triageStatus,
    advancing: triageStatus === TRIAGE_STATUS.ADVANCING,
    setAside: triageStatus === TRIAGE_STATUS.SET_ASIDE,
    reviewers: {
      ...counts,
      needed: REVIEWERS_NEEDED,
    },
    // Coarse work-remaining cue for the dashboard row. Richer per-stage state
    // (overdue, recommended-but-unenriched) lands with the Manage/Find panels.
    workRemaining: deriveWorkRemaining(counts),
    ...testRequestVisibilityDto(r),
    // Read model (plan C7): J27+ rows only, so earlier cycles' rows are unchanged.
    ...(stage ? { j27: j27DashboardDto(stage) } : {}),
    // Ask model PR 1: the session's system user is this request's lead PD (server-computed; no id sent).
    ...(stage ? { viewerIsLead: isLeadPd(r._wmkf_programdirector_value, callerSystemId) } : {}),
  };
}

function summarize(proposals, records) {
  const stages = { find: 0, invite: 0, awaiting: 0, review: 0, done: 0 };
  const countableIds = new Set(records
    .filter((record) => testRequestCountsAsOrdinary(record))
    .map((record) => record.akoya_requestid));
  const counted = proposals.filter((proposal) => countableIds.has(proposal.requestId));
  for (const p of counted) stages[p.workRemaining] = (stages[p.workRemaining] || 0) + 1;
  return { total: counted.length, stages };
}
