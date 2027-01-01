/** @jest-environment jsdom */
import { render, fireEvent, screen } from '@testing-library/react';
import Shortlist from '../../shared/components/reviewers/ShortlistComparison';
import ReviewerFit from '../../shared/components/reviewers/ReviewerFit';
import Panel, { PanelNote } from '../../shared/components/reviewers/ReviewerPanelPlan';
import { requestJson } from '../../shared/utils/api-request';

jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));

test('warn about incomplete totals, preserve acceptance and require an explicit new choice', async () => {
  const target = { requestId: 'request', suggestionId: 'anchor', reviewerId: 'person' };
  const candidate = { id: 'candidate', name: 'Maya', stage: 'Saved', eligible: true, decision: 'Undecided', stale: true };
  const panel = { revision: 4, inputHash: 'version', areas: [], dependencies: [], canEdit: true, confirmed: true,
    members: [candidate, { id: 'accepted', name: 'Nora', stage: 'Accepted', accessIssue: 'Expired' },
      { id: 'held', name: 'Robin', stage: 'Held' }, { id: 'unknown', name: 'Unverified reviewer', stage: 'Needs review' }] };
  requestJson.mockResolvedValueOnce(panel).mockResolvedValueOnce({ revision: 5 })
    .mockResolvedValueOnce({ ...panel, revision: 5, members: [{ ...candidate, decision: 'Reserve', stale: false, rank: 1 }] });
  render(<Panel target={target} />);
  fireEvent.click(screen.getByText('Plan panel and reserves'));
  const choose = await screen.findByLabelText('Plan for Maya');
  expect(choose).toHaveValue('');
  expect(screen.getByRole('alert')).toHaveTextContent('Incomplete coverage');
  expect(screen.getByText(/Expired. Acceptance still counts/)).toBeInTheDocument();
  expect(screen.getByText(/On hold/)).toBeInTheDocument();
  expect(screen.queryByLabelText('Plan for Unverified reviewer')).toBeNull();
  expect(requestJson).toHaveBeenCalledTimes(1);
  fireEvent.change(choose, { target: { value: 'Reserve' } });
  expect(await screen.findByText('Reserve #1')).toBeInTheDocument();
  expect(requestJson.mock.calls[1][1].body).toEqual({ ...target, view: 'panel', id: 'candidate',
    decision: 'Reserve', expectedRevision: 4, inputHash: 'version' });
  expect(screen.queryByText(/Decision paused/)).toBeNull();
});

test('draft review is explicit, single flight and cancels when a separate batch starts', async () => {
  const target = { requestId: 'request', suggestionId: 'a', reviewerId: 'p' };
  const maya = { suggestionId: 'a', potentialReviewerId: 'p', name: 'Maya', email: 'a@example.invalid' };
  const panel = { revision: 2, inputHash: 'hash', areas: [], dependencies: [], canEdit: true, confirmed: true,
    members: [{ id: 'a', reviewerId: 'p', name: 'Maya', eligible: true, decision: 'Invite now' },
      { id: 'b', name: 'Nora', eligible: true, decision: 'Reserve', rank: 1 }] };
  const props = { target, saved: [{ ...maya, reasoning: 'private' }, { suggestionId: 'b', name: 'Nora' }] };
  let finish;
  requestJson.mockReset().mockResolvedValueOnce(panel).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const reviewDrafts = jest.fn();
  const { rerender } = render(<Panel {...props} reviewDrafts={reviewDrafts}/>);
  const button = await screen.findByText('Review invitation drafts');
  fireEvent.click(button);
  fireEvent.click(button);
  expect(requestJson).toHaveBeenCalledTimes(2);
  expect(requestJson.mock.calls[1][1].body.recipients).toEqual([maya]);
  rerender(<Panel {...props} reviewDrafts={null}/>);
  finish({ revision: 2, draftIds: ['a'] });
  await screen.findByText(/Batch changed/);
  expect(reviewDrafts).not.toHaveBeenCalled();
});

