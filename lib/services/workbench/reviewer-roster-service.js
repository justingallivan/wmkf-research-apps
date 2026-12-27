/**
 * Reviewer roster request orchestration for the Workbench Find tab.
 *
 * Post-auth service: callers must establish app access and validate request scope.
 * It owns roster decisions and persistence sequencing, not route authorization.
 * Roster POST preserves original input indexes and returns detailed per-row
 * outcomes; the backing store's other callers retain its numeric default.
 */
import { findByRequest as listSelectedReviewers } from '../../dataverse/adapters/reviewer-suggestion';
import { getFindHandoff, completeFindHandoff } from '../reviewer-find-handoff';
import {
  recordSurfaced,
  setExcluded,
  promote,
  confirmIdentity,
  saveFindContactOnly,
  updateContactDraft,
  listForRequest,
  findCandidateBySuggestionAnchor,
  findCandidatesByKeys,
  removePreviousActiveSearchResults,
} from '../reviewer-roster-store';
import { withDalContext } from '../../dataverse/core/context';
import {
  reconcileRosterEngagement,
  validateRosterPromotionEngagement,
} from './reviewer-roster-projection-service';
import {
  createServerIdentityDecisionReceipt,
  hasServerIdentityDecisionReceipt,
  verifyAutomatedIdentityAttestation,
} from '../reviewer-candidate-attestation';
import {
  createServerInstitutionEvidenceReceipt,
  hasServerInstitutionEvidenceReceipt,
  institutionEvidenceProjection,
  verifyInstitutionEvidenceAttestation,
} from '../reviewer-institution-evidence-attestation';
import { resolveProposalPI } from '../proposal-pi-identity';
import { fetchCoPIs } from '../proposal-participants';
import { DeduplicationService } from '../deduplication-service';
import { normalizeReviewerName } from '../../utils/reviewer-name-match';
import { ContactParser } from '../../utils/contact-parser';
import {
  PROVENANCE_KINDS,
  provenanceKindOf,
} from '../../utils/reviewer-provenance';
import { pruneCandidateForRoster } from '../../../shared/utils/reviewer-roster-projection';
import { reviewerCandidateKey } from '../../utils/reviewer-candidate-key';
import { listOpenAddressRepairRequests } from '../reviewer-address-trust-service';
import {
  measurementEnabled,
  recordInstitutionMeasurement,
} from '../reviewer-institution-measurement';
import { staffContactRequestEnabled } from '../contact-enrichment/staff-contact-scope';
import { hasPilotEnrollment } from './peer-review-pilot';
import { isGuid } from '../../utils/guid';
import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import { buildAttestation, heldFindContactEmails, normalizeAddress } from '../../utils/reviewer-address-trust';
import { ServiceHttpError } from '../service-http-error';

const MAX_PREVIOUS_RESULT_KEYS = 300;

// Public outcomes of the direct-request authorization check for a contact save.
const CONTACT_AUTH_ERRORS = new Map([
  [403, 'Only the lead Program Director or a superuser can save this contact.'],
  [404, 'Request was not found.'],
  [502, 'Request ownership could not be verified.'],
]);

export class ReviewerRosterError extends ServiceHttpError {
  constructor(httpStatus, body) {
    super(body?.error || 'Reviewer roster operation failed', { httpStatus, body });
    this.name = 'ReviewerRosterError';
  }
}

function rejectRosterRequest(httpStatus, body) {
  throw new ReviewerRosterError(httpStatus, body);
}

async function measureRosterAction(requestId, eventType, candidateKey, knownCandidate = null, requiredStatus = null) {
  if (!measurementEnabled()) return;
  try {
    const candidate = knownCandidate || (await findCandidatesByKeys(requestId, [candidateKey]))[0];
    if (!candidate || (requiredStatus && candidate.rosterStatus !== requiredStatus)) return;
    await recordInstitutionMeasurement({
      requestId, candidate, eventType, captureSource: 'stored_roster',
    });
  } catch (error) {
    console.warn('[reviewer-roster] institution measurement unavailable:', error?.code || error?.name || 'Error');
  }
}

function isServerManagedApplicantCandidate(candidate) {
  return !!(
    candidate
    && typeof candidate === 'object'
    && (
      candidate.suggestionId
      || (typeof candidate.candidateKey === 'string' && candidate.candidateKey.startsWith('suggestion:'))
      || candidate.enrichedProposalKey
      // Raw legacy flags remain explicit because an untrusted provenance object
      // can short-circuit inference. Use truthiness: pruning normalizes these to
      // booleans before persistence, so string-valued legacy payloads must be
      // rejected at the same boundary too.
      || !!candidate.isApplicantRecommended
      || !!candidate.applicantRecommended
      || provenanceKindOf(candidate) === PROVENANCE_KINDS.APPLICANT_SUGGESTED
    )
  );
}

