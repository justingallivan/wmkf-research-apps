/** @jest-environment jsdom */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CandidateEvaluationContext, evaluationLayoutForRequest } from '../../shared/components/reviewers/CandidateEvaluationContext';
import ReviewerSearchSection, { CandidateCard } from '../../shared/components/reviewers/ReviewerSearchSection';
import SearchControls from '../../shared/components/reviewers/search/SearchControls';

const request = { requestId: 'a', isTestRequest: true, cycleCode: 'J27', phaseLayout: true };
const candidate = {
  name: 'Jane Example', affiliation: 'East University', identityStatus: 'confirmed', pdIdentityConfirmed: true,
  email: 'jane@example.edu', emailSource: 'orcid', expertiseAreas: ['Heat transfer', 'Optics'],
  reasoning: 'Measures heat flow in thin films.', hIndex: 14, totalCitations: 978,
  publications: Array.from({ length: 5 }, (_, i) => ({ title: 'Study ' + i, year: 2026 - i, url: 'https://example.org/' + i })),
};
const card = (data, props) => (
  <CandidateEvaluationContext.Provider value>
    <CandidateCard candidate={data} {...props} />
  </CandidateEvaluationContext.Provider>
);

test('only resolved, matching, admitted J27 test requests get the new Find view', () => {
  expect(evaluationLayoutForRequest('a', request)).toBe(true);
  for (const change of [{ isTestRequest: false }, { phaseLayout: false }, { requestId: 'b' }, { cycleCode: 'J28' }]) {
    expect(evaluationLayoutForRequest('a', { ...request, ...change })).toBe(false);
  }
  expect(evaluationLayoutForRequest('a', null)).toBe(false);
  render(<CandidateCard candidate={candidate} readOnly />);
  expect(screen.getByText('Compare details')).toBeVisible();
  expect(screen.queryByText('Scientific fit and papers')).toBeNull();
});

test('access to rationale, metrics, every dated paper and its source', async () => {
  const user = userEvent.setup();
  render(card(candidate, { readOnly: true, previousResult: true }));
  expect(screen.getByText('Heat transfer · Optics')).toBeVisible();
  const evidence = screen.getByRole('button', { name: 'View evidence' });
  expect(evidence).toHaveAttribute('aria-expanded', 'false');
  expect(screen.queryByText('Compare identity and contact records')).toBeNull();
  await user.click(evidence);
  expect(evidence).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText(/earlier search/)).toBeVisible();
  expect(screen.getByText(candidate.reasoning)).toBeVisible();
  expect(screen.getByText(/h-index 14/)).toHaveTextContent('978 citations');
  await user.click(screen.getByText('More papers (2)'));
  for (const pub of candidate.publications) {
    expect(screen.getByRole('link', { name: 'Open paper ' + pub.title })).toHaveAttribute('href', pub.url);
    expect(screen.getByText(pub.title + ' (' + pub.year + ')')).toBeVisible();
  }
});

test('late enrichment retains a prior consideration history and highlights contradictory contact evidence', () => {
  const { rerender } = render(card({ ...candidate, expertiseAreas: [], publications: [], reasoning: null, name: 'A'.repeat(150) }, { readOnly: true }));
  expect(screen.getByText('Expertise unavailable')).toBeVisible();
  expect(screen.getByText('No scientific rationale available.')).toBeInTheDocument();
  const priorRequestContext = { requests: [{ requestNumber: '111' }, { requestNumber: '222' }], complete: false };
  rerender(card({ ...candidate, contactEnrichment: { dataverseContactEvidence: { priorRequestContext } } },
    { readOnly: true, applicantListed: { email: 'different@example.edu' } }));
  expect(screen.getByText('Email addresses differ across sources.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Hide evidence' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('#111')).toBeInTheDocument();
  expect(screen.getByText('#222')).toBeInTheDocument();
  expect(screen.getByText(/Completed reviews are unconfirmed/)).toBeInTheDocument();
});

test('unconfirmed names keep identity evidence and remedies without attributed metrics', () => {
  render(card({ ...candidate, pdIdentityConfirmed: false, identityStatus: 'unresolved', needsIdentification: true,
    provenance: { kind: 'proposal_named', sources: ['proposal'], seedRole: 'query_seed', groundingWorkIds: [] },
  }, { onConfirmIdentity: jest.fn() }));
  expect(screen.queryByText(/h-index|Scientific fit and papers|Heat transfer · Optics/)).toBeNull();
  expect(screen.getByText(/Recent papers found for this name/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Open paper Study 4' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Confirm identity for Jane Example' })).toBeEnabled();
});

