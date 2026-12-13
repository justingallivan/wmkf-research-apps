/** @jest-environment jsdom */
import { act, waitFor, fireEvent, render, screen } from '@testing-library/react';
import { reportDraft, leaveMessage } from '../../shared/components/workbench/useRequestLeaveGuard';
import AssessmentForm, { statusLine } from '../../shared/components/workbench/AssessmentForm';
import { requestJson } from '../../shared/utils/api-request';
import { TRIAGE_REASONS, OTHER_TRIAGE_REASON } from '../../shared/config/triageReasons';
jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
// The real editor is covered by staff-text-editor.test.js; a text box stands in
// here so these tests exercise the form's own load, save and stale-state logic.
// A value containing [unstorable] reports a formatting problem, as the editor does.
jest.mock('../../shared/components/workbench/StaffTextEditor', () => ({
  __esModule: true,
  default: ({ value, onChange, disabled, readOnly, ariaLabel }) => (
    <textarea aria-label={ariaLabel} value={value} disabled={disabled} readOnly={readOnly}
      onChange={(event) => onChange(event.target.value, { problem: event.target.value.includes('[unstorable]') ? 'Some formatting can’t be saved.' : null })} />
  ),
}));
jest.mock('../../shared/components/workbench/AdvisorPicks', () => function AdvisorPicks() { return <div data-testid="advisor-picks" />; });
// TriageRecommendation is covered by workbench-triage-recommendation.test.js.
jest.mock('../../shared/components/workbench/TriageRecommendation', () => function TriageRecommendation({ requestId }) { return <div data-testid="triage-recommendation">{requestId}</div>; });
jest.mock('../../shared/components/Layout', () => ({ Button: ({ children, loading, ...props }) => <button {...props} disabled={props.disabled || loading}>{children}</button> }));

const options = TRIAGE_REASONS.map(o => ({ ...o, available: true }));
const savedLabel = options.find(o => o.value === 682090000).label;
const base = { closedAt: null, rationale: 'Saved rationale', reason: 682090000, notes: 'Saved notes', version: 'W/"1"', maxLength: 2000, options };
const unset = { ...base, status: 'unset', rationaleEditable: false, reasonEditable: false };
const scored = { ...base, status: 'scored', rationaleEditable: true, reasonEditable: false };
const notScored = { ...base, status: 'not-scored', rationaleEditable: false, reasonEditable: true };
const chairsNo = { ...base, status: 'chairs-no', rationaleEditable: true, reasonEditable: true };
const onSaved = jest.fn();
const posts = () => requestJson.mock.calls.filter(([, init]) => init?.method === 'POST');
beforeEach(() => { jest.resetAllMocks(); requestJson.mockResolvedValue(unset); });
async function open(record, props = {}) {
  requestJson.mockResolvedValue(record);
  render(<AssessmentForm requestId="request" canManage onSaved={onSaved} {...props} />);
  await waitFor(() => expect(document.querySelector('form')).toBeTruthy());
}

