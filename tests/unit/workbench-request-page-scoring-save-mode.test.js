/**
 * @jest-environment jsdom
 *
 * Slice 2b item 5 (Q9): the request page has no Scored / Not Scored card in any
 * layout; the triage meeting close writes that status. ScoringCard remains only
 * as the Recommendation to Chairs editor, which these renders do not enable.
 */
import { act, render, screen } from '@testing-library/react';

let routeQuery = {};
const pending = new Map();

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
jest.mock('../../shared/components/workbench/ScoringCard', () => function ScoringStub() {
  return <div data-testid="scoring" />;
});
jest.mock('../../shared/components/reviewers/ReviewersTab', () => function TabStub() { return <div />; });
for (const name of ['OverviewTab', 'ReviewsTab', 'ProposalTab', 'StatusTab', 'AwardeeTab', 'InitialAssessmentTab', 'StaffDeliberationsTab', 'ReviewPanelTab', 'FinalWriteupTab', 'InitialAssessmentRationale']) {
  jest.mock(`../../shared/components/workbench/${name}`, () => ({ __esModule: true, default: function TabStub() { return <div />; }, FieldPrimer: function PrimerStub() { return <div />; } }));
}

jest.mock('../../shared/components/workbench/AssessmentForm', () => function AssessmentFormStub() { return <div data-testid="assessment-form" />; });
jest.mock('../../shared/components/workbench/ConsultantFeedbackSection', () => function FeedbackStub() { return <div data-testid="advisor-feedback" />; });
import { WorkbenchRequest } from '../../pages/workbench/[requestId]';

// phaseLayout is the server's per-request admission (phase-admission.js via resolve-request).
const context = (phaseLayout) => ({ ok: true, json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', requestNumber: '1000384', cycleCode: 'J27', requestVersion: 'W/"1"', phaseLayout }) });
let resolved = context(true);

beforeEach(() => {
  resolved = context(true);
  pending.clear();
  global.fetch = jest.fn((url) => new Promise((resolve) => pending.set(String(url), resolve)));
});

test.each([
  ['the legacy layout', { tab: 'proposal' }, { staffReviewSummary: false }, true],
  ['the J27 phase layout without the rationale editor', { tab: 'initial-assessment', section: 'proposal' }, { staffReviewSummary: true }, true],
  ['a 2027 request the server does not admit', { tab: 'proposal' }, { staffReviewSummary: true }, false],
])('%s shows no Scored / Not Scored card', async (_name, query, props, phaseLayout) => {
  routeQuery = { requestId: '0a0a0a0a-0000-4000-8000-00000000000a', ...query };
  resolved = context(phaseLayout);
  render(<WorkbenchRequest {...props} />);
  await act(async () => { pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')(resolved); });
  expect(screen.queryByTestId('scoring')).toBeNull();
});

test('the Initial Assessment section shows consultant and Board feedback beside the assessment', async () => {
  routeQuery = { requestId: '0a0a0a0a-0000-4000-8000-00000000000a', tab: 'initial-assessment', section: 'proposal' };
  render(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  await act(async () => { pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')(resolved); });
  expect(await screen.findByTestId('assessment-form')).toBeInTheDocument();
  expect(screen.getByTestId('advisor-feedback')).toBeInTheDocument();
});
