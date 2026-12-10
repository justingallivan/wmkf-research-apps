/** @jest-environment node */
/**
 * pages/api/workbench/triage-meeting — the manifest close's route contract (slice 2b):
 * start and resume dispatch, a resume carries nothing but its run id, the retired
 * #714 action is unknown, and the close needs staff-attributed saves.
 */
jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: jest.fn((_label, fn) => fn()) }));
jest.mock('../../lib/utils/workbench-phase-release', () => ({ workbenchPhaseReleaseAdmitted: () => true }));
jest.mock('../../lib/services/workbench/preview-read-only', () => ({ resolvePreviewReadOnly: () => false }));
jest.mock('../../lib/services/workbench/triage-meeting-service', () => ({
  getMeetingState: jest.fn(), getMeetingVersion: jest.fn(), moveProposal: jest.fn(), takeOverMeeting: jest.fn(),
  startClose: jest.fn(async () => ({ runId: 'r', finished: true })),
  resumeClose: jest.fn(async () => ({ runId: 'r', finished: true })),
}));

import { requireAppAccess } from '../../lib/utils/auth';
import { getMeetingState, getMeetingVersion, resumeClose, startClose } from '../../lib/services/workbench/triage-meeting-service';
import handler, { config } from '../../pages/api/workbench/triage-meeting';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const RUN = '22222222-2222-4222-8222-222222222222';
const call = async (body) => {
  const res = { statusCode: 200, body: null, setHeader() {} };
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (b) => { res.body = b; return res; };
  await handler({ method: 'POST', body }, res);
  return res;
};

beforeEach(() => {
  jest.clearAllMocks();
  process.env.DYNAMICS_IMPERSONATION_ENABLED = 'true';
  requireAppAccess.mockResolvedValue({ session: { user: { dynamicsSystemuserId: ACTOR, name: 'Driver' } } });
});

test.each([RUN, null])('a start forwards the reviewed run %s', async (replacesRunId) => {
  const confirmed = [{ requestId: RUN, key: 'abababababababab' }];
  const res = await call({ action: 'close-run', cycleCode: 'J27', kind: 'about-50', scope: 'real', replacesRunId, confirmed });
  expect(res.statusCode).toBe(200);
  expect(startClose).toHaveBeenCalledWith({ cycleCode: 'J27', kind: 'about-50', scope: 'real', replacesRunId, confirmed, actor: ACTOR, actorName: 'Driver', profileId: null });
  expect(resumeClose).not.toHaveBeenCalled();
});

test('the final close receives the session\'s app profile, never one from the body', async () => {
  requireAppAccess.mockResolvedValue({ profileId: 42, session: { user: { dynamicsSystemuserId: ACTOR, name: 'Driver' } } });
  await call({ action: 'close-run', cycleCode: 'J27', kind: 'final', scope: 'real', replacesRunId: null, confirmed: [], profileId: 7 });
  expect(startClose).toHaveBeenCalledWith(expect.objectContaining({ kind: 'final', profileId: 42 }));
  await call({ action: 'close-run', cycleCode: 'J27', runId: RUN });
  expect(resumeClose).toHaveBeenCalledWith(expect.objectContaining({ profileId: 42 }));
});

test.each([undefined, 'invalid', 42])('a start rejects invalid or missing replacesRunId %s', async (replacesRunId) => {
  expect((await call({ action: 'close-run', cycleCode: 'J27', kind: 'ordinary', scope: 'real', confirmed: [], replacesRunId })).statusCode).toBe(400);
  expect(startClose).not.toHaveBeenCalled();
});

test('a resume sends only its run id; anything else is refused before the service runs', async () => {
  expect((await call({ action: 'close-run', cycleCode: 'J27', runId: RUN })).statusCode).toBe(200);
  expect(resumeClose).toHaveBeenCalledWith({ cycleCode: 'J27', runId: RUN, actor: ACTOR, actorName: 'Driver', profileId: null });
  for (const extra of [{ kind: 'ordinary' }, { scope: 'rehearsal' }, { confirmed: [] }, { replacesRunId: null }]) {
    expect((await call({ action: 'close-run', cycleCode: 'J27', runId: RUN, ...extra })).statusCode).toBe(400);
  }
  expect(resumeClose).toHaveBeenCalledTimes(1);
  expect(startClose).not.toHaveBeenCalled();
});

test('the retired scoped batch action is unknown, and the close needs staff-attributed saves', async () => {
  expect((await call({ action: 'close-scoped-batch', cycleCode: 'J27', scope: 'real', confirmed: [] })).statusCode).toBe(400);
  process.env.DYNAMICS_IMPERSONATION_ENABLED = 'false';
  expect((await call({ action: 'close-run', cycleCode: 'J27', kind: 'ordinary', scope: 'real', confirmed: [] })).statusCode).toBe(503);
  expect(startClose).not.toHaveBeenCalled();
});

test('the route allows 300 seconds per invocation', () => {
  expect(config.maxDuration).toBe(300);
});

describe('pdNotesReady on the meeting GET (PD Notes, D92)', () => {
  const saved = process.env;
  const get = async (query) => {
    const res = { statusCode: 200, body: null, setHeader() {} };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (b) => { res.body = b; return res; };
    await handler({ method: 'GET', query }, res);
    return res;
  };
  beforeEach(() => {
    process.env = { ...saved, VERCEL_ENV: 'production', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com',
      WORKBENCH_PRODUCTION_SCHEMA_READY: 'on' };
    getMeetingState.mockResolvedValue({ cycleCode: 'J27', version: '1::', rows: [{ requestId: RUN, notes: '' }] });
    getMeetingVersion.mockResolvedValue('1::');
  });
  afterEach(() => { process.env = saved; });

  test.each([['on', true], [undefined, false], ['yes', false]])('switch %s: pdNotesReady %s, the service state otherwise unchanged', async (value, ready) => {
    if (value === undefined) delete process.env.WORKBENCH_PD_NOTES_READY; else process.env.WORKBENCH_PD_NOTES_READY = value;
    const res = await get({ cycleCode: 'J27' });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ cycleCode: 'J27', version: '1::', rows: [{ requestId: RUN, notes: '' }], readOnly: false, pdNotesReady: ready });
  });

  test('the version poll carries only the version', async () => {
    process.env.WORKBENCH_PD_NOTES_READY = 'on';
    const res = await get({ cycleCode: 'J27', versionOnly: '1' });
    expect(res.body).toEqual({ version: '1::' });
    expect(getMeetingState).not.toHaveBeenCalled();
  });
});
