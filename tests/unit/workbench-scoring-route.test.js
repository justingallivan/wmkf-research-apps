/** @jest-environment node */

import handler from '../../pages/api/workbench/scoring';
import { requireAppAccess } from '../../lib/utils/auth';
import { saveChairsRecommendation } from '../../lib/services/workbench/scoring-service';

jest.mock('../../lib/utils/auth', () => ({
  requireAppAccess: jest.fn(),
  actorRefFromSession: (session) => session.actor,
}));
jest.mock('../../lib/dataverse/core/context', () => ({
  withDalContext: (_name, fn) => fn(),
}));
jest.mock('../../lib/services/workbench/scoring-service', () => ({
  saveChairsRecommendation: jest.fn(),
}));

const requestId = '11111111-1111-4111-8111-111111111111';
const callerSystemId = '22222222-2222-4222-8222-222222222222';
const body = { requestId, decision: 'yes', version: 'W/"123"' };

function response() {
  const res = { status: jest.fn(), json: jest.fn() };
  res.status.mockReturnValue(res);
  return res;
}

beforeEach(() => {
  jest.clearAllMocks();
  requireAppAccess.mockResolvedValue({ profileId: 7, session: { actor: callerSystemId } });
  saveChairsRecommendation.mockResolvedValue({ success: true });
});

// Slice 2b (Q9): a superuser's direct POST cannot set Scored / Not Scored.
test.each([undefined, 'scoring'])('stage %s is refused before any read or write', async (stage) => {
  const res = response();
  await handler({ method: 'POST', body: { ...body, ...(stage && { stage }) } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(saveChairsRecommendation).not.toHaveBeenCalled();
});

test('the recommendation stage dispatches with the authenticated actor', async () => {
  const res = response();
  await handler({ method: 'POST', body: { ...body, stage: 'chairs-recommendation', callerSystemId: 'spoofed' } }, res);
  expect(res.status).toHaveBeenCalledWith(200);
  expect(saveChairsRecommendation).toHaveBeenCalledWith({ ...body, profileId: 7, callerSystemId });
});

test('an unknown stage does not fall back to a scoring save', async () => {
  const res = response();
  await handler({ method: 'POST', body: { ...body, stage: 'final' } }, res);
  expect(res.status).toHaveBeenCalledWith(400);
  expect(saveChairsRecommendation).not.toHaveBeenCalled();
});
