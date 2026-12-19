import { sql } from '@vercel/postgres';
import { classifyTarget } from '../../dataverse/core/interlock';
import { hashToken, verifyToken } from '../external-token';
import { GraphService } from '../graph-service';
import { resolveStaffVersionPdf } from '../proposal-lists/list-page-service';
import { isJ27ScopeCycle } from '../workbench/j27-read-model';
import { cycleCodeToLabel } from '../../utils/cycle-code';
import { refuse, staffFiles } from './inventory';

export const AUDIENCE = 'board-directory';

/**
 * The environment half of a directory scope: `production` on the Production
 * deployment against the production Dynamics target, `sandbox` elsewhere
 * against the sandbox target, otherwise null (switched off or mismatched).
 */
export function directoryEnvironment(env = process.env) {
  if (env.BOARD_DIRECTORY_READY !== 'on') return null;
  const target = classifyTarget(env.DYNAMICS_URL);
  if (env.VERCEL_ENV === 'production') return target === 'production' ? 'production' : null;
  return target === 'sandbox' ? 'sandbox' : null;
}

/** The courtesy scope for a cycle (June 2027 or later) here, or null. */
export function directoryScope(cycleCode, env = process.env) {
  const environment = directoryEnvironment(env);
  return environment && isJ27ScopeCycle(cycleCode) ? environment + ':' + cycleCode : null;
}

/** The cycle of a courtesy scope that belongs to this environment, or null. */
export function cycleOfScope(scope, env = process.env) {
  const environment = directoryEnvironment(env);
  const match = environment && typeof scope === 'string' ? /^(production|sandbox):([JD][0-9]{2})$/.exec(scope) : null;
  return match && match[1] === environment && isJ27ScopeCycle(match[2]) ? match[2] : null;
}

/**
 * A courtesy link from its token: valid signature and expiry, the exact
 * courtesy audience, a live row found by digest whose id is the token subject,
 * and a courtesy scope for this environment. The cycle comes from that row.
 */
export async function verifyBoardDirectoryToken(token) {
  if (!directoryEnvironment() || typeof token !== 'string') return null;
  const verified = await verifyToken(token);
  if (!verified.valid || verified.payload.aud !== AUDIENCE) return null;
  const { rows } = await sql`
    SELECT l.id, l.scope, l.recipient_name, l.institutions, l.expires_at, e.items
    FROM board_directory_links l JOIN board_directory_editions e USING (scope)
    WHERE l.token_digest = ${hashToken(token)}
      AND l.revoked_at IS NULL AND l.expires_at > now()
  `;
  const row = rows[0];
  if (!row || row.id !== verified.payload.subject) return null;
  const cycle = cycleOfScope(row.scope);
  return cycle ? { ...row, cycle } : null;
}

export function publicDirectory(link) {
  const affiliations = new Set(link.institutions);
  return {
    name: link.recipient_name, expiresAt: link.expires_at, cycleLabel: cycleCodeToLabel(link.cycle),
    items: link.items.map(({ number, title, institution, formalName, pi, branch, group, subject, problem }) =>
      ({ number, title, institution, ...(formalName ? { formalName } : {}), pi, branch, group, subject, unavailable: Boolean(problem),
        // A flag may name the common or the formal name (links made before common names).
        own: affiliations.has(institution) || (Boolean(formalName) && affiliations.has(formalName)) })),
  };
}

export async function directoryDocument(link, number) {
  const item = link.items.find(row => row.number === number);
  if (!item) refuse('Proposal not on this list.', 404);
  return resolveStaffVersionPdf({ requestId: item.id, requestNumber: item.number, cycleCode: link.cycle }, {
    listDocuments: (id, requestNumber) => staffFiles(id, requestNumber),
    download: (library, folder, name) => GraphService.downloadFileByPath(library, folder, name),
  });
}