const maya = { name: 'Maya', suggestionId: 'a', potentialReviewerId: 'p', email: '  Maya@Example.invalid ',
  showScientificEvidence: true, isSyntheticReviewer: true };
const props = { target: { requestId: 'request', suggestionId: 'a', reviewerId: 'p' },
  saved: [maya], roster: [maya], reviewDrafts: jest.fn() };
const current = { revision: 4, inputHash: 'hash', areas: [], dependencies: [], canEdit: true, confirmed: true,
  members: [{ id: 'a', reviewerId: 'p', name: 'Maya', eligible: true, decision: 'Invite now', stage: 'Saved' }] };

test('evidence input survives refresh and prevents accidental panel edits until cancelled', async () => {
  requestJson.mockReset().mockResolvedValueOnce(current).mockResolvedValueOnce({ works: [], suggestions: [] });
  const { rerender } = render(<Panel {...props} />);
  fireEvent.click(await screen.findByText('Evidence and profile'));
  fireEvent.click(screen.getByText('Scientific evidence +'));
  fireEvent.click(await screen.findByText('Add work'));
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Work in progress' } });
  expect(screen.getByLabelText('Plan for Maya')).toBeDisabled();
  expect(screen.getByText('Reload panel')).toBeDisabled();
  expect(screen.getByText('Evidence and profile')).toBeDisabled();
  rerender(<Panel {...props} disabled />);
  expect(screen.getByLabelText('Title')).toBeDisabled();
  expect(screen.getByText('Cancel')).toBeEnabled();
  rerender(<Panel {...props} />);
  expect(screen.getByLabelText('Title')).toHaveValue('Work in progress');
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.getByLabelText('Plan for Maya')).toBeEnabled();
});

test('failed plan still allows authorized evidence reads without edit controls', async () => {
  requestJson.mockReset().mockRejectedValueOnce(Error('offline')).mockResolvedValueOnce({ works: [], suggestions: [] });
  render(<Panel {...props}/>);
  fireEvent.click(await screen.findByText('View saved evidence (read only)'));
  fireEvent.click(screen.getByText('Scientific evidence +'));
  await screen.findByText(/No confirmed work/);
  expect(screen.queryByText('Add work')).toBeNull();
});

test.each([[3, ['a']], [4, ['other']], [4, null]])('refuse a mismatched draft response %s %j', async (revision, draftIds) => {
  requestJson.mockReset().mockResolvedValueOnce(current).mockResolvedValueOnce({ revision, draftIds });
  const review = jest.fn();
  render(<Panel {...props} reviewDrafts={review}/>);
  fireEvent.click(await screen.findByText('Review invitation drafts'));
  await screen.findByText(/Batch changed/);
  expect(review).not.toHaveBeenCalled();
});

test('preserve the displayed mixed-case address and explain an intervening delivery claim', async () => {
  requestJson.mockReset().mockResolvedValueOnce(current).mockResolvedValueOnce({ revision: 4, draftIds: ['a'] });
  const review = jest.fn(() => false);
  render(<Panel {...props} reviewDrafts={review}/>);
  fireEvent.click(await screen.findByText('Review invitation drafts'));
  await screen.findByText(/Delivery is pending/);
  expect(review.mock.calls[0][1].recipients[0].email).toBe(maya.email);
});

