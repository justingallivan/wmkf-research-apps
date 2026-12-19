import { randomUUID } from 'node:crypto';
import { sql } from '@vercel/postgres';
import { isGuid } from '../../utils/guid';
import { encrypt, decrypt } from '../../utils/encryption';
import { mintScopedToken, hashToken } from '../external-token';
import { getBriefingBaseUrl } from '../deliberation-briefing/briefing-link-service';
import { getSiteVisitRecipientDirectory } from '../site-visit/recipient-directory-service';
import { computeProposalListExpiry } from '../proposal-lists/list-link-service';
import { getBoardSetupDatesByCode } from '../../dataverse/adapters/operations-grant-cycle';
import { CYCLE_CALENDAR_BOARD_DATE } from '../../../shared/config/cycleCalendar';
import { KINDS, directoryEnvironment, directoryScope, kindOf, readerPathOfScope } from './access';
import { inventory, digest, refuse, confirmScoredStatuses } from './inventory';

export async function cutoff(cycleCode) {
  const row = await getBoardSetupDatesByCode(cycleCode);
  return computeProposalListExpiry(row?.[CYCLE_CALENDAR_BOARD_DATE.column])?.toISOString() || null;
}

export async function members() {
  const { external } = await getSiteVisitRecipientDirectory();
  return external.filter(row => row.roleType === 'Board' && row.email)
    .map(({ rosterId, name, email, affiliation }) => ({ rosterId, name, email: email.toLowerCase(), affiliation }));
}

export function urlFor(row) {
  try {
    const token = decrypt(row.token_ciphertext);
    if (token && hashToken(token) === row.token_digest) {
      return getBriefingBaseUrl() + readerPathOfScope(row.scope) + token;
    }
  } catch { /* Rotation must not prevent revocation. */ }
  return null;
}

export function validateApproval(snapshot, body, kind = 'courtesy') {
  if (body.checkInComplete !== true) refuse('Confirm that check-in is complete.');
  if (body.hash !== snapshot.hash || snapshot.incomplete.length) refuse('Inventory changed or incomplete. Return to the previous step and prepare a new preview.');
  const exceptions = snapshot.items.filter(item => item.problem).map(item => item.number);
  if (!Array.isArray(body.acknowledged) || digest([...body.acknowledged].sort()) !== digest(exceptions.sort())) {
    refuse('Acknowledge every unavailable PDF.');
  }
  // Scored: every ready proposal must be Not Scored or carry a recommendation
  // to Chairs (decisions 43 and 46), so the chairs never get a partial list.
  if (kind === 'scored') {
    const blocking = ['unscored', 'awaitingRecommendation', 'unrecognised'];
    if (blocking.some(key => !Array.isArray(snapshot[key]) || snapshot[key].length)) {
      refuse('Every ready proposal needs a scoring decision and a recommendation to Chairs before approval.');
    }
  }
}

