/** @jest-environment node */
// Use the real route, tenant config, pilot lookup and JWT verifier. Only
// the signing keys, Postgres transport and Dataverse grants are synthetic.
import { createRemoteJWKSet, generateKeyPair, SignJWT } from 'jose';
import { randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { SANDBOX_HOSTS } from '../../lib/dataverse/core/target-registry';
import { listAppKeysForUser } from '../../lib/services/app-access-service';
import remote from '../../pages/api/external/proposal-mcp';

jest.mock('jose', () => ({ ...jest.requireActual('jose'), createRemoteJWKSet: jest.fn() }));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/services/app-access-service', () => ({ listAppKeysForUser: jest.fn() }));
jest.mock('../../lib/services/workbench/discussion/document', () => ({}));
jest.mock('../../lib/services/workbench/discussion/render', () => ({}));

test('discovery, challenge, signed client and live shutdown use one pinned tenant', async () => {
  const host = 'pilot.example.org',
    origin = 'https://' + host,
    tenant = randomUUID(),
    aud = randomUUID(),
    azp = randomUUID(),
    oid = randomUUID();
  const authority = 'https://login.microsoftonline.com/' + tenant;
  const resource = origin + '/api/external/proposal-mcp';
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  createRemoteJWKSet.mockReturnValue(async () => publicKey);
  const env = { ...process.env };
  const log = jest.spyOn(console, 'info').mockImplementation(() => {});
  Object.assign(process.env, {
    VERCEL_ENV: 'preview',
    AZURE_AD_TENANT_ID: tenant,
    NEXTAUTH_URL: origin,
    DYNAMICS_URL: 'https://' + SANDBOX_HOSTS[0],
    DYNAMICS_SANDBOX_URL: 'https://' + SANDBOX_HOSTS[0],
    PROPOSAL_DISCUSSION_TARGET: SANDBOX_HOSTS[0],
    PROPOSAL_DISCUSSION_ENABLED: 'on',
    PROPOSAL_DISCUSSION_ORIGIN: origin,
    PROPOSAL_DISCUSSION_API_ID: aud,
    PROPOSAL_DISCUSSION_CLIENT_ID: azp,
    PROPOSAL_DISCUSSION_STAFF_OIDS: oid,
  });
  let active = true;
  const policy = { generation: randomUUID(), audit_key: randomUUID() };
  sql.mockImplementation(async (parts, ...values) => {
    const query = parts.join('?');
    if (query.includes('SELECT generation')) {
      expect(values).toEqual(['preview', origin, SANDBOX_HOSTS[0], tenant, aud, azp]);
      return { rows: active ? [policy] : [] };
    }
    if (query.includes('SELECT id FROM user_profiles')) return { rows: [{ id: 1 }] };
    if (query.includes('reserve_proposal_work')) return { rows: [{ allowed: true }] };
    throw Error('Unexpected query');
  });
  listAppKeysForUser.mockResolvedValue(['reviewers']);
  async function request(method, token) {
    const res = {
      statusCode: 200,
      headers: {},
      once(_, fn) {
        this.finish = fn;
      },
      setHeader(k, v) {
        this.headers[k] = v;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      end() {},
      json(value) {
        this.body = value;
      },
    };
    await remote(
      {
        method,
        query: { metadata: '1' },
        headers: {
          host,
          'content-type': 'application/json',
          authorization: token ? 'Bearer ' + token : undefined,
        },
        body: { jsonrpc: '2.0', method: 'tools/list', id: 1 },
      },
      res,
    );
    res.finish();
    return res;
  }
  const sign = (issuer) =>
    new SignJWT({ ver: '2.0', oid, tid: tenant, azp, azpacr: '1', scp: 'Proposal.Discuss' })
      .setProtectedHeader({ alg: 'RS256' })
      .setAudience(aud)
      .setIssuer(issuer)
      .setIssuedAt()
      .setSubject('synthetic')
      .setNotBefore('0s')
      .setExpirationTime('5m')
      .sign(privateKey);
  try {
    const challenge = await request('POST');
    expect(challenge.statusCode).toBe(401);
    expect(challenge.headers['WWW-Authenticate']).toContain(resource + '?metadata=1');
    const { body } = await request('GET');
    expect(body.authorization_servers).toEqual([authority + '/oauth21/2026-08']);
    expect(body.scopes_supported).toEqual([resource + '/Proposal.Discuss']);
    expect((await request('POST', await sign(body.authorization_servers[0]))).statusCode).toBe(401);
    const token = await sign(authority + '/v2.0');
    expect((await request('POST', token)).body.result.tools.map(tool => tool.name)).toEqual(["wmkf_read_proposal_page", "wmkf_return_draft", "wmkf_read_narrative", "wmkf_resume_analysis"]);
    expect(createRemoteJWKSet.mock.calls[0][0].href).toBe(authority + '/discovery/v2.0/keys');
    active = false;
    expect((await request('POST', token)).statusCode).toBe(404);
    expect((await request('GET')).statusCode).toBe(404);
    expect(listAppKeysForUser).toHaveBeenCalledTimes(1);
    const output = JSON.stringify(log.mock.calls);
    expect(output).toContain('actorTag');
    for (const secret of [oid, tenant, aud, token, policy.audit_key, policy.generation])
      expect(output).not.toContain(secret);
  } finally {
    for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key];
    Object.assign(process.env, env);
    log.mockRestore();
  }
});
