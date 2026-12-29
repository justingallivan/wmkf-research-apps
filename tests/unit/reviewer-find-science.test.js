/** @jest-environment jsdom */
import React from 'react';
import { act, render, fireEvent, screen, waitFor } from '@testing-library/react';
import { requestJson } from '../../shared/utils/api-request';
import { FindLinkStatus } from '../../shared/components/reviewers/ScientificEvidence';
import FindScience, { checkFindReviewer, FindComparisonContext } from '../../shared/components/reviewers/FindScience';

jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn(), requestEnvelope: jest.fn() }));
const candidate = name => ({ name, suggestionId: name, potentialReviewerId: name + '-id', showScientificEvidence: true,
  factoryTestReviewer: true, applicantKnownReviewer: { status: 'known', name, email: 'test@example.invalid' } });
const evidence = { evidenceVersion: 'v1', works: [], selected: false, link: 'captured' };
const state = { evidenceVersion: 'v1', revision: 1, specialtyRevision: 1, inputHash: 'hash', confirmed: true,
  canEdit: true, cells: [{ role: 1, effective: 'Strong', reason: 'Direct measurement' }],
  proposal: { title: 'Synthetic proposal', areas: [{ role: 1, label: 'Heat', question: 'How?', priority: 'Essential' }] } };
const props = { canManage: true, requestId: 'A', recommended: [candidate('Maya')], unavailable: [],
  savedPool: [], promote: jest.fn() };
const query = url => Object.fromEntries(new URL(url, 'http://localhost').searchParams);
beforeEach(() => {
  requestJson.mockReset();
  props.promote.mockReset();
});

test('a delayed reviewer result cannot replace the new request', async () => {
  let release;
  requestJson.mockImplementation(url => {
    const q = query(url);
    if (q.requestId === 'A') return new Promise(done => { release = done; });
    return q.view === 'find' ? evidence : state;
  });
  const { rerender } = render(<FindScience {...props}/>);
  rerender(<FindScience {...props} requestId="B" recommended={[candidate('Nora')]} />);
  await screen.findByText('Direct measurement');
  await act(async () => release(evidence));
  expect(screen.queryByText('Maya')).toBeNull();
  expect(screen.getByText('Nora')).toBeVisible();
  expect(requestJson.mock.calls.filter(([url]) => query(url).requestId === 'A')).toHaveLength(1);
});

test('independent recovery of mixed save outcomes never repeats the save', async () => {
  let lost = true;
  requestJson.mockImplementation(async url => {
    const q = query(url);
    if (q.suggestionId === 'Nora' && lost) throw Error('offline');
    return q.view === 'find' ? { ...evidence, selected: q.suggestionId === 'Maya' } : state;
  });
  render(<FindScience {...props} recommended={[candidate('Maya'), candidate('Nora')]} />);
  expect(await screen.findByText('Saved to Invite')).toBeVisible();
  expect(screen.getByRole('alert')).toHaveTextContent('Evidence unresolved');
  lost = false;
  fireEvent.click(screen.getByText('Reload specialties and evidence'));
  await waitFor(() => expect(screen.getAllByText('Direct measurement')).toHaveLength(2));
  expect(props.promote).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Save to shortlist'));
  expect(props.promote).toHaveBeenCalledWith('Nora');
});

