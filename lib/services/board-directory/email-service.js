/**
 * Emailing personal All proposals and Scored proposals links from Share Proposals
 * (docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md "Sending by email",
 * owner decisions 34 and 36 to 39; migration 131).
 *
 * The CSO or a superuser prepares one email per personal link, previews it and
 * sends it through Dynamics from their own mailbox. The Dynamics sequence is
 * copied from the advisor sender (lib/services/proposal-lists/advisor-email-service.js),
 * not shared, because the rules differ:
 * - one email per link (the store's partial unique index), whichever way it
 *   went out, including "Sent by hand";
 * - once dispatch_attempted_at is set the record stays reserved; a Draft
 *   readback after an unclear dispatch is reported as unconfirmed, never
 *   reset. There is no manual release: Mark as sent, or revoke and reissue;
 * - before preview and again before send intent the link is re-verified by
 *   the reader's own verifier, its end date must equal the Board meeting
 *   cutoff, the person must still be a Board member with the same address,
 *   and the URL must point at the deployment the sender is using (or, in
 *   Production, the approved public origin for Board-facing links);
 * - outside Production the email goes only to the sender.
 * No composed body and no URL is stored. ASSUMES a trusted DAL context.
 */
import crypto from 'node:crypto';
import * as emailActivityAdapter from '../../dataverse/adapters/email-activity.js';
import * as prefs from '../../dataverse/adapters/user-preference.js';
import { sql } from '@vercel/postgres';
import { getUserRole } from '../../utils/auth.js';
import { decrypt } from '../../utils/encryption.js';
import { isGuid } from '../../utils/guid.js';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors.js';
import { getRole } from '../board-writeups/config.js';
import { ServiceHttpError } from '../service-http-error';
import { hashToken } from '../external-token';
import { getBriefingBaseUrl } from '../deliberation-briefing/briefing-link-service';
import { resolvePreviewReadOnly } from '../workbench/preview-read-only.js';
import { renderPlainTextEmailHtml } from '../../external/plain-text-email-html.js';
import { ADVISOR_EMAIL_DEPENDENCIES } from '../proposal-lists/advisor-email-service.js';
import { PREFERENCE_KEYS } from '../../../shared/config/reviewerFinderPreferences.js';
import { resolveAdvisorEmailTemplate, validateAdvisorEmailTemplate } from '../../../shared/config/advisorEmail.js';
import { DIRECTORY_EMAIL_SEED, SCORED_EMAIL_SEED } from '../../../shared/config/directoryEmail.js';
import { KINDS, directoryEnvironment, kindOf, linkOfScope, verifyBoardLinkToken } from './access';
import { cutoff, members } from './staff';
import * as emailStore from './email-store';

const SEND_ACCEPTED_STATUS_CODES = new Set([3, 6, 7]);
const SEND_TERMINAL_STATUS_CODES = new Set([2, 4, 5, 8]);
// Each kind keeps its own saved wording and built-in default.
const WORDING = Object.freeze({
  courtesy: Object.freeze({ key: PREFERENCE_KEYS.DIRECTORY_EMAIL_TEMPLATE, seed: DIRECTORY_EMAIL_SEED }),
  scored: Object.freeze({ key: PREFERENCE_KEYS.SCORED_EMAIL_TEMPLATE, seed: SCORED_EMAIL_SEED }),
});
const P_STYLE = 'margin:0 0 12px;font-family:Arial,sans-serif;font-size:15px;line-height:22px;color:#1a1a1a;';

