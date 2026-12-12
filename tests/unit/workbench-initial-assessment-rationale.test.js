/** @jest-environment node */

import { getMetadataBatch } from '../../lib/dataverse/adapters/metadata';
jest.mock('../../lib/dataverse/adapters/metadata', () => ({ getMetadataBatch: jest.fn() }));
import handler from '../../pages/api/workbench/initial-assessment-rationale';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { getUserRole, requireAppAccess } from '../../lib/utils/auth';
import { getTriageRecommendation, saveTriageRecommendation } from '../../lib/services/workbench/triage-recommendation-service';
import { ServiceHttpError } from '../../lib/services/service-http-error';

// The phase rollout setting (phase-admission.js): absent, which outside Production means on.
jest.mock('../../lib/services/settings-service', () => ({ getSettingStrict: jest.fn(async () => ({ found: false, value: null, revision: null })) }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  getById: jest.fn(), updateById: jest.fn(),
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleCode: row => row?.cycleCode,
  linkedCycleExpand: () => 'cycle',
}));
jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn(), getUserRole: jest.fn() }));
jest.mock('../../lib/services/workbench/triage-recommendation-service', () => ({
  getTriageRecommendation: jest.fn(), saveTriageRecommendation: jest.fn(),
}));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn(async () => ({ rows: [] })) }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_name, callback) => callback() }));

const requestId = '11111111-1111-4111-8111-111111111111';
const actor = '22222222-2222-4222-8222-222222222222';
const version = 'W/"123"';
const body = { requestId, version, format: 'html-1', rationale: '<p>Staff rationale.</p>' };
const row = { akoya_requestid: requestId, cycleCode: 'J27', _etag: version, _wmkf_programdirector_value: actor.toUpperCase(), wmkf_phaseistatus: 100000004 };
const originalEnv = process.env;

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...originalEnv, INITIAL_RATIONALE_SCHEMA_READY: 'on', VERCEL_ENV: 'preview', DYNAMICS_IMPERSONATION_ENABLED: 'true', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };
  requireAppAccess.mockResolvedValue({ profileId: 7, session: { user: { dynamicsSystemuserId: actor } } });
  getUserRole.mockResolvedValue('read_only');
  getById.mockResolvedValue(row);
});

afterEach(() => { process.env = originalEnv; });

test('the lead PD saves the rationale as themselves; a body actor is ignored', async () => {
  const res = response();
  await handler({ method: 'POST', body: { ...body, actor: 'spoofed' } }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(requireAppAccess).toHaveBeenCalledWith(expect.anything(), res, 'reviewers');
  expect(updateById).toHaveBeenCalledWith(requestId, {
    wmkf_initialassessmentrationale: body.rationale,
  }, { ifMatch: version, actingUserSystemId: actor, noFallback: true });
});

test('another staff member cannot edit the rationale; a linked superuser can (owner, 2026-11-29)', async () => {
  getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: null });
  const refused = response();
  await handler({ method: 'POST', body }, refused);
  expect(refused.status).toHaveBeenCalledWith(403);
  expect(updateById).not.toHaveBeenCalled();
  getUserRole.mockResolvedValue('superuser');
  const allowed = response();
  await handler({ method: 'POST', body }, allowed);
  expect(getUserRole).toHaveBeenCalledWith(7);
  expect(allowed.status).toHaveBeenCalledWith(200);
  expect(updateById).toHaveBeenCalledTimes(1);
});

test('the reader returns the saved rationale', async () => {
  getById.mockResolvedValue({ ...row, wmkf_initialassessmentrationale: body.rationale });
  const res = response();
  await handler({ method: 'GET', query: { requestId } }, res);
  expect(res.json).toHaveBeenCalledWith({ rationale: body.rationale, version });
});

