/** @jest-environment node */
/**
 * lib/services/workbench/triage-meeting-service — J27 triage meeting, slice 2a:
 * bands, driver, moves, and the early-meeting close (Below the line → Not Scored).
 */
import { createHash } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { selectTriageMeetingRecords, isTriageMeetingRow } from '../../lib/services/workbench/dashboard-service';
import { loadPhaseAdmission, resolvePhaseAdmission } from '../../lib/services/workbench/phase-admission';
import { getReasonMetadata } from '../../lib/services/workbench/not-scored-reason-service';
import { listLeadRecommendations } from '../../lib/services/workbench/triage-recommendation-service';
import {
  CLOSE_BATCH_SIZE, closeKey, closeMeetingBatch, deriveBand, getMeetingState, isLivingRow, moveProposal, takeOverMeeting,
} from '../../lib/services/workbench/triage-meeting-service';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';
import { OTHER_TRIAGE_REASON } from '../../shared/config/triageReasons';

jest.mock('@vercel/postgres', () => {
  const sql = jest.fn();
  sql.query = jest.fn();
  return { sql };
});
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), updateById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleCode: (row) => row?.cycleCode,
  linkedCycleExpand: () => 'cycle',
}));
jest.mock('../../lib/services/workbench/dashboard-service', () => ({
  selectTriageMeetingRecords: jest.fn(),
  loadTriageMeetingScope: jest.fn(async () => ({ programId: 'research' })),
  isTriageMeetingRow: jest.fn((row, scope, cycle) => row.cycleCode === cycle && row.readyForMeeting !== false),
  proposalListQueryShape: () => ({ select: 'list-fields', expand: 'cycle' }),
}));
jest.mock('../../lib/services/workbench/phase-admission', () => ({ loadPhaseAdmission: jest.fn(), resolvePhaseAdmission: jest.fn() }));
jest.mock('../../lib/services/workbench/not-scored-reason-service', () => ({ getReasonMetadata: jest.fn() }));
jest.mock('../../lib/services/workbench/triage-recommendation-service', () => ({
  listLeadRecommendations: jest.fn(),
  targetHost: () => 'org.crm.dynamics.com',
}));

