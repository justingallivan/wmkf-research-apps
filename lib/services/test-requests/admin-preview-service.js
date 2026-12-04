/**
 * Read-only runtime composition for the Admin Test Request preview.
 *
 * This service resolves every authoritative value on the server: target,
 * source request, W. M. Keck Foundation account, Grant request type, Dataverse
 * create metadata, SharePoint inventory, stable file versions, and content
 * hashes. The browser supplies only a source selector and bounded preview
 * choices. There is deliberately no create, update, upload, or copy operation
 * in this module.
 */

import crypto from 'node:crypto';
import * as accountAdapter from '../../dataverse/adapters/account.js';
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request.js';
import * as metadataAdapter from '../../dataverse/adapters/metadata.js';
import { classifyDeployment, classifyTarget } from '../../dataverse/core/interlock.js';
import * as odata from '../../dataverse/core/odata.js';
import { getRequestSharePointBuckets } from '../../utils/sharepoint-buckets.js';
import {
  expectedProposalBibliographyFilename,
  expectedProposalNarrativeFilename,
  expectedReviewerProposalFilename,
} from '../../utils/proposal-document-names.js';
import { GraphService } from '../graph-service.js';
import { ServiceHttpError } from '../service-http-error.js';
import { configuredSharePointTargetInfo } from '../sharepoint-target-registry.js';
import { compileBasicTestRequestPreview } from './preview.js';
import { testRequestVisibilityDto, withTestRequestIsolationSelect } from './isolation.js';

const FOUNDATION_NAME = 'W. M. Keck Foundation';
const PHASE_I_FOLDER = 'Phase I';
const REVIEWER_MATERIALS_FOLDER = 'Reviewer Materials';
const AI_MATERIALS_FOLDER = 'AI Materials';

const SOURCE_SELECT = [
  'akoya_requestid',
  'akoya_requestnum',
  'akoya_title',
  'akoya_purpose',
  'akoya_request',
  'akoya_fiscalyear',
  'akoya_requesttype',
  'wmkf_meetingdate',
  '_akoya_applicantid_value',
].join(',');

const CREATE_FIELDS = Object.freeze([
  'akoya_requestid',
  'akoya_applicantid',
  'akoya_title',
  'akoya_purpose',
  'akoya_request',
  'akoya_fiscalyear',
  'akoya_requesttype',
  'wmkf_meetingdate',
  'wmkf_istestrequest',
  'wmkf_testcreationrunid',
  'wmkf_respondreminderenabled',
  'wmkf_reviewduereminderenabled',
]);

