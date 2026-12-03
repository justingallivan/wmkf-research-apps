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
import { sql } from '@vercel/postgres';
import { getById, updateById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { ServiceHttpError } from '../service-http-error';
import { selectTriageMeetingRecords } from './dashboard-service';
import { deriveOutcome, deriveRecorded, isJ27ScopeCycle } from './j27-read-model';
import { j27RequestInput } from './j27-read-model-inputs';
import { loadPhaseAdmission } from './phase-admission';
import { getReasonMetadata } from './not-scored-reason-service';
import { listLeadRecommendations, targetHost } from './triage-recommendation-service';
import { testRequestCountsAsOrdinary, testRequestVisibilityDto } from '../test-requests/isolation';
import { requestInstitution } from '../../../shared/utils/institution';
import { SCORING_STATUS, isScoringEditable } from '../../../shared/config/j27Scoring';
import { OTHER_TRIAGE_REASON } from '../../../shared/config/triageReasons';
import {
  TRIAGE_RECOMMENDATION_REASONS,
  TRIAGE_NOTES_MAX_LENGTH,
} from '../../../shared/config/triageRecommendationReasons';

export const TRIAGE_BANDS = Object.freeze(['above', 'bubble', 'below']);
export const CLOSE_BATCH_SIZE = 20;
const CLOSE_RUN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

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
    countsAsOrdinary: testRequestCountsAsOrdinary(row),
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

const MOVE_SELECT = [
  'akoya_requestid', '_wmkf_programdirector_value', 'akoya_requeststatus', 'wmkf_phaseistatus',
  'wmkf_phaseiistatus', 'wmkf_declinereason', 'wmkf_denialnotes', 'wmkf_readyforreview',
  '_wmkf_grantprogram_value', 'wmkf_triagestatus', 'wmkf_istestrequest',
].join(',');

/** @param {string} requestId */
async function readRequest(requestId) {
  return getById(requestId, { select: MOVE_SELECT, expand: linkedCycleExpand() })
    .catch((error) => { if (isDataverseRecordNotFound(error)) return null; throw error; });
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
  const row = await readRequest(requestId);
  if (!row?.akoya_requestid || linkedCycleCode(row) !== cycle) fail('Request not found.', 404);
  if (!(await loadPhaseAdmission())(requestId, cycle) || !isLivingRow(/** @type {Record<string, any>} */ (row))) {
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
  fail('Someone else moved this proposal. Refresh the screen.', 409);
  return { moved: false };
}

/**
 * @param {string} host @param {string} cycle @param {string} requestId
 * @param {'close-confirmed'|'close-skipped'|'close-failed'} action
 * @param {{ reason: number|null, notes: string|null, message: string|null, actor: string, actorName: string|null }} entry
 */
async function logClose(host, cycle, requestId, action, entry) {
  await sql.query(
    `INSERT INTO triage_moves (target_host, cycle_code, request_id, action, from_band, reason, notes, message, actor_systemuser_id, actor_name)
     VALUES ($1, $2, $3, $4, 'below', $5, $6, $7, $8, $9)`,
    [host, cycle, requestId, action, entry.reason, entry.notes, entry.message, lower(entry.actor), entry.actorName],
  );
}

/** @param {string} host @param {string} requestId */
async function deletePlacement(host, requestId) {
  await sql.query('DELETE FROM triage_placements WHERE target_host = $1 AND request_id = $2', [host, requestId]);
}

/**
 * Close one proposal: fresh read, then one staff-attributed, ETag-conditional
 * PATCH of Not Scored with its reason (the fields saveAssessment's Not Scored
 * branch writes). A recorded Not Scored is never overwritten.
 * @param {{ host: string, cycle: string, item: { requestId: string, reason: number|null, notes: string }, admission: (id: string, cycle: string) => boolean, schema: Awaited<ReturnType<typeof getReasonMetadata>>, actor: string, actorName: string|null }} args
 * @returns {Promise<{ requestId: string, result: 'confirmed'|'skipped'|'failed', message: string|null }>}
 */
async function closeOne({ host, cycle, item, admission, schema, actor, actorName }) {
  const { requestId, reason } = item;
  const notes = reason === OTHER_TRIAGE_REASON ? item.notes : null;
  /** @param {'confirmed'|'skipped'|'failed'} result @param {string|null} message */
  const finish = async (result, message) => {
    await logClose(host, cycle, requestId, /** @type {any} */ (`close-${result}`), { reason, notes, message, actor, actorName });
    return { requestId, result, message };
  };
  try {
    const row = await readRequest(requestId);
    if (!row?.akoya_requestid || linkedCycleCode(row) !== cycle) return finish('failed', 'The request is no longer in this cycle.');
    if (row.wmkf_phaseistatus === SCORING_STATUS.no) {
      await deletePlacement(host, requestId);
      return finish('skipped', row.wmkf_declinereason === reason
        ? 'Already Not Scored with this reason.'
        : 'Already Not Scored with a different reason; left unchanged.');
    }
    if (!isLivingRow(/** @type {Record<string, any>} */ (row))) {
      await deletePlacement(host, requestId);
      return finish('skipped', 'The proposal has left the meeting (withdrawn, decided or recommended).');
    }
    if (!isScoringEditable(row.wmkf_phaseistatus ?? null)) return finish('failed', 'Scoring is closed for this request.');
    if (!admission(requestId, cycle)) return finish('failed', 'The request is not open for Initial Assessment.');
    if (!schema.options.some((option) => option.value === reason && option.available)) {
      return finish('failed', 'The triage reason is not available in Dataverse.');
    }
    /** @type {Record<string, unknown>} */
    const patch = { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: reason };
    if (reason === OTHER_TRIAGE_REASON) {
      if (!notes || !notes.trim() || notes.length > schema.maxLength) return finish('failed', 'The Other explanation is missing or too long.');
      patch.wmkf_denialnotes = notes;
    }
    try {
      await updateById(requestId, patch, { ifMatch: row._etag, actingUserSystemId: actor, noFallback: true });
    } catch (error) {
      if (/** @type {any} */ (error)?.status === 412) return finish('failed', 'The request changed during the close. Close again to retry.');
      throw error;
    }
    // Written: report confirmed even if tidying the placement fails (the row has left the meeting anyway).
    await deletePlacement(host, requestId).catch((error) => console.error('Triage placement delete failed:', error));
    return finish('confirmed', null);
  } catch (error) {
    console.error('Triage meeting close failed for a request:', error);
    return finish('failed', 'Dataverse did not accept the change. Close again to retry.');
  }
}

/**
 * One batch of the close (slice 2a: Below the line → Not Scored). The server
 * builds the list from Dataverse, placements and recommendations; requests that
 * failed or were skipped since `startedAt` are not retried in this run. When
 * none remain, every surviving proposal's band is stored so the next meeting
 * starts where this one ended.
 * @param {{ cycleCode: unknown, startedAt: unknown, actor: string, actorName: string|null }} args
 */
export async function closeMeetingBatch({ cycleCode, startedAt, actor, actorName }) {
  const cycle = requireCycle(cycleCode);
  const started = typeof startedAt === 'string' ? new Date(startedAt) : null;
  if (!started || Number.isNaN(started.getTime()) || started.getTime() > Date.now() + 60_000
      || Date.now() - started.getTime() > CLOSE_RUN_MAX_AGE_MS) {
    fail('The close start time is invalid. Close again.', 400);
  }
  const host = targetHost();
  const driver = await readDriver(host, cycle);
  if (!driver || driver.id !== lower(actor)) fail('Only the driver can close the meeting. Take over to drive.', 403);

  const [items, attempted, admission] = await Promise.all([
    loadMeetingRows(cycle),
    sql.query(
      `SELECT DISTINCT request_id FROM triage_moves
        WHERE target_host = $1 AND cycle_code = $2 AND action IN ('close-failed', 'close-skipped') AND at >= $3`,
      [host, cycle, /** @type {Date} */ (started).toISOString()],
    ),
    loadPhaseAdmission(),
  ]);
  const tried = new Set(attempted.rows.map((r) => String(r.request_id).toLowerCase()));
  const queue = items.filter((item) => item.band === 'below' && !tried.has(item.requestId));
  const batch = queue.slice(0, CLOSE_BATCH_SIZE);
  /** @type {Awaited<ReturnType<typeof closeOne>>[]} */
  const results = [];
  if (batch.length) {
    const schema = await getReasonMetadata();
    for (const item of batch) {
      results.push(await closeOne({ host, cycle, item, admission, schema, actor, actorName }));
    }
  }
  const remaining = queue.length - batch.length;
  if (remaining === 0) {
    const done = new Set(results.filter((r) => r.result !== 'failed').map((r) => r.requestId));
    const surviving = items.filter((item) => !item.placed && !done.has(item.requestId));
    if (surviving.length) {
      await sql.query(
        `INSERT INTO triage_placements (target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by)
         SELECT $1, s.request_id, $2, s.band, s.reason, s.notes, NOW(), $3
           FROM unnest($4::uuid[], $5::text[], $6::int[], $7::text[]) AS s(request_id, band, reason, notes)
         ON CONFLICT (target_host, request_id) DO NOTHING`,
        [host, cycle, lower(actor),
          surviving.map((item) => item.requestId),
          surviving.map((item) => item.band),
          surviving.map((item) => (item.band === 'below' ? item.reason : null)),
          surviving.map((item) => (item.band === 'below' && item.reason === OTHER_TRIAGE_REASON ? item.notes || null : null))],
      );
    }
  }
  return { results, remaining };
}