const HOST = 'org.crm.dynamics.com';
const DRIVER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_USER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REASON = 682090001;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const request = (n, extra = {}) => ({
  akoya_requestid: id(n), akoya_requestnum: `100${n}`, akoya_title: `Proposal ${n}`, cycleCode: 'J27',
  akoya_requeststatus: 'Phase I Pending', wmkf_phaseistatus: null, wmkf_readyforreview: true,
  _wmkf_programdirector_value: PD, _wmkf_programdirector_value_formatted: 'Lead PD',
  _wmkf_programareaserved_value_formatted: 'Chemistry', _etag: `W/"${n}"`,
  wmkf_istestrequest: null, wmkf_testcreationrunid: null, ...extra,
});
const testRequest = (n, extra = {}) => request(n, { wmkf_istestrequest: true, wmkf_testcreationrunid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', ...extra });
const triage = (reason = REASON, notes = '') => ({ recommendation: 'triage', reason, notes, updatedAt: '2026-12-01T00:00:00Z' });
const metadata = { options: [{ value: REASON, available: true }, { value: OTHER_TRIAGE_REASON, available: true }], maxLength: 2000 };

/** SQL router: each test sets the placement rows, driver and already-attempted ids. */
let db;
const queriesLike = (text) => sql.query.mock.calls.filter(([q]) => q.includes(text));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.TEST_REQUEST_ISOLATION = 'on';
  db = { placements: [], driver: DRIVER, attempted: [], move: { moved: 1, driving: 1 }, logs: new Map(), logSeq: 0, runs: new Map(),
    claim: () => ({ claimed: 1, driving: 1 }),
    // The fresh guard read: the driver still drives; the band follows the recommendation map below.
    guard: () => ({ driving: 1, band: null, recommendation: 'triage', rec_reason: REASON, rec_notes: null, rec_updated_at: '2026-12-01T00:00:00Z' }) };
  loadPhaseAdmission.mockResolvedValue(() => true);
  resolvePhaseAdmission.mockResolvedValue(true);
  isTriageMeetingRow.mockImplementation((row, scope, cycle) => row.cycleCode === cycle && row.readyForMeeting !== false);
  getReasonMetadata.mockResolvedValue(metadata);
  listLeadRecommendations.mockResolvedValue(new Map());
  updateById.mockResolvedValue(undefined);
  sql.query.mockImplementation(async (q, p) => {
    if (q.includes('FROM triage_placements') && q.startsWith('SELECT')) return { rows: db.placements };
    if (q.includes('SELECT driver_systemuser_id, driver_name')) {
      return { rows: db.driver ? [{ driver_systemuser_id: db.driver, driver_name: 'Driver', since: 'now' }] : [] };
    }
    if (q.includes('max(id)')) return { rows: [{ move_id: 7, driver_id: db.driver, recommended_at: null }] };
    if (q.includes("action IN ('close-confirmed', 'close-failed', 'close-skipped')")) return { rows: db.attempted.map((r) => ({ request_id: r })) };
    if (q.startsWith('INSERT INTO triage_close_runs')) { db.runs.set(p[0], { scope: p[3], confirmed_hash: p[4], host: p[1], cycle: p[2] }); return { rows: [] }; }
    if (q.includes('FROM triage_close_runs')) {
      const run = db.runs.get(p[0]);
      return { rows: run && run.host === p[1] && run.cycle === p[2] ? [run] : [] };
    }
    if (q.includes('claim AS (')) return { rows: [db.claim(p)] };
    if (q.includes('AS stored')) return { rows: [{ driving: db.driver === DRIVER ? 1 : 0, stored: p[3].length }] };
    if (q.includes("VALUES ($1, $2, $3, $4, 'below'")) { db.logSeq += 1; db.logs.set(db.logSeq, { requestId: p[2], action: p[3], runId: p[7] }); return { rows: [] }; }
    if (q.includes('AS rec_reason')) return { rows: [db.guard(p)] };
    if (q.includes('RETURNING id') && q.includes("'close-failed'")) { db.logSeq += 1; db.logs.set(db.logSeq, { requestId: p[2], action: 'close-failed', runId: p[5] }); return { rows: [{ id: db.logSeq }] }; }
    if (q.startsWith('UPDATE triage_moves')) { Object.assign(db.logs.get(p[0]), { action: p[1], message: p[2] }); return { rows: [] }; }
    if (q.includes('AS moved')) return { rows: [db.move] };
    return { rows: [] };
  });
});

describe('deriveBand', () => {
  test('a stored placement wins; a later recommendation marks it changed', () => {
    expect(deriveBand({ band: 'bubble', reason: null, notes: null, placed_at: '2026-11-30T00:00:00Z' }, triage()))
      .toMatchObject({ band: 'bubble', placed: true, recommendationChanged: true });
    expect(deriveBand({ band: 'bubble', reason: null, notes: null, placed_at: '2026-12-05T00:00:00Z' }, triage()))
      .toMatchObject({ recommendationChanged: false });
  });
  test('Triage starts Below the line with its reason; Save or none starts Above', () => {
    expect(deriveBand(null, triage(OTHER_TRIAGE_REASON, 'why'))).toEqual(
      { band: 'below', reason: OTHER_TRIAGE_REASON, notes: 'why', placed: false, recommendationChanged: false });
    expect(deriveBand(null, { recommendation: 'save', reason: null, notes: '' }).band).toBe('above');
    expect(deriveBand(null, null).band).toBe('above');
  });
});

