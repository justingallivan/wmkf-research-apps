/** @jest-environment node */
import { createHash, randomUUID } from 'node:crypto';
import { savedNotesContainDraft } from '../../lib/services/workbench/pd-notes-service';
jest.mock('../../lib/services/workbench/pd-notes-service', () => ({ savedNotesContainDraft: jest.fn() }));
jest.mock('../../lib/utils/workbench-field-readiness', () => ({ pdNotesFieldReady: () => true }));
import remote from '../../pages/api/external/proposal-mcp';
import staff from '../../pages/api/workbench/proposal-discussion';
import { requireAppAccess } from '../../lib/utils/auth';
import {
  discussionActor,
  discussionConfig,
  verifyProposalToken,
} from '../../lib/services/workbench/discussion/access';
import { admittedRequest, proposalSnapshot } from '../../lib/services/workbench/discussion/document';
import { renderProposalPage, renderNarrative } from '../../lib/services/workbench/discussion/render';
import { loadPilot, permitsRequest, withDocumentBudget } from '../../lib/services/workbench/discussion/pilot';
jest.mock('../../lib/services/workbench/discussion/pilot', () => ({
  auditCall: () => mockAudit,
  auditActor: () => 'synthetic',
  loadPilot: jest.fn(),
  permitsRequest: jest.fn(),
  withDocumentBudget: jest.fn(),
}));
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
jest.mock('../../lib/services/workbench/discussion/render', () => ({ renderProposalPage: jest.fn(), renderNarrative: jest.fn() }));
jest.mock('../../lib/services/workbench/discussion/store', () => ({
  linkedRequest: jest.fn(),
  begin: jest.fn(),
  current: jest.fn(),
  markReviewed: jest.fn(),
  end: jest.fn(),
  lookup: jest.fn(),
  stage: jest.fn(),
  reservePage: jest.fn(),
  finishPage: jest.fn(),
}));
const mockAudit = {};
const reference = randomUUID(),
  requestId = randomUUID(),
  oid = randomUUID(),
  actor = { profile: 7, oid, realm: 'test' };
const origin = 'https://pilot.example.org',
  resource = origin + '/api/external/proposal-mcp';
const config = {
  origin,
  resource,
  issuer: 'https://issuer.example.org/v2.0',
  authorizationServer: 'https://issuer.example.org/oauth21/2026-08',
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
  loadPilot.mockImplementation(async (cfg) => cfg);
  permitsRequest.mockResolvedValue(true);
  withDocumentBudget.mockImplementation(async (a, work) => ({ value: await work() }));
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
  proposalSnapshot.mockResolvedValue({ fingerprint: 'confirmed', filename: 'proposal.pdf', buffer: 'pdf', context: { record: {}, claims: {} } });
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
    { reference, notes: 'x'.repeat(32001) },
    { reference, notes: ' ' },
  ])
    expect((await call(args, name)).data.result.isError).toBe(true);
  expect((await call({ reference, notes: 'text' }, 'other')).data.result.isError).toBe(true);
  expect(store.stage).not.toHaveBeenCalled();
  store.stage.mockResolvedValue(true);
  const notes = 'Δ😀x'.repeat(8000);
  await call({ reference, notes }, name);
  expect(store.stage).toHaveBeenCalledWith(actor, reference, notes, undefined);
});

test('metadata separates discovery from issuer and shuts down before authentication', async () => {
  const meta = await request(remote, {}, { method: 'GET', query: { metadata: '1' } });
  expect(meta.data.authorization_servers).toEqual([config.authorizationServer]);
  loadPilot.mockResolvedValue(null);
  expect((await call()).statusCode).toBe(404);
  expect((await request(remote, {}, { method: 'GET', query: { metadata: '1' } })).statusCode).toBe(404);
  expect(verifyProposalToken).not.toHaveBeenCalled();
});
test('request eligibility gates staff and tool calls before Dataverse, including existing references', async () => {
  expect((await request(staff, { requestId, action: 'capability' })).data).toEqual({ eligible: true });
  admittedRequest.mockClear();
  permitsRequest.mockResolvedValue(false);
  expect((await request(staff, { requestId, action: 'capability' })).data).toEqual({ eligible: false });
  for (const action of ['prepare', 'check', 'begin'])
    expect((await request(staff, { requestId, action })).statusCode).toBe(404);
  expect((await call()).data.result.isError).toBe(true);
  expect((await call({ reference, notes: 'old' }, 'wmkf_return_draft')).data.result.isError).toBe(true);
  expect(admittedRequest).not.toHaveBeenCalled();
  expect(store.stage).not.toHaveBeenCalled();
});
test('shutdown after rendering still denies page delivery', async () => {
  permitsRequest.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect((await call()).data.result.isError).toBe(true);
  expect(renderProposalPage).toHaveBeenCalled();
});
test('budget exhaustion prevents downloads on both paths', async () => {
  withDocumentBudget.mockResolvedValue({ limited: true });
  expect((await request(staff, { requestId, action: 'prepare' })).statusCode).toBe(429);
  expect((await call()).data.result.isError).toBe(true);
  expect(proposalSnapshot).not.toHaveBeenCalled();
});

