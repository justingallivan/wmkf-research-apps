/** @jest-environment jsdom */
// Renders the meeting with the real drag library (the main test file mocks it),
// so a setup mistake the library reports (a missing handle, a bad droppable) fails here.
import { render, screen } from '@testing-library/react';
import TriageMeeting from '../../shared/components/workbench/TriageMeeting';
import { requestEnvelope } from '../../shared/utils/api-request';
import { TRIAGE_RECOMMENDATION_REASONS } from '../../shared/config/triageRecommendationReasons';

jest.mock('../../shared/utils/api-request', () => ({ requestEnvelope: jest.fn() }));

const row = (n, over = {}) => ({
  requestId: `id-${n}`, requestNumber: `100${n}`, title: `Proposal ${n}`, institution: 'Uni', primaryField: 'Chemistry',
  leadPd: 'Lead', band: 'above', reason: null, notes: '', noRecommendation: false, recommendationChanged: false,
  recommendedReason: null, recommendedNotes: '', scored: false, countsAsOrdinary: true, closeScope: 'real', ...over,
});

test('the driver screen renders with the real drag library and no library complaints', async () => {
  requestEnvelope.mockResolvedValue({ ok: true, status: 200, error: null, data: {
    cycleCode: 'J27', version: '1::', driver: { id: 'me', name: 'Driver' }, isDriver: true,
    reasons: TRIAGE_RECOMMENDATION_REASONS, notesMaxLength: 2000,
    rows: [row(1, { band: 'bubble' }), row(2, { band: 'below', reason: 682090001 })],
  } });
  const error = jest.spyOn(console, 'error').mockImplementation(() => {});
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    render(<TriageMeeting cycleCode="J27" />);
    expect(await screen.findByText('Proposal 1')).toBeInTheDocument();
    expect(screen.getByLabelText(/Move 1001, now Bubble/)).toBeInTheDocument();
    expect(screen.getByText('Drop a card here to move it Above the line.')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(error.mock.calls).toEqual([]);
    expect(warn.mock.calls).toEqual([]);
  } finally {
    error.mockRestore();
    warn.mockRestore();
  }
});
