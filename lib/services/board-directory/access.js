import { sql } from '@vercel/postgres';
import { classifyTarget } from '../../dataverse/core/interlock';
import { hashToken, verifyToken } from '../external-token';
import { GraphService } from '../graph-service';
import { resolveStaffVersionPdf } from '../proposal-lists/list-page-service';
import { isJ27ScopeCycle } from '../workbench/j27-read-model';
import { cycleCodeToLabel } from '../../utils/cycle-code';
import { refuse, staffFiles } from './inventory';

export const AUDIENCE = 'board-directory';
export const SCORED_AUDIENCE = 'board-scored';

/**
 * The two Board link kinds (plan "Verifying a link"). Each has its own token
 * audience, scope grammar, reader path and token op, so a link of one kind
 * never opens in the other kind's reader.
 */
export const KINDS = Object.freeze({
  courtesy: Object.freeze({ audience: AUDIENCE, pattern: /^(production|sandbox):([JD][0-9]{2})$/, suffix: '',
    path: '/external/proposal-list/directory/', op: 'view_directory' }),
  scored: Object.freeze({ audience: SCORED_AUDIENCE, pattern: /^(production|sandbox):([JD][0-9]{2}):scored$/, suffix: ':scored',
    path: '/external/proposal-list/scored/', op: 'view_scored' }),
});

/** A staff request's kind: absent means courtesy; anything unknown is null. */
export function kindOf(value) {
  if (value === undefined || value === null || value === 'courtesy') return 'courtesy';
  return value === 'scored' ? 'scored' : null;
}

/**
 * The environment half of a directory scope: `production` on the Production
 * deployment against the production Dynamics target, `sandbox` elsewhere
 * against the sandbox target, otherwise null (switched off or mismatched).
 * Scored links also need their own switch, BOARD_SCORED_READY.
 */
export function directoryEnvironment(env = process.env, kind = 'courtesy') {
  if (env.BOARD_DIRECTORY_READY !== 'on' || !KINDS[kind]) return null;
  if (kind === 'scored' && env.BOARD_SCORED_READY !== 'on') return null;
  const target = classifyTarget(env.DYNAMICS_URL);
  if (env.VERCEL_ENV === 'production') return target === 'production' ? 'production' : null;
  return target === 'sandbox' ? 'sandbox' : null;
}

/** The scope of one kind for a cycle (June 2027 or later) here, or null. */
export function directoryScope(cycleCode, env = process.env, kind = 'courtesy') {
  const environment = directoryEnvironment(env, kind);
  return environment && isJ27ScopeCycle(cycleCode) ? environment + ':' + cycleCode + KINDS[kind].suffix : null;
}

/** The cycle of a scope of this kind that belongs to this environment, or null. */
export function cycleOfScope(scope, env = process.env, kind = 'courtesy') {
  const environment = directoryEnvironment(env, kind);
  const match = environment && typeof scope === 'string' ? KINDS[kind].pattern.exec(scope) : null;
  return match && match[1] === environment && isJ27ScopeCycle(match[2]) ? match[2] : null;
}

/** The kind and cycle of a scope that belongs to this environment, or null. */
export function linkOfScope(scope, env = process.env) {
  for (const kind of Object.keys(KINDS)) {
    const cycle = cycleOfScope(scope, env, kind);
    if (cycle) return { kind, cycle };
  }
  return null;
}

/** The reader path for a stored scope (no environment check; for building URLs). */
export function readerPathOfScope(scope) {
  return KINDS[String(scope).endsWith(':scored') ? 'scored' : 'courtesy'].path;
}

/**
 * A link from its token: valid signature and expiry, the exact audience of
 * this kind, a live row found by digest whose id is the token subject, and a
 * scope of this kind for this environment. The cycle comes from that row.
 */
export async function verifyBoardLinkToken(token, kind) {
  if (!KINDS[kind] || !directoryEnvironment(process.env, kind) || typeof token !== 'string') return null;
  const verified = await verifyToken(token);
  if (!verified.valid || verified.payload.aud !== KINDS[kind].audience) return null;
  const { rows } = await sql`
    SELECT l.id, l.scope, l.recipient_name, l.institutions, l.expires_at, e.items
    FROM board_directory_links l JOIN board_directory_editions e USING (scope)
    WHERE l.token_digest = ${hashToken(token)}
      AND l.revoked_at IS NULL AND l.expires_at > now()
  `;
  const row = rows[0];
  if (!row || row.id !== verified.payload.subject) return null;
  const cycle = cycleOfScope(row.scope, process.env, kind);
  if (!cycle) return null;
  // A Scored page is two sections. An item without a valid section makes the
  // whole link unusable, for the page data and the PDF alike (plan, decision 42).
  if (kind === 'scored' && (!Array.isArray(row.items)
      || row.items.some(item => !RECOMMENDATIONS.includes(item?.recommendation)))) {
    console.error('[board-scored] edition item without a valid recommendation', { scope: row.scope });
    return null;
  }
  return { ...row, cycle, kind };
}

/** The two sections of a Scored page (decision 42). */
export const RECOMMENDATIONS = Object.freeze(['invite', 'do-not-invite']);

/** A courtesy (All proposals) link from its token. */
export function verifyBoardDirectoryToken(token) {
  return verifyBoardLinkToken(token, 'courtesy');
}

/** A Scored proposals link from its token. */
export function verifyBoardScoredToken(token) {
  return verifyBoardLinkToken(token, 'scored');
}

const folded = name => String(name || '').trim().toLowerCase();

export function publicDirectory(link) {
  // Scored links hold the roster affiliation itself, so compare without case.
  const affiliations = new Set(link.institutions.map(folded));
  return {
    name: link.recipient_name, expiresAt: link.expires_at, cycleLabel: cycleCodeToLabel(link.cycle),
    kind: link.kind === 'scored' ? 'scored' : 'courtesy',
    items: link.items.map(({ number, title, institution, formalName, pi, branch, group, subject, problem, recommendation }) =>
      ({ number, title, institution, ...(formalName ? { formalName } : {}), pi, branch, group, subject, unavailable: Boolean(problem),
        ...(link.kind === 'scored' ? { recommendation } : {}),
        // A flag may name the common or the formal name (links made before common names).
        own: affiliations.has(folded(institution)) || (Boolean(formalName) && affiliations.has(folded(formalName))) })),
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
