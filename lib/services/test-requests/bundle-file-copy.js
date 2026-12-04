/**
 * Source-bundle file copy for the sandbox Basic clone rehearsal (design build
 * order item 4, second half; sole pre-ledger exception in
 * docs/plans/TEST_REQUEST_FACTORY_DESIGN_2026-09-19.md).
 *
 * Planning is pure and reuses the Basic recipe file-plan compiler. The copy
 * orchestrator owns no Graph client: every read and write is injected so the
 * ordering rules are testable offline. Per file, in order:
 *
 *   1. journal the resolved destination (a journal failure blocks the write);
 *   2. clear Graph resolution caches and re-resolve the registered site and
 *      both drives (the bundle's stored drive ID is snapshot identity only);
 *   3. re-read the source item by stable ID and refuse on any name, size,
 *      MIME type, eTag or version drift; download it and refuse on a SHA-256
 *      mismatch;
 *   4. ensure the destination subfolder and confirm the destination path is
 *      absent;
 *   5. journal the upload attempt, then issue exactly one create-only PUT
 *      (`conflictBehavior: 'fail'`);
 *   6. classify a thrown upload: 409 refuses; another definitive 4xx verifies
 *      absence; an ambiguous outcome is recovered only by reading the exact
 *      destination path and matching size and SHA-256. Never a second PUT.
 *   7. read the created item back by stable ID, download it and compare bytes.
 *
 * The loop stops at the first failed file; later files stay `planned`.
 */

import crypto from 'node:crypto';
import { compileBasicCloneFilePlan, SINGLE_SUBMISSION_DOCUMENT_LAYOUT } from './file-plan.js';
import { buildNarrativeBibliographyPdf } from './narrative-bibliography.js';
import { expectedNarrativeBibliographyFilename, expectedReviewerProposalFilename } from '../../utils/proposal-document-names.js';
import { attestDocxPackageAgainstSource } from './docx-package-attestation.js';

// Per-MIME integrity mode (slice 6c-ii Stage C, plan "Verify"): SharePoint
// rewrites an uploaded OOXML file on the way in -- DOCX through property
// promotion, XLSX at least through `docProps/custom.xml` gaining the
// library's columns (probed on a production copy, 2026-10-02: 29 parts each,
// only that part differed) -- so an exact byte/hash comparison at the
// destination can never pass for either. Those two need the package-part
// comparator instead ('package'). PDF and legacy DOC are unaffected and stay
// on the original exact-hash path. Derived from `mimeType` alone (never a
// caller-supplied flag) so every check point (copy readback, ambiguous
// recovery, final verification, inspection) computes the same mode from the
// same persisted field. The mode string itself is never persisted. The
// comparator's added-customXml tolerance is Word-shaped, so an XLSX whose
// `xl/_rels/workbook.xml.rels` gets rewritten fails closed (v1 behaviour).
// The SOURCE download stays exact-hash for every type (see copyOne).
const REVIEWER_DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function integrityModeForMime(mimeType) {
  return mimeType === REVIEWER_DOCX_MIME || mimeType === XLSX_MIME ? 'package' : 'exact-hash';
}

/** True when a copy of this MIME type is verified by package comparison, which needs the source re-downloaded. */
export function usesPackageIntegrity(mimeType) {
  return integrityModeForMime(mimeType) === 'package';
}

export const COPY_DESTINATION_LIBRARY = 'akoya_request';
export const REGISTERED_SHAREPOINT_SITE_KEY = 'akoyago-shared';

/**
 * Write policy for the sandbox-only Basic clone rehearsal. This is a named
 * executor policy, distinct from the admin preview's read-only hashing
 * ceilings: it governs real SharePoint writes made by the rehearsal CLI in
 * the registered sandbox. The production executor's limits remain an owner
 * decision (design doc, open prerequisites); changing these values is a
 * reviewed commit, and the manifest binds the digest so a stale manifest
 * cannot execute under a different policy.
 */
const LEGACY_COPY_POLICY_2026_09_23 = Object.freeze({
  version: 'sandbox-rehearsal-2026-09-23',
  // Reviews recipe (slice 6c-i): NEITHER the MIME allowlist NOR maxFiles is
  // widened here (Codex adversarial round 1: the DOCX/msword MIME widening
  // this policy briefly carried had no accompanying kind<->extension<->MIME
  // binding or magic-byte check, so a proposalNarrative document under a
  // .pdf destination with a DOCX-shaped MIME would have been accepted by
  // planBundleFileCopies -- reverted). 6c-ii, which builds copy_review_file,
  // introduces a SEPARATE review-file policy: a per-review cap
  // (maxFilesPerReview: 5, review-upload.js's own limit), the
  // DOCX/msword/PDF MIME types bound to their file kind and extension,
  // magic-byte validation before planning AND before upload, a
  // reviewer-count ceiling, and a reconciled maxTotalBytes -- all bound into
  // its own digest, never silently merged into this one.
  maxFiles: 7,
  maxFileBytes: 25 * 1024 * 1024,
  maxTotalBytes: 50 * 1024 * 1024,
  allowedMimeTypes: Object.freeze([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ]),
});

/**
 * The current copy policy (owner, 2026-12-03): a clone looks as if it went
 * through J27 intake. Under the J27 layout it also copies the source's staff
 * version (to the request-folder root as `TEST_Staff-Version_<n>.pdf`) and its
 * `Submission-Documents` files (Biosketches, Other-Support,
 * Collaboration-Letters, Graphical-Abstract), stops writing the pre-J27
 * `Phase I` files (Biosketches moves to `Submission-Documents`), and builds
 * `Reviewer Materials/Proposal_<n>.pdf` from the narrative and bibliography
 * when the source has none. `intakeLayout` turns those rules on and is part of
 * the digest. A manifest bound to the earlier policy keeps planning exactly as
 * it did (COPY_POLICIES), so runs reserved before this change still verify.
 * Graphical abstracts are images: PNG and JPEG are allowed only for that kind
 * (file-plan.js KIND_MIME_TYPES).
 */
