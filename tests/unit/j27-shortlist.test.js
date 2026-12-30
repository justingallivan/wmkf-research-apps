/** @jest-environment jsdom */
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { requestJson } from '../../shared/utils/api-request';
import ReviewerInvitePanel from '../../shared/components/reviewers/ReviewerInvitePanel';

jest.mock('../../shared/components/reviewers/InviteEmailModal', () => function Preview({ candidates, reviewEveryDraft, onReturnToVerify }) {
  return <div role="dialog">{reviewEveryDraft && candidates.map(c => c.email).join(', ')}<button aria-label="Return to Verify" onClick={() => onReturnToVerify({ requestId: 'A', target: 'Ann' })} /></div>;
});
jest.mock('../../shared/utils/api-request', () => ({ requestEnvelope: jest.fn(), requestJson: jest.fn(async () => ({ flaggedPotentialReviewerIds: [] })) }));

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
  expect(check('Ann')).toHaveAttribute('autocomplete', 'off');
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
  expect(screen.getByText('0 received · 1 outstanding · 0 awaiting reply')).toBeVisible();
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
  fireEvent.click(cards.getByRole('button', { name: 'Verify contact for Cal' }));
  expect(screen.getByText('Confirm reviewer and email')).toBeVisible();
  expect(preview()).toHaveTextContent('(1)');
});

test('recorded milestones stay separate from selection, including pending and returned reviews', () => {
  const received = row('Dee', { invited: true, accepted: true, reviewReceivedAt: '2027-01-12' });
  render(panel([row('Ann'), row('Bea', { invited: true }), row('Cal', { invited: true, accepted: true })], {
    reviewers: [{ suggestionId: 'Cal', reviewStatus: 'accepted', lifecycleValid: true }],
    receivedCandidates: [received],
  }));
  fireEvent.click(screen.getByText('Compare expertise and sources'));
  fireEvent.click(check('Ann'));
  for (const [name, stage] of [['Ann', 'Saved'], ['Bea', 'Invited'], ['Cal', 'Accepted'], ['Dee', 'Received']]) {
    const rail = screen.getByRole('list', { name: 'Review progress for ' + name });
    expect(rail.querySelector('[aria-current="step"]')).toHaveTextContent(stage);
    expect(within(rail).getAllByRole('listitem')).toHaveLength(4);
  }
  expect(screen.queryByLabelText('Select Dee')).toBeNull();
  expect(screen.queryByLabelText('Include Bea in batch')).toBeNull();
  expect(preview()).toHaveTextContent('(1)');
});

test('a manual receipt alone does not fabricate earlier milestones or expose batch actions', () => {
  render(panel([], { receivedCandidates: [row('Ann', { reviewReceivedAt: '2027-01-12' })] }));
  fireEvent.click(screen.getByText('Compare expertise and sources'));
  const rail = screen.getByRole('list', { name: 'Review progress for Ann' });
  expect(rail).toHaveTextContent('Invited (not recorded)');
  expect(rail).toHaveTextContent('Accepted (not recorded)');
  expect(rail.querySelector('[aria-current="step"]')).toHaveTextContent('Received');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('button', { name: /Review drafts/ })).toBeNull();
});

test('Invite verifies a missing address with evidence and keeps the Chairs hold', async () => {
  const { requestEnvelope } = require('../../shared/utils/api-request');
  const refresh = jest.fn();
  const reviewer = row('Ann', { email: null, personEtag: 'v1', potentialReviewerId: 'p',
    facultyPageUrl: 'https://example.org/ann' });
  render(panel([reviewer], { onRefresh: refresh, invitationHold: 'held' }));
  fireEvent.click(screen.getByRole('button', { name: 'Verify contact' }));
  const verify = screen.getByRole('button', { name: "I've verified this reviewer" });
  expect(verify).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ann@example.org' } });
  requestEnvelope.mockResolvedValueOnce({ ok: false, data: { message: 'Address changed' } });
  fireEvent.click(verify);
  expect(await screen.findByText('Address changed')).toBeVisible();
  expect(refresh).not.toHaveBeenCalled();
  expect(requestEnvelope).toHaveBeenCalledWith('/api/workbench/reviewer-address-trust', expect.objectContaining({
    body: expect.objectContaining({ requestId: 'A', suggestionId: 'Ann', action: 'verify_person_and_address',
      email: 'ann@example.org', evidenceUrl: reviewer.facultyPageUrl, evidenceType: 'institution_page',
      verifiedContact: { expectedPersonId: 'p', expectedEmptyEmailEtag: 'v1' } }),
  }));
  requestEnvelope.mockResolvedValueOnce({ ok: true, data: { success: true } });
  fireEvent.click(verify);
  await waitFor(() => expect(verify).not.toBeInTheDocument());
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(preview()).toBeDisabled();
});

