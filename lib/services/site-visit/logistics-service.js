/**
 * Site Visit logistics coordinator.
 *
 * Dataverse owns the activity and ActivityParty rows. The custom JSON field
 * stores only the versioned stable reference map needed to round-trip staff
 * profile IDs, expertise_roster IDs, and manual recipients. Writes are
 * request-gated (the request must be an advancing request linked to a Grant
 * Cycle, per `linkedCycleCode` and `isVisibleRequestRow`; owner decision 2026-09-09 — a
 * Program Coordinator schedules the visit weeks before the draft is shared)
 * and request-bound. Ordinary field edits use an ETag-fenced PATCH;
 * attendee-role edits use a sandbox-proved atomic same-ID replacement because
 * Dataverse rejects direct ActivityParty creates. Duplicate active activities
 * fail closed.
 */

import crypto from 'node:crypto';
import * as siteVisitAdapter from '../../dataverse/adapters/site-visit.js';
import * as requestDocumentAdapter from '../../dataverse/adapters/request-document.js';
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request.js';
import { ServiceHttpError } from '../service-http-error.js';
import { getPreSiteVisitArtifactStatus } from '../pre-site-visit/artifact-service.js';
import { canSeeDraftWriteup, isDraftWriteupLifecycle } from '../pre-site-visit/writeup-visibility.js';
import { applicantAttendeeSuggestions, resolveSiteVisitApplicantContacts } from './applicant-contacts.js';
import {
  getSiteVisitRecipientDirectory,
  normalizeSiteVisitEmail,
  resolveSiteVisitRecipientRefs,
} from './recipient-directory-service.js';
import { isSiteVisitLogisticsSchemaReady } from '../../utils/site-visit-logistics-readiness.js';
import { formatZonedLocalInput, validateZonedRange } from '../../utils/zoned-date-time.js';
import { isGuid } from '../../utils/guid.js';
import { cycleCodeToLabel } from '../../utils/cycle-code.js';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle.js';
import { withDisplayInstitution, shownInstitution } from '../institution-names.js';
import {
  isPreSiteDistributionSnapshot,
  REQUEST_DOCUMENT_ARTIFACT_LABEL,
  REQUEST_DOCUMENT_ARTIFACT_TYPE,
  REQUEST_DOCUMENT_LIFECYCLE_STATE,
  REQUEST_DOCUMENT_LIFECYCLE_LABEL,
  requestDocumentLabel,
  REQUEST_DOCUMENT_OPERATION_STATUS,
} from '../../../shared/config/requestDocument.js';
import {
  isSiteVisitFormat,
  SITE_VISIT_LIMITS,
  SITE_VISIT_PARTICIPATION_MASK,
} from '../../../shared/config/siteVisit.js';
import { isVisibleRequestRow } from '../../../shared/config/workbenchVisibility.js';
import { PHASE_II_OFFRAMPED } from '../workbench/j27-read-model.js';
import {
  bindTranscriptSummary, bindStaffDiscussionSummary, withoutUnboundDerivatives, POST_PRESENTATION_PRODUCER,
} from '../post-presentation-materials/presentation-transcript-binding.js';
import { GraphService } from '../graph-service.js';
import { bindPresentationVideo } from '../post-presentation-materials/presentation-video-binding.js';
import { presentationSummarySlidesChanged } from '../post-presentation-materials/summary-slides-identity.js';
import {
  isPostPresentationMaterialsRequestAllowed,
  isPostPresentationMaterialsSchemaReady,
} from '../../utils/post-presentation-materials-readiness.js';
import {
  projectPostPresentationDescriptors, projectPostPresentationMaterials,
} from '../post-presentation-materials/material-model.js';

const REQUEST_BIND = 'regardingobjectid_akoya_request_wmkf_sitevisit@odata.bind';
const MATERIAL_TYPES = new Set([
  REQUEST_DOCUMENT_ARTIFACT_TYPE.PRE_SITE_VISIT,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.APPLICANT_SLIDES,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.OTHER_APPLICANT_MATERIALS,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT_SUMMARY,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_TRANSCRIPT,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_SUMMARY,
  REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_VIDEO,
]);

