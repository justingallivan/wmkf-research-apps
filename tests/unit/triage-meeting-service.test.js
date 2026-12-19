/** @jest-environment node */
/**
 * lib/services/workbench/triage-meeting-service — J27 triage meeting, slice 2a:
 * bands, driver, moves, and the slice 2b manifest close (ordinary and about-50).
 */
import { sql } from '@vercel/postgres';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { selectTriageMeetingRecords, isTriageMeetingRow } from '../../lib/services/workbench/dashboard-service';
import { loadPhaseAdmission, resolvePhaseAdmission } from '../../lib/services/workbench/phase-admission';
import { getReasonMetadata, liveTriageReasonValues } from '../../lib/services/workbench/not-scored-reason-service';
import { listLeadRecommendations } from '../../lib/services/workbench/triage-recommendation-service';
import {
  CLOSE_BATCH_SIZE, CLOSE_BUDGET_MS, getMeetingVersion, closeKey, closeTarget, deriveBand, getMeetingState, isLivingRow, moveProposal, resumeClose, startClose, takeOverMeeting,
} from '../../lib/services/workbench/triage-meeting-service';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';
import { j27IntegrityTarget, j27IntegritySimulationRequestIds } from '../../lib/utils/j27-integrity-readiness';
import {
  confirmJ27IntegritySchedule, isJ27IntegrityScreenable, releaseJ27IntegrityReservation, reserveJ27IntegrityScreen,
} from '../../lib/services/workbench/j27-integrity-jobs';
import { startJ27IntegrityWorkflow } from '../../lib/services/workbench/j27-integrity-dispatch';
import { OTHER_TRIAGE_REASON, SOLID_NOT_SPECTACULAR_TRIAGE_REASON } from '../../shared/config/triageReasons';

let mockActiveClients = 0;
let mockHttpClientCounts = [];

// Keep the checkout assertion around one-off failures and replacement implementations too.
function mockHttp(implementation) {
  return new Proxy(jest.fn(implementation), {
    apply(fn, receiver, args) {
      mockHttpClientCounts.push(mockActiveClients);
      expect(mockActiveClients).toBe(0);
      return Reflect.apply(fn, receiver, args);
    },
  });
}

afterEach(() => {
  expect(mockActiveClients).toBe(0);
  // The service can catch a dependency failure, including an assertion inside its mock.
  expect(mockHttpClientCounts.every((count) => count === 0)).toBe(true);
  mockHttpClientCounts = [];
});

jest.mock('@vercel/postgres', () => {
  const sql = jest.fn();
  sql.query = jest.fn();
  return { sql, db: { connect: async () => {
    mockActiveClients += 1;
    return { query: sql.query, release() { mockActiveClients -= 1; } };
  } } };
});
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: mockHttp(), updateById: mockHttp() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleCode: (row) => row?.cycleCode,
  linkedCycleExpand: () => 'cycle',
}));
jest.mock('../../lib/services/workbench/dashboard-service', () => ({
  selectTriageMeetingRecords: mockHttp(),
  loadTriageMeetingScope: mockHttp(async () => ({ programId: 'research' })),
  isTriageMeetingRow: jest.fn((row, scope, cycle) => row.cycleCode === cycle && row.readyForMeeting !== false),
  proposalListQueryShape: () => ({ select: 'list-fields', expand: 'cycle' }),
}));
jest.mock('../../lib/services/workbench/phase-admission', () => ({ loadPhaseAdmission: mockHttp(), resolvePhaseAdmission: mockHttp() }));
// liveTriageReasonValues resets to undefined: no live-only reason is offered unless a test says so.
jest.mock('../../lib/services/workbench/not-scored-reason-service', () => ({ getReasonMetadata: mockHttp(), liveTriageReasonValues: jest.fn() }));
jest.mock('../../lib/utils/j27-integrity-readiness', () => ({
  ...jest.requireActual('../../lib/utils/j27-integrity-readiness'),
  j27IntegrityTarget: jest.fn(),
  j27IntegritySimulationRequestIds: jest.fn(),
}));
jest.mock('../../lib/services/workbench/j27-integrity-jobs', () => ({
  reserveJ27IntegrityScreen: jest.fn(),
  releaseJ27IntegrityReservation: jest.fn(),
  confirmJ27IntegritySchedule: jest.fn(),
  isJ27IntegrityScreenable: jest.fn(),
}));
jest.mock('../../lib/services/workbench/j27-integrity-dispatch', () => ({ startJ27IntegrityWorkflow: jest.fn() }));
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

const LEASE_MS = 5 * 60_000;
const lapsed = (item) => item.attempt_at !== null && Date.now() - item.attempt_at > LEASE_MS;
const runItems = (runId) => [...db.items.values()].filter((i) => i.run_id === runId).sort((a, b) => a.position - b.position);
/** An in-memory model of triage_close_runs / triage_close_items for the manifest close's statements. */
function closeModel(q, p) {
  if (q.includes('FROM triage_meeting_driver') && q.endsWith('FOR SHARE')) {
    return { rows: db.driver === p[2] ? [{}] : [] };
  }
  if (q.startsWith('SELECT run_id FROM triage_close_runs') && q.endsWith('FOR UPDATE')) {
    const open = [...db.runs].find(([, run]) => run.host === p[0] && run.cycle === p[1] && run.scope === p[2]
      && run.has_manifest && !run.finished);
    return { rows: open ? [{ run_id: open[0] }] : [] };
  }
  if (q.startsWith('SELECT request_id, state FROM triage_close_items')) return { rows: runItems(p[0]) };
  if (q.startsWith('UPDATE triage_close_runs SET finished_at')) {
    Object.assign(db.runs.get(p[0]), { finished: true, superseded_by: p[1] ?? null });
    return { rows: [] };
  }
  if (q.startsWith('WITH sup AS')) {
    for (const it of runItems(p[0]).filter((item) => item.state === 'pending')) {
      Object.assign(it, { state: 'skipped', message: 'Not processed: a later close replaced this one.', settled_at: Date.now() });
      db.moveLog.push({ requestId: it.request_id, action: 'close-skipped', fromBand: it.band, runId: p[0] });
    }
    return { rows: [] };
  }
  if (q.startsWith('INSERT INTO triage_close_runs')) {
    const [runId, host, cycle, scope, kind] = p;
    db.runs.set(runId, { host, cycle, scope, kind, has_manifest: true, finished: false, superseded_by: null, started_at: Date.now() });
    return { rows: [] };
  }
  if (q.startsWith('INSERT INTO triage_close_items')) {
    const [runId, ids, pos, nums, bands, statuses, targets, reasons, notes, leads, keys, recs] = p;
    ids.forEach((rid, i) => db.items.set(`${runId}|${rid}`, {
      run_id: runId, request_id: rid, position: pos[i], request_number: nums[i], band: bands[i], expected_status: statuses[i],
      target: targets[i], reason: reasons[i], notes: notes[i], lead_pd_id: leads[i], close_key: keys[i], recommendation: recs[i],
      state: 'pending', attempts: 0, attempt_at: null, written_status: null, message: null,
    }));
    return { rows: [{ started: 1 }] };
  }
  if (q.includes("FROM triage_close_items WHERE run_id = $1 AND state IN")) {
    return { rows: runItems(p[0]).filter((i) => ['pending', 'attempting'].includes(i.state)).map((i) => ({ ...i, lapsed: lapsed(i) })) };
  }
  if (q.includes("SET state = 'attempting'")) {
    if (db.failNextAcquire === p[1]) { db.failNextAcquire = null; return { rows: [] }; }
    const it = db.items.get(`${p[0]}|${p[1]}`);
    if (!it || it.attempts !== p[2] || !(it.state === 'pending' || (it.state === 'attempting' && lapsed(it))) || it.state !== p[3]) return { rows: [] };
    Object.assign(it, { state: 'attempting', attempts: it.attempts + 1, attempt_at: Date.now() });
    return { rows: [{ attempts: it.attempts }] };
  }
  if (q.includes("SET state = 'pending'")) {
    const it = db.items.get(`${p[0]}|${p[1]}`);
    if (!it || it.attempts !== p[2] || it.state !== 'attempting') return { rows: [] };
    Object.assign(it, { state: 'pending', attempt_at: null });
    return { rows: [{}] };
  }
  if (q.includes('SET attempt_at = statement_timestamp()')) {
    const it = db.items.get(`${p[0]}|${p[1]}`);
    const owned = it?.state === 'attempting' && it.attempts === p[2] && !lapsed(it)
      && !db.runs.get(p[0]).finished;
    if (owned) it.attempt_at = Date.now();
    return { rows: owned ? [{}] : [] };
  }
  if (q.includes("SET state = 'confirmed'")) {
    if (db.failAfterWrite === p[1]) { db.failAfterWrite = null; throw new Error('connection reset'); }
    const it = db.items.get(`${p[0]}|${p[1]}`);
    if (it?.attempts !== p[4] || it.state !== 'attempting') return { rows: [] };
    Object.assign(it, { state: 'confirmed', message: p[2], written_status: p[3], screen_outcome: p[5] ?? null, screen_version: p[6] ?? null, settled_at: Date.now() });
    return { rows: [it] };
  }
  if (q.startsWith('INSERT INTO triage_moves') && q.includes("'close-confirmed'")) {
    db.moveLog.push({ requestId: p[2], action: 'close-confirmed', fromBand: p[3], runId: p[7] });
    return { rows: [] };
  }
  if (q.includes('WITH up AS (')) {
    const it = db.items.get(`${p[0]}|${p[1]}`);
    if (!it || it.attempts !== p[5] || it.state !== 'attempting') return { rows: [{ settled: 0 }] };
    Object.assign(it, { state: p[2], message: p[3], written_status: p[4], settled_at: Date.now() });
    db.moveLog.push({ requestId: p[1], action: `close-${p[2]}`, fromBand: it.band, runId: p[0] });
    return { rows: [{ settled: 1 }] };
  }
  if (q.startsWith('SELECT finished_at, superseded_by')) {
    const run = db.runs.get(p[0]);
    if (db.concurrentFinish) run.finished = true;
    return { rows: [{ finished_at: run.finished ? 'now' : null, superseded_by: run.superseded_by }] };
  }
  if (q.includes('LEFT JOIN triage_close_items')) {
    const run = db.runs.get(p[0]);
    if (!run) return { rows: [] };
    const extra = { finished_at: run.finished ? 'now' : null, superseded_by: run.superseded_by };
    const its = runItems(p[0]);
    return { rows: its.length ? its.map((i) => ({ ...i, ...extra })) : [{ request_id: null, ...extra }] };
  }
  if (q.includes('open_items')) {
    const open = [...db.runs.entries()].filter(([, r]) => r.host === p[0] && r.cycle === p[1] && r.has_manifest && !r.finished)
      .sort((a, b) => b[1].started_at - a[1].started_at);
    const latest = ['real', 'rehearsal'].map((sc) => open.find(([, r]) => r.scope === sc)).filter(Boolean);
    return { rows: latest.map(([runId, run]) => {
      const its = runItems(runId);
      return { run_id: runId, kind: run.kind, scope: run.scope, started_at: run.started_at,
        open_items: its.filter((i) => ['pending', 'attempting'].includes(i.state)).length, total_items: its.length };
    }) };
  }
  if (q.includes('SELECT kind, scope, has_manifest')) {
    const r = db.runs.get(p[0]);
    return { rows: r && r.host === p[1] && r.cycle === p[2] ? [{ ...r, finished_at: r.finished ? 'now' : null }] : [] };
  }
  return null;
}

