/**
 * Proposal list link lifecycle
 * (docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md).
 *
 * One live personal link per cycle, list type, and recipient address. The link
 * opens a no-login page that lists every scored proposal in the cycle and
 * lets the holder open each one's staff version. Staff highlight the proposals
 * they want that person's view on; everyone can open every listed proposal.
 * During Scoring, staff tick the advisors who should see a proposal (advisor
 * picks); creating a list highlights the proposals ticked for its recipient.
 *
 * Tokens are audience-scoped JWTs from the shared external-token primitive.
 * The row stores the SHA-256 digest (checked on every external request) and
 * the token sealed with lib/utils/encryption.js so staff can copy the same
 * link again. The row's expiry governs: the end of the cycle's Board meeting
 * day. The JWT's own expiry is a later ceiling so the row can decide.
 *
 * Who may receive a list: an `ordinary` list goes to an active Board member on
 * the expertise roster who has an email address; a `test` list (Factory test
 * requests only) goes only to the signed-in staff member, so test data never
 * reaches a Board address.
 *
 * ASSUMES a trusted DAL context already exists.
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
import { getSiteVisitRecipientDirectory, normalizeSiteVisitEmail } from '../site-visit/recipient-directory-service';
import { loadCycleProposalSnapshot, PROPOSAL_LIST_KINDS, SECTION_SOURCE } from './list-snapshot-service';
import * as store from './list-store';
import { getById as getRequestById, findByIds as findRequestsByIds } from '../../dataverse/adapters/grant-request.js';
import {
  classifyTestRequestSnapshot, testRequestCountsAsOrdinary, testRequestIsolationEnabled, withTestRequestIsolationSelect,
} from '../test-requests/isolation.js';
import { requestInstitution } from '../../../shared/utils/institution.js';
import { getRole } from '../board-writeups/config.js';
import * as emailStore from './advisor-email-store';
import { proposalSendStatus } from './advisor-email-model';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle.js';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors.js';
import { isJ27ScopeCycle } from '../workbench/j27-read-model.js';
import { isScoredRow } from './list-snapshot-service';
import { resolvePreviewReadOnly } from '../workbench/preview-read-only.js';
import { loadApplicantAkas, loadApplicantAkasOrNone, displayInstitution } from '../institution-names.js';

export const PROPOSAL_LIST_AUDIENCE = 'proposal-list';
export const PROPOSAL_LIST_OPS = Object.freeze(['view_proposal_list']);

const DAY_MS = 24 * 60 * 60 * 1000;
// The JWT outlives the row by this margin; the row's expiry is what is enforced.
const TOKEN_CEILING_DAYS = 30;

const DEFAULT_DEPENDENCIES = Object.freeze({
  schemaReady: isProposalListSchemaReady,
  getBoardDates: getBoardSetupDatesByCode,
  getDirectory: getSiteVisitRecipientDirectory,
  loadSnapshot: loadCycleProposalSnapshot,
  previewReadOnly: () => resolvePreviewReadOnly(),
  readRequest: (requestId) => getRequestById(requestId, {
    select: withTestRequestIsolationSelect('akoya_requestid,wmkf_phaseistatus'),
    expand: linkedCycleExpand(),
  }).catch((error) => { if (isDataverseRecordNotFound(error)) return null; throw error; }),
  readRequests: readPickedRequests,
  // Applicant AKAs (AKA plan, 2026-12-19). Strict for the advisor email, whose
  // preview and send hash the institution; warn and show formal names otherwise.
  applicantAkas: (rows, { strict = false } = {}) => (strict
    ? loadApplicantAkas(rows).catch((error) => {
      if (error instanceof ServiceHttpError) throw error;
      throw new ServiceHttpError('Institution names could not be read. Try again.', { httpStatus: 503, code: 'institution_names_unavailable' });
    })
    : loadApplicantAkasOrNone(rows, { label: 'advisor picks' })),
  store,
  emailState: (args) => emailStore.listCycleSendState(args),
  requestLinkState: (args) => emailStore.listSendLinks(args),
  // The CSO (Admin → People → Staffing); null when nobody is assigned.
  getCsoSystemUserId: async () => (await getRole('cso')).value?.systemUserId || null,
  isolationOn: () => testRequestIsolationEnabled(),
  mint: mintScopedToken,
  seal: encrypt,
  unseal: decrypt,
  now: () => new Date(),
  randomUUID: () => crypto.randomUUID(),
});

const PICK_READ_CHUNK = 50;

/**
 * Read the requests behind advisor picks in chunks (findByIds builds one OR
 * filter, so a large set would overflow the URL). A request that no longer
 * exists is simply absent from the result.
 */
