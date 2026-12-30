/**
 * @jest-environment jsdom
 *
 * VIP routing in InviteEmailModal (plan: reviewer invitation VIP preview
 * slice). VIP-flagged, skipped, quick-check, edited, expanded, and
 * single-candidate drafts render as full editable cards; everything else
 * collapses to the batch summary. Collapse is view state only — the send
 * payload is unchanged.
 */

import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import InviteEmailModal from '../../shared/components/reviewers/InviteEmailModal';
import { readSseStream } from '../../shared/components/reviewers/sse';

jest.mock('../../shared/components/reviewers/sse', () => ({
  readSseStream: jest.fn(),
}));

function draft(id, name, extra = {}) {
  return {
    suggestionId: id,
    from: 'director@example.org',
    candidateName: name,
    candidateEmail: `${id.toLowerCase()}@example.org`,
    subject: `Invitation for ${name}`,
    body: 'Please use your secure personal link:\nhttps://reviews.wmkeck.org/external/review/send_time_token.pending_authority.not_live',
    externalLinkExpected: true,
    ...extra,
  };
}

function mockJson(data, ok = true) {
  return { ok, status: ok ? 200 : 500, json: async () => data };
}

function mockRender(drafts, offset = null) {
  global.fetch.mockImplementation(async (url) => {
    if (String(url).startsWith('/api/user-preferences')) return mockJson({});
    if (String(url).startsWith('/api/review-manager/campaign-config?')) {
      return mockJson({ requestId: 'req-1', config: { respondOffsetDays: offset } }, offset !== 'offline');
    }
    if (url === '/api/review-manager/campaign-timeline-defaults') {
      return mockJson({ timeline: {}, isDefault: true, malformed: false });
    }
    if (url === '/api/review-manager/render-emails') return mockJson({ drafts });
    if (url === '/api/review-manager/send-emails') {
      return { ok: true, body: { getReader: () => ({ read: jest.fn() }) } };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

const CANDIDATES = [
  { suggestionId: 'S1', name: 'VIP Person', email: 's1@example.org', potentialReviewerId: 'pr-1', vip: true },
  { suggestionId: 'S2', name: 'Standard One', email: 's2@example.org', potentialReviewerId: 'pr-2', vip: false },
  { suggestionId: 'S3', name: 'Standard Two', email: 's3@example.org', potentialReviewerId: 'pr-3', vip: false },
];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(window, 'confirm').mockReturnValue(true);
});

test('VIP drafts render full editable cards; standard drafts collapse to the summary', async () => {
  mockRender([draft('S1', 'VIP Person'), draft('S2', 'Standard One'), draft('S3', 'Standard Two')]);
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByText('2 standard invitations ready')).toBeTruthy());
  // The VIP draft has an editable subject input; collapsed drafts have none.
  expect(screen.getByDisplayValue('Invitation for VIP Person')).toBeTruthy();
  expect(screen.queryByDisplayValue('Invitation for Standard One')).toBeNull();
  // Collapsed names still listed in the summary.
  expect(screen.getByText('Standard One')).toBeTruthy();
  expect(screen.getByText('Standard Two')).toBeTruthy();
});

test('a quick-check draft renders full even when not VIP (collapse must never hide a required confirmation)', async () => {
  mockRender([
    draft('S1', 'VIP Person'),
    draft('S2', 'Standard One', { emailConfidence: { action: 'quick_check', reason: 'generic mailbox' } }),
    draft('S3', 'Standard Two'),
  ]);
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByText('1 standard invitation ready')).toBeTruthy());
  // S2 (quick-check) gets a full card with its editable subject despite vip:false.
  expect(screen.getByDisplayValue('Invitation for Standard One')).toBeTruthy();
  // Only S3 collapsed.
  expect(screen.queryByDisplayValue('Invitation for Standard Two')).toBeNull();
});

