// @ts-check
/**
 * Shared per-request reviewer rollup — the LIGHTWEIGHT count path over
 * `wmkf_appreviewersuggestion` (active or declined + not applicant-excluded),
 * with NO person/researcher fan-out. Active lifecycle counts retain their
 * selected-only semantics; the nested `progress` object adds mutually exclusive
 * dashboard buckets and includes archived declines.
 *
 * Used by two surfaces:
 *   - the tier-2 dashboard (`fetchReviewerRollup` over a whole cycle's requests)
 *   - the per-request Overview tab, via `/api/workbench/reviewer-rollup` (one id)
 *
 * Extracted from `pages/api/workbench/dashboard.js` (S260, Codex review) so the
 * Overview tab — now the default landing tab — counts reviewer stages without
 * pulling the heavy `/api/review-manager/reviewers` payload (which fans out to
 * person/researcher lookups just to build full reviewer objects).
 */

import { RESPONSE_TYPE_MAP, findForRollup } from '../dataverse/adapters/reviewer-suggestion';
import { TERMINAL_REVIEW_STATUS_VALUES } from '../../shared/config/reviewerStatus.js';
import { chunk as chunked, mapBounded } from '../utils/chunk.js';

// withdrew / released — the post-acceptance terminal review statuses written by
// `terminal-transition`. Browser-safe config import (no Dataverse service graph).
const TERMINAL_REVIEW_STATUS_VALUE_SET = new Set(Object.values(TERMINAL_REVIEW_STATUS_VALUES));

/**
 * Per-request reviewer stage counts.
 * @typedef {{total:number, accepted:number, pending:number, released:number, declined:number, uninvited:number}} ReviewerProgress
 * @typedef {{candidates:number, invited:number, accepted:number, declined:number, held:number, received:number, completed:number, outstanding:number, progress:ReviewerProgress}} Counts
 */

/**
 * The stage cue `deriveWorkRemaining` can return. This union is the #15
 * exhaustiveness anchor (docs/TYPESCRIPT_OPTION_ASSESSMENT.md §5): every arm of
 * `deriveWorkRemaining` must return a member of it, and `WORK_REMAINING_LABEL`
 * is typed `Record<WorkRemaining, string>` so a stage added to one without the
 * other fails `tsc` — the compile-time form of the check:status-enum-parity
 * producer↔consumer guard. NOTE: `held` is deliberately absent (retired S279).
 * @typedef {'find'|'invite'|'awaiting'|'review'|'done'} WorkRemaining
 */

export const REVIEW_STATUS_COMPLETE = 100000004;
export const REVIEWERS_NEEDED = 3; // confirmed-reviewer invariant; 5 slots are over-invite buffer
// Chunk reads in flight at once. Measured 2026-11-13 over 300 Research
// requests: 12 sequential chunks took 1.6-2.0 s and set the cycle page's pace;
// the J27 reads at 4 took about 0.45 s (scripts/time-j27-large-reads.cjs).
export const ROLLUP_READ_CONCURRENCY = 4;

/** @returns {Counts} */
export const emptyCounts = () => ({
  candidates: 0,
  invited: 0,
  accepted: 0,
  declined: 0,
  held: 0,
  received: 0,
  completed: 0,
  outstanding: 0,
  progress: {
    total: 0, accepted: 0, pending: 0, released: 0, declined: 0, uninvited: 0,
  },
});

/**
 * Per-request reviewer counts keyed by request GUID. Chunked OR-chain at 25,
 * up to `ROLLUP_READ_CONCURRENCY` chunks at a time, counted in chunk order; a
 * failed chunk fails the rollup and starts no further chunk.
 * `queryAllRecords` paginates (`queryRecords` silently caps top at 100).
 * @param {string[]} requestIds - Dataverse request GUIDs (server-derived OR
 *   GUID-validated at the route edge before calling this).
 * @returns {Promise<Record<string, Counts>>}
 */