describe('the read-only status line (slice 2b, section 5c)', () => {
  it('renders nothing before a triage meeting decides, and nothing while it first loads', async () => {
    let resolve; requestJson.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
    const view = render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />);
    expect(view.container).toBeEmptyDOMElement();
    await act(async () => resolve(unset));
    expect(requestJson).toHaveBeenCalledTimes(1);
    expect(view.container).toBeEmptyDOMElement();
    expect(screen.queryByRole('button', { name: 'Save assessment' })).toBeNull();
    expect(screen.queryByTestId('triage-recommendation')).toBeNull();
    // The explanation still exists for any surface that shows the line.
    expect(statusLine(unset)).toBe('The triage meeting sets whether this is scored.');
  });
  it('still shows a load error before a meeting', async () => {
    requestJson.mockRejectedValueOnce(new Error('Could not load the assessment.'));
    render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('The assessment could not be read.');
    requestJson.mockResolvedValueOnce(scored);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Scoring' })).toBeVisible();
    expect(screen.queryByRole('alert')).toBeNull();
  });
  it.each([
    [{ ...scored, closedAt: '2026-12-10T01:30:00.000Z' }, 'Scored at the triage meeting, December 9, 2026'],
    [scored, 'Scored'],
    [notScored, `Not Scored: ${savedLabel}`],
    [{ ...notScored, reason: OTHER_TRIAGE_REASON, notes: 'Too early.' }, 'Not Scored: Too early.'],
    [{ ...notScored, reason: null }, 'Not Scored'],
    [{ ...scored, status: 'chairs-yes', closedAt: '2027-01-20T20:00:00.000Z' }, 'Recommended Invite at the triage meeting, January 20, 2027'],
    [{ ...scored, status: 'chairs-yes' }, 'Recommended Invite'],
    [chairsNo, `Recommended Do Not Invite: ${savedLabel}`],
    [{ ...scored, status: 'invited' }, 'Invited'],
    [{ ...scored, status: 'not-invited' }, 'Not Invited'],
  ])('reads %o as %s, in Pacific time', (record, line) => {
    expect(statusLine(record)).toBe(line);
  });
  it('shows the saved reason, not an unsaved draft, in the line', async () => {
    await open(notScored);
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: OTHER_TRIAGE_REASON } });
    expect(screen.getByText(`Not Scored: ${savedLabel}`)).toBeInTheDocument();
  });
});

describe('saving', () => {
  it('saves a Not Scored reason without any decision', async () => {
    await open(notScored);
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: 682090001 } });
    requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...notScored, reason: 682090001, version: 'W/"2"' });
    fireEvent.click(screen.getByRole('button', { name: 'Save assessment' }));
    await screen.findByText('Saved just now');
    expect(posts()).toEqual([[
      '/api/workbench/initial-assessment-rationale', { method: 'POST', body: { requestId: 'request', mode: 'assessment', version: base.version, reason: 682090001 } },
    ]]);
    expect(onSaved).toHaveBeenCalledTimes(1);
  });
  it('on Recommended Do Not Invite, saves the rationale and the reason together', async () => {
    await open(chairsNo);
    fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'Revised' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: OTHER_TRIAGE_REASON } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Other rationale' }), { target: { value: 'Other text' } });
    requestJson.mockResolvedValueOnce({ success: true })
      .mockResolvedValueOnce({ ...chairsNo, rationale: 'Revised', reason: OTHER_TRIAGE_REASON, notes: 'Other text', version: 'W/"2"' });
    fireEvent.click(screen.getByRole('button', { name: 'Save assessment' }));
    await screen.findByText('Saved just now');
    expect(posts()[0][1].body).toEqual({ requestId: 'request', mode: 'assessment', version: base.version,
      rationale: 'Revised', format: 'html-1', reason: OTHER_TRIAGE_REASON, notes: 'Other text' });
  });
  it('keeps drafts on conflict and requires explicit reload', async () => {
    await open(scored); fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'My draft' } });
    requestJson.mockRejectedValueOnce(Object.assign(new Error('The request changed'), { status: 409 }));
    fireEvent.click(screen.getByRole('button', { name: 'Save assessment' })); await screen.findByRole('alert');
    expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('My draft');
    expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
  });
  it('treats a status changed by readback as a conflict', async () => {
    await open(scored); fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'My draft' } });
    requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...scored, status: 'chairs-yes', rationale: 'My draft', version: 'W/"2"' });
    fireEvent.click(screen.getByRole('button', { name: 'Save assessment' })); await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Save assessment' })).toBeNull();
  });
  it('blocks a second submit while the first save is pending', async () => {
    await open(notScored);
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: 682090001 } });
    requestJson.mockImplementationOnce(() => new Promise(() => {}));
    const button = screen.getByRole('button', { name: 'Save assessment' }); fireEvent.submit(button.closest('form')); fireEvent.submit(button.closest('form'));
    expect(posts()).toHaveLength(1);
  });
  it('ignores an old request load after the component is replaced', async () => {
    let resolve; requestJson.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(notScored);
    const view = render(<AssessmentForm key="old" requestId="old" canManage onSaved={onSaved} />);
    view.rerender(<AssessmentForm key="new" requestId="new" canManage onSaved={onSaved} />);
    await waitFor(() => expect(document.querySelector('form')).toBeTruthy());
    await act(async () => resolve({ ...scored, rationale: 'Wrong request' }));
    expect(screen.queryByText('Wrong request')).toBeNull();
  });
  it('keeps the submitted text if another writer changes it before readback', async () => {
    await open(scored); fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'My submitted draft' } });
    requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...scored, rationale: 'Concurrent replacement', version: 'W/"3"' });
    fireEvent.click(screen.getByRole('button', { name: 'Save assessment' })); await screen.findByRole('alert');
    expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('My submitted draft');
    expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
  });
});