export async function readPickedRequests(requestIds) {
  const records = [];
  for (let i = 0; i < requestIds.length; i += PICK_READ_CHUNK) {
    const chunk = requestIds.slice(i, i + PICK_READ_CHUNK);
    const result = await findRequestsByIds(chunk, {
      select: withTestRequestIsolationSelect('akoya_requestid,akoya_requestnum,akoya_title,wmkf_phaseistatus,_akoya_applicantid_value'),
      expand: linkedCycleExpand(),
    });
    if (!Array.isArray(result?.records) || result.hasMore) {
      throw listError('The recommended proposals could not be read. Try again.', 'proposal_list_picks_incomplete', 502);
    }
    records.push(...result.records);
  }
  return records;
}

function listError(message, code, httpStatus = 409) {
  return new ServiceHttpError(message, { httpStatus, code, body: { error: message, code } });
}

export function buildProposalListUrl(jwt, env = process.env) {
  return `${getBriefingBaseUrl(env)}/external/proposal-list/${jwt}`;
}

/**
 * The link stops at the end of the Board meeting day, Pacific time. Midnight
 * Pacific is 08:00 UTC in standard time and 07:00 UTC in daylight time; 08:00
 * UTC the next day is used year-round, so the link is never cut short and runs
 * at most one hour past midnight.
 */
export function computeProposalListExpiry(meetingDate) {
  const day = dateOnly(meetingDate);
  if (!day) return null;
  return new Date(Date.parse(`${day}T08:00:00Z`) + DAY_MS);
}

function normalizeCycle(cycleCode) {
  const code = String(cycleCode || '').trim().toUpperCase();
  if (!/^[JD]\d{2}$/.test(code)) throw listError('Choose a valid grant cycle.', 'proposal_list_cycle_invalid', 400);
  return code;
}

function assertReady(dependencies) {
  if (!dependencies.schemaReady()) {
    throw listError('Proposal lists are not enabled in this environment.', 'proposal_list_schema_not_ready', 503);
  }
}

function assertKind(listKind) {
  if (!PROPOSAL_LIST_KINDS.includes(listKind)) throw listError('Choose a valid list type.', 'proposal_list_kind_invalid', 400);
}

function assertActor(actor) {
  if (!isGuid(actor?.systemUserId)) {
    throw listError('Your staff account is not linked to a Dynamics identity.', 'proposal_list_actor_required', 403);
  }
}

async function readExpiry(code, dependencies) {
  const row = await dependencies.getBoardDates(code);
  const meetingDate = dateOnly(row?.[CYCLE_CALENDAR_BOARD_DATE.column]);
  return { meetingDate, expiresAt: computeProposalListExpiry(meetingDate) };
}

async function boardRecipients(dependencies) {
  const directory = await dependencies.getDirectory();
  return (directory?.external || [])
    .filter((row) => row.roleType === 'Board')
    .map((row) => ({
      rosterId: row.rosterId,
      name: row.name,
      email: row.email || null,
      affiliation: row.affiliation || null,
    }));
}

function tryUnsealUrl(row, dependencies) {
  let jwt = null;
  try {
    jwt = dependencies.unseal(row.token_ciphertext);
  } catch {
    jwt = null;
  }
  if (!jwt || hashToken(jwt) !== row.token_digest) return null;
  return buildProposalListUrl(jwt);
}

function iso(value) {
  return value instanceof Date ? value.toISOString() : value || null;
}

/** Staff-facing projection: never includes the digest or ciphertext. */
function projectLink(row, dependencies) {
  const url = tryUnsealUrl(row, dependencies);
  return {
    id: row.id,
    cycleCode: row.cycle_code,
    listKind: row.list_kind,
    recipientName: row.recipient_name,
    recipientEmail: row.recipient_email,
    url,
    unreadable: !url,
    expired: new Date(row.expires_at).getTime() <= dependencies.now().getTime(),
    expiresAt: iso(row.expires_at),
    createdAt: iso(row.created_at),
    itemsBuiltAt: iso(row.items_built_at),
    itemCount: row.item_count ?? null,
    highlightedCount: row.highlighted_count ?? null,
  };
}

function projectItem(row) {
  return {
    requestId: row.request_id,
    requestNumber: row.request_number,
    title: row.title,
    institution: row.institution,
    projectLeader: row.project_leader,
    section: row.section,
    subsection: row.subsection || null,
    highlighted: row.highlighted === true,
    ownInstitution: row.own_institution === true,
  };
}