test('unreachable signing keys do not challenge Claude to sign in again', async () => {
  verifyProposalToken.mockRejectedValueOnce(Object.assign(Error('network'), { code: 'ERR_JWKS_TIMEOUT' }));
  const outage = await call();
  expect(outage.statusCode).toBe(503);
  expect(outage.headers['WWW-Authenticate']).toBeUndefined();
  verifyProposalToken.mockRejectedValueOnce(Object.assign(Error('expired'), { code: 'ERR_JWT_EXPIRED' }));
  expect((await call()).statusCode).toBe(401);
  expect(discussionActor).not.toHaveBeenCalled();
});

test('metadata and draft checks respect the per-user upstream limit', async () => {
  discussionActor.mockResolvedValue({ limited: true });
  expect((await call()).statusCode).toBe(429);
  expect((await request(staff, { action: 'check', requestId })).statusCode).toBe(429);
  expect(admittedRequest).not.toHaveBeenCalled();
  expect(store.current).not.toHaveBeenCalled();
});
test('plain text drafts with Windows line breaks are normalized before staging', async () => {
  store.stage.mockResolvedValue(true);
  await call({ reference, notes: 'First\r\nSecond' }, 'wmkf_return_draft');
  expect(store.stage).toHaveBeenCalledWith(actor, reference, 'First\nSecond', undefined);
});

test('narrative tool requires a current pilot confirmation and a successful lease', async () => {
  const name = 'wmkf_read_narrative';
  const read = () => call({ reference }, name);
  expect((await read()).data.result.isError).toBe(true);
  admittedRequest.mockResolvedValue({ requestId, number: '1003568', narrative: true });
  renderNarrative.mockRejectedValueOnce(Error('too large'));
  expect((await request(staff, { requestId, action: 'prepare' })).statusCode).toBe(422);
  expect(store.begin).not.toHaveBeenCalled();
  renderNarrative.mockResolvedValueOnce([]);
  expect((await request(staff, { requestId, action: 'prepare' })).data.narrative).toBe(true);
  expect(renderNarrative).toHaveBeenCalledTimes(2);
  renderNarrative.mockClear();
  expect((await call({ reference, page: 1 }, name)).data.result.isError).toBe(true);
  expect((await call()).data.result.isError).toBe(true);
  proposalSnapshot.mockResolvedValueOnce({ fingerprint: 'changed' });
  expect((await read()).data.result.isError).toBe(true);
  expect(renderNarrative).not.toHaveBeenCalled();
  renderNarrative.mockRejectedValueOnce(Error('incomplete')).mockResolvedValue([{ type: 'text', text: 'ok' }]);
  expect((await read()).data.result.isError).toBe(true);
  expect(store.finishPage).toHaveBeenLastCalledWith(actor, reference, 1, false);
  store.finishPage.mockResolvedValueOnce(false);
  expect((await read()).data.result.isError).toBe(true);
  expect((await read()).data.result.content[0].text).toBe('ok');
  expect(renderProposalPage).not.toHaveBeenCalled();
  expect(store.stage).not.toHaveBeenCalled();
});