// These are safety ceilings for the read-only hashing operation, not an
// approved future copy policy. The preview remains blocked until the owner
// approves the actual executor limits.
// Raised 2026-12-03 for J27 intake sources (up to seven files, one of them a
// PNG or JPEG graphical abstract) to match the current copy policy
// (bundle-file-copy.js SANDBOX_REHEARSAL_COPY_POLICY).
export const TEST_REQUEST_PREVIEW_READ_LIMITS = Object.freeze({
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

const DOCUMENT_SPECS = Object.freeze({
  projectDescription: Object.freeze({
    label: 'Project Description', folder: PHASE_I_FOLDER, filename: () => 'ProjectDescription.pdf', copyMode: 'copy',
  }),
  biosketches: Object.freeze({
    label: 'Biosketches', folder: PHASE_I_FOLDER, filename: () => 'Biosketches.pdf', copyMode: 'copy',
  }),
  projectBudget: Object.freeze({
    label: 'Project Budget', folder: PHASE_I_FOLDER, filename: () => 'ProjectBudget.pdf', copyMode: 'copy',
  }),
  projectBudgetSpreadsheet: Object.freeze({
    label: 'Project Budget spreadsheet', folder: PHASE_I_FOLDER, filename: () => 'Project Budget spreadsheet.xlsx', copyMode: 'copy',
  }),
  reviewerProposal: Object.freeze({
    label: 'Reviewer proposal', folder: REVIEWER_MATERIALS_FOLDER, filename: expectedReviewerProposalFilename, copyMode: 'copy-rename',
  }),
  proposalNarrative: Object.freeze({
    label: 'Proposal narrative', folder: AI_MATERIALS_FOLDER, filename: expectedProposalNarrativeFilename, copyMode: 'copy-rename',
  }),
  proposalBibliography: Object.freeze({
    label: 'Proposal bibliography', folder: AI_MATERIALS_FOLDER, filename: expectedProposalBibliographyFilename, copyMode: 'copy-rename',
  }),
});

// The applicant's originals in the source's `Phase II` folder (owner,
// 2026-11-15): preferred over the `AI Materials` copies, many of which are
// broken. Same kinds and destinations (file-plan.js PHASE_II_SOURCES).
const PHASE_II_SOURCE_SPECS = Object.freeze([
  ['proposalNarrative', Object.freeze({
    label: 'Proposal narrative (Phase II original)', folder: 'Phase II', filename: () => 'Project Narrative.pdf', copyMode: 'copy-rename', preferred: true,
  })],
  ['proposalBibliography', Object.freeze({
    label: 'Proposal bibliography (Phase II original)', folder: 'Phase II', filename: () => 'Bibliography.pdf', copyMode: 'copy-rename', preferred: true,
  })],
]);

// J27 intake files in the source's `Submission-Documents` folder (owner,
// 2026-12-03): what Connor's intake writes for a single-submission request
// (docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md step 2). Like a Phase II
// original they count only directly under the request folder and are
// preferred over an older-layout copy of the same kind. The graphical abstract
// is an image with any one of the extensions file-plan.js accepts.
const SUBMISSION_DOCUMENTS_FOLDER = 'Submission-Documents';
const GRAPHICAL_ABSTRACT_NAME = /^Graphical-Abstract_(.+)\.(png|jpe?g)$/i;
const SUBMISSION_SOURCE_SPECS = Object.freeze([
  ['proposalNarrative', 'Project narrative (J27 submission)', 'Project-Narrative'],
  ['proposalBibliography', 'Bibliography (J27 submission)', 'Bibliography'],
  ['biosketches', 'Biosketches (J27 submission)', 'Biosketches'],
  ['otherSupport', 'Other support', 'Other-Support'],
  ['collaborationLetters', 'Collaboration letters', 'Collaboration-Letters'],
].map(([kind, label, type]) => [kind, Object.freeze({
  label, folder: SUBMISSION_DOCUMENTS_FOLDER, filename: (number) => `${type}_${number}.pdf`, copyMode: 'copy-rename', preferred: true,
})]).concat([['graphicalAbstract', Object.freeze({
  label: 'Graphical abstract',
  folder: SUBMISSION_DOCUMENTS_FOLDER,
  filename: () => null,
  matches: (name, number) => GRAPHICAL_ABSTRACT_NAME.exec(name)?.[1] === String(number),
  copyMode: 'copy-rename',
  preferred: true,
})]]));

// The staff version at the root of the active request folder, matched exactly
// as the app matches it (lib/services/workbench-proposal-documents.js): a name
// ending `_Staff-Version_<n>.pdf`, any prefix, case ignored.
const STAFF_VERSION_SPEC = Object.freeze({ label: 'Staff version', copyMode: 'copy-rename' });

function isStaffVersionName(name, requestNumber) {
  const suffix = `_staff-version_${String(requestNumber ?? '').trim()}.pdf`;
  return typeof name === 'string' && name.length > suffix.length && name.toLowerCase().endsWith(suffix);
}

// Kinds with more than one possible source; exactly one is chosen (see discoverDocuments).
const CHOSEN_SOURCE_KINDS = new Set([...PHASE_II_SOURCE_SPECS, ...SUBMISSION_SOURCE_SPECS].map(([kind]) => kind));

function previewError(message, code, httpStatus = 409, extras = {}) {
  return new ServiceHttpError(message, {
    httpStatus,
    code,
    body: { error: message, code, ...extras },
  });
}

function targetInfo() {
  const configuredUrl = process.env.DYNAMICS_URL || '';
  let hostname = null;
  try {
    hostname = new URL(configuredUrl).hostname;
  } catch {
    // Unknown is intentionally handled by assertSandboxTarget below.
  }
  return {
    deployment: classifyDeployment(),
    target: classifyTarget(configuredUrl),
    hostname,
  };
}

function assertPreviewTargets(dataverse, sharePoint) {
  if (dataverse?.target !== 'sandbox' || dataverse?.deployment === 'production') {
    throw previewError(
      'Test Request preview is available only when the server is connected to the registered Dataverse sandbox.',
      'test_request_preview_sandbox_required',
      503,
      { target: dataverse?.target || 'unknown' },
    );
  }
  if (!sharePoint?.registered || sharePoint.key !== 'akoyago-shared' || sharePoint.scope !== 'shared') {
    throw previewError(
      'Test Request preview is available only with the registered shared akoyaGO SharePoint site.',
      'test_request_preview_sharepoint_target_required',
      503,
      { sharePointTarget: sharePoint?.key || 'unknown' },
    );
  }
}

function previewEnvironment(dependencies) {
  const dataverse = dependencies.getTargetInfo();
  const sharePoint = dependencies.getSharePointTargetInfo();
  assertPreviewTargets(dataverse, sharePoint);
  return {
    ...dataverse,
    sharePoint: {
      key: sharePoint.key,
      scope: sharePoint.scope,
      hostname: sharePoint.hostname,
      pathname: sharePoint.pathname,
    },
  };
}

function lastFolderSegment(folder) {
  return String(folder || '').split('/').filter(Boolean).at(-1) || '';
}

function classifyDocument(folder, name, requestNumber) {
  const folderName = lastFolderSegment(folder);
  for (const [kind, spec] of [...Object.entries(DOCUMENT_SPECS), ...PHASE_II_SOURCE_SPECS, ...SUBMISSION_SOURCE_SPECS]) {
    if (folderName.toLowerCase() !== spec.folder.toLowerCase()) continue;
    if (spec.matches ? !spec.matches(name, requestNumber) : name !== spec.filename(requestNumber)) continue;
    const { matches, ...rest } = spec;
    return { kind, ...rest };
  }
  return null;
}

function inventoryId(requestId, library, folder, graphItemId) {
  return crypto.createHash('sha256')
    .update([requestId, library, folder, graphItemId].join('\u0000'))
    .digest('base64url');
}

function publicDocument(document) {
  return {
    id: document.id,
    kind: document.kind,
    label: document.label,
    name: document.name,
    folder: lastFolderSegment(document.folder),
    size: document.size,
    mimeType: document.mimeType,
    lastModified: document.lastModified,
    source: document.source,
    copyMode: document.copyMode,
  };
}

function sourceSummary(source) {
  return {
    requestId: source.akoya_requestid,
    requestNumber: source.akoya_requestnum,
    title: source.akoya_title || null,
    applicant: source._akoya_applicantid_value_formatted || null,
    fiscalYear: source.akoya_fiscalyear || '',
    meetingDate: source.wmkf_meetingdate ? String(source.wmkf_meetingdate).slice(0, 10) : '',
    requestedAmount: source.akoya_request ?? null,
    ...testRequestVisibilityDto(source),
  };
}

function isExpectedArchiveMiss(bucket, error) {
  return bucket?.source === 'archive'
    && error?.status === 404
    && error?.code === 'graph_folder_not_found';
}

async function discoverDocuments(source, dependencies) {
  const buckets = await dependencies.getRequestSharePointBuckets(
    source.akoya_requestid,
    source.akoya_requestnum,
  );
  const results = await Promise.all(buckets.map(async (bucket) => {
    try {
      const files = await dependencies.listFiles(bucket.library, bucket.folder, {
        recursive: true,
        maxDepth: 3,
        maxFiles: 200,
        failOnTruncation: true,
      });
      return { bucket, files };
    } catch (error) {
      if (isExpectedArchiveMiss(bucket, error)) return { bucket, files: [] };
      return {
        bucket,
        files: [],
        errorCode: error?.code === 'graph_file_list_truncated'
          ? 'SOURCE_BUCKET_TRUNCATED'
          : 'SOURCE_BUCKET_UNAVAILABLE',
      };
    }
  }));

  const seen = new Set();
  const documents = [];
  const errors = [];
  // The app recognises a staff version only in the one active request folder
  // (workbench-proposal-documents.js: exactly one Dynamics-linked
  // akoya_request bucket); with two, the clone gets none (Codex, 2026-12-03).
  const singleActiveRoot = results.filter(({ bucket }) => bucket.source === 'dynamics'
    && String(bucket.library).toLowerCase() === 'akoya_request').length === 1;
  for (const [bucketIndex, result] of results.entries()) {
    if (result.errorCode) {
      errors.push({ source: result.bucket.source, code: result.errorCode });
      continue;
    }
    for (const file of result.files) {
      const folder = file.folder || result.bucket.folder;
      const atActiveRoot = singleActiveRoot && result.bucket.source === 'dynamics'
        && String(result.bucket.library).toLowerCase() === 'akoya_request'
        && folder.replace(/\/+$/, '') === String(result.bucket.folder).replace(/\/+$/, '');
      const spec = atActiveRoot
        ? (isStaffVersionName(file.name, source.akoya_requestnum) ? { kind: 'staffVersion', ...STAFF_VERSION_SPEC } : null)
        : classifyDocument(folder, file.name, source.akoya_requestnum);
      if (!spec || !file.id) continue;
      // A Phase II original counts only directly under the request folder, not
      // in a nested copy (e.g. backup/Phase II).
      if (spec.preferred && folder.toLowerCase() !== `${result.bucket.folder}/${spec.folder}`.toLowerCase()) continue;
      const id = inventoryId(source.akoya_requestid, result.bucket.library, folder, file.id);
      if (seen.has(id)) continue;
      seen.add(id);
      documents.push({
        id,
        graphItemId: file.id,
        library: result.bucket.library,
        folder,
        name: file.name,
        size: file.size ?? null,
        mimeType: file.mimeType ?? null,
        lastModified: file.lastModified || null,
        source: result.bucket.source,
        bucketIndex,
        ...spec,
      });
    }
  }
  // Exactly one source per narrative and bibliography kind (owner,
  // 2026-11-15), chosen deterministically: the J27 Submission-Documents file
  // (2026-12-03), then the Phase II original, then the AI Materials copy; a Dynamics-linked location (`source: 'dynamics'`,
  // lib/utils/sharepoint-buckets.js and admin-run-service bucketsViaClient)
  // before an archive library; then bucket order as returned (Dynamics
  // location order, then the fixed archive-library order); then item id.
  const order = (document) => [
    document.folder === SUBMISSION_DOCUMENTS_FOLDER ? 0 : (document.preferred ? 1 : 2),
    document.source === 'archive' ? 1 : 0,
    document.bucketIndex,
    document.graphItemId,
  ];
  const before = (left, right) => {
    const [a, b] = [order(left), order(right)];
    for (let i = 0; i < a.length; i += 1) {
      if (a[i] !== b[i]) return a[i] < b[i];
    }
    return false;
  };
  const chosen = new Map();
  for (const document of documents) {
    if (!CHOSEN_SOURCE_KINDS.has(document.kind)) continue;
    const current = chosen.get(document.kind);
    if (!current || before(document, current)) chosen.set(document.kind, document);
  }
  // The app reads a staff version or graphical abstract only when exactly one
  // matches (e.g. not both Graphical-Abstract_<n>.png and .jpg); with more, the
  // clone gets none rather than one picked by item id (Codex, 2026-12-03).
  const ambiguous = new Set(['staffVersion', 'graphicalAbstract']
    .filter((kind) => documents.filter((document) => document.kind === kind).length > 1));
  const offered = documents
    .filter((document) => !ambiguous.has(document.kind))
    .filter((document) => !CHOSEN_SOURCE_KINDS.has(document.kind) || chosen.get(document.kind) === document)
    .map(({ preferred, bucketIndex, ...document }) => document);
  offered.sort((left, right) => left.label.localeCompare(right.label) || left.id.localeCompare(right.id));
  return { documents: offered, errors };
}

async function resolveSource({ requestId, requestNumber }, dependencies) {
  let source = null;
  if (requestId) {
    try {
      source = await dependencies.getRequestById(requestId);
    } catch (error) {
      if (error?.status !== 404) throw error;
    }
  } else {
    const result = await dependencies.findRequestByNumber(requestNumber);
    const matches = result.records || [];
    if (matches.length > 1) {
      throw previewError(
        'The source Request number is ambiguous in the sandbox.',
        'test_request_source_ambiguous',
        409,
      );
    }
    source = matches.length === 1 ? matches[0] : null;
  }
  if (!source?.akoya_requestid || !source?.akoya_requestnum) {
    throw previewError('The source Request could not be found in the sandbox.', 'test_request_source_not_found', 404);
  }
  return source;
}

function assertPreviewReadLimits(selectedDocuments) {
  if (selectedDocuments.length > TEST_REQUEST_PREVIEW_READ_LIMITS.maxFiles) {
    throw previewError(
      `Select no more than ${TEST_REQUEST_PREVIEW_READ_LIMITS.maxFiles} documents for one preview.`,
      'test_request_preview_file_count_exceeded',
      413,
    );
  }
  let totalBytes = 0;
  for (const document of selectedDocuments) {
    if (!Number.isSafeInteger(document.size) || document.size < 0) {
      throw previewError('A selected document has no trustworthy size.', 'test_request_preview_file_metadata_unavailable', 503);
    }
    if (document.size > TEST_REQUEST_PREVIEW_READ_LIMITS.maxFileBytes) {
      throw previewError(
        `${document.name} exceeds the read-only preview hashing limit.`,
        'test_request_preview_file_too_large',
        413,
      );
    }
    if (!TEST_REQUEST_PREVIEW_READ_LIMITS.allowedMimeTypes.includes(document.mimeType)) {
      throw previewError(
        `${document.name} has a file type that the Basic preview does not support.`,
        'test_request_preview_file_type_unsupported',
        415,
      );
    }
    totalBytes += document.size;
  }
  if (totalBytes > TEST_REQUEST_PREVIEW_READ_LIMITS.maxTotalBytes) {
    throw previewError(
      'The selected documents exceed the read-only preview hashing limit.',
      'test_request_preview_total_size_exceeded',
      413,
    );
  }
}

function describeChange(before, after) {
  return before === after ? `${before ?? 'null'} (unchanged)` : `${before ?? 'null'} -> ${after ?? 'null'}`;
}

/**
 * Names each comparison that would refuse the download, with before -> after values. Three reads
 * are involved: `before` and `after` are this function's metadata reads; `downloaded.size` and
 * `downloaded.filename` come from the metadata read inside downloadFile; only `buffer.length`
 * is the content itself.
 */
function verificationDifferences(before, after, downloaded) {
  const differences = [];
  for (const field of ['id', 'name', 'size', 'mimeType', 'eTag', 'versionId']) {
    if (before?.[field] !== after?.[field]) differences.push(`metadata ${field} ${describeChange(before?.[field], after?.[field])}`);
  }
  if (downloaded.filename !== before.name) differences.push(`download metadata name ${describeChange(before.name, downloaded.filename)}`);
  if (downloaded.size !== before.size) differences.push(`download metadata size ${describeChange(before.size, downloaded.size)}`);
  if (downloaded.buffer.length !== before.size) differences.push(`content length ${describeChange(before.size, downloaded.buffer.length)}`);
  return differences;
}

// Office packages (Word, Excel) that SharePoint rewrites on its own: when a
// library's column values change, it writes them into the file's document
// properties the next time it serves the file and saves that as a new version
// (seen 2026-11-15 on a source's Project Budget spreadsheet.xlsx: version 3 -> 4,
// +185 bytes, cTag moved, nobody editing). The bytes are still verified exactly;
// such a file is only read again once if it changes during the read.
const SHAREPOINT_REWRITTEN_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);
// How much a SharePoint rewrite may add to an Office file over its listed size:
// document properties are small (+185 bytes observed). Bounds the read budget.
const OFFICE_REWRITE_MAX_GROWTH_BYTES = 64 * 1024;
// The proposal PDFs the J27 Factory joins into Narrative-Bibliography (D60).
const COMBINED_INPUT_KINDS = new Set(['proposalNarrative', 'proposalBibliography']);

function invalidPdf(document, reason) {
  return previewError(
    `${document.name} on the source Request isn't a usable PDF (${reason}), so it can't be copied as a test fixture. Choose another source Request.`,
    'test_request_preview_source_invalid_pdf',
    422,
  );
}

/**
 * A `.pdf` the Factory would copy must be a PDF (owner, 2026-11-15: refuse at
 * lookup, before anything is reserved or created). The header must appear in
 * the first 1,024 bytes (PDF 1.7, 7.5.2). The narrative and bibliography must
 * also open, unencrypted, because the J27 run joins them.
 */
async function assertUsablePdf(document, buffer) {
  if (document.mimeType === 'image/png' || document.mimeType === 'image/jpeg') {
    // A graphical abstract must be the image its type says (PNG or JPEG signature).
    const png = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const jpeg = buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    if (document.mimeType === 'image/png' ? !png : !jpeg) {
      throw previewError(
        `${document.name} on the source Request isn't a usable image, so it can't be copied as a test fixture. Choose another source Request.`,
        'test_request_preview_source_invalid_image',
        422,
      );
    }
    return;
  }
  if (document.mimeType !== 'application/pdf' && !/\.pdf$/i.test(document.name || '')) return;
  if (!buffer.subarray(0, 1024).includes('%PDF-')) throw invalidPdf(document, 'it has no PDF header');
  if (!COMBINED_INPUT_KINDS.has(document.kind)) return;
  const { PDFDocument } = await import('pdf-lib');
  let pdf;
  let pageCount;
  try {
    pdf = await PDFDocument.load(buffer, { updateMetadata: false });
    // pdf-lib loads some broken files leniently and only fails when the page tree is read.
    pageCount = pdf.isEncrypted ? null : pdf.getPageCount();
  } catch {
    throw invalidPdf(document, 'it cannot be opened as a PDF');
  }
  if (pdf.isEncrypted) throw invalidPdf(document, 'it is encrypted');
  if (pageCount < 1) throw invalidPdf(document, 'it has no pages');
}

/**
 * One metadata -> download -> metadata pass. Returns the reads and the list of
 * comparisons that differ (empty when the bytes are stable).
 */
async function readSourceDocumentOnce(document, dependencies, driveId, { expectedSize }) {
  const before = await dependencies.getFileMetadataById(driveId, document.graphItemId);
  if (!before || !before.eTag
      || before.name !== document.name
      || (expectedSize !== null && before.size !== expectedSize)
      || (expectedSize === null && !(before.size <= document.size + OFFICE_REWRITE_MAX_GROWTH_BYTES))
      || before.mimeType !== document.mimeType
      || before.size > TEST_REQUEST_PREVIEW_READ_LIMITS.maxFileBytes) {
    throw previewError(
      `${document.name} changed while the preview was being prepared. Reload the source Request.`,
      'test_request_preview_source_changed',
      409,
    );
  }
  // Cap the bytes actually read at what the checks above allow, so a file
  // replaced mid-read cannot pull an unbounded body into memory.
  const maxBytes = Math.min(
    TEST_REQUEST_PREVIEW_READ_LIMITS.maxFileBytes,
    expectedSize !== null ? expectedSize : document.size + OFFICE_REWRITE_MAX_GROWTH_BYTES,
  );
  let downloaded;
  try {
    downloaded = await dependencies.downloadFile(driveId, document.graphItemId, { maxBytes: Math.max(1, maxBytes) });
  } catch (error) {
    if (error?.code !== 'graph_download_size_limit') throw error;
    throw previewError(
      `${document.name} changed while its bytes were being read (it grew past ${maxBytes} bytes). Reload the source Request.`,
      'test_request_preview_source_changed',
      409,
    );
  }
  const after = await dependencies.getFileMetadataById(driveId, document.graphItemId);
  return { before, after, downloaded, differences: verificationDifferences(before, after, downloaded) };
}

/** A version rewrite by SharePoint: same item, name and type, new eTag. */
function looksLikeSharePointRewrite(document, { before, after }) {
  return SHAREPOINT_REWRITTEN_MIME_TYPES.has(document.mimeType)
    && after?.id === before.id && after?.name === before.name && after?.mimeType === before.mimeType
    && after?.eTag && after.eTag !== before.eTag;
}

async function hydrateSelectedDocument(document, dependencies) {
  const driveId = await dependencies.getDriveId(document.library);
  const sharePointTarget = dependencies.getSharePointTargetInfo?.();
  const sharePointSite = sharePointTarget?.registered === true ? {
    key: sharePointTarget.key,
    hostname: sharePointTarget.hostname,
    pathname: sharePointTarget.pathname,
  } : null;
  // An Office package SharePoint may already have rewritten since the listing:
  // its listed size is not binding, the stable before/after pass is.
  const rewritable = SHAREPOINT_REWRITTEN_MIME_TYPES.has(document.mimeType);
  let read = await readSourceDocumentOnce(document, dependencies, driveId, { expectedSize: rewritable ? null : document.size });
  if (read.differences.length > 0 && looksLikeSharePointRewrite(document, read)) {
    read = await readSourceDocumentOnce(document, dependencies, driveId, { expectedSize: null });
  }
  const { before, after, downloaded, differences } = read;
  if (differences.length > 0) {
    // The message reaches the route log (sendError) and the 409 body; the form shows fixed copy for
    // this code. Version markers and sizes only, never content. cTag is logged though not compared:
    // it moves only when the bytes change, which separates a content rewrite from a metadata touch.
    throw previewError(
      `${document.name} changed while its bytes were being verified (${differences.join('; ')}; cTag ${describeChange(before.cTag, after?.cTag)}). Reload the source Request.`,
      'test_request_preview_source_changed',
      409,
    );
  }
  await assertUsablePdf(document, downloaded.buffer);
  return {
    id: document.id,
    kind: document.kind,
    library: document.library,
    folder: document.folder,
    name: document.name,
    driveId,
    graphItemId: document.graphItemId,
    sharePointSite,
    size: before.size,
    mimeType: before.mimeType,
    eTag: before.eTag,
    versionId: before.versionId || null,
    contentHash: crypto.createHash('sha256').update(downloaded.buffer).digest('hex'),
  };
}

function previewSourceDocument(document) {
  return {
    id: document.id,
    kind: document.kind,
    library: document.library,
    folder: document.folder,
    name: document.name,
    size: document.size,
    mimeType: document.mimeType,
    eTag: document.eTag,
    versionId: document.versionId,
    contentHash: document.contentHash,
  };
}

function publicRequestFields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  return Object.entries(body)
    .filter(([field]) => field !== 'akoya_requestid')
    .map(([field, value]) => {
      if (field === 'akoya_applicantid@odata.bind') {
        return { field: 'akoya_applicantid', value: FOUNDATION_NAME };
      }
      if (field.endsWith('@odata.bind')) {
        return {
          field: field.slice(0, -'@odata.bind'.length),
          value: 'Linked Dataverse record (identifier hidden)',
        };
      }
      return { field, value };
    });
}

