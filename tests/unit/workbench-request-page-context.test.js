/**
 * @jest-environment jsdom
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

let routeId = '0a0a0a0a-0000-4000-8000-00000000000a';
let mockNavigation;
let tabName = 'overview';
const pending = new Map();

// The phase rollout setting (phase-admission.js): absent, which outside Production means on.
jest.mock('../../lib/services/settings-service', () => ({ getSettingStrict: jest.fn(async () => ({ found: false, value: null, revision: null })) }));
jest.mock('next/router', () => ({
  useRouter: () => ({ ...mockNavigation, query: { requestId: routeId, tab: tabName }, push: jest.fn() }),
}));
jest.mock('next-auth/react', () => ({ useSession: () => ({ status: 'authenticated', data: { user: { userType: 'staff', profileId: 7, profileName: 'Test User', dynamicsSystemuserId: 'user-1' } } }) }));
jest.mock('next/link', () => function LinkStub({ children }) { return <a href="#">{children}</a>; });
// The real staff text editor is covered by staff-text-editor.test.js; a text box
// stands in so this page test can drive the rationale draft across tabs.
jest.mock('../../shared/components/workbench/StaffTextEditor', () => ({
  __esModule: true,
  default: ({ value, onChange, disabled, readOnly, ariaLabel, ariaLabelledBy }) => (
    <textarea aria-labelledby={ariaLabelledBy} aria-label={ariaLabel} value={value} disabled={disabled} readOnly={readOnly}
      onChange={(event) => onChange(event.target.value, { problem: null })} />
  ),
}));
jest.mock('../../shared/components/Layout', () => ({ __esModule: true, default: ({ children }) => <div>{children}</div>, Card: ({ children }) => <div>{children}</div>, Button: ({ children, type, disabled, onClick, ...props }) => <button aria-label={props['aria-label']} type={type} disabled={disabled} onClick={onClick}>{children}</button> }));
jest.mock('../../shared/components/RequireAppAccess', () => function RequireAppAccessStub({ children }) { return children; });
jest.mock('../../shared/context/AppAccessContext', () => ({ useAppAccess: () => ({ isSuperuser: false, hasAccess: () => true }) }));
jest.mock('../../shared/context/ProfileContext', () => ({ useProfile: () => ({ preferences: {} }) }));
jest.mock('../../shared/config/reviewerFinderPreferences', () => ({ readEmailSignaturePreference: () => ({}) }));
jest.mock('../../shared/components/reviewers/reviewer-modes', () => ({
  computeCanManage: ({ isSuperuser, pdId, myUserId }) => Boolean(isSuperuser || (pdId && myUserId && pdId === myUserId)),
}));
jest.mock('../../lib/dataverse/core/interlock', () => ({ classifyTarget: () => 'sandbox' }));

jest.mock('../../shared/components/workbench/OverviewTab', () => function OverviewStub({ context }) {
  return <div data-testid="overview" data-context={context?.requestId || ''} data-title={context?.title || ''} />;
});
jest.mock('../../shared/components/reviewers/ReviewersTab', () => function ReviewersStub({ context, canManage }) {
  return <div data-testid="reviewers" data-context={context?.requestId || ''} data-can-manage={String(canManage)} />;
});
jest.mock('../../shared/components/workbench/ReviewsTab', () => function TabStub() { return <div />; });
jest.mock('../../shared/components/workbench/ProposalTab', () => ({
  __esModule: true,
  default: function ProposalStub(props) {
    return <div data-testid="proposal" data-context={props.context?.requestId || ''} />;
  },
  FieldPrimer: function PrimerStub({ requestId }) { return <div data-testid="field-primer" data-request={requestId} />; },
  ProposalReadLine: function ReadLineStub({ requestId }) { return <div data-testid="proposal-read-line" data-request={requestId} />; },
}));
jest.mock('../../shared/components/workbench/StatusTab', () => function StatusStub({ context }) { return <div data-testid="status" data-context={context?.requestId || ''} />; });
jest.mock('../../shared/components/workbench/AwardeeTab', () => function AwardeeStub({ context }) { return <div data-testid="awardee" data-context={context?.requestId || ''} />; });
jest.mock('../../shared/components/workbench/InitialAssessmentTab', () => function TabStub() { return <div data-testid="legacy-initial-assessment" />; });
jest.mock('../../shared/components/workbench/StaffDeliberationsTab', () => function TabStub() { return <div />; });
jest.mock('../../shared/components/workbench/ReviewPanelTab', () => function TabStub() { return <div />; });
jest.mock('../../shared/components/workbench/FinalWriteupTab', () => function TabStub() { return <div />; });

import { WorkbenchRequest, resolveRequestTab } from '../../pages/workbench/[requestId]';

beforeEach(() => {
  routeId = '0a0a0a0a-0000-4000-8000-00000000000a';
  tabName = 'overview';
  mockNavigation = {};
  pending.clear();
  global.fetch = jest.fn((url) => new Promise((resolve) => pending.set(String(url), resolve)));
  window.localStorage.clear();
});

// First visit opens Overview (plan J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md 2.2).
const opened = () => JSON.parse(window.localStorage.getItem('wmkf.openedRequests') || '[]');

test('hides the prior request context synchronously when the route changes', async () => {
  const view = render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true,
      json: async () => ({ success: true, requestId: '0A0A0A0A-0000-4000-8000-00000000000A', title: 'Request A' }),
    });
  });
  await waitFor(() => expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '0A0A0A0A-0000-4000-8000-00000000000A'));

  routeId = '0b0b0b0b-0000-4000-8000-00000000000b';
  view.rerender(<WorkbenchRequest />);
  expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '');
  expect(screen.getByTestId('overview')).toHaveAttribute('data-title', '');
});

test('a request number in the link shows one plain message and loads nothing', async () => {
  routeId = '1003544';
  const view = render(<WorkbenchRequest />);
  expect(screen.getByText('This link doesn’t open a request.')).toBeInTheDocument();
  expect(screen.getByText('Go to the Workbench')).toBeInTheDocument();
  expect(screen.queryByTestId('overview')).not.toBeInTheDocument();
  expect(screen.queryByRole('navigation', { name: 'Request sections' })).not.toBeInTheDocument();
  expect(screen.queryByText(/GUID/)).not.toBeInTheDocument();
  expect(global.fetch).not.toHaveBeenCalled();

  // Following a real app link afterwards loads the request as usual.
  routeId = '0a0a0a0a-0000-4000-8000-00000000000a';
  view.rerender(<WorkbenchRequest />);
  expect(screen.queryByText('This link doesn’t open a request.')).not.toBeInTheDocument();
  expect(pending.has('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')).toBe(true);
});

test('a record id with surrounding spaces shows the same message and loads nothing', () => {
  for (const padded of [' 0a0a0a0a-0000-4000-8000-00000000000a', '0a0a0a0a-0000-4000-8000-00000000000a ']) {
    routeId = padded;
    const view = render(<WorkbenchRequest />);
    expect(screen.getByText('This link doesn’t open a request.')).toBeInTheDocument();
    expect(screen.queryByTestId('overview')).not.toBeInTheDocument();
    view.unmount();
  }
  expect(global.fetch).not.toHaveBeenCalled();
});

test('does not publish a stale request response after navigation', async () => {
  const view = render(<WorkbenchRequest />);
  const resolveA = pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a');
  routeId = '0b0b0b0b-0000-4000-8000-00000000000b';
  view.rerender(<WorkbenchRequest />);
  const resolveB = pending.get('/api/workbench/resolve-request?requestId=0b0b0b0b-0000-4000-8000-00000000000b');
  await act(async () => {
    resolveB({
      ok: true,
      json: async () => ({ success: true, requestId: '0b0b0b0b-0000-4000-8000-00000000000b', title: 'Fresh B' }),
    });
    resolveA({ ok: true, json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', title: 'Stale A' }) });
  });
  expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '0b0b0b0b-0000-4000-8000-00000000000b');
  // Only the request whose context showed is remembered; the stale A response is not.
  expect(opened()).toEqual(['0b0b0b0b-0000-4000-8000-00000000000b']);
});

test('does not resurrect A after A→B→A when the latest A load is denied', async () => {
  const view = render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({ ok: true, json: async () => ({ success: true, requestId: '0A0A0A0A-0000-4000-8000-00000000000A', title: 'A' }) });
  });
  await waitFor(() => expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '0A0A0A0A-0000-4000-8000-00000000000A'));

  routeId = '0b0b0b0b-0000-4000-8000-00000000000b';
  view.rerender(<WorkbenchRequest />);
  routeId = '0a0a0a0a-0000-4000-8000-00000000000a';
  view.rerender(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({ ok: false, json: async () => ({ error: 'Denied' }) });
  });
  expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '');
  // A was remembered by its first successful load, lower-cased, once; the denial adds nothing.
  expect(opened()).toEqual(['0a0a0a0a-0000-4000-8000-00000000000a']);
});

test('a typed request number remembers nothing', () => {
  routeId = '1003544';
  render(<WorkbenchRequest />);
  expect(window.localStorage.getItem('wmkf.openedRequests')).toBeNull();
});

test('suppresses a mismatched successful response', async () => {
  const view = render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({ ok: true, json: async () => ({ success: true, requestId: '0c0c0c0c-0000-4000-8000-00000000000c', title: 'Wrong' }) });
  });
  expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '');
});

test('clears every context consumer and canManage on B after a valid A snapshot', async () => {
  const view = render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true,
      json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', title: 'A', programDirectorId: 'user-1' }),
    });
  });
  await waitFor(() => expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '0a0a0a0a-0000-4000-8000-00000000000a'));
  tabName = 'reviewers';
  view.rerender(<WorkbenchRequest />);
  expect(screen.getByTestId('reviewers')).toHaveAttribute('data-context', '0a0a0a0a-0000-4000-8000-00000000000a');
  expect(screen.getByTestId('reviewers')).toHaveAttribute('data-can-manage', 'true');

  for (const tab of ['overview', 'proposal', 'reviewers', 'awardee']) {
    routeId = '0b0b0b0b-0000-4000-8000-00000000000b';
    tabName = tab;
    view.rerender(<WorkbenchRequest />);
    const probe = screen.getByTestId(tab);
    expect(probe).toHaveAttribute('data-context', '');
    if (tab === 'reviewers') expect(probe).toHaveAttribute('data-can-manage', 'false');
  }
});

test('suppresses a prior request error after navigation', async () => {
  const view = render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: false,
      json: async () => ({ error: 'Request A failed' }),
    });
  });
  await waitFor(() => expect(screen.getByText(/Request A failed/)).toBeInTheDocument());

  routeId = '0b0b0b0b-0000-4000-8000-00000000000b';
  view.rerender(<WorkbenchRequest />);
  expect(screen.queryByText(/Request A failed/)).not.toBeInTheDocument();
});


test.each([false, undefined])('rejects a matching context without success=true (%s)', async (success) => {
  tabName = 'reviewers';
  render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true,
      json: async () => ({ success, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', title: 'Invalid A', programDirectorId: 'user-1' }),
    });
  });
  expect(screen.getByTestId('reviewers')).toHaveAttribute('data-context', '');
  expect(screen.getByTestId('reviewers')).toHaveAttribute('data-can-manage', 'false');
  expect(screen.getByText(/Couldn’t load request details/)).toBeInTheDocument();
});

// ── T5 (client-request-layer Stage 5a, plan §5) matrix for the :127
// resolve-request GET, ahead of migrating it onto requestEnvelope
// (differing derivation: the fallback message is templated with the status
// code, so it cannot go through requestJson's static fallbackMessage). ────

test('T5(b) non-2xx with no body error falls back to the status-templated message, as today', async () => {
  render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: false, status: 503, json: async () => ({}),
    });
  });
  await waitFor(() => expect(screen.getByText(/Failed to load request \(503\)/)).toBeInTheDocument());
});

test('T5(c) network rejection surfaces its own message, as today', async () => {
  render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')(Promise.reject(new Error('network down')));
  });
  await waitFor(() => expect(screen.getByText(/network down/)).toBeInTheDocument());
});

test('T5(d) malformed 2xx body (tolerant) is treated as a mismatched context, as today', async () => {
  render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); },
    });
  });
  await waitFor(() => expect(screen.getByText(/Request context did not match the requested request/)).toBeInTheDocument());
});

test('T5(e) unparseable non-2xx body (e.g. a 502 HTML page) falls back to the status-templated message, as today', async () => {
  render(<WorkbenchRequest />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: false, status: 502, json: async () => { throw new SyntaxError('<html>Bad gateway</html>'); },
    });
  });
  await waitFor(() => expect(screen.getByText(/Failed to load request \(502\)/)).toBeInTheDocument());
});

test('Final Writeup reads the saved visit assessment while the Deliberations draft survives tab switching', async () => {
  tabName = 'staff-deliberations';
  const view = render(<WorkbenchRequest staffReviewSummary />);
  const resolve = async (url, body) => {
    await act(async () => pending.get(url)({ ok: true, json: async () => body }));
  };
  await resolve('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a', {
    success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', cycleCode: 'J27', phaseLayout: true,
  });
  const assessmentUrl = '/api/workbench/staff-visit-assessment?requestId=0a0a0a0a-0000-4000-8000-00000000000a';
  const record = { assessment: 'Saved assessment', version: 'W/"123"' };
  await resolve(assessmentUrl, record);
  fireEvent.change(screen.getByRole('textbox', { name: 'Staff assessment of the presentation' }), {
    target: { value: 'Unsaved assessment edit' },
  });

  tabName = 'final-writeup';
  view.rerender(<WorkbenchRequest staffReviewSummary />);
  await resolve(assessmentUrl, record);
  expect(screen.getByText('Saved assessment')).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Staff assessment of the presentation' })).toBeNull();

  tabName = 'staff-deliberations';
  view.rerender(<WorkbenchRequest staffReviewSummary />);
  expect(screen.getByRole('textbox', { name: 'Staff assessment of the presentation' })).toHaveValue('Unsaved assessment edit');
});

test('J27 Initial Assessment hides the Word option and keeps the rationale draft across legacy links and Reports', async () => {
  tabName = 'initial-assessment';
  const view = render(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true, json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', cycleCode: 'J27', phaseLayout: true, phaseIStatus: 100000004,
        programDirectorId: 'user-1', intake: { status: 'present', rationale: 'Radar on rovers.' } }),
    });
  });
  await act(async () => {
    pending.get('/api/workbench/initial-assessment-rationale?mode=assessment&requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true, json: async () => ({ status: 'scored', closedAt: null, rationaleEditable: true, reasonEditable: false, notes: '', reason: null, options: [], rationale: 'Saved rationale', version: 'W/"123"' }),
    });
  });

  const editor = screen.getByRole('textbox', { name: 'Staff rationale' });
  expect(editor).toHaveValue('Saved rationale');
  expect(screen.getByRole('heading', { name: 'Scoring', exact: true }).compareDocumentPosition(editor) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Assessment', exact: true })).toHaveLength(1);
  expect(screen.queryByTestId('legacy-initial-assessment')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Word assessment' })).toBeNull();
  // Phase layout: the proposal's View / Download line leads (owner review, 2026-12-06), then
  // Claude's intake findings and the Field Primer; Scoring precedes the evidence in DOM order. The full
  // documents list stays on the Overview.
  expect(screen.queryByText('Proposal and AI intake findings')).toBeNull();
  expect(screen.queryByTestId('proposal')).toBeNull();
  expect(screen.getByTestId('proposal-read-line').compareDocumentPosition(screen.getByRole('heading', { name: 'Intake findings' }))
    & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByTestId('field-primer').compareDocumentPosition(screen.getByRole('heading', { name: 'Scoring', exact: true }))
    & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  expect(screen.getByRole('heading', { name: 'Intake findings' }).compareDocumentPosition(screen.getByTestId('field-primer'))
    & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('Radar on rovers.')).toBeVisible();
  fireEvent.change(editor, { target: { value: 'Unsaved rationale' } });

  tabName = 'initial-writeup';
  view.rerender(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  expect(screen.getByTestId('legacy-initial-assessment')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Initial Assessment', exact: true })).toHaveAttribute('aria-current', 'page');
  expect(screen.queryByRole('button', { name: 'Word assessment' })).toBeNull();
  expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();

  tabName = 'reviews';
  view.rerender(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();

  tabName = 'initial-assessment';
  view.rerender(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('Unsaved rationale');
});

// The server decides per request (phase-admission.js, via resolve-request): the cycle rule and the
// rollout setting live there. The page follows the context's answer, never the cycle code alone.
test.each([
  ['J27', true, true], ['D27', true, true],
  ['J27', false, false], ['D27', undefined, false], ['D26', false, false],
])('cycle %s with phaseLayout %s from the server uses the phase layout: %s', async (cycleCode, phaseLayout, expected) => {
  tabName = 'overview';
  render(<WorkbenchRequest staffReviewSummary />);
  await act(async () => pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
    ok: true, json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', cycleCode, phaseLayout }),
  }));
  expect(screen.queryAllByText('Peer Review').length > 0).toBe(expected);
});

test('a deployment that cannot admit any request keeps the old tabs even if a context says otherwise', async () => {
  tabName = 'overview';
  render(<WorkbenchRequest />);
  await act(async () => pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
    ok: true, json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', cycleCode: 'J27', phaseLayout: true }),
  }));
  expect(screen.queryAllByText('Peer Review')).toHaveLength(0);
});

test.each([null, 100000004, 100000005])('Initial Assessment selects the editor for scoring status %s', async (phaseIStatus) => {
  tabName = 'initial-assessment';
  render(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  await act(async () => pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
    ok: true, json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', cycleCode: 'J27', phaseLayout: true, phaseIStatus, programDirectorId: 'user-1' }),
  }));
  if (phaseIStatus === 100000004) {
    await act(async () => pending.get('/api/workbench/initial-assessment-rationale?mode=assessment&requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true, json: async () => ({ status: 'scored', closedAt: null, rationaleEditable: true, reasonEditable: false, notes: '', reason: null, options: [], rationale: 'Saved staff rationale', version: 'W/"1"' }),
    }));
    expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Reason' })).toBeNull();
  } else if (phaseIStatus === 100000005) {
    await act(async () => pending.get('/api/workbench/initial-assessment-rationale?mode=assessment&requestId=0a0a0a0a-0000-4000-8000-00000000000a')({
      ok: true, json: async () => ({ status: 'not-scored', closedAt: null, rationaleEditable: false, reasonEditable: true, rationale: '', reason: 682090000, notes: 'Existing notes', version: 'W/"1"', editable: true,
        maxLength: 2000, options: [{ value: 682090000, label: 'Limited impact', available: true }] }),
    }));
    expect(screen.getByRole('combobox', { name: 'Reason' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Scoring', exact: true }).compareDocumentPosition(screen.getByRole('combobox', { name: 'Reason' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  } else {
    expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Reason' })).toBeNull();
  }
});

test('an unseen list link (tab=overview) keeps the loading card and Retry when the first load fails', async () => {
  tabName = 'overview';
  render(<WorkbenchRequest staffReviewSummary />);
  expect(screen.getByText('Loading request details…')).toBeInTheDocument();
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({ ok: false, status: 500, json: async () => ({ error: 'Down' }) });
  });
  expect(screen.getByText('Request details are required to open this phase.')).toBeInTheDocument();
  expect(opened()).toEqual([]);
  mockNavigation = {};
  pending.clear();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await act(async () => {
    pending.get('/api/workbench/resolve-request?requestId=0a0a0a0a-0000-4000-8000-00000000000a')({ ok: true, json: async () => ({ success: true, requestId: '0a0a0a0a-0000-4000-8000-00000000000a', title: 'A' }) });
  });
  await waitFor(() => expect(screen.getByTestId('overview')).toHaveAttribute('data-context', '0a0a0a0a-0000-4000-8000-00000000000a'));
  expect(opened()).toEqual(['0a0a0a0a-0000-4000-8000-00000000000a']);
});

test.each([503, 200, 401, 403, 404, 0, 'removed'])('recommendation refresh with %s preserves drafts only on transient failure', async status => {
  tabName = 'initial-assessment';
  render(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  const reply = async (path, data, code = 200) => act(async () => {
    pending.get('/api/workbench/' + path)({ ok: code === 200, status: code, json: async () => data });
  });
  const context = 'resolve-request?requestId=' + routeId;
  const endpoint = 'initial-assessment-rationale';
  await reply(context, { success: true, requestId: routeId, cycleCode: 'J27', phaseLayout: true,
    phaseIStatus: 100000004, programDirectorId: 'user-1' });
  await reply(endpoint + '?mode=assessment&requestId=' + routeId, { status: 'scored', rationaleEditable: true,
    reasonEditable: false, notes: '', reason: null, options: [], rationale: '', version: 'W/"123"' });
  await reply(endpoint + '?mode=recommendation&requestId=' + routeId, { canRecommend: true, recommendation: null });
  fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'Mine' } });
  fireEvent.click(screen.getByLabelText('Save for now'));
  if (status === 0) {
    const pendingFetch = global.fetch.getMockImplementation();
    global.fetch.mockImplementation(url => String(url).endsWith(context)
      ? Promise.reject(new Error('Offline')) : pendingFetch(url));
  }
  fireEvent.click(screen.getByRole('button', { name: 'Save recommendation' }));
  await reply(endpoint, { success: true, recommendation: { recommendation: 'save' } });
  if (status === 'removed') {
    await reply(context, { success: true, requestId: routeId, phaseLayout: false });
    expect(screen.getByText(/your unsaved text could not be kept/)).toBeInTheDocument();
  } else if (status === 0) {
    global.fetch.mockImplementation(url => new Promise(resolve => pending.set(String(url), resolve)));
  } else {
    await reply(context, { error: 'Unavailable' }, status);
  }
  if ([401, 403, 404, 'removed'].includes(status)) {
    expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();
    return;
  }
  expect(screen.getByText(/Couldn’t refresh/)).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('Mine');
  fireEvent.click(screen.getByText('Retry'));
  await reply(context, { success: true, requestId: routeId, phaseLayout: true, phaseIStatus: 100000004, programDirectorId: 'user-1' });
  expect(screen.queryByText(/Couldn’t refresh/)).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('Mine');
});

test('request links protect visible and hidden drafts, but tab switches and GUID case keep them', async () => {
  const handlers = {};
  let pop;
  mockNavigation = {
    events: { on: (name, fn) => { handlers[name] = fn; }, off: jest.fn(), emit: jest.fn() },
    beforePopState: fn => { pop = fn; },
  };
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  tabName = 'initial-assessment';
  const page = <WorkbenchRequest staffReviewSummary initialRationaleEnabled />;
  const view = render(page);
  const reply = async (path, data) => act(async () => pending.get('/api/workbench/' + path + routeId)(
    { ok: true, status: 200, json: async () => data }));
  await reply('resolve-request?requestId=', { success: true, requestId: routeId, phaseLayout: true,
    phaseIStatus: 100000004, programDirectorId: 'user-1' });
  await reply('initial-assessment-rationale?mode=assessment&requestId=', { status: 'scored', rationaleEditable: true,
    reasonEditable: false, notes: '', reason: null, options: [], rationale: '', version: 'W/"123"' });
  await reply('pd-notes?requestId=', { notes: '', notesHash: '0'.repeat(64) });
  const editor = screen.getByRole('textbox', { name: 'Staff rationale' });
  fireEvent.change(editor, { target: { value: 'Mine' } });
  const next = '/workbench/0b0b0b0b-0000-4000-8000-00000000000b';
  expect(() => handlers.routeChangeStart(next)).toThrow();
  expect(confirm).toHaveBeenLastCalledWith('Discard your unsaved assessment?');
  const notes = screen.getByRole('textbox', { name: 'PD Notes' });
  fireEvent.change(notes, { target: { value: 'My notes' } });
  const same = '/workbench/' + routeId.toUpperCase();
  handlers.routeChangeStart(same + '?tab=initial-assessment');
  handlers.routeChangeStart(same + '?tab=overview');
  routeId = routeId.toUpperCase();
  tabName = 'overview';
  view.rerender(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  expect(editor).not.toBeVisible();
  expect(notes).not.toBeVisible();
  expect(screen.getByRole('button', { name: /PD Notes My notes Unsaved changes/ })).toBeVisible();
  expect(notes).toHaveValue('My notes');
  expect(editor).toHaveValue('Mine');
  expect(global.fetch.mock.calls.filter(([url]) => url.includes('resolve-request'))).toHaveLength(1);
  handlers.routeChangeStart(same + '?tab=reviews');
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(() => handlers.routeChangeStart('/workbench')).toThrow();
  expect(() => handlers.routeChangeStart(next)).toThrow();
  expect(pop({ as: next })).toBe(false);
  expect(confirm).toHaveBeenCalledTimes(4);
  expect(confirm).toHaveBeenLastCalledWith('Discard your unsaved changes to this request?');
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  tabName = 'initial-assessment';
  view.rerender(<WorkbenchRequest staffReviewSummary initialRationaleEnabled />);
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toBe(editor);
  confirm.mockRestore();
});

test('legacy aliases, writeup hash, sections and awardee bookmarks use the rendering resolver', () => {
  const resolve = (tab, section, hash = '', phaseLayout = true) => resolveRequestTab({ tab, section }, hash,
    { phaseLayout, showAwardee: phaseLayout, showInitialRationale: true, hasAccess: () => false }).activeTab;
  expect(resolve('site-visit')).toBe('staff-deliberations');
  expect(resolve('pre-site-visit', null, '#deliberations-writeup')).toBe('final-writeup');
  expect(resolve('staff-deliberations', null, '#deliberations-writeup', false)).toBe('staff-deliberations');
  expect(resolve('initial-assessment', 'integrity')).toBe('proposal');
  expect(resolve('initial-assessment', 'assessment')).toBe('initial-writeup');
  expect(resolve('overview', 'awardee')).toBe('awardee');
  expect(resolve('proposal')).toBe('overview');
});

test('Overview excerpt opens proposal and waits for the non-lead notes editor without a second GET', async () => {
  const view = render(<WorkbenchRequest staffReviewSummary />);
  await act(async () => pending.get('/api/workbench/resolve-request?requestId=' + routeId)(
    { ok: true, json: async () => ({ success: true, requestId: routeId, phaseLayout: true }) }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Loading PD Notes/ })));
  tabName = 'initial-assessment';
  view.rerender(<WorkbenchRequest staffReviewSummary />);
  const url = '/api/workbench/pd-notes?requestId=' + routeId;
  await act(async () => pending.get(url)({ ok: true, json: async () => ({
    notes: '<p>First line</p><p>Second line</p>', notesHash: 'a'.repeat(64),
  }) }));
  const editor = screen.getByRole('textbox', { name: 'PD Notes' });
  expect(editor).toHaveFocus();
  tabName = 'overview';
  view.rerender(<WorkbenchRequest staffReviewSummary />);
  expect(screen.getByRole('button', { name: /PD Notes First line/ })).not.toHaveTextContent('Second line');
  expect(global.fetch.mock.calls.filter(([path]) => path === url)).toHaveLength(1);
});

test('Strict Mode reads notes once per visit and ignores the first A reply after A → B → A', async () => {
  const { StrictMode } = require('react');
  const handlers = {};
  mockNavigation = { events: { on: (key, fn) => { handlers[key] = fn; }, off: jest.fn() } };
  const page = () => <StrictMode><WorkbenchRequest staffReviewSummary /></StrictMode>;
  const view = render(page());
  const first = routeId;
  const enter = async id => {
    routeId = id;
    view.rerender(page());
    act(() => handlers.routeChangeComplete('/workbench/' + id));
    await act(async () => pending.get('/api/workbench/resolve-request?requestId=' + id)(
      { ok: true, json: async () => ({ success: true, requestId: id, phaseLayout: true }) }));
    return pending.get('/api/workbench/pd-notes?requestId=' + id);
  };
  const stale = await enter(first);
  await enter('0b0b0b0b-0000-4000-8000-00000000000b');
  const fresh = await enter(first);
  expect(global.fetch.mock.calls.filter(([url]) => url.includes('pd-notes'))).toHaveLength(3);
  const reply = notes => ({ ok: true, json: async () => ({ notes, notesHash: 'a'.repeat(64) }) });
  await act(async () => fresh(reply('Fresh')));
  await act(async () => stale(reply('Stale')));
  expect(screen.getByRole('button', { name: /PD Notes Fresh/ })).toBeVisible();
});

test.each([[200, 'No notes yet'], [503, 'Couldn’t load PD Notes'], [404, null]])('Overview notes response %s', async (status, expected) => {
  render(<WorkbenchRequest staffReviewSummary />);
  await act(async () => pending.get('/api/workbench/resolve-request?requestId=' + routeId)(
    { ok: true, json: async () => ({ success: true, requestId: routeId, phaseLayout: true }) }));
  await act(async () => pending.get('/api/workbench/pd-notes?requestId=' + routeId)(
    { ok: status === 200, status, json: async () => ({ notes: '', notesHash: 'a'.repeat(64) }) }));
  const excerpt = screen.queryByRole('button', { name: /PD Notes/ });
  if (expected) expect(excerpt).toHaveTextContent(expected);
  else expect(excerpt).toBeNull();
});

test('another navigation cancels focus while notes are loading', async () => {
  const handlers = {};
  mockNavigation = { events: { on: (key, fn) => { handlers[key] = fn; }, off: jest.fn() } };
  const view = render(<WorkbenchRequest staffReviewSummary />);
  await act(async () => pending.get('/api/workbench/resolve-request?requestId=' + routeId)(
    { ok: true, json: async () => ({ success: true, requestId: routeId, phaseLayout: true }) }));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: /Loading PD Notes/ })));
  tabName = 'initial-assessment';
  view.rerender(<WorkbenchRequest staffReviewSummary />);
  act(() => handlers.hashChangeStart('/workbench/' + routeId + '#details'));
  await act(async () => pending.get('/api/workbench/pd-notes?requestId=' + routeId)(
    { ok: true, json: async () => ({ notes: '', notesHash: 'a'.repeat(64) }) }));
  expect(screen.getByRole('textbox', { name: 'PD Notes' })).not.toHaveFocus();
});

test('Review draft opens collapsed Initial Assessment PD Notes and focuses the private draft', async () => {
  const previous = process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION;
  process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION = 'on';
  try {
    tabName = 'initial-assessment';
    render(<WorkbenchRequest staffReviewSummary initialRationaleEnabled requestLayout="on" />);
    const reply = (url, data) => act(async () => pending.get('/api/workbench/' + url)(
      { ok: true, json: async () => data }));
    await reply('resolve-request?requestId=' + routeId, { success: true, requestId: routeId, phaseLayout: true });
    await reply('pd-notes?requestId=' + routeId, { notes: '', notesHash: 'a'.repeat(64) });
    await reply('proposal-discussion', { eligible: true });
    await reply('proposal-discussion', { discussion: {
      reference: '99999999-1111-4111-8111-000000000001', draft: 'Returned note',
      expires_at: new Date(Date.now() + 600000).toISOString(),
    } });
    const field = screen.getByLabelText('Private Claude draft');
    const notes = field.closest('details');
    expect(notes.open).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Review draft' }));
    expect(notes.open).toBe(true);
    expect(field).toHaveFocus();
  } finally {
    if (previous === undefined) delete process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION;
    else process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION = previous;
  }
});
