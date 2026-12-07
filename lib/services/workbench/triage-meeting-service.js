// @ts-check
/**
 * J27 triage meeting screen, slice 2a (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md;
 * D83 in docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md).
 *
 * Working state is Postgres (migration 116): the driver, each proposal's band,
 * and a permanent move log. Dataverse is written only by the close, which marks
 * every Below-the-line proposal Not Scored with its reason.
 *
 * Rows are the living Research proposals of a cycle: the Initial Assessment
 * selection (`selectTriageMeetingRecords`), admitted by the request page's phase
 * policy, whose recorded decision is still open (unset or Scored) and that have
 * no terminal outcome. Nothing about a proposal is copied from Dataverse.
 *
 * A row's band is its stored placement, otherwise its lead PD recommendation:
 * Triage → Below the line with that reason, anything else → Above the line.
 */
import { createHash, randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { getById, updateById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode } from '../../dataverse/adapters/operations-grant-cycle';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { ServiceHttpError } from '../service-http-error';
import { isGuid } from '../../utils/guid';
import { isConcreteEtag } from '../../utils/etag';
import {
  isTriageMeetingRow, loadTriageMeetingScope, proposalListQueryShape, selectTriageMeetingRecords,
} from './dashboard-service';
import { deriveOutcome, deriveRecorded, isJ27ScopeCycle } from './j27-read-model';
import { j27RequestInput } from './j27-read-model-inputs';
import { loadPhaseAdmission, resolvePhaseAdmission } from './phase-admission';
import { getReasonMetadata } from './not-scored-reason-service';
import { listLeadRecommendations, targetHost } from './triage-recommendation-service';
import {
  classifyTestRequestSnapshot, testRequestCountsAsOrdinary, testRequestIsolationEnabled, testRequestVisibilityDto,
} from '../test-requests/isolation';
import { requestInstitution } from '../../../shared/utils/institution';
import { SCORING_STATUS, isScoringEditable } from '../../../shared/config/j27Scoring';
import { OTHER_TRIAGE_REASON } from '../../../shared/config/triageReasons';
import {
  TRIAGE_RECOMMENDATION_REASONS,
  TRIAGE_NOTES_MAX_LENGTH,
} from '../../../shared/config/triageRecommendationReasons';

export const TRIAGE_BANDS = Object.freeze(['above', 'bubble', 'below']);
/** A close is real (ordinary proposals only) or a rehearsal (test requests only). */
export const CLOSE_SCOPES = Object.freeze(['real', 'rehearsal']);
export const CLOSE_BATCH_SIZE = 20;
const CONFIRMED_MAX = 2000;

const fail = (/** @type {string} */ message, /** @type {number} */ httpStatus) => {
  throw new ServiceHttpError(message, { httpStatus });
};
const lower = (/** @type {unknown} */ value) => (value ? String(value).toLowerCase() : null);

/** @param {unknown} cycleCode */
function requireCycle(cycleCode) {
  if (typeof cycleCode !== 'string' || !isJ27ScopeCycle(cycleCode)) fail('Choose a 2027 or later cycle.', 400);
  return /** @type {string} */ (cycleCode);
}

/**
 * Living: the recorded decision is still open and nothing has ended the proposal.
 * @param {Record<string, any>} row a Dataverse request row
 */
export function isLivingRow(row) {
  const input = j27RequestInput(row);
  const recorded = deriveRecorded(input.phaseIStatus, input.phaseIStatusLabel);
  if (recorded.unmapped || !['unset', 'scored'].includes(recorded.scoring)) return false;
  return deriveOutcome(input.statusClass, recorded, input.phaseIIStatus) === 'none';
}

/**
 * Where a proposal sits (plan "Which proposals, and where they start").
 * @param {{ band: string, reason: number|null, notes: string|null, placed_at?: any }|null|undefined} placement
 * @param {{ recommendation: string, reason: number|null, notes: string, updatedAt: any }|null|undefined} recommendation
 */
export function deriveBand(placement, recommendation) {
  if (placement) {
    const changed = Boolean(recommendation?.updatedAt && placement.placed_at
      && new Date(recommendation.updatedAt).getTime() > new Date(placement.placed_at).getTime());
    return {
      band: placement.band,
      reason: placement.reason === null || placement.reason === undefined ? null : Number(placement.reason),
      notes: placement.notes ?? '',
      placed: true,
      recommendationChanged: changed,
    };
  }
  if (recommendation?.recommendation === 'triage') {
    return { band: 'below', reason: recommendation.reason, notes: recommendation.notes || '', placed: false, recommendationChanged: false };
  }
  return { band: 'above', reason: null, notes: '', placed: false, recommendationChanged: false };
}

/**
 * A short fingerprint of a Below-the-line disposition as the driver is shown it:
 * reason, Other notes, and whether the proposal is already Scored. The close
 * confirmation sends these back, so a disposition or Scored state that changed
 * after confirmation is skipped, never applied, and the payload stays small.
 * @param {{ reason: number|null, notes?: string|null, scored: boolean }} disposition
 */
export function closeKey({ reason, notes, scored }) {
  const text = `${reason ?? ''}|${reason === OTHER_TRIAGE_REASON ? notes || '' : ''}|${scored ? 1 : 0}`;
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/**
 * Is a request in this close's scope? Positive classification only: a real close
 * takes ordinary requests, a rehearsal close takes test requests, and anything the
 * classifier cannot place (anomaly, unknown) is in neither.
 * @param {Record<string, any>} row a Dataverse request row read with the isolation fields
 * @param {'real'|'rehearsal'} scope
 */
export function inCloseScope(row, scope) {
  const { kind } = classifyTestRequestSnapshot(row);
  return scope === 'real' ? kind === 'ordinary' : scope === 'rehearsal' && kind === 'synthetic';
}

/**
 * The cycle's living, admitted rows with their bands. One Dataverse list read,
 * one rollout read and two Postgres reads.
 * @param {string} cycleCode
 */
async function loadMeetingRows(cycleCode) {
  const host = targetHost();
  const [records, admission] = await Promise.all([
    selectTriageMeetingRecords({ cycleCode }),
    loadPhaseAdmission(),
  ]);
  const living = records.filter((row) => linkedCycleCode(row) === cycleCode
    && admission(row.akoya_requestid, cycleCode) && isLivingRow(row));
  const ids = living.map((row) => lower(row.akoya_requestid));
  const [placements, recommendations] = await Promise.all([
    ids.length
      ? sql.query(
        `SELECT request_id, band, reason, notes, placed_at FROM triage_placements
          WHERE target_host = $1 AND request_id = ANY($2::uuid[])`,
        [host, ids],
      )
      : { rows: [] },
    listLeadRecommendations(living.map((row) => ({ requestId: row.akoya_requestid, leadPdId: row._wmkf_programdirector_value }))),
  ]);
  const byRequest = new Map(placements.rows.map((p) => [String(p.request_id).toLowerCase(), p]));
  return living.map((row) => {
    const id = /** @type {string} */ (lower(row.akoya_requestid));
    const recommendation = recommendations.get(id) || null;
    return {
      row,
      requestId: id,
      leadPdId: lower(row._wmkf_programdirector_value),
      recommendation,
      ...deriveBand(byRequest.get(id), recommendation),
    };
  });
}

/** @param {Awaited<ReturnType<typeof loadMeetingRows>>[number]} item */
function rowDto(item) {
  const { row } = item;
  return {
    requestId: item.requestId,
    requestNumber: row.akoya_requestnum || null,
    title: row.akoya_title || null,
    institution: requestInstitution(row),
    primaryField: row._wmkf_programareaserved_value_formatted || null,
    leadPd: row._wmkf_programdirector_value_formatted || null,
    band: item.band,
    reason: item.reason,
    notes: item.notes,
    noRecommendation: !item.recommendation,
    recommendationChanged: item.recommendationChanged,
    recommendedReason: item.recommendation?.recommendation === 'triage' ? item.recommendation.reason : null,
    recommendedNotes: item.recommendation?.recommendation === 'triage' ? item.recommendation.notes || '' : '',
    scored: row.wmkf_phaseistatus === SCORING_STATUS.yes,
    closeKey: item.band === 'below'
      ? closeKey({ reason: item.reason, notes: item.notes, scored: row.wmkf_phaseistatus === SCORING_STATUS.yes })
      : null,
    countsAsOrdinary: testRequestCountsAsOrdinary(row),
    // Which close may mark this row, from the same classifier the close enforces:
    // 'real', 'rehearsal', or null (test status unreadable, or markers off).
    closeScope: !testRequestIsolationEnabled() ? null
      : inCloseScope(row, 'real') ? 'real' : inCloseScope(row, 'rehearsal') ? 'rehearsal' : null,
    ...testRequestVisibilityDto(row),
  };
}

/**
 * The polling version: the latest log entry, the driver, and the latest
 * recommendation save. The browser refetches the full state only when it changes.
 * @param {string} cycleCode
 */
export async function getMeetingVersion(cycleCode) {
  const cycle = requireCycle(cycleCode);
  const host = targetHost();
  const result = await sql.query(
    `SELECT (SELECT max(id) FROM triage_moves WHERE target_host = $1 AND cycle_code = $2) AS move_id,
            (SELECT driver_systemuser_id FROM triage_meeting_driver WHERE target_host = $1 AND cycle_code = $2) AS driver_id,
            (SELECT max(updated_at) FROM triage_recommendations WHERE target_host = $1) AS recommended_at`,
    [host, cycle],
  );
  const v = result.rows[0] || {};
  const at = v.recommended_at ? new Date(v.recommended_at).toISOString() : '';
  return `${v.move_id ?? 0}:${lower(v.driver_id) ?? ''}:${at}`;
}

/** @param {string} host @param {string} cycle */
async function readDriver(host, cycle) {
  const result = await sql.query(
    `SELECT driver_systemuser_id, driver_name, since FROM triage_meeting_driver
      WHERE target_host = $1 AND cycle_code = $2`,
    [host, cycle],
  );
  const d = result.rows[0];
  return d ? { id: lower(d.driver_systemuser_id), name: d.driver_name || null, since: d.since || null } : null;
}

/**
 * The meeting screen's state.
 * @param {{ cycleCode: unknown, actor: string|null }} args
 */
export async function getMeetingState({ cycleCode, actor }) {
  const cycle = requireCycle(cycleCode);
  const host = targetHost();
  const [items, driver, version] = await Promise.all([
    loadMeetingRows(cycle),
    readDriver(host, cycle),
    getMeetingVersion(cycle),
  ]);
  return {
    cycleCode: cycle,
    version,
    driver,
    isDriver: Boolean(driver && actor && driver.id === lower(actor)),
    reasons: TRIAGE_RECOMMENDATION_REASONS,
    notesMaxLength: TRIAGE_NOTES_MAX_LENGTH,
    rows: items.map(rowDto).sort((a, b) => String(a.requestNumber).localeCompare(String(b.requestNumber))),
  };
}

/**
 * Anyone with Workbench access takes over the meeting; logged.
 * @param {{ cycleCode: unknown, actor: string, actorName: string|null }} args
 */
export async function takeOverMeeting({ cycleCode, actor, actorName }) {
  const cycle = requireCycle(cycleCode);
  const host = targetHost();
  await sql.query(
    `WITH d AS (
       INSERT INTO triage_meeting_driver (target_host, cycle_code, driver_systemuser_id, driver_name, since)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (target_host, cycle_code) DO UPDATE
         SET driver_systemuser_id = EXCLUDED.driver_systemuser_id, driver_name = EXCLUDED.driver_name, since = NOW()
       RETURNING 1
     )
     INSERT INTO triage_moves (target_host, cycle_code, action, actor_systemuser_id, actor_name)
     SELECT $1, $2, 'take-over', $3, $4 FROM d`,
    [host, cycle, lower(actor), actorName],
  );
  return readDriver(host, cycle);
}

/**
 * Validate a move's reason: only Below the line carries one, from the five.
 * @param {string} to @param {unknown} reason @param {unknown} notes
 */
function moveReason(to, reason, notes) {
  if (to !== 'below') {
    if ((reason !== undefined && reason !== null) || (notes !== undefined && notes !== null && notes !== '')) {
      fail('Only Below the line takes a reason.', 400);
    }
    return { reason: null, notes: null };
  }
  if (!TRIAGE_RECOMMENDATION_REASONS.some((option) => option.value === reason)) fail('Choose a triage reason.', 400);
  if (reason === OTHER_TRIAGE_REASON) {
    if (typeof notes !== 'string' || !notes.trim() || notes.length > TRIAGE_NOTES_MAX_LENGTH) {
      fail(`Explain Other in up to ${TRIAGE_NOTES_MAX_LENGTH} characters.`, 400);
    }
    return { reason: /** @type {number} */ (reason), notes: notes.trim() };
  }
  if (notes !== undefined && notes !== null && notes !== '') fail('An explanation is only saved with Other.', 400);
  return { reason: /** @type {number} */ (reason), notes: null };
}

/**
 * A fresh single-row read with the list's projection, so the membership
 * predicate sees the same fields (and the gated test-request marker) as the list.
 * @param {string} requestId
 */
export function meetingRequestQueryShape() {
  const shape = proposalListQueryShape();
  // The close compares the recorded reason when a proposal is already Not Scored.
  return { ...shape, select: [...new Set([...shape.select.split(','), 'wmkf_declinereason'])].join(',') };
}

/** @param {string} requestId */
async function readRequest(requestId) {
  return getById(requestId, meetingRequestQueryShape())
    .catch((error) => { if (isDataverseRecordNotFound(error)) return null; throw error; });
}

/**
 * Is a freshly read row still one of this meeting's rows (Codex review of slice 2a)?
 * @param {Record<string, any>|null} row @param {string} cycle @param {any} scope
 */
function stillInMeeting(row, cycle, scope) {
  return Boolean(row?.akoya_requestid) && isTriageMeetingRow(row, scope, cycle) && isLivingRow(/** @type {Record<string, any>} */ (row));
}

/**
 * Move one proposal from one band to another. The driver check, the from-band
 * check, the placement write and its log entry are one SQL statement, so a
 * take-over or a second stale screen cannot slip a move through.
 * @param {{ cycleCode: unknown, requestId: string, from: unknown, to: unknown, reason?: unknown, notes?: unknown, actor: string, actorName: string|null }} args
 */
export async function moveProposal({ cycleCode, requestId, from, to, reason, notes, actor, actorName }) {
  const cycle = requireCycle(cycleCode);
  if (!TRIAGE_BANDS.includes(/** @type {string} */ (from)) || !TRIAGE_BANDS.includes(/** @type {string} */ (to)) || from === to) {
    fail('Choose a band to move to.', 400);
  }
  const stored = moveReason(/** @type {string} */ (to), reason, notes);
  const [row, scope] = await Promise.all([readRequest(requestId), loadTriageMeetingScope()]);
  if (!row?.akoya_requestid) fail('Request not found.', 404);
  if (!stillInMeeting(row, cycle, scope) || !(await resolvePhaseAdmission({ requestId, cycleCode: cycle }))) {
    fail('This proposal is no longer in the meeting. Refresh the screen.', 409);
  }
  const host = targetHost();
  const id = lower(requestId);
  const result = await sql.query(
    `WITH d AS (
       SELECT 1 FROM triage_meeting_driver
        WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $3
        FOR SHARE
     ),
     cur AS (
       SELECT COALESCE(
         (SELECT band FROM triage_placements WHERE target_host = $1 AND request_id = $4),
         CASE WHEN (SELECT recommendation FROM triage_recommendations
                     WHERE target_host = $1 AND request_id = $4 AND pd_systemuser_id = $5) = 'triage'
              THEN 'below' ELSE 'above' END
       ) AS band
     ),
     up AS (
       INSERT INTO triage_placements (target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by)
       SELECT $1, $4, $2, $7, $8, $9, NOW(), $3 FROM d, cur WHERE cur.band = $6
       ON CONFLICT (target_host, request_id) DO UPDATE
         SET cycle_code = EXCLUDED.cycle_code, band = EXCLUDED.band, reason = EXCLUDED.reason,
             notes = EXCLUDED.notes, placed_at = NOW(), placed_by = EXCLUDED.placed_by
         WHERE triage_placements.band = $6
           AND (triage_placements.closing_run IS NULL OR triage_placements.closing_at < NOW() - INTERVAL '5 minutes')
       RETURNING 1
     ),
     log AS (
       INSERT INTO triage_moves (target_host, cycle_code, request_id, action, from_band, to_band, reason, notes, actor_systemuser_id, actor_name)
       SELECT $1, $2, $4, 'move', $6, $7, $8, $9, $3, $10 FROM up
       RETURNING id
     )
     SELECT (SELECT count(*) FROM log)::int AS moved, (SELECT count(*) FROM d)::int AS driving`,
    [host, cycle, lower(actor), id, lower(row._wmkf_programdirector_value), from, to, stored.reason, stored.notes, actorName],
  );
  const outcome = result.rows[0] || {};
  if (outcome.moved === 1) return { moved: true };
  if (outcome.driving !== 1) fail('Only the driver can move proposals. Take over to drive.', 403);
  fail('Someone else moved this proposal, or the close is marking it now. Refresh the screen.', 409);
  return { moved: false };
}

/**
 * The confirmed list the browser showed: request id → close key. The server
 * still builds its own list; this only binds the run to what the driver saw.
 * @param {unknown} confirmed
 */
function parseConfirmed(confirmed) {
  if (!Array.isArray(confirmed) || confirmed.length > CONFIRMED_MAX) fail('The confirmed list is invalid. Close again.', 400);
  /** @type {Map<string, string>} */
  const byId = new Map();
  for (const item of /** @type {any[]} */ (confirmed)) {
    if (!item || typeof item !== 'object' || typeof item.requestId !== 'string' || !isGuid(item.requestId)
        || typeof item.key !== 'string' || !/^[0-9a-f]{16}$/.test(item.key)) {
      fail('The confirmed list is invalid. Close again.', 400);
    }
    // Canonical form (isGuid accepts surrounding spaces), so variants cannot dodge the duplicate check.
    const requestId = /** @type {string} */ (lower(item.requestId.trim()));
    if (byId.has(requestId)) fail('The confirmed list is invalid. Close again.', 400);
    byId.set(requestId, item.key);
  }
  return byId;
}

/** @param {Map<string, string>} shown */
function confirmedHash(shown) {
  return createHash('sha256').update(JSON.stringify([...shown.entries()])).digest('hex');
}

/**
 * Bind a close run to its host, cycle, scope and confirmed list (migration 121).
 * The first batch records it before any write; every later batch must match it,
 * so a continuation cannot switch a rehearsal to a real close or change the list.
 * @param {{ host: string, cycle: string, runId: string, isNew: boolean, closeScope: string, shown: Map<string, string>, actor: string }} args
 */
async function bindCloseRun({ host, cycle, runId, isNew, closeScope, shown, actor }) {
  const hash = confirmedHash(shown);
  if (isNew) {
    await sql.query(
      `INSERT INTO triage_close_runs (run_id, target_host, cycle_code, scope, confirmed_hash, confirmed_count, started_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [runId, host, cycle, closeScope, hash, shown.size, lower(actor)],
    );
    return;
  }
  const { rows } = await sql.query(
    'SELECT scope, confirmed_hash FROM triage_close_runs WHERE run_id = $1 AND target_host = $2 AND cycle_code = $3',
    [runId, host, cycle],
  );
  if (!rows[0]) fail('This close is not known here. Close again.', 409);
  if (rows[0].scope !== closeScope || rows[0].confirmed_hash !== hash) {
    fail('This close was confirmed with a different list or scope. Close again.', 409);
  }
}

/**
 * The driver and the proposal's current band, read immediately before its close
 * write, so a take-over or a move made after the batch started is honoured.
 * @param {string} host @param {string} cycle @param {string} requestId @param {string|null} leadPdId @param {string} actor
 */
async function readCloseGuard(host, cycle, requestId, leadPdId, actor) {
  const result = await sql.query(
    `SELECT (SELECT count(*) FROM triage_meeting_driver
              WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $5)::int AS driving,
            p.band, p.reason, p.notes, p.placed_at,
            r.recommendation, r.reason AS rec_reason, r.notes AS rec_notes, r.updated_at AS rec_updated_at
       FROM (SELECT 1) AS one
       LEFT JOIN triage_placements p ON p.target_host = $1 AND p.request_id = $3
       LEFT JOIN triage_recommendations r ON r.target_host = $1 AND r.request_id = $3 AND r.pd_systemuser_id = $4`,
    [host, cycle, requestId, leadPdId, lower(actor)],
  );
  const g = result.rows[0] || {};
  const placement = g.band ? { band: g.band, reason: g.reason, notes: g.notes, placed_at: g.placed_at } : null;
  const recommendation = g.recommendation
    ? { recommendation: g.recommendation, reason: g.rec_reason === null ? null : Number(g.rec_reason), notes: g.rec_notes || '', updatedAt: g.rec_updated_at }
    : null;
  return { driving: g.driving === 1, ...deriveBand(placement, recommendation) };
}

/**
 * Record a close attempt before the Dataverse write, then settle it, so a write
 * whose result could not be logged still leaves a trace in the permanent log.
 * @param {{ host: string, cycle: string, requestId: string, runId: string, reason: number|null, notes: string|null, actor: string, actorName: string|null }} entry
 */
async function startCloseLog(entry) {
  const result = await sql.query(
    `INSERT INTO triage_moves (target_host, cycle_code, request_id, action, from_band, reason, notes, message, run_id, actor_systemuser_id, actor_name)
     VALUES ($1, $2, $3, 'close-failed', 'below', $4, $5, 'Interrupted before the result was recorded; check the request in Dataverse.', $6, $7, $8)
     RETURNING id`,
    [entry.host, entry.cycle, entry.requestId, entry.reason, entry.notes, entry.runId, lower(entry.actor), entry.actorName],
  );
  return result.rows[0].id;
}

/** @param {number|string} logId @param {'confirmed'|'skipped'|'failed'} result @param {string|null} message */
async function settleCloseLog(logId, result, message) {
  await sql.query('UPDATE triage_moves SET action = $2, message = $3 WHERE id = $1', [logId, `close-${result}`, message]);
}

/** @param {string} host @param {string} requestId */
async function deletePlacement(host, requestId) {
  await sql.query('DELETE FROM triage_placements WHERE target_host = $1 AND request_id = $2', [host, requestId]);
}

/**
 * Claim a proposal for this close immediately before its Dataverse write. In one
 * statement: the caller still drives, the proposal is still Below the line with
 * the confirmed reason (and Other notes), and no other live close holds it. The
 * claim pins the placement, so a later move or recommendation change cannot alter
 * what is being written; moves are refused while it is held (`closing_run`).
 * @param {{ host: string, cycle: string, requestId: string, leadPdId: string|null, actor: string, runId: string, reason: number|null, notes: string|null }} args
 * @returns {Promise<{ claimed: boolean, driving: boolean }>}
 */
async function claimForClose({ host, cycle, requestId, leadPdId, actor, runId, reason, notes }) {
  const result = await sql.query(
    `WITH d AS (
       SELECT 1 FROM triage_meeting_driver
        WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $5
        FOR SHARE
     ),
     p AS (SELECT band, reason, notes FROM triage_placements WHERE target_host = $1 AND request_id = $3),
     r AS (SELECT recommendation, reason, notes FROM triage_recommendations
            WHERE target_host = $1 AND request_id = $3 AND pd_systemuser_id = $4),
     eff AS (
       SELECT CASE WHEN EXISTS (SELECT 1 FROM p) THEN (SELECT band FROM p)
                   WHEN (SELECT recommendation FROM r) = 'triage' THEN 'below' ELSE 'above' END AS band,
              CASE WHEN EXISTS (SELECT 1 FROM p) THEN (SELECT reason FROM p) ELSE (SELECT reason FROM r) END AS reason,
              CASE WHEN EXISTS (SELECT 1 FROM p) THEN (SELECT notes FROM p) ELSE (SELECT notes FROM r) END AS notes
     ),
     claim AS (
       INSERT INTO triage_placements (target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by, closing_run, closing_at)
       SELECT $1, $3, $2, 'below', $7::int, $8::text, NOW(), $5, $6, NOW() FROM d, eff
        WHERE eff.band = 'below' AND eff.reason = $7::int
          AND ($7::int <> $9::int OR COALESCE(eff.notes, '') = COALESCE($8::text, ''))
       ON CONFLICT (target_host, request_id) DO UPDATE
         SET closing_run = EXCLUDED.closing_run, closing_at = NOW()
         WHERE triage_placements.band = 'below' AND triage_placements.reason = $7::int
           AND ($7::int <> $9::int OR COALESCE(triage_placements.notes, '') = COALESCE($8::text, ''))
           AND (triage_placements.closing_run IS NULL OR triage_placements.closing_run = $6
                OR triage_placements.closing_at < NOW() - INTERVAL '5 minutes')
       RETURNING 1
     )
     SELECT (SELECT count(*) FROM claim)::int AS claimed, (SELECT count(*) FROM d)::int AS driving`,
    [host, cycle, requestId, leadPdId, lower(actor), runId, reason, notes, OTHER_TRIAGE_REASON],
  );
  const row = result.rows[0] || {};
  return { claimed: row.claimed === 1, driving: row.driving === 1 };
}

/** @param {string} host @param {string} requestId @param {string} runId */
async function releaseClaim(host, requestId, runId) {
  await sql.query(
    'UPDATE triage_placements SET closing_run = NULL, closing_at = NULL WHERE target_host = $1 AND request_id = $2 AND closing_run = $3',
    [host, requestId, runId],
  );
}

/**
 * Close one confirmed proposal: fresh read and checks, a conditional claim, the
 * attempt log, then one staff-attributed, ETag-conditional PATCH of Not Scored
 * with its reason (the fields saveAssessment's Not Scored branch writes). A
 * recorded Not Scored is never overwritten. Returns null, writing nothing, when
 * the caller is no longer the driver: the batch stops there.
 * @param {{ host: string, cycle: string, runId: string, requestId: string, confirmedKey: string, scope: any, schema: Awaited<ReturnType<typeof getReasonMetadata>>, actor: string, actorName: string|null }} args
 * @returns {Promise<{ requestId: string, result: 'confirmed'|'skipped'|'failed', message: string|null }|null>}
 */
async function closeOne({ host, cycle, runId, requestId, confirmedKey, scope, closeScope, schema, actor, actorName }) {
  const row = await readRequest(requestId).catch((error) => { console.error('Triage close read failed:', error); return undefined; });
  const lead = row?.akoya_requestid ? lower(row._wmkf_programdirector_value) : null;
  const guard = row?.akoya_requestid
    ? await readCloseGuard(host, cycle, requestId, lead, actor)
    : { driving: (await readDriver(host, cycle))?.id === lower(actor), band: null, reason: null, notes: '' };
  if (!guard.driving) return null;
  const reason = guard.reason;
  const notes = reason === OTHER_TRIAGE_REASON ? guard.notes || null : null;
  let claimed = false;
  /** @param {'confirmed'|'skipped'|'failed'} result @param {string|null} message */
  const record = async (result, message) => {
    if (claimed && result !== 'confirmed') await releaseClaim(host, requestId, runId);
    await sql.query(
      `INSERT INTO triage_moves (target_host, cycle_code, request_id, action, from_band, reason, notes, message, run_id, actor_systemuser_id, actor_name)
       VALUES ($1, $2, $3, $4, 'below', $5, $6, $7, $8, $9, $10)`,
      [host, cycle, requestId, `close-${result}`, reason, notes, message, runId, lower(actor), actorName],
    );
    return { requestId, result, message };
  };
  if (row === undefined) return record('failed', 'Dataverse could not be read. Close again to retry.');
  if (!row?.akoya_requestid || linkedCycleCode(row) !== cycle) return record('failed', 'The request is no longer in this cycle.');
  if (!inCloseScope(row, closeScope)) {
    return record('skipped', closeScope === 'rehearsal'
      ? 'Not a test request, so a rehearsal close does not mark it.'
      : 'A test request, or its test status could not be read, so a real close does not mark it.');
  }
  if (row.wmkf_phaseistatus === SCORING_STATUS.no) {
    return record('skipped', row.wmkf_declinereason === reason
      ? 'Already Not Scored with this reason.'
      : 'Already Not Scored with a different reason; left unchanged.');
  }
  if (!stillInMeeting(row, cycle, scope)) return record('skipped', 'The proposal has left the meeting (withdrawn, decided, not ready or moved program).');
  if (guard.band !== 'below') return record('skipped', 'Moved out of Below the line after the close was confirmed; not marked.');
  const scored = row.wmkf_phaseistatus === SCORING_STATUS.yes;
  if (confirmedKey !== closeKey({ reason, notes, scored })) {
    return record('skipped', 'Changed since the close was confirmed (reason or Scored decision); not marked. Review it and close again.');
  }
  if (!isScoringEditable(row.wmkf_phaseistatus ?? null)) return record('failed', 'Scoring is closed for this request.');
  if (!schema.options.some((option) => option.value === reason && option.available)) {
    return record('failed', 'The triage reason is not available in Dataverse.');
  }
  if (reason === OTHER_TRIAGE_REASON && (!notes || !notes.trim() || notes.length > schema.maxLength)) {
    return record('failed', 'The Other explanation is missing or too long.');
  }
  if (!isConcreteEtag(row._etag)) return record('failed', 'Dataverse returned no version for the request, so it was not changed. Close again to retry.');
  const claim = await claimForClose({ host, cycle, requestId, leadPdId: lead, actor, runId, reason, notes });
  if (!claim.driving) return null;
  if (!claim.claimed) return record('skipped', 'Moved or changed while the close was running; not marked.');
  claimed = true;
  // The rollout setting is read again for every write, as the editors' beforeWrite does.
  if (!(await resolvePhaseAdmission({ requestId, cycleCode: cycle }))) return record('failed', 'The request is not open for Initial Assessment.');
  const logId = await startCloseLog({ host, cycle, requestId, runId, reason, notes, actor, actorName });
  /** @type {Record<string, unknown>} */
  const patch = { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: reason };
  if (reason === OTHER_TRIAGE_REASON) patch.wmkf_denialnotes = notes;
  /** @param {'confirmed'|'failed'} result @param {string|null} message */
  const settle = async (result, message) => {
    if (result !== 'confirmed') await releaseClaim(host, requestId, runId);
    await settleCloseLog(logId, result, message);
    return { requestId, result, message };
  };
  try {
    await updateById(requestId, patch, { ifMatch: row._etag, actingUserSystemId: actor, noFallback: true });
  } catch (error) {
    if (/** @type {any} */ (error)?.status === 412) return settle('failed', 'The request changed during the close. Close again to retry.');
    console.error('Triage meeting close write failed:', error);
    return settle('failed', 'Dataverse did not accept the change. Close again to retry.');
  }
  // Written: report confirmed even if tidying the placement fails (the row has left the meeting anyway).
  await deletePlacement(host, requestId).catch((error) => console.error('Triage placement delete failed:', error));
  return settle('confirmed', null);
}

/**
 * One batch of the close (slice 2a: Below the line → Not Scored). The first call
 * has no `runId`; the server issues one and every later batch of the same close
 * sends it back. The run works through exactly the proposals the driver
 * confirmed (each with its close key): every one gets one outcome, re-checked
 * against fresh state; a proposal not in the confirmation is never touched.
 * When none remain, every surviving proposal's band is stored so the next
 * meeting starts where this one ended.
 * `scope` is required: a real close marks only ordinary proposals and stores the
 * next meeting's bands only for them; a rehearsal close does the same for test
 * requests only. Neither can run without the test-request markers.
 * @param {{ cycleCode: unknown, runId?: unknown, confirmed: unknown, scope: unknown, actor: string, actorName: string|null }} args
 */
export async function closeMeetingBatch({ cycleCode, runId, confirmed, scope: closeScope, actor, actorName }) {
  const cycle = requireCycle(cycleCode);
  if (typeof closeScope !== 'string' || !CLOSE_SCOPES.includes(closeScope)) fail('Choose a real close or a rehearsal close. Reload and close again.', 400);
  if (!testRequestIsolationEnabled()) fail('Test requests cannot be told apart here, so the meeting cannot be closed.', 409);
  if (runId !== undefined && runId !== null && (typeof runId !== 'string' || !isGuid(runId))) fail('The close run is invalid. Close again.', 400);
  const run = typeof runId === 'string' ? /** @type {string} */ (lower(runId)) : randomUUID();
  const shown = parseConfirmed(confirmed);
  const host = targetHost();
  const driver = await readDriver(host, cycle);
  if (!driver || driver.id !== lower(actor)) fail('Only the driver can close the meeting. Take over to drive.', 403);
  await bindCloseRun({ host, cycle, runId: run, isNew: typeof runId !== 'string', closeScope: /** @type {string} */ (closeScope), shown, actor });

  const [settled, scope] = await Promise.all([
    // Every outcome already recorded in this run, confirmed included, is done.
    sql.query(
      `SELECT DISTINCT request_id FROM triage_moves
        WHERE target_host = $1 AND cycle_code = $2 AND run_id = $3
          AND action IN ('close-confirmed', 'close-failed', 'close-skipped')`,
      [host, cycle, run],
    ),
    loadTriageMeetingScope(),
  ]);
  const done = new Set(settled.rows.map((r) => String(r.request_id).toLowerCase()));
  const queue = [...shown.keys()].filter((id) => !done.has(id));
  const batch = queue.slice(0, CLOSE_BATCH_SIZE);
  /** @type {NonNullable<Awaited<ReturnType<typeof closeOne>>>[]} */
  const results = [];
  /** @param {string} message */
  const stop = (message) => ({ runId: run, results, remaining: queue.length - results.length, stopped: message });
  if (batch.length) {
    const schema = await getReasonMetadata();
    for (const requestId of batch) {
      let outcome;
      try {
        outcome = await closeOne({ host, cycle, runId: run, requestId, confirmedKey: /** @type {string} */ (shown.get(requestId)), scope, closeScope: /** @type {'real'|'rehearsal'} */ (closeScope), schema, actor, actorName });
      } catch (error) {
        // Keep what this call already did; the uncertain row is named so it can be checked.
        console.error('Triage meeting close stopped:', error);
        return { ...stop('The close stopped on a database error. Check this proposal in Dataverse, then close again.'), uncertain: requestId };
      }
      if (!outcome) return stop('Someone else took over the meeting. The close stopped.');
      results.push(outcome);
    }
  }
  const remaining = queue.length - batch.length;
  if (remaining === 0) {
    let stored;
    try {
      stored = await storeSurvivors(host, cycle, actor, /** @type {'real'|'rehearsal'} */ (closeScope));
    } catch (error) {
      console.error('Triage meeting survivor placements failed:', error);
      return { ...stop('Every proposal was processed, but the bands for the next meeting were not saved. Close again.'), remaining: 0 };
    }
    if (!stored) return { ...stop('Every proposal was processed, but someone else took over before the bands for the next meeting were saved.'), remaining: 0 };
  }
  return { runId: run, results, remaining };
}

/**
 * After the last batch: store the current band of every living proposal in the
 * close's scope that has no placement, from a fresh read, so the next meeting
 * starts where this one ended. A rehearsal never stores bands for real proposals,
 * and a real close never stores them for test requests.
 * Stored only while the caller still drives; returns false if they no longer do.
 * @param {string} host @param {string} cycle @param {string} actor @param {'real'|'rehearsal'} closeScope
 */
async function storeSurvivors(host, cycle, actor, closeScope) {
  const surviving = (await loadMeetingRows(cycle)).filter((item) => !item.placed && inCloseScope(item.row, closeScope));
  const result = await sql.query(
    `WITH d AS (
       SELECT 1 FROM triage_meeting_driver
        WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $3
        FOR SHARE
     ),
     ins AS (
       INSERT INTO triage_placements (target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by)
       SELECT $1, s.request_id, $2, s.band, s.reason, s.notes, NOW(), $3
         FROM unnest($4::uuid[], $5::text[], $6::int[], $7::text[]) AS s(request_id, band, reason, notes), d
       ON CONFLICT (target_host, request_id) DO NOTHING
       RETURNING 1
     )
     SELECT (SELECT count(*) FROM d)::int AS driving, (SELECT count(*) FROM ins)::int AS stored`,
    [host, cycle, lower(actor),
      surviving.map((item) => item.requestId),
      surviving.map((item) => item.band),
      surviving.map((item) => (item.band === 'below' ? item.reason : null)),
      surviving.map((item) => (item.band === 'below' && item.reason === OTHER_TRIAGE_REASON ? item.notes || null : null))],
  );
  return result.rows[0]?.driving === 1;
}