describe('isLivingRow', () => {
  test('open decisions with no outcome are living', () => {
    expect(isLivingRow(request(1))).toBe(true);
    expect(isLivingRow(request(1, { wmkf_phaseistatus: SCORING_STATUS.yes }))).toBe(true);
  });
  test('Not Scored, Chairs recommendations, withdrawn and declined are not', () => {
    expect(isLivingRow(request(1, { wmkf_phaseistatus: SCORING_STATUS.no }))).toBe(false);
    expect(isLivingRow(request(1, { wmkf_phaseistatus: CHAIRS_RECOMMENDATION_STATUS.yes }))).toBe(false);
    expect(isLivingRow(request(1, { akoya_requeststatus: 'Phase I Declined' }))).toBe(false);
    expect(isLivingRow(request(1, { wmkf_phaseistatus: 123 }))).toBe(false);
  });
});

describe('getMeetingState', () => {
  test('each row says which close may mark it, from the server classifier', async () => {
    const anomaly = request(3, { wmkf_istestrequest: true, wmkf_testcreationrunid: null });
    selectTriageMeetingRecords.mockResolvedValue([request(1), testRequest(2), anomaly]);
    const state = await getMeetingState({ cycleCode: 'J27', actor: DRIVER });
    expect(state.rows.map((r) => [r.requestId, r.closeScope])).toEqual([[id(1), 'real'], [id(2), 'rehearsal'], [id(3), null]]);
    process.env.TEST_REQUEST_ISOLATION = 'off';
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).rows.every((r) => r.closeScope === null)).toBe(true);
  });
  test('rows are living, admitted and in the cycle, banded from placements and recommendations', async () => {
    selectTriageMeetingRecords.mockResolvedValue([
      request(1), request(2), request(3), request(4, { wmkf_phaseistatus: SCORING_STATUS.no }), request(5, { cycleCode: 'D26' }), request(6),
    ]);
    loadPhaseAdmission.mockResolvedValue((rid) => rid !== id(6));
    listLeadRecommendations.mockResolvedValue(new Map([[id(2), triage()]]));
    db.placements = [{ request_id: id(3), band: 'bubble', reason: null, notes: null, placed_at: '2026-12-02T00:00:00Z' }];
    const state = await getMeetingState({ cycleCode: 'J27', actor: DRIVER.toUpperCase() });
    expect(state.rows.map((r) => [r.requestId, r.band, r.noRecommendation])).toEqual([
      [id(1), 'above', true], [id(2), 'below', false], [id(3), 'bubble', true],
    ]);
    expect(state.rows[1]).toMatchObject({ reason: REASON, recommendedReason: REASON, primaryField: 'Chemistry' });
    expect(state).toMatchObject({ isDriver: true, version: `7:${DRIVER}:` });
  });
  test('rejects a cycle before 2027 or a malformed code', async () => {
    await expect(getMeetingState({ cycleCode: 'D26', actor: DRIVER })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(getMeetingState({ cycleCode: 'j27', actor: DRIVER })).rejects.toMatchObject({ httpStatus: 400 });
  });
});

describe('takeOverMeeting', () => {
  test('writes the driver and the log in one statement', async () => {
    await takeOverMeeting({ cycleCode: 'J27', actor: OTHER_USER, actorName: 'Other' });
    const [q, params] = queriesLike('INSERT INTO triage_meeting_driver')[0];
    expect(q).toContain("'take-over'");
    expect(params).toEqual([HOST, 'J27', OTHER_USER, 'Other']);
  });
});