const DEFAULT_DEPENDENCIES = Object.freeze({
  getArtifactStatus: getPreSiteVisitArtifactStatus,
  getRequest: (requestId) => grantRequestAdapter.getById(requestId, {
    select: ['akoya_requestid', 'akoya_requeststatus', 'wmkf_triagestatus', 'wmkf_phaseiistatus'],
    expand: linkedCycleExpand(),
  }),
  // Bundle metadata lets the feed bind the transcript derivatives to the current boundary.
  findDocumentsByRequest: (requestId) => requestDocumentAdapter.findByRequest(requestId, { includeMeetingTranscriptBundle: true }),
  findActiveByRequest: siteVisitAdapter.findActiveByRequest,
  getSiteVisitById: siteVisitAdapter.getById,
  createSiteVisit: siteVisitAdapter.create,
  updateSiteVisit: siteVisitAdapter.update,
  replaceSiteVisitWithParties: siteVisitAdapter.replaceWithParties,
  getRecipientDirectory: getSiteVisitRecipientDirectory,
  resolveRecipientRefs: resolveSiteVisitRecipientRefs,
  resolveApplicantContacts: (requestId) => resolveSiteVisitApplicantContacts({ requestId }),
  // Site Visit page header (redesign §9.2): read-only, Meeting Tracker opt-in only.
  getRequestIdentity: (requestId) => grantRequestAdapter.getById(requestId, {
    select: ['akoya_requestid', 'akoya_requestnum', 'akoya_title', '_akoya_applicantid_value', '_wmkf_grantprogram_value'],
    expand: linkedCycleExpand(),
  }),
  schemaReady: isSiteVisitLogisticsSchemaReady,
  presentationSchemaReady: isPostPresentationMaterialsSchemaReady,
  presentationRequestAllowed: isPostPresentationMaterialsRequestAllowed,
  downloadFile: (...args) => GraphService.downloadFile(...args),
  summarySlidesChanged: (args) => presentationSummarySlidesChanged(args),
});

// The published presentation summary is shown inline on Staff Deliberations (plan §4.4, §16 decision D).
const PRESENTATION_SUMMARY_MAX_BYTES = 256 * 1024;

/**
 * The newest published summary of one kind and its text, for staff: the Transcript Summary
 * (`bind` = bindTranscriptSummary) or the staff-only discussion summary (bindStaffDiscussionSummary,
 * paired summaries plan D8). A summary made from an earlier transcript revision or boundary is
 * still shown, marked stale (outside pages hide the presentation one and never read the other).
 * The text is read only when the SharePoint bytes match the row's pinned hash; any read failure
 * leaves `text` null so the file link still renders. Null when no summary exists.
 */
async function readPublishedSummary(records, requestId, dependencies, { bind, checkSlides }) {
  const winners = projectPostPresentationMaterials(records, requestId).winners
    .filter((row) => row.wmkf_producer === POST_PRESENTATION_PRODUCER);
  const bound = bind(winners, requestId);
  const row = bound.candidate;
  if (!row) return null;
  let text = null;
  try {
    const downloaded = await dependencies.downloadFile(row.wmkf_sharepointdriveid, row.wmkf_sharepointitemid,
      { maxBytes: PRESENTATION_SUMMARY_MAX_BYTES });
    if (Buffer.isBuffer(downloaded?.buffer) && row.wmkf_contenthash
      && crypto.createHash('sha256').update(downloaded.buffer).digest('hex') === row.wmkf_contenthash) {
      text = downloaded.buffer.toString('utf8').replace(/^\uFEFF/, '').trim() || null;
    }
  } catch { /* the link still renders */ }
  // Staff-only: true when the applicant slides changed after this summary was made
  // (staff replacement plan §3.5); unknown or unreadable is false, never an error.
  let slidesChanged = false;
  if (checkSlides) {
    try {
      slidesChanged = (await dependencies.summarySlidesChanged({ requestId, rows: records, publishedArtifactId: row.wmkf_requestdocumentid })) === true;
    } catch { /* the summary still renders */ }
  }
  return { text, stale: bound.reason !== 'bound', publishedAt: row.createdon || null, slidesChanged };
}