// The Staff rationale is the one-page Chairs rationale (owner, 2026-11-29).
describe('the Staff rationale', () => {
  const empty = { ...scored, rationale: '' };
  it('Start from Claude’s draft fills an empty rationale without saving, then hides', async () => {
    await open(empty, { claudeRationale: 'Claude says impact.' });
    fireEvent.click(screen.getByRole('button', { name: 'Start from Claude’s draft' }));
    expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('<p>Claude says impact.</p>');
    expect(posts()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Save assessment' })).not.toBeDisabled();
  });
  it('hides the draft button when the rationale has text or Claude’s draft is missing', async () => {
    requestJson.mockResolvedValue(scored);
    const view = render(<AssessmentForm requestId="request" canManage claudeRationale="Claude says impact." onSaved={onSaved} />);
    await screen.findByRole('textbox', { name: 'Staff rationale' });
    expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
    view.unmount();
    await open(empty);
    expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
  });
  it('shows a soft word count against the one-page target', async () => {
    await open(empty);
    fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'word '.repeat(120) } });
    expect(screen.getByText(/120 of 100 words/)).toHaveClass('text-amber-700');
    expect(screen.getByRole('button', { name: 'Save assessment' })).not.toBeDisabled();
  });
  it('other staff see the rationale read-only, with no draft button', async () => {
    await open(scored, { canManage: false, claudeRationale: 'Claude says impact.' });
    expect(screen.getByText('Saved rationale')).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();
    expect(screen.getByText('Only the lead Program Director or a superuser can edit the staff rationale.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
  });
  it('is not shown on Not Scored, and the reason is not shown on Scored', async () => {
    await open(notScored);
    expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Reason' })).toBeInTheDocument();
  });
  it('starts from Claude’s draft in its stored form and blocks Save while formatting can’t be stored', async () => {
    await open(empty, { claudeRationale: '\n  Uses *E. coli*.  \n' });
    fireEvent.click(screen.getByRole('button', { name: 'Start from Claude’s draft' }));
    expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('<p>Uses <em>E. coli</em>.</p>');
    expect(screen.getByRole('button', { name: 'Save assessment' })).not.toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'x [unstorable]' } });
    expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
  });
  it('shows a saved rationale with its formatting to readers who can’t edit', async () => {
    await open({ ...scored, rationale: 'Strong *in vivo* data' }, { canManage: false });
    expect(screen.getByText('in vivo').tagName).toBe('EM');
  });
  it('an untouched rationale with stored edge whitespace is not dirty', async () => {
    await open({ ...scored, rationale: 'Prior text ' });
    expect(screen.queryByRole('button', { name: 'Save assessment' })).toBeNull();
  });
});

