/** @jest-environment jsdom */
import { render, screen, fireEvent, within } from '@testing-library/react';
import ReviewerInvitePanel from '../../shared/components/reviewers/ReviewerInvitePanel';

jest.mock('../../shared/components/reviewers/InviteEmailModal', () => function Preview({ candidates, reviewEveryDraft }) {
  return <div role="dialog">{reviewEveryDraft && candidates.map(c => c.email).join(', ')}</div>;
});
jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn(async () => ({ flaggedPotentialReviewerIds: [] })) }));

const row = (name, extra) => ({
  suggestionId: name, name, email: name + '@example.org', canRemove: true,
  invited: false, accepted: false, declined: false, ...extra,
});
const panel = (candidates, props) => <ReviewerInvitePanel requestId="A" shortlist candidates={candidates}
  invitationHold="allowed" {...props} />;
const check = name => screen.getByRole('checkbox', { name: 'Select ' + name });
const preview = () => screen.getByRole('button', { name: /Review drafts/ });

test('five is guidance, selection is temporary and only selected names reach the composer', () => {
  const rows = ['Ann', 'Bea', 'Cal', 'Dee', 'Eli', 'Flo'].map(name => row(name));
  const { rerender } = render(panel(rows));
  expect(screen.getByText(/typical first round/)).toBeVisible();
  expect(preview()).toBeDisabled();
  expect(screen.queryByRole('dialog')).toBeNull();
  for (const c of rows) fireEvent.click(check(c.name));
  expect(preview()).toHaveTextContent('(6)');
  fireEvent.click(screen.getByText('Clear batch'));
  expect(preview()).toBeDisabled();
  fireEvent.click(check('Ann'));
  fireEvent.click(check('Bea'));
  fireEvent.click(check('Ann'));
  expect(screen.getByText(/In reserve · Ann/)).toBeVisible();
  expect(within(screen.getByRole('list', { name: 'Saved shortlist' })).getByText('Ann')).toBeVisible();
  fireEvent.click(preview());
  expect(screen.getByRole('dialog')).toHaveTextContent(/^Bea@example.org$/);
  rerender(panel(rows, { requestId: 'B' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(check('Bea')).not.toBeChecked();
});

test('comparison includes open commitments and reserves, excluding ended and already contacted rows from the batch', () => {
  const rows = [
    row('Ann', { keywords: 'Thermal imaging', sources: ['pubmed'] }),
    row('Bea', { email: null }),
    row('Cal', { accepted: true, invited: true, canRemove: false }),
    row('Dee', { accepted: true, invited: true, canRemove: false }),
    row('Eli', { emailSentAt: '2027-01-01', canRemove: false }),
  ];
  render(panel(rows, { reviewers: [{ suggestionId: 'Cal', lifecycleValid: true, reviewStatus: 'under_review' },
    { suggestionId: 'Dee', lifecycleValid: true, reviewStatus: 'released' }] }));
  expect(check('Bea')).toBeDisabled();
  expect(check('Eli')).toBeDisabled();
  expect(screen.queryByText(/typical first round/)).toBeNull();
  const compare = screen.getByText('Compare expertise and sources');
  fireEvent.click(compare);
  const scope = within(compare.parentElement);
  const add = scope.getByRole('button', { name: 'Include Ann in batch' });
  fireEvent.click(add);
  expect(check('Ann')).toBeChecked();
  fireEvent.click(add);
  expect(check('Ann')).not.toBeChecked();
  expect(scope.getByText('Cal')).toBeVisible();
  expect(scope.queryByText('Dee')).toBeNull();
  expect(scope.getByText(/Thermal imaging/)).toBeVisible();
  expect(scope.getByText(/Source · pubmed/)).toBeVisible();
  expect(scope.getAllByText('No saved expertise keywords')).toHaveLength(2);
});

test('changed contacts, holds, duplicate addresses and pending releases cannot silently enter a draft', () => {
  const rows = [row('Ann'), row('Bea', { email: 'ANN@example.org' })];
  const { rerender } = render(panel(rows, { invitationHold: 'held' }));
  fireEvent.click(check('Ann'));
  expect(preview()).toBeDisabled();
  rerender(panel(rows));
  fireEvent.click(check('Bea'));
  expect(preview()).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('share an email');
  rerender(panel([rows[0], row('Bea')]));
  expect(check('Bea')).not.toBeChecked();
  expect(preview()).toHaveTextContent('(1)');
  rerender(panel([row('Ann', { invited: true, canRemove: false }), row('Bea')]));
  expect(check('Ann for release')).not.toBeChecked();
  expect(preview()).toBeDisabled();
  fireEvent.click(check('Ann for release'));
  fireEvent.click(check('Bea'));
  expect(preview()).toBeDisabled();
  expect(screen.getByText(/Mixed selection/)).toBeVisible();
  rerender(panel(rows, { canManage: false }));
  expect(check('Ann')).toBeDisabled();
  expect(check('Ann')).not.toBeChecked();
  expect(preview()).toBeDisabled();
});

test('comparison order stays stable and an invalid lifecycle never counts as a commitment', () => {
  render(panel([row('Ann'), row('Bea'), row('Cal', { accepted: true, invited: true, canRemove: false })],
    { reviewers: [{ suggestionId: 'Cal', reviewStatus: 'accepted', lifecycleValid: false }] }));
  expect(screen.getByText(/Commitments may be incomplete/)).toBeVisible();
  fireEvent.click(screen.getByText('Compare expertise and sources'));
  const add = screen.getByRole('button', { name: 'Include Bea in batch' });
  fireEvent.click(add);
  expect(screen.getAllByRole('heading').map(h => h.textContent)).toEqual(['Ann', 'Bea']);
  expect(screen.queryByText('Review owed')).toBeNull();
});

jest.mock('../../shared/components/reviewers/CandidateEditModal', () => function Editor({ candidate }) {
  return <div role="dialog">Editing {candidate.name}</div>;
});

test('comparison distinguishes the four next steps and routes missing email to contact editing', () => {
  render(panel([row('Ann'), row('Bea'), row('Cal', { email: null }),
    row('Dee', { accepted: true, invited: true, canRemove: false })],
  { reviewers: [{ suggestionId: 'Dee', reviewStatus: 'accepted', lifecycleValid: true }] }));
  const summary = screen.getByText('Compare expertise and sources');
  fireEvent.click(summary);
  const cards = within(summary.parentElement);
  fireEvent.click(cards.getByRole('button', { name: 'Include Ann in batch' }));
  expect(cards.getByText('Selected for invitation')).toBeVisible();
  expect(cards.getByText('Return to reserve')).toBeVisible();
  expect(cards.getByText('Include in batch')).toBeVisible();
  expect(cards.getByText('Follow up in Track')).toBeVisible();
  expect(cards.getByText('Needs email')).toBeVisible();
  fireEvent.click(cards.getByRole('button', { name: 'Edit contact for Cal' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Editing Cal');
  expect(preview()).toHaveTextContent('(1)');
});