test('an applicant-listed address found on the reviewer\'s papers says so in the Invite list', async () => {
  const { requestEnvelope } = require('../../shared/utils/api-request');
  requestEnvelope.mockImplementation(async (url) => (String(url).startsWith('/api/workbench/applicant-address-evidence')
    ? { ok: true, data: { success: true, evidence: { ann: { email: 'ann@example.org', paperCount: 12, orMore: false, latestYear: 2026 } } } }
    : undefined));
  try {
    render(panel([row('Ann', { email: 'Ann@example.org', addressAction: 'quick_check', addressListedByApplicant: true, potentialReviewerId: 'p', personEtag: 'v1' })]));
    expect(await screen.findByText('Saved, address listed by the applicant. Corresponding author at this address on 12 papers, latest 2026.')).toBeVisible();
  } finally {
    requestEnvelope.mockReset();
  }
});

test('an unchecked address the applicant listed says so in the Invite list and can still be selected', () => {
  render(panel([row('Ann', { addressAction: 'quick_check', addressListedByApplicant: true, potentialReviewerId: 'p', personEtag: 'v1' })]));
  expect(screen.getByText('Saved, address listed by the applicant, not independently checked')).toBeVisible();
  expect(screen.queryByText('Saved, address not checked')).toBeNull();
  expect(check('Ann')).toBeEnabled();
});