export const SANDBOX_REHEARSAL_COPY_POLICY = Object.freeze({
  version: 'factory-j27-intake-2026-12-03',
  intakeLayout: true,
  maxFiles: 10,
  maxFileBytes: 25 * 1024 * 1024,
  maxTotalBytes: 100 * 1024 * 1024,
  allowedMimeTypes: Object.freeze([
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/png',
    'image/jpeg',
  ]),
});

const COPY_POLICIES = Object.freeze([LEGACY_COPY_POLICY_2026_09_23, SANDBOX_REHEARSAL_COPY_POLICY]);

/** The earlier policy, for runs reserved before 2026-12-03 (and tests that pin its planning). */
export const COPY_POLICY_2026_09_23 = LEGACY_COPY_POLICY_2026_09_23;

export function copyPolicyDigest(policy = SANDBOX_REHEARSAL_COPY_POLICY) {
  return crypto.createHash('sha256').update(JSON.stringify(policy)).digest('hex');
}

/**
 * The copy policy a manifest is bound to: the current one, or an earlier one a
 * run may still have been reserved under. Matched on version and digest, so an
 * edited policy never passes. Throws for anything else.
 */
export function copyPolicyForManifest(manifest) {
  const policy = COPY_POLICIES.find((candidate) => (
    manifest?.copyPolicy?.version === candidate.version
    && manifest?.copyPolicy?.digest === copyPolicyDigest(candidate)
  ));
  if (!policy) throw new Error('Manifest copy policy does not match a known copy policy; re-prepare.');
  return policy;
}

/** The bundle export must be recent: an old snapshot clones obsolete fields. */
export const BUNDLE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export function assertBundleFresh(bundle, now = Date.now()) {
  const exportedAt = Date.parse(bundle?.exportedAt);
  if (!Number.isFinite(exportedAt)) throw new Error('Source bundle export time is invalid.');
  if (exportedAt > now + CLOCK_SKEW_MS) throw new Error('Source bundle export time is in the future.');
  if (now - exportedAt > BUNDLE_MAX_AGE_MS) {
    throw new Error(`Source bundle is older than ${BUNDLE_MAX_AGE_MS / 3600000} hours; re-export before cloning.`);
  }
  return exportedAt + BUNDLE_MAX_AGE_MS;
}

const PLAN_DOCUMENT_KEYS = [
  'id', 'kind', 'library', 'folder', 'name', 'size', 'mimeType', 'eTag', 'versionId', 'contentHash',
];

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function now() {
  return new Date().toISOString();
}

function planDocument(document) {
  return Object.fromEntries(PLAN_DOCUMENT_KEYS.map((key) => [key, document[key] ?? null]));
}

/**
 * Compile the Basic recipe file plan for every document in a validated bundle.
 * Numbered destinations stay templates until `destinationRequestNumber` is
 * known (the server assigns it after the Request POST). `policy` is the copy
 * policy the manifest is bound to (copyPolicyForManifest); a new manifest uses
 * the current one. Under the current policy and the J27 layout, a document
 * the layout has no place for (the pre-J27 `Phase I` description and budget
 * files) is omitted on purpose and listed by the planner, never copied; every
 * other bundle document must plan.
 */
export function planBundleFileCopies(bundle, {
  destinationRequestNumber = null, destinationLayout = null, policy = SANDBOX_REHEARSAL_COPY_POLICY,
} = {}) {
  // P3 (Opus round 1, 6c-ii Stage A): this reads ONLY `bundle.documents` --
  // bundle.documents never carries a reviewerUpload document (source-bundle.js
  // rejects one there), so this Basic-recipe copy step never sees reviewer
  // files. Stage C's copy_review_file step must plan reviewer files from
  // `bundle.reviewers[].files` instead; it is not this function's job.
  const documents = Array.isArray(bundle?.documents) ? bundle.documents : null;
  if (!documents) throw new Error('Source bundle documents are missing.');
  if (!COPY_POLICIES.includes(policy)) throw new Error('Unknown copy policy.');
  const intakeLayout = policy.intakeLayout === true;
  const byId = new Map(documents.map((document) => [document.id, document]));
  const { maxFiles, maxFileBytes, maxTotalBytes, allowedMimeTypes } = policy;
  const plan = compileBasicCloneFilePlan({
    ...(destinationLayout != null ? { destinationLayout } : {}),
    ...(intakeLayout ? { intakeLayout: true } : {}),
    destinationRequestNumber,
    filePolicy: { maxFiles, maxFileBytes, maxTotalBytes, allowedMimeTypes: [...allowedMimeTypes] },
    sourceDocuments: documents.map(planDocument),
    sourceRequestNumber: bundle.source?.request?.akoya_requestnum ?? null,
  }, { selectedDocumentIds: documents.map((document) => document.id) });
  if (!plan.planReady || plan.blockers.length) {
    throw new Error(`Bundle file plan is blocked: ${JSON.stringify(plan.blockers)}`);
  }
  const omitted = Array.isArray(plan.omittedFiles) ? plan.omittedFiles : [];
  if (plan.plannedFiles.length + omitted.length !== documents.length) {
    throw new Error('Bundle file plan did not cover every bundle document.');
  }
  const files = plan.plannedFiles.map((file) => {
    const document = byId.get(file.source.id);
    return {
      kind: file.kind,
      source: { ...document },
      destination: {
        library: COPY_DESTINATION_LIBRARY,
        folder: file.destination.folder,
        filename: file.destination.filename ?? null,
        filenameTemplate: file.destination.filenameTemplate ?? null,
      },
    };
  });
  const builtReviewer = intakeLayout
    ? planBuiltReviewerProposal(files, { destinationRequestNumber, destinationLayout })
    : null;
  const combined = planNarrativeBibliography(files, { destinationRequestNumber, destinationLayout });
  return [...files, ...(builtReviewer ? [builtReviewer] : []), ...(combined ? [combined] : [])];
}