// Resolves by the Dataverse anchor, not the canonical key, so an anchor-stamped row
// still keyed `legacy-row:<id>` / `candidate:<fingerprint>` can be excluded, marked
// saved, or identity-confirmed instead of 409-ing with no way forward (S387; Codex
// adversarial review of 5a6c863c). The `candidateKey` equality below is unchanged and
// still binds the action to the exact row the client was shown — the anchor lookup
// widens WHICH row can be found, never WHOSE claim is trusted. Promotion deliberately
// keeps the canonical-key-only lookup: see findCandidateBySuggestionAnchor's header.
async function authoritativeApplicantCandidate(requestId, candidate) {
  if (!candidate?.suggestionId) return null;
  const stored = await findCandidateBySuggestionAnchor(requestId, candidate.suggestionId);
  if (!stored || stored.candidateKey !== candidate.candidateKey) return null;
  return pruneCandidateForRoster(stored);
}

function stripClientRosterAuthority(candidate) {
  if (!candidate || typeof candidate !== 'object') return candidate;
  const {
    staffIdentityConfirmation: _staffIdentityConfirmation,
    manualContactFields: _manualContactFields,
    pdIdentityConfirmed: _pdIdentityConfirmed,
    pdIdentityConfirmationId: _pdIdentityConfirmationId,
    serverIdentityDecisionReceipt: _serverIdentityDecisionReceipt,
    serverInstitutionEvidenceReceipt: _serverInstitutionEvidenceReceipt,
    serverIdentityReviewReason: _serverIdentityReviewReason,
    ...safe
  } = candidate;
  return safe;
}

function stripClientInstitutionEvidence(candidate) {
  if (!candidate || typeof candidate !== 'object') return candidate;
  const {
    independentIdentity: _independentIdentity,
    affiliationAssertions: _affiliationAssertions,
    affiliationAssertionsComplete: _affiliationAssertionsComplete,
    institutionEvidenceAttestation: _institutionEvidenceAttestation,
    serverInstitutionEvidenceReceipt: _serverInstitutionEvidenceReceipt,
    ...safe
  } = candidate;
  return safe;
}

function bindServerRosterCandidateKey(candidate, receipt) {
  if (!candidate || typeof candidate !== 'object') return candidate;
  const {
    candidateKey: _submittedCandidateKey,
    ...candidateWithoutClientKey
  } = candidate;
  const candidateKey = receipt?.valid === true && receipt?.rosterCandidateKey
    ? receipt.rosterCandidateKey
    : reviewerCandidateKey(candidateWithoutClientKey);
  return candidateKey
    ? { ...candidateWithoutClientKey, candidateKey }
    : candidateWithoutClientKey;
}

function hasStoredStaffAuthority(candidate) {
  const confirmationId = candidate?.pdIdentityConfirmationId;
  return candidate?.pdIdentityConfirmed === true
    && typeof confirmationId === 'string'
    && confirmationId.length > 0
    && candidate?.staffIdentityConfirmation?.source === 'staff_confirmed'
    && candidate.staffIdentityConfirmation.confirmationId === confirmationId;
}

function dedupeProposalAuthorNames(names) {
  const byNormalizedName = new Map();
  for (const name of Array.isArray(names) ? names : []) {
    const normalized = normalizeReviewerName(name);
    if (normalized && !byNormalizedName.has(normalized)) byNormalizedName.set(normalized, name);
  }
  return Array.from(byNormalizedName.values());
}

async function findProposalAuthorMatch(requestId, candidates) {
  // Co-investigators are server-derivable here from the canonical
  // wmkf_apprequestperson Co-PI junction; no browser-carried proposal analysis is
  // trusted. resolveProposalPI also supplies both contact and canonical PI name
  // forms when available, covering a structured-name variant at this boundary.
  const { piIdentity, coPIs } = await withDalContext(
    'workbench-reviewer-roster-confirm-author-check',
    async () => ({
      piIdentity: await resolveProposalPI(requestId),
      coPIs: await fetchCoPIs(requestId),
    }),
  );
  const proposalAuthors = dedupeProposalAuthorNames([
    piIdentity?.canonicalName,
    piIdentity?.contactName,
    ...coPIs,
  ]);
  if (proposalAuthors.length === 0) return null;
  const authorFilter = DeduplicationService.filterProposalAuthors(
    (Array.isArray(candidates) ? candidates : []).filter((candidate) => candidate?.name),
    proposalAuthors,
  );
  return authorFilter.excluded[0] || null;
}

