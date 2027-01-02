/** @jest-environment node */
import { withEvidenceDatabase } from '../fixtures/reviewer-evidence-database';
import { changeFit, readFit } from '../../lib/services/workbench/reviewer-fit';
import { sql } from '@vercel/postgres';
import { hasTrustedDalContext } from '../../lib/dataverse/core/context';
import { getById } from '../../lib/dataverse/adapters/grant-request';
import { findById } from '../../lib/dataverse/adapters/reviewer-suggestion';
import { findCandidateBySuggestionAnchor } from '../../lib/services/reviewer-roster-store';
import { phaseRouteAdmitted, loadPhaseAdmission } from '../../lib/services/workbench/phase-admission';
import { resolveReviewerBindCapability } from '../../lib/services/test-requests/synthetic-reviewer-capability';
import { authorizeReviewerRequestMutation } from '../../lib/services/reviewer-request-authorization';
import { captureFindCitations, loadReviewerEvidence, readReviewerEvidence, recordReviewerEvidence } from '../../lib/services/workbench/reviewer-scientific-evidence';

jest.mock('../../lib/services/workbench/reviewer-fit-fixture', () => ({
  ...jest.requireActual('../../lib/services/workbench/reviewer-fit-fixture'),
  fixtureBinding: require('node:crypto').createHash('sha256').update(JSON.stringify(
    [5, 2, 3, 4].map(n => '11111111-1111-4111-8111-11111111111' + n),
  )).digest('hex'),
}));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ hasTrustedDalContext: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleExpand: () => 'cycle', linkedCycleCode: row => row.cycle,
}));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  findByRequest: jest.fn(), findById: jest.fn(), APPLICANT_DISPOSITION_MAP: { recommended: 100000000 },
}));
jest.mock('../../lib/services/reviewer-roster-store', () => ({ findCandidateBySuggestionAnchor: jest.fn() }));
jest.mock('../../lib/services/workbench/phase-admission', () => ({
  loadPhaseAdmission: jest.fn(), phaseRouteAdmitted: jest.fn(),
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
  loadPhaseAdmission.mockReset().mockResolvedValue(() => true);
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
  ['phase disabled', () => loadPhaseAdmission.mockResolvedValue(Object.assign(() => false, { diagnose: () => 'off' }))],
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
  const works = captureFindCitations(id(4), id(3), [{ ...publication, doi: '10.1234/ABC', email: 'secret' }], [], null,
    { run: id(5), request: id(2), person: capability.person });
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
      .mockResolvedValueOnce({ rows: [prior] })
      .mockImplementationOnce(parts => ({ rows: parts.join('').includes('reviewer_find_citations') ? [] : [work] }));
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

test('missing earlier work cannot be reconfirmed using an old receipt', async () => {
  const { bindingHash } = await readReviewerEvidence(access, target);
  await expect(recordReviewerEvidence(access, { ...input, bindingHash, sourceReceipt: 'old' }))
    .rejects.toMatchObject({ httpStatus: 409 });
  expect(sql.mock.calls.some(([segments]) => segments.join('').includes('INSERT INTO'))).toBe(false);
});

test('sparse enrichment keeps citations only for the original reviewer and suggestion', () => {
  const old = captureFindCitations(id(4), id(3), [{ ...publication, pmid: '123' }], []);
  expect(captureFindCitations(id(4), id(3), [], [], old)).toEqual(old);
  expect(captureFindCitations(id(4), id(8), [], [], old).works).toEqual([]);
  expect(captureFindCitations(id(8), id(3), [], [], old).works).toEqual([]);
});

test('history failures are distinguishable from no publications', async () => {
  sql.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [
    { request_id: id(6), suggestion_id: id(7), synthetic_run_id: id(8) },
  ] });
  authorizeReviewerRequestMutation.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('timeout'));
  const result = await loadReviewerEvidence(access, { ...target, includeHistory: 'yes' });
  expect(result).toMatchObject({ historyIncomplete: true, suggestions: [] });
});

