/** @jest-environment jsdom */
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CandidateEvaluationContext } from '../../shared/components/reviewers/CandidateEvaluationContext';
import SearchContactModals from '../../shared/components/reviewers/search/SearchContactModals';
import InviteEmailModal from '../../shared/components/reviewers/InviteEmailModal';

const person = { name: 'Mira Chen', suggestionId: 'id1', affiliation: 'Example Lab',
  email: 'mira@example.org', website: 'https://lab.example/chen' };
const submit = () => screen.getByRole('button', { name: 'Confirm reviewer and email' });
const check = () => screen.getByRole('checkbox', { name: /I checked this source/ });
const find = (confirm, candidate = person, close = jest.fn()) => (
  <CandidateEvaluationContext.Provider value>
    <SearchContactModals confirmingContact={candidate} setConfirmingContact={close} confirmIdentityContact={confirm} />
  </CandidateEvaluationContext.Provider>
);

test('one explicit attestation records exact contact and source only after review', async () => {
  const confirm = jest.fn().mockResolvedValue(true);
  render(find(confirm));
  expect(screen.getAllByRole('checkbox')).toHaveLength(1);
  expect(screen.getByRole('link', { name: /Open lab.example/ })).toHaveAttribute('href', person.website);
  expect(submit()).toBeDisabled();
  fireEvent.click(check());
  fireEvent.change(screen.getByDisplayValue(person.email), { target: { value: 'new@example.org' } });
  expect(check()).not.toBeChecked();
  expect(submit()).toBeDisabled();
  fireEvent.click(check());
  fireEvent.change(screen.getByDisplayValue(person.affiliation), { target: { value: 'New lab' } });
  expect(check()).not.toBeChecked();
  fireEvent.click(check());
  fireEvent.change(screen.getByLabelText('Evidence link'), { target: { value: 'https://lab.example/team' } });
  expect(submit()).toBeDisabled();
  fireEvent.click(check());
  fireEvent.click(submit());
  await waitFor(() => expect(confirm).toHaveBeenCalledWith(person,
    { email: 'new@example.org', affiliation: 'New lab', website: person.website },
    { evidenceType: 'institution_page', evidenceUrl: 'https://lab.example/team', note: null }));
});

test('reviewer switch, invalid evidence and cancellation cannot carry verification forward', () => {
  const confirm = jest.fn();
  const close = jest.fn();
  const { rerender } = render(find(confirm));
  fireEvent.click(check());
  rerender(find(confirm, { ...person, name: 'Another reviewer', website: 'javascript:bad()' }, close));
  expect(submit()).toBeDisabled();
  expect(screen.queryByRole('link', { name: /Open lab.example/ })).toBeNull();
  expect(check()).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'other' } });
  expect(check()).toBeDisabled();
  fireEvent.change(screen.getByLabelText('What did you check?'), { target: { value: 'Directory' } });
  fireEvent.click(check());
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'institution_page' } });
  expect(check()).not.toBeChecked();
  fireEvent.click(screen.getByText('Leave unverified'));
  expect(close).toHaveBeenCalledWith(null);
  expect(confirm).not.toHaveBeenCalled();
});

test('conflicting addresses retain the explicit choice', () => {
  render(find(jest.fn(), { ...person, addressConflict: { storedEmail: person.email, foundEmail: 'b@example.org' } }));
  expect(screen.getByText('Confirm reviewer & choose email')).toBeVisible();
  expect(screen.queryByText('Independent confirmation')).toBeNull();
});

test('draft records exact evidence, respects stale previews and never sends an invitation', async () => {
  const calls = [];
  const original = global.fetch;
  global.fetch = jest.fn(async (url, opts) => {
    if (url.includes('reviewer-address-trust')) calls.push(JSON.parse(opts.body));
    const data = url.includes('render-emails') ? { drafts: [{
      candidateName: person.name, candidateEmail: person.email, suggestionId: 'id1', skipped: 'email_research_only',
    }] } : { success: true, timeline: {}, isDefault: true };
    return { ok: true, status: 200, json: async () => data };
  });
  const modal = stale => <InviteEmailModal requestId="req" candidates={[person]} reviewEveryDraft previewStale={stale} onClose={jest.fn()} />;
  try {
    const { rerender } = render(modal(false));
    await screen.findByText('Independent confirmation');
    expect(submit()).toBeDisabled();
    fireEvent.click(check());
    fireEvent.click(submit());
    await waitFor(() => expect(calls).toEqual([{ requestId: 'req', suggestionId: 'id1', action: 'verify_person_and_address',
      email: person.email, evidenceType: 'institution_page', evidenceUrl: person.website }]));
    rerender(modal(true));
    expect(submit()).toBeDisabled();
    expect(global.fetch.mock.calls.some(([url]) => url.includes('send-emails'))).toBe(false);
  } finally {
    global.fetch = original;
  }
});

test('address-only review reuses a publication without assigning it as the profile website', async () => {
  const verify = jest.fn().mockResolvedValue(true);
  const paper = 'https://journal.example/article';
  const candidate = { ...person, website: '', emailSource: 'web_search',
    contactEnrichment: { emailEvidence: { publications: [{ url: paper }] } } };
  render(<CandidateEvaluationContext.Provider value>
    <SearchContactModals editingContact={candidate} setEditingContact={jest.fn()} verifyAddressContact={verify} />
  </CandidateEvaluationContext.Provider>);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'corrected@example.org' } });
  expect(screen.getByLabelText('Evidence link')).toHaveValue(paper);
  fireEvent.click(check());
  fireEvent.click(submit());
  await waitFor(() => expect(verify).toHaveBeenCalledWith(candidate, { email: 'corrected@example.org' },
    { evidenceType: 'publication_corresponding_author', evidenceUrl: paper, note: null }));
});
