import { externalPresentationRows, requireUnchangedPresentationPolicy, approvedMemberBytesMatch } from '../post-presentation-materials/edition-reader.js';
/**
 * Read model for the external deliberation briefing page
 * (docs/DELIBERATION_BRIEFING_PAGE_PLAN.md §2.1, §2.3).
 *
 * Everything here is resolved server-side from the verified token's request:
 *   - header: applicant, lead PI, and lead PD from the request's live lookup
 *     annotations;
 *   - writeup: the frozen DOCX snapshot pinned on the latest distribution
 *     attempt Dynamics accepted for transport (exact version, write-once item,
 *     bytes re-hashed against the ledger on every download); the companion PDF
 *     is not exposed on the briefing page;
 *   - reviews: every selected suggestion with a received review (D14), with
 *     the reviewer's name and affiliation (D13), the answer snapshot, and the
 *     uploaded PDF when one exists (generated DOCX copies are not exposed);
 *   - proposal: the same file external reviewers receive,
 *     `Reviewer Materials/Proposal_{Request#}.pdf` (owner 2026-09-10; it was
 *     the AI Materials narrative before), resolved by governed path at request
 *     time across the request's SharePoint buckets;
 *   - materials (owner 2026-09-10, S503): the request's Ready applicant slides,
 *     other applicant materials, visit recording, transcript, and transcript
 *     summary, resolved live from the request-document registry (the writeup
 *     itself is served from the ledger above, never as a material); files over
 *     MAX_MATERIAL_BYTES are listed but not served;
 *   - session / site visit: live dates, or "not yet scheduled".
 *
 * The context never carries a SharePoint URL, drive id, item id, or folder.
 * `resolveBriefingMember` maps a bounded member id back onto this model and
 * refuses anything else before any Graph call.
 */
import { createHash } from 'node:crypto';
import { GraphService } from '../graph-service';
import { ServiceHttpError } from '../service-http-error';
import { isGuid } from '../../utils/guid.js';
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request.js';
import * as accountAdapter from '../../dataverse/adapters/account.js';
import * as suggestionAdapter from '../../dataverse/adapters/reviewer-suggestion.js';
import * as potentialReviewerAdapter from '../../dataverse/adapters/potential-reviewer.js';
import { getWriteupRoster } from '../review-manager/reviewers-service.js';
import * as siteVisitAdapter from '../../dataverse/adapters/site-visit.js';
import * as requestDocumentAdapter from '../../dataverse/adapters/request-document.js';
import {
  REQUEST_DOCUMENT_ARTIFACT_LABEL,
  REQUEST_DOCUMENT_ARTIFACT_TYPE,
  REQUEST_DOCUMENT_LIFECYCLE_STATE,
  REQUEST_DOCUMENT_OPERATION_STATUS,
  PRE_SITE_DISTRIBUTION_CONTRACT,
  isPreSiteDistributionSnapshot,
} from '../../../shared/config/requestDocument.js';
import { fetchAnswersBySuggestion } from '../review-answers';
import { loadSharedConsultantFeedbackForBriefing, isSharedActiveFeedbackAttachment } from '../consultant-feedback-service';
import { downloadReview } from '../review-manager/download-review-service';
import { expectedReviewerProposalFilename, getReviewerMaterialFolders } from '../../external/reviewer-materials.js';
import { getRequestSharePointBuckets } from '../../utils/sharepoint-buckets';
import { getLatestSentAttempt, recordReviewBundleRebuilt } from '../pre-site-visit/distribution-store';
import { hashGovernedDocxContent } from '../documents/governed-docx-hash.js';
import { selectActiveSiteVisit } from './site-visit-selection';
import { getDeliberationSessionForRequest } from './session-reader';
import { retainReviewBundle } from '../pre-site-visit/distribution-service';
import { reviewSetFingerprint } from '../pre-site-visit/review-bundle-service';
import {
  isPostPresentationMaterialsRequestAllowed,
  isPostPresentationMaterialsSchemaReady,
} from '../../utils/post-presentation-materials-readiness.js';
import {
  materialBacking,
  projectPostPresentationMaterials,
} from '../post-presentation-materials/material-model.js';
import { bindPresentationTranscript, bindTranscriptSummary } from '../post-presentation-materials/presentation-transcript-binding.js';
import { bindPresentationVideo } from '../post-presentation-materials/presentation-video-binding.js';

const REQUEST_SELECT = [
  'akoya_requestid',
  'akoya_requestnum',
  'akoya_title',
  '_akoya_applicantid_value',
  '_wmkf_projectleader_value',
  '_wmkf_programdirector_value',
];
const PERSON_SELECT = ['wmkf_potentialreviewersid', 'wmkf_name', 'wmkf_organizationname', 'wmkf_primaryaffiliation'];

