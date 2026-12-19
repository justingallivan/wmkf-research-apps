/** @jest-environment node */
// The courtesy reader (page data and PDF) against real Postgres rows and real
// signed tokens, after migration 131 removed the environment-literal scope
// filter (plan step A, "Verifying a link"). Runs only with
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
const PRODUCTION = { BOARD_DIRECTORY_READY: 'on', VERCEL_ENV: 'production', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com' };
const SANDBOX = { BOARD_DIRECTORY_READY: 'on', VERCEL_ENV: 'preview', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };

(url ? describe : describe.skip)('courtesy reader on real Postgres (migration 131)', () => {
  let admin;
  let schema;
  let handler;
  let mintScopedToken;
  const original = process.env;

  beforeAll(async () => {
    process.env = { ...original, EXTERNAL_LINK_SECRET: 'x'.repeat(48), ...PRODUCTION };
    admin = new pg.Client({ connectionString: url });
    await admin.connect();
    schema = `directory_reader_${uuid().replaceAll('-', '')}`;
    await admin.query(`CREATE SCHEMA "${schema}"`);
    mockPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}` });
    await mockPool.query(migration('124_board_directory.sql'));
    await mockPool.query(migration('131_board_directory_cycles_and_email.sql'));
    const items = (n) => JSON.stringify([{ id: uuid(), number: n, title: 'Study ' + n, institution: 'School', pi: 'Lead', branch: 'B', group: 'G', subject: 'S', problem: null }]);
    for (const [scope, n] of [['production:J27', '1001'], ['production:D27', '2001'], ['production:J27:scored', '3001'], ['sandbox:J27', '4001'], ['production:J26', '5001']]) {
      // production:J26 matches the CHECK but no reader may accept it.
      await mockPool.query('INSERT INTO board_directory_editions (scope, items, approved_by) VALUES ($1, $2, $3)', [scope, items(n), ACTOR]);
    }
    ({ mintScopedToken } = require('../../lib/services/external-token'));
    handler = require('../../pages/api/external/proposal-list/directory/[token]').default;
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
  async function issue(scope, { audience = 'board-directory', subject = null, revoked = false } = {}) {
    const id = uuid();
    roster += 1;
    const { jwt, hash } = await mintScopedToken({ subject: subject || id, audience, ops: ['view_directory'], expiresAt: new Date(Date.now() + 86400000) });
    await mockPool.query(`
      INSERT INTO board_directory_links (id, scope, roster_id, recipient_name, email, institutions, token_digest, token_ciphertext, expires_at, ceiling, created_by, revoked_at)
      VALUES ($1, $2, $3, 'Ada', $4, '["School"]', $5, 'sealed', NOW() + INTERVAL '1 day', NOW() + INTERVAL '2 days', $6, $7)`,
    [id, scope, roster, `ada${roster}@example.org`, hash, ACTOR, revoked ? new Date() : null]);
    return jwt;
  }

  function call(token, request) {
    const res = { statusCode: 200, body: null, headers: {} };
    res.setHeader = (k, v) => { res.headers[k] = v; };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    res.send = (body) => { res.body = body; return res; };
    res.end = () => res;
    return handler({ method: 'GET', query: request === undefined ? { token } : { token, request }, headers: {} }, res).then(() => res);
  }

  test('an existing June 2027 courtesy link still opens, with its PDF read for June 2027', async () => {
    const token = await issue('production:J27');
    const page = await call(token);
    expect(page.statusCode).toBe(200);
    expect(page.body).toMatchObject({ name: 'Ada', cycleLabel: 'June 2027' });
    expect(page.body.items.map((item) => item.number)).toEqual(['1001']);
    expect(page.body.items[0].own).toBe(true);
    mockPdf.mockResolvedValue({ buffer: Buffer.from('%PDF') });
    expect((await call(token, '1001')).statusCode).toBe(200);
    expect(mockPdf).toHaveBeenCalledWith(expect.objectContaining({ requestNumber: '1001', cycleCode: 'J27' }), expect.anything());
    mockPdf.mockReset();
    expect((await call(token, '2001')).statusCode).toBe(404);
    expect(mockPdf).not.toHaveBeenCalled();
  });

  test('a later-cycle link opens its own edition and reads PDFs for its own cycle', async () => {
    const token = await issue('production:D27');
    const page = await call(token);
    expect(page.body).toMatchObject({ cycleLabel: 'December 2027' });
    expect(page.body.items.map((item) => item.number)).toEqual(['2001']);
    mockPdf.mockResolvedValue({ buffer: Buffer.from('%PDF') });
    await call(token, '2001');
    expect(mockPdf).toHaveBeenCalledWith(expect.objectContaining({ cycleCode: 'D27' }), expect.anything());
  });

  test.each([
    ['a Scored scope', 'production:J27:scored', {}],
    ['a cycle before June 2027', 'production:J26', {}],
    ['another audience', 'production:J27', { audience: 'board-scored' }],
    ['a subject that is not the link', 'production:J27', { subject: 'someone-else' }],
    ['a revoked link', 'production:J27', { revoked: true }],
  ])('refuses %s on page data and PDF', async (_, scope, options) => {
    const token = await issue(scope, options);
    expect((await call(token)).statusCode).toBe(401);
    expect((await call(token, '1001')).statusCode).toBe(401);
    expect(mockPdf).not.toHaveBeenCalled();
  });

  test('environments do not cross: a sandbox link fails in Production and a Production link fails in a Preview', async () => {
    const sandboxToken = await issue('sandbox:J27');
    expect((await call(sandboxToken)).statusCode).toBe(401);
    const productionToken = await issue('production:J27');
    process.env = { ...process.env, ...SANDBOX };
    expect((await call(productionToken)).statusCode).toBe(401);
    const page = await call(sandboxToken);
    expect(page.statusCode).toBe(200);
    expect(page.body.items.map((item) => item.number)).toEqual(['4001']);
  });

  test('switched off: nothing opens', async () => {
    const token = await issue('production:J27');
    process.env = { ...process.env, BOARD_DIRECTORY_READY: '' };
    expect((await call(token)).statusCode).toBe(401);
  });
});
