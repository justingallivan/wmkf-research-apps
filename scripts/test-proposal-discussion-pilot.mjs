// node --experimental-test-module-mocks --test scripts/test-proposal-discussion-pilot.mjs
// Runs the real migration and store queries against disposable in-memory Postgres.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

test('private discussions, rollback and per-user budgets', async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(
    'CREATE TABLE user_profiles(id integer PRIMARY KEY); INSERT INTO user_profiles VALUES(1),(2);',
  );
  for (const file of ['126_proposal_discussions', '127_proposal_discussion_pilot', '128_proposal_draft_length', '129_proposal_analysis_links', '130_proposal_draft_review']) {
    await db.exec(readFileSync('lib/db/migrations/' + file + '.sql', 'utf8'));
  }
  const sql = async (parts, ...values) => {
    const query = parts.reduce((text, part, i) => text + '$' + i + part);
    const result = await db.query(query, values);
    return { ...result, rowCount: result.affectedRows };
  };
  mock.module('@vercel/postgres', { namedExports: { sql } });
  const store = await import('../lib/services/workbench/discussion/store.js');
  const { loadPilot, permitsRequest, withDocumentBudget } =
    await import('../lib/services/workbench/discussion/pilot.js');
  const cfg = {
    environment: 'test',
    origin: 'https://pilot.example.org',
    targetHost: 'sandbox.example.org',
    tenant: randomUUID(),
    audience: randomUUID(),
    client: randomUUID(),
  };
  const oid = randomUUID(),
    request = randomUUID(),
    other = randomUUID();
  assert.equal(await loadPilot(cfg), null);
  await sql`INSERT INTO proposal_discussion_pilots(environment,origin,target_host,tenant_id,api_id,client_id,staff_oids,request_ids)
    VALUES('test',${cfg.origin},${cfg.targetHost},${cfg.tenant},${cfg.audience},${cfg.client},ARRAY[${oid}::uuid],ARRAY[${request}::uuid])`;
  assert.equal(await loadPilot(cfg), null);
  await db.exec('UPDATE proposal_discussion_pilots SET enabled=true');
  for (const key of Object.keys(cfg)) assert.equal(await loadPilot({ ...cfg, [key]: randomUUID() }), null);
  const { realm } = await loadPilot(cfg);
  const a = { oid, profile: 1, environment: 'test', realm };
  assert(await permitsRequest(a, request));
  assert(!(await permitsRequest(a, other)));
  assert(!(await store.begin(a, other, 'fake')));
  const { reference: r } = await store.begin(a, request, 'one');
  assert(!(await store.begin(a, request, 'two')));
  assert(!(await store.stage(a, r, 'draft')));
  assert.equal(await store.reservePage(a, r), 1);
  assert(!(await store.reservePage(a, r)));
  assert(await store.finishPage(a, r, 1, false));
  assert.equal((await store.lookup(a, r)).delivered, false);
  assert(!(await store.stage(a, r, 'draft')));
  assert.equal(await store.reservePage(a, r), 2);
  assert(!(await store.finishPage(a, r, 1, true)));
  assert(await store.finishPage(a, r, 2, true));
  assert.equal((await store.lookup(a, r)).delivered, true);
  for (const b of [
    { ...a, profile: 2 },
    { ...a, oid: other },
    { ...a, realm: other },
  ]) {
    assert(!(await store.lookup(b, r)));
    assert(!(await store.current(b, request)));
    assert(!(await store.stage(b, r, 'attack')));
    assert(!(await store.end(b, request, r)));
  }
  const analysis = 'Δ'.repeat(32000);
  await assert.rejects(store.stage(a, r, analysis + 'x'), /proposal_discussions_draft_check/);
  assert(await store.stage(a, r, analysis));
  assert(await store.stage(a, r, analysis));
  assert(!(await store.stage(a, r, 'overwrite')));
  assert.equal((await store.current(a, request)).draft, analysis);
  assert.equal(await store.reservePage(a, r), 3);
  await db.exec('UPDATE proposal_discussion_pilots SET enabled=false');
  assert.equal(await loadPilot(cfg), null);
  assert(!(await store.finishPage(a, r, 3, true)));
  assert(!(await store.current(a, request)));
  assert(!(await store.stage(a, r, 'draft')));
  await db.exec('UPDATE proposal_discussion_pilots SET enabled=true');
  const next = { ...a, realm: (await loadPilot(cfg)).realm };
  assert.notEqual(next.realm, realm);
  assert(!(await store.lookup(next, r)));
  assert(!(await permitsRequest(a, request)));
  assert.equal(await store.purgeExpiredDiscussions(), 1);
  const fresh = await store.begin(next, request, 'fresh');
  assert(!(await store.end(next, request, r)));
  assert(await store.end(next, request, fresh.reference));
  await sql`UPDATE proposal_discussion_pilots SET request_ids=ARRAY[${other}::uuid]`;
  assert(!(await permitsRequest(next, request)));
  assert(!(await permitsRequest({ ...a, realm: (await loadPilot(cfg)).realm }, request)));

  const budget = async (owner = a) => withDocumentBudget(owner, async () => true);
  const reserve = async () =>
    (await sql`SELECT reserve_proposal_work('test',${oid},gen_random_uuid()) AS ok`).rows[0].ok;
  assert(await reserve());
  assert(await reserve());
  assert((await budget()).limited);
  assert((await budget({ ...a, oid: other })).value);
  await db.exec(
    "UPDATE proposal_discussion_quotas SET leases=jsonb_build_object('expired',now()-interval '1 second')",
  );
  await assert.rejects(
    withDocumentBudget(a, async () => {
      throw Error('synthetic failure');
    }),
  );
  assert.deepEqual(
    (await sql`SELECT leases FROM proposal_discussion_quotas WHERE owner_oid=${oid}`).rows[0].leases,
    {},
  );
  await sql`UPDATE proposal_discussion_quotas SET attempts=array_fill(now(),ARRAY[29]) WHERE owner_oid=${oid}`;
  assert((await budget()).value);
  assert((await budget(next)).limited);
  await db.exec("UPDATE proposal_discussion_quotas SET attempts=ARRAY[now()-interval '61 seconds']");
  assert((await budget()).value);

  const check = async () => (await sql`SELECT reserve_proposal_work('test',${oid},NULL) AS ok`).rows[0].ok;
  await sql`UPDATE proposal_discussion_quotas SET checks=array_fill(now(),ARRAY[89]) WHERE owner_oid=${oid}`;
  assert(await check());
  assert(!(await check()));
  const last = { ...a, realm: (await loadPilot(cfg)).realm };
  await store.begin(last, other, 'expires');
  assert.equal(await store.purgeExpiredDiscussions(), 0);
  await db.exec("UPDATE proposal_discussions SET expires_at=now()-interval '1 second'");
  assert.equal(await store.purgeExpiredDiscussions(), 1);

  // Empty lists never imply access. Only a deliberate one-person production
  // policy may defer document selection to Workbench's phase and PDF checks.
  await assert.rejects(
    db.exec("UPDATE proposal_discussion_pilots SET request_ids='{}'"),
    /check constraint/,
  );
  await assert.rejects(
    db.exec("UPDATE proposal_discussion_pilots SET all_admitted_requests=true, request_ids='{}'"),
    /check constraint/,
  );
  await db.exec("UPDATE proposal_discussion_pilots SET environment='production', all_admitted_requests=true, request_ids='{}'");
  await assert.rejects(
    db.exec("UPDATE proposal_discussion_pilots SET staff_oids=array_append(staff_oids,gen_random_uuid())"),
    /check constraint/,
  );
  const prod = { ...cfg, environment: 'production' };
  const solo = { ...a, environment: 'production', realm: (await loadPilot(prod)).realm };
  assert(await permitsRequest(solo, request));
  assert(await permitsRequest(solo, other));
  const outsider = { ...solo, oid: other };
  assert(!(await permitsRequest(outsider, request)));
  assert(!(await store.begin(outsider, request, 'fake')));
  const discussion = await store.begin(solo, request, 'confirmed');
  assert(!(await store.current(solo, other)));
  assert(!(await store.lookup(outsider, discussion.reference)));
  assert(await store.reservePage(solo, discussion.reference));
  assert(await store.finishPage(solo, discussion.reference, 1, true));
  const link = '\nhttps://claude.ai/artifact/demo';
  const first = 'First' + link;
  const second = 'First and second' + link;
  const revision = createHash('sha256').update(first).digest('hex');
  const stage = (notes, token) => store.stage(solo, discussion.reference, notes, token);
  assert(!(await stage(second, revision)));
  assert(await stage(first));
  const review = (actor, token) => store.markReviewed(actor, request, discussion.reference, token);
  assert.equal((await store.current(solo, request)).revision, revision);
  assert(!(await review(outsider, revision)));
  assert(!(await review({ ...solo, profile: solo.profile + 1 }, revision)));
  assert(await review(solo, revision));
  assert(await stage(first));
  assert.equal((await store.current(solo, request)).reviewed, true);
  assert(!(await stage(second)));
  assert(!(await stage(second + 'other', revision)));
  assert(!(await stage('missing link', revision)));
  assert(await stage(second, revision));
  assert(await stage(second, revision));
  assert(!(await review(solo, revision)));
  assert.equal((await store.current(solo, request)).reviewed, false);
  assert(!(await stage(first, revision)));
  assert.equal((await store.current(solo, request)).draft, second);
  assert.equal((await store.current(solo, request)).artifact_url, link.trim());
  assert(await store.end(solo, request, discussion.reference));
  assert.equal(await store.linkedRequest(solo, link.trim()), request);
  assert.equal(await store.linkedRequest(outsider, link.trim()), null);
  assert.equal(await store.linkedRequest({ ...solo, profile: solo.profile + 1 }, link.trim()), null);
  assert.equal(await store.linkedRequest(solo, link.trim() + 'x'), null);
  const nextDoc = await store.begin(solo, request, 'confirmed');
  assert.equal(nextDoc.artifact_url, link.trim());
  assert.equal((await store.current(solo, request)).draft, null);
  assert.equal((await store.begin(solo, other, 'other')).artifact_url, null);
  assert.equal(await store.reservePage(solo, nextDoc.reference), 1);
  assert(await store.finishPage(solo, nextDoc.reference, 1, true));
  assert(!(await store.stage(solo, nextDoc.reference, 'missing link')));
  await assert.rejects(store.stage(solo, nextDoc.reference, first + 'wrong'), /Analysis link mismatch/);
  assert.equal((await store.current(solo, request)).draft, null);
  assert(await store.stage(solo, nextDoc.reference, 'Consolidated' + link));
  await db.exec("UPDATE proposal_discussions SET expires_at = now() - interval '1 minute'");
  await store.purgeExpiredDiscussions();
  assert.equal((await store.begin(solo, request, 'confirmed')).artifact_url, link.trim());
  await db.exec('UPDATE proposal_discussion_pilots SET enabled=false');
  assert.equal(await store.linkedRequest(solo, link.trim()), null);
  assert(!(await permitsRequest(solo, request)));
  assert(!(await store.current(solo, request)));
  assert(!(await store.stage(solo, discussion.reference, 'private')));
});