function publicCompiledPreview(compiled) {
  return {
    ...compiled,
    executionReady: false,
    requestPlan: { ...compiled.requestPlan, createBody: null, executionReady: false },
    filePlan: {
      ...compiled.filePlan,
      plannedFiles: [],
      previewFiles: [],
      executionReady: false,
    },
    preview: {
      request: {
        authoritative: false,
        fields: publicRequestFields(compiled.preview?.request?.body),
      },
      files: (compiled.preview?.files || []).map((file) => {
        const source = file.source || {};
        return {
          ...file,
          source: {
            id: source.id,
            kind: file.kind,
            name: source.name,
            folder: lastFolderSegment(source.folder),
          },
        };
      }),
    },
  };
}

function addBlockingConditions(compiled, blockers) {
  if (!blockers.length) return compiled;
  return {
    ...compiled,
    blockers: [...compiled.blockers, ...blockers],
    executionReady: false,
    planReady: false,
    requestPlan: { ...compiled.requestPlan, createBody: null, executionReady: false },
    filePlan: {
      ...compiled.filePlan,
      executionReady: false,
      planReady: false,
      plannedFiles: [],
    },
    preview: {
      ...compiled.preview,
      files: compiled.preview.files.map((file) => (
        file.operation === 'would-copy' ? { ...file, operation: 'blocked' } : file
      )),
    },
  };
}