export const BRIEFING_MEMBER = Object.freeze({
  WRITEUP_DOCX: 'writeup-docx',
  PROPOSAL: 'proposal',
  REVIEW_BUNDLE: 'review-bundle',
});
const REVIEW_MEMBER_PREFIX = 'review:';
const MATERIAL_MEMBER_PREFIX = 'material:';
const FEEDBACK_MEMBER_PREFIX = 'feedback:';
// The writeup is deliberately absent: it is served from the distribution
// ledger's pinned snapshot, never from the live registry row.
const MATERIAL_TYPES = new Set([
  REQUEST_DOCUMENT_ARTIFACT_TYPE.APPLICANT_SLIDES,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.OTHER_APPLICANT_MATERIALS,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT_SUMMARY,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_VIDEO,
]);
// The ONLY post-presentation types an outside page may serve. The full
// TRANSCRIPT and the RECORDING contain the staff discussion held after the
// applicants leave, so they are never served here (plan section 2.1).
const OUTSIDE_POST_PRESENTATION_TYPES = Object.freeze(new Set([
  REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT_SUMMARY,
  // Only when bindPresentationVideo proves it current (listing and open).
  REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_VIDEO,
]));
const APPLICANT_MATERIAL_TYPES = new Set([
  REQUEST_DOCUMENT_ARTIFACT_TYPE.APPLICANT_SLIDES,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.OTHER_APPLICANT_MATERIALS,
]);
const POST_PRESENTATION_PRODUCER = 'meeting-tracker-post-presentation';
const TRANSCRIPT_MEDIA_TYPES = new Map([
  ['text/vtt', '.vtt'],
  ['text/plain', '.txt'],
  ['application/pdf', '.pdf'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
]);
// MP4 is accepted for the Presentation Video only.
const VIDEO_MEDIA_TYPES = new Map([['video/mp4', '.mp4']]);
const isVideoRow = (row) => Number(row?.wmkf_artifacttype) === REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_VIDEO;
// The document route buffers the file in the function (responseLimit 60mb);
// a visit recording can be far larger, so it is listed with its size but not
// served. Owner can raise this once streaming exists.
export const MAX_MATERIAL_BYTES = 50 * 1024 * 1024;

const DEFAULT_DEPENDENCIES = Object.freeze({
  getRequest: (requestId) => grantRequestAdapter.getById(requestId, { select: REQUEST_SELECT }),
  getAccount: (accountId) => accountAdapter.getById(accountId, { select: 'name,akoya_aka' }),
  findSuggestions: (requestId) => suggestionAdapter.findByRequest(requestId, { selectedOnly: true, requireComplete: true }),
  getPerson: (personId) => potentialReviewerAdapter.getByIdWithSelect(personId, { select: PERSON_SELECT }),
  // Plan §11 (Step C2 round 2, Codex finding 2): the SAME producer prepare
  // uses for `envelope.reviews`, so the rebuild's live-set fingerprint can
  // never diverge from prepare's over how a reviewer's identity is derived.
  getWriteupRoster: (requestId) => getWriteupRoster({ requestId }),
  fetchAnswers: fetchAnswersBySuggestion,
  findActiveSiteVisit: async (requestId) => {
    const { records } = await siteVisitAdapter.findActiveByRequest(requestId);
    return selectActiveSiteVisit(records);
  },
  getSession: getDeliberationSessionForRequest,
  getLatestAttempt: getLatestSentAttempt,
  findDocuments: (requestId) => requestDocumentAdapter.findByRequest(requestId, { includeMeetingTranscriptBundle: true }),
  getSharePointBuckets: getRequestSharePointBuckets,
  getFileMetadataByPath: (...args) => GraphService.getFileMetadataByPath(...args),
  downloadFile: (...args) => GraphService.downloadFile(...args),
  downloadReview,
  loadConsultantFeedback: loadSharedConsultantFeedbackForBriefing,
  isFeedbackAttachment: isSharedActiveFeedbackAttachment,
  findDocumentById: (id) => requestDocumentAdapter.findByIds([id]),
  // Governed Word content hash (every `word/` part, relationships
  // canonicalised) — the same producer prepare stores as the snapshot
  // registry row's `wmkf_contenthash`.
  hashDocx: hashGovernedDocxContent,
  // Plan §11 (Step C2): the on-demand rebuild shares the exact prepare-time
  // assembly/retention helper (no second Graph/pdf-lib implementation).
  // `undefined` for `dependencies` lets `retainReviewBundle` fall through to
  // its own real DEFAULT_DEPENDENCIES (live GraphService/adapters). The
  // rebuild is attributed to the staff member who shared (the sent
  // attempt's `acting_user_system_id`, resolved by the caller below) —
  // never unattributed, same REQUIRED actor policy as every other write on
  // this seam.
  retainReviewBundle: (spec, actingUserSystemId) => retainReviewBundle(spec, undefined, actingUserSystemId),
  recordReviewBundleRebuilt,
  presentationSchemaReady: isPostPresentationMaterialsSchemaReady,
  presentationRequestAllowed: isPostPresentationMaterialsRequestAllowed,
  resolveMediaDownloadUrl: (driveId, itemId) => GraphService.resolveMediaDownloadUrl(driveId, itemId),
});

function notFound(message = 'not found') {
  return new ServiceHttpError(message, { httpStatus: 404, body: { ok: false, reason: 'not_found' } });
}

function personName(suggestion, person) {
  const first = String(suggestion.wmkf_reviewerfirstname || '').trim();
  const last = String(suggestion.wmkf_reviewerlastname || '').trim();
  const joined = [first, last].filter(Boolean).join(' ');
  return joined || person?.wmkf_name || 'Reviewer';
}

function personAffiliation(suggestion, person) {
  return suggestion.wmkf_revieweraffiliation
    || person?.wmkf_primaryaffiliation
    || person?.wmkf_organizationname
    || null;
}

function isPdfFilename(value) {
  return typeof value === 'string' && /\.pdf$/i.test(value.trim());
}

function hasPdfHeader(buffer) {
  return Buffer.isBuffer(buffer) && buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'));
}

function isoOrNull(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

async function loadHeader(requestId, dependencies) {
  let request;
  try {
    request = await dependencies.getRequest(requestId);
  } catch (e) {
    if (e?.status === 404 || /Get record failed \(404\)/.test(e?.message || '')) throw notFound();
    throw e;
  }
  if (!request || String(request.akoya_requestid).toLowerCase() !== requestId.toLowerCase()) throw notFound();
  let institution = request['_akoya_applicantid_value_formatted'] || null;
  if (request._akoya_applicantid_value) {
    try {
      const account = await dependencies.getAccount(request._akoya_applicantid_value);
      // The AKA first (owner rule, 2026-12-19), then the formal name.
      institution = String(account?.akoya_aka || '').trim() || account?.name || institution;
    } catch {
      // keep the annotation name; institution is a label, not an access decision
    }
  }
  return { request, institution };
}

async function loadReviews(requestId, dependencies) {
  const rows = await dependencies.findSuggestions(requestId);
  const received = (rows || []).filter((row) => Boolean(row.wmkf_reviewreceivedat));
  const answersBySuggestion = await dependencies.fetchAnswers(received.map((row) => row.wmkf_appreviewersuggestionid));
  const reviews = [];
  for (const row of received) {
    let person = null;
    if (row._wmkf_potentialreviewer_value) {
      try {
        person = await dependencies.getPerson(row._wmkf_potentialreviewer_value);
      } catch {
        person = null;
      }
    }
    reviews.push({
      id: row.wmkf_appreviewersuggestionid,
      reviewerName: personName(row, person),
      affiliation: personAffiliation(row, person),
      receivedAt: isoOrNull(row.wmkf_reviewreceivedat),
      answers: (answersBySuggestion[row.wmkf_appreviewersuggestionid] || []).map((answer) => ({
        questionText: answer.questionText,
        questionType: answer.questionType,
        answerText: answer.answerText,
        answerHtml: answer.answerHtml,
      })),
      file: row.wmkf_reviewsharepointfolder && isPdfFilename(row.wmkf_reviewfilename)
        ? { member: `${REVIEW_MEMBER_PREFIX}${row.wmkf_appreviewersuggestionid}`, filename: row.wmkf_reviewfilename }
        : null,
    });
  }
  reviews.sort((a, b) => String(a.receivedAt || '').localeCompare(String(b.receivedAt || '')));
  return reviews;
}

function sameId(left, right) {
  return String(left || '').toLowerCase() === String(right || '').toLowerCase();
}

function eligibleMaterialRow(row, requestId) {
  return sameId(row?._wmkf_request_value, requestId)
    && MATERIAL_TYPES.has(row?.wmkf_artifacttype)
    && row.wmkf_operationstatus === REQUEST_DOCUMENT_OPERATION_STATUS.READY
    && row.wmkf_lifecyclestate !== REQUEST_DOCUMENT_LIFECYCLE_STATE.SUPERSEDED
    && Boolean(row.wmkf_sharepointdriveid && row.wmkf_sharepointitemid)
    && !isPreSiteDistributionSnapshot(row);
}

function materialDescriptor(row) {
  const size = Number(row.wmkf_filesize);
  const knownSize = Number.isFinite(size) && size > 0 ? size : null;
  const isNewPresentation = row.wmkf_producer === POST_PRESENTATION_PRODUCER;
  const backing = isNewPresentation ? materialBacking(row) : null;
  return {
    member: `${MATERIAL_MEMBER_PREFIX}${row.wmkf_requestdocumentid}`,
    label: REQUEST_DOCUMENT_ARTIFACT_LABEL[row.wmkf_artifacttype] || 'Material',
    filename: row.wmkf_filename || row.wmkf_name || 'Material',
    size: knownSize,
    // Unknown size is served (the route caps the response); a known oversize
    // file is listed so the Board knows it exists, but has no download.
    available: isNewPresentation || knownSize === null || knownSize <= MAX_MATERIAL_BYTES,
    // Mirrors the document route's disposition rule (PDF inline, everything
    // else attachment) so the page opens a tab only for files a tab can show;
    // a PPTX served as an attachment into a new tab leaves a blank window.
    inline: /\.pdf$/i.test(row.wmkf_filename || row.wmkf_name || ''),
    ...(isNewPresentation ? { backing: backing.kind, media: true, ...(isVideoRow(row) ? { canWatch: backing.kind === 'file' } : {}) } : {}),
  };
}

// Post-presentation rows an outside page may serve: the Presentation
// Transcript proven current by the binding (null when unconfirmed, missing,
// or stale) and the summary bound to that same revision and boundary. Used by both the listing and the open
// resolver so the binding is re-checked at open time.
function outsidePostPresentationRows(rows, requestId) {
  const winners = projectPostPresentationMaterials(rows, requestId).winners
    .filter((row) => !isPreSiteDistributionSnapshot(row) && row.wmkf_producer === POST_PRESENTATION_PRODUCER);
  const { presentationTranscript } = bindPresentationTranscript(winners, requestId);
  const { summary } = bindTranscriptSummary(winners, requestId);
  const { video } = bindPresentationVideo(projectPostPresentationMaterials(rows, requestId).winners, requestId);
  return [presentationTranscript, summary, video]
    .filter((row) => row && OUTSIDE_POST_PRESENTATION_TYPES.has(Number(row.wmkf_artifacttype)));
}

async function loadMaterialRows(requestId, dependencies, onPresentationUnavailable) {
  const result = await dependencies.findDocuments(requestId);
  const rows = result?.records || [];
  const presentationEnabled = Boolean(
    dependencies.presentationSchemaReady?.()
    && dependencies.presentationRequestAllowed?.(requestId),
  );
  if (!presentationEnabled) {
    return rows.filter((row) => (
      eligibleMaterialRow(row, requestId)
      && row.wmkf_producer !== POST_PRESENTATION_PRODUCER
      && row.wmkf_artifacttype !== REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT
    ));
  }
  const applicant = rows.filter((row) => (
    eligibleMaterialRow(row, requestId)
    && APPLICANT_MATERIAL_TYPES.has(row.wmkf_artifacttype)
  ));
  let presentation = [];
  try { presentation = await externalPresentationRows(rows, requestId, outsidePostPresentationRows, dependencies); }
  catch { onPresentationUnavailable?.(); /* Applicant materials retain their independent policy. */ }
  return [...applicant, ...presentation];
}

async function loadMaterials(requestId, dependencies) {
  let presentationUnavailable = false;
  const rows = await loadMaterialRows(requestId, dependencies, () => { presentationUnavailable = true; });
  return { presentationUnavailable, items: rows
    .map(materialDescriptor)
    .sort((a, b) => a.label.localeCompare(b.label) || a.filename.localeCompare(b.filename)) };
}

function writeupFromAttempt(attempt, requestNumber) {
  if (!attempt) return null;
  const normalizedRequestNumber = String(requestNumber || '').trim();
  const docx = attempt.docx_drive_id && attempt.docx_item_id
    ? {
      member: BRIEFING_MEMBER.WRITEUP_DOCX,
      displayName: normalizedRequestNumber ? `Staff Brief ${normalizedRequestNumber}.docx` : 'Staff Brief.docx',
      size: Number(attempt.docx_size) || null,
    }
    : null;
  return { docx, sharedAt: isoOrNull(attempt.sent_at || attempt.send_requested_at) };
}

// Plan §11 (Step C2): filename/size/count/rebuilt-at only — no drive/item
// id, byte hash, or set fingerprint ever reaches the external context (same
// rationale as the writeup projection above). Null for a pre-bundle
// (legacy) attempt or when there is no sent attempt yet.
function reviewBundleFromAttempt(attempt) {
  if (!attempt?.review_bundle_drive_id || !attempt?.review_bundle_item_id) return null;
  return {
    member: BRIEFING_MEMBER.REVIEW_BUNDLE,
    filename: attempt.review_bundle_filename,
    size: Number(attempt.review_bundle_size) || null,
    reviewCount: attempt.review_bundle_review_count,
    rebuiltAt: isoOrNull(attempt.review_bundle_rebuilt_at),
  };
}

// The proposal Board members see is the exact file reviewers received:
// Reviewer Materials/Proposal_{Request#}.pdf under the request's SharePoint
// folder (active library first, archive buckets after). Same rule as the
// external reviewer portal, so nothing else in that folder can leak.
async function locateProposal(request, dependencies) {
  const filename = expectedReviewerProposalFilename(request.akoya_requestnum);
  if (!filename) return null;
  const buckets = await dependencies.getSharePointBuckets(request.akoya_requestid, request.akoya_requestnum);
  const [folderName] = getReviewerMaterialFolders();
  for (const bucket of buckets || []) {
    if (!bucket?.library || !bucket?.folder) continue;
    let metadata = null;
    try {
      metadata = await dependencies.getFileMetadataByPath(bucket.library, `${bucket.folder}/${folderName}`, filename);
    } catch {
      metadata = null;
    }
    if (metadata?.id && metadata?.driveId) {
      return { driveId: metadata.driveId, itemId: metadata.id, filename: metadata.name || filename, size: metadata.size ?? null };
    }
  }
  return null;
}

/**
 * Page model for a verified token. `link` is the verified briefing row.
 */
export async function buildBriefingContext({ requestId, link }, dependencies = DEFAULT_DEPENDENCIES) {
  if (!isGuid(requestId)) throw notFound();
  const { request, institution } = await loadHeader(requestId, dependencies);
  const [reviews, attempt, siteVisit, session, narrative, materials, consultantFeedback] = await Promise.all([
    loadReviews(requestId, dependencies),
    dependencies.getLatestAttempt(requestId),
    dependencies.findActiveSiteVisit(requestId).catch(() => null),
    dependencies.getSession(requestId).catch(() => null),
    locateProposal(request, dependencies).catch(() => null),
    loadMaterials(requestId, dependencies).catch(() => ({ items: [], presentationUnavailable: true })),
    // Unavailable is not empty (§3.3, Codex AR-1 finding 4): a read failure on
    // the consultant_feedback table renders a visible notice rather than
    // silently looking like "no feedback". loadConsultantFeedback already
    // catches its own query errors; the outer catch is defense in depth so a
    // throwing test double or dependency swap can never fail the whole
    // context.
    dependencies.loadConsultantFeedback(requestId).catch(() => ({ status: 'unavailable', items: [] })),
  ]);
  return {
    ok: true,
    title: institution || 'Deliberation briefing',
    projectLeader: request._wmkf_projectleader_value_formatted || null,
    programDirector: request._wmkf_programdirector_value_formatted || null,
    proposalTitle: request.akoya_title || null,
    expiresAt: isoOrNull(link?.expires_at),
    session: session ? {
      scheduledStart: isoOrNull(session.scheduledStartIso),
      scheduledEnd: isoOrNull(session.scheduledEndIso),
      timeZone: session.ianaTimeZone || null,
      meetingLink: session.meetingLink || null,
      location: session.location || null,
    } : null,
    siteVisit: siteVisit ? {
      scheduledStart: isoOrNull(siteVisit.scheduledstart),
      scheduledEnd: isoOrNull(siteVisit.scheduledend),
    } : null,
    writeup: writeupFromAttempt(attempt, request.akoya_requestnum),
    reviewBundle: reviewBundleFromAttempt(attempt),
    // B14: the staff-visible signal that this send was prepared against
    // inputs that had already drifted from the brief's generated snapshot —
    // timestamp only, never the delta, changed field names, or abstract
    // text (those stay staff-side in the distribution history, plan §3.4b).
    staffAcknowledgedNewerInputs: attempt?.stale_inputs_acknowledged_at ? {
      acknowledgedAt: isoOrNull(attempt.stale_inputs_acknowledged_at),
    } : null,
    reviews,
    proposal: narrative ? { member: BRIEFING_MEMBER.PROPOSAL, filename: narrative.filename, size: narrative.size } : null,
    materials: materials.items,
    ...(materials.presentationUnavailable ? { presentationUnavailable: true } : {}),
    consultantFeedback,
  };
}

/**
 * The live received review set, mapped to `reviewSetFingerprint`'s expected
 * shape (plan §11, Step C2). Dataverse-only — no Graph/SharePoint read.
 * Shared by the review-bundle member's initial drift check and its
 * post-assembly drift re-check, so both compute the fingerprint the same way.
 *
 * ONE producer (Codex adversarial review round 2, Step C finding 2): this
 * calls the SAME `getWriteupRoster` roster projection `loadPreRpBriefInputs`
 * uses to build the envelope prepare assembles the bundle from — not an
 * ad-hoc `personName`/`personAffiliation` reduction of the raw suggestion
 * rows. Before this, prepare derived a reviewer's name/affiliation from the
 * Potential-Reviewer-hydrated roster while a rebuild derived it from the
 * suggestion row's own `wmkf_reviewerfirstname`/`wmkf_revieweraffiliation`
 * fields only — the two could disagree (e.g. a Potential Reviewer rename)
 * without the fingerprint ever seeing it, since each computed its OWN
 * fingerprint from its OWN reduction. `getWriteupRoster`'s reviewer objects
 * already carry the exact shape `reviewSetFingerprint`/`assembleReviewBundle`
 * expect (`suggestionId`, `name`, `affiliation`, `reviewerAffiliation`,
 * `reviewReceivedAt`, `reviewSharePointFolder`, `reviewFilename`) — the same
 * objects `loadPreRpBriefInputs` places on `envelope.reviews` unmodified
 * (`lib/services/pre-rp-brief/input-service.js`), so no remapping is needed
 * here to reach parity.
 */
async function loadLiveReviewsForBundle(requestId, dependencies) {
  const { reviewers } = await dependencies.getWriteupRoster(requestId);
  return reviewers || [];
}

/**
 * The Board-facing staff brief is served only from the retained snapshot's
 * own registry row, bound to the ledger before any Graph read: the row named
 * by `docx_snapshot_document_id` must belong to this request, be the
 * distribution DOCX producer's row, be Ready and not Superseded, and point at
 * exactly the SharePoint drive/item the ledger pinned. Its identity is the
 * governed Word content hash (`wmkf_contenthash`, written by prepare from the
 * same `hashGovernedDocxContent` producer), never package bytes: SharePoint
 * rewrites a generated .docx after upload (property promotion adds
 * customXml/docProps and repacks the container) and that rewrite lands after
 * prepare's post-upload metadata read, so the pinned `docx_byte_hash`
 * legitimately stops matching the bytes Graph serves; a Word-saved package
 * already carries those parts and round-trips byte-identical, which is why
 * only raw generated briefs failed (plan §12 Finding A, 2026-09-17; registry
 * binding per the Codex adversarial review the same day). Attempts with no
 * registry pointer keep the byte-hash identity, the only one they carry.
 * Any failure, including an unparseable package, is 409 `snapshot_mismatch`.
 */
function writeupSnapshotMismatch() {
  return new ServiceHttpError('snapshot content differs from the pinned identity', {
    httpStatus: 409,
    body: { ok: false, reason: 'snapshot_mismatch' },
  });
}

async function loadBoundWriteupSnapshotRow({ requestId, attempt }, dependencies) {
  const snapshotId = attempt.docx_snapshot_document_id;
  if (!isGuid(snapshotId)) return null;
  const { records } = await dependencies.findDocumentById(snapshotId);
  const row = records?.length === 1 ? records[0] : null;
  if (!row
    || !sameId(row._wmkf_request_value, requestId)
    || row.wmkf_producer !== `${PRE_SITE_DISTRIBUTION_CONTRACT.producerPrefix}-docx`
    || row.wmkf_operationstatus !== REQUEST_DOCUMENT_OPERATION_STATUS.READY
    || row.wmkf_lifecyclestate === REQUEST_DOCUMENT_LIFECYCLE_STATE.SUPERSEDED
    || !sameId(row.wmkf_sharepointdriveid, attempt.docx_drive_id)
    || !sameId(row.wmkf_sharepointitemid, attempt.docx_item_id)
    || !isGuid(attempt.source_document_id)
    || !sameId(row._wmkf_sourcedocument_value, attempt.source_document_id)
    || !String(attempt.source_content_hash || '')
    || row.wmkf_contenthash !== attempt.source_content_hash) {
    throw writeupSnapshotMismatch();
  }
  return row;
}

async function assertWriteupSnapshotIntact({ attempt, row, buffer }, dependencies) {
  if (row) {
    let actual = null;
    try {
      actual = await dependencies.hashDocx(buffer);
    } catch {
      actual = null;
    }
    if (!actual || actual !== attempt.source_content_hash) throw writeupSnapshotMismatch();
    return;
  }
  const expectedHash = String(attempt.docx_byte_hash || '');
  const actualHash = createHash('sha256').update(buffer).digest('hex');
  if (!/^[0-9a-f]{64}$/.test(expectedHash) || actualHash !== expectedHash) throw writeupSnapshotMismatch();
}


/**
 * Resolve one bounded member id to bytes. Anything not in the model is a 404
 * before any Graph call; the client never names a path, drive, or item.
 *
 * @returns {Promise<{ buffer: Buffer, mimeType: string, filename: string, size: number, inline: boolean }>}
 */
export async function resolveBriefingMember({ requestId, member }, dependencies = DEFAULT_DEPENDENCIES) {
  if (!isGuid(requestId) || typeof member !== 'string' || member.length > 60) throw notFound();
  // Every branch re-proves the request still resolves in Dataverse before
  // any retained Postgres pointer or Graph read is consulted.
  const { request, institution } = await loadHeader(requestId, dependencies);

  if (member === BRIEFING_MEMBER.WRITEUP_DOCX) {
    const attempt = await dependencies.getLatestAttempt(requestId);
    const driveId = attempt?.docx_drive_id;
    const itemId = attempt?.docx_item_id;
    if (!driveId || !itemId) throw notFound();
    const row = await loadBoundWriteupSnapshotRow({ requestId, attempt }, dependencies);
    const file = await dependencies.downloadFile(driveId, itemId);
    await assertWriteupSnapshotIntact({ attempt, row, buffer: file.buffer }, dependencies);
    const mimeType = attempt.docx_content_type || file.mimeType || 'application/octet-stream';
    return { buffer: file.buffer, mimeType, filename: attempt.docx_filename || file.filename, size: file.size, inline: false };
  }

  if (member === BRIEFING_MEMBER.REVIEW_BUNDLE) {
    const unavailable = () => new ServiceHttpError('The review bundle could not be rebuilt.', {
      httpStatus: 503,
      body: { ok: false, reason: 'review_bundle_unavailable' },
    });

    // TOCTOU-bounded retry (Codex adversarial review round 2, Step C
    // finding 3): even after the CAS above picks a winner, the live set can
    // drift AGAIN between that selection and the moment the bytes are about
    // to be served (a reviewer's file lands, or a Potential Reviewer is
    // renamed, in that exact window). One retry — a fresh attempt read, a
    // fresh live fingerprint, and (if still stale) one more rebuild — covers
    // that window without an unbounded loop; a second miss serves 503
    // rather than stale bytes.
    const MAX_ATTEMPTS = 2;
    for (let attemptNum = 1; attemptNum <= MAX_ATTEMPTS; attemptNum += 1) {
      const attempt = await dependencies.getLatestAttempt(requestId);
      if (!attempt?.review_bundle_drive_id || !attempt?.review_bundle_item_id) throw notFound();

      // Fingerprint-only comparison (plan §11, Step C2 addition (b)): the live
      // received review set is read from Dataverse suggestion rows only — no
      // SharePoint/Graph read happens until (and unless) a rebuild is needed.
      const liveReviews = await loadLiveReviewsForBundle(requestId, dependencies);
      const liveFingerprint = reviewSetFingerprint(liveReviews);

      let driveId = attempt.review_bundle_drive_id;
      let itemId = attempt.review_bundle_item_id;
      let expectedByteHash = attempt.review_bundle_byte_hash;
      let filename = attempt.review_bundle_filename;
      // The fingerprint the bundle we are about to SERVE was built for —
      // the pinned one on the unchanged branch, or the live one just
      // rebuilt/won for below. The final recheck compares against this.
      let selectedFingerprint = attempt.review_bundle_set_fingerprint;

      if (liveFingerprint !== attempt.review_bundle_set_fingerprint) {
        // The live set differs from the pinned set: rebuild once, through the
        // exact same assembly/retention helper prepare uses, then persist the
        // new identity before serving it. Never serve stale bytes silently,
        // and never let a rebuild failure throw the whole context/page into
        // an error state — only this one member fails (503). The rebuild is
        // attributed to the staff member who shared (the sent attempt's
        // `acting_user_system_id`); a legacy attempt with no actor id never
        // rebuilds unattributed — it fails closed the same 503 way.
        if (!isGuid(attempt.acting_user_system_id)) throw unavailable();
        let rebuilt;
        let sourceRow;
        try {
          const { records } = await dependencies.findDocumentById(attempt.source_document_id);
          sourceRow = records?.length === 1 ? records[0] : null;
          if (!sourceRow) throw new Error('review bundle source document row not found');
          const folderPath = `${String(sourceRow.wmkf_sharepointfolderpath || '').replace(/\/+$/, '')}/Distribution Snapshots`;
          rebuilt = await dependencies.retainReviewBundle({
            requestId,
            requestNumber: request.akoya_requestnum || requestId,
            cycleCode: sourceRow.wmkf_cyclecode,
            sourceDocumentId: attempt.source_document_id,
            folderPath,
            institutionName: institution,
            reviews: liveReviews,
          }, attempt.acting_user_system_id);
        } catch {
          throw unavailable();
        }

        // Post-assembly drift check (Codex adversarial review, Step C): the
        // Graph/pdf-lib work above is slow; re-read the live set now and
        // refuse to persist a bundle that no longer matches the CURRENT live
        // set (rather than the set it was built from a moment ago).
        const recheckReviews = await loadLiveReviewsForBundle(requestId, dependencies).catch(() => null);
        if (recheckReviews === null || reviewSetFingerprint(recheckReviews) !== liveFingerprint) {
          throw unavailable();
        }

        // Compare-and-swap: only applies while the attempt's pinned fingerprint
        // is still the one this rebuild started from. A concurrent rebuild
        // that landed first moves the fingerprint forward, so this write is
        // refused (returns null) instead of clobbering the winner's bundle.
        const rebuiltAttempt = await dependencies.recordReviewBundleRebuilt(attempt.operation_id, {
          documentId: rebuilt.snapshot.documentId,
          driveId: rebuilt.snapshot.driveId,
          itemId: rebuilt.snapshot.itemId,
          versionId: rebuilt.snapshot.versionId,
          filename: rebuilt.snapshot.filename,
          size: rebuilt.snapshot.size,
          byteHash: rebuilt.snapshot.byteHash,
          setFingerprint: rebuilt.setFingerprint,
          reviewCount: rebuilt.assembly.reviewCount,
        }, attempt.review_bundle_set_fingerprint);

        if (rebuiltAttempt) {
          driveId = rebuilt.snapshot.driveId;
          itemId = rebuilt.snapshot.itemId;
          expectedByteHash = rebuilt.snapshot.byteHash;
          filename = rebuilt.snapshot.filename;
        } else {
          // Lost the race: someone else's rebuild already landed. Serve their
          // bundle only if it was built for the SAME live set we just
          // rebuilt for (never a coincidentally-different newer/older one).
          const winner = await dependencies.getLatestAttempt(requestId);
          if (winner?.review_bundle_set_fingerprint !== liveFingerprint
            || !winner?.review_bundle_drive_id || !winner?.review_bundle_item_id) {
            throw unavailable();
          }
          driveId = winner.review_bundle_drive_id;
          itemId = winner.review_bundle_item_id;
          expectedByteHash = winner.review_bundle_byte_hash;
          filename = winner.review_bundle_filename;
        }
        selectedFingerprint = liveFingerprint;
      }

      const file = await dependencies.downloadFile(driveId, itemId);
      const actualHash = createHash('sha256').update(file.buffer).digest('hex');
      if (!/^[0-9a-f]{64}$/.test(expectedByteHash || '') || actualHash !== expectedByteHash) {
        throw new ServiceHttpError('review bundle bytes differ from the pinned hash', {
          httpStatus: 409,
          body: { ok: false, reason: 'snapshot_mismatch' },
        });
      }

      // Final TOCTOU recheck (finding 3): the live set may have moved again
      // in the window between the fingerprint check above and right now —
      // on EITHER branch (freshly rebuilt/won, or served unchanged). Serve
      // only if the selected bundle still matches the CURRENT live set;
      // otherwise retry (bounded — see MAX_ATTEMPTS above) rather than serve
      // bytes that no longer represent what a fresh rebuild would produce.
      const finalReviews = await loadLiveReviewsForBundle(requestId, dependencies).catch(() => null);
      const finalFingerprint = finalReviews === null ? null : reviewSetFingerprint(finalReviews);
      if (finalFingerprint !== null && finalFingerprint === selectedFingerprint) {
        return {
          buffer: file.buffer,
          mimeType: 'application/pdf',
          filename: filename || file.filename,
          size: file.size,
          inline: true,
        };
      }
    }
    throw unavailable();
  }

  if (member === BRIEFING_MEMBER.PROPOSAL) {
    const narrative = await locateProposal(request, dependencies);
    if (!narrative) throw notFound();
    const file = await dependencies.downloadFile(narrative.driveId, narrative.itemId);
    const mimeType = file.mimeType || 'application/pdf';
    return { buffer: file.buffer, mimeType, filename: narrative.filename, size: file.size, inline: mimeType === 'application/pdf' };
  }

  if (member.startsWith(MATERIAL_MEMBER_PREFIX)) {
    const documentId = member.slice(MATERIAL_MEMBER_PREFIX.length);
    if (!isGuid(documentId)) throw notFound();
    // Membership proof: the row must be in THIS request's eligible material
    // set right now (type, Ready, not superseded, not a snapshot), and within
    // the size the route can buffer.
    const rows = await loadMaterialRows(requestId, dependencies);
    const row = rows.find((candidate) => sameId(candidate.wmkf_requestdocumentid, documentId));
    // The new producer is served only by the non-buffering /open resolver.
    // Refuse it here even when the caller uses a stale /document link.
    if (row?.wmkf_producer === POST_PRESENTATION_PRODUCER) throw notFound();
    if (!row || !materialDescriptor(row).available) throw notFound();
    const file = await dependencies.downloadFile(row.wmkf_sharepointdriveid, row.wmkf_sharepointitemid);
    if (Number(file.size) > MAX_MATERIAL_BYTES) throw notFound();
    const mimeType = file.mimeType || 'application/octet-stream';
    return { buffer: file.buffer, mimeType, filename: row.wmkf_filename || file.filename, size: file.size, inline: mimeType === 'application/pdf' };
  }

  if (member.startsWith(FEEDBACK_MEMBER_PREFIX)) {
    const documentId = member.slice(FEEDBACK_MEMBER_PREFIX.length);
    if (!isGuid(documentId)) throw notFound();
    // Membership proof (§3.3): a shared, active consultant_feedback row for
    // THIS request must reference this registry id, AND the registry row
    // itself must be Ready and not Superseded — no Graph call until both hold.
    const isAttachment = await dependencies.isFeedbackAttachment(requestId, documentId);
    if (!isAttachment) throw notFound();
    const { records } = await dependencies.findDocumentById(documentId);
    const row = records?.length === 1 ? records[0] : null;
    if (!row || !sameId(row._wmkf_request_value, requestId)) throw notFound();
    // A typed registry boundary: this member kind serves ONLY Consultant
    // Feedback rows. Without this, cross-store drift or an erroneous
    // internal bind (e.g. a stray `requestdocument_id` on the Postgres row
    // pointing at some other Ready row for the same request) could authorize
    // downloading an unrelated document through the `feedback:` member.
    if (row.wmkf_artifacttype !== REQUEST_DOCUMENT_ARTIFACT_TYPE.CONSULTANT_FEEDBACK) throw notFound();
    if (row.wmkf_operationstatus !== REQUEST_DOCUMENT_OPERATION_STATUS.READY) throw notFound();
    if (row.wmkf_lifecyclestate === REQUEST_DOCUMENT_LIFECYCLE_STATE.SUPERSEDED) throw notFound();
    if (!row.wmkf_sharepointdriveid || !row.wmkf_sharepointitemid) throw notFound();
    const file = await dependencies.downloadFile(row.wmkf_sharepointdriveid, row.wmkf_sharepointitemid);
    const mimeType = file.mimeType || 'application/octet-stream';
    return { buffer: file.buffer, mimeType, filename: row.wmkf_filename || file.filename, size: file.size, inline: mimeType === 'application/pdf' };
  }

  if (member.startsWith(REVIEW_MEMBER_PREFIX)) {
    const suggestionId = member.slice(REVIEW_MEMBER_PREFIX.length);
    if (!isGuid(suggestionId)) throw notFound();
    // Membership proof: the suggestion must be in THIS request's received set.
    const rows = await dependencies.findSuggestions(requestId);
    const row = (rows || []).find((candidate) => (
      String(candidate.wmkf_appreviewersuggestionid).toLowerCase() === suggestionId.toLowerCase()
      && Boolean(candidate.wmkf_reviewreceivedat)
      && candidate.wmkf_reviewsharepointfolder
      && isPdfFilename(candidate.wmkf_reviewfilename)
    ));
    if (!row) throw notFound();
    const file = await dependencies.downloadReview({ suggestionId: row.wmkf_appreviewersuggestionid });
    if (!isPdfFilename(file.filename) || !hasPdfHeader(file.buffer)) throw notFound();
    return { buffer: file.buffer, mimeType: 'application/pdf', filename: file.filename, size: file.size, inline: true };
  }

  throw notFound();
}

/**
 * Resolve only a current post-presentation singleton to a fresh redirect.
 * The route verifies the full-briefing token; this function then re-proves
 * request membership and winner identity before Graph or Zoom resolution.
 */
export async function resolveBriefingMediaMember(
  { requestId, member, mode = 'open' },
  dependencies = DEFAULT_DEPENDENCIES,
) {
  if (!isGuid(requestId) || typeof member !== 'string' || member.length > 60
    || !member.startsWith(MATERIAL_MEMBER_PREFIX)
    || !['open', 'watch', 'download'].includes(mode)) throw notFound();
  if (!dependencies.presentationSchemaReady?.()
    || !dependencies.presentationRequestAllowed?.(requestId)) throw notFound();
  const documentId = member.slice(MATERIAL_MEMBER_PREFIX.length);
  if (!isGuid(documentId)) throw notFound();

  // Re-read the request before consulting a registry pointer or Graph.
  await loadHeader(requestId, dependencies);
  const result = await dependencies.findDocuments(requestId);
  const row = (await externalPresentationRows(result?.records || [], requestId, outsidePostPresentationRows, dependencies))
    .find(candidate => sameId(candidate.wmkf_requestdocumentid, documentId));
  if (!row || row.wmkf_producer !== POST_PRESENTATION_PRODUCER
    || !OUTSIDE_POST_PRESENTATION_TYPES.has(Number(row.wmkf_artifacttype))
    || (mode === 'watch' && !isVideoRow(row))) throw notFound();

  if (materialBacking(row).kind !== 'file') throw notFound();
  const media = await dependencies.resolveMediaDownloadUrl(
    row.wmkf_sharepointdriveid,
    row.wmkf_sharepointitemid,
  );
  if (media.malware
    || !sameId(media.driveId, row.wmkf_sharepointdriveid)
    || !sameId(media.itemId, row.wmkf_sharepointitemid)) throw notFound();
  const mimeType = media.mimeType || row.wmkf_contenttype || 'application/octet-stream';
  const filename = media.filename || row.wmkf_filename || row.wmkf_name || 'Material';
  let downloadUrl;
  try {
    downloadUrl = new URL(media.downloadUrl);
  } catch {
    throw notFound();
  }
  if (downloadUrl.protocol !== 'https:' || downloadUrl.username || downloadUrl.password) throw notFound();
  const extension = (isVideoRow(row) ? VIDEO_MEDIA_TYPES : TRANSCRIPT_MEDIA_TYPES).get(String(mimeType).split(';')[0].trim().toLowerCase());
  if (!extension || !filename.toLowerCase().endsWith(extension)) throw notFound();
  // The row is bound to the boundary by its generation key; the bytes are bound by the pinned
  // SharePoint eTag. A replaced file (any later version) is never served outside.
  const pinnedETag = String(row.wmkf_sharepointetag || '');
  if (row._approvedEditionMember ? !approvedMemberBytesMatch(row, media)
    : pinnedETag === '' || String(media.eTag || '') !== pinnedETag) throw notFound();
  await requireUnchangedPresentationPolicy(row, requestId, dependencies);
  return { kind: 'file', redirectUrl: downloadUrl.toString(), filename, mimeType };
}

export const _internal = { DEFAULT_DEPENDENCIES };
