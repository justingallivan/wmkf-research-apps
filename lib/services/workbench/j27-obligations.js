/**
 * J27 ask model, Initial Assessment (ask model PR 1, invisible).
 *
 * Plan: docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md, sections 2 and 3.
 * Rules: docs/plans/J27_PD_ASK_MODEL_2026-12-08.md, sections 1 and 2, with the
 * owner's answers (D87, D88).
 *
 * Pure and importable by the browser: no I/O, no clock, no environment. The
 * list (`deriveJ27ForRow`) and the request page (`deriveJ27PageStage`) both
 * call `deriveJ27Obligations`, so the two cannot disagree.
 *
 * Three pieces:
 *   deriveJ27Obligations(input, stage)  standing, obligations, group, waiting state
 *   j27Capability(key, context)         may this viewer act here, mirroring the server guard
 *   projectJ27Obligation(...)           what the obligation is to this viewer
 *
 * Scope (owner, 2026-12-09): Initial Assessment only, and only `assign-lead`,
 * `recommend`, `write-rationale`, `record-drop-reason`, plus today's single
 * integrity tag (`review-integrity`, flagged and unreviewed). Screen-needed,
 * disposition and hold wait for the integrity plan. Nothing renders these
 * fields yet; PR 2 switches the list to them.
 *
 * Every fact is a read-model key `{ status, ... }`. `unavailable` makes only the
 * obligations that depend on it "cannot tell"; it never hides another.
 */
import { deriveRecorded, deriveOutcome } from './j27-read-model.js';

/** The six Phase I values the owner approved as closed in Dynamics (D87 (5)). */
export const J27_CLOSED_PHASE_I = Object.freeze([707510004, 100000001, 707510001, 707510002, 707510003, 682090001]);
const CLOSED_IN_DYNAMICS = new Set(J27_CLOSED_PHASE_I);

/**
 * Obligation keys in headline order (ask model 1.2): recovery first, then the
 * phase's own obligations by their completing event.
 *   accountable: who must see it done ('assigner' is outside the app, AkoyaGO)
 *   permitted:   who the server lets act
 *   countable:   may count in a personal badge at all (D88: assign-lead never does)
 */
export const J27_OBLIGATIONS = Object.freeze([
  { key: 'assign-lead', accountable: 'assigner', permitted: 'outside-app', countable: false },
  { key: 'record-drop-reason', accountable: 'lead-pd', permitted: 'staff', countable: true },
  { key: 'recommend', accountable: 'lead-pd', permitted: 'lead', countable: true },
  { key: 'write-rationale', accountable: 'lead-pd', permitted: 'lead-or-superuser', countable: true },
  { key: 'review-integrity', accountable: 'lead-pd', permitted: 'lead-or-superuser-with-integrity', countable: true },
].map(Object.freeze));
export const J27_OBLIGATION_KEYS = Object.freeze(J27_OBLIGATIONS.map((o) => o.key));
// The actions only the lead PD (or a superuser beside them) takes; these wait for a lead.
const LEAD_ONLY = new Set(['recommend', 'write-rationale', 'review-integrity']);

export const J27_ASK_GROUPS = Object.freeze(['owed', 'cannot-tell', 'waiting', 'closed']);
export const J27_WAITING_ON = Object.freeze(['integrity-screen', 'triage-meeting', 'chairs', 'cannot-tell']);
export const J27_PROJECTIONS = Object.freeze([
  'owedByMe', 'owedByMeNeedsHelp', 'canActForOther', 'owedByOther', 'unassigned', 'blockedHere',
]);

const statusOf = (input, name) => {
  const key = input?.[name];
  return key && typeof key === 'object' && typeof key.status === 'string' ? key : { status: 'not-loaded' };
};
const known = (key) => key.status === 'present' || key.status === 'absent' || key.status === 'stale';
const failed = (key) => key.status === 'unavailable' || key.status === 'not-loaded';

/**
 * Ask model 2.1: where the request stands. Outcome first, in the built
 * precedence; then the six closed-in-Dynamics values; then anything the model
 * does not recognise (an unmapped Phase I value, or a request status the
 * classifier cannot place), which stays open and raises nothing.
 */
export function deriveJ27Standing(request) {
  const recorded = deriveRecorded(request?.phaseIStatus ?? null, request?.phaseIStatusLabel ?? null);
  const outcome = deriveOutcome(request?.statusClass ?? null, recorded, request?.phaseIIStatus ?? null);
  const raw = { phaseIStatus: request?.phaseIStatus ?? null, phaseIStatusLabel: request?.phaseIStatusLabel ?? null };
  if (outcome !== 'none') return { key: outcome, closed: true, recognised: true, ...raw };
  if (recorded.unmapped && CLOSED_IN_DYNAMICS.has(request.phaseIStatus)) {
    return { key: 'closed-in-dynamics', closed: true, recognised: true, ...raw };
  }
  // A request status the classifier cannot place, or none at all (a sparse row), is not
  // recognised: never a confident standing that raises a personal obligation.
  if (recorded.unmapped || request?.statusClass === 'UNCLASSIFIED' || !request?.statusClass) {
    return { key: 'not-recognised', closed: false, recognised: false, ...raw };
  }
  if (recorded.chairsOutcome === 'invited') return { key: 'invited', closed: false, recognised: true, ...raw };
  if (recorded.chairsRecommendation === 'yes') return { key: 'recommended-invite', closed: false, recognised: true, ...raw };
  if (recorded.scoring === 'scored') return { key: 'scored', closed: false, recognised: true, ...raw };
  return { key: 'unscored', closed: false, recognised: true, ...raw };
}

