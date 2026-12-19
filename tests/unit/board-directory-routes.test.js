/** @jest-environment node */
import staff from '../../pages/api/workbench/board-directory';
import external from '../../pages/api/external/proposal-list/directory/[token]';
import { requireAppAccess } from '../../lib/utils/auth';
import { manageDirectory } from '../../lib/services/board-directory/staff';
import { verifyBoardDirectoryToken, directoryDocument, publicDirectory } from '../../lib/services/board-directory/access';
import { checkRateLimit } from '../../lib/external/rate-limit';
import * as email from '../../lib/services/board-directory/email-service';
import { ServiceHttpError } from '../../lib/services/service-http-error';

jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_, fn) => fn() }));
jest.mock('../../lib/services/board-directory/staff', () => ({manageDirectory:jest.fn()}));
jest.mock('../../lib/services/board-directory/access', () => ({
  verifyBoardDirectoryToken:jest.fn(), directoryDocument:jest.fn(), publicDirectory:jest.fn(),
}));
jest.mock('../../lib/services/board-directory/email-service', () => ({
  directoryEmailStatus:jest.fn(), getDirectoryEmailTemplate:jest.fn(), markDirectoryEmailSent:jest.fn(), markDirectoryLinkSentByHand:jest.fn(),
  maySendDirectoryEmail:jest.fn(), prepareDirectoryEmail:jest.fn(), saveDirectoryEmailTemplate:jest.fn(), sendDirectoryEmail:jest.fn(),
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

describe('emailing links', () => {
  const session = {profileId:5, session:{user:{dynamicsSystemuserId:'aaaaaaaa-0000-4000-8000-000000000001', azureEmail:'cso@example.org', email:'other@example.org'}}};
  const actor = {systemUserId:'aaaaaaaa-0000-4000-8000-000000000001', azureEmail:'cso@example.org', profileId:5};

  test('email actions use the session actor and the origin the request arrived on, never body identity', async () => {
    requireAppAccess.mockResolvedValue(session);
    email.prepareDirectoryEmail.mockResolvedValue({operationId:'op'});
    const req = {method:'POST',headers:{'content-type':'application/json','x-forwarded-host':'apps.example.org','x-forwarded-proto':'https'},
      body:{action:'prepare-email',cycle:'J27',linkId:'l1',subject:'S',message:'M',actor:{systemUserId:'evil'},requestOrigin:'https://evil.example'}};
    const res = response();
    await staff(req,res);
    expect(email.prepareDirectoryEmail).toHaveBeenCalledWith({linkId:'l1',cycleCode:'J27',kind:'courtesy',subject:'S',message:'M',actor,requestOrigin:'https://apps.example.org'});
    expect(manageDirectory).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('an unconfirmed send answers 202 with its body', async () => {
    requireAppAccess.mockResolvedValue(session);
    email.sendDirectoryEmail.mockRejectedValue(new ServiceHttpError('Waiting', {httpStatus:202, body:{error:'Waiting', code:'directory_email_unconfirmed'}}));
    const res = response();
    await staff({method:'POST',headers:{'content-type':'application/json',host:'localhost:3000'},body:{action:'send-email',operationId:'op',previewHash:'h'}},res);
    expect(email.sendDirectoryEmail).toHaveBeenCalledWith({operationId:'op',previewHash:'h',reconcileOnly:false,actor,requestOrigin:'http://localhost:3000'});
    expect(res.status).toHaveBeenCalledWith(202);
    expect(res.json).toHaveBeenCalledWith({error:'Waiting', code:'directory_email_unconfirmed'});
  });

  test('the overview adds email status and whether this person may send', async () => {
    requireAppAccess.mockResolvedValue(session);
    manageDirectory.mockResolvedValue({edition:null, links:[{id:'l1'},{id:'l2'}]});
    email.directoryEmailStatus.mockResolvedValue({l1:{state:'sent'}});
    email.maySendDirectoryEmail.mockResolvedValue(true);
    const res = response();
    await staff({method:'POST',headers:{'content-type':'application/json'},body:{action:'overview',cycle:'J27'}},res);
    expect(email.directoryEmailStatus).toHaveBeenCalledWith(['l1','l2'], actor);
    expect(email.maySendDirectoryEmail).toHaveBeenCalledWith(actor);
    expect(res.json).toHaveBeenCalledWith({edition:null, links:[{id:'l1'},{id:'l2'}], emailStatus:{l1:{state:'sent'}}, canSend:true});
  });
});