async function loadCompilerMetadata() {
  const [attributeBody, titleMetadata, purposeMetadata, fiscalYearMetadata, runIdMetadata, amountMetadata, relationshipBody] = await metadataAdapter.getMetadataBatch([
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes"
      + '?$select=LogicalName,AttributeType,IsValidForCreate,RequiredLevel',
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='akoya_title')/Microsoft.Dynamics.CRM.StringAttributeMetadata?$select=MaxLength",
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='akoya_purpose')/Microsoft.Dynamics.CRM.MemoAttributeMetadata?$select=MaxLength",
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='akoya_fiscalyear')/Microsoft.Dynamics.CRM.StringAttributeMetadata?$select=MaxLength",
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='wmkf_testcreationrunid')/Microsoft.Dynamics.CRM.StringAttributeMetadata?$select=MaxLength",
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='akoya_request')/Microsoft.Dynamics.CRM.MoneyAttributeMetadata?$select=MinValue,MaxValue",
    "/EntityDefinitions(LogicalName='akoya_request')/ManyToOneRelationships"
      + '?$select=ReferencedEntity,ReferencingAttribute'
      + `&$filter=${encodeURIComponent("ReferencingAttribute eq 'akoya_applicantid'")}`,
  ]);
  const rows = attributeBody.value || [];
  const fields = {};
  for (const row of rows) {
    const requiredLevel = row.RequiredLevel?.Value;
    if (!CREATE_FIELDS.includes(row.LogicalName)
        && requiredLevel !== 'ApplicationRequired'
        && requiredLevel !== 'SystemRequired') continue;
    fields[row.LogicalName] = {
      createable: row.IsValidForCreate === true,
      requiredLevel,
      type: row.AttributeType,
    };
  }
  if (fields.akoya_title) fields.akoya_title.maxLength = titleMetadata.MaxLength;
  if (fields.akoya_purpose) fields.akoya_purpose.maxLength = purposeMetadata.MaxLength;
  if (fields.akoya_fiscalyear) fields.akoya_fiscalyear.maxLength = fiscalYearMetadata.MaxLength;
  if (fields.wmkf_testcreationrunid) fields.wmkf_testcreationrunid.maxLength = runIdMetadata.MaxLength;
  if (fields.akoya_request) {
    fields.akoya_request.minValue = amountMetadata.MinValue;
    fields.akoya_request.maxValue = amountMetadata.MaxValue;
  }
  const lookupTargets = [...new Set((relationshipBody.value || [])
    .map((row) => row.ReferencedEntity)
    .filter(Boolean))];
  if (fields.akoya_applicantid && lookupTargets.length === 1 && lookupTargets[0] === 'account') {
    fields.akoya_applicantid.lookupTarget = 'accounts';
  }
  return { entity: 'akoya_request', fields };
}

