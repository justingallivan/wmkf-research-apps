/**
 * @jest-environment jsdom
 *
 * Layout v2 PR 1 (docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md): the
 * WORKBENCH_REQUEST_LAYOUT switch, the testers' per-browser choice, and a frame above the
 * tabs that is the same on every tab, so the tabs never move.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';

let routeId = '0a0a0a0a-0000-4000-8000-00000000000a';
let routeTab = 'overview';
let routeSection;
let routeList;
let superuser = false;
let accessLoading = false;
const pending = new Map();
const push = jest.fn();

jest.mock('../../lib/services/settings-service', () => ({ getSettingStrict: jest.fn(async () => ({ found: false, value: null, revision: null })) }));
jest.mock('next/router', () => ({ useRouter: () => ({ query: { requestId: routeId, tab: routeTab, ...(routeSection ? { section: routeSection } : {}), ...(routeList ? { list: routeList } : {}) }, push }) }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { profileName: 'Test User', dynamicsSystemuserId: 'user-1', profileId: 7 } } }) }));
jest.mock('next/link', () => function LinkStub({ children, href }) { return <a href={typeof href === 'string' ? href : '#'}>{children}</a>; });
jest.mock('../../shared/components/Layout', () => ({ __esModule: true, default: ({ children }) => <div>{children}</div>, Card: ({ children }) => <div>{children}</div>,
  Button: ({ children, variant: _variant, size: _size, ...props }) => <button type="button" {...props}>{children}</button> }));
jest.mock('../../shared/components/RequireAppAccess', () => function RequireAppAccessStub({ children }) { return children; });
jest.mock('../../shared/context/AppAccessContext', () => ({ useAppAccess: () => ({ isSuperuser: superuser, isLoading: accessLoading, hasAccess: () => true }) }));
jest.mock('../../shared/context/ProfileContext', () => ({ useProfile: () => ({ preferences: {} }) }));
jest.mock('../../shared/config/reviewerFinderPreferences', () => ({ readEmailSignaturePreference: () => ({}) }));
jest.mock('../../shared/components/reviewers/reviewer-modes', () => ({ ...jest.requireActual('../../shared/components/reviewers/reviewer-modes'), computeCanManage: () => false }));
jest.mock('../../lib/dataverse/core/interlock', () => ({ classifyTarget: () => 'sandbox' }));
jest.mock('../../shared/components/workbench/OverviewTab', () => function OverviewStub({ layoutV2, railNotes }) {
  return <div data-testid="overview" data-layout={layoutV2 ? 'v2' : 'v1'}>{railNotes}</div>;
});
for (const name of ['ReviewersTab']) jest.mock(`../../shared/components/reviewers/${name}`, () => function TabStub() { return <div />; });
for (const name of ['ReviewsTab', 'ProposalTab', 'StatusTab', 'AwardeeTab', 'InitialAssessmentTab', 'StaffDeliberationsTab', 'ReviewPanelTab', 'FinalWriteupTab']) {
  jest.mock(`../../shared/components/workbench/${name}`, () => ({ __esModule: true, default: function TabStub() { return <div />; }, ProposalReadLine: function ReadStub() { return <div />; }, FieldPrimer: function PrimerStub() { return <div />; } }));
}

import { WorkbenchRequest } from '../../pages/workbench/[requestId]';
import { requestLayoutMode } from '../../lib/utils/workbench-request-layout';
import { REQUEST_LAYOUT_KEY, resolveRequestLayout } from '../../shared/components/workbench/request-layout';
import { PHASE_I_CHAIRS } from '../../lib/services/workbench/j27-read-model';
import { CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';
import { deriveJ27PageStage } from '../../shared/utils/j27PageStage';
import { J27StatusLine, j27StatusModel } from '../../shared/components/workbench/J27StatusLine';

const RESEARCH = '94cab30b-958f-ee11-8179-000d3a341e8f';
const NL = { status: 'not-loaded' };
// An invited request (Peer Review), as in workbench-request-page-j27-strip.test.js.
const input = {
  request: { status: 'present', requestStatus: 'Phase II Pending', statusClass: 'IN_FLIGHT', phaseIStatus: PHASE_I_CHAIRS.invited, phaseIStatusLabel: null, phaseIIStatus: null, readyForReview: true, cycleCode: 'J27', grantProgramId: RESEARCH, triageStatus: null, isTestRequest: false },
  rationale: { status: 'present' }, reviewSummary: { status: 'absent' }, visitAssessment: { status: 'absent' }, rosterMemo: { status: 'absent' },
  reviewers: { status: 'present', counts: NL }, integrity: { status: 'present', latest: null },
  calendar: { status: 'present', offrampMeetingDate: '2027-03-15', reviewsDueDate: '2027-03-01', today: '2026-11-09' },
  capabilities: { status: 'present', readOnly: false }, features: { status: 'present', chairsRecommendationEnabled: true },
  presentation: NL, roster: NL, boardDraft: NL, transition: NL,
  lead: { status: 'present', assigned: true },
  recommendationHistory: { status: 'present', lead: null, previousLead: null },
  band: { status: 'absent' }, dropReason: { status: 'present', value: null },
  integrityJob: { status: 'present', jobState: null, latestDecision: null },
  admission: { status: 'present', value: 'admitted' }, integrityRehearsal: { status: 'present', value: false },
};
const RESOLVE = `/api/workbench/resolve-request?requestId=${routeId}`;
const resolved = (stageInput = input, extra = {}) => ({ ok: true, json: async () => ({ success: true, requestId: routeId, requestNumber: '1000384', cycleCode: 'J27', phaseLayout: true, j27: { phase: 'peer-review', input: stageInput }, ...extra }) });
// Recommended to the Chairs: an Initial Assessment ask.
const askInput = { ...input, request: { ...input.request, requestStatus: 'Phase I Pending', phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.yes } };

beforeEach(() => {
  routeTab = 'overview'; routeSection = undefined; routeList = undefined; superuser = false; accessLoading = false; pending.clear(); push.mockClear();
  window.localStorage.clear();
  global.fetch = jest.fn((url) => new Promise((resolve) => pending.set(String(url), resolve)));
});

async function open(props, stageInput, extra) {
  const view = render(<WorkbenchRequest staffReviewSummary {...props} />);
  await act(async () => { pending.get(RESOLVE)(resolved(stageInput, extra)); });
  await screen.findByRole('navigation', { name: 'Request sections' });
  return view;
}

/** Everything above the tab row, as markup, minus the attributes that hide the button off Overview. */
function frameAboveTabs(container) {
  const tabRow = container.querySelector('nav[aria-label="Request sections"]').parentElement;
  const parts = [];
  for (let node = tabRow.previousElementSibling; node; node = node.previousElementSibling) parts.unshift(node.outerHTML);
  return parts.join('').replace(/ (aria-hidden|tabindex)="[^"]*"/g, '').replace(/ invisible/g, '');
}