async function preserveStoredRosterAuthority(requestId, candidates, revisions) {
  const list = Array.isArray(candidates) ? candidates : [];
  const storedRows = await findCandidatesByKeys(
    requestId,
    list.map((candidate) => candidate?.candidateKey).filter(Boolean),
  );
  const staffContactEnabled = list.length > 0 && await staffContactRequestEnabled(requestId);
  const storedByKey = new Map(storedRows.map((candidate) => [candidate.candidateKey, candidate]));
  return list.map((candidate) => {
    const stored = storedByKey.get(candidate?.candidateKey);
    const pilotRow = staffContactEnabled || Boolean(stored?.contactOnlyVerification);
    if (pilotRow) revisions?.set(candidate.candidateKey, stored?.rosterUpdatedAt || null);
    const freshIdentityReceipt = hasServerIdentityDecisionReceipt(candidate)
      ? candidate.serverIdentityDecisionReceipt
      : null;
    const candidateWithStoredReceipt = stored?.serverIdentityDecisionReceipt
      ? { ...candidate, serverIdentityDecisionReceipt: stored.serverIdentityDecisionReceipt }
      : candidate;
    const storedIdentityReceipt = !freshIdentityReceipt
      && !!stored
      && hasServerIdentityDecisionReceipt(stored)
      && hasServerIdentityDecisionReceipt(candidateWithStoredReceipt)
      ? stored.serverIdentityDecisionReceipt
      : null;
    const identityReceipt = freshIdentityReceipt || storedIdentityReceipt;
    const withIdentityReceipt = identityReceipt
      ? { ...candidate, serverIdentityDecisionReceipt: identityReceipt }
      : candidate;
    const freshInstitutionReceipt = hasServerInstitutionEvidenceReceipt({ requestId, candidate })
      ? candidate.serverInstitutionEvidenceReceipt
      : null;
    const candidateWithStoredInstitutionReceipt = stored?.serverInstitutionEvidenceReceipt
      ? {
          ...withIdentityReceipt,
          independentIdentity: stored.independentIdentity,
          affiliationAssertions: stored.affiliationAssertions,
          affiliationAssertionsComplete: stored.affiliationAssertionsComplete,
          serverInstitutionEvidenceReceipt: stored.serverInstitutionEvidenceReceipt,
        }
      : withIdentityReceipt;
    const storedInstitutionReceipt = !freshInstitutionReceipt
      && !!stored
      && hasServerInstitutionEvidenceReceipt({ requestId, candidate: stored })
      && hasServerInstitutionEvidenceReceipt({
        requestId,
        candidate: candidateWithStoredInstitutionReceipt,
      })
      ? stored.serverInstitutionEvidenceReceipt
      : null;
    const institutionReceipt = freshInstitutionReceipt || storedInstitutionReceipt;
    const withInstitutionReceipt = freshInstitutionReceipt
      ? { ...withIdentityReceipt, serverInstitutionEvidenceReceipt: freshInstitutionReceipt }
      : (storedInstitutionReceipt ? candidateWithStoredInstitutionReceipt : withIdentityReceipt);
    const preserveStoredTrue = (field) => {
      const incoming = withInstitutionReceipt?.[field]
        ?? withInstitutionReceipt?.contactEnrichment?.[field];
      const storedValue = stored?.[field] ?? stored?.contactEnrichment?.[field];
      return storedValue === true || incoming === true ? true : incoming;
    };
    // A Find refresh can arrive after a staff contact-only save. Carry the
    // attested primary from the stored row, independently of identity authority.
    const verifiedEmail = pilotRow && stored?.addressTrustReceipt?.personConfirmed === true
      && stored.addressTrustReceipt.email === stored.email ? stored.email : null;
    const contactOnly = stored?.contactOnlyVerification?.email && stored.contactOnlyVerification.email === stored.email
      ? stored.contactOnlyVerification : null;
    const savedEmail = verifiedEmail || contactOnly?.email;
    const contactFields = savedEmail ? {
      email: savedEmail,
      emailSource: stored.emailSource,
      emailPersistAllowed: stored.emailPersistAllowed === true,
    } : {};
    const refreshedEmail = withInstitutionReceipt.email || withInstitutionReceipt.contactEnrichment?.email;
    const needsAddressReview = preserveStoredTrue('addressVerificationRequired')
      || !!(savedEmail && refreshedEmail && refreshedEmail.toLowerCase() !== savedEmail.toLowerCase())
      || !!(contactOnly && heldFindContactEmails(withInstitutionReceipt).some(lead => lead !== savedEmail))
      || !!(savedEmail && ['contested_hold', 'identity_conflict'].includes(withInstitutionReceipt.findProfileReview?.disposition));
    const withAddressAuthority = stored
      ? {
          ...withInstitutionReceipt,
          ...contactFields,
          ...(contactOnly ? { contactOnlyVerification: contactOnly } : {}),
          ...(pilotRow && stored.serverRepairReason ? { serverRepairReason: stored.serverRepairReason } : {}),
          ...(pilotRow && !freshIdentityReceipt && stored.needsIdentification ? { needsIdentification: true } : {}),
          ...(verifiedEmail ? { manualContactFields: stored.manualContactFields } : {}),
          ...(verifiedEmail && stored.addressChoice ? { addressChoice: stored.addressChoice } : {}),
          ...(pilotRow && stored.hasCoauthorCOI && !withInstitutionReceipt.hasCoauthorCOI ? {
            hasCoauthorCOI: true, coauthorCOIStrength: stored.coauthorCOIStrength,
            coauthorships: stored.coauthorships,
          } : {}),
          ...(pilotRow && stored.hasInstitutionCOI && !withInstitutionReceipt.hasInstitutionCOI ? {
            hasInstitutionCOI: true, institutionCOIDetails: stored.institutionCOIDetails,
          } : {}),
          addressConflictPending: preserveStoredTrue('addressConflictPending'),
          conflictRecordUnavailable: preserveStoredTrue('conflictRecordUnavailable'),
          addressVerificationRequired: needsAddressReview,
          contactEnrichment: {
            ...(withInstitutionReceipt.contactEnrichment || {}),
            ...contactFields,
            addressConflictPending: preserveStoredTrue('addressConflictPending'),
            conflictRecordUnavailable: preserveStoredTrue('conflictRecordUnavailable'),
            addressVerificationRequired: needsAddressReview,
          },
        }
      : withInstitutionReceipt;
    // This marker is server-owned and fail-closed. A roster refresh may carry a
    // stale or missing browser copy, but only authenticated confirmation should
    // clear the stored review requirement.
    const withIdentityReviewReason = stored?.serverIdentityReviewReason
      ? { ...withAddressAuthority, serverIdentityReviewReason: stored.serverIdentityReviewReason }
      : withAddressAuthority;
    if (!stored || !hasStoredStaffAuthority(stored)) return withIdentityReviewReason;
    const confirmation = stored.staffIdentityConfirmation;
    const email = confirmation.email || null;
    const website = confirmation.website || null;
    const affiliation = confirmation.affiliation || null;
    return {
      ...pruneCandidateForRoster({
        ...withIdentityReviewReason,
        name: stored.name || withIdentityReviewReason.name,
        email,
        emailSource: email ? 'manual' : null,
        website,
        websiteSource: website ? 'manual' : null,
        affiliation,
        affiliationSource: 'staff_manual',
        manualContactFields: stored.manualContactFields,
        contactEnrichment: {
          ...(withIdentityReviewReason.contactEnrichment || {}),
          email,
          emailSource: email ? 'manual' : null,
          website,
          websiteSource: website ? 'manual' : null,
          affiliation,
          affiliationSource: 'staff_manual',
        },
        pdIdentityConfirmed: true,
        pdIdentityConfirmationId: stored.pdIdentityConfirmationId,
        staffIdentityConfirmation: confirmation,
      }),
      ...(verifiedEmail === email && stored.addressChoice ? { addressChoice: stored.addressChoice } : {}),
      ...(identityReceipt
        ? { serverIdentityDecisionReceipt: identityReceipt }
        : {}),
      ...(institutionReceipt
        ? { serverInstitutionEvidenceReceipt: institutionReceipt }
        : {}),
    };
  });
}


