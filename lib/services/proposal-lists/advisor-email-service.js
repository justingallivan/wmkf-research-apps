/**
 * Advisor emails sent from Share Proposals
 * (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md, decision 22; migration 118).
 *
 * The CSO reviews one advisor at a time, previews, and sends through Dynamics
 * from her own mailbox. Prepare issues or reuses the advisor's links (the
 * kind-filtered collation, never the all-kinds display) and records the
 * attempt with its items and hashes; send recomputes everything under a lease,
 * refuses if anything changed since the preview, then creates and sends the
 * Dynamics activity with a correlation key, following the agenda send
 * (lib/services/meeting-tracker/agenda-service.js). Nothing composed and no
 * URL is stored; the body is re-rendered from the authored message and the
 * send’s sealed feedback token (individual tokens for legacy previews).
 *
 * Who: an ordinary email only by the person in the CSO role
 * (`getRole('cso')`); a test email (Factory test requests only) by any staff
 * member, always to their own address. ASSUMES a trusted DAL context.
 */
import crypto from 'node:crypto';
import * as emailActivityAdapter from '../../dataverse/adapters/email-activity.js';
import * as systemUserAdapter from '../../dataverse/adapters/system-user.js';
import * as prefs from '../../dataverse/adapters/user-preference.js';
import { resolveSystemUserToProfile } from '../dataverse-identity-map.js';
import { DatabaseService } from '../database-service.js';
import { resolveSignatureForProfile } from '../email-signature.js';
import { getSettingStrict } from '../settings-service.js';
import { getRole } from '../board-writeups/config.js';
import { ServiceHttpError } from '../service-http-error';
import { isGuid } from '../../utils/guid.js';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors.js';
import { isProposalListSchemaReady } from '../../utils/proposal-list-readiness.js';
import { resolvePreviewReadOnly } from '../workbench/preview-read-only.js';
import { testRequestIsolationEnabled } from '../test-requests/isolation.js';
import { testRequestRecipientsAllowed } from '../test-requests/email-allowlist.js';
import { listProposalDocuments } from '../workbench-proposal-documents';
import { PREFERENCE_KEYS, readEmailSignaturePreference } from '../../../shared/config/reviewerFinderPreferences.js';
import {
  ADVISOR_EMAIL_SEED, resolveAdvisorEmailTemplate, validateAdvisorEmailTemplate,
} from '../../../shared/config/advisorEmail.js';
import { getAdvisorPickCollation } from './list-link-service';
import {
  ADVISOR_LINK_DEPENDENCIES, tokenCeilingMs, buildAdvisorProposalUrl, issueAdvisorLinks, readAdvisorLinkExpiry, unsealToken,
} from './advisor-link-service';
import { getBriefingBaseUrl } from '../deliberation-briefing/briefing-link-service';
import { FEEDBACK_AUDIENCE, FEEDBACK_OP } from './feedback-request';
import { computePreviewHash, renderAdvisorEmailHtml, sha256 } from './advisor-email-model';
import * as emailStore from './advisor-email-store';

const SEND_ACCEPTED_STATUS_CODES = new Set([3, 6, 7]);
const SEND_TERMINAL_STATUS_CODES = new Set([2, 4, 5, 8]);
const KINDS = ['ordinary', 'test'];
const TEMPLATE_KEY = PREFERENCE_KEYS.ADVISOR_EMAIL_TEMPLATE;

const DEFAULT_DEPENDENCIES = Object.freeze({
  ...ADVISOR_LINK_DEPENDENCIES,
  schemaReady: isProposalListSchemaReady,
  previewReadOnly: () => resolvePreviewReadOnly(),
  collation: (args) => getAdvisorPickCollation(args),
  getCsoSystemUserId: async () => (await getRole('cso')).value?.systemUserId || null,
  isolationOn: () => testRequestIsolationEnabled(),
  testRecipientsAllowed: (recipients) => testRequestRecipientsAllowed(recipients),
  staffVersionReady: async (requestId, requestNumber, cycleCode) => {
    const result = await listProposalDocuments(requestId, requestNumber, cycleCode);
    return result?.staffVersion?.found === true;
  },
  resolveSignature: async (systemUserId) => {
    const user = await systemUserAdapter.getByIdWithSelect(systemUserId, 'systemuserid,fullname,internalemailaddress,isdisabled');
    if (!user?.internalemailaddress || user.isdisabled === true) {
      throw emailError('Your email signature could not be read. Try again.', 'advisor_email_signature_unavailable', 503);
    }
    const profileId = await resolveSystemUserToProfile(systemUserId).catch(() => null);
    const preferences = profileId ? await DatabaseService.getUserPreferences(profileId, false).catch(() => ({})) : {};
    const saved = readEmailSignaturePreference(preferences);
    return resolveSignatureForProfile({
      [PREFERENCE_KEYS.EMAIL_SIGNATURE]: {
        ...saved,
        name: saved.name || user.fullname || user.internalemailaddress,
        email: saved.email || user.internalemailaddress,
      },
    }).signature;
  },
  emailStore,
  createEmailActivity: emailActivityAdapter.create,
  getEmailActivity: emailActivityAdapter.getById,
  findEmailByCorrelation: emailActivityAdapter.findByCorrelation,
  sendEmail: emailActivityAdapter.send,
  impersonationEnabled: () => process.env.DYNAMICS_IMPERSONATION_ENABLED === 'true',
  getSettingStrict,
  prefs,
  randomUUID: () => crypto.randomUUID(),
  now: () => new Date(),
});