test('reject mixed specialty or publication versions', async () => {
  requestJson.mockImplementation(async url => query(url).view === 'find' ? evidence
    : { ...state, specialtyRevision: query(url).suggestionId === 'Maya' ? 2 : 1 });
  render(<FindScience {...props} recommended={[candidate('Maya'), candidate('Nora')]} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Specialties changed');
  expect(screen.queryByText('Direct measurement')).toBeNull();
  requestJson.mockResolvedValueOnce(evidence).mockResolvedValueOnce({ ...state, evidenceVersion: 'changed' });
  await expect(checkFindReviewer({}, new AbortController().signal)).rejects.toThrow('Evidence changed');
});

test('opening Find never posts a rating and refreshing preserves drafts and the evidence drawer', async () => {
  const eligible = { ...state, packet: [{}], receipt: { kind: 'fixture' }, automatic: [1, 2] };
  requestJson.mockImplementation(async url => query(url).view === 'find' ? { ...evidence, suggestions: [] } : eligible);
  render(<FindScience {...props}/>);
  fireEvent.click(await screen.findByText('Edit specialties'));
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'My draft' } });
  fireEvent.click(screen.getByText('Scientific evidence +'));
  fireEvent.click(await screen.findByText('Add work'));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'My paper' } });
  fireEvent.click(screen.getByText('Reload specialties and evidence'));
  await waitFor(() => expect(screen.queryByText('Refreshing assessment…')).toBeNull());
  expect(screen.getByLabelText('Name')).toHaveValue('My draft');
  expect(screen.getByLabelText('Title')).toHaveValue('My paper');
  expect(requestJson.mock.calls.every(([, options]) => !options.method)).toBe(true);
});

test('specialty editor preserves role ids and sends no candidate contact details', async () => {
  requestJson.mockImplementation(async (url, options) => options.method === 'POST' ? {} : query(url).view === 'find' ? evidence : state);
  render(<FindScience {...props}/>);
  fireEvent.click(await screen.findByText('Edit specialties'));
  fireEvent.change(screen.getByLabelText('Priority'), { target: { value: 'Important' } });
  fireEvent.click(screen.getByText('Save and confirm'));
  await screen.findByText('Edit specialties');
  const payload = requestJson.mock.calls.find(([, options]) => options.method === 'POST')[1].body;
  expect(payload.areas).toEqual([{ ...state.proposal.areas[0], priority: 'Important' }]);
  expect(JSON.stringify(payload)).not.toContain('@');
});

test.each([
  ['captured', 'Find history saved'],
  ['linked', 'Find history linked'],
  ['pending', 'Find history unavailable'],
  ['unresolved', 'Find history not linked'],
])('Find distinguishes %s history from individual authorship decisions', async (link, label) => {
  requestJson.mockResolvedValueOnce({ ...evidence, selected: link !== 'captured', link,
    works: [{ workId: 'pmid:123', status: 'confirmed', revision: 1,
      publication: { title: 'Reviewed paper', authors: ['M Chen'], year: 2025 } }],
    suggestions: [{ source: 'Find', title: 'Another paper', workId: 'pmid:456' }],
  }).mockResolvedValueOnce(state);
  render(<FindScience {...props}/>);
  fireEvent.click(await screen.findByText('Scientific evidence +'));
  expect(screen.getByText('Publications · 1 confirmed · ' + label)).toBeVisible();
  expect(screen.getByText('confirmed · revision 1')).toBeVisible();
  expect(screen.getByText(/Find · Unverified · Another paper/)).toBeVisible();
  expect(screen.queryByText(/Unverified Find leads/)).toBeNull();
});

test('Invite can retry a failed evidence check without repeating the save', async () => {
  requestJson.mockRejectedValueOnce(new Error('outage')).mockResolvedValueOnce({ link: 'none' })
    .mockResolvedValueOnce({ link: 'linked' });
  render(<FindLinkStatus requestId="A" reviewerId="B" suggestionId="C" />);
  await screen.findByText(/Evidence check pending/);
  fireEvent.click(screen.getByText('Retry evidence check'));
  await screen.findByText(/Find history not linked/);
  fireEvent.click(screen.getByText('Retry evidence check'));
  await screen.findByText('Find history linked');
  expect(requestJson).toHaveBeenCalledTimes(3);
  for (const [url, options] of requestJson.mock.calls) {
    expect(query(url)).toEqual({ view: 'link', requestId: 'A', reviewerId: 'B', suggestionId: 'C' });
    expect(options.method).toBeUndefined();
  }
});