const DEFAULT_DEPENDENCIES = Object.freeze({
  enabled: () => Boolean(directoryEnvironment()),
  previewReadOnly: () => resolvePreviewReadOnly(),
  getCsoSystemUserId: async () => (await getRole('cso')).value?.systemUserId || null,
  getUserRole,
  readLink: async (linkId) => (await sql`SELECT * FROM board_directory_links WHERE id = ${linkId}`).rows[0] || null,
  cutoff,
  members,
  unseal: (row) => decrypt(row.token_ciphertext),
  hashToken,
  // The reader's own verifier for the link's kind.
  verifyToken: (token, kind) => verifyBoardLinkToken(token, kind),
  baseUrl: () => getBriefingBaseUrl(),
  // The owner-set public origin for Board-facing links, trusted only on the
  // Production deployment (credentials runbook, DELIBERATION_BRIEFING_PUBLIC_BASE_URL).
  approvedPublicOrigin: () => {
    if (process.env.VERCEL_ENV !== 'production') return null;
    try { return new URL(String(process.env.DELIBERATION_BRIEFING_PUBLIC_BASE_URL || '')).origin; } catch { return null; }
  },
  resolveSignature: (systemUserId) => ADVISOR_EMAIL_DEPENDENCIES.resolveSignature(systemUserId),
  emailStore,
  createEmailActivity: emailActivityAdapter.create,
  getEmailActivity: emailActivityAdapter.getById,
  findEmailByCorrelation: emailActivityAdapter.findByCorrelation,
  sendEmail: emailActivityAdapter.send,
  impersonationEnabled: () => process.env.DYNAMICS_IMPERSONATION_ENABLED === 'true',
  prefs,
  randomUUID: () => crypto.randomUUID(),
  now: () => new Date(),
});

function emailError(message, code, httpStatus = 409, extras = {}) {
  return new ServiceHttpError(message, { httpStatus, code, body: { error: message, code, ...extras } });
}

function sha256(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex');
}

function sameId(left, right) {
  return Boolean(left) && String(left).toLowerCase() === String(right || '').toLowerCase();
}

/**
 * Authored wording must not carry a personal link: the subject and message are
 * stored in plaintext and a saved default is reused for other recipients.
 */
const PERSONAL_LINK = /\/external\/proposal-list\/|eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/i;
export function wordingHasPersonalLink(template) {
  return [template?.subject, template?.body].some((value) => typeof value === 'string' && PERSONAL_LINK.test(value));
}

function checkWording(template) {
  if (wordingHasPersonalLink(template)) {
    throw emailError('Remove the pasted link from the subject and message. The app adds each person’s own link.', 'directory_email_wording_link', 400);
  }
}

function assertReady(dependencies) {
  if (!dependencies.enabled()) throw emailError('The Board directory is not enabled here.', 'directory_email_disabled', 403);
}

function assertWritable(dependencies) {
  if (dependencies.previewReadOnly()) throw emailError('This preview is read-only.', 'directory_email_preview_read_only', 403);
}

/** The sender: the session's Dynamics system user and Azure address, never a fallback address. */
function requireSender(actor) {
  if (!isGuid(actor?.systemUserId || '')) {
    throw emailError('Your staff account is not linked to a Dynamics identity.', 'directory_email_actor_required', 403);
  }
  const fromEmail = String(actor.azureEmail || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(fromEmail)) {
    throw emailError('Your account has no sending address.', 'directory_email_sender_invalid', 400);
  }
  return { systemUserId: actor.systemUserId.toLowerCase(), fromEmail, profileId: actor.profileId ?? null };
}

/** True when the signed-in person is the CSO or a superuser (decision 36). */
export async function maySendDirectoryEmail(actor, dependencies = DEFAULT_DEPENDENCIES) {
  if (!isGuid(actor?.systemUserId || '')) return false;
  // A superuser is read from dynamics_user_roles for a real profile; the
  // development auth bypass has no profile and never qualifies.
  if (actor.profileId && await dependencies.getUserRole(actor.profileId) === 'superuser') return true;
  try {
    return sameId(await dependencies.getCsoSystemUserId(), actor.systemUserId);
  } catch {
    return false;
  }
}

async function assertMaySend(sender, dependencies) {
  if (!await maySendDirectoryEmail(sender, dependencies)) {
    throw emailError('Only the CSO or a superuser sends these emails.', 'directory_email_not_allowed', 403);
  }
}

function projectSend(row, viewer = null) {
  if (!row) return null;
  const preparedByViewer = Boolean(viewer) && sameId(row.acting_user_system_id, viewer.systemUserId);
  return {
    operationId: row.operation_id,
    linkId: row.link_id,
    state: row.state,
    sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
    sendRequestedAt: row.send_requested_at ? new Date(row.send_requested_at).toISOString() : null,
    resolvedManually: Boolean(row.resolved_at) && row.state === 'sent',
    byHand: row.state === 'sent_by_hand',
    // Lets the person who prepared a waiting send check it again (Dynamics
    // reconcile); only they can send it, so others are not offered it.
    previewHash: row.state === 'send_requested' && preparedByViewer ? row.preview_hash || null : null,
  };
}