function logisticsError(message, code, httpStatus = 409, extras = {}) {
  return new ServiceHttpError(message, {
    httpStatus,
    code,
    body: { error: message, code, ...extras },
  });
}

function sameId(left, right) {
  return String(left || '').toLowerCase() === String(right || '').toLowerCase();
}

function assertSchemaReady(dependencies) {
  if (!dependencies.schemaReady()) {
    throw logisticsError(
      'Research presentation logistics is not enabled for this environment.',
      'site_visit_logistics_schema_not_ready',
      503,
    );
  }
}

async function assertSchedulableRequest(requestId, dependencies) {
  const request = await dependencies.getRequest(requestId);
  if (!request?.akoya_requestid) {
    throw logisticsError('Request not found.', 'site_visit_logistics_request_not_found', 404);
  }
  // Plan F2 (J27 discovery): deliberately unchanged — a D7 presentation gate keeps the legacy predicate until the offramp decision.
  if (!linkedCycleCode(request) || !isVisibleRequestRow(request, false)) {
    throw logisticsError(
      'Research presentation logistics can be edited only for an advancing request in a cycle.',
      'site_visit_request_not_schedulable',
    );
  }
  // D7 / step I: an Offramped request never presents.
  if (request.wmkf_phaseiistatus === PHASE_II_OFFRAMPED) {
    throw logisticsError('This request took the offramp; presentations are not scheduled for it.', 'site_visit_logistics_request_offramped', 409);
  }
  return request;
}

function normalizeRef(ref, { staffOnly = false } = {}) {
  if (ref?.kind === 'staff') {
    const profileId = Number(ref.profileId);
    if (Number.isSafeInteger(profileId) && profileId > 0) return { kind: 'staff', profileId };
  }
  if (!staffOnly && ref?.kind === 'roster') {
    const rosterId = Number(ref.rosterId);
    if (Number.isSafeInteger(rosterId) && rosterId > 0) return { kind: 'roster', rosterId };
  }
  if (!staffOnly && ref?.kind === 'manual') {
    const email = normalizeSiteVisitEmail(ref.email);
    const name = String(ref.name || '').trim().slice(0, 255);
    if (email) return { kind: 'manual', name: name || email, email };
  }
  throw logisticsError(
    staffOnly ? 'The organizer must be selected from WMKF staff.' : 'An attendee reference is invalid.',
    staffOnly ? 'site_visit_organizer_invalid' : 'site_visit_attendee_invalid',
    400,
  );
}

function normalizeRefs(input) {
  const requiredInput = input.requiredAttendees ?? [];
  const optionalInput = input.optionalAttendees ?? [];
  if (!Array.isArray(requiredInput) || !Array.isArray(optionalInput)
    || requiredInput.length > SITE_VISIT_LIMITS.attendeesPerRole
    || optionalInput.length > SITE_VISIT_LIMITS.attendeesPerRole) {
    throw logisticsError(
      `Required and optional attendees must each contain at most ${SITE_VISIT_LIMITS.attendeesPerRole} entries.`,
      'site_visit_attendee_count_invalid',
      400,
    );
  }
  return {
    version: 1,
    organizer: normalizeRef(input.organizer, { staffOnly: true }),
    requiredAttendees: requiredInput.map((ref) => normalizeRef(ref)),
    optionalAttendees: optionalInput.map((ref) => normalizeRef(ref)),
  };
}

function normalizeText(value, { field, max, required = false }) {
  const text = String(value || '').trim();
  if ((required && !text) || text.length > max) {
    throw logisticsError(
      `${field} ${required ? 'is required and ' : ''}must be at most ${max} characters.`,
      'site_visit_text_invalid',
      400,
      { field },
    );
  }
  return text;
}

