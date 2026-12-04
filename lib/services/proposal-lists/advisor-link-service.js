/**
 * Advisor proposal links (docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md,
 * "Advisor links", decision 21; migration 117).
 *
 * One no-login link per advisor and proposal. Each opens that one proposal's
 * staff version and nothing else, so forwarding a link shares one proposal.
 * The CSO's "Copy email" on the Advisors to consult tab calls
 * `prepareAdvisorEmail`: it creates the missing links for the advisor's
 * current ticks in the cycle (reusing live ones, so a resend sends the same
 * URLs) and returns them for the email text. Nothing is sent and nothing
 * records that an email was sent (decisions 17 and 20).
 *
 * Which proposals: exactly those the collation (`getAdvisorPickCollation`)
 * lists for that advisor in that cycle and kind, at any stage. An untick
 * revokes the advisor's links to that proposal (list-store.js `setPick`).
 * Links end on the cycle's Board meeting date, like proposal lists (owner,
 * 2026-12-03). A `test` link holds a Factory test request only and is
 * addressed to, and keyed by, the signed-in staff member.
 *
 * Tokens use their own audience, so a proposal list token never opens here and
 * an advisor token never opens a list. ASSUMES a trusted DAL context exists.
 */
import crypto from 'node:crypto';
import { mintScopedToken, hashToken } from '../external-token';
import { encrypt, decrypt } from '../../utils/encryption';
import { ServiceHttpError } from '../service-http-error';
import { isGuid } from '../../utils/guid.js';
import { isProposalListSchemaReady } from '../../utils/proposal-list-readiness.js';
import { getBriefingBaseUrl } from '../deliberation-briefing/briefing-link-service';
import { getBoardSetupDatesByCode } from '../../dataverse/adapters/operations-grant-cycle.js';
import { CYCLE_CALENDAR_BOARD_DATE, dateOnly } from '../../../shared/config/cycleCalendar.js';
import { listProposalDocuments } from '../workbench-proposal-documents';
import { resolvePreviewReadOnly } from '../workbench/preview-read-only.js';
import { PROPOSAL_LIST_KINDS } from './list-snapshot-service';
import { computeProposalListExpiry, getAdvisorPickCollation } from './list-link-service';
import * as advisorStore from './advisor-link-store';

export const ADVISOR_PROPOSAL_AUDIENCE = 'advisor-proposal';
export const ADVISOR_PROPOSAL_OPS = Object.freeze(['view_advisor_proposal']);

const DAY_MS = 24 * 60 * 60 * 1000;
// The JWT outlives the row by this margin; the row's expiry is what is enforced.
const TOKEN_CEILING_DAYS = 30;

const DEFAULT_DEPENDENCIES = Object.freeze({
  schemaReady: isProposalListSchemaReady,
  previewReadOnly: () => resolvePreviewReadOnly(),
  getBoardDates: getBoardSetupDatesByCode,
  collation: (args) => getAdvisorPickCollation(args),
  staffVersionReady: async (requestId, requestNumber, cycleCode) => {
    const result = await listProposalDocuments(requestId, requestNumber, cycleCode);
    return result?.staffVersion?.found === true;
  },
  store: advisorStore,
  mint: mintScopedToken,
  seal: encrypt,
  unseal: decrypt,
  now: () => new Date(),
  randomUUID: () => crypto.randomUUID(),
});

export const ADVISOR_LINK_DEPENDENCIES = DEFAULT_DEPENDENCIES;

function linkError(message, code, httpStatus = 409) {
  return new ServiceHttpError(message, { httpStatus, code, body: { error: message, code } });
}

export function buildAdvisorProposalUrl(jwt, env = process.env) {
  return `${getBriefingBaseUrl(env)}/api/external/advisor-proposal/${jwt}`;
}

function normalizeCycle(cycleCode) {
  const code = String(cycleCode || '').trim().toUpperCase();
  if (!/^[JD]\d{2}$/.test(code)) throw linkError('Choose a valid grant cycle.', 'advisor_link_cycle_invalid', 400);
  return code;
}