test('the ★ VIP badge marks only VIP full cards, not other full cards', async () => {
  mockRender([
    draft('S1', 'VIP Person'),
    draft('S2', 'Standard One', { emailConfidence: { action: 'quick_check', reason: 'generic mailbox' } }),
    draft('S3', 'Standard Two'),
  ]);
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByText('1 standard invitation ready')).toBeTruthy());
  // Two full cards (S1 VIP, S2 quick-check) but exactly one badge, on the VIP card.
  expect(screen.getAllByText('★ VIP')).toHaveLength(1);
});

test('no ★ VIP badge under vipUnknown — even for a snapshotted vip:true (an optimistic save may have rolled back)', async () => {
  mockRender([draft('S1', 'VIP Person'), draft('S2', 'Standard One'), draft('S3', 'Standard Two')]);
  // S1 arrives vip:true in the snapshot; under vipUnknown that value may be an
  // optimistic star whose PUT failed and rolled back after the modal opened, so
  // the badge must not assert it. Every card still renders full (fail closed).
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} vipUnknown onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByDisplayValue('Invitation for Standard Two')).toBeTruthy());
  expect(screen.getByDisplayValue('Invitation for VIP Person')).toBeTruthy();
  expect(screen.queryByText('★ VIP')).toBeNull();
});

test('Review expands a collapsed draft into a full editable card', async () => {
  mockRender([draft('S1', 'VIP Person'), draft('S2', 'Standard One'), draft('S3', 'Standard Two')]);
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByText('2 standard invitations ready')).toBeTruthy());
  fireEvent.click(screen.getAllByRole('button', { name: 'Review' })[0]);
  await waitFor(() => expect(screen.getByDisplayValue('Invitation for Standard One')).toBeTruthy());
  expect(screen.getByText('1 standard invitation ready')).toBeTruthy();
});

test('a single-candidate open renders a full card regardless of VIP state', async () => {
  mockRender([draft('S2', 'Standard One')]);
  render(
    <InviteEmailModal
      requestId="req-1"
      candidates={[CANDIDATES[1]]}
      onClose={() => {}}
      onSent={() => {}}
    />,
  );
  await waitFor(() => expect(screen.getByDisplayValue('Invitation for Standard One')).toBeTruthy());
  expect(screen.queryByText(/standard invitation.* ready/)).toBeNull();
});

test('vipUnknown (flags failed to load) renders EVERY draft full — a read failure must not collapse a VIP', async () => {
  mockRender([draft('S1', 'VIP Person'), draft('S2', 'Standard One'), draft('S3', 'Standard Two')]);
  // Simulate the panel's fail-closed path: flags GET failed, so every
  // candidate arrives vip:false but vipUnknown is set.
  const unknownCandidates = CANDIDATES.map((c) => ({ ...c, vip: false }));
  render(
    <InviteEmailModal
      requestId="req-1"
      candidates={unknownCandidates}
      vipUnknown
      onClose={() => {}}
      onSent={() => {}}
    />,
  );
  await waitFor(() => expect(screen.getByDisplayValue('Invitation for VIP Person')).toBeTruthy());
  expect(screen.getByDisplayValue('Invitation for Standard One')).toBeTruthy();
  expect(screen.getByDisplayValue('Invitation for Standard Two')).toBeTruthy();
  expect(screen.queryByText(/standard invitations? ready/)).toBeNull();
});

test('a draft that would fail the send-time body-integrity gate renders FULL — collapse never hides a missing link or unresolved token', async () => {
  mockRender([
    draft('S1', 'VIP Person'),
    // Missing the secure /external/review/ link → server would withhold it.
    draft('S2', 'Standard One', { body: 'Please use your secure personal link:\n' }),
    // Unresolved {{token}} → server would withhold it.
    draft('S3', 'Standard Two', { body: 'Dear {{candidateName}},\nhttps://reviews.wmkeck.org/external/review/token.value' }),
  ]);
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  // Both defective drafts get full editable cards despite vip:false…
  await waitFor(() => expect(screen.getByDisplayValue('Invitation for Standard One')).toBeTruthy());
  expect(screen.getByDisplayValue('Invitation for Standard Two')).toBeTruthy();
  // …so nothing is left to collapse.
  expect(screen.queryByText(/standard invitations? ready/)).toBeNull();
});

