/** @jest-environment node */
// The Scored proposals reader (page data and PDF) against real Postgres rows
// and real signed tokens, with migration 132 (plan step B): courtesy/Scored
// isolation in both directions, the Scored switch, and an empty replacement
// withdrawing every Scored proposal from live links. Runs only with
// TEST_REQUEST_LEDGER_TEST_URL set (see project-local-docker-is-colima).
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
jest.mock('../../lib/external/rate-limit', () => ({ checkRateLimit: async () => ({ ok: true }), recordTokenOutcome: async () => {} }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_, fn) => fn() }));
const mockPdf = jest.fn();
jest.mock('../../lib/services/proposal-lists/list-page-service', () => ({ resolveStaffVersionPdf: (...args) => mockPdf(...args) }));

const url = process.env.TEST_REQUEST_LEDGER_TEST_URL || '';
if (url && (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) || url === process.env.POSTGRES_URL)) {
  throw new Error('Only isolated loopback PostgreSQL permitted');
}
const uuid = () => crypto.randomUUID();
const migration = (name) => fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations', name), 'utf8');
const ACTOR = uuid();
const PRODUCTION = { BOARD_DIRECTORY_READY: 'on', BOARD_SCORED_READY: 'on', VERCEL_ENV: 'production', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com' };

(url ? describe : describe.skip)('Scored reader on real Postgres (migration 132)', () => {
  let admin;
  let schema;
  let scoredHandler;
  let courtesyHandler;
  let mintScopedToken;
  const original = process.env;
  const items = (n, institution = 'School', extra = {}) => JSON.stringify([{ id: uuid(), number: n, title: 'Study ' + n, institution, pi: 'Lead', branch: 'B', group: 'G', subject: 'S', problem: null, ...extra }]);

  beforeAll(async () => {
    process.env = { ...original, EXTERNAL_LINK_SECRET: 'x'.repeat(48), ...PRODUCTION };
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    schema = `scored_reader_${uuid().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    mockPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
    await mockPool.query(migration('124_board_directory.sql'));
    await mockPool.query(migration('131_board_directory_cycles_and_email.sql'));
    await mockPool.query(migration('132_board_scored_editions.sql'));
    // A replay is safe and leaves exactly one items rule and one scope rule.
    await mockPool.query(migration('132_board_scored_editions.sql'));
    await mockPool.query('INSERT INTO board_directory_editions (scope, items, approved_by) VALUES ($1, $2, $3), ($4, $5, $3)',
      ['production:J27', items('1001'), ACTOR, 'production:J27:scored', items('3001', 'somewhere university', { recommendation: 'do-not-invite' })]);
    ({ mintScopedToken } = require('../../lib/services/external-token'));
    scoredHandler = require('../../pages/api/external/proposal-list/scored/[token]').default;
    courtesyHandler = require('../../pages/api/external/proposal-list/directory/[token]').default;
  });
  afterAll(async () => {
    process.env = original;
    if (mockPool) await mockPool.end();
    if (admin) {
      if (schema) await admin.query(`DROP SCHEMA "${schema}" CASCADE`);
      await admin.end();
    }
  });
  beforeEach(() => { process.env = { ...process.env, ...PRODUCTION }; mockPdf.mockReset(); });

  let roster = 0;
  async function issue(scope, { audience = 'board-scored', institutions = ['Somewhere University'], member = null } = {}) {
    const id = uuid();
    roster += 1;
    const rosterId = member ?? roster;
    const { jwt, hash } = await mintScopedToken({ subject: id, audience, ops: ['view_scored'], expiresAt: new Date(Date.now() + 86400000) });
    await mockPool.query(`
      INSERT INTO board_directory_links (id, scope, roster_id, recipient_name, email, institutions, token_digest, token_ciphertext, expires_at, ceiling, created_by)
      VALUES ($1, $2, $3, 'Ada', $4, $5, $6, 'sealed', NOW() + INTERVAL '1 day', NOW() + INTERVAL '2 days', $7)`,
    [id, scope, rosterId, `ada${rosterId}@example.org`, JSON.stringify(institutions), hash, ACTOR]);
    return jwt;
  }

  function call(handler, token, request) {
    const res = { statusCode: 200, body: null, headers: {} };
    res.setHeader = (k, v) => { res.headers[k] = v; };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    res.send = (body) => { res.body = body; return res; };
    res.end = () => res;
    return handler({ method: 'GET', query: request === undefined ? { token } : { token, request }, headers: {} }, res).then(() => res);
  }

  test('the two CHECKs are the expected ones after a replay', async () => {
    const { rows } = await mockPool.query(`SELECT conname FROM pg_constraint
      WHERE conrelid = 'board_directory_editions'::regclass AND contype = 'c' ORDER BY conname`);
    expect(rows.map((row) => row.conname)).toEqual(['board_directory_editions_items_shape', 'board_directory_editions_scope_shape']);
  });

  test('a Scored link opens its Scored edition, badges by roster affiliation, and reads its PDF', async () => {
    const token = await issue('production:J27:scored');
    const page = await call(scoredHandler, token);
    expect(page.statusCode).toBe(200);
    expect(page.body).toMatchObject({ kind: 'scored', cycleLabel: 'June 2027' });
    expect(page.body.items.map((item) => [item.number, item.own, item.recommendation])).toEqual([['3001', true, 'do-not-invite']]);
    mockPdf.mockResolvedValue({ buffer: Buffer.from('%PDF') });
    expect((await call(scoredHandler, token, '3001')).statusCode).toBe(200);
    expect(mockPdf).toHaveBeenCalledWith(expect.objectContaining({ requestNumber: '3001', cycleCode: 'J27' }), expect.anything());
  });

  test('a Scored edition with an item lacking its section opens neither the page nor the PDF', async () => {
    const token = await issue('production:J27:scored');
    await mockPool.query(`UPDATE board_directory_editions SET items = $1::jsonb WHERE scope = 'production:J27:scored'`, [items('3001')]);
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await call(scoredHandler, token)).statusCode).toBe(401);
    expect((await call(scoredHandler, token, '3001')).statusCode).toBe(401);
    expect(mockPdf).not.toHaveBeenCalled();
    await mockPool.query(`UPDATE board_directory_editions SET items = $1::jsonb WHERE scope = 'production:J27:scored'`,
      [items('3001', 'somewhere university', { recommendation: 'do-not-invite' })]);
    expect((await call(scoredHandler, token)).statusCode).toBe(200);
  });

  test.each([
    ['a Scored token at the courtesy reader', 'production:J27:scored', 'board-scored', 'courtesy'],
    ['a courtesy token at the Scored reader', 'production:J27', 'board-directory', 'scored'],
    ['a Scored audience on a courtesy row, at the Scored reader', 'production:J27', 'board-scored', 'scored'],
    ['a courtesy audience on a Scored row, at the courtesy reader', 'production:J27:scored', 'board-directory', 'courtesy'],
  ])('refuses %s on page data and PDF', async (_, scope, audience, reader) => {
    const token = await issue(scope, { audience });
    const handler = reader === 'scored' ? scoredHandler : courtesyHandler;
    expect((await call(handler, token)).statusCode).toBe(401);
    expect((await call(handler, token, '1001')).statusCode).toBe(401);
    expect((await call(handler, token, '3001')).statusCode).toBe(401);
    expect(mockPdf).not.toHaveBeenCalled();
  });

  test('a chair holds one All proposals link and one separate Scored link; a second Scored link is refused', async () => {
    const member = 9000;
    const courtesy = await issue('production:J27', { audience: 'board-directory', member });
    const scored = await issue('production:J27:scored', { member });
    expect((await call(courtesyHandler, courtesy)).body.items.map((item) => item.number)).toEqual(['1001']);
    expect((await call(scoredHandler, scored)).body.items.map((item) => item.number)).toEqual(['3001']);
    await expect(issue('production:J27:scored', { member })).rejects.toMatchObject({ code: '23505' });
  });

  test('the Scored switch closes Scored links only', async () => {
    const scored = await issue('production:J27:scored');
    const courtesy = await issue('production:J27', { audience: 'board-directory' });
    process.env = { ...process.env, BOARD_SCORED_READY: '' };
    expect((await call(scoredHandler, scored)).statusCode).toBe(401);
    expect((await call(courtesyHandler, courtesy)).statusCode).toBe(200);
  });

  test('an empty Scored replacement withdraws every proposal from live links at once; a courtesy edition cannot be emptied', async () => {
    const token = await issue('production:J27:scored');
    expect((await call(scoredHandler, token)).body.items).toHaveLength(1);
    await mockPool.query(`UPDATE board_directory_editions SET items = '[]'::jsonb, approved_at = clock_timestamp() WHERE scope = 'production:J27:scored'`);
    const page = await call(scoredHandler, token);
    expect(page.statusCode).toBe(200);
    expect(page.body.items).toEqual([]);
    expect((await call(scoredHandler, token, '3001')).statusCode).toBe(404);
    expect(mockPdf).not.toHaveBeenCalled();
    await expect(mockPool.query(`UPDATE board_directory_editions SET items = '[]'::jsonb WHERE scope = 'production:J27'`))
      .rejects.toMatchObject({ code: '23514' });
    await expect(mockPool.query(`UPDATE board_directory_editions SET items = '{}'::jsonb WHERE scope = 'production:J27:scored'`))
      .rejects.toMatchObject({ code: '23514' });
  });
});
