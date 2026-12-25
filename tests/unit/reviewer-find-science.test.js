/** @jest-environment jsdom */
import { act, render, fireEvent, screen, waitFor } from '@testing-library/react';
import { requestJson } from '../../shared/utils/api-request';
import { FindLinkStatus } from '../../shared/components/reviewers/ScientificEvidence';
import FindScience, { checkFindReviewer } from '../../shared/components/reviewers/FindScience';

jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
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

test('only missing confirmed fixture roles trigger a bounded assessment, and saved candidates stay on demand', async () => {
  const eligible = { ...state, packet: [{}], receipt: { kind: 'fixture' }, automatic: [1, 2] };
  requestJson.mockResolvedValueOnce(evidence).mockResolvedValueOnce(eligible)
    .mockResolvedValueOnce({ revision: 2 }).mockResolvedValueOnce(state);
  const target = { requestId: 'A', reviewerId: 'Maya-id', suggestionId: 'Maya' };
  await checkFindReviewer(target, new AbortController().signal, true);
  expect(requestJson.mock.calls[2][1].body).toMatchObject({ action: 'assess', roles: [2], ...target });
  requestJson.mockResolvedValueOnce({ ...evidence, selected: true }).mockResolvedValueOnce(eligible);
  await checkFindReviewer(target, new AbortController().signal, true);
  expect(requestJson).toHaveBeenCalledTimes(6);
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

test('Invite can retry a failed evidence check without repeating the save', async () => {
  requestJson.mockRejectedValueOnce(new Error('outage')).mockResolvedValueOnce({ link: 'none' })
    .mockResolvedValueOnce({ link: 'linked' });
  render(<FindLinkStatus requestId="A" reviewerId="B" suggestionId="C" />);
  await screen.findByText(/Evidence check pending/);
  fireEvent.click(screen.getByText('Retry evidence check'));
  await screen.findByText(/No verified Find packet/);
  fireEvent.click(screen.getByText('Retry evidence check'));
  await screen.findByText('Find evidence linked');
  expect(requestJson).toHaveBeenCalledTimes(3);
  for (const [url, options] of requestJson.mock.calls) {
    expect(query(url)).toEqual({ view: 'link', requestId: 'A', reviewerId: 'B', suggestionId: 'C' });
    expect(options.method).toBeUndefined();
  }
});
