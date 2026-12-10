/** @jest-environment jsdom */
/**
 * PD Notes on triage meeting cards (docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md),
 * with the real drag library: the caret shows only when the server says PD Notes
 * are ready, opens and loads on click, keeps a draft across a regroup, typing in
 * the editor never starts a drag (the grip still does), a read-only preview
 * cannot save, and a request that leaves the meeting with an unsaved draft is
 * kept for copying.
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import TriageMeeting from '../../shared/components/workbench/TriageMeeting';
import { requestEnvelope, requestJson } from '../../shared/utils/api-request';
import { TRIAGE_RECOMMENDATION_REASONS } from '../../shared/config/triageRecommendationReasons';

jest.mock('../../shared/utils/api-request', () => ({ requestEnvelope: jest.fn(), requestJson: jest.fn() }));

const row = (n, over = {}) => ({
  requestId: `id-${n}`, requestNumber: `100${n}`, title: `Proposal ${n}`, institution: 'Uni', primaryField: `Field ${n}`,
  leadPd: 'Lead', band: 'bubble', reason: null, notes: '', noRecommendation: false, recommendationChanged: false,
  recommendedReason: null, recommendedNotes: '', scored: false, countsAsOrdinary: true, closeScope: 'real', ...over,
});

function meeting(over = {}) {
  return { ok: true, status: 200, error: null, data: {
    cycleCode: 'J27', version: '1::', driver: { id: 'me', name: 'Driver' }, isDriver: true,
    reasons: TRIAGE_RECOMMENDATION_REASONS, notesMaxLength: 2000, readOnly: false, pdNotesReady: true,
    rows: [row(1), row(2)], ...over,
  } };
}

beforeEach(() => {
  jest.resetAllMocks();
  requestJson.mockResolvedValue({ notes: '<p>Saved.</p>', notesHash: 'a'.repeat(64) });
  // The drag library reports setup problems through the console; this file only checks behaviour.
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { jest.restoreAllMocks(); });

async function typeInto(box, text) {
  fireEvent.focus(box);
  fireEvent.paste(box, { clipboardData: { getData: (type) => (type === 'text/plain' ? text : ''), types: ['text/plain'], files: [] } });
}

test('no caret when the server says PD Notes are not ready', async () => {
  requestEnvelope.mockResolvedValue(meeting({ pdNotesReady: false }));
  render(<TriageMeeting cycleCode="J27" />);
  expect(await screen.findByText('Proposal 1')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^PD Notes/ })).toBeNull();
  expect(requestJson).not.toHaveBeenCalled();
});

test('closed by default; opening loads that request only', async () => {
  requestEnvelope.mockResolvedValue(meeting());
  render(<TriageMeeting cycleCode="J27" />);
  const carets = await screen.findAllByRole('button', { name: /^PD Notes/ });
  expect(carets).toHaveLength(2);
  expect(carets[0]).toHaveAttribute('aria-expanded', 'false');
  expect(requestJson).not.toHaveBeenCalled();
  fireEvent.click(carets[0]);
  expect(await screen.findByRole('textbox')).toBeInTheDocument();
  expect(requestJson).toHaveBeenCalledTimes(1);
  expect(requestJson.mock.calls[0][0]).toBe('/api/workbench/pd-notes?requestId=id-1');
});

test('typing Space and arrows in the editor never lifts the card; the grip still does', async () => {
  requestEnvelope.mockResolvedValue(meeting());
  render(<TriageMeeting cycleCode="J27" />);
  fireEvent.click((await screen.findAllByRole('button', { name: /^PD Notes/ }))[0]);
  const editor = await screen.findByRole('textbox');
  editor.focus();
  for (const key of [' ', 'ArrowDown', 'ArrowUp']) {
    fireEvent.keyDown(editor, { key, code: key === ' ' ? 'Space' : key, keyCode: key === ' ' ? 32 : key === 'ArrowDown' ? 40 : 38 });
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(document.body.textContent).not.toMatch(/You have lifted an item/);
  const grip = screen.getByLabelText(/Move 1001, now Bubble/);
  grip.focus();
  fireEvent.keyDown(grip, { key: ' ', code: 'Space', keyCode: 32 });
  await waitFor(() => expect(document.body.textContent).toMatch(/You have lifted an item/));
});

test('a read-only preview shows the notes without a Save button', async () => {
  requestEnvelope.mockResolvedValue(meeting({ readOnly: true }));
  render(<TriageMeeting cycleCode="J27" />);
  fireEvent.click((await screen.findAllByRole('button', { name: /^PD Notes/ }))[0]);
  expect(await screen.findByRole('textbox')).toHaveAttribute('aria-readonly', 'true');
  expect(screen.queryByRole('button', { name: 'Save PD Notes' })).toBeNull();
});

test('a non-driver can open and has a Save button', async () => {
  requestEnvelope.mockResolvedValue(meeting({ isDriver: false }));
  render(<TriageMeeting cycleCode="J27" />);
  fireEvent.click((await screen.findAllByRole('button', { name: /^PD Notes/ }))[0]);
  expect(await screen.findByRole('textbox')).toHaveAttribute('aria-readonly', 'false');
  expect(screen.getByRole('button', { name: 'Save PD Notes' })).toBeInTheDocument();
});

test('the meeting payload is untouched: PD Notes come only from their own route', async () => {
  requestEnvelope.mockResolvedValue(meeting());
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  expect(requestEnvelope.mock.calls.every(([url]) => String(url).startsWith('/api/workbench/triage-meeting'))).toBe(true);
});

test('a draft survives a regroup without a new read, and shows Unsaved notes when closed', async () => {
  requestEnvelope.mockResolvedValue(meeting());
  render(<TriageMeeting cycleCode="J27" />);
  fireEvent.click((await screen.findAllByRole('button', { name: /^PD Notes/ }))[0]);
  await typeInto(await screen.findByRole('textbox'), 'Alice note');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save PD Notes' })).toBeEnabled());
  fireEvent.change(screen.getByLabelText('Group by'), { target: { value: 'leadPd' } });
  expect(await screen.findByRole('textbox')).toHaveTextContent('Alice note');
  expect(requestJson).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getAllByRole('button', { name: /^PD Notes/ })[0]);
  expect(screen.getAllByRole('button', { name: /^PD Notes/ })[0]).toHaveTextContent('Unsaved notes');
});

test('a request that leaves the meeting with an unsaved draft is kept for copying until dismissed', async () => {
  requestEnvelope.mockResolvedValue(meeting());
  const { rerender } = render(<TriageMeeting cycleCode="J27" />);
  fireEvent.click((await screen.findAllByRole('button', { name: /^PD Notes/ }))[0]);
  await typeInto(await screen.findByRole('textbox'), 'Keep me');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Save PD Notes' })).toBeEnabled());
  // The next full load no longer lists request 1001 (a new cycle code forces a full load).
  requestEnvelope.mockResolvedValue(meeting({ rows: [row(2)] }));
  rerender(<TriageMeeting cycleCode="J27 " />);
  const panel = await screen.findByRole('region', { name: 'Unsaved PD Notes' });
  expect(panel).toHaveTextContent('1001');
  expect(panel).toHaveTextContent('Keep me');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByRole('region', { name: 'Unsaved PD Notes' })).toBeNull();
});
