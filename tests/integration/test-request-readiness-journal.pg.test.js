/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Client } from 'pg';
import { createRunLedger } from '../../lib/services/test-requests/run-ledger.js';
import { createReadinessJournal } from '../../lib/services/test-requests/readiness-journal.js';
import { listLedgerMigrationFiles, LEDGER_MIGRATIONS_DIR } from '../../lib/db/ledger-schema.js';
const url = process.env.TEST_REQUEST_LEDGER_TEST_URL || '';
if (url && !['localhost','127.0.0.1','::1'].includes(new URL(url).hostname)) throw Error('Local scratch PostgreSQL required.');
if (!url && process.env.TEST_REQUEST_LEDGER_REQUIRE === '1') throw Error('Required scratch PostgreSQL URL missing.');
const PLAN = {
  runId: '11111111-1111-1111-1111-111111111111',
  recipe: 'basic',
  sourceDataverseHost: 'source.crm.dynamics.com',
  sourceRequestId: '22222222-2222-2222-2222-222222222222',
  sourceRequestNumber: '1003222',
  sourceRevision: 'rev-1',
  bundleSha256: 'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb',
  bundleExportedAt: '2026-09-23T00:00:00.000Z',
  copyPolicyVersion: '1',
  copyPolicyDigest: '3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d',
  planDigest: '0649f282d35bcb0d7688e39055d04af4c9ee54ea8ec0c7758ec63f04844a39a8',
  createBodySha256: '2e7d2c03a9507ae265ecf5b5356885a53393a2029d241394997265a1a25aefc6',
  destinationEnvironment: 'production',
  destinationDataverseHost: 'sandbox.crm.dynamics.com',
  destinationRequestId: '33333333-3333-3333-3333-333333333333',
  destinationLocationId: '44444444-4444-4444-4444-444444444444',
  expectedAppUserId: '55555555-5555-5555-5555-555555555555',
  expectedOrganizationId: '66666666-6666-6666-6666-666666666666',
  expectedGraphSiteId: 'appriver3651007194.sharepoint.com,48930e19-0000-4000-8000-000000000000,11111111-1111-4111-8111-111111111111',
  expectedGraphDriveId: 'b!GQ6TSC-650adweD3-KAAAAAAAAAAAA',
  fiscalYear: 'December 2026',
  meetingDate: '2026-10-01',
  testLabel: 'ZZTEST',
};

