/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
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
  await screen.findByTestId('advisor-picks');
}

describe('the read-only status line (slice 2b, section 5c)', () => {
  it('has no Scored / Not Scored control and no Save before a triage meeting decides', async () => {
    await open(unset);
    expect(screen.queryByRole('combobox', { name: 'Scoring decision' })).toBeNull();
    expect(screen.getByText('Scored / Not Scored is set when a triage meeting confirms it. Lead Program Directors recommend above.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save assessment' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();
    expect(screen.getByTestId('triage-recommendation')).toHaveTextContent('request');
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
    await screen.findByText('Assessment saved.');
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
    await screen.findByText('Assessment saved.');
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
    expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
  });
  it('blocks a second submit while the first save is pending', async () => {
    await open(notScored);
    fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: 682090001 } });
    requestJson.mockImplementationOnce(() => new Promise(() => {}));
    const button = screen.getByRole('button', { name: 'Save assessment' }); fireEvent.submit(button.closest('form')); fireEvent.submit(button.closest('form'));
    expect(posts()).toHaveLength(1);
  });
  it('ignores an old request load after the component is replaced', async () => {
    let resolve; requestJson.mockImplementationOnce(() => new Promise(done => { resolve = done; })).mockResolvedValue(unset);
    const view = render(<AssessmentForm key="old" requestId="old" canManage onSaved={onSaved} />);
    view.rerender(<AssessmentForm key="new" requestId="new" canManage onSaved={onSaved} />);
    await screen.findByTestId('advisor-picks');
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
    expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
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
    expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
  });
  it('an unchanged status does not reload', async () => {
    requestJson.mockResolvedValue(scored);
    const view = render(<AssessmentForm requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
    await screen.findByText('Scored');
    view.rerender(<AssessmentForm requestId="request" canManage phaseIStatus={100000004} onSaved={onSaved} />);
    expect(gets()).toHaveLength(1);
  });
});

test('a version conflict stops after one POST without a read', async () => {
  await open(scored);
  fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'Mine' } });
  requestJson.mockRejectedValueOnce(Object.assign(new Error('Changed'), { status: 409, payload: { code: 'version_changed' } }));
  fireEvent.click(screen.getByText('Save assessment'));
  await screen.findByRole('alert');
  expect(requestJson).toHaveBeenCalledTimes(2);
});

test('an empty receipt proceeds to readback and reports its error', async () => {
  await open(scored);
  fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'Mine' } });
  requestJson.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('Read failed'));
  fireEvent.click(screen.getByText('Save assessment'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Read failed');
});