describe('moveProposal', () => {
  beforeEach(() => getById.mockResolvedValue(request(1)));
  const move = (args) => moveProposal({ cycleCode: 'J27', requestId: id(1), actor: DRIVER, actorName: 'Driver', ...args });

  test('a move to Below the line stores its reason, guarded by driver and from-band in one statement', async () => {
    await expect(move({ from: 'bubble', to: 'below', reason: REASON })).resolves.toEqual({ moved: true });
    const [q, params] = queriesLike('AS moved')[0];
    expect(q).toContain('FOR SHARE');
    expect(q).toContain('WHERE triage_placements.band = $6');
    expect(params).toEqual([HOST, 'J27', DRIVER, id(1), PD, 'bubble', 'below', REASON, null, 'Driver']);
  });
  test('Other needs an explanation; other bands take no reason; only the five reasons', async () => {
    await expect(move({ from: 'bubble', to: 'below', reason: OTHER_TRIAGE_REASON })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(move({ from: 'below', to: 'bubble', reason: REASON })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(move({ from: 'bubble', to: 'below', reason: 682090003 })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(move({ from: 'bubble', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 400 });
    await move({ from: 'bubble', to: 'below', reason: OTHER_TRIAGE_REASON, notes: '  why  ' });
    expect(queriesLike('AS moved')[0][1][8]).toBe('why');
  });
  test('not the driver → 403; a stale from-band → 409', async () => {
    db.move = { moved: 0, driving: 0 };
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 403 });
    db.move = { moved: 0, driving: 1 };
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 409 });
  });
  test('a proposal no longer in the meeting (cycle, readiness, rollout, living) cannot be moved', async () => {
    getById.mockResolvedValue(null);
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 404 });
    getById.mockResolvedValue(request(1, { cycleCode: 'J28' }));
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 409 });
    getById.mockResolvedValue(request(1, { readyForMeeting: false }));
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 409 });
    getById.mockResolvedValue(request(1));
    resolvePhaseAdmission.mockResolvedValueOnce(false);
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 409 });
    getById.mockResolvedValue(request(1, { wmkf_phaseistatus: SCORING_STATUS.no }));
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 409 });
    expect(queriesLike('AS moved')).toHaveLength(0);
  });
});

