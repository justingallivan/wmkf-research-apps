import { assertPreparedPackage } from './prepared-fixture-contract.js';
/**
 * Admin Test Request Factory form: server plumbing (plan
 * docs/plans/TEST_REQUEST_FACTORY_ADMIN_FORM_PLAN_2026-10-01.md, slice 1).
 *
 * One service a thin route can call. It owns the deployment-bound Dataverse
 * client, the Graph object, the ledger (via the registry guard) and the
 * private Blob store, and drives the unchanged runner (advanceRun, reserveRun,
 * the production fence, the basic steps). The deployment alone picks the
 * target: only Production addresses the production host. Write entry points
 * (exportSource, confirmRun, advance) sit behind TEST_REQUEST_FACTORY_FORM;
 * read entry points never do, so a stopped deployment can still be inspected.
 *
 * Every external is injectable (see createAdminRunService); the defaults are
 * the real implementations. The twin of the owner-run CLI's reserve/advance
 * paths: scripts/rehearse-test-request-sandbox.mjs (runReserve, runAdvance).
 */

import crypto from 'crypto';
import { createRequire } from 'node:module';
import { ServiceHttpError } from '../service-http-error.js';
import { classifyDeployment } from '../../dataverse/core/interlock.js';
import { requireLedgerUrl, ledgerSchemaCheck } from '../../db/ledger-guard.js';
import { pgLedgerDb } from './run-ledger-db.js';
import { createRunLedger } from './run-ledger.js';
import {
  deriveActorId, deriveRunIds, targetFromDeployment,
} from './admin-run-identity.js';
import { createFactoryArtifactStore } from './factory-artifact-store.js';
import {
  factoryFormEnabled, syntheticReviewerIsolationEnabled, testRequestIsolationEnabled,
} from './isolation.js';
import {
  TARGET_URLS,
  buildCloneManifest,
  computeRunPlanDigest,
  getLocations,
  isBundleManifest,
  listDestinationGrantCycles as defaultListGrantCycles,
  resolveDestinationGrantCycle as defaultResolveGrantCycle,
  bodyOrThrow,
  resolveLocationParents,
  resolveProgramDirector as defaultResolveProgramDirector,
  getActiveGrantProgram as defaultGetActiveGrantProgram,
  listProgramDirectors as defaultListProgramDirectors,
  runPreflight as defaultRunPreflight,
  targetEnvironmentOf,
  targetHostOf,
} from './basic-clone-steps.js';
import { ARCHIVE_LIBRARIES } from '../../utils/sharepoint-buckets.js';
import { advanceRun, recipeLeaseSeconds, recordedStepPositionOk, RECIPE_STEP_ORDER } from './run-runner.js';
import { recheckFoundationTransition } from './foundation-transition.js';
import {
  fieldFor, readCurrentStatus as defaultReadCurrentStatus, readLiveOptions as defaultReadLiveOptions, recheckStatusChange as defaultRecheckStatusChange,
  runStatusChange as defaultRunStatusChange,
} from './status-change-runner.js';
import { assertNotDuplicateProducing, planTransition, PHASE_I, PHASE_II } from './status-transitions.js';
import { finalizeReadiness as defaultFinalizeReadiness } from './readiness-finalizer.js';
import { completedHistoryVersion, sameHistoryVersion, createReadinessJournal } from './readiness-journal.js';
import { hasPreparedFixtureContract, isPreparedCycle } from './prepared-fixture-contract.js';
import { CAST_CLONE_CONTACT_ROLES, readCast as defaultReadCast, readCastReviewers as defaultReadCastReviewers } from './cast-runner.js';
import { assertBundleFresh, BUNDLE_MAX_AGE_MS } from './bundle-file-copy.js';
import { bundleIntakeFieldNames, intakeFieldsLeftOut, readSourceIntakeFields } from './intake-fields.js';
import { castReviewersMissing, planClonePeople } from './clone-people.js';

/**
 * What a reservation reply tells the form about the clone (from the run's own
 * manifest, so a retry says the same): intake request fields the clone will
 * not carry (2026-12-03) and how many cast reviewers it will not suggest
 * because they are not set up (2026-12-04). Absent manifest: no notes.
 */
const DIRECTOR_LIST_TIMEOUT_MS = 20_000;
const DIRECTOR_LIST_RESERVE_MS = 10_000;
const DIRECTOR_RETRY_CHECK_MS = 10_000; // also Confirm's check of a chosen director

/**
 * `work(signal)`, or a rejection once `ms` pass; for reads that must not hold a
 * reply. The signal aborts at the timeout so `work` starts no further read.
 */