test('after a lost promotion response, recheck the exact selection and never auto-submit a second save', async () => {
  const { renderHook } = require('@testing-library/react');
  const usePromotion = require('../../shared/components/reviewers/search/useReviewerPromotion').default;
  const { requestEnvelope } = require('../../shared/utils/api-request');
  requestEnvelope.mockReset().mockRejectedValueOnce(new Error('response lost'))
    .mockResolvedValueOnce({ ok: true, data: { selected: true } })
    .mockResolvedValueOnce({ ok: false, data: { error: 'permission denied' } })
    .mockResolvedValueOnce({ ok: false });
  const onSaved = jest.fn();
  const options = {
    requestId: 'A', canManage: true, recommended: [candidate('First'), candidate('Second')],
    phase: 'idle', genRef: { current: 1 }, savingRef: { current: null },
    setPhase: jest.fn(), setRosterSavedKeys: jest.fn(), setSavingCount: jest.fn(), reloadRoster: jest.fn(), onSaved,
  };
  const { result } = renderHook(() => usePromotion(options));
  await act(async () => {
    await Promise.all([result.current.promoteFactoryReviewer('First'), result.current.promoteFactoryReviewer('First')]);
  });
  expect(result.current.factoryPromotion).toMatchObject({ saved: true, suggestionId: 'First' });
  expect(query(requestEnvelope.mock.calls[1][0])).toEqual({
    requestId: 'A', suggestionId: 'First', reviewerId: 'First-id', view: 'selection',
  });
  await act(async () => result.current.promoteFactoryReviewer('Second'));
  expect(result.current.factoryPromotion).toMatchObject({ error: 'permission denied', suggestionId: 'Second' });
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(requestEnvelope.mock.calls.filter(([, options]) => options?.method === 'POST')).toHaveLength(2);
});

test('refresh retires obsolete fit in the summary and open drawer together', async () => {
  const eligible = { ...state, packet: [], automatic: [], receipt: { kind: 'manual' },
    cells: [{ ...state.cells[0], fit: 'Strong', citations: [] }] };
  requestJson.mockImplementation(async url => query(url).view === 'find'
    ? { ...evidence, suggestions: [], fitAvailable: true } : eligible);
  render(<FindScience {...props}/>);
  fireEvent.click(await screen.findByText('Scientific evidence +'));
  fireEvent.click(screen.getByText('Assess and edit fit'));
  expect(await screen.findAllByText('Direct measurement')).toHaveLength(2);
  requestJson.mockImplementation(async url => query(url).view === 'find'
    ? { ...evidence, suggestions: [], fitAvailable: true }
    : { ...eligible, inputHash: 'changed', specialtyRevision: 2, cells: [] });
  fireEvent.click(screen.getByText('Reload specialties and evidence'));
  await waitFor(() => expect(screen.queryAllByText('Direct measurement')).toHaveLength(0));
  expect(screen.getByText('Reload fit')).toBeVisible();
  expect(screen.getAllByText('Not assessed')).toHaveLength(2);
});

test('Find explains stale attribution without allowing a stale assessment', async () => {
  requestJson.mockRejectedValueOnce({ status: 409, payload: { code: 'roster_review_required' } });
  render(<FindScience {...props}/>);
  expect(await screen.findByRole('alert')).toHaveTextContent('Verify identity and eligibility');
  expect(screen.queryByText('Assess and edit fit')).toBeNull();
});

test.each([
  [true, 'No publication profile was matched for this reviewer, so no publication evidence is shown.', 'status'],
  [false, 'Verify identity and eligibility', 'alert'],
])('pilot row with noProfile=%s reads accordingly', async (noProfile, text, role) => {
  requestJson.mockImplementation(async (url) => {
    if (query(url).view === 'find') throw { status: 409, payload: { code: 'roster_review_required' } };
    return eligible;
  });
  // The pilot comparison covers real reviewers, not factory test ones.
  const real = { ...props.recommended[0], factoryTestReviewer: false };
  const Row = () => {
    const comparison = React.useContext(FindComparisonContext);
    return comparison ? comparison.renderScience(real, { noProfile }) : null;
  };
  render(<FindScience {...props} recommended={[real]} pilot><Row /></FindScience>);
  await waitFor(() => expect(screen.getAllByRole(role).some((el) => el.textContent.includes(text))).toBe(true));
  if (noProfile) expect(screen.queryByText(/Verify identity and eligibility/)).toBeNull();
});

