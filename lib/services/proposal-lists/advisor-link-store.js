/**
 * Postgres store for advisor proposal links (migration 117,
 * docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md "Advisor links"):
 * one no-login link per advisor and proposal. The raw token is never written
 * here; callers seal it before insert and unseal after read. The untick that
 * revokes these links lives with the picks, in list-store.js `setPick`.
 */
import { sql } from '@vercel/postgres';

const NO_OWNER = '00000000-0000-0000-0000-000000000000';

/**
 * The link row for a token digest, with `pick_live`: whether the advisor is
 * still ticked for the request. The verifier refuses a link whose pick is gone,
 * so a link created while an untick was committing still never opens.
 */
export async function getAdvisorLinkByDigest(tokenDigest) {
  const result = await sql`
    SELECT l.*, EXISTS (
             SELECT 1 FROM proposal_list_advisor_picks p
              WHERE p.request_id = l.request_id AND p.roster_id = l.roster_id
           ) AS pick_live
      FROM advisor_proposal_links l
     WHERE l.token_digest = ${tokenDigest}
     LIMIT 1
  `;
  return result.rows[0] || null;
}

/**
 * The live link for one advisor and proposal, or null. `ownerStaff` is the
 * staff member for a test link and null for an ordinary one.
 */
export async function getLiveAdvisorLink({ cycleCode, listKind, rosterId, requestId, ownerStaff }) {
  const result = await sql`
    SELECT * FROM advisor_proposal_links
     WHERE cycle_code = ${cycleCode} AND list_kind = ${listKind}
       AND roster_id = ${rosterId} AND request_id = ${requestId}
       AND COALESCE(owner_staff, ${NO_OWNER}::uuid) = COALESCE(${ownerStaff}::uuid, ${NO_OWNER}::uuid)
       AND revoked_at IS NULL
     LIMIT 1
  `;
  return result.rows[0] || null;
}

/**
 * Insert a link unless a live one already exists for the same advisor and
 * proposal; either way return the live row. A concurrent create loses on the
 * live-link unique index (ON CONFLICT DO NOTHING) and reads the winner, so two
 * copies at once hand out the same URL. Nothing is inserted when the advisor
 * is no longer ticked for the request (an untick committed after the caller
 * read the picks): then `row` is null.
 */
export async function insertAdvisorLinkIfAbsent(link) {
  const inserted = await sql`
    INSERT INTO advisor_proposal_links (
      id, cycle_code, list_kind, roster_id, recipient_name, recipient_email, owner_staff,
      request_id, request_number, jti, token_digest, token_ciphertext, expires_at, created_by
    )
    SELECT ${link.id}, ${link.cycleCode}, ${link.listKind}, ${link.rosterId}, ${link.recipientName}, ${link.recipientEmail}, ${link.ownerStaff},
           ${link.requestId}, ${link.requestNumber}, ${link.jti}, ${link.tokenDigest}, ${link.tokenCiphertext}, ${link.expiresAt.toISOString()}, ${link.createdBy}
     WHERE EXISTS (
       SELECT 1 FROM proposal_list_advisor_picks
        WHERE request_id = ${link.requestId} AND roster_id = ${link.rosterId}
     )
    ON CONFLICT DO NOTHING
    RETURNING *
  `;
  if (inserted.rows[0]) return { row: inserted.rows[0], created: true };
  const row = await getLiveAdvisorLink(link);
  return { row, created: false };
}

/**
 * Live, unexpired links for one cycle and kind (test: only the staff member's
 * own), for the Advisors tab counts.
 */
export async function listLiveAdvisorLinks({ cycleCode, listKind, ownerStaff }) {
  const result = await sql`
    SELECT id, roster_id, recipient_name, request_id, request_number, expires_at
      FROM advisor_proposal_links
     WHERE cycle_code = ${cycleCode} AND list_kind = ${listKind}
       AND COALESCE(owner_staff, ${NO_OWNER}::uuid) = COALESCE(${ownerStaff}::uuid, ${NO_OWNER}::uuid)
       AND revoked_at IS NULL AND expires_at > NOW()
     ORDER BY roster_id, request_number
  `;
  return result.rows;
}

/** Revoke every live link of one advisor in one cycle and kind. Returns the count. */
export async function revokeAdvisorLinks({ cycleCode, listKind, rosterId, ownerStaff, revokedBy }) {
  const result = await sql`
    UPDATE advisor_proposal_links
       SET revoked_at = NOW(), revoked_by = ${revokedBy}
     WHERE cycle_code = ${cycleCode} AND list_kind = ${listKind} AND roster_id = ${rosterId}
       AND COALESCE(owner_staff, ${NO_OWNER}::uuid) = COALESCE(${ownerStaff}::uuid, ${NO_OWNER}::uuid)
       AND revoked_at IS NULL
     RETURNING id
  `;
  return result.rows.length;
}

/**
 * Move one live link's end date (the Board meeting moved). The caller has
 * checked the token's own ceiling still covers the new date.
 */
export async function updateAdvisorLinkExpiry(id, expiresAt) {
  const result = await sql`
    UPDATE advisor_proposal_links
       SET expires_at = ${expiresAt.toISOString()}
     WHERE id = ${id} AND revoked_at IS NULL
     RETURNING *
  `;
  return result.rows[0] || null;
}

/** Revoke one live link by id (a link whose sealed token can no longer be read). */
export async function revokeAdvisorLinkById(id, revokedBy) {
  await sql`
    UPDATE advisor_proposal_links
       SET revoked_at = NOW(), revoked_by = ${revokedBy}
     WHERE id = ${id} AND revoked_at IS NULL
  `;
}