function optionLabel(option) {
  return option?.Label?.UserLocalizedLabel?.Label
    || option?.Label?.LocalizedLabels?.find((label) => label.LanguageCode === 1033)?.Label
    || null;
}

async function loadGrantRequestType() {
  const body = await metadataAdapter.getMetadata(
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='akoya_requesttype')"
    + '/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$expand=OptionSet',
  );
  const matches = (body.OptionSet?.Options || []).filter((option) => optionLabel(option) === 'Grant');
  if (matches.length !== 1 || !Number.isInteger(matches[0].Value)) {
    throw previewError('The sandbox Grant request type could not be resolved uniquely.', 'test_request_grant_type_unavailable', 503);
  }
  return matches[0].Value;
}

const DEFAULT_DEPENDENCIES = Object.freeze({
  getTargetInfo: targetInfo,
  getSharePointTargetInfo: configuredSharePointTargetInfo,
  getRequestById: (requestId) => grantRequestAdapter.getById(requestId, { select: withTestRequestIsolationSelect(SOURCE_SELECT) }),
  findRequestByNumber: (requestNumber) => grantRequestAdapter.findByRequestNumber(requestNumber, { select: withTestRequestIsolationSelect(SOURCE_SELECT), top: 2 }),
  getRequestSharePointBuckets,
  listFiles: (library, folder, options) => GraphService.listFiles(library, folder, options),
  getDriveId: (library) => GraphService.getDriveId(library),
  getFileMetadataById: (driveId, itemId) => GraphService.getFileMetadataById(driveId, itemId),
  downloadFile: (driveId, itemId, options) => GraphService.downloadFile(driveId, itemId, options),
  clearGraphCaches: () => GraphService.clearCaches(),
  loadCompilerMetadata,
  loadGrantRequestType,
  findFoundation: () => accountAdapter.queryAccounts({
    select: 'accountid,name,statecode',
    filter: odata.and([odata.eq('name', FOUNDATION_NAME), odata.eqRaw('statecode', 0)]),
    top: 3,
  }),
  randomUUID: () => crypto.randomUUID(),
});

