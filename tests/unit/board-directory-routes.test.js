/** @jest-environment node */
import staff from '../../pages/api/workbench/board-directory';
import external from '../../pages/api/external/proposal-list/directory/[token]';
import { requireAppAccess } from '../../lib/utils/auth';
import { manageDirectory } from '../../lib/services/board-directory/staff';
import { verifyBoardDirectoryToken, directoryDocument, publicDirectory } from '../../lib/services/board-directory/access';
import { checkRateLimit } from '../../lib/external/rate-limit';

jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_, fn) => fn() }));
jest.mock('../../lib/services/board-directory/staff', () => ({manageDirectory:jest.fn()}));
jest.mock('../../lib/services/board-directory/access', () => ({
  verifyBoardDirectoryToken:jest.fn(), directoryDocument:jest.fn(), publicDirectory:jest.fn(),
}));
jest.mock('../../lib/external/rate-limit', () => ({checkRateLimit:jest.fn(),recordTokenOutcome:jest.fn()}));
const response = () => ({ status:jest.fn().mockReturnThis(), json:jest.fn(), send:jest.fn(), setHeader:jest.fn(), end:jest.fn() });
beforeEach(() => { jest.resetAllMocks(); checkRateLimit.mockResolvedValue({ok:true}); });

test('publication uses the session actor and cannot proceed without app access', async () => {
  const req = {method:'POST',headers:{'content-type':'application/json'},body:{action:'check',actor:'ignored'}};
  await staff(req,response());
  expect(manageDirectory).not.toHaveBeenCalled();
  requireAppAccess.mockResolvedValue({session:{user:{dynamicsSystemuserId:'staff'}}});
  await staff(req,response());
  expect(requireAppAccess).toHaveBeenCalledWith(req,expect.anything(),'reviewers');
  expect(manageDirectory).toHaveBeenCalledWith('staff',req.body);
});

test('rate limit and revocation apply before either document or metadata access', async () => {
  const req = {method:'GET',query:{token:'test', request:'123'}};
  const res = response();
  checkRateLimit.mockResolvedValueOnce({ok:false,retryAfterSeconds:30});
  await external(req,res);
  expect(res.status).toHaveBeenCalledWith(429);
  expect(verifyBoardDirectoryToken).not.toHaveBeenCalled();
  verifyBoardDirectoryToken.mockResolvedValue(null);
  await external(req,res);
  await external({...req,query:{token:'test'}},res);
  expect(res.status).toHaveBeenCalledWith(401);
  expect(directoryDocument).not.toHaveBeenCalled();
  expect(publicDirectory).not.toHaveBeenCalled();
  expect(res.setHeader).toHaveBeenCalledWith('Cache-Control','private, no-store');
});

test('a PDF is requested only from the verified edition and sent inline', async () => {
  const res = response();
  const link = {id:'one'};
  verifyBoardDirectoryToken.mockResolvedValue(link);
  directoryDocument.mockResolvedValue({buffer: Buffer.from('%PDF-test')});
  await external({method:'GET',query:{token:'test',request:'123',path:'ignored'}},res);
  expect(directoryDocument).toHaveBeenCalledWith(link,'123');
  expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition','inline; filename="Proposal-123.pdf"');
  expect(res.status).toHaveBeenCalledWith(200);
});
