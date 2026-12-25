/** @jest-environment node */
import { sql } from '@vercel/postgres';
import { hasTrustedDalContext } from '../../lib/dataverse/core/context';
import { getById } from '../../lib/dataverse/adapters/grant-request';
import { findById } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { findCandidateBySuggestionAnchor } from '../../lib/services/reviewer-roster-store';
import { phaseRouteAdmitted, resolvePhaseAdmission } from '../../lib/services/workbench/phase-admission';
import { resolveReviewerBindCapability } from '../../lib/services/test-requests/synthetic-reviewer-capability';
import { authorizeReviewerRequestMutation } from '../../lib/services/reviewer-request-authorization';
import { captureFindCitations, loadReviewerEvidence, readReviewerEvidence, recordReviewerEvidence } from '../../lib/services/workbench/reviewer-scientific-evidence';

jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ hasTrustedDalContext: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleExpand: () => 'cycle', linkedCycleCode: row => row.cycle,
}));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  findById: jest.fn(), APPLICANT_DISPOSITION_MAP: { recommended: 100000000 },
}));
jest.mock('../../lib/services/reviewer-roster-store', () => ({ findCandidateBySuggestionAnchor: jest.fn() }));
jest.mock('../../lib/services/workbench/phase-admission', () => ({
  resolvePhaseAdmission: jest.fn(), phaseRouteAdmitted: jest.fn(),
}));
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability', () => ({ resolveReviewerBindCapability: jest.fn() }));
jest.mock('../../lib/services/reviewer-request-authorization', () => ({ authorizeReviewerRequestMutation: jest.fn() }));

const id = n => '11111111-1111-4111-8111-11111111111' + n;
const access = { profileId: 7, session: { user: { profileId: 7, dynamicsSystemuserId: id(1) } } };
const target = { requestId: id(2), suggestionId: id(3), reviewerId: id(4) };
const saved = {
  wmkf_appreviewersuggestionid: id(3), _wmkf_request_value: id(2), _wmkf_potentialreviewer_value: id(4),
  wmkf_applicantdisposition: null, wmkf_selected: true, _etag: 'v1',
};
const capability = {
  kind: 'synthetic', requestState: { kind: 'synthetic', runId: id(5) },
  person: { statecode: 0, _etag: 'p1', wmkf_potentialreviewersid: id(4) },
};
const publication = { title: 'Thermal transport', year: 2025, authors: ['Maya Chen'], attribution: 'ORCID work list' };
const input = {
  ...target, workId: 'DOI:10.1234/ABC', decision: 'confirmed', expectedRevision: 0,
  publication: { ...publication, email: 'private@example.org', fit: 'Strong', conflict: true },
  actorId: id(9), runId: id(9),
};
const env = process.env;
beforeEach(() => {
  jest.resetAllMocks();
  process.env = { ...env, VERCEL_ENV: 'development', J27_REVIEWER_EVIDENCE: 'on',
    DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };
  hasTrustedDalContext.mockReturnValue(true);
  getById.mockResolvedValue({ akoya_requestid: id(2), cycle: 'J27' });
  resolvePhaseAdmission.mockResolvedValue(true);
  resolveReviewerBindCapability.mockResolvedValue(capability);
  findById.mockResolvedValue(saved);
  sql.mockResolvedValue({ rows: [] });
});
afterEach(() => { process.env = env; });

