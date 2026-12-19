/** @jest-environment node */
// Migration 131 and the directory email ledger against a real, isolated, loopback Postgres.
// Runs only with TEST_REQUEST_LEDGER_TEST_URL set (see project-local-docker-is-colima).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';

let mockPool = null;
jest.mock('@vercel/postgres', () => ({
  db: { connect: () => mockPool.connect() },
  sql: async (parts, ...values) => {
    const text = parts.reduce((s, p, i) => s + p + (i < values.length ? `$${i + 1}` : ''), '');
    return mockPool.query(text, values);
  },
}));
const store = require('../../lib/services/board-directory/email-store');

const url = process.env.TEST_REQUEST_LEDGER_TEST_URL || '';
if (url && (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || url === process.env.POSTGRES_URL)) {
  throw new Error('Only isolated loopback PostgreSQL permitted');
}
const uuid = () => crypto.randomUUID();
const migration = (name) => fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations', name), 'utf8');
const HASH = 'a'.repeat(64);
const ACTOR = uuid();

(url ? describe : describe.skip)('directory email ledger (migration 131) on real Postgres', () => {
  let admin;
  let schema;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    schema = `directory_email_${uuid().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    mockPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
    await mockPool.query(migration('124_board_directory.sql'));
    await mockPool.query(`INSERT INTO board_directory_editions (scope, items, approved_by) VALUES ('production:J27', '[{"number":"1"}]', $1)`, [ACTOR]);
    await mockPool.query(migration('131_board_directory_cycles_and_email.sql'));
    // Replay: the migration is safe to run twice.
    await mockPool.query(migration('131_board_directory_cycles_and_email.sql'));
  });
  afterAll(async () => {
    if (mockPool) await mockPool.end();
    if (admin) {
      if (schema) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  });

  let roster = 100;
  async function link(scope = 'production:J27') {
    const id = uuid();
    roster += 1;
    await mockPool.query(`
      INSERT INTO board_directory_links (id, scope, roster_id, recipient_name, email, institutions, token_digest, token_ciphertext, expires_at, ceiling, created_by)
      VALUES ($1, $2, $3, 'Ada', $4, '[]', $5, 'sealed', NOW() + INTERVAL '30 days', NOW() + INTERVAL '60 days', $6)`,
    [id, scope, roster, `ada${roster}@example.org`, crypto.randomBytes(16).toString('hex'), ACTOR]);
    return id;
  }

  async function prepared(linkId) {
    return store.createSend({ operationId: uuid(), linkId, actingUserSystemId: ACTOR, recipientName: 'Ada', recipientEmail: 'ada@example.org',
      fromEmail: 'cso@example.org', subject: 'Proposals', messageText: 'Hello', bodySha256: HASH, previewHash: HASH });
  }

  async function toActivity(row) {
    const claimed = await store.claimSend(row.operation_id);
    return store.recordEmailActivity(claimed, uuid());
  }

  test('existing J27 rows keep their scope; later cycles and Scored scopes are admitted; others are refused', async () => {
    await mockPool.query(`INSERT INTO board_directory_editions (scope, items, approved_by) VALUES ('sandbox:D27', '[1]', $1), ('production:J28:scored', '[1]', $1)`, [ACTOR]);
    for (const bad of ['production:j27', 'staging:J27', 'production:J27:other', 'production:J2027', ' production:J27']) {
      await expect(mockPool.query(`INSERT INTO board_directory_editions (scope, items, approved_by) VALUES ($1, '[1]', $2)`, [bad, ACTOR]))
        .rejects.toMatchObject({ code: '23514' });
    }
    const { rows } = await mockPool.query(`SELECT scope FROM board_directory_editions ORDER BY scope`);
    expect(rows.map((r) => r.scope)).toEqual(['production:J27', 'production:J28:scored', 'sandbox:D27']);
  });

  test('one email per link: a second send intent, a hand record and a second sent row are refused', async () => {
    const linkId = await link();
    const first = await toActivity(await prepared(linkId));
    const second = await toActivity(await prepared(linkId));
    const intent = await store.recordSendRequested(first);
    expect(intent.row.state).toBe('send_requested');
    await expect(store.recordSendRequested(second)).resolves.toEqual({ row: null, conflict: 'reserved' });
    await expect(store.recordSentByHand({ operationId: uuid(), linkId, recipientName: 'Ada', actingUserSystemId: ACTOR })).resolves.toBeNull();
    await expect(store.recordSent(second, {})).resolves.toBeNull();
    const sent = await store.recordSent(intent.row, { statecode: 1, statuscode: 3 });
    expect(sent.state).toBe('sent');
    await expect(store.recordSendRequested(second)).resolves.toEqual({ row: null, conflict: 'reserved' });
    expect((await store.getReserving(linkId)).operation_id).toBe(first.operation_id);
  });

  test('concurrent send intents for one link: exactly one wins', async () => {
    const linkId = await link();
    const attempts = await Promise.all([1, 2, 3, 4].map(async () => toActivity(await prepared(linkId))));
    const results = await Promise.all(attempts.map((attempt) => store.recordSendRequested(attempt)));
    expect(results.filter((r) => r.row).length).toBe(1);
    expect(results.filter((r) => r.conflict === 'reserved').length).toBe(3);
  });

  test('a hand record blocks app sends, and an app send blocks a hand record', async () => {
    const byHand = await link();
    expect((await store.recordSentByHand({ operationId: uuid(), linkId: byHand, recipientName: 'Ada', actingUserSystemId: ACTOR })).state).toBe('sent_by_hand');
    const pending = await toActivity(await prepared(byHand));
    await expect(store.recordSendRequested(pending)).resolves.toMatchObject({ conflict: 'reserved' });

    const byApp = await link();
    const attempt = await toActivity(await prepared(byApp));
    await store.recordSendRequested(attempt);
    await expect(store.recordSentByHand({ operationId: uuid(), linkId: byApp, recipientName: 'Ada', actingUserSystemId: ACTOR })).resolves.toBeNull();
  });

  test('after a dispatch attempt the record is released only for a refused dispatch', async () => {
    const linkId = await link();
    const attempt = await toActivity(await prepared(linkId));
    const { row } = await store.recordSendRequested(attempt);
    const dispatching = await store.recordDispatchAttempted(row);
    expect(dispatching.dispatch_attempted_at).toBeTruthy();
    await expect(store.releaseUndispatched(dispatching)).resolves.toBeNull();
    expect((await store.getSend(row.operation_id)).state).toBe('send_requested');
    const released = await store.releaseUndispatched(dispatching, { refused: true });
    expect(released).toMatchObject({ state: 'activity_created', send_requested_at: null, dispatch_attempted_at: null });
    expect(await store.getReserving(linkId)).toBeNull();
  });

  test('no dispatch attempted: a send-requested record can be released', async () => {
    const linkId = await link();
    const { row } = await store.recordSendRequested(await toActivity(await prepared(linkId)));
    await expect(store.releaseUndispatched(row)).resolves.toMatchObject({ state: 'activity_created' });
  });

  test('claim skips finished records; Mark as sent applies only to a waiting record', async () => {
    const linkId = await link();
    const hand = await store.recordSentByHand({ operationId: uuid(), linkId, recipientName: 'Ada', actingUserSystemId: ACTOR });
    await expect(store.claimSend(hand.operation_id)).resolves.toBeNull();
    await expect(store.markSentManually(hand.operation_id, ACTOR)).resolves.toBeNull();

    const other = await link();
    const { row } = await store.recordSendRequested(await toActivity(await prepared(other)));
    await store.recordFailure(row, new Error('timeout'));
    const marked = await store.markSentManually(row.operation_id, ACTOR);
    expect(marked).toMatchObject({ state: 'sent' });
    expect(marked.resolved_at).toBeTruthy();
  });

  test('shape: a hand record carries no email fields; an app record carries all of them', async () => {
    const linkId = await link();
    await expect(mockPool.query(`
      INSERT INTO board_directory_email_sends (operation_id, link_id, state, acting_user_system_id, recipient_name, subject, sent_at)
      VALUES ($1, $2, 'sent_by_hand', $3, 'Ada', 'x', NOW())`, [uuid(), linkId, ACTOR])).rejects.toMatchObject({ code: '23514' });
    await expect(mockPool.query(`
      INSERT INTO board_directory_email_sends (operation_id, link_id, acting_user_system_id, recipient_name)
      VALUES ($1, $2, $3, 'Ada')`, [uuid(), linkId, ACTOR])).rejects.toMatchObject({ code: '23514' });
    await expect(mockPool.query(`
      UPDATE board_directory_email_sends SET dispatch_attempted_at = NOW() WHERE link_id = $1`, [linkId])).resolves.toBeTruthy();
    const row = await prepared(linkId);
    await expect(mockPool.query(`UPDATE board_directory_email_sends SET dispatch_attempted_at = NOW() WHERE operation_id = $1`, [row.operation_id]))
      .rejects.toMatchObject({ code: '23514' });
  });
});