test('combined page recovery requires delivery and rechecks the snapshot and lease for each page', async () => {
  admittedRequest.mockResolvedValue({ requestId, narrative: true });
  const row = { request_id: requestId, fingerprint: 'confirmed' };
  const page = n => call({ reference, page: n });
  store.lookup.mockResolvedValueOnce({ ...row, delivered: false });
  expect((await page(10)).data.result.isError).toBe(true);
  expect(store.reservePage).not.toHaveBeenCalled();
  expect(proposalSnapshot).not.toHaveBeenCalled();
  store.lookup.mockResolvedValue({ ...row, delivered: true });
  for (const n of [10, 11]) {
    renderProposalPage.mockResolvedValueOnce([{ type: 'text', text: 'Page ' + n + ' of 11' }]);
    expect((await page(n)).data.result.content[0].text).toBe('Page ' + n + ' of 11');
    expect(renderProposalPage).toHaveBeenLastCalledWith('pdf', n);
    expect(store.finishPage).toHaveBeenLastCalledWith(actor, reference, 1, true);
  }
  proposalSnapshot.mockResolvedValueOnce({ fingerprint: 'changed' });
  expect((await page(10)).data.result.isError).toBe(true);
  expect(store.finishPage).toHaveBeenLastCalledWith(actor, reference, 1, false);
  store.reservePage.mockResolvedValueOnce(null);
  expect((await page(10)).data.result.isError).toBe(true);
  expect(renderProposalPage).toHaveBeenCalledTimes(2);
  expect(renderNarrative).not.toHaveBeenCalled();
  expect(store.stage).not.toHaveBeenCalled();
});

test('launch binds the server-rendered snapshot, never a browser fingerprint', async () => {
  const launch = () => request(staff, { requestId, action: 'launch', fingerprint: 'client-value' });
  expect((await launch()).statusCode).toBe(404);
  admittedRequest.mockResolvedValue({ requestId, narrative: true });
  proposalSnapshot.mockResolvedValueOnce(null);
  expect((await launch()).statusCode).toBe(422);
  renderNarrative.mockRejectedValueOnce(Error('invalid pages'));
  expect((await launch()).statusCode).toBe(422);
  expect(store.begin).not.toHaveBeenCalled();
  store.begin.mockResolvedValueOnce({ reference, expires_at: 'expiry' });
  expect((await launch()).data).toEqual({ reference, expires_at: 'expiry', narrative: true });
  expect(renderNarrative).toHaveBeenLastCalledWith('pdf', { record: {}, claims: {} });
  expect(store.begin).toHaveBeenCalledWith(actor, requestId, 'confirmed');
  expect((await launch()).statusCode).toBe(409);
  expect(store.end).not.toHaveBeenCalled();
});

test('revocation while preparing a one-click launch prevents authorization', async () => {
  admittedRequest.mockResolvedValue({ requestId, narrative: true });
  permitsRequest.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect((await request(staff, { requestId, action: 'launch' })).statusCode).toBe(404);
  expect(store.begin).not.toHaveBeenCalled();
});

test('returns a revision for the next full snapshot and rejects invalid receipts', async () => {
  store.stage.mockResolvedValue(true);
  const name = 'wmkf_return_draft';
  const notes = 'First\nhttps://claude.ai/artifact/demo';
  const first = await call({ reference, notes }, name);
  const previousRevision = require('node:crypto').createHash('sha256').update(notes).digest('hex');
  expect(first.data.result.content[0].text).toContain(previousRevision);
  await call({ reference, notes, previousRevision }, name);
  expect(store.stage).toHaveBeenLastCalledWith(actor, reference, notes, previousRevision);
  expect((await call({ reference, notes, previousRevision: 'bad' }, name)).data.result.isError).toBe(true);
  expect(store.stage).toHaveBeenCalledTimes(2);
});

