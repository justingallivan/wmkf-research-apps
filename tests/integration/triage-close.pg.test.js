/** @jest-environment node */
// The triage meeting's manifest close (migrations 114–116, 121, 122) against a real,
// isolated, loopback Postgres: the start, acquire, release, settle and supersede
// statements run as written. Dataverse is faked; Postgres is real.
// Runs only with TEST_REQUEST_LEDGER_TEST_URL set (see project-local-docker-is-colima).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';

let mockPool = null;
jest.mock('@vercel/postgres', () => ({ sql: { query: (text, values) => mockPool.query(text, values) } }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), updateById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleCode: (row) => row?.cycleCode }));
jest.mock('../../lib/services/workbench/dashboard-service', () => ({
  selectTriageMeetingRecords: jest.fn(),
  loadTriageMeetingScope: jest.fn(async () => ({})),
  isTriageMeetingRow: jest.fn((row, scope, cycle) => row.cycleCode === cycle),
  proposalListQueryShape: () => ({ select: 'list-fields', expand: 'cycle' }),
}));
jest.mock('../../lib/services/workbench/phase-admission', () => ({
  loadPhaseAdmission: jest.fn(async () => () => true), resolvePhaseAdmission: jest.fn(async () => true),
}));
jest.mock('../../lib/services/workbench/not-scored-reason-service', () => ({
  getReasonMetadata: jest.fn(async () => ({ options: [{ value: 682090001, available: true }], maxLength: 2000 })),
}));
jest.mock('../../lib/services/workbench/triage-recommendation-service', () => ({
  listLeadRecommendations: jest.fn(),
  targetHost: () => 'org.crm.dynamics.com',
}));

const { getById, updateById } = require('../../lib/dataverse/adapters/grant-request');
const { selectTriageMeetingRecords } = require('../../lib/services/workbench/dashboard-service');
const { listLeadRecommendations } = require('../../lib/services/workbench/triage-recommendation-service');
const { getMeetingState, resumeClose, startClose } = require('../../lib/services/workbench/triage-meeting-service');

