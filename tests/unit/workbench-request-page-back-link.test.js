/**
 * @jest-environment jsdom
 *
 * Keep my place (impeccable critique 2026-12-10): the request page returns to the
 * list it was opened from, keeps that address across tab switches, and names the
 * browser tab by request number.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';

let routeId = '0a0a0a0a-0000-4000-8000-00000000000a';
let routeTab = 'overview';
let routeSection;
const pending = new Map();
let overviewFacts = null;

// The phase rollout setting (phase-admission.js): absent, which outside Production means on.
jest.mock('../../lib/services/settings-service', () => ({ getSettingStrict: jest.fn(async () => ({ found: false, value: null, revision: null })) }));
const push = jest.fn(async () => true);
let routeBack;
let routeList;
jest.mock('next/router', () => ({ useRouter: () => ({ query: { requestId: routeId, tab: routeTab, n: '1000384', ...(routeBack !== undefined ? { back: routeBack } : {}), ...(routeList !== undefined ? { list: routeList } : {}), ...(routeSection ? { section: routeSection } : {}) }, push }) }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { profileName: 'Test User', dynamicsSystemuserId: 'user-1', profileId: 7 } } }) }));
jest.mock('next/link', () => function LinkStub({ children, href }) { return <a href={href}>{children}</a>; });
jest.mock('../../shared/components/Layout', () => ({ __esModule: true, default: ({ children, title }) => <div data-title={title}>{children}</div>, Card: ({ children }) => <div>{children}</div>, Button: ({ children }) => <button type="button">{children}</button> }));
jest.mock('../../shared/components/RequireAppAccess', () => function RequireAppAccessStub({ children }) { return children; });
jest.mock('../../shared/context/AppAccessContext', () => ({ useAppAccess: () => ({ isSuperuser: false, hasAccess: () => true }) }));
jest.mock('../../shared/context/ProfileContext', () => ({ useProfile: () => ({ preferences: {} }) }));
jest.mock('../../shared/config/reviewerFinderPreferences', () => ({ readEmailSignaturePreference: () => ({}) }));
jest.mock('../../shared/components/reviewers/reviewer-modes', () => ({ computeCanManage: () => false }));
jest.mock('../../lib/dataverse/core/interlock', () => ({ classifyTarget: () => 'sandbox' }));
jest.mock('../../shared/components/workbench/OverviewTab', () => function OverviewStub({ requestId, onJ27Facts }) {
  overviewFacts = onJ27Facts ? (patch) => onJ27Facts(requestId, patch) : null;
  return <div data-testid="overview" />;
});
for (const name of ['ReviewersTab']) jest.mock(`../../shared/components/reviewers/${name}`, () => function TabStub() { return <div />; });
for (const name of ['ReviewsTab', 'ProposalTab', 'StatusTab', 'AwardeeTab', 'InitialAssessmentTab', 'StaffDeliberationsTab', 'ReviewPanelTab', 'FinalWriteupTab']) {
  jest.mock(`../../shared/components/workbench/${name}`, () => ({ __esModule: true, default: function TabStub() { return <div />; }, FieldPrimer: function PrimerStub() { return <div />; } }));
}

import { WorkbenchRequest } from '../../pages/workbench/[requestId]';
import { CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';
import { PHASE_I_CHAIRS } from '../../lib/services/workbench/j27-read-model';

const RESEARCH = '94cab30b-958f-ee11-8179-000d3a341e8f';
const NL = { status: 'not-loaded' };
const input = {
  request: { status: 'present', requestStatus: 'Phase I Pending', statusClass: 'IN_FLIGHT', phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.yes, phaseIStatusLabel: null, phaseIIStatus: null, readyForReview: true, cycleCode: 'J27', grantProgramId: RESEARCH, triageStatus: null, isTestRequest: false },
  rationale: { status: 'present' }, reviewSummary: { status: 'absent' }, visitAssessment: { status: 'absent' }, rosterMemo: { status: 'absent' },
  reviewers: { status: 'present', counts: NL }, integrity: { status: 'present', latest: null },
  calendar: { status: 'present', offrampMeetingDate: '2027-03-15', reviewsDueDate: '2027-03-01', today: '2026-11-09' },
  capabilities: { status: 'present', readOnly: false }, features: { status: 'present', chairsRecommendationEnabled: true },
  presentation: NL, roster: NL, boardDraft: NL, transition: NL,
  // Ask model PR 1 keys, as the resolve route sends them.
  lead: { status: 'present', assigned: true },
  recommendationHistory: { status: 'present', lead: null, previousLead: null },
  band: { status: 'absent' }, dropReason: { status: 'present', value: null },
  integrityJob: { status: 'present', jobState: null, latestDecision: null },
  admission: { status: 'present', value: 'admitted' }, integrityRehearsal: { status: 'present', value: false },
};
// An invited request with invitations open: no line until reviewer counts load, then "Send reviewer invitations".
// The recommended request above reads "Awaiting the Chairs' outcome" either way, so it cannot show a facts change.
const invitedInput = { ...input, request: { ...input.request, requestStatus: 'Phase II Pending', phaseIStatus: PHASE_I_CHAIRS.invited } };
const resolved = (id, j27 = true, stageInput = invitedInput) => ({ ok: true, json: async () => ({ success: true, requestId: id, requestNumber: '1000384', cycleCode: 'J27', phaseLayout: true, ...(j27 ? { j27: { phase: 'initial-assessment', input: stageInput } } : {}) }) });

beforeEach(() => {
  routeId = '0a0a0a0a-0000-4000-8000-00000000000a'; routeTab = 'overview'; routeSection = undefined; routeBack = undefined; routeList = undefined;
  window.localStorage.clear();
  pending.clear(); overviewFacts = null; push.mockClear();
  global.fetch = jest.fn((url) => new Promise((resolve) => pending.set(String(url), resolve)));
});

const open = async () => {
  const view = render(<WorkbenchRequest />);
  await act(async () => { pending.get(`/api/workbench/resolve-request?requestId=${routeId}`)(resolved(routeId)); });
  await screen.findByLabelText('Where this request stands');
  return view;
};

test('Back returns to the list the request was opened from, with its cycle, tab and filter', async () => {
  routeBack = 'view=initial-assessment&programId=p1&cycleCode=J27&standing=needs-step';
  await open();
  expect(screen.getByRole('link', { name: '← Back to Workbench' }))
    .toHaveAttribute('href', '/workbench?view=initial-assessment&programId=p1&cycleCode=J27&standing=needs-step');
});

test('without a list to return to, Back goes to the Workbench', async () => {
  await open();
  expect(screen.getByRole('link', { name: '← Back to Workbench' })).toHaveAttribute('href', '/workbench');
});

test('a foreign return address cannot leave the Workbench', async () => {
  routeBack = 'https://evil.test/?cycleCode=J27';
  await open();
  expect(screen.getByRole('link', { name: '← Back to Workbench' })).toHaveAttribute('href', '/workbench');
});

test('switching tabs keeps the return address and the request number', async () => {
  routeBack = 'view=initial-assessment&cycleCode=J27';
  await open();
  fireEvent.click(screen.getAllByRole('button', { name: /Initial Assessment/ })[0]);
  await act(async () => {});
  expect(push).toHaveBeenCalled();
  expect(push.mock.calls.at(-1)[0].query).toMatchObject({ back: 'view=initial-assessment&cycleCode=J27', n: '1000384' });
});

test('the browser tab is named by the request number', async () => {
  const { container } = await open();
  expect(container.querySelector('[data-title]')).toHaveAttribute('data-title', '#1000384 · Request Workbench');
});

// Next → (critique plan Stage 2): the row below this one in the order the list showed.
describe('Next', () => {
  const LIST = '0b0b0b0b-0000-4000-8000-00000000000b';
  const NEXT = '0c0c0c0c-0000-4000-8000-00000000000c';
  const save = (rows, profile = '7') => window.localStorage.setItem(`wmkf.listSnapshot.${LIST}`, JSON.stringify({ v: 1, p: profile, t: Date.now(), r: rows }));

  test('opens the next row on the tab a list click would, keeping Back and the list', async () => {
    routeList = LIST; routeBack = 'view=initial-assessment&cycleCode=J27';
    save([[routeId, 'initial-assessment'], [NEXT, 'peer-review']]);
    window.localStorage.setItem('wmkf.openedRequests', JSON.stringify([NEXT]));
    await open();
    const href = new URL(screen.getByRole('link', { name: 'Next →' }).getAttribute('href'), 'https://x.test');
    expect(href.pathname).toBe(`/workbench/${NEXT}`);
    expect(Object.fromEntries(href.searchParams)).toEqual({ tab: 'peer-review', back: 'view=initial-assessment&cycleCode=J27', list: LIST });
  });

  test('an unseen next request opens on its Overview', async () => {
    routeList = LIST;
    save([[routeId, 'initial-assessment'], [NEXT, 'peer-review']]);
    await open();
    const href = new URL(screen.getByRole('link', { name: 'Next →' }).getAttribute('href'), 'https://x.test');
    expect(href.searchParams.get('tab')).toBe('overview');
  });

  test('no Next when last, for another person, or without a list', async () => {
    routeList = LIST;
    save([[NEXT, 'peer-review'], [routeId, 'initial-assessment']]);
    const { unmount } = await open();
    expect(screen.queryByRole('link', { name: 'Next →' })).toBeNull();
    unmount();
    save([[routeId, 'initial-assessment'], [NEXT, 'peer-review']], '8');
    const second = await open();
    expect(screen.queryByRole('link', { name: 'Next →' })).toBeNull();
    second.unmount();
    routeList = undefined;
    save([[routeId, 'initial-assessment'], [NEXT, 'peer-review']]);
    await open();
    expect(screen.queryByRole('link', { name: 'Next →' })).toBeNull();
  });

  test('switching tabs keeps the list', async () => {
    routeList = LIST;
    await open();
    fireEvent.click(screen.getAllByRole('button', { name: /Initial Assessment/ })[0]);
    await act(async () => {});
    expect(push.mock.calls.at(-1)[0].query).toMatchObject({ list: LIST });
  });
});
