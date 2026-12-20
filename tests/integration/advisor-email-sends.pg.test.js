/** @jest-environment node */
// Migration 118 and the advisor email ledger against a real, isolated, loopback Postgres.
// Runs only with TEST_REQUEST_LEDGER_TEST_URL set (see project-local-docker-is-colima).
import fs from 'node:fs';
import http from 'node:http';
import { mintScopedToken } from '../../lib/services/external-token';
import { verifyFeedbackToken } from '../../lib/services/proposal-lists/feedback-request';

// Keep the real reader, token checks and send ledger. No external services.
jest.mock('../../lib/services/proposal-lists/advisor-link-service', () => ({ assertAdvisorLinkWithinBoardDate: async () => {} }));
jest.mock('../../lib/services/proposal-lists/list-page-service', () => ({
  resolveStaffVersionPdf: async ({ requestNumber }) => ({ buffer: Buffer.from('Synthetic PDF ' + requestNumber) }),
}));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_, run) => run() }));
jest.mock('../../lib/external/rate-limit', () => ({ checkRateLimit: async () => ({ ok: true }), recordTokenOutcome: jest.fn() }));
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
const store = require('../../lib/services/proposal-lists/advisor-email-store');

const url = process.env.TEST_REQUEST_LEDGER_TEST_URL || '';
if (url && (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || url === process.env.POSTGRES_URL)) {
  throw new Error('Only isolated loopback PostgreSQL permitted');
}
const uuid = () => crypto.randomUUID();
const migration = (name) => fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations', name), 'utf8');
const HASH = 'a'.repeat(64);

