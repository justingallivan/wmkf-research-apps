/**
 * Pure, non-writing file-plan compiler for the Basic Test Request recipe.
 *
 * The first argument contains only trusted server-side discovery/configuration;
 * the second contains only browser-selected source IDs. Blocked previews remain
 * visible through previewFiles, while plannedFiles is empty on any blocker.
 * This module performs no Graph, Dataverse, Blob, database, or provider work
 * and never claims that a plan is execution-ready.
 */

import {
  acceptedProposalBibliographyFilenames,
  acceptedProposalNarrativeFilenames,
  expectedProposalBibliographyFilename,
  expectedProposalNarrativeFilename,
  expectedReviewerProposalFilename,
} from '../../utils/proposal-document-names.js';

const PHASE_I_FOLDER = 'Phase I';
const PHASE_II_FOLDER = 'Phase II';
const AI_MATERIALS_FOLDER = 'AI Materials';
const REVIEWER_MATERIALS_FOLDER = 'Reviewer Materials';
const SUBMISSION_DOCUMENTS_FOLDER = 'Submission-Documents';

// Destination layout for J27 and later cycles (owner, 2026-11-14): the
// narrative and bibliography land in `Submission-Documents` under their J27
// names, where the request page and governed readers look for a
// single-submission cycle (lib/services/workbench-proposal-documents.js).
// The value matches SINGLE_SUBMISSION_LAYOUT in
// shared/config/workbenchProposalDocuments.js. It is bound into the run
// manifest when the run is prepared and never inferred on resume.
export const SINGLE_SUBMISSION_DOCUMENT_LAYOUT = 'single-submission';

const PHASE_I_KINDS = Object.freeze({
  projectDescription: Object.freeze({ folder: PHASE_I_FOLDER, filename: 'ProjectDescription.pdf' }),
  biosketches: Object.freeze({ folder: PHASE_I_FOLDER, filename: 'Biosketches.pdf' }),
  projectBudget: Object.freeze({ folder: PHASE_I_FOLDER, filename: 'ProjectBudget.pdf' }),
  projectBudgetSpreadsheet: Object.freeze({ folder: PHASE_I_FOLDER, filename: 'Project Budget spreadsheet.xlsx' }),
});

// Numbered proposal PDFs are copied byte-for-byte and renamed to the destination
// request number (owner decision 2026-09-23; the number is not written inside
// these PDFs, and a future mismatch is acceptable for test fixtures).
const GENERATED_KINDS = Object.freeze({
  reviewerProposal: Object.freeze({
    folder: REVIEWER_MATERIALS_FOLDER,
    filename: expectedReviewerProposalFilename,
    filenameTemplate: 'Proposal_{new-request-number}.pdf',
  }),
  proposalNarrative: Object.freeze({
    folder: AI_MATERIALS_FOLDER,
    filename: expectedProposalNarrativeFilename,
    filenameTemplate: 'ProposalNarrative_{new-request-number}.pdf',
  }),
  proposalBibliography: Object.freeze({
    folder: AI_MATERIALS_FOLDER,
    filename: expectedProposalBibliographyFilename,
    filenameTemplate: 'ProposalBibliography_{new-request-number}.pdf',
  }),
});

const SINGLE_SUBMISSION_DESTINATIONS = Object.freeze({
  proposalNarrative: Object.freeze({
    folder: SUBMISSION_DOCUMENTS_FOLDER,
    filename: (requestNumber) => acceptedProposalNarrativeFilenames(requestNumber)[1] ?? null,
    filenameTemplate: 'Project-Narrative_{new-request-number}.pdf',
  }),
  proposalBibliography: Object.freeze({
    folder: SUBMISSION_DOCUMENTS_FOLDER,
    filename: (requestNumber) => acceptedProposalBibliographyFilenames(requestNumber)[1] ?? null,
    filenameTemplate: 'Bibliography_{new-request-number}.pdf',
  }),
});

function generatedDestination(kind, layout) {
  if (layout === SINGLE_SUBMISSION_DOCUMENT_LAYOUT && SINGLE_SUBMISSION_DESTINATIONS[kind]) {
    return SINGLE_SUBMISSION_DESTINATIONS[kind];
  }
  return GENERATED_KINDS[kind];
}

