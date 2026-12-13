/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import TriageRecommendation from '../../shared/components/workbench/TriageRecommendation';
import { requestJson } from '../../shared/utils/api-request';
import { OTHER_TRIAGE_REASON } from '../../shared/config/triageReasons';
import { TRIAGE_RECOMMENDATION_REASONS } from '../../shared/config/triageRecommendationReasons';

jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
jest.mock('../../shared/components/Layout', () => ({ Button: ({ children, loading, size, ...props }) => <button {...props} disabled={props.disabled || loading}>{children}</button> }));

const endpoint = '/api/workbench/initial-assessment-rationale';
const record = (over = {}) => ({
  hasLeadPd: true, canRecommend: true, recommendation: null, reasons: TRIAGE_RECOMMENDATION_REASONS, notesMaxLength: 2000, ...over,
});
const onSaved = jest.fn();
const posts = () => requestJson.mock.calls.filter(([, init]) => init?.method === 'POST');

beforeEach(() => { jest.resetAllMocks(); });

test('reads the recommendation for this request', async () => {
  requestJson.mockResolvedValue(record());
  render(<TriageRecommendation requestId="r 1" onSaved={onSaved} />);
  await screen.findByRole('radio', { name: 'Save for now' });
  expect(requestJson).toHaveBeenCalledWith(`${endpoint}?mode=recommendation&requestId=r%201`);
});

test('the lead PD sees the radios and saves Save for now', async () => {
  requestJson.mockResolvedValueOnce(record());
  render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  await screen.findByText('No recommendation yet');
  expect(screen.queryByRole('button', { name: 'Save recommendation' })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: 'Save for now' }));
  const save = screen.getByRole('button', { name: 'Save recommendation' });
  requestJson.mockResolvedValueOnce({ success: true, recommendation: { recommendation: 'save', reason: null, notes: '', updatedAt: '2026-12-10T01:30:00Z' } });
  await act(async () => { fireEvent.click(save); });
  expect(posts()).toEqual([[endpoint, { method: 'POST', body: { requestId: 'request', mode: 'recommendation', recommendation: 'save' } }]]);
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Saved just now')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save recommendation' })).toBeNull();
});

test('Triage needs a reason, and Other needs an explanation, before Save enables', async () => {
  requestJson.mockResolvedValueOnce(record());
  render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Triage' }));
  const save = screen.getByRole('button', { name: 'Save recommendation' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: OTHER_TRIAGE_REASON } });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('textbox', { name: 'Other rationale' }), { target: { value: 'Overlaps a funded grant.' } });
  expect(save).not.toBeDisabled();
  requestJson.mockResolvedValueOnce({ success: true, recommendation: { recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'Overlaps a funded grant.' } });
  await act(async () => { fireEvent.click(save); });
  expect(posts()[0][1].body).toEqual({
    requestId: 'request', mode: 'recommendation', recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'Overlaps a funded grant.',
  });
});