test.each([
  ['disabled', () => delete process.env.J27_REVIEWER_EVIDENCE],
  ['preview', () => { process.env.VERCEL_ENV = 'preview'; }],
  ['production', () => { process.env.VERCEL_ENV = 'production'; }],
  ['production build', () => { process.env.NODE_ENV = 'production'; }],
  ['unknown host', () => { process.env.DYNAMICS_URL = 'https://unknown.invalid'; }],
  ['untrusted context', () => hasTrustedDalContext.mockReturnValue(false)],
  ['wrong cycle', () => getById.mockResolvedValue({ akoya_requestid: id(2), cycle: 'D26' })],
  ['phase disabled', () => resolvePhaseAdmission.mockResolvedValue(false)],
  ['ordinary person', () => resolveReviewerBindCapability.mockResolvedValue({ kind: 'ordinary' })],
  ['invalid run', () => resolveReviewerBindCapability.mockResolvedValue({ ...capability, requestState: { kind: 'unknown' } })],
  ['excluded', () => findById.mockResolvedValue({ ...saved, wmkf_applicantdisposition: 100000001 })],
  ['missing disposition', () => findById.mockResolvedValue({ ...saved, wmkf_applicantdisposition: undefined })],
  ['removed', () => findById.mockResolvedValue({ ...saved, wmkf_selected: false })],
  ['no version', () => findById.mockResolvedValue({ ...saved, _etag: null })],
  ['other request', () => findById.mockResolvedValue({ ...saved, _wmkf_request_value: id(9) })],
  ['other reviewer', () => findById.mockResolvedValue({ ...saved, _wmkf_potentialreviewer_value: id(9) })],
  ['other suggestion', () => findById.mockResolvedValue({ ...saved, wmkf_appreviewersuggestionid: id(9) })],
])('refuses %s before SQL', async (_, setup) => {
  setup();
  await expect(readReviewerEvidence(access, target)).rejects.toThrow();
  expect(sql).not.toHaveBeenCalled();
});

test('unauthenticated or bypassed sessions cannot read evidence', async () => {
  for (const actor of [null, { ...access, profileId: 9 }, { ...access, session: { ...access.session, authBypassed: true } }]) {
    await expect(readReviewerEvidence(actor, target)).rejects.toThrow();
  }
  expect(sql).not.toHaveBeenCalled();
});

test('scopes writes to trusted actor and binding, strips unrelated fields and rejects competing revisions', async () => {
  const { bindingHash } = await readReviewerEvidence(access, target);
  expect(authorizeReviewerRequestMutation).not.toHaveBeenCalled();
  sql.mockResolvedValueOnce({ rows: [{ revision: 1 }] });
  await expect(recordReviewerEvidence(access, { ...input, bindingHash })).resolves.toEqual({ workId: 'doi:10.1234/abc', revision: 1 });
  expect(authorizeReviewerRequestMutation).toHaveBeenCalledWith({ profileId: 7, callerSystemId: id(1), requestIds: [id(2)] });
  const [, ...params] = sql.mock.calls[1];
  expect(params).toEqual(expect.arrayContaining([id(1), id(2), id(3), id(4), id(5), JSON.stringify(publication)]));
  expect(params).not.toContain(id(9));
  await expect(recordReviewerEvidence(access, { ...input, bindingHash })).rejects.toMatchObject({ httpStatus: 409 });
});

test('lost authority, restored suggestion, changed person or test run invalidate writes', async () => {
  const { bindingHash } = await readReviewerEvidence(access, target);
  const write = () => recordReviewerEvidence(access, { ...input, bindingHash });
  authorizeReviewerRequestMutation.mockRejectedValueOnce(new Error('denied'));
  await expect(write()).rejects.toThrow('denied');
  findById.mockResolvedValueOnce({ ...saved, _etag: 'restored' });
  await expect(write()).rejects.toMatchObject({ httpStatus: 409 });
  resolveReviewerBindCapability.mockResolvedValueOnce({ ...capability, person: { ...capability.person, _etag: 'p2' } });
  await expect(write()).rejects.toMatchObject({ httpStatus: 409 });
  resolveReviewerBindCapability.mockResolvedValueOnce({ ...capability, requestState: { kind: 'synthetic', runId: id(6) } });
  await expect(write()).rejects.toMatchObject({ httpStatus: 409 });
  expect(sql).toHaveBeenCalledTimes(1);
});

test('withdrawn and stale versions do not disclose prior content', async () => {
  sql.mockResolvedValueOnce({ rows: [
    { work_id: 'pmid:1', revision: 2, current_binding: true, decision: 'withdrawn', publication },
    { work_id: 'pmid:2', revision: 1, current_binding: false, decision: 'confirmed', publication },
  ] });
  const { works } = await readReviewerEvidence(access, target);
  expect(works).toMatchObject([{ status: 'withdrawn', publication: null }, { status: 'stale', publication: null }]);
});

