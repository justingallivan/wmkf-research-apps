// The reference is a selector, never a credential. All operations except the
// scheduled purge require both the current staff identity and deployment.
import { randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';

export async function begin({ realm, profile, oid }, request, fingerprint) {
  const { rows } = await sql`
    INSERT INTO proposal_discussions (realm, profile_id, owner_oid, request_id, reference, fingerprint, expires_at)
    VALUES (${realm}, ${profile}, ${oid}, ${request}, ${randomUUID()}, ${fingerprint}, NOW()+interval '2 hours')
    ON CONFLICT (realm, profile_id, owner_oid, request_id) DO UPDATE SET
      reference=excluded.reference, fingerprint=excluded.fingerprint,
      expires_at=excluded.expires_at, reads=0, read_until=NULL, delivered=false, draft=NULL
    WHERE proposal_discussions.expires_at <= NOW()
    RETURNING reference, expires_at`;
  return rows[0];
}

export async function current({ realm, profile, oid }, request) {
  const { rows } = await sql`SELECT reference, draft, expires_at FROM proposal_discussions
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND request_id=${request} AND expires_at>NOW()`;
  return rows[0];
}

export async function end({ realm, profile, oid }, request, reference) {
  const { rowCount } = await sql`DELETE FROM proposal_discussions
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND request_id=${request} AND reference=${reference} AND expires_at>NOW()`;
  return rowCount === 1;
}

export async function lookup({ realm, profile, oid }, reference) {
  const { rows } = await sql`SELECT request_id, fingerprint FROM proposal_discussions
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
    AND reference=${reference} AND expires_at>NOW() AND reads=${attempt} AND read_until>NOW()`;
  return rowCount === 1;
}

export async function stage({ realm, profile, oid }, reference, notes) {
  const { rowCount } = await sql`UPDATE proposal_discussions SET draft=${notes}
    WHERE realm=${realm} AND profile_id=${profile} AND owner_oid=${oid}
    AND reference=${reference} AND expires_at>NOW() AND delivered
    AND (draft IS NULL OR draft=${notes})`;
  return rowCount === 1;
}

export async function purgeExpiredDiscussions() {
  const result = await sql`DELETE FROM proposal_discussions WHERE expires_at<=NOW()`;
  return result.rowCount;
}