test('a LINKLESS draft renders FULL even when the template expected no link — the send gate withholds every linkless invitation', async () => {
  mockRender([
    draft('S1', 'VIP Person'),
    draft('S2', 'Standard One', { body: 'No reviewer link anywhere.', externalLinkExpected: false }),
    draft('S3', 'Standard Two'),
  ]);
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByDisplayValue('Invitation for Standard One')).toBeTruthy());
  expect(screen.queryByDisplayValue('Invitation for Standard Two')).toBeNull();
  expect(screen.getByText('1 standard invitation ready')).toBeTruthy();
});

test('a hardcoded malformed reviewer path renders FULL even when externalLinkExpected is false', async () => {
  mockRender([
    draft('S1', 'VIP Person'),
    draft('S2', 'Standard One', {
      body: 'Hardcoded link: https://reviews.wmkeck.org/external/review/token.value',
      externalLinkExpected: false,
    }),
    draft('S3', 'Standard Two'),
  ]);
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByDisplayValue('Invitation for Standard One')).toBeTruthy());
  expect(screen.queryByDisplayValue('Invitation for Standard Two')).toBeNull();
  expect(screen.getByText('1 standard invitation ready')).toBeTruthy();
});

test('collapsed drafts are still included in the send payload unchanged', async () => {
  mockRender([draft('S1', 'VIP Person'), draft('S2', 'Standard One'), draft('S3', 'Standard Two')]);
  readSseStream.mockImplementation(async (_response, onEvent) => {
    onEvent({ event: 'result', data: { sent: [], failed: [], skipped: [] } });
  });
  render(
    <InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />,
  );
  await waitFor(() => expect(screen.getByText('2 standard invitations ready')).toBeTruthy());
  fireEvent.click(screen.getByRole('button', { name: /Send 3 invitations/i }));
  await waitFor(() => {
    const sendCall = global.fetch.mock.calls.find(([url]) => url === '/api/review-manager/send-emails');
    expect(sendCall).toBeTruthy();
    const body = JSON.parse(sendCall[1].body);
    expect(body.drafts.map((d) => d.suggestionId).sort()).toEqual(['S1', 'S2', 'S3']);
    expect(body.templateType).toBe('invitation');
  });
});

test('shortlist preview opens every draft without submitting a batch', async () => {
  mockRender(CANDIDATES.map(c => draft(c.suggestionId, c.name)));
  render(<InviteEmailModal requestId="req-1" reviewEveryDraft candidates={CANDIDATES} onClose={jest.fn()} onSent={jest.fn()} />);
  for (const c of CANDIDATES) expect(await screen.findByDisplayValue('Invitation for ' + c.name)).toBeVisible();
  expect(global.fetch.mock.calls.some(([url]) => url === '/api/review-manager/send-emails')).toBe(false);
});

