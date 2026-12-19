/**
 * Automatic applicant-materials reminder (docs/APPLICANT_ADDITIONAL_MATERIALS_PLAN.md
 * §16.3, PR 3; owner M5 follow-up). Policy, fire-once and claim-before-send:
 *
 *   A collection gets ONE automatic reminder, on the first run after its due
 *   date has passed, when a required item is still missing and no reminder of
 *   any kind (PC-sent or automatic) has been recorded on or after the due
 *   date. The claim is a conditional UPDATE that stamps `last_reminder_at` and
 *   increments `reminder_count` BEFORE the email goes out, so a concurrent run
 *   or a PC reminder sent in between can never produce a second email. A send
 *   failure after the claim is logged and counted, not retried (at-most-once:
 *   the card then shows "reminded" with no email id).
 *
 * Delivery is retired: the production sender resolver returns no sender,
 * skips and reports each eligible row before any claim. The former
 * creator-mailbox dispatch algorithm remains below for historical receipts. Recipients are re-resolved before preparing, exactly
 * as the PC's "Send reminder" action does (the Liaison of record; 'none' sends
 * to the PI only, a read failure or a found Liaison without an email skips the
 * row this run), and the claim compares the snapshot it read and saves the
 * refreshed one atomically; a lost compare sends nothing. The link is the
 * collection's sealed contributor link. Every precondition a send needs (missing items, recipients, sender,
 * readable link, the optional site-visit read) is resolved BEFORE the claim;
 * only the transport and the receipt write follow it. A stamped reminder with
 * no email id therefore means either a transport failure (`sendFailed`) or a
 * delivered email whose id could not be attached (`receiptFailed`, the id is
 * in the log for repair); the two are counted separately.
 *
 * Designed for cron use: bounded batch, fail-soft per row, `dryRun` reports
 * eligibility without claiming or sending.
 */
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request.js';
import { testRequestIsolationEnabled } from '../test-requests/isolation.js';
import { resolveRequestTestState } from '../test-requests/request-test-state.js';
import * as requestDocumentAdapter from '../../dataverse/adapters/request-document.js';
import * as siteVisitAdapter from '../../dataverse/adapters/site-visit.js';
import { decrypt } from '../../utils/encryption.js';
import { isGuid } from '../../utils/guid.js';
import { isSiteVisitMaterialsSchemaReady } from '../../utils/site-visit-materials-readiness.js';
import { selectActiveSiteVisit } from '../deliberation-briefing/site-visit-selection.js';
import {
  DEFAULT_DEPENDENCIES as COLLECTION_DEPENDENCIES,
  matchReceivedFiles,
  missingRequiredItems,
  prepareMaterialsReminderEmail,
  resolveCurrentMaterialsContacts,
  sendReminderEmail,
} from './collection-service.js';
import * as store from './collection-store.js';
import { classifyEmailDispatchError } from '../../../shared/utils/email-send-outcome.js';
import { withStrictDisplayInstitution } from '../institution-names.js';

const REQUEST_SELECT = [
  'akoya_requestid', 'akoya_requestnum', 'akoya_title', '_akoya_applicantid_value', '_akoya_programid_value',
  '_wmkf_projectleader_value', '_akoya_primarycontactid_value', '_wmkf_programcoordinator_value',
];
const ACTIVE_UPLOAD_JOB_STATUSES = new Set(['queued', 'processing', 'needs_attention']);

