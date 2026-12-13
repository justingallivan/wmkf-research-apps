/** @jest-environment node */
import { randomUUID } from 'node:crypto';
import remote from '../../pages/api/external/proposal-mcp';
import staff from '../../pages/api/workbench/proposal-discussion';
import { requireAppAccess } from '../../lib/utils/auth';
import {
  discussionActor,
  discussionConfig,
  verifyProposalToken,
} from '../../lib/services/workbench/discussion/access';
import { admittedRequest, proposalSnapshot } from '../../lib/services/workbench/discussion/document';
import { renderProposalPage } from '../../lib/services/workbench/discussion/render';
import * as store from '../../lib/services/workbench/discussion/store';
jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn() }));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: (_, fn) => fn() }));
jest.mock('../../lib/services/workbench/discussion/access', () => ({
  discussionActor: jest.fn(),
  discussionConfig: jest.fn(),
  verifyProposalToken: jest.fn(),
}));
jest.mock('../../lib/services/workbench/discussion/document', () => ({
  admittedRequest: jest.fn(),
  proposalSnapshot: jest.fn(),
}));
jest.mock('../../lib/services/workbench/discussion/render', () => ({ renderProposalPage: jest.fn() }));
jest.mock('../../lib/services/workbench/discussion/store', () => ({
  begin: jest.fn(),
  current: jest.fn(),
  end: jest.fn(),
  lookup: jest.fn(),
  stage: jest.fn(),
  reservePage: jest.fn(),
  finishPage: jest.fn(),
}));
const reference = randomUUID(),
  requestId = randomUUID(),
  oid = randomUUID(),
  actor = { profile: 7, oid, realm: 'test' };
const origin = 'https://pilot.example.org',
  resource = origin + '/api/external/proposal-mcp';
const config = {
  origin,
  resource,
  issuer: 'https://issuer.example.org',
  scope: resource + '/Proposal.Discuss',
};
async function request(handler, body, overrides = {}) {
  const response = {
    statusCode: 200,
    headers: {},
    setHeader(k, v) {
      this.headers[k] = v;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(data) {
      this.data = data;
    },
    end() {},
  };
  await handler(
    {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json' },
      body,
      query: {},
      ...overrides,
    },
    response,
  );
  return response;
}
const call = (args = { reference, page: 1 }, name = 'wmkf_read_proposal_page') =>
  request(remote, { id: 1, jsonrpc: '2.0', method: 'tools/call', params: { name, arguments: args } });
beforeEach(() => {
  jest.resetAllMocks();
  discussionConfig.mockReturnValue(config);
  requireAppAccess.mockResolvedValue({
    profileId: 7,
    session: { user: { userType: 'staff', azureId: oid } },
  });
  verifyProposalToken.mockResolvedValue(oid);
  discussionActor.mockResolvedValue(actor);
  store.lookup.mockResolvedValue({ request_id: requestId, fingerprint: 'confirmed' });
  store.reservePage.mockResolvedValue(1);
  store.finishPage.mockResolvedValue(true);
  admittedRequest.mockResolvedValue({ requestId });
  proposalSnapshot.mockResolvedValue({ fingerprint: 'confirmed', filename: 'proposal.pdf', buffer: 'pdf' });
  renderProposalPage.mockResolvedValue([{ type: 'text', text: 'page one' }]);
});
test('disabled pilot discloses no challenge or metadata', async () => {
  discussionConfig.mockReturnValue(null);
  for (const overrides of [{}, { method: 'GET', query: { metadata: '1' } }]) {
    const r = await request(remote, {}, overrides);
    expect(r.statusCode).toBe(404);
    expect(r.headers['WWW-Authenticate']).toBeUndefined();
  }
});
test('discovery, challenge, and actor refusal precede any request access', async () => {
  expect((await request(remote, {}, { method: 'GET', query: { metadata: '1' } })).data.resource).toBe(
    resource,
  );
  verifyProposalToken.mockResolvedValueOnce(null);
  expect((await call()).headers['WWW-Authenticate']).toContain(resource + '?metadata=1');
  discussionActor.mockResolvedValueOnce(null);
  expect((await call()).statusCode).toBe(403);
  expect(store.lookup).not.toHaveBeenCalled();
});
test('browser confirmation cannot silently share an updated PDF or cross origins', async () => {
  expect((await request(staff, { requestId, action: 'begin', fingerprint: 'stale' })).statusCode).toBe(409);
  expect(
    (
      await request(
        staff,
        { requestId, action: 'begin', fingerprint: 'confirmed' },
        { headers: { origin: 'https://other.example.org' } },
      )
    ).statusCode,
  ).toBe(403);
  expect(store.begin).not.toHaveBeenCalled();
  store.begin.mockResolvedValue({ reference });
  expect(
    (await request(staff, { requestId, action: 'begin', fingerprint: 'confirmed' })).data.reference,
  ).toBe(reference);
  expect(store.begin).toHaveBeenCalledWith(actor, requestId, 'confirmed');
});
test('staff can revoke a discussion after phase admission closes', async () => {
  admittedRequest.mockResolvedValue(null);
  store.end.mockResolvedValue(true);
  expect((await request(staff, { action: 'end', reference, requestId })).data.ended).toBe(true);
  expect(store.end).toHaveBeenCalledWith(actor, requestId, reference);
});
test('read failures do not authorize drafts, expose internals or break JSON-RPC', async () => {
  proposalSnapshot
    .mockRejectedValueOnce(Error('private path'))
    .mockResolvedValueOnce({ fingerprint: 'changed' });
  renderProposalPage.mockRejectedValueOnce(Error('private path'));
  for (let i = 0; i < 3; i++) {
    const response = await call();
    expect(response.data.result.isError).toBe(true);
    expect(JSON.stringify(response.data)).not.toContain('private path');
    expect(store.finishPage).toHaveBeenLastCalledWith(actor, reference, 1, false);
  }
  expect((await call()).data.result.content[0].text).toBe('page one');
  store.finishPage.mockResolvedValueOnce(false);
  expect((await call()).data.result.isError).toBe(true);
});
test('draft tool rejects extra identity, oversized, control and unknown inputs', async () => {
  const name = 'wmkf_return_draft';
  for (const args of [
    { reference, notes: 'hello', profile: 7 },
    { reference, notes: '\u202e' },
    { reference, notes: 'x'.repeat(6001) },
    { reference, notes: ' ' },
  ])
    expect((await call(args, name)).data.result.isError).toBe(true);
  expect((await call({ reference, notes: 'text' }, 'other')).data.result.isError).toBe(true);
  expect(store.stage).not.toHaveBeenCalled();
  store.stage.mockResolvedValue(true);
  await call({ reference, notes: 'draft' }, name);
  expect(store.stage).toHaveBeenCalledWith(actor, reference, 'draft');
});