test('J27 sends one edited batch, preserves a confirmed recipient on stream loss and flags the rest', async () => {
  localStorage.clear();
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: async (_, fn) => fn() } });
  const onSent = jest.fn();
  mockRender(CANDIDATES.map(c => draft(c.suggestionId, c.name)));
  const original = global.fetch.getMockImplementation();
  global.fetch.mockImplementation((url, options) => String(url).includes('/my-candidates?')
    ? Promise.resolve(mockJson({ success: true, invitationHold: 'allowed',
      proposals: [{ proposalId: 'req-1', candidates: CANDIDATES.map(c => ({ ...c, canRemove: true })) }] }))
    : original(url, options));
  readSseStream.mockImplementationOnce(async (_, emit) => {
    emit({ event: 'email_sent', data: { suggestionId: 'S1', inviteRecorded: true, candidateName: 'VIP Person' } });
    throw new Error('stream lost');
  });
  try {
    render(<InviteEmailModal reviewEveryDraft requestId="req-1" candidates={CANDIDATES} onClose={jest.fn()} onSent={onSent} />);
    fireEvent.change(await screen.findByDisplayValue('Invitation for Standard One'), { target: { value: 'Custom subject' } });
    const message = screen.getByLabelText('Message for Standard One');
    const panel = message.closest('dialog');
    panel.show = () => { panel.open = true; };
    fireEvent.click(screen.getByRole('button', { name: 'Expand Message for Standard One' }));
    expect(screen.getByRole('dialog', { name: 'Message for Standard One focus mode' })).toBe(panel);
    expect(panel.textContent).toContain('Accept / Decline buttons');
    fireEvent.change(message, { target: { value: 'Personal greeting' } });
    const closing = screen.getByLabelText(/Message after buttons for Standard One/);
    fireEvent.change(closing, { target: { value: 'Regards' } });
    fireEvent.keyDown(closing, { key: 'Escape' });
    expect(screen.getByLabelText('Message for Standard One')).toBe(message);
    const button = screen.getByRole('button', { name: /Send 3 invitations/i });
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(onSent).toHaveBeenCalledTimes(1));
    const calls = global.fetch.mock.calls.filter(([url]) => url === '/api/review-manager/send-emails');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0][1].body).drafts[1].subject).toBe('Custom subject');
    expect(JSON.parse(calls[0][1].body).drafts[1].body).toBe(
      'Personal greeting\nhttps://reviews.wmkeck.org/external/review/send_time_token.pending_authority.not_live\nRegards');
    expect(onSent.mock.calls[0][0].invitedSuggestionIds).toEqual(['S1']);
    expect(screen.getByText(/confirmation was interrupted/)).toBeVisible();
  } finally {
    delete navigator.locks;
    localStorage.clear();
  }
});

test('missing sender blocks the batch and recheck preserves a subject edit', async () => {
  const rows = CANDIDATES.map(c => draft(c.suggestionId, c.name));
  rows[0].from = null;
  mockRender(rows);
  render(<InviteEmailModal requestId="req-1" reviewEveryDraft candidates={CANDIDATES} onClose={jest.fn()} onSent={jest.fn()} />);
  fireEvent.change(await screen.findByDisplayValue('Invitation for Standard One'), { target: { value: 'Keep this subject' } });
  const send = screen.getByRole('button', { name: /Send 3 invitations/i });
  expect(send).toBeDisabled();
  rows[0] = { ...rows[0], from: 'sender@example.org' };
  fireEvent.click(screen.getByText('Recheck sender'));
  await waitFor(() => expect(send).toBeEnabled());
  expect(screen.getByDisplayValue('Keep this subject')).toBeVisible();
  expect(global.fetch.mock.calls.some(([url]) => url === '/api/review-manager/send-emails')).toBe(false);
});

// Advise-only sending (2026-12-29): an unchecked address is flagged, never held.
test('unchecked addresses are flagged with their source but do not hold the send', async () => {
  mockRender(CANDIDATES.map((c, index) => draft(c.suggestionId, c.name, {
    emailConfidence: index === 0
      ? { action: 'research_only', reason: 'Search lead lacks address-specific first-party evidence' }
      : { action: 'quick_check', reason: 'Manual entry' },
  })));
  render(<InviteEmailModal requestId="req-1" candidates={CANDIDATES} onClose={() => {}} onSent={() => {}} />);
  const send = await screen.findByRole('button', { name: 'Send 3 invitations' });
  expect(send.disabled).toBe(false);
  expect(screen.queryByRole('checkbox', { name: new RegExp(CANDIDATES[0].email) })).toBeNull();
  expect(screen.getByText('3 addresses have not been checked. They will still be sent.')).toBeTruthy();
  expect(screen.getAllByText(/Found by web search, not checked/).length).toBeGreaterThan(0);
  expect(screen.getAllByText(/Not checked \(Manual entry\)/).length).toBeGreaterThan(0);
});

test('J27 review does not send staff back to Verify for an unchecked address', async () => {
  mockRender(CANDIDATES.map(c => draft(c.suggestionId, c.name, {
    emailConfidence: { action: c.vip ? 'quick_check' : 'ready', reason: 'Manual entry' },
  })));
  render(<InviteEmailModal requestId="req-1" candidates={CANDIDATES} reviewEveryDraft onReturnToVerify={() => {}} onClose={() => {}} onSent={() => {}} />);
  await screen.findByRole('button', { name: 'Send 3 invitations' });
  expect(screen.queryByText('Return to Verify')).toBeNull();
  expect(screen.getAllByText(/Not checked \(Manual entry\)/).length).toBeGreaterThan(0);
});