function withinMs(work, ms, what) {
  const controller = new AbortController();
  let timer;
  return Promise.race([
    work(controller.signal),
    new Promise((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error(`${what} timed out`)); }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function reservationNotes(manifest) {
  if (!manifest) return {};
  const leftOut = intakeFieldsLeftOut(manifest);
  const missing = castReviewersMissing(manifest);
  return {
    ...(leftOut.length ? { intakeFieldsLeftOut: leftOut } : {}),
    ...(missing ? { castReviewersMissing: missing } : {}),
  };
}
import { CYCLE_CODE_PATTERN } from '../../../shared/config/cycleCalendar.js';
import { processAnnotations } from '../dynamics/annotations.js';
import {
  assertBundleHasApplicantAbstract,
  exportTestRequestSourceBundle,
  readSourceBundle,
  summarizeSourceBundle,
} from './source-bundle.js';

// lib/dataverse/client.js is CommonJS; same loader shape as lib/db/ledger-registry.js.
const require = createRequire(import.meta.url);

// policy.js's own bound (compileTestRequestDraft enforces it again); not exported there.
const MAX_LABEL_LENGTH = 120;
const POOL = Object.freeze({ max: 2, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 5_000 });
const RESUMABLE = new Set(['prepared', 'creating', 'needs_attention']);
const EMAIL = /^[^\s@']+@[^\s@']+$/;
// One advance step includes the 60 s observe wait; do not start one with less than this left.
const MIN_STEP_BUDGET_MS = 150_000;
// A status change PATCHes once, then waits for jobs: do not start one with less than this left,
// and stop waiting this long before the route's own deadline.
const MIN_STATUS_BUDGET_MS = 150_000;
const STATUS_WAIT_MARGIN_MS = 30_000;
// Readiness re-verifies every copied file before its one PATCH: same start budget as a status change,
// and a new attempt is not journaled or dispatched with less than this left (nothing is then recorded).
const MIN_READINESS_BUDGET_MS = 150_000;
const MIN_READINESS_DISPATCH_MS = 60_000;
const STATUS_RUNNER_REFUSALS = new Set([
  'status_change_noop', 'status_change_open', 'status_change_conflict', 'status_change_resume', 'status_change_effects',
  'status_change_edge', 'status_change_concurrent', 'status_change_refused',
]);
const STATUS_REPLAY_MESSAGE = 'An earlier change to this status created, or may have created, a payment or status-tracking row on this Request. Repeating it needs the owner CLI (`--set-status … --rerun`) after inspection.';
const abandonCommandFor = (runId, changeId) => `node scripts/rehearse-test-request-sandbox.mjs --target=production --status-abandon=${runId} --change-id=${changeId}`;

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const COMPLETED_RESOURCE_OUTCOMES = new Set(['verified', 'recovered']);
const RESOURCE_OUTCOMES = new Set(['planned', 'dispatched', 'verified', 'recovered', 'conflict', 'rejected', 'ambiguous', 'failed']);
const DISPATCH_MARKER_KEYS = /(?:attemptedAt|responseReceivedAt)$/i;
const BASIC_RESOURCE_KINDS_BY_STEP = {
  fence_source: new Set(['foundation_transition']),
  create_request: new Set(['dataverse_request', 'workflow_bypass']),
  correct_meeting_date: new Set(['dataverse_request_patch']),
  provision_location: new Set(['dataverse_document_location']),
  copy_file: new Set(['sharepoint_file']),
  attach_people: new Set(['dataverse_request_person', 'dataverse_reviewer_suggestion']),
  verify: new Set(['foundation_baseline', 'foundation_transition']),
};

const refuse = (message, httpStatus, code) => new ServiceHttpError(message, { httpStatus, code });

// Owner, 2026-11-15: the form marks a prepared J27+ test Request ready for review (readiness-finalizer.js).
// "Check again" answers resume the same attempt and never send a second PATCH.
function readinessOutcome(error) {
  const code = error?.code;
  if (code === 'readiness_jobs_open') {
    return { handled: true, value: { outcome: 'jobs_open', code, message: 'Marked ready. Background jobs on the Request are still finishing; check again.' } };
  }
  if (code === 'readiness_unconfirmed') {
    return { handled: true, value: { outcome: 'unconfirmed', code, message: 'The change was sent but its result is not confirmed yet. Check again; it is never sent twice.' } };
  }
  if (code === 'readiness_refused' || code === 'status_change_refused') {
    return { handled: false, value: refuse(`${error.message} Nothing more was sent. The owner can inspect it with the command-line readiness preview.`, 409, code) };
  }
  return { handled: false, value: error };
}

/** A run as the form may see it: no lease token, no idempotency-key digest. */
function publicRun(run) {
  if (!run) return null;
  const { leaseToken, idempotencyKey, ...rest } = run; // eslint-disable-line no-unused-vars
  return rest;
}

/** Ledger-only guidance for the owner; this does not probe artifacts or claim a lease. */
export function diagnoseFactoryRun(run, resources, now) {
  const diagnosis = {
    evidenceSource: 'run_ledger',
    currentStep: run.currentStep ?? null,
    bundleFreshness: 'unknown',
    lease: 'unknown',
    unresolvedResourceCount: 0,
    nextAction: 'operator_review',
  };
  const answer = (nextAction, message, extra = {}) => ({ ...diagnosis, ...extra, nextAction, message });

  if (['ready', 'retiring', 'retired'].includes(run.status)) {
    return answer('none', 'This run has no continuation action.', { lease: 'not_applicable' });
  }
  if (!RESUMABLE.has(run.status)) {
    return answer('operator_review', 'The run status is not a known resumable state. Inspect the run before taking another action.');
  }
  if (!Object.hasOwn(RECIPE_STEP_ORDER, run.recipe)) {
    return answer('operator_review', 'The run recipe is not recognized. Inspect the run before continuing.');
  }
  if (run.recipe !== 'basic') {
    return answer('not_assessed', 'This read-only diagnosis covers Basic runs only. The existing runner remains available and will apply its usual checks.');
  }
  if (!Number.isFinite(now)) {
    return answer('operator_review', 'The diagnosis clock is unavailable. Inspect the run before continuing.');
  }

  const lockedUntil = run.lockedUntil == null ? null : Date.parse(run.lockedUntil);
  if (run.lockedUntil != null && !Number.isFinite(lockedUntil)) {
    return answer('operator_review', 'The run lease timestamp is unavailable or invalid. Inspect the ledger before continuing.');
  }
  if (lockedUntil != null && lockedUntil > now) {
    return answer('wait', 'Another process may still hold this run. Wait, then inspect it again.', { lease: 'active' });
  }
  diagnosis.lease = 'clear';

  const stepOrder = RECIPE_STEP_ORDER[run.recipe];
  if (!Array.isArray(stepOrder) || !stepOrder.includes(run.currentStep)
      || !recordedStepPositionOk(run.recipe, run.currentStep, run.stepIndex)) {
    return answer('operator_review', 'The recorded recipe step is not recognized. Inspect the run before continuing.');
  }

  if (!Array.isArray(resources) || resources.some((row) => !row || typeof row !== 'object' || Array.isArray(row)
      || typeof row.step !== 'string')) {
    return answer('operator_review', 'The resource receipts are unavailable or malformed. Inspect the ledger before continuing.');
  }
  const currentStepIndex = stepOrder.indexOf(run.currentStep);
  if (resources.some((row) => {
    const resourceStepIndex = stepOrder.indexOf(row.step);
    return resourceStepIndex < 0 || resourceStepIndex > currentStepIndex;
  })) {
    return answer('operator_review', 'A resource receipt has an unknown or future recipe step. Inspect the ledger before continuing.');
  }
  const currentRows = resources.filter((row) => row.step === run.currentStep);
  if (currentRows.some((row) => !BASIC_RESOURCE_KINDS_BY_STEP[run.currentStep]?.has(row.resourceKind)
      || (row.readback != null && (typeof row.readback !== 'object' || Array.isArray(row.readback))))) {
    return answer('operator_review', 'The current-step resource receipts are malformed. Inspect the ledger before continuing.');
  }
  // Earlier completed steps are historical evidence. The runner's current
  // step pointer determines what can block this continuation.
  const unresolved = currentRows.filter((row) => !COMPLETED_RESOURCE_OUTCOMES.has(row.outcome));
  diagnosis.unresolvedResourceCount = unresolved.length;
  if (unresolved.some((row) => !RESOURCE_OUTCOMES.has(row.outcome))) {
    return answer('operator_review', 'A resource receipt has an unknown or inconsistent state. Inspect the run before continuing.');
  }
  const hasDispatchEvidence = (row) => row.dispatchedAt != null || row.responseStatus != null
    || row.readback?.itemId != null
    || Object.entries(row.readback || {}).some(([key, value]) => DISPATCH_MARKER_KEYS.test(key) && value != null);
  const allOtherReceiptsAreUndispatchedPlans = (allowedKind, markerKey) => unresolved.every((row) => (
    (row.resourceKind === allowedKind && row.readback?.[markerKey] != null)
    || (row.outcome === 'planned' && !hasDispatchEvidence(row))
  ));

  // The one-hour manifest expiry is checked before reservation. Reserved Basic
  // runs have six-hour source-bundle fences in fence_source, a fresh create,
  // copy_file and verification. This only checks the ledger-pinned timestamp;
  // it does not read or validate the private manifest/bundle.
  try {
    assertBundleFresh({ exportedAt: run.bundleExportedAt }, now);
    diagnosis.bundleFreshness = 'within_six_hour_window';
  } catch {
    const exportedAt = Date.parse(run.bundleExportedAt);
    if (!Number.isFinite(exportedAt) || exportedAt > now + 5 * 60 * 1000) {
      return answer('operator_review', 'The source bundle time is unavailable or invalid. Inspect the run before continuing.', { bundleFreshness: 'unknown' });
    }
    if (now - exportedAt > BUNDLE_MAX_AGE_MS) {
      return answer('new_run', 'The source bundle is older than six hours. A required source check will stop this run, so do not retry it. A new run uses a fresh export and does not repair or remove any partial Request from this run.', { bundleFreshness: 'expired' });
    }
    return answer('operator_review', 'The source bundle freshness could not be established. Inspect the run before continuing.', { bundleFreshness: 'unknown' });
  }

  // These runner paths read the exact reserved identity before any create.
  // Re-entry can recover an existing owned row, or stop without a second
  // POST if it is still absent. This guidance does not claim recovery.
  // A transient stop after the POST was sent (the create timed out or the
  // connection dropped) takes the same readback-first path as
  // ambiguous_create_outcome: the runner never re-POSTs once createAttemptedAt
  // is journaled (run-runner.js stepCreateRequest).
  const createStopReason = String(run.needsAttentionReason || '');
  const createUpstreamStatus = Number(/^upstream_http \(http ([0-9]{3})\)$/.exec(createStopReason)?.[1]);
  const createStopIsReadbackSafe = createStopReason === 'ambiguous_create_outcome'
    || createStopReason === 'timeout' || createStopReason === 'network'
    || createUpstreamStatus === 429 || createUpstreamStatus >= 500;
  if (run.currentStep === 'create_request'
      && (run.status === 'creating' || (run.status === 'needs_attention' && createStopIsReadbackSafe))
      && unresolved.some((row) => row.resourceKind === 'dataverse_request' && row.readback?.createAttemptedAt != null)
      && allOtherReceiptsAreUndispatchedPlans('dataverse_request', 'createAttemptedAt')) {
    return answer('retry', 'A Request create was previously attempted. The runner will read the reserved Request GUID first; it can recover an owned Request or stop without posting again if the GUID is still absent.');
  }
  if (run.currentStep === 'provision_location'
      && (run.status === 'creating' || run.needsAttentionReason === 'location_readback_mismatch')
      && unresolved.some((row) => row.resourceKind === 'dataverse_document_location' && row.readback?.locationCreateAttemptedAt != null)
      && allOtherReceiptsAreUndispatchedPlans('dataverse_document_location', 'locationCreateAttemptedAt')) {
    return answer('retry', 'A document-location create was previously attempted. The runner will read the Request locations first; it can recover the owned location or stop without creating another if none is readable.');
  }
  // attach_people journals a dispatch marker before each POST; a resumed step
  // reads such a row back by GUID and never posts it again. A terminal
  // outcome (ambiguous, conflict, rejected, failed) needs the owner.
  if (run.currentStep === 'attach_people'
      && (run.status === 'creating' || (run.status === 'needs_attention' && createStopIsReadbackSafe))
      && unresolved.every((row) => (row.outcome === 'dispatched' && row.readback?.createAttemptedAt != null)
        || (row.outcome === 'planned' && !hasDispatchEvidence(row)))) {
    return answer('retry', 'Adding the test PI and reviewers stopped part way. The runner will read back any row it already sent and never sends one twice; rows already confirmed are kept.');
  }

  if (run.status === 'needs_attention') {
    const rawReason = String(run.needsAttentionReason || '');
    const upstreamStatus = /^upstream_http \(http ([0-9]{3})\)$/.exec(rawReason)?.[1];
    const reason = rawReason.replace(/ \(http [0-9]{3}\)$/, '');
    const files = unresolved.filter((row) => row.step === 'copy_file' && row.resourceKind === 'sharepoint_file');
    if (reason === 'file_journal_unverified' && run.currentStep === 'copy_file'
        && files.some((row) => typeof row.readback?.itemId === 'string' && row.readback.itemId.length > 0)) {
      return answer('readback_review', 'A file item is recorded without a verified receipt. Do not retry the upload; exact-item readback feasibility can be evaluated.', { unresolvedResourceCount: files.length });
    }
    if (reason === 'file_ambiguous_unrecovered' && run.currentStep === 'copy_file'
        && files.some((row) => row.readback?.uploadAttemptedAt != null)) {
      return answer('operator_review', 'A file upload was attempted without a recorded item identity. Do not retry it; operator investigation is required.', { unresolvedResourceCount: files.length });
    }
    if (run.currentStep === 'verify' && reason === 'verification_failed'
        && unresolved.every((row) => !hasDispatchEvidence(row))) {
      return answer('retry', 'Basic verification failed. The runner will repeat its read-only source, Request and file checks before it can mark the run ready.');
    }
    const safeTransient = reason === 'timeout' || reason === 'network'
      || (reason === 'upstream_http' && upstreamStatus != null
        && (Number(upstreamStatus) === 429 || Number(upstreamStatus) >= 500));
    if (safeTransient && unresolved.every((row) => row.outcome === 'planned' && !hasDispatchEvidence(row))) {
      return answer('retry', 'Only undispatched planned receipts remain. An existing runner retry may be attempted; it will independently check the saved artifacts, target and current step before acting.');
    }
    return answer('operator_review', 'The run stopped on an outcome this diagnosis cannot classify safely. Inspect the recorded evidence before continuing.');
  }

  if (unresolved.some((row) => row.outcome !== 'planned' || hasDispatchEvidence(row))) {
    return answer('operator_review', 'A resource operation has an unresolved receipt. Inspect it before retrying the run.');
  }
  return answer('retry', 'The ledger shows a clear lease and no unresolved dispatch. An existing runner retry may be attempted; it will independently check the saved artifacts, target and current step before acting.');
}

/**
 * Twin of the CLI's buildGraphContext (scripts/rehearse-test-request-sandbox.mjs):
 * the injected GraphService-shaped object and SharePoint target getter. Kept
 * as a copy on purpose in this slice; do not refactor the CLI to share it yet.
 */
async function defaultGraphContext() {
  const { GraphService } = await import('../graph-service.js');
  const { configuredSharePointTargetInfo } = await import('../sharepoint-target-registry.js');
  const graph = {
    getSiteId: () => GraphService.getSiteId(),
    getDriveId: (library, options) => GraphService.getDriveId(library, options),
    ensureFolderPath: (library, folder, options) => GraphService.ensureFolderPath(library, folder, options),
    listFiles: (parentRelativeUrl, locationRelativeUrl, options) => GraphService.listFiles(parentRelativeUrl, locationRelativeUrl, options),
    getFileMetadataById: (driveId, itemId, options) => GraphService.getFileMetadataById(driveId, itemId, options),
    downloadFile: (driveId, itemId) => GraphService.downloadFile(driveId, itemId),
    deleteFile: (driveId, itemId) => GraphService.deleteFile(driveId, itemId),
    getFileMetadataByPath: (library, folder, filename, options) => GraphService.getFileMetadataByPath(library, folder, filename, options),
    getFileVersionMetadata: (driveId, itemId, versionId) => GraphService.getFileVersionMetadata(driveId, itemId, versionId),
    downloadFileVersion: (driveId, itemId, versionId) => GraphService.downloadFileVersion(driveId, itemId, versionId),
    uploadFile: (library, folder, filename, content, contentType, options) => (
      GraphService.uploadFile(library, folder, filename, content, contentType, options)
    ),
    clearGraphCaches: () => GraphService.clearCaches(),
    configuredSharePointTarget: () => configuredSharePointTargetInfo(),
  };
  const sharePointTarget = () => configuredSharePointTargetInfo();
  return { graph, sharePointTarget };
}

/**
 * Document buckets for the source Request, read through the explicit
 * production client. The shared resolver (lib/utils/sharepoint-buckets.js
 * getRequestSharePointBuckets) goes through DynamicsService, i.e. the
 * deployment's own DYNAMICS_URL, so on a Preview deployment it would look for
 * the production Request in the sandbox org and find no locations (Codex
 * slice 1 review). Same strict contract as that resolver with both flags on:
 * a complete location result, every parent resolved, then the archive probes.
 */
async function bucketsViaClient(client, requestId, requestNumber) {
  const locations = await getLocations(client, requestId); // refuses a truncated result
  const parents = await resolveLocationParents(client, locations);
  const buckets = new Map();
  locations.forEach((location, index) => {
    if (!location.relativeurl) return;
    const library = parents[index]?.relativeurl;
    if (!library) throw new Error(`Unable to verify the parent library for SharePoint location "${location.relativeurl}".`);
    const key = `${library}::${location.relativeurl}`;
    if (!buckets.has(key)) buckets.set(key, { library, folder: location.relativeurl, source: 'dynamics' });
  });
  const archiveFolder = `${requestNumber}_${requestId.replace(/-/g, '').toUpperCase()}`;
  for (const library of ARCHIVE_LIBRARIES) {
    const key = `${library}::${archiveFolder}`;
    if (!buckets.has(key)) buckets.set(key, { library, folder: archiveFolder, source: 'archive' });
  }
  return [...buckets.values()];
}

/**
 * Read-only production export of one source Request as a v5 bundle (twin of
 * scripts/export-test-request-source-bundle.mjs, no reviewer/Pre-Site
 * sections). Every Dataverse read, including document discovery, goes through
 * the explicit production client; Graph reads use the shared SharePoint site.
 * `sourceDependencies` lets tests supply the Graph side.
 */
async function defaultExportBundle({ sourceRequestNumber, exportedAt, assertTime = () => {} }, { createClient, getAccessToken, sourceDependencies = null }) {
  const { withDalContext } = await import('../../dataverse/core/context.js');
  const { requireUniqueSourceRequest } = await import('./sandbox-clone.js');
  const adminPreview = await import('./admin-preview-service.js');
  const resourceUrl = TARGET_URLS.production;
  const client = createClient({ resourceUrl, token: await getAccessToken(resourceUrl) });
  const dependencies = adminPreview.createStrictTestRequestSourceDependencies({
    ...adminPreview.TEST_REQUEST_ADMIN_PREVIEW_DEPENDENCIES,
    ...(sourceDependencies ?? {}),
    getRequestSharePointBuckets: (requestId, requestNumber) => bucketsViaClient(client, requestId, requestNumber),
  });
  const okBody = (label, response) => {
    if (!response?.ok) throw new Error(`${label} failed (${response?.status ?? 'no status'}).`);
    return response.body || {};
  };
  const select = [
    'akoya_requestid', 'akoya_requestnum', 'akoya_requesttype', 'akoya_purpose',
    'akoya_request', 'akoya_fiscalyear', 'wmkf_meetingdate', 'wmkf_abstract', 'versionnumber',
  ].join(',');
  return withDalContext('admin-run-service:export-source', () => exportTestRequestSourceBundle({
    sourceRequestNumber,
    dataverseHost: new URL(resourceUrl).hostname,
    exportedAt,
  }, {
    readSourceRow: async (requestNumber) => {
      const filter = encodeURIComponent(`akoya_requestnum eq '${requestNumber}'`);
      const body = okBody('source Request lookup', await client.get(`/akoya_requests?$select=${select}&$filter=${filter}&$top=2`));
      const rows = body.value || [];
      // Not found and ambiguous are the admin's to fix: answer them by name, not as the generic 500.
      // requireUniqueSourceRequest stays as is (the CLI uses it); it still validates the row.
      if (rows.length === 0) throw refuse('No Request has that number.', 404, 'factory_source_not_found');
      if (rows.length > 1 || body['@odata.nextLink']) throw refuse('More than one Request has that number.', 409, 'factory_source_ambiguous');
      requireUniqueSourceRequest(rows, false);
      return rows[0];
    },
    discoverDocuments: (source) => adminPreview.discoverTestRequestSourceDocuments(source, dependencies),
    assertReadLimits: adminPreview.assertTestRequestSourceReadLimits,
    hydrateDocument: (document) => {
      assertTime();
      return adminPreview.hydrateTestRequestSourceDocument(document, dependencies);
    },
    getDriveId: dependencies.getDriveId,
    getFileMetadataById: dependencies.getFileMetadataById,
    // Intake request fields (2026-12-03), read between the two revision
    // reads so the revision fence covers them (intake-fields.js).
    readIntakeFields: (requestId) => readSourceIntakeFields(client, requestId),
    readSourceRevision: async (requestId) => {
      const body = okBody('source Request revalidation', await client.get(`/akoya_requests(${requestId})?$select=akoya_requestid,versionnumber`));
      return body.versionnumber == null ? null : String(body.versionnumber);
    },
  }));
}

/**
 * Display-only title and applicant of the source Request, through the same production client as the
 * export. Never part of the stored bundle or its digest; any failure answers nulls (the lookup still succeeds).
 */
async function defaultReadSourceDisplay(requestId, { createClient, getAccessToken }) {
  try {
    const resourceUrl = TARGET_URLS.production;
    const client = createClient({ resourceUrl, token: await getAccessToken(resourceUrl) });
    const response = await client.get(
      `/akoya_requests(${requestId})?$select=akoya_title,_akoya_applicantid_value&$expand=wmkf_GrantCycle($select=wmkf_cyclecode)`,
      { Prefer: 'odata.include-annotations="*"' },
    );
    if (!response?.ok) return { title: null, applicant: null, cycleCode: null };
    const row = processAnnotations(response.body || {});
    const cycleCode = row.wmkf_GrantCycle?.wmkf_cyclecode;
    return {
      title: row.akoya_title || null,
      applicant: row._akoya_applicantid_value_formatted || null,
      cycleCode: CYCLE_CODE_PATTERN.test(cycleCode || '') ? cycleCode : null,
    };
  } catch {
    return { title: null, applicant: null, cycleCode: null };
  }
}

/**
 * Maps a status runner refusal to the form's answer: `{ handled, value }` for the
 * "check again" states (the route answers 202), a ServiceHttpError for the rest.
 * Anything unlisted is returned unchanged, so it becomes the generic 500. Never forwards upstream error text.
 */
/**
 * The planner's verdict for `field` → `after` now (pure rules; no I/O): `blocked` is the refusal code or null,
 * `effects` the effect classes (emails, tracking, payments) the transition may show, or null when blocked.
 */
function statusVerdict(field, pair, after, priorChanges) {
  try {
    const transition = planTransition({ field, pair, after });
    assertNotDuplicateProducing(priorChanges, { field, after, allowed: transition.allowed });
    return { blocked: null, effects: [...transition.allowed] };
  } catch (error) {
    return { blocked: error?.code || 'status_change_refused', effects: null };
  }
}

function statusOutcome(error, runId) {
  const code = error?.code;
  if (code === '23505') return refuse('Another status change on this run is already open; reload.', 409, 'status_change_open');
  if (code === 'status_change_jobs_open') {
    return { handled: true, value: { outcome: 'jobs_open', code, message: 'The change was written. Background jobs on the Request are still finishing; check again.', changeId: error.changeId } };
  }
  if (code === 'status_change_in_progress') {
    return {
      handled: true,
      value: {
        outcome: 'in_progress', code,
        message: 'This change is being sent, or was sent and its result is not yet known. Do not retry. If it never resolves, the owner closes it from the CLI after establishing that no sender is still running.',
        changeId: error.changeId, abandonCommand: abandonCommandFor(runId, error.changeId),
      },
    };
  }
  if (code === 'status_change_ambiguous') {
    return {
      handled: true,
      value: { outcome: 'unconfirmed', code, message: 'The change was sent but its result could not be read. Check again; do not start a different change.', changeId: error.changeId },
    };
  }
  if (code === 'status_change_replay') return refuse(STATUS_REPLAY_MESSAGE, 409, code);
  if (STATUS_RUNNER_REFUSALS.has(code)) return refuse(error.message, 409, code);
  return error;
}

export function createAdminRunService(deps = {}) {
  const env = deps.env ?? process.env;
  const dataverseClient = () => {
    // CJS module; loaded lazily so injecting both functions needs no Dataverse env.
    if (deps.createClient && deps.getAccessToken) return { createClient: deps.createClient, getAccessToken: deps.getAccessToken };
    const real = require('../../dataverse/client.js');
    return { createClient: deps.createClient ?? real.createClient, getAccessToken: deps.getAccessToken ?? real.getAccessToken };
  };
  const ledgerDbFactory = deps.ledgerDbFactory ?? pgLedgerDb;
  const schemaCheck = deps.schemaCheck ?? ledgerSchemaCheck;
  const graphContext = deps.graphContext ?? defaultGraphContext;
  const now = deps.now ?? (() => Date.now());
  const runPreflight = deps.runPreflight ?? defaultRunPreflight;
  const advanceOne = deps.advanceRun ?? advanceRun;
  const runStatus = deps.runStatusChange ?? defaultRunStatusChange;
  const recheckStatus = deps.recheckStatusChange ?? defaultRecheckStatusChange;
  const finalizeReady = deps.finalizeReadiness ?? defaultFinalizeReadiness;
  const readLiveOptions = deps.readLiveOptions ?? defaultReadLiveOptions;
  const readCurrentStatus = deps.readCurrentStatus ?? defaultReadCurrentStatus;
  const readCast = deps.readCast ?? defaultReadCast;
  const readCastReviewers = deps.readCastReviewers ?? defaultReadCastReviewers;
  const resolveProgramDirector = deps.resolveProgramDirector ?? defaultResolveProgramDirector;
  const getActiveGrantProgram = deps.getActiveGrantProgram ?? defaultGetActiveGrantProgram;
  const listProgramDirectors = deps.listProgramDirectors ?? defaultListProgramDirectors;
  const listGrantCycles = deps.listGrantCycles ?? defaultListGrantCycles;
  const resolveGrantCycle = deps.resolveGrantCycle ?? defaultResolveGrantCycle;
  const store = createFactoryArtifactStore({ env, blob: deps.blob ?? null });

  // Cooperative deadline (brief decision 5): a checkpoint refuses to start work
  // that cannot finish; it never cancels in-flight work. No deadlineAt, no check.
  function assertTime(deadlineAt, minRemainingMs = 0) {
    if (deadlineAt == null) return;
    if (now() + minRemainingMs > deadlineAt) {
      throw refuse('There was not enough time left to start this safely. Nothing was started; try again.', 504, 'factory_deadline_exceeded');
    }
  }

  const currentTarget = () => targetFromDeployment(deps.deployment ?? classifyDeployment());

  function actorFor(profileId) {
    try {
      return deriveActorId(profileId);
    } catch {
      throw refuse('A signed-in staff profile is required.', 403, 'factory_profile_required');
    }
  }

  function requireWritable() {
    if (!factoryFormEnabled(env)) throw refuse('The test request form is switched off.', 503, 'factory_form_disabled');
  }

  // Production runs bind the synthetic cast; both marker waves must be live
  // on the serving deployment (plan 2e). Off production there is no requirement.
  function assertIsolation(target) {
    if (target !== 'production') return;
    if (!testRequestIsolationEnabled(env) || !syntheticReviewerIsolationEnabled(env)) {
      throw refuse('Test request isolation is not switched on for this deployment.', 503, 'factory_isolation_off');
    }
  }

  // Never let the registry's fallback to the production variable be reached
  // for a sandbox target (plan 2d / brief decision 5).
  function ledgerUrlFor(target) {
    if (target === 'sandbox' && !env.TEST_REQUEST_SANDBOX_LEDGER_URL) {
      throw refuse('The sandbox ledger is not configured for this deployment.', 503, 'factory_ledger_unconfigured');
    }
    try {
      return requireLedgerUrl(target, env);
    } catch (error) {
      throw refuse(error.message, 503, 'factory_ledger_unconfigured');
    }
  }

  // Opens the pool, uses it, ends it in `finally` on every path.
  async function withLedger(target, fn) {
    const ledgerUrl = ledgerUrlFor(target);
    const db = ledgerDbFactory(ledgerUrl, { pool: POOL });
    try {
      return await fn({ db, ledger: createRunLedger(db), ledgerUrl });
    } finally {
      await db.end();
    }
  }

  async function loadOwnedRun(ledger, actorId, runId) {
    if (typeof runId !== 'string' || !GUID.test(runId)) {
      throw refuse('Run not found.', 404, 'factory_run_not_found');
    }
    const run = await ledger.getRun(runId.toLowerCase());
    if (!run || run.actorId !== actorId) throw refuse('Run not found.', 404, 'factory_run_not_found');
    return run;
  }

  async function writeClient(target) {
    const { createClient, getAccessToken } = dataverseClient();
    const resourceUrl = TARGET_URLS[target];
    return createClient({ resourceUrl, token: await getAccessToken(resourceUrl), allowTestRequestMarkerWrites: true });
  }

  async function readClient(target) {
    const { createClient, getAccessToken } = dataverseClient();
    const resourceUrl = TARGET_URLS[target];
    return createClient({ resourceUrl, token: await getAccessToken(resourceUrl) });
  }

  function assertProductionRun(run, what) {
    if (run.destinationEnvironment !== 'production') throw refuse(`Only a production run can ${what}.`, 409, 'factory_run_not_production');
  }

  // What the form needs for "Prepare for review" (its readiness step): cheap reads only (the full package check runs on the action).
  // `applies`: the stored manifest is a prepared J27+ fixture; once the stored files are gone (the sweep removes
  // other ready runs' files), the Request's own Grant Cycle decides, as the prepared contract is minted for J27+.
  async function readReadinessState(target, run, client, db, changes) {
    const manifestDoc = await store.read(store.runPathname(target, run.runId, 'manifest'));
    const row = bodyOrThrow('Request readiness read', await client.get(`/akoya_requests(${run.destinationRequestId})?$select=akoya_requestid,wmkf_readyforreview&$expand=wmkf_GrantCycle($select=wmkf_cyclecode)`));
    const attempt = await createReadinessJournal(db).get(run.runId);
    return {
      applies: manifestDoc ? hasPreparedFixtureContract(manifestDoc.value) : isPreparedCycle(row.wmkf_GrantCycle?.wmkf_cyclecode),
      manifestStored: Boolean(manifestDoc),
      ready: row.wmkf_readyforreview ?? null,
      attemptStatus: attempt?.status ?? null,
      ...(attempt?.status === 'planned' && { planSuperseded: !sameHistoryVersion(attempt.history_version, completedHistoryVersion(changes)) }),
      requiredPair: { phase1: PHASE_I.INVITED, phase2: PHASE_II.PENDING_COMMITTEE_REVIEW },
    };
  }

  return {
    async exportSource({ profileId, sourceRequestNumber, deadlineAt }) {
      requireWritable();
      const actorId = actorFor(profileId);
      const target = currentTarget();
      if (!/^\d{1,10}$/.test(String(sourceRequestNumber ?? ''))) {
        throw refuse('Source Request number must be bounded digits.', 400, 'factory_invalid_input');
      }
      const exportBundle = deps.exportBundle
        ?? ((args) => defaultExportBundle(args, { ...dataverseClient(), sourceDependencies: deps.sourceDependencies ?? null }));
      assertTime(deadlineAt);
      const bundle = await exportBundle({
        sourceRequestNumber: String(sourceRequestNumber),
        exportedAt: new Date(now()),
        assertTime: () => assertTime(deadlineAt),
      });
      assertTime(deadlineAt);
      // The cycle picker: every J/D row in the destination calendar (owner, 2026-10-30).
      let cycles;
      let destinationClient;
      try {
        destinationClient = await readClient(target);
        cycles = await listGrantCycles(destinationClient);
      } catch {
        throw refuse('The Grant Cycle list could not be read. Nothing was saved; try again.', 503, 'factory_cycles_unavailable');
      }
      assertTime(deadlineAt);
      const draftId = crypto.randomUUID();
      await store.putCreateOnly(store.draftPathname(target, actorId, draftId), bundle);
      const readDisplay = deps.readSourceDisplay ?? ((requestId) => defaultReadSourceDisplay(requestId, dataverseClient()));
      let source = { title: null, applicant: null, cycleCode: null };
      try {
        source = await readDisplay(bundle.source.request.akoya_requestid);
      } catch {
        // Display only; never fails the lookup.
      }
      // Default pick: the source's linked cycle, when the destination has that row with a Board date.
      const defaultCycle = cycles.find((cycle) => cycle.cycleCode === source?.cycleCode && cycle.boardDate) ?? null;
      let preparedFixtureBlocker = null;
      // Owner, 2026-12-04: the Program Director picker, one list for every
      // cycle. Display only: a failed read leaves just "you"; Confirm re-reads it.
      let programDirectors = null;
      if (target === 'production') {
        try { assertPreparedPackage(bundle); } catch (error) { preparedFixtureBlocker = error.message; }
        try {
          // Optional: bounded so a slow read can never cost the saved draft its reply.
          const budget = Math.min(DIRECTOR_LIST_TIMEOUT_MS, deadlineAt == null ? Infinity : deadlineAt - now() - DIRECTOR_LIST_RESERVE_MS);
          if (!(budget > 0)) throw new Error('no time left for the Program Director list');
          const directors = await withinMs(async (signal) => {
            const program = await getActiveGrantProgram(destinationClient);
            return listProgramDirectors(destinationClient, { grantProgramId: program.grantprogramid, signal });
          }, budget, 'Program Director list');
          programDirectors = directors.map((d) => ({ id: d.systemuserid, name: d.fullname }));
        } catch (error) {
          console.warn('admin test-request Program Director list read failed:', error?.code ?? error?.message);
          programDirectors = null;
        }
      }
      return {
        ...(target === 'production' ? { preparedFixtureBlocker, programDirectors } : {}),
        draftId,
        summary: summarizeSourceBundle(bundle),
        source: { title: source?.title ?? null, applicant: source?.applicant ?? null, cycleCode: source?.cycleCode ?? null },
        cycles,
        defaults: { cycleCode: defaultCycle?.cycleCode ?? null },
      };
    },

    async confirmRun({
      profileId, actorEmail, draftId, idempotencyKey, confirmSourceRequestNumber, testLabel, cycleCode, deadlineAt,
      programDirectorId = null,
    }) {
      requireWritable();
      const actorId = actorFor(profileId);
      const target = currentTarget();
      assertIsolation(target);
      let ids;
      try {
        ids = deriveRunIds(actorId, idempotencyKey);
      } catch (error) {
        throw refuse(error.message, 400, 'factory_invalid_input');
      }
      const label = typeof testLabel === 'string' ? testLabel.trim() : '';
      if (label.length < 1 || label.length > MAX_LABEL_LENGTH) {
        throw refuse(`Label must be 1-${MAX_LABEL_LENGTH} characters.`, 400, 'factory_invalid_input');
      }
      if (target === 'production' && !EMAIL.test(String(actorEmail ?? '').trim())) {
        throw refuse('A signed-in staff email is required to name the program director.', 403, 'factory_actor_email_required');
      }
      const chosenDirector = programDirectorId === null || programDirectorId === undefined || programDirectorId === ''
        ? null : String(programDirectorId).toLowerCase();
      if (chosenDirector !== null && (target !== 'production' || !GUID.test(chosenDirector))) {
        throw refuse('A Program Director can be chosen only for a production test Request, from the list offered.', 400, 'factory_invalid_input');
      }
      const draftPath = store.draftPathname(target, actorId, draftId); // validates draftId

      return withLedger(target, async ({ ledger, ledgerUrl }) => {
        // Ledger first: the row is the only owner of a run. An existing row is
        // returned with no new freshness requirement.
        const existing = await ledger.getRun(ids.runId);
        if (existing) {
          if (existing.actorId !== actorId) throw refuse('Run not found.', 404, 'factory_run_not_found');
          // The typed confirmation (decision 2) applies to a retry too; the
          // stored row knows its own source number.
          if (existing.sourceRequestNumber !== String(confirmSourceRequestNumber ?? '')) {
            throw refuse(`The typed Request number does not match this run's source (${existing.sourceRequestNumber}).`, 400, 'factory_source_mismatch');
          }
          // A retry after a lost reply names the same left-out fields (from the stored manifest).
          // Only the run's own manifest is read (never the draft), and a failed read only drops the note.
          const stored = await store.read(store.runPathname(target, existing.runId, 'manifest')).catch(() => null);
          // A retry that names a different Program Director gets the stored one
          // (owner, 2026-12-04); say so. A comparison that cannot be made is
          // reported as unverified, never as different.
          let directorNote = {};
          if (target === 'production') {
            try {
              const pinned = String(stored?.value?.values?.programDirectorId ?? '').toLowerCase();
              if (!GUID.test(pinned)) throw new Error('stored director unreadable');
              const asked = chosenDirector ?? await withinMs(
                async () => String((await resolveProgramDirector(await readClient(target), actorEmail)).systemuserid).toLowerCase(),
                DIRECTOR_RETRY_CHECK_MS, 'Program Director retry check',
              );
              if (pinned !== asked) directorNote = { directorDiffers: true };
            } catch {
              directorNote = { directorUnverified: true };
            }
          }
          return { run: publicRun(existing), created: false, ...reservationNotes(stored?.value ?? null), ...directorNote };
        }

        const draft = await store.read(draftPath);
        if (!draft) throw refuse('The saved source is gone; re-export the source Request.', 410, 'factory_draft_missing');
        const bundle = readSourceBundle(draft.value);
        try {
          assertBundleHasApplicantAbstract(bundle);
        } catch (error) {
          throw refuse(error.message, 409, 'factory_bundle_abstract_required');
        }
        try {
          assertBundleFresh(bundle, now());
        } catch (error) {
          throw refuse(`${error.message}`, 409, 'factory_draft_stale');
        }
        const source = bundle.source.request;
        if (source.akoya_requestnum !== String(confirmSourceRequestNumber ?? '')) {
          throw refuse(`The typed Request number does not match the source (${source.akoya_requestnum}).`, 400, 'factory_source_mismatch');
        }

        const client = await writeClient(target);
        const { graph, sharePointTarget } = await graphContext();
        const preflight = await runPreflight(client, graph, sharePointTarget, {
          intake: bundleIntakeFieldNames(bundle),
        });
        if (source.akoya_requesttype !== preflight.grantOption.value) {
          throw refuse('Source Request must be a Grant Request matching the live Grant option.', 409, 'factory_source_not_grant');
        }
        // The clone links to the chosen destination row and takes its meeting
        // date and fiscal year from that row's Board date (owner, 2026-10-30).
        let cycle;
        try {
          cycle = await resolveGrantCycle(client, cycleCode);
        } catch {
          throw refuse('That Grant Cycle could not be read, or it has no Board date. Choose another or try again.', 400, 'factory_invalid_input');
        }

        // Director and cast are production-only: buildCloneManifest throws for either elsewhere.
        let programDirector = null;
        let cast = null;
        let people = null;
        if (target === 'production') {
          if (chosenDirector === null) {
            programDirector = await resolveProgramDirector(client, actorEmail);
          } else {
            // Owner, 2026-12-04: a Program Director on any real Research request,
            // re-checked here for this one person (never taken from the browser),
            // bounded so a slow read refuses before anything is written.
            let listed;
            try {
              listed = await withinMs((signal) => listProgramDirectors(client, {
                grantProgramId: preflight.grantProgram.grantprogramid, systemUserId: chosenDirector, signal,
              }), DIRECTOR_RETRY_CHECK_MS, 'Program Director check');
            } catch {
              throw refuse('The Program Director could not be checked. Nothing was saved; try again.', 503, 'factory_director_unavailable');
            }
            // The list holds enabled staff users only; the create step re-checks before writing.
            programDirector = listed.find((d) => d.systemuserid === chosenDirector) ?? null;
            if (!programDirector) {
              throw refuse('That person is not a Program Director on a Research request. Choose from the list.', 400, 'factory_invalid_input');
            }
          }
          const members = await readCast({
            client, ledger, environment: 'production', parentAccountId: preflight.foundation.accountid, roles: CAST_CLONE_CONTACT_ROLES,
          });
          // Owner, 2026-12-04: the clone's PI row and up to five cast reviewer
          // suggestions, planned here with preallocated GUIDs; a reviewer not
          // set up yet is left out and counted for the form.
          const { reviewers } = await readCastReviewers({ client, ledger, environment: 'production' });
          people = planClonePeople({ reviewers, newId: () => crypto.randomUUID() });
          cast = {
            piContactId: members.pi.memberId,
            liaisonContactId: members.liaison.memberId,
            researchLeaderContactId: members.research_leader.memberId,
          };
        }
        let manifest;
        try {
          manifest = buildCloneManifest(preflight, {
            ...cycle, source, testLabel: label, bundle, recipe: 'basic', programDirector, ...(cast ? { cast } : {}), ...(people ? { people } : {}), ids,
          });
        } catch (error) {
          if (error.code === 'factory_prepared_package_incomplete') throw refuse(error.message, 409, error.code);
          throw error;
        }
        if (targetEnvironmentOf(manifest) !== target) throw refuse('Manifest target does not match this deployment.', 409, 'factory_target_mismatch');
        if (!isBundleManifest(manifest)) throw refuse('Only bundle (v4) manifests are supported.', 409, 'factory_manifest_unsupported');

        const plan = {
          runId: manifest.values.runId,
          recipe: manifest.recipe,
          sourceDataverseHost: bundle.source.dataverseHost,
          sourceRequestId: manifest.source.requestId,
          sourceRequestNumber: manifest.source.requestNumber,
          sourceRevision: manifest.source.revision,
          bundleSha256: manifest.source.bundleSha256,
          bundleExportedAt: manifest.source.exportedAt,
          copyPolicyVersion: manifest.copyPolicy.version,
          copyPolicyDigest: manifest.copyPolicy.digest,
          planDigest: computeRunPlanDigest({ manifest }),
          createBodySha256: manifest.createBodySha256,
          destinationEnvironment: targetEnvironmentOf(manifest),
          destinationDataverseHost: targetHostOf(manifest),
          destinationRequestId: manifest.values.requestId,
          destinationLocationId: manifest.values.locationId,
          expectedAppUserId: manifest.expectedAppUserId,
          expectedOrganizationId: manifest.expectedOrganization.accountid,
          expectedGraphSiteId: manifest.expectedGraphSiteId,
          expectedGraphDriveId: manifest.expectedGraphDriveId,
          fiscalYear: cycle.fiscalYear,
          meetingDate: cycle.meetingDate,
          testLabel: manifest.values.testLabel,
        };

        // Artifacts first, create-only, then the ledger row. Nothing here ever
        // deletes: a failed or ambiguous reserve leaves them for the sweep. The
        // manifest (which embeds the bundle) is sized before the first write so
        // an oversized pair never leaves a lone bundle behind.
        store.assertFits(store.runPathname(target, ids.runId, 'manifest'), manifest);
        assertTime(deadlineAt); // once, before the first run-path write; never between the three writes
        await store.putCreateOnly(store.runPathname(target, ids.runId, 'bundle'), bundle);
        await store.putCreateOnly(store.runPathname(target, ids.runId, 'manifest'), manifest);
        await schemaCheck(ledgerUrl, { mode: 'reserve' });
        const { run, created } = await ledger.reserveRun({ actorId, idempotencyKey, plan });
        return { run: publicRun(run), created, ...reservationNotes(manifest) };
      });
    },

    async advance({ profileId, runId, deadlineAt }) {
      requireWritable();
      const actorId = actorFor(profileId);
      const target = currentTarget();
      return withLedger(target, async ({ ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        if (run.status === 'ready') {
          return {
            outcome: 'ready', step: run.currentStep, currentStep: run.currentStep, stepIndex: run.stepIndex, status: run.status, destinationRequestNumber: run.destinationRequestNumber ?? null,
          };
        }
        if (!RESUMABLE.has(run.status)) {
          return {
            outcome: 'not_advanced', step: run.currentStep, currentStep: run.currentStep, stepIndex: run.stepIndex, status: run.status, destinationRequestNumber: run.destinationRequestNumber ?? null,
          };
        }
        assertIsolation(target);
        const manifestDoc = await store.read(store.runPathname(target, run.runId, 'manifest'));
        const bundleDoc = await store.read(store.runPathname(target, run.runId, 'bundle'), { expectedSha256: run.bundleSha256 });
        if (!manifestDoc || !bundleDoc) {
          throw refuse(
            `The stored artifacts for run ${run.runId} are missing; recovery is required (do not re-export). Use the owner CLI with the downloaded files.`,
            409,
            'factory_recovery_required',
          );
        }
        const manifest = manifestDoc.value;
        if (targetEnvironmentOf(manifest) !== target) throw refuse('Manifest target does not match this deployment.', 409, 'factory_target_mismatch');
        const bundle = readSourceBundle(bundleDoc.value);
        const client = await writeClient(target);
        const { graph, sharePointTarget } = await graphContext();
        assertTime(deadlineAt, MIN_STEP_BUDGET_MS); // never inside a step
        const result = await advanceOne({
          runId: run.runId,
          ledger,
          manifest,
          bundle,
          deps: { client, graph, sharePointTarget },
          options: { leaseSeconds: recipeLeaseSeconds(manifest.recipe ?? 'basic') },
        });
        if (result.errorMessage) {
          // The ledger keeps only a reason code, and this response is the
          // message's only other home; the function log is the form's
          // counterpart of the CLI's private sidecar file.
          console.error('admin test-request run step stopped:', run.runId, result.step, result.outcome, result.errorMessage);
        }
        return {
          step: result.step,
          outcome: result.outcome,
          currentStep: result.run?.currentStep ?? null,
          stepIndex: result.run?.stepIndex ?? null,
          status: result.run?.status ?? null,
          destinationRequestNumber: result.run?.destinationRequestNumber ?? null,
          errorMessage: result.errorMessage ?? null,
        };
      });
    },

    // Read entry point (never behind the write switch): the form needs the switch and the target to say why it is disabled.
    async listRuns({ profileId }) {
      const actorId = actorFor(profileId);
      const target = currentTarget();
      return withLedger(target, async ({ ledger }) => ({
        runs: (await ledger.listRuns({ actorId })).map(publicRun),
        formEnabled: factoryFormEnabled(env),
        target,
      }));
    },

    async inspectRun({ profileId, runId }) {
      const actorId = actorFor(profileId);
      return withLedger(currentTarget(), async ({ ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        const resources = await ledger.listRunResources(run.runId);
        const baseline = resources.find((row) => row.step === 'fence_source' && row.resourceKind === 'foundation_transition');
        return {
          run: publicRun(run), resources,
          foundationCapturedAt: baseline?.plannedIdentity?.capturedAt ?? null,
          diagnosis: diagnoseFactoryRun(run, resources, now()),
        };
      });
    },

    async readArtifacts({ profileId, runId }) {
      const actorId = actorFor(profileId);
      const target = currentTarget();
      return withLedger(target, async ({ ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        const manifestDoc = await store.read(store.runPathname(target, run.runId, 'manifest'));
        const bundleDoc = await store.read(store.runPathname(target, run.runId, 'bundle'), { expectedSha256: run.bundleSha256 });
        if (!manifestDoc || !bundleDoc) {
          if (run.status === 'ready') return { runId: run.runId, cleanedUp: true, manifest: null, bundle: null };
          throw refuse(`The stored artifacts for run ${run.runId} are missing.`, 404, 'factory_artifacts_missing');
        }
        return {
          runId: run.runId, cleanedUp: false, manifest: manifestDoc.value, bundle: bundleDoc.value,
        };
      });
    },

    async recheck({ profileId, runId }) {
      const actorId = actorFor(profileId);
      const target = currentTarget();
      return withLedger(target, async ({ ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        if (run.destinationEnvironment !== 'production') throw refuse('Only a production run can be rechecked.', 409, 'factory_run_not_production');
        const resources = await ledger.listRunResources(run.runId);
        const client = await readClient(target);
        const { failures, outcome } = await recheckFoundationTransition({
          client, organizationId: run.expectedOrganizationId, resources,
        });
        return {
          runId: run.runId, status: run.status, ok: failures.length === 0, outcome, failures,
        };
      });
    },

    async statusOptions({ profileId, runId }) {
      const actorId = actorFor(profileId);
      const target = currentTarget();
      return withLedger(target, async ({ db, ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        assertProductionRun(run, 'set a status');
        const client = await readClient(target);
        const phase1 = await readLiveOptions(client, fieldFor('phase1'));
        const phase2 = await readLiveOptions(client, fieldFor('phase2'));
        // Only a ready run has a Request whose status can be read or changed.
        const current = run.status === 'ready' ? await readCurrentStatus(client, run.destinationRequestId) : null;
        const changes = await ledger.listStatusChanges(run.runId);
        // A readiness read failure must not hide status history or Check again (Codex): readiness alone goes unavailable.
        let readiness = null;
        if (run.status === 'ready') {
          try {
            readiness = await (deps.readReadinessState ?? readReadinessState)(target, run, client, db, changes);
          } catch (error) {
            console.warn('admin test-request readiness read failed:', run.runId, error?.code ?? error?.message);
            readiness = { unavailable: true };
          }
        }
        // Each option carries the planner's own verdict for the Request's current pair (`blocked`: the refusal
        // code, or null), so the form disables what the server would refuse instead of re-deriving the rules.
        const verdict = (key, list) => list.map((option) => ({ ...option, ...(current ? statusVerdict(fieldFor(key), current, option.value, changes) : { blocked: null, effects: null }) }));
        return {
          runId: run.runId, runStatus: run.status, options: { phase1: verdict('phase1', phase1), phase2: verdict('phase2', phase2) }, current, changes, readiness,
        };
      });
    },

    // One fenced If-Match PATCH per change, ever (status-change-runner.js). `rerun` is never passed:
    // repeating a payment- or tracking-producing change needs the owner CLI.
    async changeStatus({ profileId, runId, field, optionLabel, changeId = null, deadlineAt }) {
      requireWritable();
      const actorId = actorFor(profileId);
      const target = currentTarget();
      assertIsolation(target);
      if (field !== 'phase1' && field !== 'phase2') throw refuse('field must be phase1 or phase2.', 400, 'factory_invalid_input');
      if (typeof optionLabel !== 'string' || !optionLabel.trim()) throw refuse('optionLabel is required.', 400, 'factory_invalid_input');
      // `changeId` (the form's "Check again") makes the call resume-only: the runner never plans a new change for it.
      if (changeId !== null && !(typeof changeId === 'string' && GUID.test(changeId))) throw refuse('changeId must be a GUID.', 400, 'factory_invalid_input');
      return withLedger(target, async ({ ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        assertProductionRun(run, 'set a status');
        if (run.status !== 'ready') throw refuse(`Run is ${run.status}; only a ready run's Request can change status.`, 409, 'factory_run_not_ready');
        assertTime(deadlineAt, MIN_STATUS_BUDGET_MS);
        const client = await readClient(target);
        const completion = { now, ...(deadlineAt == null ? {} : { deadlineAt: deadlineAt - STATUS_WAIT_MARGIN_MS }), ...(deps.statusCompletion ?? {}) };
        try {
          const result = await runStatus({
            client, ledger, runId: run.runId, field: fieldFor(field), optionLabel, completion, ...(changeId ? { resumeChangeId: changeId.toLowerCase() } : {}),
          });
          return { outcome: 'complete', ...result };
        } catch (error) {
          const mapped = statusOutcome(error, run.runId);
          if (mapped?.handled) return mapped.value;
          throw mapped;
        }
      });
    },

    // Writes the ledger journal only (late effects); never Dataverse.
    async statusRecheck({ profileId, runId }) {
      requireWritable();
      const actorId = actorFor(profileId);
      const target = currentTarget();
      return withLedger(target, async ({ ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        assertProductionRun(run, 'recheck a status');
        const client = await readClient(target);
        try {
          return await recheckStatus({ client, ledger, runId: run.runId });
        } catch (error) {
          if (error?.code === 'status_change_refused') throw refuse(error.message, 409, error.code);
          throw error;
        }
      });
    },

    // One journaled, If-Match PATCH of wmkf_readyforreview = true, ever (readiness-finalizer.js), after the same
    // package, Foundation and status checks as the owner CLI. Readiness is never set back to false.
    async markReady({ profileId, runId, deadlineAt }) {
      requireWritable();
      const actorId = actorFor(profileId);
      const target = currentTarget();
      assertIsolation(target);
      return withLedger(target, async ({ db, ledger }) => {
        const run = await loadOwnedRun(ledger, actorId, runId);
        assertProductionRun(run, 'be marked ready for review');
        if (run.status !== 'ready') throw refuse(`Run is ${run.status}; only a ready run's Request can be marked ready.`, 409, 'factory_run_not_ready');
        assertTime(deadlineAt, MIN_READINESS_BUDGET_MS);
        const manifestDoc = await store.read(store.runPathname(target, run.runId, 'manifest'));
        if (!manifestDoc) {
          throw refuse('The stored files for this run are gone, so the form cannot check it. The owner can mark it ready from the CLI with the downloaded manifest.', 409, 'factory_recovery_required');
        }
        const client = await readClient(target);
        const { graph } = await graphContext();
        const completion = { now, ...(deadlineAt == null ? {} : { deadlineAt: deadlineAt - STATUS_WAIT_MARGIN_MS }), ...(deps.readinessCompletion ?? {}) };
        try {
          const result = await finalizeReady({
            client, ledger, journal: createReadinessJournal(db), graph, manifest: manifestDoc.value, runId: run.runId, confirm: true, completion,
            beforeDispatch: () => assertTime(deadlineAt, MIN_READINESS_DISPATCH_MS),
          });
          return { outcome: 'complete', ready: true, written: Boolean(result?.written) };
        } catch (error) {
          const mapped = readinessOutcome(error);
          if (mapped.handled) return mapped.value;
          throw mapped.value;
        }
      });
    },
  };
}