test('inner reloads refresh both Find snapshots after an evidence conflict and a fit change', async () => {
  let version = 1;
  requestJson.mockImplementation(async (url, options) => {
    if (options.method === 'POST') {
      if (version === 1) throw Object.assign(Error('changed'), { status: 409 });
      version++;
      return {};
    }
    const evidenceVersion = 'v' + version;
    if (query(url).view === 'find') return { ...evidence, evidenceVersion, bindingHash: evidenceVersion, fitAvailable: true, suggestions: [],
      works: [{ workId: 'pmid:1', revision: version, publication: { title: 'Paper ' + version, authors: ['Maya'] } }] };
    return { ...state, evidenceVersion, cells: [{ ...state.cells[0], citations: [], reason: 'Reason ' + version }] };
  });
  render(<FindScience {...props}/>);
  fireEvent.click(await screen.findByText('Scientific evidence +'));
  fireEvent.click(screen.getByText('Withdraw attribution'));
  await screen.findByText(/The record changed/);
  version++;
  fireEvent.click(screen.getByText('Reload'));
  await screen.findByText('Paper 2');
  fireEvent.click(screen.getByText('Assess and edit fit'));
  version++;
  fireEvent.click(screen.getByText('Reload fit'));
  await screen.findByText('Paper 3');
  expect(screen.getAllByText('Reason 3').length).toBeGreaterThan(0);
  expect(requestJson.mock.calls.filter(([url]) => query(url).view === 'find-fit')).toHaveLength(3);
  fireEvent.click(screen.getByText('Withdraw attribution'));
  await screen.findByText('Paper 4');
  expect(requestJson.mock.calls.filter(([, options]) => options.method === 'POST')
    .map(([, options]) => options.body.bindingHash)).toEqual(['v1', 'v3']);
});

test('Reload fit after a conflict retries with the current hash and revision', async () => {
  let revision = 1;
  const writes = [];
  requestJson.mockImplementation(async (url, options) => {
    if (options.method === 'POST') {
      writes.push([options.body.inputHash, options.body.expectedRevision]);
      revision++;
      if (revision === 2) throw Object.assign(Error('changed'), { status: 409 });
      return {};
    }
    return query(url).view === 'find' ? { ...evidence, fitAvailable: true, suggestions: [] }
      : { ...state, revision, inputHash: 'hash' + revision, automatic: [1], packet: [],
        cells: [{ ...state.cells[0], reason: 'Assessment ' + revision, citations: [] }] };
  });
  render(<FindScience {...props}/>);
  fireEvent.click(await screen.findByText('Scientific evidence +'));
  fireEvent.click(screen.getByText('Assess and edit fit'));
  fireEvent.click(screen.getByText('Reassess Heat'));
  await screen.findByText(/evidence or assessment changed/);
  fireEvent.click(screen.getByText('Reload fit'));
  await waitFor(() => expect(screen.getAllByText('Assessment 2')).toHaveLength(2));
  fireEvent.click(screen.getByText('Reassess Heat'));
  await waitFor(() => expect(screen.getAllByText('Assessment 3')).toHaveLength(2));
  expect(writes).toEqual([['hash1', 1], ['hash2', 2]]);
});