test('migration 134 enforces competing revisions, identity and cross-cycle receipt history', () => withEvidenceDatabase(async query => {
    const { bindingHash } = await readReviewerEvidence(access, target);
    const submit = () => recordReviewerEvidence(access, { ...input, bindingHash });
    const results = await Promise.allSettled([submit(), submit()]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find(r => r.status === 'rejected').reason.httpStatus).toBe(409);
    findById.mockResolvedValue({ ...saved, _etag: 'v2' });
    resolveReviewerBindCapability.mockResolvedValue({ ...capability, person: { ...capability.person, _etag: 'p2' } });
    const current = await readReviewerEvidence(access, target);
    expect(current.bindingHash).not.toBe(bindingHash);
    expect(current.works[0]).toMatchObject({ status: 'confirmed', publication });
    resolveReviewerBindCapability.mockResolvedValue({ ...capability, person: { ...capability.person, wmkf_name: 'Other' } });
    expect((await readReviewerEvidence(access, target)).works[0]).toMatchObject({ status: 'stale', publication: null });

    // Put seven other J27 bindings ahead of an eligible D26 source.
    resolveReviewerBindCapability.mockResolvedValue(capability);
    const source = { requestId: id(8), suggestionId: id(9), reviewerId: target.reviewerId };
    let historical = false;
    getById.mockImplementation(async request => ({
      akoya_requestid: request, cycle: historical && request === source.requestId ? 'D26' : 'J27',
    }));
    phaseRouteAdmitted.mockResolvedValue(true);
    findById.mockImplementation(async suggestion => suggestion === source.suggestionId
      ? { ...saved, _wmkf_request_value: source.requestId, wmkf_appreviewersuggestionid: suggestion }
      : saved);
    const sourceBinding = await readReviewerEvidence(access, source);
    const seed = { ...input, ...source, workId: 'pmid:765', bindingHash: sourceBinding.bindingHash };
    await recordReviewerEvidence(access, seed);
    await query(`INSERT INTO reviewer_scientific_evidence
      SELECT target_host, synthetic_run_id, ('00000000-1111-4111-8111-11111111111' || n)::uuid,
        suggestion_id, reviewer_id, binding_hash, work_id, revision, decision, publication, actor_id, recorded_at
      FROM reviewer_scientific_evidence CROSS JOIN generate_series(1, 7) n WHERE request_id=$1`, [source.requestId]);
    historical = true;
    const history = () => loadReviewerEvidence(access, { ...target, includeHistory: 'yes' });
    const first = await history();
    expect(first.suggestions).toHaveLength(1);
    const original = first.suggestions[0];
    expect(original).toMatchObject({ source: 'D26', workId: seed.workId });
    expect(original).not.toHaveProperty('request');
    const imported = { ...input, workId: seed.workId, bindingHash: first.bindingHash, sourceReceipt: original.sourceReceipt };
    await expect(recordReviewerEvidence(access, {
      ...imported, publication: { ...publication, title: 'Unrelated' },
    })).rejects.toMatchObject({ httpStatus: 409 });
    // Simulate a withdrawal in the archive, then a new verification.
    const revise = (revision, decision) => query(`INSERT INTO reviewer_scientific_evidence
      SELECT target_host, synthetic_run_id, request_id, suggestion_id, reviewer_id, binding_hash, work_id,
        $1, $2, CASE WHEN $2 = 'confirmed' THEN publication END, actor_id, now()
      FROM reviewer_scientific_evidence WHERE request_id=$3 AND revision=1`, [revision, decision, source.requestId]);
    await revise(2, 'withdrawn');
    await expect(recordReviewerEvidence(access, imported)).rejects.toMatchObject({ httpStatus: 409 });
    await revise(3, 'confirmed');
    const { sourceReceipt } = (await history()).suggestions[0];
    expect(sourceReceipt).not.toEqual(original.sourceReceipt);
    await recordReviewerEvidence(access, { ...imported, sourceReceipt });
    await recordReviewerEvidence(access, {
      ...imported, sourceReceipt: undefined, expectedRevision: 1, publication: { ...publication, year: 2024 },
    });
    const corrected = (await history()).works.find(w => w.workId === seed.workId);
    expect(corrected.publication.reconfirmedFrom).toEqual({ cycle: 'D26', receipt: sourceReceipt, edited: true });
}), 30000);

