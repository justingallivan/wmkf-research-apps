/** @jest-environment node */
/**
 * PD Notes route and service (docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md):
 * Production only behind WORKBENCH_PD_NOTES_READY, the shared phase admission,
 * any mapped staff member may save, and a save compares the notes themselves
 * (a hash) with a fresh ETag on the PATCH, retried once on 412.
 */
import { sql } from '@vercel/postgres';
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
import handler, { config } from '../../pages/api/workbench/pd-notes';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { requireAppAccess } from '../../lib/utils/auth';
import { getSettingStrict } from '../../lib/services/settings-service';
import { hashNotes, PD_NOTES_MAX } from '../../lib/services/workbench/pd-notes-service';
import { pdNotesFieldReady } from '../../lib/utils/workbench-field-readiness';

jest.mock('../../lib/services/settings-service', () => ({ getSettingStrict: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), updateById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleCode: row => row?.cycleCode,
  linkedCycleExpand: () => 'cycle',
}));
jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_name, callback) => callback() }));

const requestId = '11111111-1111-4111-8111-111111111111';
const actor = '22222222-2222-4222-8222-222222222222';
const saved = '<p>Saved notes.</p>';
const mine = '<p>My <strong>new</strong> notes.</p>';
const row = (notes = saved, etag = 'W/"10"', cycleCode = 'J27') => ({
  akoya_requestid: requestId, cycleCode, _etag: etag, wmkf_pdnotes: notes,
});
const writeOptions = (etag) => ({ ifMatch: etag, actingUserSystemId: actor, noFallback: true });
const originalEnv = process.env;

async function call(method, extra = {}) {
  const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
  res.status.mockReturnValue(res);
  const req = method === 'GET'
    ? { method, query: { requestId } }
    : { method, query: {}, body: { requestId, notes: mine, format: 'html-1', baseHash: hashNotes(saved), ...extra } };
  await handler(req, res);
  return { status: res.status.mock.calls.at(-1)?.[0], body: res.json.mock.calls.at(-1)?.[0] };
}

function setting(rollout) {
  getSettingStrict.mockResolvedValue({ found: true, value: JSON.stringify(rollout), revision: 'W/"1"' });
}

beforeEach(() => {
  jest.resetAllMocks();
  sql.mockResolvedValue({ rows: [] });
  process.env = { ...originalEnv, VERCEL_ENV: 'production', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com',
    WORKBENCH_PRODUCTION_SCHEMA_READY: 'on', WORKBENCH_PHASE_RELEASE: 'on', WORKBENCH_PD_NOTES_READY: 'on',
    DYNAMICS_IMPERSONATION_ENABLED: 'true' };
  delete process.env.DYNAMICS_SANDBOX_URL;
  requireAppAccess.mockResolvedValue({ session: { user: { dynamicsSystemuserId: actor } } });
  getById.mockResolvedValue(row());
  updateById.mockResolvedValue(undefined);
  setting({ mode: 'on' });
});

afterEach(() => { process.env = originalEnv; });

describe('readiness', () => {
  test.each([
    ['the switch is unset', () => { delete process.env.WORKBENCH_PD_NOTES_READY; }],
    ['the switch is not the literal on', () => { process.env.WORKBENCH_PD_NOTES_READY = 'true'; }],
    ['the shared Production switch is unset', () => { delete process.env.WORKBENCH_PRODUCTION_SCHEMA_READY; }],
    ['a non-production deployment, even with the switch on', () => { process.env.VERCEL_ENV = 'preview'; }],
    ['a sandbox Preview', () => { process.env.VERCEL_ENV = 'preview'; process.env.DYNAMICS_URL = 'https://orgd9e66399.crm.dynamics.com'; }],
    ['Production pointed at the sandbox', () => { process.env.DYNAMICS_URL = 'https://orgd9e66399.crm.dynamics.com'; }],
    ['a mismatched settings target', () => { process.env.DYNAMICS_SANDBOX_URL = 'https://orgd9e66399.crm.dynamics.com'; }],
  ])('off, and 404 without reading or writing, when %s', async (_label, arrange) => {
    arrange();
    expect(pdNotesFieldReady()).toBe(false);
    expect((await call('GET')).status).toBe(404);
    expect((await call('POST')).status).toBe(404);
    expect(getById).not.toHaveBeenCalled();
    expect(updateById).not.toHaveBeenCalled();
  });

  test('on in Production with both switches', () => {
    expect(pdNotesFieldReady()).toBe(true);
  });

  test('404 when the phase rollout is off', async () => {
    setting({ mode: 'off' });
    expect((await call('GET')).status).toBe(404);
    expect(getById).not.toHaveBeenCalled();
  });
});