async function normalizeSaveInput(input, dependencies) {
  const subject = normalizeText(input.subject, {
    field: 'subject', max: SITE_VISIT_LIMITS.subject, required: true,
  });
  const description = normalizeText(input.description, {
    field: 'description', max: SITE_VISIT_LIMITS.description,
  });
  const timeZone = normalizeText(input.timeZone, {
    field: 'timeZone', max: SITE_VISIT_LIMITS.timeZone, required: true,
  });
  const locationOrLink = normalizeText(input.locationOrLink, {
    field: 'locationOrLink', max: SITE_VISIT_LIMITS.locationOrLink, required: true,
  });
  const format = Number(input.format);
  if (!isSiteVisitFormat(format)) {
    throw logisticsError('Choose a valid Research presentation format.', 'site_visit_format_invalid', 400);
  }
  let range;
  try {
    range = validateZonedRange({
      startLocal: input.startLocal,
      endLocal: input.endLocal,
      timeZone,
      disambiguation: input.disambiguation || 'reject',
    });
  } catch (error) {
    throw logisticsError(error.message, error.code || 'site_visit_time_invalid', 422, error.details);
  }
  const refs = normalizeRefs(input);
  const directory = await dependencies.getRecipientDirectory();
  const [organizers, required, optional] = await Promise.all([
    dependencies.resolveRecipientRefs([refs.organizer], {
      staffOnly: true, allowManual: false, directory,
    }),
    dependencies.resolveRecipientRefs(refs.requiredAttendees, { directory }),
    dependencies.resolveRecipientRefs(refs.optionalAttendees, { directory }),
  ]);
  const all = [...organizers, ...required, ...optional];
  const duplicate = all.find((row, index) => (
    all.findIndex((candidate) => candidate.email === row.email) !== index
  ));
  if (duplicate) {
    throw logisticsError(
      `${duplicate.email} appears in more than one Research presentation role.`,
      'site_visit_attendee_duplicate',
      400,
    );
  }
  const refsJson = JSON.stringify(refs);
  if (refsJson.length > SITE_VISIT_LIMITS.attendeeRefsJson) {
    throw logisticsError('The attendee identity map is too large.', 'site_visit_attendee_map_too_large', 400);
  }
  return {
    subject,
    description,
    timeZone,
    locationOrLink,
    format,
    range,
    refs,
    refsJson,
    organizers,
    required,
    optional,
  };
}

function party(row, participationtypemask) {
  return {
    participationtypemask,
    addressused: row.email,
    unresolvedpartyname: row.name,
    ...(row.systemUserId ? { systemUserId: row.systemUserId } : {}),
  };
}

function buildParties(normalized) {
  return [
    ...normalized.organizers.map((row) => party(row, SITE_VISIT_PARTICIPATION_MASK.ORGANIZER)),
    ...normalized.required.map((row) => party(row, SITE_VISIT_PARTICIPATION_MASK.REQUIRED)),
    ...normalized.optional.map((row) => party(row, SITE_VISIT_PARTICIPATION_MASK.OPTIONAL)),
  ];
}

function payload(normalized) {
  return {
    subject: normalized.subject,
    description: normalized.description || null,
    scheduledstart: normalized.range.startIso,
    scheduledend: normalized.range.endIso,
    wmkf_visitformat: normalized.format,
    wmkf_ianatimezone: normalized.timeZone,
    wmkf_locationorlink: normalized.locationOrLink,
    wmkf_attendeerefsjson: normalized.refsJson,
  };
}

const PARTY_NAVIGATION_PROPERTY = 'wmkf_SiteVisit_activity_parties';

/**
 * Read-projection fallback for visits scheduled directly in Dynamics (S466):
 * such records never carry the app-owned `wmkf_attendeerefsjson` map, but the
 * expanded ActivityParty rows still name every attendee by email. Deriving
 * manual refs from the parties keeps the read/calendar contract working now
 * that the in-app logistics editor (the map's only producer) is gone. The
 * strict map contract still applies whenever the map is present.
 */
