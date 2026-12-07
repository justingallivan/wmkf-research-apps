/** @jest-environment node */
/**
 * lib/services/workbench/triage-meeting-service — J27 triage meeting, slice 2a:
 * bands, driver, moves, and the slice 2b manifest close (ordinary and about-50).
 */
import { sql } from '@vercel/postgres';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { selectTriageMeetingRecords, isTriageMeetingRow } from '../../lib/services/workbench/dashboard-service';
import { loadPhaseAdmission, resolvePhaseAdmission } from '../../lib/services/workbench/phase-admission';
import { getReasonMetadata } from '../../lib/services/workbench/not-scored-reason-service';
import { listLeadRecommendations } from '../../lib/services/workbench/triage-recommendation-service';
import {
  CLOSE_BATCH_SIZE, closeKey, closeTarget, deriveBand, getMeetingState, isLivingRow, moveProposal, resumeClose, startClose, takeOverMeeting,
} from '../../lib/services/workbench/triage-meeting-service';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';
import { OTHER_TRIAGE_REASON } from '../../shared/config/triageReasons';

jest.mock('@vercel/postgres', () => {
  const sql = jest.fn();
  sql.query = jest.fn();
  return { sql, db: { connect: async () => ({ query: sql.query, release() {} }) } };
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

const LEASE_MS = 5 * 60_000;
const lapsed = (item) => item.attempt_at !== null && Date.now() - item.attempt_at > LEASE_MS;
const runItems = (runId) => [...db.items.values()].filter((i) => i.run_id === runId).sort((a, b) => a.position - b.position);
/** An in-memory model of triage_close_runs / triage_close_items for the manifest close's statements. */
function closeModel(q, p) {
  if (q.includes('INSERT INTO triage_close_items')) {
    const [host, cycle, actor, runId, scope, kind, , , ids, pos, nums, bands, statuses, targets, reasons, notes, leads, keys, recs] = p;
    if (db.driver !== actor) return { rows: [{ started: 0 }] };
    for (const [rid, run] of db.runs) {
      if (run.host !== host || run.cycle !== cycle || run.scope !== scope || !run.has_manifest || run.finished) continue;
      if (rid !== p[20]) return { rows: [{ mismatch: true, started: 0 }] };
      if (runItems(rid).some((it) => it.state === 'attempting')) return { rows: [{ blocked: true, started: 0 }] };
      Object.assign(run, { finished: true, superseded_by: runId });
      for (const it of runItems(rid)) {
        if (it.state !== 'pending') continue;
        db.moveLog.push({ requestId: it.request_id, action: 'close-skipped', fromBand: it.band, runId: rid });
        Object.assign(it, { state: 'skipped', message: 'Not processed: a later close replaced this one.', settled_at: Date.now() });
      }
    }
    db.runs.set(runId, { host, cycle, scope, kind, has_manifest: true, finished: false, superseded_by: null, started_at: Date.now() });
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
  if (q.includes("UPDATE triage_close_items SET state = 'attempting'")) {
    if (db.failNextAcquire === p[1]) { db.failNextAcquire = null; return { rows: [] }; }
    const it = db.items.get(`${p[0]}|${p[1]}`);
    if (!it || it.attempts !== p[2] || !(it.state === 'pending' || (it.state === 'attempting' && lapsed(it))) || db.driver !== p[5]) return { rows: [] };
    Object.assign(it, { state: 'attempting', attempts: it.attempts + 1, attempt_at: Date.now() });
    return { rows: [{ attempts: it.attempts }] };
  }
  if (q.includes("SET state = 'pending'")) {
    const it = db.items.get(`${p[0]}|${p[1]}`);
    if (it && it.attempts === p[2] && it.state === 'attempting') Object.assign(it, { state: 'pending', attempt_at: null });
    return { rows: [] };
  }
  if (q.includes('WITH up AS (')) {
    if (db.failAfterWrite === p[1] && p[2] === 'confirmed') { db.failAfterWrite = null; throw new Error('connection reset'); }
    const it = db.items.get(`${p[0]}|${p[1]}`);
    if (it && it.attempts === p[5] && it.state === 'attempting') {
      Object.assign(it, { state: p[2], message: p[3], written_status: p[4], settled_at: Date.now() });
      db.moveLog.push({ requestId: p[1], action: `close-${p[2]}`, fromBand: it.band, runId: p[0] });
    }
    return { rows: [] };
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
  if (q.includes('AS stored')) {
    const run = db.runs.get(p[6]);
    if (run.finished || db.driver !== p[2] || runItems(p[6]).some((it) => ['pending', 'attempting'].includes(it.state))) return { rows: [] };
    run.finished = true;
    return { rows: [{ stored: p[3].length }] };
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
    const model = closeModel(q, p);
    if (model) return model;
    if (q.includes('FROM triage_placements') && q.startsWith('SELECT')) return { rows: db.placements };
    if (q.includes('SELECT driver_systemuser_id, driver_name')) {
      return { rows: db.driver ? [{ driver_systemuser_id: db.driver, driver_name: 'Driver', since: 'now' }] : [] };
    }
    if (q.includes('max(id)')) return { rows: [{ move_id: 7, driver_id: db.driver, recommended_at: null }] };
    if (q.includes('claim AS (')) return { rows: [db.claim(p)] };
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
    expect(queriesLike('claim AS (').map(([, p]) => [p[2], p[9], p[6]])).toEqual([[id(1), 'above', null], [id(2), 'below', REASON]]);
    // The Scored proposal's claim is released, not its placement deleted; Not Scored is deleted.
    expect(queriesLike('DELETE FROM triage_placements').map(([, p]) => p[1])).toEqual([id(2)]);
    expect(queriesLike('SET closing_run = NULL').map(([, p]) => p[1])).toEqual([id(1)]);
    expect(db.moveLog.map((m) => [m.requestId, m.fromBand])).toEqual([[id(1), 'above'], [id(2), 'below']]);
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
    await expect(start({ kind: 'final', confirmed: [] })).rejects.toMatchObject({ httpStatus: 400 });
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
    expect(queriesLike('AS stored')).toHaveLength(0);
    expect(db.runs.get(out.runId).finished).toBe(false);
  });

  test('a lapsed attempt whose write landed is confirmed without a second write; one that did not is written', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    db.failAfterWrite = id(1); // the first delivery writes item 1, then its database settle fails
    const first = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect(first).toMatchObject({ finished: false, uncertain: id(1) });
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
    db.claim = () => { db.driver = OTHER_USER; return { claimed: 0, driving: 0 }; };
    const out = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect(out).toMatchObject({ finished: false, remaining: 2, stopped: expect.stringMatching(/took over/) });
    expect(items(out.runId).map((i) => i.state)).toEqual(['pending', 'pending']);
    expect(updateById).not.toHaveBeenCalled();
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

  test('a 412 whose target cannot be read retains the attempt and claim', async () => {
    setup([request(1)], { [id(1)]: triage() });
    updateById.mockImplementationOnce(() => {
      getById.mockRejectedValueOnce(new Error('read unavailable'));
      throw Object.assign(new Error('version changed'), { status: 412 });
    });
    const run = await start({ confirmed: [below(live[0])] });
    expect(run).toMatchObject({ finished: false, uncertain: id(1), remaining: 1, outcomes: [] });
    expect(items(run.runId)[0].state).toBe('attempting');
    expect(queriesLike('SET closing_run = NULL')).toHaveLength(0);
    expect(queriesLike('DELETE FROM triage_placements')).toHaveLength(0);
  });

  test('a failure is an outcome: the close finishes and reports it', async () => {
    setup([request(1), request(2)], { [id(1)]: triage(), [id(2)]: triage() });
    updateById.mockImplementation(async (rid) => { if (rid === id(1)) throw Object.assign(new Error('x'), { status: 412 }); });
    const out = await start({ confirmed: [below(live[0]), below(live[1])] });
    expect(out).toMatchObject({ finished: true, remaining: 0 });
    expect(out.outcomes.map((o) => o.result)).toEqual(['failed', 'confirmed']);
    // The failed proposal's claim is released so it can be moved and closed again.
    expect(queriesLike('SET closing_run = NULL').map(([, p]) => p[1])).toEqual([id(1)]);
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
    setup([request(1)], { [id(1)]: triage(OTHER_TRIAGE_REASON, 'why') });
    db.failAfterWrite = id(1);
    const first = await start({ confirmed: [below(live[0], OTHER_TRIAGE_REASON, 'why')] });
    expect(first).toMatchObject({ uncertain: id(1) });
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
      expect(queriesLike('unnest($4::uuid[], $5::uuid[]').at(-1)[1][3]).toEqual([]);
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
});
