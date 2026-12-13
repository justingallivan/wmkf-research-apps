// Pilot opt-in is server-side. Neither a NextAuth cookie nor a discussion
// reference is sufficient to authenticate the remote MCP transport.
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { sql } from '@vercel/postgres';
import { isGuid } from '../../../utils/guid';
import { withDalContext } from '../../../dataverse/core/context';
import { listAppKeysForUser } from '../../app-access-service';

export function discussionConfig(req, env = process.env) {
  if (env.PROPOSAL_DISCUSSION_ENABLED !== 'on') return null;
  const tenant = env.AZURE_AD_TENANT_ID;
  const audience = env.PROPOSAL_DISCUSSION_API_ID;
  const client = env.PROPOSAL_DISCUSSION_CLIENT_ID;
  const ids = (env.PROPOSAL_DISCUSSION_STAFF_OIDS || '')
    .toLowerCase()
    .split(',')
    .map((s) => s.trim());
  if (
    ![tenant, audience, client, ...ids].every(isGuid) ||
    client === audience ||
    audience === env.AZURE_AD_CLIENT_ID
  )
    return null;
  const origin = env.PROPOSAL_DISCUSSION_ORIGIN;
  if (!origin || !env.DYNAMICS_URL || !env.NEXTAUTH_URL) return null;
  const target = new URL(env.DYNAMICS_URL);
  if (
    target.protocol !== 'https:' ||
    target.hostname !== env.PROPOSAL_DISCUSSION_TARGET ||
    new URL(origin).origin !== origin ||
    !origin.startsWith('https://') ||
    new URL(env.NEXTAUTH_URL).origin !== origin ||
    req.headers.host !== new URL(origin).host
  )
    return null;
  return {
    origin,
    tenant,
    audience,
    client,
    ids,
    realm: [origin, target.hostname, tenant, audience].join('|'),
    issuer: 'https://login.microsoftonline.com/' + tenant + '/v2.0',
    resource: origin + '/api/external/proposal-mcp',
    scope: origin + '/api/external/proposal-mcp/Proposal.Discuss',
  };
}

const keys = new Map();
export async function verifyProposalToken(header, config, testKey) {
  const match = /^Bearer ([\w.-]+)$/i.exec(header || '');
  if (!match) return null;
  const { issuer, tenant, audience, client } = config;
  if (!keys.has(tenant))
    keys.set(
      tenant,
      createRemoteJWKSet(new URL('https://login.microsoftonline.com/' + tenant + '/discovery/v2.0/keys')),
    );
  const { payload: p } = await jwtVerify(match[1], testKey || keys.get(tenant), {
    issuer,
    audience,
    algorithms: ['RS256'],
    requiredClaims: ['exp', 'iat', 'nbf', 'sub'],
  });
  if (
    p.ver !== '2.0' ||
    p.tid !== tenant ||
    p.azp !== client ||
    p.idtyp === 'app' ||
    !['1', '2'].includes(p.azpacr) ||
    p.aud !== audience ||
    !isGuid(p.oid) ||
    typeof p.scp !== 'string' ||
    !p.scp.split(' ').includes('Proposal.Discuss')
  )
    return null;
  return p.oid;
}

export async function discussionActor(config, oid, expectedProfile) {
  if (!isGuid(oid) || !config.ids.includes(oid.toLowerCase())) return null;
  const { rows } =
    await sql`SELECT id FROM user_profiles WHERE lower(azure_id)=${oid.toLowerCase()} AND is_active=true LIMIT 2`;
  if (rows.length !== 1 || (expectedProfile !== undefined && rows[0].id !== expectedProfile)) return null;
  const profile = rows[0].id;
  const grants = await withDalContext('discussion-grant', () =>
    listAppKeysForUser(profile, { throwOnError: true }),
  );
  return grants.includes('reviewers') ? { profile, oid, realm: config.realm } : null;
}