export async function fetchReviewerRollup(requestIds) {
  if (!requestIds || requestIds.length === 0) return {};
  /** @type {Record<string, Counts>} */
  const out = {};
  const CHUNK = 25;
  const chunkRecords = await mapBounded(
    chunked(requestIds, CHUNK),
    /** @param {string[]} chunk */
    (chunk) => findForRollup(chunk.map((id) => `_wmkf_request_value eq ${id}`).join(' or ')),
    ROLLUP_READ_CONCURRENCY,
  );
  for (const records of chunkRecords) {
    for (const s of records) {
      const rid = s._wmkf_request_value;
      if (!rid) continue;
      const o = out[rid] || (out[rid] = emptyCounts());
      const selected = s.wmkf_selected === true;
      const invited = s.wmkf_invited === true || !!s.wmkf_emailsentat;
      const declined = s.wmkf_declined === true || s.wmkf_responsetype === RESPONSE_TYPE_MAP.declined;
      const accepted = !declined
        && (s.wmkf_accepted === true || s.wmkf_responsetype === RESPONSE_TYPE_MAP.accepted);

      // Existing stage counts remain active-pool-only so archived declines cannot
      // change the dashboard's workRemaining/needs-reviewers behavior.
      if (selected) {
        o.candidates += 1;
        if (invited) o.invited += 1;
        if (accepted) o.accepted += 1;
      }
      if (declined) o.declined += 1;

      // A row whose engagement ENDED without a decline: the PD released it as no
      // longer needed / closed it out as no-response (`wmkf_responsetype`), or it
      // reached a terminal review status post-acceptance (`terminal-transition`).
      // None of those writes archive the row (`wmkf_selected` stays true) and none
      // set `wmkf_declined`, so without this the released row keeps rendering as
      // `pending` — and a post-acceptance withdrawal keeps rendering as `accepted`
      // (S406, owner report on request 1002959). `held` is deliberately NOT here:
      // it is retired and still routes the reviewer to the accept form, so it
      // remains 'awaiting' (see the `held` note below).
      // Revoking an unanswered invitation ends the wait, not an accepted commitment.
      const revokedInvite = invited && !accepted && !s.wmkf_reviewreceivedat && s.wmkf_externaltokenrevoked === true;
      const released = revokedInvite || s.wmkf_responsetype === RESPONSE_TYPE_MAP.withdrawn_sufficient
        || s.wmkf_responsetype === RESPONSE_TYPE_MAP.no_response
        || TERMINAL_REVIEW_STATUS_VALUE_SET.has(s.wmkf_reviewstatus);

      // Progress buckets are exclusive, with decline taking precedence over an
      // inconsistent accepted+declined legacy row. Every queried row lands once.
      o.progress.total += 1;
      if (declined) o.progress.declined += 1;
      else if (released) o.progress.released += 1;
      else if (accepted) o.progress.accepted += 1;
      else if (invited) o.progress.pending += 1;
      else o.progress.uninvited += 1;
      // `held` is a RETIRED response type — the hold/finalize step was removed (S279);
      // the enum is kept only for read-safety. A historical held row is also counted in
      // `invited`, so it surfaces as 'awaiting' (it routes to the accept form). The
      // distinct count is retained just to read such rows without breaking.
      if (selected && s.wmkf_responsetype === RESPONSE_TYPE_MAP.held) o.held += 1;
      // A report can be available to staff before the engagement is closed.
      if (selected && s.wmkf_reviewreceivedat) o.received += 1;
      if (selected && s.wmkf_reviewstatus === REVIEW_STATUS_COMPLETE) o.completed += 1;
      // A review still owed: an active reviewer who accepted, was not released,
      // and has returned nothing. Counted per reviewer because the totals above
      // cannot be subtracted to get it: `accepted` keeps a released reviewer and
      // `received` keeps that reviewer's report (J27 cycle page build plan, slice 2).
      if (selected && accepted && !released && !s.wmkf_reviewreceivedat) o.outstanding += 1;
    }
  }
  return out;
}

/**
 * Single-word stage cue, computed from the rollup counts:
 *   find    — fewer candidates than needed reviewers
 *   invite  — candidates exist but none/too-few invited
 *   awaiting — invited, still short of enough acceptances
 *   review  — enough accepted, reviews not all in
 *   done    — enough completed
 * @param {Counts} c
 * @returns {WorkRemaining}
 */
export function deriveWorkRemaining(c) {
  if (c.completed >= REVIEWERS_NEEDED) return 'done';
  if (c.accepted >= REVIEWERS_NEEDED) return 'review';
  // `held` is retired (S279): a historical held row is also counted in `invited`, so it
  // falls through to 'awaiting' here — it still needs the reviewer to accept.
  if (c.invited > 0) return 'awaiting';
  if (c.candidates > 0) return 'invite';
  return 'find';
}

// Human "what next" label per workRemaining stage. CONSUMER of deriveWorkRemaining,
// parity-checked by check:status-enum-parity — every stage deriveWorkRemaining can
// return MUST have a label here (an unmapped stage would surface as an empty hint).
// The per-request endpoint returns the resolved string so the Overview tab needs no
// client-side stage enum. Typed Record<WorkRemaining,string>: a missing key (a new
// stage without a label) OR an extra key (a label whose stage was removed) fails tsc.
/** @type {Record<WorkRemaining, string>} */
export const WORK_REMAINING_LABEL = {
  find: 'No reviewer candidates yet — start finding reviewers.',
  invite: 'Candidates found — build the shortlist and send invitations.',
  awaiting: 'Invitations sent — awaiting reviewer responses.',
  review: 'Enough reviewers accepted — reviews in progress.',
  done: 'Enough reviews complete.',
};
