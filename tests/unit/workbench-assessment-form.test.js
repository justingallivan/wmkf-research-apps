/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import AssessmentForm from '../../shared/components/workbench/AssessmentForm';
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
const record = { decision: '', decisionEditable: true, canDecide: true, rationale: 'Saved rationale', reason: 682090000, notes: 'Saved notes', version: 'W/"1"', maxLength: 2000, options: TRIAGE_REASONS.map(o => ({ ...o, available: true })) };
const onSaved = jest.fn();
beforeEach(() => { jest.resetAllMocks(); requestJson.mockResolvedValue(record); });
async function open() { render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />); await screen.findByRole('combobox', { name: 'Scoring decision' }); }
const choose = value => fireEvent.change(screen.getByRole('combobox', { name: 'Scoring decision' }), { target: { value } });
it('switches instantly without network calls and retains both text drafts', async () => {
  await open(); choose('yes'); fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'Draft rationale' } });
  choose('no'); fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: OTHER_TRIAGE_REASON } });
  expect(screen.getByRole('textbox', { name: 'Other rationale' })).toHaveValue('Saved notes');
  fireEvent.change(screen.getByRole('textbox', { name: 'Other rationale' }), { target: { value: 'Draft notes' } });
  choose('yes'); expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('Draft rationale');
  choose('no'); expect(screen.getByRole('textbox', { name: 'Other rationale' })).toHaveValue('Draft notes');
  expect(requestJson).toHaveBeenCalledTimes(1);
  expect(screen.getAllByRole('button', { name: /Save/ })).toHaveLength(1);
});
it('submits decision and reason together only on Save assessment', async () => {
  await open(); choose('no');
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...record, decision: 'no', version: 'W/"2"' });
  fireEvent.click(screen.getByRole('button', { name: 'Save assessment' }));
  await screen.findByText('Assessment saved.');
  expect(requestJson.mock.calls.filter(([, init]) => init?.method === 'POST')).toEqual([[
    '/api/workbench/initial-assessment-rationale', { method: 'POST', body: { requestId: 'request', mode: 'assessment', version: record.version, decision: 'no', reason: record.reason } },
  ]]);
  expect(onSaved).toHaveBeenCalledTimes(1);
});
it('retains hidden notes draft after saving Scored', async () => {
  await open(); choose('no'); fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: OTHER_TRIAGE_REASON } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Other rationale' }), { target: { value: 'Draft notes' } }); choose('yes');
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...record, decision: 'yes', version: 'W/"2"' });
  fireEvent.click(screen.getByRole('button', { name: 'Save assessment' })); await screen.findByText('Assessment saved.');
  choose('no'); expect(screen.getByRole('textbox', { name: 'Other rationale' })).toHaveValue('Draft notes');
});
it('keeps drafts on conflict and requires explicit reload', async () => {
  await open(); choose('yes'); fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'My draft' } });
  requestJson.mockRejectedValueOnce(Object.assign(new Error('The request changed'), { status: 409 }));
  fireEvent.click(screen.getByRole('button', { name: 'Save assessment' })); await screen.findByRole('alert');
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('My draft');
  expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
});
it('blocks a second submit while the first save is pending', async () => {
  await open(); choose('no'); requestJson.mockImplementationOnce(() => new Promise(() => {}));
  const button = screen.getByRole('button', { name: 'Save assessment' }); fireEvent.submit(button.closest('form')); fireEvent.submit(button.closest('form'));
  expect(requestJson.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
});
it('ignores an old request load after the component is replaced', async () => {
  let resolve; requestJson.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  const view = render(<AssessmentForm key="old" requestId="old" canManage onSaved={onSaved} />);
  view.rerender(<AssessmentForm key="new" requestId="new" canManage onSaved={onSaved} />);
  await screen.findByRole('combobox', { name: 'Scoring decision' });
  await act(async () => resolve({ ...record, decision: 'yes', rationale: 'Wrong request' }));
  expect(screen.queryByText('Wrong request')).toBeNull();
});
it('does not silently overwrite notes changed by someone else while a hidden draft exists', async () => {
  await open(); choose('no'); fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: OTHER_TRIAGE_REASON } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Other rationale' }), { target: { value: 'Local draft' } }); choose('yes');
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...record, decision: 'yes', notes: 'Concurrent update', version: 'W/"3"' });
  fireEvent.click(screen.getByRole('button', { name: 'Save assessment' })); await screen.findByRole('alert');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled());
  choose('no'); expect(screen.getByRole('textbox', { name: 'Other rationale' })).toHaveValue('Local draft');
});
it('keeps the submitted text if another writer changes it before readback', async () => {
  await open(); choose('yes'); fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'My submitted draft' } });
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...record, decision: 'yes', rationale: 'Concurrent replacement', version: 'W/"3"' });
  fireEvent.click(screen.getByRole('button', { name: 'Save assessment' })); await screen.findByRole('alert');
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('My submitted draft');
  expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
});