/** Staff read for the compose page: recipients, live links, and the expiry the cycle gives. */
export async function getProposalListOverview({ cycleCode, listKind, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertKind(listKind);
  const code = normalizeCycle(cycleCode);
  const [expiry, recipients, links] = await Promise.all([
    readExpiry(code, dependencies),
    listKind === 'ordinary' ? boardRecipients(dependencies) : [],
    dependencies.store.listLiveLinks(code, listKind),
  ]);
  return {
    cycleCode: code,
    listKind,
    meetingDate: expiry.meetingDate,
    expiresAt: iso(expiry.expiresAt),
    sectionSource: SECTION_SOURCE,
    self: listKind === 'test'
      ? { name: actor?.name || null, email: normalizeSiteVisitEmail(actor?.email) || null }
      : null,
    recipients,
    links: links.map((row) => projectLink(row, dependencies)),
  };
}

/** Staff read of one live link with its items, for the highlight editor. */
export async function getProposalListDetail({ linkId }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  if (!isGuid(linkId)) throw listError('Choose a list.', 'proposal_list_link_invalid', 400);
  const row = await dependencies.store.getLinkById(linkId);
  if (!row || row.revoked_at) throw listError('This list is no longer available. Refresh the page.', 'proposal_list_link_not_found', 404);
  const items = await dependencies.store.listItems(linkId);
  // The names are an optional note. Marks and rebuild return this detail after
  // their change has committed, so a failed roster or picks read must never turn
  // a saved change into an error: the note is reported unavailable instead.
  let tickedFor = null;
  try {
    tickedFor = await advisorNamesByRequest(items.map((item) => String(item.request_id).toLowerCase()), dependencies);
  } catch (error) {
    console.warn('[proposal-lists] ticked-for names unavailable:', error?.code || '', error?.message || error);
  }
  return {
    link: projectLink(row, dependencies),
    items: items.map((item) => ({ ...projectItem(item), tickedFor: tickedFor?.get(String(item.request_id).toLowerCase()) || [] })),
    tickedForUnavailable: tickedFor === null,
  };
}

/**
 * Staff-only note for the highlight editor: the Board members ticked for each
 * request during Scoring, by name, sorted. A roster id no longer on the Board
 * roster is left out. Never part of the recipient page.
 */
async function advisorNamesByRequest(requestIds, dependencies) {
  const byRequest = new Map();
  if (!requestIds.length) return byRequest;
  const picks = await dependencies.store.listPicksForRequests(requestIds);
  if (!picks.length) return byRequest;
  const names = new Map((await boardRecipients(dependencies)).map((row) => [Number(row.rosterId), row.name]));
  for (const { requestId, rosterId } of picks) {
    const name = names.get(Number(rosterId));
    if (!name) continue;
    byRequest.set(requestId, [...(byRequest.get(requestId) || []), name].sort((a, b) => a.localeCompare(b)));
  }
  return byRequest;
}

async function resolveRecipient({ listKind, rosterId, actor }, dependencies) {
  if (listKind === 'test') {
    const email = normalizeSiteVisitEmail(actor?.email);
    if (!email) throw listError('Your staff account has no email address.', 'proposal_list_recipient_unresolved');
    return { name: String(actor?.name || email).trim().slice(0, 255), email, source: 'staff:self', affiliation: null, rosterId: null };
  }
  const match = (await boardRecipients(dependencies)).find((row) => String(row.rosterId) === String(rosterId));
  if (!match) throw listError('That Board member is not on the current roster.', 'proposal_list_recipient_unresolved');
  if (!match.email) throw listError(`${match.name} has no email address on the roster.`, 'proposal_list_recipient_no_email');
  return {
    name: String(match.name).trim().slice(0, 255),
    email: match.email,
    source: `expertise_roster:${match.rosterId}`,
    affiliation: match.affiliation,
    rosterId: Number(match.rosterId),
  };
}

/**
 * Suggested own-institution mark: the recipient's roster affiliation equals the
 * applicant institution after trimming and case-folding. It is a suggestion
 * staff confirm or change on the compose page, never a conflict determination.
 */
function suggestOwnInstitution(item, affiliation) {
  const a = String(affiliation || '').trim().toLowerCase();
  return Boolean(a) && a === String(item.institution || '').trim().toLowerCase();
}

/** Create the recipient's personal link and freeze the cycle's proposals onto it. */
export async function createProposalList({ cycleCode, listKind, rosterId, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertKind(listKind);
  assertActor(actor);
  const code = normalizeCycle(cycleCode);
  const recipient = await resolveRecipient({ listKind, rosterId, actor }, dependencies);
  const { expiresAt } = await readExpiry(code, dependencies);
  const now = dependencies.now();
  if (!expiresAt) {
    throw listError('This cycle has no Board meeting date, so the link has no end date. Set the date first.', 'proposal_list_meeting_date_missing');
  }
  if (expiresAt.getTime() <= now.getTime()) {
    throw listError('This cycle’s Board meeting has passed.', 'proposal_list_meeting_date_passed');
  }
  const snapshot = await dependencies.loadSnapshot({ cycleCode: code, listKind });
  if (!snapshot.length) throw listError('This cycle has no proposals marked Scored yet.', 'proposal_list_empty');

  const { jwt, jti, hash } = await dependencies.mint({
    subject: dependencies.randomUUID(),
    audience: PROPOSAL_LIST_AUDIENCE,
    ops: [...PROPOSAL_LIST_OPS],
    expiresAt: new Date(expiresAt.getTime() + TOKEN_CEILING_DAYS * DAY_MS),
  });
  const link = {
    id: dependencies.randomUUID(),
    cycleCode: code,
    listKind,
    recipientName: recipient.name,
    recipientEmail: recipient.email,
    recipientSource: recipient.source,
    jti,
    tokenDigest: hash,
    tokenCiphertext: dependencies.seal(jwt),
    expiresAt,
    createdBy: actor.systemUserId,
  };
  // Staff choose highlights by hand; advisor picks are collated for the CSO
  // separately and never pre-highlight a list.
  const items = snapshot.map((item) => ({
    ...item,
    highlighted: false,
    ownInstitution: suggestOwnInstitution(item, recipient.affiliation),
  }));
  let row;
  try {
    row = await dependencies.store.insertLinkWithItems(link, items);
  } catch (error) {
    if (error?.code === '23505') {
      throw listError(`${recipient.name} already has a list for this cycle. Refresh the page.`, 'proposal_list_already_exists');
    }
    throw error;
  }
  const highlightedCount = items.filter((item) => item.highlighted).length;
  return { link: projectLink({ ...row, item_count: items.length, highlighted_count: highlightedCount }, dependencies) };
}

/**
 * Re-read the cycle's proposals onto an existing live link, keeping the link
 * (and so the URL the recipient holds) and the marks staff already set on
 * proposals that are still listed.
 */
export async function rebuildProposalList({ linkId, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertActor(actor);
  if (!isGuid(linkId)) throw listError('Choose a list.', 'proposal_list_link_invalid', 400);
  const row = await dependencies.store.getLinkById(linkId);
  if (!row || row.revoked_at) throw listError('This list is no longer available. Refresh the page.', 'proposal_list_link_not_found', 404);
  const snapshot = await dependencies.loadSnapshot({ cycleCode: row.cycle_code, listKind: row.list_kind });
  if (!snapshot.length) throw listError('This cycle has no proposals marked Scored yet.', 'proposal_list_empty');
  // The store keeps existing marks, reading them under the link lock: marks
  // saved while the snapshot was being read are not overwritten.
  // Proposals new to the list start unhighlighted.
  const fresh = snapshot.map((item) => ({ ...item, highlighted: false }));
  if (!await dependencies.store.replaceItems(linkId, fresh)) {
    throw listError('This list is no longer available. Refresh the page.', 'proposal_list_link_not_found', 404);
  }
  return getProposalListDetail({ linkId }, dependencies);
}

function guidList(value, label) {
  if (!Array.isArray(value) || value.length > 1000 || value.some((id) => !isGuid(id))) {
    throw listError(`${label} must be a list of proposals.`, 'proposal_list_marks_invalid', 400);
  }
  return [...new Set(value.map((id) => id.toLowerCase()))];
}

/** Replace the highlighted and own-institution marks of one live link. */
export async function setProposalListMarks({ linkId, highlightedRequestIds, ownInstitutionRequestIds, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertActor(actor);
  if (!isGuid(linkId)) throw listError('Choose a list.', 'proposal_list_link_invalid', 400);
  const highlighted = guidList(highlightedRequestIds, 'Highlighted proposals');
  const own = guidList(ownInstitutionRequestIds, 'Own-institution proposals');
  const onList = new Set((await dependencies.store.listItems(linkId)).map((item) => String(item.request_id).toLowerCase()));
  if ([...highlighted, ...own].some((id) => !onList.has(id))) {
    throw listError('A marked proposal is not on this list. Refresh the page.', 'proposal_list_marks_not_on_list');
  }
  if (!await dependencies.store.setMarks(linkId, { highlightedRequestIds: highlighted, ownInstitutionRequestIds: own })) {
    throw listError('This list is no longer available. Refresh the page.', 'proposal_list_link_not_found', 404);
  }
  return getProposalListDetail({ linkId }, dependencies);
}

/** Switch one person's link off. Their page and every proposal on it stop opening. */
export async function revokeProposalList({ linkId, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertActor(actor);
  if (!isGuid(linkId)) throw listError('Choose a list.', 'proposal_list_link_invalid', 400);
  const row = await dependencies.store.revokeLink(linkId, actor.systemUserId);
  if (!row) throw listError('This list was already switched off. Refresh the page.', 'proposal_list_link_not_found', 404);
  return { revoked: true, id: row.id };
}

async function readPickRequest(requestId, dependencies) {
  if (!isGuid(requestId)) throw listError('Choose a request.', 'proposal_list_request_invalid', 400);
  const row = await dependencies.readRequest(requestId);
  if (!row?.akoya_requestid || !isJ27ScopeCycle(linkedCycleCode(row))) {
    throw listError('Request not found.', 'proposal_list_request_not_found', 404);
  }
  return { scored: isScoredRow(row), cycleCode: linkedCycleCode(row), row };
}

const ADVISOR_ROLES = Object.freeze(['Board', 'Consultant']);

/**
 * Board members and consultants who may be asked to look at a proposal
 * (alignment log D83 (11)). A roster member held back from advisor picks stays
 * on the roster and keeps every other use (proposal lists, matching, the
 * recipient directory); only the picks leave them out. Unlike
 * `boardRecipients`, this list is never used to address a proposal list.
 */
async function pickableAdvisors(dependencies) {
  const directory = await dependencies.getDirectory();
  return (directory?.external || [])
    .filter((row) => ADVISOR_ROLES.includes(row.roleType))
    .map((row) => ({
      rosterId: Number(row.rosterId),
      name: row.name,
      roleType: row.roleType,
      held: row.advisorPicksHeld === true,
    }));
}

function staffNames(directory) {
  return new Map((directory?.staff || [])
    .filter((row) => row.systemUserId)
    .map((row) => [String(row.systemUserId).toLowerCase(), row.name]));
}

/**
 * Advisor picks for one request at any stage (D83 (11)): the Board members and
 * consultants offered for picks, each with whether they are ticked and, when
 * ticked, who ticked them and when. A held-back person already ticked stays
 * listed so the tick can be removed. `scored` is informational only.
 */
export async function getAdvisorPicks({ requestId, actor = null }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  const id = String(requestId || '').trim().toLowerCase();
  const { scored, cycleCode, row: requestRow } = await readPickRequest(id, dependencies);
  const [directory, picks] = await Promise.all([
    dependencies.getDirectory(),
    dependencies.store.listPicksForRequest(id),
  ]);
  const emailStatus = await pickEmailStatuses({ requestId: id, cycleCode, requestRow, picks, directory, actor }, dependencies);
  const advisors = await pickableAdvisors({ getDirectory: async () => directory });
  const names = staffNames(directory);
  const ticked = new Map(picks.map((pick) => [Number(pick.rosterId), pick]));
  return {
    scored,
    readOnly: dependencies.previewReadOnly(),
    advisors: advisors
      .filter((row) => !row.held || ticked.has(row.rosterId))
      .map((row) => {
        const pick = ticked.get(row.rosterId);
        return {
          rosterId: row.rosterId,
          name: row.name,
          roleType: row.roleType,
          picked: Boolean(pick),
          pickedBy: pick ? (names.get(String(pick.pickedBy || '').toLowerCase()) || null) : null,
          pickedAt: pick?.pickedAt ? new Date(pick.pickedAt).toISOString() : null,
          email: pick && emailStatus.byRoster ? emailStatus.byRoster.get(row.rosterId) || null : null,
        };
      })
      .sort((a, b) => a.roleType.localeCompare(b.roleType) || a.name.localeCompare(b.name)),
    emailStatusUnavailable: emailStatus.unavailable,
  };
}

/**
 * Each ticked advisor's email status for this one request (decision 22):
 * `{ kind, status, sentAt, noEmail }` by roster id. Same rules as the Advisors
 * to consult tab (`getAdvisorEmailOverview`: kind from `advisorPickKind`,
 * status from `proposalSendStatus`, closed once the Board meeting has passed),
 * but read for this request only: the cycle's Board date and this request's
 * live links, reusing the request row, ticks and directory already read.
 * Without a staff identity, or when a read fails, the ticks still show,
 * without statuses.
 */
async function pickEmailStatuses({ requestId, cycleCode, requestRow, picks, directory, actor }, dependencies) {
  if (!isGuid(actor?.systemUserId) || !cycleCode) return { byRoster: null, unavailable: false };
  if (!picks.length) return { byRoster: new Map(), unavailable: false };
  try {
    const [{ expiresAt }, links] = await Promise.all([
      readExpiry(cycleCode, dependencies),
      dependencies.requestLinkState({ cycleCode, ownerStaff: actor.systemUserId.toLowerCase(), requestId }),
    ]);
    const boardPassed = Boolean(expiresAt) && expiresAt.getTime() <= dependencies.now().getTime();
    const kind = advisorPickKind(requestRow, dependencies.isolationOn());
    const people = new Map((directory?.external || [])
      .filter((row) => ADVISOR_ROLES.includes(row.roleType))
      .map((row) => [Number(row.rosterId), row]));
    const byRoster = new Map();
    for (const pick of picks) {
      const rosterId = Number(pick.rosterId);
      const status = kind === 'unclassified' || boardPassed
        ? { status: kind === 'unclassified' ? 'unclassified' : 'closed', sentAt: null }
        : proposalSendStatus({
          pickedAt: pick.pickedAt,
          links: links.filter((link) => link.list_kind === kind && Number(link.roster_id) === rosterId),
          expiresAt,
        });
      byRoster.set(rosterId, {
        kind,
        status: status.status,
        sentAt: status.sentAt || null,
        noEmail: kind === 'ordinary' && !people.get(rosterId)?.email,
      });
    }
    return { byRoster, unavailable: false };
  } catch {
    return { byRoster: null, unavailable: true };
  }
}

/**
 * The cycle's proposals the CSO may add for an advisor (the same set a Board
 * list holds), for the Add a proposal picker. Read only.
 */
export async function listAdvisorEmailCandidates({ cycleCode, listKind = 'ordinary' }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertKind(listKind);
  const code = normalizeCycle(cycleCode);
  const items = await dependencies.loadSnapshot({ cycleCode: code, listKind });
  return {
    cycleCode: code,
    listKind,
    proposals: (items || []).filter((item) => isGuid(item.requestId)).map((item) => ({
      requestId: item.requestId.toLowerCase(),
      requestNumber: String(item.requestNumber || ''),
      title: item.title || '',
      institution: item.institution || null,
    })),
  };
}

/**
 * Tick or untick one Board member or consultant on one request, at any stage.
 * A tick needs someone currently offered (Board or Consultant, not held back);
 * an untick only needs the tick to exist, so a held-back person can be removed.
 */
export async function setAdvisorPick({ requestId, rosterId, picked, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertActor(actor);
  if (dependencies.previewReadOnly()) {
    throw listError('This preview is read-only.', 'proposal_list_preview_read_only', 403);
  }
  if (typeof picked !== 'boolean') throw listError('Choose whether to tick this person.', 'proposal_list_pick_invalid', 400);
  const id = String(requestId || '').trim().toLowerCase();
  await readPickRequest(id, dependencies);
  const numericId = Number(rosterId);
  if (picked) {
    const advisor = (await pickableAdvisors(dependencies)).find((row) => row.rosterId === numericId && !row.held);
    if (!advisor) throw listError('That person is not offered as an advisor.', 'proposal_list_recipient_unresolved');
  } else {
    const existing = await dependencies.store.listPicksForRequest(id);
    if (!existing.some((pick) => Number(pick.rosterId) === numericId)) return getAdvisorPicks({ requestId: id, actor }, dependencies);
  }
  await dependencies.store.setPick(id, numericId, picked, actor.systemUserId);
  return getAdvisorPicks({ requestId: id, actor }, dependencies);
}

/**
 * Staff collation of advisor picks for one cycle and list kind, grouped by
 * advisor (alignment log D83 (11)). Read only. It is the set advisor emails
 * may contain: `advisor-email-service.js` issues links and builds each email
 * from it, never from the all-kinds display overview. Each proposal shows who ticked it and when, and its
 * Phase I status so a proposal closed since the tick is visible. `listKind`
 * splits requests as the lists do: `ordinary` shows ordinary requests, `test`
 * only Factory test requests; picks on the other kind (or on a request that
 * cannot be classified) are left out and counted. A pick whose person has left
 * the roster stays listed under "No longer on the roster". Never part of the
 * recipient page.
 */
async function applicantAkasFor(rows, strict, dependencies) {
  return dependencies.applicantAkas ? dependencies.applicantAkas(rows, { strict }) : new Map();
}

export async function getAdvisorPickCollation({ cycleCode, listKind = 'ordinary', strictNames = false, namesForRosterId = null }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertKind(listKind);
  const code = normalizeCycle(cycleCode);
  const picks = await dependencies.store.listAllPicks();
  if (!picks.length) return { cycleCode: code, listKind, advisors: [], picksHidden: 0 };
  const [directory, records] = await Promise.all([
    dependencies.getDirectory(),
    dependencies.readRequests([...new Set(picks.map((pick) => pick.requestId))]),
  ]);
  const inCycle = new Map();
  const otherKindIds = new Set();
  const keep = listKind === 'test'
    ? (row) => classifyTestRequestSnapshot(row).kind === 'synthetic'
    : (row) => testRequestCountsAsOrdinary(row);
  for (const row of records) {
    if (!isGuid(row?.akoya_requestid) || linkedCycleCode(row) !== code) continue;
    const id = row.akoya_requestid.toLowerCase();
    if (!keep(row)) { otherKindIds.add(id); continue; }
    inCycle.set(id, row);
  }
  const people = new Map((directory?.external || [])
    .filter((row) => ADVISOR_ROLES.includes(row.roleType))
    .map((row) => [Number(row.rosterId), row]));
  const names = staffNames(directory);
  // A strict read for one advisor's email covers only that advisor's proposals, so
  // an unrelated unreadable account cannot block it; other groups keep formal names.
  const nameRows = namesForRosterId == null
    ? [...inCycle.values()]
    : [...new Set(picks.filter((pick) => Number(pick.rosterId) === Number(namesForRosterId))
      .map((pick) => inCycle.get(pick.requestId)).filter(Boolean))];
  const akas = await applicantAkasFor(nameRows, strictNames, dependencies);
  const groups = new Map();
  let picksHidden = 0;
  for (const pick of picks) {
    if (otherKindIds.has(pick.requestId)) { picksHidden += 1; continue; }
    const row = inCycle.get(pick.requestId);
    if (!row) continue;
    const person = people.get(Number(pick.rosterId));
    // One group per roster id, so two former roster members never merge.
    const key = `${person ? 'roster' : 'gone'}:${pick.rosterId}`;
    if (!groups.has(key)) {
      groups.set(key, person
        ? { key, rosterId: Number(pick.rosterId), name: person.name, roleType: person.roleType, email: person.email || null, onRoster: true, proposals: [] }
        : { key, rosterId: Number(pick.rosterId), name: 'No longer on the roster', roleType: null, email: null, onRoster: false, proposals: [] });
    }
    groups.get(key).proposals.push({
      requestId: pick.requestId,
      requestNumber: String(row.akoya_requestnum ?? ''),
      title: String(row.akoya_title || '').trim() || `Request ${row.akoya_requestnum}`,
      institution: displayInstitution(row, akas),
      phaseIStatus: row.wmkf_phaseistatus_formatted || null,
      pickedBy: names.get(String(pick.pickedBy || '').toLowerCase()) || null,
      pickedAt: pick.pickedAt ? new Date(pick.pickedAt).toISOString() : null,
    });
  }
  const roleOrder = (group) => (group.onRoster ? ADVISOR_ROLES.indexOf(group.roleType) : ADVISOR_ROLES.length);
  const advisors = [...groups.values()]
    .map((group) => ({ ...group, proposals: group.proposals.sort((a, b) => a.requestNumber.localeCompare(b.requestNumber, undefined, { numeric: true })) }))
    .sort((a, b) => roleOrder(a) - roleOrder(b) || a.name.localeCompare(b.name));
  return { cycleCode: code, listKind, advisors, picksHidden };
}

/**
 * Which kind of request a pick is on, for the advisor email tab: `ordinary`,
 * `test` (a Factory test request) or `unclassified` (cannot be decided, never
 * sendable). With test isolation off every request counts as ordinary and
 * nothing is labelled TEST (test sends are then refused).
 */
export function advisorPickKind(row, isolationOn) {
  if (!isolationOn) return 'ordinary';
  const kind = classifyTestRequestSnapshot(row).kind;
  if (kind === 'ordinary') return 'ordinary';
  if (kind === 'synthetic') return 'test';
  return 'unclassified';
}

function sameGuid(left, right) {
  return Boolean(left) && String(left).toLowerCase() === String(right || '').toLowerCase();
}

/**
 * The Advisors to consult tab (decision 22): every pick in the cycle, of every
 * kind, grouped by advisor, each proposal with its kind, institution, who
 * recommended it and its send status; per advisor and kind the count of new
 * proposals, the last confirmed email and any unresolved send. Display only:
 * links are issued by the kind-filtered `getAdvisorPickCollation`, never from
 * this projection. Test statuses are the signed-in staff member's own.
 * `isTestRequest` matches the TEST badge (a Factory or intake test request)
 * and lets staff hide test requests; it never changes `kind` or a send.
 */
export async function getAdvisorEmailOverview({ cycleCode, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertActor(actor);
  const code = normalizeCycle(cycleCode);
  const isolationOn = dependencies.isolationOn();
  const ownerStaff = actor.systemUserId.toLowerCase();
  const [picks, { meetingDate, expiresAt }, csoId, sendState] = await Promise.all([
    dependencies.store.listAllPicks(),
    readExpiry(code, dependencies),
    // An unreadable CSO setting shows as unavailable; nobody may send meanwhile.
    dependencies.getCsoSystemUserId().catch(() => undefined),
    dependencies.emailState({ cycleCode: code, ownerStaff }),
  ]);
  const boardPassed = Boolean(expiresAt) && expiresAt.getTime() <= dependencies.now().getTime();
  const base = {
    cycleCode: code,
    meetingDate,
    boardDateMissing: !expiresAt,
    boardPassed,
    isolationOn,
    csoAssigned: Boolean(csoId),
    csoUnavailable: csoId === undefined,
    actorIsCso: sameGuid(csoId, ownerStaff),
    advisors: [],
  };
  // An unconfirmed send stays listed even after its last tick is removed, so
  // Check again and Mark as sent remain reachable while it blocks the next email.
  if (!picks.length && !sendState.unresolved.length) return base;
  const [directory, records] = await Promise.all([
    dependencies.getDirectory(),
    picks.length ? dependencies.readRequests([...new Set(picks.map((pick) => pick.requestId))]) : [],
  ]);
  const inCycle = new Map();
  for (const row of records) {
    if (!isGuid(row?.akoya_requestid) || linkedCycleCode(row) !== code) continue;
    inCycle.set(row.akoya_requestid.toLowerCase(), row);
  }
  const people = new Map((directory?.external || [])
    .filter((row) => ADVISOR_ROLES.includes(row.roleType))
    .map((row) => [Number(row.rosterId), row]));
  const names = staffNames(directory);
  const akas = await applicantAkasFor([...inCycle.values()], false, dependencies);
  const linksByPick = new Map();
  for (const link of sendState.links) {
    const key = `${link.list_kind}:${Number(link.roster_id)}:${String(link.request_id).toLowerCase()}`;
    if (!linksByPick.has(key)) linksByPick.set(key, []);
    linksByPick.get(key).push(link);
  }
  const groups = new Map();
  const groupFor = (rosterId) => {
    const person = people.get(Number(rosterId));
    const key = `${person ? 'roster' : 'gone'}:${rosterId}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        rosterId: Number(rosterId),
        name: person ? person.name : 'No longer on the roster',
        roleType: person ? person.roleType : null,
        email: person ? person.email || null : null,
        onRoster: Boolean(person),
        proposals: [],
      });
    }
    return groups.get(key);
  };
  for (const pick of picks) {
    const row = inCycle.get(pick.requestId);
    if (!row) continue;
    const key = groupFor(pick.rosterId).key;
    const kind = advisorPickKind(row, isolationOn);
    const status = kind === 'unclassified' || boardPassed
      ? { status: kind === 'unclassified' ? 'unclassified' : 'closed', sentAt: null }
      : proposalSendStatus({
        pickedAt: pick.pickedAt,
        links: linksByPick.get(`${kind}:${Number(pick.rosterId)}:${pick.requestId}`) || [],
        expiresAt,
      });
    groups.get(key).proposals.push({
      requestId: pick.requestId,
      requestNumber: String(row.akoya_requestnum ?? ''),
      title: String(row.akoya_title || '').trim() || `Request ${row.akoya_requestnum}`,
      institution: displayInstitution(row, akas),
      kind,
      // Display only (the staff Show/Hide for test requests); `kind` alone decides who may be emailed.
      isTestRequest: isolationOn && ['synthetic', 'anomaly'].includes(classifyTestRequestSnapshot(row).kind),
      pickedBy: names.get(String(pick.pickedBy || '').toLowerCase()) || null,
      pickedAt: pick.pickedAt ? new Date(pick.pickedAt).toISOString() : null,
      ...status,
    });
  }
  const lastSent = new Map(sendState.lastSent.map((row) => [`${row.list_kind}:${Number(row.roster_id)}`, new Date(row.sent_at).toISOString()]));
  const unresolved = new Map(sendState.unresolved.map((row) => [`${row.list_kind}:${Number(row.roster_id)}`, {
    operationId: row.operation_id,
    // Not secret: lets "Check again" re-run the same send after a reload.
    previewHash: row.preview_hash || null,
    sendRequestedAt: row.send_requested_at ? new Date(row.send_requested_at).toISOString() : null,
  }]));
  for (const row of sendState.unresolved) groupFor(Number(row.roster_id));
  const roleOrder = (group) => (group.onRoster ? ADVISOR_ROLES.indexOf(group.roleType) : ADVISOR_ROLES.length);
  base.advisors = [...groups.values()]
    .map((group) => {
      const proposals = group.proposals.sort((a, b) => a.requestNumber.localeCompare(b.requestNumber, undefined, { numeric: true }));
      const scope = (kind) => ({
        total: proposals.filter((p) => p.kind === kind).length,
        // After the Board meeting every link has ended (status `closed`): nothing is new any more.
        newCount: proposals.filter((p) => p.kind === kind && p.status !== 'sent' && p.status !== 'closed').length,
        lastSentAt: lastSent.get(`${kind}:${group.rosterId}`) || null,
        unresolved: unresolved.get(`${kind}:${group.rosterId}`) || null,
      });
      return { ...group, proposals, ordinary: scope('ordinary'), test: scope('test') };
    })
    .sort((a, b) => roleOrder(a) - roleOrder(b) || a.name.localeCompare(b.name));
  return base;
}
