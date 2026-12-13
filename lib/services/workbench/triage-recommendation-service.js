// @ts-check
/**
 * J27 triage recommendations (D83 (2), (9), (16), (19); slice 1).
 *
 * Before each triage meeting the lead Program Director recommends
 * "Save for now" or "Triage" with a reason. The recommendation is Postgres
 * working state (migration 114, `triage_recommendations`); it never writes
 * Dataverse. A meeting confirms dispositions later (slice 2).
 *
 * Slice 1 admits only the request's lead PD (`_wmkf_programdirector_value`,
 * compared with the caller's session-derived system-user id). PDs who ask to
 * read a proposal (D83 (7)) are not built yet; the table is keyed per PD so
 * they can be added without a schema change.
 */
import { withTriageRequestLock } from './triage-request-lock';
import { sql } from '@vercel/postgres';
import { getById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { ServiceHttpError } from '../service-http-error';
import { deriveRecorded, isJ27ScopeCycle } from './j27-read-model';
import { OTHER_TRIAGE_REASON } from '../../../shared/config/triageReasons';
import {
  TRIAGE_NOTES_MAX_LENGTH,
  offeredTriageRecommendationReasons,
} from '../../../shared/config/triageRecommendationReasons';
import { liveTriageReasonValues } from './not-scored-reason-service';

const fail = (/** @type {string} */ message, /** @type {number} */ httpStatus) => {
  throw new ServiceHttpError(message, { httpStatus });
};
const lower = (/** @type {unknown} */ value) => (value ? String(value).toLowerCase() : null);
/** The Dataverse host this deployment reads: Preview and Production may share Postgres (migration 115). */
export function targetHost() {
  let host = null;
  try { host = new URL(String(process.env.DYNAMICS_URL || '')).hostname.toLowerCase(); } catch { host = null; }
  if (!host) fail('Recommendations are unavailable.', 503);
  return /** @type {string} */ (host);
}

/** @param {Record<string, any>} row */
function fromRow(row) {
  return {
    recommendation: row.recommendation,
    reason: row.reason === null || row.reason === undefined ? null : Number(row.reason),
    notes: row.notes ?? '',
    updatedAt: row.updated_at || null,
  };
}

/** @param {string} requestId */
async function readRequest(requestId) {
  const row = await getById(requestId, {
    select: 'akoya_requestid,_wmkf_programdirector_value,wmkf_phaseistatus',
    expand: linkedCycleExpand(),
  }).catch((error) => { if (isDataverseRecordNotFound(error)) return null; throw error; });
  if (!row?.akoya_requestid || !isJ27ScopeCycle(linkedCycleCode(row))) fail('Request not found.', 404);
  return /** @type {Record<string, any>} */ (row);
}

/**
 * The recorded scoring decision that ends recommending, or null while it is open
 * (unset or Scored, the proposals a triage meeting still places). An unmapped
 * status counts as decided, so the block fails closed.
 * @param {Record<string, any>} row
 * @returns {string|null}
 */
function decidedLabel(row) {
  const recorded = deriveRecorded(row.wmkf_phaseistatus ?? null);
  if (!recorded.unmapped && (recorded.scoring === 'unset' || recorded.scoring === 'scored')) return null;
  return recorded.label || 'Decision recorded';
}

/**
 * @param {string} requestId
 * @param {string} pdId
 */
async function readRecommendation(requestId, pdId) {
  const result = await sql`
    SELECT recommendation, reason, notes, updated_at FROM triage_recommendations
     WHERE target_host = ${targetHost()} AND request_id = ${requestId} AND pd_systemuser_id = ${pdId}
  `;
  return result.rows[0] ? fromRow(result.rows[0]) : null;
}

/**
 * The lead PD's recommendation for one request, and whether the caller may set it.
 * @param {{ requestId: string, actor: string|null }} args
 */
export async function getTriageRecommendation({ requestId, actor }) {
  const row = await readRequest(requestId);
  const lead = lower(row._wmkf_programdirector_value);
  const decided = decidedLabel(row);
  const viewerIsLead = Boolean(lead && actor && lead === lower(actor));
  return {
    hasLeadPd: Boolean(lead),
    viewerIsLead,
    leadName: lead ? row._wmkf_programdirector_value_formatted || null : null,
    canRecommend: !decided && viewerIsLead,
    decided,
    recommendation: lead ? await readRecommendation(requestId, lead) : null,
    reasons: offeredTriageRecommendationReasons(await liveTriageReasonValues()),
    notesMaxLength: TRIAGE_NOTES_MAX_LENGTH,
  };
}

// Both checks use the same live manifest lease and rolling-deploy placement claim.
const liveClose = `(EXISTS (
  SELECT 1 FROM triage_close_items i JOIN triage_close_runs r USING (run_id)
   WHERE r.target_host = $1 AND i.request_id = $2 AND i.state = 'attempting'
     AND i.attempt_at >= statement_timestamp() - INTERVAL '5 minutes'
) OR EXISTS (
  SELECT 1 FROM triage_placements p
   WHERE p.target_host = $1 AND p.request_id = $2 AND p.closing_run IS NOT NULL
     AND p.closing_at >= statement_timestamp() - INTERVAL '5 minutes'
))`;

/**
 * Save the caller's recommendation. Slice 1: the lead PD only.
 * `beforeWrite` re-checks phase admission immediately before the write, as the
 * route's other editors do (Codex review of slice 1).
 * @param {{ requestId: string, actor: string|null, recommendation: unknown, reason?: unknown, notes?: unknown, beforeWrite: () => Promise<void> }} args
 */
export async function saveTriageRecommendation({ requestId, actor, recommendation, reason, notes, beforeWrite }) {
  if (typeof beforeWrite !== 'function') throw new TypeError('beforeWrite is required');
  if (recommendation !== 'save' && recommendation !== 'triage') fail('Choose Save for now or Triage.', 400);
  let storedReason = null;
  let storedNotes = null;
  if (recommendation === 'triage') {
    const offered = offeredTriageRecommendationReasons(await liveTriageReasonValues());
    if (!offered.some((option) => option.value === reason)) fail('Choose a triage reason.', 400);
    storedReason = /** @type {number} */ (reason);
    if (storedReason === OTHER_TRIAGE_REASON) {
      if (typeof notes !== 'string' || !notes.trim() || notes.length > TRIAGE_NOTES_MAX_LENGTH) {
        fail(`Explain Other in up to ${TRIAGE_NOTES_MAX_LENGTH} characters.`, 400);
      }
      storedNotes = /** @type {string} */ (notes).trim();
    } else if (notes !== undefined && notes !== null && notes !== '') {
      fail('An explanation is only saved with Other.', 400);
    }
  } else if ((reason !== undefined && reason !== null) || (notes !== undefined && notes !== null && notes !== '')) {
    fail('Save for now takes no reason.', 400);
  }

  const id = requestId.trim().toLowerCase();
  const row = await readRequest(id);
  const lead = lower(row._wmkf_programdirector_value);
  if (!lead || !actor || lead !== lower(actor)) {
    fail('Only the lead Program Director can recommend for this proposal.', 403);
  }
  if (decidedLabel(row)) fail('A decision is recorded for this proposal, so the recommendation can no longer change.', 409);
  const host = targetHost();
  await beforeWrite();
  const precheck = await sql.query(
    `SELECT statement_timestamp()::text AS checked_at, ${liveClose} AS closing`,
    [host, id],
  );
  const busyMessage = 'This proposal is being closed. Wait before changing its recommendation.';
  if (precheck.rows[0].closing) fail(busyMessage, 409);
  const current = await readRequest(id);
  const decidedMessage = 'A decision is recorded for this proposal, so the recommendation can no longer change.';
  if (decidedLabel(current)) fail(decidedMessage, 409);
  if (lower(current._wmkf_programdirector_value) !== lead) fail('The lead Program Director changed. Reload the proposal.', 409);
  const saved = await withTriageRequestLock(host, id, async (client) => {
    const guard = await client.query(
      `SELECT ${liveClose} AS closing,
              EXISTS (
                SELECT 1
                  FROM triage_close_items i
                  JOIN triage_close_runs r USING (run_id)
                 WHERE r.target_host = $1
                   AND i.request_id = $2
                   AND ((i.state = 'confirmed' AND i.target IN ('not-scored', 'chairs-yes', 'chairs-no'))
                     OR (i.state = 'failed' AND i.written_status IN (100000005, 707510005, 707510006)))
                   AND i.settled_at >= $3::timestamptz
              ) AS closed_not_scored`,
      [host, id, precheck.rows[0].checked_at],
    );
    if (guard.rows[0].closing) fail(busyMessage, 409);
    if (guard.rows[0].closed_not_scored) fail(decidedMessage, 409);
    return client.query(
      `INSERT INTO triage_recommendations (
         target_host, request_id, pd_systemuser_id, recommendation, reason, notes, updated_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         GREATEST(
           statement_timestamp(),
           COALESCE(
             (SELECT placed_at + INTERVAL '1 millisecond'
                FROM triage_placements
               WHERE target_host = $1 AND request_id = $2),
             '-infinity'::timestamptz
           )
         )
       )
       ON CONFLICT (target_host, request_id, pd_systemuser_id) DO UPDATE
         SET recommendation = EXCLUDED.recommendation,
             reason = EXCLUDED.reason,
             notes = EXCLUDED.notes,
             updated_at = EXCLUDED.updated_at
       RETURNING recommendation, reason, notes, updated_at`,
      [host, id, lead, recommendation, storedReason, storedNotes],
    );
  });
  return fromRow(saved.rows[0]);
}

/**
 * Lead PD recommendations for many requests (queue column and the lead PD task).
 * @param {{ requestId: string, leadPdId: string|null }[]} items
 * @returns {Promise<Map<string, ReturnType<typeof fromRow>>>} keyed by lower-case request id
 */
export async function listLeadRecommendations(items) {
  const pairs = items
    .map((item) => ({ requestId: lower(item.requestId), leadPdId: lower(item.leadPdId) }))
    .filter((item) => item.requestId && item.leadPdId);
  /** @type {Map<string, ReturnType<typeof fromRow>>} */
  const byRequest = new Map();
  if (!pairs.length) return byRequest;
  const result = await sql.query(
    `SELECT r.request_id, r.recommendation, r.reason, r.notes, r.updated_at
       FROM triage_recommendations r
       JOIN unnest($1::uuid[], $2::uuid[]) AS p(request_id, pd_id)
         ON r.request_id = p.request_id AND r.pd_systemuser_id = p.pd_id
      WHERE r.target_host = $3`,
    [pairs.map((item) => item.requestId), pairs.map((item) => item.leadPdId), targetHost()],
  );
  for (const row of result.rows) byRequest.set(String(row.request_id).toLowerCase(), fromRow(row));
  return byRequest;
}

/**
 * Every PD's recommendation for many requests, for the J27 read model
 * (`loadJ27Facts`): request id → (PD id → recommendation), all ids lower-case.
 * @param {string[]} requestIds
 */
export async function listRecommendationsByRequest(requestIds) {
  /** @type {Map<string, Map<string, ReturnType<typeof fromRow>>>} */
  const byRequest = new Map();
  const ids = [...new Set(requestIds.map(lower).filter(Boolean))];
  if (!ids.length) return byRequest;
  const result = await sql.query(
    `SELECT request_id, pd_systemuser_id, recommendation, reason, notes, updated_at
       FROM triage_recommendations WHERE target_host = $2 AND request_id = ANY($1::uuid[])`,
    [ids, targetHost()],
  );
  for (const row of result.rows) {
    const id = String(row.request_id).toLowerCase();
    if (!byRequest.has(id)) byRequest.set(id, new Map());
    /** @type {Map<string, any>} */ (byRequest.get(id)).set(String(row.pd_systemuser_id).toLowerCase(), fromRow(row));
  }
  return byRequest;
}

/**
 * Stored meeting placements for many requests, for the J27 read model's band
 * (ask model PR 1): request id → `{ band, reason, notes, placedAt }`, ids
 * lower-case. A request with no placement is absent. Rejects on a failed read;
 * the caller marks only the band unavailable. `placed_by` is not returned.
 * @param {string[]} requestIds
 */
export async function listTriagePlacementsByRequest(requestIds) {
  /** @type {Map<string, { band: string, reason: number|null, notes: string, placedAt: any }>} */
  const byRequest = new Map();
  const ids = [...new Set(requestIds.map(lower).filter(Boolean))];
  if (!ids.length) return byRequest;
  const result = await sql.query(
    `SELECT request_id, band, reason, notes, placed_at
       FROM triage_placements WHERE target_host = $2 AND request_id = ANY($1::uuid[])`,
    [ids, targetHost()],
  );
  for (const row of result.rows) {
    byRequest.set(String(row.request_id).toLowerCase(), {
      band: row.band,
      reason: row.reason === null || row.reason === undefined ? null : Number(row.reason),
      notes: row.notes ?? '',
      placedAt: row.placed_at || null,
    });
  }
  return byRequest;
}