test('eight comparisons share three workers and retire the old queue on unmount', async () => {
  const pending = [];
  requestJson.mockImplementation(() => new Promise(resolve => pending.push(resolve)));
  const recommended = Array.from({ length: 8 }, (_, i) => candidate('Name' + i));
  const { unmount } = render(<FindScience {...props} recommended={recommended}/>);
  expect(pending).toHaveLength(3);
  await act(async () => pending.shift()(evidence));
  await act(async () => pending.pop()(state));
  expect(pending).toHaveLength(3);
  unmount();
  await act(async () => pending.forEach(done => done(evidence)));
  expect(requestJson.mock.calls.filter(([url]) => query(url).view === 'find')).toHaveLength(4);
});

test('pilot omits declined and invited duplicates but keeps ordinary selections', async () => {
  requestJson.mockImplementation(async url => query(url).view === 'find' ? { ...evidence, selected: true } : state);
  const savedPool = ['Maya','Nora','Sam'].map((name, i) => ({ ...candidate(name), factoryTestReviewer: false,
    pilotReviewer: true, selected: true, declined: i === 0, invited: i === 1 }));
  render(<FindScience {...props} pilot savedPool={savedPool} recommended={[{ ...savedPool[0], declined: false }]}/>);
  await screen.findByText('Saved to Invite');
  expect(screen.queryByText(/Factory test identity/)).toBeNull();
  expect(screen.queryByText('Maya')).toBeNull();
  expect(screen.queryByText('Nora')).toBeNull();
  expect(screen.getByText('Sam')).toBeVisible();
  expect(requestJson.mock.calls.every(([url]) => query(url).suggestionId === 'Sam')).toBe(true);
});

test('probable leads are read only until a fresh server decision unlocks fit', async () => {
  const maya = { ...candidate('Maya'), factoryTestReviewer: false };
  const confirm = jest.fn();
  requestJson.mockResolvedValueOnce({ previewReason: 'identity',
    suggestions: [{ title: 'Namesake paper', authors: ['M Chen'], year: 2025 }] });
  const renderFind = contact => <FindScience {...props} pilot recommended={[maya]}
    displayCandidates={[contact]} onConfirmIdentity={confirm}/>;
  const { rerender } = render(renderFind(maya));
  await screen.findByText('Namesake paper');
  expect(requestJson).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Review attribution')).toBeNull();
  expect(screen.queryByText('Strong')).toBeNull();
  fireEvent.click(screen.getByText('Review identity and contact'));
  expect(confirm).toHaveBeenCalledWith(maya);
  requestJson.mockResolvedValueOnce(evidence).mockResolvedValueOnce(state);
  rerender(renderFind({ ...maya, pdIdentityConfirmationId: 'confirmed' }));
  await screen.findByText('Direct measurement');
  expect(screen.queryByText('Namesake paper')).toBeNull();
});

test('missing contacts and incomplete coauthor checks offer recovery without fit', async () => {
  const maya = { ...candidate('Maya'), factoryTestReviewer: false };
  const retry = jest.fn();
  requestJson.mockResolvedValueOnce({ previewReason: 'identity', suggestions: [], historyIncomplete: true })
    .mockResolvedValueOnce({ previewReason: 'coauthors', suggestions: [] });
  const view = (displayCandidates, retryChecks = null) => <FindScience {...props} pilot recommended={[maya]}
    displayCandidates={displayCandidates} retryChecks={retryChecks}/>;
  const { rerender } = render(view([]));
  await screen.findByText(/load contact details/);
  expect(screen.getByText(/could not be loaded/)).toBeVisible();
  expect(screen.queryByText(/No publications available|namesake|Unverified publications/)).toBeNull();
  rerender(view([{ ...maya, pdIdentityConfirmationId: 'confirmed' }]));
  await screen.findByText(/review publications in Invite after saving/);
  expect(screen.getByText(/No publications available/)).toBeVisible();
  expect(screen.queryByText(/namesake|Unverified publications/)).toBeNull();
  expect(screen.getByText(/Run Find to load proposal details/)).toBeVisible();
  expect(screen.queryByText('Update applicant suggestions and retry checks')).toBeNull();
  rerender(view([{ ...maya, pdIdentityConfirmationId: 'confirmed' }], retry));
  fireEvent.click(await screen.findByText('Update applicant suggestions and retry checks'));
  expect(retry).toHaveBeenCalledTimes(1);
  expect(requestJson).toHaveBeenCalledTimes(2);
  expect(screen.queryByText('Strong')).toBeNull();
});