function reservedError(row) {
  const message = row?.state === 'send_requested'
    ? 'An email for this link is waiting for confirmation. Check it before doing anything else.'
    : 'This link has already been sent. To send it again, revoke it and issue a new link.';
  return emailError(message, 'directory_email_reserved', 409, { reserved: projectSend(row) });
}

/**
 * The link as it stands now, and its URL, or a refusal saying what changed.
 * Re-run before the preview and again before send intent.
 */
async function currentLink(linkId, { cycleCode = null, kind = null, requestOrigin }, dependencies) {
  const stale = (message, code = 'directory_email_stale') => emailError(message, code, 409);
  if (!isGuid(linkId || '')) throw emailError('Choose a link.', 'directory_email_link_invalid', 400);
  const row = await dependencies.readLink(linkId);
  const where = row ? linkOfScope(row.scope) : null;
  const cycle = where?.cycle || null;
  if (!row || !cycle || (cycleCode && cycle !== cycleCode) || (kind && where.kind !== kind)) {
    throw emailError('This link was not found.', 'directory_email_link_missing', 404);
  }
  const readerPath = KINDS[where.kind].path;
  if (row.revoked_at) throw stale('This link was revoked.');
  if (new Date(row.expires_at).getTime() <= dependencies.now().getTime()) throw stale('This link has expired. Revoke it and issue a new one.');
  const date = await dependencies.cutoff(cycle);
  if (!date || Date.parse(date) !== new Date(row.expires_at).getTime()) {
    throw stale('The Board meeting date changed. Update the link’s expiration first.');
  }
  const member = (await dependencies.members()).find((entry) => entry.rosterId === Number(row.roster_id));
  if (!member || member.email !== row.email) {
    throw stale('This person is no longer on the Board roster, or their email address changed.');
  }
  let token = null;
  try {
    token = dependencies.unseal(row);
  } catch { /* handled below */ }
  if (!token || dependencies.hashToken(token) !== row.token_digest) {
    throw stale('This link can no longer be read. Revoke it and issue a new one.');
  }
  // The reader's own check: signature under the current keys, audience,
  // subject, live row and a scope of the link's kind for this environment.
  const verified = await dependencies.verifyToken(token, where.kind);
  if (!verified || verified.id !== row.id) throw stale('This link no longer opens. Revoke it and issue a new one.');
  const url = dependencies.baseUrl() + readerPath + token;
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw stale('The link address is not valid here.', 'directory_email_origin_mismatch');
  }
  // The link must open on the deployment the sender is using (the request's
  // origin), or, for a Production link on the Production deployment, on the
  // approved public origin for Board-facing links.
  const production = row.scope.startsWith('production:');
  const originOk = (requestOrigin && parsed.origin === requestOrigin)
    || (production && parsed.origin === dependencies.approvedPublicOrigin());
  if (!originOk || parsed.pathname !== readerPath + token) {
    throw stale('The link would point at a different site from the one you are using. Open the Workbench at its usual address and try again.',
      'directory_email_origin_mismatch');
  }
  return { row, cycle, kind: where.kind, url, member, production };
}

function renderHtml({ message, url, signature }) {
  const parts = [];
  if (String(message || '').trim()) parts.push(renderPlainTextEmailHtml(message));
  parts.push(`<p style="${P_STYLE}"><a href="${url.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}">Open the proposals</a></p>`);
  if (String(signature || '').trim()) parts.push(renderPlainTextEmailHtml(signature));
  return parts.join('\n');
}

function previewHashOf({ html, fromEmail, recipientEmail, subject, linkId }) {
  return sha256(JSON.stringify([html, fromEmail, recipientEmail, subject, String(linkId).toLowerCase()]));
}

/** Outside Production the email goes only to the sender (decided from the validated scope). */
function recipientFor(link, sender) {
  return link.production ? link.row.email : sender.fromEmail;
}

/**
 * Prepare one link's email: check the link, render the exact email, record the
 * attempt and return the preview. Nothing is sent.
 */