test('Verify handles manual addresses once, and invalidates a selection when evidence changes', async () => {
  const { requestEnvelope } = require('../../shared/utils/api-request');
  const refresh = jest.fn();
  const ann = row('Ann', { addressAction: 'quick_check', potentialReviewerId: 'p', personEtag: 'v1',
    facultyPageUrl: 'https://example.org/ann' });
  const { rerender } = render(panel([ann], { onRefresh: refresh }));
  // Advise-only (2026-12-29): an unchecked address can be selected; Verify is optional.
  expect(check('Ann')).toBeEnabled();
  expect(screen.getByText('Saved, address not checked')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Verify contact' }));
  expect(screen.queryByLabelText('Email')).toBeNull();
  expect(screen.queryByRole('combobox')).toBeNull();
  requestEnvelope.mockResolvedValueOnce({ ok: true, data: { success: true } });
  fireEvent.click(screen.getByText("I've verified this reviewer"));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(requestEnvelope).toHaveBeenLastCalledWith('/api/workbench/reviewer-address-trust', expect.objectContaining({
    body: expect.objectContaining({ email: ann.email, evidenceUrl: ann.facultyPageUrl,
      verifiedContact: { expectedPersonId: 'p', expectedPersonEtag: 'v1', expectedEmail: ann.email } }),
  }));
  rerender(panel([{ ...ann, addressAction: 'ready' }]));
  fireEvent.click(check('Ann'));
  expect(preview()).toBeEnabled();
  rerender(panel([ann]));
  expect(check('Ann')).not.toBeChecked();
  expect(preview()).toBeDisabled();
  rerender(panel([{ ...ann, addressAction: 'ready' }]));
  expect(check('Ann')).not.toBeChecked();
});

test('conflicts require an explicit choice in Verify and keep the repair option', () => {
  const ann = row('Ann', { addressAction: 'blocked', verificationChoices: ['ann@example.org', 'found@example.org'],
    facultyPageUrl: 'https://example.org/ann' });
  render(panel([ann]));
  expect(check('Ann')).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Verify contact' }));
  const submit = screen.getByText("I've verified this reviewer");
  expect(submit).toBeDisabled();
  expect(screen.getByText(/request repair/)).toBeVisible();
  fireEvent.click(screen.getByRole('radio', { name: /found@example.org/ }));
  expect(submit).toBeEnabled();
});

test('replacement entry focuses a ready reserve and leaves the batch empty', () => {
  const view = () => panel([row('Ada', { addressAction: 'blocked' }), row('Bea'), row('Cal')], { focusReserves: true, canManage: true });
  const { rerender } = render(view());
  expect(check('Bea')).toHaveFocus();
  expect(check('Bea')).not.toBeChecked();
  expect(preview()).toBeDisabled();
  check('Cal').focus();
  rerender(view());
  expect(check('Cal')).toHaveFocus();
});

test('revoked invitations remain historical without reminder or release actions', () => {
  render(panel([row('Casey', { invited: true, invitationRevoked: true, canRemove: false })], { canManage: true }));
  expect(screen.getByText('Invitation revoked')).toBeVisible();
  expect(screen.queryByText('Awaiting reply')).toBeNull();
  expect(screen.queryByRole('button', { name: /Send reminder/ })).toBeNull();
  expect(check('Casey')).toBeDisabled();
});

test('return from draft preview focuses the affected reviewer after the refresh', () => {
  const rows = [row('Bea'), row('Ann')];
  const { rerender } = render(panel(rows, { onRefresh: jest.fn() }));
  fireEvent.click(check('Ann'));
  fireEvent.click(preview());
  rerender(panel(rows, { loading: true }));
  fireEvent.click(screen.getByRole('button', { name: 'Return to Verify' }));
  rerender(panel([rows[0], row('Ann', { addressAction: 'quick_check' })]));
  expect(screen.getByRole('button', { name: 'Verify contact' })).toHaveFocus();
});

test('the pilot reopens after verification and rejects reassigned profiles even with the same name', async () => {
  const rows = [row('Ann', { potentialReviewerId: 'person', showScientificEvidence: true,
    isSyntheticReviewer: true, addressAction: 'ready', affiliation: 'Prior institution' })];
  let reviewerId = 'person';
  requestJson.mockImplementation(async (url, options) => {
    if (!url.includes('scientific-evidence')) return { flaggedPotentialReviewerIds: [] };
    if (options.method === 'POST') return { revision: 1, draftIds: ['Ann'] };
    return { revision: 1, inputHash: 'version', canEdit: true, confirmed: true, areas: [], dependencies: [],
      members: [{ name: 'Ann', id: 'Ann', reviewerId, eligible: true, decision: 'Invite now', stage: 'Saved' }] };
  });
  render(panel(rows));
  const review = await screen.findByText('Review invitation drafts');
  fireEvent.click(review);
  fireEvent.click(await screen.findByRole('button', { name: 'Return to Verify' }));
  expect(review).toBeEnabled();
  fireEvent.click(review);
  expect(await screen.findByRole('dialog')).toHaveTextContent('Ann@example.org');
  fireEvent.click(screen.getByRole('button', { name: 'Return to Verify' }));
  reviewerId = 'another';
  fireEvent.click(screen.getByText('Reload panel'));
  await screen.findByText('Reviewer changed. Refresh Invite.');
  const region = within(screen.getByRole('region', { name: 'Panel plan' }));
  expect(region.queryByText('Prior institution')).toBeNull();
  expect(region.getByLabelText('Plan for Ann')).toBeDisabled();
  expect(review).toBeDisabled();
});

test('a delivery hold permits only authorized evidence reads, even with no other candidates', async () => {
  const key = 'j27:invitation:a:ann';
  localStorage.setItem(key, 'verify');
  try {
    requestJson.mockImplementation(async url => url.includes('scientific-evidence')
      ? { works: [], suggestions: [], fitAvailable: true } : { flaggedPotentialReviewerIds: [] });
    render(panel([row('Ann', { potentialReviewerId: 'person', showScientificEvidence: true,
      isSyntheticReviewer: true, addressAction: 'ready' })]));
    fireEvent.click(screen.getByText('View saved evidence (read only)'));
    fireEvent.click(screen.getByText('Scientific evidence +'));
    await screen.findByText(/No confirmed work/);
    expect(screen.getByText('View specialty fit')).toBeInTheDocument();
    expect(screen.queryByText('Add work')).toBeNull();
    expect(screen.queryByText('Review invitation drafts')).toBeNull();
  } finally {
    localStorage.removeItem(key);
  }
});