// Codex review (Session 717): a Recommendation to Chairs saved on the same page changes the status under the form.
describe('when the page’s Phase I status changes', () => {
  const gets = () => requestJson.mock.calls.filter(([, init]) => !init);
  it('a clean form reloads and shows the new status and editors', async () => {
    requestJson.mockResolvedValue(scored);
    const view = render(<AssessmentForm requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
    await screen.findByText('Scored');
    requestJson.mockResolvedValue(chairsNo);
    view.rerender(<AssessmentForm requestId="request" canManage phaseIStatus={707510006} onSaved={onSaved} />);
    expect(await screen.findByText(`Recommended Do Not Invite: ${savedLabel}`)).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Reason' })).toBeInTheDocument();
    expect(gets()).toHaveLength(2);
  });
  it('a dirty form keeps its drafts and requires an explicit reload', async () => {
    requestJson.mockResolvedValue(scored);
    const view = render(<AssessmentForm requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
    fireEvent.change(await screen.findByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'My draft' } });
    view.rerender(<AssessmentForm requestId="request" canManage phaseIStatus={707510006} onSaved={onSaved} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('status changed');
    expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('My draft');
    expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reload saved assessment' })).toBeInTheDocument();
    expect(gets()).toHaveLength(1);
  });
  it('a failed reload leaves no obsolete form to save, only Reload', async () => {
    requestJson.mockResolvedValue(scored);
    const view = render(<AssessmentForm requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
    await screen.findByText('Scored');
    requestJson.mockRejectedValue(new Error('Assessment could not be read.'));
    view.rerender(<AssessmentForm requestId="request" canManage phaseIStatus={707510006} onSaved={onSaved} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be read');
    expect(screen.getByRole('button', { name: 'Reload saved assessment' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save assessment' })).toBeNull();
  });
  it('an unchanged status does not reload', async () => {
    requestJson.mockResolvedValue(scored);
    const view = render(<AssessmentForm requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
    await screen.findByText('Scored');
    view.rerender(<AssessmentForm requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
    expect(gets()).toHaveLength(1);
  });
});

const versionConflict = Object.assign(new Error('Changed'), { status: 409, payload: { code: 'version_changed' } });
const fresh = { ...scored, version: 'W/"2"' };
const mine = { ...fresh, rationale: 'Mine', version: 'W/"3"' };
const edit = () => fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'Mine' } });
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Save assessment' }));
const reason = value => fireEvent.change(screen.getByRole('combobox'), { target: { value } });
function hideOther() {
  reason(OTHER_TRIAGE_REASON);
  fireEvent.change(screen.getByRole('textbox', { name: 'Other rationale' }), { target: { value: 'Private draft' } });
  reason(base.reason);
}

test('a PD Notes version bump retries exactly the original payload with a fresh version', async () => {
  await open(scored);
  edit();
  requestJson.mockRejectedValueOnce(versionConflict).mockResolvedValueOnce(fresh)
    .mockResolvedValueOnce({ success: true }).mockResolvedValueOnce(mine);
  submit();
  await screen.findByText('Saved just now');
  expect(posts()).toHaveLength(2);
  expect(posts()[1][1].body).toEqual({ ...posts()[0][1].body, version: fresh.version });
});

test.each([
  { rationale: 'Another' }, { reason: 682090001 }, { notes: 'Other' }, { status: 'unset' },
  { rationaleEditable: false }, { reasonEditable: true }, { version: undefined }, { version: 'bad' },
  { version: base.version },
])('no retry after a changed or invalid snapshot %j', async delta => {
  await open(scored);
  edit();
  requestJson.mockRejectedValueOnce(versionConflict).mockResolvedValueOnce({ ...fresh, ...delta });
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent('saved assessment changed');
  expect(posts()).toHaveLength(1);
  expect(screen.getByDisplayValue('Mine')).toBeInTheDocument();
});

test.each(['status_changed', 'stale_format', undefined, 'unknown'])('no retry or read for code %s', async code => {
  await open(scored);
  edit();
  requestJson.mockRejectedValueOnce(Object.assign(new Error('Refused'), { status: 409, payload: { code } }));
  submit();
  await screen.findByRole('alert');
  expect(requestJson).toHaveBeenCalledTimes(2);
});

test.each([true, false])('a failed conflict read or second conflict stops (read failed %s)', async failed => {
  await open(scored);
  edit();
  requestJson.mockRejectedValueOnce(versionConflict);
  if (failed) requestJson.mockRejectedValueOnce(new Error('Offline'));
  else requestJson.mockResolvedValueOnce(fresh).mockRejectedValueOnce(versionConflict);
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent('saved assessment changed');
  expect(posts()).toHaveLength(failed ? 1 : 2);
  expect(requestJson).toHaveBeenCalledTimes(failed ? 3 : 4);
});

test.each(['departure', 'status'])('pending retry stops on %s', async change => {
  requestJson.mockResolvedValue(scored);
  const view = render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />);
  await waitFor(() => expect(document.querySelector('form')).toBeTruthy());
  edit();
  let resolve;
  requestJson.mockRejectedValueOnce(versionConflict).mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await act(async () => submit());
  if (change === 'departure') view.unmount();
  else view.rerender(<AssessmentForm requestId="request" canManage phaseIStatus={707510006} onSaved={onSaved} />);
  await act(async () => resolve(fresh));
  expect(posts()).toHaveLength(1);
});

test.each([{}, null, { success: false }, new Error('Offline')])('unconfirmed receipt %j keeps the draft without readback', async receipt => {
  await open(scored);
  edit();
  if (receipt instanceof Error) requestJson.mockRejectedValueOnce(receipt);
  else requestJson.mockResolvedValueOnce(receipt);
  submit();
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t confirm the save');
  expect(screen.getByDisplayValue('Mine')).toBeInTheDocument();
  expect(requestJson).toHaveBeenCalledTimes(2);
  expect(onSaved).not.toHaveBeenCalled();
});

test.each([true, false])('only submitted fields count as saved with hidden text (read failure %s)', async failed => {
  const reportDraft = jest.fn();
  await open(chairsNo, { reportDraft });
  hideOther();
  edit();
  requestJson.mockResolvedValueOnce({ success: true });
  if (failed) requestJson.mockRejectedValueOnce(new Error('Offline'));
  else requestJson.mockResolvedValueOnce({ ...chairsNo, rationale: 'Mine', version: fresh.version });
  submit();
  await waitFor(() => expect(posts()).toHaveLength(1));
  if (failed) await screen.findByText('Saved. Reload to keep editing.');
  expect(posts()[0][1].body).not.toHaveProperty('notes');
  expect(reportDraft).toHaveBeenLastCalledWith('assessment', true);
  expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
  reason(OTHER_TRIAGE_REASON);
  expect(screen.getByDisplayValue('Private draft')).toBeInTheDocument();
});

test('hidden Other alone stops automatic reload on a status change', async () => {
  requestJson.mockResolvedValue(chairsNo);
  const view = render(<AssessmentForm reportDraft={reportDraft} requestId="request" canManage onSaved={onSaved} />);
  await waitFor(() => expect(document.querySelector('form')).toBeTruthy());
  expect(leaveMessage(null)).toBeNull();
  hideOther();
  expect(leaveMessage(null)).toContain('unsaved assessment');
  expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
  view.rerender(<AssessmentForm reportDraft={reportDraft} requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
  expect(screen.getByRole('alert')).toHaveTextContent('status changed');
  reason(OTHER_TRIAGE_REASON);
  expect(screen.getByDisplayValue('Private draft')).toBeInTheDocument();
  expect(requestJson).toHaveBeenCalledTimes(1);
});

test.each([true, false])('a failed page refresh cannot mask reconciliation (conflict %s)', async conflict => {
  await open(scored);
  edit();
  onSaved.mockRejectedValueOnce(new Error('Offline'));
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce(conflict ? notScored : mine);
  await act(async () => submit());
  if (conflict) {
    expect(screen.getByRole('alert')).toHaveTextContent('saved assessment changed');
    expect(screen.getByLabelText('Your unsaved text')).toHaveValue('Mine');
    expect(screen.getByText('Copy')).toBeInTheDocument();
  } else {
    expect(screen.getByText('Saved just now')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  }
});

test('saving a different reason abandons the local explanation without clearing stored notes', async () => {
  const reportDraft = jest.fn();
  await open(chairsNo, { reportDraft });
  hideOther();
  reason(682090001);
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...chairsNo, reason: 682090001, version: fresh.version });
  submit();
  await screen.findByText('Saved just now');
  expect(reportDraft).toHaveBeenLastCalledWith('assessment', false);
  reason(OTHER_TRIAGE_REASON);
  expect(screen.getByRole('textbox', { name: 'Other rationale' })).toHaveValue(base.notes);
});

jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: jest.fn(), updateById: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleCode: () => 'J27', linkedCycleExpand: () => 'cycle' }));
jest.mock('../../lib/services/workbench/not-scored-reason-service', () => ({ getReasonMetadata: jest.fn() }));
jest.mock('../../lib/utils/auth', () => ({ getUserRole: jest.fn() }));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));

