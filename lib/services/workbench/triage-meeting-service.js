// @ts-check
/**
 * J27 triage meeting screen, slice 2a (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md;
 * D83 in docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md).
 *
 * Working state is Postgres (migration 116): the driver, each proposal's band,
 * and a permanent move log. Dataverse is written only by the close (slice 2b,
 * docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md): an ordinary close marks
 * eligible Below-the-line proposals Not Scored with their reasons. The about-50 close also
 * marks eligible Above-the-line proposals Scored. The final close writes Phase I status
 * Recommended Invite (Above the line, Scored; starts the integrity screen) and
 * Recommended Do Not Invite with its reason (Below the line, Scored), and Not Scored
 * Below the line for proposals never Scored (migration 123). Each close runs from a
 * manifest frozen when it starts (migration 122), one outcome per proposal.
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
import { withTriageTransaction, withTriageRequestLock } from './triage-request-lock';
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
import { getReasonMetadata, liveTriageReasonValues } from './not-scored-reason-service';
import { listLeadRecommendations, targetHost } from './triage-recommendation-service';
import {
  classifyTestRequestSnapshot, testRequestCountsAsOrdinary, testRequestIsolationEnabled, testRequestVisibilityDto,
} from '../test-requests/isolation';
import { requestInstitution } from '../../../shared/utils/institution';
import {
  SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS, hasChairsRecommendation, isScoringEditable,
} from '../../../shared/config/j27Scoring';
import { j27IntegrityTarget, j27IntegritySimulationRequestIds } from '../../utils/j27-integrity-readiness';
import {
  confirmJ27IntegritySchedule, isJ27IntegrityScreenable, releaseJ27IntegrityReservation, reserveJ27IntegrityScreen,
} from './j27-integrity-jobs';
import { OTHER_TRIAGE_REASON } from '../../../shared/config/triageReasons';
import {
  TRIAGE_NOTES_MAX_LENGTH,
  offeredTriageRecommendationReasons,
} from '../../../shared/config/triageRecommendationReasons';

export const TRIAGE_BANDS = Object.freeze(['above', 'bubble', 'below']);
/** A close is real (ordinary proposals only) or a rehearsal (test requests only). */
export const CLOSE_SCOPES = Object.freeze(['real', 'rehearsal']);
/** The driver picks the close kind when closing (D83 (21)). */
export const CLOSE_KINDS = Object.freeze(['ordinary', 'about-50', 'final']);
export const CLOSE_BATCH_SIZE = 20;
export const CLOSE_BUDGET_MS = 25_000;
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
 * A short fingerprint of a proposal as the driver is shown it at the close: band,
 * reason and Other notes (Below the line), raw Phase I status, lead Program
 * Director, and that PD's recommendation (Save for now, Triage or none; plan
 * section 8, requirement 8). The confirmation sends these back, so a proposal that
 * changed after confirmation is skipped, never written, and the payload stays small.
 * @param {{ band: string, reason: number|null, notes?: string|null, status: number|null, leadPdId: string|null, recommendation: string|null }} shown
 */
