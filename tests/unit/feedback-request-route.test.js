/** @jest-environment node */
import handler from '../../pages/api/external/proposal-list/feedback/[token]';
import { mintScopedToken } from '../../lib/services/external-token';
import { getSend, listSendItems } from '../../lib/services/proposal-lists/advisor-email-store';
import { assertAdvisorLinkWithinBoardDate } from '../../lib/services/proposal-lists/advisor-link-service';
import { resolveStaffVersionPdf } from '../../lib/services/proposal-lists/list-page-service';

jest.mock('../../lib/services/proposal-lists/advisor-email-store', () => ({ getSend: jest.fn(), listSendItems: jest.fn() }));
jest.mock('../../lib/services/proposal-lists/advisor-link-service', () => ({ assertAdvisorLinkWithinBoardDate: jest.fn() }));
jest.mock('../../lib/services/proposal-lists/list-page-service', () => ({ resolveStaffVersionPdf: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_, run) => run() }));
jest.mock('../../lib/external/rate-limit', () => ({ checkRateLimit: async () => ({ ok: true }), recordTokenOutcome: jest.fn() }));

const original = process.env;
const scope = { roster_id: 7, owner_staff: null, list_kind: 'ordinary', cycle_code: 'J27' };
const item = {
  ...scope, request_id: 'internal', request_number: '1001', feedback_title: 'Study',
  feedback_institution: 'Institute', pick_live: true, expires_at: new Date(Date.now() + 86400000),
};
let token;
beforeEach(async () => {
  jest.clearAllMocks();
  process.env = { ...original, EXTERNAL_LINK_SECRET: 'test-feedback-request-secret-long-enough', PROPOSAL_LIST_SCHEMA_READY: 'on' };
  const subject = '00000000-0000-4000-8000-000000000001';
  const signed = await mintScopedToken({ subject, audience: 'advisor-feedback', ops: ['view_feedback_proposals'], expiresAt: item.expires_at });
  token = signed.jwt;
  getSend.mockResolvedValue({ ...scope, state: 'sent', operation_id: subject, feedback_digest: signed.hash, recipient_name: 'Ada' });
  listSendItems.mockResolvedValue([item, { ...item, request_number: '1002', revoked_at: new Date() },
    { ...item, request_number: '1003', roster_id: 8 }, { ...item, request_number: '1004', pick_live: false },
    { ...item, request_number: '1005', list_kind: 'test', owner_staff: 'other' }]);
  resolveStaffVersionPdf.mockResolvedValue({ buffer: Buffer.from('pdf') });
});
afterEach(() => { process.env = original; });

async function open(request) {
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn(), send: jest.fn(), setHeader: jest.fn() };
  await handler({ method: 'GET', query: { token, request } }, res);
  return res;
}

test('list exposes only public fields and a still-selected document is served by stored identity', async () => {
  const list = await open();
  expect(list.json).toHaveBeenCalledWith(expect.objectContaining({
    items: [{ number: '1001', title: 'Study', institution: 'Institute' }],
  }));
  const pdf = await open('1001');
  expect(pdf.send).toHaveBeenCalledWith(Buffer.from('pdf'));
  expect(resolveStaffVersionPdf).toHaveBeenCalledWith({ requestId: 'internal', requestNumber: '1001', cycleCode: 'J27' });
  expect(assertAdvisorLinkWithinBoardDate).toHaveBeenCalledTimes(2);
});

test.each(['1002', '1003', '1004', '1005', '9999', [['1001', '1002']]])('refuses excluded or ambiguous proposal %s', async request => {
  expect((await open(request)).status).toHaveBeenCalledWith(404);
  expect(resolveStaffVersionPdf).not.toHaveBeenCalled();
});

test('an earlier Board date or mismatched digest denies access', async () => {
  assertAdvisorLinkWithinBoardDate.mockRejectedValueOnce({ httpStatus: 401 });
  expect((await open('1001')).status).toHaveBeenCalledWith(401);
  getSend.mockResolvedValueOnce({ ...scope, state: 'sent', feedback_digest: 'other' });
  expect((await open()).status).toHaveBeenCalledWith(401);
  expect(resolveStaffVersionPdf).not.toHaveBeenCalled();
});