describe('requestLayoutMode', () => {
  test.each([[undefined, 'off'], ['', 'off'], ['off', 'off'], ['testers', 'testers'], ['on', 'on'], [' on ', 'on'], ['ON', 'off'], ['true', 'off']])(
    'WORKBENCH_REQUEST_LAYOUT=%p is %p', (value, mode) => {
      expect(requestLayoutMode(value === undefined ? {} : { WORKBENCH_REQUEST_LAYOUT: value })).toBe(mode);
    });
});

describe('resolveRequestLayout', () => {
  test('off and on ignore the viewer and the stored choice', () => {
    expect(resolveRequestLayout('off', 'v2', { isSuperuser: true })).toEqual({ v2: false, pending: false, canToggle: false });
    expect(resolveRequestLayout('on', null, { accessLoading: true })).toEqual({ v2: true, pending: false, canToggle: false });
  });
  test('testers: pending until access and the stored choice are known; only superusers get v2 or the toggle', () => {
    expect(resolveRequestLayout('testers', null, { isSuperuser: true }).pending).toBe(true);
    expect(resolveRequestLayout('testers', 'v2', { isSuperuser: true, accessLoading: true }).pending).toBe(true);
    expect(resolveRequestLayout('testers', 'v2', { isSuperuser: true })).toEqual({ v2: true, pending: false, canToggle: true });
    expect(resolveRequestLayout('testers', 'v1', { isSuperuser: true })).toEqual({ v2: false, pending: false, canToggle: true });
    expect(resolveRequestLayout('testers', 'v2', { isSuperuser: false })).toEqual({ v2: false, pending: false, canToggle: false });
  });
});