export async function loadTestRequestPreviewSource(
  { requestNumber },
  dependencies = DEFAULT_DEPENDENCIES,
) {
  const environment = previewEnvironment(dependencies);
  const source = await resolveSource({ requestNumber }, dependencies);
  const inventory = await discoverDocuments(source, dependencies);
  return {
    success: true,
    mode: 'read-only',
    executionEnabled: false,
    environment,
    source: sourceSummary(source),
    documents: inventory.documents.map(publicDocument),
    inventoryErrors: inventory.errors,
    defaults: {
      recipe: 'basic',
      testLabel: `Basic clone of Request ${source.akoya_requestnum}`,
      fiscalYear: source.akoya_fiscalyear || '',
      meetingDate: source.wmkf_meetingdate ? String(source.wmkf_meetingdate).slice(0, 10) : '',
    },
    filePolicy: {
      approved: false,
      previewReadLimits: TEST_REQUEST_PREVIEW_READ_LIMITS,
    },
  };
}

export async function buildTestRequestAdminPreview(
  { sourceRequestId, selectedDocumentIds, testLabel, fiscalYear, meetingDate },
  dependencies = DEFAULT_DEPENDENCIES,
) {
  const environment = previewEnvironment(dependencies);
  const source = await resolveSource({ requestId: sourceRequestId }, dependencies);
  const inventory = await discoverDocuments(source, dependencies);
  const byId = new Map(inventory.documents.map((document) => [document.id, document]));
  const selectedDocuments = [...new Set(selectedDocumentIds)]
    .map((id) => byId.get(id))
    .filter(Boolean);
  assertPreviewReadLimits(selectedDocuments);

  const [sourceDocuments, metadata, requestType, foundationResult] = await Promise.all([
    Promise.all(selectedDocuments.map((document) => hydrateSelectedDocument(document, dependencies))),
    dependencies.loadCompilerMetadata(),
    dependencies.loadGrantRequestType(),
    dependencies.findFoundation(),
  ]);
  // The verified sizes, not the listing, must fit the read limits (an Office
  // file SharePoint rewrote during the read may have grown).
  assertPreviewReadLimits(sourceDocuments);
  const foundations = foundationResult.records || [];
  if (foundations.length !== 1 || foundations[0].name !== FOUNDATION_NAME) {
    throw previewError(
      `Expected exactly one active ${FOUNDATION_NAME} sandbox account.`,
      'test_request_foundation_unavailable',
      503,
    );
  }

  const compiled = compileBasicTestRequestPreview({
    filePolicy: TEST_REQUEST_PREVIEW_READ_LIMITS,
    metadata,
    requestId: dependencies.randomUUID(),
    requestType,
    runId: dependencies.randomUUID(),
    sourceDocuments: sourceDocuments.map(previewSourceDocument),
    sourceRequest: source,
    sourceRequestNumber: source.akoya_requestnum,
    testOrganizationId: foundations[0].accountid,
  }, {
    fiscalYear,
    meetingDate,
    recipe: 'basic',
    selectedDocumentIds,
    testLabel,
  });
  const externalBlockers = [
    {
      code: 'FILE_POLICY_APPROVAL_REQUIRED',
      field: 'filePolicy',
      detail: 'The copy executor file-count and byte limits have not been approved. Preview hashing limits are not an execution policy.',
      scope: 'files',
    },
    ...inventory.errors.map((error) => ({
      code: 'SOURCE_INVENTORY_INCOMPLETE',
      field: 'sourceDocuments',
      detail: error.code === 'SOURCE_BUCKET_TRUNCATED'
        ? `A ${error.source} SharePoint bucket exceeded the bounded inventory limit.`
        : `A ${error.source} SharePoint bucket could not be inventoried.`,
      scope: 'files',
    })),
  ];
  const preview = publicCompiledPreview(addBlockingConditions(compiled, externalBlockers));
  const selected = new Set(selectedDocumentIds);

  return {
    success: true,
    mode: 'read-only',
    executionEnabled: false,
    environment,
    source: sourceSummary(source),
    documents: inventory.documents.map((document) => ({
      ...publicDocument(document),
      selected: selected.has(document.id),
      previewOperation: selected.has(document.id)
        ? preview.preview.files.find((file) => file.source.id === document.id)?.operation || 'blocked'
        : 'omitted',
    })),
    filePolicy: {
      approved: false,
      previewReadLimits: TEST_REQUEST_PREVIEW_READ_LIMITS,
    },
    preview,
  };
}