export async function getReviewerRoster({ requestId, profileId }) {
  const roster = await listForRequest(requestId);
  const findHandoff = await getFindHandoff(requestId, profileId);
  const reconciled = await withDalContext('workbench-reviewer-roster-get', () => (
    reconcileRosterEngagement({ requestId, roster })
  ));
  const candidateKeys = ['active', 'excluded', 'ineligible', 'blocked']
    .flatMap((bucket) => (Array.isArray(reconciled?.[bucket]) ? reconciled[bucket] : []))
    .map((candidate) => candidate?.candidateKey)
    .filter(Boolean);
  let repairRequests = [];
  let repairRequestsUnavailable = false;
  try {
    repairRequests = await listOpenAddressRepairRequests({ requestId, candidateKeys });
  } catch (error) {
    repairRequestsUnavailable = true;
    console.error('reviewer-roster repair request lookup failed:', error.message);
  }
  return {
    success: true,
    ...reconciled,
    ...(findHandoff ? { findHandoff } : {}),
    repairRequests,
    repairRequestsUnavailable,
  };
}

export async function recordReviewerRosterCandidates({ requestId, candidates }) {
  if (candidates.some(isServerManagedApplicantCandidate)) {
    rejectRosterRequest(400, {
      error: 'Applicant-recommended roster rows are server-managed',
      code: 'server_managed_applicant_candidate',
    });
  }
  // Prune server-side too — never persist raw enrichment internals even if a
  // client sent them. Eligibility is server-issued evidence: overwrite the
  // browser's fields from the request/candidate-bound receipt, or clear them.
  const indexedPruned = await Promise.all(candidates.map(async (candidate, inputIndex) => {
    const compact = stripClientRosterAuthority(pruneCandidateForRoster(candidate));
    if (!compact?.name) return { inputIndex, candidate: null };
    const receipt = await verifyAutomatedIdentityAttestation(
      compact.automatedIdentityAttestation,
      { requestId, candidate: compact },
    );
    const institutionEvidenceReceipt = await verifyInstitutionEvidenceAttestation(
      compact.institutionEvidenceAttestation,
      { requestId, candidate: compact },
    );
    const eligibilityStatus = receipt.valid && receipt.eligibilityEvidenceBound
      && (receipt.eligibilityStatus === 'deceased' || receipt.eligibilityStatus === 'emeritus')
      ? receipt.eligibilityStatus
      : 'unknown';
    const preserveEvidence = eligibilityStatus !== 'unknown';
    const bound = bindServerRosterCandidateKey(compact, receipt);
    const institutionEvidenceBound = institutionEvidenceReceipt.valid
      && institutionEvidenceReceipt.candidateKey === bound.candidateKey;
    const identityReceipt = receipt.valid && receipt.identityDecisionBound === true
      ? createServerIdentityDecisionReceipt(bound)
      : null;
    const serverInstitutionEvidenceReceipt = institutionEvidenceBound
      ? createServerInstitutionEvidenceReceipt({
          requestId,
          candidate: bound,
          expiresAt: institutionEvidenceReceipt.expiresAt,
        })
      : null;
    const trustedInstitutionEvidence = institutionEvidenceBound
      ? institutionEvidenceProjection(bound)
      : { independentIdentity: null, affiliationAssertions: [] };
    const boundWithoutInstitutionEvidence = stripClientInstitutionEvidence(bound);
    return { inputIndex, candidate: {
      ...boundWithoutInstitutionEvidence,
      ...(identityReceipt
        ? { serverIdentityDecisionReceipt: identityReceipt }
        : {}),
      ...(serverInstitutionEvidenceReceipt
        ? { serverInstitutionEvidenceReceipt }
        : {}),
      ...(institutionEvidenceBound && trustedInstitutionEvidence.independentIdentity
        ? { independentIdentity: trustedInstitutionEvidence.independentIdentity }
        : {}),
      ...(institutionEvidenceBound && trustedInstitutionEvidence.affiliationAssertions.length > 0
        ? { affiliationAssertions: trustedInstitutionEvidence.affiliationAssertions }
        : {}),
      ...(institutionEvidenceBound
        ? { affiliationAssertionsComplete: trustedInstitutionEvidence.affiliationAssertionsComplete }
        : {}),
      eligibilityStatus,
      eligibilityReason: preserveEvidence ? compact.eligibilityReason : null,
      eligibilityEvidence: preserveEvidence ? compact.eligibilityEvidence : null,
      contactEnrichment: {
        ...compact.contactEnrichment,
        eligibilityStatus,
        eligibilityReason: preserveEvidence ? compact.contactEnrichment?.eligibilityReason : null,
        eligibilityEvidence: preserveEvidence ? compact.contactEnrichment?.eligibilityEvidence : null,
      },
    } };
  }));
  const validInputs = indexedPruned.filter(({ candidate }) => candidate);
  const revisions = new Map();
  const authoritativePruned = await preserveStoredRosterAuthority(
    requestId,
    validInputs.map(({ candidate }) => candidate),
    revisions,
  );
  const stored = await recordSurfaced(requestId, authoritativePruned, { includeOutcomes: true, revisions });
  const outcomesByInputIndex = new Map(indexedPruned
    .filter(({ candidate }) => !candidate)
    .map(({ inputIndex }) => [inputIndex, {
      inputIndex,
      candidateKey: null,
      status: 'invalid',
    }]));
  for (const outcome of stored.outcomes) {
    const sourceInput = validInputs[outcome.inputIndex];
    if (!sourceInput) continue;
    outcomesByInputIndex.set(sourceInput.inputIndex, {
      ...outcome,
      inputIndex: sourceInput.inputIndex,
      candidateKey: authoritativePruned[outcome.inputIndex]?.candidateKey || outcome.candidateKey || null,
    });
  }
  const outcomes = candidates.map((_, inputIndex) => outcomesByInputIndex.get(inputIndex) || ({
    inputIndex,
    candidateKey: null,
    status: 'invalid',
  }));
  const success = outcomes.every(({ status }) => status === 'recorded' || status === 'unchanged');
  return { success, recorded: stored.recorded, outcomes };
}

