// Read-only public discovery check. No sign-in, token request or tenant IDs in output.
// node --env-file=.env.local scripts/probe-proposal-oauth-discovery.mjs
import { isGuid } from '../lib/utils/guid.js';

const tenant = process.env.AZURE_AD_TENANT_ID;
if (!isGuid(tenant) || tenant !== tenant.trim()) throw Error('Expected an Entra tenant GUID');
const host = 'https://login.microsoftonline.com';
const version = '/' + tenant + '/oauth21/2026-08';
const paths = [
  ['Conventional OIDC', '/' + tenant + '/v2.0/.well-known/openid-configuration'],
  ['Versioned OIDC', version + '/.well-known/openid-configuration'],
  ['Versioned RFC 8414', '/.well-known/oauth-authorization-server' + version],
];

for (const [label, path] of paths) {
  try {
    const response = await fetch(host + path, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    const metadata = response.ok ? await response.json() : {};
    const supportsS256 = metadata.code_challenge_methods_supported?.includes('S256') === true;
    const confidential = ['client_secret_basic', 'client_secret_post'].filter(
      method => metadata.token_endpoint_auth_methods_supported?.includes(method)
    );
    const versioned = path.includes('/oauth21/');
    const result = { status: response.status, supportsS256, confidential };
    if (versioned) {
      result.endpointsMatch = metadata.issuer === host + version
        && metadata.authorization_endpoint === host + version + '/authorize'
        && metadata.token_endpoint === host + version + '/token';
      if (!result.endpointsMatch || !supportsS256 || !confidential.length) process.exitCode = 1;
    }
    console.log(label, result);
  } catch {
    console.error(label, 'metadata unavailable');
    process.exitCode = 1;
  }
}