describe('route guards', () => {
  test('405 for other methods', async () => {
    const res = { status: jest.fn(), json: jest.fn(), setHeader: jest.fn() };
    res.status.mockReturnValue(res);
    await handler({ method: 'PUT', query: {} }, res);
    expect(res.status).toHaveBeenCalledWith(405);
  });

  test('requires Reviewers app access and stops when it is denied', async () => {
    requireAppAccess.mockResolvedValue(null);
    await call('GET');
    expect(requireAppAccess).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'reviewers');
    expect(getById).not.toHaveBeenCalled();
  });

  test('a non-GUID request id is refused', async () => {
    const res = { status: jest.fn(), json: jest.fn() };
    res.status.mockReturnValue(res);
    await handler({ method: 'GET', query: { requestId: 'nope' } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(getById).not.toHaveBeenCalled();
  });

  test('an unmapped actor cannot save (403)', async () => {
    requireAppAccess.mockResolvedValue({ session: { user: {} } });
    expect((await call('POST')).status).toBe(403);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('impersonation off refuses the save (503)', async () => {
    process.env.DYNAMICS_IMPERSONATION_ENABLED = 'false';
    expect((await call('POST')).status).toBe(503);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('an old editor format is stale_format, not a notes conflict', async () => {
    const result = await call('POST', { format: 'markers-1' });
    expect(result).toEqual({ status: 409, body: { error: expect.any(String), code: 'stale_format' } });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('100,000 characters are accepted and 100,001 refused', async () => {
    const at = `<p>${'a'.repeat(PD_NOTES_MAX - 7)}</p>`;
    expect(at.length).toBe(PD_NOTES_MAX);
    expect((await call('POST', { notes: at })).status).toBe(200);
    const over = `<p>${'a'.repeat(PD_NOTES_MAX - 6)}</p>`;
    expect((await call('POST', { notes: over })).status).toBe(400);
  });

  test('non-canonical HTML is refused', async () => {
    expect((await call('POST', { notes: '<div>raw</div>' })).status).toBe(400);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a malformed base hash is refused', async () => {
    expect((await call('POST', { baseHash: 'abc' })).status).toBe(400);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('the body parser accepts a full CJK note, even with every character JSON-escaped', async () => {
    const { Readable } = require('stream');
    const { parseBody } = require('next/dist/server/api-utils/node/parse-body');
    const notes = `<p>${'漢'.repeat(PD_NOTES_MAX - 7)}</p>`;
    const plain = JSON.stringify({ requestId, notes, format: 'html-1', baseHash: hashNotes(saved) });
    const escaped = plain.replace(/漢/g, '\\u6f22');
    for (const text of [plain, escaped]) {
      const req = Object.assign(Readable.from([Buffer.from(text, 'utf8')]), { headers: { 'content-type': 'application/json' } });
      const parsed = await parseBody(req, config.api.bodyParser.sizeLimit);
      expect(parsed.notes.length).toBe(PD_NOTES_MAX);
    }
    expect(Buffer.byteLength(escaped)).toBeGreaterThan(512 * 1024);
  });
});

describe('read', () => {
  test('returns the stored notes and their hash', async () => {
    expect(await call('GET')).toEqual({ status: 200, body: { notes: saved, savedAt: null, notesHash: hashNotes(saved) } });
  });

  test('empty notes read as an empty string', async () => {
    getById.mockResolvedValue(row(null));
    expect((await call('GET')).body).toEqual({ notes: '', savedAt: null, notesHash: hashNotes('') });
  });

  test.each([['an older cycle', 'D26'], ['a missing cycle link', undefined]])('%s is not found', async (_label, cycleCode) => {
    getById.mockResolvedValue({ ...row(), cycleCode });
    expect((await call('GET')).status).toBe(404);
  });

  test('a later J-cycle is in scope', async () => {
    getById.mockResolvedValue(row(saved, 'W/"10"', 'J28'));
    expect((await call('GET')).status).toBe(200);
  });

  test('selects only the notes column', async () => {
    await call('GET');
    expect(getById).toHaveBeenCalledWith(requestId, { select: 'akoya_requestid,wmkf_pdnotes', expand: 'cycle' });
  });
});

describe('save', () => {
  test('any mapped staff member saves with the fresh ETag, and gets the new base', async () => {
    getById.mockResolvedValue(row(saved, 'W/"99"'));
    const result = await call('POST', { actor: 'spoofed' });
    expect(result).toEqual({ status: 200, body: { success: true, notes: mine, savedAt: null, notesHash: hashNotes(mine) } });
    expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_pdnotes: mine }, writeOptions('W/"99"'));
  });

  // Both save orders on the request page. Assessment first: the request's ETag moved
  // (W/"10" -> W/"11") but the notes did not, so the notes save goes through; the editor
  // never sends an ETag. Notes first: the assessment save is refused and keeps its drafts
  // (tests/unit/workbench-assessment-form.test.js, "keeps drafts on conflict").
  test('an assessment saved after the notes were opened does not block the notes save', async () => {
    getById.mockResolvedValue(row(saved, 'W/"11"'));
    const result = await call('POST');
    expect(result.status).toBe(200);
    expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_pdnotes: mine }, writeOptions('W/"11"'));
  });

  test('cleared notes are written as null and return the empty hash', async () => {
    const result = await call('POST', { notes: '' });
    expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_pdnotes: null }, writeOptions('W/"10"'));
    expect(result.body.notesHash).toBe(hashNotes(''));
  });

  test('notes changed by someone else: notes_changed, no write', async () => {
    getById.mockResolvedValue(row('<p>Theirs.</p>'));
    const result = await call('POST');
    expect(result).toEqual({ status: 409, body: { error: 'Someone else changed the PD Notes.', code: 'notes_changed' } });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('already equal to the proposed notes: success with no write (a repeated POST)', async () => {
    getById.mockResolvedValue(row(mine));
    const result = await call('POST', { baseHash: hashNotes('<p>Anything older.</p>') });
    expect(result.status).toBe(200);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a 412 is retried once on a fresh read and ETag', async () => {
    getById.mockResolvedValueOnce(row(saved, 'W/"10"')).mockResolvedValueOnce(row(saved, 'W/"11"'));
    updateById.mockRejectedValueOnce(Object.assign(new Error('changed'), { status: 412 })).mockResolvedValueOnce(undefined);
    expect((await call('POST')).status).toBe(200);
    expect(updateById).toHaveBeenNthCalledWith(1, requestId, { wmkf_pdnotes: mine }, writeOptions('W/"10"'));
    expect(updateById).toHaveBeenNthCalledWith(2, requestId, { wmkf_pdnotes: mine }, writeOptions('W/"11"'));
  });

  test('two 412s: busy', async () => {
    updateById.mockRejectedValue(Object.assign(new Error('changed'), { status: 412 }));
    const result = await call('POST');
    expect(result).toEqual({ status: 409, body: { error: 'The request is being updated. Try again.', code: 'busy' } });
    expect(updateById).toHaveBeenCalledTimes(2);
  });

  test('a 412 then the notes changed: notes_changed on the retry, no second write', async () => {
    getById.mockResolvedValueOnce(row(saved, 'W/"10"')).mockResolvedValueOnce(row('<p>Theirs.</p>', 'W/"11"'));
    updateById.mockRejectedValueOnce(Object.assign(new Error('changed'), { status: 412 }));
    expect((await call('POST')).body.code).toBe('notes_changed');
    expect(updateById).toHaveBeenCalledTimes(1);
  });

  test('admission withdrawn after a first 412: 404 and no second write', async () => {
    getSettingStrict
      .mockResolvedValueOnce({ found: true, value: JSON.stringify({ mode: 'on' }), revision: 'W/"1"' })
      .mockResolvedValueOnce({ found: true, value: JSON.stringify({ mode: 'on' }), revision: 'W/"1"' })
      .mockResolvedValue({ found: true, value: JSON.stringify({ mode: 'off' }), revision: 'W/"2"' });
    updateById.mockRejectedValueOnce(Object.assign(new Error('changed'), { status: 412 }));
    expect((await call('POST')).status).toBe(404);
    expect(updateById).toHaveBeenCalledTimes(1);
  });

  test.each([['missing', undefined], ['malformed', '*'], ['strong', '"10"']])('a %s ETag: no write', async (_label, etag) => {
    getById.mockResolvedValue({ ...row(), _etag: etag });
    expect((await call('POST')).status).toBe(500);
    expect(updateById).not.toHaveBeenCalled();
  });

  test('an older cycle cannot be saved', async () => {
    getById.mockResolvedValue({ ...row(), cycleCode: 'D26' });
    expect((await call('POST')).status).toBe(404);
    expect(updateById).not.toHaveBeenCalled();
  });
});

describe('staff only', () => {
  test('only the PD Notes service names the column, so no packet, list or prompt read selects it', () => {
    const { execSync } = require('child_process');
    const hits = execSync("grep -rlE 'wmkf_pdnotes|wmkf_PdNotes' lib pages shared || true", { cwd: require('path').resolve(__dirname, '../..') })
      .toString().trim().split('\n').filter(Boolean).sort();
    expect(hits).toEqual([
      'lib/dataverse/schema/wave44-j27-pd-notes/akoya_request.json',
      'lib/services/workbench/pd-notes-service.js',
      'lib/utils/workbench-field-readiness.js',
    ]);
  });
});

test('a repeated POST returns the existing fingerprint and matching date without another PATCH', async () => {
  getById.mockResolvedValue(row(mine));
  sql.mockResolvedValue({ rows: [{ value_hash: hashNotes(mine), saved_at: date }] });
  expect(await call('POST')).toEqual({ status: 200, body: { success: true, notes: mine, savedAt: date, notesHash: hashNotes(mine) } });
  expect(updateById).not.toHaveBeenCalled();
  expect(sql).toHaveBeenCalledTimes(1);
  expect(sql.mock.calls[0][0].join('?')).toMatch(/SELECT/);
});

const date = '2026-12-10T01:30:00.000Z';
test('GET dates only matching content and POST dates the successful retry once', async () => {
  sql.mockResolvedValue({ rows: [{ value_hash: hashNotes(saved), saved_at: date }] });
  expect((await call('GET')).body.savedAt).toBe(date);
  getById.mockResolvedValueOnce(row(mine));
  expect((await call('GET')).body.savedAt).toBeNull();
  sql.mockClear();
  updateById.mockRejectedValueOnce({ status: 412 });
  expect((await call('POST')).body.savedAt).toBe(date);
  expect(sql).toHaveBeenCalledTimes(1);
  expect(sql.mock.invocationCallOrder[0]).toBeGreaterThan(updateById.mock.invocationCallOrder[1]);
  expect(sql.mock.calls[0].slice(1)).toEqual(['wmkf.crm.dynamics.com', requestId, 'pd-notes', actor, hashNotes(mine)]);
});

test('missing ledger never retries the PATCH, fails a read or logs staff text', async () => {
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  sql.mockRejectedValue(Object.assign(new Error(mine), { code: '42P01', status: 412 }));
  expect(await call('GET')).toMatchObject({ status: 200, body: { savedAt: null } });
  expect(await call('POST')).toMatchObject({ status: 200, body: { savedAt: null, success: true } });
  expect(updateById).toHaveBeenCalledTimes(1);
  expect(log).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(log.mock.calls)).not.toContain(mine);
  log.mockRestore();
});
