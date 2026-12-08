import crypto from 'node:crypto';
import { assertCopiedSourceValues, verifyCloneRequestReadback } from './sandbox-clone.js';
import { FOUNDATION_TRANSITION_KIND, recheckFoundationTransition } from './foundation-transition.js';
/** Readiness finalization (owner CLI and the admin form). Does not advance phases, run AI or send email.
 * A completed (verified) prepared Basic clone is the prerequisite; its phases may be
 * advanced or not (owner, 2026-12-07: ready as soon as the copy verifies, at whatever
 * phase the clone is in). The Request's statuses must be exactly what the run itself
 * left: its landing state recorded by verify, or the end state of its own journaled
 * status changes (`expectedFixtureState`).
 * Preview is read-only; confirm dispatches a single journaled, true-only PATCH.
 */
import { assertPreparedFixtureContract, isPreparedCycle, requestStatusSha256 } from './prepared-fixture-contract.js';
import { assertChangeable, assertWritePermitted, awaitJobs, censusSince, COMPLETION_DEFAULTS } from './status-change-runner.js';
import { READBACK_FIELDS, bodyOrThrow, bundleSourceOf, guidEqual, listSharePointFiles, observe, sha256, validateCloneManifest } from './basic-clone-steps.js';
import { inflateFileCopyEntry } from './run-runner.js';
import { usesPackageIntegrity, verifyCopiedFiles } from './bundle-file-copy.js';
import { fenceReadinessClient } from './production-write-fence.js';
import { NO_WRITE_412 } from './readiness-journal.js';
import { PHASE_I, PHASE_II } from './status-transitions.js';
const HEX64 = /^[0-9a-f]{64}$/;
// `code` lets the admin form tell a refusal from a 'check again' answer; the CLI prints the message only.
const fail = (message, code = 'readiness_refused') => { throw Object.assign(new Error(message), { code }); };

/**
 * The statuses this run itself left on its Request, from the ledger alone. A field the run
 * changed starts from its first complete change's before-value (as on `main`, which never
 * checked the landing value), and each later change must follow on from the value before
 * it. A field the run never changed must be unset: a prepared create sends no status
 * [ASSUMED from the 1003456 receipt, Phase I null -> Invited; a Request that differs refuses,
 * fail closed]. The Request Status digest is the last complete change's census, or, with no
 * change, the one verify recorded at landing (`landingStatusSha256`).
 * Unresolved changes refuse, except a 412 that wrote nothing.
 */
export function expectedFixtureState(changes, landingStatusSha256) {
  if (changes.some(c => c.status !== 'complete' && !(c.status === 'needs_attention' && c.error === NO_WRITE_412))) fail('Status changes are unresolved.');
  const done = changes.filter(c => c.status === 'complete').sort((a, b) => a.sequence - b.sequence);
  const pair = { wmkf_phaseistatus: null, wmkf_phaseiistatus: null };
  const seen = new Set();
  for (const change of done) {
    if (!Object.hasOwn(pair, change.field) || !Number.isInteger(change.optionAfter)
        || (seen.has(change.field) && (change.optionBefore ?? null) !== pair[change.field])) fail('Status change history does not follow on from the value before it.');
    seen.add(change.field);
    pair[change.field] = change.optionAfter;
  }
  const statusSha256 = done.length ? done.at(-1).effects?.requestStatusSha256 : landingStatusSha256;
  if (!HEX64.test(statusSha256 || '')) fail('Request Status lacks journal corroboration.');
  return { pair, statusSha256 };
}
/** The Request Status digest verify recorded on its own receipt for a prepared run, or null when it
 * recorded none. Exactly one verify receipt is required whatever the status history (Codex review F5). */
function landingStatusOf(resources) {
  const receipts = resources.filter(r => r.step === 'verify' && r.resourceKind === FOUNDATION_TRANSITION_KIND);
  if (receipts.length !== 1) fail('The run does not have exactly one verify receipt.');
  // The planned identity is written in the insert itself (a lost readback write leaves it intact).
  const value = receipts[0].plannedIdentity?.requestStatusSha256;
  return HEX64.test(value || '') ? value : null;
}
function matchesRequestStatus(value, expected) {
  const advanced = expected.pair.wmkf_phaseistatus === PHASE_I.INVITED
    && expected.pair.wmkf_phaseiistatus === PHASE_II.PENDING_COMMITTEE_REVIEW;
  return (!advanced || value === 'Phase II Pending') && requestStatusSha256(value) === expected.statusSha256;
}
const matchesExpected = (row, expected) => (row.wmkf_phaseistatus ?? null) === expected.pair.wmkf_phaseistatus
  && (row.wmkf_phaseiistatus ?? null) === expected.pair.wmkf_phaseiistatus && matchesRequestStatus(row.akoya_requeststatus, expected);
