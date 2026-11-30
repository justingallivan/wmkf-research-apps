/** @jest-environment node */
import { readRequestNarratives, saveRequestNarratives } from '../../lib/services/workbench/request-narratives-service';
import { getById, updateById } from '../../lib/dataverse/adapters/grant-request';
import { getUserRole } from '../../lib/utils/auth';
import { resolvePreviewReadOnly } from '../../lib/services/workbench/preview-read-only';
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), updateById: jest.fn() }));
jest.mock('../../lib/utils/auth', () => ({ getUserRole: jest.fn() }));
jest.mock('../../lib/services/workbench/preview-read-only', () => ({ resolvePreviewReadOnly: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleExpand: () => 'cycle-expand',
  linkedCycleCode: r => r?.wmkf_GrantCycle?.wmkf_cyclecode ?? null,
}));
jest.mock('../../lib/services/workbench/program-scope-service', () => ({ resolveDiscoveryScope: jest.fn() }));
import { resolveDiscoveryScope } from '../../lib/services/workbench/program-scope-service';
const researchProgram = '99999999-9999-4999-8999-999999999999';
const requestId = '11111111-1111-1111-1111-111111111111';
const callerSystemId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const input = { requestId, callerSystemId, profileId: 7, version: 'W/"123"', changes: { lay_abstract: 'Edited by staff' } };
const row = { akoya_requestid: requestId, _wmkf_programdirector_value: callerSystemId.toUpperCase(),
  _etag: input.version, wmkf_layabstract: 'From Power Automate', wmkf_initialassessment: 'Keep this human edit',
  wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } };
const originalImpersonation = process.env.DYNAMICS_IMPERSONATION_ENABLED;
afterAll(() => { if (originalImpersonation === undefined) delete process.env.DYNAMICS_IMPERSONATION_ENABLED; else process.env.DYNAMICS_IMPERSONATION_ENABLED = originalImpersonation; });
beforeEach(() => {
  process.env.DYNAMICS_IMPERSONATION_ENABLED = 'true'; jest.resetAllMocks();
  getById.mockResolvedValue({ ...row }); getUserRole.mockResolvedValue('read_only');
  resolveDiscoveryScope.mockResolvedValue({ readinessOnlyProgramIds: [researchProgram] });
});
test('reads Executive Summary under the stable API key without writing or generating', async () => {
  expect(await readRequestNarratives(input)).toMatchObject({ lay_abstract: row.wmkf_layabstract,
    version: input.version, canEdit: true });
  expect(updateById).not.toHaveBeenCalled();
});
test('saves only supplied changed fields, with concrete ETag and trusted actor', async () => {
  await saveRequestNarratives(input);
  expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_layabstract: 'Edited by staff' },
    { ifMatch: input.version, actingUserSystemId: callerSystemId, noFallback: true });
});
test('Executive Summary persists and reads back verbatim, including Unicode/newlines', async () => {
  updateById.mockImplementation(async (_, patch) => Object.assign(row, patch));
  const changes = { lay_abstract: '  A\nβ  ' };
  await saveRequestNarratives({ ...input, changes });
  getById.mockResolvedValue(row);
  expect(await readRequestNarratives(input)).toMatchObject(changes);
});
test.each(['', null])('intentional clearing writes null: %s', async value => {
  await saveRequestNarratives({ ...input, changes: { lay_abstract: value } });
  expect(updateById.mock.calls[0][1]).toEqual({ wmkf_layabstract: null });
});
test('unchanged save skips writes', async () => {
  await saveRequestNarratives({ ...input, changes: { lay_abstract: row.wmkf_layabstract } });
  expect(updateById).not.toHaveBeenCalled();
});
test.each([{}, [], null, { other: 'bad' }, { lay_abstract: 4 }, { lay_abstract: {} }, { lay_abstract: 'x'.repeat(100001) }])('rejects malformed changes %#', async changes => {
  await expect(saveRequestNarratives({ ...input, changes })).rejects.toMatchObject({ httpStatus: 400 });
  expect(updateById).not.toHaveBeenCalled();
});
test.each(['*', '', null, 'W/"x"'])('rejects non-concrete version %s', async version => {
  await expect(saveRequestNarratives({ ...input, version })).rejects.toMatchObject({ httpStatus: 400 });
  expect(updateById).not.toHaveBeenCalled();
});
test('rejects stale form and racing PATCH, without retry', async () => {
  await expect(saveRequestNarratives({ ...input, version: 'W/"122"' })).rejects.toMatchObject({ httpStatus: 409 });
  expect(updateById).not.toHaveBeenCalled();
  updateById.mockRejectedValue({ status: 412 });
  await expect(saveRequestNarratives(input)).rejects.toMatchObject({ httpStatus: 409 });
  expect(updateById).toHaveBeenCalledTimes(1);
});
test('ordinary staff may read but cannot write another PD request; linked superuser may', async () => {
  getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: null });
  expect(await readRequestNarratives(input)).toMatchObject({ canEdit: false });
  await expect(saveRequestNarratives(input)).rejects.toMatchObject({ httpStatus: 403 });
  getUserRole.mockResolvedValue('superuser');
  await expect(saveRequestNarratives(input)).resolves.toMatchObject({ success: true });
});
test('missing actor and read-only preview cannot write even as superuser', async () => {
  getUserRole.mockResolvedValue('superuser');
  await expect(saveRequestNarratives({ ...input, callerSystemId: null })).rejects.toMatchObject({ httpStatus: 403 });
  resolvePreviewReadOnly.mockReturnValue(true);
  await expect(saveRequestNarratives(input)).rejects.toMatchObject({ httpStatus: 403 });
  expect(updateById).not.toHaveBeenCalled();
});
test('successful PATCH is not followed by a fallible service read', async () => {
  await saveRequestNarratives(input);
  expect(getById).toHaveBeenCalledTimes(1);
});
test('missing request and invalid identifiers fail closed', async () => {
  await expect(readRequestNarratives({ ...input, requestId: 'bad' })).rejects.toMatchObject({ httpStatus: 400 });
  getById.mockResolvedValue(null);
  await expect(saveRequestNarratives(input)).rejects.toMatchObject({ httpStatus: 404 });
});