export async function manageDirectory(actor, body) {
  const kind = kindOf(body.kind);
  if (!kind) refuse('Choose All proposals or Scored proposals.', 400);
  if (!directoryEnvironment(process.env, kind)) {
    refuse(kind === 'scored' ? 'Scored proposals are not enabled here.' : 'The Board directory is not enabled here.', 403);
  }
  if (!isGuid(actor)) refuse('A linked staff account is required.', 403);
  const cycleCode = body.cycle;
  const scope = directoryScope(cycleCode, process.env, kind);
  if (!scope) refuse('Choose June 2027 or a later cycle.', 400);
  const { action, linkId } = body;
  if (action === 'revoke' || action === 'adjust') {
    if (!isGuid(linkId)) refuse('Invalid link.', 400);
    if (action === 'revoke') {
      const result = await sql`UPDATE board_directory_links SET revoked_at = now(), updated_at = now(), updated_by = ${actor}
        WHERE id = ${linkId} AND scope = ${scope} AND revoked_at IS NULL RETURNING id`;
      if (!result.rows.length) refuse('Link already inactive. Refresh the directory.');
    } else {
      const date = await cutoff(cycleCode);
      if (!date || date !== body.cutoff) refuse('Refresh the Board meeting date.');
      const changed = await sql`UPDATE board_directory_links SET updated_at = now(), expires_at = ${date},
        revoked_at = CASE WHEN ${date}::timestamptz <= now() THEN now() ELSE NULL END, updated_by = ${actor}
        WHERE id = ${linkId} AND scope = ${scope} AND revoked_at IS NULL
        AND expires_at > now() AND ceiling >= ${date} RETURNING id`;
      if (!changed.rows.length) refuse('Cannot adjust this link. Revoke and issue a new one.');
    }
    return {};
  }
  const edition = (await sql`SELECT items, approved_at, extract(epoch FROM approved_at)::text AS revision FROM board_directory_editions WHERE scope = ${scope}`).rows[0];
  if (action === 'overview') {
    const links = await sql`SELECT * FROM board_directory_links WHERE scope = ${scope} AND revoked_at IS NULL ORDER BY created_at`;
    return { edition: edition || null, cutoff: await cutoff(cycleCode).catch(() => null),
      members: edition ? await members().catch(() => null) : [],
      links: links.rows.map(row => ({ id: row.id, name: row.recipient_name, email: row.email,
        rosterId: Number(row.roster_id), institutions: row.institutions, expiresAt: row.expires_at,
        url: new Date(row.expires_at).getTime() > Date.now() ? urlFor(row) : null })) };
  }
  if (action === 'check' || action === 'approve' || action === 'replace') {
    const replacing = action === 'replace' || (action === 'check' && !!edition);
    if (replacing && (!edition || !edition.revision || body.revision !== edition.revision)) {
      refuse('The approved directory changed. Refresh status before preparing a replacement.');
    }
    if (!replacing && (edition || body.revision != null)) refuse('Directory status changed. Refresh status.');

    const snapshot = await inventory(cycleCode, kind);
    if (action === 'check') return { snapshot };
    validateApproval(snapshot, body, kind);
    // Only a replacement may be empty: it withdraws every Scored proposal.
    if (!replacing && !snapshot.items.length) refuse('No proposals in this cycle have a recommendation to Chairs yet.');
    // The PDF scan takes time: a recommendation or the chairs' vote entered in
    // Dynamics meanwhile must stop the approval (decision 44).
    if (kind === 'scored') await confirmScoredStatuses(cycleCode, snapshot.statuses);
    if (replacing) {
      // A concurrent approval can land during the SharePoint scan. Compare again in the write.
      const changed = await sql`UPDATE board_directory_editions
        SET items = ${JSON.stringify(snapshot.items)}::jsonb, approved_by = ${actor}, approved_at = clock_timestamp()
        WHERE scope = ${scope} AND extract(epoch FROM approved_at)::text = ${edition.revision}
        RETURNING scope`;
      if (!changed.rows.length) refuse('Another approval replaced this directory. Refresh status and review the new version.');
      return {};
    }
    await sql`INSERT INTO board_directory_editions (scope, items, approved_by)
      VALUES (${scope}, ${JSON.stringify(snapshot.items)}::jsonb, ${actor})`;
    return {};
  }
  if (action !== 'issue' || !edition) refuse('Choose an approved edition.', 400);
  const member = (await members()).find(row => row.rosterId === body.rosterId);
  const date = await cutoff(cycleCode);
  if (!member || member.email !== body.email || !date || date !== body.cutoff || Date.parse(date) <= Date.now()) {
    refuse('Check the recipient and Board meeting date again.');
  }
  let institutions;
  if (kind === 'scored') {
    // No staff flag step (decision 29): the badge comes from the roster
    // affiliation, kept as written so proposals Scored later match it too.
    institutions = member.affiliation?.trim() ? [member.affiliation.trim()] : [];
  } else {
    const names = new Set(edition.items.flatMap(item => [item.institution, item.formalName].filter(Boolean)));
    if (!Array.isArray(body.institutions) || body.institutions.some(name => !names.has(name))) {
      refuse('Choose institutions from this edition.', 400);
    }
    institutions = body.institutions;
  }
  getBriefingBaseUrl();
  const id = randomUUID();
  const ceiling = new Date(Date.parse(date) + 30 * 86400000);
  const { jwt, hash } = await mintScopedToken({ subject: id, audience: KINDS[kind].audience,
    ops: [KINDS[kind].op], expiresAt: ceiling });
  await sql`INSERT INTO board_directory_links
    (id, scope, roster_id, recipient_name, email, institutions, token_digest, token_ciphertext, expires_at, ceiling, created_by)
    VALUES (${id}, ${scope}, ${member.rosterId}, ${member.name}, ${member.email}, ${JSON.stringify(institutions)}::jsonb,
      ${hash}, ${encrypt(jwt)}, ${date}, ${ceiling.toISOString()}, ${actor})`;
  return {};
}
