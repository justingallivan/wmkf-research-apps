/** @jest-environment jsdom */
import { render, screen, fireEvent } from '@testing-library/react';
import { requestJson } from '../../shared/utils/api-request';
import ScientificEvidence from '../../shared/components/reviewers/ScientificEvidence';

jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
const target = { requestId: 'R', reviewerId: 'P', suggestionId: 'S' };
const paper = { source: 'D26', sourceReceipt: 'archive', workId: 'pmid:123', title: 'Study', authors: ['A', 'B'], year: 2025 };
const empty = { bindingHash: 'version', works: [], suggestions: [] };
beforeEach(() => requestJson.mockReset());

test('previous papers require a fresh confirmation and a successful reload', async () => {
  requestJson.mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...empty, suggestions: [paper] })
    .mockResolvedValueOnce({ revision: 1 }).mockResolvedValueOnce({ ...empty, works: [
      { workId: paper.workId, revision: 1, status: 'confirmed', publication: paper },
    ] });
  render(<ScientificEvidence target={target} />);
  fireEvent.click(screen.getByText(/Scientific evidence/));
  fireEvent.click(await screen.findByText('Check earlier cycles'));
  fireEvent.click(await screen.findByText('Review attribution'));
  expect(screen.getByLabelText('Title')).toHaveValue('Study');
  expect(requestJson).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByLabelText(/How did/), { target: { value: 'Author record' } });
  fireEvent.click(screen.getByText('Confirm work'));
  expect(await screen.findByText(/confirmed · revision 1/)).toBeVisible();
  expect(requestJson.mock.calls[2][1].body).toEqual({ ...target, bindingHash: 'version', sourceReceipt: 'archive', workId: 'pmid:123',
    decision: 'confirmed', expectedRevision: 0, publication: {
      title: 'Study', year: 2025, authors: ['A', 'B'], attribution: 'Author record', abstract: '', abstractPermitted: false,
    } });
});

test('read only users cannot confirm work and switching candidates aborts the previous read', async () => {
  requestJson.mockResolvedValueOnce(empty).mockReturnValueOnce(new Promise(() => {}));
  const { rerender } = render(<ScientificEvidence disabled key="a" target={target} />);
  fireEvent.click(screen.getByText(/Scientific evidence/));
  expect(await screen.findByText(/No confirmed/)).toBeVisible();
  expect(screen.queryByText('Add work')).toBeNull();
  fireEvent.click(screen.getByText(/Scientific evidence/));
  fireEvent.click(screen.getByText(/Scientific evidence/));
  rerender(<ScientificEvidence disabled key="b" target={{ ...target, reviewerId: 'other' }} />);
  expect(requestJson.mock.calls[1][1].signal.aborted).toBe(true);
});

test('an incomplete scan leaves a retry and does not claim the archive is empty', async () => {
  requestJson.mockResolvedValueOnce(empty).mockResolvedValueOnce({ ...empty, historyIncomplete: true });
  render(<ScientificEvidence target={target} />);
  fireEvent.click(screen.getByText(/Scientific evidence/));
  fireEvent.click(await screen.findByText('Check earlier cycles'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/checked in part/);
  expect(screen.queryByText(/No additional D26/)).toBeNull();
  expect(screen.getByText('Check earlier cycles')).toBeEnabled();
});

test('fit has separate read-only, failure and unassessed states', async () => {
  const view = { confirmed: true, canEdit: false, packet: [], priorCells: [], cells: [],
    proposal: { title: 'Frozen test', areas: [{ role: 1, label: 'Transport' }] } };
  requestJson.mockResolvedValueOnce({ ...empty, fitAvailable: true }).mockResolvedValueOnce(view)
    .mockRejectedValueOnce({ status: 409 });
  render(<ScientificEvidence target={target} />);
  fireEvent.click(screen.getByText(/Scientific evidence/));
  fireEvent.click(await screen.findByText('Review frozen example'));
  expect(await screen.findByText('Not assessed')).toBeVisible();
  expect(screen.queryByText('Assess all specialties')).toBeNull();
  fireEvent.click(screen.getByText('Reload fit'));
  expect(await screen.findByRole('alert')).toHaveTextContent(/changed/);
  expect(screen.queryByText('Not assessed')).toBeNull();
});

test('a PD change needs evidence and shows the original assessment alongside the correction', async () => {
  const cell = { role: 1, fit: 'Insufficient evidence', citations: [], reason: 'Too little information' };
  const view = { confirmed: true, canEdit: true, packet: [{ ...paper, id: paper.workId }], cells: [cell],
    inputHash: 'frozen', revision: 1, labels: ['Strong', 'Supporting', 'Insufficient evidence', 'No match'],
    proposal: { title: 'Frozen test', areas: [{ role: 1, label: 'Transport' }] } };
  const override = { fit: 'Supporting', reason: 'Related work', citations: [paper.workId] };
  requestJson.mockResolvedValueOnce({ ...empty, fitAvailable: true }).mockResolvedValueOnce(view)
    .mockResolvedValueOnce({ revision: 2 }).mockResolvedValueOnce({ ...view, cells: [{ ...cell, override }] });
  render(<ScientificEvidence target={target} />);
  fireEvent.click(screen.getByText(/Scientific evidence/));
  fireEvent.click(await screen.findByText('Review frozen example'));
  fireEvent.click(await screen.findByText('Edit fit'));
  fireEvent.change(screen.getByLabelText(/PD rating/), { target: { value: 'Supporting' } });
  fireEvent.change(screen.getByLabelText(/Reason for change/), { target: { value: 'Related work' } });
  fireEvent.click(screen.getByText('Save PD rating'));
  expect(screen.getByRole('alert')).toHaveTextContent(/Select at least/);
  expect(requestJson).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByLabelText('Study'));
  fireEvent.click(screen.getByText('Save PD rating'));
  expect(await screen.findByText(/Original · Insufficient/)).toBeVisible();
  expect(screen.getByText(/PD evidence · Study/)).toBeVisible();
  expect(requestJson.mock.calls[2][1].body).toMatchObject({
    ...target, ...override, role: 1, view: 'fit', action: 'override', inputHash: 'frozen', expectedRevision: 1,
  });
});