(url ? describe : describe.skip)('advisor email ledger (migration 118) on real Postgres', () => {
  let admin;
  let schema;
  beforeAll(async () => {
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    schema = `advisor_email_${uuid().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    mockPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
    for (const name of ['105_proposal_list_advisor_picks.sql', '117_advisor_proposal_links.sql', '118_advisor_email_sends.sql', '133_feedback_requests.sql']) {
      await mockPool.query(migration(name));
    }
    // Replay: the migration is safe to run twice.
    await mockPool.query(migration('118_advisor_email_sends.sql'));
  });
  afterAll(async () => {
    if (mockPool) await mockPool.end();
    if (admin) {
      if (schema) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  });

  async function pickAndLink({ rosterId = 7, requestId = uuid(), kind = 'ordinary', owner = null } = {}) {
    await mockPool.query('INSERT INTO proposal_list_advisor_picks (request_id, roster_id, picked_by) VALUES ($1, $2, $3)', [requestId, rosterId, uuid()]);
    const id = uuid();
    await mockPool.query(`
      INSERT INTO advisor_proposal_links (id, cycle_code, list_kind, roster_id, recipient_name, recipient_email, owner_staff,
        request_id, request_number, picked_at, jti, token_digest, token_ciphertext, expires_at, created_by)
      SELECT $1, 'J27', $2, $3, 'Ada', 'ada@example.org', $4, $5, '1003001', p.picked_at, $6, $7, 'sealed', NOW() + INTERVAL '30 days', $8
        FROM proposal_list_advisor_picks p WHERE p.request_id = $5 AND p.roster_id = $3`,
    [id, kind, rosterId, owner, requestId, uuid(), crypto.randomBytes(32).toString('hex'), uuid()]);
    return { linkId: id, requestId, rosterId };
  }

  function sendInput(overrides = {}) {
    return {
      operationId: uuid(), cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, ownerStaff: null,
      recipientName: 'Ada', recipientEmail: 'ada@example.org', fromEmail: 'cso@wmkeck.org',
      actingUserSystemId: uuid(), subject: 'Proposals', messageText: 'Dear Ada', bodySha256: HASH, previewHash: HASH,
      items: [], ...overrides,
    };
  }

  test('a send and its items are written together, in order, with section', async () => {
    const a = await pickAndLink();
    const b = await pickAndLink();
    const row = await store.createSendWithItems(sendInput({
      items: [{ linkId: a.linkId, section: 'new', position: 0 }, { linkId: b.linkId, section: 'earlier', position: 1 }],
    }));
    expect(row.item_count).toBe(2);
    expect(row.state).toBe('prepared');
    const items = await store.listSendItems(row.operation_id);
    expect(items.map((item) => [item.link_id, item.section, item.pick_live])).toEqual([[a.linkId, 'new', true], [b.linkId, 'earlier', true]]);
  });

  test('feedback items retain only the original pick generation and frozen reader fields', async () => {
    const a = await pickAndLink();
    const b = await pickAndLink();
    const row = await store.createSendWithItems(sendInput({
      feedbackDigest: HASH, feedbackCiphertext: 'sealed',
      items: [{ linkId: a.linkId, section: 'new', position: 0, title: 'Original', institution: 'Caltech' }],
    }));
    expect(row).toMatchObject({ feedback_digest: HASH, feedback_ciphertext: 'sealed' });
    expect(await store.listSendItems(row.operation_id)).toEqual([expect.objectContaining({
      feedback_title: 'Original', feedback_institution: 'Caltech', request_id: a.requestId, pick_live: true,
    })]);
    await mockPool.query("UPDATE proposal_list_advisor_picks SET picked_at = picked_at + interval '1 second' WHERE request_id = $1", [a.requestId]);
    const items = await store.listSendItems(row.operation_id);
    expect(items[0].pick_live).toBe(false);
    expect(items.map(item => item.request_id)).not.toContain(b.requestId);
  });

  test('a bad item rolls back the send row too', async () => {
    const input = sendInput({ items: [{ linkId: uuid(), section: 'new', position: 0 }] });
    await expect(store.createSendWithItems(input)).rejects.toThrow();
    expect(await store.getSend(input.operationId)).toBeNull();
  });

  test('stored rows refuse a mixed-case address, a test send without an owner, and a resolution on an unsent row', async () => {
    await expect(store.createSendWithItems(sendInput({ recipientEmail: 'Ada@example.org' }))).rejects.toThrow();
    await expect(store.createSendWithItems(sendInput({ listKind: 'test' }))).rejects.toThrow();
    const row = await store.createSendWithItems(sendInput());
    await expect(mockPool.query('UPDATE advisor_email_sends SET resolved_by = $1, resolved_at = NOW() WHERE operation_id = $2', [uuid(), row.operation_id])).rejects.toThrow();
  });

  test('two claims of one send have one winner; a lost lease cannot advance it', async () => {
    const row = await store.createSendWithItems(sendInput());
    const claims = await Promise.all([store.claimSend(row.operation_id), store.claimSend(row.operation_id)]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    const stale = { ...claims.find(Boolean), lease_token: uuid() };
    expect(await store.recordEmailActivity(stale, uuid())).toBeNull();
  });

  async function toSendRequested(input) {
    const row = await store.createSendWithItems(input);
    const claimed = await store.claimSend(row.operation_id);
    const withActivity = await store.recordEmailActivity(claimed, uuid());
    const outcome = await store.recordSendRequested(withActivity);
    if (outcome.conflict) throw new Error(`conflict:${outcome.conflict}`);
    return outcome.row;
  }

  async function toActivity(input) {
    const row = await store.createSendWithItems(input);
    const claimed = await store.claimSend(row.operation_id);
    return store.recordEmailActivity(claimed, uuid());
  }

  describe('feedback reader with persisted send and item rows', () => {
    const original = process.env;
    beforeAll(() => {
      process.env = { ...original, EXTERNAL_LINK_SECRET: 'x'.repeat(48), PROPOSAL_LIST_SCHEMA_READY: 'on' };
    });
    afterAll(() => { process.env = original; });

    async function feedback(rosterId, kind) {
      const owner = kind === 'test' ? uuid() : null;
      const link = await pickAndLink({ rosterId, kind, owner });
      const operationId = uuid();
      const { jwt, hash } = await mintScopedToken({
        subject: operationId, audience: 'advisor-feedback', ops: ['view_feedback_proposals'],
        expiresAt: new Date(Date.now() + 3600000),
      });
      const attempt = await toSendRequested(sendInput({
        operationId, rosterId, listKind: kind, ownerStaff: owner, actingUserSystemId: owner || uuid(),
        feedbackDigest: hash, feedbackCiphertext: 'sealed',
        items: [{ linkId: link.linkId, section: 'new', position: 0, title: 'Synthetic study', institution: 'Sample University' }],
      }));
      return { jwt, attempt, link };
    }

    test.each(['ordinary', 'test'])('%s scope opens during confirmation and respects the original selection', async kind => {
      const { jwt, attempt, link } = await feedback(kind === 'ordinary' ? 101 : 102, kind);
      expect((await verifyFeedbackToken(jwt)).items.map(i => i.request_id)).toEqual([link.requestId]);
      await store.recordSent(attempt, { statecode: 1, statuscode: 3 });
      expect(await verifyFeedbackToken(jwt)).toBeTruthy();
      if (kind === 'test') {
        await mockPool.query('UPDATE advisor_email_sends SET owner_staff = $1 WHERE operation_id = $2', [uuid(), attempt.operation_id]);
        expect(await verifyFeedbackToken(jwt)).toBeNull();
      } else {
        await mockPool.query('DELETE FROM proposal_list_advisor_picks WHERE request_id = $1', [link.requestId]);
        expect(await verifyFeedbackToken(jwt)).toBeNull();
      }
    });

    // Opt in with the port of a local production build. Route the browser's
    // API traffic to the real Next handler backed by this isolated schema.
    const port = process.env.FEEDBACK_READER_TEST_PORT;
    (port ? test : test.skip)('browser loads the pending request, opens its PDF and loses access on failure', async () => {
      const { chromium } = require('playwright');
      const { apiResolver } = require('next/dist/server/api-utils/node/api-resolver');
      const reader = require('../../pages/api/external/proposal-list/feedback/[token]');
      const { jwt, attempt } = await feedback(103, 'test');
      const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost');
        const query = { ...Object.fromEntries(url.searchParams), token: url.pathname.split('/').pop() };
        return apiResolver(req, res, query, reader, {}, false);
      });
      const browser = await chromium.launch();
      try {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const page = await browser.newPage();
        await page.route('**/api/**', async route => {
          const url = new URL(route.request().url());
          if (!url.pathname.startsWith('/api/external/proposal-list/feedback/')) return route.abort();
          url.port = String(server.address().port);
          await route.fulfill({ response: await route.fetch({ url: url.href }) });
        });
        await page.goto('http://127.0.0.1:' + Number(port) + '/external/proposal-list/feedback/' + jwt);
        const pdf = page.getByRole('link', { name: 'View staff PDF' });
        await pdf.waitFor({ timeout: 5000 });
        expect(await page.getByRole('article').innerText()).toContain('Synthetic study');
        const href = await pdf.getAttribute('href');
        const read = () => page.evaluate(async url => {
          const response = await fetch(url);
          return [response.status, await response.text()];
        }, href);
        expect(await read()).toEqual([200, 'Synthetic PDF 1003001']);
        await store.recordTerminalFailure(attempt);
        expect((await read())[0]).toBe(401);
        await page.reload();
        await page.getByText(/This link is inactive/).waitFor({ timeout: 5000 });
        expect(await page.getByRole('article').count()).toBe(0);
      } finally {
        await browser.close();
        server.close();
      }
    }, 20000);
  });

  test('only one unresolved ordinary send per advisor, across staff; test scopes are per staff member', async () => {
    const rosterId = 41;
    const first = await toSendRequested(sendInput({ rosterId }));
    expect(first.state).toBe('send_requested');
    const blocked = await toActivity(sendInput({ rosterId, actingUserSystemId: uuid() }));
    const refused = await store.recordSendRequested(blocked);
    expect(refused).toMatchObject({ row: null, conflict: 'unresolved', other: { operation_id: first.operation_id } });
    // The partial unique index stays as the backstop under the lock.
    await expect(mockPool.query("UPDATE advisor_email_sends SET state = 'send_requested' WHERE operation_id = $1", [blocked.operation_id]))
      .rejects.toThrow(/uq_advisor_email_sends_one_unresolved/);
    const ownerA = uuid();
    const ownerB = uuid();
    expect((await toSendRequested(sendInput({ rosterId, listKind: 'test', ownerStaff: ownerA }))).state).toBe('send_requested');
    expect((await toSendRequested(sendInput({ rosterId, listKind: 'test', ownerStaff: ownerB }))).state).toBe('send_requested');
    await expect(toSendRequested(sendInput({ rosterId, listKind: 'test', ownerStaff: ownerA }))).rejects.toThrow();
    const unresolved = await store.getUnresolvedSend({ cycleCode: 'J27', listKind: 'ordinary', rosterId, ownerStaff: null });
    expect(unresolved.operation_id).toBe(first.operation_id);
  });

  test('send intent waits for the advisor lock and then sees a send that went out meanwhile', async () => {
    const rosterId = 96;
    const first = await toSendRequested(sendInput({ rosterId }));
    const second = await toActivity(sendInput({ rosterId }));
    // Another connection holds the advisor lock, as the first send would while recording its intent.
    const holder = await mockPool.connect();
    await holder.query('BEGIN');
    await holder.query('SELECT pg_advisory_xact_lock(hashtext($1), 118)', [`advisor-email:J27|ordinary|${rosterId}|`]);
    let settled = false;
    const pending = store.recordSendRequested(second).then((value) => { settled = true; return value; });
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(settled).toBe(false);
    // While the lock is held the first email is confirmed, leaving the unique index.
    await store.recordSent(first, { statecode: 1, statuscode: 3 });
    await holder.query('COMMIT');
    holder.release();
    expect(await pending).toMatchObject({ row: null, conflict: 'sent_since', other: { operation_id: first.operation_id } });
    expect((await store.getSend(second.operation_id)).state).toBe('activity_created');
  });

  test('a preview prepared while another email went out is refused when it lists that email\'s proposals as new', async () => {
    const rosterId = 97;
    const link = await pickAndLink({ rosterId });
    const first = await toSendRequested(sendInput({ rosterId, items: [{ linkId: link.linkId, section: 'new', position: 0 }] }));
    await store.recordSent(first, { statecode: 1, statuscode: 3 });
    // Its history was read before the first was confirmed, so it still calls the link new; it is stored afterwards.
    const stale = await toActivity(sendInput({ rosterId, items: [{ linkId: link.linkId, section: 'new', position: 0 }] }));
    const scope = { cycleCode: 'J27', listKind: 'ordinary', rosterId, ownerStaff: null };
    expect((await store.getSentSince({ ...scope, operationId: stale.operation_id })).operation_id).toBe(first.operation_id);
    expect(await store.recordSendRequested(stale)).toMatchObject({ row: null, conflict: 'sent_since', other: { operation_id: first.operation_id } });
    // A follow-up that lists the same link as sent earlier is fine.
    const followUp = await toActivity(sendInput({ rosterId, items: [{ linkId: link.linkId, section: 'earlier', position: 0 }] }));
    expect(await store.getSentSince({ ...scope, operationId: followUp.operation_id })).toBeNull();
    expect((await store.recordSendRequested(followUp)).row.state).toBe('send_requested');
  });

  test('recordSent closes the lease; manual Mark as sent needs an expired lease and records who', async () => {
    const rosterId = 52;
    const sent = await store.recordSent(await toSendRequested(sendInput({ rosterId })), { statecode: 1, statuscode: 3 });
    expect(sent.state).toBe('sent');
    expect(sent.lease_token).toBeNull();

    const pending = await toSendRequested(sendInput({ rosterId }));
    const who = uuid();
    expect(await store.markSentManually(pending.operation_id, who)).toBeNull(); // still leased
    await mockPool.query("UPDATE advisor_email_sends SET locked_until = NOW() - INTERVAL '1 second' WHERE operation_id = $1", [pending.operation_id]);
    const resolved = await store.markSentManually(pending.operation_id, who);
    expect(resolved.state).toBe('sent');
    expect(resolved.resolved_by).toBe(who);
    expect(await store.markSentManually(pending.operation_id, who)).toBeNull(); // only once
  });

  test('cycle send state: live links with last confirmed email, ordinary and own test only', async () => {
    const owner = uuid();
    const other = uuid();
    const link = await pickAndLink({ rosterId: 63 });
    const testLink = await pickAndLink({ rosterId: 63, kind: 'test', owner });
    const otherLink = await pickAndLink({ rosterId: 63, kind: 'test', owner: other });
    const copyEmailLink = await pickAndLink({ rosterId: 63 });
    const preparedOnly = await pickAndLink({ rosterId: 63 });
    for (const [linkId, listKind, ownerStaff] of [[link.linkId, 'ordinary', null], [testLink.linkId, 'test', owner], [otherLink.linkId, 'test', other]]) {
      const requested = await toSendRequested(sendInput({ rosterId: 63, listKind, ownerStaff, items: [{ linkId, section: 'new', position: 0 }] }));
      await store.recordSent(requested);
    }
    await store.createSendWithItems(sendInput({ rosterId: 63, items: [{ linkId: preparedOnly.linkId, section: 'new', position: 0 }] }));
    const state = await store.listCycleSendState({ cycleCode: 'J27', ownerStaff: owner });
    const byId = new Map(state.links.filter((row) => row.roster_id === 63).map((row) => [row.id, row]));
    expect([...byId.keys()].sort()).toEqual([link.linkId, testLink.linkId, copyEmailLink.linkId, preparedOnly.linkId].sort());
    expect(byId.get(link.linkId).last_sent_at).not.toBeNull();
    expect(byId.get(link.linkId).pick_live).toBe(true);
    expect(byId.get(copyEmailLink.linkId)).toMatchObject({ last_sent_at: null, has_items: false });
    expect(byId.get(preparedOnly.linkId)).toMatchObject({ last_sent_at: null, has_items: true });
    expect(state.lastSent.filter((row) => row.roster_id === 63).map((row) => row.list_kind).sort()).toEqual(['ordinary', 'test']);
    // An untick revokes the link; the advisor's last email date stays.
    await mockPool.query('DELETE FROM proposal_list_advisor_picks WHERE request_id = $1', [link.requestId]);
    await mockPool.query('UPDATE advisor_proposal_links SET revoked_at = NOW() WHERE id = $1', [link.linkId]);
    const after = await store.listCycleSendState({ cycleCode: 'J27', ownerStaff: owner });
    expect(after.links.some((row) => row.id === link.linkId)).toBe(false);
    expect(after.lastSent.some((row) => row.roster_id === 63 && row.list_kind === 'ordinary')).toBe(true);
  });

  test('an email marked as sent counts as sent for its proposals', async () => {
    const link = await pickAndLink({ rosterId: 85 });
    const pending = await toSendRequested(sendInput({ rosterId: 85, items: [{ linkId: link.linkId, section: 'new', position: 0 }] }));
    const before = await store.listCycleSendState({ cycleCode: 'J27', ownerStaff: null });
    expect(before.links.find((row) => row.id === link.linkId).last_sent_at).toBeNull();
    expect(before.unresolved.some((row) => row.operation_id === pending.operation_id)).toBe(true);
    await mockPool.query("UPDATE advisor_email_sends SET locked_until = NOW() - INTERVAL '1 second' WHERE operation_id = $1", [pending.operation_id]);
    await store.markSentManually(pending.operation_id, uuid());
    const after = await store.listCycleSendState({ cycleCode: 'J27', ownerStaff: null });
    expect(after.links.find((row) => row.id === link.linkId).last_sent_at).not.toBeNull();
    expect(after.unresolved.some((row) => row.operation_id === pending.operation_id)).toBe(false);
  });

  test('listSendLinks narrows to one request and keeps another staff member\'s test links out', async () => {
    const owner = uuid();
    const mine = await pickAndLink({ rosterId: 88 });
    await pickAndLink({ rosterId: 88 });
    const otherTest = await pickAndLink({ rosterId: 89, requestId: mine.requestId, kind: 'test', owner: uuid() });
    const rows = await store.listSendLinks({ cycleCode: 'J27', ownerStaff: owner, requestId: mine.requestId });
    expect(rows.map((row) => row.id)).toEqual([mine.linkId]);
    expect(rows.some((row) => row.id === otherTest.linkId)).toBe(false);
    const cycle = await store.listSendLinks({ cycleCode: 'J27', ownerStaff: owner });
    expect(cycle.filter((row) => row.roster_id === 88)).toHaveLength(2);
  });

  test('getSentSince finds a later send of the same scope only', async () => {
    const rosterId = 74;
    const earlier = await store.createSendWithItems(sendInput({ rosterId }));
    const later = await store.recordSent(await toSendRequested(sendInput({ rosterId })));
    const scope = { cycleCode: 'J27', listKind: 'ordinary', rosterId, ownerStaff: null };
    const found = await store.getSentSince({ ...scope, operationId: earlier.operation_id });
    expect(found.operation_id).toBe(later.operation_id);
    // A preview made after that send sees nothing newer.
    const after = await store.createSendWithItems(sendInput({ rosterId }));
    expect(await store.getSentSince({ ...scope, operationId: after.operation_id })).toBeNull();
    // Another scope's send never counts.
    expect(await store.getSentSince({ ...scope, rosterId: rosterId + 1, operationId: earlier.operation_id })).toBeNull();
  });
});