function emailError(message, code, httpStatus = 409, extras = {}) {
  return new ServiceHttpError(message, { httpStatus, code, body: { error: message, code, ...extras } });
}

function sameId(left, right) {
  return Boolean(left) && String(left).toLowerCase() === String(right || '').toLowerCase();
}

function normalizeCycle(cycleCode) {
  const code = String(cycleCode || '').trim().toUpperCase();
  if (!/^[JD]\d{2}$/.test(code)) throw emailError('Choose a valid grant cycle.', 'advisor_email_cycle_invalid', 400);
  return code;
}

function assertRosterId(rosterId) {
  const id = Number(rosterId);
  if (!Number.isInteger(id) || id <= 0) throw emailError('Choose an advisor.', 'advisor_email_advisor_invalid', 400);
  return id;
}

/** The sender: the session's Dynamics system user and Azure address, never a fallback address. */
function requireSender(actor) {
  if (!isGuid(actor?.systemUserId || '')) {
    throw emailError('Your staff account is not linked to a Dynamics identity.', 'advisor_email_actor_required', 403);
  }
  const fromEmail = String(actor.azureEmail || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail)) {
    throw emailError('Your account has no sending address.', 'advisor_email_sender_invalid', 400);
  }
  return { systemUserId: actor.systemUserId.toLowerCase(), fromEmail };
}

function assertReady(dependencies) {
  if (!dependencies.schemaReady()) {
    throw emailError('Proposal lists are not enabled in this environment.', 'proposal_list_schema_not_ready', 503);
  }
}

function assertWritable(dependencies) {
  if (dependencies.previewReadOnly()) throw emailError('This preview is read-only.', 'advisor_email_preview_read_only', 403);
}

/**
 * Ordinary emails: only the CSO. Test emails: any staff member, only while
 * test isolation is on (otherwise nothing can be told apart as a test).
 */
async function assertMaySend(listKind, sender, dependencies) {
  if (!KINDS.includes(listKind)) throw emailError('Choose a valid list type.', 'advisor_email_kind_invalid', 400);
  if (listKind === 'test') {
    if (!dependencies.isolationOn()) {
      throw emailError('Test emails need test request isolation, which is off here.', 'advisor_email_test_isolation_off', 409);
    }
    return;
  }
  let csoId;
  try {
    csoId = await dependencies.getCsoSystemUserId();
  } catch {
    throw emailError('The CSO assignment could not be read. Try again.', 'advisor_email_cso_unavailable', 503);
  }
  if (!csoId) throw emailError('No CSO is assigned. Assign the CSO in Staffing first.', 'advisor_email_cso_unassigned', 409);
  if (!sameId(csoId, sender.systemUserId)) {
    throw emailError('Only the CSO sends these emails.', 'advisor_email_not_cso', 403);
  }
}

function ownerFor(listKind, sender) {
  return listKind === 'test' ? sender.systemUserId : null;
}

function projectSend(row) {
  if (!row) return null;
  return {
    operationId: row.operation_id,
    listKind: row.list_kind,
    rosterId: Number(row.roster_id),
    recipientName: row.recipient_name,
    recipientEmail: row.recipient_email,
    subject: row.subject,
    state: row.state,
    sendRequestedAt: row.send_requested_at ? new Date(row.send_requested_at).toISOString() : null,
    sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
    resolvedManually: Boolean(row.resolved_at),
    lastErrorCode: row.last_error_code || null,
  };
}

function unresolvedError(row) {
  return emailError(
    'An earlier email to this person is not confirmed yet. Check it before sending another.',
    'advisor_email_unresolved',
    409,
    { pendingSend: projectSend(row) },
  );
}

/** Read the advisor's group from the kind-filtered collation (what links may be issued for). */
async function readAdvisorGroup(code, listKind, rosterId, dependencies) {
  // Strict AKAs (plan 2026-12-19): preview and send both hash the institution,
  // so an unreadable account stops both rather than showing a formal name.
  const collation = await dependencies.collation({ cycleCode: code, listKind, strictNames: true, namesForRosterId: rosterId });
  return (collation?.advisors || []).find((row) => row.onRoster && row.rosterId === rosterId) || null;
}

