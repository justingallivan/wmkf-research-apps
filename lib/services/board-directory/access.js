import { sql } from '@vercel/postgres';
import { classifyTarget } from '../../dataverse/core/interlock';
import { hashToken, verifyToken } from '../external-token';
import { GraphService } from '../graph-service';
import { resolveStaffVersionPdf } from '../proposal-lists/list-page-service';
import { refuse, staffFiles } from './inventory';

export const AUDIENCE = 'board-directory';
export function directoryScope(env = process.env) {
  if (env.BOARD_DIRECTORY_READY !== 'on') return null;
  const target = classifyTarget(env.DYNAMICS_URL);
  if (env.VERCEL_ENV === 'production') return target === 'production' ? 'production:J27' : null;
  return target === 'sandbox' ? 'sandbox:J27' : null;
}

export async function verifyBoardDirectoryToken(token) {
  const scope = directoryScope();
  if (!scope || typeof token !== 'string') return null;
  const verified = await verifyToken(token);
  if (!verified.valid || verified.payload.aud !== AUDIENCE) return null;
  const { rows } = await sql`
    SELECT l.id, l.recipient_name, l.institutions, l.expires_at, e.items
    FROM board_directory_links l JOIN board_directory_editions e USING (scope)
    WHERE l.scope = ${scope} AND l.token_digest = ${hashToken(token)}
      AND l.revoked_at IS NULL AND l.expires_at > now()
  `;
  return rows[0] && rows[0].id === verified.payload.subject ? rows[0] : null;
}

export function publicDirectory(link) {
  const affiliations = new Set(link.institutions);
  return {
    name: link.recipient_name, expiresAt: link.expires_at,
    items: link.items.map(({ number, title, institution, pi, branch, group, subject, problem }) =>
      ({ number, title, institution, pi, branch, group, subject, unavailable: Boolean(problem),
        own: affiliations.has(institution) })),
  };
}

export async function directoryDocument(link, number) {
  const item = link.items.find(row => row.number === number);
  if (!item) refuse('Proposal not on this list.', 404);
  return resolveStaffVersionPdf({ requestId: item.id, requestNumber: item.number, cycleCode: 'J27' }, {
    listDocuments: (id, requestNumber) => staffFiles(id, requestNumber),
    download: (library, folder, name) => GraphService.downloadFileByPath(library, folder, name),
  });
}