/** SQL router: each test sets the placement rows and driver; close runs use the model above. */
let db;
const queriesLike = (text) => sql.query.mock.calls.filter(([q]) => q.includes(text));

beforeEach(() => {
  jest.resetAllMocks();
  process.env.TEST_REQUEST_ISOLATION = 'on';
  db = { placements: [], driver: DRIVER, move: { moved: 1, driving: 1 }, runs: new Map(), items: new Map(), moveLog: [],
    failNextAcquire: null, failAfterWrite: null,
    // The fresh guard read: the driver still drives; the band follows the recommendation map below.
    guard: () => ({ driving: 1, band: null, recommendation: 'triage', rec_reason: REASON, rec_notes: null, rec_updated_at: '2026-12-01T00:00:00Z' }) };
  loadPhaseAdmission.mockResolvedValue(() => true);
  resolvePhaseAdmission.mockResolvedValue(true);
  isTriageMeetingRow.mockImplementation((row, scope, cycle) => row.cycleCode === cycle && row.readyForMeeting !== false);
  getReasonMetadata.mockResolvedValue(metadata);
  listLeadRecommendations.mockResolvedValue(new Map());
  updateById.mockResolvedValue(undefined);
  sql.query.mockImplementation(async (text, p) => {
    const q = text.trim().replace(/\s+/g, ' ');
    const model = closeModel(q, p);
    if (model) return { ...model, rowCount: model.rows.length };
    if (q.includes('AS foreign_busy')) return { rows: [{ foreign_busy: false }] };
    if (q.startsWith('SELECT request_id, band, reason, notes, placed_at')) return { rows: db.placements };
    if (q.includes('SELECT driver_systemuser_id, driver_name')) {
      return { rows: db.driver ? [{ driver_systemuser_id: db.driver, driver_name: 'Driver', since: 'now' }] : [] };
    }
    if (q.includes('max(id)')) return { rows: [{ move_id: 7, driver_id: db.driver, recommended_at: null }] };
    if (q.includes('AS rec_reason')) return { rows: [db.guard(p)] };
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
  test('a row shows the AKA the record selector attached, and its formal name without one (AKA plan, 2026-12-19)', async () => {
    // selectTriageMeetingRecords (mocked here) attaches displayInstitution; its account read is
    // covered in meeting-tracker-read-performance.test.js.
    const APPLICANT = '33333333-3333-4333-8333-333333333333';
    selectTriageMeetingRecords.mockResolvedValue([
      request(1, { _akoya_applicantid_value: APPLICANT, _akoya_applicantid_value_formatted: 'Trustees of Boston University', displayInstitution: 'Boston University' }),
      request(2, { _akoya_applicantid_value: APPLICANT, _akoya_applicantid_value_formatted: 'Trustees of Boston University' }),
    ]);
    const state = await getMeetingState({ cycleCode: 'J27', actor: DRIVER });
    expect(state.rows.map((r) => r.institution)).toEqual(['Boston University', 'Trustees of Boston University']);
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
    expect(state).toMatchObject({ isDriver: true, version: `7:${DRIVER}:::` });
  });
  test('starting and finishing a manifest independently change the polling version', async () => {
    const stable = { move_id: 7, driver_id: DRIVER, recommended_at: null };
    const stamp = '2026-12-07T17:31:42.456Z';
    for (const [runTimes, suffix] of [[{}, '::'], [{ run_started_at: stamp }, `:${stamp}:`],
      [{ run_started_at: stamp, run_finished_at: stamp }, `:${stamp}:${stamp}`]]) {
      sql.query.mockResolvedValueOnce({ rows: [{ ...stable, ...runTimes }] });
      await expect(getMeetingVersion('J27')).resolves.toBe(`7:${DRIVER}:${suffix}`);
    }
    expect(sql.query.mock.calls[0][0]).toMatch(/max\(started_at\).*has_manifest/s);
    expect(sql.query.mock.calls[0][0]).toMatch(/max\(finished_at\).*has_manifest/s);
  });
  test('rejects a cycle before 2027 or a malformed code', async () => {
    await expect(getMeetingState({ cycleCode: 'D26', actor: DRIVER })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(getMeetingState({ cycleCode: 'j27', actor: DRIVER })).rejects.toMatchObject({ httpStatus: 400 });
  });
});

describe('takeOverMeeting', () => {
  test('writes the driver and the log in one transaction', async () => {
    await takeOverMeeting({ cycleCode: 'J27', actor: OTHER_USER, actorName: 'Other' });
    const [, params] = queriesLike('INSERT INTO triage_meeting_driver')[0];
    expect(queriesLike("'take-over'")).toHaveLength(1);
    expect(params).toEqual([HOST, 'J27', OTHER_USER, 'Other']);
  });
});

describe('moveProposal', () => {
  beforeEach(() => getById.mockResolvedValue(request(1)));
  const move = (args) => moveProposal({ cycleCode: 'J27', requestId: id(1), actor: DRIVER, actorName: 'Driver', ...args });

  test('a move to Below the line stores its reason after locking the driver and checking the from-band', async () => {
    await expect(move({ from: 'bubble', to: 'below', reason: REASON })).resolves.toEqual({ moved: true });
    const [q, params] = queriesLike('AS moved')[0];
    expect(queriesLike('FOR SHARE')).toHaveLength(1);
    expect(q).toContain('WHERE triage_placements.band = $6');
    expect(params).toEqual([HOST, 'J27', DRIVER, id(1), PD, 'bubble', 'below', REASON, null, 'Driver']);
  });
  test('Solid not spectacular is offered and accepted only once Dataverse has it, with no explanation', async () => {
    await expect(move({ from: 'bubble', to: 'below', reason: SOLID_NOT_SPECTACULAR_TRIAGE_REASON })).rejects.toMatchObject({ httpStatus: 400 });
    liveTriageReasonValues.mockResolvedValue(new Set([SOLID_NOT_SPECTACULAR_TRIAGE_REASON]));
    await move({ from: 'bubble', to: 'below', reason: SOLID_NOT_SPECTACULAR_TRIAGE_REASON });
    expect(queriesLike('AS moved')[0][1][8]).toBeNull();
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
    db.driver = OTHER_USER;
    await expect(move({ from: 'above', to: 'bubble' })).rejects.toMatchObject({ httpStatus: 403 });
    db.driver = DRIVER;
    db.move = { moved: 0 };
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

const RUN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

describe('the manifest close (slice 2b)', () => {
  // A row as the confirmation shows it: its close key from the same fields the server reads.
  const keyOf = (r, { band, reason = null, notes = null, recommendation = band === 'below' ? 'triage' : 'save' } = {}) => closeKey({
    band, reason, notes, status: r.wmkf_phaseistatus ?? null, leadPdId: PD, recommendation,
  });
  const below = (r, reason = REASON, notes = null) => ({ requestId: r.akoya_requestid, key: keyOf(r, { band: 'below', reason, notes }) });
  const above = (r, recommended = true) => ({ requestId: r.akoya_requestid, key: keyOf(r, { band: 'above', recommendation: recommended ? 'save' : null }) });
  const save = { recommendation: 'save', reason: null, notes: '', updatedAt: '2026-12-01T00:00:00Z' };
  let live;
  const setup = (rows, recs) => {
    live = rows;
    selectTriageMeetingRecords.mockImplementation(async () => live.map((r) => ({ ...r })));
    listLeadRecommendations.mockImplementation(async () => new Map(Object.entries(recs)));
    db.guard = ([, , rid]) => {
      const rec = recs[rid];
      const placement = db.placements.find((p) => p.request_id === rid);
      return {
        driving: db.driver === DRIVER ? 1 : 0,
        ...(placement ? { band: placement.band, reason: placement.reason, notes: placement.notes, placed_at: placement.placed_at } : { band: null }),
        ...(rec ? { recommendation: rec.recommendation, rec_reason: rec.reason, rec_notes: rec.notes || null, rec_updated_at: rec.updatedAt } : {}),
      };
    };
    getById.mockImplementation(async (rid) => ({ ...live.find((r) => r.akoya_requestid === rid) }));
    updateById.mockImplementation(async (rid, patch) => { Object.assign(live.find((r) => r.akoya_requestid === rid), patch); });
  };
  const start = (args) => startClose({ cycleCode: 'J27', kind: 'ordinary', scope: 'real', replacesRunId: null, actor: DRIVER, actorName: 'Driver', ...args });
  const resume = (runId) => resumeClose({ cycleCode: 'J27', runId, actor: DRIVER, actorName: 'Driver' });
  const writes = () => updateById.mock.calls.map(([rid, patch]) => [rid, patch]);
  const items = (runId) => [...db.items.values()].filter((i) => i.run_id === runId);

  test('closeTarget: Below unset → Not Scored; Above unset → Scored only at the about-50 close; Scored and Bubble → nothing', () => {
    expect(closeTarget('ordinary', 'below', null)).toBe('not-scored');
    expect(closeTarget('ordinary', 'below', 100000000)).toBe('not-scored');
    expect(closeTarget('ordinary', 'above', null)).toBeNull();
    expect(closeTarget('about-50', 'above', null)).toBe('scored');
    expect(closeTarget('about-50', 'below', SCORING_STATUS.yes)).toBeNull();
    expect(closeTarget('about-50', 'above', SCORING_STATUS.yes)).toBeNull();
    expect(closeTarget('about-50', 'bubble', null)).toBeNull();
  });

  test('closeKey changes with band, reason, Other notes, status, lead PD and recommendation', () => {
    const base = { band: 'below', reason: REASON, notes: null, status: null, leadPdId: PD, recommendation: 'triage' };
    const k = closeKey(base);
    expect(closeKey({ ...base, notes: 'ignored for this reason' })).toBe(k);
    for (const change of [{ band: 'above' }, { reason: 682090004 }, { status: SCORING_STATUS.yes }, { leadPdId: OTHER_USER }, { recommendation: 'save' }, { recommendation: null }]) {
      expect(closeKey({ ...base, ...change })).not.toBe(k);
    }
    const other = { ...base, reason: OTHER_TRIAGE_REASON, notes: 'a' };
    expect(closeKey(other)).not.toBe(closeKey({ ...other, notes: 'b' }));
  });

  test('only the driver starts a close; nothing is stored or written', async () => {
    setup([request(1)], { [id(1)]: triage() });
    db.driver = OTHER_USER;
    await expect(start({ confirmed: [below(live[0])] })).rejects.toMatchObject({ httpStatus: 403 });
    expect(db.runs.size).toBe(0);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('ordinary close: stores the manifest, marks Below Not Scored, leaves Scored-Below and Above alone, finishes', async () => {
    const scoredBelow = request(3, { wmkf_phaseistatus: SCORING_STATUS.yes });
    setup([request(1), request(2), scoredBelow, request(4)], {
      [id(1)]: triage(), [id(2)]: triage(OTHER_TRIAGE_REASON, 'why'), [id(3)]: triage(), [id(4)]: save,
    });
    const out = await start({ confirmed: [below(live[0]), below(live[1], OTHER_TRIAGE_REASON, 'why')] });
    expect(out).toMatchObject({ kind: 'ordinary', scope: 'real', remaining: 0, finished: true });
    expect(items(out.runId).map((i) => [i.request_id, i.band, i.target, i.expected_status, i.reason, i.notes]))
      .toEqual([[id(1), 'below', 'not-scored', null, REASON, null], [id(2), 'below', 'not-scored', null, OTHER_TRIAGE_REASON, 'why']]);
    expect(writes()).toEqual([
      [id(1), { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: REASON }],
      [id(2), { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: OTHER_TRIAGE_REASON, wmkf_denialnotes: 'why' }],
    ]);
    expect(updateById.mock.calls[0][2]).toEqual({ ifMatch: 'W/"1"', actingUserSystemId: DRIVER, noFallback: true });
    expect(out.outcomes.map((o) => [o.requestId, o.result, o.target])).toEqual([[id(1), 'confirmed', 'not-scored'], [id(2), 'confirmed', 'not-scored']]);
    expect(items(out.runId).map((i) => i.written_status)).toEqual([SCORING_STATUS.no, SCORING_STATUS.no]);
    // One log row per proposal, written with its outcome.
    expect(db.moveLog.map((m) => [m.requestId, m.action, m.fromBand])).toEqual([[id(1), 'close-confirmed', 'below'], [id(2), 'close-confirmed', 'below']]);
    expect(db.runs.get(out.runId)).toMatchObject({ kind: 'ordinary', has_manifest: true, finished: true });
    // Survivors (the Scored-Below and the Above proposal) keep their bands for the next meeting.
    expect(queriesLike('unnest($4::uuid[], $5::uuid[]')[0][1].slice(3, 5)).toEqual([[id(3), id(4)], [PD, PD]]);
  });

  test('about-50 close: Above unset → Scored (placement kept), Below → Not Scored, Scored and Bubble untouched', async () => {
    db.placements = [{ request_id: id(5), band: 'bubble', reason: null, notes: null, placed_at: '2026-12-02T00:00:00Z' }];
    setup([request(1), request(2), request(3, { wmkf_phaseistatus: SCORING_STATUS.yes }), request(5)], {
      [id(1)]: save, [id(2)]: triage(), [id(3)]: save, [id(5)]: save,
    });
    const out = await start({ kind: 'about-50', confirmed: [above(live[0]), below(live[1])] });
    expect(out).toMatchObject({ kind: 'about-50', finished: true });
    expect(writes()).toEqual([
      [id(1), { wmkf_phaseistatus: SCORING_STATUS.yes }],
      [id(2), { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: REASON }],
    ]);
    expect(queriesLike('DELETE FROM triage_placements').map(([, p]) => p[1])).toEqual([id(2)]);
    const pinAbove = queriesLike('INSERT INTO triage_placements').find(([q]) => q.includes("'above'") && !q.includes('unnest'));
    expect(pinAbove[1]).toEqual([HOST, id(1), 'J27', DRIVER]);
    expect(db.moveLog.map((m) => [m.requestId, m.fromBand])).toEqual([[id(1), 'above'], [id(2), 'below']]);
  });

  test('an about-50 close returns its confirmed Scored outcomes when reason metadata is unavailable', async () => {
    setup([request(1), request(2), request(3)], { [id(1)]: save, [id(2)]: save, [id(3)]: triage() });
    getReasonMetadata.mockRejectedValueOnce(new Error('metadata unavailable'));
    const out = await start({ kind: 'about-50', confirmed: [above(live[0]), above(live[1]), below(live[2])] });
    expect(out).toMatchObject({
      runId: expect.any(String), finished: false, remaining: 1,
      stopped: 'Dataverse could not be read, so the close paused. Resume it from the meeting screen.',
      outcomes: [id(1), id(2)].map(requestId => ({ requestId, target: 'scored', result: 'confirmed' })),
    });
    expect(items(out.runId)[2]).toMatchObject({ state: 'pending', attempts: 0 });
  });

  test('about-50 close is refused while a proposal Above the line has no recommendation', async () => {
    setup([request(1), request(2)], { [id(2)]: triage() });
    await expect(start({ kind: 'about-50', confirmed: [above(live[0], false), below(live[1])] }))
      .rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/1001 has no lead Program Director recommendation/) });
    expect(db.runs.size).toBe(0);
    // The ordinary close is not blocked by it.
    await expect(start({ confirmed: [below(live[1])] })).resolves.toMatchObject({ finished: true });
  });

  test('the close starts only if the confirmed list is exactly the server\'s plan', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    const changed = { requestId: id(2), key: keyOf(live[1], { band: 'below', reason: 682090004 }) };
    for (const confirmed of [[below(live[0])], [below(live[0]), changed], [below(live[0]), below(live[1]), below(request(9))]]) {
      await expect(start({ confirmed })).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/changed since you opened Close/) });
    }
    await expect(start({ confirmed: [below(live[0]), { ...below(live[0]), requestId: ` ${id(1).toUpperCase()} ` }] })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(start({ kind: 'second-final', confirmed: [] })).rejects.toMatchObject({ httpStatus: 400 });
    await expect(start({ scope: undefined, confirmed: [] })).rejects.toMatchObject({ httpStatus: 400 });
    expect(db.runs.size).toBe(0);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a resumed close works through only its stored manifest, batch by batch', async () => {
    const rows = Array.from({ length: CLOSE_BATCH_SIZE + 2 }, (_, i) => request(i + 1));
    setup(rows, Object.fromEntries(rows.map((r) => [r.akoya_requestid, triage()])));
    const first = await start({ confirmed: rows.map((r) => below(r)) });
    expect(first).toMatchObject({ remaining: 2, finished: false });
    expect(updateById).toHaveBeenCalledTimes(CLOSE_BATCH_SIZE);
    // A proposal that joins Below the line after the start is not added to this close.
    live.push(request(99));
    listLeadRecommendations.mockImplementation(async () => new Map(live.map((r) => [r.akoya_requestid, triage()])));
    const second = await resume(first.runId);
    expect(second).toMatchObject({ remaining: 0, finished: true });
    expect(second.outcomes).toHaveLength(CLOSE_BATCH_SIZE + 2);
    expect(updateById.mock.calls.map(([rid]) => rid)).not.toContain(id(99));
    // A repeat delivery of the finished close returns its stored outcomes and writes nothing.
    updateById.mockClear();
    await expect(resume(first.runId)).resolves.toMatchObject({ finished: true, remaining: 0 });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a proposal another delivery is still writing stops the batch and is not passed over', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    db.failNextAcquire = id(1); // another delivery holds item 1
    const out = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect(out).toMatchObject({ finished: false, remaining: 2, stopped: expect.stringMatching(/still closing/) });
    expect(updateById).not.toHaveBeenCalled();
    expect(queriesLike('UPDATE triage_close_runs')).toHaveLength(0);
    expect(db.runs.get(out.runId).finished).toBe(false);
  });

  test('a lapsed attempt whose write landed is confirmed without a second write; one that did not is written', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    db.failAfterWrite = id(1); // the first delivery writes item 1, then its database settle fails
    const first = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect(first).toMatchObject({ finished: false, uncertain: id(1), uncertainNumber: '1001' });
    expect(writes()).toHaveLength(1);
    expect(items(first.runId)[0].state).toBe('attempting');
    // A minute later the lease is live: resume waits.
    await expect(resume(first.runId)).resolves.toMatchObject({ stopped: expect.stringMatching(/still closing/) });
    // After 5 minutes it has lapsed: Dataverse already shows the write, so no second PATCH.
    items(first.runId)[0].attempt_at = Date.now() - 6 * 60_000;
    const out = await resume(first.runId);
    expect(out).toMatchObject({ finished: true });
    expect(out.outcomes.map((o) => [o.requestId, o.result])).toEqual([[id(1), 'confirmed'], [id(2), 'confirmed']]);
    expect(out.outcomes[0].message).toMatch(/earlier attempt/);
    expect(writes().map(([rid]) => rid)).toEqual([id(1), id(2)]);
  });

  test('a take-over stops the close and hands the proposal back unwritten', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    resolvePhaseAdmission.mockImplementationOnce(async () => { db.driver = OTHER_USER; return true; });
    const out = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect(out).toMatchObject({ finished: false, remaining: 2, stopped: expect.stringMatching(/took over/) });
    expect(items(out.runId).map((i) => i.state)).toEqual(['pending', 'pending']);
    expect(updateById).not.toHaveBeenCalled();
  });

  test.each(['settle', 'confirm'])('a lost %s fence stops before the next proposal', async (operation) => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    // Simulate another delivery reacquiring item 1 after this delivery's last guard.
    updateById.mockImplementationOnce(async () => {
      const first = [...db.items.values()][0];
      first.attempts += 1;
      if (operation === 'settle') throw Object.assign(new Error('rejected'), { status: 400 });
    });
    const out = await start({ confirmed: live.map((r) => below(r)) });
    expect(out).toMatchObject({ finished: false, remaining: 2, outcomes: [], stopped: expect.stringMatching(/still closing/) });
    expect(items(out.runId)[1]).toMatchObject({ state: 'pending', attempts: 0 });
    expect(updateById.mock.calls.map(([rid]) => rid)).toEqual([id(1)]);
    expect(queriesLike('DELETE FROM triage_placements')).toHaveLength(0);
    expect(db.moveLog).toEqual([]);
  });

  test.each([408, 429])('a first-attempt %i stops the batch and retains the appropriate lease', async (status) => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    updateById.mockRejectedValueOnce({ status });
    const out = await start({ confirmed: live.map((r) => below(r)) });
    expect(out).toMatchObject({ finished: false, remaining: 2, outcomes: [] });
    expect(items(out.runId)[1]).toMatchObject({ state: 'pending', attempts: 0 });
    if (status === 408) {
      expect(out).toMatchObject({ uncertain: id(1), uncertainNumber: '1001' });
      expect(items(out.runId)[0].state).toBe('attempting');
    } else {
      expect(out.stopped).toMatch(/rate limit/i);
      expect(items(out.runId)[0]).toMatchObject({ state: 'pending', attempts: 1, attempt_at: null });
      // Releasing a definite non-write must not turn the retry into an ambiguous recovery.
      Object.assign(live[0], { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: REASON });
      const retried = await resume(out.runId);
      expect(retried.outcomes[0]).toMatchObject({ result: 'skipped' });
    }
  });

  test('a 429 during recovery leaves the prior ambiguous attempt recoverable', async () => {
    setup([request(1)], { [id(1)]: triage() });
    updateById.mockRejectedValueOnce({ status: 408 }).mockRejectedValueOnce({ status: 429 });
    const first = await start({ confirmed: [below(live[0])] });
    items(first.runId)[0].attempt_at -= LEASE_MS + 1;
    const out = await resume(first.runId);
    expect(out).toMatchObject({ finished: false, uncertain: id(1), uncertainNumber: '1001', outcomes: [] });
    expect(items(first.runId)[0]).toMatchObject({ state: 'attempting', attempts: 2 });
  });

  test.each([
    ['first attempt', 'matches', 'skipped'],
    ['recovery', 'matches', 'confirmed'],
    ['recovery', 'wrong cycle', 'failed'],
    ['recovery', 'wrong scope', 'failed'],
    ['recovery', 'read error', 'uncertain'],
  ])('a 412 on %s when the re-read reports %s yields %s', async (delivery, read, expected) => {
    setup([request(1)], { [id(1)]: triage() });
    let prior;
    if (delivery === 'recovery') {
      updateById.mockRejectedValueOnce({ status: 408 });
      prior = await start({ confirmed: [below(live[0])] });
      items(prior.runId)[0].attempt_at -= LEASE_MS + 1;
    }
    updateById.mockImplementationOnce(async () => {
      if (read === 'read error') getById.mockRejectedValueOnce(new Error('read failed'));
      else {
        const current = read === 'wrong scope' ? testRequest(1) : request(1);
        if (read === 'wrong cycle') current.cycleCode = 'J28';
        getById.mockResolvedValueOnce({ ...current, wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: REASON });
      }
      throw Object.assign(new Error('version changed'), { status: 412 });
    });
    const out = prior ? await resume(prior.runId) : await start({ confirmed: [below(live[0])] });
    if (expected === 'uncertain') {
      expect(out).toMatchObject({ uncertain: id(1), outcomes: [], remaining: 1 });
      expect(items(out.runId)[0].state).toBe('attempting');
    } else {
      expect(out).toMatchObject({ finished: true, outcomes: [{ result: expected }] });
      if (expected === 'confirmed') expect(out.outcomes[0].message).toMatch(/earlier attempt/);
    }
  });

  test('an expired pre-PATCH lease releases the undispatched first attempt', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    resolvePhaseAdmission.mockImplementationOnce(async () => {
      [...db.items.values()][0].attempt_at -= LEASE_MS + 1;
      return true;
    });
    const out = await start({ confirmed: live.map((r) => below(r)) });
    expect(out).toMatchObject({ stopped: expect.stringMatching(/still closing/), remaining: 2 });
    expect(updateById).not.toHaveBeenCalled();
    expect(items(out.runId)[0]).toMatchObject({ state: 'pending', attempts: 1, attempt_at: null });
    expect(items(out.runId)[1].attempts).toBe(0);
  });

  test('the time budget permits the first item, yields before item two, and Resume finishes the manifest', async () => {
    const rows = [request(1), request(2), request(3)];
    setup(rows, Object.fromEntries(rows.map((r) => [r.akoya_requestid, triage()])));
    let elapsed = 0;
    // Charge the full budget during setup, before there has been any progress.
    selectTriageMeetingRecords.mockImplementationOnce(async () => { elapsed = CLOSE_BUDGET_MS + 1; return rows; });
    const out = await start({ now: () => elapsed, confirmed: rows.map((r) => below(r)) });
    expect(out).toMatchObject({ remaining: 2, finished: false });
    expect(out.stopped).toBeUndefined();
    expect(items(out.runId).map((i) => i.attempts)).toEqual([1, 0, 0]);
    await expect(resume(out.runId)).resolves.toMatchObject({ remaining: 0, finished: true });
    expect(writes().map(([rid]) => rid)).toEqual(rows.map((r) => r.akoya_requestid));
  });

  test('a concurrent finalizer reports the finished run without a stop message', async () => {
    db.concurrentFinish = true;
    setup([request(1)], { [id(1)]: triage() });
    const out = await start({ confirmed: [below(live[0])] });
    expect(out).toMatchObject({ remaining: 0, finished: true });
    expect(out.stopped).toBeUndefined();
  });

  test('a proposal changed after the start (moved, new lead PD, Not Scored elsewhere) is skipped, never written', async () => {
    setup([request(1), request(2), request(3), request(4)], { [id(1)]: triage(), [id(2)]: triage(), [id(3)]: triage(), [id(4)]: triage() });
    const confirmed = live.map((r) => below(r));
    db.placements = [];
    const base = db.guard;
    db.guard = (p) => (p[2] === id(1) ? { ...base(p), band: 'above', reason: null, notes: null, placed_at: '2026-12-08T00:00:00Z' } : base(p));
    getById.mockImplementation(async (rid) => {
      const r = { ...live.find((x) => x.akoya_requestid === rid) };
      if (rid === id(2)) r._wmkf_programdirector_value = OTHER_USER;
      if (rid === id(3)) Object.assign(r, { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: 682090004 });
      return r;
    });
    const out = await start({ confirmed });
    expect(out.outcomes.map((o) => [o.requestId, o.result])).toEqual([
      [id(1), 'skipped'], [id(2), 'skipped'], [id(3), 'skipped'], [id(4), 'confirmed'],
    ]);
    expect(out.outcomes[0].message).toMatch(/Moved out of Below/);
    expect(out.outcomes[1].message).toMatch(/lead Program Director/);
    expect(out.outcomes[2].message).toMatch(/different reason/);
    expect(writes().map(([rid]) => rid)).toEqual([id(4)]);
  });

  test('a first-attempt 412 whose target cannot be read fails definitively', async () => {
    setup([request(1)], { [id(1)]: triage() });
    updateById.mockImplementationOnce(() => {
      getById.mockRejectedValueOnce(new Error('read unavailable'));
      throw Object.assign(new Error('version changed'), { status: 412 });
    });
    const run = await start({ confirmed: [below(live[0])] });
    expect(run).toMatchObject({ finished: true, remaining: 0, outcomes: [{ result: 'failed' }] });
    expect(items(run.runId)[0].state).toBe('failed');
    expect(queriesLike('DELETE FROM triage_placements')).toHaveLength(0);
  });

  test('a failure is an outcome: the close finishes and reports it', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    updateById.mockImplementation(async (rid) => { if (rid === id(1)) throw Object.assign(new Error('x'), { status: 412 }); });
    const out = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect(out).toMatchObject({ finished: true, remaining: 0 });
    expect(out.outcomes.map((o) => o.result)).toEqual(['failed', 'confirmed']);
    expect(items(out.runId)[0].state).toBe('failed');
  });

  test('runs without a manifest (#714) or replaced by a later close cannot be resumed', async () => {
    db.runs.set(RUN, { host: HOST, cycle: 'J27', kind: 'ordinary', scope: 'real', has_manifest: false, finished: false });
    await expect(resume(RUN)).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/cannot be resumed/) });
    await expect(resume('not-a-guid')).rejects.toMatchObject({ httpStatus: 400 });
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    db.failNextAcquire = id(1);
    const first = await start({ confirmed: [below(live[0]), below(live[1])] });
    // A new close replaces the unfinished one; its unprocessed proposals are not written.
    const second = await start({ replacesRunId: first.runId, confirmed: [below(live[0]), below(live[1])] });
    expect(second).toMatchObject({ finished: true });
    expect(items(first.runId).map((i) => [i.state, i.message])).toEqual([
      ['skipped', expect.stringMatching(/later close replaced/)], ['skipped', expect.stringMatching(/later close replaced/)],
    ]);
    await expect(resume(first.runId)).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/later close replaced/) });
  });

  test('getMeetingState offers the cycle\'s unfinished close for Resume', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).openRuns).toEqual([]);
    db.failNextAcquire = id(1);
    const run = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).openRuns)
      .toEqual([expect.objectContaining({ runId: run.runId, kind: 'ordinary', scope: 'real', remaining: 2, total: 2 })]);
  });

  test.each(['reason', 'notes'])('a lost response followed by a different Other %s skips without another PATCH', async (changed) => {
    setup([request(1)], { [id(1)]: triage(OTHER_TRIAGE_REASON, 'why') });
    updateById.mockImplementationOnce(async (_, patch) => {
      Object.assign(live[0], patch);
      throw new Error('connection reset');
    });
    const first = await start({ confirmed: [below(live[0], OTHER_TRIAGE_REASON, 'why')] });
    expect(first).toMatchObject({ uncertain: id(1), remaining: 1 });
    items(first.runId)[0].attempt_at = Date.now() - 6 * 60_000;
    if (changed === 'reason') live[0].wmkf_declinereason = REASON;
    else live[0].wmkf_denialnotes = 'other explanation';
    const out = await resume(first.runId);
    expect(out.outcomes).toEqual([expect.objectContaining({ result: 'skipped' })]);
    expect(updateById).toHaveBeenCalledTimes(1);
  });

  test('a lapsed Other attempt whose write landed is confirmed: the fresh read includes the Other notes', async () => {
    setup([request(1)], { [id(1)]: triage(OTHER_TRIAGE_REASON, 'line1\nline2') });
    db.failAfterWrite = id(1);
    const first = await start({ confirmed: [below(live[0], OTHER_TRIAGE_REASON, 'line1\nline2')] });
    expect(first).toMatchObject({ uncertain: id(1) });
    live[0].wmkf_denialnotes = 'line1\r\nline2';
    // Dataverse returns only what the select names.
    getById.mockImplementation(async (rid, shape) => {
      const full = live.find((r) => r.akoya_requestid === rid);
      return Object.fromEntries(Object.entries(full).filter(([k]) => !k.startsWith('wmkf_de') || shape.select.split(',').includes(k)));
    });
    items(first.runId)[0].attempt_at = Date.now() - 6 * 60_000;
    const out = await resume(first.runId);
    expect(out.outcomes).toEqual([expect.objectContaining({ result: 'confirmed', message: expect.stringMatching(/earlier attempt/) })]);
    expect(updateById).toHaveBeenCalledTimes(1);
  });

  test('a lead PD recommendation changed after the start is skipped, even when the band is pinned by a placement', async () => {
    db.placements = [{ request_id: id(1), band: 'above', reason: null, notes: null, placed_at: '2026-12-08T00:00:00Z' }];
    setup([request(1)], { [id(1)]: save });
    const confirmed = [above(live[0])];
    const base = db.guard;
    db.guard = (p) => ({ ...base(p), recommendation: 'triage', rec_reason: REASON });
    const out = await start({ kind: 'about-50', confirmed });
    expect(out.outcomes).toEqual([expect.objectContaining({ result: 'skipped', message: expect.stringMatching(/recommendation/) })]);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a rehearsal never replaces an unfinished real close, nor the reverse', async () => {
    setup([request(1), testRequest(2)], { [id(1)]: triage(), [id(2)]: triage() });
    db.failNextAcquire = id(1);
    const real = await start({ confirmed: [below(live[0])] });
    await expect(start({ scope: 'rehearsal', confirmed: [below(live[1])] })).resolves.toMatchObject({ finished: true });
    expect(items(real.runId).map((i) => i.state)).toEqual(['pending']);
    expect(db.runs.get(real.runId)).toMatchObject({ finished: false, superseded_by: null });
    await expect(resume(real.runId)).resolves.toMatchObject({ finished: true });
  });

  describe('close scope (real or rehearsal)', () => {
    const anomaly = (n) => request(n, { wmkf_istestrequest: true, wmkf_testcreationrunid: null });
    const unknown = (n) => { const r = request(n); delete r.wmkf_istestrequest; return r; };

    test('without test-request markers the meeting cannot be closed', async () => {
      process.env.TEST_REQUEST_ISOLATION = 'off';
      await expect(start({ confirmed: [] })).rejects.toMatchObject({ httpStatus: 409 });
      await expect(resume(RUN)).rejects.toMatchObject({ httpStatus: 409 });
      expect(db.runs.size).toBe(0);
    });

    test('a rehearsal plans and marks only test requests; a real close only ordinary proposals', async () => {
      setup([request(1), testRequest(2), anomaly(3), unknown(4)], Object.fromEntries([1, 2, 3, 4].map((n) => [id(n), triage()])));
      // A rehearsal confirmation that includes a real proposal does not match the plan.
      await expect(start({ scope: 'rehearsal', confirmed: [below(live[0]), below(live[1])] })).rejects.toMatchObject({ httpStatus: 409 });
      const rehearsal = await start({ scope: 'rehearsal', confirmed: [below(live[1])] });
      expect(items(rehearsal.runId).map((i) => i.request_id)).toEqual([id(2)]);
      expect(queriesLike('unnest($4::uuid[], $5::uuid[]')).toHaveLength(0);
      const real = await start({ confirmed: [below(live[0])] });
      expect(items(real.runId).map((i) => i.request_id)).toEqual([id(1)]);
      expect(writes().map(([rid]) => rid)).toEqual([id(2), id(1)]);
    });

    test('a row whose test status changes after the start is skipped by the write-time check', async () => {
      setup([request(1)], { [id(1)]: triage() });
      getById.mockImplementation(async () => ({ ...live[0], wmkf_istestrequest: true, wmkf_testcreationrunid: null }));
      const out = await start({ confirmed: [below(live[0])] });
      expect(out.outcomes).toEqual([expect.objectContaining({ result: 'skipped', message: expect.stringMatching(/real close does not mark it/) })]);
      expect(updateById).not.toHaveBeenCalled();
    });
  });
  describe('the final close (slice 2b item 4)', () => {
    const YES = CHAIRS_RECOMMENDATION_STATUS.yes;
    const NO = CHAIRS_RECOMMENDATION_STATUS.no;
    const scored = (n, extra = {}) => request(n, { wmkf_phaseistatus: SCORING_STATUS.yes, ...extra });
    const finalStart = (args) => start({ kind: 'final', profileId: 42, ...args });
    const calls = [];
    beforeEach(() => {
      calls.length = 0;
      j27IntegrityTarget.mockReturnValue(HOST);
      j27IntegritySimulationRequestIds.mockReturnValue([]);
      isJ27IntegrityScreenable.mockResolvedValue(true);
      reserveJ27IntegrityScreen.mockImplementation(async ({ requestId, version }) => { calls.push(['reserve', requestId, version]); return { outcome: 'reserved', version, reservationToken: id(8) }; });
      startJ27IntegrityWorkflow.mockImplementation(async ({ requestId }) => { calls.push(['start', requestId]); return true; });
      confirmJ27IntegritySchedule.mockImplementation(async ({ requestId }) => { calls.push(['confirm', requestId]); return true; });
      releaseJ27IntegrityReservation.mockImplementation(async ({ requestId }) => { calls.push(['release', requestId]); return true; });
    });
    const tracePatches = () => {
      const base = updateById.getMockImplementation();
      updateById.mockImplementation(async (rid, patch, opts) => { calls.push(['patch', rid]); return base(rid, patch, opts); });
    };

    test('closeTarget: Scored Above → Recommended Invite, Scored Below → Recommended Do Not Invite, never-Scored Below → Not Scored', () => {
      expect(closeTarget('final', 'above', SCORING_STATUS.yes)).toBe('chairs-yes');
      expect(closeTarget('final', 'below', SCORING_STATUS.yes)).toBe('chairs-no');
      expect(closeTarget('final', 'below', null)).toBe('not-scored');
      expect(closeTarget('final', 'below', 100000000)).toBe('not-scored');
      expect(closeTarget('final', 'above', null)).toBeNull();
      expect(closeTarget('final', 'bubble', SCORING_STATUS.yes)).toBeNull();
    });

    test('refused while anything in scope is undecided, naming each proposal and why', async () => {
      db.placements = [{ request_id: id(3), band: 'bubble', reason: null, notes: null, placed_at: '2026-12-02T00:00:00Z' }];
      setup([scored(1), request(2), scored(3), scored(4)], { [id(1)]: save, [id(2)]: save, [id(3)]: save });
      const err = await finalStart({ confirmed: [] }).catch((e) => e);
      expect(err).toMatchObject({ httpStatus: 409 });
      expect(err.message).toMatch(/1002 is Above the line but not Scored \(close the Semifinal meeting first\)/);
      expect(err.message).toMatch(/1003 is in the Bubble/);
      expect(err.message).toMatch(/1004 has no lead Program Director recommendation/);
      expect(db.runs.size).toBe(0);
      expect(reserveJ27IntegrityScreen).not.toHaveBeenCalled();
    });

    test('refused with screening off when a Recommended Invite is planned; allowed when none is', async () => {
      j27IntegrityTarget.mockReturnValue(null);
      setup([scored(1), request(2)], { [id(1)]: save, [id(2)]: triage() });
      const yesKey = { requestId: id(1), key: keyOf(live[0], { band: 'above' }) };
      await expect(finalStart({ confirmed: [yesKey, below(live[1])] }))
        .rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/integrity screening is off/) });
      expect(db.runs.size).toBe(0);
      setup([request(2)], { [id(2)]: triage() });
      await expect(finalStart({ confirmed: [below(live[0])] })).resolves.toMatchObject({ finished: true });
    });

    test('refused when a planned Recommended Invite cannot be screened, and in simulation unless it is the first designated id', async () => {
      isJ27IntegrityScreenable.mockResolvedValue(false);
      setup([scored(1)], { [id(1)]: save });
      const yesKey = { requestId: id(1), key: keyOf(live[0], { band: 'above' }) };
      await expect(finalStart({ confirmed: [yesKey] }))
        .rejects.toMatchObject({ message: expect.stringMatching(/1001 cannot get an integrity screen here/) });
      isJ27IntegrityScreenable.mockResolvedValue(true);
      j27IntegritySimulationRequestIds.mockReturnValue([id(9), id(1)]);
      await expect(finalStart({ confirmed: [yesKey] }))
        .rejects.toMatchObject({ message: expect.stringMatching(/1001 cannot get an integrity screen here/) });
      expect(db.runs.size).toBe(0);
    });

    test('a staff profile is required to start or resume it', async () => {
      setup([scored(1)], { [id(1)]: save });
      await expect(start({ kind: 'final', confirmed: [] })).rejects.toMatchObject({ httpStatus: 403 });
    });

    test('writes each target in order: reserve → start → PATCH → confirm for Recommended Invite; read-back for Do Not Invite', async () => {
      setup([scored(1), scored(2), request(3)], { [id(1)]: save, [id(2)]: triage(), [id(3)]: triage() });
      tracePatches();
      const out = await finalStart({ confirmed: [
        { requestId: id(1), key: keyOf(live[0], { band: 'above' }) },
        { requestId: id(2), key: keyOf(live[1], { band: 'below', reason: REASON }) },
        below(live[2]),
      ] });
      expect(out).toMatchObject({ kind: 'final', finished: true, undecided: [] });
      expect(writes()).toEqual([
        [id(1), { wmkf_phaseistatus: YES }],
        [id(2), { wmkf_phaseistatus: NO, wmkf_declinereason: REASON }],
        [id(3), { wmkf_phaseistatus: SCORING_STATUS.no, wmkf_declinereason: REASON }],
      ]);
      expect(calls.filter(([, rid]) => rid === id(1))).toEqual([
        ['reserve', id(1), 'W/"1"'], ['start', id(1)], ['patch', id(1)], ['confirm', id(1)],
      ]);
      expect(reserveJ27IntegrityScreen).toHaveBeenCalledWith({ target: HOST, requestId: id(1), profileId: 42, version: 'W/"1"' });
      expect(out.outcomes.map((o) => [o.requestId, o.target, o.result, o.screen])).toEqual([
        [id(1), 'chairs-yes', 'confirmed', 'scheduled'], [id(2), 'chairs-no', 'confirmed', null], [id(3), 'not-scored', 'confirmed', null],
      ]);
      expect(items(out.runId).map((i) => i.written_status)).toEqual([YES, NO, SCORING_STATUS.no]);
      // Only Not Scored deletes its placement; Recommended Invite pins Above.
      expect(queriesLike('DELETE FROM triage_placements').map(([, p]) => p[1])).toEqual([id(3)]);
      expect(releaseJ27IntegrityReservation).not.toHaveBeenCalled();
    });

    test('a compatible existing screen is accepted without starting another', async () => {
      reserveJ27IntegrityScreen.mockResolvedValue({ outcome: 'completed', version: null });
      setup([scored(1)], { [id(1)]: save });
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(writes()).toEqual([[id(1), { wmkf_phaseistatus: YES }]]);
      expect(startJ27IntegrityWorkflow).not.toHaveBeenCalled();
      expect(confirmJ27IntegritySchedule).not.toHaveBeenCalled();
      expect(out.outcomes[0]).toMatchObject({ result: 'confirmed', screen: 'existing' });
    });

    test('a screen skipped during the PATCH is recovered at the new version', async () => {
      setup([scored(1)], { [id(1)]: save });
      reserveJ27IntegrityScreen.mockResolvedValueOnce({ outcome: 'running', version: null })
        .mockImplementationOnce(async ({ version }) => {
          calls.push(['recover', version]);
          return { outcome: 'recovered', version, reservationToken: id(8) };
        });
      updateById.mockImplementationOnce(async (rid, patch) => {
        calls.push(['patch', rid]);
        Object.assign(live[0], patch, { _etag: 'W/"2"' });
      });
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(calls).toEqual([['patch', id(1)], ['recover', 'W/"2"'], ['start', id(1)], ['confirm', id(1)]]);
      expect(out.outcomes[0]).toMatchObject({ result: 'confirmed', screen: 'scheduled' });
    });

    test('an unreadable request after the PATCH records an unconfirmed screen', async () => {
      setup([scored(1)], { [id(1)]: save });
      reserveJ27IntegrityScreen.mockResolvedValueOnce({ outcome: 'confirmed_queued', version: null });
      updateById.mockImplementationOnce(async (rid, patch) => {
        Object.assign(live[0], patch);
        getById.mockRejectedValueOnce(new Error('read unavailable'));
      });
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(out.outcomes[0]).toMatchObject({ result: 'confirmed', screen: 'unconfirmed', message: expect.stringMatching(/could not be confirmed/) });
      expect(reserveJ27IntegrityScreen).toHaveBeenCalledTimes(1);
    });

    test('admission lost during dispatch releases the reservation before any write', async () => {
      setup([scored(1)], { [id(1)]: save });
      resolvePhaseAdmission.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(calls.map(([action]) => action)).toEqual(['reserve', 'start', 'release']);
      expect(releaseJ27IntegrityReservation).toHaveBeenCalledWith({ target: HOST, requestId: id(1), version: 'W/"1"', reservationToken: id(8) });
      expect(updateById).not.toHaveBeenCalled();
      expect(out.outcomes[0]).toMatchObject({ result: 'failed', message: 'The request is not open for Initial Assessment.' });
    });

    // Skipped and never-claimed jobs are recovered by the reservation itself (real Postgres suite).
    test.each([['failed', /An earlier integrity screen for this request failed/], ['unknown', /unknown state/]])(
      'an earlier %s screen blocks the write, for staff', async (state, message) => {
        reserveJ27IntegrityScreen.mockResolvedValue({ outcome: state, version: null });
        setup([scored(1)], { [id(1)]: save });
        const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
        expect(updateById).not.toHaveBeenCalled();
        expect(out.outcomes[0]).toMatchObject({ result: 'failed', message: expect.stringMatching(message) });
      },
    );

    test('a workflow that cannot start releases its reservation and writes nothing', async () => {
      startJ27IntegrityWorkflow.mockResolvedValue(false);
      setup([scored(1)], { [id(1)]: save });
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(updateById).not.toHaveBeenCalled();
      expect(releaseJ27IntegrityReservation).toHaveBeenCalledWith({ target: HOST, reservationToken: id(8), requestId: id(1), version: 'W/"1"' });
      expect(out.outcomes[0]).toMatchObject({ result: 'failed', message: expect.stringMatching(/could not be started/) });
    });

    test('a refused PATCH (412) releases the reservation; a take-over before the PATCH does too', async () => {
      setup([scored(1)], { [id(1)]: save });
      updateById.mockRejectedValueOnce(Object.assign(new Error('changed'), { status: 412 }));
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(out.outcomes[0]).toMatchObject({ result: 'failed' });
      expect(releaseJ27IntegrityReservation).toHaveBeenCalledTimes(1);

      releaseJ27IntegrityReservation.mockClear();
      setup([scored(2)], { [id(2)]: save });
      // The driver changes while the screen starts: the lease refresh refuses.
      startJ27IntegrityWorkflow.mockImplementation(async () => { db.driver = OTHER_USER; return true; });
      const taken = await finalStart({ confirmed: [{ requestId: id(2), key: keyOf(live[0], { band: 'above' }) }] });
      expect(taken.stopped).toMatch(/took over/);
      expect(updateById).toHaveBeenCalledTimes(1);
      expect(releaseJ27IntegrityReservation).toHaveBeenCalledWith({ target: HOST, reservationToken: id(8), requestId: id(2), version: 'W/"2"' });
    });

    test('a written Recommended Invite whose screen confirmation fails is recorded, not hidden', async () => {
      confirmJ27IntegritySchedule.mockResolvedValue(false);
      setup([scored(1)], { [id(1)]: save });
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(out).toMatchObject({ finished: true });
      expect(out.outcomes[0]).toMatchObject({ result: 'confirmed', screen: 'unconfirmed', message: expect.stringMatching(/could not be confirmed/) });
    });

    test('a Recommended Do Not Invite whose reason Dynamics cleared is a named failure', async () => {
      setup([scored(2)], { [id(2)]: triage() });
      updateById.mockImplementation(async (rid, patch) => { Object.assign(live[0], patch, { wmkf_declinereason: null }); });
      const out = await finalStart({ confirmed: [{ requestId: id(2), key: keyOf(live[0], { band: 'below', reason: REASON }) }] });
      expect(out.outcomes[0]).toMatchObject({ result: 'failed', message: expect.stringMatching(/did not keep its reason/) });
      expect(items(out.runId)[0].written_status).toBe(NO);
    });

    test('a recorded Chairs recommendation is never overwritten', async () => {
      setup([scored(1), scored(2)], { [id(1)]: save, [id(2)]: triage() });
      const confirmed = [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }, { requestId: id(2), key: keyOf(live[1], { band: 'below', reason: REASON }) }];
      // Set in Dynamics after the close was confirmed, the other way round.
      getById.mockImplementation(async (rid) => ({ ...live.find((r) => r.akoya_requestid === rid), wmkf_phaseistatus: rid === id(1) ? NO : YES }));
      const out = await finalStart({ confirmed });
      expect(updateById).not.toHaveBeenCalled();
      expect(reserveJ27IntegrityScreen).not.toHaveBeenCalled();
      expect(out.outcomes.map((o) => [o.result, o.message])).toEqual([
        ['skipped', 'Already Recommended Do Not Invite; left unchanged.'], ['skipped', 'Already Recommended Invite; left unchanged.'],
      ]);
    });

    test('recovering a Recommended Invite that already landed re-dispatches the screen with the current version, without a PATCH', async () => {
      setup([scored(1)], { [id(1)]: save });
      // The first delivery loses its Dataverse write response: the PATCH landed.
      updateById.mockImplementationOnce(async (rid, patch) => {
        Object.assign(live[0], patch, { _etag: 'W/"1b"' });
        throw Object.assign(new Error('socket hang up'), { status: undefined });
      });
      const first = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(scored(1), { band: 'above' }) }] });
      expect(first.uncertain).toBe(id(1));
      expect(releaseJ27IntegrityReservation).not.toHaveBeenCalled();
      items(first.runId)[0].attempt_at -= LEASE_MS + 1000;
      calls.length = 0;
      const out = await resumeClose({ cycleCode: 'J27', runId: first.runId, actor: DRIVER, actorName: 'Driver', profileId: 42 });
      expect(updateById).toHaveBeenCalledTimes(1);
      expect(calls).toEqual([['reserve', id(1), 'W/"1b"'], ['start', id(1)], ['confirm', id(1)]]);
      expect(out.outcomes[0]).toMatchObject({ result: 'confirmed', screen: 'scheduled', message: expect.stringMatching(/Already Recommended Invite \(an earlier attempt/) });
    });

    test('a confirmed proposal reversed in Dynamics appears among the undecided', async () => {
      setup([scored(1)], { [id(1)]: save });
      const out = await finalStart({ confirmed: [{ requestId: id(1), key: keyOf(live[0], { band: 'above' }) }] });
      expect(out.outcomes[0].result).toBe('confirmed');
      expect(out.undecided).toEqual([]);
      live[0].wmkf_phaseistatus = SCORING_STATUS.yes;
      const refreshed = await resumeClose({ cycleCode: 'J27', runId: out.runId, actor: DRIVER, actorName: 'Driver', profileId: 42 });
      expect(refreshed.undecided).toEqual([{ requestId: id(1), requestNumber: '1001' }]);
    });

    test('a failed item of this run is reported as an outcome, not as undecided', async () => {
      setup([request(2)], { [id(2)]: triage() });
      updateById.mockRejectedValueOnce(Object.assign(new Error('bad'), { status: 400 }));
      const out = await finalStart({ confirmed: [below(live[0])] });
      expect(out).toMatchObject({ finished: true, undecided: [] });
      expect(out.outcomes[0]).toMatchObject({ result: 'failed' });
    });

    test('recovering a Do Not Invite whose read-back never arrived names a cleared reason as the failure', async () => {
      setup([scored(2)], { [id(2)]: triage() });
      updateById.mockImplementationOnce(async (rid, patch) => {
        Object.assign(live[0], patch, { wmkf_declinereason: null });
        throw Object.assign(new Error('socket hang up'), { status: undefined });
      });
      const first = await finalStart({ confirmed: [{ requestId: id(2), key: keyOf(scored(2), { band: 'below', reason: REASON }) }] });
      expect(first.uncertain).toBe(id(2));
      items(first.runId)[0].attempt_at -= LEASE_MS + 1000;
      const out = await resumeClose({ cycleCode: 'J27', runId: first.runId, actor: DRIVER, actorName: 'Driver', profileId: 42 });
      expect(out.outcomes[0]).toMatchObject({ result: 'failed', message: expect.stringMatching(/did not keep its reason/) });
      expect(updateById).toHaveBeenCalledTimes(1);
    });

    test('a finished final close names proposals that joined after it started as undecided', async () => {
      setup([request(2)], { [id(2)]: triage(), [id(7)]: save });
      const late = request(7);
      let reads = 0;
      selectTriageMeetingRecords.mockImplementation(async () => { reads += 1; return [...live, ...(reads > 1 ? [late] : [])].map((r) => ({ ...r })); });
      const out = await finalStart({ confirmed: [below(live[0])] });
      expect(out).toMatchObject({ finished: true, undecided: [{ requestId: id(7), requestNumber: '1007' }] });
    });
  });
});