export async function prepareDirectoryEmail({ linkId, cycleCode, kind = 'courtesy', subject, message, actor, requestOrigin }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  const sender = requireSender(actor);
  await assertMaySend(sender, dependencies);
  assertWritable(dependencies);
  if (!kindOf(kind)) throw emailError('Choose a link.', 'directory_email_link_invalid', 400);
  const link = await currentLink(linkId, { cycleCode, kind: kindOf(kind), requestOrigin }, dependencies);
  const reserved = await dependencies.emailStore.getReserving(link.row.id);
  if (reserved) throw reservedError(reserved);
  checkWording({ subject, body: message });
  const resolved = resolveAdvisorEmailTemplate({ subject, body: message }, link.row.recipient_name);
  if (!resolved.valid) {
    throw emailError('Write a one-line subject and a message of at most 20,000 characters. The only placeholder is {{name}}.', 'directory_email_template_invalid', 400);
  }
  const recipientEmail = recipientFor(link, sender);
  const signature = await dependencies.resolveSignature(sender.systemUserId);
  const html = renderHtml({ message: resolved.value.body, url: link.url, signature });
  const previewHash = previewHashOf({ html, fromEmail: sender.fromEmail, recipientEmail, subject: resolved.value.subject, linkId: link.row.id });
  const operationId = dependencies.randomUUID();
  const row = await dependencies.emailStore.createSend({
    operationId, linkId: link.row.id, actingUserSystemId: sender.systemUserId, recipientName: link.row.recipient_name,
    recipientEmail, fromEmail: sender.fromEmail, subject: resolved.value.subject, messageText: resolved.value.body,
    bodySha256: sha256(html), previewHash,
  });
  if (!row) throw emailError('The email could not be prepared. Try again.', 'directory_email_prepare_failed', 500);
  return {
    operationId, previewHash, from: sender.fromEmail, to: recipientEmail, recipientName: link.row.recipient_name,
    subject: resolved.value.subject, html, toSender: !link.production,
  };
}

/** Recompute the prepared email under the lease; refuse if anything confirmed has changed. */
async function assertSendCurrent(attempt, sender, requestOrigin, dependencies) {
  if (attempt.from_email !== sender.fromEmail || !sameId(attempt.acting_user_system_id, sender.systemUserId)) {
    throw emailError('This email was prepared by a different staff sender.', 'directory_email_actor_mismatch', 403);
  }
  await assertMaySend(sender, dependencies);
  const link = await currentLink(attempt.link_id, { requestOrigin }, dependencies);
  const recipientEmail = recipientFor(link, sender);
  if (recipientEmail !== attempt.recipient_email) {
    throw emailError('The recipient changed. Review the email again before sending.', 'directory_email_stale', 409);
  }
  const signature = await dependencies.resolveSignature(sender.systemUserId);
  const html = renderHtml({ message: attempt.message_text, url: link.url, signature });
  const previewHash = previewHashOf({ html, fromEmail: sender.fromEmail, recipientEmail, subject: attempt.subject, linkId: link.row.id });
  if (sha256(html) !== attempt.body_sha256 || previewHash !== attempt.preview_hash) {
    throw emailError('The link or your signature changed. Review the email again before sending.', 'directory_email_stale', 409);
  }
  return { html, link };
}

function correlationKey(attempt) {
  return `wmkf-directory-email:${attempt.operation_id}`;
}

async function recoverEmailActivity(attempt, dependencies) {
  if (attempt.dynamics_email_id) return dependencies.getEmailActivity(attempt.dynamics_email_id);
  const matches = await dependencies.findEmailByCorrelation(correlationKey(attempt));
  if (matches.length > 1) throw emailError('More than one Dynamics email has this send’s identity.', 'directory_email_ambiguous', 500);
  return matches[0] || null;
}

