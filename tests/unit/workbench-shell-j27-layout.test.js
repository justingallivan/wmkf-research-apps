/**
 * @jest-environment jsdom
 *
 * Workbench shell, J27 Research layout (build plan
 * docs/plans/J27_CYCLE_PAGE_BUILD_PLAN_2026-11-09.md, slice 1): the tab set,
 * the shared request rows, old-link mapping, the scope default, and that
 * earlier cycles and other programs keep today's layout.
 */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { WorkbenchShell } from '../../shared/components/workbench/WorkbenchShell';

const routerState = { pathname: '/workbench', asPath: '/workbench', query: {}, isReady: true };
const applyHref = (href) => {
  const url = new URL(href, 'http://localhost');
  routerState.asPath = href;
  routerState.query = Object.fromEntries(url.searchParams.entries());
  return Promise.resolve(true);
};
const push = jest.fn(applyHref);
const replace = jest.fn(applyHref);
jest.mock('next/router', () => ({ useRouter: () => ({ ...routerState, push, replace }) }));

jest.mock('../../shared/components/Layout', () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
  Card: ({ children }) => <div>{children}</div>,
}));
jest.mock('../../shared/components/workbench/RequestLocator', () => ({ __esModule: true, RequestLocator: () => null }));
jest.mock('../../shared/components/workbench/IntegrityAlerts', () => ({ __esModule: true, default: () => null }));
jest.mock('../../shared/components/workbench/ReviewerStatusIndicator', () => ({ __esModule: true, default: (props) => <div data-testid="reviewer-progress" data-accepted={props.reviewers?.accepted ?? ''} /> }));
jest.mock('../../shared/components/workbench/RequestListPanel', () => ({ __esModule: true, default: (props) => <div data-testid="legacy-request-list" data-cycle={props.cycleCode || ''} /> }));
jest.mock('../../shared/components/workbench/ReviewerFollowUpPanel', () => ({ __esModule: true, default: (props) => (
  <div data-testid="reviewer-follow-up" data-scope={props.scope} data-show-tests={String(props.showTestRequests)}>
    <button type="button" onClick={() => props.onShowTestRequestsChange(!props.showTestRequests)}>panel test switch</button>
  </div>
) }));
jest.mock('../../shared/components/workbench/StaffDeliberationsPanel', () => ({ __esModule: true, default: (props) => <div data-testid="staff-deliberations" data-scope={props.scope} /> }));
jest.mock('../../shared/components/final-writeups/FinalWriteupsViews', () => ({ __esModule: true, FinalWriteupsPanel: (props) => <div data-testid="final-writeups" data-cycle={props.cycleCode || ''} /> }));
jest.mock('../../shared/components/workbench/AwardeesPanel', () => ({ __esModule: true, default: (props) => <div data-testid="awardees" data-scope={props.scope} /> }));
jest.mock('../../shared/components/workbench/InitialAssessmentsPanel', () => ({ __esModule: true, default: () => <div data-testid="initial-assessments" /> }));

const RESEARCH = '94cab30b-958f-ee11-8179-000d3a341e8f';
const SOCAL = '8dcab30b-958f-ee11-8179-000d3a341e8f';
const programs = [{ programId: RESEARCH, name: 'Research' }, { programId: SOCAL, name: 'Southern California' }];
const response = (body, ok = true) => ({ ok, status: ok ? 200 : 500, json: async () => body });

const stage = (over = {}) => ({
  phase: 'initial-assessment', basis: 'partial', primaryTask: 'record-scoring', taskKeys: ['record-scoring', 'identify-reviewers'],
  blockerKeys: [], recorded: { scoring: 'unset', chairsRecommendation: 'unset', chairsOutcome: 'pending', label: null, unmapped: false },
  // The lead PD recommendation read succeeded and found none (D83 slice 1).
  outcome: 'none', triageRecommendation: null, ...over,
});
const ROWS = [
  { requestId: 'r1', requestNumber: '1009001', title: 'Mapping signalling lipids', institution: 'Northfield University', projectLeader: 'Alex Sample', programDirector: 'Jordan Example', workRemaining: 'find', j27: stage() },
  {
    requestId: 'r2', requestNumber: '1009014', title: 'Programmable lattices', institution: 'Lakeshore Institute', projectLeader: 'Morgan Placeholder', programDirector: 'Jordan Example', workRemaining: 'find',
    j27: stage({ primaryTask: 'identify-reviewers', taskKeys: ['identify-reviewers', 'record-offramp'], blockerKeys: ['chairs-outcome-pending'], recorded: { scoring: 'inferred-scored', chairsRecommendation: 'yes', chairsOutcome: 'pending', label: 'Recommended Invite', unmapped: false } }),
  },
  {
    requestId: 'r3', requestNumber: '1009020', title: 'Deep-ocean carbon cycling', institution: 'Coastal Research University', projectLeader: 'Taylor Placeholder', programDirector: 'Jordan Example', workRemaining: 'invite',
    j27: stage({ phase: 'peer-review', primaryTask: 'send-invitations', taskKeys: ['identify-reviewers', 'send-invitations', 'record-offramp'], recorded: { scoring: 'inferred-scored', chairsRecommendation: 'inferred-yes', chairsOutcome: 'invited', label: 'Invited', unmapped: false } }),
  },
  {
    requestId: 'r4', requestNumber: '1009030', title: 'A set-aside idea', institution: 'Hillside College', projectLeader: 'Casey Sample', programDirector: 'Jordan Example', workRemaining: 'find',
    j27: stage({ primaryTask: null, taskKeys: [], outcome: 'not-scored', recorded: { scoring: 'not-scored', chairsRecommendation: 'unset', chairsOutcome: 'pending', label: 'Not Scored', unmapped: false } }),
  },
  {
    requestId: 'r5', requestNumber: '1009040', title: 'Presented already', institution: 'Ridgeway University', projectLeader: 'Robin Example', programDirector: 'Jordan Example', workRemaining: 'review',
    reviewers: { accepted: 3, outstanding: 1 },
    j27: stage({ phase: 'deliberations', primaryTask: 'record-offramp', taskKeys: ['record-offramp'], recorded: { scoring: 'inferred-scored', chairsRecommendation: 'inferred-yes', chairsOutcome: 'invited', label: 'Invited', unmapped: false } }),
  },
];