async function readFixtureState(client, run, manifest, expected) {
  const path = `/akoya_requests(${run.destinationRequestId})?$select=${[...READBACK_FIELDS, 'wmkf_phaseistatus', 'wmkf_readyforreview'].join(',')}&$expand=wmkf_GrantCycle($select=wmkf_cyclecode)`;
  const row = bodyOrThrow('prepared fixture', await client.get(path));
  if (!guidEqual(row.akoya_requestid, run.destinationRequestId) || row.wmkf_istestrequest !== true || !guidEqual(row.wmkf_testcreationrunid, run.runId)
      || !guidEqual(row._wmkf_grantcycle_value, manifest.values.grantCycleId) || !isPreparedCycle(row.wmkf_GrantCycle?.wmkf_cyclecode)
      || row.wmkf_GrantCycle.wmkf_cyclecode !== manifest.values.cycleCode || !matchesExpected(row, expected)) fail('Prepared fixture identity, cycle or statuses do not match what this run left.');
  if (!Object.hasOwn(row, 'wmkf_readyforreview') || ![null, false, true].includes(row.wmkf_readyforreview)) fail('Readiness value is unavailable or invalid.');
  const binds = { _akoya_applicantid_value: 'akoya_applicantid', _wmkf_projectleader_value: 'wmkf_projectleader', _akoya_primarycontactid_value: 'akoya_primarycontactid', _wmkf_researchleader_value: 'wmkf_researchleader' };
  for (const [readField, bindField] of Object.entries(binds)) {
    const key = Object.keys(manifest.createBody).find(k => k.toLowerCase() === `${bindField}@odata.bind`);
    const expected = /\(([0-9a-f-]{36})\)$/i.exec(manifest.createBody[key] || '')?.[1];
    if (!guidEqual(row[readField], expected)) fail('Fixture applicant or synthetic contact binding changed.');
  }
  if (verifyCloneRequestReadback(manifest, row).length) fail('Clone metadata changed after provisioning.');
  return row;
}

/** Completed copy receipts bind exact destination bytes, including the post-SharePoint
 * OOXML attestation hash. Finalization does not depend on mutable real-source files. */
export async function verifyPreparedCopyBytes(graph, copies) {
  const failures = [];
  for (const copy of copies) {
    try {
      const expectedHash = usesPackageIntegrity(copy.source.mimeType) ? copy.attestedDigest : copy.source.contentHash;
      const expectedSize = copy.item?.size ?? copy.source.size;
      // A byte-exact copy is re-hashed below, so its eTag may move (SharePoint
      // processes images after upload); a package-verified copy keeps it pinned.
      const pinETag = usesPackageIntegrity(copy.source.mimeType);
      if (!/^[a-f0-9]{64}$/.test(expectedHash || '') || !copy.item?.id || !copy.destinationDriveId) throw Error('missing receipt');
      const matches = meta => meta && meta.name === copy.destination.filename && meta.size === expectedSize
        && (!pinETag || (meta.eTag ?? null) === (copy.item.eTag ?? null)) && (meta.versionId ?? null) === (copy.item.versionId ?? null);
      const before = await graph.getFileMetadataById(copy.destinationDriveId, copy.item.id);
      if (!matches(before)) throw Error('metadata changed');
      const download = await graph.downloadFile(copy.destinationDriveId, copy.item.id);
      if (!Buffer.isBuffer(download?.buffer) || crypto.createHash('sha256').update(download.buffer).digest('hex') !== expectedHash) throw Error('bytes changed');
      // The eTag may differ from the receipt for a byte-exact copy, but never across this read.
      const after = await graph.getFileMetadataById(copy.destinationDriveId, copy.item.id);
      if (!matches(after) || (after.eTag ?? null) !== (before.eTag ?? null)) throw Error('metadata changed during read');
    } catch { failures.push('Copied destination no longer matches its verified receipt.'); }
  }
  return failures;
}