test('migration 135 freezes only confirmed work and preserves original ratings across PD edits', () =>
  withEvidenceDatabase(async query => {
    await query(require('fs').readFileSync('lib/db/migrations/135_reviewer_fit_history.sql', 'utf8'), null);
    resolveReviewerBindCapability.mockResolvedValue({
      ...capability, person: { ...capability.person, wmkf_name: ' TEST · Evidence Retest' },
    });
    const { bindingHash } = await readReviewerEvidence(access, target);
    const works = [
      ['doi:10.0000/stage1-fictional', 'Synthetic study of heat transport', 2024],
      ['doi:10.0000/new-find', 'Synthetic spectroscopy', 2025],
    ];
    for (const [workId, title, year] of works) {
      await recordReviewerEvidence(access, { ...input, bindingHash, workId,
        publication: { ...publication, title, year, authors: ['Evidence Retest'] } });
    }
    const read = () => readFit(access, target);
    let view = await read();
    const submit = (action, fields = {}) => changeFit(access, {
      ...target, inputHash: view.inputHash, expectedRevision: view.revision,
      action, actor: id(9), cells: [{ fit: 'Forged' }], ...fields,
    });
    expect(view.packet).toHaveLength(2);
    await expect(submit('assess', { roles: [1] })).rejects.toMatchObject({ httpStatus: 409 });
    const { ServiceHttpError } = require('../../lib/services/service-http-error');
    const denied = new ServiceHttpError('not lead', { httpStatus: 403 });
    authorizeReviewerRequestMutation.mockRejectedValueOnce(denied).mockRejectedValueOnce(denied);
    expect((await read()).canEdit).toBe(false);
    await expect(submit('confirm')).rejects.toMatchObject({ httpStatus: 403 });
    await submit('confirm');
    await expect(submit('confirm')).rejects.toMatchObject({ httpStatus: 409 });
    const { fixtureAnswers } = require('../../lib/services/workbench/reviewer-fit-fixture');
    const original = fixtureAnswers[0];
    try {
      fixtureAnswers[0] = { ...original, citations: ['invented'] };
      await expect(submit('assess', { roles: [1] })).rejects.toMatchObject({ httpStatus: 409 });
      view = await read();
      await expect(submit('assess', { roles: [1] })).rejects.toMatchObject({ httpStatus: 422 });
      expect((await read()).revision).toBe(0);
    } finally {
      fixtureAnswers[0] = original;
    }
    view = await read();
    for (const roles of ['1', '12', 1, null, { 0: 1, length: 1 }, [], [1, 1], ['1'], [5]]) {
      await expect(submit('assess', { roles })).rejects.toMatchObject({ httpStatus: 400 });
    }
    expect((await read()).revision).toBe(0);
    authorizeReviewerRequestMutation.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('revoked'));
    await expect(submit('assess', { roles: [1] })).rejects.toThrow('revoked');
    const race = await Promise.allSettled([submit('assess', { roles: [1, 2, 3, 4] }), submit('assess', { roles: [1, 2, 3, 4] })]);
    expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    expect(race.find(r => r.status === 'rejected').reason.httpStatus).toBe(409);
    view = await read();
    expect(view.cells.map(c => c.fit)).toEqual(['Strong', 'Supporting', 'Insufficient evidence', 'No match']);
    expect(view.receipt.providerReportedModel).toBeNull();
    await expect(submit('override', { role: 1, fit: 'Supporting', reason: ' ' })).rejects.toMatchObject({ httpStatus: 400 });
    for (const citations of [[], ['invented']]) {
      await expect(submit('override', { role: 3, fit: 'Strong', reason: 'New evidence', citations }))
        .rejects.toMatchObject({ httpStatus: 400 });
    }
    await submit('override', { role: 1, fit: 'Supporting', reason: 'Adjacent', citations: [works[0][0]] });
    view = await read();
    await submit('assess', { roles: [1] });
    view = await read();
    expect(view.cells).toHaveLength(4);
    expect(view.cells[0]).toMatchObject({ fit: 'Strong', override: { fit: 'Supporting', reason: 'Adjacent' } });
    // Exercise the older, pre-answer-digest snapshot shape on an isolated DB.
    const old = (await query('SELECT * FROM reviewer_fit_history WHERE revision=3')).rows[0];
    const oldReceipt = require('../../lib/services/workbench/reviewer-fit-fixture').fixtureReceipt;
    const hash = require('node:crypto').createHash('sha256').update(JSON.stringify([
      old.target_host, old.proposal_hash, old.snapshot.identity,
      Object.fromEntries(view.packet.slice().reverse().map(w => [w.id, w.revision])),
      view.packet, oldReceipt,
    ])).digest('hex');
    await query("UPDATE reviewer_fit_history SET snapshot=(snapshot - 'identity') || jsonb_build_object('scienceHash', $1::text) WHERE revision=3", [hash]);
    findById.mockResolvedValue({ ...saved, _etag: 'v2', wmkf_invited: true });
    resolveReviewerBindCapability.mockResolvedValue({
      ...capability, person: { ...capability.person, wmkf_name: ' TEST · Evidence Retest', _etag: 'p2' },
    });
    await expect(submit('reset', { role: 1, reason: 'Old editor' })).rejects.toMatchObject({ httpStatus: 409 });
    view = await read();
    expect(view.stale).toBe(false);
    expect(view.cells).toHaveLength(4);
    expect(view.cells[0]).toMatchObject({ effective: 'Supporting', fit: 'Strong', override: { reason: 'Adjacent' } });
    await submit('reset', { role: 1, reason: 'Verified' });
    view = await read();
    expect(view.cells[0].override).toBeUndefined();
    expect(view.history[0].edit.reason).toBe('Verified');
    expect(view.history[1].cells[0].effective).toBe('Supporting');
    const log = await query('SELECT actor_id, snapshot, action FROM reviewer_fit_history ORDER BY recorded_at');
    expect(log.rows.map(r => r.action)).toEqual(['confirm', 'assess', 'override', 'assess', 'reset']);
    expect(log.rows.every(r => r.actor_id === id(1))).toBe(true);
    expect(JSON.stringify(log.rows)).not.toContain('private@example.org');
    const fresh = await readReviewerEvidence(access, target);
    // Commit a withdrawal after the final service read but before the SQL insert.
    const execute = sql.getMockImplementation();
    sql.mockImplementation(async (parts, ...args) => {
      if (parts.join('').includes('INSERT INTO reviewer_fit_history')) {
        sql.mockImplementation(execute);
        await recordReviewerEvidence(access, { ...target, workId: works[0][0], bindingHash: fresh.bindingHash,
          decision: 'withdrawn', expectedRevision: 1 });
      }
      return execute(parts, ...args);
    });
    await expect(submit('assess', { roles: [1] })).rejects.toMatchObject({ httpStatus: 409 });
    expect((await read()).history[0]).toMatchObject({ action: 'reset', currentEvidence: false });
    expect(await read()).toMatchObject({ stale: true, cells: [], packet: null });
    findById.mockResolvedValue({ ...saved, wmkf_appreviewersuggestionid: id(7) });
    await expect(readFit(access, { ...target, suggestionId: id(7) })).rejects.toMatchObject({ httpStatus: 403 });
  }), 30000);

const prospective = { ...saved, wmkf_selected: false, wmkf_invited: false, wmkf_declined: false,
  wmkf_accepted: false, wmkf_reviewstatus: null, wmkf_emailsentat: null, wmkf_reviewreceivedat: null,
  wmkf_completedat: null, wmkf_responsetype: null, wmkf_applicantdisposition: 100000000 };
const findTarget = { ...target, view: 'find' };

test('Find keeps sparse discovery retries within one identity, run and suggestion', async () => {
  const binding = { run: id(5), request: id(2), person: capability.person };
  const original = captureFindCitations(id(4), id(3), [{ ...publication, pmid: '123' }], [], null, binding);
  const changed = { ...binding, person: { ...binding.person, wmkf_orcid: 'changed' } };
  expect(captureFindCitations(id(4), id(3), [], [], original, changed).works).toEqual([]);
  expect(captureFindCitations(id(4), id(3), [], [], original, binding)).toEqual(original);
  findCandidateBySuggestionAnchor.mockResolvedValue({ rosterStatus: 'saved', potentialReviewerId: id(4), scientificCitations: original });
  resolveReviewerBindCapability.mockResolvedValue({ ...capability, person: changed.person });
  expect((await loadReviewerEvidence(access, target)).suggestions).toEqual([]);
});