test('J27 stops on an address conflict without offering a batch acknowledgement', async () => {
  const back = jest.fn();
  mockRender(CANDIDATES.map(c => draft(c.suggestionId, c.name, {
    emailConfidence: { action: c.vip ? 'blocked' : 'ready' },
  })));
  render(<InviteEmailModal requestId="req-1" candidates={CANDIDATES} reviewEveryDraft onReturnToVerify={back} onClose={() => {}} onSent={() => {}} />);
  const verify = await screen.findByText('Return to Verify');
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByText(/quick check/i)).toBeNull();
  expect(screen.getByRole('button', { name: 'Send 3 invitations' }).disabled).toBe(true);
  fireEvent.click(verify);
  expect(back).toHaveBeenCalledTimes(1);
});

test('J27 returns to the exception and restores only matching personalized drafts after a new render', async () => {
  const rows = CANDIDATES.map(c => draft(c.suggestionId, c.name, {
    emailConfidence: { action: c.vip ? 'blocked' : 'ready' },
  }));
  mockRender(rows);
  const back = jest.fn();
  const props = { requestId: 'req-1', reviewEveryDraft: true, candidates: CANDIDATES, onReturnToVerify: back };
  const first = render(<InviteEmailModal {...props} />);
  fireEvent.change(await screen.findByLabelText('Subject for Standard One'), { target: { value: 'Personalized' } });
  fireEvent.change(screen.getByLabelText('Message for Standard One'), { target: { value: 'Dear colleague' } });
  fireEvent.change(screen.getByLabelText('Subject for Standard Two'), { target: { value: 'Discard this' } });
  fireEvent.click(screen.getByText('Return to Verify'));
  const snapshot = back.mock.calls[0][0];
  expect(snapshot.target).toBe('S1');
  first.unmount();
  rows[0].emailConfidence.action = 'ready';
  rows[2].body = 'Updated wording ' + rows[2].body;
  const second = render(<InviteEmailModal {...props} recovery={snapshot} />);
  expect(await screen.findByDisplayValue('Personalized')).toBeVisible();
  expect(screen.getByLabelText('Message for Standard One').value.trim()).toBe('Dear colleague');
  expect(screen.getByLabelText('Subject for Standard Two')).toHaveValue('Invitation for Standard Two');
  expect(screen.getAllByText(/From director@example.org/)).toHaveLength(1);
  expect(screen.getAllByText('Accept / Decline buttons')).toHaveLength(3);
  fireEvent.click(screen.getByRole('button', { name: 'Standard Two' }));
  expect(document.activeElement).toHaveAttribute('aria-label', 'Draft for Standard Two');
  second.unmount();
  render(<InviteEmailModal {...props} requestId="other" recovery={snapshot} />);
  expect(await screen.findByLabelText('Subject for Standard One')).toHaveValue('Invitation for Standard One');
  expect(global.fetch.mock.calls.some(([url]) => url === '/api/review-manager/send-emails')).toBe(false);
});

test.each([0, 7, 'offline'])('J27 protects a configured or unavailable window (%s)', async offset => {
  mockRender(CANDIDATES.map(c => draft(c.suggestionId, c.name)), offset);
  render(<InviteEmailModal requestId="req-1" reviewEveryDraft candidates={CANDIDATES} />);
  await screen.findByLabelText('Subject for VIP Person');
  fireEvent.click(screen.getByRole('button', { name: /Reviewer campaign timeline/ }));
  expect(screen.queryByLabelText('Days to respond')).toBeNull();
  expect(screen.getByText(/open Campaign settings/)).toBeVisible();
  expect(screen.getByRole('button', { name: /Send 3 invitations/ }).disabled).toBe(offset === 'offline');
});