/**
 * @param {object} input the read-model input (server tier 1, or the page's merge)
 * @param {object} stage `deriveJ27Stage(input)`
 * @returns {null | { standing, band, recommendation, previousLead, obligations, headline, group, waiting }}
 *   null outside Initial Assessment: every other phase keeps today's display.
 */
export function deriveJ27Obligations(input, stage) {
  if (!stage || stage.phase !== 'initial-assessment') return null;
  const standing = deriveJ27Standing(input?.request);
  const lead = statusOf(input, 'lead');
  const history = statusOf(input, 'recommendationHistory');
  const rationale = statusOf(input, 'rationale');
  const dropReason = statusOf(input, 'dropReason');
  const integrity = statusOf(input, 'integrity');
  const integrityJob = statusOf(input, 'integrityJob');
  const band = statusOf(input, 'band');

  // No lead → the lead's own actions are gated ("not yet: needs a lead").
  const leadAssigned = known(lead) ? lead.assigned === true : null;
  const gate = leadAssigned === false ? 'needs-lead' : null;
  const obligations = [];
  const raise = (key, { cannotTell = false } = {}) => {
    const meta = J27_OBLIGATIONS.find((o) => o.key === key);
    // Ask model 2.2: only the lead's own actions wait for a lead. Any staff may record a
    // drop reason (gate: none), so a closed row with no lead still owes it, unassigned.
    const leadOnly = LEAD_ONLY.has(key);
    obligations.push({
      key,
      accountable: key === 'assign-lead' ? 'assigner' : (leadAssigned === false ? null : meta.accountable),
      permitted: meta.permitted,
      gate: leadOnly ? gate : null,
      open: true,
      // An unknown lead (never expected: it rides the request read) makes only the lead's own actions unknown.
      cannotTell: cannotTell || (leadOnly && leadAssigned === null),
      countable: meta.countable,
    });
  };

  if (standing.recognised) {
    // assign-lead: the request is open and has no lead PD (D88: counts in no badge).
    if (!standing.closed && leadAssigned === false) raise('assign-lead');
    // record-drop-reason: owed although the request is closed (ask model 2.2).
    if (standing.key === 'not-scored' || standing.key === 'not-recommended') {
      if (failed(dropReason)) raise('record-drop-reason', { cannotTell: true });
      else if (dropReason.status === 'present' && dropReason.value == null) raise('record-drop-reason');
    }
    if (!standing.closed) {
      // recommend: unset or Scored, and the current lead has no recommendation row.
      // A not-provisioned field never removes it (ask model 1.2); capability says so.
      if (standing.key === 'unscored' || standing.key === 'scored') {
        if (failed(history)) raise('recommend', { cannotTell: true });
        else if (history.status === 'present' && !history.lead) raise('recommend');
      }
      // write-rationale: Recommended Invite (or Invited) and the rationale is empty.
      if (standing.key === 'recommended-invite' || standing.key === 'invited') {
        // Not provisioned: the column was not read for this row, so whether it is
        // empty is not known; never claim either way.
        if (failed(rationale) || rationale.status === 'not-provisioned') raise('write-rationale', { cannotTell: true });
        else if (rationale.status === 'absent') raise('write-rationale');
      }
      // Today's single integrity tag, unchanged: the latest screening is flagged and has no review.
      if (failed(integrity)) raise('review-integrity', { cannotTell: true });
      else if (stage.taskKeys?.includes('review-integrity')) raise('review-integrity');
    }
  }

  const live = obligations.filter((o) => !o.gate && !o.cannotTell);
  const headline = live[0]?.key ?? null;
  let group;
  if (live.length) group = 'owed';
  else if (!standing.recognised || obligations.some((o) => o.cannotTell)) group = 'cannot-tell';
  else if (standing.closed) group = 'closed';
  else group = 'waiting';

  let waiting = null;
  if (group === 'waiting') {
    const jobState = integrityJob.status === 'present' ? integrityJob.jobState : null;
    // The job outranks the other waiting states, so a failed job read leaves the
    // waiting reason unknown rather than naming the next one.
    if (failed(integrityJob)) waiting = 'cannot-tell';
    else if (jobState === 'queued' || jobState === 'running') waiting = 'integrity-screen';
    else if (standing.key === 'unscored' || standing.key === 'scored') waiting = 'triage-meeting';
    else if (standing.key === 'recommended-invite') waiting = 'chairs';
  }

  return {
    standing,
    band: band.status === 'present' ? pick(band, ['band', 'reason', 'placed', 'recommendationChanged'])
      : band.status === 'absent' ? null : 'unknown',
    recommendation: history.status === 'present' ? history.lead : 'unknown',
    previousLead: history.status === 'present' ? history.previousLead : 'unknown',
    // PR 2: the drop reason's value for the closed chip ("Not Scored: Feasibility").
    dropReason: dropReason.status === 'present' ? (dropReason.value ?? null) : (failed(dropReason) ? 'unknown' : null),
    // PR 2: the two per-request facts j27Capability reads, so the list (which never
    // receives `input`) and the request page project obligations the same way.
    capabilityInput: { admission: statusOf(input, 'admission'), integrityRehearsal: statusOf(input, 'integrityRehearsal') },
    obligations,
    headline,
    group,
    waiting,
  };
}