test('before save reject missing proof, wrong reviewer, terminal or conflicted roster and stale write', async () => {
  findById.mockResolvedValue(prospective);
  const scientificCitations = captureFindCitations(id(4), id(3), [], [], null,
    { run: id(5), request: id(2), person: capability.person });
  const roster = { rosterStatus: 'active', rosterUpdatedAt: 'a', potentialReviewerId: id(4),
    scientificCitations, identityStatus: 'confirmed' };
  for (const bad of [{ rosterStatus: 'blocked' }, { rosterStatus: 'excluded' }, { potentialReviewerId: id(7) },
    { identityStatus: 'probable' }, { hasCoauthorCOI: true }, { scientificCitations: null }]) {
    findCandidateBySuggestionAnchor.mockResolvedValue({ ...roster, ...bad });
    await expect(loadReviewerEvidence(access, findTarget)).rejects.toMatchObject({ httpStatus: 409 });
  }
  findCandidateBySuggestionAnchor.mockResolvedValue(roster);
  const { bindingHash } = await loadReviewerEvidence(access, findTarget);
  await expect(loadReviewerEvidence(access, target)).rejects.toMatchObject({ httpStatus: 403 });
  findCandidateBySuggestionAnchor.mockResolvedValue({ ...roster, rosterUpdatedAt: 'b' });
  await expect(recordReviewerEvidence(access, { ...input, view: 'find', bindingHash })).rejects.toMatchObject({ httpStatus: 409 });
  findById.mockResolvedValue({ ...prospective, wmkf_declined: true });
  await expect(loadReviewerEvidence(access, findTarget)).rejects.toMatchObject({ httpStatus: 403 });
});

test('Invite derives links without writes and retains confirmed papers through discovery outages and cache loss', async () =>
  withEvidenceDatabase(async query => {
    const { preserveFindCitations } = require('../../lib/services/workbench/reviewer-scientific-evidence');
    const scientificCitations = captureFindCitations(id(4), id(3),
      [...Array.from({ length: 12 }, (_, i) => ({ ...publication, pmid: String(i + 1) })), {title: 'No identifier'}], [], null,
      { run: id(5), request: id(2), person: capability.person });
    const candidate = { suggestionId: id(3), potentialReviewerId: id(4), scientificCitations, identityStatus: 'confirmed' };
    findById.mockResolvedValue(prospective);
    await preserveFindCitations(id(2), candidate, capability);
    await preserveFindCitations(id(2), candidate, capability);
    const before = await loadReviewerEvidence(access, findTarget);
    expect(before.suggestions).toHaveLength(13);
    expect(before.link).toBe('captured');
    await recordReviewerEvidence(access, { ...input, view: 'find', bindingHash: before.bindingHash });
    findById.mockResolvedValue({ ...saved, _etag: 'selected' });
    findCandidateBySuggestionAnchor.mockResolvedValue(null);
    const execute = sql.getMockImplementation();
    sql.mockImplementation((parts, ...args) => {
      if (parts.join('').includes('FROM reviewer_find_citations')) throw Error('offline');
      return execute(parts, ...args);
    });
    await expect(loadReviewerEvidence(access, target)).resolves.toMatchObject({ link: 'pending', works: [{ status: 'confirmed' }] });
    sql.mockImplementation(execute);
    for (let i = 0; i < 2; i++) {
      const linked = await loadReviewerEvidence(access, target);
      expect(linked.link).toBe('linked');
      expect(linked.works[0].status).toBe('confirmed');
      expect(linked.suggestions).toHaveLength(13);
      expect(linked.suggestions[12]).toMatchObject({title: 'No identifier', workId: ''});
    }
    expect((await query('SELECT * FROM reviewer_find_citations WHERE linked_at IS NOT NULL')).rows).toHaveLength(0);
    resolveReviewerBindCapability.mockResolvedValue({ ...capability, person: { ...capability.person, wmkf_orcid: 'other' } });
    const stale = await loadReviewerEvidence(access, target);
    expect(stale.suggestions).toEqual([]);
    expect(stale.works[0].status).toBe('stale');
    expect(stale.link).toBe('unresolved');
  }), 20000);

jest.mock('../../lib/services/review-manager/invitation-chairs-hold', () => ({
  INVITATION_HOLD: { allowed: 'allowed' }, panelInvitationState: async () => 'allowed',
}));
jest.mock('../../lib/services/reviewer-first-manual-invitation-coi', () => ({
  isFirstManualInvitation: () => false,
}));

