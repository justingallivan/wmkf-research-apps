/**
 * Share Proposals tabs. Scored lists now runs the Scored workflow
 * (DirectoryStaff with kind "scored", plan step B); the old per-person list
 * screen is no longer shown or loaded (its code is removed in step C).
 *
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ProposalLists from '../../shared/components/proposal-lists/ProposalLists';

let mockQuery = { cycle: 'J27', tab: 'lists' };
let mockReady = true;
jest.mock('next/router', () => ({ useRouter: () => ({ isReady: mockReady, query: mockReady ? mockQuery : {} }) }));
beforeEach(() => { mockQuery = { cycle: 'J27', tab: 'lists' }; mockReady = true; window.localStorage.clear(); });
jest.mock('../../shared/components/proposal-lists/DirectoryStaff', () => ({ __esModule: true, default: ({ kind, cycle }) => <div>{kind === 'scored' ? 'Scored staff ' + cycle : 'Directory staff'}</div> }));
jest.mock('../../shared/components/Layout', () => ({
  __esModule: true,
  Button: ({ children, variant, size, loading, ...props }) => <button {...props} disabled={props.disabled || loading}>{children}</button>,
  Card: ({ children }) => <div>{children}</div>,
  PageHeader: ({ title }) => <h1>{title}</h1>,
}));

const json = (body, ok = true) => ({ ok, status: ok ? 200 : 409, json: async () => body, text: async () => JSON.stringify(body), headers: { get: () => 'application/json' } });

describe('tabs', () => {
  const advisorOverview = { cycleCode: 'J27', meetingDate: '2027-06-09', boardDateMissing: false, boardPassed: false, isolationOn: true,
    csoAssigned: true, csoUnavailable: false, actorIsCso: true, advisors: [
      { key: 'roster:7', rosterId: 7, name: 'Advisor Person', roleType: 'Board', email: 'a@example.org', onRoster: true,
        proposals: [{ requestId: 'r1', requestNumber: '1001', title: 'First', institution: 'U', kind: 'ordinary', pickedBy: 'Staff Person', status: 'new', sentAt: null }],
        ordinary: { total: 1, newCount: 1, lastSentAt: null, unresolved: null }, test: { total: 0, newCount: 0, lastSentAt: null, unresolved: null } },
    ] };
  // Only the advisor tab reads here; DirectoryStaff (mocked) does its own reads.
  const fetchBoth = () => jest.fn((url) => Promise.resolve(String(url).includes('advisorEmails=1')
    ? json({ success: true, overview: advisorOverview })
    : String(url).includes('advisorLinks=1') ? json({ success: true, counts: {}, names: {} })
      : json({ error: 'unexpected read' }, false)));

  test('All proposals is the default tab and reads neither the old Scored lists nor the advisors', async () => {
    mockQuery = { cycle: 'J27' };
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('Directory staff')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All proposals' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Scored lists' }));
    expect(await screen.findByText('Scored staff J27')).toBeInTheDocument();
    expect(screen.queryByText('Directory staff')).not.toBeInTheDocument();
    // The old per-person list screen never reads.
    expect(global.fetch).not.toHaveBeenCalled();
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

  test('?tab=lists opens the Scored workflow and shows no advisor card', async () => {
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('Scored staff J27')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Scored lists' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByText('Advisor Person')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show test requests' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Advisors to consult' }));
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.queryByText('Scored staff J27')).not.toBeInTheDocument();
  });

  test('the Scored workflow is offered for June 2027 and later cycles only', async () => {
    mockQuery = { cycle: 'J26', tab: 'lists' };
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('Choose June 2027 or a later cycle to share Scored proposals.')).toBeInTheDocument();
    expect(screen.queryByText(/Scored staff/)).not.toBeInTheDocument();
  });

  test('?tab=advisors opens the advisor tab without reading the Scored lists', async () => {
    mockQuery = { cycle: 'J27', tab: 'advisors' };
    global.fetch = fetchBoth();
    render(<ProposalLists />);
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Advisors to consult' })).toHaveAttribute('aria-selected', 'true');
    expect(global.fetch.mock.calls.map(([url]) => String(url)).filter((url) => !url.includes('advisorEmails=1') && !url.includes('advisorLinks=1'))).toEqual([]);
    fireEvent.click(screen.getByRole('tab', { name: 'Scored lists' }));
    expect(await screen.findByText('Scored staff J27')).toBeInTheDocument();
  });

  test('the page remembers the last cycle chosen', async () => {
    global.fetch = fetchBoth();
    const { unmount } = render(<ProposalLists />);
    await screen.findByText('Scored staff J27');
    expect(screen.getByRole('option', { name: 'December 2027' })).toHaveValue('D27');
    fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'D27' } });
    await screen.findByText('Scored staff D27');
    unmount();
    mockQuery = { tab: 'advisors' };
    render(<ProposalLists />);
    expect(await screen.findByText('Advisor Person')).toBeInTheDocument();
    expect(screen.getByLabelText('Cycle')).toHaveValue('D27');
    expect(global.fetch.mock.calls.at(-1)[0]).toContain('cycle=D27');
  });

});