export const DEFAULT_DEPENDENCIES = Object.freeze({
  schemaReady: isSiteVisitMaterialsSchemaReady,
  listDue: store.listCollectionsDueForAutomaticReminder,
  claim: store.claimAutomaticReminder,
  attachEmailId: store.attachReminderEmailId,
  // Strict AKA (owner rule, 2026-12-19): a reminder is sent unattended, so an unreadable
  // account is a per-row error (read before the claim; the next sweep retries).
  getRequest: async (requestId) => withStrictDisplayInstitution(
    await grantRequestAdapter.getById(requestId, { select: REQUEST_SELECT })),
  resolveContacts: (requestId, request) => resolveCurrentMaterialsContacts({ requestId, request }, COLLECTION_DEPENDENCIES),
  findDocumentsByRequest: (requestId) => requestDocumentAdapter.findByRequest(requestId),
  backgroundJobsSchemaReady: COLLECTION_DEPENDENCIES.backgroundJobsSchemaReady,
  listUploadJobsForRequest: COLLECTION_DEPENDENCIES.listUploadJobsForRequest,
  findActiveSiteVisit: async (requestId) => {
    const { records } = await siteVisitAdapter.findActiveByRequest(requestId);
    return selectActiveSiteVisit(records);
  },
  // Retired automatic delivery has no authenticated coordinator click. Refuse
  // before preparation/claim; never impersonate the creator or assigned PC.
  getSender: async () => null,
  canReadLink: (row) => { try { return Boolean(decrypt(row.token_ciphertext)); } catch { return false; } },
  readEmailDefaults: COLLECTION_DEPENDENCIES.readEmailDefaults,
  prepareReminder: (args, readEmailDefaults = COLLECTION_DEPENDENCIES.readEmailDefaults) =>
    prepareMaterialsReminderEmail(args, { ...COLLECTION_DEPENDENCIES, readEmailDefaults }),
  sendReminder: (args) => sendReminderEmail(args, COLLECTION_DEPENDENCIES),
  isolationEnabled: testRequestIsolationEnabled,
  resolveTestState: resolveRequestTestState,
  now: () => new Date(),
});

function emptyResult(dryRun) {
  return { dryRun, eligibilityIsProvisional: dryRun, scanned: 0, eligible: 0, sent: 0, skippedNothingMissing: 0, skippedNoRecipient: 0, skippedNoSender: 0, skippedLinkUnreadable: 0, skippedTestRequest: 0, claimLost: 0, sendFailed: 0, sendUnconfirmed: 0, receiptFailed: 0, errors: [] };
}