export function closeKey({ band, reason, notes, status, leadPdId, recommendation }) {
  const text = [band, reason ?? '', reason === OTHER_TRIAGE_REASON ? notes || '' : '', status ?? '', leadPdId ?? '', recommendation ?? ''].join('|');
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/**
 * The single write a close makes for a proposal (plan section 1), or null for none.
 * Ordinary and about-50: a Scored proposal is never written (Below the line it is
 * decided at the final meeting, Q1; Above the line it is already Scored), and the
 * Bubble carries over. Final: Scored Above → Recommended Invite, Scored Below →
 * Recommended Do Not Invite, never-Scored Below → Not Scored (Q4); never-Scored Above
 * and the Bubble write nothing here because planClose refuses the close (Q3, D83 (17)).
 * @param {string} kind @param {string} band @param {number|null} status raw wmkf_phaseistatus
 * @returns {'not-scored'|'scored'|'chairs-yes'|'chairs-no'|null}
 */
export function closeTarget(kind, band, status) {
  if (kind === 'final') {
    if (band === 'above') return status === SCORING_STATUS.yes ? 'chairs-yes' : null;
    if (band === 'below') return status === SCORING_STATUS.yes ? 'chairs-no' : 'not-scored';
    return null;
  }
  if (status === SCORING_STATUS.yes) return null;
  if (band === 'below') return 'not-scored';
  if (band === 'above' && kind === 'about-50') return 'scored';
  return null;
}

/** @param {{ row: Record<string, any>, band: string, reason: number|null, notes: string, leadPdId: string|null, recommendation: any }} item */
function rowCloseKey(item) {
  const reason = item.band === 'below' ? item.reason : null;
  return closeKey({
    band: item.band, reason, notes: reason === OTHER_TRIAGE_REASON ? item.notes || null : null,
    status: item.row.wmkf_phaseistatus ?? null, leadPdId: item.leadPdId, recommendation: item.recommendation?.recommendation ?? null,
  });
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
    closeKey: rowCloseKey(item),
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
 * recommendation save, and manifest starts and finishes. The browser refetches when it changes.
 * @param {string} cycleCode
 */
export async function getMeetingVersion(cycleCode) {
  const cycle = requireCycle(cycleCode);
  const host = targetHost();
  const result = await sql.query(
    `SELECT (SELECT max(id) FROM triage_moves WHERE target_host = $1 AND cycle_code = $2) AS move_id,
            (SELECT driver_systemuser_id FROM triage_meeting_driver WHERE target_host = $1 AND cycle_code = $2) AS driver_id,
            (SELECT max(updated_at) FROM triage_recommendations WHERE target_host = $1) AS recommended_at,
            (SELECT max(started_at) FROM triage_close_runs WHERE target_host = $1 AND cycle_code = $2 AND has_manifest) AS run_started_at,
            (SELECT max(finished_at) FROM triage_close_runs WHERE target_host = $1 AND cycle_code = $2 AND has_manifest) AS run_finished_at`,
    [host, cycle],
  );
  const v = result.rows[0] || {};
  const iso = (/** @type {any} */ ts) => ts ? new Date(ts).toISOString() : '';
  return `${v.move_id ?? 0}:${lower(v.driver_id) ?? ''}:${iso(v.recommended_at)}:${iso(v.run_started_at)}:${iso(v.run_finished_at)}`;
}

/** @param {string} host @param {string} cycle @param {Pick<typeof sql, 'query'>} [client] */
async function readDriver(host, cycle, client = sql) {
  const result = await client.query(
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
  const [items, driver, version, openRuns] = await Promise.all([
    loadMeetingRows(cycle),
    readDriver(host, cycle),
    getMeetingVersion(cycle),
    readOpenRuns(host, cycle),
  ]);
  return {
    cycleCode: cycle,
    version,
    driver,
    isDriver: Boolean(driver && actor && driver.id === lower(actor)),
    // Unfinished closes (at most one per scope) the driver can resume.
    openRuns,
    // A live-only reason is offered once Dataverse has it, so the close can write it.
    reasons: offeredTriageRecommendationReasons(await liveTriageReasonValues()),
    notesMaxLength: TRIAGE_NOTES_MAX_LENGTH,
    // The final close writes Recommended Invite only with automatic screening on.
    screeningOn: Boolean(j27IntegrityTarget()),
    rows: items.map(rowDto).sort((a, b) => String(a.requestNumber).localeCompare(String(b.requestNumber))),
  };
}

/** @param {import('@vercel/postgres').VercelPoolClient} client @param {string} host @param {string} cycle @param {string} actor */
async function lockDriver(client, host, cycle, actor) {
  const result = await client.query(
    `SELECT 1
       FROM triage_meeting_driver
      WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $3
        FOR SHARE`,
    [host, cycle, lower(actor)],
  );
  return result.rows.length === 1;
}

/**
 * Anyone with Workbench access takes over the meeting; logged.
 * @param {{ cycleCode: unknown, actor: string, actorName: string|null }} args
 */
export async function takeOverMeeting({ cycleCode, actor, actorName }) {
  const cycle = requireCycle(cycleCode);
  const host = targetHost();
  await withTriageTransaction(async (client) => {
    await client.query(
      `INSERT INTO triage_meeting_driver (target_host, cycle_code, driver_systemuser_id, driver_name, since)
       VALUES ($1, $2, $3, $4, statement_timestamp())
       ON CONFLICT (target_host, cycle_code) DO UPDATE
         SET driver_systemuser_id = EXCLUDED.driver_systemuser_id,
             driver_name = EXCLUDED.driver_name,
             since = statement_timestamp()`,
      [host, cycle, lower(actor), actorName],
    );
    const live = await client.query(
      `SELECT 1
         FROM triage_close_runs r
         JOIN triage_close_items i USING (run_id)
        WHERE r.target_host = $1
          AND r.cycle_code = $2
          AND r.has_manifest
          AND r.finished_at IS NULL
          AND i.state = 'attempting'
          AND i.attempt_at >= statement_timestamp() - INTERVAL '5 minutes'
        LIMIT 1`,
      [host, cycle],
    );
    if (live.rows.length) fail('A meeting write is still in progress. Try taking over again.', 409);
    await client.query(
      `INSERT INTO triage_moves (target_host, cycle_code, action, actor_systemuser_id, actor_name)
       VALUES ($1, $2, 'take-over', $3, $4)`,
      [host, cycle, lower(actor), actorName],
    );
  });
  return readDriver(host, cycle);
}

/**
 * Validate a move's reason: only Below the line carries one, from those offered.
 * @param {string} to @param {unknown} reason @param {unknown} notes
 * @param {Array<{ value: number }>} offered  offeredTriageRecommendationReasons
 */
function moveReason(to, reason, notes, offered) {
  if (to !== 'below') {
    if ((reason !== undefined && reason !== null) || (notes !== undefined && notes !== null && notes !== '')) {
      fail('Only Below the line takes a reason.', 400);
    }
    return { reason: null, notes: null };
  }
  if (!offered.some((option) => option.value === reason)) fail('Choose a triage reason.', 400);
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
  // The close compares the recorded reason (and Other notes) when a proposal is already Not Scored.
  return { ...shape, select: [...new Set([...shape.select.split(','), 'wmkf_declinereason', 'wmkf_denialnotes'])].join(',') };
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
 * Move under the request lock. The driver row stays locked through the
 * from-band check, placement write and permanent move log.
 * @param {{ cycleCode: unknown, requestId: string, from: unknown, to: unknown, reason?: unknown, notes?: unknown, actor: string, actorName: string|null }} args
 */
export async function moveProposal({ cycleCode, requestId, from, to, reason, notes, actor, actorName }) {
  const cycle = requireCycle(cycleCode);
  if (!TRIAGE_BANDS.includes(/** @type {string} */ (from)) || !TRIAGE_BANDS.includes(/** @type {string} */ (to)) || from === to) {
    fail('Choose a band to move to.', 400);
  }
  const offered = to === 'below' ? offeredTriageRecommendationReasons(await liveTriageReasonValues()) : [];
  const stored = moveReason(/** @type {string} */ (to), reason, notes, offered);
  const id = requestId.trim().toLowerCase();
  const [row, scope] = await Promise.all([readRequest(id), loadTriageMeetingScope()]);
  if (!row?.akoya_requestid) fail('Request not found.', 404);
  if (!stillInMeeting(row, cycle, scope) || !(await resolvePhaseAdmission({ requestId: id, cycleCode: cycle }))) {
    fail('This proposal is no longer in the meeting. Refresh the screen.', 409);
  }
  const host = targetHost();
  return withTriageRequestLock(host, id, async (client) => {
    if (!(await lockDriver(client, host, cycle, actor))) fail('Only the driver can move proposals. Take over to drive.', 403);
    const live = await client.query(
      `SELECT 1
         FROM triage_close_items i
         JOIN triage_close_runs r USING (run_id)
        WHERE r.target_host = $1
          AND i.request_id = $2
          AND i.state = 'attempting'
          AND i.attempt_at >= statement_timestamp() - INTERVAL '5 minutes'
        LIMIT 1`,
      [host, id],
    );
    if (live.rows.length) fail('Someone else moved this proposal, or the close is marking it now. Refresh the screen.', 409);
    const result = await client.query(
      `WITH cur AS (
         SELECT COALESCE(
           (SELECT band FROM triage_placements WHERE target_host = $1 AND request_id = $4),
           CASE WHEN (SELECT recommendation FROM triage_recommendations
                       WHERE target_host = $1 AND request_id = $4 AND pd_systemuser_id = $5) = 'triage'
                THEN 'below' ELSE 'above' END
         ) AS band,
         GREATEST(
           statement_timestamp(),
           COALESCE((SELECT max(updated_at) FROM triage_recommendations
                      WHERE target_host = $1 AND request_id = $4), '-infinity'::timestamptz)
         ) AS placed_at
       ),
       up AS (
         INSERT INTO triage_placements (
           target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by
         )
         SELECT $1, $4, $2, $7, $8, $9, cur.placed_at, $3
           FROM cur
          WHERE cur.band = $6
         ON CONFLICT (target_host, request_id) DO UPDATE
           SET cycle_code = EXCLUDED.cycle_code,
               band = EXCLUDED.band,
               reason = EXCLUDED.reason,
               notes = EXCLUDED.notes,
               placed_at = EXCLUDED.placed_at,
               placed_by = EXCLUDED.placed_by,
               closing_run = NULL,
               closing_at = NULL
           WHERE triage_placements.band = $6
             AND (triage_placements.closing_run IS NULL
                  OR triage_placements.closing_at < statement_timestamp() - INTERVAL '5 minutes')
         RETURNING 1
       ),
       log AS (
         INSERT INTO triage_moves (
           target_host, cycle_code, request_id, action, from_band, to_band,
           reason, notes, actor_systemuser_id, actor_name
         )
         SELECT $1, $2, $4, 'move', $6, $7, $8, $9, $3, $10
           FROM up
         RETURNING id
       )
       SELECT (SELECT count(*) FROM log)::int AS moved`,
      [host, cycle, lower(actor), id, lower(row._wmkf_programdirector_value), from, to, stored.reason, stored.notes, actorName],
    );
    if (result.rows[0]?.moved !== 1) fail('Someone else moved this proposal, or the close is marking it now. Refresh the screen.', 409);
    return { moved: true };
  });
}

/**
 * The confirmed list the browser showed: request id → close key. The server
 * builds its own list from fresh state; the close starts only if the two match.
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

/** @param {[string, string][]} entries */
function confirmedHash(entries) {
  return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

/**
 * What a close plans for the meeting's rows (plan section 1): the proposals in its
 * scope it will write, in request-number order, and the proposals that block it.
 * The browser mirrors these rules in planCloseRows.
 * @param {Awaited<ReturnType<typeof loadMeetingRows>>} items
 * @param {'ordinary'|'about-50'|'final'} kind @param {'real'|'rehearsal'} closeScope
 */
export function planClose(items, kind, closeScope) {
  const inScope = items.filter((item) => inCloseScope(item.row, closeScope))
    .sort((a, b) => String(a.row.akoya_requestnum).localeCompare(String(b.row.akoya_requestnum)));
  const planned = [];
  const blockers = [];
  for (const item of inScope) {
    const status = item.row.wmkf_phaseistatus ?? null;
    const target = closeTarget(kind, item.band, status);
    // The final close decides every proposal in its scope (D83 (17), (18e); Q3).
    if (kind === 'final' && item.band === 'bubble') {
      blockers.push({ item, message: 'is in the Bubble' });
      continue;
    }
    // About-50: Above the line by default is not a decision (owner, Session 716).
    if ((kind === 'final' || (kind === 'about-50' && item.band === 'above')) && !item.recommendation) {
      blockers.push({ item, message: 'has no lead Program Director recommendation' });
      continue;
    }
    if (kind === 'final' && item.band === 'above' && status !== SCORING_STATUS.yes) {
      blockers.push({ item, message: 'is Above the line but not Scored (close as the about-50 meeting first)' });
      continue;
    }
    if (!target) continue;
    const reasoned = target === 'not-scored' || target === 'chairs-no';
    if (reasoned && (item.reason === null || item.reason === undefined)) {
      blockers.push({ item, message: 'has no triage reason' });
      continue;
    }
    const reason = reasoned ? Number(item.reason) : null;
    const notes = reason === OTHER_TRIAGE_REASON ? item.notes || null : null;
    planned.push({
      requestId: item.requestId,
      requestNumber: item.row.akoya_requestnum || null,
      band: /** @type {'above'|'below'} */ (item.band),
      status,
      target: /** @type {'not-scored'|'scored'|'chairs-yes'|'chairs-no'} */ (target),
      reason,
      notes,
      leadPdId: item.leadPdId,
      key: rowCloseKey(item),
      recommendation: item.recommendation?.recommendation ?? null,
    });
  }
  return { planned, blockers };
}

/**
 * Final close preflight (plan section 8, requirement 3): every planned Recommended
 * Invite must be screenable before the close starts, by the worker's own rule.
 * A Preview simulation admits Recommended Invite only on its first designated id.
 * @param {Awaited<ReturnType<typeof loadMeetingRows>>} items
 * @param {ReturnType<typeof planClose>['planned']} planned
 * @returns {Promise<{ global: string|null, blockers: { item: any, message: string }[] }>}
 */
export async function finalScreenBlockers(items, planned) {
  const yes = planned.filter((p) => p.target === 'chairs-yes');
  if (!yes.length) return { global: null, blockers: [] };
  const target = j27IntegrityTarget();
  if (!target) {
    return { global: 'Automatic integrity screening is off here, so Recommended Invite cannot be written. Ask an admin to turn it on.', blockers: [] };
  }
  const simulation = j27IntegritySimulationRequestIds();
  const byId = new Map(items.map((item) => [item.requestId, item]));
  const blockers = [];
  for (const p of yes) {
    const item = byId.get(p.requestId);
    const screenable = simulation.length ? p.requestId === simulation[0]
      : await isJ27IntegrityScreenable({ target, requestId: p.requestId, request: item.row });
    if (!screenable) blockers.push({ item, message: 'cannot get an integrity screen here, so it cannot be Recommended Invite' });
  }
  return { global: null, blockers };
}

/** @param {string} host @param {string} cycle @param {string} actor */
async function requireDriver(host, cycle, actor) {
  const driver = await readDriver(host, cycle);
  if (!driver || driver.id !== lower(actor)) fail('Only the driver can close the meeting. Take over to drive.', 403);
}

/**
 * The cycle's unfinished closes, the latest per scope, so the screen can offer Resume.
 * @param {string} host @param {string} cycle
 */
async function readOpenRuns(host, cycle) {
  const { rows } = await sql.query(
    `SELECT DISTINCT ON (r.scope) r.run_id, r.kind, r.scope, r.started_at,
            (SELECT count(*) FROM triage_close_items i WHERE i.run_id = r.run_id AND i.state IN ('pending', 'attempting'))::int AS open_items,
            (SELECT count(*) FROM triage_close_items i WHERE i.run_id = r.run_id)::int AS total_items
       FROM triage_close_runs r
      WHERE r.target_host = $1 AND r.cycle_code = $2 AND r.has_manifest AND r.finished_at IS NULL
      ORDER BY r.scope, r.started_at DESC`,
    [host, cycle],
  );
  return rows.map((r) => ({ runId: lower(r.run_id), kind: r.kind, scope: r.scope, startedAt: r.started_at, remaining: r.open_items, total: r.total_items }));
}

/**
 * Start a close (D83 (21); plan section 8, requirement 1). The server plans the
 * close from fresh state and starts only if that plan is exactly the list the
 * driver confirmed. The transaction stores the run and its manifest, replacing
 * the named open run in the same cycle and scope only when it has no attempting
 * items. Pending items from the replaced run are logged as skipped. Processing
 * starts after commit.
 * @param {{ cycleCode: unknown, kind: unknown, scope: unknown, replacesRunId: unknown, confirmed: unknown, actor: string, actorName: string|null, profileId?: number|null, now?: () => number }} args
 */
export async function startClose({ cycleCode, kind, scope: closeScope, replacesRunId, confirmed, actor, actorName, profileId = null, now = Date.now }) {
  const startedAtMs = now();
  const cycle = requireCycle(cycleCode);
  if (typeof kind !== 'string' || !CLOSE_KINDS.includes(kind)) fail('Choose which close to run. Reload and close again.', 400);
  if (typeof closeScope !== 'string' || !CLOSE_SCOPES.includes(closeScope)) fail('Choose a real close or a rehearsal close. Reload and close again.', 400);
  if (!testRequestIsolationEnabled()) fail('Test requests cannot be told apart here, so the meeting cannot be closed.', 409);
  if (replacesRunId !== null && !isGuid(replacesRunId)) fail('replacesRunId must be a GUID or null.', 400);
  if (kind === 'final') requireProfile(profileId);
  const shown = parseConfirmed(confirmed);
  const host = targetHost();
  await requireDriver(host, cycle, actor);
  const closeKind = /** @type {'ordinary'|'about-50'|'final'} */ (kind);
  const runScope = /** @type {'real'|'rehearsal'} */ (closeScope);
  const items = await loadMeetingRows(cycle);
  const { planned, blockers } = planClose(items, closeKind, runScope);
  if (closeKind === 'final') {
    const screen = await finalScreenBlockers(items, planned);
    if (screen.global) fail(screen.global, 409);
    blockers.push(...screen.blockers);
  }
  const changed = planned.length !== shown.size || planned.some((p) => shown.get(p.requestId) !== p.key);
  const resumeFirst = 'A proposal is still being closed. Wait and Resume the open close first.';
  if (blockers.length || changed) {
    // A PATCH can land before its attempt settles, making the originally confirmed list stale.
    const active = await sql.query(
      `SELECT 1 FROM triage_close_runs r JOIN triage_close_items i USING (run_id)
        WHERE r.target_host = $1 AND r.cycle_code = $2 AND r.scope = $3 AND r.has_manifest
          AND r.finished_at IS NULL AND i.state = 'attempting' LIMIT 1`, [host, cycle, runScope]);
    if (active.rows.length) fail(resumeFirst, 409);
  }
  if (blockers.length) {
    fail(`The close cannot start: ${blockers.map((b) => `${b.item.row.akoya_requestnum || b.item.requestId} ${b.message}`).join('; ')}.`, 409);
  }
  if (changed) {
    fail('The meeting changed since you opened Close. Cancel, review the updated list and close again.', 409);
  }
  const runId = randomUUID();
  const replaces = typeof replacesRunId === 'string' ? lower(replacesRunId.trim()) : null;
  await withTriageTransaction(async (client) => {
    if (!(await lockDriver(client, host, cycle, actor))) fail('Only the driver can close the meeting. Take over to drive.', 403);
    const open = await client.query(
      `SELECT run_id
         FROM triage_close_runs
        WHERE target_host = $1
          AND cycle_code = $2
          AND scope = $3
          AND has_manifest
          AND finished_at IS NULL
          FOR UPDATE`,
      [host, cycle, runScope],
    );
    const openRunId = lower(open.rows[0]?.run_id);
    if (openRunId !== replaces) fail('Another close started; reload and review.', 409);
    if (openRunId) {
      const items = await client.query(
        `SELECT request_id, state
           FROM triage_close_items
          WHERE run_id = $1
          ORDER BY position
            FOR UPDATE`,
        [openRunId],
      );
      if (items.rows.some((item) => item.state === 'attempting')) fail(resumeFirst, 409);
      await client.query(
        `UPDATE triage_close_runs
            SET finished_at = statement_timestamp(),
                superseded_by = $2
          WHERE run_id = $1`,
        [openRunId, runId],
      );
      await client.query(
        `WITH sup AS (
           UPDATE triage_close_items
              SET state = 'skipped',
                  message = 'Not processed: a later close replaced this one.',
                  settled_at = statement_timestamp()
            WHERE run_id = $1
              AND state = 'pending'
           RETURNING request_id, band, reason, notes, message, run_id
         )
         INSERT INTO triage_moves (
           target_host, cycle_code, request_id, action, from_band, reason, notes,
           message, run_id, actor_systemuser_id, actor_name
         )
         SELECT $2, $3, request_id, 'close-skipped', band, reason, notes,
                message, run_id, $4, $5
           FROM sup`,
        [openRunId, host, cycle, lower(actor), actorName],
      );
    }
    const hash = confirmedHash(planned.map((p) => [p.requestId, p.key]));
    await client.query(
      `INSERT INTO triage_close_runs (
         run_id, target_host, cycle_code, scope, kind, has_manifest,
         confirmed_hash, confirmed_count, started_by, started_at
       )
       VALUES ($1, $2, $3, $4, $5, TRUE, $6, $7, $8, statement_timestamp())`,
      [runId, host, cycle, runScope, closeKind, hash, planned.length, lower(actor)],
    );
    if (planned.length) {
      await client.query(
        `INSERT INTO triage_close_items (
           run_id, request_id, position, request_number, band, expected_status,
           target, reason, notes, lead_pd_id, close_key, recommendation
         )
         SELECT $1, s.request_id, s.position, s.request_number, s.band, s.expected_status,
                s.target, s.reason, s.notes, s.lead_pd_id, s.close_key, s.recommendation
           FROM unnest(
             $2::uuid[], $3::int[], $4::text[], $5::text[], $6::int[],
             $7::text[], $8::int[], $9::text[], $10::uuid[], $11::text[], $12::text[]
           ) AS s(
             request_id, position, request_number, band, expected_status,
             target, reason, notes, lead_pd_id, close_key, recommendation
           )`,
        [runId, planned.map((p) => p.requestId), planned.map((_, i) => i), planned.map((p) => p.requestNumber),
          planned.map((p) => p.band), planned.map((p) => p.status), planned.map((p) => p.target),
          planned.map((p) => p.reason), planned.map((p) => p.notes), planned.map((p) => p.leadPdId),
          planned.map((p) => p.key), planned.map((p) => p.recommendation)],
      );
    }
  }).catch((error) => {
    if (error?.code === '23505') fail('Another close started; reload and review.', 409);
    throw error;
  });
  return processRun({ host, cycle, runId, kind: closeKind, closeScope: runScope, actor, actorName, profileId, now, startedAtMs });
}

/**
 * The final close reserves integrity screen jobs in the driver's name
 * (`j27_integrity_jobs.actor_profile_id`), so it needs their app profile.
 * @param {unknown} profileId
 */
function requireProfile(profileId) {
  if (!Number.isSafeInteger(profileId) || /** @type {number} */ (profileId) < 1) {
    fail('Your staff profile could not be read, so the final close cannot start integrity screens. Sign in again.', 403);
  }
}

/**
 * Resume a close: exactly its stored manifest, nothing the request sends. A
 * repeat delivery of a finished close returns its stored outcomes.
 * @param {{ cycleCode: unknown, runId: unknown, actor: string, actorName: string|null, profileId?: number|null, now?: () => number }} args
 */
export async function resumeClose({ cycleCode, runId, actor, actorName, profileId = null, now = Date.now }) {
  const startedAtMs = now();
  const cycle = requireCycle(cycleCode);
  if (typeof runId !== 'string' || !isGuid(runId)) fail('The close run is invalid. Close again.', 400);
  if (!testRequestIsolationEnabled()) fail('Test requests cannot be told apart here, so the meeting cannot be closed.', 409);
  const host = targetHost();
  await requireDriver(host, cycle, actor);
  const run = /** @type {string} */ (lower(/** @type {string} */ (runId).trim()));
  const { rows } = await sql.query(
    `SELECT kind, scope, has_manifest, finished_at, superseded_by FROM triage_close_runs
      WHERE run_id = $1 AND target_host = $2 AND cycle_code = $3`,
    [run, host, cycle],
  );
  const r = rows[0];
  if (!r || !r.has_manifest) fail('This close cannot be resumed here. Close again.', 409);
  if (r.superseded_by) fail('A later close replaced this one.', 409);
  if (!CLOSE_KINDS.includes(r.kind) || !CLOSE_SCOPES.includes(r.scope)) fail('This close cannot be resumed here. Close again.', 409);
  if (r.kind === 'final' && !r.finished_at) requireProfile(profileId);
  return processRun({ host, cycle, runId: run, kind: r.kind, closeScope: r.scope, actor, actorName, profileId, now, startedAtMs });
}

/**
 * The run's outcomes so far, from its manifest: every settled proposal and how
 * many remain.
 * @param {string} runId
 */
async function readRunOutcomes(runId) {
  const { rows } = await sql.query(
    `SELECT i.request_id, i.request_number, i.target, i.state, i.message, i.screen_outcome, r.finished_at, r.superseded_by
       FROM triage_close_runs r LEFT JOIN triage_close_items i ON i.run_id = r.run_id
      WHERE r.run_id = $1 ORDER BY i.position`,
    [runId],
  );
  const items = rows.filter((row) => row.request_id);
  const outcomes = items.filter((row) => ['confirmed', 'skipped', 'failed'].includes(row.state)).map((row) => ({
    requestId: lower(row.request_id), requestNumber: row.request_number || null, target: row.target, result: row.state, message: row.message || null,
    // Recommended Invite only: 'scheduled' | 'existing' | 'unconfirmed' | 'not-started'.
    screen: row.screen_outcome || null,
  }));
  return {
    outcomes,
    remaining: items.length - outcomes.length,
    finished: Boolean(rows[0]?.finished_at),
    superseded: Boolean(rows[0]?.superseded_by),
  };
}

/**
 * Work through up to one batch of the run's unsettled proposals in manifest
 * order. A proposal another delivery is still writing (a live attempt) stops the
 * batch: it is still remaining, never passed over. When nothing remains, every
 * surviving proposal's band in the close's scope is stored and the run finishes.
 * @param {{ host: string, cycle: string, runId: string, kind: 'ordinary'|'about-50'|'final', closeScope: 'real'|'rehearsal', actor: string, actorName: string|null, profileId: number|null, now: () => number, startedAtMs: number }} args
 */
async function processRun({ host, cycle, runId, kind, closeScope, actor, actorName, profileId, now, startedAtMs }) {
  const { rows: open } = await sql.query(
    `SELECT request_id, request_number, state, attempts, (attempt_at < statement_timestamp() - INTERVAL '5 minutes') AS lapsed,
            band, expected_status, target, reason, notes, lead_pd_id, close_key, recommendation
       FROM triage_close_items WHERE run_id = $1 AND state IN ('pending', 'attempting')
      ORDER BY position`,
    [runId],
  );
  /** @type {string|null} */
  let stopped = null;
  /** @type {string|undefined} */
  let uncertain;
  let uncertainNumber;
  const busy = 'Another request is still closing a proposal in this close. Wait a few minutes, then resume.';
  if (open.length) {
    /** @type {Awaited<ReturnType<typeof loadTriageMeetingScope>>} */
    let scope;
    /** @type {Awaited<ReturnType<typeof getReasonMetadata>>|null} */
    let schema = null;
    for (const [index, item] of open.slice(0, CLOSE_BATCH_SIZE).entries()) {
      if (index > 0 && now() - startedAtMs >= CLOSE_BUDGET_MS) break;
      if (item.state === 'attempting' && !item.lapsed) { stopped = busy; break; }
      try {
        scope ??= await loadTriageMeetingScope();
        if ((item.target === 'not-scored' || item.target === 'chairs-no') && !schema) schema = await getReasonMetadata();
      } catch (error) {
        console.error('Triage close Dataverse read failed:', error);
        stopped = 'Dataverse could not be read, so the close paused. Resume it from the meeting screen.';
        break;
      }
      let outcome;
      try {
        outcome = await closeItem({ host, cycle, runId, item, scope, closeScope, schema, actor, actorName, profileId });
      } catch (error) {
        // Keep what this call already did; the uncertain row is named so it can be checked.
        console.error('Triage meeting close stopped:', error);
        stopped = 'The close stopped on a database error. Check this proposal in Dataverse, then resume.';
        uncertain = lower(item.request_id) || undefined;
        uncertainNumber = item.request_number || undefined;
        break;
      }
      if (outcome === 'uncertain') {
        uncertain = lower(item.request_id) || undefined;
        uncertainNumber = item.request_number || undefined;
        stopped = 'Dataverse did not confirm the write. Wait a few minutes, then resume to check the proposal.';
        break;
      }
      if (outcome === 'throttled') {
        stopped = 'Dataverse is temporarily busy (rate limited). Wait a moment, then resume.';
        break;
      }
      if (outcome === 'busy') { stopped = busy; break; }
      if (!outcome) { stopped = 'Someone else took over the meeting. The close stopped.'; break; }
    }
  }
  const state = await readRunOutcomes(runId);
  const base = { runId, kind, scope: closeScope, outcomes: state.outcomes, remaining: state.remaining };
  /**
   * A finished final close names the proposals in its scope still undecided:
   * ones that joined or changed after it started (owner, 2026-12-07). The
   * driver runs the final close again for them. Null when the read fails.
   * @param {typeof base} result
   */
  const finishedResult = async (result) => {
    if (kind !== 'final') return { ...result, finished: true };
    try {
      // This run's own skipped or failed items are reported as outcomes, not here.
      const reported = new Set(result.outcomes.filter((item) => item.result === 'skipped' || item.result === 'failed')
        .map((item) => item.requestId));
      const left = (await loadMeetingRows(cycle)).filter((item) => inCloseScope(item.row, closeScope) && !reported.has(item.requestId))
        .map((item) => ({ requestId: item.requestId, requestNumber: item.row.akoya_requestnum || null }))
        .sort((a, b) => String(a.requestNumber).localeCompare(String(b.requestNumber)));
      return { ...result, finished: true, undecided: left };
    } catch (error) {
      console.error('Triage final close undecided read failed:', error);
      return { ...result, finished: true, undecided: null };
    }
  };
  if (state.superseded) return { ...base, finished: false, stopped: 'A later close replaced this one.' };
  if (state.finished) return finishedResult(base);
  if (stopped) return { ...base, finished: false, stopped, ...(uncertain ? { uncertain } : {}), ...(uncertainNumber ? { uncertainNumber } : {}) };
  if (state.remaining > 0) return { ...base, finished: false };
  let stored;
  try {
    stored = await storeSurvivors(host, cycle, actor, closeScope, runId);
  } catch (error) {
    console.error('Triage meeting survivor placements failed:', error);
    return { ...base, finished: false, stopped: 'Every proposal was processed, but the bands for the next meeting were not saved. Resume the close.' };
  }
  if (!stored.stored) {
    const actual = await readRunOutcomes(runId);
    if (!actual.superseded && actual.finished) return finishedResult({ ...base, outcomes: actual.outcomes, remaining: actual.remaining });
    return { ...base, outcomes: actual.outcomes, remaining: actual.remaining, finished: false,
      stopped: actual.superseded ? 'A later close replaced this one.'
        : stored.reason === 'not-driver' ? 'Someone else took over the meeting. The close stopped.' : 'The run changed or someone else took over. Resume the close.' };
  }
  return finishedResult(base);
}

/**
 * The driver and the proposal's current band, read immediately before its close
 * write, so a take-over or a move made after the close started is honoured.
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
  return { driving: g.driving === 1, recommendation: recommendation?.recommendation ?? null, ...deriveBand(placement, recommendation) };
}

// A rejected acquisition or confirmation rolls back and stops this delivery.
const BUSY = Symbol('busy');
const NOT_DRIVER = Symbol('not-driver');
class FinalizationStopped extends Error {}

/** @param {string} host @param {string} cycle @param {string} actor @param {string} runId @param {string} requestId @param {Record<string, any>} item */
async function acquireItem(host, cycle, actor, runId, requestId, item) {
  return withTriageRequestLock(host, requestId, async (client) => {
    if (!(await lockDriver(client, host, cycle, actor))) throw NOT_DRIVER;
    const foreign = await client.query(
      `SELECT (
                EXISTS (
                  SELECT 1
                    FROM triage_close_items i
                    JOIN triage_close_runs r USING (run_id)
                   WHERE r.target_host = $1
                     AND i.request_id = $2
                     AND i.run_id <> $3
                     AND i.state = 'attempting'
                     AND i.attempt_at >= statement_timestamp() - INTERVAL '5 minutes'
                ) OR EXISTS (
                  SELECT 1
                    FROM triage_placements p
                   WHERE p.target_host = $1
                     AND p.request_id = $2
                     AND p.closing_run IS NOT NULL
                     AND p.closing_at >= statement_timestamp() - INTERVAL '5 minutes'
                )
              ) AS foreign_busy`,
      [host, requestId, runId],
    );
    if (foreign.rows[0].foreign_busy) throw BUSY;
    const acquired = await client.query(
      `UPDATE triage_close_items i
          SET state = 'attempting',
              attempts = i.attempts + 1,
              attempt_at = statement_timestamp()
         FROM triage_close_runs r
        WHERE i.run_id = $1
          AND i.request_id = $2
          AND i.attempts = $3
          AND i.state = $4
          AND (i.state = 'pending'
               OR (i.state = 'attempting' AND i.attempt_at < statement_timestamp() - INTERVAL '5 minutes'))
          AND r.run_id = i.run_id
          AND r.target_host = $5
          AND r.cycle_code = $6
          AND r.finished_at IS NULL
          AND r.superseded_by IS NULL
       RETURNING i.attempts`,
      [runId, requestId, item.attempts, item.state, host, cycle],
    );
    if (!acquired.rows.length) throw BUSY;
    return Number(acquired.rows[0].attempts);
  }).catch((error) => {
    if (error === BUSY) return /** @type {const} */ ('busy');
    if (error === NOT_DRIVER) return null;
    throw error;
  });
}

/**
 * Close one manifest proposal (plan section 8, requirements 5–7).
 *
 * Acquire the manifest item's lease, check the fresh request, then refresh
 * ownership immediately before the ETag-conditional PATCH. Confirmation,
 * placement and logging commit together under the same attempt number.
 *
 * Recommended Invite (plan section 8, requirement 3): after every other check, the
 * item reserves and starts the integrity screen (or finds a compatible existing
 * one), refreshes its lease, then writes. A clean abort before the write releases
 * its own reservation. After the write the screen is confirmed; a failed
 * confirmation is recorded as 'unconfirmed', never hidden. Recovery of a write
 * that already landed re-dispatches the screen with the current version.
 * Recommended Do Not Invite is read back: a cleared reason is a named failure.
 *
 * Returns null, writing nothing, when the caller is no longer the driver (the
 * batch stops there), and 'busy' when another delivery holds the item.
 * @param {{ host: string, cycle: string, runId: string, item: Record<string, any>, scope: any, closeScope: 'real'|'rehearsal', schema: Awaited<ReturnType<typeof getReasonMetadata>>|null, actor: string, actorName: string|null, profileId?: number|null }} args
 * @returns {Promise<{ requestId: string, result: 'confirmed'|'skipped'|'failed', message: string|null }|null|'busy'|'uncertain'|'throttled'>}
 */
async function closeItem({ host, cycle, runId, item, scope, closeScope, schema, actor, actorName, profileId = null }) {
  const requestId = /** @type {string} */ (lower(item.request_id));
  const attempt = await acquireItem(host, cycle, actor, runId, requestId, item);
  if (typeof attempt !== 'number') return attempt;
  // A proposal acquired before may already carry this close's write.
  const recovered = item.state === 'attempting';
  const band = /** @type {'above'|'below'} */ (item.band);
  const reason = item.reason === null || item.reason === undefined ? null : Number(item.reason);
  const notes = item.notes ?? null;
  /** @param {Pick<typeof sql, 'query'>} [client] */
  const release = async (client = sql) => {
    const result = await client.query(
      `UPDATE triage_close_items SET state = 'pending', attempt_at = NULL
        WHERE run_id = $1 AND request_id = $2 AND attempts = $3 AND state = 'attempting' RETURNING 1`,
      [runId, requestId, attempt],
    );
    return result.rows.length === 1;
  };
  /** @param {'skipped'|'failed'} result @param {string} message @param {number|null} [writtenStatus] */
  const settle = async (result, message, writtenStatus = null) => {
    const settled = await sql.query(
      `WITH up AS (
         UPDATE triage_close_items SET state = $3, message = $4, written_status = $5, settled_at = statement_timestamp()
          WHERE run_id = $1 AND request_id = $2 AND attempts = $6 AND state = 'attempting'
         RETURNING band, reason, notes
       ), log AS (
         INSERT INTO triage_moves (target_host, cycle_code, request_id, action, from_band, reason, notes, message, run_id, actor_systemuser_id, actor_name)
         SELECT $7, $8, $2, 'close-' || $3::text, up.band, up.reason, up.notes, $4, $1, $9, $10 FROM up
       )
       SELECT (SELECT count(*) FROM up)::int AS settled`,
      [runId, requestId, result, message, writtenStatus, attempt, host, cycle, lower(actor), actorName],
    );
    return settled.rows[0]?.settled === 1 ? { requestId, result, message } : 'busy';
  };

  const row = await readRequest(requestId).catch((error) => { console.error('Triage close read failed:', error); return undefined; });
  const lead = row?.akoya_requestid ? lower(row._wmkf_programdirector_value) : null;
  const guard = row?.akoya_requestid
    ? await readCloseGuard(host, cycle, requestId, lead, actor)
    : { driving: (await readDriver(host, cycle))?.id === lower(actor), recommendation: null, band: null, reason: null, notes: '' };
  // A recovery that has not checked the target yet must preserve the prior ambiguous write.
  if (!guard.driving) {
    if (!recovered) await release();
    return null;
  }
  if (row === undefined && recovered) return 'uncertain';
  if (row === undefined) return settle('failed', 'Dataverse could not be read. Close again to retry.');
  if (!row?.akoya_requestid || linkedCycleCode(row) !== cycle) return settle('failed', 'The request is no longer in this cycle.');
  if (!inCloseScope(row, closeScope)) {
    return settle('skipped', closeScope === 'rehearsal'
      ? 'Not a test request, so a rehearsal close does not mark it.'
      : 'A test request, or its test status could not be read, so a real close does not mark it.');
  }
  const status = row.wmkf_phaseistatus ?? null;
  const normalizeNotes = (/** @type {unknown} */ value) => String(value ?? '').replace(/\r\n?/g, '\n');
  const targetStatus = {
    scored: SCORING_STATUS.yes,
    'not-scored': SCORING_STATUS.no,
    'chairs-yes': CHAIRS_RECOMMENDATION_STATUS.yes,
    'chairs-no': CHAIRS_RECOMMENDATION_STATUS.no,
  }[/** @type {'scored'|'not-scored'|'chairs-yes'|'chairs-no'} */ (item.target)];
  const reasoned = item.target === 'not-scored' || item.target === 'chairs-no';
  const doneLabel = {
    scored: 'Already Scored',
    'not-scored': 'Already Not Scored with this reason',
    'chairs-yes': 'Already Recommended Invite',
    'chairs-no': 'Already Recommended Do Not Invite with this reason',
  }[/** @type {'scored'|'not-scored'|'chairs-yes'|'chairs-no'} */ (item.target)];
  /** @param {Record<string, any>} current */
  const sameTarget = (current) => current.wmkf_phaseistatus === targetStatus
    && (!reasoned || (current.wmkf_declinereason === reason
      && (reason !== OTHER_TRIAGE_REASON || normalizeNotes(current.wmkf_denialnotes) === normalizeNotes(notes))));
  const screenNote = {
    unconfirmed: 'Recommended Invite written, but its integrity screen could not be confirmed. Ask an admin to check the screen.',
    'not-started': 'Recommended Invite written, but no integrity screen could be started. Ask an admin to start one.',
  };
  /** @param {boolean} [earlier] @param {{ outcome: string, version?: string|null }|null} [screen] */
  const confirm = async (earlier = false, screen = null) => {
    const keepsAbove = item.target === 'scored' || item.target === 'chairs-yes';
    const notes2 = [earlier ? `${doneLabel} (an earlier attempt of this close may have written it).` : null,
      screen ? /** @type {Record<string, string>} */ (screenNote)[screen.outcome] || null : null].filter(Boolean);
    const message = notes2.length ? notes2.join(' ') : null;
    return withTriageRequestLock(host, requestId, async (client) => {
      const fenced = await client.query(
        `UPDATE triage_close_items
            SET state = 'confirmed',
                message = $3,
                written_status = $4,
                screen_outcome = $6,
                screen_version = $7,
                settled_at = statement_timestamp()
          WHERE run_id = $1
            AND request_id = $2
            AND attempts = $5
            AND state = 'attempting'
         RETURNING band, reason, notes`,
        [runId, requestId, message, targetStatus, attempt, screen?.outcome ?? null, screen?.version ?? null],
      );
      if (!fenced.rows.length) throw BUSY;
      // Scored and Recommended Invite keep the Above placement: deleting it would
      // re-derive the band from a Triage recommendation. Not Scored deletes it.
      // Recommended Do Not Invite keeps its Below placement, so a reversal in
      // Dynamics returns the proposal where the meeting left it.
      if (keepsAbove) {
        await client.query(
          `INSERT INTO triage_placements (
             target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by
           )
           VALUES (
             $1, $2, $3, 'above', NULL, NULL,
             GREATEST(
               statement_timestamp(),
               COALESCE((SELECT max(updated_at) FROM triage_recommendations
                          WHERE target_host = $1 AND request_id = $2), '-infinity'::timestamptz)
             ),
             $4
           )
           ON CONFLICT (target_host, request_id) DO NOTHING`,
          [host, requestId, cycle, lower(actor)],
        );
      } else if (item.target === 'not-scored') {
        await client.query(
          `DELETE FROM triage_placements
            WHERE target_host = $1 AND request_id = $2`,
          [host, requestId],
        );
      }
      await client.query(
        `INSERT INTO triage_moves (
           target_host, cycle_code, request_id, action, from_band, reason, notes,
           message, run_id, actor_systemuser_id, actor_name
         )
         VALUES ($1, $2, $3, 'close-confirmed', $4, $5, $6, $7, $8, $9, $10)`,
        [host, cycle, requestId, band, reason, notes, message, runId, lower(actor), actorName],
      );
      return { requestId, result: /** @type {const} */ ('confirmed'), message };
    }).catch((error) => {
      if (error === BUSY) return /** @type {const} */ ('busy');
      throw error;
    });
  };
  if (sameTarget(row)) {
    if (recovered) return confirm(true, item.target === 'chairs-yes' ? await reconcileScreen(row) : null);
    return settle('skipped', `${doneLabel}.`);
  }
  if (item.target === 'not-scored' && status === SCORING_STATUS.no) {
    return settle('skipped', 'Already Not Scored with a different reason; left unchanged.');
  }
  // An earlier attempt's Recommended Do Not Invite whose read-back never arrived:
  // a missing or different reason now is that write's named failure.
  if (recovered && item.target === 'chairs-no' && status === CHAIRS_RECOMMENDATION_STATUS.no) {
    return settle('failed', 'Recommended Do Not Invite was written, but Dynamics did not keep its reason. Check this request in Dynamics.', status);
  }
  // A recorded Chairs recommendation is never overwritten, either way or with another reason.
  if ((item.target === 'chairs-yes' || item.target === 'chairs-no') && hasChairsRecommendation(status)) {
    return settle('skipped', status === CHAIRS_RECOMMENDATION_STATUS.yes ? 'Already Recommended Invite; left unchanged.'
      : item.target === 'chairs-no' ? 'Already Recommended Do Not Invite with a different reason; left unchanged.'
        : 'Already Recommended Do Not Invite; left unchanged.');
  }
  if (status !== (item.expected_status ?? null)) {
    return settle('skipped', 'Its Scored decision changed after the close was confirmed; not marked. Review it and close again.');
  }
  if (!stillInMeeting(row, cycle, scope)) return settle('skipped', 'The proposal has left the meeting (withdrawn, decided, not ready or moved program).');
  if (guard.band !== band) {
    return settle('skipped', `Moved out of ${band === 'below' ? 'Below' : 'Above'} the line after the close was confirmed; not marked.`);
  }
  const nowReason = band === 'below' ? guard.reason : null;
  const nowKey = closeKey({
    band: guard.band, reason: nowReason, notes: nowReason === OTHER_TRIAGE_REASON ? guard.notes || null : null,
    status, leadPdId: lead, recommendation: guard.recommendation,
  });
  if (nowKey !== item.close_key) {
    return settle('skipped', 'Changed since the close was confirmed (reason, lead Program Director or recommendation); not marked. Review it and close again.');
  }
  if (!isScoringEditable(status)) return settle('failed', 'Scoring is closed for this request.');
  if (reasoned) {
    if (!schema?.options.some((option) => option.value === reason && option.available)) {
      return settle('failed', 'The triage reason is not available in Dataverse.');
    }
    if (reason === OTHER_TRIAGE_REASON && (!notes || !notes.trim() || notes.length > schema.maxLength)) {
      return settle('failed', 'The Other explanation is missing or too long.');
    }
  }
  if (!isConcreteEtag(row._etag)) return settle('failed', 'Dataverse returned no version for the request, so it was not changed. Close again to retry.');
  if (!(await resolvePhaseAdmission({ requestId, cycleCode: cycle }))) return settle('failed', 'The request is not open for Initial Assessment.');
  /** @type {{ outcome: 'started'|'existing', target: string, version: string|null, reservationToken?: string, state?: string }|null} */
  let screen = null;
  if (item.target === 'chairs-yes') {
    const target = j27IntegrityTarget();
    if (!target) return settle('failed', 'Automatic integrity screening is off, so Recommended Invite was not written.');
    if (!(await screenable(target, row))) return settle('failed', 'This request cannot get an integrity screen here, so Recommended Invite was not written.');
    const dispatched = await dispatchScreen(target, row._etag);
    if (dispatched.outcome === 'blocked') {
      return settle('failed', dispatched.state === 'start-failed'
        ? 'The integrity screen could not be started, so Recommended Invite was not written. Close again to retry.'
        : `An earlier integrity screen for this request ${dispatched.state === 'failed' ? 'failed' : dispatched.state === 'skipped' ? 'was skipped' : 'is in an unknown state'}, so Recommended Invite was not written. Ask an admin to check the screen.`);
    }
    screen = { ...dispatched, target };
  }
  // Undo this attempt's own reservation when it stops before writing.
  const unreserve = async () => {
    if (screen?.outcome !== 'started' || !screen.version) return;
    await releaseJ27IntegrityReservation({ target: screen.target, requestId, version: screen.version, reservationToken: screen.reservationToken })
      .catch((error) => console.error('Triage close could not release an integrity reservation:', error));
  };
  if (screen && !(await resolvePhaseAdmission({ requestId, cycleCode: cycle }))) {
    await unreserve();
    return settle('failed', 'The request is not open for Initial Assessment.');
  }
  // Hold these locks through commit: a move or take-over must see the refreshed
  // lease even when the old timestamp expires while the UPDATE is committing.
  const refresh = await withTriageRequestLock(host, requestId, async (client) => {
    if (!(await lockDriver(client, host, cycle, actor))) {
      if (!recovered) await release(client);
      return 'not-driver';
    }
    const refreshedItem = await client.query(
      `UPDATE triage_close_items i SET attempt_at = statement_timestamp()
         FROM triage_close_runs r
        WHERE i.run_id = $1 AND i.request_id = $2 AND i.attempts = $3 AND i.state = 'attempting'
          AND i.attempt_at >= statement_timestamp() - INTERVAL '5 minutes'
          AND r.run_id = i.run_id AND r.target_host = $4 AND r.cycle_code = $5
          AND r.finished_at IS NULL AND r.superseded_by IS NULL
        RETURNING 1`, [runId, requestId, attempt, host, cycle]);
    if (refreshedItem.rows.length === 1) return 'refreshed';
    if (!recovered) await release(client);
    return 'busy';
  });
  if (refresh === 'not-driver') { await unreserve(); return null; }
  if (refresh === 'busy') { await unreserve(); return 'busy'; }
  /** @type {Record<string, unknown>} */
  const patch = { wmkf_phaseistatus: targetStatus };
  if (reasoned) patch.wmkf_declinereason = reason;
  if (reasoned && reason === OTHER_TRIAGE_REASON) patch.wmkf_denialnotes = notes;
  try {
    await updateById(requestId, patch, { ifMatch: row._etag, actingUserSystemId: actor, noFallback: true });
  } catch (error) {
    const statusCode = /** @type {any} */ (error)?.status;
    if (statusCode === 412) {
      await unreserve();
      const current = await readRequest(requestId).catch(() => undefined);
      if (recovered && current === undefined) return 'uncertain';
      if (current?.akoya_requestid && linkedCycleCode(current) === cycle && inCloseScope(current, closeScope) && sameTarget(current)) {
        if (recovered) return confirm(true, item.target === 'chairs-yes' ? await reconcileScreen(current) : null);
        return settle('skipped', `${doneLabel}.`);
      }
      return settle('failed', 'The request changed during the close. Close again to retry.');
    }
    if (statusCode === 429) {
      console.error('Triage meeting close write throttled:', error);
      if (recovered) return 'uncertain';
      await unreserve();
      return await release() ? 'throttled' : 'busy';
    }
    console.error('Triage meeting close write failed:', error);
    // An ambiguous write keeps its reservation: recovery re-reads and reconciles.
    if (statusCode === 408 || !(Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 500)) return 'uncertain';
    await unreserve();
    return settle('failed', 'Dataverse did not accept the change. Close again to retry.');
  }
  if (screen) {
    if (screen.outcome === 'existing' && screen.state !== 'completed') {
      const current = await readRequest(requestId).catch(() => null);
      if (!current?.akoya_requestid || !isConcreteEtag(current._etag)) return confirm(false, { outcome: 'unconfirmed' });
      return confirm(false, await reconcileScreen(current));
    }
    const confirmed = screen.outcome === 'existing' ? 'existing'
      : await confirmJ27IntegritySchedule({ target: screen.target, requestId, version: screen.version })
        .then((ok) => (ok ? 'scheduled' : 'unconfirmed'), (error) => { console.error('Triage close screen confirmation failed:', error); return 'unconfirmed'; });
    return confirm(false, { outcome: confirmed, version: screen.version });
  }
  if (item.target === 'chairs-no') {
    // Plan section 8, requirement 12: Dynamics must keep the reason with the status.
    const back = await readRequest(requestId).catch(() => undefined);
    if (!back?.akoya_requestid) return 'uncertain';
    if (!sameTarget(back)) {
      return settle('failed', 'Recommended Do Not Invite was written, but Dynamics did not keep its reason. Check this request in Dynamics.',
        back.wmkf_phaseistatus ?? null);
    }
  }
  return confirm();

  /** @param {string} target @param {Record<string, any>} request */
  async function screenable(target, request) {
    const simulation = j27IntegritySimulationRequestIds();
    if (simulation.length) return requestId === simulation[0];
    return isJ27IntegrityScreenable({ target, requestId, request });
  }

  /**
   * Reserve and start a screen for this version, or accept a compatible one.
   * @param {string} target @param {string} version
   * @returns {Promise<{ outcome: 'started'|'existing', version: string|null, state?: string, reservationToken?: string }|{ outcome: 'blocked', state: string, version?: null }>}
   */
  async function dispatchScreen(target, version) {
    if (!Number.isSafeInteger(profileId) || /** @type {number} */ (profileId) < 1) return { outcome: 'blocked', state: 'unknown' };
    const reserved = await reserveJ27IntegrityScreen({ target, requestId, profileId, version });
    if (reserved.outcome === 'reserved' || reserved.outcome === 'recovered') {
      const { startJ27IntegrityWorkflow } = await import('./j27-integrity-dispatch');
      if (await startJ27IntegrityWorkflow({ target, requestId, version: reserved.version })) {
        return { outcome: 'started', version: reserved.version, reservationToken: reserved.reservationToken };
      }
      await releaseJ27IntegrityReservation({ target, requestId, version: reserved.version, reservationToken: reserved.reservationToken }).catch(() => {});
      return { outcome: 'blocked', state: 'start-failed' };
    }
    if (['confirmed_queued', 'running', 'completed'].includes(reserved.outcome)) {
      return { outcome: 'existing', version: null, state: reserved.outcome };
    }
    return { outcome: 'blocked', state: reserved.outcome };
  }

  /**
   * Recommended Invite already written by an earlier attempt: make sure a screen
   * runs, with the request's current version (no PATCH).
   * @param {Record<string, any>} current
   * @returns {Promise<{ outcome: string, version: string|null }>}
   */
  async function reconcileScreen(current) {
    const target = j27IntegrityTarget();
    if (!target || !isConcreteEtag(current._etag) || !(await screenable(target, current))) return { outcome: 'not-started', version: null };
    const dispatched = await dispatchScreen(target, current._etag);
    if (dispatched.outcome === 'existing') return { outcome: 'existing', version: null };
    if (dispatched.outcome !== 'started') return { outcome: 'not-started', version: null };
    const ok = await confirmJ27IntegritySchedule({ target, requestId, version: dispatched.version }).catch(() => false);
    return { outcome: ok ? 'scheduled' : 'unconfirmed', version: dispatched.version };
  }
}

/**
 * After the last item: store the current band of every living proposal in the
 * close's scope that has no placement, from a fresh read, so the next meeting
 * starts where this one ended. A rehearsal never stores bands for real proposals,
 * and a real close never stores them for test requests.
 * Finalizers serialize on the run row after locking the surviving requests.
 * @param {string} host @param {string} cycle @param {string} actor @param {'real'|'rehearsal'} closeScope @param {string} runId
 */
async function storeSurvivors(host, cycle, actor, closeScope, runId) {
  const surviving = (await loadMeetingRows(cycle)).filter((item) => !item.placed && inCloseScope(item.row, closeScope));
  const ids = surviving.map((item) => item.requestId);
  const leads = surviving.map((item) => item.leadPdId);
  return withTriageTransaction(async (client) => {
    if (ids.length) await client.query(
      `SELECT pg_advisory_xact_lock(k)
         FROM (
           SELECT DISTINCT hashtextextended('triage:' || $1 || ':' || lower(id::text), 0) AS k
             FROM unnest($2::uuid[]) AS id
         ) s
        ORDER BY k`,
      [host, ids],
    );
    if (!(await lockDriver(client, host, cycle, actor))) throw new FinalizationStopped('not-driver');
    const run = await client.query(
      `SELECT finished_at, superseded_by
         FROM triage_close_runs
        WHERE run_id = $1 AND target_host = $2 AND cycle_code = $3
          FOR UPDATE`,
      [runId, host, cycle],
    );
    if (!run.rows.length) throw new FinalizationStopped('not-found');
    if (run.rows[0].superseded_by) throw new FinalizationStopped('superseded');
    if (run.rows[0].finished_at) throw new FinalizationStopped('already-finished');
    const open = await client.query(
      `SELECT 1
         FROM triage_close_items
        WHERE run_id = $1 AND state IN ('pending', 'attempting')
        LIMIT 1`,
      [runId],
    );
    if (open.rows.length) throw new FinalizationStopped('open-items');
    if (ids.length) await client.query(
      `INSERT INTO triage_placements (
         target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by
       )
       SELECT $1,
              s.request_id,
              $2,
              CASE WHEN r.recommendation = 'triage' THEN 'below' ELSE 'above' END,
              CASE WHEN r.recommendation = 'triage' THEN r.reason ELSE NULL END,
              CASE WHEN r.recommendation = 'triage' AND r.reason = $6 THEN r.notes ELSE NULL END,
              GREATEST(
                statement_timestamp(),
                COALESCE(r.updated_at, '-infinity'::timestamptz)
              ),
              $3
         FROM unnest($4::uuid[], $5::uuid[]) AS s(request_id, lead_pd_id)
         LEFT JOIN triage_recommendations r
           ON r.target_host = $1
          AND r.request_id = s.request_id
          AND r.pd_systemuser_id = s.lead_pd_id
       ON CONFLICT (target_host, request_id) DO NOTHING`,
      [host, cycle, lower(actor), ids, leads, OTHER_TRIAGE_REASON],
    );
    await client.query(
      `UPDATE triage_close_runs
          SET finished_at = statement_timestamp()
        WHERE run_id = $1`,
      [runId],
    );
    return { stored: true, reason: null };
  }).catch((error) => {
    if (error instanceof FinalizationStopped) return { stored: false, reason: error.message };
    throw error;
  });
}