test('manual definitions preserve priority-only edits and retire changed or deleted cells without recycling roles', async () =>
  withEvidenceDatabase(async query => {
    await query(require('fs').readFileSync('lib/db/migrations/135_reviewer_fit_history.sql', 'utf8'), null);
    await query(require('fs').readFileSync('lib/db/migrations/136_reviewer_panel_history.sql', 'utf8'), null);
    await query(require('fs').readFileSync('lib/db/migrations/137_reviewer_panel_invalidations.sql', 'utf8'), null);
    await query(require('fs').readFileSync('lib/db/migrations/139_reviewer_panel_observer.sql', 'utf8'), null);
    const { readPanel, changePanel } = require('../../lib/services/workbench/reviewer-panel');
    const { findByRequest } = require('../../lib/dataverse/adapters/reviewer-suggestion');
    resolveReviewerBindCapability.mockResolvedValue({ ...capability, person: { ...capability.person,
      wmkf_name: 'Maya Chen', wmkf_emailaddress: 'maya@example.invalid', wmkf_emailsource: 'orcid' } });
    getById.mockResolvedValue({ akoya_requestid: id(2), cycle: 'J27', akoya_title: 'Manual proposal' });
    const other = { ...target, suggestionId: id(7), view: 'find-fit' };
    findById.mockResolvedValue({ ...prospective, wmkf_appreviewersuggestionid: id(7) });
    const { bindingHash } = await loadReviewerEvidence(access, { ...other, view: 'find' });
    await recordReviewerEvidence(access, { ...input, ...other, view: 'find', bindingHash });
    const read = () => readFit(access, other);
    let state = await read();
    const post = fields => changeFit(access, { ...other, inputHash: state.inputHash, expectedRevision: state.revision, ...fields });
    const area = { label: 'Transport', question: 'Is the analysis valid?', priority: 'Essential' };
    const save = areas => post({ action: 'specialties', areas });
    await expect(save([area, area])).rejects.toMatchObject({ httpStatus: 400 });
    await expect(save([{ ...area, role: 17 }])).rejects.toMatchObject({ httpStatus: 400 });
    const race = await Promise.allSettled([save([area]), save([area])]);
    expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    state = await read();
    const rating = { action: 'rate', role: 1, fit: 'Strong', reason: 'Direct methods', citations: ['doi:10.1234/abc'] };
    await expect(post({ ...rating, citations: ['invented'] })).rejects.toMatchObject({ httpStatus: 400 });
    await post(rating);
    const selected = { ...prospective, wmkf_selected: true, wmkf_appreviewersuggestionid: id(7),
      wmkf_externaltokenrevoked: false, wmkf_externaltokenexpires: null, wmkf_endedat: null,
      wmkf_responsereceivedat: null, wmkf_materialssentat: null, wmkf_withdrawnsufficientat: null };
    findById.mockResolvedValue(selected);
    findByRequest.mockResolvedValue([selected]);
    const panel = await readPanel(access, other);
    await changePanel(access, { ...other, id: id(7), expectedRevision: 0, inputHash: panel.inputHash, decision: 'Reserve' });
    findById.mockResolvedValue({ ...selected, _etag: 'notes changed' });
    state = await read();
    expect(state.cells[0].effective).toEqual('Strong');
    getById.mockResolvedValue({ akoya_requestid: id(2), cycle: 'J27', akoya_title: 'Corrected title ' });
    state = await read();
    expect(state.cells[0].effective).toBe('Strong');
    expect(state.history).toHaveLength(1);
    expect((await readPanel(access, other)).members[0]).toMatchObject({ decision: 'Reserve', rank: 1, stale: false });
    expect(state.proposal.title).toBe('Corrected title ');
    await save([{ ...area, role: 1, priority: 'Important' }]);
    state = await read();
    expect(state.cells[0].effective).toEqual('Strong');
    await save([{ ...area, role: 1, question: 'Different scope?' }]);
    state = await read();
    expect(state.cells).toEqual([]);
    expect(state.history[0].currentEvidence).toBe(false);
    await save([{ ...area, label: 'Optics' }]);
    state = await read();
    expect(state.proposal.areas[0].role).toBe(2);
    expect(state.automatic).toEqual([]);
    await query(`INSERT INTO reviewer_panel_history
      SELECT target_host, synthetic_run_id, request_id, repeat('b', 64), revision, decisions, actor_id, recorded_at
      FROM reviewer_panel_history`);
    await expect(read()).rejects.toMatchObject({ httpStatus: 409, code: 'proposal_history_conflict' });
  }), 20000);

test('retry only an indeterminate phase read, never a refusal or the write', async () => {
  const unknown = Object.assign(() => false, { diagnose: () => 'cannot-tell' });
  const off = Object.assign(() => false, { diagnose: () => 'off' });
  loadPhaseAdmission.mockResolvedValueOnce(off);
  await expect(readReviewerEvidence(access, target)).rejects.toMatchObject({ httpStatus: 403 });
  expect(loadPhaseAdmission).toHaveBeenCalledTimes(1);
  loadPhaseAdmission.mockClear().mockResolvedValueOnce(unknown).mockResolvedValueOnce(unknown);
  await expect(readReviewerEvidence(access, target)).rejects.toMatchObject({
    httpStatus: 503, code: 'phase_setting_unavailable',
  });
  expect(loadPhaseAdmission).toHaveBeenCalledTimes(2);
  expect(sql).not.toHaveBeenCalled();
  loadPhaseAdmission.mockClear().mockResolvedValueOnce(unknown);
  await expect(readReviewerEvidence(access, target)).resolves.toBeDefined();
  expect(loadPhaseAdmission).toHaveBeenCalledTimes(2);
});

jest.mock('../../lib/services/reviewer-finder/load-proposal-service', () => ({ reviewerProposalRevision: jest.fn() }));

