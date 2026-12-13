// Per-request policy checks. Every operator change creates a new, unguessable
// generation. It serves as the discussion realm and fences in-flight work.
import { createHmac, randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';

export async function loadPilot(config) {
  if (!config) return null;
  const { environment, origin, targetHost, tenant, audience, client } = config;
  try {
    const { rows } = await sql`SELECT generation, audit_key FROM proposal_discussion_pilots
      WHERE environment=${environment} AND origin=${origin} AND enabled
      AND target_host=${targetHost} AND tenant_id=${tenant} AND api_id=${audience} AND client_id=${client}`;
    return rows[0] ? { ...config, realm: rows[0].generation, auditKey: rows[0].audit_key } : null;
  } catch {
    return null;
  }
}

export async function permitsRequest({ realm, oid }, requestId) {
  const { rows } = await sql`SELECT 1 FROM proposal_discussion_pilots WHERE enabled
    AND generation=${realm} AND ${oid}::uuid=ANY(staff_oids) AND (all_admitted_requests OR ${requestId}::uuid=ANY(request_ids))`;
  return rows.length === 1;
}

// Only fixed operation names, never client-supplied bodies, tool names or identifiers.
export function auditCall(res, operation) {
  const start = Date.now();
  const info = { operation, pages: 0 };
  res.once?.('finish', () =>
    console.info('proposal-discussion', { ...info, status: res.statusCode, ms: Date.now() - start }),
  );
  return info;
}

export function auditActor(cfg, oid) {
  return createHmac('sha256', cfg.auditKey)
    .update(cfg.environment + ':' + oid.toLowerCase())
    .digest('hex')
    .slice(0, 16);
}

// Charge before downloading. An expired lease cannot release a later ticket.
export async function withDocumentBudget({ environment, oid }, work) {
  const ticket = randomUUID();
  const { rows } = await sql`SELECT reserve_proposal_work(${environment},${oid},${ticket}) AS allowed`;
  if (rows[0]?.allowed !== true) return { limited: true };
  try {
    return { value: await work() };
  } finally {
    await sql`UPDATE proposal_discussion_quotas SET leases=leases-${ticket}::text
      WHERE environment=${environment} AND owner_oid=${oid}`;
  }
}