export async function sweepMaterialsReminders({ maxBatch = 100, dryRun = false } = {}, dependencies = DEFAULT_DEPENDENCIES) {
  const result = emptyResult(dryRun);
  // The real callable delivery entry is retired. Keep explicit dry-run reads
  // and injected historical-algorithm tests without a runtime re-enable flag.
  if (dependencies === DEFAULT_DEPENDENCIES && !dryRun) return { ...result, skipped: 'automatic_reminders_retired' };
  if (!dependencies.schemaReady()) return { ...result, skipped: 'schema_not_ready' };
  const now = dependencies.now();
  // The batch budget counts only rows past the test-request check, so skipped
  // test collections (which stay due) can never crowd out ordinary ones.
  const rows = await dependencies.listDue(now);
  let defaultsPromise;
  const readEmailDefaultsOnce = (...args) => {
    defaultsPromise ??= dependencies.readEmailDefaults(...args);
    return defaultsPromise;
  };

  for (const row of rows) {
    if (result.scanned >= maxBatch) break;
    const label = row.id;
    try {
      // Automatic reminders continue to skip all test requests (Stage 1b):
      // unlike a staff-launched manual reminder, this sweep does not apply the
      // recipient allowlist. Skip before any read, preparation or claim; an
      // unreadable marker skips this run only.
      if (dependencies.isolationEnabled?.()) {
        const testState = await dependencies.resolveTestState(row.request_id);
        if (testState.kind !== 'ordinary') {
          result.skippedTestRequest += 1;
          if (testState.kind === 'unknown') result.errors.push({ id: label, error: 'request could not be confirmed as ordinary' });
          continue;
        }
      }
      result.scanned += 1;
      if (!isGuid(row?.request_id || '')) throw new Error('collection Request GUID is invalid');
      const request = await dependencies.getRequest(row.request_id);
      if (!request?.akoya_requestid) throw new Error('request not found');
      if (!isGuid(request.akoya_requestid) || String(request.akoya_requestid).trim().toLowerCase() !== String(row.request_id).trim().toLowerCase()) {
        throw new Error('collection Request binding could not be verified');
      }
      const documents = await dependencies.findDocumentsByRequest(row.request_id);
      const { received } = matchReceivedFiles(documents?.records, row.request_id, request.akoya_requestnum);
      const jobs = dependencies.backgroundJobsSchemaReady?.()
        ? await dependencies.listUploadJobsForRequest(row.request_id, { collectionIds: [row.id] })
        : [];
      if (!Array.isArray(jobs)) throw new Error('materials upload job read returned an invalid shape');
      const activeJobSlots = new Set(jobs
        .filter((job) => ACTIVE_UPLOAD_JOB_STATUSES.has(job.status))
        .map((job) => job.slot));
      const missing = missingRequiredItems(row, received, { mode: 'reminder_actionable', activeJobSlots });
      if (missing.length === 0) { result.skippedNothingMissing += 1; continue; }
      // Re-resolve recipients as the manual remind does. A missing required
      // email (including a found Liaison without one) skips; a read failure
      // falls through to the row error below. Neither becomes PI-only.
      let contacts;
      try {
        contacts = await dependencies.resolveContacts(row.request_id, request);
      } catch (contactsError) {
        if (contactsError?.code !== 'site_visit_materials_recipients_required') throw contactsError;
        result.skippedNoRecipient += 1;
        result.errors.push({ id: label, error: contactsError.message });
        continue;
      }
      if (!dependencies.canReadLink(row)) { result.skippedLinkUnreadable += 1; result.errors.push({ id: label, error: 'contributor link cannot be read' }); continue; }
      const sender = await dependencies.getSender(row.created_by);
      if (!sender?.email) { result.skippedNoSender += 1; result.errors.push({ id: label, error: 'Automatic delivery is retired. The Program Coordinator must send the reminder in Meeting Tracker.' }); continue; }
      // The visit only decorates the email body (date and zone); the reminder
      // sends without it, so a failed read must not consume the claim.
      const visit = await dependencies.findActiveSiteVisit(row.request_id).catch((visitError) => {
        console.error('[site-visit-materials] automatic reminder: site visit read failed, sending without it:', label, visitError?.message || visitError);
        return null;
      });
      // Dry runs avoid the settings read (which can notify ops) and signature
      // resolution. Their eligibility count is therefore only a preflight.
      if (dryRun) { result.eligible += 1; continue; }

      // Required defaults, link, and optional PC signature must resolve before
      // the at-most-once claim; a configuration failure leaves the row retryable.
      const prepared = await dependencies.prepareReminder({ row: { ...row, contacts }, request, visit, missing, actorId: sender.systemUserId }, readEmailDefaultsOnce);
      result.eligible += 1;

      // Send only from the returned row: its contacts are the refreshed set.
      const claimed = await dependencies.claim(row.id, now, row.contacts, contacts);
      if (!claimed) { result.claimLost += 1; continue; }
      let emailId;
      try {
        emailId = await dependencies.sendReminder({
          row: claimed, prepared,
          fromEmail: sender.email, actorId: sender.systemUserId,
          sequence: Number(claimed.reminder_count || 0),
        });
      } catch (sendError) {
        // Claimed but not delivered: at-most-once, so no retry.
        const classification = classifyEmailDispatchError(sendError);
        if (classification.outcome === 'uncertain') result.sendUnconfirmed += 1;
        else result.sendFailed += 1;
        result.errors.push({ id: label, outcome: classification.outcome, error: sendError?.message || String(sendError) });
        console.error('[site-visit-materials] automatic reminder send failed after claim:', label, sendError?.message || sendError);
        continue;
      }
      result.sent += 1;
      try {
        await dependencies.attachEmailId(row.id, emailId);
      } catch (receiptError) {
        // Delivered; only the receipt is missing. The id is logged for repair.
        result.receiptFailed += 1;
        result.errors.push({ id: label, error: `sent as ${emailId}; receipt not attached: ${receiptError?.message || String(receiptError)}` });
        console.error('[site-visit-materials] automatic reminder sent but email id not attached:', label, emailId, receiptError?.message || receiptError);
      }
    } catch (error) {
      result.errors.push({ id: label, error: error?.message || String(error) });
      console.error('[site-visit-materials] automatic reminder row failed:', label, error?.message || error);
    }
  }
  return result;
}