const analysis = { pilotDocumentRevision: 'current', proposalInfo: { expertiseNeeded: [
  { label: 'Flow', priority: 'Essential', question: 'How fast?' },
  { label: 'Timing', priority: 'Important', question: 'When?' },
] } };
const linked = { ...candidate('Lee'), factoryTestReviewer: false, pilotReviewer: true };
const draftState = { ...state, documentRevision: 'current', specialtyRevision: 0, confirmed: false,
  proposal: { title: 'Test', areas: [] }, cells: [] };
const view = options => <FindScience {...props} pilot recommended={[]} analysis={analysis} {...options}>
  <div>Results</div>
</FindScience>;

test('read-only specialties do not offer editing or linking instructions', () => {
  render(view({ canManage: false }));
  fireEvent.click(screen.getByText(/Review specialties/));
  expect(screen.getByText('Suggested by Find')).toBeVisible();
  expect(screen.queryByText(/Save a linked reviewer|Edit specialties|Confirm specialties/)).toBeNull();
});

test('a draft remains editable before linking and requires explicit confirmation against the current file', async () => {
  requestJson.mockImplementation(async (url, options) => options.method === 'POST' ? {} :
    query(url).view === 'find' ? evidence : draftState);
  const { rerender } = render(view({}));
  expect(screen.getByText('Flow', { selector: 'span' })).toBeVisible();
  expect(screen.queryByText('Timing', { selector: 'span' })).toBeNull();
  fireEvent.click(screen.getByText('Show all specialties'));
  expect(screen.getByText('Timing', { selector: 'span' })).toBeVisible();
  fireEvent.click(screen.getByText(/Review specialties/));
  expect(screen.getByText(/Save a linked reviewer/)).toBeVisible();
  fireEvent.click(screen.getByText('Edit specialties'));
  fireEvent.change(screen.getAllByLabelText('Name')[0], { target: { value: 'Flow velocity' } });
  expect(screen.getByText('Save and confirm')).toBeDisabled();
  expect(requestJson).not.toHaveBeenCalled();
  rerender(view({ savedPool: [linked] }));
  await waitFor(() => expect(screen.getByText('Save and confirm')).toBeEnabled());
  expect(screen.getAllByLabelText('Name')[0]).toHaveValue('Flow velocity');
  fireEvent.click(screen.getByText('Save and confirm'));
  await waitFor(() => expect(requestJson).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    method: 'POST', body: expect.objectContaining({ action: 'specialties', suggestionId: 'Lee', reviewerId: 'Lee-id',
      inputHash: 'hash', expectedRevision: 1, areas: [{ ...analysis.proposalInfo.expertiseNeeded[0], label: 'Flow velocity' },
        analysis.proposalInfo.expertiseNeeded[1]] }),
  })));
});

test('a different file or existing PD decision supersedes generated specialties', async () => {
  requestJson.mockImplementation(async url => query(url).view === 'find' ? evidence : { ...state, documentRevision: 'other' });
  const { rerender } = render(view({ savedPool: [linked] }));
  expect(await screen.findByText(/proposal changed/)).toBeVisible();
  expect(screen.getByText('Heat', { selector: 'span' })).toBeVisible();
  expect(screen.queryByText('Flow')).toBeNull();
  rerender(view({ savedPool: [linked], analysis: { ...analysis, pilotDocumentRevision: 'other' } }));
  expect(screen.queryByText('Flow')).toBeNull();
  rerender(view({ alternateFile: true }));
  expect(screen.queryByText(/Review specialties/)).toBeNull();
});
