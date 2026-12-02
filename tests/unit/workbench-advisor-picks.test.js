/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import AdvisorPicks from '../../shared/components/workbench/AdvisorPicks';
import { requestJson } from '../../shared/utils/api-request';
jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));

const picks = (overrides = {}) => ({
  success: true,
  scored: true,
  advisors: [
    { rosterId: 7, name: 'Edward Stolper', roleType: 'Board', picked: false, pickedBy: null, pickedAt: null },
    { rosterId: 8, name: 'Kelsey Martin', roleType: 'Board', picked: true, pickedBy: 'Pat Director', pickedAt: '2026-12-01T18:00:00.000Z' },
    { rosterId: 9, name: 'Ada Consultant', roleType: 'Consultant', picked: false, pickedBy: null, pickedAt: null },
  ],
  ...overrides,
});
beforeEach(() => { jest.resetAllMocks(); });

it('shows one checkbox per advisor and saves a tick on its own', async () => {
  requestJson.mockResolvedValueOnce(picks());
  render(<AdvisorPicks requestId="request" />);
  const stolper = await screen.findByRole('checkbox', { name: 'Edward Stolper' });
  expect(stolper).not.toBeChecked();
  expect(screen.getByRole('checkbox', { name: 'Kelsey Martin' })).toBeChecked();
  expect(requestJson).toHaveBeenCalledWith('/api/workbench/proposal-lists?requestId=request');

  requestJson.mockResolvedValueOnce(picks({ advisors: [
    { rosterId: 7, name: 'Edward Stolper', roleType: 'Board', picked: true, pickedBy: 'Pat Director', pickedAt: '2026-12-01T18:00:00.000Z' },
    { rosterId: 8, name: 'Kelsey Martin', roleType: 'Board', picked: true, pickedBy: 'Pat Director', pickedAt: '2026-12-01T18:00:00.000Z' },
  ] }));
  fireEvent.click(stolper);
  await waitFor(() => expect(screen.getByRole('checkbox', { name: 'Edward Stolper' })).toBeChecked());
  expect(requestJson).toHaveBeenLastCalledWith('/api/workbench/proposal-lists', {
    method: 'POST', body: { action: 'pick', requestId: 'request', rosterId: 7, picked: true },
    fallbackMessage: 'Could not save that advisor.',
  });
});

it('shows Board members and consultants at any stage, with who asked and when', async () => {
  requestJson.mockResolvedValueOnce(picks({ scored: false }));
  render(<AdvisorPicks requestId="request" />);
  expect(await screen.findByRole('heading', { name: 'Board members' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Consultants' })).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Ada Consultant' })).not.toBeChecked();
  expect(screen.getByText(/Asked by Pat Director on Dec 1, 2026/)).toBeInTheDocument();
});

it('renders nothing where proposal lists are off', async () => {
  requestJson.mockRejectedValueOnce(Object.assign(new Error('off'), { status: 503 }));
  const { container } = render(<AdvisorPicks requestId="request" />);
  await waitFor(() => expect(container).toBeEmptyDOMElement());
});

it('shows a save failure and keeps the saved ticks', async () => {
  requestJson.mockResolvedValueOnce(picks())
    .mockRejectedValueOnce(Object.assign(new Error('That person is not offered as an advisor.'), { status: 409 }));
  render(<AdvisorPicks requestId="request" />);
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Edward Stolper' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('not offered as an advisor');
  expect(screen.getByRole('checkbox', { name: 'Edward Stolper' })).not.toBeChecked();
});

it('disables the ticks on a read-only preview', async () => {
  requestJson.mockResolvedValueOnce(picks({ readOnly: true }));
  render(<AdvisorPicks requestId="request" />);
  expect(await screen.findByRole('checkbox', { name: 'Edward Stolper' })).toBeDisabled();
});
