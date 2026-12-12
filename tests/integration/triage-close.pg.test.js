/** @jest-environment node */
// The triage meeting's manifest close (migrations 114–116, 121, 122) against a real,
// isolated, loopback Postgres: the start, acquire, release, settle and supersede
// statements run as written. Dataverse is faked; Postgres is real.
// Runs only with TEST_REQUEST_LEDGER_TEST_URL set (see project-local-docker-is-colima).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { AsyncLocalStorage } from 'node:async_hooks';

let mockPool = null;
// A different concurrent request may legitimately be in its own transaction.
const mockDelivery = new AsyncLocalStorage();
const delivery = (fn) => mockDelivery.run({ checkedOut: 0 }, fn);
let mockBeforeQuery;
let mockAfterQuery;
const mockHttp = (handler) => (...args) => {
  expect(mockDelivery.getStore()?.checkedOut ?? 0).toBe(0);
  return handler(...args);
};
jest.mock('@vercel/postgres', () => ({
  db: {
    connect: async () => {
      const owner = mockDelivery.getStore();
      expect(owner).toBeDefined();
      const client = await mockPool.connect();
      owner.checkedOut += 1;
      return {
        query: async (text, values) => {
          await mockBeforeQuery?.(text, client);
          const result = await client.query(text, values);
          await mockAfterQuery?.(text, client);
          return result;
        },
        release: (discard) => {
          owner.checkedOut -= 1;
          client.release(discard);
        },
      };
    },
  },
  // Callable as a tagged template too (j27-integrity-jobs), and with .query (the close).
  sql: Object.assign(
    (strings, ...values) => mockPool.query(strings.reduce((text, part, i) => text + (i ? '$' + i : '') + part, ''), values),
    { query: (text, values) => mockPool.query(text, values) },
  ),
}));
jest.mock('../../lib/services/workbench/j27-integrity-simulation', () => ({ getJ27IntegritySimulationSql: () => null }));
jest.mock('../../lib/utils/j27-integrity-readiness', () => ({
  ...jest.requireActual('../../lib/utils/j27-integrity-readiness'),
  j27IntegrityTarget: () => 'org.crm.dynamics.com',
  j27IntegritySimulationRequestIds: () => [],
}));
// Real reservation, confirmation and release (migration 096); the eligibility
// rule and the workflow start are faked.
jest.mock('../../lib/services/workbench/j27-integrity-jobs', () => ({
  ...jest.requireActual('../../lib/services/workbench/j27-integrity-jobs'),
  isJ27IntegrityScreenable: jest.fn(async () => true),
}));
const mockStartWorkflow = jest.fn(async () => true);
jest.mock('../../lib/services/workbench/j27-integrity-dispatch', () => ({ startJ27IntegrityWorkflow: (...args) => mockStartWorkflow(...args) }));
const mockGet = jest.fn();
const mockPatch = jest.fn();
const mockSelect = jest.fn();
const mockAdmission = jest.fn();
const mockMeetingScope = jest.fn(async () => ({}));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  getById: mockHttp(mockGet), updateById: mockHttp(mockPatch),
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleExpand: () => 'cycle', linkedCycleCode: (row) => row?.cycleCode }));
jest.mock('../../lib/services/workbench/dashboard-service', () => ({
  selectTriageMeetingRecords: mockHttp(mockSelect),
  loadTriageMeetingScope: mockHttp(mockMeetingScope),
  isTriageMeetingRow: jest.fn((row, scope, cycle) => row.cycleCode === cycle),
  proposalListQueryShape: () => ({ select: 'list-fields', expand: 'cycle' }),
}));
jest.mock('../../lib/services/workbench/phase-admission', () => ({
  loadPhaseAdmission: mockHttp(async () => () => true), resolvePhaseAdmission: mockHttp(mockAdmission),
}));
jest.mock('../../lib/services/workbench/not-scored-reason-service', () => ({
  getReasonMetadata: mockHttp(async () => ({ options: [{ value: 682090001, available: true }], maxLength: 2000 })),
  liveTriageReasonValues: async () => new Set(),
}));
jest.mock('../../lib/services/workbench/triage-recommendation-service', () => ({
  listLeadRecommendations: jest.fn(),
  targetHost: () => 'org.crm.dynamics.com',
}));

const getById = mockGet, updateById = mockPatch, selectTriageMeetingRecords = mockSelect, resolvePhaseAdmission = mockAdmission;
const recommendationService = jest.requireActual('../../lib/services/workbench/triage-recommendation-service');
const saveTriageRecommendation = (args) => delivery(() => recommendationService.saveTriageRecommendation({
  ...args, beforeWrite: mockHttp(args.beforeWrite),
}));
const { listLeadRecommendations } = require('../../lib/services/workbench/triage-recommendation-service');
const meeting = require('../../lib/services/workbench/triage-meeting-service');