test('sibling contact changes and cross-tab delivery holds preserve an active work without carrying it to a new identity', async () => {
  const nora = { ...maya, name: 'Nora', suggestionId: 'b', potentialReviewerId: 'q', email: 'n@example.invalid' };
  const view = (saved, heldRows = []) => <Shortlist requestId="request" reviewDrafts={jest.fn()}
    groups={{ saved, active: [], pending: [], contact: [] }} receivedCandidates={[]} batch={[]}
    deliveryPending={!!heldRows.length} heldRows={heldRows}/>;
  requestJson.mockReset().mockImplementation(async url => url.includes('view=panel') ? current : { works: [], suggestions: [] });
  const { rerender } = render(view([nora, maya]));
  fireEvent.click(await screen.findByText('Evidence and profile'));
  fireEvent.click(screen.getByText('Scientific evidence +'));
  fireEvent.click(await screen.findByText('Add work'));
  const title = screen.getByLabelText('Title');
  fireEvent.change(title, { target: { value: 'Preserve this' } });
  rerender(view([maya, { ...nora, addressAction: 'ready', email: 'new@example.invalid' }]));
  expect(screen.getByLabelText('Title')).toHaveValue('Preserve this');
  expect(screen.getByText(/The roster changed/)).toBeVisible();
  expect(screen.queryByText('Review invitation drafts')).toBeNull();
  rerender(view([nora], [maya]));
  expect(title).toBeDisabled();
  expect(screen.getByLabelText('Title')).toHaveValue('Preserve this');
  rerender(view([maya, nora]));
  expect(screen.getByLabelText('Title')).toHaveValue('Preserve this');
  rerender(view([{ ...maya, potentialReviewerId: 'different' }, nora]));
  expect(screen.queryByDisplayValue('Preserve this')).toBeNull();
  await screen.findByText('Reviewer changed. Refresh Invite.');
});

test.each([503, 409, 403])('work save failure %i preserves input unless access is denied', async status => {
  requestJson.mockReset().mockResolvedValueOnce(current).mockResolvedValueOnce({ works: [], suggestions: [] })
    .mockRejectedValueOnce(Object.assign(Error('changed'), { status }));
  render(<Panel {...props}/>);
  fireEvent.click(await screen.findByText('Evidence and profile'));
  fireEvent.click(screen.getByText('Scientific evidence +'));
  fireEvent.click(await screen.findByText('Add work'));
  const form = screen.getByLabelText('Title').form;
  for (const [name, value] of Object.entries({ id: 'pmid:87', title: 'Keep me', year: '2025', authors: 'Maya', basis: 'Test' })) {
    fireEvent.change(form.elements[name], { target: { value } });
  }
  fireEvent.submit(form);
  await screen.findByRole('alert');
  if (status === 403) expect(screen.queryByDisplayValue('Keep me')).toBeNull();
  else {
    expect(screen.getByLabelText('Title')).toHaveValue('Keep me');
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.queryByRole('alert')).toBeNull();
  }
});

test.each([503, 409, 403])('fit save failure %i preserves the reason unless access is denied', async status => {
  requestJson.mockReset().mockResolvedValueOnce({
    canEdit: true, confirmed: true, revision: 1, inputHash: 'hash', cells: [],
    proposal: { areas: [{ role: 'method', label: 'Methods' }] },
    packet: [{ id: 'pmid:87', title: 'Study' }], labels: ['Insufficient evidence'],
  }).mockRejectedValueOnce(Object.assign(Error('changed'), { status }));
  render(<ReviewerFit target={props.target}/>);
  fireEvent.click(screen.getByText('Assess and edit fit'));
  fireEvent.click(await screen.findByText('Rate Methods'));
  fireEvent.change(screen.getByLabelText('Reason for change'), { target: { value: 'Missing data' } });
  fireEvent.click(screen.getByText('Save PD rating'));
  await screen.findByRole('alert');
  if (status === 403) expect(screen.queryByDisplayValue('Missing data')).toBeNull();
  else expect(screen.getByLabelText('Reason for change')).toHaveValue('Missing data');
});