// J27 intake files (current copy policy only, `intakeLayout`; owner,
// 2026-12-03): what Connor's intake writes and the app reads for a
// single-submission request (lib/services/workbench-proposal-documents.js).
// Each comes from the source's own `Submission-Documents` file and lands under
// the destination number. The staff version sits at the request-folder root
// (ROOT_FOLDER) and is renamed `TEST_Staff-Version_<n>.pdf`; the app matches
// any `<prefix>_Staff-Version_<n>.pdf` there.
const ROOT_FOLDER = '';
const IMAGE_EXTENSIONS = Object.freeze({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' });
const INTAKE_KINDS = Object.freeze({
  otherSupport: Object.freeze({ type: 'Other-Support' }),
  collaborationLetters: Object.freeze({ type: 'Collaboration-Letters' }),
  graphicalAbstract: Object.freeze({ type: 'Graphical-Abstract', image: true }),
  staffVersion: Object.freeze({ root: true }),
});
// Under the J27 layout these pre-J27 files have no place and are not copied.
const OMITTED_IN_SINGLE_SUBMISSION = new Set(['projectDescription', 'projectBudget', 'projectBudgetSpreadsheet']);
// The MIME type each kind may have under the current policy, so an image MIME
// type is never accepted for a PDF destination (or the reverse).
const KIND_MIME_TYPES = Object.freeze({
  projectBudgetSpreadsheet: Object.freeze(['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']),
  graphicalAbstract: Object.freeze(['image/png', 'image/jpeg']),
});
const PDF_ONLY = Object.freeze(['application/pdf']);

function imageExtension(name) {
  const match = /\.([A-Za-z]{3,4})$/.exec(String(name || ''));
  const extension = match?.[1]?.toLowerCase();
  return extension && IMAGE_EXTENSIONS[extension] ? extension : null;
}

/** Whether a source document is the J27 intake file of its kind for this source number. */
function matchesIntakeSource(document, sourceRequestNumber) {
  const number = String(sourceRequestNumber ?? '').trim();
  if (!SAFE_REQUEST_NUMBER.test(number)) return false;
  const name = String(document.name || '');
  if (document.kind === 'staffVersion') {
    // At the root of the source's request folder (a top-level folder of the
    // library named for the source number), as the export discovers it.
    const suffix = `_staff-version_${number}.pdf`;
    const segments = String(document.folder || '').split('/').filter(Boolean);
    return segments.length === 1 && segments[0].startsWith(`${number}_`)
      && name.length > suffix.length && name.toLowerCase().endsWith(suffix);
  }
  if (!folderEndsWith(document.folder, SUBMISSION_DOCUMENTS_FOLDER)) return false;
  if (document.kind === 'proposalNarrative') return name === acceptedProposalNarrativeFilenames(number)[1];
  if (document.kind === 'proposalBibliography') return name === acceptedProposalBibliographyFilenames(number)[1];
  if (document.kind === 'biosketches') return name === `Biosketches_${number}.pdf`;
  const intake = INTAKE_KINDS[document.kind];
  if (!intake?.type) return false;
  if (intake.image) {
    const extension = imageExtension(name);
    return Boolean(extension) && name === `${intake.type}_${number}.${name.slice(-extension.length)}`;
  }
  return name === `${intake.type}_${number}.pdf`;
}

/**
 * Destination of a document under the current policy, or `{ omitted: true }`
 * when the layout has no place for it. Null when unresolvable.
 */
function intakeDestination(document, destinationRequestNumber, layout) {
  const single = layout === SINGLE_SUBMISSION_DOCUMENT_LAYOUT;
  if (single && OMITTED_IN_SINGLE_SUBMISSION.has(document.kind)) return { omitted: true };
  const intake = INTAKE_KINDS[document.kind];
  if (!single && intake) return { omitted: true };
  if (!intake && !(single && document.kind === 'biosketches')) return undefined;
  const number = destinationRequestNumber == null ? null : String(destinationRequestNumber).trim();
  if (number != null && !SAFE_REQUEST_NUMBER.test(number)) return null;
  if (document.kind === 'staffVersion') {
    return {
      folder: ROOT_FOLDER,
      filename: number ? `TEST_Staff-Version_${number}.pdf` : null,
      filenameTemplate: number ? null : 'TEST_Staff-Version_{new-request-number}.pdf',
    };
  }
  const type = document.kind === 'biosketches' ? 'Biosketches' : intake.type;
  const extension = intake?.image ? imageExtension(document.name) : 'pdf';
  if (!extension) return null;
  return {
    folder: SUBMISSION_DOCUMENTS_FOLDER,
    filename: number ? `${type}_${number}.${extension}` : null,
    filenameTemplate: number ? null : `${type}_{new-request-number}.${extension}`,
  };
}

const DOCUMENT_KINDS = new Set([...Object.keys(PHASE_I_KINDS), ...Object.keys(GENERATED_KINDS)]);
const INTAKE_DOCUMENT_KINDS = new Set([...DOCUMENT_KINDS, ...Object.keys(INTAKE_KINDS)]);
const TRUSTED_INPUT_KEYS = new Set([
  'destinationLayout',
  'intakeLayout',
  'destinationRequestNumber',
  'filePolicy',
  'sourceDocuments',
  'sourceRequestNumber',
]);
const SELECTION_INPUT_KEYS = new Set(['selectedDocumentIds']);
const DOCUMENT_KEYS = new Set([
  'contentHash',
  'eTag',
  'folder',
  'id',
  'kind',
  'library',
  'mimeType',
  'name',
  'size',
  'versionId',
]);
const POLICY_KEYS = new Set(['allowedMimeTypes', 'maxFileBytes', 'maxFiles', 'maxTotalBytes']);
const SHA256 = /^[a-f0-9]{64}$/i;
const SAFE_REQUEST_NUMBER = /^[A-Za-z0-9-]{1,80}$/;

function blocker(code, field, detail) {
  return { code, ...(field ? { field } : {}), detail };
}

function folderEndsWith(folder, expected) {
  const segments = String(folder || '').split('/').filter(Boolean);
  return segments.at(-1)?.toLowerCase() === expected.toLowerCase();
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function validateFilePolicy(filePolicy, blockers) {
  if (!filePolicy || typeof filePolicy !== 'object' || Array.isArray(filePolicy)) {
    blockers.push(blocker('FILE_POLICY_UNKNOWN', 'filePolicy', 'Trusted server file policy is required.'));
    return null;
  }
  for (const key of Object.keys(filePolicy)) {
    if (!POLICY_KEYS.has(key)) blockers.push(blocker('FILE_POLICY_INVALID', key, 'Unknown file policy key.'));
  }
  for (const key of ['maxFiles', 'maxFileBytes', 'maxTotalBytes']) {
    if (!positiveInteger(filePolicy[key])) {
      blockers.push(blocker('FILE_POLICY_INVALID', key, 'File policy limits must be positive safe integers.'));
    }
  }
  if (!Array.isArray(filePolicy.allowedMimeTypes)
      || filePolicy.allowedMimeTypes.length < 1
      || filePolicy.allowedMimeTypes.some(type => typeof type !== 'string' || type.trim() !== type || !type)) {
    blockers.push(blocker('FILE_POLICY_INVALID', 'allowedMimeTypes', 'At least one normalized MIME type is required.'));
  }
  return blockers.some(item => item.code === 'FILE_POLICY_INVALID' || item.code === 'FILE_POLICY_UNKNOWN')
    ? null
    : {
      ...filePolicy,
      allowedMimeTypes: new Set(filePolicy.allowedMimeTypes),
    };
}

function validateDocumentShape(document, index, blockers, kinds = DOCUMENT_KINDS) {
  const field = `sourceDocuments[${index}]`;
  if (!document || typeof document !== 'object' || Array.isArray(document)) {
    blockers.push(blocker('SOURCE_DOCUMENT_INVALID', field, 'Source document must be an object.'));
    return false;
  }
  for (const key of Object.keys(document)) {
    if (!DOCUMENT_KEYS.has(key)) blockers.push(blocker('SOURCE_DOCUMENT_INVALID', `${field}.${key}`, 'Unknown source document key.'));
  }
  const strings = ['id', 'eTag', 'library', 'folder', 'name', 'mimeType'];
  for (const key of strings) {
    if (typeof document[key] !== 'string' || !document[key]) {
      blockers.push(blocker('SOURCE_DOCUMENT_INVALID', `${field}.${key}`, 'A non-empty string is required.'));
    }
  }
  if (!kinds.has(document.kind)) {
    blockers.push(blocker('SOURCE_DOCUMENT_KIND_UNSUPPORTED', `${field}.kind`, 'Document kind is not allowlisted.'));
  }
  if (!Number.isSafeInteger(document.size) || document.size < 0) {
    blockers.push(blocker('SOURCE_DOCUMENT_INVALID', `${field}.size`, 'Size must be a non-negative safe integer.'));
  }
  if (typeof document.contentHash !== 'string' || !SHA256.test(document.contentHash)) {
    blockers.push(blocker('SOURCE_DOCUMENT_INVALID', `${field}.contentHash`, 'A SHA-256 content hash is required.'));
  }
  if (document.versionId != null
      && (typeof document.versionId !== 'string' || !document.versionId)) {
    blockers.push(blocker('SOURCE_DOCUMENT_INVALID', `${field}.versionId`, 'Version ID must be null or a non-empty string.'));
  }
  return !blockers.some(item => item.field?.startsWith(field));
}

// The applicant's original narrative and bibliography in the source Request's
// `Phase II` folder (owner, 2026-11-15): many `AI Materials` copies are broken,
// so these are the preferred source. Copied to the same destinations as the
// `AI Materials` copies; the lookup prefers them when both are present.
export const PHASE_II_SOURCES = Object.freeze({
  proposalNarrative: Object.freeze({ folder: PHASE_II_FOLDER, filename: 'Project Narrative.pdf' }),
  proposalBibliography: Object.freeze({ folder: PHASE_II_FOLDER, filename: 'Bibliography.pdf' }),
});

function expectedSources(document, sourceRequestNumber) {
  const phase = PHASE_I_KINDS[document.kind];
  if (phase) return [phase];
  const generated = GENERATED_KINDS[document.kind];
  if (!generated) return [];
  return [
    { folder: generated.folder, filename: generated.filename(sourceRequestNumber) },
    ...(PHASE_II_SOURCES[document.kind] ? [PHASE_II_SOURCES[document.kind]] : []),
  ];
}

function resolveTestRequestDocumentDestination(kind, destinationRequestNumber, layout) {
  const phase = PHASE_I_KINDS[kind];
  if (phase) return { ...phase };
  const generated = generatedDestination(kind, layout);
  if (!generated) return null;
  const normalized = String(destinationRequestNumber ?? '').trim();
  if (!SAFE_REQUEST_NUMBER.test(normalized)) return null;
  const filename = generated.filename(normalized);
  return filename ? { folder: generated.folder, filename } : null;
}

function destinationPreview(kind, destinationRequestNumber, layout) {
  const phase = PHASE_I_KINDS[kind];
  if (phase) return { ...phase, filenameTemplate: null };
  const generated = generatedDestination(kind, layout);
  if (!generated) return null;
  if (destinationRequestNumber == null) {
    return {
      folder: generated.folder,
      filename: null,
      filenameTemplate: generated.filenameTemplate,
    };
  }
  const resolved = resolveTestRequestDocumentDestination(kind, destinationRequestNumber, layout);
  return resolved ? { ...resolved, filenameTemplate: null } : null;
}

export function compileBasicCloneFilePlan(trustedInput = {}, selectionInput = {}) {
  const blockers = [];
  if (!trustedInput || typeof trustedInput !== 'object' || Array.isArray(trustedInput)) {
    return {
      blockers: [blocker('FILE_PLAN_TRUSTED_INPUT_INVALID', null, 'Trusted file-plan input must be an object.')],
      disclosures: [],
      executionReady: false,
      planReady: false,
      plannedFiles: [],
      previewFiles: [],
    };
  }
  if (!selectionInput || typeof selectionInput !== 'object' || Array.isArray(selectionInput)) {
    return {
      blockers: [blocker('FILE_SELECTION_INPUT_INVALID', null, 'Browser file selection input must be an object.')],
      disclosures: [],
      executionReady: false,
      planReady: false,
      plannedFiles: [],
      previewFiles: [],
    };
  }
  for (const key of Object.keys(trustedInput)) {
    if (!TRUSTED_INPUT_KEYS.has(key)) {
      blockers.push(blocker('FILE_PLAN_TRUSTED_INPUT_INVALID', key, 'Unknown trusted file-plan input key.'));
    }
  }
  for (const key of Object.keys(selectionInput)) {
    if (!SELECTION_INPUT_KEYS.has(key)) {
      blockers.push(blocker('FILE_SELECTION_INPUT_INVALID', key, 'Unknown browser selection input key.'));
    }
  }

  const policy = validateFilePolicy(trustedInput.filePolicy, blockers);
  if (!Array.isArray(trustedInput.sourceDocuments)) {
    blockers.push(blocker('FILE_PLAN_INPUT_INVALID', 'sourceDocuments', 'Trusted source document inventory is required.'));
  }
  if (!Array.isArray(selectionInput.selectedDocumentIds)) {
    blockers.push(blocker('FILE_SELECTION_INPUT_INVALID', 'selectedDocumentIds', 'Selected document IDs must be an array.'));
  }
  if (trustedInput.destinationRequestNumber != null
      && !SAFE_REQUEST_NUMBER.test(String(trustedInput.destinationRequestNumber).trim())) {
    blockers.push(blocker('DESTINATION_REQUEST_NUMBER_INVALID', 'destinationRequestNumber', 'Destination request number is unsafe.'));
  }
  if (trustedInput.destinationLayout != null
      && trustedInput.destinationLayout !== SINGLE_SUBMISSION_DOCUMENT_LAYOUT) {
    blockers.push(blocker('DESTINATION_LAYOUT_INVALID', 'destinationLayout', 'Unknown destination document layout.'));
  }
  if (trustedInput.intakeLayout != null && trustedInput.intakeLayout !== true) {
    blockers.push(blocker('FILE_PLAN_TRUSTED_INPUT_INVALID', 'intakeLayout', 'intakeLayout must be true when set.'));
  }
  const intakeLayout = trustedInput.intakeLayout === true;

  const documents = Array.isArray(trustedInput.sourceDocuments) ? trustedInput.sourceDocuments : [];
  const selectedIds = Array.isArray(selectionInput.selectedDocumentIds) ? selectionInput.selectedDocumentIds : [];
  const inventory = new Map();
  documents.forEach((document, index) => {
    if (!validateDocumentShape(document, index, blockers, intakeLayout ? INTAKE_DOCUMENT_KINDS : DOCUMENT_KINDS)) return;
    if (inventory.has(document.id)) {
      blockers.push(blocker('SOURCE_DOCUMENT_DUPLICATE', 'sourceDocuments', `Duplicate source document ID: ${document.id}.`));
      return;
    }
    inventory.set(document.id, document);
  });

  const selected = new Set();
  for (const [index, id] of selectedIds.entries()) {
    if (typeof id !== 'string' || !id) {
      blockers.push(blocker('FILE_SELECTION_INVALID', `selectedDocumentIds[${index}]`, 'Selected document ID must be a non-empty string.'));
      continue;
    } else if (selected.has(id)) {
      blockers.push(blocker('FILE_SELECTION_DUPLICATE', 'selectedDocumentIds', `Document selected more than once: ${id}.`));
      continue;
    } else if (!inventory.has(id)) {
      blockers.push(blocker('FILE_SELECTION_UNKNOWN', 'selectedDocumentIds', `Selected document is not in the trusted inventory: ${id}.`));
      continue;
    }
    selected.add(id);
  }

  if (policy && selectedIds.length > policy.maxFiles) {
    blockers.push(blocker('FILE_COUNT_EXCEEDED', 'selectedDocumentIds', `Selection exceeds the configured ${policy.maxFiles}-file limit.`));
  }

  let totalBytes = 0;
  const candidateFiles = [];
  const previewFiles = [];
  const omittedFiles = [];
  for (const id of [...selected].sort()) {
    const document = inventory.get(id);
    if (!document) continue;
    if (GENERATED_KINDS[document.kind]
        && !SAFE_REQUEST_NUMBER.test(String(trustedInput.sourceRequestNumber ?? '').trim())) {
      blockers.push(blocker('SOURCE_REQUEST_NUMBER_INVALID', 'sourceRequestNumber', 'A safe source request number is required for generated documents.'));
      continue;
    }
    const matchesSource = expectedSources(document, trustedInput.sourceRequestNumber).some((expected) => (
      expected?.filename && document.name === expected.filename && folderEndsWith(document.folder, expected.folder)
    )) || (intakeLayout && matchesIntakeSource(document, trustedInput.sourceRequestNumber));
    if (!matchesSource) {
      blockers.push(blocker('SOURCE_DOCUMENT_MISMATCH', id, 'Source filename/folder does not match its allowlisted document kind.'));
      continue;
    }
    let policyRejected = false;
    if (policy) {
      if (document.size > policy.maxFileBytes) {
        blockers.push(blocker('FILE_SIZE_EXCEEDED', id, 'Source document exceeds the configured per-file limit.'));
        policyRejected = true;
      }
      if (!policy.allowedMimeTypes.has(document.mimeType)) {
        blockers.push(blocker('FILE_TYPE_UNSUPPORTED', id, 'Source document MIME type is not allowlisted.'));
        policyRejected = true;
      }
    }
    if (intakeLayout) {
      const kindTypes = KIND_MIME_TYPES[document.kind] || PDF_ONLY;
      const extension = imageExtension(document.name);
      if (!kindTypes.includes(document.mimeType)
          || (extension && IMAGE_EXTENSIONS[extension] !== document.mimeType)) {
        blockers.push(blocker('FILE_TYPE_UNSUPPORTED', id, 'Source document MIME type does not match its document kind.'));
        policyRejected = true;
      }
    }
    totalBytes += document.size;
    const source = {
      contentHash: document.contentHash,
      eTag: document.eTag,
      folder: document.folder,
      id: document.id,
      library: document.library,
      mimeType: document.mimeType,
      name: document.name,
      size: document.size,
      versionId: document.versionId,
    };
    const intakeTarget = intakeLayout
      ? intakeDestination(document, trustedInput.destinationRequestNumber, trustedInput.destinationLayout ?? null)
      : undefined;
    if (intakeTarget?.omitted) {
      if (!policyRejected) omittedFiles.push({ source, kind: document.kind, operation: 'omit' });
      previewFiles.push({ source, destination: null, kind: document.kind, operation: policyRejected ? 'blocked' : 'omit' });
      continue;
    }
    if (intakeTarget === null) {
      blockers.push(blocker('DESTINATION_UNRESOLVED', id, 'Destination could not be resolved for this document.'));
      continue;
    }
    const destination = intakeTarget ?? destinationPreview(
      document.kind,
      trustedInput.destinationRequestNumber,
      trustedInput.destinationLayout ?? null,
    );
    previewFiles.push({
      source,
      destination,
      kind: document.kind,
      operation: policyRejected ? 'blocked' : 'would-copy',
    });
    if (policyRejected) continue;
    candidateFiles.push({
      source: {
        ...source,
      },
      destination: { ...destination },
      kind: document.kind,
      operation: 'copy',
    });
  }
  if (policy && totalBytes > policy.maxTotalBytes) {
    blockers.push(blocker('FILE_TOTAL_SIZE_EXCEEDED', 'selectedDocumentIds', 'Selection exceeds the configured total-byte limit.'));
  }

  const destinationOwners = new Map();
  for (const file of previewFiles) {
    // Before the destination number exists, a numbered PDF has only its
    // template; the template stands for its future pathname, so it collides too.
    const destinationName = file.destination?.filename || file.destination?.filenameTemplate;
    // The request-folder root is the empty folder (staff version) and collides too.
    if (typeof file.destination?.folder !== 'string' || !destinationName) continue;
    if (!file.destination.folder && file.kind !== 'staffVersion') continue;
    const key = `${file.destination.folder}\u0000${destinationName}`.toLowerCase();
    const prior = destinationOwners.get(key);
    if (prior && prior !== file.source.id) {
      blockers.push(blocker(
        'DESTINATION_COLLISION',
        'selectedDocumentIds',
        `Multiple selected documents resolve to ${file.destination.folder}/${destinationName}.`,
      ));
    } else {
      destinationOwners.set(key, file.source.id);
    }
  }

  const safePreviewFiles = blockers.length
    ? previewFiles.map(file => file.operation === 'would-copy'
      ? { ...file, operation: 'blocked' }
      : file)
    : previewFiles;

  return {
    blockers,
    disclosures: selectedIds.length ? [
      'Selected source files may contain real names or confidential information; cloning does not anonymize their contents.',
      'The source versions and SHA-256 hashes must be revalidated before any copy begins.',
    ] : [],
    executionReady: false,
    planReady: blockers.length === 0,
    plannedFiles: blockers.length === 0 ? candidateFiles : [],
    omittedFiles: blockers.length === 0 ? omittedFiles : [],
    previewFiles: safePreviewFiles,
  };
}

export const TEST_REQUEST_DOCUMENT_KINDS = Object.freeze({
  ...Object.fromEntries(Object.keys(PHASE_I_KINDS).map(key => [key, key])),
  ...Object.fromEntries(Object.keys(GENERATED_KINDS).map(key => [key, key])),
  ...Object.fromEntries(Object.keys(INTAKE_KINDS).map(key => [key, key])),
});