test('production-backed Preview rejects direct saves before any Dataverse access', async () => {
  process.env.DYNAMICS_URL = 'https://wmkf.crm.dynamics.com';
  const res = response();
  await handler({ method: 'POST', body }, res);
  expect(res.status).toHaveBeenCalledWith(404);
  expect(getById).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
});

test.each([
  ['an earlier cycle', { cycleCode: 'D26' }, 404],
  ['a stale request version', { _etag: 'W/"124"' }, 409],
])('refuses %s without writing', async (_label, override, status) => {
  getById.mockResolvedValue({ ...row, ...override });
  const res = response();
  await handler({ method: 'POST', body }, res);
  expect(res.status).toHaveBeenCalledWith(status);
  expect(updateById).not.toHaveBeenCalled();
});

test('a row changed during save returns conflict without a retry', async () => {
  updateById.mockRejectedValue({ status: 412 });
  const res = response();
  await handler({ method: 'POST', body }, res);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(updateById).toHaveBeenCalledTimes(1);
});

test('saving fails closed if staff attribution is disabled', async () => {
  delete process.env.DYNAMICS_IMPERSONATION_ENABLED;
  const res = response();
  await handler({ method: 'POST', body }, res);
  expect(res.status).toHaveBeenCalledWith(503);
  expect(updateById).not.toHaveBeenCalled();
});

test('saving the same rationale with a current version succeeds without another write', async () => {
  getById.mockResolvedValue({ ...row, wmkf_initialassessmentrationale: body.rationale });
  const res = response();
  await handler({ method: 'POST', body }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(updateById).not.toHaveBeenCalled();
});

test('unprovisioned schema and production deployment refuse access before Dataverse', async () => {
  delete process.env.INITIAL_RATIONALE_SCHEMA_READY;
  const res = response();
  await handler({ method: 'GET', query: { requestId } }, res);
  process.env.INITIAL_RATIONALE_SCHEMA_READY = 'on';
  process.env.VERCEL_ENV = 'production';
  await handler({ method: 'POST', body }, res);
  expect(res.status.mock.calls).toEqual([[404], [404]]);
  expect(getById).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
});

// The step belongs to every cycle from J27 on, not to the cycle named J27.
test.each(['D27', 'J28'])('a later cycle (%s) is read like J27', async (cycleCode) => {
  getById.mockResolvedValue({ ...row, cycleCode });
  const res = response();
  await handler({ method: 'GET', query: { requestId } }, res);
  expect(res.status).not.toHaveBeenCalledWith(404);
  expect(res.json).toHaveBeenCalled();
});


test('Not Scored mode preserves notes and uses the mapped session actor', async () => {
  getById.mockResolvedValue({ ...row, wmkf_phaseistatus: 100000005, wmkf_declinereason: 682090000, wmkf_denialnotes: 'Keep me' });
  getMetadataBatch.mockResolvedValue([{ OptionSet: { Options: [{ Value: 682090003, Label: { LocalizedLabels: [{ LanguageCode: 1033, Label: 'Continuation/incremental' }] } }] } }, { MaxLength: 2000 }]);
  const res = response();
  await handler({ method: 'POST', body: { requestId, version, mode: 'not-scored', reason: 682090003, actor: 'spoofed' } }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_declinereason: 682090003 }, { ifMatch: version, actingUserSystemId: actor, noFallback: true });
});
test('unknown editor modes fail without writing', async () => {
  const res = response();
  await handler({ method: 'POST', body: { ...body, mode: 'unknown' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(updateById).not.toHaveBeenCalled();
});

// Codex review (Session 717): the default rationale mode follows the same status rule.
test.each([null, 100000000, 100000005])('the default rationale mode refuses status %s without a write', async (status) => {
  getUserRole.mockResolvedValue('superuser');
  getById.mockResolvedValue({ ...row, wmkf_phaseistatus: status });
  const res = response();
  await handler({ method: 'POST', body }, res);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(updateById).not.toHaveBeenCalled();
});
test('combined assessment saves the rationale with the session actor, never the status', async () => {
  getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: actor, wmkf_phaseistatus: 100000004, wmkf_denialnotes: 'Preserve notes' });
  const res = response();
  await handler({ method: 'POST', body: { ...body, mode: 'assessment', actor: 'spoofed' } }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(updateById).toHaveBeenCalledTimes(1);
  expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_initialassessmentrationale: body.rationale },
    { ifMatch: version, actingUserSystemId: actor, noFallback: true });
});
// Slice 2b (Q9): the triage meeting close is the only writer of Scored / Not Scored.
test.each([null, 100000004, 100000005])('combined assessment refuses a superuser decision at status %s without writing', async (status) => {
  getUserRole.mockResolvedValue('superuser');
  getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: actor, wmkf_phaseistatus: status });
  for (const decision of ['yes', 'no', 'unknown']) {
    const res = response();
    await handler({ method: 'POST', body: { ...body, mode: 'assessment', decision } }, res);
    expect(res.status).toHaveBeenCalledWith(400);
  }
  expect(updateById).not.toHaveBeenCalled();
});
test('combined assessment GET reports the recorded status and which editors apply', async () => {
  getById.mockResolvedValue({ ...row, wmkf_phaseistatus: 707510006 });
  getMetadataBatch.mockResolvedValue([{ OptionSet: { Options: [] } }, { MaxLength: 2000 }]);
  const res = response();
  await handler({ method: 'GET', query: { requestId, mode: 'assessment' } }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ status: 'chairs-no', rationaleEditable: true, reasonEditable: true, closedAt: null, savedAt: null }));
  expect(res.json.mock.calls[0][0]).not.toHaveProperty('canDecide');
});
test('combined assessment validates version before entering its service', async () => {
  const res = response();
  await handler({ method: 'POST', body: { ...body, mode: 'assessment', version: '*' } }, res);
  expect(res.status).toHaveBeenCalledWith(400); expect(updateById).not.toHaveBeenCalled();
});

