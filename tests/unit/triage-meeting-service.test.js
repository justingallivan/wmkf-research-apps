/** @jest-environment node */
/**
 * lib/services/workbench/triage-meeting-service — J27 triage meeting, slice 2a:
 * bands, driver, moves, and the early-meeting close (Below the line → Not Scored).
 */
import { sql } from '@vercel/postgres';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { selectTriageMeetingRecords } from '../../lib/services/workbench/dashboard-service';
import { loadPhaseAdmission } from '../../lib/services/workbench/phase-admission';
import { getReasonMetadata } from '../../lib/services/workbench/not-scored-reason-service';
import { listLeadRecommendations } from '../../lib/services/workbench/triage-recommendation-service';
import {
  CLOSE_BATCH_SIZE, closeMeetingBatch, deriveBand, getMeetingState, isLivingRow, moveProposal, takeOverMeeting,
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
jest.mock('../../lib/services/workbench/dashboard-service', () => ({ selectTriageMeetingRecords: jest.fn() }));
jest.mock('../../lib/services/workbench/phase-admission', () => ({ loadPhaseAdmission: jest.fn() }));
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
  _wmkf_programareaserved_value_formatted: 'Chemistry', _etag: `W/"${n}"`, ...extra,
});
const triage = (reason = REASON, notes = '') => ({ recommendation: 'triage', reason, notes, updatedAt: '2026-12-01T00:00:00Z' });
const metadata = { options: [{ value: REASON, available: true }, { value: OTHER_TRIAGE_REASON, available: true }], maxLength: 2000 };

/** SQL router: each test sets the placement rows, driver and already-attempted ids. */
let db;
const queriesLike = (text) => sql.query.mock.calls.filter(([q]) => q.includes(text));

beforeEach(() => {
  jest.resetAllMocks();
  db = { placements: [], driver: DRIVER, attempted: [], move: { moved: 1, driving: 1 } };
  loadPhaseAdmission.mockResolvedValue(() => true);
  getReasonMetadata.mockResolvedValue(metadata);
  listLeadRecommendations.mockResolvedValue(new Map());
  updateById.mockResolvedValue(undefined);
  sql.query.mockImplementation(async (q) => {
    if (q.includes('FROM triage_placements') && q.startsWith('SELECT')) return { rows: db.placements };
    if (q.includes('SELECT driver_systemuser_id, driver_name')) {
      return { rows: db.driver ? [{ driver_systemuser_id: db.driver, driver_name: 'Driver', since: 'now' }] : [] };
    }
    if (q.includes('max(id)')) return { rows: [{ move_id: 7, driver_id: db.driver, recommended_at: null }] };
    if (q.includes("action IN ('close-failed', 'close-skipped')")) return { rows: db.attempted.map((r) => ({ request_id: r })) };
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
  test('a proposal from another cycle, or no longer living, cannot be moved', async () => {
    getById.mockResolvedValue(request(1, { cycleCode: 'J28' }));
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 404 });
    getById.mockResolvedValue(request(1, { wmkf_phaseistatus: SCORING_STATUS.no }));
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 409 });
    expect(queriesLike('AS moved')).toHaveLength(0);
  });
});