test('search stays explicit with exclusions and settings reachable before starting', async () => {
  const runSearch = jest.fn();
  const user = userEvent.setup();
  render(<CandidateEvaluationContext.Provider value>
    <SearchControls phase="idle" blobUrl="fixture" searchSources={{ pubmed: true }} rosterLoaded
      reviewerCount={5} excludeText="Excluded" onExcludeChange={jest.fn()} onReviewerCountChange={jest.fn()} runSearch={runSearch} />
  </CandidateEvaluationContext.Provider>);
  const settings = screen.getByText('Search settings, referrals and exclusions');
  expect(settings.parentElement.open).toBe(false);
  await user.click(settings);
  expect(screen.getByDisplayValue('Excluded')).toBeVisible();
  expect(runSearch).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Run search' }));
  expect(runSearch).toHaveBeenCalledWith('standard');
});

test('the applicant shortcut moves keyboard focus without starting a search', async () => {
  const user = userEvent.setup();
  render(<CandidateEvaluationContext.Provider value>
    <ReviewerSearchSection requestId="a" slotsPopulated={0} />
  </CandidateEvaluationContext.Provider>);
  await user.click(screen.getByRole('button', { name: 'Applicant suggestions' }));
  expect(document.activeElement).toHaveTextContent('Applicant suggestions');
  expect(document.activeElement.tagName).toBe('P');
});

test('confirmed email does not imply scientific fit or require a second attestation', async () => {
  const user = userEvent.setup();
  const ready = { ...candidate, emailSource: 'scholarly_multi', expertiseMismatch: true };
  const { rerender } = render(card(ready, { readOnly: true }));
  expect(screen.getByTestId('candidate-match-line')).toHaveTextContent(/^jane@example.edu$/);
  expect(screen.queryByText('Ready')).toBeNull();
  expect(screen.getByText('Limited evidence of scientific fit.')).toBeVisible();
  expect(screen.getByText(candidate.reasoning)).not.toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Review papers' }));
  await waitFor(() => expect(screen.getByText(/Recent papers/)).toHaveFocus());
  expect(screen.getByText(/None of the 5 retrieved papers/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Hide evidence' }));
  expect(screen.getByText(candidate.reasoning)).not.toBeVisible();
  rerender(card({ ...ready, expertiseMismatch: false, addressVerificationRequired: true }, { readOnly: true }));
  expect(screen.getByTestId('candidate-match-line')).toHaveTextContent('Email needs verification');
  expect(screen.queryByText('Check email')).toBeNull();
  expect(screen.getByRole('button', { name: 'View evidence' })).toBeVisible();
});

test('batch selection and shortlisting stay independent of viewing evidence', async () => {
  const user = userEvent.setup();
  const onToggle = jest.fn();
  const onAddToInvite = jest.fn();
  const ready = { ...candidate, emailSource: 'scholarly_multi' };
  render(card(ready, { onToggle, checked: false, onAddToInvite }));
  await user.click(screen.getByRole('button', { name: 'View evidence' }));
  expect(onToggle).not.toHaveBeenCalled();
  expect(onAddToInvite).not.toHaveBeenCalled();
  await user.click(screen.getByRole('checkbox', { name: 'Select Jane Example' }));
  expect(onToggle).toHaveBeenCalledTimes(1);
  await user.click(screen.getByText('Save to shortlist'));
  expect(onAddToInvite).toHaveBeenCalledWith(ready);
});

test('ordinary J27 layout needs a matching admitted request and an explicit server bit', () => {
  const admitted = { ...request, isTestRequest: false, peerReviewPilot: true };
  expect(evaluationLayoutForRequest('a', admitted)).toBe(true);
  for (const change of [{ peerReviewPilot: 'true' }, { peerReviewPilot: false }, { cycleCode: 'D26' },
    { phaseLayout: false }, { requestId: 'changed' }]) {
    expect(evaluationLayoutForRequest('a', { ...admitted, ...change })).toBe(false);
  }
});
