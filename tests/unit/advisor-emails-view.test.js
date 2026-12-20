/**
 * Advisors to consult tab: grouping, who may send, and the review/send flow
 * (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md).
 *
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdvisorEmails, { AdvisorReview } from '../../shared/components/proposal-lists/AdvisorEmails';

jest.mock('../../shared/components/Layout', () => ({
  __esModule: true,
  Button: ({ children, variant, size, loading, ...props }) => <button {...props} disabled={props.disabled || loading}>{children}</button>,
  Card: ({ children }) => <div>{children}</div>,
}));

const json = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const kindState = (extra = {}) => ({ total: 0, newCount: 0, lastSentAt: null, unresolved: null, ...extra });
const proposal = (id, extra = {}) => ({ requestId: id, requestNumber: `10${id}`, title: `Title ${id}`, institution: 'U', kind: 'ordinary', pickedBy: 'Staff Person', pickedAt: '2026-12-01T00:00:00Z', status: 'new', sentAt: null, ...extra });
const advisor = (extra = {}) => ({
  key: 'roster:7', rosterId: 7, name: 'Ada Advisor', roleType: 'Board', email: 'ada@example.org', onRoster: true,
  proposals: [proposal('a')], ordinary: kindState({ total: 1, newCount: 1 }), test: kindState(), ...extra,
});
const overview = (extra = {}) => ({
  cycleCode: 'J27', meetingDate: '2027-06-09', boardDateMissing: false, boardPassed: false, isolationOn: true,
  csoAssigned: true, csoUnavailable: false, actorIsCso: true, advisors: [advisor()], ...extra,
});

function routeFetch(ov, extra = {}) {
  global.fetch = jest.fn((url, init = {}) => {
    const u = String(url);
    if (init.method === 'POST') return Promise.resolve(extra.post ? extra.post(JSON.parse(init.body)) : json({ success: true }));
    if (u.includes('advisorEmails=1')) return Promise.resolve(json({ success: true, overview: ov }));
    if (u.includes('advisorLinks=1')) return Promise.resolve(json({ success: true, counts: {}, names: {} }));
    if (u.includes('advisorEmailTemplate=1')) return Promise.resolve(json({ success: true, template: { subject: 'Hello', message: 'Dear {{name}},', source: 'built_in' } }));
    if (u.includes('advisorEmailProposals=1')) return Promise.resolve(json({ success: true, proposals: [proposal('a'), proposal('b')] }));
    throw new Error(`unexpected ${u}`);
  });
}

describe('AdvisorEmails list', () => {
  test('groups advisors and lets only the CSO review', async () => {
    const upToDate = advisor({ key: 'roster:8', rosterId: 8, name: 'Bo Done', proposals: [proposal('c', { status: 'sent', sentAt: '2026-12-02T00:00:00Z' })], ordinary: kindState({ total: 1 }) });
    routeFetch(overview({ advisors: [advisor(), upToDate] }));
    render(<AdvisorEmails cycle="J27" />);
    await screen.findByText('Ada Advisor');
    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(headings).toEqual(['Needs an email', 'Up to date']);
    expect(screen.getAllByRole('button', { name: 'Review and send' })).toHaveLength(2);
  });

  test.each([
    [{ actorIsCso: false }, 'Only the CSO sends these emails.'],
    [{ actorIsCso: false, csoAssigned: false }, 'Assign the CSO in Admin → People → Staffing.'],
  ])('a non-CSO sees why they cannot send (%o)', async (extra, text) => {
    routeFetch(overview(extra));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review and send' })).not.toBeInTheDocument();
  });

  test('an advisor without an email cannot be reviewed; a passed Board date hides every send', async () => {
    routeFetch(overview({ advisors: [advisor({ email: null })] }));
    const { unmount } = render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText('No email address on the roster.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review and send' })).not.toBeInTheDocument();
    unmount();
    routeFetch(overview({ boardPassed: true }));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText(/Board meeting has passed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Review and send' })).not.toBeInTheDocument();
  });

  test('a shown test proposal carries the TEST label and offers a test email to the signed-in user', async () => {
    window.localStorage.setItem('wmkf.showTestRequests', '1');
    routeFetch(overview({ advisors: [advisor({ proposals: [proposal('a'), proposal('t', { kind: 'test', isTestRequest: true })], test: kindState({ total: 1, newCount: 1 }) })] }));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText('TEST')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send test email to me' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide test requests' })).toBeInTheDocument();
  });
});

describe('test requests hidden by default', () => {
  beforeEach(() => window.localStorage.clear());

  test('test and intake-test proposals are hidden with their test email; Show brings them back', async () => {
    routeFetch(overview({ advisors: [advisor({
      proposals: [proposal('a'), proposal('t', { kind: 'test', isTestRequest: true }), proposal('i', { kind: 'unclassified', status: 'unclassified', isTestRequest: true })],
      test: kindState({ total: 1, newCount: 1 }),
    })] }));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText(/Title a/)).toBeInTheDocument();
    expect(screen.queryByText(/Title t/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Title i/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send test email to me' })).not.toBeInTheDocument();
    expect(screen.queryByText(/new test/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '2 test requests hidden' }));
    expect(screen.getByText(/Title t/)).toBeInTheDocument();
    expect(screen.getByText(/Title i/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send test email to me' })).toBeInTheDocument();
  });

  test('a marked test request the ordinary email includes is never hidden', async () => {
    routeFetch(overview({ isolationOn: false, advisors: [advisor({ proposals: [proposal('t', { isTestRequest: true })], ordinary: kindState({ total: 1, newCount: 1 }) })] }));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText(/Title t/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /test request/ })).not.toBeInTheDocument();
  });

  test('the switch is frozen while a review is open', async () => {
    window.localStorage.setItem('wmkf.showTestRequests', '1');
    routeFetch(overview({ advisors: [advisor({ proposals: [proposal('a'), proposal('t', { kind: 'test', isTestRequest: true })], test: kindState({ total: 1, newCount: 1 }) })] }));
    render(<AdvisorEmails cycle="J27" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send test email to me' }));
    expect(screen.getByRole('button', { name: 'Hide test requests' })).toBeDisabled();
  });

  test('a hidden advisor with open links keeps Switch off below the list', async () => {
    routeFetch(overview({ advisors: [advisor({ proposals: [proposal('t', { kind: 'test', isTestRequest: true })], test: kindState({ total: 1, newCount: 1 }) })] }));
    const base = global.fetch;
    global.fetch = jest.fn((url, init) => (String(url).includes('advisorLinks=1')
      ? Promise.resolve(json({ success: true, counts: String(url).includes('kind=test') ? { 7: 1 } : {}, names: { 7: 'Ada Advisor' } }))
      : base(url, init)));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText('Links still open for people not listed above')).toBeInTheDocument();
    expect(screen.getByText('Ada Advisor')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1 test request hidden' }));
    expect(screen.queryByText('Links still open for people not listed above')).not.toBeInTheDocument();
  });

  test('an advisor with only hidden test proposals leaves the list, which says so', async () => {
    routeFetch(overview({ advisors: [advisor({ proposals: [proposal('t', { kind: 'test', isTestRequest: true })], test: kindState({ total: 1, newCount: 1 }) })] }));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText('Only test requests are here, and they are hidden.')).toBeInTheDocument();
    expect(screen.queryByText('Needs an email')).not.toBeInTheDocument();
  });
});

describe('send from the tab', () => {
  test('the confirmation stays after the advisor moves to Up to date', async () => {
    const preview = { operationId: 'op-1', previewHash: 'h'.repeat(64), from: 'cso@wmkeck.org', to: 'ada@example.org', recipientName: 'Ada Advisor',
      subject: 'Hello', html: '<p>x</p>', proposals: [], skipped: [], missingStaffVersion: [] };
    let sent = false;
    const other = advisor({ key: 'roster:8', rosterId: 8, name: 'Bo Done', proposals: [proposal('c', { status: 'sent', sentAt: '2026-12-02T00:00:00Z' })], ordinary: kindState({ total: 1 }) });
    global.fetch = jest.fn((url, init = {}) => {
      const u = String(url);
      if (init.method === 'POST') {
        const body = JSON.parse(init.body);
        if (body.action === 'advisor-email-prepare') return Promise.resolve(json({ success: true, ...preview }));
        sent = true;
        return Promise.resolve(json({ success: true, send: { state: 'sent' } }));
      }
      if (u.includes('advisorEmails=1')) {
        const ada = sent
          ? advisor({ proposals: [proposal('a', { status: 'sent', sentAt: '2026-12-03T00:00:00Z' })], ordinary: kindState({ total: 1, lastSentAt: '2026-12-03T00:00:00Z' }) })
          : advisor();
        return Promise.resolve(json({ success: true, overview: overview({ advisors: [ada, other] }) }));
      }
      if (u.includes('advisorLinks=1')) return Promise.resolve(json({ success: true, counts: {}, names: {} }));
      if (u.includes('advisorEmailTemplate=1')) return Promise.resolve(json({ success: true, template: { subject: 'Hello', message: 'Hi' } }));
      return Promise.resolve(json({ success: true, proposals: [] }));
    });
    render(<AdvisorEmails cycle="J27" />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Review and send' }))[0]);
    await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Hello'));
    fireEvent.click(screen.getByRole('button', { name: 'Preview email' }));
    await screen.findByTitle('Email preview');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to Ada Advisor' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Needs an email' })).not.toBeInTheDocument());
    expect(screen.getByText('Email sent to Ada Advisor.')).toBeInTheDocument();
  });

  test('an unconfirmed test send shows on the row', async () => {
    routeFetch(overview({ advisors: [advisor({ proposals: [proposal('t', { kind: 'test' })], ordinary: kindState(),
      test: kindState({ total: 1, newCount: 1, unresolved: { operationId: 'op-t', previewHash: 'h'.repeat(64), sendRequestedAt: '2026-12-03T00:00:00Z' } }) })] }));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByRole('button', { name: 'Mark as sent' })).toBeInTheDocument();
  });
});

describe('AdvisorReview', () => {
  const preview = { operationId: 'op-1', previewHash: 'h'.repeat(64), from: 'cso@wmkeck.org', to: 'ada@example.org', recipientName: 'Ada Advisor',
    subject: 'Hello', html: '<p>Dear Ada Advisor,</p>', proposals: [], skipped: [], missingStaffVersion: [] };

  async function openReview(post, extraProps = {}) {
    routeFetch(overview(), { post });
    const onChanged = jest.fn();
    render(<AdvisorReview cycle="J27" kind="ordinary" advisor={advisor()} meetingDate="2027-06-09" onChanged={onChanged} onClose={() => {}} {...extraProps} />);
    await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Hello'));
    return onChanged;
  }

  test('preview, confirm, send: posts the previewed operation and hash', async () => {
    const posts = [];
    const onChanged = await openReview((body) => {
      posts.push(body);
      return body.action === 'advisor-email-prepare' ? json({ success: true, ...preview }) : json({ success: true, send: { state: 'sent' } });
    });
    fireEvent.click(screen.getByRole('button', { name: 'Preview email' }));
    expect(await screen.findByTitle('Email preview')).toHaveAttribute('sandbox', '');
    expect(posts[0]).toEqual({ action: 'advisor-email-prepare', cycle: 'J27', kind: 'ordinary', rosterId: 7, subject: 'Hello', message: 'Dear {{name}},' });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(screen.getByText('Send this email to ada@example.org?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Send to Ada Advisor' }));
    expect(await screen.findByText('Email sent to Ada Advisor.')).toBeInTheDocument();
    expect(posts[1]).toEqual({ action: 'advisor-email-send', operationId: 'op-1', previewHash: preview.previewHash });
    expect(onChanged).toHaveBeenCalled();
    expect(screen.queryByTitle('Email preview')).not.toBeInTheDocument();
  });

  test('a 202 shows the not-confirmed message, not a sent message', async () => {
    await openReview((body) => (body.action === 'advisor-email-prepare'
      ? json({ success: true, ...preview })
      : json({ success: false, code: 'advisor_email_unconfirmed', error: 'Dynamics has not confirmed the email yet.' }, 202)));
    fireEvent.click(screen.getByRole('button', { name: 'Preview email' }));
    await screen.findByTitle('Email preview');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(screen.getByRole('button', { name: 'Send to Ada Advisor' }));
    expect(await screen.findByText('Dynamics has not confirmed the email yet.')).toBeInTheDocument();
    expect(screen.queryByText('Email sent to Ada Advisor.')).not.toBeInTheDocument();
  });

  test('an edit while the preview is loading discards the late preview', async () => {
    let finish;
    await openReview((body) => (body.action === 'advisor-email-prepare' ? new Promise((resolve) => { finish = resolve; }) : json({ success: true })));
    fireEvent.click(screen.getByRole('button', { name: 'Preview email' }));
    await waitFor(() => expect(finish).toBeDefined());
    fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Changed' } });
    finish(json({ success: true, ...preview }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Preview email' })).not.toBeDisabled());
    expect(screen.queryByTitle('Email preview')).not.toBeInTheDocument();
  });

  test('Remove warns that the recommendation goes and the proposal disappears, then unticks', async () => {
    const posts = [];
    const onChanged = await openReview((body) => { posts.push(body); return json({ success: true }); });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(screen.getByText('This also removes Staff Person’s recommendation, and the proposal disappears from their feedback requests.')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' }).at(-1));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(posts).toEqual([{ action: 'pick', requestId: 'a', rosterId: 7, picked: false }]);
  });

  test('Add a proposal offers only proposals not already ticked for this person', async () => {
    await openReview(() => json({ success: true }));
    await waitFor(() => expect(screen.getByLabelText('Add a proposal')).not.toBeDisabled());
    const options = [...screen.getByLabelText('Add a proposal').querySelectorAll('option')].map((o) => o.value);
    expect(options).toEqual(['', 'b']);
  });
});

describe('Can’t send yet', () => {
  beforeEach(() => window.localStorage.clear());
  const headings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

  test('advisors whose new proposals cannot go are grouped apart from Up to date', async () => {
    routeFetch(overview({ advisors: [
      advisor({ key: 'roster:1', rosterId: 1, name: 'Ready One' }),
      advisor({ key: 'roster:2', rosterId: 2, name: 'No Email', email: null }),
      advisor({ key: 'roster:3', rosterId: 3, name: 'Unknown Kind', proposals: [proposal('u', { kind: 'unclassified', status: 'unclassified' })], ordinary: kindState() }),
      advisor({ key: 'roster:4', rosterId: 4, name: 'All Sent', proposals: [proposal('s', { status: 'sent', sentAt: '2026-12-02T00:00:00Z' })], ordinary: kindState({ total: 1 }) }),
    ] }));
    render(<AdvisorEmails cycle="J27" />);
    await screen.findByText('Ready One');
    expect(headings()).toEqual(['Needs an email', 'Can’t send yet', 'Up to date']);
    const order = ['Ready One', 'No Email', 'Unknown Kind', 'All Sent'].map((name) => screen.getByText(name));
    order.reduce((prev, node) => { expect(prev.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy(); return node; });
    expect(screen.getByText('No email address on the roster.')).toBeInTheDocument();
  });

  test('an off-roster advisor with shown test picks cannot be sent to, so is not in Needs an email', async () => {
    window.localStorage.setItem('wmkf.showTestRequests', '1');
    routeFetch(overview({ advisors: [
      advisor({ key: 'roster:1', rosterId: 1, name: 'Ready One' }),
      advisor({ key: 'gone:9', rosterId: 9, name: 'No longer on the roster', onRoster: false, email: null,
        proposals: [proposal('t', { kind: 'test', isTestRequest: true })], ordinary: kindState(), test: kindState({ total: 1, newCount: 1 }) }),
    ] }));
    render(<AdvisorEmails cycle="J27" />);
    await screen.findByText('Ready One');
    expect(headings()).toEqual(['Needs an email', 'Can’t send yet']);
  });

  test('the empty sentence names the cycle as staff say it', async () => {
    routeFetch(overview({ advisors: [] }));
    render(<AdvisorEmails cycle="J27" />);
    expect(await screen.findByText('No proposals in June 2027 have an advisor ticked.')).toBeInTheDocument();
  });
});

test('the advisor summary line never starts with a separator', async () => {
  window.localStorage.setItem('wmkf.showTestRequests', '1');
  routeFetch(overview({ advisors: [advisor({ proposals: [proposal('t', { kind: 'test', isTestRequest: true, status: 'sent', sentAt: '2026-12-02T00:00:00Z' })],
    ordinary: kindState(), test: kindState({ total: 1, newCount: 0, lastSentAt: '2026-12-02T00:00:00Z' }) })] }));
  render(<AdvisorEmails cycle="J27" />);
  expect(await screen.findByText(/^0 new test · last test sent Dec \d, 2026$/)).toBeInTheDocument();
});

test('a proposal link opens in a new tab, so an open email is never lost', async () => {
  routeFetch(overview());
  render(<AdvisorEmails cycle="J27" />);
  expect(await screen.findByRole('link', { name: '10a' })).toHaveAttribute('target', '_blank');
});