const TEST_ROW = { requestId: 't1', requestNumber: '1009901', title: 'TEST: Factory clone', institution: 'W. M. Keck Foundation', projectLeader: 'Factory PI', programDirector: 'Jordan Example', workRemaining: 'find', isTestRequest: true, isMine: true, j27: stage() };
// The marker could not be read: never hidden, so a real proposal cannot vanish.
const UNKNOWN_ROW = { requestId: 'u1', requestNumber: '1009902', title: 'Marker unreadable', institution: 'Northfield University', projectLeader: 'Sam Example', programDirector: 'Jordan Example', workRemaining: 'find', j27: stage() };

function mockFetch({ myCount = 3, stageProgramIds = [RESEARCH], defaultCycleCode = 'J27', rows = ROWS, viewer, rowsOk = () => true } = {}) {
  global.fetch = jest.fn(async (url) => {
    const href = String(url);
    const params = new URL(href, 'http://localhost').searchParams;
    if (href.startsWith('/api/workbench/dashboard') && !params.get('cycleCode')) {
      const programId = params.get('programId') || RESEARCH;
      return response({
        success: true, programs, programId, stageProgramIds, defaultCycleCode,
        cycles: [{ code: 'J27', label: 'June 2027', count: 4, myCount, mySetAsideCount: 0 }, { code: 'D26', label: 'December 2026', count: 2, myCount: 1, mySetAsideCount: 0 }],
      });
    }
    if (href.startsWith('/api/workbench/dashboard?cycleCode=')) {
      if (!rowsOk()) return response({ success: false, error: 'Failed to load requests' }, false);
      return response({ success: true, programId: params.get('programId'), cycleCode: params.get('cycleCode'), scope: params.get('scope'), includeSetAside: false, proposals: rows, rollup: { total: rows.length, stages: {} }, ...(viewer ? { viewer } : {}) });
    }
    return response({});
  });
}