export const NARRATIVE_BIBLIOGRAPHY_KIND = 'narrativeBibliography';
const NARRATIVE_BIBLIOGRAPHY_FOLDER = 'AI Materials';
export const BUILT_REVIEWER_PROPOSAL_KIND = 'builtReviewerProposal';

/** A planned file built from the bundle's one narrative and one bibliography (J27 layout only). */
function planCombinedFile(files, { destinationRequestNumber, destinationLayout }, { kind, folder, filename, filenameTemplate }) {
  if (destinationLayout !== SINGLE_SUBMISSION_DOCUMENT_LAYOUT) return null;
  const narratives = files.filter((file) => file.kind === 'proposalNarrative');
  const bibliographies = files.filter((file) => file.kind === 'proposalBibliography');
  if (narratives.length !== 1 || bibliographies.length !== 1) return null;
  const [narrative] = narratives;
  const [bibliography] = bibliographies;
  const number = String(destinationRequestNumber ?? '').trim();
  return {
    kind,
    derivedFrom: { narrative: { ...narrative.source }, bibliography: { ...bibliography.source } },
    source: {
      id: null,
      kind,
      library: narrative.source.library,
      folder: null,
      name: null,
      driveId: narrative.source.driveId ?? null,
      graphItemId: null,
      sharePointSite: narrative.source.sharePointSite,
      size: null,
      mimeType: 'application/pdf',
      eTag: null,
      versionId: null,
      contentHash: null,
    },
    destination: {
      library: COPY_DESTINATION_LIBRARY,
      folder,
      filename: number ? filename(number) : null,
      filenameTemplate,
    },
  };
}

/**
 * J27 layout only (alignment log D60; owner, 2026-11-15): one extra planned
 * file, `AI Materials/Narrative-Bibliography_<n>.pdf`, built from the bundle's
 * narrative and bibliography. It is the last index of `copy_file`, so the step
 * order and every existing manifest's file count stay as they were. Planned
 * only when the bundle holds exactly one narrative and one bibliography (they
 * may sit in different libraries, e.g. a Phase II original in the archive);
 * otherwise nothing extra is planned. Its size and hash are
 * unknown until the copy step builds it from the verified source bytes.
 */
function planNarrativeBibliography(files, options) {
  return planCombinedFile(files, options, {
    kind: NARRATIVE_BIBLIOGRAPHY_KIND,
    folder: NARRATIVE_BIBLIOGRAPHY_FOLDER,
    filename: expectedNarrativeBibliographyFilename,
    filenameTemplate: 'Narrative-Bibliography_{new-request-number}.pdf',
  });
}

/**
 * Current policy, J27 layout, and a source with no reviewer copy (owner,
 * 2026-12-03): the external reviewer portal and invitations serve only
 * `Reviewer Materials/Proposal_<n>.pdf`, which real J27 requests get only
 * once Connor's flow builds it at Recommended. The clone gets one built the
 * same way as Narrative-Bibliography (narrative pages, then bibliography
 * pages), planned just before that file.
 */
function planBuiltReviewerProposal(files, options) {
  if (files.some((file) => file.kind === 'reviewerProposal')) return null;
  return planCombinedFile(files, options, {
    kind: BUILT_REVIEWER_PROPOSAL_KIND,
    folder: 'Reviewer Materials',
    filename: expectedReviewerProposalFilename,
    filenameTemplate: 'Proposal_{new-request-number}.pdf',
  });
}

/** How many files a bundle manifest plans: the bundle documents, plus the combined file for the J27 layout. */
export function plannedBundleFileCount(bundle, destinationLayout = null, policy = SANDBOX_REHEARSAL_COPY_POLICY) {
  return planBundleFileCopies(bundle, { destinationLayout, policy }).length;
}

/**
 * Whether a bundle manifest's file plan matches what its reservation promised.
 * `buildsCombined` comes from the manifest's own `values.narrativeBibliography`,
 * which the plan digest binds: when set, the plan must be the current plan and
 * end with the combined file; when absent (every manifest prepared before
 * 2026-11-15, or a source lacking an input), the plan is exactly the bundle
 * documents. The manifest's invariant must equal its own plan.
 *
 * Under the current copy policy (`policy.intakeLayout`), documents may be
 * omitted and a reviewer copy may be built, so the manifest's plan must equal
 * the recomputed plan kind for kind, and each built file must be promised by
 * its own manifest value (`buildsCombined`, `buildsReviewerProposal`), both
 * bound by the plan digest.
 */
export function bundleManifestFileCountOk(manifest, bundle, destinationLayout = null, buildsCombined = false, {
  policy = LEGACY_COPY_POLICY_2026_09_23, buildsReviewerProposal = false,
} = {}) {
  const planned = Array.isArray(manifest?.plannedFiles) ? manifest.plannedFiles.length : -1;
  const documents = Array.isArray(bundle?.documents) ? bundle.documents.length : -2;
  if (manifest?.invariants?.expectedSharePointFiles !== planned) return false;
  if (policy.intakeLayout === true) {
    const full = planBundleFileCopies(bundle, { destinationLayout, policy });
    const kinds = (files) => files.map((file) => file.kind).join('\u0000');
    return planned === full.length
      && kinds(manifest.plannedFiles) === kinds(full)
      && full.some((file) => file.kind === NARRATIVE_BIBLIOGRAPHY_KIND) === buildsCombined
      && full.some((file) => file.kind === BUILT_REVIEWER_PROPOSAL_KIND) === buildsReviewerProposal;
  }
  if (buildsReviewerProposal) return false;
  if (!buildsCombined) return planned === documents;
  const full = planBundleFileCopies(bundle, { destinationLayout, policy });
  return planned === full.length && full.at(-1)?.kind === NARRATIVE_BIBLIOGRAPHY_KIND
    && manifest.plannedFiles.at(-1)?.kind === NARRATIVE_BIBLIOGRAPHY_KIND;
}

/**
 * The files a run copies: exactly the manifest's promised count, taken from
 * the start of the current plan (the combined file is planned last, so a
 * manifest that promised only the bundle documents copies only those).
 * Refuses a count the plan cannot satisfy.
 */