describe('j27StatusModel', () => {
  test('the Overview button opens the section where the next step is done, as the v1 step button did', () => {
    const stage = deriveJ27PageStage(input, { progress: { status: 'ready', data: { counts: { candidates: 2, received: 0 } } } });
    const model = j27StatusModel({ stage });
    expect(model.sentence.text).toBe('Next: Send reviewer invitations');
    expect(model).toMatchObject({ workspace: 'peer-review', openSection: 'panel' });
  });
  test('a fact still loading gives no sentence and no section', () => {
    expect(j27StatusModel({ stage: deriveJ27PageStage(input, {}) })).toMatchObject({ sentence: null, openSection: null, note: 'More detail appears as you open tabs.' });
  });
});

describe('J27StatusLine (PR 3: the sentence only reports)', () => {
  const ask = (askKey, section) => ({ workspace: 'peer-review', buttonTab: 'initial-assessment', openSection: section, focusKey: askKey, chips: [],
    sentence: { text: 'Recommend before the next triage meeting', tone: 'mine', askKey } });
  test('the sentence is plain text; the Overview button opens the asked step and focuses it', () => {
    const onOpenStep = jest.fn();
    render(<J27StatusLine model={ask('recommend', 'proposal')} currentTab="overview" onOpenStep={onOpenStep} />);
    expect(screen.queryByRole('button', { name: 'Recommend before the next triage meeting' })).toBeNull();
    expect(screen.getByText('Recommend before the next triage meeting').tagName).toBe('P');
    fireEvent.click(screen.getByRole('button', { name: 'Open Initial Assessment →' }));
    expect(onOpenStep).toHaveBeenCalledWith('initial-assessment', 'proposal', 'recommend');
  });
  test('an integrity ask opens Integrity only for those who can use it', () => {
    const onOpenStep = jest.fn();
    const view = render(<J27StatusLine model={ask('review-integrity', 'integrity')} currentTab="overview" onOpenStep={onOpenStep} canOpenIntegrity />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Initial Assessment →' }));
    expect(onOpenStep).toHaveBeenLastCalledWith('initial-assessment', 'integrity', 'review-integrity');
    view.unmount();
    render(<J27StatusLine model={ask('review-integrity', 'integrity')} currentTab="overview" onOpenStep={onOpenStep} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open Initial Assessment →' }));
    expect(onOpenStep).toHaveBeenLastCalledWith('initial-assessment', undefined, undefined);
  });
});

describe('the request page', () => {
  test('with the switch off the page keeps the v1 strip and offers no toggle', async () => {
    await open({});
    expect(screen.queryByTestId('j27-status-line')).toBeNull();
    expect(screen.getByLabelText('Where this request stands').tagName).toBe('SECTION');
    expect(screen.queryByRole('group', { name: /Page layout/ })).toBeNull();
  });

  test('on: one status line above the tabs, the Overview button opens the current phase, the v1 strip is gone', async () => {
    await open({ requestLayout: 'on' });
    expect(screen.getByRole('navigation', { name: 'Request navigation' })).toHaveTextContent(/^← Back to Workbench$/);
    const line = screen.getByTestId('j27-status-line');
    expect(line).toHaveTextContent('Peer Review');
    expect(document.querySelector('section[aria-label="Where this request stands"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Open Peer Review →' }));
    expect(push).toHaveBeenCalledWith(expect.objectContaining({ query: expect.objectContaining({ tab: 'peer-review' }) }), undefined, expect.anything());
    // The strip's other facts sit below the tabs.
    expect(screen.getByLabelText('More about where this request stands')).toHaveTextContent('More detail appears as you open tabs.');
  });

  // PR 2: the Overview's new order, the PI in the title line, intake findings leave Initial Assessment.
  const facts = { title: 'Vent nitrogen', institution: 'Example State University', cycleLabel: 'June 2027',
    programDirector: 'C. Okafor', proposalInfo: { pi: 'A. Rivera' }, intake: { status: 'present', rationale: 'Radar on rovers.' } };
  test('first visit opens Overview, later visits resume the last tab and explicit destinations win', async () => {
    for (const [tab, label] of [[undefined, 'Overview'], ['peer-review', 'Peer Review'],
      [undefined, 'Peer Review'], ['overview', 'Overview'], [undefined, 'Overview']]) {
      routeTab = tab;
      const view = await open({ requestLayout: 'on' });
      expect(screen.getByRole('button', { name: label, current: 'page' })).toBeVisible();
      view.unmount();
      pending.clear();
    }
  });

  test('pending v2 navigation shows only the destination identity and its neighbours', async () => {
    const { saveListSnapshot } = jest.requireActual('../../shared/utils/listSnapshots');
    routeList = '00000501-1111-4000-8000-000000000000';
    const ids = ['0b0b0b0b-0000-4000-8000-00000000000b', routeId, '0c0c0c0c-0000-4000-8000-00000000000c'];
    saveListSnapshot(routeList, 7, ids.map((requestId, i) => ({ requestId, requestNumber: String(1000100 + i), phase: 'initial-assessment' })));
    render(<WorkbenchRequest staffReviewSummary requestLayout="on" />);
    expect(await screen.findByRole('heading', { name: 'Request #1000101' })).toBeVisible();
    expect(screen.getByText('2 of 3')).toBeVisible();
    expect(screen.getByRole('link', { name: '← Previous' }).getAttribute('href')).toContain(ids[0]);
    expect(screen.getByRole('link', { name: 'Next →' }).getAttribute('href')).toContain(ids[2]);
    expect(JSON.stringify(window.localStorage)).not.toContain('1000101');
    await act(async () => pending.get(RESOLVE)({ ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) }));
    expect(screen.getByText('2 of 3')).toBeVisible();
    expect(screen.getByRole('link', { name: '← Previous' }).getAttribute('href')).toContain(ids[0]);
    expect(screen.getByRole('link', { name: 'Next →' }).getAttribute('href')).not.toContain('tab=');
  });

  test('Next: v2 defers to the destination, v1 explicitly opens Overview', async () => {
    const { saveListSnapshot } = jest.requireActual('../../shared/utils/listSnapshots');
    routeList = '00000501-1111-4000-8000-000000000000';
    const NEXT = '0b0b0b0b-0000-4000-8000-00000000000b';
    expect(saveListSnapshot(routeList, 7, [{ requestId: routeId, phase: 'peer-review' }, { requestId: NEXT, phase: 'initial-assessment' }])).toBe(true);
    let view = await open({ requestLayout: 'on' });
    expect(screen.getByRole('link', { name: 'Next →' }).getAttribute('href')).toContain(`/workbench/${NEXT}?list=`);
    view.unmount(); pending.clear();
    view = await open({});
    expect(screen.getByRole('link', { name: 'Next →' }).getAttribute('href')).toContain(`/workbench/${NEXT}?tab=overview`);
  });

  test('counts live work, carries a confirmed save to the last row and keeps Next in order', async () => {
    const { saveListSnapshot, listQueue, markRecommendationSaved, LIST_SNAPSHOT_PREFIX } = jest.requireActual('../../shared/utils/listSnapshots');
    routeTab = 'initial-assessment'; routeSection = 'proposal';
    routeList = '00000501-1111-4000-8000-000000000000';
    const other = '0b0b0b0b-0000-4000-8000-00000000000b';
    saveListSnapshot(routeList, 7, [routeId, other].map(requestId => ({ requestId, phase: 'initial-assessment', awaiting: true })));
    const stage = { ...askInput, request: { ...askInput.request, phaseIStatus: null } };
    await open({ requestLayout: 'on', initialRationaleEnabled: true }, stage, facts);
    expect(screen.getByText('1 of 2')).toBeVisible();
    expect(screen.queryByRole('link', { name: '← Previous' })).toBeNull();
    expect(screen.getByText('2 awaiting recommendation in this list')).toBeVisible();
    const endpoint = '/api/workbench/initial-assessment-rationale';
    const respond = (url, data) => act(async () => pending.get(url)({ ok: true, json: async () => ({ success: true, ...data }) }));
    await respond(endpoint + '?mode=recommendation&requestId=' + routeId, { canRecommend: true, reasons: [] });
    fireEvent.click(screen.getByRole('radio', { name: 'Save for now' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save recommendation' }));
    expect(screen.getByText('2 awaiting recommendation in this list')).toBeVisible();
    await respond(endpoint, { recommendation: { recommendation: 'save' } });
    expect(screen.getByText('1 awaiting recommendation in this list')).toBeVisible();
    expect(listQueue(routeList, 7, other)).toMatchObject({ position: 2, total: 2, next: null, awaitingOthers: 0 });
    await act(async () => pending.get(RESOLVE)({ ok: false, status: 503, json: async () => ({ error: 'Unavailable' }) }));
    expect(screen.getByText('1 awaiting recommendation in this list')).toBeVisible();
    markRecommendationSaved(routeList, 7, other);
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: LIST_SNAPSHOT_PREFIX + routeList })));
    expect(screen.getByText('No outstanding recommendations in this list')).toBeVisible();
  });

  test('the last request uses live status over the snapshot and hides uncertain counts', async () => {
    const { saveListSnapshot } = jest.requireActual('../../shared/utils/listSnapshots');
    routeList = '00000501-1111-4000-8000-000000000000';
    saveListSnapshot(routeList, 7, [{ requestId: routeId, phase: 'initial-assessment', awaiting: true }]);
    const view = await open({ requestLayout: 'on' }, input, facts);
    expect(screen.getByText('1 of 1')).toBeVisible();
    expect(screen.getByText('No outstanding recommendations in this list')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Next →' })).toBeNull();
    view.unmount(); pending.clear();
    await open({ requestLayout: 'on' }, { ...askInput, request: { ...askInput.request, phaseIStatus: null },
      recommendationHistory: { status: 'unavailable' } }, facts);
    expect(screen.getByText('1 of 1')).toBeVisible();
    expect(screen.queryByText(/awaiting recommendation/)).toBeNull();
  });

  test('on: the line under the title names the PI and no budget; off it is unchanged', async () => {
    let view = await open({ requestLayout: 'on' }, input, facts);
    expect(screen.getByText(/^#1000384 · PI: A\. Rivera · Example State University · June 2027 · .*Lead PD: C\. Okafor$/)).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).toBeNull();
    expect(screen.getByTestId('overview')).toHaveAttribute('data-layout', 'v2');
    // PD Notes move from the one-line link above the content into the Overview's right column.
    expect(within(screen.getByTestId('overview')).getByRole('heading', { name: 'PD Notes' })).toBeInTheDocument();
    // One editor on the page: the hidden decision panel does not mount a second copy.
    expect(document.querySelectorAll('#pd-notes-heading')).toHaveLength(1);
    view.unmount(); pending.clear();
    view = await open({}, input, facts);
    expect(screen.queryByText(/PI: /)).toBeNull();
    expect(screen.getByTestId('overview')).toHaveAttribute('data-layout', 'v1');
    expect(within(screen.getByTestId('overview')).queryByRole('heading', { name: 'PD Notes' })).toBeNull();
  });

  test('on: Initial Assessment no longer shows the intake findings (they are on Overview); off it still does', async () => {
    routeTab = 'initial-assessment'; routeSection = 'proposal';
    let view = await open({ requestLayout: 'on' }, input, facts);
    expect(screen.queryByRole('heading', { name: 'Intake findings' })).toBeNull();
    // PD Notes stay in the decision panel here, once.
    expect(document.querySelectorAll('#pd-notes-heading')).toHaveLength(1);
    view.unmount(); pending.clear();
    view = await open({}, input, facts);
    expect(screen.getByRole('heading', { name: 'Intake findings' })).toBeInTheDocument();
  });

  test('on: after visiting Initial Assessment, Overview still has one PD Notes editor', async () => {
    routeTab = 'initial-assessment'; routeSection = 'proposal';
    const view = await open({ requestLayout: 'on', initialRationaleEnabled: true }, input, facts);
    expect(screen.getByRole('region', { name: 'What to do here' })).toBeInTheDocument();
    expect(document.querySelectorAll('#pd-notes-heading')).toHaveLength(1);
    routeTab = 'overview'; routeSection = undefined;
    view.rerender(<WorkbenchRequest staffReviewSummary requestLayout="on" initialRationaleEnabled />);
    expect(screen.getByTestId('overview')).toHaveAttribute('data-layout', 'v2');
    expect(document.querySelectorAll('#pd-notes-heading')).toHaveLength(1);
  });

  test('on: Initial Assessment reads the whole proposal on the left and has the What to do here card; off it has neither', async () => {
    routeTab = 'initial-assessment'; routeSection = 'proposal';
    const withAnswers = { ...facts, proposalInfo: { pi: 'A. Rivera', abstract: 'Applicant abstract' },
      intake: { status: 'present', scientificQuestion: 'Do vent mats fix nitrogen?' } };
    let view = await open({ requestLayout: 'on', initialRationaleEnabled: true }, input, withAnswers);
    expect(screen.getByText('Applicant abstract')).toBeVisible();
    expect(screen.getByText('Do vent mats fix nitrogen?')).toBeVisible();
    expect(screen.getByRole('region', { name: 'What to do here' })).toBeInTheDocument();
    view.unmount(); pending.clear();
    view = await open({ initialRationaleEnabled: true }, input, withAnswers);
    expect(screen.queryByRole('region', { name: 'What to do here' })).toBeNull();
    expect(screen.queryByText('Do vent mats fix nitrogen?')).toBeNull();
  });

  test('on: an Initial Assessment request reads as the list row does, chip and sentence on one line', async () => {
    await open({ requestLayout: 'on' }, askInput);
    const line = screen.getByTestId('j27-status-line');
    expect(line).toHaveTextContent('Recommended Invite');
    expect(line).toHaveTextContent('Waiting for the Chairs’ decision');
    expect(screen.getByRole('button', { name: 'Open Initial Assessment →' })).toBeInTheDocument();
  });

  test('on: everything above the tabs is the same on every tab and section', async () => {
    const frames = [];
    for (const [tab, section] of [['overview'], ['initial-assessment', 'proposal'], ['initial-assessment', 'integrity'], ['peer-review', 'reports'], ['deliberations'], ['final-assessment']]) {
      routeTab = tab; routeSection = section; pending.clear();
      const view = await open({ requestLayout: 'on' });
      frames.push([tab, section, frameAboveTabs(view.container)]);
      expect(screen.queryAllByRole('button', { name: /^Open .*→$/ })).toHaveLength(tab === 'overview' ? 1 : 0);
      view.unmount();
    }
    expect(frames[0][2]).toContain('data-testid="j27-status-line"');
    // The button's slot is in the frame on every tab, so the text wraps the same way everywhere.
    expect(frames[0][2]).toContain('Open Peer Review →');
    expect(frames[0][2]).toContain('Peer Review');
    for (const [, , frame] of frames) expect(frame).toBe(frames[0][2]);
  });

  test('testers: a superuser starts on the current layout, switches to the new one, and the choice is kept', async () => {
    superuser = true;
    const view = await open({ requestLayout: 'testers' });
    const toggle = screen.getByRole('group', { name: 'Page layout (testers only)' });
    expect(screen.getByRole('button', { name: 'Current' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByTestId('j27-status-line')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'New' }));
    expect(screen.getByTestId('j27-status-line')).toBeInTheDocument();
    expect(window.localStorage.getItem(REQUEST_LAYOUT_KEY)).toBe('v2');
    expect(toggle).toBeInTheDocument();
    view.unmount();
    pending.clear();
    await open({ requestLayout: 'testers' });
    expect(screen.getByTestId('j27-status-line')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Current' }));
    expect(screen.queryByTestId('j27-status-line')).toBeNull();
    expect(window.localStorage.getItem(REQUEST_LAYOUT_KEY)).toBe('v1');
  });

  test('testers: other staff see the current layout and no toggle, even with v2 stored', async () => {
    window.localStorage.setItem(REQUEST_LAYOUT_KEY, 'v2');
    await open({ requestLayout: 'testers' });
    expect(screen.queryByTestId('j27-status-line')).toBeNull();
    expect(screen.getByLabelText('Where this request stands').tagName).toBe('SECTION');
    expect(screen.queryByRole('group', { name: /Page layout/ })).toBeNull();
  });

  test('testers: while access loads neither the strip nor the status line shows', async () => {
    superuser = true; accessLoading = true;
    window.localStorage.setItem(REQUEST_LAYOUT_KEY, 'v2');
    await open({ requestLayout: 'testers' });
    expect(screen.queryByTestId('j27-status-line')).toBeNull();
    expect(screen.queryByLabelText('Where this request stands')).toBeNull();
  });
});