describe('recommendation mode (Postgres only, D83 slice 1)', () => {
  const saved = { recommendation: 'triage', reason: 682090001, notes: '', updatedAt: null };

  test('GET passes the session actor and runs without staff attribution enabled', async () => {
    delete process.env.DYNAMICS_IMPERSONATION_ENABLED;
    getTriageRecommendation.mockResolvedValue({ canRecommend: true, recommendation: null });
    const res = response();
    await handler({ method: 'GET', query: { requestId, mode: 'recommendation' } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(getTriageRecommendation).toHaveBeenCalledWith({ requestId, actor });
    expect(res.json).toHaveBeenCalledWith({ canRecommend: true, recommendation: null });
  });

  test('GET without a mapped staff identity reads with a null actor', async () => {
    requireAppAccess.mockResolvedValue({ profileId: 7, session: { user: {} } });
    getTriageRecommendation.mockResolvedValue({ canRecommend: false, recommendation: null });
    const res = response();
    await handler({ method: 'GET', query: { requestId, mode: 'recommendation' } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(getTriageRecommendation).toHaveBeenCalledWith({ requestId, actor: null });
  });

  test('POST saves as the session actor (body actor ignored) without the impersonation gate or Dataverse writes', async () => {
    delete process.env.DYNAMICS_IMPERSONATION_ENABLED;
    saveTriageRecommendation.mockResolvedValue(saved);
    const res = response();
    await handler({ method: 'POST', body: { requestId, mode: 'recommendation', recommendation: 'triage', reason: 682090001, notes: '', actor: 'spoofed' } }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(saveTriageRecommendation).toHaveBeenCalledWith({
      requestId, actor, recommendation: 'triage', reason: 682090001, notes: '', beforeWrite: expect.any(Function),
    });
    expect(res.json).toHaveBeenCalledWith({ success: true, recommendation: saved });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('POST passes a beforeWrite that re-runs admission: resolves while admitted, 404s once admission turns false', async () => {
    let outcomes;
    saveTriageRecommendation.mockImplementation(async ({ beforeWrite }) => {
      const stillAdmitted = await beforeWrite().then(() => 'ok');
      delete process.env.INITIAL_RATIONALE_SCHEMA_READY;
      const revoked = await beforeWrite().catch(error => error);
      outcomes = { stillAdmitted, revoked };
      throw revoked;
    });
    const res = response();
    await handler({ method: 'POST', body: { requestId, mode: 'recommendation', recommendation: 'save' } }, res);
    expect(outcomes.stillAdmitted).toBe('ok');
    expect(outcomes.revoked).toMatchObject({ httpStatus: 404, message: 'Staff rationale is unavailable.' });
    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ error: 'Staff rationale is unavailable.' });
  });

  test('POST requires a mapped staff identity', async () => {
    requireAppAccess.mockResolvedValue({ profileId: 7, session: { user: {} } });
    const res = response();
    await handler({ method: 'POST', body: { requestId, mode: 'recommendation', recommendation: 'save' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(saveTriageRecommendation).not.toHaveBeenCalled();
  });

  test('POST relays the service status (non-lead 403)', async () => {
    saveTriageRecommendation.mockRejectedValue(new ServiceHttpError('Only the lead Program Director can recommend for this proposal.', { httpStatus: 403 }));
    const res = response();
    await handler({ method: 'POST', body: { requestId, mode: 'recommendation', recommendation: 'save' } }, res);
    expect(res.status).toHaveBeenCalledWith(403);
  });
});
test.each(['assessment', 'rationale'])('rejects an unversioned rationale edit in %s mode', async mode => {
  const res = response();
  await handler({ method: 'POST', body: { ...body, mode, format: undefined } }, res);
  expect(res.status).toHaveBeenCalledWith(409);
  if (mode === 'rationale') expect(res.json).toHaveBeenCalledWith({ error: expect.any(String) });
  expect(updateById).not.toHaveBeenCalled();
});
test.each(['assessment', 'rationale'])('round-trips formatted rationale through %s POST and GET', async mode => {
  const rationale = '<p><em>Quercus alba</em>, ThF<sup>+</sup> &amp; H<sub>2</sub>O.</p>';
  let stored = { ...row, wmkf_phaseistatus: 100000004 };
  getById.mockImplementation(async () => stored);
  getMetadataBatch.mockResolvedValue([{ OptionSet: { Options: [] } }, { MaxLength: 2000 }]);
  updateById.mockImplementation(async (_id, patch) => { stored = { ...stored, ...patch, _etag: 'W/"124"' }; });
  const write = response();
  await handler({ method: 'POST', body: { ...body, mode, rationale } }, write);
  expect(write.status).toHaveBeenCalledWith(200);
  expect(stored.wmkf_initialassessmentrationale).toBe(rationale);
  const read = response();
  await handler({ method: 'GET', query: { requestId, mode } }, read);
  expect(read.json).toHaveBeenCalledWith(expect.objectContaining({ rationale, version: 'W/"124"' }));
});

test.each([
  ['version', { version: 'W/"122"' }],
  ['format', { format: undefined }],
  ['status', {}],
  ['412', {}],
])('assessment %s conflict returns a specific code', async (kind, overrides) => {
  if (kind === 'status') getById.mockResolvedValue({ ...row, wmkf_phaseistatus: null });
  if (kind === '412') updateById.mockRejectedValue({ status: 412 });
  const res = response();
  await handler({ method: 'POST', body: { ...body, mode: 'assessment', ...overrides } }, res);
  expect(res.status).toHaveBeenCalledWith(409);
  const code = { version: 'version_changed', format: 'stale_format', status: 'status_changed', 412: 'version_changed' }[kind];
  expect(res.json).toHaveBeenCalledWith({ error: expect.any(String), code });
});