export function filesPromisedByManifest(fullPlan, promised) {
  if (!Number.isInteger(promised) || promised < 0 || promised > fullPlan.length) {
    const error = new Error(`The file plan (${fullPlan.length} files) does not match the manifest (${promised}); nothing was copied.`);
    error.code = 'manifest_digest_mismatch';
    throw error;
  }
  return fullPlan.slice(0, promised);
}

/**
 * Build the combined file's bytes: each input is checked against its export
 * (metadata drift, exact SHA-256), exactly like a copied source, then merged.
 * Sets the planned source's size and hash to the built bytes, so journaling,
 * ambiguous recovery, readback and final verification compare against them.
 */
async function buildDerivedBuffer(dependencies, ids, file, entry) {
  const inputs = [file.derivedFrom?.narrative, file.derivedFrom?.bibliography];
  if (inputs.some((input) => !input?.graphItemId)) throw new Error('Combined file inputs are missing.');
  const buffers = [];
  for (const input of inputs) {
    // Each input is read from its own library's drive (they may differ).
    const driveId = input.library === file.source.library
      ? ids.sourceDriveId
      : await dependencies.getDriveId(input.library, { siteId: ids.siteId });
    if (!driveId) throw new Error('Graph drive did not resolve.');
    assertSourceMetadataUnchanged(input, await dependencies.getFileMetadataById(driveId, input.graphItemId));
    buffers.push(await downloadAndHash(dependencies, driveId, input.graphItemId, input));
  }
  const { buffer } = await buildNarrativeBibliographyPdf(buffers[0], buffers[1]);
  if (buffer.length > SANDBOX_REHEARSAL_COPY_POLICY.maxFileBytes) {
    const error = new Error(`The combined ${file.destination?.filename || 'narrative and bibliography'} file is ${buffer.length} bytes, over the ${SANDBOX_REHEARSAL_COPY_POLICY.maxFileBytes}-byte file limit.`);
    error.code = 'file_rejected';
    throw error;
  }
  const built = { size: buffer.length, contentHash: sha256(buffer) };
  Object.assign(file.source, built);
  Object.assign(entry.source, built);
  return buffer;
}

function requireResolvedDestination(file, requestFolder) {
  // An empty folder is the request-folder root, used only by the staff version
  // (file-plan.js ROOT_FOLDER); every other planned file names a subfolder.
  const atRoot = file.destination?.folder === '' && file.kind === 'staffVersion';
  if (!file.destination?.filename || (!file.destination?.folder && !atRoot)) {
    throw new Error(`Destination for ${file.source?.name} is unresolved; plan with the destination request number.`);
  }
  if (typeof requestFolder !== 'string' || !/^\d{1,10}_[0-9A-F]{32}$/.test(requestFolder)) {
    throw new Error('Destination request folder is invalid.');
  }
  return {
    library: COPY_DESTINATION_LIBRARY,
    folder: atRoot ? requestFolder : `${requestFolder}/${file.destination.folder}`,
    filename: file.destination.filename,
  };
}

function sameSite(target, site) {
  return Boolean(target?.registered)
    && target.key === REGISTERED_SHAREPOINT_SITE_KEY
    && site?.key === target.key
    && site?.hostname === target.hostname
    && site?.pathname === target.pathname;
}

/** Classify a thrown upload: the PUT may or may not have been applied. */
export function classifyUploadError(error) {
  const status = Number.isInteger(error?.status) ? error.status : null;
  if (status === 409) return 'conflict';
  if (status !== null && status >= 400 && status < 500 && status !== 408 && status !== 429) return 'rejected';
  return 'ambiguous';
}

function assertSourceMetadataUnchanged(source, metadata) {
  if (!metadata) throw new Error(`Source document ${source.name} no longer exists.`);
  const drift = [];
  if (metadata.id !== source.graphItemId) drift.push('id');
  if (metadata.name !== source.name) drift.push('name');
  if (metadata.size !== source.size) drift.push('size');
  if (metadata.mimeType !== source.mimeType) drift.push('mimeType');
  if (metadata.eTag !== source.eTag) drift.push('eTag');
  if (source.versionId != null && metadata.versionId !== source.versionId) drift.push('versionId');
  if (drift.length) throw new Error(`Source document ${source.name} changed since export (${drift.join(', ')}).`);
}

async function downloadAndHash(dependencies, driveId, itemId, expected, { verify = true } = {}) {
  const downloaded = await dependencies.downloadFile(driveId, itemId);
  const buffer = downloaded?.buffer;
  if (!Buffer.isBuffer(buffer)) throw new Error('Downloaded content is not a buffer.');
  if (!verify) return buffer;
  if (buffer.length !== expected.size) {
    throw new Error(`${expected.name} downloaded ${buffer.length} bytes; expected ${expected.size}.`);
  }
  const hash = sha256(buffer);
  if (hash !== expected.contentHash) throw new Error(`${expected.name} SHA-256 does not match the bundle.`);
  return buffer;
}

async function resolveDrives(dependencies, file, expected) {
  dependencies.clearGraphCaches();
  const target = dependencies.configuredSharePointTarget();
  if (!sameSite(target, file.source.sharePointSite)) {
    throw new Error('Bundle document site is not the configured registered akoyaGO site.');
  }
  const siteId = await dependencies.getSiteId();
  if (!siteId || siteId !== expected.siteId) throw new Error('Graph site identity changed since preflight.');
  const sourceDriveId = await dependencies.getDriveId(file.source.library, { siteId });
  const destinationDriveId = file.source.library === COPY_DESTINATION_LIBRARY
    ? sourceDriveId
    : await dependencies.getDriveId(COPY_DESTINATION_LIBRARY, { siteId });
  if (!sourceDriveId || !destinationDriveId) throw new Error('Graph drive did not resolve.');
  if (destinationDriveId !== expected.destinationDriveId) {
    throw new Error('Destination drive identity changed since preflight.');
  }
  return { siteId, sourceDriveId, destinationDriveId };
}