test.each([{ expectedRevision: -1 }, { decision: 'Strong' }, { workId: 'url:unknown' },
  { publication: { ...publication, authors: [] } }, { decision: 'withdrawn' }])('rejects invalid work %#', async bad => {
  await expect(recordReviewerEvidence(access, { ...input, ...bad })).rejects.toMatchObject({ httpStatus: 400 });
  expect(sql).not.toHaveBeenCalled();
});

test('Find candidates are uncredited and never follow a reassigned roster key', async () => {
  const works = captureFindCitations(id(4), id(3), [{ ...publication, doi: '10.1234/ABC', email: 'secret' }], []);
  const roster = { rosterStatus: 'saved', potentialReviewerId: id(4), scientificCitations: works };
  findCandidateBySuggestionAnchor.mockResolvedValue(roster);
  const data = await loadReviewerEvidence(access, target);
  expect(data.works).toEqual([]);
  expect(data.suggestions).toEqual([{
    source: 'Find', workId: 'doi:10.1234/abc', authors: publication.authors,
    title: publication.title, year: publication.year,
  }]);
  works.reviewerId = id(9);
  expect((await loadReviewerEvidence(access, target)).suggestions).toEqual([]);
  works.reviewerId = id(4);
  works.suggestionId = id(8);
  expect((await loadReviewerEvidence(access, target)).suggestions).toEqual([]);
});

test.each(['confirmed', 'stale', 'withdrawn', 'foreign run', 'no access', 'other cycle', 'disabled rollout', 'already withdrawn here'])(
  'prior evidence · %s', async condition => {
    const prior = { request_id: id(6), suggestion_id: id(7), synthetic_run_id: id(8) };
    const work = { work_id: 'pmid:123', current_binding: condition !== 'stale', revision: 1,
      decision: condition === 'withdrawn' ? 'withdrawn' : 'confirmed',
      publication: { ...publication, abstract: 'private', fit: 'Strong' } };
    sql.mockResolvedValueOnce({ rows: condition === 'already withdrawn here'
      ? [{ ...work, decision: 'withdrawn', publication: null }] : [] })
      .mockResolvedValueOnce({ rows: [prior] }).mockResolvedValueOnce({ rows: [work] });
    phaseRouteAdmitted.mockResolvedValue(condition !== 'disabled rollout');
    getById.mockImplementation(async request => ({ akoya_requestid: request,
      cycle: request === id(2) ? 'J27' : condition === 'other cycle' ? 'D25' : 'D26' }));
    findById.mockImplementation(async suggestion => suggestion === id(3) ? saved : {
      ...saved, wmkf_appreviewersuggestionid: id(7), _wmkf_request_value: id(6),
    });
    resolveReviewerBindCapability.mockImplementation(async ({ requestId }) => requestId === id(2)
      ? capability : { ...capability, requestState: {
        kind: 'synthetic', runId: condition === 'foreign run' ? id(9) : id(8),
      } });
    if (condition === 'no access') authorizeReviewerRequestMutation.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('denied'));
    const { suggestions } = await loadReviewerEvidence(access, { ...target, includeHistory: 'yes' });
    expect(authorizeReviewerRequestMutation.mock.calls.map(([a]) => a.requestIds)).toEqual([[id(2)], [id(6)]]);
    expect(suggestions).toEqual(condition === 'confirmed' ? [{
      source: 'D26', sourceReceipt: expect.stringMatching(/^[a-f0-9]{64}$/), workId: 'pmid:123', title: publication.title, authors: publication.authors, year: publication.year,
    }] : []);
  },
);

test('mid-read removal invalidates the entire response', async () => {
  findById.mockResolvedValueOnce(saved).mockResolvedValueOnce({ ...saved, wmkf_selected: false });
  await expect(loadReviewerEvidence(access, target)).rejects.toMatchObject({ httpStatus: 403 });
});

test('withdrawn or inaccessible earlier work cannot be reconfirmed using an old receipt', async () => {
  const { bindingHash } = await readReviewerEvidence(access, target);
  await expect(recordReviewerEvidence(access, { ...input, bindingHash, sourceReceipt: 'old' }))
    .rejects.toMatchObject({ httpStatus: 409 });
  expect(sql.mock.calls.some(([segments]) => segments.join('').includes('INSERT INTO'))).toBe(false);
});