// The Staff rationale is the one-page Chairs rationale (owner, 2026-11-29).
const scored = { ...record, decision: 'yes', rationale: '' };
it('Start from Claude’s draft fills an empty rationale without saving, then hides', async () => {
  requestJson.mockResolvedValue(scored);
  render(<AssessmentForm requestId="request" canManage claudeRationale="Claude says impact." onSaved={onSaved} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Start from Claude’s draft' }));
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('<p>Claude says impact.</p>');
  expect(requestJson.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
  expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Save assessment' })).not.toBeDisabled();
});
it('hides the draft button when the rationale has text or Claude’s draft is missing', async () => {
  requestJson.mockResolvedValue({ ...record, decision: 'yes' });
  const view = render(<AssessmentForm requestId="request" canManage claudeRationale="Claude says impact." onSaved={onSaved} />);
  await screen.findByRole('textbox', { name: 'Staff rationale' });
  expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
  view.unmount();
  requestJson.mockResolvedValue(scored);
  render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />);
  await screen.findByRole('textbox', { name: 'Staff rationale' });
  expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
});
it('shows a soft word count against the one-page target', async () => {
  requestJson.mockResolvedValue(scored);
  render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />);
  fireEvent.change(await screen.findByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'word '.repeat(120) } });
  expect(screen.getByText(/120 of 100 words/)).toHaveClass('text-amber-700');
  expect(screen.getByRole('button', { name: 'Save assessment' })).not.toBeDisabled();
});
it('other staff see the rationale read-only, with no draft button', async () => {
  requestJson.mockResolvedValue({ ...record, decision: 'yes' });
  render(<AssessmentForm requestId="request" canManage={false} claudeRationale="Claude says impact." onSaved={onSaved} />);
  expect(await screen.findByText('Saved rationale')).toBeInTheDocument();
  expect(screen.queryByRole('textbox', { name: 'Staff rationale' })).toBeNull();
  expect(screen.getByText('Only the lead Program Director or a superuser can edit the staff rationale.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start from Claude’s draft' })).toBeNull();
});

// Staff text formatting (docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md).
it('starts from Claude’s draft in its stored form and blocks Save while formatting can’t be stored', async () => {
  requestJson.mockResolvedValue({ ...record, rationale: '' });
  render(<AssessmentForm requestId="request" canManage claudeRationale={'\n  Uses *E. coli*.  \n'} onSaved={onSaved} />);
  await screen.findByRole('combobox', { name: 'Scoring decision' });
  choose('yes');
  fireEvent.click(screen.getByRole('button', { name: 'Start from Claude’s draft' }));
  expect(screen.getByRole('textbox', { name: 'Staff rationale' })).toHaveValue('<p>Uses <em>E. coli</em>.</p>');
  expect(screen.getByRole('button', { name: 'Save assessment' })).not.toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Staff rationale' }), { target: { value: 'x [unstorable]' } });
  expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
});
it('shows a saved rationale with its formatting to readers who can’t edit', async () => {
  requestJson.mockResolvedValue({ ...record, decision: 'yes', rationale: 'Strong *in vivo* data' });
  render(<AssessmentForm requestId="request" canManage={false} onSaved={onSaved} />);
  expect((await screen.findByText('in vivo')).tagName).toBe('EM');
});
it('an untouched rationale with stored edge whitespace is not dirty', async () => {
  requestJson.mockResolvedValue({ ...record, decision: 'yes', rationale: 'Prior text ' });
  render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />);
  await screen.findByRole('combobox', { name: 'Scoring decision' });
  expect(screen.getByRole('button', { name: 'Save assessment' })).toBeDisabled();
});

it('shows the advisor picks at any stage, including before a scoring decision', async () => {
  await open();
  expect(screen.getByTestId('advisor-picks')).toBeInTheDocument();
});

it('renders the triage recommendation above the scoring decision', async () => {
  await open();
  expect(screen.getByTestId('triage-recommendation')).toHaveTextContent('request');
});
it('only canDecide (a superuser) enables the scoring decision; the lead PD recommends instead (D83)', async () => {
  requestJson.mockResolvedValue({ ...record, canDecide: false });
  render(<AssessmentForm requestId="request" canManage onSaved={onSaved} />);
  expect(await screen.findByRole('combobox', { name: 'Scoring decision' })).toBeDisabled();
  expect(screen.getByText('Scored / Not Scored is set when a triage meeting confirms it. Lead Program Directors recommend above.')).toBeInTheDocument();
});
it('a superuser without canManage can still change the decision', async () => {
  render(<AssessmentForm requestId="request" canManage={false} onSaved={onSaved} />);
  expect(await screen.findByRole('combobox', { name: 'Scoring decision' })).not.toBeDisabled();
  expect(screen.queryByText(/set when a triage meeting confirms it/)).toBeNull();
});