const url = process.env.TEST_REQUEST_LEDGER_TEST_URL || '';
if (url && (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || url === process.env.POSTGRES_URL)) {
  throw new Error('Only isolated loopback PostgreSQL permitted');
}
const migration = (name) => fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations', name), 'utf8');
const HOST = 'org.crm.dynamics.com';
const DRIVER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REASON = 682090001;
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const request = (n, extra = {}) => ({
  akoya_requestid: id(n), akoya_requestnum: `100${n}`, cycleCode: 'J27', akoya_requeststatus: 'Phase I Pending',
  wmkf_phaseistatus: null, _wmkf_programdirector_value: PD, _etag: `W/"${n}"`,
  wmkf_istestrequest: null, wmkf_testcreationrunid: null, ...extra,
});
const testRequest = (n) => request(n, { wmkf_istestrequest: true, wmkf_testcreationrunid: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd' });

(url ? describe : describe.skip)('triage manifest close (migrations 121, 122) on real Postgres', () => {
  let admin;
  let schema;
  let live;
  beforeAll(async () => {
    process.env.TEST_REQUEST_ISOLATION = 'on';
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    schema = `triage_close_${crypto.randomUUID().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    mockPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
    for (const name of ['114_triage_recommendations.sql', '115_triage_recommendations_target.sql', '116_triage_meeting.sql',
      '121_triage_close_runs.sql', '122_triage_close_items.sql', '122_triage_close_items.sql']) {
      await mockPool.query(migration(name)); // 122 twice: safe to replay
    }
  });
  afterAll(async () => {
    await mockPool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin?.end();
  });
  beforeEach(async () => {
    jest.clearAllMocks();
    for (const t of ['triage_close_items', 'triage_close_runs', 'triage_moves', 'triage_placements', 'triage_meeting_driver', 'triage_recommendations']) {
      await mockPool.query(`DELETE FROM ${t}`);
    }
    await mockPool.query("INSERT INTO triage_meeting_driver (target_host, cycle_code, driver_systemuser_id, driver_name) VALUES ($1, 'J27', $2, 'Driver')", [HOST, DRIVER]);
  });

  /** Rows in Dataverse (faked) and their lead PD recommendations (real rows, mirrored to the batch read). */
  const setup = async (rows, recs) => {
    live = rows;
    selectTriageMeetingRecords.mockImplementation(async () => live.map((r) => ({ ...r })));
    getById.mockImplementation(async (rid) => ({ ...live.find((r) => r.akoya_requestid === rid) }));
    updateById.mockImplementation(async (rid, patch) => { Object.assign(live.find((r) => r.akoya_requestid === rid), patch); });
    for (const [rid, rec] of Object.entries(recs)) {
      await mockPool.query(
        'INSERT INTO triage_recommendations (target_host, request_id, pd_systemuser_id, recommendation, reason) VALUES ($1, $2, $3, $4, $5)',
        [HOST, rid, PD, rec, rec === 'triage' ? REASON : null],
      );
    }
    listLeadRecommendations.mockImplementation(async () => new Map(Object.entries(recs).map(([rid, rec]) => [rid,
      { recommendation: rec, reason: rec === 'triage' ? REASON : null, notes: '', updatedAt: '2026-12-01T00:00:00Z' }])));
  };
  const confirmedFor = async (kind, scope) => {
    const state = await getMeetingState({ cycleCode: 'J27', actor: DRIVER });
    return state.rows.filter((r) => r.closeScope === scope && !r.scored
      && (r.band === 'below' || (kind === 'about-50' && r.band === 'above'))).map((r) => ({ requestId: r.requestId, key: r.closeKey }));
  };
  const start = async (kind, scope = 'real') => startClose({
    cycleCode: 'J27', kind, scope, confirmed: await confirmedFor(kind, scope), actor: DRIVER, actorName: 'Driver',
  });
  const items = async (runId) => (await mockPool.query(
    'SELECT request_id, state, attempts, target, written_status, message FROM triage_close_items WHERE run_id = $1 ORDER BY position', [runId])).rows;

  test('about-50: the manifest, Scored and Not Scored writes, placements, log rows and the finished run', async () => {
    await setup([request(1), request(2), request(3)], { [id(1)]: 'save', [id(2)]: 'triage', [id(3)]: 'save' });
    await mockPool.query("INSERT INTO triage_placements (target_host, request_id, cycle_code, band) VALUES ($1, $2, 'J27', 'bubble')", [HOST, id(3)]);
    const out = await start('about-50');
    expect(out).toMatchObject({ finished: true, remaining: 0 });
    expect((await items(out.runId)).map((i) => [i.request_id, i.state, i.target, i.written_status, i.attempts])).toEqual([
      [id(1), 'confirmed', 'scored', 100000004, 1], [id(2), 'confirmed', 'not-scored', 100000005, 1],
    ]);
    const placements = (await mockPool.query('SELECT request_id, band, closing_run FROM triage_placements ORDER BY request_id')).rows;
    // Scored keeps an Above placement with the claim cleared; Not Scored's is deleted; the Bubble carries over.
    expect(placements).toEqual([{ request_id: id(1), band: 'above', closing_run: null }, { request_id: id(3), band: 'bubble', closing_run: null }]);
    const moves = (await mockPool.query("SELECT request_id, action, from_band, run_id FROM triage_moves WHERE action LIKE 'close-%' ORDER BY id")).rows;
    expect(moves).toEqual([
      { request_id: id(1), action: 'close-confirmed', from_band: 'above', run_id: out.runId },
      { request_id: id(2), action: 'close-confirmed', from_band: 'below', run_id: out.runId },
    ]);
    const run = (await mockPool.query('SELECT kind, scope, has_manifest, finished_at FROM triage_close_runs WHERE run_id = $1', [out.runId])).rows[0];
    expect(run).toMatchObject({ kind: 'about-50', scope: 'real', has_manifest: true });
    expect(run.finished_at).not.toBeNull();
    // A repeat delivery writes nothing and adds no log rows.
    updateById.mockClear();
    await expect(resumeClose({ cycleCode: 'J27', runId: out.runId, actor: DRIVER, actorName: 'Driver' })).resolves.toMatchObject({ finished: true });
    expect(updateById).not.toHaveBeenCalled();
    expect((await mockPool.query("SELECT count(*)::int AS n FROM triage_moves WHERE action LIKE 'close-%'")).rows[0].n).toBe(2);
  });

  test('acquire: a live attempt stops the batch; a lapsed one is recovered without a second write', async () => {
    await setup([request(1), request(2)], { [id(1)]: 'triage', [id(2)]: 'triage' });
    // Another delivery holds item 1: start the run with the driver absent, then mark it attempting.
    updateById.mockImplementationOnce(async () => { throw Object.assign(new Error('x'), { status: 500 }); });
    const confirmed = await confirmedFor('ordinary', 'real');
    const first = await startClose({ cycleCode: 'J27', kind: 'ordinary', scope: 'real', confirmed, actor: DRIVER, actorName: 'Driver' });
    expect((await items(first.runId)).map((i) => i.state)).toEqual(['failed', 'confirmed']);
    await setup([request(3), request(4)], { [id(3)]: 'triage', [id(4)]: 'triage' });
    const second = await startClose({ cycleCode: 'J27', kind: 'ordinary', scope: 'real', confirmed: await confirmedFor('ordinary', 'real'), actor: DRIVER, actorName: 'Driver' });
    expect(second.finished).toBe(true);
    // Simulate a delivery that wrote item 3 and died before settling it.
    await mockPool.query("UPDATE triage_close_items SET state = 'attempting', attempts = 1, attempt_at = NOW(), settled_at = NULL, message = NULL WHERE run_id = $1 AND request_id = $2", [second.runId, id(3)]);
    await mockPool.query('UPDATE triage_close_runs SET finished_at = NULL WHERE run_id = $1', [second.runId]);
    updateById.mockClear();
    await expect(resumeClose({ cycleCode: 'J27', runId: second.runId, actor: DRIVER, actorName: 'Driver' }))
      .resolves.toMatchObject({ finished: false, stopped: expect.stringMatching(/still closing/) });
    await mockPool.query("UPDATE triage_close_items SET attempt_at = NOW() - INTERVAL '6 minutes' WHERE run_id = $1 AND request_id = $2", [second.runId, id(3)]);
    const out = await resumeClose({ cycleCode: 'J27', runId: second.runId, actor: DRIVER, actorName: 'Driver' });
    expect(out).toMatchObject({ finished: true });
    expect((await items(second.runId))[0]).toMatchObject({ state: 'confirmed', attempts: 2, message: expect.stringMatching(/earlier attempt/) });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a take-over hands the item back; supersede and Resume stay within their scope', async () => {
    await setup([request(1), testRequest(2)], { [id(1)]: 'triage', [id(2)]: 'triage' });
    // The driver changes during the first write's checks: the item goes back to pending, unwritten.
    getById.mockImplementationOnce(async (rid) => {
      await mockPool.query('UPDATE triage_meeting_driver SET driver_systemuser_id = $1', ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']);
      return { ...live.find((r) => r.akoya_requestid === rid) };
    });
    const real = await start('ordinary');
    expect(real).toMatchObject({ finished: false, stopped: expect.stringMatching(/took over/) });
    expect((await items(real.runId)).map((i) => [i.state, i.attempts])).toEqual([['pending', 1]]);
    expect(updateById).not.toHaveBeenCalled();
    await mockPool.query('UPDATE triage_meeting_driver SET driver_systemuser_id = $1', [DRIVER]);
    // A rehearsal does not replace the unfinished real close.
    const rehearsal = await start('ordinary', 'rehearsal');
    expect(rehearsal.finished).toBe(true);
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).openRuns.map((r) => [r.runId, r.scope])).toEqual([[real.runId, 'real']]);
    // A new real close does: its pending item is recorded as not processed.
    const again = await start('ordinary');
    expect(again.finished).toBe(true);
    expect((await items(real.runId)).map((i) => [i.state, i.message])).toEqual([['skipped', 'Not processed: a later close replaced this one.']]);
    await expect(resumeClose({ cycleCode: 'J27', runId: real.runId, actor: DRIVER, actorName: 'Driver' }))
      .rejects.toMatchObject({ httpStatus: 409 });
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).openRuns).toEqual([]);
  });

  test('the item CHECKs refuse a target with the wrong band or reason, and a settled state without its time', async () => {
    await mockPool.query(`INSERT INTO triage_close_runs (run_id, target_host, cycle_code, scope, confirmed_hash, confirmed_count, started_by, has_manifest)
      VALUES ($1, $2, 'J27', 'real', $3, 0, $4, TRUE)`, [id(90), HOST, 'a'.repeat(64), DRIVER]);
    const insert = (band, target, reason, state = 'pending', settled = null) => mockPool.query(
      `INSERT INTO triage_close_items (run_id, request_id, position, band, target, reason, close_key, state, settled_at)
       VALUES ($1, $2, 0, $3, $4, $5, 'abababababababab', $6, $7)`, [id(90), crypto.randomUUID(), band, target, reason, state, settled]);
    await expect(insert('above', 'not-scored', REASON)).rejects.toThrow(/check/);
    await expect(insert('below', 'not-scored', null)).rejects.toThrow(/check/);
    await expect(insert('above', 'scored', REASON)).rejects.toThrow(/check/);
    await expect(insert('below', 'not-scored', REASON, 'confirmed')).rejects.toThrow(/check/);
    await expect(insert('below', 'not-scored', REASON, 'confirmed', new Date())).resolves.toBeDefined();
  });
});