async function authorizeContactWrite(requestId, actor, context, deniedMessage = CONTACT_AUTH_ERRORS.get(403)) {
  await withDalContext(context, async () => {
    try {
      await authorizeReviewerRequestMutation({
        profileId: actor.actorProfileId, callerSystemId: actor.actorSystemUserId, requestIds: [requestId],
      });
    } catch (error) {
      if (error instanceof ServiceHttpError && CONTACT_AUTH_ERRORS.has(error.httpStatus)) {
        rejectRosterRequest(error.httpStatus, { error: error.httpStatus === 403 ? deniedMessage : CONTACT_AUTH_ERRORS.get(error.httpStatus) });
      }
      throw error;
    }
  });
}

export async function mutateReviewerRoster({
  requestId,
  action,
  candidate,
  candidateKey,
  updates,
  candidateRefs,
  actor,
}) {
  if (action === 'complete_find_handoff') {
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(updates?.caseId || '')) {
      rejectRosterRequest(400, { error: 'Reload the open staff discovery case.' });
    }
    const selected = await withDalContext('workbench-find-handoff-complete', async () => {
      await authorizeReviewerRequestMutation({
        profileId: actor?.actorProfileId, callerSystemId: actor?.actorSystemUserId, requestIds: [requestId],
      });
      return listSelectedReviewers(requestId);
    });
    if (!selected.some(row => row.wmkf_appreviewersuggestionid === updates?.suggestionId)) rejectRosterRequest(409, { error: 'Save a reviewer to Candidates before completing staff discovery.' });
    if (!await completeFindHandoff(requestId, actor?.actorProfileId, updates.caseId)) {
      rejectRosterRequest(409, { error: 'Only the current case owner can complete this discovery. Reload Find.' });
    }
    return { success: true };
  }
  if (action === 'save_find_contact_only') {
    if (!(await staffContactRequestEnabled(requestId))) rejectRosterRequest(404, { error: 'Staff contact verification is available for J27 Research proposals.' });
    if (!actor?.actorProfileId) rejectRosterRequest(403, { error: 'A staff profile is required' });
    if (typeof candidateKey !== 'string' || !candidateKey || candidateKey.length > 1200
        || typeof updates?.revision !== 'string' || !updates.revision) {
      rejectRosterRequest(400, { error: 'Reload the Find row before saving its contact' });
    }
    await authorizeContactWrite(requestId, actor, 'workbench-find-contact-only');
    const [stored] = await findCandidatesByKeys(requestId, [candidateKey]);
    const email = normalizeAddress(updates.email);
    if (stored?.rosterStatus !== 'active' || stored.rosterUpdatedAt !== updates.revision
        || isServerManagedApplicantCandidate(stored) || !heldFindContactEmails(stored).includes(email)) {
      rejectRosterRequest(409, { error: 'The Find lead changed. Reload and review the current row.' });
    }
    let evidence;
    try {
      evidence = { email, ...buildAttestation({ requestId, candidateKey,
        actorProfileId: String(actor.actorProfileId), actorSystemUserId: actor.actorSystemUserId,
        evidenceType: 'institution_page', evidenceUrl: updates.evidenceUrl }) };
    } catch {
      rejectRosterRequest(400, { error: 'Enter a valid institutional source URL.' });
    }
    const revision = await saveFindContactOnly(requestId, candidateKey, updates.revision, evidence);
    if (!revision) rejectRosterRequest(409, { error: 'The Find row changed during save. Reload before retrying.' });
    return { success: true, revision, contactOnlyVerification: evidence };
  }
  if (action === 'exclude') {
    if (!candidate || !candidate.name) {
      rejectRosterRequest(400, { error: 'candidate (with name) is required to exclude' });
    }
    let candidateToExclude = stripClientInstitutionEvidence(
      stripClientRosterAuthority(pruneCandidateForRoster(candidate)),
    );
    if (isServerManagedApplicantCandidate(candidate)) {
      candidateToExclude = await authoritativeApplicantCandidate(requestId, candidate);
      if (!candidateToExclude) {
        rejectRosterRequest(409, { error: 'Applicant reviewer row is stale or missing; reload before excluding it.' });
      }
    } else {
      [candidateToExclude] = await preserveStoredRosterAuthority(requestId, [candidateToExclude]);
    }
    const exclusion = await setExcluded(requestId, candidateToExclude);
    if (exclusion?.outcome === 'saved') {
      rejectRosterRequest(409, {
        success: false,
        error: 'This reviewer is already on Invite. Remove them from this request on the Invite tab.',
        code: 'candidate_already_saved',
      });
    }
    if (exclusion?.outcome === 'missing') {
      rejectRosterRequest(409, {
        success: false,
        error: 'This reviewer changed while you were excluding them. Reload the reviewer roster before continuing.',
        code: 'candidate_no_longer_available',
      });
    }
    if (exclusion?.outcome === 'excluded') {
      await measureRosterAction(requestId, 'staff_excluded', candidateToExclude.candidateKey, null, 'excluded');
    } else if (exclusion?.outcome !== 'ineligible') {
      throw new Error('reviewer-roster.setExcluded: unexpected outcome');
    }
    return { success: true };
  }

  if (action === 'promote') {
    if (!candidateKey) rejectRosterRequest(400, { error: 'candidateKey is required to promote' });
    const [storedCandidate] = await findCandidatesByKeys(requestId, [candidateKey]);
    if (!storedCandidate || storedCandidate.rosterStatus !== 'excluded') {
      rejectRosterRequest(409, {
        success: false,
        error: 'Candidate is no longer excluded; reload the reviewer roster.',
        code: 'candidate_not_excluded',
      });
    }
    const promotionAuthority = await withDalContext('workbench-reviewer-roster-promote', () => (
      validateRosterPromotionEngagement({ requestId, candidate: storedCandidate })
    ));
    if (!promotionAuthority.allowed) rejectRosterRequest(409, { success: false, ...promotionAuthority });
    const promotedCandidate = await promote(requestId, candidateKey);
    if (!promotedCandidate) {
      rejectRosterRequest(409, {
        success: false,
        error: 'Candidate is no longer excluded; reload the reviewer roster.',
        code: 'candidate_not_excluded',
      });
    }
    await measureRosterAction(requestId, 'staff_restored', candidateKey, storedCandidate);
    // Applicant records contain server-only evidence. Find reloads its projected roster.
    if (promotedCandidate.suggestionId) return { success: true };
    return { success: true, candidate: promotedCandidate };
  }

  if (action === 'saved') {
    rejectRosterRequest(409, {
      error: 'Roster saved state is server-owned; use the reviewer promotion endpoint.',
      code: 'server_owned_transition',
    });
  }

  if (action === 'confirm_identity') {
    if (hasPilotEnrollment(requestId)) {
      if (!actor?.actorProfileId || !isGuid(actor.actorSystemUserId)) {
        rejectRosterRequest(403, { error: 'Sign in with a linked staff account to confirm this reviewer.' });
      }
      await authorizeContactWrite(requestId, actor, 'workbench-confirm-pilot-identity',
        'Only the lead Program Director or a superuser can confirm this reviewer’s identity.');
    }
    if (!candidate?.name || !candidate?.email) {
      rejectRosterRequest(400, { error: 'candidate name and email are required to confirm identity' });
    }
    let authoritativeCandidate = stripClientInstitutionEvidence(
      stripClientRosterAuthority(pruneCandidateForRoster(candidate)),
    );
    if (isServerManagedApplicantCandidate(candidate)) {
      authoritativeCandidate = await authoritativeApplicantCandidate(requestId, candidate);
      if (!authoritativeCandidate) {
        rejectRosterRequest(409, { error: 'Applicant reviewer row is stale or missing; reload before confirming identity.' });
      }
      if (authoritativeCandidate?.applicantKnownReviewer?.status !== 'known') {
        rejectRosterRequest(422, {
          error: 'The exact applicant-linked reviewer record must be available before identity can be confirmed.',
          code: 'applicant_hydration_required',
        });
      }
    }
    // Compare both the submitted name and the server-stored roster name. The
    // latter closes a renamed-payload bypass for ephemeral unverified rows, which
    // are recorded immediately before this rescue action.
    let storedCandidate = null;
    if (candidate.candidateKey) {
      [storedCandidate] = await findCandidatesByKeys(requestId, [candidate.candidateKey]);
    }
    const proposalAuthorMatch = await findProposalAuthorMatch(
      requestId,
      [authoritativeCandidate, storedCandidate],
    );
    if (proposalAuthorMatch) {
      rejectRosterRequest(422, {
        success: false,
        error: 'Proposal authors cannot be added as reviewers for their own request.',
        code: 'proposal_author_candidate',
      });
    }
    const manualCandidate = {
      ...authoritativeCandidate,
      email: candidate.email,
      emailSource: 'manual',
      website: candidate.website || null,
      websiteSource: candidate.website ? 'manual' : null,
      affiliation: candidate.affiliation || null,
      affiliationSource: 'staff_manual',
      contactEnrichment: {
        ...(authoritativeCandidate.contactEnrichment || {}),
        email: candidate.email,
        emailSource: 'manual',
        website: candidate.website || null,
        websiteSource: candidate.website ? 'manual' : null,
        affiliation: candidate.affiliation || null,
        affiliationSource: 'staff_manual',
      },
    };
    const confirmed = await confirmIdentity(requestId, pruneCandidateForRoster(manualCandidate), {
      actorProfileId: actor?.actorProfileId || null,
      actorSystemUserId: actor?.actorSystemUserId || null,
    });
    if (!confirmed) {
      rejectRosterRequest(409, { error: 'Candidate is no longer active; reload before confirming identity.' });
    }
    await measureRosterAction(requestId, 'staff_identity_confirmed', candidate.candidateKey, storedCandidate || confirmed.candidate);
    return { success: true, ...confirmed };
  }

  if (action === 'update_contact_draft') {
    const allowedFields = new Set(['website', 'affiliation']);
    const updateKeys = updates && typeof updates === 'object' && !Array.isArray(updates)
      ? Object.keys(updates)
      : [];
    if (typeof candidateKey !== 'string' || !candidateKey.trim() || candidateKey.trim().length > 1024) {
      rejectRosterRequest(400, { error: 'candidateKey is required and must not exceed 1024 characters' });
    }
    if (updateKeys.length === 0 || updateKeys.some((field) => !allowedFields.has(field))) {
      rejectRosterRequest(400, {
        error: 'updates must contain only website and/or affiliation',
        code: 'invalid_contact_draft',
      });
    }
    if (updateKeys.some((field) => updates[field] !== null && typeof updates[field] !== 'string')) {
      rejectRosterRequest(400, { error: 'website and affiliation must be strings or null' });
    }
    const website = typeof updates.website === 'string' ? updates.website.trim() : updates.website;
    const affiliation = typeof updates.affiliation === 'string' ? updates.affiliation.trim() : updates.affiliation;
    if (website && website.length > 500) {
      rejectRosterRequest(400, { error: 'website exceeds 500 characters' });
    }
    if (website) {
      let parsedWebsite = null;
      try {
        parsedWebsite = new URL(website);
      } catch { /* handled below */ }
      if (
        !parsedWebsite
        || !['http:', 'https:'].includes(parsedWebsite.protocol)
        || ContactParser.isDocumentUrl(website)
      ) {
        rejectRosterRequest(400, {
          error: 'website must be an http(s) profile page, not a document link',
          code: 'invalid_contact_draft',
        });
      }
    }
    if (affiliation && affiliation.length > 500) {
      rejectRosterRequest(400, { error: 'affiliation exceeds 500 characters' });
    }
    let updatedCandidate = null;
    try {
      updatedCandidate = await updateContactDraft(requestId, candidateKey, {
        ...(Object.prototype.hasOwnProperty.call(updates, 'website') ? { website } : {}),
        ...(Object.prototype.hasOwnProperty.call(updates, 'affiliation') ? { affiliation } : {}),
      });
    } catch (error) {
      if (error?.code === 'invalid_contact_draft') {
        rejectRosterRequest(400, { error: error.message, code: error.code });
      }
      throw error;
    }
    if (!updatedCandidate) {
      rejectRosterRequest(409, {
        error: 'Candidate changed or is no longer active; reload before editing contact details.',
        code: 'candidate_stale',
      });
    }
    await measureRosterAction(requestId, 'staff_contact_edited', candidateKey, updatedCandidate);
    return { success: true, candidate: updatedCandidate };
  }

  if (action === 'remove_previous_results') {
    // Do not impose a per-key character cap: server-generated fallback keys
    // contain an encoded affiliation fingerprint and can legitimately be long.
    // Aggregate input remains bounded by MAX_PREVIOUS_RESULT_KEYS + the 2 MB body
    // limit, and the store requires an exact request/key/timestamp match.
    const invalidRefs = !Array.isArray(candidateRefs)
      || candidateRefs.length === 0
      || candidateRefs.length > MAX_PREVIOUS_RESULT_KEYS
      || candidateRefs.some((ref) => (
        !ref
        || typeof ref.candidateKey !== 'string'
        || !ref.candidateKey.trim()
        || typeof ref.updatedAt !== 'string'
        || !ref.updatedAt.trim()
        || ref.updatedAt.length > 80
      ));
    if (invalidRefs) {
      rejectRosterRequest(400, { error: `candidateRefs[] must contain 1-${MAX_PREVIOUS_RESULT_KEYS} valid key/timestamp pairs` });
    }
    const result = await removePreviousActiveSearchResults(requestId, candidateRefs);
    // The client installs these buckets as the roster, so they get the same
    // Dataverse reconciliation as GET: a handled or staff-removed applicant
    // card stays out of Find, and the Already-handled list stays populated.
    // The deletion is already committed, so a failed read still reports it,
    // with no buckets; the client must reload the roster before Find acts.
    try {
      const reconciled = await withDalContext('workbench-reviewer-roster-remove-previous', () => (
        reconcileRosterEngagement({ requestId, roster: result })
      ));
      return { success: true, ...reconciled };
    } catch (error) {
      console.warn('[reviewer-roster] remove_previous_results reconciliation unavailable:', error?.code || error?.name || 'Error');
      return {
        success: true,
        removed: result.removed,
        removedKeys: result.removedKeys,
        rosterRefreshFailed: true,
      };
    }
  }

  rejectRosterRequest(400, {
    error: 'Unknown action (expected exclude | promote | saved | confirm_identity | update_contact_draft | remove_previous_results)',
  });
}