test('a standard Triage reason posts without notes; a save error is shown', async () => {
  requestJson.mockResolvedValueOnce(record());
  render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Triage' }));
  fireEvent.change(screen.getByRole('combobox', { name: 'Reason' }), { target: { value: TRIAGE_RECOMMENDATION_REASONS[0].value } });
  requestJson.mockRejectedValueOnce(Object.assign(new Error('Only the lead Program Director can recommend for this proposal.'), { status: 403 }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save recommendation' })); });
  expect(posts()[0][1].body).toEqual({ requestId: 'request', mode: 'recommendation', recommendation: 'triage', reason: TRIAGE_RECOMMENDATION_REASONS[0].value });
  expect(screen.getByRole('alert')).toHaveTextContent('Only the lead Program Director can recommend');
  expect(onSaved).not.toHaveBeenCalled();
});

test('a non-lead sees a read-only summary with no radios', async () => {
  requestJson.mockResolvedValueOnce(record({
    canRecommend: false, recommendation: { recommendation: 'triage', reason: TRIAGE_RECOMMENDATION_REASONS[0].value, notes: '' },
  }));
  render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  expect(await screen.findByText(`Triage · ${TRIAGE_RECOMMENDATION_REASONS[0].label}`)).toBeInTheDocument();
  expect(screen.getByText('Only the lead Program Director can recommend. A triage meeting decides.')).toBeInTheDocument();
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Save recommendation' })).toBeNull();
});

test('a non-lead sees the Other explanation, "No recommendation yet", or that there is no lead PD', async () => {
  requestJson.mockResolvedValueOnce(record({
    canRecommend: false, recommendation: { recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'Out of scope.' },
  }));
  const view = render(<TriageRecommendation key="a" requestId="request" />);
  expect(await screen.findByText('Out of scope.')).toBeInTheDocument();
  requestJson.mockResolvedValueOnce(record({ canRecommend: false }));
  view.rerender(<TriageRecommendation key="b" requestId="request" />);
  expect(await screen.findByText('No recommendation yet')).toBeInTheDocument();
  requestJson.mockResolvedValueOnce(record({ canRecommend: false, hasLeadPd: false }));
  view.rerender(<TriageRecommendation key="c" requestId="request" />);
  expect(await screen.findByText('This proposal has no lead Program Director yet.')).toBeInTheDocument();
});

test('after a recorded decision the block is read-only and says why', async () => {
  requestJson.mockResolvedValue(record({ canRecommend: false, decided: 'Not Scored', recommendation: { recommendation: 'save', reason: null, notes: '' } }));
  render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  expect(await screen.findByText('Save for now')).toBeInTheDocument();
  expect(screen.getByText('Decision recorded: Not Scored. The recommendation can no longer change.')).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Save recommendation' })).not.toBeInTheDocument();
});

test('hidden Other survives reselection and an uncertain save, then clears on a confirmed different choice', async () => {
  const reportDraft = jest.fn();
  const standard = TRIAGE_RECOMMENDATION_REASONS[0].value;
  const recommendation = { recommendation: 'triage', reason: standard, notes: '' };
  requestJson.mockResolvedValueOnce(record({ recommendation }));
  render(<TriageRecommendation requestId="request" reportDraft={reportDraft} onSaved={onSaved} />);
  const select = await screen.findByRole('combobox');
  const choose = value => fireEvent.change(select, { target: { value } });
  choose(OTHER_TRIAGE_REASON);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Private draft' } });
  choose(standard);
  const button = screen.getByRole('button', { name: 'Save recommendation' });
  expect(button).toBeDisabled();
  expect(reportDraft).toHaveBeenLastCalledWith('recommendation', true);
  choose(OTHER_TRIAGE_REASON);
  expect(screen.getByRole('textbox')).toHaveValue('Private draft');
  fireEvent.click(screen.getByLabelText('Save for now'));
  requestJson.mockResolvedValueOnce({});
  fireEvent.click(button);
  await screen.findByRole('alert');
  expect(reportDraft).toHaveBeenLastCalledWith('recommendation', true);
  requestJson.mockResolvedValueOnce({ success: true, recommendation: { recommendation: 'save', reason: null, notes: '' } });
  fireEvent.click(button);
  await screen.findByText('Saved just now');
  expect(reportDraft).toHaveBeenLastCalledWith('recommendation', false);
  fireEvent.click(screen.getByLabelText('Triage'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: OTHER_TRIAGE_REASON } });
  expect(screen.getByRole('textbox')).toHaveValue('');
});

test('preview is read-only even for the lead', async () => {
  requestJson.mockResolvedValueOnce(record());
  render(<TriageRecommendation requestId="request" previewReadOnly />);
  await screen.findByText('No recommendation yet');
  expect(screen.queryByRole('radio')).toBeNull();
});

test('Discard abandons even a hidden Other draft', async () => {
  requestJson.mockResolvedValueOnce(record({ recommendation: { recommendation: 'save' } }));
  render(<TriageRecommendation requestId="request" />);
  fireEvent.click(await screen.findByLabelText('Triage'));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: OTHER_TRIAGE_REASON } });
  fireEvent.change(screen.getByLabelText('Other rationale'), { target: { value: 'Discard me' } });
  fireEvent.click(screen.getByLabelText('Save for now'));
  fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
  expect(screen.queryByText('Unsaved changes')).toBeNull();
  fireEvent.click(screen.getByLabelText('Triage'));
  expect(screen.getByRole('combobox')).toHaveValue('');
});