test('a conditional write 412 translated by saveAssessment drives the guarded retry', async () => {
  const { getById, updateById } = require('../../lib/dataverse/adapters/grant-request');
  const { saveAssessment } = require('../../lib/services/workbench/assessment-service');
  const row = { akoya_requestid: 'request', _wmkf_programdirector_value: 'lead', wmkf_phaseistatus: 100000004 };
  getById.mockResolvedValueOnce({ ...row, _etag: base.version }).mockResolvedValueOnce({ ...row, _etag: fresh.version });
  updateById.mockRejectedValueOnce(Object.assign(new Error('Precondition failed'), { status: 412 })).mockResolvedValueOnce({});
  async function write(url, { body }) {
    try {
      await saveAssessment({ ...body, actor: 'lead', beforeWrite: jest.fn() });
      return { success: true };
    } catch (error) {
      throw Object.assign(new Error(error.message), { status: error.httpStatus, payload: { code: error.code } });
    }
  }
  await open(scored);
  edit();
  requestJson.mockImplementationOnce(write).mockResolvedValueOnce(fresh).mockImplementationOnce(write).mockResolvedValueOnce(mine);
  submit();
  await screen.findByText('Saved just now');
  expect(updateById.mock.calls.map(([, , options]) => options.ifMatch)).toEqual([base.version, fresh.version]);
});