async function recoverAmbiguousUpload(dependencies, entry, ids, source, sourceBuffer) {
  const { library, folder, filename } = entry.destination;
  const item = await dependencies.getFileMetadataByPath(library, folder, filename, {
    siteId: ids.siteId, driveId: ids.destinationDriveId,
  });
  entry.recoveryReadAt = now();
  if (!item) return null;
  entry.recoveryItem = { id: item.id, size: item.size, eTag: item.eTag ?? null, versionId: item.versionId ?? null };
  const mode = integrityModeForMime(source.mimeType);
  if (mode === 'exact-hash') {
    if (item.size !== source.size) return null;
    await downloadAndHash(dependencies, ids.destinationDriveId, item.id, source);
    return item;
  }
  // Package mode: size is expected to change (SharePoint property
  // promotion adds parts), so recovery is confirmed by package attestation
  // against the same source bytes the copy step would have used, not by
  // size/hash equality. A failed attestation propagates (never silently
  // treated as "not recovered").
  const buffer = await downloadAndHash(dependencies, ids.destinationDriveId, item.id, source, { verify: false });
  await attestDocxPackageAgainstSource(buffer, sourceBuffer);
  entry.attestedDigest = sha256(buffer);
  return item;
}

async function verifyDestinationIntegrity(dependencies, driveId, itemId, source, sourceBuffer) {
  const mode = integrityModeForMime(source.mimeType);
  if (mode === 'exact-hash') {
    await downloadAndHash(dependencies, driveId, itemId, source);
    return { attestedDigest: null };
  }
  const buffer = await downloadAndHash(dependencies, driveId, itemId, source, { verify: false });
  await attestDocxPackageAgainstSource(buffer, sourceBuffer);
  return { attestedDigest: sha256(buffer) };
}

// Package-mode settle check: SharePoint can revise an uploaded file's content
// after the upload returns without changing its eTag (the first live XLSX had
// eTag revision 1 but cTag revision 3). The copy is only journaled from a
// download that metadata read before and after agree on, so the later verify
// step compares against bytes that had stopped changing. A further attempt
// starts only inside SETTLE_WINDOW_MS of the first, so slow Graph reads
// cannot stack three readbacks past the caller's route deadline and lease;
// the step then fails while there is still time to journal the failure.
const SETTLE_MAX_ATTEMPTS = 3;
const SETTLE_DELAY_MS = 2000;
const SETTLE_WINDOW_MS = 20_000;
const settleIdentity = (metadata) => [metadata.size, metadata.eTag ?? null, metadata.cTag ?? null, metadata.versionId ?? null].join('\u0000');

async function readCreatedMetadata(dependencies, entry, ids, itemId, mode, source) {
  const metadata = await dependencies.getFileMetadataById(ids.destinationDriveId, itemId);
  if (!metadata || metadata.id !== itemId) throw new Error(`Created item ${entry.destination.filename} did not read back.`);
  if (metadata.name !== entry.destination.filename || (mode === 'exact-hash' && metadata.size !== source.size)) {
    throw new Error(`Created item ${entry.destination.filename} name or size mismatch on readback.`);
  }
  return metadata;
}

async function verifyCreatedItem(dependencies, entry, ids, source, itemId, sourceBuffer) {
  const mode = integrityModeForMime(source.mimeType);
  let metadata;
  let attestedDigest = null;
  if (mode === 'exact-hash') {
    metadata = await readCreatedMetadata(dependencies, entry, ids, itemId, mode, source);
    ({ attestedDigest } = await verifyDestinationIntegrity(dependencies, ids.destinationDriveId, itemId, source, sourceBuffer));
  } else {
    const sleep = dependencies.sleep ?? ((ms) => new Promise((resolve) => { setTimeout(resolve, ms); }));
    const clock = dependencies.nowMs ?? Date.now;
    const startedAt = clock();
    for (let attempt = 1; !metadata; attempt += 1) {
      const before = await readCreatedMetadata(dependencies, entry, ids, itemId, mode, source);
      // A failing comparison throws here and is never retried.
      const result = await verifyDestinationIntegrity(dependencies, ids.destinationDriveId, itemId, source, sourceBuffer);
      const after = await readCreatedMetadata(dependencies, entry, ids, itemId, mode, source);
      if (settleIdentity(before) === settleIdentity(after)) {
        metadata = after;
        ({ attestedDigest } = result);
      } else if (attempt >= SETTLE_MAX_ATTEMPTS || clock() - startedAt + SETTLE_DELAY_MS > SETTLE_WINDOW_MS) {
        throw new Error(`Created item ${entry.destination.filename} did not settle after upload; its content was still changing.`);
      } else {
        await sleep(SETTLE_DELAY_MS);
      }
    }
  }
  entry.item = {
    id: metadata.id,
    name: metadata.name,
    size: metadata.size,
    eTag: metadata.eTag ?? null,
    versionId: metadata.versionId ?? null,
  };
  if (attestedDigest) entry.attestedDigest = attestedDigest;
  entry.verifiedAt = now();
  entry.status = 'verified';
}