describe('closeMeetingBatch', () => {
  const startedAt = () => new Date(Date.now() - 1000).toISOString();
  const close = (args = {}) => closeMeetingBatch({ cycleCode: 'J27', startedAt: startedAt(), actor: DRIVER, actorName: 'Driver', ...args });
  const logged = () => queriesLike('VALUES ($1, $2, $3, $4, \'below\'').map(([, p]) => [p[2], p[3], p[6]]);

  test('only the driver closes', async () => {
    db.driver = OTHER_USER;
    await expect(close()).rejects.toMatchObject({ httpStatus: 403 });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('writes Not Scored with the reason for Below the line, staff-attributed and conditional', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2), request(3)]);
    listLeadRecommendations.mockResolvedValue(new Map([[id(1), triage()], [id(2), triage(OTHER_TRIAGE_REASON, 'why')]]));
    getById.mockImplementation(async (rid) => request(Number(rid.slice(-2))));
    const out = await close();
    expect(out).toEqual({ remaining: 0, results: [
      { requestId: id(1), result: 'confirmed', message: null },
      { requestId: id(2), result: 'confirmed', message: null },
    ] });
    expect(updateById).toHaveBeenCalledWith(id(1), { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: REASON },
      { ifMatch: 'W/"1"', actingUserSystemId: DRIVER, noFallback: true });
    expect(updateById.mock.calls[1][1]).toEqual({ wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: OTHER_TRIAGE_REASON, wmkf_denialnotes: 'why' });
    expect(logged()).toEqual([[id(1), 'close-confirmed', null], [id(2), 'close-confirmed', null]]);
    // The survivor (row 3) gets a stored placement; confirmed rows do not.
    const [, params] = queriesLike('unnest($4::uuid[]')[0];
    expect(params.slice(3)).toEqual([[id(3)], ['above'], [null], [null]]);
  });

  test('never overwrites a recorded Not Scored; skips proposals that left; fails on a changed request', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1), request(2), request(3)]);
    listLeadRecommendations.mockResolvedValue(new Map([[id(1), triage()], [id(2), triage()], [id(3), triage()]]));
    getById.mockImplementation(async (rid) => ({
      [id(1)]: request(1, { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: 682090000 }),
      [id(2)]: request(2, { akoya_requeststatus: 'Phase I Declined' }),
      [id(3)]: request(3),
    })[rid]);
    updateById.mockRejectedValue(Object.assign(new Error('precondition'), { status: 412 }));
    const out = await close();
    expect(out.results.map((r) => r.result)).toEqual(['skipped', 'skipped', 'failed']);
    expect(out.results[0].message).toMatch(/different reason/);
    expect(updateById).toHaveBeenCalledTimes(1);
    expect(queriesLike('DELETE FROM triage_placements')).toHaveLength(2);
  });

  test('an unavailable reason or a closed admission fails without writing', async () => {
    selectTriageMeetingRecords.mockResolvedValue([request(1)]);
    listLeadRecommendations.mockResolvedValue(new Map([[id(1), triage()]]));
    getById.mockResolvedValue(request(1));
    getReasonMetadata.mockResolvedValue({ ...metadata, options: [{ value: REASON, available: false }] });
    expect((await close()).results[0]).toMatchObject({ result: 'failed', message: expect.stringMatching(/not available/) });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('works in batches and does not retry what failed earlier in the same run', async () => {
    const rows = Array.from({ length: CLOSE_BATCH_SIZE + 5 }, (_, i) => request(i + 1));
    selectTriageMeetingRecords.mockResolvedValue(rows);
    listLeadRecommendations.mockResolvedValue(new Map(rows.map((r) => [r.akoya_requestid, triage()])));
    getById.mockImplementation(async (rid) => request(Number(rid.slice(-2))));
    db.attempted = [id(1), id(2)];
    const out = await close();
    expect(out.results).toHaveLength(CLOSE_BATCH_SIZE);
    expect(out.results[0].requestId).toBe(id(3));
    expect(out.remaining).toBe(3);
    expect(queriesLike('unnest($4::uuid[]')).toHaveLength(0);
  });

  test('rejects a missing or stale start time', async () => {
    await expect(close({ startedAt: 'nope' })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(close({ startedAt: new Date(Date.now() - 2 * 86400000).toISOString() })).rejects.toMatchObject({ httpStatus: 400 });
  });
});

test('a confirmed write is reported confirmed even if the placement delete fails', async () => {
  selectTriageMeetingRecords.mockResolvedValue([request(1)]);
  listLeadRecommendations.mockResolvedValue(new Map([[id(1), triage()]]));
  getById.mockResolvedValue(request(1));
  const base = sql.query.getMockImplementation();
  sql.query.mockImplementation(async (q, p) => {
    if (q.startsWith('DELETE FROM triage_placements')) throw new Error('db down');
    return base(q, p);
  });
  jest.spyOn(console, 'error').mockImplementation(() => {});
  const out = await closeMeetingBatch({ cycleCode: 'J27', startedAt: new Date(Date.now() - 1000).toISOString(), actor: DRIVER, actorName: 'Driver' });
  expect(out.results).toEqual([{ requestId: id(1), result: 'confirmed', message: null }]);
  console.error.mockRestore();
});