function refsFromParties(row) {
  const parties = Array.isArray(row?.[PARTY_NAVIGATION_PROPERTY])
    ? row[PARTY_NAVIGATION_PROPERTY]
    : null;
  if (!parties || parties.length === 0) return null;
  const byMask = (mask) => parties
    .filter((party) => party?.participationtypemask === mask)
    .map((party) => normalizeSiteVisitEmail(party.addressused))
    .filter(Boolean)
    .map((email) => ({ kind: 'manual', email }));
  const organizers = byMask(SITE_VISIT_PARTICIPATION_MASK.ORGANIZER);
  return {
    organizer: organizers[0] || null,
    requiredAttendees: byMask(SITE_VISIT_PARTICIPATION_MASK.REQUIRED),
    optionalAttendees: byMask(SITE_VISIT_PARTICIPATION_MASK.OPTIONAL),
  };
}

function parseRefs(row) {
  try {
    const parsed = JSON.parse(row?.wmkf_attendeerefsjson || '');
    if (parsed?.version !== 1) throw new Error('unsupported version');
    return normalizeRefs(parsed);
  } catch (error) {
    if (error instanceof ServiceHttpError) throw error;
    if (!row?.wmkf_attendeerefsjson) {
      const fallback = refsFromParties(row);
      if (fallback) return fallback;
    }
    throw logisticsError(
      'The Research presentation attendee identity map requires reconciliation.',
      'site_visit_attendee_map_invalid',
    );
  }
}

function projectSiteVisit(row) {
  if (!row) return null;
  if (!row._etag) {
    throw logisticsError('The Research presentation activity is missing its write fence.', 'site_visit_etag_missing', 500);
  }
  const refs = parseRefs(row);
  const timeZone = String(row.wmkf_ianatimezone || '');
  return {
    activityId: row.activityid,
    etag: row._etag,
    subject: row.subject || '',
    description: row.description || '',
    startIso: row.scheduledstart || null,
    endIso: row.scheduledend || null,
    startLocal: formatZonedLocalInput(row.scheduledstart, timeZone),
    endLocal: formatZonedLocalInput(row.scheduledend, timeZone),
    timeZone,
    format: row.wmkf_visitformat,
    locationOrLink: row.wmkf_locationorlink || '',
    organizer: refs.organizer,
    requiredAttendees: refs.requiredAttendees,
    optionalAttendees: refs.optionalAttendees,
    modifiedAt: row.modifiedon || null,
  };
}

async function findOneActive(requestId, dependencies) {
  const result = await dependencies.findActiveByRequest(requestId);
  const rows = (result?.records || []).filter((row) => sameId(row._regardingobjectid_value, requestId));
  if (rows.length > 1) {
    throw logisticsError(
      'Multiple active Research presentation activities require reconciliation.',
      'site_visit_duplicate_active',
    );
  }
  return rows[0] || null;
}

function projectMaterials(rows, requestId, currentArtifactId, { hideDraftWriteup = true } = {}) {
  return (rows || [])
    .filter((row) => (
      sameId(row._wmkf_request_value, requestId)
      && MATERIAL_TYPES.has(row.wmkf_artifacttype)
      && row.wmkf_operationstatus === REQUEST_DOCUMENT_OPERATION_STATUS.READY
      && row.wmkf_lifecyclestate !== REQUEST_DOCUMENT_LIFECYCLE_STATE.SUPERSEDED
      && row.wmkf_sharepointweburl
      && (!isPreSiteDistributionSnapshot(row) || sameId(row.wmkf_requestdocumentid, currentArtifactId))
      // The lead PD's draft stays out of the list until group review (writeup-visibility.js).
      && !(hideDraftWriteup
        && row.wmkf_artifacttype === REQUEST_DOCUMENT_ARTIFACT_TYPE.PRE_SITE_VISIT
        && !isPreSiteDistributionSnapshot(row)
        && isDraftWriteupLifecycle(row.wmkf_lifecyclestate))
    ))
    .map((row) => ({
      artifactId: row.wmkf_requestdocumentid,
      artifactType: row.wmkf_artifacttype,
      artifactTypeLabel: REQUEST_DOCUMENT_ARTIFACT_LABEL[row.wmkf_artifacttype] || 'Material',
      filename: row.wmkf_filename || row.wmkf_name || 'Material',
      webUrl: row.wmkf_sharepointweburl,
      driveId: row.wmkf_sharepointdriveid || null,
      itemId: row.wmkf_sharepointitemid || null,
      versionId: row.wmkf_sharepointversionid || null,
    }));
}

