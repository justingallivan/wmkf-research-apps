/** @jest-environment node */
import handler from '../../pages/api/reviewer-finder/scientific-evidence';
import { requireAppAccess } from '../../lib/utils/auth';
import { loadReviewerEvidence, recordReviewerEvidence } from '../../lib/services/workbench/reviewer-scientific-evidence';
import { ServiceHttpError } from '../../lib/services/service-http-error';

jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn() }));
jest.mock('../../lib/services/workbench/reviewer-scientific-evidence', () => ({
  loadReviewerEvidence: jest.fn(), recordReviewerEvidence: jest.fn(),
}));
const access = { profileId: 7 };
const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), setHeader: jest.fn() };
beforeEach(() => {
  jest.clearAllMocks();
  requireAppAccess.mockResolvedValue(access);
});

test('denied app access never reaches either operation', async () => {
  requireAppAccess.mockResolvedValue(null);
  for (const method of ['GET', 'POST']) await handler({ method }, res);
  expect(loadReviewerEvidence).not.toHaveBeenCalled();
  expect(recordReviewerEvidence).not.toHaveBeenCalled();
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
});

test('uses fresh server identity and keeps conflict details private', async () => {
  const body = { profileId: 99, access: { profileId: 99 } };
  recordReviewerEvidence.mockRejectedValueOnce(new ServiceHttpError('private', { httpStatus: 409 }));
  await handler({ method: 'POST', body }, res);
  expect(recordReviewerEvidence).toHaveBeenCalledWith(access, body);
  expect(res.status).toHaveBeenCalledWith(409);
  expect(JSON.stringify(res.json.mock.calls)).not.toContain('private');
});

test('unsupported methods cannot mutate', async () => {
  await handler({ method: 'DELETE' }, res);
  expect(res.status).toHaveBeenCalledWith(405);
  expect(recordReviewerEvidence).not.toHaveBeenCalled();
});