async function persistEmailIdentity(attempt, emailId, dependencies) {
  if (!isGuid(emailId || '')) throw emailError('Dynamics returned an invalid email identity.', 'directory_email_identity_invalid', 502);
  if (attempt.dynamics_email_id) {
    if (!sameId(attempt.dynamics_email_id, emailId)) {
      throw emailError('The send record and Dynamics point at different emails.', 'directory_email_identity_mismatch', 500);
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
    throw emailError('The Dynamics email identity could not be saved.', 'directory_email_persist_failed', 502);
  }
  if (!sameId(recovered.activityid, emailId)) {
    throw emailError('The correlation found a different Dynamics email.', 'directory_email_identity_mismatch', 500);
  }
  const retried = await dependencies.emailStore.recordEmailActivity(attempt, recovered.activityid);
  if (!retried) throw emailError('The recovered Dynamics email identity could not be saved.', 'directory_email_persist_failed', 502);
  return retried;
}

/** The activity must be exactly this email: subject, body hash, correlation key, sender, one To, no CC or BCC. */
function assertEmailActivityMatches(attempt, email) {
  const parties = Array.isArray(email?.email_activity_parties) ? email.email_activity_parties : null;
  const of = (mask) => (parties || []).filter((party) => Number(party.participationtypemask) === mask);
  const address = (party) => String(party?.addressused || '').trim().toLowerCase();
  const [from, to, cc, bcc] = [1, 2, 3, 4].map(of);
  if (!parties
    || email?.subject !== attempt.subject
    || sha256(email?.description ?? '') !== attempt.body_sha256
    || email?.subcategory !== correlationKey(attempt)
    || from.length !== 1 || address(from[0]) !== attempt.from_email
    // The sender party must be the staff member who prepared it (own mailbox),
    // not just an address another Dynamics user might share.
    || !sameId(from[0]._partyid_value, attempt.acting_user_system_id)
    || to.length !== 1 || address(to[0]) !== attempt.recipient_email
    || cc.length || bcc.length) {
    throw emailError('The Dynamics email no longer matches this preview.', 'directory_email_mismatch', 500);
  }
}

function unconfirmed(attempt, extras = {}) {
  return emailError(
    'Dynamics has not confirmed this email yet. Check again later. If it is in your Sent Items, mark it as sent; otherwise revoke the link and issue a new one.',
    'directory_email_unconfirmed', 202, { pendingSend: projectSend(attempt), ...extras },
  );
}

async function markSentOrFail(attempt, status, dependencies) {
  const sent = await dependencies.emailStore.recordSent(attempt, status);
  if (!sent) throw emailError('The confirmed send could not be recorded. Check again.', 'directory_email_persist_failed', 502);
  return sent;
}

/** Close a send that never went out (lease-guarded). */
async function closeBeforeDispatch(attempt, status, message, dependencies) {
  const closed = await dependencies.emailStore.recordTerminalFailure(attempt, status, message).catch(() => null);
  if (!closed) throw emailError('The send could not be closed after a Dynamics change. Check again.', 'directory_email_persist_failed', 502);
  return closed;
}

/**
 * Send a prepared email. Repeating the same send is safe: an accepted send is
 * reported again, and an earlier attempt is reconciled before anything new.
 */
export async function sendDirectoryEmail({ operationId, previewHash, actor, requestOrigin, reconcileOnly = false }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  if (!isGuid(operationId || '') || !/^[0-9a-f]{64}$/.test(String(previewHash || ''))) {
    throw emailError('This send request is not valid. Review the email again.', 'directory_email_identity_invalid', 400);
  }
  const sender = requireSender(actor);
  assertWritable(dependencies);
  let existing = await dependencies.emailStore.getSend(operationId);
  if (!existing || existing.state === 'sent_by_hand' || !sameId(existing.acting_user_system_id, sender.systemUserId)) {
    throw emailError('This email preview was not found. Review the email again.', 'directory_email_not_found', 404);
  }
  if (existing.preview_hash !== previewHash) {
    throw emailError('This is not the preview you reviewed. Review the email again.', 'directory_email_preview_mismatch', 409);
  }
  if (existing.state === 'sent') return { send: projectSend(existing), reused: true };
  if (existing.state === 'failed') {
    throw emailError('Dynamics closed this email without sending it. Review the email again.', 'directory_email_send_terminal', 409);
  }
  // Current permission and environment before any state change, including
  // recovery. Link expiry and revocation are not checked here, so a waiting
  // send can still be reconciled.
  await assertMaySend(sender, dependencies);
  const linkRow = await dependencies.readLink(existing.link_id);
  if (!linkRow || !linkOfScope(linkRow.scope)) throw emailError('This link was not found.', 'directory_email_link_missing', 404);
  const competing = await dependencies.emailStore.getReserving(existing.link_id);
  if (competing && !sameId(competing.operation_id, operationId)) throw reservedError(competing);

  let attempt = await dependencies.emailStore.claimSend(operationId);
  if (!attempt) {
    existing = await dependencies.emailStore.getSend(operationId);
    if (existing?.state === 'sent') return { send: projectSend(existing), reused: true };
    throw emailError('This email is already being sent. Wait a moment, then check again.', 'directory_email_in_progress', 409, { inProgress: true });
  }
  try {
    // Once send intent is durable, reconcile transport before anything else.
    if (attempt.send_requested_at && attempt.dynamics_email_id) {
      const reconciled = await dependencies.getEmailActivity(attempt.dynamics_email_id).catch(() => null);
      const statusCode = Number(reconciled?.statuscode);
      if (SEND_ACCEPTED_STATUS_CODES.has(statusCode)) {
        return { send: projectSend(await markSentOrFail(attempt, reconciled, dependencies)), reused: true };
      }
      if (SEND_TERMINAL_STATUS_CODES.has(statusCode)) {
        const reason = `Dynamics closed the email with status ${statusCode} without sending it.`;
        const failed = await dependencies.emailStore.recordTerminalFailure(attempt, reconciled || {}, reason);
        if (!failed) throw emailError('The closed Dynamics status could not be recorded.', 'directory_email_persist_failed', 502);
        attempt = failed;
        throw emailError(`${reason} Review the email again.`, 'directory_email_send_terminal', 409);
      }
      // A Draft is safe to retry only when no dispatch was ever attempted.
      if (statusCode === 1 && !attempt.dispatch_attempted_at) {
        const released = await dependencies.emailStore.releaseUndispatched(attempt, { status: reconciled });
        if (!released) throw emailError('The Draft status could not be reconciled. Try again.', 'directory_email_persist_failed', 502);
        attempt = released;
      } else {
        throw unconfirmed(attempt);
      }
    }
    // "Check again" only reconciles: it never dispatches. A send that never went
    // out is now free; staff email the link again from a fresh preview.
    if (reconcileOnly) {
      await dependencies.emailStore.recordFailure(attempt, new Error('Checked; not sent'), 'directory_email_not_sent').catch(() => {});
      return { send: projectSend(attempt), notSent: true };
    }
    if (!dependencies.impersonationEnabled()) {
      throw emailError('Sending as yourself through Dynamics is not enabled here.', 'directory_email_impersonation_required', 503);
    }

    const { html } = await assertSendCurrent(attempt, sender, requestOrigin, dependencies);
    let email = await recoverEmailActivity(attempt, dependencies);
    if (!email && attempt.dynamics_email_id) {
      throw emailError('The Dynamics email for this send could not be found.', 'directory_email_missing', 409);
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

    const before = await dependencies.getEmailActivity(attempt.dynamics_email_id);
    if (SEND_ACCEPTED_STATUS_CODES.has(Number(before?.statuscode))) {
      return { send: projectSend(await markSentOrFail(attempt, before, dependencies)), reused: true };
    }
    assertEmailActivityMatches(attempt, before);
    const { link } = await assertSendCurrent(attempt, sender, requestOrigin, dependencies);
    const intent = await dependencies.emailStore.recordSendRequested(attempt);
    if (intent.conflict === 'reserved') throw reservedError(await dependencies.emailStore.getReserving(attempt.link_id));
    if (!intent.row) throw emailError('The send could not be recorded before sending.', 'directory_email_request_persist_failed', 502);
    attempt = intent.row;
    const renewed = await dependencies.emailStore.renewSendLease(attempt);
    if (!renewed) throw emailError('The send timed out before it went out. Try again.', 'directory_email_lease_lost', 409);
    attempt = renewed;

    // Last read before dispatch. Nothing has been dispatched by any call yet
    // (dispatch_attempted_at is unset), so a failure here may release the link.
    let latest;
    try {
      latest = await dependencies.getEmailActivity(attempt.dynamics_email_id);
    } catch (error) {
      if (isDataverseRecordNotFound(error)) {
        await closeBeforeDispatch(attempt, {}, 'The Dynamics email was deleted before it was sent.', dependencies);
        throw emailError('The Dynamics email was deleted before it was sent. Review the email again.', 'directory_email_draft_missing', 409);
      }
      const released = await dependencies.emailStore.releaseUndispatched(attempt).catch(() => null);
      if (!released) throw emailError('The send could not be reset after a Dynamics error. Check again.', 'directory_email_persist_failed', 502);
      throw emailError('Dynamics could not be read before sending. Nothing was sent. Try again.', 'directory_email_dynamics_unavailable', 503);
    }
    if (SEND_ACCEPTED_STATUS_CODES.has(Number(latest?.statuscode))) {
      return { send: projectSend(await markSentOrFail(attempt, latest, dependencies)), reused: true };
    }
    try {
      assertEmailActivityMatches(attempt, latest);
      // Outside Production the one To party must be the sender (checked at the dispatch boundary).
      if (!link.production && attempt.recipient_email !== sender.fromEmail) {
        throw emailError('Outside Production an email may go only to you.', 'directory_email_recipient_refused', 403);
      }
    } catch (refusal) {
      await closeBeforeDispatch(attempt, latest || {}, 'The Dynamics email changed before it was sent.', dependencies);
      throw refusal;
    }

    const dispatching = await dependencies.emailStore.recordDispatchAttempted(attempt);
    if (!dispatching) throw emailError('The send could not be recorded before sending. Nothing was sent. Check again.', 'directory_email_persist_failed', 502);
    attempt = dispatching;
    try {
      await dependencies.sendEmail(attempt.dynamics_email_id, { actingUserSystemId: sender.systemUserId, noFallback: true });
    } catch (error) {
      // The transport marks failures before its SendEmail POST as definite non-sends.
      if (error?.dispatched === false) {
        const released = await dependencies.emailStore.releaseUndispatched(attempt, { refused: true }).catch(() => null);
        if (!released) throw emailError('The send could not be reset after a Dynamics error. Check again.', 'directory_email_persist_failed', 502);
        throw emailError('Dynamics refused the send before it went out. Nothing was sent. Try again.', 'directory_email_not_dispatched', 503);
      }
      const ambiguous = await dependencies.getEmailActivity(attempt.dynamics_email_id).catch(() => null);
      if (!SEND_ACCEPTED_STATUS_CODES.has(Number(ambiguous?.statuscode))) throw unconfirmed(attempt, { outcome: 'uncertain' });
    }
    const after = await dependencies.getEmailActivity(attempt.dynamics_email_id).catch(() => null);
    if (!SEND_ACCEPTED_STATUS_CODES.has(Number(after?.statuscode))) throw unconfirmed(attempt);
    return { send: projectSend(await markSentOrFail(attempt, after, dependencies)), reused: false };
  } catch (error) {
    await dependencies.emailStore.recordFailure(attempt, error, error?.code || 'directory_email_send_failed').catch(() => {});
    throw error;
  }
}

/** Mark an unconfirmed send as sent after the sender found it in Sent Items. */
export async function markDirectoryEmailSent({ operationId, actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  if (!isGuid(operationId || '')) throw emailError('Choose an email.', 'directory_email_identity_invalid', 400);
  const sender = requireSender(actor);
  await assertMaySend(sender, dependencies);
  assertWritable(dependencies);
  const row = await dependencies.emailStore.getSend(operationId);
  if (!row || row.state === 'sent_by_hand') throw emailError('This email was not found.', 'directory_email_not_found', 404);
  // The link must be of a kind switched on here and belong to this
  // environment. Revoked or expired links stay resolvable, as for a send check.
  const linkRow = await dependencies.readLink(row.link_id);
  if (!linkRow || !linkOfScope(linkRow.scope)) throw emailError('This link was not found.', 'directory_email_link_missing', 404);
  if (row.state === 'sent') return { send: projectSend(row), reused: true };
  if (row.state !== 'send_requested') {
    throw emailError('Only an email waiting for confirmation can be marked as sent.', 'directory_email_not_unresolved', 409);
  }
  const resolved = await dependencies.emailStore.markSentManually(operationId, sender.systemUserId);
  if (!resolved) throw emailError('This email is being checked right now. Try again in a few minutes.', 'directory_email_in_progress', 409);
  return { send: projectSend(resolved), reused: false };
}

/** Record that a link went out outside the app (decision 38). */
export async function markDirectoryLinkSentByHand({ linkId, cycleCode, kind = 'courtesy', actor }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  const sender = requireSender(actor);
  await assertMaySend(sender, dependencies);
  assertWritable(dependencies);
  if (!isGuid(linkId || '')) throw emailError('Choose a link.', 'directory_email_link_invalid', 400);
  const row = await dependencies.readLink(linkId);
  const where = row ? linkOfScope(row.scope) : null;
  if (!where || where.cycle !== cycleCode || where.kind !== kindOf(kind)) {
    throw emailError('This link was not found.', 'directory_email_link_missing', 404);
  }
  if (row.revoked_at) throw emailError('This link was revoked.', 'directory_email_stale', 409);
  const recorded = await dependencies.emailStore.recordSentByHand({
    operationId: dependencies.randomUUID(), linkId: row.id, recipientName: row.recipient_name, actingUserSystemId: sender.systemUserId,
  });
  if (!recorded) throw reservedError(await dependencies.emailStore.getReserving(row.id));
  return { send: projectSend(recorded) };
}

/** Send status per link for the staff overview. */
export async function directoryEmailStatus(linkIds, viewer = null, dependencies = DEFAULT_DEPENDENCIES) {
  const rows = await dependencies.emailStore.listReserving(linkIds);
  return Object.fromEntries(rows.map((row) => [row.link_id, projectSend(row, viewer)]));
}

// ---- Saved wording: personal over built-in -----------------------------------

function wordingFor(kind) {
  const resolved = kindOf(kind);
  if (!resolved) throw emailError('Choose All proposals or Scored proposals.', 'directory_email_kind_invalid', 400);
  return WORDING[resolved];
}

async function ownTemplate(systemUserId, key, dependencies) {
  try {
    const rows = await dependencies.prefs.listByOwnerAndKey(systemUserId, key);
    if (rows.length !== 1 || rows[0].wmkf_isencrypted) return { status: rows.length ? 'invalid' : 'absent', template: null };
    const checked = validateAdvisorEmailTemplate(JSON.parse(rows[0].wmkf_preferencevalue));
    return checked.valid && !wordingHasPersonalLink(checked.value)
      ? { status: 'configured', template: checked.value } : { status: 'invalid', template: null };
  } catch {
    return { status: 'unavailable', template: null };
  }
}

export async function getDirectoryEmailTemplate({ actor, kind = 'courtesy' }, dependencies = DEFAULT_DEPENDENCIES) {
  if (!isGuid(actor?.systemUserId || '')) {
    throw emailError('Your staff account is not linked to a Dynamics identity.', 'directory_email_actor_required', 403);
  }
  const wording = wordingFor(kind);
  const own = await ownTemplate(actor.systemUserId, wording.key, dependencies);
  const template = own.template || wording.seed;
  return { subject: template.subject, message: template.body, source: own.template ? 'personal' : 'built_in' };
}

/** Save as my default (verified by reading it back). */
export async function saveDirectoryEmailTemplate({ subject, message, actor, kind = 'courtesy' }, dependencies = DEFAULT_DEPENDENCIES) {
  assertReady(dependencies);
  const { key } = wordingFor(kind);
  assertWritable(dependencies);
  const sender = requireSender(actor);
  await assertMaySend(sender, dependencies);
  const checked = validateAdvisorEmailTemplate({ subject, body: message });
  if (!checked.valid) {
    throw emailError('Write a one-line subject and a message of at most 20,000 characters. The only placeholder is {{name}}.', 'directory_email_template_invalid', 400);
  }
  checkWording(checked.value);
  const rows = await dependencies.prefs.listByOwnerAndKey(sender.systemUserId, key);
  if (rows.length > 1) throw emailError('Your saved wording needs administrator attention.', 'directory_email_template_conflict', 409);
  const body = { wmkf_preferencevalue: JSON.stringify(checked.value), wmkf_isencrypted: false };
  if (rows.length) await dependencies.prefs.update(rows[0].wmkf_appuserpreferenceid, body);
  else await dependencies.prefs.create({ ...body, wmkf_preferencekey: key, 'ownerid@odata.bind': `/systemusers(${sender.systemUserId})` });
  const after = await ownTemplate(sender.systemUserId, key, dependencies);
  if (after.status !== 'configured' || JSON.stringify(after.template) !== JSON.stringify(checked.value)) {
    throw emailError('Your wording could not be confirmed as saved. Try again.', 'directory_email_template_unconfirmed', 502);
  }
  return { saved: true };
}

export const DIRECTORY_EMAIL_DEPENDENCIES = DEFAULT_DEPENDENCIES;
export const _internal = { correlationKey, renderHtml, previewHashOf };