test('Invite keeps its label through approval and drafts stay locked on a stale handoff', async () => {
  const target = { requestId: 'r', suggestionId: 'a', reviewerId: 'p' };
  const maya = { suggestionId: 'a', potentialReviewerId: 'p', name: 'Maya', email: 'maya@example.invalid' };
  const panel = { revision: 2, provisional: true, inputHash: 'pending', areas: [], dependencies: [], canEdit: true, confirmed: true,
    members: [{ id: 'a', reviewerId: 'p', name: 'Maya', eligible: true, stage: 'Saved', decision: 'Reserve', rank: 1 }] };
  const reviewDrafts = jest.fn();
  requestJson.mockReset().mockResolvedValueOnce(panel).mockResolvedValueOnce({ panel: { ...panel, revision: 3,
    members: [{ ...panel.members[0], rank: undefined, decision: 'Invite now' }] } });
  render(<Panel target={target} saved={[maya]} roster={[maya]} reviewDrafts={reviewDrafts}/>);
  expect(await screen.findByText('Provisional panel')).toBeVisible();
  expect(screen.getByText('Reserve #1')).toBeVisible();
  const option = screen.getByRole('option', { name: 'Invite' });
  fireEvent.change(screen.getByLabelText('Plan for Maya'), { target: { value: option.value } });
  await screen.findByText('Invite · 1', { selector: 'summary' });
  expect(screen.queryByText(/First round|Invite now|Review invitation drafts/)).toBeNull();
  expect(requestJson.mock.calls[1][1].body).toMatchObject({ decision: 'Invite now', expectedRevision: 2, inputHash: 'pending' });
  requestJson.mockResolvedValueOnce({ ...panel, provisional: false, revision: 3,
    members: [{ ...panel.members[0], rank: undefined, decision: 'Invite now' }] });
  fireEvent.click(screen.getByText('Reload panel'));
  await screen.findByText('Invite · 1', { selector: 'strong' });
  expect(screen.getByText('Invite · 1', { selector: 'summary' })).toBeInTheDocument();
  expect(screen.getByLabelText('Plan for Maya')).toHaveDisplayValue('Invite');
  expect(screen.queryByText(/First round|Invite now/)).toBeNull();
  requestJson.mockRejectedValueOnce({ status: 403 });
  fireEvent.click(screen.getByText('Review invitation drafts'));
  expect(await screen.findByText(/Drafts are locked/)).toBeVisible();
  expect(reviewDrafts).not.toHaveBeenCalled();
});

test('Invite shows the opening, expands the full note and leaves staff cautions visible', () => {
  const note = 'Evaluates radar timing. Published a comparison of two instruments (ref. 6).';
  const { rerender } = render(<PanelNote candidate={{ reasoning: note + ' [Coauthor COI: check overlap]' }} />);
  expect(screen.getByText('[Coauthor COI: check overlap]')).toBeVisible();
  expect(screen.getByText(note)).not.toBeVisible();
  fireEvent.click(screen.getByText('Evaluates radar timing.'));
  expect(screen.getByText(note)).toBeVisible();
  rerender(<PanelNote candidate={{ reasoning: 'Strong topical match' }} />);
  expect(screen.getByText('Strong topical match')).toBeVisible();
  rerender(<PanelNote candidate={{ reasoning: 'Manually added by staff.' }} />);
  expect(screen.getByText('Not assessed')).toBeVisible();
  rerender(<PanelNote candidate={{ reasoning: 'Recommended by applicant.', keywords: 'Ice dynamics' }} />);
  expect(screen.getByText('Ice dynamics')).toBeVisible();
});

test('pilot comparison has three columns and only shows rationale and draft controls for exact links', async () => {
  const saved = { ...maya, pilotReviewer: true, isSyntheticReviewer: false, reasoning: 'Evaluates timing. Published a study.' };
  requestJson.mockReset().mockResolvedValue(current);
  const { rerender } = render(<Panel {...props} pilot roster={[saved]} saved={[saved]} />);
  await screen.findByLabelText('Plan for Maya');
  expect(screen.getAllByRole('columnheader').map(c => c.textContent)).toEqual([
    'Reviewer · plan order', 'What they bring to the panel', 'Decision',
  ]);
  expect(screen.getByText('Evaluates timing.')).toBeVisible();
  expect(screen.getByText('1 planned')).toBeVisible();
  expect(screen.getByText('Review invitation drafts')).toBeEnabled();
  rerender(<Panel {...props} pilot roster={[{ ...saved, potentialReviewerId: 'other' }]} saved={[]} />);
  expect(screen.queryByText('Evaluates timing.')).toBeNull();
  expect(screen.getByText('Review invitation drafts')).toBeDisabled();
  expect(screen.getByLabelText('Plan for Maya')).toBeDisabled();
});