test('staff pilot isolates ordinary evidence and retires fit when the canonical document changes', () =>
  withEvidenceDatabase(async query => {
    for (const name of ['135_reviewer_fit_history', '136_reviewer_panel_history',
      '137_reviewer_panel_invalidations', '139_reviewer_panel_observer', '140_reviewer_find_runs']) {
      await query(require('fs').readFileSync('lib/db/migrations/' + name + '.sql', 'utf8'), null);
    }
    const { reviewerProposalRevision } = require('../../lib/services/reviewer-finder/load-proposal-service');
    const { pilotHost, pilotLayout } = require('../../lib/services/workbench/peer-review-pilot');
    const config = JSON.stringify({ target: 'sandbox', pairs: [[id(1), id(2)], [id(6), id(7)]] });
    Object.assign(process.env, { J27_PEER_REVIEW_PILOT: config, TEST_REQUEST_ISOLATION: 'on',
      SYNTHETIC_REVIEWER_ISOLATION: 'on', DATAVERSE_DAL_ENFORCEMENT: 'on', DATAVERSE_TARGET_INTERLOCK: 'on' });
    delete process.env.J27_REVIEWER_EVIDENCE;
    const row = { akoya_requestid: id(2), akoya_title: 'Proposal', cycle: 'J27',
      wmkf_istestrequest: false, wmkf_testcreationrunid: null };
    expect(pilotHost(id(6), id(2))).toBeNull();
    expect(pilotLayout(id(1), row, 'J27', true)).toBe(true);
    expect(pilotLayout(id(1), row, 'D26', true)).toBe(false);
    expect(pilotLayout(id(1), row, 'J27', false)).toBe(false);
    getById.mockResolvedValue(row);
    await expect(readReviewerEvidence(access, target)).rejects.toMatchObject({ httpStatus: 403 });
    const person = { ...capability.person, wmkf_name: 'Maya', wmkf_emailaddress: 'maya@example.invalid', wmkf_emailsource: 'orcid' };
    resolveReviewerBindCapability.mockResolvedValue({ kind: 'ordinary', person });
    getById.mockResolvedValueOnce({ ...row, wmkf_istestrequest: true, wmkf_testcreationrunid: id(5) });
    await expect(readReviewerEvidence(access, target)).rejects.toMatchObject({ httpStatus: 403 });
    reviewerProposalRevision.mockResolvedValue('a'.repeat(64));
    findById.mockResolvedValue(prospective);
    await expect(loadReviewerEvidence(access, findTarget)).rejects.toMatchObject({ httpStatus: 409 });
    const scientificCitations = captureFindCitations(id(4), id(3), [{ ...publication, pmid: '87' }], [], null,
      { staff: pilotHost(id(1), id(2)), run: id(2), request: id(2), person });
    const candidate = { ...target, name: 'Maya', email: 'maya@example.invalid', potentialReviewerId: id(4),
      rosterStatus: 'active', rosterUpdatedAt: 'a', identityStatus: 'probable', scientificCitations,
      hasInstitutionCOI: false, hasCoauthorCOI: false, coauthorCheckStatus: 'complete' };
    const confirmation = { pdIdentityConfirmed: true, pdIdentityConfirmationId: id(9), staffIdentityConfirmation: {
      ...require('../../lib/utils/reviewer-manual-confirmation').canonicalManualConfirmation(candidate),
      confirmationId: id(9), actorSystemUserId: id(1), actorProfileId: 7, source: 'staff_confirmed' } };
    const { staffCitationScope, preserveFindCitations } = require('../../lib/services/workbench/reviewer-scientific-evidence');
    const captureScope = { staff: pilotHost(id(1), id(2)), actor: id(1), profileId: 7 };
    await preserveFindCitations(id(2), candidate, { kind: 'ordinary', person }, captureScope);
    expect((await query('SELECT * FROM reviewer_find_citations')).rows).toHaveLength(1);
    findCandidateBySuggestionAnchor.mockResolvedValue(candidate);
    const preview = await loadReviewerEvidence(access, { ...findTarget, ...confirmation, includeHistory: 'yes' });
    expect(preview).toEqual({ previewReason: 'identity', historyIncomplete: false,
      suggestions: [{ title: publication.title, authors: publication.authors, year: 2025, workId: 'pmid:87', source: 'Find' }] });
    await expect(recordReviewerEvidence(access, { ...input, ...confirmation, view: 'find' })).rejects.toMatchObject({ httpStatus: 409 });
    await expect(readFit(access, { ...findTarget, view: 'find-fit' })).rejects.toMatchObject({ httpStatus: 409 });
    for (const bad of [{ hasCoauthorCOI: true }, { hasInstitutionCOI: true }, { institutionMismatch: true },
      { identityStatus: 'unresolved' }, { eligibilityStatus: 'deceased' }, { scientificCitations: { ...scientificCitations, identity: 'changed' } }]) {
      findCandidateBySuggestionAnchor.mockResolvedValue({ ...candidate, ...confirmation, ...bad });
      await expect(loadReviewerEvidence(access, findTarget)).rejects.toMatchObject({ code: 'roster_review_required' });
    }
    for (const bad of [{ email: 'other@example.invalid' }, { pdIdentityConfirmationId: id(6) },
      { staffIdentityConfirmation: { ...confirmation.staffIdentityConfirmation, actorSystemUserId: null } },
      { staffIdentityConfirmation: { ...confirmation.staffIdentityConfirmation, actorProfileId: 8 } },
      { staffIdentityConfirmation: { ...confirmation.staffIdentityConfirmation, actorSystemUserId: id(6) } },
      { coauthorCheckStatus: 'incomplete' }, { coauthorCheckStatus: null }]) {
      findCandidateBySuggestionAnchor.mockResolvedValue({ ...candidate, ...confirmation, ...bad });
      expect((await loadReviewerEvidence(access, findTarget)).previewReason).toBe(bad.coauthorCheckStatus !== undefined ? 'coauthors' : 'identity');
      await expect(readFit(access, { ...findTarget, view: 'find-fit' })).rejects.toMatchObject({ httpStatus: 409 });
    }
    findCandidateBySuggestionAnchor.mockResolvedValue({ ...candidate, ...confirmation });
    // Even a matching prior receipt must not unlock reads after ownership changes.
    const revoked = Object.assign(new Error('no longer lead'), { httpStatus: 403 });
    authorizeReviewerRequestMutation.mockRejectedValueOnce(revoked);
    await expect(loadReviewerEvidence(access, { ...findTarget, mutationAuthorized: true })).rejects.toBe(revoked);
    authorizeReviewerRequestMutation.mockRejectedValueOnce(revoked);
    await expect(readFit(access, { ...findTarget, view: 'find-fit' })).rejects.toBe(revoked);
    const { bindingHash, suggestions } = await loadReviewerEvidence(access, findTarget);
    expect(suggestions[0].source).toBe('Find');
    await recordReviewerEvidence(access, { ...input, view: 'find', bindingHash });
    const selected = { ...prospective, wmkf_selected: true, wmkf_externaltokenrevoked: false,
      wmkf_externaltokenexpires: null, wmkf_endedat: null, wmkf_responsereceivedat: null,
      wmkf_materialssentat: null, wmkf_withdrawnsufficientat: null };
    findById.mockResolvedValue(selected);
    require('../../lib/dataverse/adapters/reviewer-suggestion').findByRequest.mockResolvedValue([selected]);
    const read = () => readFit(access, target);
    loadPhaseAdmission.mockClear();
    reviewerProposalRevision.mockClear();
    let state = await read();
    expect(loadPhaseAdmission).toHaveBeenCalledTimes(1);
    expect(reviewerProposalRevision).toHaveBeenCalledTimes(1);
    const submit = (action, fields) => changeFit(access, { ...target, action, ...fields,
      expectedRevision: state.revision, inputHash: state.inputHash });
    expect(state.automatic).toEqual([]);
    await submit('specialties', { areas: [{ label: 'Methods', priority: 'Essential', question: 'Assess methods' }] });
    state = await read();
    const rating = { role: 1, fit: 'Strong', citations: ['doi:10.1234/abc'], reason: 'Direct evidence' };
    await submit('rate', rating);
    state = await read();
    expect(state.cells[0].effective).toBe('Strong');
    const { readPanel, changePanel } = require('../../lib/services/workbench/reviewer-panel');
    person.wmkf_emailsource = 'manual';
    expect((await readPanel(access, target)).members[0]).toMatchObject({ eligible: true, contact: 'Ready' });
    person.wmkf_emailaddress = null;
    expect((await readPanel(access, target)).members[0]).toMatchObject({ eligible: true, contact: 'Missing email' });
    person.wmkf_emailaddress = 'maya@example.invalid';
    person.wmkf_emailsource = 'orcid';
    const panel = await readPanel(access, target);
    expect(panel.members[0].cells[0].effective).toBe('Strong');
    const roster = require('../../lib/dataverse/adapters/reviewer-suggestion').findByRequest;
    const removed = { ...selected, wmkf_selected: false, wmkf_appreviewersuggestionid: id(6), _wmkf_potentialreviewer_value: id(6) };
    const invited = { ...removed, wmkf_invited: true, wmkf_appreviewersuggestionid: id(7) };
    const excluded = { ...selected, wmkf_appreviewersuggestionid: id(8), _wmkf_potentialreviewer_value: id(8) };
    resolveReviewerBindCapability.mockImplementation(async ({ personId }) => ({ kind: 'ordinary',
      person: personId === id(4) ? person : { ...person, wmkf_potentialreviewersid: personId, wmkf_emailaddress: null } }));
    roster.mockResolvedValueOnce([selected, removed, invited, excluded]);
    findById.mockImplementation(async key => {
      if (key === id(8)) throw Object.assign(Error('excluded'), { code: 'reviewer_suggestion_excluded' });
      return key === id(7) ? invited : selected;
    });
    const mixed = await readPanel(access, target);
    expect(mixed.members.find(m => m.id === id(3)).eligible).toBe(true);
    expect(mixed.members.some(m => m.id === id(6))).toBe(false);
    expect(mixed.members.find(m => m.id === id(7)).eligible).toBe(false);
    expect(mixed.members.find(m => m.id === id(8))).toMatchObject({ eligible: false, stage: 'Needs review' });
    roster.mockResolvedValueOnce([selected, excluded]);
    findById.mockImplementation(async key => key === id(8) ? { ...excluded, wmkf_applicantdisposition: 100000001 } : selected);
    expect((await readPanel(access, target)).members.find(m => m.id === id(8)).eligible).toBe(false);
    findById.mockResolvedValue(selected);
    const decision = { ...target, id: id(3), decision: 'Reserve', inputHash: panel.inputHash, expectedRevision: 0 };
    await changePanel(access, decision);
    expect((await readPanel(access, target)).members[0].rank).toBe(1);
    findById.mockResolvedValueOnce({ ...selected, _etag: null });
    await expect(readPanel(access, target)).rejects.toMatchObject({ httpStatus: 503 });
    expect((await readPanel(access, target)).members[0].rank).toBe(1);
    reviewerProposalRevision.mockResolvedValue('b'.repeat(64));
    await expect(changePanel(access, decision)).rejects.toMatchObject({ httpStatus: 409 });
    expect((await readPanel(access, target)).members[0]).toMatchObject({ decision: 'Undecided', cells: [] });
    await expect(submit('override', rating)).rejects.toMatchObject({ httpStatus: 409 });
    expect(await read()).toMatchObject({ cells: [], confirmed: false, proposal: { areas: [] } });
    delete process.env.J27_PEER_REVIEW_PILOT;
    await expect(read()).rejects.toMatchObject({ httpStatus: 403 });
    process.env.J27_PEER_REVIEW_PILOT = config;
    reviewerProposalRevision.mockResolvedValue('a'.repeat(64));
    expect((await read()).cells[0].effective).toBe('Strong');
    expect((await readReviewerEvidence(access, target)).works[0].publication.title).toBe(publication.title);

    person.wmkf_orcid = '0000-0001-1234-1234';
    person._wmkf_contact_value = id(9);
    const stale = (await readReviewerEvidence(access, target)).works[0];
    expect(stale).toMatchObject({ status: 'stale', publication: null });
    expect(stale.reconfirm).toEqual({ title: publication.title, year: publication.year, authors: publication.authors });
    person.wmkf_name = 'Other';
    expect((await readReviewerEvidence(access, target)).works[0].reconfirm).toBeUndefined();
    person.wmkf_name = 'Maya';

    // Capture under an enrolled historical request, then select, reauthorize and review in J27.
    process.env.J27_PEER_REVIEW_PILOT = JSON.stringify({ target: 'sandbox', pairs: [[id(1), id(2)], [id(1), id(7)]] });
    getById.mockImplementation(async key => key === id(7) ? { ...row, akoya_requestid: key, cycle: 'D26' } : row);
    phaseRouteAdmitted.mockResolvedValue(true);
    const historical = { ...prospective, wmkf_appreviewersuggestionid: id(8), _wmkf_request_value: id(7) };
    findById.mockImplementation(async key => key === id(8) ? historical : selected);
    const scope = await staffCitationScope(id(1), 7, id(7));
    const packet = captureFindCitations(id(4), id(8), [{ ...publication, pmid: '123' }], [], null,
      { ...scope, request: id(7), person });
    await preserveFindCitations(id(7), { potentialReviewerId: id(4), suggestionId: id(8),
      identityStatus: 'probable', scientificCitations: packet }, { kind: 'ordinary', person }, scope);
    expect((await query('SELECT * FROM reviewer_find_citations WHERE request_id = $1', [id(7)])).rows).toHaveLength(0);
    await preserveFindCitations(id(7), { potentialReviewerId: id(4), suggestionId: id(8),
      identityStatus: 'confirmed', scientificCitations: packet }, { kind: 'ordinary', person }, scope);
    const history = async () => (await loadReviewerEvidence(access, { ...target, includeHistory: 'yes' })).suggestions;
    expect(await history()).toEqual([]);
    findCandidateBySuggestionAnchor.mockImplementation(async (request, suggestion) => suggestion === id(8) ? {
      rosterStatus: 'active', rosterUpdatedAt: 'b', potentialReviewerId: id(4), identityStatus: 'confirmed',
      scientificCitations: packet,
    } : null);
    expect(await history()).toEqual([{ source: 'D26 Find (unverified)', workId: 'pmid:123',
      title: publication.title, authors: publication.authors, year: publication.year }]);
    historical.wmkf_selected = true;
    expect(await history()).toHaveLength(1);
    const denied = Object.assign(Error('excluded'), { code: 'reviewer_suggestion_excluded' });
    findById.mockResolvedValueOnce(selected).mockRejectedValueOnce(denied);
    await expect(loadReviewerEvidence(access, { ...target, includeHistory: 'yes' })).resolves.toMatchObject({
      historyIncomplete: false, suggestions: [],
    });
    process.env.J27_PEER_REVIEW_PILOT = JSON.stringify({ target: 'sandbox', pairs: [[id(1), id(2)], [id(1), id(7)], [id(1), id(9)]] });
    const other = { ...target, requestId: id(9), suggestionId: id(6) };
    getById.mockImplementation(async key => ({ ...row, akoya_requestid: key, cycle: key === id(7) ? 'D26' : 'J27' }));
    findById.mockImplementation(async key => key === id(8) ? historical : key === id(6)
      ? { ...selected, _wmkf_request_value: id(9), wmkf_appreviewersuggestionid: id(6) } : selected);
    await recordReviewerEvidence(access, { ...input, ...other, workId: 'pmid:123',
      bindingHash: (await readReviewerEvidence(access, other)).bindingHash });
    expect(await history()).toEqual([expect.objectContaining({ source: 'J27', workId: 'pmid:123', sourceReceipt: expect.any(String) })]);
    process.env.J27_PEER_REVIEW_PILOT = config;
    expect(await history()).toEqual([]);
  }));