/** Narrow saved-visit projection for frozen invitations. Caller owns staff/request authorization.
 * Reuses the same schema, active-visit uniqueness, ETag and attendee-map rules;
 * deliberately does not load artifacts, applicant suggestions or writeup visibility.
 */
export async function getSiteVisitLogisticsSnapshot({ requestId }, dependencies = DEFAULT_DEPENDENCIES) {
  if (!isGuid(requestId)) throw logisticsError('A valid requestId is required.', 'invalid_request_id', 400);
  assertSchemaReady(dependencies);
  return { siteVisit: projectSiteVisit(await findOneActive(requestId, dependencies)) };
}

// Meeting Tracker opts into applicant suggestions; the Workbench read keeps its existing shape and cost.
// The header's request identity. A failed or empty read returns null so the page keeps its number-only header.
function projectRequestIdentity(row, artifact) {
  if (!row) return null;
  const cycleCode = linkedCycleCode(row);
  return {
    shareStatus: artifact ? requestDocumentLabel(REQUEST_DOCUMENT_LIFECYCLE_LABEL, artifact.lifecycleState) || 'Unknown' : 'No Draft writeup',
    requestNumber: row.akoya_requestnum || null,
    title: row.akoya_title || null,
    institution: shownInstitution(row),
    grantProgram: row._wmkf_grantprogram_value_formatted || null,
    cycleLabel: cycleCode ? cycleCodeToLabel(cycleCode) : null,
  };
}

export async function getSiteVisitLogistics({
  requestId, includeApplicantAttendees = false, includePresentationSummaryText = false, includePresentationVideoState = false, writeupViewer = null,
  includeRequestIdentity = false,
}, dependencies = DEFAULT_DEPENDENCIES) {
  if (!isGuid(requestId)) {
    throw logisticsError('A valid requestId is required.', 'invalid_request_id', 400);
  }
  assertSchemaReady(dependencies);
  // Read is not gated on schedulability: a visit recorded while the request
  // was advancing stays readable (calendar invite, materials) even if triage
  // later changes. Only writes require an advancing request (owner 2026-09-09).
  const [status, row, documents, applicants, identityRow] = await Promise.all([
    dependencies.getArtifactStatus({ requestId }),
    findOneActive(requestId, dependencies),
    dependencies.findDocumentsByRequest(requestId),
    includeApplicantAttendees
      ? Promise.resolve().then(() => dependencies.resolveApplicantContacts(requestId))
        .then(applicantAttendeeSuggestions).catch(() => null)
      : null,
    includeRequestIdentity
      ? Promise.resolve().then(() => dependencies.getRequestIdentity(requestId)).catch(() => null)
      : null,
  ]);
  const presentationEnabled = Boolean(
    dependencies.presentationSchemaReady?.()
    && dependencies.presentationRequestAllowed?.(requestId),
  );
  // Only the presentation and discussion halves cut from the current transcript at its current
  // boundary are shown; a stale half is hidden rather than shown beside a newer one.
  const records = withoutUnboundDerivatives(documents?.records || [], requestId);
  const presentation = presentationEnabled
    ? projectPostPresentationDescriptors(records, requestId, { includeStaffUrls: true })
    : null;
  const readSummaries = presentationEnabled && includePresentationSummaryText;
  const [presentationSummary, discussionSummary] = readSummaries
    ? await Promise.all([
      readPublishedSummary(records, requestId, dependencies, { bind: bindTranscriptSummary, checkSlides: true }),
      readPublishedSummary(records, requestId, dependencies, { bind: bindStaffDiscussionSummary, checkSlides: false }),
    ])
    : [null, null];
  return {
    siteVisit: projectSiteVisit(row),
    materials: projectMaterials(records, requestId, status?.currentArtifact?.artifactId, {
      hideDraftWriteup: !canSeeDraftWriteup(writeupViewer, status?.leadProgramDirectorId, status?.grantProgramId),
    }),
    presentationMaterialsStatus: presentationEnabled ? 'ready' : 'disabled',
    ...(presentationEnabled ? {
      presentationMaterials: presentation.materials,
      presentationMaterialConflicts: presentation.conflicts,
      ...(includePresentationSummaryText ? { presentationSummary, discussionSummary } : {}),
      // Workbench only: whether a Presentation Video is bound to the current transcript, boundary and
      // recording (the Board page's rule), so the tab offers a player only when one can play. The
      // play route still checks the bytes against the approved cut.
      ...(includePresentationVideoState ? {
        presentationVideoPlayable: Boolean(bindPresentationVideo(projectPostPresentationMaterials(documents?.records || [], requestId).winners, requestId).video),
      } : {}),
    } : {}),
    // The institution by its AKA (owner rule, 2026-12-19); the formal name if the account cannot be read.
    ...(includeRequestIdentity ? { request: projectRequestIdentity(await withDisplayInstitution(identityRow, { label: 'site visit logistics' }), status?.currentArtifact) } : {}),
    ...(includeApplicantAttendees ? {
      applicantAttendees: applicants || [],
      applicantAttendeesUnavailable: applicants === null,
    } : {}),
  };
}