async function resolveRecipient(listKind, group, sender, dependencies) {
  if (listKind === 'test') {
    // A test email goes only to the signed-in staff member, and only if allowed for test requests.
    const decision = await dependencies.testRecipientsAllowed([sender.fromEmail]);
    if (!decision?.allowed) {
      throw emailError('Your address is not allowed to receive test request email.', 'advisor_email_test_recipient_refused', 403);
    }
    return sender.fromEmail;
  }
  const email = String(group.email || '').trim().toLowerCase();
  if (!email) throw emailError(`${group.name} has no email address on the roster.`, 'advisor_email_no_recipient');
  return email;
}

async function requireLiveExpiry(code, dependencies) {
  const { meetingDate, expiresAt } = await readAdvisorLinkExpiry(code, dependencies);
  if (!expiresAt) {
    throw emailError('This cycle has no Board meeting date, so the links have no end date. Set the date first.', 'advisor_email_meeting_date_missing');
  }
  if (expiresAt.getTime() <= dependencies.now().getTime()) {
    throw emailError('This cycle’s Board meeting has passed.', 'advisor_email_meeting_date_passed');
  }
  return { meetingDate, expiresAt };
}

/** Order: new first, then sent earlier, each by request number. */
function orderEntries(entries) {
  const byNumber = (a, b) => a.requestNumber.localeCompare(b.requestNumber, undefined, { numeric: true });
  return [
    ...entries.filter((entry) => entry.section === 'new').sort(byNumber),
    ...entries.filter((entry) => entry.section === 'earlier').sort(byNumber),
  ];
}

function renderEntries({ message, entries, signature, feedbackToken }) {
  const toItem = (entry) => ({
    requestNumber: entry.requestNumber, title: entry.title, institution: entry.institution, url: feedbackToken ? undefined : buildAdvisorProposalUrl(entry.jwt),
  });
  return renderAdvisorEmailHtml({
    feedbackUrl: feedbackToken ? `${getBriefingBaseUrl(process.env)}/external/proposal-list/feedback/${feedbackToken}` : undefined,
    message,
    newItems: entries.filter((entry) => entry.section === 'new').map(toItem),
    earlierItems: entries.filter((entry) => entry.section === 'earlier').map(toItem),
    signature,
  });
}

/**
 * Prepare one advisor's email: issue or reuse their links, split them into new
 * and sent earlier, render the exact email, record the attempt, and return the
 * preview. Nothing is sent.
 */
