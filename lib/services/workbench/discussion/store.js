// The reference is a selector, never a credential. All operations except the
// scheduled purge require both the current staff identity and deployment.
import { randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';

export async function begin({ realm, profile, oid }, request, fingerprint) {
  const { rows } = await sql`
    INSERT INTO proposal_discussions (realm, profile_id, owner_oid, request_id, reference, fingerprint, expires_at)
    SELECT ${realm}, ${profile}, ${oid}, ${request}, ${randomUUID()}, ${fingerprint}, NOW()+interval '2 hours'
    FROM proposal_discussion_pilots WHERE generation=${realm} AND enabled
      AND ${oid}::uuid=ANY(staff_oids) AND (all_admitted_requests OR ${request}::uuid=ANY(request_ids)) FOR SHARE
    ON CONFLICT (realm, profile_id, owner_oid, request_id) DO UPDATE SET
      reference=excluded.reference, fingerprint=excluded.fingerprint,
      expires_at=excluded.expires_at, reads=0, read_until=NULL, delivered=false, draft=NULL, reviewed=false
    WHERE proposal_discussions.expires_at <= NOW()
    RETURNING reference, expires_at, proposal_analysis_url(proposal_discussions) AS artifact_url`;
  return rows[0];
}

export async function current({ realm, profile, oid }, request) {
  const { rows } = await sql`SELECT reference, draft, expires_at, reviewed,
    encode(sha256(convert_to(draft, 'UTF8')), 'hex') AS revision, proposal_analysis_url(proposal_discussions) AS artifact_url FROM proposal_discussions
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND request_id=${request} AND expires_at>NOW()
    AND EXISTS (SELECT 1 FROM proposal_discussion_pilots WHERE generation=${realm} AND enabled
      AND ${oid}::uuid=ANY(staff_oids) AND (all_admitted_requests OR request_id=ANY(request_ids)) FOR SHARE)`;
  return rows[0];
}

// A delayed review must never hide a newer return or a replacement discussion.
export async function markReviewed({ realm, profile, oid }, request, reference, revision) {
  const { rowCount } = await sql`UPDATE proposal_discussions SET reviewed=true
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND request_id=${request} AND reference=${reference} AND expires_at>NOW()
    AND encode(sha256(convert_to(draft, 'UTF8')), 'hex')=${revision}
    AND EXISTS (SELECT 1 FROM proposal_discussion_pilots WHERE generation=${realm} AND enabled
      AND ${oid}::uuid=ANY(staff_oids) AND (all_admitted_requests OR request_id=ANY(request_ids)) FOR SHARE)`;
  return rowCount === 1;
}

export async function end({ realm, profile, oid }, request, reference) {
  const { rowCount } = await sql`DELETE FROM proposal_discussions
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND request_id=${request} AND reference=${reference} AND expires_at>NOW()`;
  return rowCount === 1;
}

export async function lookup({ realm, profile, oid }, reference) {
  const { rows } = await sql`SELECT request_id, fingerprint, delivered FROM proposal_discussions
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND reference=${reference} AND expires_at>NOW()`;
  return rows[0];
}

export async function reservePage({ realm, profile, oid }, reference) {
  const { rows } =
    await sql`UPDATE proposal_discussions SET reads=reads+1, read_until=NOW()+interval '75 seconds'
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND reference=${reference} AND expires_at>NOW() AND reads<300 AND (read_until IS NULL OR read_until<NOW()) RETURNING reads`;
  return rows[0]?.reads;
}

export async function finishPage({ realm, profile, oid }, reference, attempt, delivered) {
  const { rowCount } =
    await sql`UPDATE proposal_discussions SET delivered=delivered OR ${delivered}, read_until=NULL
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND reference=${reference} AND expires_at>NOW() AND reads=${attempt} AND read_until>NOW()
    AND EXISTS (SELECT 1 FROM proposal_discussion_pilots WHERE generation=${realm} AND enabled
      AND ${oid}::uuid=ANY(staff_oids) AND (all_admitted_requests OR request_id=ANY(request_ids)) FOR SHARE)`;
  return rowCount === 1;
}

// A changed snapshot requires the last receipt and the same final artifact URL.
// Compare in the UPDATE so stale or racing returns cannot replace newer work.
export async function stage({ realm, profile, oid }, reference, notes, previousRevision = null) {
  const link = notes.match(/\n(https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]+)$/)?.[1];
  if (previousRevision !== null && !link) return false;
  const { rowCount } = await sql`UPDATE proposal_discussions
    SET reviewed=reviewed AND draft IS NOT DISTINCT FROM ${notes}, draft=${notes}
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND reference=${reference} AND expires_at>NOW() AND delivered
    AND (${link || null}::text IS NOT NULL OR proposal_analysis_url(proposal_discussions) IS NULL)
    AND ((draft IS NULL AND ${previousRevision}::text IS NULL) OR draft=${notes}
      OR (encode(sha256(convert_to(draft, 'UTF8')), 'hex') = ${previousRevision}
        AND right(draft, length(${link || ''}::text) + 1) = chr(10) || ${link || ''}))
    AND EXISTS (SELECT 1 FROM proposal_discussion_pilots WHERE generation=${realm} AND enabled
      AND ${oid}::uuid=ANY(staff_oids) AND (all_admitted_requests OR request_id=ANY(request_ids)) FOR SHARE)`;
  return rowCount === 1;
}

export async function purgeExpiredDiscussions() {
  await sql`DELETE FROM proposal_discussion_quotas WHERE touched_at<NOW()-interval '1 day'`;
  const result = await sql`DELETE FROM proposal_discussions d WHERE expires_at<=NOW()
    OR NOT EXISTS (SELECT 1 FROM proposal_discussion_pilots p WHERE p.enabled AND p.generation::text=d.realm)`;
  return result.rowCount;
}

// Only a previously returned owner link can select a proposal. Never fetch the URL.
export async function linkedRequest({ realm, profile, oid }, url) {
  const { rows } = await sql`SELECT l.request_id FROM proposal_analysis_links l
    JOIN proposal_discussion_pilots p USING (environment, origin, target_host, tenant_id)
    WHERE p.generation=${realm} AND p.enabled AND l.profile_id=${profile}
      AND l.owner_oid=${oid} AND l.artifact_url=${url}
      AND l.owner_oid=ANY(p.staff_oids) AND (p.all_admitted_requests OR l.request_id=ANY(p.request_ids))`;
  return rows.length === 1 ? rows[0].request_id : null;
}
