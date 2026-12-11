import useRequestLeaveGuard, { leaveMessage } from '../../shared/components/workbench/useRequestLeaveGuard';
import useDistributionUnsavedChanges from '../../shared/components/workbench/useDistributionUnsavedChanges';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import RequestNarrativesCard from '../../shared/components/workbench/RequestNarrativesCard';
import { useRouter } from 'next/router';
import { requestJson } from '../../shared/utils/api-request';
jest.mock('next/router', () => ({ useRouter: jest.fn() }));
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
jest.mock('../../shared/components/Layout', () => ({
  Card: ({ children }) => <div>{children}</div>,
  Button: ({ children, loading, variant, ...props }) => <button {...props}>{children}</button>,
}));
const record = { success: true, requestId: 'a', canEdit: true, version: 'W/"1"', lay_abstract: 'External abstract', initial_assessment: 'Existing human assessment' };
beforeEach(() => { jest.resetAllMocks(); useRouter.mockReturnValue({ events: { on: jest.fn(), off: jest.fn(), emit: jest.fn() }, beforePopState: jest.fn() }); requestJson.mockResolvedValue(record); });
test('loading/rendering and typing never auto-save; explicit save patches only edited field', async () => {
  render(<RequestNarrativesCard requestId="a" />);
  const box = await screen.findByLabelText('Executive Summary');
  fireEvent.change(box, { target: { value: '<p>Human revision</p>' } });
  expect(requestJson).toHaveBeenCalledTimes(1);
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...record, version: 'W/"2"', lay_abstract: '<p>Human revision</p>' });
  fireEvent.click(screen.getByText('Save request text'));
  await waitFor(() => expect(requestJson).toHaveBeenCalledTimes(3));
  expect(requestJson.mock.calls[1][1]).toEqual({ method: 'PATCH', body: { requestId: 'a', version: 'W/"1"', format: 'html-1', changes: { lay_abstract: '<p>Human revision</p>' } } });
  expect(screen.queryByLabelText('Initial Assessment')).not.toBeInTheDocument();
});
test('conflict preserves draft and disables another save until deliberate reload', async () => {
  render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Executive Summary'), { target: { value: 'Keep draft' } });
  requestJson.mockRejectedValueOnce(Object.assign(new Error('The request changed.'), { status: 409 }));
  fireEvent.click(screen.getByText('Save request text'));
  expect(await screen.findByRole('alert')).toHaveTextContent('The request changed.');
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('Keep draft');
  expect(screen.getByLabelText('Executive Summary')).not.toBeDisabled();
  expect(screen.getByLabelText('Executive Summary')).toHaveAttribute('readonly');
  expect(screen.getByText('Save request text')).toBeDisabled();
});
test('save success with failed readback is reported as saved; draft survives', async () => {
  render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Executive Summary'), { target: { value: 'Saved revision' } });
  requestJson.mockResolvedValueOnce({ success: true }).mockRejectedValueOnce(new Error('offline'));
  fireEvent.click(screen.getByText('Save request text'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Saved, but');
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('Saved revision');
  expect(screen.getByText('Save request text')).toBeDisabled();
});
test('late response for previous request cannot replace new request content', async () => {
  let resolveOld;
  requestJson.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
  const view = render(<RequestNarrativesCard requestId="a" />);
  requestJson.mockResolvedValueOnce({ ...record, requestId: 'b', lay_abstract: 'Request B' });
  view.rerender(<RequestNarrativesCard requestId="b" />);
  expect(await screen.findByLabelText('Executive Summary')).toHaveValue('Request B');
  await act(async () => resolveOld(record));
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('Request B');
});
test('late save does not reload the prior request after navigation', async () => {
  let resolveSave;
  const view = render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Executive Summary'), { target: { value: 'A edit' } });
  requestJson.mockImplementationOnce(() => new Promise(resolve => { resolveSave = resolve; }));
  fireEvent.click(screen.getByText('Save request text'));
  requestJson.mockResolvedValueOnce({ ...record, requestId: 'b', lay_abstract: 'B text' });
  view.rerender(<RequestNarrativesCard requestId="b" />);
  expect(await screen.findByLabelText('Executive Summary')).toHaveValue('B text');
  await act(async () => resolveSave({ success: true }));
  expect(requestJson).toHaveBeenCalledTimes(3);
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('B text');
});
test('read-only user sees plain text without a save button', async () => {
  requestJson.mockResolvedValueOnce({ ...record, canEdit: false, lay_abstract: '<script>plain</script>' });
  render(<RequestNarrativesCard requestId="a" />);
  expect(await screen.findByText('<script>plain</script>')).toBeInTheDocument();
  expect(screen.queryByText('Save request text')).not.toBeInTheDocument();
});

test('tab navigation asks before discarding a dirty draft and cancels when declined', async () => {
  function Guard({ recovery = false }) {
    useRequestLeaveGuard('a', ({ tab }) => ({ activeTab: tab || 'overview' }));
    useDistributionUnsavedChanges(recovery, recovery);
    return null;
  }
  const handlers = {};
  const router = { events: { on: jest.fn((name, fn) => { handlers[name] = fn; }), off: jest.fn(), emit: jest.fn() }, beforePopState: jest.fn() };
  useRouter.mockReturnValue(router);
  window.history.replaceState({}, '', '/workbench/a');
  const guard = render(<Guard />);
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Executive Summary'), { target: { value: 'Unsaved long draft' } });
  expect(() => handlers.routeChangeStart('/workbench/a?tab=proposal', { shallow: true })).toThrow('Unsaved request changes');
  expect(window.location.pathname + window.location.search).toBe('/workbench/a');
  handlers.routeChangeStart('/workbench/a?tab=overview');
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(confirm).toHaveBeenLastCalledWith('Discard your unsaved request text?');
  expect(confirm).toHaveBeenCalled();
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('Unsaved long draft');
  expect(router.events.emit).toHaveBeenCalledWith('routeChangeError', expect.objectContaining({ cancelled: true }), '/workbench/a?tab=proposal', { shallow: true });
  guard.rerender(<Guard recovery />);
  expect(leaveMessage(null)).toContain('Reconcile the original email');
  expect(() => handlers.routeChangeStart('/workbench')).toThrow();
  expect(confirm).toHaveBeenLastCalledWith(expect.stringContaining('Reconcile the original email'));
  confirm.mockReturnValue(true);
  expect(() => handlers.routeChangeStart('/workbench/a?tab=proposal', { shallow: true })).not.toThrow();
  confirm.mockRestore();
});

test('dirty reload is explicit and preserves draft when declined', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Executive Summary'), { target: { value: 'Unsaved draft' } });
  fireEvent.click(screen.getByText('Reload saved text'));
  expect(requestJson).toHaveBeenCalledTimes(1);
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('Unsaved draft');
  confirm.mockReturnValue(true);
  requestJson.mockResolvedValueOnce({ ...record, lay_abstract: 'Fresh saved text' });
  fireEvent.click(screen.getByText('Reload saved text'));
  await waitFor(() => expect(screen.getByLabelText('Executive Summary')).toHaveValue('Fresh saved text'));
  confirm.mockRestore();
});

test('read-first mode shows saved text, edits on request, and returns to text after a save', async () => {
  render(<RequestNarrativesCard requestId="a" readFirst />);
  expect(await screen.findByText('External abstract')).toBeInTheDocument();
  expect(screen.queryByLabelText('Executive Summary')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Executive Summary' }));
  fireEvent.change(screen.getByLabelText('Executive Summary'), { target: { value: 'New summary' } });
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...record, version: 'W/"2"', lay_abstract: 'New summary' });
  fireEvent.click(screen.getByText('Save request text'));
  await waitFor(() => expect(requestJson).toHaveBeenCalledTimes(3));
  expect(await screen.findByText('New summary')).toBeInTheDocument();
  expect(screen.queryByLabelText('Executive Summary')).not.toBeInTheDocument();
  expect(screen.getByText('Saved.')).toBeInTheDocument();
});