function assertBasics({ listKind, actor }, dependencies) {
  if (!dependencies.schemaReady()) {
    throw linkError('Proposal lists are not enabled in this environment.', 'proposal_list_schema_not_ready', 503);
  }
  if (!PROPOSAL_LIST_KINDS.includes(listKind)) throw linkError('Choose a valid list type.', 'advisor_link_kind_invalid', 400);
  if (!isGuid(actor?.systemUserId)) {
    throw linkError('Your staff account is not linked to a Dynamics identity.', 'advisor_link_actor_required', 403);
  }
}

function assertWritable(dependencies) {
  if (dependencies.previewReadOnly()) {
    throw linkError('This preview is read-only.', 'advisor_link_preview_read_only', 403);
  }
}

function assertRosterId(rosterId) {
  const id = Number(rosterId);
  if (!Number.isInteger(id) || id <= 0) throw linkError('Choose an advisor.', 'advisor_link_advisor_invalid', 400);
  return id;
}

/** A test link belongs to the signed-in staff member; an ordinary link to no one in particular. */
function ownerFor(listKind, actor) {
  return listKind === 'test' ? actor.systemUserId.toLowerCase() : null;
}

/** The row's token, or null when its sealed token cannot be read back to the stored digest. */
export function unsealToken(row, dependencies = DEFAULT_DEPENDENCIES) {
  let jwt = null;
  try {
    jwt = dependencies.unseal(row.token_ciphertext);
  } catch {
    jwt = null;
  }
  return jwt && hashToken(jwt) === row.token_digest ? jwt : null;
}

/** The JWT's own expiry (its ceiling) in ms, or 0 when unreadable. */
function tokenCeilingMs(jwt) {
  try {
    const payload = JSON.parse(Buffer.from(String(jwt).split('.')[1], 'base64url').toString('utf8'));
    return Number(payload.exp) * 1000 || 0;
  } catch {
    return 0;
  }
}

export async function readAdvisorLinkExpiry(code, dependencies = DEFAULT_DEPENDENCIES) {
  const row = await dependencies.getBoardDates(code);
  const meetingDate = dateOnly(row?.[CYCLE_CALENDAR_BOARD_DATE.column]);
  return { meetingDate, expiresAt: computeProposalListExpiry(meetingDate) };
}

async function createLink({ code, listKind, advisor, recipientEmail, ownerStaff, proposal, expiresAt, actor }, dependencies) {
  const { jwt, jti, hash } = await dependencies.mint({
    subject: dependencies.randomUUID(),
    audience: ADVISOR_PROPOSAL_AUDIENCE,
    ops: [...ADVISOR_PROPOSAL_OPS],
    expiresAt: new Date(expiresAt.getTime() + TOKEN_CEILING_DAYS * DAY_MS),
  });
  return dependencies.store.insertAdvisorLinkIfAbsent({
    id: dependencies.randomUUID(),
    cycleCode: code,
    listKind,
    rosterId: advisor.rosterId,
    recipientName: advisor.name,
    recipientEmail,
    ownerStaff,
    requestId: proposal.requestId,
    requestNumber: proposal.requestNumber,
    jti,
    tokenDigest: hash,
    tokenCiphertext: dependencies.seal(jwt),
    expiresAt,
    createdBy: actor.systemUserId,
  });
}

/**
 * Create or reuse one link per proposal of `group` (one advisor's proposals
 * from the kind-filtered collation), with today's rules: a live link for the
 * same pick is reused (its end date moved when the Board meeting moved and the
 * token still reaches it); an unreadable link, one whose pick was replaced, or
 * one whose token cannot reach the new date is revoked and replaced. A
 * proposal unticked meanwhile is left out; one without a usable request
 * number is listed in `skipped`. Returns the final link rows with their
 * tokens. Callers check schema, kind, actor, writability, recipient and the
 * Board date first.
 *
 * @returns {Promise<{ links: Array<{ requestId: string, requestNumber: string, title: string,
 *   institution: string|null, row: object, jwt: string }>, skipped: string[] }>}
 */