export async function prepareAdvisorEmailSend({ cycleCode, listKind, rosterId, subject, message, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  const sender = requireSender(actor);
  await assertMaySend(listKind, sender, dependencies);
  assertWritable(dependencies);
  const code = normalizeCycle(cycleCode);
  const id = assertRosterId(rosterId);
  const ownerStaff = ownerFor(listKind, sender);

  const unresolved = await dependencies.emailStore.getUnresolvedSend({ cycleCode: code, listKind, rosterId: id, ownerStaff });
  if (unresolved) throw unresolvedError(unresolved);

  const group = await readAdvisorGroup(code, listKind, id, dependencies);
  if (!group || !group.proposals?.length) {
    throw emailError('No proposals are recommended for this person in this cycle. Refresh the page.', 'advisor_email_nothing_ticked', 404);
  }
  const resolved = resolveAdvisorEmailTemplate({ subject, body: message }, group.name);
  if (!resolved.valid) {
    throw emailError('Write a one-line subject and a message of at most 20,000 characters. The only placeholder is {{name}}.', 'advisor_email_template_invalid', 400);
  }
  const recipientEmail = await resolveRecipient(listKind, group, sender, dependencies);
  const { meetingDate, expiresAt } = await requireLiveExpiry(code, dependencies);

  const issued = await issueAdvisorLinks({ code, listKind, group, recipientEmail, expiresAt, actor: { systemUserId: sender.systemUserId } }, dependencies);
  if (!issued.links.length) {
    throw emailError('None of the recommended proposals can be sent, or they were just removed. Refresh the page.', 'advisor_email_nothing_usable');
  }
  const sentLinks = await sentLinkIds(code, ownerStaff, dependencies);
  const entries = orderEntries(issued.links.map((entry) => ({ ...entry, section: sentLinks.has(entry.row.id) ? 'earlier' : 'new' })));
  const signature = await dependencies.resolveSignature(sender.systemUserId);
  const operationId = dependencies.randomUUID();
  const feedback = await dependencies.mint({
    subject: operationId, audience: FEEDBACK_AUDIENCE, ops: [FEEDBACK_OP],
    // The meeting can move. Every item still enforces its own live expiry.
    expiresAt: new Date(Math.max(...entries.map(entry => tokenCeilingMs(entry.jwt)))),
  });
  const html = renderEntries({ message: resolved.value.body, entries, signature, feedbackToken: feedback.jwt });
  const items = entries.map((entry, position) => ({ linkId: entry.row.id, section: entry.section, position, title: entry.title, institution: entry.institution }));
  const previewHash = computePreviewHash({ html, fromEmail: sender.fromEmail, recipientEmail, subject: resolved.value.subject, items });

  const row = await dependencies.emailStore.createSendWithItems({
    feedbackDigest: feedback.hash, feedbackCiphertext: dependencies.seal(feedback.jwt),
    operationId, cycleCode: code, listKind, rosterId: id, ownerStaff, recipientName: group.name, recipientEmail,
    fromEmail: sender.fromEmail, actingUserSystemId: sender.systemUserId, subject: resolved.value.subject,
    messageText: resolved.value.body, bodySha256: sha256(html), previewHash, items,
  });
  if (!row) throw emailError('The email could not be prepared. Try again.', 'advisor_email_prepare_failed', 500);

  const missingStaffVersion = [];
  for (const entry of entries) {
    let ready = null;
    try {
      ready = await dependencies.staffVersionReady(entry.requestId, entry.requestNumber, code);
    } catch {
      ready = null;
    }
    if (ready === false) missingStaffVersion.push(entry.requestNumber);
  }
  return {
    operationId,
    previewHash,
    cycleCode: code,
    listKind,
    meetingDate,
    from: sender.fromEmail,
    to: recipientEmail,
    recipientName: group.name,
    subject: resolved.value.subject,
    html,
    proposals: entries.map((entry) => ({
      requestId: entry.requestId, requestNumber: entry.requestNumber, title: entry.title,
      institution: entry.institution, section: entry.section,
    })),
    skipped: issued.skipped,
    missingStaffVersion,
  };
}

/** Link ids that were in a confirmed email (ordinary, or the owner's own test sends). */
async function sentLinkIds(code, ownerStaff, dependencies) {
  // The state read needs a GUID owner; an ordinary prepare passes a nil owner, which matches no test link.
  const owner = ownerStaff || '00000000-0000-0000-0000-000000000000';
  const state = await dependencies.emailStore.listCycleSendState({ cycleCode: code, ownerStaff: owner });
  return new Set(state.links.filter((link) => link.last_sent_at).map((link) => link.id));
}

/**
 * Recompute the prepared email under the lease and refuse if anything the
 * CSO confirmed has changed: sender, CSO role, recipient, the advisor's
 * proposals, each link (same pick, live, current end date), or the rendered
 * body. Returns nothing; throws `advisor_email_stale` with what changed.
 */
async function assertSendCurrent(attempt, sender, dependencies) {
  const changed = (what) => emailError(
    `${what} Review the email again before sending.`,
    'advisor_email_stale',
    409,
  );
  if (attempt.from_email !== sender.fromEmail || !sameId(attempt.acting_user_system_id, sender.systemUserId)) {
    throw emailError('This email was prepared by a different staff sender.', 'advisor_email_actor_mismatch', 403);
  }
  await assertMaySend(attempt.list_kind, sender, dependencies);
  const code = attempt.cycle_code;
  const ownerStaff = attempt.owner_staff ? String(attempt.owner_staff).toLowerCase() : null;
  const later = await dependencies.emailStore.getSentSince({
    cycleCode: code, listKind: attempt.list_kind, rosterId: Number(attempt.roster_id), ownerStaff, operationId: attempt.operation_id,
  });
  if (later) throw changed('Another email to this person was sent after this preview.');
  const { expiresAt } = await requireLiveExpiry(code, dependencies);
  const group = await readAdvisorGroup(code, attempt.list_kind, Number(attempt.roster_id), dependencies);
  if (!group) throw changed('This person no longer has recommended proposals, or left the roster.');
  const recipientEmail = await resolveRecipient(attempt.list_kind, group, sender, dependencies);
  if (recipientEmail !== attempt.recipient_email) throw changed('The recipient’s email address changed.');

  const items = await dependencies.emailStore.listSendItems(attempt.operation_id);
  // The same proposals issuance can link (a GUID and a usable request number).
  const current = new Map(group.proposals
    .filter((p) => isGuid(p.requestId) && /^\d{1,12}$/.test(String(p.requestNumber || '')))
    .map((p) => [p.requestId.toLowerCase(), p]));
  const itemRequests = new Set(items.map((item) => String(item.request_id).toLowerCase()));
  if (itemRequests.size !== current.size || [...current.keys()].some((requestId) => !itemRequests.has(requestId))) {
    throw changed('The recommended proposals changed.');
  }
  const entries = [];
  for (const item of items) {
    if (item.revoked_at || item.pick_live !== true || new Date(item.expires_at).getTime() !== expiresAt.getTime()) {
      throw changed('A proposal link was switched off, replaced, or its end date changed.');
    }
    const jwt = unsealToken(item, dependencies);
    if (!jwt) throw changed('A proposal link can no longer be read.');
    const proposal = current.get(String(item.request_id).toLowerCase());
    if (attempt.feedback_digest && (item.feedback_title !== proposal.title
      || item.feedback_institution !== (proposal.institution || null)
      || item.request_number !== String(proposal.requestNumber))) {
      throw changed('A title, institution, or request number changed.');
    }
    entries.push({
      requestId: String(item.request_id).toLowerCase(),
      requestNumber: String(item.request_number),
      title: proposal.title,
      institution: proposal.institution || null,
      section: item.section,
      jwt,
      row: { id: item.link_id },
    });
  }
  const signature = await dependencies.resolveSignature(sender.systemUserId);
  let feedbackToken;
  if (attempt.feedback_digest || attempt.feedback_ciphertext) {
    feedbackToken = unsealToken({
      token_digest: attempt.feedback_digest, token_ciphertext: attempt.feedback_ciphertext,
    }, dependencies);
    if (!feedbackToken) throw changed('The feedback link can no longer be read.');
  }
  const html = renderEntries({ message: attempt.message_text, entries, signature, feedbackToken });
  const previewHash = computePreviewHash({
    html, fromEmail: sender.fromEmail, recipientEmail, subject: attempt.subject,
    items: entries.map((entry) => ({ linkId: entry.row.id, section: entry.section })),
  });
  if (sha256(html) !== attempt.body_sha256 || previewHash !== attempt.preview_hash) {
    throw changed('A title, institution, or your signature changed.');
  }
  return html;
}

function correlationKey(attempt) {
  return `wmkf-advisor-email:${attempt.operation_id}`;
}

async function recoverEmailActivity(attempt, dependencies) {
  if (attempt.dynamics_email_id) return dependencies.getEmailActivity(attempt.dynamics_email_id);
  const matches = await dependencies.findEmailByCorrelation(correlationKey(attempt));
  if (matches.length > 1) {
    throw emailError('More than one Dynamics email has this send’s identity.', 'advisor_email_ambiguous', 500);
  }
  return matches[0] || null;
}

async function persistEmailIdentity(attempt, emailId, dependencies) {
  if (!isGuid(emailId || '')) {
    throw emailError('Dynamics returned an invalid email identity.', 'advisor_email_identity_invalid', 502);
  }
  if (attempt.dynamics_email_id) {
    if (!sameId(attempt.dynamics_email_id, emailId)) {
      throw emailError('The send record and Dynamics point at different emails.', 'advisor_email_identity_mismatch', 500);
    }
    return attempt;
  }
  let writeError = null;
  try {
    const persisted = await dependencies.emailStore.recordEmailActivity(attempt, emailId);
    if (persisted) return persisted;
  } catch (error) {
    writeError = error;
  }
  const recovered = await recoverEmailActivity(attempt, dependencies);
  if (!recovered) {
    if (writeError) throw writeError;
    throw emailError('The Dynamics email identity could not be saved.', 'advisor_email_persist_failed', 502);
  }
  if (!sameId(recovered.activityid, emailId)) {
    throw emailError('The correlation found a different Dynamics email.', 'advisor_email_identity_mismatch', 500);
  }
  const retried = await dependencies.emailStore.recordEmailActivity(attempt, recovered.activityid);
  if (!retried) throw emailError('The recovered Dynamics email identity could not be saved.', 'advisor_email_persist_failed', 502);
  return retried;
}

/**
 * The activity must be exactly this email: same subject, body (by hash),
 * correlation key, sender, one To (the stored recipient), and no CC or BCC.
 */
function assertEmailActivityMatches(attempt, email) {
  const parties = Array.isArray(email?.email_activity_parties) ? email.email_activity_parties : null;
  // Every party row counts, with or without an address: a recipient bound
  // only through its lookup still receives the email.
  const of = (mask) => (parties || []).filter((party) => Number(party.participationtypemask) === mask);
  const address = (party) => String(party?.addressused || '').trim().toLowerCase();
  const [from, to, cc, bcc] = [1, 2, 3, 4].map(of);
  if (!parties
    || email?.subject !== attempt.subject
    || sha256(email?.description ?? '') !== attempt.body_sha256
    || email?.subcategory !== correlationKey(attempt)
    // The shared transport binds the sender party by address
    // (createEmailActivity → resolveSystemUser(from)), so the sender is checked
    // by address; SendEmail itself runs as the acting user.
    || from.length !== 1 || address(from[0]) !== attempt.from_email
    || to.length !== 1 || address(to[0]) !== attempt.recipient_email
    || cc.length || bcc.length) {
    throw emailError('The Dynamics email no longer matches this preview.', 'advisor_email_mismatch', 500);
  }
}

/** Close a send that never went out (lease-guarded); an unrecorded close is an error, not a silent block. */
async function closeBeforeDispatch(attempt, status, message, dependencies) {
  const closed = await dependencies.emailStore.recordTerminalFailure(attempt, status, message).catch(() => null);
  if (!closed) throw emailError('The send could not be closed after a Dynamics change. Check again.', 'advisor_email_persist_failed', 502);
  return closed;
}

/**
 * Send a prepared email. Repeating the same send is safe: an accepted send is
 * reported again, and an earlier attempt is reconciled before anything new.
 */
export async function sendAdvisorEmail({ operationId, previewHash, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  if (!isGuid(operationId || '') || !/^[0-9a-f]{64}$/.test(String(previewHash || ''))) {
    throw emailError('This send request is not valid. Review the email again.', 'advisor_email_identity_invalid', 400);
  }
  const sender = requireSender(actor);
  assertWritable(dependencies);
  let existing = await dependencies.emailStore.getSend(operationId);
  if (!existing || !sameId(existing.acting_user_system_id, sender.systemUserId)) {
    throw emailError('This email preview was not found. Review the email again.', 'advisor_email_not_found', 404);
  }
  if (existing.preview_hash !== previewHash) {
    throw emailError('This is not the preview you reviewed. Review the email again.', 'advisor_email_preview_mismatch', 409);
  }
  if (existing.state === 'sent') return { send: projectSend(existing), reused: true };
  if (existing.state === 'failed') {
    throw emailError('Dynamics closed this email without sending it. Review the email again.', 'advisor_email_send_terminal', 409, { failedSend: projectSend(existing) });
  }
  const scope = {
    cycleCode: existing.cycle_code, listKind: existing.list_kind, rosterId: Number(existing.roster_id),
    ownerStaff: existing.owner_staff ? String(existing.owner_staff).toLowerCase() : null,
  };
  const competing = await dependencies.emailStore.getUnresolvedSend(scope);
  if (competing && !sameId(competing.operation_id, operationId)) throw unresolvedError(competing);

  let attempt = await dependencies.emailStore.claimSend(operationId);
  if (!attempt) {
    existing = await dependencies.emailStore.getSend(operationId);
    if (existing?.state === 'sent') return { send: projectSend(existing), reused: true };
    throw emailError('This email is already being sent. Wait a moment, then check again.', 'advisor_email_in_progress', 409, { inProgress: true });
  }
  try {
    // Once send intent is durable, reconcile transport before any freshness
    // check: Dynamics may already have accepted the email.
    if (attempt.send_requested_at && attempt.dynamics_email_id) {
      const reconciled = await dependencies.getEmailActivity(attempt.dynamics_email_id).catch(() => null);
      const statusCode = Number(reconciled?.statuscode);
      if (SEND_ACCEPTED_STATUS_CODES.has(statusCode)) {
        const sent = await dependencies.emailStore.recordSent(attempt, reconciled);
        if (!sent) throw emailError('The confirmed send could not be recorded.', 'advisor_email_persist_failed', 502);
        return { send: projectSend(sent), reused: true };
      }
      if (SEND_TERMINAL_STATUS_CODES.has(statusCode)) {
        const reason = `Dynamics closed the email with status ${statusCode} without sending it.`;
        attempt = await dependencies.emailStore.recordTerminalFailure(attempt, reconciled || {}, reason);
        if (!attempt) throw emailError('The closed Dynamics status could not be recorded.', 'advisor_email_terminal_persist_failed', 502);
        throw emailError(`${reason} Review the email again.`, 'advisor_email_send_terminal', 409, { failedSend: projectSend(attempt) });
      }
      if (statusCode === 1) {
        attempt = await dependencies.emailStore.recordDraftReconciled(attempt, reconciled);
        if (!attempt) throw emailError('The Draft status could not be reconciled. Try again.', 'advisor_email_draft_reconcile_failed', 502);
      } else {
        throw emailError(
          'Dynamics has not confirmed this email yet. Check again before sending another.',
          'advisor_email_unconfirmed',
          202,
          { pendingSend: projectSend(attempt) },
        );
      }
    }
    if (!dependencies.impersonationEnabled()) {
      throw emailError('Sending as yourself through Dynamics is not enabled here.', 'advisor_email_impersonation_required', 503);
    }

    const html = await assertSendCurrent(attempt, sender, dependencies);
    let email = await recoverEmailActivity(attempt, dependencies);
    if (!email && attempt.dynamics_email_id) {
      throw emailError('The Dynamics email for this send could not be found.', 'advisor_email_missing', 409);
    }
    if (email && !attempt.dynamics_email_id) attempt = await persistEmailIdentity(attempt, email.activityid, dependencies);
    if (!email) {
      try {
        const emailId = await dependencies.createEmailActivity({
          subject: attempt.subject,
          body: html,
          from: attempt.from_email,
          to: [attempt.recipient_email],
          correlationKey: correlationKey(attempt),
          actingUserSystemId: sender.systemUserId,
          noFallback: true,
        });
        attempt = await persistEmailIdentity(attempt, emailId, dependencies);
        email = await dependencies.getEmailActivity(attempt.dynamics_email_id);
      } catch (error) {
        email = await recoverEmailActivity(attempt, dependencies);
        if (!email) throw error;
        attempt = await persistEmailIdentity(attempt, email.activityid, dependencies);
      }
    }
    assertEmailActivityMatches(attempt, email);
    if (attempt.list_kind === 'test') {
      const decision = await dependencies.testRecipientsAllowed([attempt.recipient_email]);
      if (!decision?.allowed || attempt.recipient_email !== sender.fromEmail) {
        throw emailError('A test email may go only to you.', 'advisor_email_test_recipient_refused', 403);
      }
    }

    const before = await dependencies.getEmailActivity(attempt.dynamics_email_id);
    if (SEND_ACCEPTED_STATUS_CODES.has(Number(before?.statuscode))) {
      const sent = await dependencies.emailStore.recordSent(attempt, before);
      if (!sent) throw emailError('The confirmed send could not be recorded.', 'advisor_email_persist_failed', 502);
      return { send: projectSend(sent), reused: true };
    }
    assertEmailActivityMatches(attempt, before);
    await assertSendCurrent(attempt, sender, dependencies);
    let intent;
    try {
      intent = await dependencies.emailStore.recordSendRequested(attempt);
    } catch (error) {
      const pending = await dependencies.emailStore.getUnresolvedSend(scope).catch(() => null);
      if (pending && !sameId(pending.operation_id, operationId)) throw unresolvedError(pending);
      throw error;
    }
    if (intent.conflict === 'unresolved') throw unresolvedError(intent.other);
    if (intent.conflict === 'sent_since') {
      throw emailError('Another email to this person was sent after this preview. Review the email again before sending.', 'advisor_email_stale', 409);
    }
    attempt = intent.row;
    if (!attempt) throw emailError('The send could not be recorded before sending.', 'advisor_email_request_persist_failed', 502);
    attempt = await dependencies.emailStore.renewSendLease(attempt);
    if (!attempt) throw emailError('The send timed out before it went out. Try again.', 'advisor_email_lease_lost', 409);
    // Last read before dispatch: the draft that goes out must still be the one
    // reviewed (one To, the reviewed recipient, no CC/BCC, same subject and
    // body). A changed draft is closed as failed, so a fresh preview is needed.
    // Nothing has been dispatched by this call yet, so no failure here may
    // leave the advisor blocked behind an unresolved send.
    let latest;
    try {
      latest = await dependencies.getEmailActivity(attempt.dynamics_email_id);
    } catch (error) {
      if (isDataverseRecordNotFound(error)) {
        await closeBeforeDispatch(attempt, {}, 'The Dynamics email was deleted before it was sent.', dependencies);
        throw emailError('The Dynamics email was deleted before it was sent. Review the email again.', 'advisor_email_draft_missing', 409);
      }
      const reverted = await dependencies.emailStore.recordDraftReconciled(attempt).catch(() => null);
      if (!reverted) throw emailError('The send could not be reset after a Dynamics error. Check again.', 'advisor_email_persist_failed', 502);
      throw emailError('Dynamics could not be read before sending. Nothing was sent. Try again.', 'advisor_email_dynamics_unavailable', 503);
    }
    if (SEND_ACCEPTED_STATUS_CODES.has(Number(latest?.statuscode))) {
      const sent = await dependencies.emailStore.recordSent(attempt, latest);
      if (!sent) throw emailError('The confirmed send could not be recorded.', 'advisor_email_persist_failed', 502);
      return { send: projectSend(sent), reused: true };
    }
    try {
      assertEmailActivityMatches(attempt, latest);
    } catch (mismatch) {
      await closeBeforeDispatch(attempt, latest || {}, 'The Dynamics email changed before it was sent.', dependencies);
      throw mismatch;
    }
    try {
      await dependencies.sendEmail(attempt.dynamics_email_id, { actingUserSystemId: sender.systemUserId, noFallback: true });
    } catch (error) {
      // The transport marks failures before its SendEmail POST as definite
      // non-sends: reset, so neither this preview nor the advisor is blocked.
      if (error?.dispatched === false) {
        const reverted = await dependencies.emailStore.recordDraftReconciled(attempt).catch(() => null);
        if (!reverted) throw emailError('The send could not be reset after a Dynamics error. Check again.', 'advisor_email_persist_failed', 502);
        throw emailError('Dynamics refused the send before it went out. Nothing was sent. Try again.', 'advisor_email_not_dispatched', 503);
      }
      const ambiguous = await dependencies.getEmailActivity(attempt.dynamics_email_id).catch(() => null);
      if (!SEND_ACCEPTED_STATUS_CODES.has(Number(ambiguous?.statuscode))) {
        throw emailError(
          'Dynamics has not confirmed this email. Check again before sending another.',
          'advisor_email_unconfirmed',
          202,
          { outcome: 'uncertain', pendingSend: projectSend(attempt) },
        );
      }
    }
    const after = await dependencies.getEmailActivity(attempt.dynamics_email_id).catch(() => null);
    if (!SEND_ACCEPTED_STATUS_CODES.has(Number(after?.statuscode))) {
      throw emailError(
        'Dynamics accepted the send but has not confirmed it yet. Check again before sending another.',
        'advisor_email_unconfirmed',
        202,
        { pendingSend: projectSend(attempt) },
      );
    }
    const sent = await dependencies.emailStore.recordSent(attempt, after);
    if (!sent) throw emailError('The confirmed send could not be recorded.', 'advisor_email_persist_failed', 502);
    return { send: projectSend(sent), reused: false };
  } catch (error) {
    await dependencies.emailStore.recordFailure(attempt, error, error?.code || 'advisor_email_send_failed').catch(() => {});
    throw error;
  }
}

/**
 * Mark an unconfirmed send as sent after the sender found it in Sent Items.
 * Only the same rules as sending: the CSO for ordinary, the owner for test.
 */
export async function markAdvisorEmailSent({ operationId, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  if (!isGuid(operationId || '')) throw emailError('Choose an email.', 'advisor_email_identity_invalid', 400);
  const sender = requireSender(actor);
  assertWritable(dependencies);
  const row = await dependencies.emailStore.getSend(operationId);
  if (!row) throw emailError('This email was not found.', 'advisor_email_not_found', 404);
  await assertMaySend(row.list_kind, sender, dependencies);
  if (row.list_kind === 'test' && !sameId(row.owner_staff, sender.systemUserId)) {
    throw emailError('This email was not found.', 'advisor_email_not_found', 404);
  }
  if (row.state === 'sent') return { send: projectSend(row), reused: true };
  if (row.state !== 'send_requested') {
    throw emailError('Only an email waiting for confirmation can be marked as sent.', 'advisor_email_not_unresolved', 409);
  }
  const resolved = await dependencies.emailStore.markSentManually(operationId, sender.systemUserId);
  if (!resolved) throw emailError('This email is being checked right now. Try again in a few minutes.', 'advisor_email_in_progress', 409);
  return { send: projectSend(resolved), reused: false };
}

// ---- Saved wording: personal over shared over built-in -----------------------

async function sharedTemplate(dependencies) {
  try {
    const [subject, body] = await Promise.all(['subject', 'body'].map((field) => dependencies.getSettingStrict(`email.advisor_proposals.${field}`)));
    if (!subject?.found || !body?.found) return null;
    const template = { subject: subject.value, body: body.value ?? '' };
    return validateAdvisorEmailTemplate(template).valid ? template : null;
  } catch {
    return null;
  }
}

async function ownTemplate(systemUserId, dependencies) {
  try {
    const rows = await dependencies.prefs.listByOwnerAndKey(systemUserId, TEMPLATE_KEY);
    if (rows.length !== 1 || rows[0].wmkf_isencrypted) return { status: rows.length ? 'invalid' : 'absent', template: null };
    const checked = validateAdvisorEmailTemplate(JSON.parse(rows[0].wmkf_preferencevalue));
    return checked.valid ? { status: 'configured', template: checked.value } : { status: 'invalid', template: null };
  } catch {
    return { status: 'unavailable', template: null };
  }
}

/** The wording the review starts from, and where it came from. */
export async function getAdvisorEmailTemplate({ actor }, dependencies = DEFAULT_DEPENDENCIES) {
  if (!isGuid(actor?.systemUserId || '')) {
    throw emailError('Your staff account is not linked to a Dynamics identity.', 'advisor_email_actor_required', 403);
  }
  const [own, shared] = await Promise.all([ownTemplate(actor.systemUserId, dependencies), sharedTemplate(dependencies)]);
  const template = own.template || shared || ADVISOR_EMAIL_SEED;
  return {
    subject: template.subject,
    message: template.body,
    source: own.template ? 'personal' : shared ? 'shared' : 'built_in',
    personalStatus: own.status,
  };
}

/** Save as my default (verified by reading it back). */
export async function saveAdvisorEmailTemplate({ subject, message, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  assertWritable(dependencies);
  const sender = requireSender(actor);
  const checked = validateAdvisorEmailTemplate({ subject, body: message });
  if (!checked.valid) {
    throw emailError('Write a one-line subject and a message of at most 20,000 characters. The only placeholder is {{name}}.', 'advisor_email_template_invalid', 400);
  }
  const rows = await dependencies.prefs.listByOwnerAndKey(sender.systemUserId, TEMPLATE_KEY);
  if (rows.length > 1) throw emailError('Your saved wording needs administrator attention.', 'advisor_email_template_conflict', 409);
  const body = { wmkf_preferencevalue: JSON.stringify(checked.value), wmkf_isencrypted: false };
  if (rows.length) await dependencies.prefs.update(rows[0].wmkf_appuserpreferenceid, body);
  else await dependencies.prefs.create({ ...body, wmkf_preferencekey: TEMPLATE_KEY, 'ownerid@odata.bind': `/systemusers(${sender.systemUserId})` });
  const after = await ownTemplate(sender.systemUserId, dependencies);
  if (after.status !== 'configured' || JSON.stringify(after.template) !== JSON.stringify(checked.value)) {
    throw emailError('Your wording could not be confirmed as saved. Try again.', 'advisor_email_template_unconfirmed', 502);
  }
  return { saved: true };
}

export const ADVISOR_EMAIL_DEPENDENCIES = DEFAULT_DEPENDENCIES;
export const _internal = { assertEmailActivityMatches, correlationKey };