export const TEST_REQUEST_ADMIN_PREVIEW_DEPENDENCIES = DEFAULT_DEPENDENCIES;

export function createStrictTestRequestSourceDependencies(dependencies = DEFAULT_DEPENDENCIES) {
  return Object.freeze({
    ...dependencies,
    getRequestSharePointBuckets: (requestId, requestNumber) => (
      dependencies.getRequestSharePointBuckets(requestId, requestNumber, {
        requireResolvedParents: true,
        requireCompleteResults: true,
      })
    ),
    // A root "folder not found" is accepted as an absent archive folder only
    // after a fresh (uncached) lookup confirms the library itself still exists.
    listFiles: async (library, folder, options) => {
      try {
        return await dependencies.listFiles(library, folder, options);
      } catch (error) {
        if (error?.code !== 'graph_folder_not_found') throw error;
        dependencies.clearGraphCaches();
        await dependencies.getDriveId(library);
        throw error;
      }
    },
  });
}

// Shared with the read-only source-bundle exporter
// (scripts/export-test-request-source-bundle.mjs), so the bundle classifies,
// bounds and hashes source documents exactly as the preview does.
export {
  assertPreviewReadLimits as assertTestRequestSourceReadLimits,
  discoverDocuments as discoverTestRequestSourceDocuments,
  hydrateSelectedDocument as hydrateTestRequestSourceDocument,
};
