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
let mockStartStatement;
let mockBeforeFinalize;
let mockBeforeDispatchLock;
let mockBeforeSaveCommit;
jest.mock('@vercel/postgres', () => ({
  db: {
    connect: async () => {
      const client = await mockPool.connect();
      return {
        query: async (text, values) => {
          if (text.includes('pg_advisory_xact_lock_shared')) await mockBeforeDispatchLock?.();
          if (text === 'COMMIT') await mockBeforeSaveCommit?.();
          return client.query(text, values);
        },
        sql: (strings, ...values) => {
          const text = strings.reduce((q, part, i) => q + (i ? `$${i}` : '') + part);
          return client.query(text, values);
        },
        release: (discard) => client.release(discard),
      };
    },
  },
  sql: {
    query: async (text, values) => {
      if (mockBeforeFinalize && text.includes('AS stored')) await mockBeforeFinalize();
      return mockStartStatement && text.includes('INSERT INTO triage_close_items')
        ? mockStartStatement(text, values) : mockPool.query(text, values);
    },
  },
}));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), updateById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleExpand: () => 'cycle', linkedCycleCode: (row) => row?.cycleCode }));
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
const { resolvePhaseAdmission } = require('../../lib/services/workbench/phase-admission');
const { saveTriageRecommendation } = jest.requireActual('../../lib/services/workbench/triage-recommendation-service');
const { selectTriageMeetingRecords } = require('../../lib/services/workbench/dashboard-service');
const { listLeadRecommendations } = require('../../lib/services/workbench/triage-recommendation-service');
const { getMeetingState, resumeClose, startClose, takeOverMeeting } = require('../../lib/services/workbench/triage-meeting-service');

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

  const resume = (runId) => resumeClose({ cycleCode: 'J27', runId, actor: DRIVER, actorName: 'Driver' });
  const lapse = (runId) => mockPool.query("UPDATE triage_close_items SET attempt_at = NOW() - INTERVAL '6 minutes' WHERE run_id = $1", [runId]);
  const claim = async () => (await mockPool.query('SELECT closing_run, closing_attempt FROM triage_placements WHERE request_id = $1', [id(1)])).rows[0];
  function deferred() {
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    return { promise, resolve };
  }

  test('simultaneous starts with the same snapshot produce one open run and a retryable 409', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const first = await mockPool.connect();
    const second = await mockPool.connect();
    const inserted = deferred(), commit = deferred();
    const conflict = deferred();
    let starts = 0;
    mockStartStatement = async (text, values) => {
      if (++starts === 1) {
        await first.query('BEGIN');
        const result = await first.query(text, values);
        inserted.resolve();
        await commit.promise;
        await first.query('COMMIT');
        return result;
      }
      const result = second.query(text, values);
      conflict.resolve();
      return result;
    };
    const firstRun = start('ordinary');
    try {
      await inserted.promise;
      const secondRun = expect(start('ordinary')).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Another close started/) });
      await conflict.promise;
      // Release the first transaction only once the other INSERT actually waits on it.
      const deadline = Date.now() + 3000;
      while (!(await admin.query('SELECT $1 = ANY(pg_blocking_pids($2)) AS blocked', [first.processID, second.processID])).rows[0].blocked) {
        if (Date.now() >= deadline) throw new Error('Concurrent start did not wait on the unique index');
      }
      commit.resolve();
      await secondRun;
      expect((await firstRun).finished).toBe(true);
      expect((await mockPool.query('SELECT run_id FROM triage_close_runs')).rowCount).toBe(1);
    } finally {
      commit.resolve();
      await firstRun;
      mockStartStatement = undefined;
      first.release();
      second.release();
    }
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
      await expect(start('ordinary', 'real', (await claim()).closing_run)).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Resume/) });
      await expect(saveTriageRecommendation({ beforeWrite: async () => {}, requestId: id(1), actor: PD, recommendation: 'save' }))
        .rejects.toMatchObject({ httpStatus: 409 });
    } finally { release.resolve(); }
    const first = await running;
    expect(first).toMatchObject({ finished: false, uncertain: id(1), remaining: 2 });
    await expect(startClose({ cycleCode: 'J27', kind: 'ordinary', scope: 'real', replacesRunId: null, confirmed, actor: DRIVER, actorName: 'Driver' }))
      .rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Resume/) });
    expect(await claim()).toEqual({ closing_run: first.runId, closing_attempt: 1 });
    expect((await items(first.runId)).map(i => i.state)).toEqual(['attempting', 'pending']);
    await expect(resume(first.runId)).resolves.toMatchObject({ stopped: expect.stringMatching(/still closing/) });
    await lapse(first.runId);
    await expect(start('ordinary')).rejects.toMatchObject({ httpStatus: 409 });
    await expect(resume(first.runId)).resolves.toMatchObject({ finished: true });
    expect((await items(first.runId))[0]).toMatchObject({ state: 'confirmed', attempts: 2 });
    expect(await claim()).toBeUndefined();
    expect(updateById.mock.calls.map(([rid]) => rid)).toEqual([id(1), id(2)]);
  });

  test.each(['ordinary', 'about-50'])('an old %s PATCH completion cannot clean up the newer attempt', async (kind) => {
    await setup([request(1)], { [id(1)]: kind === 'ordinary' ? 'triage' : 'save' });
    const entering = deferred(), leaving = deferred(), retrying = deferred(), finish = deferred();
    updateById.mockImplementationOnce(async (...args) => { entering.resolve(); await leaving.promise; conditionalPatch(...args); });
    updateById.mockImplementationOnce(async (...args) => { retrying.resolve(); await finish.promise; conditionalPatch(...args); });
    const original = start(kind);
    await entering.promise;
    const { closing_run: runId } = await claim();
    await lapse(runId);
    const retry = resume(runId);
    await retrying.promise;
    leaving.resolve();
    try {
      expect((await original).finished).toBe(false);
      expect(await claim()).toEqual({ closing_run: runId, closing_attempt: 2 });
    } finally { finish.resolve(); }
    expect(await retry).toMatchObject({ finished: true, outcomes: [{ result: 'confirmed', message: expect.stringMatching(/earlier attempt/) }] });
    expect((await mockPool.query('SELECT action FROM triage_moves WHERE run_id = $1', [runId])).rows).toEqual([{ action: 'close-confirmed' }]);
    expect((await mockPool.query('SELECT band, closing_run FROM triage_placements')).rows)
      .toEqual(kind === 'ordinary' ? [] : [{ band: 'above', closing_run: null }]);
  });

  test('a second start must name the committed manifest before either driver acquires an item', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const inserted = deferred(), proceed = deferred();
    mockStartStatement = async (text, values) => {
      const result = await mockPool.query(text, values);
      mockStartStatement = undefined;
      inserted.resolve(values[3]);
      await proceed.promise;
      return result;
    };
    const first = start('ordinary');
    try {
      const runId = await inserted.promise;
      await expect(start('ordinary')).rejects.toMatchObject({ httpStatus: 409, message: expect.stringMatching(/Another close started/) });
      expect((await items(runId))[0]).toMatchObject({ state: 'pending', attempts: 0 });
      expect(await start('ordinary', 'real', runId)).toMatchObject({ finished: true });
    } finally { proceed.resolve(); mockStartStatement = undefined; await first; }
  });

  const takeOver = () => takeOverMeeting({ cycleCode: 'J27', actor: PD, actorName: 'New driver' });

  test('take-over waits for the former driver inside updateById', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const preparing = deferred(), send = deferred();
    updateById.mockImplementationOnce(async (...args) => {
      preparing.resolve();
      await send.promise;
      conditionalPatch(...args);
    });
    const run = start('ordinary');
    await preparing.promise;
    const takeover = takeOver();
    try {
      const deadline = Date.now() + 2000;
      while (!(await admin.query(`SELECT 1 FROM pg_locks w JOIN pg_locks h USING (database,classid,objid,objsubid)
        JOIN pg_stat_activity a ON a.pid = h.pid
        WHERE w.locktype = 'advisory' AND NOT w.granted AND h.granted AND h.mode = 'ShareLock' AND a.application_name = $1`, [schema])).rowCount) {
        if (Date.now() >= deadline) throw new Error('Take-over did not wait on dispatch');
      }
      expect((await mockPool.query('SELECT driver_systemuser_id FROM triage_meeting_driver')).rows[0].driver_systemuser_id).toBe(DRIVER);
    } finally { send.resolve(); await Promise.all([run, takeover]); }
    expect(live[0].wmkf_phaseistatus).toBe(100000005);
    expect(await takeover).toMatchObject({ id: PD });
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
  });

  test('take-over after the placement claim prevents dispatch at the final driver check', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    mockBeforeDispatchLock = takeOver;
    try {
      const run = await start('ordinary');
      expect(run).toMatchObject({ finished: false, stopped: expect.stringMatching(/took over/) });
      expect((await items(run.runId))[0].state).toBe('pending');
      expect(updateById).not.toHaveBeenCalled();
    } finally { mockBeforeDispatchLock = undefined; }
  });

  test('a recommendation save paused beforeWrite cannot overwrite the recommendation after ordinary close', async () => {
    await setup([request(1)], { [id(1)]: 'triage' });
    const entered = deferred(), proceed = deferred();
    const save = saveTriageRecommendation({ requestId: id(1), actor: PD, recommendation: 'save',
      beforeWrite: async () => { entered.resolve(); await proceed.promise; } });
    await entered.promise;
    try { expect(await start('ordinary')).toMatchObject({ outcomes: [{ result: 'confirmed' }] }); }
    finally { proceed.resolve(); }
    await expect(save).rejects.toMatchObject({ httpStatus: 409 });
    expect((await mockPool.query('SELECT recommendation, reason FROM triage_recommendations')).rows)
      .toEqual([{ recommendation: 'triage', reason: REASON }]);
  });

  test('the active finalizer stores the recommendation committed after the survivor read', async () => {
    await setup([request(1)], { [id(1)]: 'save' });
    mockBeforeFinalize = () => saveTriageRecommendation({ requestId: id(1), actor: PD, recommendation: 'triage', reason: REASON, beforeWrite: async () => {} });
    try { expect(await start('ordinary')).toMatchObject({ finished: true }); }
    finally { mockBeforeFinalize = undefined; }
    expect((await mockPool.query('SELECT band, reason, notes FROM triage_placements')).rows)
      .toEqual([{ band: 'below', reason: REASON, notes: null }]);
  });

  test('a save that commits after survivor storage flags the changed recommendation on the next read', async () => {
    await setup([request(1)], { [id(1)]: 'save' });
    const saving = deferred(), commit = deferred();
    mockBeforeSaveCommit = async () => { saving.resolve(); await commit.promise; };
    const save = saveTriageRecommendation({ requestId: id(1), actor: PD, recommendation: 'triage', reason: REASON, beforeWrite: async () => {} });
    try {
      await saving.promise;
      expect(await start('ordinary')).toMatchObject({ finished: true });
    } finally { commit.resolve(); await save; mockBeforeSaveCommit = undefined; }
    const meeting = await getMeetingState({ cycleCode: 'J27', actor: DRIVER });
    expect(meeting.rows[0]).toMatchObject({ band: 'above', recommendationChanged: true, recommendedReason: REASON });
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

  test('a recommendation changed during final admission prevents a claim even with a pinned band', async () => {
    await setup([request(1)], { [id(1)]: 'save' });
    await mockPool.query("INSERT INTO triage_placements (target_host, request_id, cycle_code, band) VALUES ($1,$2,'J27','above')", [HOST,id(1)]);
    resolvePhaseAdmission.mockImplementationOnce(async () => {
      await saveTriageRecommendation({ beforeWrite: async () => {}, requestId: id(1), actor: PD, recommendation: 'triage', reason: REASON });
      return true;
    });
    const result = await start('about-50');
    expect(result.outcomes).toEqual([expect.objectContaining({ result: 'skipped' })]);
    expect(updateById).not.toHaveBeenCalled();
    expect((await mockPool.query('SELECT recommendation FROM triage_close_items')).rows).toEqual([{ recommendation: 'save' }]);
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
    expect(await claim()).toBeUndefined();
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