async function prerequisites({ client, ledger, graph, manifest, runId, previousGoVerifyPdf }) {
  const run = await ledger.getRun(runId);
  if (!run) fail('Factory run not found.');
  try { assertPreparedFixtureContract(manifest, run); } catch (error) { fail(error.message); }
  validateCloneManifest(manifest, { allowExpired: true });
  if (run.bundleSha256 !== manifest.source.bundleSha256 || sha256(manifest.bundle) !== run.bundleSha256) fail('Source bundle differs from reserved run.');
  await assertChangeable(client, run);
  const resources = await ledger.listRunResources(runId);
  const changes = await ledger.listStatusChanges(runId);
  const expected = expectedFixtureState(changes, landingStatusOf(resources));
  const row = await readFixtureState(client, run, manifest, expected);
  const meta = bodyOrThrow('readiness metadata', await client.get("/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='wmkf_readyforreview')?$select=LogicalName,AttributeType,IsValidForUpdate"));
  if (meta.LogicalName !== 'wmkf_readyforreview' || meta.AttributeType !== 'Boolean' || meta.IsValidForUpdate !== true) fail('Readiness Boolean is not explicitly updateable.');
  const siteId = await graph.getSiteId();
  if (siteId !== manifest.expectedGraphSiteId || await graph.getDriveId('akoya_request', { siteId }) !== manifest.expectedGraphDriveId) fail('SharePoint target changed.');
  const copies = resources.filter(r => r.step === 'copy_file' && r.resourceKind === 'sharepoint_file').map(inflateFileCopyEntry);
  if (copies.length !== manifest.plannedFiles.length || copies.some(c => c.status !== 'verified')) fail('Copied package is incomplete.');
  const snapshot = await observe(client, run.destinationRequestId, { observationMs: 0 });
  const foundation = await recheckFoundationTransition({ client, organizationId: run.expectedOrganizationId, resources, previousGoVerifyPdf });
  if (foundation.failures.length) fail('Foundation isolation check failed.');
  const files = await listSharePointFiles(graph, snapshot);
  const failures = [...verifyCopiedFiles(copies, files), ...await verifyPreparedCopyBytes(graph, copies)];
  if (failures.length) fail('Copied package failed final integrity checks.');
  const { request: savedSource } = bundleSourceOf(manifest, { allowStale: true });
  assertCopiedSourceValues(savedSource, manifest.createBody);
  return { run, row, expected, version: { count: changes.length, sequence: changes.reduce((max, c) => Math.max(max, c.sequence), 0) } };
}
// `beforeDispatch` (admin form): a time check that may refuse before a new attempt is journaled.
export async function finalizeReadiness({ client, ledger, journal, graph, manifest, runId, confirm = false, completion = {}, previousGoVerifyPdf = null, beforeDispatch = null }) {
  const input = { client, ledger, graph, manifest, runId, previousGoVerifyPdf };
  let { run, row, expected, version } = await prerequisites(input);
  let entry = await journal.get(runId);
  // Inspection must remain available for failed and abandoned attempts, including
  // already-true stamps with unexpected effects. Confirmation guards apply below.
  if (!confirm) return { mode: 'READ_ONLY_READINESS_PLAN', runId, requestNumber: run.destinationRequestNumber, ready: row.wmkf_readyforreview ?? null, attempt: entry?.attempt ?? null, journalStatus: entry?.status ?? null, error: entry?.error ?? null, effects: entry?.effects ?? null, written: false };
  if (entry?.status === 'abandoned') entry = null;
  let written = false;
  if (row.wmkf_readyforreview === true && (!entry || entry.status === 'planned')) fail('Readiness was set outside this finalization; refusing adoption.');
  if (entry?.status === 'needs_attention') fail('Readiness finalization needs owner inspection; no write was repeated.');
  assertWritePermitted(client, run);
  // An open attempt corroborates the statuses it was planned against: a status change planned or completed
  // after it would otherwise become the new baseline on resume. Refuse; the owner inspects (Codex review F4).
  if (entry && ['planned', 'dispatched', 'applied'].includes(entry.status)) {
    if (entry.history_version?.sequence !== version.sequence || entry.history_version?.count !== version.count) fail('A status change was made after this readiness attempt began; no write was sent. The owner inspects it.');
  }
  if (entry?.status === 'complete') {
    if (row.wmkf_readyforreview !== true) fail('Completed readiness stamp no longer reads true.');
    return { runId, status: 'complete', recovered: true, written: false };
  }
  // Before any journal row: a late refusal leaves nothing planned that a later ETag change could strand.
  if (beforeDispatch && (!entry || entry.status === 'planned')) await beforeDispatch();
  row = await readFixtureState(client, run, manifest, expected); // fresh ETag after the heavy package check
  if (!entry) entry = await journal.plan(runId, row['@odata.etag'], row.wmkf_readyforreview ?? null, version);
  if (!entry) fail('Readiness intent could not be journaled.');
  if (entry.status === 'planned') {
    if (row.wmkf_readyforreview === true || row['@odata.etag'] !== entry.etag_before || (row.wmkf_readyforreview ?? null) !== entry.ready_before) fail('Readiness precondition changed; no write was sent.');
    const dispatched = await journal.dispatch(runId, entry.attempt);
    if (!dispatched) fail('Readiness dispatch lost its journal fence; nothing was sent.');
    entry = dispatched;
    written = true;
    const fenced = fenceReadinessClient(client, { destinationRequestId: run.destinationRequestId, sourceRequestId: run.sourceRequestId });
    let response;
    try { response = await fenced.patchWithOptions(`/akoya_requests(${run.destinationRequestId})`, { wmkf_readyforreview: true }, { 'If-Match': entry.etag_before }); }
    catch { fail('Readiness outcome is unknown; resume to read it, never resend.', 'readiness_unconfirmed'); }
    if (!response?.ok) {
      await journal.attention(runId, response?.status === 412 ? 'readiness_etag_conflict' : 'readiness_patch_refused', entry.attempt);
      fail('Readiness PATCH was refused; inspect the journal.');
    }
  }
  // Re-read all inputs after a successful or ambiguous dispatch; never re-PATCH.
  row = await readFixtureState(client, run, manifest, expected);
  if (row.wmkf_readyforreview !== true) fail('Dispatched readiness does not yet read true; no write repeated.', 'readiness_unconfirmed');
  if (entry.status === 'dispatched') { entry = await journal.applied(runId, entry.attempt); if (!entry) fail('Readiness journal moved concurrently.'); }
  if (entry.status !== 'applied') fail('Unknown readiness journal state.');
  const timing = { ...COMPLETION_DEFAULTS, now: Date.now, sleep: ms => new Promise(resolve => setTimeout(resolve, ms)), ...completion };
  const jobs = await awaitJobs(client, run.destinationRequestId, entry.dispatched_at, timing);
  if (jobs.open?.length || jobs.notQuiet) fail('Readiness is written; background work is not quiet yet. Resume without another PATCH.', 'readiness_jobs_open');
  const census = await censusSince(client, run.destinationRequestId, entry.dispatched_at);
  if (jobs.failed.length || census.emails.length || census.tracking.length || census.payments.length || !matchesRequestStatus(census.requestStatus, expected)) {
    await journal.attention(runId, 'readiness_unexpected_effects', entry.attempt, { kind: 'readiness_finalization', outcome: 'unexpected_effects', emailIds: census.emails, trackingIds: census.tracking, paymentIds: census.payments, jobIds: jobs.jobs.map(j => j.asyncoperationid), count: jobs.failed.length }); fail('Readiness effects require owner inspection.');
  }
  row = await readFixtureState(client, run, manifest, expected);
  if (row.wmkf_readyforreview !== true) fail('Readiness changed during observation.');
  const effects = { kind: 'readiness_finalization', outcome: 'complete', emailIds: census.emails, trackingIds: census.tracking, paymentIds: census.payments, jobIds: jobs.jobs.map(j => j.asyncoperationid), requestStatusSha256: requestStatusSha256(census.requestStatus) };
  if (!await journal.complete(runId, effects, entry.attempt)) fail('Readiness completion lost its journal fence.');
  return { runId, status: 'complete', ready: true, written };
}