async function copyOne(dependencies, journal, copies, entry, expected) {
  const file = entry.file;
  const source = file.source;
  const ids = await resolveDrives(dependencies, file, expected);
  Object.assign(entry, { siteId: ids.siteId, sourceDriveId: ids.sourceDriveId, destinationDriveId: ids.destinationDriveId });
  await journal(copies);

  let buffer;
  if (file.derivedFrom) {
    buffer = await buildDerivedBuffer(dependencies, ids, file, entry);
  } else {
    assertSourceMetadataUnchanged(source, await dependencies.getFileMetadataById(ids.sourceDriveId, source.graphItemId));
    // The SOURCE download is always exact-hash verified against the bundle's
    // own contentHash, regardless of the destination's integrity mode: the
    // source is untouched (SharePoint only rewrites the file it receives, not
    // the one being read from), so its bytes must always match what the
    // bundle exported.
    buffer = await downloadAndHash(dependencies, ids.sourceDriveId, source.graphItemId, source);
  }
  entry.sourceVerifiedAt = now();
  await journal(copies);

  // Magic-byte sniff of the verified source bytes, before any destination
  // write (P1-2, Opus round 1): only the review-file copy path supplies
  // `validateBytes` -- Basic `copy_file` never re-labels a file's
  // extension, so it has nothing to sniff against.
  if (entry.kind === 'reviewerUpload' && typeof dependencies.validateBytes !== 'function') {
    // A reviewer upload must never be copied without the sniff (P3-3, Opus
    // round 2): a caller that forgets the hook fails closed, not open.
    const error = new Error(`${entry.destination.filename} was refused: reviewer uploads require byte validation before copy.`);
    error.code = 'file_rejected';
    throw error;
  }
  if (dependencies.validateBytes) {
    const verdict = dependencies.validateBytes(entry.destination.filename, buffer);
    if (!verdict?.ok) {
      const error = new Error(`${entry.destination.filename} was refused: ${verdict?.reason || 'file does not match its declared type'}.`);
      error.code = 'file_rejected';
      throw error;
    }
  }

  entry.folderEnsureAttemptedAt = now();
  await journal(copies);
  const folderItem = await dependencies.ensureFolderPath(entry.destination.library, entry.destination.folder, {
    siteId: ids.siteId, driveId: ids.destinationDriveId,
  });
  entry.folderItemId = folderItem?.id ?? null;
  const preexisting = await dependencies.getFileMetadataByPath(
    entry.destination.library, entry.destination.folder, entry.destination.filename,
    { siteId: ids.siteId, driveId: ids.destinationDriveId },
  );
  entry.destinationAbsentCheckedAt = now();
  if (preexisting) {
    entry.outcome = 'conflict';
    entry.recoveryItem = { id: preexisting.id, size: preexisting.size, eTag: preexisting.eTag ?? null };
    throw new Error(`Destination ${entry.destination.folder}/${entry.destination.filename} already exists; refusing to copy.`);
  }
  await journal(copies);

  entry.uploadAttempted = true;
  entry.uploadAttemptedAt = now();
  await journal(copies); // a journal failure here throws before the PUT
  let uploaded = null;
  // The PUT's stable identity is journaled inside the upload, as soon as the
  // create response is parsed and before the Graph layer's own metadata
  // read-back; a termination in that read-back still leaves the exact ID.
  const onItemCreated = async (item) => {
    entry.item = {
      id: item.id,
      name: item.name ?? entry.destination.filename,
      size: item.size ?? null,
      eTag: item.eTag ?? null,
      versionId: item.versionId ?? null,
    };
    entry.outcome = 'created';
    entry.status = 'created-unverified';
    await journal(copies);
    // Set only after the receipt write returned: it is the proof the ID is durable.
    entry.itemJournaledAt = now();
  };
  try {
    uploaded = await dependencies.uploadFile(
      entry.destination.library, entry.destination.folder, entry.destination.filename,
      buffer, source.mimeType,
      { conflictBehavior: 'fail', siteId: ids.siteId, driveId: ids.destinationDriveId, onItemCreated },
    );
    entry.uploadResponseReceivedAt = now();
  } catch (error) {
    entry.uploadError = error.message;
    entry.uploadErrorStatus = Number.isInteger(error?.status) ? error.status : null;
    if (entry.item?.id && entry.itemJournaledAt) {
      // The create committed and its ID is durable; only the post-create
      // read-back inside the upload failed. Verify by exact ID, never re-PUT.
      entry.uploadReadbackError = error.message;
      uploaded = { id: entry.item.id };
    } else if (entry.item?.id) {
      // The create committed but the receipt write of its ID failed. No
      // network call until the ID is durable: fail now, and the failure
      // journal in copyBundleFiles retries persisting the captured ID.
      entry.outcome = 'created-unjournaled';
      throw new Error(`Receipt write failed after ${entry.destination.filename} was created (item ${entry.item.id}): ${error.message}`);
    } else {
      uploaded = await recoverFailedUpload(dependencies, journal, copies, entry, ids, source, error, buffer);
    }
  }
  if (!uploaded?.id) throw new Error(`Upload of ${entry.destination.filename} returned no item identity.`);
  if (!entry.item?.id) {
    // Ambiguous outcome recovered by exact path: journal the recovered identity.
    entry.item = {
      id: uploaded.id,
      name: uploaded.name ?? entry.destination.filename,
      size: uploaded.size ?? null,
      eTag: uploaded.eTag ?? null,
      versionId: uploaded.versionId ?? null,
    };
    entry.status = 'created-unverified';
    await journal(copies);
  }
  await verifyCreatedItem(dependencies, entry, ids, source, uploaded.id, buffer);
  await journal(copies);
}

/** A thrown upload with no journaled identity: refuse, reject, or recover by exact path. Never re-PUT. */
async function recoverFailedUpload(dependencies, journal, copies, entry, ids, source, error, sourceBuffer) {
  const kind = classifyUploadError(error);
  if (kind === 'conflict') {
    entry.outcome = 'conflict';
    await recoverAmbiguousUpload(dependencies, entry, ids, source, sourceBuffer).catch(() => null);
    throw new Error(`Destination ${entry.destination.filename} exists (409); refusing to overwrite.`);
  }
  if (kind === 'rejected') {
    entry.outcome = 'rejected';
    const item = await dependencies.getFileMetadataByPath(
      entry.destination.library, entry.destination.folder, entry.destination.filename,
      { siteId: ids.siteId, driveId: ids.destinationDriveId },
    );
    entry.recoveryReadAt = now();
    if (item) {
      entry.recoveryItem = { id: item.id, size: item.size, eTag: item.eTag ?? null };
      throw new Error(`Upload of ${entry.destination.filename} was rejected but an item now exists at the path; inspect by exact item.`);
    }
    throw new Error(`Upload of ${entry.destination.filename} was rejected (${entry.uploadErrorStatus}).`);
  }
  entry.outcome = 'ambiguous';
  await journal(copies);
  const recovered = await recoverAmbiguousUpload(dependencies, entry, ids, source, sourceBuffer);
  if (!recovered) {
    entry.outcome = 'ambiguous-unrecovered';
    throw new Error(`Upload of ${entry.destination.filename} had an ambiguous outcome and no matching item was found; do not retry.`);
  }
  entry.outcome = 'recovered';
  entry.recoveredByExactItem = true;
  return { id: recovered.id, name: recovered.name, size: recovered.size, eTag: recovered.eTag, versionId: recovered.versionId };
}