const open = (href, props = { phaseRelease: true }) => { applyHref(href); return render(<WorkbenchShell {...props} />); };
const rowFetches = () => global.fetch.mock.calls.map(([u]) => String(u)).filter((u) => u.includes('cycleCode='));
// A tab's own text, without its step badge (whose screen-reader text follows the count).
const tabNames = () => within(screen.getByRole('navigation', { name: 'Workbench views' })).getAllByRole('link')
  .map((link) => [...link.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join(''));

beforeEach(() => {
  jest.clearAllMocks();
  window.localStorage.clear();
  routerState.query = {};
  routerState.asPath = '/workbench';
  mockFetch();
});

test('a J27 Research cycle opens on All requests with the six tabs, one row per request, closed rows hidden', async () => {
  open('/workbench');
  expect(await screen.findByText('Mapping signalling lipids')).toBeInTheDocument();
  expect(tabNames()).toEqual(['All requests', 'Initial Assessment', 'Peer Review', 'Deliberations', 'Final Assessment', 'Awardees']);
  expect(screen.getByRole('link', { name: 'All requests' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByTestId('legacy-request-list')).not.toBeInTheDocument();

  // Standing chip and the line under it.
  expect(screen.getByText('No recommendation yet')).toBeInTheDocument();
  expect(screen.getByText('Next: Recommend Save for now or Triage')).toBeInTheDocument();
  expect(screen.getByText('Recommended Invite')).toBeInTheDocument();
  expect(screen.getByText('Awaiting the Chairs’ outcome')).toBeInTheDocument();
  expect(screen.queryByText('Next: Identify reviewers')).not.toBeInTheDocument();
  expect(screen.getByText('Candidates not yet invited')).toBeInTheDocument();
  expect(screen.getByText('Next: Send reviewer invitations')).toBeInTheDocument();

  // The closed request is hidden and counted; "Everything" lists it.
  expect(screen.queryByText('A set-aside idea')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Showing')).toHaveValue('open');
  fireEvent.change(screen.getByLabelText('Showing'), { target: { value: 'everything' } });
  expect(await screen.findByText('A set-aside idea')).toBeInTheDocument();
  expect(screen.getByLabelText('Showing')).toHaveValue('everything');
  expect(routerState.query.showing).toBe('everything');

  // One row read for the page; the tab counts come from the same rows.
  expect(rowFetches()).toEqual([`/api/workbench/dashboard?cycleCode=J27&scope=my&programId=${RESEARCH}`]);
  // Ask model PR 2 (B9): Initial Assessment counts what the viewer can act on, so a
  // response without the viewer (these legacy rows) shows no badge there.
  expect(screen.getByRole('link', { name: /Initial Assessment/ })).toHaveTextContent(/^Initial Assessment$/);
  expect(screen.getByRole('link', { name: /Peer Review/ })).toHaveTextContent('Peer Review1');
});

test('rows link to the request page: Overview until this browser opens it, then its phase', async () => {
  // Real, mixed-case record ids (first-visit plan, Codex review).
  const A = 'AAAAAAAA-1111-4111-8111-111111111111';
  const B = 'bbbbbbbb-2222-4222-8222-222222222222';
  // Every row carries the list's own address for Back (keep my place, critique 2026-12-10):
  // here the resolved program and cycle the shell opened on.
  // The scope shown is recorded as chosen (Codex re-review), so Back cannot flip it.
  const back = `&back=${encodeURIComponent('programId=94cab30b-958f-ee11-8179-000d3a341e8f&cycleCode=J27&scope=my')}`;
  const rows = [{ ...ROWS[2], requestId: A }, { ...ROWS[0], requestId: B }];
  mockFetch({ rows });
  const first = open('/workbench');
  expect(await screen.findByRole('link', { name: '#1009020 Deep-ocean carbon cycling' })).toHaveAttribute('href', `/workbench/${A}?tab=overview&n=1009020${back}`);
  expect(screen.getByRole('link', { name: '#1009001 Mapping signalling lipids' })).toHaveAttribute('href', `/workbench/${B}?tab=overview&n=1009001${back}`);
  first.unmount();

  window.localStorage.setItem('wmkf.openedRequests', JSON.stringify([A.toLowerCase()]));
  open('/workbench');
  expect(await screen.findByRole('link', { name: '#1009020 Deep-ocean carbon cycling' })).toHaveAttribute('href', `/workbench/${A}?tab=peer-review&n=1009020${back}`);
  expect(screen.getByRole('link', { name: '#1009001 Mapping signalling lipids' })).toHaveAttribute('href', `/workbench/${B}?tab=overview&n=1009001${back}`);
});

test('layout v2: both lists defer tab selection to the request', async () => {
  const A = 'AAAAAAAA-1111-4111-8111-111111111111';
  mockFetch({ rows: [{ ...ROWS[2], requestId: A }] });
  window.localStorage.setItem('wmkf.openedRequests', JSON.stringify([A.toLowerCase()]));
  const first = open('/workbench', { phaseRelease: true, layoutV2: true });
  expect(await screen.findByRole('link', { name: '#1009020 Deep-ocean carbon cycling' })).toHaveAttribute('href', expect.not.stringContaining('tab='));
  first.unmount();
  window.localStorage.clear();
  open(`/workbench?view=peer-review&programId=${RESEARCH}&cycleCode=J27`, { phaseRelease: true, layoutV2: true });
  expect(await screen.findByRole('link', { name: '#1009020 Deep-ocean carbon cycling' })).toHaveAttribute('href', expect.not.stringContaining('tab='));
});

test('unusable browser storage keeps today’s phase links', async () => {
  window.localStorage.setItem('wmkf.openedRequests', '{"not":"a list"}');
  open('/workbench');
  expect(await screen.findByRole('link', { name: '#1009020 Deep-ocean carbon cycling' })).toHaveAttribute('href', `/workbench/r3?tab=peer-review&n=1009020&back=${encodeURIComponent('programId=94cab30b-958f-ee11-8179-000d3a341e8f&cycleCode=J27&scope=my')}`);
});

test('search filters the loaded rows and offers to clear when nothing matches', async () => {
  open('/workbench');
  await screen.findByText('Mapping signalling lipids');
  const openCount = screen.getAllByRole('listitem').length;
  expect(openCount).toBeLessThan(ROWS.length);
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'lakeshore' } });
  expect(screen.getByRole('button', { name: 'Clear filters' }).parentElement).toHaveTextContent(`1 of ${openCount} requests`);
  expect(screen.queryByText('Mapping signalling lipids')).not.toBeInTheDocument();
  expect(screen.getByText('Programmable lattices')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Search'), { target: { value: 'zzz' } });
  expect(screen.getByText(/No requests match “zzz”/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByText('Mapping signalling lipids')).toBeInTheDocument();
  expect(rowFetches()).toHaveLength(1);
});

test('phase tabs list only their phase; closed requests are revealed from View options', async () => {
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27`);
  expect(await screen.findByText('Mapping signalling lipids')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Initial Assessment/ })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByText('Programmable lattices')).toBeInTheDocument();
  expect(screen.queryByText('Deep-ocean carbon cycling')).not.toBeInTheDocument();
  expect(screen.queryByText('A set-aside idea')).not.toBeInTheDocument();
  // Closed requests stay out of the toolbar until View options opens.
  expect(screen.queryByLabelText('Show closed')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include closed requests (1)' }));
  expect(await screen.findByText('A set-aside idea')).toBeInTheDocument();
  expect(routerState.query.closed).toBe('1');
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include closed requests (1)' }));
  await waitFor(() => expect(screen.queryByText('A set-aside idea')).not.toBeInTheDocument());
});

test('old links land on the matching tab; Peer Review holds the Reviewer follow-up panel as a section', async () => {
  const first = open(`/workbench?view=reviewer-follow-up&programId=${RESEARCH}&cycleCode=J27`);
  expect(await screen.findByTestId('reviewer-follow-up')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Peer Review/ })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Reviewers' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Requests' }));
  expect(await screen.findByText('Deep-ocean carbon cycling')).toBeInTheDocument();
  expect(screen.queryByTestId('reviewer-follow-up')).not.toBeInTheDocument();
  first.unmount();

  const second = open(`/workbench?view=staff-deliberations&programId=${RESEARCH}&cycleCode=J27`);
  expect(await screen.findByTestId('staff-deliberations')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Deliberations/ })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Drafts' })).toHaveAttribute('aria-pressed', 'true');
  second.unmount();

  open(`/workbench?view=final-writeups&programId=${RESEARCH}&cycleCode=J27`);
  expect(await screen.findByTestId('final-writeups')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Final Assessment/ })).toHaveAttribute('aria-current', 'page');
  expect(screen.getByRole('button', { name: 'Writeup review' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('Not filtered by program')).toBeInTheDocument();
});

test('Deliberations and Final Assessment open on their request list; today’s panels are the second section', async () => {
  const first = open(`/workbench?view=deliberations&programId=${RESEARCH}&cycleCode=J27`);
  // The Deliberations row from the feed is listed; the Staff deliberations panel is not mounted.
  expect(await screen.findByText('Presented already')).toBeInTheDocument();
  expect(screen.queryByTestId('staff-deliberations')).not.toBeInTheDocument();
  expect(screen.queryByText('Deep-ocean carbon cycling')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Requests' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Drafts' }));
  expect(await screen.findByTestId('staff-deliberations')).toBeInTheDocument();
  expect(screen.queryByText('Presented already')).not.toBeInTheDocument();
  first.unmount();

  open(`/workbench?view=final-assessment&programId=${RESEARCH}&cycleCode=J27`);
  // No fixture row is in Final Assessment: the list says so instead of showing the review panel.
  expect(await screen.findByText(/No requests are in Final Assessment yet/)).toBeInTheDocument();
  expect(screen.queryByTestId('final-writeups')).not.toBeInTheDocument();
  // The request list is filtered by program, so the panel's hint does not belong here.
  expect(screen.queryByText('Not filtered by program')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Writeup review' }));
  expect(await screen.findByTestId('final-writeups')).toBeInTheDocument();
  expect(screen.getByText('Not filtered by program')).toBeInTheDocument();
});

test('someone who leads no requests opens on All in program; an explicit Assigned to me is kept in the address', async () => {
  mockFetch({ myCount: 0 });
  const first = open('/workbench');
  await screen.findByText('Mapping signalling lipids');
  expect(rowFetches().at(-1)).toBe(`/api/workbench/dashboard?cycleCode=J27&scope=all&programId=${RESEARCH}`);
  expect(screen.getByRole('button', { name: 'All in program' })).toHaveAttribute('aria-pressed', 'true');
  // Keep my place: the default "All" is recorded on the row link, so Back does not
  // switch to "Assigned to me" if the caller gets an assignment meanwhile.
  const rowHref = screen.getByText('Mapping signalling lipids').closest('li').querySelector('a').getAttribute('href');
  expect(new URLSearchParams(new URL(rowHref, 'https://x.test').searchParams.get('back')).get('scope')).toBe('all');
  fireEvent.click(screen.getByRole('button', { name: 'Assigned to me (0 total)' }));
  await waitFor(() => expect(routerState.query.scope).toBe('my'));
  await waitFor(() => expect(rowFetches().at(-1)).toBe(`/api/workbench/dashboard?cycleCode=J27&scope=my&programId=${RESEARCH}`));
  expect(screen.getByRole('button', { name: 'Assigned to me (0 total)' })).toHaveAttribute('aria-pressed', 'true');
  first.unmount();

  mockFetch({ myCount: 3 });
  open('/workbench');
  await screen.findByText('Mapping signalling lipids');
  expect(rowFetches()).toEqual([`/api/workbench/dashboard?cycleCode=J27&scope=my&programId=${RESEARCH}`]);
});

test('without the release, an explicit J27 Research address reads no J27 rows and keeps today’s tabs, even while metadata is held', async () => {
  const fetchMetadata = (mockFetch(), global.fetch);
  let releaseCycles;
  const cyclesReady = new Promise((resolve) => { releaseCycles = resolve; });
  global.fetch = jest.fn(async (url) => {
    const params = new URL(String(url), 'http://localhost').searchParams;
    if (String(url).startsWith('/api/workbench/dashboard') && !params.get('cycleCode')) await cyclesReady;
    return fetchMetadata(url);
  });
  open(`/workbench?programId=${RESEARCH}&cycleCode=J27`, {});
  expect(await screen.findByTestId('legacy-request-list')).toBeInTheDocument();
  expect(rowFetches()).toEqual([]);
  releaseCycles();
  await waitFor(() => expect(tabNames()).toEqual(['Request list', 'Reviewer follow-up', 'Staff deliberations', 'Final writeups', 'Awardees']));
  expect(screen.getByTestId('legacy-request-list')).toBeInTheDocument();
  expect(rowFetches()).toEqual([]);
});

test('an earlier cycle and another program keep today’s tabs, and a new link maps back', async () => {
  const first = open(`/workbench?programId=${RESEARCH}&cycleCode=D26`);
  expect(await screen.findByTestId('legacy-request-list')).toBeInTheDocument();
  expect(tabNames()).toEqual(['Request list', 'Reviewer follow-up', 'Staff deliberations', 'Final writeups', 'Awardees']);
  first.unmount();

  const second = open(`/workbench?view=deliberations&programId=${RESEARCH}&cycleCode=D26`);
  expect(await screen.findByTestId('staff-deliberations')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Staff deliberations' })).toHaveAttribute('aria-current', 'page');
  second.unmount();

  mockFetch({ stageProgramIds: [RESEARCH] });
  open(`/workbench?programId=${SOCAL}&cycleCode=J27`);
  expect(await screen.findByTestId('legacy-request-list')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Request list' })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('link', { name: 'All requests' })).not.toBeInTheDocument();
});

test('test requests are hidden by default, counted, and shown on request; the choice is remembered', async () => {
  mockFetch({ rows: [...ROWS, TEST_ROW, UNKNOWN_ROW] });
  const first = open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all`);
  await screen.findByText('Mapping signalling lipids');
  expect(screen.queryByText('TEST: Factory clone')).not.toBeInTheDocument();
  expect(screen.getByText('Marker unreadable')).toBeInTheDocument();
  // The tab count and the standing options follow the list: the hidden test row is not counted.
  const more = within(screen.getByRole('combobox', { name: 'More standings' }));
  expect(more.getByRole('option', { name: 'No recommendation yet (2)' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include test requests (1)' }));
  expect(await screen.findByText('TEST: Factory clone')).toBeInTheDocument();
  expect(more.getByRole('option', { name: 'No recommendation yet (3)' })).toBeEnabled();
  expect(window.localStorage.getItem('wmkf.showTestRequests')).toBe('1');
  first.unmount();

  // A later visit remembers the choice; Hide puts it back.
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all`);
  expect(await screen.findByText('TEST: Factory clone')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include test requests (1)' }));
  await waitFor(() => expect(screen.queryByText('TEST: Factory clone')).not.toBeInTheDocument());
  expect(window.localStorage.getItem('wmkf.showTestRequests')).toBeNull();
});

test('a panel shares the one Show choice with the lists', async () => {
  const peerTest = { ...TEST_ROW, requestId: 't3', title: 'TEST: peer stage', j27: stage({ phase: 'peer-review', primaryTask: 'identify-reviewers', taskKeys: ['identify-reviewers'] }) };
  mockFetch({ rows: [...ROWS, peerTest] });
  open(`/workbench?view=reviewer-follow-up&programId=${RESEARCH}&cycleCode=J27`);
  const panel = await screen.findByTestId('reviewer-follow-up');
  expect(panel).toHaveAttribute('data-show-tests', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'panel test switch' }));
  expect(screen.getByTestId('reviewer-follow-up')).toHaveAttribute('data-show-tests', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Requests' }));
  expect(await screen.findByText('TEST: peer stage')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'View options' })).toHaveAccessibleDescription('Tests shown');
});

test('phase-tab scope counts follow the tab, and shown test requests count; a stage with only hidden tests says so', async () => {
  const peerTest = { ...TEST_ROW, requestId: 't2', title: 'TEST: in peer review', j27: stage({ phase: 'peer-review', primaryTask: 'identify-reviewers', taskKeys: ['identify-reviewers'], recorded: { scoring: 'inferred-scored', chairsRecommendation: 'inferred-yes', chairsOutcome: 'invited', label: 'Invited', unmapped: false } }) };
  // The cycle-wide myCount (3) is not this tab's count (owner, 2026-12-08, plan D.1).
  mockFetch({ myCount: 3, rows: [ROWS[0], peerTest] });
  open(`/workbench?view=peer-review&programId=${RESEARCH}&cycleCode=J27&scope=all`);
  expect(await screen.findByText('Only test requests are in Peer Review, and they are hidden.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Assigned to me (0)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'All in program (0)' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include test requests (1)' }));
  expect(await screen.findByText('TEST: in peer review')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Assigned to me (1)' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'All in program (1)' })).toBeInTheDocument();
});

test('on Assigned to me, a phase tab counts its own rows and All in program has no count', async () => {
  const mine = ROWS.map((row) => ({ ...row, isMine: true }));
  mockFetch({ myCount: 9, rows: mine });
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=my`);
  await screen.findByText('Mapping signalling lipids');
  const listed = within(screen.getByRole('region', { name: 'Initial Assessment' })).getAllByRole('listitem').length;
  expect(screen.getByRole('button', { name: `Assigned to me (${listed})` })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'All in program' })).toBeInTheDocument();
});

test('a standing whose only request is a hidden test says no request has that standing', async () => {
  const savedTest = { ...TEST_ROW, j27: stage({ triageRecommendation: 'save' }) };
  mockFetch({ rows: [ROWS[0], savedTest] });
  window.localStorage.setItem('wmkf.showTestRequests', '1');
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all&standing=save-for-now`);
  expect(await screen.findByText('TEST: Factory clone')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Include test requests (1)' }));
  expect(await screen.findByText('No requests in Initial Assessment are Save for now.')).toBeInTheDocument();
  expect(screen.queryByText(/No requests are in Initial Assessment/)).not.toBeInTheDocument();
});

test('a list with no test requests offers no test switch', async () => {
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all`);
  await screen.findByText('Mapping signalling lipids');
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  expect(screen.queryByRole('checkbox', { name: /test request/ })).not.toBeInTheDocument();
});

test('Initial Assessment offers the triage meeting as one button on the control row, without list counts', async () => {
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all`);
  await screen.findByText('Mapping signalling lipids');
  // Phase-list plan part A: the card is gone; the button stays.
  expect(screen.queryByRole('heading', { name: 'Triage meeting' })).not.toBeInTheDocument();
  expect(screen.queryByText(/recommended for Triage ·/)).not.toBeInTheDocument();
  const meeting = screen.getByRole('link', { name: 'Open triage meeting' });
  expect(meeting).toHaveAttribute('href', '/workbench/triage-meeting?cycleCode=J27');
  expect(meeting).toHaveAttribute('target', '_blank');
});

test('the triage meeting is offered only on Initial Assessment', async () => {
  open(`/workbench?view=requests&programId=${RESEARCH}&cycleCode=J27`);
  await screen.findByText('Mapping signalling lipids');
  expect(screen.queryByRole('link', { name: 'Open triage meeting' })).not.toBeInTheDocument();
});

test('Initial Assessment filters by standing and disables empty options in More', async () => {
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27`);
  await screen.findByText('Mapping signalling lipids');
  const standing = within(screen.getByRole('group', { name: 'Standing' }));
  const more = within(standing.getByRole('combobox', { name: 'More standings' }));
  expect(standing.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  expect(more.getByRole('option', { name: 'No recommendation yet (1)' })).toBeEnabled();
  // The menu keeps the full set of standings, including Scored.
  expect(more.getByRole('option', { name: 'Save for now (0)' })).toBeDisabled();
  expect(more.getByRole('option', { name: 'Triage (0)' })).toBeDisabled();
  expect(more.getByRole('option', { name: 'Scored (0)' })).toBeDisabled();
  // Its recommended row has no record-rationale task, so Rationale needed is empty.
  expect(more.getByRole('option', { name: 'Rationale needed (0)' })).toBeDisabled();
  expect(more.getByRole('option', { name: 'Recommended Invite (1)' })).toBeEnabled();
  fireEvent.change(standing.getByRole('combobox', { name: 'More standings' }), { target: { value: 'recommended' } });
  await waitFor(() => expect(screen.queryByText('Mapping signalling lipids')).not.toBeInTheDocument());
  expect(screen.getByText('Programmable lattices')).toBeInTheDocument();
  expect(routerState.query.standing).toBe('recommended');
  expect(screen.queryByRole('group', { name: 'Standing' })).toBeInTheDocument();
});

test('a Rationale needed link with no such request says so and keeps the filter', async () => {
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&standing=rationale-needed`);
  expect(await screen.findByText('No requests in Initial Assessment need a Staff rationale.')).toBeInTheDocument();
  expect(screen.queryByText('Programmable lattices')).not.toBeInTheDocument();
  expect(within(screen.getByRole('group', { name: 'Standing' })).getByRole('combobox', { name: 'More standings' }))
    .toHaveDisplayValue('Rationale needed (0)');
});

test('reviewer progress appears on Peer Review rows and nowhere else; a later request says a review is outstanding', async () => {
  const first = open('/workbench');
  await screen.findByText('Presented already');
  expect(screen.queryByTestId('reviewer-progress')).not.toBeInTheDocument();
  expect(screen.getByText('1 review outstanding')).toBeInTheDocument();
  expect(screen.getByText('Deliberations', { selector: 'span' })).toBeInTheDocument();
  expect(screen.queryByText(/Record an offramp/)).not.toBeInTheDocument();
  first.unmount();

  open(`/workbench?view=peer-review&programId=${RESEARCH}&cycleCode=J27`);
  await screen.findByText('Deep-ocean carbon cycling');
  expect(screen.getAllByTestId('reviewer-progress')).toHaveLength(1);
  expect(screen.queryByText('Presented already')).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Standing' })).not.toBeInTheDocument();
});

test('details unread on every request are reported once above the list, not on each row', async () => {
  const degraded = ROWS.map((row) => ({ ...row, j27: { ...row.j27, basis: 'degraded' } }));
  global.fetch = jest.fn(async (url) => {
    const params = new URL(String(url), 'http://localhost').searchParams;
    if (!params.get('cycleCode')) {
      return response({ success: true, programs, programId: RESEARCH, stageProgramIds: [RESEARCH], defaultCycleCode: 'J27', cycles: [{ code: 'J27', label: 'June 2027', count: 5, myCount: 5, mySetAsideCount: 0 }] });
    }
    return response({ success: true, programId: params.get('programId'), cycleCode: params.get('cycleCode'), scope: params.get('scope'), proposals: degraded, rollup: {} });
  });
  open('/workbench');
  await screen.findByText('Mapping signalling lipids');
  expect(screen.getAllByText('Some details could not be read for these requests.')).toHaveLength(1);
  expect(screen.queryByText('Some details could not be read.')).not.toBeInTheDocument();
});

// Ask model PR 2, end to end: server-shaped rows (with `ask`) and the response's
// viewer reach the badge and the list through the shell.
describe('ask model rows through the shell', () => {
  const { deriveJ27Stage } = jest.requireActual('../../lib/services/workbench/j27-read-model');
  const { deriveJ27Obligations } = jest.requireActual('../../lib/services/workbench/j27-obligations');
  const NL = { status: 'not-loaded' };
  const askRow = (id, number, title, { mine = true, history } = {}) => {
    const input = {
      request: { status: 'present', phaseIStatus: null, phaseIStatusLabel: null, phaseIIStatus: null, statusClass: 'IN_FLIGHT', cycleCode: 'J27', requestStatus: 'Phase I Pending' },
      rationale: { status: 'absent' }, reviewSummary: { status: 'absent' }, visitAssessment: { status: 'absent' }, rosterMemo: { status: 'absent' },
      reviewers: { status: 'present', counts: NL }, integrity: { status: 'present', latest: null },
      recommendation: { status: 'present', recorded: false, value: null }, calendar: { status: 'present', today: '2026-12-14' },
      capabilities: { status: 'present', readOnly: false }, features: { status: 'present', chairsRecommendationEnabled: false },
      presentation: { status: 'present', exists: false, id: null, ended: null, legacyException: false },
      roster: { status: 'absent' }, boardDraft: { status: 'present', exists: false }, transition: { status: 'present', phase: null },
      lead: { status: 'present', assigned: true }, recommendationHistory: history || { status: 'present', lead: null, previousLead: null },
      band: { status: 'absent' }, dropReason: { status: 'present', value: null },
      integrityJob: { status: 'present', jobState: null, latestDecision: null },
      admission: { status: 'present', value: 'admitted' }, integrityRehearsal: { status: 'present', value: false },
    };
    const s = deriveJ27Stage(input);
    return {
      requestId: id, requestNumber: number, title, institution: 'Northfield University', projectLeader: 'Alex Sample',
      programDirector: mine ? 'Jordan Example' : 'Pat Lee', workRemaining: 'find', isMine: mine, viewerIsLead: mine,
      j27: { phase: s.phase, outcome: s.outcome, recorded: s.recorded, basis: s.basis, taskKeys: s.taskKeys, blockerKeys: s.blockerKeys,
        primaryTask: s.primaryTask, ask: deriveJ27Obligations(input, s) },
    };
  };
  const VIEWER = { superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: true };
  const rows = [
    askRow('a1', '1009101', 'Mine to recommend'),
    askRow('a2', '1009102', 'Also mine'),
    askRow('a3', '1009103', 'Theirs', { mine: false }),
    askRow('a4', '1009104', 'Mine, recommended', { history: { status: 'present', lead: { value: 'save', reason: null, updatedAt: '2026-12-12T18:00:00Z' }, previousLead: null } }),
  ];
  const badge = () => within(screen.getByRole('navigation', { name: 'Workbench views' })).getByTitle(/need you/);

  test('Clear filters removes search and standing together but retains scope and display choices', async () => {
    mockFetch({ rows, viewer: VIEWER });
    window.localStorage.setItem('wmkf.showTestRequests', '1');
    open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all&standing=needs-step&q=Also`);
    expect(await screen.findByText('Also mine')).toBeVisible();
    const clear = screen.getByRole('button', { name: 'Clear filters' });
    expect(clear.parentElement).toHaveTextContent('1 of 4 requests');
    clear.focus();
    fireEvent.click(clear);
    expect(screen.getByRole('searchbox')).toHaveFocus();
    expect(await screen.findByText('Theirs')).toBeVisible();
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    expect(routerState.query.scope).toBe('all');
    expect(routerState.query.standing).toBeUndefined();
    expect(routerState.query.q).toBeUndefined();
    expect(window.localStorage.getItem('wmkf.showTestRequests')).toBe('1');
  });

  test('All requests opens my task across the current scope without carrying an unrelated search', async () => {
    mockFetch({ rows, viewer: VIEWER });
    open(`/workbench?programId=${RESEARCH}&cycleCode=J27&scope=all&q=Theirs`);
    const shortcut = await screen.findByRole('button', { name: '2 to recommend' });
    expect(screen.getByRole('searchbox')).toHaveValue('Theirs');
    expect(badge()).toHaveTextContent('2 need you');
    fireEvent.click(shortcut);
    fireEvent.click(screen.getByRole('button', { name: 'Open tasks' }));
    expect(await screen.findByText('Mine to recommend')).toBeVisible();
    expect(screen.getByText('Also mine')).toBeVisible();
    expect(screen.queryByText('Theirs')).toBeNull();
    expect(screen.getByRole('button', { name: 'To recommend' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(routerState.query).toMatchObject({ view: 'initial-assessment', scope: 'all', cycleCode: 'J27', standing: 'my-recommend' });
    const compact = screen.getByRole('combobox', { name: 'Filter requests' });
    expect(compact).toHaveValue('my-recommend');
    fireEvent.change(compact, { target: { value: '' } });
    expect(await screen.findByText('Theirs')).toBeVisible();
  });

  test('the Initial Assessment badge says "2 need you" and the list shows the headlines', async () => {
    mockFetch({ rows, viewer: VIEWER });
    open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all`);
    expect(await screen.findByText('Mine to recommend')).toBeInTheDocument();
    expect(badge()).toHaveAttribute('title', '2 need you');
    expect(screen.getAllByText('No recommendation yet')).toHaveLength(3);
    expect(screen.queryByText('Recommend Save or Triage')).toBeNull();
    expect(screen.getByText('Waiting for the next meeting')).toBeInTheDocument();
  });

  test('without a viewer the Initial Assessment badge is not shown and nothing is amber', async () => {
    mockFetch({ rows });
    open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all`);
    expect(await screen.findByText('Mine to recommend')).toBeInTheDocument();
    expect(within(screen.getByRole('navigation', { name: 'Workbench views' })).queryByTitle(/need you/)).toBeNull();
    for (const node of screen.getAllByText('No recommendation yet')) expect(node.className).not.toContain('amber');
  });

  test('a window focus reloads the rows; a failed refresh keeps them and marks the badge not current', async () => {
    let ok = true;
    mockFetch({ rows, viewer: VIEWER, rowsOk: () => ok });
    open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&scope=all`);
    expect(await screen.findByText('Mine to recommend')).toBeInTheDocument();
    expect(rowFetches()).toHaveLength(1);
    ok = false;
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(rowFetches()).toHaveLength(2));
    await waitFor(() => expect(badge()).toHaveAttribute('title', '2 need you (not current)'));
    expect(screen.getByText('Mine to recommend')).toBeInTheDocument();
  });
});

test('a phase search link limits the closed toggle to matches and combines with More', async () => {
  open(`/workbench?view=initial-assessment&programId=${RESEARCH}&cycleCode=J27&q=lakeshore`);
  expect(await screen.findByText('Programmable lattices')).toBeInTheDocument();
  expect(screen.queryByText('Mapping signalling lipids')).toBeNull();
  expect(screen.queryByRole('checkbox', { name: /Include closed requests/ })).toBeNull();
  const search = screen.getByRole('searchbox', { name: 'Search' });
  expect(search).toHaveValue('lakeshore');
  fireEvent.change(search, { target: { value: 'hillside' } });
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  expect(screen.getByRole('checkbox', { name: 'Include closed requests (1)' })).toBeEnabled();
  fireEvent.change(screen.getByRole('combobox', { name: 'More standings' }), { target: { value: 'recommended' } });
  expect(screen.queryByRole('checkbox', { name: /Include closed requests/ })).toBeNull();
  expect(screen.queryByText('Programmable lattices')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByText('Programmable lattices')).toBeInTheDocument();
  expect(screen.queryByText('Mapping signalling lipids')).toBeNull();
});

test('while the cycle is unknown the landing shows rows and announces loading', () => {
  global.fetch = jest.fn(() => new Promise(() => {}));
  open('/workbench');
  const loading = screen.getByRole('status', { name: 'Loading Workbench' });
  expect(loading).toHaveTextContent('Loading Workbench…');
  expect(loading.querySelectorAll('ul[aria-hidden="true"] > li')).toHaveLength(5);
});

describe('J27 Peer Review progress rehearsal', () => {
  const href = `/workbench?view=peer-review&programId=${RESEARCH}&cycleCode=J27`;
  const peer = {
    ...ROWS[2], ...TEST_ROW, cycleCode: 'J27', workRemaining: 'review',
    j27: stage({ phase: 'peer-review', primaryTask: 'read-reports', taskKeys: ['read-reports'] }),
    reviewers: {
      needed: 3, received: 2, completed: 1, outstanding: 1, candidates: 5,
      progress: { pending: 1, declined: 1, released: 1, uninvited: 0 },
    },
  };
  beforeEach(() => window.localStorage.setItem('wmkf.showTestRequests', '1'));

  test('one legend, separate progress disclosure, unchanged task, link and ordinary row', async () => {
    mockFetch({ rows: [peer, ROWS[2], { ...peer, requestId: 't2', requestNumber: '1009902' }] });
    open(href, { phaseRelease: true, layoutV2: true });
    const link = await screen.findByRole('link', { name: /^Test request: #1009901/ });
    expect(link).toHaveAttribute('href', expect.stringContaining('/workbench/t1?n=1009901'));
    expect(screen.getByRole('link', { name: 'Read reviews for #1009901' }))
      .toHaveAttribute('href', expect.stringContaining('/workbench/t1?tab=reviews&'));
    expect(screen.getAllByText('Review target: 3')).toHaveLength(1);
    expect(screen.getAllByTestId('reviewer-progress')).toHaveLength(1);
    const row = within(link.closest('li'));
    expect(row.getByText(/Next: Read/i)).toBeInTheDocument();
    const summary = row.getByLabelText(/Review progress for #1009901: 2 received, 1 awaiting report, 0 open/);
    expect(summary).toHaveTextContent('✓✓●');
    const before = global.fetch.mock.calls.length;
    fireEvent.click(summary);
    expect(row.getByText(/1 awaiting reply/)).toBeVisible();
    expect(push).not.toHaveBeenCalled();
    expect(global.fetch).toHaveBeenCalledTimes(before);
  });

  test('three receipts plus an invitation never claim completion or a deadline', async () => {
    const reviewers = { ...peer.reviewers, received: 3, completed: 3, outstanding: 0 };
    mockFetch({ rows: [{ ...peer, reviewers, workRemaining: 'done',
      j27: { ...peer.j27, primaryTask: null, taskKeys: [] } }] });
    open(href, { phaseRelease: true, layoutV2: true });
    const summary = await screen.findByLabelText(/Review progress for #1009901: 3 received/);
    fireEvent.click(summary);
    expect(screen.getByText('1 awaiting reply')).toBeVisible();
    expect(screen.getByText('3 of 3 closed out')).toBeVisible();
    expect(screen.queryByText(/Sufficient coverage|Nothing is waiting|overdue/i)).toBeNull();
  });

  test.each([
    ['layout v1', false, {}],
    ['unknown test marker', true, { isTestRequest: null }],
    ['other cycle', true, { cycleCode: 'D27' }],
    ['degraded stage', true, { j27: { ...peer.j27, basis: 'degraded' } }],
  ])('%s retains the legacy indicator', async (_, layoutV2, change) => {
    mockFetch({ rows: [{ ...peer, ...change }] });
    open(href, { phaseRelease: true, layoutV2 });
    expect(await screen.findByTestId('reviewer-progress')).toBeInTheDocument();
    expect(screen.queryByText('Review target: 3')).toBeNull();
  });
});
