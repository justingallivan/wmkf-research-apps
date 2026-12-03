/**
 * Token + row verification for the external ADVISOR PROPOSAL route
 * (docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md "Advisor links").
 *
 * Same stored-digest contract as verify-proposal-list-token.js: signature and
 * expiry (verifyToken), `aud === 'advisor-proposal'` (a proposal list token or
 * any other external token is refused), digest match against an
 * advisor_proposal_links row, and that row not revoked and not past its own
 * expiry, and the advisor still ticked for the request. Every call re-runs the row checks, so a revoked link (switched off,
 * or unticked) stops opening on the next request. The row's expiry is the one
 * enforced; the JWT's is a later ceiling.
 */
import { verifyToken, hashToken } from '../services/external-token';
import { ADVISOR_PROPOSAL_AUDIENCE } from '../services/proposal-lists/advisor-link-service';
import { isProposalListSchemaReady } from '../utils/proposal-list-readiness.js';
import { getAdvisorLinkByDigest } from '../services/proposal-lists/advisor-link-store';

/**
 * @param {string} jwt
 * @param {{ schemaReady?: Function, getLinkByDigest?: Function, now?: Function }} [deps]
 * @returns {Promise<
 *   | { ok: true, payload: object, link: object }
 *   | { ok: false, reason: 'no_token'|'expired'|'invalid_signature'|'invalid_claim'|'malformed'|'not_found'|'revoked' }
 * >}
 */
export async function verifyAdvisorProposalToken(jwt, deps = {}) {
  const schemaReady = deps.schemaReady || isProposalListSchemaReady;
  const readByDigest = deps.getLinkByDigest || getAdvisorLinkByDigest;
  const now = deps.now ? deps.now() : new Date();

  if (!schemaReady()) return { ok: false, reason: 'not_found' };

  const verified = await verifyToken(jwt);
  if (!verified.valid) return { ok: false, reason: verified.reason };
  if (verified.payload.aud !== ADVISOR_PROPOSAL_AUDIENCE) return { ok: false, reason: 'invalid_claim' };

  const row = await readByDigest(hashToken(jwt));
  if (!row) return { ok: false, reason: 'invalid_claim' };
  // Unticked: refused even if the row escaped revocation by racing the untick.
  if (row.revoked_at || row.pick_live !== true) return { ok: false, reason: 'revoked' };
  if (new Date(row.expires_at).getTime() <= now.getTime()) return { ok: false, reason: 'expired' };

  return { ok: true, payload: verified.payload, link: row };
}