/**
 * Final, manifest-authoritative re-verification of every journaled copy by
 * stable ID: metadata before and after a fresh download must match the
 * identity recorded at verification (version, name, size; the eTag too for a
 * package-verified copy) and the bytes must hash to the bundle's SHA-256.
 * Read-only; returns failures.
 */
export async function reverifyCopiedItems(copies, dependencies) {
  const failures = [];
  if (!Array.isArray(copies)) return ['file copy journal missing'];
  for (const entry of copies) {
    const label = entry.destination?.filename ?? `copy ${entry.index}`;
    if (entry.status !== 'verified' || !entry.item?.id || !entry.destinationDriveId) {
      failures.push(`${label} was not verified during copy`);
      continue;
    }
    try {
      const before = await dependencies.getFileMetadataById(entry.destinationDriveId, entry.item.id);
      if (!before) { failures.push(`${label} no longer exists`); continue; }
      const mode = integrityModeForMime(entry.source?.mimeType);
      if (mode === 'exact-hash') {
        // The bytes are re-hashed below, so the eTag is not part of the identity:
        // SharePoint bumps it after upload while processing an image (seen on a
        // PNG, 2026-12-04: eTag and cTag ,1 -> ,2 with the same size, version
        // and modified time). Name, size and version must still match.
        const identity = (metadata) => [metadata.name, metadata.size, metadata.versionId ?? null].join('\u0000');
        const expected = [entry.destination.filename, entry.source.size, entry.item.versionId ?? null].join('\u0000');
        if (identity(before) !== expected) { failures.push(`${label} metadata changed after verification`); continue; }
        const downloaded = await dependencies.downloadFile(entry.destinationDriveId, entry.item.id);
        if (!Buffer.isBuffer(downloaded?.buffer) || sha256(downloaded.buffer) !== entry.source.contentHash) {
          failures.push(`${label} bytes no longer match the bundle SHA-256`);
          continue;
        }
        const after = await dependencies.getFileMetadataById(entry.destinationDriveId, entry.item.id);
        // The eTag may differ from the receipt, but not across this read: a
        // move during the download means the bytes read may not be the file's.
        if (!after || identity(after) !== expected || (after.eTag ?? null) !== (before.eTag ?? null)) {
          failures.push(`${label} changed during final verification`);
        }
        continue;
      }
      // Package mode: size legitimately changed at copy time (SharePoint
      // property promotion); name/eTag/versionId must still be stable, and
      // the package must still re-attest against a FRESH source download
      // (the source file itself is never deleted or moved by a copy).
      if (before.name !== entry.destination.filename
          || (before.eTag ?? null) !== (entry.item.eTag ?? null)
          || (before.versionId ?? null) !== (entry.item.versionId ?? null)) {
        failures.push(`${label} metadata changed after verification`);
        continue;
      }
      if (!entry.sourceDriveId || !entry.source?.graphItemId) {
        failures.push(`${label} has no journaled source identity to re-attest against`);
        continue;
      }
      const sourceDownload = await dependencies.downloadFile(entry.sourceDriveId, entry.source.graphItemId);
      if (!Buffer.isBuffer(sourceDownload?.buffer) || sha256(sourceDownload.buffer) !== entry.source.contentHash) {
        failures.push(`${label} source bytes no longer match the bundle SHA-256`);
        continue;
      }
      const downloaded = await dependencies.downloadFile(entry.destinationDriveId, entry.item.id);
      if (!Buffer.isBuffer(downloaded?.buffer)) { failures.push(`${label} did not download`); continue; }
      // A missing attestedDigest must refuse, not silently pass (P3-e, Opus
      // round 1): the copy step always sets it for a successful DOCX copy,
      // so its absence means the copy step's own receipt is incomplete.
      if (!entry.attestedDigest) {
        failures.push(`${label} has no journaled attestedDigest to re-verify against`);
        continue;
      }
      if (sha256(downloaded.buffer) !== entry.attestedDigest) {
        failures.push(`${label} bytes changed since the copy step's attestation`);
        continue;
      }
      try {
        await attestDocxPackageAgainstSource(downloaded.buffer, sourceDownload.buffer);
      } catch (error) {
        failures.push(`${label} package attestation failed: ${(error.failures || [error.message]).join('; ')}`);
        continue;
      }
      const after = await dependencies.getFileMetadataById(entry.destinationDriveId, entry.item.id);
      if (!after || (after.eTag ?? null) !== (before.eTag ?? null) || (after.versionId ?? null) !== (before.versionId ?? null)) {
        failures.push(`${label} changed during final verification`);
      }
    } catch (error) {
      failures.push(`${label} final verification failed: ${error.message}`);
    }
  }
  return failures;
}

/**
 * Read-only reconciliation of a receipt's file-copy journal by stable item
 * ID: for every entry that recorded an identity (created, recovered, or a
 * conflicting/partial item), read the item back, compare size, and download
 * and hash it against the bundle's SHA-256. Performs no write.
 */