test.each([true, false])('Track waits for current reserve rankings (available: %s)', async available => {
  const target = { requestId: 'request', suggestionId: 'a', reviewerId: 'p' };
  const saved = { stage: 'Saved', contact: 'Ready', eligible: true, decision: 'Undecided' };
  const members = [{ ...saved, id: 'a', name: 'Ada' }, { ...saved, id: 'b', name: 'Bea',
    listedAddress: true, ...(available && { rank: 1, decision: 'Reserve' }) }];
  requestJson.mockResolvedValueOnce({ areas: [], dependencies: [], canEdit: true, members,
    unavailableReserves: [{ rank: 1, name: 'Cal', reason: 'Declined' }] });
  const reviewDrafts = jest.fn();
  render(<Panel pilot focusReserves target={target} reviewDrafts={reviewDrafts} />);
  expect(await screen.findByText(/Former reserve #1 · Cal · Declined/)).toBeVisible();
  expect(screen.getByText(/Listed by the applicant/)).toBeVisible();
  expect(available ? screen.getByText('Reserve order') : screen.getByText(/No ranked reserves/)).toHaveFocus();
  expect(reviewDrafts).not.toHaveBeenCalled();
});


test.each([409, 503, 403])('pilot position change recovers safely after %i', async status => {
  const target = { requestId: 'test', suggestionId: 'b', reviewerId: 'pb' };
  const members = ['a', 'b', 'c'].map((id, i) => ({ id, reviewerId: 'p' + id, name: id, rank: i + 1,
    decision: 'Reserve', eligible: true, stage: 'Saved', contact: 'Ready' }));
  const panel = { revision: 4, inputHash: 'hash', areas: [], dependencies: [], canEdit: true, members };
  requestJson.mockReset().mockResolvedValueOnce(panel).mockRejectedValueOnce({ status });
  if (status !== 403) requestJson.mockResolvedValueOnce(panel);
  render(<Panel pilot target={target} />);
  fireEvent.click(screen.getByText('Plan panel and reserves'));
  fireEvent.change(await screen.findByLabelText('Position for a'), { target: { value: '2' } });
  expect(requestJson.mock.calls[1][1].body).toEqual({ view: 'panel', requestId: 'test',
    action: 'reorder', suggestionId: 'a', reviewerId: 'pa', reserveIds: ['b', 'c', 'a'],
    expectedRevision: 4, inputHash: 'hash' });
  if (status === 403) {
    await screen.findByText(/Cannot verify the panel/);
    expect(screen.queryByLabelText('Reserve order')).toBeNull();
  } else {
    await screen.findByText(/Panel refreshed/);
    expect(screen.getByLabelText('Position for a')).toHaveValue('0');
    expect(screen.getByLabelText('Move a')).toHaveFocus();
  }
  expect(requestJson.mock.calls.filter(([, options]) => options.method === 'POST')).toHaveLength(1);
});

test.each(['Invite now', 'Reserve'])('pilot allows %s without specialty confirmation', async decision => {
  const initial = { ...current, confirmed: false, members: [{ ...current.members[0], decision: 'Undecided' }] };
  requestJson.mockReset().mockResolvedValueOnce(initial).mockResolvedValueOnce({ revision: 5 })
    .mockResolvedValueOnce({ ...initial, revision: 5, members: [{ ...initial.members[0], decision }] });
  render(<Panel {...props} pilot />);
  const select = await screen.findByLabelText('Plan for Maya');
  expect(screen.getByText('No specialty ratings are available for this proposal.')).toBeInTheDocument();
  expect(screen.queryByText(/Confirm specialties in Find/)).toBeNull();
  expect(select).toBeEnabled();
  fireEvent.change(select, { target: { value: decision } });
  expect(await screen.findByDisplayValue(decision === 'Invite now' ? 'Invite' : 'Reserve')).toBeInTheDocument();
  expect(requestJson.mock.calls[1][1].body).toMatchObject({ decision, id: 'a' });
});
