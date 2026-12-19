/**
 * Proposal lists staff page — a mutation that finishes after staff switch
 * cycles must not repaint the page with the earlier cycle's links.
 *
 * @jest-environment jsdom
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProposalLists from '../../shared/components/proposal-lists/ProposalLists';

let mockQuery = { cycle: 'J27', tab: 'lists' };
let mockReady = true;
jest.mock('next/router', () => ({ useRouter: () => ({ isReady: mockReady, query: mockReady ? mockQuery : {} }) }));
beforeEach(() => { mockQuery = { cycle: 'J27', tab: 'lists' }; mockReady = true; window.localStorage.clear(); });
jest.mock('../../shared/components/proposal-lists/DirectoryStaff', () => ({ __esModule: true, default: () => <div>Directory staff</div> }));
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
  expect(screen.getByRole('heading', { name: 'Lists for December 2027' })).toBeInTheDocument();
});

test('links read as active through the Board meeting day, not the day they end', async () => {
  // Meeting 2027-06-09; a link ends at midnight Pacific after it (2027-06-10T08:00Z).
  global.fetch = jest.fn(() => Promise.resolve(json(overview('J27', [link('JunePerson')]))));
  render(<ProposalLists />);
  expect(await screen.findByText((_, el) => el?.tagName === 'P' && el.textContent === 'Links for June 2027 stay active through June 9, 2027, the Board meeting date.')).toBeInTheDocument();
  expect(screen.getByText('Active through June 9, 2027')).toBeInTheDocument();
  expect(screen.queryByText(/June 10, 2027/)).not.toBeInTheDocument();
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

describe('tabs', () => {
  const advisorOverview = { cycleCode: 'J27', meetingDate: '2027-06-09', boardDateMissing: false, boardPassed: false, isolationOn: true,
    csoAssigned: true, csoUnavailable: false, actorIsCso: true, advisors: [
      { key: 'roster:7', rosterId: 7, name: 'Advisor Person', roleType: 'Board', email: 'a@example.org', onRoster: true,
        proposals: [{ requestId: 'r1', requestNumber: '1001', title: 'First', institution: 'U', kind: 'ordinary', pickedBy: 'Staff Person', status: 'new', sentAt: null }],
        ordinary: { total: 1, newCount: 1, lastSentAt: null, unresolved: null }, test: { total: 0, newCount: 0, lastSentAt: null, unresolved: null } },
    ] };
  const fetchBoth = () => jest.fn((url) => Promise.resolve(String(url).includes('advisorEmails=1')
    ? json({ success: true, overview: advisorOverview })
    : String(url).includes('advisorLinks=1') ? json({ success: true, counts: {}, names: {} })
      : json(overview(String(url).includes('cycle=D27') ? 'D27' : 'J27', [link('JunePerson')]))));

  test('All proposals is the default tab and reads neither the Scored lists nor the advisors', async () => {
    mockQuery = { cycle: 'J27' };
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('Directory staff')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All proposals' })).toHaveAttribute('aria-selected', 'true');
    expect(global.fetch).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('tab', { name: 'Scored lists' }));
    expect(await screen.findByText('JunePerson')).toBeInTheDocument();
  });

  test('before the router is ready no tab is chosen, so a ?tab= link never mounts the default tab', async () => {
    mockReady = false;
    window.localStorage.setItem('proposal-lists:cycle', 'J27');
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    await screen.findByRole('tablist');
    expect(screen.queryByText('Directory staff')).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All proposals' })).toHaveAttribute('aria-selected', 'false');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('with no cycle chosen, All proposals asks for one; a later cycle opens it and an earlier one points to June 2027', async () => {
    mockQuery = {};
    global.fetch = fetchBoth();
    const { unmount } = render(<ProposalLists />);
    expect(await screen.findByText('Choose a cycle to start.')).toBeInTheDocument();
    expect(screen.queryByText('Directory staff')).not.toBeInTheDocument();
    unmount();
    mockQuery = { cycle: 'D27' };
    const later = render(<ProposalLists />);
    expect(await screen.findByText('Directory staff')).toBeInTheDocument();
    later.unmount();
    mockQuery = { cycle: 'J26' };
    render(<ProposalLists />);
    expect(await screen.findByText('Choose June 2027 or a later cycle to share all proposals.')).toBeInTheDocument();
  });

  test('?tab=lists opens Scored lists and shows no advisor card', async () => {
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('JunePerson')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Scored lists' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('Advisor Person')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Advisors to consult' }));
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByText('JunePerson')).not.toBeVisible();
  });

  test('?tab=advisors opens the advisor tab without reading the Scored lists', async () => {
    mockQuery = { cycle: 'J27', tab: 'advisors' };
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Advisors to consult' })).toHaveAttribute('aria-selected', 'true');
    expect(global.fetch.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('advisorEmails=1') && !url.includes('advisorLinks=1'))).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: 'Scored lists' }));
    expect(await screen.findByText('JunePerson')).toBeInTheDocument();
  });

  test('unsaved highlights survive a look at the Advisors tab', async () => {
    const item = { requestId: 'r-1', requestNumber: '1001', title: 'Proposal 1', institution: 'U', projectLeader: 'P', section: 'Unassigned', subsection: null, highlighted: false, ownInstitution: false, tickedFor: [] };
    global.fetch = jest.fn((url) => Promise.resolve(String(url).includes('linkId=')
      ? json({ success: true, link: link('JunePerson'), items: [item] })
      : String(url).includes('advisorEmails=1') ? json({ success: true, overview: advisorOverview })
        : String(url).includes('advisorLinks=1') ? json({ success: true, counts: {}, names: {} }) : json(overview('J27', [link('JunePerson')]))));
    render(<ProposalLists />);
    fireEvent.click(await screen.findByRole('button', { name: 'Choose highlights' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Highlight Proposal 1' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Advisors to consult' }));
    await screen.findByText('Advisor Person');
    fireEvent.click(screen.getByRole('tab', { name: 'Scored lists' }));
    expect(screen.getByRole('checkbox', { name: 'Highlight Proposal 1' })).toBeChecked();
  });

  test('the page remembers the last cycle chosen', async () => {
    global.fetch = fetchBoth();
    const { unmount } = render(<ProposalLists />);
    await screen.findByText('JunePerson');
    expect(screen.getByRole('option', { name: 'December 2027' })).toHaveValue('D27');
    fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'D27' } });
    await screen.findByRole('heading', { name: 'Lists for December 2027' });
    unmount();
    mockQuery = { tab: 'advisors' };
    render(<ProposalLists />);
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByLabelText('Cycle')).toHaveValue('D27');
    expect(global.fetch.mock.calls.at(-1)[0]).toContain('cycle=D27');
  });

  test('the Advisors tab has no test switch; Scored lists keeps it', async () => {
    mockQuery = { cycle: 'J27', tab: 'advisors' };
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    await screen.findByText('Advisor Person');
    expect(screen.queryByRole('button', { name: 'Show test requests' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Scored lists' }));
    expect(await screen.findByRole('button', { name: 'Show test requests' })).toBeInTheDocument();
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
