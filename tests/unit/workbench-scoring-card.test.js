/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import ScoringCard from '../../shared/components/workbench/ScoringCard';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';
import { requestJson } from '../../shared/utils/api-request';

jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
jest.mock('../../shared/components/Layout', () => ({
  Card: ({ children }) => <div>{children}</div>,
  Button: ({ children, loading, size, ...props }) => <button {...props}>{children}</button>,
}));

const context = {
  requestId: '11111111-1111-4111-8111-111111111111',
  requestVersion: 'W/"123"',
  phaseIStatus: SCORING_STATUS.yes,
  phaseIStatusLabel: 'Scored',
};
const bodyFor = decision => ({ requestId: context.requestId, decision, version: context.requestVersion, stage: 'chairs-recommendation' });

beforeEach(() => requestJson.mockReset());

// Slice 2b (Q9): the card is the Recommendation to Chairs only; Scored / Not Scored has no editor.
test('offers no Scored / Not Scored choice', () => {
  render(<ScoringCard context={context} canManage refresh={jest.fn()} />);
  expect(screen.queryByRole('combobox', { name: 'Scoring decision' })).toBeNull();
  expect(screen.queryByRole('option', { name: 'Not Scored' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Recommendation to Chairs' })).toBeInTheDocument();
});

test('selecting a recommendation saves once and shows confirmation after the request refreshes', async () => {
  let finishSave;
  let finishRefresh;
  requestJson.mockImplementation(() => new Promise(resolve => { finishSave = resolve; }));
  const refresh = jest.fn(() => new Promise(resolve => { finishRefresh = resolve; }));
  const view = render(<ScoringCard context={context} canManage refresh={refresh} />);
  const select = screen.getByRole('combobox', { name: 'Recommendation' });

  fireEvent.change(select, { target: { value: 'no' } });
  expect(requestJson).toHaveBeenCalledTimes(1);
  expect(requestJson).toHaveBeenCalledWith('/api/workbench/scoring', expect.objectContaining({ method: 'POST', body: bodyFor('no') }));
  expect(select).toHaveValue('no');
  expect(select).toBeDisabled();
  expect(screen.getByRole('status')).toHaveTextContent('Saving Recommendation to Chairs');

  await act(async () => { finishSave({ success: true }); });
  expect(select).toBeDisabled();
  expect(refresh).toHaveBeenCalledTimes(1);
  await act(async () => {
    view.rerender(<ScoringCard context={{ ...context, phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.no, requestVersion: 'W/"124"' }}
      canManage refresh={refresh} />);
    finishRefresh();
  });
  expect(select).toBeEnabled();
  expect(select).toHaveValue('no');
  expect(screen.getByRole('status')).toHaveTextContent('Recommendation saved.');
});

test('a failed save restores the last saved choice and explains the conflict', async () => {
  requestJson.mockRejectedValue(Object.assign(new Error('Changed'), { status: 409 }));
  const refresh = jest.fn().mockResolvedValue(undefined);
  render(<ScoringCard context={{ ...context, phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.yes }} canManage refresh={refresh} />);
  const select = screen.getByRole('combobox', { name: 'Recommendation' });

  await act(async () => { fireEvent.change(select, { target: { value: 'no' } }); });
  expect(select).toHaveValue('yes');
  expect(select).toBeEnabled();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert')).toHaveTextContent('The request changed');
  expect(screen.queryByText('Recommendation saved.')).toBeNull();
});

test('keeps screen uncertainty separate from the saved recommendation', async () => {
  requestJson.mockResolvedValue({ success: true, automaticScreen: 'unconfirmed' });
  render(<ScoringCard context={context} canManage refresh={jest.fn()} automaticIntegrityEnabled />);
  expect(screen.getByText(/schedules an Integrity Screen in the background/)).toBeVisible();
  await act(async () => { fireEvent.change(screen.getByRole('combobox', { name: 'Recommendation' }), { target: { value: 'yes' } }); });
  expect(requestJson).toHaveBeenCalledWith('/api/workbench/scoring', expect.objectContaining({ body: bodyFor('yes') }));
  expect(screen.getByRole('status')).toHaveTextContent('Recommendation saved.');
  expect(screen.getByRole('alert')).toHaveTextContent('automatic Integrity Screen could not be confirmed');
});

test('a read-only card shows the recorded recommendation', () => {
  const view = render(<ScoringCard context={context} canManage={false} refresh={jest.fn()} />);
  expect(screen.getByText('Decision pending')).toBeInTheDocument();
  view.rerender(<ScoringCard context={{ ...context, phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.no }} canManage={false} refresh={jest.fn()} />);
  expect(screen.getByText('Recommended Do Not Invite')).toBeInTheDocument();
  view.rerender(<ScoringCard context={{ ...context, requestVersion: null }} canManage refresh={jest.fn()} />);
  expect(screen.queryByRole('combobox')).toBeNull();
});