export async function reconcileJournaledCopies(copies, dependencies) {
  if (!Array.isArray(copies)) return [];
  const report = [];
  for (const entry of copies) {
    const itemId = entry.item?.id ?? entry.recoveryItem?.id ?? null;
    const row = {
      index: entry.index,
      filename: entry.destination?.filename ?? null,
      folder: entry.destination?.folder ?? null,
      status: entry.status,
      outcome: entry.outcome ?? null,
      itemId,
      exists: null,
      sizeMatches: null,
      hashMatches: null,
      error: null,
    };
    if (itemId && entry.destinationDriveId) {
      try {
        const metadata = await dependencies.getFileMetadataById(entry.destinationDriveId, itemId);
        row.exists = Boolean(metadata);
        if (metadata) {
          const mode = integrityModeForMime(entry.source?.mimeType);
          if (mode === 'exact-hash') {
            row.sizeMatches = metadata.size === entry.source?.size;
            const downloaded = await dependencies.downloadFile(entry.destinationDriveId, itemId);
            row.hashMatches = Buffer.isBuffer(downloaded?.buffer)
              && sha256(downloaded.buffer) === entry.source?.contentHash;
          } else {
            // Package mode: size is expected to differ after SharePoint
            // property promotion, so it is not a fault signal here.
            row.sizeMatches = true;
            row.hashMatches = false;
            if (entry.sourceDriveId && entry.source?.graphItemId) {
              const [sourceDownload, downloaded] = await Promise.all([
                dependencies.downloadFile(entry.sourceDriveId, entry.source.graphItemId),
                dependencies.downloadFile(entry.destinationDriveId, itemId),
              ]);
              if (Buffer.isBuffer(sourceDownload?.buffer) && Buffer.isBuffer(downloaded?.buffer)) {
                try {
                  await attestDocxPackageAgainstSource(downloaded.buffer, sourceDownload.buffer);
                  row.hashMatches = true;
                } catch { /* leave hashMatches false */ }
              }
            }
          }
        }
      } catch (error) {
        row.error = error.message;
      }
    }
    report.push(row);
  }
  return report;
}

/**
 * Copy every planned file, journaling before each write. `journal(copies)` must
 * persist the array durably; if it throws, no further Graph write is issued.
 * Returns the journal entries; throws after journaling the first failure.
 */
export async function copyBundleFiles(
  { plannedFiles, requestFolder, expectedSiteId, expectedDestinationDriveId },
  dependencies,
  journal,
) {
  if (!Array.isArray(plannedFiles)) throw new Error('Planned files are required.');
  const copies = plannedFiles.map((file, index) => ({
    index,
    kind: file.kind,
    status: 'planned',
    source: {
      id: file.source.id,
      library: file.source.library,
      folder: file.source.folder,
      name: file.source.name,
      graphItemId: file.source.graphItemId,
      snapshotDriveId: file.source.driveId,
      size: file.source.size,
      mimeType: file.source.mimeType,
      eTag: file.source.eTag,
      versionId: file.source.versionId ?? null,
      contentHash: file.source.contentHash,
    },
    destination: requireResolvedDestination(file, requestFolder),
    file,
  }));
  const seen = new Set();
  for (const entry of copies) {
    const key = `${entry.destination.folder}/${entry.destination.filename}`.toLowerCase();
    if (seen.has(key)) throw new Error(`Two files resolve to ${key}.`);
    seen.add(key);
  }
  const expected = { siteId: expectedSiteId, destinationDriveId: expectedDestinationDriveId };
  if (!expected.siteId || !expected.destinationDriveId) throw new Error('Preflight site and drive identities are required.');

  const persisted = () => copies.map(({ file, ...rest }) => rest);
  const persist = () => journal(persisted());
  await persist();
  for (const entry of copies) {
    entry.startedAt = now();
    try {
      await copyOne(dependencies, persist, copies, entry, expected);
    } catch (error) {
      entry.status = 'failed';
      entry.error = error.message;
      // Preserve a caller-assigned reason code (e.g. `file_rejected` from
      // the magic-byte sniff, P1-2) so the journal can use it instead of
      // the generic `file_copy_failed`.
      entry.errorCode = error.code || null;
      entry.failedAt = now();
      try { await persist(); } catch (journalError) { error.message += ` (receipt update failed: ${journalError.message})`; }
      throw error;
    }
  }
  return persisted();
}

/**
 * Pure: compare the destination folder listing with the journaled copies.
 * Every verified copy must be listed exactly once by item ID, folder, name and
 * size, and nothing else may be present.
 */
export function verifyCopiedFiles(copies, listedFiles) {
  const failures = [];
  if (!Array.isArray(copies)) return ['file copy journal missing'];
  if (!Array.isArray(listedFiles)) return ['SharePoint folder could not be inspected'];
  const verified = copies.filter((entry) => entry.status === 'verified');
  if (verified.length !== copies.length) {
    failures.push(`${copies.length - verified.length} planned file(s) not verified`);
  }
  const listedById = new Map(listedFiles.map((file) => [file.id, file]));
  if (listedById.size !== listedFiles.length) failures.push('SharePoint listing repeats an item ID');
  for (const entry of verified) {
    const listed = listedById.get(entry.item?.id);
    if (!listed) {
      failures.push(`${entry.destination.filename} not present in the destination folder`);
      continue;
    }
    const normalizeFolder = (value) => String(value || '').replace(/^\/+|\/+$/g, '').toLowerCase();
    // Package mode: SharePoint's property promotion legitimately changes
    // the listed size, so the census compares against the size recorded AT
    // verification time (post-promotion) rather than the bundle's source size.
    const packageMode = integrityModeForMime(entry.source?.mimeType) !== 'exact-hash';
    if (packageMode && (entry.item?.size === null || entry.item?.size === undefined)) {
      // P3-2 (Opus round 2): a package-mode copy with no journaled itemSize
      // has nothing to compare the listing against; refuse rather than pass.
      failures.push(`${entry.destination.filename} has no journaled post-promotion size to verify against`);
      listedById.delete(entry.item.id); // the item IS present; it is the journal that is incomplete
      continue;
    }
    const expectedSize = packageMode ? entry.item.size : entry.source.size;
    if (listed.name !== entry.destination.filename
        || listed.size !== expectedSize
        || normalizeFolder(listed.folder) !== normalizeFolder(entry.destination.folder)) {
      failures.push(`${entry.destination.filename} listing does not match the journaled copy`);
    }
    listedById.delete(entry.item.id);
  }
  if (listedById.size) failures.push(`${listedById.size} unexpected file(s) in the destination folder`);
  return failures;
}
