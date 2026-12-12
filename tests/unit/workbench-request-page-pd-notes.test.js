/**
 * @jest-environment jsdom
 *
 * PD Notes on the request page (docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md,
 * owner 2026-12-09): loaded on Overview and every Initial Assessment section,
 * not on the later phases; mounted once per request and hidden, not
 * unmounted, on other tabs so a draft survives; read-only on a Preview that
 * reads Production; absent from the legacy layout.
 */
import { act, render, screen } from '@testing-library/react';

let routeQuery = {};
const pending = new Map();
let mounts = 0;

jest.mock('next/router', () => ({ useRouter: () => ({ query: routeQuery, push: jest.fn(), asPath: '' }) }));
jest.mock('next-auth/react', () => ({ useSession: () => ({ data: { user: { profileName: 'Test User', dynamicsSystemuserId: 'user-1' } } }) }));
jest.mock('next/link', () => function LinkStub({ children }) { return <a href="#">{children}</a>; });
jest.mock('../../shared/components/Layout', () => ({ __esModule: true, default: ({ children }) => <div>{children}</div>, Card: ({ children }) => <div>{children}</div>, Button: ({ children }) => <button type="button">{children}</button> }));
jest.mock('../../shared/components/RequireAppAccess', () => function RequireAppAccessStub({ children }) { return children; });
jest.mock('../../shared/context/AppAccessContext', () => ({ useAppAccess: () => ({ isSuperuser: false, hasAccess: () => true }) }));
jest.mock('../../shared/context/ProfileContext', () => ({ useProfile: () => ({ preferences: {} }) }));
jest.mock('../../shared/config/reviewerFinderPreferences', () => ({ readEmailSignaturePreference: () => ({}) }));
jest.mock('../../shared/components/reviewers/reviewer-modes', () => ({ computeCanManage: () => true }));
jest.mock('../../lib/dataverse/core/interlock', () => ({ classifyTarget: () => 'sandbox' }));
jest.mock('../../shared/components/workbench/ScoringCard', () => function ScoringStub() { return <div />; });
jest.mock('../../shared/components/reviewers/ReviewersTab', () => function TabStub() { return <div />; });
for (const name of ['OverviewTab', 'ReviewsTab', 'ProposalTab', 'StatusTab', 'AwardeeTab', 'InitialAssessmentTab', 'StaffDeliberationsTab', 'ReviewPanelTab', 'FinalWriteupTab', 'InitialAssessmentRationale', 'IntegrityTab']) {
  jest.mock(`../../shared/components/workbench/${name}`, () => ({ __esModule: true, default: function TabStub() { return <div />; }, FieldPrimer: function PrimerStub() { return <div />; }, ProposalReadLine: function ReadLineStub() { return <div />; } }));
}
jest.mock('../../shared/components/workbench/AssessmentForm', () => function AssessmentFormStub() { return <div />; });
jest.mock('../../shared/components/workbench/ConsultantFeedbackSection', () => function FeedbackStub() { return <div />; });
jest.mock('../../shared/components/workbench/StaffVisitAssessment', () => function VisitStub() { return <div />; });
jest.mock('../../shared/components/workbench/MeetingRoster', () => function RosterStub() { return <div />; });
jest.mock('../../shared/components/workbench/PdNotesEditor', () => {
  const { useEffect } = require('react');
  return function PdNotesStub({ requestId, readOnly }) {
    useEffect(() => { mounts += 1; }, []);
    return <div data-testid="pd-notes" data-request={requestId} data-readonly={String(readOnly)} />;
  };
});
import { WorkbenchRequest } from '../../pages/workbench/[requestId]';

const requestId = '0a0a0a0a-0000-4000-8000-00000000000a';
const context = (phaseLayout) => ({ ok: true, json: async () => ({ success: true, requestId, requestNumber: '1000384', cycleCode: 'J27', requestVersion: 'W/"1"', phaseLayout }) });

beforeEach(() => {
  pending.clear();
  mounts = 0;
  global.fetch = jest.fn((url) => new Promise((resolve) => pending.set(String(url), resolve)));
});

async function show(query, props = { staffReviewSummary: true }, phaseLayout = true) {
  routeQuery = { requestId, ...query };
  const view = render(<WorkbenchRequest {...props} />);
  await act(async () => { pending.get(`/api/workbench/resolve-request?requestId=${requestId}`)(context(phaseLayout)); });
  return view;
}

const visible = () => {
  const notes = screen.queryByTestId('pd-notes');
  return Boolean(notes && !notes.closest('[hidden]'));
};

test.each([
  ['Overview', { tab: 'overview' }],
  ['Initial Assessment, Assessment section', { tab: 'initial-assessment', section: 'proposal' }],
  ['Initial Assessment, Integrity section', { tab: 'initial-assessment', section: 'integrity' }],
  ['Initial Assessment, legacy writeup section', { tab: 'initial-assessment', section: 'assessment' }],
])('loaded on %s', async (_label, query) => {
  await show(query);
  expect(visible()).toBe(query.section === 'proposal');
  expect(pending.has('/api/workbench/pd-notes?requestId=' + requestId)).toBe(true);
  expect(screen.getByTestId('pd-notes')).toHaveAttribute('data-request', requestId);
});

test.each([
  ['Peer Review', { tab: 'peer-review' }],
  ['Deliberations', { tab: 'deliberations' }],
  ['Final Assessment', { tab: 'final-assessment' }],
])('not mounted on a first visit to %s', async (_label, query) => {
  await show(query);
  expect(screen.queryByTestId('pd-notes')).toBeNull();
});

test('mounted once, then hidden (not unmounted) on a later phase, and shown again on return', async () => {
  const view = await show({ tab: 'initial-assessment', section: 'proposal' });
  expect(mounts).toBe(1);
  routeQuery = { requestId, tab: 'peer-review' };
  view.rerender(<WorkbenchRequest staffReviewSummary />);
  expect(screen.getByTestId('pd-notes')).toBeInTheDocument();
  expect(visible()).toBe(false);
  routeQuery = { requestId, tab: 'initial-assessment' };
  view.rerender(<WorkbenchRequest staffReviewSummary />);
  expect(visible()).toBe(true);
  expect(mounts).toBe(1);
});

test('read-only on a Preview that reads Production', async () => {
  await show({ tab: 'overview' }, { staffReviewSummary: true, previewReadOnly: true });
  expect(screen.getByTestId('pd-notes')).toHaveAttribute('data-readonly', 'true');
});

test('absent from the legacy layout', async () => {
  await show({ tab: 'overview' }, { staffReviewSummary: false });
  expect(screen.queryByTestId('pd-notes')).toBeNull();
});

test('absent when the server does not admit the request to the phase layout', async () => {
  await show({ tab: 'overview' }, { staffReviewSummary: true }, false);
  expect(screen.queryByTestId('pd-notes')).toBeNull();
});
