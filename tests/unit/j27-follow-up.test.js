/** @jest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import ReviewerManagePanel from '../../shared/components/reviewers/ReviewerManagePanel';

jest.mock('@vercel/blob/client', () => ({ upload: jest.fn() }));
jest.mock('../../shared/components/reviewers/email-template-store', () => ({
  ...jest.requireActual('../../shared/components/reviewers/email-template-store'),
  loadEmailTemplateState: jest.fn(async () => ({ templates: { invitation: { subject: 'Invitation', body: 'Hello {{externalLink}}' }, materials: { subject: 'S', body: 'B' }, followup: {}, thankyou: {} }, raw: {}, shared: {}, ownStatus: 'absent', sharedAvailable: true })),
  loadEmailTemplates: jest.fn(async () => ({ materials: { subject: 'S', body: 'B' }, followup: {}, thankyou: {} })),
}));
jest.mock('../../shared/components/reviewers/ReviewerCloseoutModal', () => function CloseoutStub() { return null; });

import { TrackDecisions, followUpRoster } from '../../shared/components/reviewers/FollowUpRoster';

const due = (name, date, extra) => ({ name, suggestionId: name, lifecycleValid: true, reviewStatus: 'under_review',
  effectiveReviewDeadline: date, ...extra });
const pending = { name: 'Pending', invited: true, suggestionId: 'pending', emailSentAt: '2027-01-01' };
const list = [due('Today', '2027-01-18'), due('Late', '2027-01-17'), due('Missing', null),
  due('Received', '2027-01-10', { reviewReceivedAt: '2027-01-15' }),
  due('Closed', '2027-01-10', { reviewStatus: 'complete' })];

test('UTC deadline ordering excludes returns, closures and stale pending copies', () => {
  const rows = followUpRoster(list, [pending, { ...pending, suggestionId: 'Late' }, { ...pending, suggestionId: 'old', declined: true }], '2027-01-18');
  expect(rows.map(row => row.reviewer.name)).toEqual(['Late', 'Missing', 'Pending', 'Today', 'Received', 'Closed']);
  expect(rows.filter(row => row.overdue)).toHaveLength(1);
});

test('one roster, activity from the name, no reply action after a response or in preview', () => {
  const panel = (rows, props) => <ReviewerManagePanel followUp mode="track" proposal={{ proposalId: 'req' }}
    reviewers={rows} pendingInvites={[pending]} canManage onGoToInvite={jest.fn()} {...props} />;
  const { rerender } = render(panel([due('Late', '2024-01-01')]));
  expect(screen.getAllByRole('table')).toHaveLength(1);
  expect(screen.getByText('Review overdue')).toBeVisible();
  expect(screen.getByText('Reply date unavailable')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Request reply' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Pending' }));
  expect(screen.getByRole('dialog')).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('Close activity history'));
  rerender(panel([], { previewReadOnly: true, canManage: false }));
  expect(screen.queryByText('Request reply')).toBeNull();
  rerender(panel([due('Accepted', null, { suggestionId: 'pending' })]));
  expect(screen.queryByText('Request reply')).toBeNull();
  expect(screen.getByText('Deadline unavailable')).toBeVisible();
});

jest.mock('../../shared/components/reviewers/ReleaseEmailModal', () => function Release({ suggestionIds }) {
  return <div role="dialog">{suggestionIds.join(',')}</div>;
});
const props = {
  requestId: 'req', pending: [pending], canEdit: true, reportsHref: '/reports',
  proposal: { proposalId: 'req', reviewers: [1, 2, 3].map(i => ({ suggestionId: String(i), reviewReceivedAt: '2027-02-01' })),
    reviewSynthesisState: { ready: false, blockers: [{ ...pending, reason: 'active_invitation' }] } },
  candidates: [{ suggestionId: 'reserve', canRemove: true, email: 'r@example.org' }], removed: [{ declined: true }],
};
test('three received and a verified pending blocker allow reading first and explicit individual resolution', () => {
  const { rerender } = render(<TrackDecisions {...props} />);
  expect(screen.getByText('Read reviews')).toHaveAttribute('href', '/reports');
  expect(screen.getByText('View reserve order')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByText('Review release options'));
  expect(screen.getByRole('dialog')).toHaveTextContent(/^pending$/);
  rerender(<TrackDecisions {...props} canEdit={false} />);
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
});
test('an extra invitation alone does not imply blocking and a shortfall links to reserves', () => {
  const onInvite = jest.fn();
  const view = <TrackDecisions {...props} proposal={{ ...props.proposal, reviewers: props.proposal.reviewers.slice(1), reviewSynthesisState: null }} onInvite={onInvite} />;
  const { rerender } = render(view);
  expect(screen.queryByText(/Automatic synthesis/)).toBeNull();
  fireEvent.click(screen.getByText('View reserve order'));
  expect(onInvite).toHaveBeenCalledTimes(1);
  rerender(<TrackDecisions {...props} unavailable />);
  expect(screen.queryByRole('button')).toBeNull();
});

test('a failed candidate read leaves reports available without offering a stale release', () => {
  render(<TrackDecisions {...props} candidatesUnavailable />);
  expect(screen.getByText('Read reviews')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
});

test('reply dates use the campaign offset and focus the named blocker without acting', () => {
  const row = (days, today) => followUpRoster([], [pending], today, days)[0];
  const evening = { ...pending, emailSentAt: '2027-01-02T02:00:00Z' };
  expect(followUpRoster([], [evening], '2027-01-08', 7)[0]).toMatchObject({ replyBy: '2027-01-08', overdue: false });
  expect(row(0, '2027-01-01')).toMatchObject({ replyBy: '2027-01-01', overdue: false });
  expect(row(7, '2027-01-09')).toMatchObject({ replyBy: '2027-01-08', overdue: true });
  expect(row(null, '2027-01-09').replyBy).toBeNull();
  const panel = (id) => <ReviewerManagePanel followUp mode="track" focusReviewerId={id}
    proposal={{ proposalId: 'req', respondOffsetDays: 2 }} canManage
    reviewers={[due('Theo', '2020-01-01')]} pendingInvites={[{ ...pending, emailSentAt: '2020-01-01' }]} />;
  const { rerender } = render(panel('pending'));
  expect(screen.getByText('Reply overdue').closest('tr')).toHaveFocus();
  expect(screen.getByText('Due Jan 3, 2020')).toBeVisible();
  rerender(panel('Theo'));
  expect(screen.getByText('Theo').closest('tr')).toHaveFocus();
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a reserve with an address conflict is not advertised as ready', () => {
  render(<TrackDecisions {...props} proposal={{ ...props.proposal, reviewers: [] }}
    candidates={[{ ...props.candidates[0], addressAction: 'blocked' }]} />);
  expect(screen.queryByText('View reserve order')).toBeNull();
});

// Advise-only (2026-12-29): an address that has not been checked no longer holds a reserve back.
test('a reserve with an unchecked address is advertised as ready', () => {
  render(<TrackDecisions {...props} proposal={{ ...props.proposal, reviewers: [] }}
    candidates={[{ ...props.candidates[0], addressAction: 'quick_check' }]} />);
  expect(screen.getByText('View reserve order')).toBeTruthy();
});

test('revocation removes the pending row and stale blocker actions', () => {
  const revoked = { ...pending, invitationRevoked: true };
  expect(followUpRoster([], [revoked])).toEqual([]);
  render(<TrackDecisions {...props} pending={[revoked]} />);
  expect(screen.queryByText('Review release options')).toBeNull();
});


test.each([
  [{ status: 'queued' }, null, 'Automatic synthesis is queued.'],
  [{ status: 'running' }, null, 'Automatic synthesis is generating.'],
  [{ status: 'failed' }, null, 'Latest generation failed.'],
  [{ current: true }, {}, 'Synthesis is current.'],
  [{ current: false }, {}, 'Stored synthesis is stale or predates lifecycle tracking.'],
  [{}, null, 'All participating reviewers are resolved; synthesis is ready.'],
])('completed panel uses synthesis readback %o', (state, synthesis, message) => {
  render(<TrackDecisions {...props} pending={[]} proposal={{ ...props.proposal, proposalId: 'REQ',
    reviewers: [...props.proposal.reviewers, { suggestionId: 'four', reviewReceivedAt: '2027-02-01' }],
    reviewSynthesisState: { ready: true, ...state }, reviewSynthesis: synthesis }} />);
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.getByText('Read reviews')).toBeVisible();
  expect(screen.queryByText('View reserve order')).toBeNull();
});