describe('closeMeetingBatch', () => {
  const RUN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const shownFor = (...items) => items.map(([n, reason = REASON, notes = '', scored = false]) => ({ requestId: id(n), key: closeKey({ reason, notes, scored }) }));
  const close = (args = {}) => closeMeetingBatch({ cycleCode: 'J27', confirmed: shownFor([1], [2, OTHER_TRIAGE_REASON, 'why']), scope: 'real', actor: DRIVER, actorName: 'Driver', ...args });
  const settled = () => [...db.logs.values()].map((l) => [l.requestId, l.action]);
  // A run recorded by an earlier batch, as the server stores it (migration 121).
  const seedRun = (runId, scope, confirmed) => db.runs.set(runId, {
    scope, host: HOST, cycle: 'J27',
    confirmed_hash: createHash('sha256').update(JSON.stringify(confirmed.map((c) => [c.requestId.toLowerCase(), c.key]))).digest('hex'),
  });
  const recommend = (map) => {
    listLeadRecommendations.mockResolvedValue(new Map(Object.entries(map)));
    db.guard = ([, , rid]) => {
      const rec = map[rid];
      return rec ? { driving: 1, band: null, recommendation: rec.recommendation, rec_reason: rec.reason, rec_notes: rec.notes || null, rec_updated_at: rec.updatedAt } : { driving: 1, band: null };
    };
  };

  test('only the driver closes', async () => {
    db.driver = OTHER_USER;
    await expect(close()).rejects.toMatchObject({ httpStatus: 403 });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('issues a run id, writes Not Scored for confirmed Below rows, and logs before each write', async () => {
    const live = [request(1), request(2), request(3)];
    selectTriageMeetingRecords.mockImplementation(async () => live.map((r) => ({ ...r })));
    recommend({ [id(1)]: triage(), [id(2)]: triage(OTHER_TRIAGE_REASON, 'why') });
    getById.mockImplementation(async (rid) => ({ ...live.find((r) => r.akoya_requestid === rid) }));
    updateById.mockImplementation(async (rid, patch) => {
      expect(settled().at(-1)[1]).toBe('close-failed');
      Object.assign(live.find((r) => r.akoya_requestid === rid), patch);
    });
    const out = await close();
    expect(out.runId).toMatch(/^[0-9a-f-]{36}$/);
    expect(out.results).toEqual([
      { requestId: id(1), result: 'confirmed', message: null },
      { requestId: id(2), result: 'confirmed', message: null },
    ]);
    expect(out.remaining).toBe(0);
    expect(updateById).toHaveBeenCalledWith(id(1), { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: REASON },
      { ifMatch: 'W/"1"', actingUserSystemId: DRIVER, noFallback: true });
    expect(updateById.mock.calls[1][1]).toEqual({ wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: OTHER_TRIAGE_REASON, wmkf_denialnotes: 'why' });
    expect(getById).toHaveBeenCalledWith(id(1), { select: 'list-fields,wmkf_declinereason', expand: 'cycle' });
    expect(settled()).toEqual([[id(1), 'close-confirmed'], [id(2), 'close-confirmed']]);
    expect([...db.logs.values()].every((l) => l.runId === out.runId)).toBe(true);
    const [q, params] = queriesLike('unnest($4::uuid[]')[0];
    expect(q).toContain('FOR SHARE');
    expect(queriesLike('claim AS (').map(([, p2]) => [p2[2], p2[5], p2[6]])).toEqual([[id(1), out.runId, REASON], [id(2), out.runId, OTHER_TRIAGE_REASON]]);
    expect(params.slice(3)).toEqual([[id(3)], ['above'], [null], [null]]);
  });

  test('a disposition that changed after confirmation, or a row moved up since the batch began, is skipped', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2), request(4)]);
    recommend({ [id(1)]: triage(682090004), [id(2)]: triage(OTHER_TRIAGE_REASON, 'why'), [id(4)]: triage() });
    getById.mockImplementation(async (rid) => request(Number(rid.slice(-2))));
    const base = db.guard;
    db.guard = (p) => (p[2] === id(2) ? { driving: 1, band: 'bubble', reason: null, notes: null, placed_at: '2026-12-02T00:00:00Z' } : base(p));
    const out = await close();
    expect(out.results.map((r) => [r.requestId, r.result])).toEqual([[id(1), 'skipped'], [id(2), 'skipped']]);
    expect(out.results[0].message).toMatch(/Changed since the close was confirmed/);
    expect(out.results[1].message).toMatch(/Moved out of Below the line/);
    // Proposal 4 is Below the line but was never confirmed: no outcome, no write, no log.
    expect([...db.logs.values()].some((l) => l.requestId === id(4))).toBe(false);
    expect(getById).not.toHaveBeenCalledWith(id(4), expect.anything());
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a take-over stops the batch before the next write', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2)]);
    recommend({ [id(1)]: triage(), [id(2)]: triage(OTHER_TRIAGE_REASON, 'why') });
    getById.mockImplementation(async (rid) => request(Number(rid.slice(-2))));
    const base = db.guard;
    db.guard = (p) => ({ ...base(p), driving: p[2] === id(2) ? 0 : 1 });
    const out = await close();
    expect(out.results.map((r) => r.result)).toEqual(['confirmed']);
    expect(out).toMatchObject({ remaining: 1, stopped: expect.stringMatching(/took over/) });
    expect(updateById).toHaveBeenCalledTimes(1);
    expect(queriesLike('unnest($4::uuid[]')).toHaveLength(0);
  });

  test('membership, rollout and recorded Not Scored are re-checked on the fresh read', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2), request(3), request(5)]);
    recommend({ [id(1)]: triage(), [id(2)]: triage(), [id(3)]: triage(), [id(5)]: triage() });
    getById.mockImplementation(async (rid) => ({
      [id(1)]: request(1, { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: 682090000 }),
      [id(2)]: request(2, { readyForMeeting: false }),
      [id(3)]: request(3),
      [id(5)]: request(5),
    })[rid]);
    resolvePhaseAdmission.mockImplementation(async ({ requestId }) => requestId !== id(3));
    updateById.mockRejectedValue(Object.assign(new Error('precondition'), { status: 412 }));
    const out = await close({ confirmed: shownFor([1], [2], [3], [5]) });
    expect(out.results.map((r) => r.result)).toEqual(['skipped', 'skipped', 'failed', 'failed']);
    expect(out.results[0].message).toMatch(/different reason/);
    expect(out.results[1].message).toMatch(/left the meeting/);
    expect(out.results[2].message).toMatch(/not open for Initial Assessment/);
    expect(out.results[3].message).toMatch(/changed during the close/);
    expect(updateById).toHaveBeenCalledTimes(1);
  });

  test('an unavailable reason fails without writing', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1)]);
    recommend({ [id(1)]: triage() });
    getById.mockResolvedValue(request(1));
    getReasonMetadata.mockResolvedValue({ ...metadata, options: [{ value: REASON, available: false }] });
    expect((await close()).results[0]).toMatchObject({ result: 'failed', message: expect.stringMatching(/not available/) });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('works in batches and excludes only this run\'s earlier attempts', async () => {
    const rows = Array.from({ length: CLOSE_BATCH_SIZE + 5 }, (_, i) => request(i + 1));
    selectTriageMeetingRecords.mockResolvedValue(rows);
    recommend(Object.fromEntries(rows.map((r) => [r.akoya_requestid, triage()])));
    getById.mockImplementation(async (rid) => request(Number(rid.slice(-2))));
    db.attempted = [id(1), id(2)];
    const confirmed = rows.map((r) => ({ requestId: r.akoya_requestid, key: closeKey({ reason: REASON, scored: false }) }));
    seedRun(RUN, 'real', confirmed);
    const out = await close({ runId: RUN, confirmed });
    expect(out.runId).toBe(RUN);
    expect(queriesLike('run_id = $3')[0][1][2]).toBe(RUN);
    expect(out.results).toHaveLength(CLOSE_BATCH_SIZE);
    expect(out.results[0].requestId).toBe(id(3));
    expect(out.remaining).toBe(3);
    expect(queriesLike('unnest($4::uuid[]')).toHaveLength(0);
  });

  test('a confirmed write stays confirmed if tidying the placement fails', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1)]);
    recommend({ [id(1)]: triage() });
    getById.mockResolvedValue(request(1));
    const base = sql.query.getMockImplementation();
    sql.query.mockImplementation(async (q, p) => (q.startsWith('DELETE FROM triage_placements') ? Promise.reject(new Error('db down')) : base(q, p)));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await close({ confirmed: shownFor([1]) })).results).toEqual([{ requestId: id(1), result: 'confirmed', message: null }]);
    console.error.mockRestore();
  });

  test('rejects a malformed run id or confirmed list', async () => {
    await expect(close({ runId: 'nope' })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(close({ confirmed: 'all' })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(close({ confirmed: [{ requestId: 'x', key: 'abc' }] })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(close({ confirmed: [{ requestId: id(1), key: 'not-hex' }] })).rejects.toMatchObject({ httpStatus: 400 });
  });

  test('a proposal Scored after confirmation is skipped; a missing ETag fails without a write', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2)]);
    recommend({ [id(1)]: triage(), [id(2)]: triage() });
    getById.mockImplementation(async (rid) => (rid === id(1)
      ? request(1, { wmkf_phaseistatus: SCORING_STATUS.yes })
      : request(2, { _etag: undefined })));
    const out = await close({ confirmed: shownFor([1], [2]) });
    expect(out.results.map((r) => r.result)).toEqual(['skipped', 'failed']);
    expect(out.results[0].message).toMatch(/Scored decision/);
    expect(out.results[1].message).toMatch(/no version/);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a database error mid-batch keeps earlier results and names the uncertain proposal', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2)]);
    recommend({ [id(1)]: triage(), [id(2)]: triage() });
    getById.mockImplementation(async (rid) => request(Number(rid.slice(-2))));
    const base = sql.query.getMockImplementation();
    sql.query.mockImplementation(async (q, p) => (q.includes('AS rec_reason') && p[2] === id(2) ? Promise.reject(new Error('db down')) : base(q, p)));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const out = await close({ confirmed: shownFor([1], [2]) });
    console.error.mockRestore();
    expect(out.results).toEqual([{ requestId: id(1), result: 'confirmed', message: null }]);
    expect(out).toMatchObject({ uncertain: id(2), remaining: 1, stopped: expect.stringMatching(/database error/) });
  });

  test('closeKey changes with reason, Other notes and Scored, and ignores notes on other reasons', () => {
    const base = closeKey({ reason: REASON, notes: '', scored: false });
    expect(closeKey({ reason: REASON, notes: 'ignored', scored: false })).toBe(base);
    expect(closeKey({ reason: REASON, notes: '', scored: true })).not.toBe(base);
    expect(closeKey({ reason: OTHER_TRIAGE_REASON, notes: 'a', scored: false }))
      .not.toBe(closeKey({ reason: OTHER_TRIAGE_REASON, notes: 'b', scored: false }));
  });

  test('a lost claim (moved or changed during the run) is skipped without a write; a lost driver stops', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2)]);
    recommend({ [id(1)]: triage(), [id(2)]: triage(OTHER_TRIAGE_REASON, 'why') });
    getById.mockImplementation(async (rid) => request(Number(rid.slice(-2))));
    db.claim = (p) => (p[2] === id(1) ? { claimed: 0, driving: 1 } : { claimed: 0, driving: 0 });
    const out = await close();
    expect(out.results).toEqual([{ requestId: id(1), result: 'skipped', message: expect.stringMatching(/while the close was running/) }]);
    expect(out.stopped).toMatch(/took over/);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a confirmed proposal that left before its batch still gets one outcome; earlier outcomes of the run are not redone', async () => {
    selectTriageMeetingRecords.mockResolvedValue([]);
    recommend({});
    getById.mockResolvedValue(request(1, { akoya_requeststatus: 'Phase I Declined' }));
    db.attempted = [id(2)];
    const out = await close();
    expect(out.results).toEqual([{ requestId: id(1), result: 'skipped', message: expect.stringMatching(/left the meeting/) }]);
    expect(out.remaining).toBe(0);
  });

  test('a take-over before the next meeting bands are stored is reported, not called complete', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(3)]);
    recommend({});
    db.attempted = [id(1), id(2)];
    const base = sql.query.getMockImplementation();
    sql.query.mockImplementation(async (q, p) => (q.includes('AS stored') ? { rows: [{ driving: 0, stored: 0 }] } : base(q, p)));
    const out = await close();
    expect(out).toMatchObject({ remaining: 0, stopped: expect.stringMatching(/took over before the bands/) });
  });

  describe('close scope (real or rehearsal)', () => {
    const anomaly = (n) => request(n, { wmkf_istestrequest: true, wmkf_testcreationrunid: null });
    const unknown = (n) => { const r = request(n); delete r.wmkf_istestrequest; return r; };
    const setup = (live) => {
      selectTriageMeetingRecords.mockImplementation(async () => live.map((r) => ({ ...r })));
      recommend(Object.fromEntries(live.map((r) => [r.akoya_requestid, triage()])));
      getById.mockImplementation(async (rid) => ({ ...live.find((r) => r.akoya_requestid === rid) }));
    };
    const all = (n) => shownFor(...Array.from({ length: n }, (_, i) => [i + 1]));

    test('a missing or unknown scope is refused before anything is read or written', async () => {
      await expect(close({ scope: undefined })).rejects.toMatchObject({ httpStatus: 400 });
      await expect(close({ scope: 'everything' })).rejects.toMatchObject({ httpStatus: 400 });
      expect(getById).not.toHaveBeenCalled();
      expect(updateById).not.toHaveBeenCalled();
    });

    test('without test-request markers the meeting cannot be closed', async () => {
      process.env.TEST_REQUEST_ISOLATION = 'off';
      await expect(close()).rejects.toMatchObject({ httpStatus: 409 });
      expect(updateById).not.toHaveBeenCalled();
    });

    test('a rehearsal marks only test requests; real, anomalous and unreadable rows are skipped', async () => {
      setup([request(1), testRequest(2), anomaly(3), unknown(4)]);
      const out = await close({ scope: 'rehearsal', confirmed: all(4) });
      expect(updateById.mock.calls.map(([rid]) => rid)).toEqual([id(2)]);
      expect(out.results.map((r) => [r.requestId, r.result])).toEqual([
        [id(1), 'skipped'], [id(2), 'confirmed'], [id(3), 'skipped'], [id(4), 'skipped'],
      ]);
      expect(out.results[0].message).toMatch(/Not a test request/);
      expect(queriesLike('claim AS (').map(([, p]) => p[2])).toEqual([id(2)]);
    });

    test('a real close marks only ordinary proposals; test, anomalous and unreadable rows are skipped', async () => {
      setup([request(1), testRequest(2), anomaly(3), unknown(4)]);
      const out = await close({ confirmed: all(4) });
      expect(updateById.mock.calls.map(([rid]) => rid)).toEqual([id(1)]);
      expect(out.results.filter((r) => r.result === 'skipped').map((r) => r.requestId)).toEqual([id(2), id(3), id(4)]);
      expect(out.results[1].message).toMatch(/test request/);
    });

    test('the first batch records the run (host, cycle, scope, list) before any write', async () => {
      setup([testRequest(1)]);
      updateById.mockImplementation(async () => { expect(db.runs.size).toBe(1); });
      const out = await close({ scope: 'rehearsal', confirmed: all(1) });
      expect(db.runs.get(out.runId)).toMatchObject({ scope: 'rehearsal', host: HOST, cycle: 'J27' });
      expect(updateById).toHaveBeenCalledTimes(1);
    });

    test('a continuation cannot switch a rehearsal to a real close, even on its last batch with the same list', async () => {
      setup([testRequest(1), request(2)]);
      const confirmed = all(1);
      seedRun(RUN, 'rehearsal', confirmed);
      db.attempted = [id(1)];
      await expect(close({ runId: RUN, scope: 'real', confirmed })).rejects.toMatchObject({ httpStatus: 409 });
      expect(queriesLike('unnest($4::uuid[]')).toHaveLength(0);
      expect(updateById).not.toHaveBeenCalled();
    });

    test('a continuation with a changed list, or an unknown run, is refused before any write', async () => {
      setup([testRequest(1), testRequest(2)]);
      seedRun(RUN, 'rehearsal', all(1));
      await expect(close({ runId: RUN, scope: 'rehearsal', confirmed: all(2) })).rejects.toMatchObject({ httpStatus: 409 });
      await expect(close({ runId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', scope: 'rehearsal', confirmed: all(1) }))
        .rejects.toMatchObject({ httpStatus: 409 });
      expect(getById).not.toHaveBeenCalled();
      expect(updateById).not.toHaveBeenCalled();
    });

    test('a confirmed list naming a proposal twice is refused, even with spaces around one copy', async () => {
      await expect(close({ confirmed: [...all(1), ...all(1)] })).rejects.toMatchObject({ httpStatus: 400 });
      const [once] = all(1);
      await expect(close({ confirmed: [once, { ...once, requestId: ` ${once.requestId.toUpperCase()} ` }] }))
        .rejects.toMatchObject({ httpStatus: 400 });
      expect(db.runs.size).toBe(0);
      expect(updateById).not.toHaveBeenCalled();
    });

    test('stored bands for the next meeting follow the scope: a rehearsal never stores real proposals', async () => {
      setup([request(1), testRequest(2), anomaly(3), request(4)]);
      db.attempted = [id(1), id(2), id(3), id(4)];
      await close({ scope: 'rehearsal', confirmed: all(4) });
      expect(queriesLike('unnest($4::uuid[]')[0][1][3]).toEqual([id(2)]);
      sql.query.mockClear();
      await close({ confirmed: all(4) });
      expect(queriesLike('unnest($4::uuid[]')[0][1][3]).toEqual([id(1), id(4)]);
    });
  });
});