export async function saveSiteVisitLogistics(
  input,
  { actingUserSystemId = null } = {},
  dependencies = DEFAULT_DEPENDENCIES,
) {
  const requestId = String(input?.requestId || '').trim();
  if (!isGuid(requestId)) {
    throw logisticsError('A valid requestId is required.', 'invalid_request_id', 400);
  }
  if (!isGuid(actingUserSystemId || '')) {
    throw logisticsError(
      'A mapped Dataverse staff identity is required to save Research presentation logistics.',
      'site_visit_actor_required',
      403,
    );
  }
  assertSchemaReady(dependencies);
  await assertSchedulableRequest(requestId, dependencies);
  const normalized = await normalizeSaveInput(input, dependencies);
  const existing = await findOneActive(requestId, dependencies);
  const activityId = String(input.activityId || '').trim();
  const etag = String(input.etag || '').trim();
  let savedId;
  if (existing) {
    if (!isGuid(activityId) || !sameId(activityId, existing.activityid) || !etag || etag !== existing._etag) {
      throw logisticsError(
        'The Research presentation changed or a different activity is active. Reload before saving.',
        'site_visit_write_conflict',
      );
    }
    try {
      const nextPayload = payload(normalized);
      if (existing.wmkf_attendeerefsjson === normalized.refsJson) {
        await dependencies.updateSiteVisit(
          existing.activityid,
          existing._etag,
          nextPayload,
          { actingUserSystemId },
        );
      } else {
        await dependencies.replaceSiteVisitWithParties({
          activityId: existing.activityid,
          etag: existing._etag,
          payload: {
            ...nextPayload,
            [REQUEST_BIND]: `/akoya_requests(${requestId})`,
          },
          parties: buildParties(normalized),
          actingUserSystemId,
        });
      }
    } catch (error) {
      if (error?.status === 412) {
        throw logisticsError('The Research presentation changed while it was being saved.', 'site_visit_write_conflict');
      }
      throw error;
    }
    savedId = existing.activityid;
  } else {
    if (activityId || etag) {
      throw logisticsError('The referenced Research presentation activity is no longer active.', 'site_visit_write_conflict');
    }
    const created = await dependencies.createSiteVisit({
      ...payload(normalized),
      [REQUEST_BIND]: `/akoya_requests(${requestId})`,
    }, buildParties(normalized), { actingUserSystemId });
    savedId = created?.activityid;
    if (!isGuid(savedId || '')) {
      throw logisticsError('Dataverse did not return the created Research presentation identity.', 'site_visit_create_unconfirmed', 502);
    }
  }
  const saved = await dependencies.getSiteVisitById(savedId);
  if (!saved || !sameId(saved._regardingobjectid_value, requestId)) {
    throw logisticsError('The saved Research presentation could not be verified.', 'site_visit_save_unconfirmed', 502);
  }
  return { siteVisit: projectSiteVisit(saved) };
}

export const SITE_VISIT_LOGISTICS_DEPENDENCIES = DEFAULT_DEPENDENCIES;
