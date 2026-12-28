/** @jest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ReviewersTab from '../../shared/components/reviewers/ReviewersTab';

const mockRouter = { pathname: '/workbench/[requestId]', push: jest.fn() };
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('../../shared/components/reviewers/ReviewerManagePanel', () => function ManageStub() { return <div>Manage reviews</div>; });
jest.mock('../../shared/components/reviewers/ReviewerFindPanel', () => () => null);
jest.mock('../../shared/components/reviewers/ReviewerInvitePanel', () => () => null);
jest.mock('../../shared/components/reviewers/FollowUpRoster', () => ({
  TrackDecisions: ({ onInvite }) => <button onClick={onInvite}>Choose from reserves</button>,
}));

const requestId = 'aaaaaaaa-1111-1111-1111-111111111111';
const context = { requestId, cycleCode: 'J27', phaseLayout: true, peerReviewPilot: true };
const originalFetch = global.fetch;
let partial;

beforeEach(() => {
  mockRouter.query = { sub: 'roster', proposalFile: 'chosen' };
  partial = false;
  global.fetch = jest.fn(async url => {
    if (url.includes('decline-referrals')) return { ok: true, json: async () => ({ referrals: [] }) };
    if (partial && url.includes('my-candidates')) return { ok: false, json: async () => ({}) };
    return { ok: true, json: async () => ({ success: true, proposals: [{
      reviewers: [],
      noResponseHistory: [{ suggestionId: 'past', name: 'Past', responseType: 'no_response', invited: true }],
      candidates: [{ suggestionId: 'd', name: 'Decliner', declined: true, invited: true }],
    }] }) };
  });
});
afterEach(() => {
  global.fetch = originalFetch;
  jest.restoreAllMocks();
  mockRouter.push.mockClear();
});

test('a roster bookmark selects Track, retries partial loads and survives a switch to standard', async () => {
  partial = true;
  render(<ReviewersTab requestId={requestId} context={context} phaseLayout />);
  expect(await screen.findByText('No response')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Track/ })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByText('Roster')).toBeNull();
  expect(screen.getByLabelText('Show')).toHaveDisplayValue('All reviewers');
  partial = false;
  fireEvent.click(screen.getByText('Retry'));
  expect(await screen.findByText('Declined')).toBeInTheDocument();
  expect(screen.queryByText('Retry')).toBeNull();
  fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'track' } });
  expect(mockRouter.push.mock.calls[0][0].query).toEqual({ sub: 'track', proposalFile: 'chosen' });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  fireEvent.click(screen.getByText('Switch to standard'));
  expect(screen.getByText('Roster')).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByLabelText('Show')).toBeNull();
});

test('Track opens follow-up with a route back to reserves and a read-only overview', async () => {
  mockRouter.query.sub = 'track';
  const { rerender } = render(<ReviewersTab requestId={requestId} context={context} phaseLayout />);
  await waitFor(() => expect(screen.getByText('Manage reviews')).toBeInTheDocument());
  expect(screen.getByLabelText('Show')).toHaveDisplayValue('Follow-up');
  fireEvent.click(screen.getByText('Choose from reserves'));
  expect(mockRouter.push.mock.calls[0][0].query).toMatchObject({ sub: 'candidates', focusReviewer: 'reserves' });
  fireEvent.change(screen.getByLabelText('Show'), { target: { value: 'roster' } });
  expect(mockRouter.push.mock.calls[1][0].query.sub).toBe('roster');
  rerender(<ReviewersTab requestId={requestId} context={{ ...context, peerReviewPilot: false }} phaseLayout />);
  expect(screen.getByText('Roster')).toBeInTheDocument();
  expect(screen.queryByLabelText('Show')).toBeNull();
});
