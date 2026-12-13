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
  expect(await screen.findByRole('alert')).toHaveTextContent('The advisor list may have changed');
  expect(screen.getByRole('alert')).not.toHaveTextContent('not offered as an advisor');
  requestJson.mockResolvedValueOnce(picks());
  fireEvent.click(screen.getByRole('button', { name: 'Reload list' }));
  expect(await screen.findByRole('checkbox', { name: 'Edward Stolper' })).toBeEnabled();
  expect(requestJson.mock.calls.at(-1)[0]).toContain('?requestId=request');
  expect(screen.getByRole('checkbox', { name: 'Edward Stolper' })).not.toBeChecked();
});

it('disables the ticks on a read-only preview', async () => {
  requestJson.mockResolvedValueOnce(picks({ readOnly: true }));
  render(<AdvisorPicks requestId="request" />);
  expect(await screen.findByRole('checkbox', { name: 'Edward Stolper' })).toBeDisabled();
});

describe('email status beside each tick', () => {
  const ticked = (rosterId, name, email) => ({ rosterId, name, roleType: 'Board', picked: true, pickedBy: 'Pat Director', pickedAt: '2026-12-01T18:00:00.000Z', email });
  it('shows one status per ticked name from the server projection', async () => {
    requestJson.mockResolvedValueOnce(picks({ advisors: [
      ticked(1, 'Waiting Person', { kind: 'ordinary', status: 'new', sentAt: null, noEmail: false }),
      ticked(2, 'Emailed Person', { kind: 'ordinary', status: 'sent', sentAt: '2026-12-02T18:00:00.000Z', noEmail: false }),
      ticked(3, 'Test Person', { kind: 'test', status: 'sent', sentAt: '2026-12-02T18:00:00.000Z', noEmail: false }),
      ticked(4, 'Copied Person', { kind: 'ordinary', status: 'no_record', sentAt: null, noEmail: false }),
      ticked(5, 'Nomail Person', { kind: 'ordinary', status: 'new', sentAt: null, noEmail: true }),
      ticked(6, 'Unknown Person', { kind: 'ordinary', status: 'unclassified', sentAt: null, noEmail: false }),
    ] }));
    render(<AdvisorPicks requestId="request" />);
    expect(await screen.findByText('· Waiting for the CSO')).toBeInTheDocument();
    expect(screen.getByText('· Emailed Dec 2, 2026')).toBeInTheDocument();
    expect(screen.getByText('· Test sent to you Dec 2, 2026')).toBeInTheDocument();
    expect(screen.getByText('· No recorded send')).toBeInTheDocument();
    expect(screen.getByText('· No email on the roster')).toBeInTheDocument();
    expect(screen.getByText(/Cannot tell whether this is a test request/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open in Share Proposals' })).toHaveAttribute('href', '/proposal-lists?tab=advisors');
  });

  it('asks before unticking a name whose link went out; a waiting tick unticks at once', async () => {
    requestJson.mockResolvedValueOnce(picks({ advisors: [
      ticked(1, 'Waiting Person', { kind: 'ordinary', status: 'new', sentAt: null, noEmail: false }),
      ticked(2, 'Emailed Person', { kind: 'ordinary', status: 'sent', sentAt: '2026-12-02T18:00:00.000Z', noEmail: false }),
    ] }));
    render(<AdvisorPicks requestId="request" />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Emailed Person' }));
    expect(screen.getByText('Their link to this proposal stops working.')).toBeInTheDocument();
    expect(requestJson).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Keep' }));
    expect(screen.queryByText('Their link to this proposal stops working.')).not.toBeInTheDocument();
    expect(requestJson).toHaveBeenCalledTimes(1);

    requestJson.mockResolvedValueOnce(picks({ advisors: [] }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Emailed Person' }));
    fireEvent.click(screen.getByRole('button', { name: 'Untick' }));
    await waitFor(() => expect(requestJson).toHaveBeenLastCalledWith('/api/workbench/proposal-lists', expect.objectContaining({
      body: { action: 'pick', requestId: 'request', rosterId: 2, picked: false },
    })));
  });

  it('unticks a waiting name without asking', async () => {
    requestJson.mockResolvedValueOnce(picks({ advisors: [ticked(1, 'Waiting Person', { kind: 'ordinary', status: 'new', sentAt: null, noEmail: false })] }));
    requestJson.mockResolvedValueOnce(picks({ advisors: [] }));
    render(<AdvisorPicks requestId="request" />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Waiting Person' }));
    await waitFor(() => expect(requestJson).toHaveBeenCalledTimes(2));
    expect(screen.queryByText('Their link to this proposal stops working.')).not.toBeInTheDocument();
  });
});