test('changed reply dates block sending until personalized subject and message agree with the batch', async () => {
  mockRender(CANDIDATES.map(c => {
    const d = draft(c.suggestionId, c.name);
    return { ...d, subject: 'Reply by {{respondBy}}', body: 'By {{respondBy}}.\n' + d.body };
  }));
  render(<InviteEmailModal requestId="req-1" reviewEveryDraft candidates={CANDIDATES} />);
  const first = await screen.findByLabelText('Message for VIP Person');
  const subject = screen.getByLabelText('Subject for VIP Person');
  fireEvent.change(first, { target: { value: 'Dear colleague, ' + first.value } });
  fireEvent.change(subject, { target: { value: 'Please ' + subject.value } });
  fireEvent.click(screen.getByRole('button', { name: /Reviewer campaign timeline/ }));
  const days = screen.getByLabelText('Days to respond');
  fireEvent.change(days, { target: { value: '10' } });
  const send = screen.getByRole('button', { name: /Send 3 invitations/ });
  expect(send).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: /Update reply date to/ }));
  expect(first.value).toBe('Dear colleague, ' + screen.getByLabelText('Message for Standard One').value);
  expect(subject.value).toBe('Please ' + screen.getByLabelText('Subject for Standard One').value);
  expect(send).toBeEnabled();
  fireEvent.change(days, { target: { value: '' } });
  expect(send).toBeDisabled();
  fireEvent.change(days, { target: { value: '10' } });
  expect(send).toBeEnabled();
});

describe('addressAdvisory', () => {
  const { addressAdvisory } = require('../../shared/components/reviewers/InviteEmailModal');
  const base = { candidateEmail: 'chen@university.edu' };

  test('a checked address has no advisory', () => {
    expect(addressAdvisory({ ...base, emailConfidence: { action: 'ready' } })).toBeNull();
  });

  test('an address the applicant listed says so once, and still flags a personal mailbox', () => {
    const listed = { action: 'quick_check', reason: 'Listed by the applicant. Not independently checked.', listedByApplicant: true };
    expect(addressAdvisory({ ...base, emailConfidence: listed })).toBe('Listed by the applicant, not independently checked.');
    expect(addressAdvisory({ candidateEmail: 'chen@gmail.com', emailConfidence: listed }))
      .toBe("Listed by the applicant, not independently checked. Personal address, not an institution's.");
  });


  test('a listed address the public record supports has no advisory; weaker evidence keeps it', () => {
    const listed = { action: 'quick_check', listedByApplicant: true };
    const draft = { suggestionId: 'ABC', candidateEmail: 'Chen@Uni.edu', emailConfidence: listed };
    const found = { email: 'chen@uni.edu', paperCount: 4, orMore: false, latestYear: 2025 };
    const kept = 'Listed by the applicant, not independently checked.';
    expect(addressAdvisory(draft, { abc: found })).toBeNull();
    expect(addressAdvisory(draft, { abc: { ...found, email: 'other@uni.edu' } })).toBe(kept);
    expect(addressAdvisory(draft, { abc: { ...found, paperCount: 1 } })).toBe(kept);
    expect(addressAdvisory({ ...draft, emailConfidence: { action: 'research_only' } }, { abc: found }))
      .toBe('Found by web search, not checked.');
  });
  test('a skipped row has no advisory, whatever its confidence', () => {
    expect(addressAdvisory({ ...base, skipped: 'no_email', emailConfidence: { action: 'quick_check' } })).toBeNull();
  });

  test('a search-found personal address is flagged as both', () => {
    expect(addressAdvisory({ candidateEmail: 'Chen.Piano@Gmail.com', emailConfidence: { action: 'research_only' } }))
      .toBe("Found by web search, not checked. Personal address, not an institution's.");
  });

  test('a contested search address keeps its stronger warning', () => {
    expect(addressAdvisory({ ...base, emailConfidence: { action: 'research_only', reason: 'Search lead conflicts with verified identity evidence' } }))
      .toBe('Found by web search, and it conflicts with other evidence about this person.');
  });

  test('an unchecked institutional address names its reason only', () => {
    expect(addressAdvisory({ ...base, emailConfidence: { action: 'quick_check', reason: 'Manual entry' } }))
      .toBe('Not checked (Manual entry).');
  });
});