test('the card says the task first: what to do before a recommendation, until when after one', async () => {
  requestJson.mockResolvedValueOnce(record());
  const view = render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  expect(await screen.findByRole('heading', { name: 'Your recommendation' })).toBeInTheDocument();
  expect(screen.getByText('Read the proposal, then recommend Save for now or Triage before the next triage meeting.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('radio', { name: 'Save for now' }));
  expect(screen.getByRole('button', { name: 'Save recommendation' })).toHaveTextContent('Save recommendation');
  view.unmount();
  requestJson.mockResolvedValueOnce(record({ recommendation: { recommendation: 'save', reason: null, notes: '', updatedAt: '2026-12-10T01:30:00Z' } }));
  render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  expect(await screen.findByText('You can change this until a triage meeting confirms it.')).toBeInTheDocument();
});

test('a non-lead reads "Lead PD recommendation" and who recommends, first', async () => {
  requestJson.mockResolvedValueOnce(record({ canRecommend: false }));
  render(<TriageRecommendation requestId="request" onSaved={onSaved} />);
  expect(await screen.findByRole('heading', { name: 'Lead PD recommendation' })).toBeInTheDocument();
  expect(screen.getByText('Only the lead Program Director can recommend. A triage meeting decides.')).toBeInTheDocument();
});

test.each([[true, 'Your'], [false, 'Alex Lee’s'], [undefined, 'Lead PD']])('after a decision the prior recommendation identifies the lead (%s)', async (viewerIsLead, label) => {
  requestJson.mockResolvedValue(record({ canRecommend: false, decided: 'Not Scored', viewerIsLead, leadName: 'Alex Lee', recommendation: { recommendation: 'save' } }));
  render(<TriageRecommendation requestId="request" step />);
  expect(await screen.findByRole('heading', { name: new RegExp(label + ' recommendation before the meeting') })).toBeVisible();
});

test('a meeting decision during editing preserves the draft and prevents another stale save', async () => {
  requestJson.mockResolvedValueOnce(record());
  render(<TriageRecommendation step requestId="request" />);
  const keep = await screen.findByRole('radio', { name: 'Save for now' });
  fireEvent.click(keep);
  requestJson.mockRejectedValueOnce(Object.assign(new Error('Decision recorded.'), { status: 409 }))
    .mockResolvedValueOnce(record({ canRecommend: false, decided: 'Not Scored' }));
  const save = screen.getByRole('button', { name: 'Save recommendation' });
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('Decision recorded. Your edits are still here.');
  expect(keep).toBeChecked();
  expect(save).toBeDisabled();
});

test('a failed initial read can be retried in place', async () => {
  requestJson.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce(record());
  render(<TriageRecommendation step requestId="request" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('radio', { name: 'Triage' })).toBeVisible();
});

test('a temporary close permits a manual retry with the original Other notes intact', async () => {
  requestJson.mockResolvedValueOnce(record());
  render(<TriageRecommendation step requestId="request" />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Triage' }));
  fireEvent.change(screen.getByRole('combobox'), { target: { value: OTHER_TRIAGE_REASON } });
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Keep this draft' } });
  requestJson.mockRejectedValueOnce(Object.assign(new Error('Closing'), { status: 409 }))
    .mockResolvedValueOnce(record());
  const save = screen.getByRole('button', { name: 'Save recommendation' });
  fireEvent.click(save);
  expect(await screen.findByRole('alert')).toHaveTextContent('Try saving again');
  expect(screen.getByRole('textbox')).toHaveValue('Keep this draft');
  expect(save).toBeEnabled();
  expect(posts()).toHaveLength(1);
  requestJson.mockResolvedValueOnce({ success: true, recommendation: {
    recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'Keep this draft',
  } });
  fireEvent.click(save);
  expect(await screen.findByRole('button', { name: 'Change' })).toBeVisible();
  expect(posts()[1][1].body.notes).toBe('Keep this draft');
});