test('read-first cancel asks before discarding a draft and reloads the saved text', async () => {
  const confirm = jest.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  render(<RequestNarrativesCard requestId="a" readFirst />);
  fireEvent.click(await screen.findByRole('button', { name: 'Edit Executive Summary' }));
  fireEvent.change(screen.getByLabelText('Executive Summary'), { target: { value: 'Draft' } });
  fireEvent.click(screen.getByText('Cancel'));
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('Draft');
  fireEvent.click(screen.getByText('Cancel'));
  expect(await screen.findByText('External abstract')).toBeInTheDocument();
  expect(screen.queryByLabelText('Executive Summary')).not.toBeInTheDocument();
  confirm.mockRestore();
});

test('read-first load failure offers a reload that recovers the saved text', async () => {
  requestJson.mockRejectedValueOnce(new Error('Load failed'));
  render(<RequestNarrativesCard requestId="a" readFirst />);
  expect(await screen.findByText('Load failed')).toBeInTheDocument();
  fireEvent.click(screen.getByText('Reload saved text'));
  expect(await screen.findByText('External abstract')).toBeInTheDocument();
});

test('read-first mode offers no Edit button to a read-only user', async () => {
  requestJson.mockResolvedValueOnce({ ...record, canEdit: false });
  render(<RequestNarrativesCard requestId="a" readFirst />);
  expect(await screen.findByText('External abstract')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit Executive Summary' })).not.toBeInTheDocument();
});

// One-page Program Chairs summary (docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md).
const onePage = { ...record, onePage: 'available', methodology: 'Claude methods', personnel: 'PI first' };
test('legacy and out-of-scope requests show only the Executive Summary, with no word counts', async () => {
  requestJson.mockResolvedValue({ ...record, onePage: 'off', methodology: 'should not show' });
  render(<RequestNarrativesCard requestId="a" />);
  await screen.findByLabelText('Executive Summary');
  expect(screen.queryByLabelText('Methodology')).not.toBeInTheDocument();
  expect(screen.queryByText(/words/)).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Executive Summary' })).toBeInTheDocument();
});
test('a one-page request shows three fields in order and saves only the edited one', async () => {
  requestJson.mockResolvedValue(onePage);
  render(<RequestNarrativesCard requestId="a" />);
  expect(await screen.findByRole('heading', { name: 'Summary for the Program Chairs' })).toBeInTheDocument();
  const labels = screen.getAllByRole('textbox').map(box => box.getAttribute('aria-label'));
  expect(labels).toEqual(['Executive Summary', 'Methodology', 'Personnel']);
  // Legacy layout has no Scoring section, so no pointer to it.
  expect(screen.queryByText(/Staff rationale, under Scoring on Initial Assessment/)).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Methodology'), { target: { value: 'PD methods' } });
  requestJson.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ ...onePage, methodology: 'PD methods' });
  fireEvent.click(screen.getByText('Save request text'));
  await waitFor(() => expect(requestJson).toHaveBeenCalledTimes(3));
  expect(requestJson.mock.calls[1][1].body.changes).toEqual({ methodology: 'PD methods' });
});
test('word count turns amber past the target and Save stays enabled', async () => {
  requestJson.mockResolvedValue(onePage);
  render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Methodology'), { target: { value: 'word '.repeat(101) } });
  const count = screen.getByText(/101 of 100 words/);
  expect(count).toHaveClass('text-amber-700');
  expect(count).toHaveTextContent('you can still save');
  expect(screen.getByText('Save request text')).not.toBeDisabled();
  expect(screen.getByText('2 words')).toBeInTheDocument(); // Personnel: no target
});
test('unavailable one-page fields are named, and the Executive Summary still edits', async () => {
  requestJson.mockResolvedValue({ ...record, onePage: 'unavailable' });
  render(<RequestNarrativesCard requestId="a" readFirst />);
  expect(await screen.findByText(/Methodology and Personnel couldn’t be read/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Edit Summary for the Program Chairs' }));
  expect(screen.getByLabelText('Executive Summary')).toBeInTheDocument();
  expect(screen.queryByLabelText('Methodology')).not.toBeInTheDocument();
});
test('read-first one-page view labels each field', async () => {
  requestJson.mockResolvedValue(onePage);
  render(<RequestNarrativesCard requestId="a" readFirst />);
  expect(await screen.findByRole('heading', { name: 'Methodology' })).toBeInTheDocument();
  expect(screen.getByText('Claude methods')).toBeInTheDocument();
  expect(screen.getByText(/Staff rationale, under Scoring on Initial Assessment/)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Personnel' })).toBeInTheDocument();
});

test('earlier cycles show no card at all', async () => {
  requestJson.mockResolvedValue({ ...record, cycleScope: false, onePage: 'off' });
  const { container } = render(<RequestNarrativesCard requestId="a" />);
  await waitFor(() => expect(container).toBeEmptyDOMElement());
  expect(screen.queryByLabelText('Executive Summary')).not.toBeInTheDocument();
});

// Staff text formatting (docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md).
test('saved text displays its formatting, and markup in it stays text', async () => {
  requestJson.mockResolvedValue({ ...onePage, methodology: '*Drosophila* in H~2~O <b>x</b>' });
  render(<RequestNarrativesCard requestId="a" readFirst />);
  const italic = await screen.findByText('Drosophila');
  expect(italic.tagName).toBe('EM');
  expect(screen.getByText('2').tagName).toBe('SUB');
  expect(screen.getByText(/<b>x<\/b>/)).toBeInTheDocument();
  expect(document.querySelector('b')).toBeNull();
});
test('word counts ignore formatting markers', async () => {
  requestJson.mockResolvedValue(onePage);
  render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Methodology'), { target: { value: '**two** *words*' } });
  expect(screen.getByText(/^2 of 100 words/)).toBeInTheDocument();
});
test('Save is blocked over the stored limit, and while formatting can’t be stored', async () => {
  requestJson.mockResolvedValue(onePage);
  render(<RequestNarrativesCard requestId="a" />);
  fireEvent.change(await screen.findByLabelText('Executive Summary'), { target: { value: 'x'.repeat(100001) } });
  expect(screen.getByText('Save request text')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Executive Summary'), { target: { value: 'fine [unstorable]' } });
  expect(screen.getByText('Save request text')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Executive Summary'), { target: { value: 'fine' } });
  expect(screen.getByText('Save request text')).not.toBeDisabled();
  expect(screen.getByLabelText('Executive Summary')).toHaveValue('fine');
});

