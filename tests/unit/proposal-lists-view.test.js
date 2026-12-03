/**
 * Proposal lists staff page — a mutation that finishes after staff switch
 * cycles must not repaint the page with the earlier cycle's links.
 *
 * @jest-environment jsdom
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProposalLists, { AdvisorPickCollation, buildAdvisorEmailText } from '../../shared/components/proposal-lists/ProposalLists';

let mockQuery = { cycle: 'J27' };
jest.mock('next/router', () => ({ useRouter: () => ({ isReady: true, query: mockQuery }) }));
beforeEach(() => { mockQuery = { cycle: 'J27' }; window.localStorage.clear(); });
jest.mock('../../shared/components/Layout', () => ({
  __esModule: true,
  Button: ({ children, variant, size, loading, ...props }) => <button {...props} disabled={props.disabled || loading}>{children}</button>,
  Card: ({ children }) => <div>{children}</div>,
  PageHeader: ({ title }) => <h1>{title}</h1>,
}));

const json = (body, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => 'application/json' } });

function overview(cycle, links) {
  return {
    success: true,
    overview: {
      cycleCode: cycle, listKind: 'ordinary', meetingDate: '2027-06-09', expiresAt: '2027-06-10T08:00:00.000Z',
      sectionSource: { placeholder: true, label: 'Placeholder.' }, self: null,
      recipients: [{ rosterId: 7, name: 'Board Member', email: 'board@example.org' }],
      links,
    },
  };
}
const link = (name) => ({ id: `id-${name}`, recipientName: name, recipientEmail: `${name}@example.org`.toLowerCase(), url: 'https://x/external/proposal-list/t', itemCount: 2, highlightedCount: 0, expiresAt: '2027-06-10T08:00:00.000Z' });

test('a create that finishes after a cycle switch reloads the cycle now shown', async () => {
  let finishCreate;
  const reads = [];
  global.fetch = jest.fn((url, init = {}) => {
    if (init.method === 'POST') return new Promise((resolve) => { finishCreate = () => resolve(json({ success: true, link: link('Created') })); });
    reads.push(String(url));
    return Promise.resolve(String(url).includes('cycle=D27')
      ? json(overview('D27', [link('DecemberPerson')]))
      : json(overview('J27', [link('JunePerson')])));
  });

  render(<ProposalLists />);
  expect(await screen.findByText('JunePerson')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('Board member'), { target: { value: '7' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create list' }));
  await waitFor(() => expect(finishCreate).toBeInstanceOf(Function));

  fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'D27' } });
  expect(await screen.findByText('DecemberPerson')).toBeInTheDocument();

  await act(async () => { finishCreate(); });
  await waitFor(() => expect(reads.at(-1)).toContain('cycle=D27'));
  expect(screen.getByText('DecemberPerson')).toBeInTheDocument();
  expect(screen.queryByText('JunePerson')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Lists for D27' })).toBeInTheDocument();
});

test('the highlight editor shows who each proposal was ticked for', async () => {
  const item = (n, tickedFor) => ({ requestId: `r-${n}`, requestNumber: String(1000 + n), title: `Proposal ${n}`, institution: 'U', projectLeader: 'P', section: 'Unassigned', subsection: null, highlighted: false, ownInstitution: false, tickedFor });
  global.fetch = jest.fn((url) => Promise.resolve(String(url).includes('linkId=')
    ? json({ success: true, link: link('JunePerson'), items: [item(1, ['Edward M. Stolper', 'Kelsey C. Martin']), item(2, [])] })
    : json(overview('J27', [link('JunePerson')]))));
  render(<ProposalLists />);
  fireEvent.click(await screen.findByRole('button', { name: 'Choose highlights' }));
  expect(await screen.findByText('Ticked for: Edward M. Stolper, Kelsey C. Martin')).toBeInTheDocument();
  expect(screen.getAllByText(/^Ticked for:/)).toHaveLength(1);
});

test('the editor says when the ticked-for names cannot be shown', async () => {
  const item = { requestId: 'r-1', requestNumber: '1001', title: 'Proposal 1', institution: 'U', projectLeader: 'P', section: 'Unassigned', subsection: null, highlighted: false, ownInstitution: false, tickedFor: [] };
  global.fetch = jest.fn((url) => Promise.resolve(String(url).includes('linkId=')
    ? json({ success: true, link: link('JunePerson'), items: [item], tickedForUnavailable: true })
    : json(overview('J27', [link('JunePerson')]))));
  render(<ProposalLists />);
  fireEvent.click(await screen.findByRole('button', { name: 'Choose highlights' }));
  expect(await screen.findByText(/can’t be shown right now/)).toBeInTheDocument();
});

describe('advisor pick collation', () => {
  const collation = {
    cycleCode: 'J27',
    picksHidden: 2,
    advisors: [
      { key: 'roster:7', rosterId: 7, name: 'Board Member', roleType: 'Board', email: 'board@example.org', onRoster: true,
        proposals: [{ requestId: 'r1', requestNumber: '1001', title: 'First', phaseIStatus: 'Not Scored', pickedBy: 'Staff Person', pickedAt: '2026-12-01T18:00:00.000Z' }] },
      { key: 'roster:9', rosterId: 9, name: 'A Consultant', roleType: 'Consultant', email: null, onRoster: true,
        proposals: [{ requestId: 'r2', requestNumber: '1002', title: 'Second', phaseIStatus: null, pickedBy: null, pickedAt: null }] },
    ],
  };

  test('shows each advisor with email and the proposals ticked for them; Copy email only where there is an address', async () => {
    global.fetch = jest.fn((url) => Promise.resolve(String(url).includes('advisorLinks=1') ? json({ success: true, counts: {} }) : json({ success: true, collation })));
    render(<AdvisorPickCollation cycle="J27" />);
    expect(await screen.findByText('Board Member')).toBeInTheDocument();
    expect(global.fetch.mock.calls.map(([url]) => url)).toContain('/api/workbench/proposal-lists?advisorPicks=1&cycle=J27&kind=ordinary');
    expect(screen.getByRole('link', { name: 'board@example.org' })).toHaveAttribute('href', 'mailto:board@example.org');
    expect(screen.getByRole('link', { name: '1001' })).toHaveAttribute('href', '/workbench/r1?tab=overview&n=1001');
    expect(screen.getByText(/recommended by Staff Person/)).toBeInTheDocument();
    expect(screen.queryByText(/Not Scored/)).not.toBeInTheDocument();
    expect(screen.getByText('No email on the roster')).toBeInTheDocument();
    expect(screen.getByText('2 ticks not shown: on test requests or requests that could not be classified.')).toBeInTheDocument();
    // Board Member has an address; A Consultant has none, so only one Copy email.
    expect(screen.getAllByRole('button', { name: 'Copy email' })).toHaveLength(1);
  });

  test('a failed read shows its error in the card', async () => {
    global.fetch = jest.fn(() => Promise.resolve(json({ success: false, error: 'Could not read picks.' }, false)));
    render(<AdvisorPickCollation cycle="J27" />);
    expect(await screen.findByText('Could not read picks.')).toBeInTheDocument();
  });
});


describe('tabs', () => {
  const collation = { cycleCode: 'J27', picksHidden: 0, advisors: [
    { key: 'roster:7', name: 'Advisor Person', roleType: 'Board', email: 'a@example.org', onRoster: true,
      proposals: [{ requestId: 'r1', requestNumber: '1001', title: 'First', pickedBy: 'Staff Person' }] },
  ] };
  const fetchBoth = () => jest.fn((url) => Promise.resolve(String(url).includes('advisorPicks=1')
    ? json({ success: true, collation })
    : json(overview(String(url).includes('cycle=D27') ? 'D27' : 'J27', [link('JunePerson')]))));

  test('Board lists is the default tab and shows no advisor card', async () => {
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('JunePerson')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Board lists' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('Advisor Person')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Advisors to consult' }));
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByText('JunePerson')).not.toBeVisible();
  });

  test('?tab=advisors opens the advisor tab without reading the Board lists', async () => {
    mockQuery = { cycle: 'J27', tab: 'advisors' };
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Advisors to consult' })).toHaveAttribute('aria-selected', 'true');
    expect(global.fetch.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('advisorPicks=1') && !url.includes('advisorLinks=1'))).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: 'Board lists' }));
    expect(await screen.findByText('JunePerson')).toBeInTheDocument();
  });

  test('unsaved highlights survive a look at the Advisors tab', async () => {
    const item = { requestId: 'r-1', requestNumber: '1001', title: 'Proposal 1', institution: 'U', projectLeader: 'P', section: 'Unassigned', subsection: null, highlighted: false, ownInstitution: false, tickedFor: [] };
    global.fetch = jest.fn((url) => Promise.resolve(String(url).includes('linkId=')
      ? json({ success: true, link: link('JunePerson'), items: [item] })
      : String(url).includes('advisorPicks=1') ? json({ success: true, collation }) : json(overview('J27', [link('JunePerson')]))));
    render(<ProposalLists />);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose highlights' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Highlight Proposal 1' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Advisors to consult' }));
    await screen.findByText('Advisor Person');
    fireEvent.click(screen.getByRole('tab', { name: 'Board lists' }));
    expect(screen.getByRole('checkbox', { name: 'Highlight Proposal 1' })).toBeChecked();
  });

  test('the page remembers the last cycle chosen', async () => {
    global.fetch = fetchBoth();
    const { unmount } = render(<ProposalLists />);
    await screen.findByText('JunePerson');
    fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'D27' } });
    await screen.findByRole('heading', { name: 'Lists for D27' });
    unmount();
    mockQuery = { tab: 'advisors' };
    render(<ProposalLists />);
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByLabelText('Cycle')).toHaveValue('D27');
    expect(global.fetch.mock.calls.at(-1)[0]).toContain('cycle=D27');
  });

  test('test requests sit behind a link, with a way back', async () => {
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    await screen.findByText('JunePerson');
    fireEvent.click(screen.getByRole('button', { name: 'Show test requests' }));
    await waitFor(() => expect(global.fetch.mock.calls.at(-1)[0]).toContain('kind=test'));
    expect(screen.getByText(/Showing test requests/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to real proposals' }));
    await waitFor(() => expect(global.fetch.mock.calls.at(-1)[0]).toContain('kind=ordinary'));
  });
});

describe('advisor Copy email', () => {
  const collation = { cycleCode: 'J27', picksHidden: 0, advisors: [
    { key: 'roster:7', rosterId: 7, name: 'Board Member', roleType: 'Board', email: 'board@example.org', onRoster: true,
      proposals: [{ requestId: 'r1', requestNumber: '1001', title: 'First', pickedBy: 'Staff Person' }] },
  ] };
  const twoAdvisors = { ...collation, advisors: [...collation.advisors,
    { key: 'roster:8', rosterId: 8, name: 'Consultant', roleType: 'Consultant', email: 'c@example.org', onRoster: true,
      proposals: [{ requestId: 'r2', requestNumber: '1002', title: 'Second', pickedBy: 'Staff Person' }] }] };
  const prepared = {
    success: true, cycleCode: 'J27', listKind: 'ordinary', meetingDate: '2027-06-09', expiresAt: '2027-06-10T08:00:00.000Z',
    advisor: { rosterId: 7, name: 'Board Member', roleType: 'Board', email: 'board@example.org' },
    proposals: [
      { requestNumber: '1001', title: 'First', url: 'https://apps.example.org/api/external/advisor-proposal/t1', staffVersionReady: true },
      { requestNumber: '1002', title: 'Second', url: 'https://apps.example.org/api/external/advisor-proposal/t2', staffVersionReady: false },
    ],
    skipped: [],
  };
  let counts;
  const fetchAll = () => jest.fn((url, init = {}) => {
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      if (body.action === 'advisor-revoke') { counts = {}; return Promise.resolve(json({ success: true, revoked: 2 })); }
      counts = { 7: 2 };
      return Promise.resolve(json(prepared));
    }
    if (String(url).includes('advisorLinks=1')) return Promise.resolve(json({ success: true, counts, names: { 7: 'Board Member', 42: 'Former Advisor' } }));
    return Promise.resolve(json({ success: true, collation }));
  });
  beforeEach(() => { counts = {}; });

  test('Copy email works under React Strict Mode (effects replayed in development)', async () => {
    global.fetch = fetchAll();
    const writeText = jest.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    render(<React.StrictMode><AdvisorPickCollation cycle="J27" /></React.StrictMode>);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy email' }));
    expect(await screen.findByText(/Email copied/)).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(buildAdvisorEmailText(prepared));
  });

  test('while one Copy email runs, the other rows cannot start one', async () => {
    let release;
    global.fetch = jest.fn((url, init = {}) => {
      if (init.method === 'POST') return new Promise((resolve) => { release = () => resolve(json(prepared)); });
      if (String(url).includes('advisorLinks=1')) return Promise.resolve(json({ success: true, counts: {} }));
      return Promise.resolve(json({ success: true, collation: twoAdvisors }));
    });
    Object.assign(navigator, { clipboard: { writeText: jest.fn(async () => {}) } });
    render(<AdvisorPickCollation cycle="J27" />);
    const buttons = await screen.findAllByRole('button', { name: 'Copy email' });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Copy email/ })[1]).toBeDisabled());
    fireEvent.click(screen.getAllByRole('button', { name: /Copy email/ })[1]);
    expect(global.fetch.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
    release();
    expect(await screen.findByText(/Email copied/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Copy email/ })[1]).not.toBeDisabled());
  });

  test('a copy still running when the tab changes cycle writes nothing to the clipboard', async () => {
    let release;
    global.fetch = jest.fn((url, init = {}) => {
      if (init.method === 'POST') return new Promise((resolve) => { release = () => resolve(json(prepared)); });
      if (String(url).includes('advisorLinks=1')) return Promise.resolve(json({ success: true, counts: {} }));
      return Promise.resolve(json({ success: true, collation }));
    });
    const writeText = jest.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    const { unmount } = render(<AdvisorPickCollation cycle="J27" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy email' }));
    unmount();
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(writeText).not.toHaveBeenCalled();
  });

  test('a failed link-count read says so and can be retried', async () => {
    let fail = true;
    counts = { 42: 1 };
    global.fetch = jest.fn((url) => {
      if (String(url).includes('advisorLinks=1')) {
        if (fail) return Promise.resolve(json({ success: false, error: 'down' }, false));
        return Promise.resolve(json({ success: true, counts, names: { 42: 'Former Advisor' } }));
      }
      return Promise.resolve(json({ success: true, collation }));
    });
    render(<AdvisorPickCollation cycle="J27" />);
    expect(await screen.findByText(/Could not load which links are open/)).toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Former Advisor')).toBeInTheDocument();
    expect(screen.queryByText(/Could not load which links are open/)).not.toBeInTheDocument();
  });

  test('when the recommendations cannot be read, open links can still be switched off', async () => {
    global.fetch = jest.fn((url, init = {}) => {
      if (init.method === 'POST') return Promise.resolve(json({ success: true, revoked: 1 }));
      if (String(url).includes('advisorLinks=1')) return Promise.resolve(json({ success: true, counts: { 7: 1 }, names: { 7: 'Board Member' } }));
      return Promise.resolve(json({ success: false, error: 'Roster unavailable' }, false));
    });
    render(<AdvisorPickCollation cycle="J27" />);
    expect(await screen.findByText('Board Member')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch off links' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Switch off links' }).at(-1));
    await waitFor(() => expect(global.fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true));
    const post = global.fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ action: 'advisor-revoke', cycle: 'J27', kind: 'ordinary', rosterId: 7 });
  });

  test('a failed Copy email still refreshes the counts, so links it committed can be switched off', async () => {
    global.fetch = jest.fn((url, init = {}) => {
      if (init.method === 'POST') { counts = { 7: 1 }; return Promise.resolve(json({ success: false, error: 'A link could not be prepared. Try again.' }, false)); }
      if (String(url).includes('advisorLinks=1')) return Promise.resolve(json({ success: true, counts, names: {} }));
      return Promise.resolve(json({ success: true, collation }));
    });
    render(<AdvisorPickCollation cycle="J27" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy email' }));
    expect(await screen.findByText('A link could not be prepared. Try again.')).toBeInTheDocument();
    expect(await screen.findByText('1 live link')).toBeInTheDocument();
  });

  test('links of someone no longer listed can still be switched off', async () => {
    counts = { 42: 3 };
    global.fetch = fetchAll();
    render(<AdvisorPickCollation cycle="J27" />);
    expect(await screen.findByText('Links still open for people not listed above')).toBeInTheDocument();
    expect(screen.getByText('Former Advisor')).toBeInTheDocument();
    expect(screen.getByText('3 live links')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Switch off links' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Switch off links' }).at(-1));
    await waitFor(() => expect(screen.queryByText('Former Advisor')).not.toBeInTheDocument());
    const post = global.fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ action: 'advisor-revoke', cycle: 'J27', kind: 'ordinary', rosterId: 42 });
  });

  test('the email text has the address, one line and link per proposal, the end date, and marks a missing staff version', () => {
    const text = buildAdvisorEmailText(prepared);
    expect(text.split('\n')[0]).toBe('To: board@example.org');
    expect(text).toContain('Dear Board Member,');
    expect(text).toContain('the following 2 proposals from the J27 cycle');
    expect(text).toContain('The links work through June 9, 2027.');
    expect(text).toContain('1001  First\nhttps://apps.example.org/api/external/advisor-proposal/t1');
    expect(text).toContain('1002  Second (available here soon)');
  });

  test('Copy email asks the server for the links, copies the text, and shows the live count', async () => {
    global.fetch = fetchAll();
    const writeText = jest.fn(async () => {});
    Object.assign(navigator, { clipboard: { writeText } });
    render(<AdvisorPickCollation cycle="J27" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy email' }));
    expect(await screen.findByText(/Email copied/)).toBeInTheDocument();
    const post = global.fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ action: 'advisor-email', cycle: 'J27', kind: 'ordinary', rosterId: 7 });
    expect(writeText).toHaveBeenCalledWith(buildAdvisorEmailText(prepared));
    expect(screen.getByText(/Not available yet \(no staff version\): 1002/)).toBeInTheDocument();
    expect(await screen.findByText('2 live links')).toBeInTheDocument();
  });

  test('when the clipboard refuses, the text is shown to copy by hand', async () => {
    global.fetch = fetchAll();
    Object.assign(navigator, { clipboard: { writeText: jest.fn(async () => { throw new Error('denied'); }) } });
    render(<AdvisorPickCollation cycle="J27" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Copy email' }));
    expect(await screen.findByText(/could not be copied automatically/)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Email text for Board Member' })).toHaveValue(buildAdvisorEmailText(prepared));
  });

  test('Switch off links asks first, then revokes and the count goes away', async () => {
    counts = { 7: 2 };
    global.fetch = fetchAll();
    render(<AdvisorPickCollation cycle="J27" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Switch off links' }));
    expect(screen.getByText(/Every proposal link already sent to them stops opening/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Switch off links' }).at(-1));
    await waitFor(() => expect(screen.queryByText('2 live links')).not.toBeInTheDocument());
    const post = global.fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({ action: 'advisor-revoke', cycle: 'J27', kind: 'ordinary', rosterId: 7 });
  });
});