test('disabled impersonation cannot silently attribute a staff save to the service principal', async () => {
  delete process.env.DYNAMICS_IMPERSONATION_ENABLED;
  expect(await readRequestNarratives(input)).toMatchObject({ canEdit: false });
  await expect(saveRequestNarratives(input)).rejects.toMatchObject({ httpStatus: 403 });
  expect(updateById).not.toHaveBeenCalled();
});

 test('a request outside the one-page scope selects only the Executive Summary column; sibling and renamed keys cannot be written', async () => {
  const result = await readRequestNarratives(input);
  expect(result).not.toHaveProperty('initial_assessment');
  expect(getById).toHaveBeenCalledWith(requestId, { select: 'akoya_requestid,_wmkf_programdirector_value,_wmkf_grantprogram_value,wmkf_layabstract', expand: 'cycle-expand' });
  for (const changes of [{ initial_assessment: 'no' }, { executive_summary: 'no' }, { wmkf_layabstract: 'no' }]) {
    await expect(saveRequestNarratives({ ...input, changes })).rejects.toMatchObject({ httpStatus: 400 });
  }
  expect(updateById).not.toHaveBeenCalled();
});
test('preserves the existing 100000-character manual editing contract', async () => {
  const value = 'x'.repeat(100000);
  await saveRequestNarratives({ ...input, changes: { lay_abstract: value } });
  expect(updateById.mock.calls[0][1]).toEqual({ wmkf_layabstract: value });
});

// One-page fields (docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md).
const j27Row = { ...row, _wmkf_grantprogram_value: researchProgram.toUpperCase(), wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } };
const onePageRow = { akoya_requestid: requestId, _etag: input.version, wmkf_ai_methodologysummary: 'Claude methods', wmkf_ai_teaminfo: 'PI first' };
const useJ27 = (extra = onePageRow) => getById.mockImplementation(async (_id, { select }) => (
  select.includes('wmkf_ai_methodologysummary') ? (extra instanceof Error ? Promise.reject(extra) : { ...extra }) : { ...j27Row }));