(url ? describe : describe.skip)('readiness journal PostgreSQL contract', () => {
  let client, peer, db, peerDb, journal;
  const empty = { sequence: 0, count: 0 };
  const firstChange = { sequence: 1, count: 1 };
  function connection(client) {
    const query = (...args) => client.query(...args);
    return { query, transaction: async fn => {
      await query('BEGIN');
      try {
        const value = await fn({ query });
        await query('COMMIT');
        return value;
      } catch (error) {
        await query('ROLLBACK');
        throw error;
      }
    } };
  }
  const schema='readiness_'+crypto.randomBytes(5).toString('hex');
  beforeAll(async () => {
    client=new Client({connectionString:url});await client.connect();await client.query(`CREATE SCHEMA ${schema}`);await client.query(`SET search_path TO ${schema}`);
    for(const file of listLedgerMigrationFiles())await client.query(fs.readFileSync(path.join(LEDGER_MIGRATIONS_DIR,file),'utf8'));
    db = connection(client);
    peer = new Client({ connectionString: url });
    await peer.connect();
    await peer.query(`SET search_path TO ${schema}`);
    peerDb = connection(peer);
    await createRunLedger(db).reserveRun({actorId:'cli:'+'a'.repeat(16),idempotencyKey:'readiness-test',plan:PLAN});
    journal=createReadinessJournal(db);
  });
  afterAll(async()=>{if(peer) await peer.end(); if(client){await client.query('SET search_path TO public');await client.query(`DROP SCHEMA ${schema} CASCADE`);await client.end();}});
  test('uncompleted runs cannot gain a readiness intent', async()=>{expect(await journal.plan(PLAN.runId,'W/"1"',false,empty)).toBeNull();});
  test('ready run has one immutable intent; only one dispatcher wins',async()=>{
    await client.query("UPDATE test_request_runs SET status='ready', destination_request_number='900001', completed_at=NOW() WHERE run_id=$1",[PLAN.runId]);
    const first=await journal.plan(PLAN.runId,'W/"1"',false,empty);const retry=await journal.plan(PLAN.runId,'W/"2"',null,empty);
    expect(retry.etag_before).toBe(first.etag_before);expect(retry.ready_before).toBe(false);
    const results=await Promise.all([journal.dispatch(PLAN.runId),createReadinessJournal(peerDb).dispatch(PLAN.runId)]);expect(results.filter(Boolean)).toHaveLength(1);
    expect(await journal.dispatch(PLAN.runId)).toBeNull();
  });
  test('completion requires applied true readback and remains terminal',async()=>{
    expect(await journal.complete(PLAN.runId,{kind:'readiness_finalization'})).toBeNull();
    expect(await journal.applied(PLAN.runId)).toMatchObject({status:'applied',ready_after:true});
    expect(await journal.complete(PLAN.runId,{kind:'readiness_finalization',outcome:'complete'})).toMatchObject({status:'complete',ready_after:true});
    expect(await journal.applied(PLAN.runId)).toBeNull();expect(await journal.dispatch(PLAN.runId)).toBeNull();
  });
  test('schema rejects incoherent complete state and unsafe receipt',async()=>{
    await expect(client.query("UPDATE test_request_readiness_finalizations SET ready_after=FALSE WHERE run_id=$1",[PLAN.runId])).rejects.toThrow();
    await expect(client.query("UPDATE test_request_readiness_finalizations SET effects=$2::jsonb WHERE run_id=$1",[PLAN.runId,JSON.stringify({body:'not permitted'})])).rejects.toThrow();
  });
  async function readyRun() {
    const plan = { ...PLAN, runId: crypto.randomUUID(), destinationRequestId: crypto.randomUUID(), destinationLocationId: crypto.randomUUID() };
    await createRunLedger(db).reserveRun({ actorId: 'cli:'+'c'.repeat(16), idempotencyKey: plan.runId, plan });
    await client.query("UPDATE test_request_runs SET status='ready',destination_request_number='900003',completed_at=NOW() WHERE run_id=$1", [plan.runId]);
    return plan.runId;
  }
  const change = runId => ({ runId, changeId: crypto.randomUUID(), field: 'wmkf_phaseistatus', optionBefore: null, optionAfter: 100000003, etagBefore: 'W/"20"' });

  // Keep the winner's transaction open until PostgreSQL observes the peer waiting on it.
  async function contend(first, second) {
    await client.query('BEGIN');
    const held = { query: db.query, transaction: fn => fn({ query: db.query }) };
    let pending;
    try {
      expect(await first(held)).toBeTruthy();
      pending = second(peerDb);
      const deadline = Date.now() + 2500;
      let waiting = false;
      while (!waiting && Date.now() < deadline) {
        waiting = (await client.query('SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS waiting', [peer.processID])).rows[0].waiting;
        if (!waiting) await new Promise(resolve => setTimeout(resolve, 10));
      }
      expect(waiting).toBe(true);
      await client.query('COMMIT');
      return await pending;
    } finally {
      await client.query('ROLLBACK');
      await pending;
    }
  }

  test('status planner wins: readiness waits, then rejects unresolved and stale terminal history', async () => {
    const runId = await readyRun();
    const input = change(runId);
    const plan = (db, version) => createReadinessJournal(db).plan(runId, 'W/"20"', false, version);
    expect(await contend(db => createRunLedger(db).planStatusChange(input), db => plan(db, empty))).toBeNull();
    expect(await plan(db, firstChange)).toBeNull(); // correct version, unresolved status
    await createRunLedger(db).markStatusChangeNeedsAttention({ changeId: input.changeId, error: 'The Request changed since it was read (412); nothing was written.' });
    expect(await plan(db, firstChange)).toBeNull();
    expect(await plan(db, empty)).toMatchObject({ status: 'planned', history_version: empty });
    await client.query('UPDATE test_request_readiness_finalizations SET effects=NULL WHERE run_id=$1', [runId]);
    expect((await journal.get(runId)).history_version).toEqual(empty);
    expect(await journal.dispatch(runId)).toMatchObject({ status: 'dispatched' });
  });
  test('late effects on an older completed change preserve the legacy applied attempt watermark', async () => {
    const runId = await readyRun();
    const input = change(runId);
    const ledger = createRunLedger(db);
    await ledger.planStatusChange(input);
    await ledger.markStatusChangeDispatched(input);
    await ledger.markStatusChangeApplied(input);
    await ledger.completeStatusChange({ ...input, effects: { count: 1 } });
    expect(await journal.plan(runId, 'W/"20"', false, firstChange)).toMatchObject({ history_version: firstChange });
    await journal.dispatch(runId);
    await journal.applied(runId);
    await client.query('UPDATE test_request_readiness_finalizations SET effects=NULL WHERE run_id=$1', [runId]);
    await ledger.recordLateStatusChangeEffects({ changeId: input.changeId, effects: { count: 2 } });
    expect(await journal.get(runId)).toMatchObject({ status: 'applied', history_version: firstChange });
    expect(await journal.complete(runId, { kind: 'readiness_finalization' })).toMatchObject({ status: 'complete' });
  });
  test('dispatched readiness wins: a waiting status planner sees the dispatch and refuses until complete', async () => {
    const runId = await readyRun();
    const input = change(runId);
    await journal.plan(runId, 'W/"20"', false, empty);
    expect(await contend(db => createReadinessJournal(db).dispatch(runId), db => createRunLedger(db).planStatusChange(input))).toBeNull();
    await journal.applied(runId);
    expect(await createRunLedger(db).planStatusChange(input)).toBeNull();
    await journal.complete(runId, { kind: 'readiness_finalization', outcome: 'complete' });
    expect(await createRunLedger(db).planStatusChange(input)).toMatchObject({ status: 'planned' });
  });
  test('unsent readiness yields to a status plan; even after the change completes stale readiness cannot dispatch', async () => {
    const runId = await readyRun();
    const input = change(runId);
    const ledger = createRunLedger(db);
    await journal.plan(runId, 'W/"20"', false, empty);
    expect(await contend(db => createRunLedger(db).planStatusChange(input), db => createReadinessJournal(db).dispatch(runId))).toBeNull();
    await ledger.markStatusChangeDispatched(input);
    await ledger.markStatusChangeApplied(input);
    await ledger.completeStatusChange({ ...input, effects: { count: 1 } });
    expect(await journal.dispatch(runId)).toBeNull();
    expect((await journal.get(runId)).status).toBe('planned');
  });
  test('owner recovery retains prior attempt and fences stale dispatchers',async()=>{
    const plan={...PLAN,runId:crypto.randomUUID(),destinationRequestId:crypto.randomUUID(),destinationLocationId:crypto.randomUUID()};
    const db={query:(...args)=>client.query(...args),transaction:async fn=>{await client.query('BEGIN');try{const value=await fn(db);await client.query('COMMIT');return value;}catch(e){await client.query('ROLLBACK');throw e;}}};
    await createRunLedger(db).reserveRun({actorId:'cli:'+'b'.repeat(16),idempotencyKey:'readiness-recovery',plan});
    await client.query("UPDATE test_request_runs SET status='ready',destination_request_number='900002',completed_at=NOW() WHERE run_id=$1",[plan.runId]);
    const store=createReadinessJournal(db);await store.plan(plan.runId,'W/"10"',false,empty);await store.dispatch(plan.runId,1);await store.attention(plan.runId,'readiness_etag_conflict',1);
    const previous=await store.get(plan.runId);const abandoned=await store.recover(plan.runId,previous);
    expect(abandoned).toMatchObject({attempt:1,status:'abandoned',error:'readiness_etag_conflict',effects:null});
    expect((await client.query('SELECT count(*)::int AS count FROM test_request_readiness_finalizations WHERE run_id=$1',[plan.runId])).rows[0].count).toBe(1);
    const next=await store.plan(plan.runId,'W/"11"',false,empty);
    expect(next).toMatchObject({attempt:2,status:'planned',etag_before:'W/"11"'});
    expect(await store.recover(plan.runId,previous)).toBeNull();
    expect(await store.applied(plan.runId,1)).toBeNull();expect(await store.dispatch(plan.runId,1)).toBeNull();
    const history=(await client.query('SELECT attempt,status,etag_before FROM test_request_readiness_finalizations WHERE run_id=$1 ORDER BY attempt',[plan.runId])).rows;
    expect(history).toEqual([{attempt:1,status:'abandoned',etag_before:'W/"10"'},{attempt:2,status:'planned',etag_before:'W/"11"'}]);
    expect(await store.dispatch(plan.runId,2)).toMatchObject({status:'dispatched',attempt:2});
  });

});
