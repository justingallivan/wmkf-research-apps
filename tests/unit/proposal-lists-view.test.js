/**
 * Proposal lists staff page — a mutation that finishes after staff switch
 * cycles must not repaint the page with the earlier cycle's links.
 *
 * @jest-environment jsdom
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ProposalLists, { AdvisorPickCollation } from '../../shared/components/proposal-lists/ProposalLists';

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
      { key: 'roster:7', name: 'Board Member', roleType: 'Board', email: 'board@example.org', onRoster: true,
        proposals: [{ requestId: 'r1', requestNumber: '1001', title: 'First', phaseIStatus: 'Not Scored', pickedBy: 'Staff Person', pickedAt: '2026-12-01T18:00:00.000Z' }] },
      { key: 'roster:9', name: 'A Consultant', roleType: 'Consultant', email: null, onRoster: true,
        proposals: [{ requestId: 'r2', requestNumber: '1002', title: 'Second', phaseIStatus: null, pickedBy: null, pickedAt: null }] },
    ],
  };

  test('shows each advisor with email and the proposals ticked for them, with no send controls', async () => {
    global.fetch = jest.fn(() => Promise.resolve(json({ success: true, collation })));
    render(<AdvisorPickCollation cycle="J27" />);
    expect(await screen.findByText('Board Member')).toBeInTheDocument();
    expect(global.fetch.mock.calls[0][0]).toBe('/api/workbench/proposal-lists?advisorPicks=1&cycle=J27&kind=ordinary');
    expect(screen.getByRole('link', { name: 'board@example.org' })).toHaveAttribute('href', 'mailto:board@example.org');
    expect(screen.getByRole('link', { name: '1001' })).toHaveAttribute('href', '/workbench/r1?tab=overview&n=1001');
    expect(screen.getByText(/recommended by Staff Person/)).toBeInTheDocument();
    expect(screen.queryByText(/Not Scored/)).not.toBeInTheDocument();
    expect(screen.getByText('No email on the roster')).toBeInTheDocument();
    expect(screen.getByText('2 ticks not shown: on test requests or requests that could not be classified.')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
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
    expect(global.fetch.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('advisorPicks=1'))).toEqual([]);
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