/** Ledger-only owner abandonment; the next finalization plans with a fresh ETag after package verification. Exact destination confirmation also affirms every
 * possible dispatcher (including paused CLIs and form invocations) has stopped.
 * Readiness true never resets: unexpected stamped effects require owner review. */
export async function recoverReadiness({ client, ledger, journal, graph, manifest, runId, confirmRequestId = null, previousGoVerifyPdf = null }) {
  const { run, expected } = await prerequisites({ client, ledger, graph, manifest, runId, previousGoVerifyPdf });
  const entry = await journal.get(runId);
  if (!entry || !['planned','dispatched','needs_attention'].includes(entry.status)) fail('No recoverable readiness attempt.');
  const row = await readFixtureState(client, run, manifest, expected);
  if (row.wmkf_readyforreview === true) fail('Readiness is already true; resume readback or inspect effects, never reset it.');
  if (!confirmRequestId) return { mode: 'READ_ONLY_READINESS_RECOVERY_PLAN', runId, requestId: run.destinationRequestId, attempt: entry.attempt, journalStatus: entry.status, written: false };
  if (!guidEqual(confirmRequestId, run.destinationRequestId)) fail('Recovery confirmation must name the exact destination Request.');
  const recovered = await journal.recover(runId, entry);
  if (!recovered) fail('Readiness attempt moved concurrently; nothing was recovered.');
  return { runId, attempt: recovered.attempt, status: 'abandoned', nextAction: 'finalize_readiness', dataverseWritten: false };
}