test('resume only a canonical owner link, never expose draft text or replace a live reference', async () => {
  const artifactUrl = 'https://claude.ai/artifact/demo';
  const resume = async (args = { artifactUrl }) => (await call(args, 'wmkf_resume_analysis')).data.result;
  for (const args of [{ artifactUrl, requestId }, { artifactUrl: artifactUrl + '?x' }, { artifactUrl: 'https://example.org' }])
    expect((await resume(args)).isError).toBe(true);
  expect(store.linkedRequest).not.toHaveBeenCalled();
  expect((await resume()).isError).toBe(true);
  expect(store.linkedRequest).toHaveBeenCalledWith(actor, artifactUrl);
  expect(admittedRequest).not.toHaveBeenCalled();
  store.linkedRequest.mockResolvedValue(requestId);
  const row = { reference, artifact_url: artifactUrl, expires_at: 'expiry' };
  store.current.mockResolvedValue({ ...row, draft: 'private' });
  expect((await resume()).isError).toBe(true);
  admittedRequest.mockResolvedValue({ requestId, narrative: true });
  const page = { type: 'text', text: 'page' };
  renderNarrative.mockResolvedValue([page]);
  const receipt = { reference, expiresAt: 'expiry' };
  expect((await resume()).content).toEqual([{ type: 'text', text: JSON.stringify({
    ...receipt, previousRevision: createHash('sha256').update('private').digest('hex'),
  }) }, page]);
  store.finishPage.mockResolvedValueOnce(false);
  expect((await resume()).isError).toBe(true);
  expect(store.begin).not.toHaveBeenCalled();
  store.current.mockResolvedValue(null);
  renderNarrative.mockRejectedValueOnce(Error('unsupported'));
  expect((await resume()).isError).toBe(true);
  expect(store.begin).not.toHaveBeenCalled();
  expect((await resume()).isError).toBe(true);
  store.begin.mockResolvedValue(row);
  expect((await resume()).content).toEqual([{ type: 'text', text: JSON.stringify(receipt) }, page]);
  expect(store.begin).toHaveBeenCalledWith(actor, requestId, 'confirmed');
  for (const args of renderNarrative.mock.calls) expect(args).toEqual(['pdf', { record: {}, claims: {} }]);
  expect(store.stage).not.toHaveBeenCalled();
});

test('review is bound to the authenticated actor and current revision', async () => {
  const body = { action: 'review', requestId, reference, revision: 'a'.repeat(64) };
  expect((await request(staff, { ...body, revision: 'bad' })).statusCode).toBe(400);
  store.markReviewed.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  expect((await request(staff, body)).statusCode).toBe(409);
  expect((await request(staff, body)).data.reviewed).toBe(true);
  expect(store.markReviewed).toHaveBeenCalledWith(actor, requestId, reference, body.revision);
});
test('check compares unread drafts to saved PD Notes', async () => {
  store.current.mockResolvedValueOnce({ reference, draft: 'Private', reviewed: false });
  savedNotesContainDraft.mockResolvedValueOnce(true);
  expect((await request(staff, { action: 'check', requestId })).data.discussion.inNotes).toBe(true);
  expect(savedNotesContainDraft).toHaveBeenCalledWith(requestId, 'Private');
});

test.each([
  ['timeout', '10 seconds'],
  ['dimensions', 'dimensions'],
  ['page_limit', '100 pages'],
  ['text_limit', '12,000 characters'],
  ['response_limit', '3 MB'],
  ['pdf_input_limit', '30 MiB'],
  ['unexpected', 'password protection'],
])('launch explains %s without disclosing parser details or granting access', async (code, message) => {
  admittedRequest.mockResolvedValue({ requestId, narrative: true });
  const source = code === 'pdf_input_limit' ? proposalSnapshot : renderNarrative;
  source.mockRejectedValueOnce(Object.assign(Error('confidential path'), { code }));
  const response = await request(staff, { requestId, action: 'launch' });
  expect(response.statusCode).toBe(422);
  expect(response.data.error).toContain(message);
  expect(response.data.error).not.toContain('confidential path');
  expect(store.begin).not.toHaveBeenCalled();
});

test('a previous document fingerprint cannot read the combined file and audit counts delivered images', async () => {
  admittedRequest.mockResolvedValue({ requestId, narrative: true });
  store.lookup.mockResolvedValueOnce({ request_id: requestId, fingerprint: 'narrative-only' });
  const read = () => call({ reference }, 'wmkf_read_narrative');
  expect((await read()).data.result.isError).toBe(true);
  expect(renderNarrative).not.toHaveBeenCalled();
  expect(store.finishPage).toHaveBeenLastCalledWith(actor, reference, 1, false);
  renderNarrative.mockResolvedValueOnce([{ type: 'text' }, ...Array(14).fill({ type: 'image' })]);
  expect((await read()).data.result.content).toHaveLength(15);
  expect(mockAudit.pages).toBe(14);
});