const startClose = (args) => delivery(() => meeting.startClose(args));
const resumeClose = (args) => delivery(() => meeting.resumeClose(args));
const takeOverMeeting = (args) => delivery(() => meeting.takeOverMeeting(args));
const moveProposal = (args) => delivery(() => meeting.moveProposal(args));
const { getMeetingState } = meeting;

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
    process.env.DYNAMICS_URL = 'https://' + HOST;
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    schema = `triage_close_${crypto.randomUUID().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    mockPool = new pg.Pool({ connectionString: url, application_name: schema, options: `-c search_path=${schema}` });
    // The integrity jobs table (096) and the two tables it references, minimally.
    await mockPool.query('CREATE TABLE user_profiles (id integer PRIMARY KEY); INSERT INTO user_profiles VALUES (42)');
    await mockPool.query('CREATE TABLE integrity_screenings (id integer PRIMARY KEY)');
    await mockPool.query(migration('096_j27_integrity_jobs.sql'));
    for (const name of ['114_triage_recommendations.sql', '115_triage_recommendations_target.sql', '116_triage_meeting.sql',
      '121_triage_close_runs.sql', '122_triage_close_items.sql', '122_triage_close_items.sql',
      '123_triage_final_close.sql', '123_triage_final_close.sql',
      '125_workbench_field_saves.sql', '125_workbench_field_saves.sql']) {
      await mockPool.query(migration(name)); // 122, 123 and 125 twice: safe to replay
    }
  });
  afterAll(async () => {
    await mockPool?.end();
    await admin?.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await admin?.end();
  });
  beforeEach(async () => {
    jest.clearAllMocks();
    mockBeforeQuery = mockAfterQuery = undefined;
    resolvePhaseAdmission.mockReset().mockResolvedValue(true);
    for (const t of ['triage_close_items', 'triage_close_runs', 'triage_moves', 'triage_placements', 'triage_meeting_driver', 'triage_recommendations', 'j27_integrity_jobs']) {
      await mockPool.query(`DELETE FROM ${t}`);
    }
    await mockPool.query("INSERT INTO triage_meeting_driver (target_host, cycle_code, driver_systemuser_id, driver_name) VALUES ($1, 'J27', $2, 'Driver')", [HOST, DRIVER]);
  });

  test('a delayed field save cannot replace a newer date, actor or hash', async () => {
    const { recordFieldSave, readSavedAt } = require('../../lib/services/workbench/field-save-ledger');
    const request = crypto.randomUUID();
    const value = { notesHash: 'a'.repeat(64) };
    expect(await recordFieldSave(request, 'pd-notes', value, PD)).toBeTruthy();
    const { rows } = await mockPool.query(
      "UPDATE workbench_field_saves SET saved_at = NOW() + INTERVAL '1 day' WHERE request_id = $1 RETURNING saved_at", [request]);
    expect(await recordFieldSave(request, 'pd-notes', { notesHash: 'b'.repeat(64) }, DRIVER)).toBeNull();
    expect(await readSavedAt(request, 'pd-notes', value)).toBe(rows[0].saved_at.toISOString());
    const result = await mockPool.query('SELECT saved_by FROM workbench_field_saves WHERE request_id = $1', [request]);
    expect(result.rows).toEqual([{ saved_by: PD }]);
  });

  function conditionalPatch(rid, patch, { ifMatch }) {
    const row = live.find((r) => r.akoya_requestid === rid);
    if (row._etag !== ifMatch) throw Object.assign(new Error('ETag changed'), { status: 412 });
    Object.assign(row, patch, { _etag: `W/"${crypto.randomUUID()}"` });
  }

  /** Rows in Dataverse (faked) and their lead PD recommendations (real rows, mirrored to the batch read). */
  const setup = async (rows, recs) => {
    live = rows;
    selectTriageMeetingRecords.mockImplementation(async () => live.map((r) => ({ ...r })));
    getById.mockImplementation(async (rid) => ({ ...live.find((r) => r.akoya_requestid === rid) }));
    updateById.mockImplementation(conditionalPatch);
    for (const [rid, rec] of Object.entries(recs)) {
      await mockPool.query(
        'INSERT INTO triage_recommendations (target_host, request_id, pd_systemuser_id, recommendation, reason) VALUES ($1, $2, $3, $4, $5)',
        [HOST, rid, PD, rec, rec === 'triage' ? REASON : null],
      );
    }
    listLeadRecommendations.mockImplementation((pairs) =>
      jest.requireActual('../../lib/services/workbench/triage-recommendation-service').listLeadRecommendations(pairs));
  };
  const confirmedFor = async (kind, scope) => {
    const state = await getMeetingState({ cycleCode: 'J27', actor: DRIVER });
    return state.rows.filter((r) => r.closeScope === scope && !r.scored
      && (r.band === 'below' || (kind === 'about-50' && r.band === 'above'))).map((r) => ({ requestId: r.requestId, key: r.closeKey }));
  };
  const start = async (kind, scope = 'real', replacesRunId = null) => startClose({
    cycleCode: 'J27', kind, scope, replacesRunId, confirmed: await confirmedFor(kind, scope), actor: DRIVER, actorName: 'Driver',
  });
  const items = async (runId) => (await mockPool.query(
    'SELECT request_id, state, attempts, target, written_status, message FROM triage_close_items WHERE run_id = $1 ORDER BY position', [runId])).rows;

  test('final: Recommended Invite reserves and confirms a real screen job, Do Not Invite keeps Below, the run is final', async () => {
    const scored = (n) => request(n, { wmkf_phaseistatus: 100000004 });
    await setup([scored(1), scored(2), request(3)], { [id(1)]: 'save', [id(2)]: 'triage', [id(3)]: 'triage' });
    await mockPool.query("INSERT INTO triage_placements (target_host, request_id, cycle_code, band, reason) VALUES ($1, $2, 'J27', 'below', $3)", [HOST, id(2), REASON]);
    const state = await getMeetingState({ cycleCode: 'J27', actor: DRIVER });
    expect(state.screeningOn).toBe(true);
    const confirmed = state.rows.filter((r) => r.closeScope === 'real').map((r) => ({ requestId: r.requestId, key: r.closeKey }));
    const out = await startClose({ cycleCode: 'J27', kind: 'final', scope: 'real', replacesRunId: null, confirmed, actor: DRIVER, actorName: 'Driver', profileId: 42 });
    expect(out).toMatchObject({ kind: 'final', finished: true, undecided: [] });
    expect((await mockPool.query(
      'SELECT request_id, state, target, written_status, screen_outcome, screen_version FROM triage_close_items WHERE run_id = $1 ORDER BY position', [out.runId])).rows).toEqual([
      { request_id: id(1), state: 'confirmed', target: 'chairs-yes', written_status: 707510005, screen_outcome: 'scheduled', screen_version: 'W/"1"' },
      { request_id: id(2), state: 'confirmed', target: 'chairs-no', written_status: 707510006, screen_outcome: null, screen_version: null },
      { request_id: id(3), state: 'confirmed', target: 'not-scored', written_status: 100000005, screen_outcome: null, screen_version: null },
    ]);
    expect(mockStartWorkflow).toHaveBeenCalledWith({ target: HOST, requestId: id(1), version: 'W/"1"' });
    const job = (await mockPool.query('SELECT state, expected_version, actor_profile_id, confirmed_at FROM j27_integrity_jobs')).rows;
    expect(job).toEqual([{ state: 'queued', expected_version: 'W/"1"', actor_profile_id: 42, confirmed_at: expect.any(Date) }]);
    const placements = (await mockPool.query('SELECT request_id, band FROM triage_placements ORDER BY request_id')).rows;
    expect(placements).toEqual([{ request_id: id(1), band: 'above' }, { request_id: id(2), band: 'below' }]);
    expect((await mockPool.query('SELECT kind FROM triage_close_runs WHERE run_id = $1', [out.runId])).rows[0].kind).toBe('final');
    // The widened CHECK still ties each target to its band and reason.
    await expect(mockPool.query(
      "INSERT INTO triage_close_items (run_id, request_id, position, band, target, close_key) VALUES ($1, $2, 9, 'below', 'chairs-yes', '0123456789abcdef')",
      [out.runId, id(9)])).rejects.toThrow(/triage_close_items_check/);
    await expect(mockPool.query(
      "UPDATE triage_close_items SET screen_outcome = 'scheduled' WHERE run_id = $1 AND request_id = $2", [out.runId, id(2)]))
      .rejects.toThrow(/screen_outcome_check/);
  });

  test('final: a take-over while the screen starts releases the reservation and writes nothing', async () => {
    await setup([request(1, { wmkf_phaseistatus: 100000004 })], { [id(1)]: 'save' });
    const state = await getMeetingState({ cycleCode: 'J27', actor: DRIVER });
    mockStartWorkflow.mockImplementationOnce(async () => {
      await mockPool.query("UPDATE triage_meeting_driver SET driver_systemuser_id = $1", [PD]);
      return true;
    });
    const out = await startClose({ cycleCode: 'J27', kind: 'final', scope: 'real', replacesRunId: null,
      confirmed: state.rows.map((r) => ({ requestId: r.requestId, key: r.closeKey })), actor: DRIVER, actorName: 'Driver', profileId: 42 });
    expect(out.stopped).toMatch(/took over/);
    expect(updateById).not.toHaveBeenCalled();
    expect((await mockPool.query('SELECT count(*)::int AS n FROM j27_integrity_jobs')).rows[0].n).toBe(0);
  });

  test('about-50: the manifest, Scored and Not Scored writes, placements, log rows and the finished run', async () => {
    await setup([request(1), request(2), request(3)], { [id(1)]: 'save', [id(2)]: 'triage', [id(3)]: 'save' });
    await mockPool.query("INSERT INTO triage_placements (target_host, request_id, cycle_code, band) VALUES ($1, $2, 'J27', 'bubble')", [HOST, id(3)]);
    const out = await start('about-50');
    expect(out).toMatchObject({ finished: true, remaining: 0 });
    expect((await items(out.runId)).map((i) => [i.request_id, i.state, i.target, i.written_status, i.attempts])).toEqual([
      [id(1), 'confirmed', 'scored', 100000004, 1], [id(2), 'confirmed', 'not-scored', 100000005, 1],
    ]);
    const placements = (await mockPool.query('SELECT request_id, band, closing_run FROM triage_placements ORDER BY request_id')).rows;
    // The Scored item stays Above, Not Scored leaves, and the Bubble carries over.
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

  // Slice 2b item 5: the Initial Assessment's status line dates the status from the close that wrote it.
  test('the Initial Assessment dates a status only from the close on this host that wrote it', async () => {
    await setup([request(1), request(2)], { [id(1)]: 'save', [id(2)]: 'triage' });
    const out = await start('about-50');
    const [scoredItem] = (await mockPool.query(
      "SELECT settled_at FROM triage_close_items WHERE run_id = $1 AND target = 'scored' AND state = 'confirmed'", [out.runId])).rows;
    const { getAssessment } = jest.requireActual('../../lib/services/workbench/assessment-service');
    const read = async (status) => {
      getById.mockImplementationOnce(async () => ({ ...request(1), wmkf_phaseistatus: status }));
      return getAssessment(id(1));
    };
    expect(await read(100000004)).toMatchObject({ status: 'scored', closedAt: new Date(scoredItem.settled_at).toISOString() });
    // Changed since (by hand) to a status no close wrote: no date.
    expect(await read(707510005)).toMatchObject({ status: 'chairs-yes', closedAt: null });
    // Another Dataverse host sharing this Postgres sees no close.
    process.env.DYNAMICS_URL = 'https://other.crm.dynamics.com';
    try {
      expect(await read(100000004)).toMatchObject({ closedAt: null });
    } finally {
      process.env.DYNAMICS_URL = 'https://' + HOST;
    }
    // A later close writes Recommended Invite; Scored restored by hand is not dated to the about-50 close.
    const later = (await mockPool.query(
      `INSERT INTO triage_close_runs (run_id, target_host, cycle_code, scope, confirmed_hash, confirmed_count, started_by, kind, has_manifest, finished_at)
       SELECT $2, target_host, cycle_code, scope, confirmed_hash, confirmed_count, started_by, 'final', true, statement_timestamp()
         FROM triage_close_runs WHERE run_id = $1 RETURNING run_id`, [out.runId, crypto.randomUUID()])).rows[0].run_id;
    await mockPool.query(
      `INSERT INTO triage_close_items (run_id, request_id, position, request_number, band, expected_status, target, close_key, state, attempts, written_status, settled_at)
       SELECT $2, request_id, position, request_number, band, 100000004, 'chairs-yes', close_key, 'confirmed', 1, 707510005, settled_at + INTERVAL '1 day'
         FROM triage_close_items WHERE run_id = $1 AND target = 'scored'`, [out.runId, later]);
    expect(await read(100000004)).toMatchObject({ status: 'scored', closedAt: null });
    expect(await read(707510005)).toMatchObject({ status: 'chairs-yes', closedAt: expect.any(String) });
  });

  const resume = (runId) => resumeClose({ cycleCode: 'J27', runId, actor: DRIVER, actorName: 'Driver' });
  const lapse = (runId) => mockPool.query("UPDATE triage_close_items SET attempt_at = statement_timestamp() - INTERVAL '6 minutes' WHERE run_id = $1 AND state = 'attempting'", [runId]);
  const openRun = async () => (await mockPool.query('SELECT run_id FROM triage_close_runs WHERE has_manifest AND finished_at IS NULL')).rows[0].run_id;
  const save = (recommendation) => saveTriageRecommendation({ requestId: id(1), actor: PD, recommendation,
    reason: recommendation === 'triage' ? REASON : undefined, beforeWrite: async () => {} });
  const takeOver = () => takeOverMeeting({ cycleCode: 'J27', actor: PD, actorName: 'New driver' });
  const move = () => moveProposal({ cycleCode: 'J27', requestId: id(1), from: 'below', to: 'bubble', actor: DRIVER, actorName: 'Driver' });

  async function waitForBlock(blockerPid, waiterPid) {
    const deadline = Date.now() + 3000;
    do {
      if ((await admin.query('SELECT $1 = ANY(pg_blocking_pids($2)) AS blocked', [blockerPid, waiterPid])).rows[0].blocked) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    } while (Date.now() < deadline);
    throw new Error('Expected a Postgres lock wait');
  }

  function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
  }

  test('simultaneous starts with the same snapshot produce one open run and a retryable 409', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const inserted = deferred(), commit = deferred(), waiter = deferred();
    let winnerPid;
    mockAfterQuery = async (text, client) => {
      if (!text.includes('INSERT INTO triage_close_runs') || winnerPid) return;
      winnerPid = client.processID;
      inserted.resolve();
      await commit.promise;
    };
    mockBeforeQuery = (text, client) => {
      if (winnerPid && text.includes('INSERT INTO triage_close_runs')) waiter.resolve(client.processID);
    };
    const first = start('ordinary');
    await inserted.promise;
    const second = expect(start('ordinary')).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Another close started/) });
    try { await waitForBlock(winnerPid, await waiter.promise); }
    finally { commit.resolve(); await Promise.all([first, second]); }
    expect((await first).finished).toBe(true);
    expect((await mockPool.query('SELECT run_id FROM triage_close_runs')).rowCount).toBe(1);
  });

  test('an uncertain PATCH retains ownership, blocks replacement and recommendation saves, then recovers once', async () => {
    await setup([request(1), request(2)], { [id(1)]: 'triage', [id(2)]: 'triage' });
    const dispatched = deferred();
    const release = deferred();
    updateById.mockImplementationOnce(async (rid, patch) => {
      dispatched.resolve();
      await release.promise;
      Object.assign(live[0], patch);
      throw Object.assign(new Error('response lost'), { status: 503 });
    });
    const confirmed = await confirmedFor('ordinary', 'real');
    const running = start('ordinary');
    await dispatched.promise;
    try {
      await expect(start('ordinary', 'real', await openRun())).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Resume/) });
      await expect(saveTriageRecommendation({ beforeWrite: async () => {}, requestId: id(1), actor: PD, recommendation: 'save' }))
        .rejects.toMatchObject({ httpStatus: 409 });
    } finally { release.resolve(); }
    const first = await running;
    expect(first).toMatchObject({ finished: false, uncertain: id(1), remaining: 2 });
    await expect(startClose({ cycleCode: 'J27', kind: 'ordinary', scope: 'real', replacesRunId: null, confirmed, actor: DRIVER, actorName: 'Driver' }))
      .rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Resume/) });
    expect((await items(first.runId))[0].attempts).toBe(1);
    expect((await items(first.runId)).map(i => i.state)).toEqual(['attempting', 'pending']);
    await expect(resume(first.runId)).resolves.toMatchObject({ stopped: expect.stringMatching(/still closing/) });
    await lapse(first.runId);
    await expect(start('ordinary', 'real', first.runId)).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Resume/) });
    await expect(resume(first.runId)).resolves.toMatchObject({ finished: true });
    expect((await items(first.runId))[0]).toMatchObject({ state: 'confirmed', attempts: 2 });
    expect((await mockPool.query('SELECT request_id FROM triage_placements')).rows).toEqual([]);
    expect(updateById.mock.calls.map(([rid]) => rid)).toEqual([id(1), id(2)]);
  });

  test.each(['ordinary', 'about-50'])('an old %s PATCH completion cannot clean up the newer attempt', async (kind) => {
    const band = kind === 'ordinary' ? 'below' : 'above';
    await setup([request(1), request(2)], { [id(1)]: kind === 'ordinary' ? 'triage' : 'save', [id(2)]: 'triage' });
    // A stale ordinary completion would delete this placement; a stale Scored
    // completion would insert one. Observe both before allowing the retry to finish.
    if (band === 'below') await mockPool.query(
      "INSERT INTO triage_placements (target_host,request_id,cycle_code,band,reason) VALUES ($1,$2,'J27','below',$3)", [HOST, id(1), REASON]);
    const entering = deferred(), leaving = deferred(), retrying = deferred(), finish = deferred();
    updateById.mockImplementationOnce(async (...args) => { entering.resolve(); await leaving.promise; conditionalPatch(...args); });
    updateById.mockImplementationOnce(async (...args) => { retrying.resolve(); await finish.promise; conditionalPatch(...args); });
    const original = start(kind);
    await entering.promise;
    const runId = await openRun();
    await lapse(runId);
    const retry = resume(runId);
    await retrying.promise;
    leaving.resolve();
    try {
      expect(await original).toMatchObject({ finished: false, stopped: expect.stringMatching(/still closing/) });
      expect((await items(runId)).map(i => [i.state, i.attempts])).toEqual([['attempting', 2], ['pending', 0]]);
      expect((await mockPool.query('SELECT band FROM triage_placements')).rows).toEqual(band === 'below' ? [{ band }] : []);
      expect((await mockPool.query('SELECT id FROM triage_moves')).rowCount).toBe(0);
      expect(updateById.mock.calls.map(([rid]) => rid)).toEqual([id(1), id(1)]);
    } finally { finish.resolve(); await retry; }
    expect(await retry).toMatchObject({ finished: true, outcomes: [
      { result: 'confirmed', message: expect.stringMatching(/earlier attempt/) }, { result: 'confirmed' },
    ] });
    expect((await mockPool.query('SELECT request_id,action FROM triage_moves WHERE run_id = $1 ORDER BY id', [runId])).rows)
      .toEqual([1, 2].map(n => ({ request_id: id(n), action: 'close-confirmed' })));
    expect((await mockPool.query('SELECT band, closing_run FROM triage_placements')).rows)
      .toEqual(kind === 'ordinary' ? [] : [{ band: 'above', closing_run: null }]);
  });

  test('a second start must name the committed manifest before either driver acquires an item', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    // Seed a committed, untouched manifest by stopping at the first foreign claim.
    await mockPool.query(`INSERT INTO triage_placements (target_host,cycle_code,request_id,band,reason,closing_run,closing_at)
      VALUES ($1,'J27',$2,'below',$3,$4,statement_timestamp())`, [HOST,id(1),REASON,id(90)]);
    const first = await start('ordinary');
    const { runId } = first;
    expect((await items(runId))[0]).toMatchObject({ state: 'pending', attempts: 0 });
    for (const replaces of [null, id(90)]) {
      await expect(start('ordinary','real',replaces)).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Another close started/) });
    }
    await mockPool.query("UPDATE triage_placements SET closing_at=statement_timestamp()-interval '6 minutes'");
    const replacement = await start('ordinary','real',runId);
    expect(replacement.runId).not.toBe(runId);
    expect((await items(runId))[0].state).toBe('skipped');
    expect((await mockPool.query('SELECT action FROM triage_moves WHERE run_id=$1', [runId])).rows).toEqual([{ action: 'close-skipped' }]);
  });

  test('a stalled PATCH returns a retryable take-over conflict and keeps the current driver', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const entered = deferred(), release = deferred();
    updateById.mockImplementationOnce(async (...args) => { entered.resolve(); await release.promise; conditionalPatch(...args); });
    const run = start('ordinary');
    await entered.promise;
    try {
      await expect(takeOver()).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/in progress/) });
      expect((await mockPool.query('SELECT driver_systemuser_id FROM triage_meeting_driver')).rows[0].driver_systemuser_id).toBe(DRIVER);
    } finally { release.resolve(); await run; }
    expect(await takeOver()).toMatchObject({ id: PD });
  });

  test('take-over winning the driver row prevents the blocked acquisition from dispatching', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    updateById.mockRejectedValueOnce({ status: 429 });
    const first = await start('ordinary');
    updateById.mockClear();
    const driverLocked = deferred(), release = deferred(), waiter = deferred();
    mockAfterQuery = async (text, client) => {
      if (/INSERT INTO triage_meeting_driver/i.test(text)) { driverLocked.resolve(client.processID); await release.promise; }
    };
    mockBeforeQuery = (text, client) => {
      if (/triage_meeting_driver/i.test(text) && /FOR SHARE/i.test(text)) waiter.resolve(client.processID);
    };
    const takeover = takeOver();
    const blockerPid = await driverLocked.promise;
    const retry = resume(first.runId);
    try { await waitForBlock(blockerPid, await waiter.promise); }
    finally { release.resolve(); await Promise.all([takeover, retry]); }
    expect(await retry).toMatchObject({ finished: false, stopped: expect.stringMatching(/took over/) });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a recommendation save with a stale second read detects the settled Not Scored item', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const entered = deferred(), proceed = deferred();
    getById.mockResolvedValueOnce({ ...live[0] }).mockImplementationOnce(async () => {
      const stale = { ...live[0] };
      entered.resolve();
      await proceed.promise;
      return stale;
    });
    const saving = expect(save('save')).rejects.toMatchObject({ httpStatus: 409 });
    await entered.promise;
    try { expect(await start('ordinary')).toMatchObject({ outcomes: [{ result: 'confirmed' }] }); }
    finally { proceed.resolve(); await saving; }
    expect((await mockPool.query('SELECT recommendation, reason FROM triage_recommendations')).rows)
      .toEqual([{ recommendation: 'triage', reason: REASON }]);
  });

  test.each(['ordinary', 'about-50'])('a save immediately after %s pins Above but flags the newer recommendation', async kind => {
    await setup([request(1)], { [id(1)]: 'save' });
    expect((await start(kind)).finished).toBe(true);
    await save('triage');
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).rows[0])
      .toMatchObject({ band: 'above', recommendationChanged: true, recommendedReason: REASON });
  });

  test('a recommendation saved against the same or a later placement clock is visibly newer after a move', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    expect(await move()).toMatchObject({ moved: true });
    // Simulate a placement clock ahead of this transaction so the millisecond
    // ordering is decided by the upsert, independent of test-machine timing.
    await mockPool.query("UPDATE triage_placements SET placed_at=statement_timestamp()+interval '1 minute'");
    await save('save');
    expect((await mockPool.query(`SELECT r.updated_at = p.placed_at + interval '1 millisecond' AS bumped
      FROM triage_recommendations r JOIN triage_placements p USING(target_host,request_id)`)).rows)
      .toEqual([{ bumped: true }]);
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).rows[0])
      .toMatchObject({ band: 'bubble', recommendationChanged: true });
  });

  test('a live claim from another run leaves the proposal pending for Resume', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    await mockPool.query(`INSERT INTO triage_placements (target_host, cycle_code, request_id, band, reason, closing_run, closing_at)
      VALUES ($1, 'J27', $2, 'below', $3, $4, NOW())`, [HOST, id(1), REASON, id(90)]);
    const first = await start('ordinary');
    expect(first).toMatchObject({ finished: false, remaining: 1, stopped: expect.stringMatching(/still closing/) });
    expect((await items(first.runId))[0].state).toBe('pending');
    expect(updateById).not.toHaveBeenCalled();
    await mockPool.query("UPDATE triage_placements SET closing_at = NOW() - INTERVAL '6 minutes'");
    expect((await resume(first.runId)).finished).toBe(true);
    expect(updateById).toHaveBeenCalledTimes(1);
  });

  test('a recommendation changed before acquisition skips a pinned Above item', async () => {
    await setup([request(1)], { [id(1)]: 'save' });
    await mockPool.query("INSERT INTO triage_placements (target_host, request_id, cycle_code, band) VALUES ($1,$2,'J27','above')", [HOST,id(1)]);
    mockMeetingScope.mockImplementationOnce(async () => {
      expect((await items(await openRun()))[0]).toMatchObject({ state: 'pending', attempts: 0 });
      await save('triage');
      return {};
    });
    expect((await start('about-50')).outcomes).toEqual([expect.objectContaining({ result: 'skipped' })]);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a save during final admission is refused before the PATCH', async () => {
    await setup([request(1)], { [id(1)]: 'save' });
    resolvePhaseAdmission.mockImplementationOnce(async () => {
      await expect(save('triage')).rejects.toMatchObject({ httpStatus: 409 });
      return true;
    });
    expect(await start('about-50')).toMatchObject({ outcomes: [{ result: 'confirmed' }] });
  });

  test('a superseded finalizer cannot store survivor bands or report success', async () => {
    await setup([request(1)], {});
    const confirmed = await confirmedFor('ordinary', 'real');
    const loading = deferred(), proceed = deferred();
    selectTriageMeetingRecords.mockResolvedValueOnce(live).mockImplementationOnce(async () => {
      loading.resolve();
      await proceed.promise;
      return [request(1)];
    });
    const original = startClose({ cycleCode: 'J27', kind: 'ordinary', scope: 'real', replacesRunId: null, confirmed, actor: DRIVER, actorName: 'Driver' });
    await loading.promise;
    live = [];
    const open = (await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).openRuns[0];
    try { expect((await start('ordinary', 'real', open.runId)).finished).toBe(true); }
    finally { proceed.resolve(); }
    await expect(original).resolves.toMatchObject({ finished: false, stopped: expect.stringMatching(/replaced/) });
    expect((await mockPool.query('SELECT request_id FROM triage_placements')).rows).toEqual([]);
  });

  test('a take-over hands the item back; supersede and Resume stay within their scope', async () => {
    await setup([request(1), testRequest(2)], { [id(1)]: 'triage', [id(2)]: 'triage' });
    // The driver changes during the first write's checks: the item goes back to pending, unwritten.
    resolvePhaseAdmission.mockImplementationOnce(async () => {
      await mockPool.query('UPDATE triage_meeting_driver SET driver_systemuser_id = $1', ['bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb']);
      return true;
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
    const again = await start('ordinary', 'real', real.runId);
    expect(again.finished).toBe(true);
    expect((await items(real.runId)).map((i) => [i.state, i.message])).toEqual([['skipped', 'Not processed: a later close replaced this one.']]);
    expect((await mockPool.query('SELECT action, request_id FROM triage_moves WHERE run_id = $1', [real.runId])).rows)
      .toEqual([{ action: 'close-skipped', request_id: id(1) }]);
    await expect(resumeClose({ cycleCode: 'J27', runId: real.runId, actor: DRIVER, actorName: 'Driver' }))
      .rejects.toMatchObject({ httpStatus: 409 });
    expect((await getMeetingState({ cycleCode: 'J27', actor: DRIVER })).openRuns).toEqual([]);
  });

  const seedRun = (runId, scope = 'real', count = 0) => mockPool.query(
    `INSERT INTO triage_close_runs (run_id,target_host,cycle_code,scope,confirmed_hash,confirmed_count,started_by,has_manifest)
     VALUES ($1,$2,'J27',$3,$4,$5,$6,true)`, [runId, HOST, scope, 'a'.repeat(64), count, DRIVER]);

  test('supersede locks a concurrently released item and records it as skipped', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    updateById.mockRejectedValueOnce({ status: 408 });
    const first = await start('ordinary');
    const release = await mockPool.connect();
    const waiter = deferred();
    await release.query('BEGIN');
    try {
      // The 408 must have left the item attempting; otherwise fail now rather than wait for a lock forever.
      const released = await release.query(`UPDATE triage_close_items SET state='pending',attempt_at=NULL
        WHERE run_id=$1 AND state='attempting' AND attempts=1`, [first.runId]);
      expect(released.rowCount).toBe(1);
      mockBeforeQuery = (text, client) => {
        if (/FROM triage_close_items/i.test(text) && /FOR UPDATE/i.test(text)) waiter.resolve(client.processID);
      };
      const replacing = start('ordinary','real',first.runId);
      await waitForBlock(release.processID, await waiter.promise);
      await release.query('COMMIT');
      expect(await replacing).toMatchObject({ finished: true });
      expect((await mockPool.query('SELECT state, settled_at FROM triage_close_items WHERE run_id=$1', [first.runId])).rows)
        .toEqual([{ state: 'skipped', settled_at: expect.any(Date) }]);
      expect((await mockPool.query('SELECT request_id,action FROM triage_moves WHERE run_id=$1',[first.runId])).rows)
        .toEqual([{ request_id: id(1), action: 'close-skipped' }]);
    } finally {
      await release.query('ROLLBACK');
      release.release();
    }
  });

  test('move, save and take-over refuse a live attempt; after lapse a move succeeds and the old delivery cannot PATCH', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const entered = deferred(), proceed = deferred();
    resolvePhaseAdmission.mockImplementationOnce(async () => { entered.resolve(); await proceed.promise; return true; });
    const running = start('ordinary');
    await entered.promise;
    try {
      await expect(move()).rejects.toMatchObject({ httpStatus: 409 });
      await expect(save('save')).rejects.toMatchObject({ httpStatus: 409 });
      await expect(takeOver()).rejects.toMatchObject({ httpStatus: 409 });
      await lapse(await openRun());
      await expect(move()).resolves.toMatchObject({ moved: true });
    } finally { proceed.resolve(); }
    expect(await running).toMatchObject({ finished: false, stopped: expect.stringMatching(/still closing/) });
    expect(updateById).not.toHaveBeenCalled();
    expect(await takeOver()).toMatchObject({ id: PD });
  });

  test.each(['resume', 'replace'])('a first attempt that lapses before PATCH can immediately %s', async action => {
    await setup([request(1)], { [id(1)]: 'triage' });
    resolvePhaseAdmission.mockImplementationOnce(async () => {
      expect((await lapse(await openRun())).rowCount).toBe(1);
      return true;
    });
    const paused = await start('ordinary');
    expect(paused).toMatchObject({ finished: false, remaining: 1, stopped: expect.stringMatching(/still closing/) });
    expect(await items(paused.runId)).toMatchObject([{ state: 'pending', attempts: 1 }]);
    expect(updateById).not.toHaveBeenCalled();

    if (action === 'resume') {
      Object.assign(live[0], { wmkf_phaseistatus: 100000005, wmkf_declinereason: REASON });
      expect(await resume(paused.runId)).toMatchObject({ finished: true, outcomes: [{ result: 'skipped' }] });
      expect(await items(paused.runId)).toMatchObject([{ state: 'skipped', attempts: 2 }]);
      expect(updateById).not.toHaveBeenCalled();
    } else {
      const replacement = await start('ordinary', 'real', paused.runId);
      expect(replacement).toMatchObject({ finished: true, outcomes: [{ result: 'confirmed' }] });
      expect((await mockPool.query('SELECT superseded_by FROM triage_close_runs WHERE run_id = $1', [paused.runId])).rows)
        .toEqual([{ superseded_by: replacement.runId }]);
    }
  });

  test('move and take-over wait for a pre-PATCH refresh that commits after the old lease expires', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    // Old lease is valid when refresh starts. Its replacement stays invisible to
    // other connections while the refresh transaction holds its locks.
    resolvePhaseAdmission.mockImplementationOnce(async () => {
      await mockPool.query(`UPDATE triage_close_items
        SET attempt_at = statement_timestamp() - interval '5 minutes' + interval '1 second'
        WHERE request_id=$1 AND state='attempting'`, [id(1)]);
      return true;
    });
    const refreshed = deferred(), commit = deferred(), allowPatch = deferred();
    const moveClient = deferred(), takeoverClient = deferred();
    mockAfterQuery = async (text, client) => {
      if (/UPDATE triage_close_items\s+(?:i\s+)?SET attempt_at\s*=/i.test(text)) {
        refreshed.resolve(client.processID);
        await commit.promise;
      }
    };
    updateById.mockImplementationOnce(async (...args) => {
      // Makes an autocommit implementation fail immediately rather than waiting
      // forever for a pre-commit checkpoint that it never reaches.
      refreshed.resolve(null);
      await allowPatch.promise;
      conditionalPatch(...args);
    });

    const running = start('ordinary');
    let peers;
    try {
      const refreshPid = await Promise.race([refreshed.promise, running.then(() => null)]);
      expect(refreshPid).toEqual(expect.any(Number));
      const deadline = Date.now() + 3000;
      while (!(await mockPool.query(`SELECT 1 FROM triage_close_items WHERE request_id=$1
        AND attempt_at < statement_timestamp() - interval '5 minutes'`, [id(1)])).rowCount) {
        if (Date.now() >= deadline) throw new Error('The previously committed lease did not lapse');
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      mockBeforeQuery = (text, client) => {
        if (text.includes('pg_advisory_xact_lock')) moveClient.resolve(client.processID);
        if (text.includes('INSERT INTO triage_meeting_driver')) takeoverClient.resolve(client.processID);
      };
      peers = Promise.allSettled([move(), takeOver()]);
      await Promise.all([
        moveClient.promise.then(pid => waitForBlock(refreshPid, pid)),
        takeoverClient.promise.then(pid => waitForBlock(refreshPid, pid)),
      ]);
      expect(updateById).not.toHaveBeenCalled();
      commit.resolve();
      const results = await peers;
      for (const result of results) expect(result).toMatchObject({ status: 'rejected', reason: { httpStatus: 409 } });
      expect((await mockPool.query('SELECT driver_systemuser_id FROM triage_meeting_driver')).rows)
        .toEqual([{ driver_systemuser_id: DRIVER }]);
      expect((await mockPool.query('SELECT request_id FROM triage_placements')).rows).toEqual([]);
    } finally {
      commit.resolve();
      allowPatch.resolve();
      await Promise.all([running, peers]);
    }
    expect(await running).toMatchObject({ finished: true, outcomes: [{ result: 'confirmed' }] });
  }, 12000);

  test('a foreign manifest attempt on this host blocks acquisition until its lease expires', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const foreign = id(90);
    await seedRun(foreign,'rehearsal',1);
    await mockPool.query(`INSERT INTO triage_close_items (run_id,request_id,position,band,target,reason,close_key,state,attempt_at,attempts)
      VALUES ($1,$2,0,'below','not-scored',$3,'abababababababab','attempting',statement_timestamp(),1)`, [foreign,id(1),REASON]);
    const first = await start('ordinary');
    expect(first).toMatchObject({ finished: false, stopped: expect.stringMatching(/still closing/) });
    expect((await items(first.runId))[0]).toMatchObject({ state: 'pending', attempts: 0 });
    expect((await items(foreign))[0].state).toBe('attempting');
    expect(updateById).not.toHaveBeenCalled();
    await lapse(foreign);
    expect((await resume(first.runId)).finished).toBe(true);
  });

  test('both concurrent finalizers report finished and store the survivor only once', async () => {
    await setup([request(1)], { [id(1)]: 'save' });
    const runId = id(90);
    await seedRun(runId);
    const waiting = deferred(), proceed = deferred();
    const pause = async () => { waiting.resolve(); await proceed.promise; return live; };
    selectTriageMeetingRecords.mockImplementationOnce(pause);
    const first = resume(runId);
    await waiting.promise;
    const second = await resume(runId);
    proceed.resolve();
    for (const response of [await first,second]) {
      expect(response.finished).toBe(true);
      expect(response.stopped).toBeUndefined();
    }
    expect((await mockPool.query('SELECT band FROM triage_placements')).rows).toEqual([{ band: 'above' }]);
  });

  test.each([false,true])('survivor storage reads the committed recommendation (save holds request lock: %s)', async holdLock => {
    await setup([request(1)], { [id(1)]: 'save' });
    const runId = id(90);
    await seedRun(runId);
    const read = deferred(), proceed = deferred(), wrote = deferred(), commit = deferred(), waiter = deferred();
    // Pause after the survivor batch recommendation read so its values are already stale.
    listLeadRecommendations.mockImplementationOnce(async pairs => {
      const recs = await recommendationService.listLeadRecommendations(pairs);
      read.resolve();
      await proceed.promise;
      return recs;
    });
    const finishing = resume(runId);
    await read.promise;
    mockAfterQuery = async (text, client) => {
      if (holdLock && /INSERT INTO triage_recommendations/i.test(text)) {
        wrote.resolve(client.processID); await commit.promise;
      }
    };
    mockBeforeQuery = (text, client) => {
      if (/pg_advisory_xact_lock/i.test(text) && /unnest/i.test(text)) waiter.resolve(client.processID);
    };
    const saving = save('triage');
    try {
      if (holdLock) {
        const writerPid = await wrote.promise;
        proceed.resolve();
        await waitForBlock(writerPid, await waiter.promise);
      } else await saving;
    } finally {
      proceed.resolve();
      commit.resolve();
      await Promise.all([saving, finishing]);
    }
    expect((await finishing).finished).toBe(true);
    expect((await mockPool.query('SELECT band,reason FROM triage_placements')).rows).toEqual([{ band: 'below', reason: REASON }]);
  });

  test.each([
    ['chairs-yes', 'confirmed', null, 'above', null, true],
    ['chairs-no', 'confirmed', null, 'below', REASON, true],
    ['scored', 'confirmed', null, 'above', null, false],
    ['chairs-no', 'failed', 707510006, 'below', REASON, true],
    ['chairs-no', 'failed', null, 'below', REASON, false],
  ])(
    'a %s settled as %s with written status %s during the save\'s Dataverse re-read', async (target, state, writtenStatus, band, reason, refused) => {
      await setup([request(1, { wmkf_phaseistatus: 100000004 })], { [id(1)]: 'save' });
      const runId = crypto.randomUUID();
      // The save reads the request twice; the close settles during the second read.
      getById.mockImplementationOnce(async () => ({ ...live[0] })).mockImplementationOnce(async () => {
        await mockPool.query(`INSERT INTO triage_close_runs (run_id, target_host, cycle_code, scope, kind, has_manifest, confirmed_hash, confirmed_count, started_by, finished_at)
          VALUES ($1, $2, 'J27', 'real', 'final', TRUE, $3, 1, $4, statement_timestamp())`, [runId, HOST, 'b'.repeat(64), DRIVER]);
        await mockPool.query(`INSERT INTO triage_close_items (run_id, request_id, position, band, target, reason, close_key, state, written_status, attempts, settled_at)
          VALUES ($1, $2, 0, $3, $4, $5, '0123456789abcdef', $6, $7, 1, statement_timestamp())`, [runId, id(1), band, target, reason, state, writtenStatus]);
        return { ...live[0] };
      });
      const saving = saveTriageRecommendation({ beforeWrite: async () => {}, requestId: id(1), actor: PD, recommendation: 'triage', reason: REASON });
      if (refused) await expect(saving).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/decision is recorded/) });
      else await expect(saving).resolves.toBeTruthy();
    },
  );

  test('#714 inserts a run and claims and releases a placement alongside an open manifest', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    await seedRun(id(89));
    const legacy = id(90);
    await mockPool.query(`INSERT INTO triage_close_runs (run_id, target_host, cycle_code, scope, confirmed_hash, confirmed_count, started_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`, [legacy,HOST,'J27','real','a'.repeat(64),1,DRIVER]);
    expect((await mockPool.query('SELECT has_manifest FROM triage_close_runs WHERE run_id=$1',[legacy])).rows)
      .toEqual([{ has_manifest: false }]);
    await expect(resume(legacy)).rejects.toMatchObject({ httpStatus: 409 });
    // Retain the statement actually sent by #714, including its ON CONFLICT update.
    const legacyClaim = `WITH d AS (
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
     SELECT (SELECT count(*) FROM claim)::int AS claimed, (SELECT count(*) FROM d)::int AS driving`;
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await mockPool.query(legacyClaim, [HOST,'J27',id(1),PD,DRIVER,legacy,REASON,null,682090007])).rows)
        .toEqual([{ claimed: 1, driving: 1 }]);
    }
    expect((await mockPool.query('SELECT closing_run FROM triage_placements')).rows).toEqual([{ closing_run: legacy }]);
    await expect(move()).rejects.toMatchObject({ httpStatus: 409 });
    await expect(save('save')).rejects.toMatchObject({ httpStatus: 409 });
    await mockPool.query('UPDATE triage_placements SET closing_run = NULL, closing_at = NULL WHERE target_host = $1 AND request_id = $2 AND closing_run = $3',
      [HOST,id(1),legacy]);
    expect((await mockPool.query('SELECT closing_run, closing_at FROM triage_placements')).rows).toEqual([{ closing_run: null, closing_at: null }]);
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
    await expect(insert('below', 'not-scored', REASON, 'pending', new Date())).rejects.toThrow(/check/);
    await expect(insert('below', 'not-scored', REASON, 'confirmed', new Date())).resolves.toBeDefined();
    for (const [attemptAt,attempts,rec] of [[null,1,'triage'],[new Date(),0,'save'],[new Date(),1,'invalid']]) {
      await expect(mockPool.query(`INSERT INTO triage_close_items (run_id, request_id, position, band, target, reason, close_key,
        state, attempt_at, attempts, recommendation) VALUES ($1,$2,0,'below','not-scored',$3,'abababababababab','attempting',$4,$5,$6)`,
      [id(90),crypto.randomUUID(),REASON,attemptAt,attempts,rec])).rejects.toMatchObject({ code: '23514' });
    }
  });
});