export async function issueAdvisorLinks({ code, listKind, group, recipientEmail, expiresAt, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  const id = group.rosterId;
  const ownerStaff = ownerFor(listKind, actor);
  const advisor = { rosterId: id, name: group.name };
  const links = [];
  const skipped = [];
  for (const proposal of group.proposals) {
    const number = String(proposal.requestNumber || '');
    if (!/^\d{1,12}$/.test(number) || !isGuid(proposal.requestId)) { skipped.push(number || proposal.title); continue; }
    const key = { cycleCode: code, listKind, rosterId: id, requestId: proposal.requestId.toLowerCase(), ownerStaff };
    const found = await dependencies.store.getLiveAdvisorLink(key);
    let row = found;
    // A row whose own pick is gone (it raced an untick, then the advisor was re-ticked) is never reused.
    let jwt = found && found.pick_live === true ? unsealToken(found, dependencies) : null;
    if (found && jwt && new Date(found.expires_at).getTime() !== expiresAt.getTime()) {
      // The Board meeting moved: keep the URL when its token still reaches the new date.
      row = tokenCeilingMs(jwt) >= expiresAt.getTime()
        ? await dependencies.store.updateAdvisorLinkExpiry(found.id, expiresAt)
        : null;
      if (!row) jwt = null;
    }
    if (!jwt) {
      // Unreadable (for example a rotated key), its pick replaced, or its token cannot reach the new date:
      // revoke that row only (never one a concurrent copy just made), then create.
      if (found) await dependencies.store.revokeAdvisorLinkById(found.id, actor.systemUserId);
      ({ row } = await createLink({
        code, listKind, advisor, recipientEmail, ownerStaff,
        proposal: { requestId: key.requestId, requestNumber: number }, expiresAt, actor,
      }, dependencies));
      // No row, or a concurrent copy's winning row whose pick is already gone: the
      // advisor was unticked for this proposal meanwhile, so it is left out.
      if (!row || row.pick_live !== true) continue;
      jwt = unsealToken(row, dependencies);
    }
    if (!jwt) throw linkError('A link could not be prepared. Try again.', 'advisor_link_unreadable', 500);
    links.push({ requestId: key.requestId, requestNumber: number, title: proposal.title, institution: proposal.institution || null, row, jwt });
  }
  return { links, skipped };
}

/**
 * Create or reuse one link per proposal currently ticked for this advisor in
 * the cycle and kind, and return what the email needs. A live link whose
 * sealed token can no longer be read is revoked and replaced.
 *
 * @returns {Promise<{ cycleCode: string, listKind: string, meetingDate: string, expiresAt: string,
 *   advisor: { rosterId: number, name: string, roleType: string|null, email: string },
 *   proposals: Array<{ requestNumber: string, title: string, url: string, staffVersionReady: boolean|null }>,
 *   skipped: string[] }>}
 */
export async function prepareAdvisorEmail({ cycleCode, listKind = 'ordinary', rosterId, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertBasics({ listKind, actor }, dependencies);
  assertWritable(dependencies);
  const code = normalizeCycle(cycleCode);
  const id = assertRosterId(rosterId);

  const collation = await dependencies.collation({ cycleCode: code, listKind });
  const group = (collation?.advisors || []).find((row) => row.onRoster && row.rosterId === id);
  if (!group || !group.proposals?.length) {
    throw linkError('No proposals are recommended for this person in this cycle. Refresh the page.', 'advisor_link_nothing_ticked', 404);
  }
  // A test email goes to the staff member rehearsing it, never to the advisor.
  const recipientEmail = String(listKind === 'test' ? actor.email || '' : group.email || '').trim().toLowerCase();
  if (!recipientEmail) {
    throw linkError(listKind === 'test'
      ? 'Your staff account has no email address, so a test email cannot be prepared.'
      : `${group.name} has no email address on the roster.`, 'advisor_link_no_email');
  }

  const { meetingDate, expiresAt } = await readAdvisorLinkExpiry(code, dependencies);
  if (!expiresAt) {
    throw linkError('This cycle has no Board meeting date, so the links have no end date. Set the date first.', 'advisor_link_meeting_date_missing');
  }
  if (expiresAt.getTime() <= dependencies.now().getTime()) {
    throw linkError('This cycle’s Board meeting has passed.', 'advisor_link_meeting_date_passed');
  }

  const issued = await issueAdvisorLinks({ code, listKind, group, recipientEmail, expiresAt, actor }, dependencies);
  const proposals = [];
  for (const entry of issued.links) {
    let staffVersionReady = null;
    try {
      staffVersionReady = await dependencies.staffVersionReady(entry.requestId, entry.requestNumber, code);
    } catch {
      staffVersionReady = null;
    }
    proposals.push({ requestNumber: entry.requestNumber, title: entry.title, url: buildAdvisorProposalUrl(entry.jwt), staffVersionReady });
  }
  const { skipped } = issued;
  if (!proposals.length) {
    throw linkError('None of the recommended proposals has a usable request number, or they were just unticked. Refresh the page.', 'advisor_link_nothing_usable');
  }
  return {
    cycleCode: code,
    listKind,
    meetingDate,
    expiresAt: expiresAt.toISOString(),
    advisor: { rosterId: id, name: group.name, roleType: group.roleType || null, email: recipientEmail },
    proposals,
    skipped,
  };
}

/**
 * Refuse a link once the cycle's current Board meeting date has passed, read
 * on every open: a meeting moved earlier ends links already sent, without
 * waiting for another Copy email. A failed read throws (the route refuses).
 * With no date on the cycle, the row's own expiry is the only limit.
 * ASSUMES a trusted DAL context (the route opens one).
 */
export async function assertAdvisorLinkWithinBoardDate(link, dependencies = DEFAULT_DEPENDENCIES) {
  const { expiresAt } = await readAdvisorLinkExpiry(link.cycle_code, dependencies);
  if (expiresAt && expiresAt.getTime() <= dependencies.now().getTime()) {
    throw new ServiceHttpError('This link has ended.', { httpStatus: 401, code: 'expired', body: { ok: false, reason: 'expired' } });
  }
}

/**
 * Live link counts per advisor for the tab, keyed by roster id, with the name
 * each link was made for, so the tab can offer Switch off for someone who is
 * no longer listed (for example, removed from the roster). Read only.
 */
export async function listAdvisorLinkCounts({ cycleCode, listKind = 'ordinary', actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertBasics({ listKind, actor }, dependencies);
  const code = normalizeCycle(cycleCode);
  const rows = await dependencies.store.listLiveAdvisorLinks({ cycleCode: code, listKind, ownerStaff: ownerFor(listKind, actor) });
  const counts = {};
  const names = {};
  for (const row of rows) {
    const id = Number(row.roster_id);
    counts[id] = (counts[id] || 0) + 1;
    if (!names[id] && row.recipient_name) names[id] = row.recipient_name;
  }
  return { cycleCode: code, listKind, counts, names };
}

/** Switch off every live link of one advisor in the cycle and kind (test: the staff member's own). */
export async function revokeAdvisorLinksFor({ cycleCode, listKind = 'ordinary', rosterId, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertBasics({ listKind, actor }, dependencies);
  assertWritable(dependencies);
  const code = normalizeCycle(cycleCode);
  const id = assertRosterId(rosterId);
  const revoked = await dependencies.store.revokeAdvisorLinks({
    cycleCode: code, listKind, rosterId: id, ownerStaff: ownerFor(listKind, actor), revokedBy: actor.systemUserId,
  });
  return { revoked };
}
