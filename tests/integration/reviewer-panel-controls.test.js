/** @jest-environment jsdom */
import { render, fireEvent, screen } from '@testing-library/react';
import Panel from '../../shared/components/reviewers/ReviewerPanelPlan';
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