function pick(object, keys) {
  return Object.fromEntries(keys.map((k) => [k, object[k] ?? null]));
}

/**
 * Whether this viewer may act on an obligation on this site, mirroring the
 * server guard of the action (plan section 2, capability table). Display only:
 * every write keeps its own server checks.
 *
 * @param {string} key an obligation key
 * @param {{ input: object, standing: object, viewer: object, closing?: boolean }} context
 *   viewer: { isLead, superuser, mapped, integrityScreener, rationaleFieldReady, impersonation }
 *   (`integrityScreener` null when the grant read failed). `closing` is a running
 *   close, which PR 1 does not read (plan section 2: accepted, not hidden).
 * @returns {{ can: boolean, reason: string|null, blockedHere: boolean, cannotTell: boolean }}
 */
export function j27Capability(key, { input, standing, viewer, closing = false } = {}) {
  const v = viewer || {};
  const yes = { can: true, reason: null, blockedHere: false, cannotTell: false };
  const site = (reason) => ({ can: false, reason, blockedHere: true, cannotTell: false });
  const unknown = (reason) => ({ can: false, reason, blockedHere: false, cannotTell: true });
  const person = (reason) => ({ can: false, reason, blockedHere: false, cannotTell: false });
  const admission = statusOf(input, 'admission');
  const admitted = () => {
    if (admission.status !== 'present') return unknown('admission-unknown');
    if (admission.value === 'cannot-tell') return unknown('admission-unknown');
    if (admission.value !== 'admitted') return site('not-admitted');
    return null;
  };
  const staffField = () => {
    if (v.rationaleFieldReady !== true) return site('field-not-ready');
    return admitted();
  };
  switch (key) {
    case 'assign-lead':
      return person('outside-app');
    case 'recommend': {
      const s = staffField(); if (s) return s;
      if (!v.mapped) return person('not-mapped');
      if (!v.isLead) return person('not-lead');
      if (!['unscored', 'scored'].includes(standing?.key)) return person('decided');
      if (closing) return { can: false, reason: 'being-closed', blockedHere: true, cannotTell: false };
      return yes;
    }
    case 'write-rationale': {
      const s = staffField(); if (s) return s;
      if (!v.mapped) return person('not-mapped');
      if (v.impersonation !== true) return site('no-impersonation');
      if (!v.isLead && !v.superuser) return person('not-lead');
      if (!['scored', 'recommended-invite', 'invited', 'not-recommended', 'not-invited'].includes(standing?.key)) return person('status');
      return yes;
    }
    case 'record-drop-reason': {
      const s = staffField(); if (s) return s;
      if (!v.mapped) return person('not-mapped');
      if (v.impersonation !== true) return site('no-impersonation');
      if (!['not-scored', 'not-recommended'].includes(standing?.key)) return person('status');
      return yes;
    }
    case 'review-integrity': {
      // review.js refuses a designated rehearsal request (409); integrity-service.js
      // requires a mapped system user before it considers lead or superuser.
      const rehearsal = statusOf(input, 'integrityRehearsal');
      if (rehearsal.status !== 'present') return unknown('rehearsal-unknown');
      if (rehearsal.value === true) return site('rehearsal-request');
      if (!v.mapped) return person('not-mapped');
      if (v.integrityScreener === null || v.integrityScreener === undefined) return unknown('integrity-access-unknown');
      if (v.integrityScreener !== true) return person('no-integrity-access');
      if (!v.isLead && !v.superuser) return person('not-lead');
      return yes;
    }
    default:
      return person('unknown-obligation');
  }
}

/**
 * Ask model 1.3: what one obligation is to this viewer. A site-level block
 * outranks a per-person limit. `counted` is the personal badge rule (D87 (2)):
 * accountable, permitted and able here, ungated, known, and countable (D88).
 */
export function projectJ27Obligation(obligation, { input, standing, viewer, closing = false } = {}) {
  const capability = j27Capability(obligation.key, { input, standing, viewer, closing });
  let projection;
  if (obligation.key === 'assign-lead' || obligation.accountable === null) projection = 'unassigned';
  else if (capability.blockedHere) projection = 'blockedHere';
  else if (viewer?.isLead) projection = capability.can ? 'owedByMe' : 'owedByMeNeedsHelp';
  else projection = capability.can ? 'canActForOther' : 'owedByOther';
  const counted = projection === 'owedByMe' && obligation.countable && !obligation.gate
    && !obligation.cannotTell && !capability.cannotTell;
  return { key: obligation.key, projection, counted, capability };
}