test('Find rebinds citations only for a verified ORCID fill on the same person', () => {
  const { citationIdentityMatches } = require('../../lib/services/workbench/reviewer-scientific-evidence');
  const before = { kind: 'ordinary', person: { ...capability.person, wmkf_name: 'Maya' } };
  const after = { kind: 'ordinary', person: { ...before.person, wmkf_orcid: 'verified' } };
  expect(citationIdentityMatches(before, after, 'verified')).toBe(true);
  expect(citationIdentityMatches(before, after, 'other')).toBe(false);
  expect(citationIdentityMatches(before, { ...after, person: { ...after.person, _wmkf_contact_value: id(6) } }, 'verified')).toBe(false);
});

test('production admission requires an exact environment and actor pair with active interlocks', () => {
  const { pilotHost } = require('../../lib/services/workbench/peer-review-pilot');
  Object.assign(process.env, { NODE_ENV: 'production', VERCEL_ENV: 'production', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com',
    TEST_REQUEST_ISOLATION: 'on', SYNTHETIC_REVIEWER_ISOLATION: 'on',
    DATAVERSE_DAL_ENFORCEMENT: 'on', DATAVERSE_TARGET_INTERLOCK: 'on',
    J27_PEER_REVIEW_PILOT: JSON.stringify({ target: 'production', pairs: [[id(1), id(2)]] }) });
  expect(pilotHost(id(1), id(2))).toBe('staff@wmkf.crm.dynamics.com');
  for (const [key, value] of Object.entries({ NODE_ENV: 'test', VERCEL_ENV: 'preview',
    J27_PEER_REVIEW_PILOT: '{', DATAVERSE_DAL_ENFORCEMENT: 'off', DATAVERSE_TARGET_INTERLOCK: 'off',
    TEST_REQUEST_ISOLATION: 'off', SYNTHETIC_REVIEWER_ISOLATION: 'off', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' })) {
    const old = process.env[key];
    process.env[key] = value;
    expect(pilotHost(id(1), id(2))).toBeNull();
    process.env[key] = old;
  }
});
