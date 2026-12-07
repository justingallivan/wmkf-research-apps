// @ts-check
/**
 * J27 triage meeting screen, slice 2a (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md;
 * D83 in docs/plans/J27_ALIGNMENT_LOG_2026-10-24.md).
 *
 * Working state is Postgres (migration 116): the driver, each proposal's band,
 * and a permanent move log. Dataverse is written only by the close (slice 2b,
 * docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md): an ordinary close marks
 * every Below-the-line proposal Not Scored with its reason; the about-50 close also
 * marks every Above-the-line proposal Scored. Each close runs from a manifest frozen
 * when it starts (migration 122), one outcome per proposal.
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
import { withTriageDriverLock, withTriageRequestLock } from './triage-request-lock';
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
/** The driver picks the close kind when closing (D83 (21)); the final close is a later slice. */
export const CLOSE_KINDS = Object.freeze(['ordinary', 'about-50']);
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
 * @param {{ band: string, reason: number|null, notes: string|null, survivor_recommendation?: string|null, placed_at?: any }|null|undefined} placement
 * @param {{ recommendation: string, reason: number|null, notes: string, updatedAt: any }|null|undefined} recommendation
 */
export function deriveBand(placement, recommendation) {
  if (placement) {
    const survivorChanged = Boolean(placement.survivor_recommendation &&
      (placement.survivor_recommendation !== (recommendation?.recommendation ?? 'none')
        || (recommendation?.recommendation === 'triage' && (placement.reason !== recommendation.reason
          || (placement.reason === OTHER_TRIAGE_REASON && (placement.notes ?? '') !== recommendation.notes)))));
    const changed = survivorChanged || Boolean(recommendation?.updatedAt && placement.placed_at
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
 * A Scored proposal is never written by these closes: Below the line it is decided
 * at the final meeting (Q1); Above the line it is already Scored. Bubble carries over.
 * @param {string} kind @param {string} band @param {number|null} status raw wmkf_phaseistatus
 * @returns {'not-scored'|'scored'|null}
 */
export function closeTarget(kind, band, status) {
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
        `SELECT request_id, band, reason, notes, placed_at, survivor_recommendation FROM triage_placements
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
  await withTriageDriverLock(host, cycle, 'take-over', (client) => client.query(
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
  )).catch((error) => {
    if (error?.code === '55P03') fail('A meeting write is still in progress. Try taking over again.', 409);
    throw error;
  });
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
             notes = EXCLUDED.notes, placed_at = NOW(), placed_by = EXCLUDED.placed_by, survivor_recommendation = NULL,
             closing_run = NULL, closing_at = NULL, closing_attempt = NULL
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
 * The same function shapes the browser's confirmation, so both see one plan.
 * @param {Awaited<ReturnType<typeof loadMeetingRows>>} items
 * @param {'ordinary'|'about-50'} kind @param {'real'|'rehearsal'} closeScope
 */
function planClose(items, kind, closeScope) {
  const inScope = items.filter((item) => inCloseScope(item.row, closeScope))
    .sort((a, b) => String(a.row.akoya_requestnum).localeCompare(String(b.row.akoya_requestnum)));
  const planned = [];
  const blockers = [];
  for (const item of inScope) {
    const status = item.row.wmkf_phaseistatus ?? null;
    const target = closeTarget(kind, item.band, status);
    // About-50: Above the line by default is not a decision (owner, Session 716).
    if (kind === 'about-50' && item.band === 'above' && !item.recommendation) {
      blockers.push({ item, message: 'no lead Program Director recommendation' });
      continue;
    }
    if (!target) continue;
    if (target === 'not-scored' && (item.reason === null || item.reason === undefined)) {
      blockers.push({ item, message: 'no triage reason' });
      continue;
    }
    const reason = target === 'not-scored' ? Number(item.reason) : null;
    const notes = reason === OTHER_TRIAGE_REASON ? item.notes || null : null;
    planned.push({
      requestId: item.requestId,
      requestNumber: item.row.akoya_requestnum || null,
      band: /** @type {'above'|'below'} */ (item.band),
      status,
      target,
      reason,
      notes,
      leadPdId: item.leadPdId,
      key: rowCloseKey(item),
      recommendation: item.recommendation?.recommendation ?? null,
    });
  }
  return { planned, blockers };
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
 * driver confirmed. In one statement, while the caller drives, it stores the run
 * and its manifest, and supersedes an older close with no attempting items of the cycle in the
 * same scope (unprocessed proposals are recorded as not processed; nothing is
 * written). A rehearsal never replaces a real close, nor the reverse.
 * Then it processes the first batch.
 * @param {{ cycleCode: unknown, kind: unknown, scope: unknown, replacesRunId: unknown, confirmed: unknown, actor: string, actorName: string|null }} args
 */
export async function startClose({ cycleCode, kind, scope: closeScope, replacesRunId, confirmed, actor, actorName }) {
  const cycle = requireCycle(cycleCode);
  if (typeof kind !== 'string' || !CLOSE_KINDS.includes(kind)) fail('Choose which close to run. Reload and close again.', 400);
  if (typeof closeScope !== 'string' || !CLOSE_SCOPES.includes(closeScope)) fail('Choose a real close or a rehearsal close. Reload and close again.', 400);
  if (!testRequestIsolationEnabled()) fail('Test requests cannot be told apart here, so the meeting cannot be closed.', 409);
  if (replacesRunId !== null && !isGuid(replacesRunId)) fail('replacesRunId must be a GUID or null.', 400);
  const shown = parseConfirmed(confirmed);
  const host = targetHost();
  await requireDriver(host, cycle, actor);
  const closeKind = /** @type {'ordinary'|'about-50'} */ (kind);
  const runScope = /** @type {'real'|'rehearsal'} */ (closeScope);
  const { planned, blockers } = planClose(await loadMeetingRows(cycle), closeKind, runScope);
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
    fail(`The close cannot start: ${blockers.map((b) => `${b.item.row.akoya_requestnum || b.item.requestId} has ${b.message}`).join('; ')}.`, 409);
  }
  if (changed) {
    fail('The meeting changed since you opened Close. Cancel, review the updated list and close again.', 409);
  }
  const runId = randomUUID();
  const { rows } = await sql.query(
    `WITH d AS (
       SELECT 1 FROM triage_meeting_driver
        WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $3
        FOR SHARE
     ),
     current_run AS (
       SELECT run_id FROM triage_close_runs
        WHERE target_host = $1 AND cycle_code = $2 AND scope = $5 AND has_manifest AND finished_at IS NULL
          AND EXISTS (SELECT 1 FROM d)
        FOR UPDATE
     ),
     reviewed AS (SELECT (SELECT run_id FROM current_run) IS NOT DISTINCT FROM $21::uuid AS matches),
     locked_items AS MATERIALIZED (
       SELECT i.state FROM triage_close_items i JOIN current_run USING (run_id)
        ORDER BY i.position FOR UPDATE OF i
     ),
     blocked AS (SELECT 1 FROM locked_items WHERE state = 'attempting'),
     old AS (
       UPDATE triage_close_runs SET finished_at = NOW(), superseded_by = $4
        WHERE run_id IN (SELECT run_id FROM current_run) AND (SELECT matches FROM reviewed) AND NOT EXISTS (SELECT 1 FROM blocked)
       RETURNING run_id
     ),
     sup AS (
       UPDATE triage_close_items i
          SET state = 'skipped', message = 'Not processed: a later close replaced this one.', settled_at = NOW()
         FROM old WHERE i.run_id = old.run_id AND i.state = 'pending'
       RETURNING i.*
     ),
     logged AS (
       INSERT INTO triage_moves (target_host, cycle_code, request_id, action, from_band, reason, notes, message, run_id, actor_systemuser_id, actor_name)
       SELECT $1, $2, request_id, 'close-skipped', band, reason, notes, message, run_id, $3, $20 FROM sup
     ),
     run AS (
       INSERT INTO triage_close_runs (run_id, target_host, cycle_code, scope, kind, has_manifest, confirmed_hash, confirmed_count, started_by)
       SELECT $4, $1, $2, $5, $6, TRUE, $7, $8, $3 FROM d, (SELECT count(*) FROM old) retired
        WHERE (SELECT matches FROM reviewed) AND NOT EXISTS (SELECT 1 FROM blocked)
       RETURNING run_id
     ),
     items AS (
       INSERT INTO triage_close_items (run_id, request_id, position, request_number, band, expected_status, target, reason, notes, lead_pd_id, close_key, recommendation)
       SELECT run.run_id, s.request_id, s.position, s.request_number, s.band, s.expected_status, s.target, s.reason, s.notes, s.lead_pd_id, s.close_key, s.recommendation
         FROM run, unnest($9::uuid[], $10::int[], $11::text[], $12::text[], $13::int[], $14::text[], $15::int[], $16::text[], $17::uuid[], $18::text[], $19::text[])
              AS s(request_id, position, request_number, band, expected_status, target, reason, notes, lead_pd_id, close_key, recommendation)
       RETURNING 1
     )
     SELECT (SELECT count(*) FROM run)::int AS started, EXISTS (SELECT 1 FROM d) AND NOT (SELECT matches FROM reviewed) AS mismatch, EXISTS (SELECT 1 FROM blocked) AS blocked`,
    [host, cycle, lower(actor), runId, runScope, closeKind,
      confirmedHash(planned.map((p) => [p.requestId, p.key])), planned.length,
      planned.map((p) => p.requestId), planned.map((_, i) => i), planned.map((p) => p.requestNumber),
      planned.map((p) => p.band), planned.map((p) => p.status), planned.map((p) => p.target),
      planned.map((p) => p.reason), planned.map((p) => p.notes), planned.map((p) => p.leadPdId), planned.map((p) => p.key),
      planned.map((p) => p.recommendation), actorName, typeof replacesRunId === 'string' ? replacesRunId.trim() : null],
  ).catch((error) => {
    if (error?.code === '23505') fail('Another close started; reload and review.', 409);
    throw error;
  });
  if (rows[0]?.mismatch) fail('Another close started; reload and review.', 409);
  if (rows[0]?.blocked) fail(resumeFirst, 409);
  if (rows[0]?.started !== 1) fail('Only the driver can close the meeting. Take over to drive.', 403);
  return processRun({ host, cycle, runId, kind: closeKind, closeScope: runScope, actor, actorName });
}

/**
 * Resume a close: exactly its stored manifest, nothing the request sends. A
 * repeat delivery of a finished close returns its stored outcomes.
 * @param {{ cycleCode: unknown, runId: unknown, actor: string, actorName: string|null }} args
 */
export async function resumeClose({ cycleCode, runId, actor, actorName }) {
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
  return processRun({ host, cycle, runId: run, kind: r.kind, closeScope: r.scope, actor, actorName });
}

/**
 * The run's outcomes so far, from its manifest: every settled proposal and how
 * many remain.
 * @param {string} runId
 */
async function readRunOutcomes(runId) {
  const { rows } = await sql.query(
    `SELECT i.request_id, i.request_number, i.target, i.state, i.message, r.finished_at, r.superseded_by
       FROM triage_close_runs r LEFT JOIN triage_close_items i ON i.run_id = r.run_id
      WHERE r.run_id = $1 ORDER BY i.position`,
    [runId],
  );
  const items = rows.filter((row) => row.request_id);
  const outcomes = items.filter((row) => ['confirmed', 'skipped', 'failed'].includes(row.state)).map((row) => ({
    requestId: lower(row.request_id), requestNumber: row.request_number || null, target: row.target, result: row.state, message: row.message || null,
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
 * @param {{ host: string, cycle: string, runId: string, kind: 'ordinary'|'about-50', closeScope: 'real'|'rehearsal', actor: string, actorName: string|null }} args
 */
async function processRun({ host, cycle, runId, kind, closeScope, actor, actorName }) {
  const { rows: open } = await sql.query(
    `SELECT request_id, state, attempts, (attempt_at < NOW() - INTERVAL '5 minutes') AS lapsed,
            band, expected_status, target, reason, notes, lead_pd_id, close_key, recommendation
       FROM triage_close_items WHERE run_id = $1 AND state IN ('pending', 'attempting')
      ORDER BY position`,
    [runId],
  );
  /** @type {string|null} */
  let stopped = null;
  /** @type {string|undefined} */
  let uncertain;
  const busy = 'Another request is still closing a proposal in this close. Wait a few minutes, then resume.';
  if (open.length) {
    const scope = await loadTriageMeetingScope();
    /** @type {Awaited<ReturnType<typeof getReasonMetadata>>|null} */
    let schema = null;
    for (const item of open.slice(0, CLOSE_BATCH_SIZE)) {
      if (item.state === 'attempting' && !item.lapsed) { stopped = busy; break; }
      if (item.target === 'not-scored' && !schema) schema = await getReasonMetadata();
      let outcome;
      try {
        outcome = await closeItem({ host, cycle, runId, item, scope, closeScope, schema, actor, actorName });
      } catch (error) {
        // Keep what this call already did; the uncertain row is named so it can be checked.
        console.error('Triage meeting close stopped:', error);
        stopped = 'The close stopped on a database error. Check this proposal in Dataverse, then resume.';
        uncertain = lower(item.request_id) || undefined;
        break;
      }
      if (outcome === 'uncertain') {
        uncertain = lower(item.request_id) || undefined;
        stopped = 'Dataverse did not confirm the write. Wait a few minutes, then resume to check the proposal.';
        break;
      }
      if (outcome === 'busy') { stopped = busy; break; }
      if (!outcome) { stopped = 'Someone else took over the meeting. The close stopped.'; break; }
    }
  }
  const state = await readRunOutcomes(runId);
  const base = { runId, kind, scope: closeScope, outcomes: state.outcomes, remaining: state.remaining };
  if (state.superseded) return { ...base, finished: false, stopped: 'A later close replaced this one.' };
  if (stopped) return { ...base, finished: false, stopped, ...(uncertain ? { uncertain } : {}) };
  if (state.remaining > 0) return { ...base, finished: false };
  if (!state.finished) {
    let stored;
    try {
      stored = await storeSurvivors(host, cycle, actor, closeScope, runId);
    } catch (error) {
      console.error('Triage meeting survivor placements failed:', error);
      return { ...base, finished: false, stopped: 'Every proposal was processed, but the bands for the next meeting were not saved. Resume the close.' };
    }
    if (!stored) {
      const actual = await readRunOutcomes(runId);
      return { ...base, outcomes: actual.outcomes, remaining: actual.remaining, finished: false,
        stopped: actual.superseded ? 'A later close replaced this one.'
          : actual.finished ? 'Another request finished this close.' : 'The run changed or someone else took over. Resume the close.' };
    }
  }
  return { ...base, finished: true };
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

/** @param {string} host @param {string} requestId @param {string} runId @param {number} attempt */
async function deletePlacement(host, requestId, runId, attempt) {
  await sql.query('DELETE FROM triage_placements WHERE target_host = $1 AND request_id = $2 AND closing_run = $3 AND closing_attempt = $4',
    [host, requestId, runId, attempt]);
}

/**
 * Claim a proposal for this close immediately before its Dataverse write. In one
 * statement: the caller still drives, the proposal is still in the confirmed band
 * (Below the line with the confirmed reason and Other notes, or Above the line),
 * and no other live close holds it. The claim pins the placement, so a later move
 * or recommendation change cannot alter what is being written; moves are refused
 * while it is held (`closing_run`). An Above claim with no placement stores one, so
 * a Scored proposal stays Above the line.
 * @param {{ host: string, cycle: string, requestId: string, leadPdId: string|null, actor: string, runId: string, band: 'above'|'below', reason: number|null, notes: string|null, recommendation: string|null, attempt: number }} args
 * @returns {Promise<{ claimed: boolean, driving: boolean, busy: boolean }>}
 */
async function claimForClose({ host, cycle, requestId, leadPdId, actor, runId, band, reason, notes, recommendation, attempt }) {
  const result = await withTriageRequestLock(host, requestId, (client) => client.query(
    `WITH d AS (
       SELECT 1 FROM triage_meeting_driver
        WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $5
        FOR SHARE
     ),
     owner AS (SELECT 1 FROM triage_close_items WHERE run_id = $6 AND request_id = $3
                AND attempts = $12 AND state = 'attempting' FOR SHARE),
     p AS (SELECT band, reason, notes, closing_run, closing_at FROM triage_placements WHERE target_host = $1 AND request_id = $3),
     r AS (SELECT recommendation, reason, notes FROM triage_recommendations
            WHERE target_host = $1 AND request_id = $3 AND pd_systemuser_id = $4),
     eff AS (
       SELECT CASE WHEN EXISTS (SELECT 1 FROM p) THEN (SELECT band FROM p)
                   WHEN (SELECT recommendation FROM r) = 'triage' THEN 'below' ELSE 'above' END AS band,
              CASE WHEN EXISTS (SELECT 1 FROM p) THEN (SELECT reason FROM p) ELSE (SELECT reason FROM r) END AS reason,
              CASE WHEN EXISTS (SELECT 1 FROM p) THEN (SELECT notes FROM p) ELSE (SELECT notes FROM r) END AS notes
     ),
     claim AS (
       INSERT INTO triage_placements (target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by, closing_run, closing_at, closing_attempt)
       SELECT $1, $3, $2, $10::text, $7::int, $8::text, statement_timestamp(), $5, $6, statement_timestamp(), $12 FROM d, eff, owner
        WHERE (SELECT recommendation FROM r) IS NOT DISTINCT FROM $11::text
          AND eff.band = $10::text
          AND ($10::text <> 'below' OR (eff.reason = $7::int
               AND ($7::int <> $9::int OR COALESCE(eff.notes, '') = COALESCE($8::text, ''))))
       ON CONFLICT (target_host, request_id) DO UPDATE
         SET closing_run = EXCLUDED.closing_run, closing_at = statement_timestamp(), closing_attempt = EXCLUDED.closing_attempt
         WHERE (SELECT recommendation FROM r) IS NOT DISTINCT FROM $11::text
           AND triage_placements.band = $10::text
           AND ($10::text <> 'below' OR (triage_placements.reason = $7::int
                AND ($7::int <> $9::int OR COALESCE(triage_placements.notes, '') = COALESCE($8::text, ''))))
           AND (triage_placements.closing_run IS NULL OR (triage_placements.closing_run = $6 AND triage_placements.closing_attempt = $12)
                OR (triage_placements.closing_run <> $6 AND triage_placements.closing_at < statement_timestamp() - INTERVAL '5 minutes'))
       RETURNING 1
     )
     SELECT (SELECT count(*) FROM claim)::int AS claimed, (SELECT count(*) FROM d)::int AS driving,
            (NOT EXISTS (SELECT 1 FROM owner) OR EXISTS (SELECT 1 FROM p
              WHERE closing_run <> $6 AND closing_at >= statement_timestamp() - INTERVAL '5 minutes'
                AND band = $10 AND (SELECT recommendation FROM r) IS NOT DISTINCT FROM $11
                AND ($10 <> 'below' OR (reason = $7 AND ($7 <> $9 OR COALESCE(notes, '') = COALESCE($8, ''))))
            )) AS busy`,
    [host, cycle, requestId, leadPdId, lower(actor), runId,
      band === 'below' ? reason : null, band === 'below' ? notes : null, OTHER_TRIAGE_REASON, band, recommendation, attempt],
  ));
  const row = result.rows[0] || {};
  return { claimed: row.claimed === 1, driving: row.driving === 1, busy: row.busy === true };
}

/** @param {string} host @param {string} requestId @param {string} runId @param {number} attempt */
async function releaseClaim(host, requestId, runId, attempt) {
  await sql.query(
    'UPDATE triage_placements SET closing_run = NULL, closing_at = NULL, closing_attempt = NULL WHERE target_host = $1 AND request_id = $2 AND closing_run = $3 AND closing_attempt = $4',
    [host, requestId, runId, attempt],
  );
}

/**
 * Close one manifest proposal (plan section 8, requirements 5–7).
 *
 * The item is acquired first (pending, or a lapsed attempt, → attempting, while
 * the caller drives), so two deliveries never write the same proposal. Then: a
 * fresh read and checks, a conditional placement claim, and one staff-attributed,
 * ETag-conditional PATCH of the item's target (Not Scored with its reason, or
 * Scored). A recorded Not Scored is never overwritten. The item's outcome and its
 * log row are written in one statement.
 *
 * Returns null, writing nothing, when the caller is no longer the driver (the
 * batch stops there), and 'busy' when another delivery holds the item.
 * @param {{ host: string, cycle: string, runId: string, item: Record<string, any>, scope: any, closeScope: 'real'|'rehearsal', schema: Awaited<ReturnType<typeof getReasonMetadata>>|null, actor: string, actorName: string|null }} args
 * @returns {Promise<{ requestId: string, result: 'confirmed'|'skipped'|'failed', message: string|null }|null|'busy'|'uncertain'>}
 */
async function closeItem({ host, cycle, runId, item, scope, closeScope, schema, actor, actorName }) {
  const requestId = /** @type {string} */ (lower(item.request_id));
  const acquired = await sql.query(
    `WITH acquired AS (
       UPDATE triage_close_items SET state = 'attempting', attempts = attempts + 1, attempt_at = NOW()
      WHERE run_id = $1 AND request_id = $2 AND attempts = $3
        AND (state = 'pending' OR (state = 'attempting' AND attempt_at < NOW() - INTERVAL '5 minutes'))
        AND EXISTS (SELECT 1 FROM triage_meeting_driver
                     WHERE target_host = $4 AND cycle_code = $5 AND driver_systemuser_id = $6)
      RETURNING attempts
     ), handoff AS (
       UPDATE triage_placements p SET closing_attempt = a.attempts, closing_at = NOW()
         FROM acquired a WHERE p.target_host = $4 AND p.request_id = $2 AND p.closing_run = $1
           AND p.closing_attempt < a.attempts
       RETURNING 1
     )
     SELECT attempts, EXISTS (SELECT 1 FROM handoff) AS inherited FROM acquired`,
    [runId, requestId, item.attempts, host, cycle, lower(actor)],
  );
  if (!acquired.rows[0]) return (await readDriver(host, cycle))?.id === lower(actor) ? 'busy' : null;
  const attempt = Number(acquired.rows[0].attempts);
  // A proposal acquired before may already carry this close's write.
  const recovered = item.state === 'attempting';
  const band = /** @type {'above'|'below'} */ (item.band);
  const reason = item.reason === null || item.reason === undefined ? null : Number(item.reason);
  const notes = item.notes ?? null;
  let claimed = acquired.rows[0].inherited === true;

  /** Hand the item back untouched: the batch stops here. */
  const release = async () => {
    if (claimed) await releaseClaim(host, requestId, runId, attempt);
    await sql.query(
      `UPDATE triage_close_items SET state = 'pending', attempt_at = NULL
        WHERE run_id = $1 AND request_id = $2 AND attempts = $3 AND state = 'attempting'`,
      [runId, requestId, attempt],
    );
    return null;
  };
  /** @param {'confirmed'|'skipped'|'failed'} result @param {string|null} message @param {number|null} [writtenStatus] */
  const settle = async (result, message, writtenStatus = null) => {
    if (claimed && result !== 'confirmed') await releaseClaim(host, requestId, runId, attempt);
    await sql.query(
      `WITH up AS (
         UPDATE triage_close_items SET state = $3, message = $4, written_status = $5, settled_at = NOW()
          WHERE run_id = $1 AND request_id = $2 AND attempts = $6 AND state = 'attempting'
         RETURNING band, reason, notes
       )
       INSERT INTO triage_moves (target_host, cycle_code, request_id, action, from_band, reason, notes, message, run_id, actor_systemuser_id, actor_name)
       SELECT $7, $8, $2, 'close-' || $3::text, up.band, up.reason, up.notes, $4, $1, $9, $10 FROM up`,
      [runId, requestId, result, message, writtenStatus, attempt, host, cycle, lower(actor), actorName],
    );
    return { requestId, result, message };
  };

  const row = await readRequest(requestId).catch((error) => { console.error('Triage close read failed:', error); return undefined; });
  const lead = row?.akoya_requestid ? lower(row._wmkf_programdirector_value) : null;
  const guard = row?.akoya_requestid
    ? await readCloseGuard(host, cycle, requestId, lead, actor)
    : { driving: (await readDriver(host, cycle))?.id === lower(actor), recommendation: null, band: null, reason: null, notes: '' };
  // A recovery that has not checked the target yet must preserve the prior ambiguous write.
  if (!guard.driving) return recovered ? null : release();
  if (row === undefined && recovered) return 'uncertain';
  if (row === undefined) return settle('failed', 'Dataverse could not be read. Close again to retry.');
  if (!row?.akoya_requestid || linkedCycleCode(row) !== cycle) return settle('failed', 'The request is no longer in this cycle.');
  if (!inCloseScope(row, closeScope)) {
    return settle('skipped', closeScope === 'rehearsal'
      ? 'Not a test request, so a rehearsal close does not mark it.'
      : 'A test request, or its test status could not be read, so a real close does not mark it.');
  }
  const status = row.wmkf_phaseistatus ?? null;
  /** @param {Record<string, any>} current */
  const sameTarget = (current) => item.target === 'scored'
    ? current.wmkf_phaseistatus === SCORING_STATUS.yes
    : current.wmkf_phaseistatus === SCORING_STATUS.no && current.wmkf_declinereason === reason
      && (reason !== OTHER_TRIAGE_REASON || (current.wmkf_denialnotes ?? '') === (notes ?? ''));
  const confirm = async (earlier = false) => {
    const scored = item.target === 'scored';
    const cleanup = scored ? releaseClaim : deletePlacement;
    await cleanup(host, requestId, runId, attempt).catch((error) => console.error('Triage placement cleanup failed:', error));
    const label = scored ? 'Already Scored' : 'Already Not Scored with this reason';
    return settle('confirmed', earlier ? `${label} (an earlier attempt of this close may have written it).` : null,
      scored ? SCORING_STATUS.yes : SCORING_STATUS.no);
  };
  if (sameTarget(row)) {
    if (recovered) return confirm(true);
    return settle('skipped', item.target === 'scored' ? 'Already Scored.' : 'Already Not Scored with this reason.');
  }
  if (item.target === 'not-scored' && status === SCORING_STATUS.no) {
    return settle('skipped', 'Already Not Scored with a different reason; left unchanged.');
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
  if (item.target === 'not-scored') {
    if (!schema?.options.some((option) => option.value === reason && option.available)) {
      return settle('failed', 'The triage reason is not available in Dataverse.');
    }
    if (reason === OTHER_TRIAGE_REASON && (!notes || !notes.trim() || notes.length > schema.maxLength)) {
      return settle('failed', 'The Other explanation is missing or too long.');
    }
  }
  if (!isConcreteEtag(row._etag)) return settle('failed', 'Dataverse returned no version for the request, so it was not changed. Close again to retry.');
  if (!(await resolvePhaseAdmission({ requestId, cycleCode: cycle }))) return settle('failed', 'The request is not open for Initial Assessment.');
  const claim = await claimForClose({ host, cycle, requestId, leadPdId: lead, actor, runId, band, reason, notes,
    recommendation: item.recommendation, attempt });
  if (!claim.driving) return release();
  if (!claim.claimed && claim.busy) { await release(); return 'busy'; }
  if (!claim.claimed) return settle('skipped', 'Moved or changed while the close was running; not marked.');
  claimed = true;
  /** @type {Record<string, unknown>} */
  const patch = item.target === 'scored'
    ? { wmkf_phaseistatus: SCORING_STATUS.yes }
    : { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: reason };
  if (item.target === 'not-scored' && reason === OTHER_TRIAGE_REASON) patch.wmkf_denialnotes = notes;
  try {
    const dispatched = await withTriageDriverLock(host, cycle, 'dispatch', async (client) => {
      if ((await readDriver(host, cycle, client))?.id !== lower(actor)) return false;
      await updateById(requestId, patch, { ifMatch: row._etag, actingUserSystemId: actor, noFallback: true });
      return true;
    });
    if (!dispatched) return release();
  } catch (error) {
    if (/** @type {any} */ (error)?.status === 412) {
      const current = await readRequest(requestId).catch(() => undefined);
      if (current === undefined) return 'uncertain';
      if (current && sameTarget(current)) return confirm(true);
      return settle('failed', 'The request changed during the close. Close again to retry.');
    }
    console.error('Triage meeting close write failed:', error);
    const statusCode = /** @type {any} */ (error)?.status;
    if (!(Number.isInteger(statusCode) && statusCode >= 400 && statusCode < 500)) return 'uncertain';
    return settle('failed', 'Dataverse did not accept the change. Close again to retry.');
  }
  return confirm();
}

/**
 * After the last item: store the current band of every living proposal in the
 * close's scope that has no placement, from a fresh read, so the next meeting
 * starts where this one ended. A rehearsal never stores bands for real proposals,
 * and a real close never stores them for test requests.
 * Stored only while the caller still drives; returns false if they no longer do.
 * @param {string} host @param {string} cycle @param {string} actor @param {'real'|'rehearsal'} closeScope @param {string} runId
 */
async function storeSurvivors(host, cycle, actor, closeScope, runId) {
  const surviving = (await loadMeetingRows(cycle)).filter((item) => !item.placed && inCloseScope(item.row, closeScope));
  const result = await sql.query(
    `WITH d AS (
       SELECT 1 FROM triage_meeting_driver
        WHERE target_host = $1 AND cycle_code = $2 AND driver_systemuser_id = $3
        FOR SHARE
     ),
     eligible AS (
       SELECT run_id FROM triage_close_runs WHERE run_id = $7 AND finished_at IS NULL AND superseded_by IS NULL
         AND EXISTS (SELECT 1 FROM d) AND NOT EXISTS (
           SELECT 1 FROM triage_close_items WHERE run_id = $7 AND state IN ('pending', 'attempting'))
       FOR UPDATE
     ),
     ins AS (
       INSERT INTO triage_placements (target_host, request_id, cycle_code, band, reason, notes, placed_at, placed_by, survivor_recommendation)
       SELECT $1, s.request_id, $2, CASE WHEN r.recommendation = 'triage' THEN 'below' ELSE 'above' END,
              CASE WHEN r.recommendation = 'triage' THEN r.reason END,
              CASE WHEN r.recommendation = 'triage' AND r.reason = $6 THEN r.notes END, NOW(), $3, COALESCE(r.recommendation, 'none')
         FROM unnest($4::uuid[], $5::uuid[]) AS s(request_id, lead_pd_id)
         CROSS JOIN eligible
         LEFT JOIN triage_recommendations r ON r.target_host = $1 AND r.request_id = s.request_id AND r.pd_systemuser_id = s.lead_pd_id
       ON CONFLICT (target_host, request_id) DO NOTHING
       RETURNING 1
     )
     UPDATE triage_close_runs SET finished_at = NOW() WHERE run_id IN (SELECT run_id FROM eligible)
     RETURNING (SELECT count(*) FROM ins)::int AS stored`,
    [host, cycle, lower(actor),
      surviving.map((item) => item.requestId),
      surviving.map((item) => item.leadPdId), OTHER_TRIAGE_REASON, runId],
  );
  return result.rows.length === 1;
}