test('a confirmed save with malformed readback retires the version and counts submitted text as saved', async () => {
  const reportDraft = jest.fn();
  await open(scored, { reportDraft });
  edit();
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({});
  submit();
  await screen.findByText('Saved. Reload to keep editing.');
  expect(reportDraft).toHaveBeenLastCalledWith('assessment', false);
  edit();
  expect(screen.queryByRole('button', { name: 'Save assessment' })).toBeNull();
  expect(screen.getByText('Reload saved assessment')).toBeInTheDocument();
});

test('shows the Pacific save date only for a nonempty visible assessment', async () => {
  await open({ ...scored, savedAt: '2026-12-10T01:30:00Z' });
  expect(screen.getByText('Saved Dec 9')).toBeInTheDocument();
  edit();
  expect(screen.queryByText('Saved Dec 9')).toBeNull();
});

test('hidden reason and notes do not date an empty rationale', async () => {
  await open({ ...scored, rationale: '', savedAt: '2026-12-10T01:30:00Z' });
  expect(screen.queryByText(/^Saved( |$)/)).toBeNull();
});

test('Discard resets rationale and hidden Other text together', async () => {
  await open(chairsNo);
  hideOther();
  edit();
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.queryByText('Unsaved changes')).toBeNull();
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue(base.rationale);
  reason(OTHER_TRIAGE_REASON);
  expect(screen.getByLabelText('Other rationale')).toHaveValue(base.notes);
});

test('preview disables the reason select', async () => {
  await open(chairsNo, { previewReadOnly: true, canManage: false });
  expect(screen.getByRole('combobox')).toBeDisabled();
});

test.each([
  [400, null, 'Nothing was saved'],
  [403, null, 'permission'],
  [404, null, 'no longer available'],
  [409, 'status_changed', 'status changed'],
  [409, 'stale_format', 'text format changed'],
  [503, null, 'unavailable right now'],
  [504, null, 'Couldn’t confirm'],
])('assessment save response %s (%s) preserves the draft and explains recovery', async (status, code, message) => {
  await open(scored);
  edit();
  requestJson.mockRejectedValueOnce(Object.assign(new Error('internal failure'), { status, payload: { code } }));
  submit();
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(message);
  expect(alert).not.toHaveTextContent('internal failure');
  expect(screen.getByDisplayValue('Mine')).toBeVisible();
  expect(posts()).toHaveLength(1);
});