describe('one-page fields', () => {
  test('a 2027 Research request reads Methodology and Personnel in a separate read', async () => {
    useJ27();
    expect(await readRequestNarratives(input)).toMatchObject({ onePage: 'available', lay_abstract: j27Row.wmkf_layabstract,
      methodology: 'Claude methods', personnel: 'PI first', version: input.version });
    expect(getById).toHaveBeenNthCalledWith(2, requestId, { select: 'akoya_requestid,wmkf_ai_methodologysummary,wmkf_ai_teaminfo' });
  });

  test.each([
    ['a 2027 request in another program', { _wmkf_grantprogram_value: '88888888-8888-4888-8888-888888888888' }],
    ['a request with no program', { _wmkf_grantprogram_value: null }],
    ['a pre-2027 request', { wmkf_GrantCycle: { wmkf_cyclecode: 'D26' } }],
    ['a request with no cycle', { wmkf_GrantCycle: null }],
  ])('%s is out of scope: no second read, and one-page writes are refused', async (_label, override) => {
    getById.mockResolvedValue({ ...j27Row, ...override });
    expect(await readRequestNarratives(input)).toMatchObject({ onePage: 'off' });
    expect(getById).toHaveBeenCalledTimes(1);
    await expect(saveRequestNarratives({ ...input, changes: { methodology: 'Edited' } })).rejects.toMatchObject({ httpStatus: 400 });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('an unreadable program catalog fails closed', async () => {
    useJ27();
    resolveDiscoveryScope.mockRejectedValue(new Error('catalog down'));
    expect(await readRequestNarratives(input)).toMatchObject({ onePage: 'off' });
    resolveDiscoveryScope.mockResolvedValue({ readinessOnlyProgramIds: [] });
    await expect(saveRequestNarratives({ ...input, changes: { personnel: 'Edited' } })).rejects.toMatchObject({ httpStatus: 400 });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a missing one-page column keeps the Executive Summary readable and saveable, and refuses one-page writes', async () => {
    useJ27(Object.assign(new Error('column missing'), { status: 400 }));
    expect(await readRequestNarratives(input)).toMatchObject({ onePage: 'unavailable', lay_abstract: j27Row.wmkf_layabstract, version: input.version });
    await saveRequestNarratives(input);
    expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_layabstract: 'Edited by staff' }, expect.any(Object));
    updateById.mockClear();
    await expect(saveRequestNarratives({ ...input, changes: { methodology: 'Edited' } })).rejects.toMatchObject({ httpStatus: 503 });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('saves only the changed one-page fields, conditionally and as the staff member', async () => {
    useJ27();
    await saveRequestNarratives({ ...input, changes: { lay_abstract: j27Row.wmkf_layabstract, methodology: 'PD methods', personnel: 'PI first' } });
    expect(updateById).toHaveBeenCalledWith(requestId, { wmkf_ai_methodologysummary: 'PD methods' },
      { ifMatch: input.version, actingUserSystemId: callerSystemId, noFallback: true });
  });

  test('text over the word target saves; text over the column maximum is refused before any read', async () => {
    useJ27();
    await saveRequestNarratives({ ...input, changes: { methodology: 'word '.repeat(500) } });
    expect(updateById).toHaveBeenCalledTimes(1);
    getById.mockClear(); updateById.mockClear();
    await expect(saveRequestNarratives({ ...input, changes: { personnel: 'x'.repeat(1000001) } }))
      .rejects.toMatchObject({ httpStatus: 400, message: expect.stringContaining('Personnel is longer than the field can store') });
    expect(getById).not.toHaveBeenCalled();
    expect(updateById).not.toHaveBeenCalled();
  });

  test('a change between the two reads is a conflict on save and withholds the version on read', async () => {
    useJ27({ ...onePageRow, _etag: 'W/"124"' });
    expect(await readRequestNarratives(input)).toMatchObject({ onePage: 'available', version: null });
    await expect(saveRequestNarratives({ ...input, changes: { methodology: 'Edited' } })).rejects.toMatchObject({ httpStatus: 409 });
    expect(updateById).not.toHaveBeenCalled();
  });

  test('another PD cannot edit the one-page fields; a linked superuser can', async () => {
    useJ27();
    getById.mockImplementation(async (_id, { select }) => (select.includes('wmkf_ai_methodologysummary')
      ? { ...onePageRow } : { ...j27Row, _wmkf_programdirector_value: null }));
    await expect(saveRequestNarratives({ ...input, changes: { methodology: 'Edited' } })).rejects.toMatchObject({ httpStatus: 403 });
    getUserRole.mockResolvedValue('superuser');
    await saveRequestNarratives({ ...input, changes: { methodology: 'Edited' } });
    expect(updateById).toHaveBeenCalledTimes(1);
  });
});

test.each([['a pre-2027 request', { wmkf_cyclecode: 'D26' }], ['a request with no cycle', null]])(
  '%s has no request text: cycleScope false, no one-page read, and saves are refused', async (_label, cycle) => {
    getById.mockResolvedValue({ ...row, wmkf_GrantCycle: cycle });
    expect(await readRequestNarratives(input)).toMatchObject({ cycleScope: false, onePage: 'off' });
    expect(getById).toHaveBeenCalledTimes(1);
    getUserRole.mockResolvedValue('superuser');
    await expect(saveRequestNarratives(input)).rejects.toMatchObject({ httpStatus: 400 });
    expect(updateById).not.toHaveBeenCalled();
  });
test('a 2027 request outside Research keeps the Executive Summary alone', async () => {
  expect(await readRequestNarratives(input)).toMatchObject({ cycleScope: true, onePage: 'off', lay_abstract: expect.any(String) });
});
