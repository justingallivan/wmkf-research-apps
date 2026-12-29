import { isGuid } from '../../utils/guid';
import { hasPilotEnrollment } from './peer-review-pilot';
/**
 * Workbench — applicant-reviewer promotion service
 * (Route→Service Consolidation Plan, Stage 4 wave).
 *
 * Holds ALL business logic for POST /api/workbench/promote-applicant-reviewer;
 * the route is a thin shell (method dispatch, auth, GUID validation, DAL
 * context, HTTP mapping). Explicitly promotes one applicant-recommended
 * reviewer into the request's candidate pool by selecting the existing
 * wmkf_appreviewersuggestion junction row (applicant ingestion creates these
 * rows unselected; this is the PD action that flips wmkf_selected=true).
 *
 * Contact is resolved FIRST. The suggestion enters Invite only after its
 * canonical person has an authoritative email. The server then finalizes the
 * roster transition; a roster-anchor failure is the only non-fatal partial
 * success because the canonical suggestion is already selected.
 * A fresh synthetic capability permits a fictional Factory identity to use its
 * immutable canonical contact without scholarly identity/institution evidence.
 * It never permits person edits or browser-owned authority. Protected roster
 * states refuse; a missing Factory roster uses a server-created exact anchor.
 *
 * Contract (plan Decision 3): plain args, plain 200 body; throws
 * ServiceHttpError 404 (suggestion not for this request) / 400 (not
 * applicant-recommended; adapter's applicant-excluded refusal translated to
 * the same 400) with the default `{ error }` envelope. Typed-error
 * passthrough precedes the applicant-excluded translation (P1m note 4).
 * ASSUMES a trusted DAL context already exists.
 */

import { authorizeReviewerRequestMutation } from '../reviewer-request-authorization';
import * as reviewerSuggestionAdapter from '../../dataverse/adapters/reviewer-suggestion';
import { APPLICANT_DISPOSITION_MAP } from '../../dataverse/adapters/reviewer-suggestion';
import { reviewerEngagementProjection } from '../../../shared/utils/reviewer-engagement';
import * as potentialReviewerAdapter from '../../dataverse/adapters/potential-reviewer';
import * as researcherAdapter from '../../dataverse/adapters/researcher';
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request.js';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle.js';
import { translateDuplicateKeyError } from '../../dataverse/duplicate-key';
import {
  findCandidateBySuggestion,
  findAddressTrustReceipt,
  finalizeCandidatePromotion,
} from '../reviewer-roster-store';
import { isAntiScrapeMunge, pickVettedEmail, pickAssertedEmailPair, projectAdvisoryReviewerContact } from '../../utils/reviewer-vetted-email';
import { ServiceHttpError } from '../service-http-error';
import NotificationService from '../notification-service';
import { loadApplicantKnownReviewerContext } from './applicant-known-reviewer-service';
import { resolveReviewerBindCapability } from '../test-requests/synthetic-reviewer-capability.js';
import { projectCanonicalApplicantContact } from '../../utils/applicant-known-reviewer';
import { emailConfidence } from '../../utils/reviewer-invite';
import { reviewerSuggestionCandidateKey } from '../../utils/reviewer-candidate-key';
import {
  createStaffVerifiedState,
  normalizeAddress,
  parseAddressTrustState,
  receiptCanResolveConflict,
  staffAddressChoiceProjection,
} from '../../utils/reviewer-address-trust';
import { withRemediation } from '../../utils/reviewer-remediation';
import {
  recordInstitutionMeasurement,
  classifiedOutcome,
} from '../reviewer-institution-measurement';
import { loadCoiContext } from '../reviewer-request-context';
import { createInstitutionIdentityResolver } from '../institution-identity-resolver';
import { recomputeReviewerInstitutionCOI } from '../reviewer-institution-coi-screen';
import {
  hasServerInstitutionEvidenceReceipt,
  reviewerInstitutionPhase2Enabled,
} from '../reviewer-institution-evidence-attestation';

async function measureApplicantPromotion(requestId, candidate, eventType, outcomeCategory) {
  if (!candidate) return;
  try {
    await recordInstitutionMeasurement({
      requestId, candidate, eventType, captureSource: 'stored_roster', outcomeCategory,
    });
  } catch (error) {
    console.warn('[promote-applicant-reviewer] institution measurement unavailable:', error?.code || error?.name || 'Error');
  }
}

// Persist the PD's hand-corrections (the ONLY fields the client marked manual) to
// the suggestion's OWN person record, then report what landed. Mirrors the
// my-candidates hand-edit contract: conflict-safe fields first, the alt-key-
// constrained email LAST and isolated, source FORCED to 'manual' server-side (never
// trust a client source label — Codex/save-candidates trust-boundary defense). The
// A contact failure blocks promotion: selected Invite rows must never be created
// with a missing or conflicted canonical address.
async function writePromotedContact(personId, contact, { actingUserSystemId }) {
  const savedFields = [];
  if (!personId || !contact || typeof contact !== 'object') return { savedFields, contactError: null };

  const affiliation = typeof contact.affiliation === 'string' ? contact.affiliation : undefined;
  const website = typeof contact.website === 'string' ? contact.website : undefined;
  const hIndex = contact.hIndex === undefined ? undefined : contact.hIndex;

  try {
    if (affiliation !== undefined) {
      await potentialReviewerAdapter.update(personId, { affiliation }, { actingUserSystemId });
      savedFields.push('affiliation');
    }
    const researcherUpdates = {};
    if (affiliation !== undefined) researcherUpdates.affiliation = affiliation;
    if (website !== undefined) researcherUpdates.website = website;
    if (hIndex !== undefined) researcherUpdates.hIndex = hIndex;
    if (Object.keys(researcherUpdates).length > 0) {
      await researcherAdapter.updateById(personId, researcherUpdates, { actingUserSystemId });
      if (website !== undefined) savedFields.push('website');
      if (hIndex !== undefined) savedFields.push('hIndex');
    }
  } catch (err) {
    // Non-email writes do not alt-key conflict; report unexpected write failure
    // to the caller before lifecycle promotion.
    console.error('promote-applicant-reviewer contact write (safe fields) failed:', err);
    return { savedFields, contactError: { code: 'contact_write_failed', message: 'The contact correction could not be saved; retry before promoting.' } };
  }

  return { savedFields, contactError: null };
}

function promotionError(message, httpStatus, code, extra = {}) {
  return new ServiceHttpError(message, {
    httpStatus,
    body: withRemediation({ error: message, message, code, ...extra }),
  });
}

// Advise-only (owner decision 2026-12-29): when the server's roster card has an
// address that is not vetted (identity unresolved or address unproven), it is
// still used, as an unchecked address. A source that Invite would treat as
// send-ready is dropped, so an unconfirmed address never arrives send-ready.
function uncheckedRosterEmail(rosterCandidate) {
  const email = projectAdvisoryReviewerContact(rosterCandidate)?.email || null;
  if (!email) return null;
  const pair = pickAssertedEmailPair(rosterCandidate);
  const source = pair && pair.email.toLowerCase() === email ? pair.source : null;
  return {
    email,
    source: source && emailConfidence({ email, emailSource: source }).action !== 'ready' ? source : null,
  };
}

async function prepareApplicantAddressTrust({
  requestId,
  personId,
  rosterCandidate,
  contact,
}) {
  let currentPerson;
  try {
    currentPerson = await potentialReviewerAdapter.getById(personId);
  } catch {
    throw promotionError(
      'Reviewer contact could not be verified; retry the promotion',
      503,
      'identity_unavailable',
    );
  }
  const manualEmail = typeof contact?.email === 'string' ? contact.email.trim().toLowerCase() : '';
  const vetted = pickVettedEmail(rosterCandidate) || uncheckedRosterEmail(rosterCandidate);
  const storedEmail = typeof currentPerson?.wmkf_emailaddress === 'string'
    ? currentPerson.wmkf_emailaddress.trim().toLowerCase()
    : '';
  const foundEmail = typeof vetted?.email === 'string' ? vetted.email.trim().toLowerCase() : '';
  const initialTrust = parseAddressTrustState(
    currentPerson?.wmkf_addresstruststatejson,
    { storedEmail: currentPerson?.wmkf_emailaddress },
  );
  const initialPendingConflict = initialTrust.valid && initialTrust.state.status === 'conflict_pending'
    ? initialTrust.state.conflict
    : null;
  if (rosterCandidate?.conflictRecordUnavailable === true && !initialPendingConflict) {
    throw promotionError(
      'The address conflict could not be restored. Retry the check or create a repair request before promotion.',
      409,
      'conflict_record_unavailable',
      { storedEmail: storedEmail || null, foundEmail: foundEmail || null },
    );
  }
  let receipt = null;
  let verifiedConflictEmail = '';

  if (!manualEmail && storedEmail && rosterCandidate?.applicantContactMismatch === true
    && foundEmail && foundEmail !== storedEmail) {
    receipt = await findAddressTrustReceipt(requestId, rosterCandidate.candidateKey).catch(() => null);
    const receiptEmail = typeof receipt?.email === 'string' ? receipt.email.trim().toLowerCase() : '';
    const pendingConflict = initialPendingConflict;
    if (
      receipt?.personConfirmed === true
      && (receiptEmail === storedEmail || receiptEmail === foundEmail)
      && pendingConflict
      && !receiptCanResolveConflict(receipt, pendingConflict)
    ) {
      throw promotionError(
        'The saved verification predates the current address conflict. Review the email choice again.',
        409,
        'address_verification_required',
        { decision: 'needs_address_verification' },
      );
    }
    if (
      receipt?.personConfirmed === true
      && (receiptEmail === storedEmail || receiptEmail === foundEmail)
      && pendingConflict
      && receiptCanResolveConflict(receipt, pendingConflict)
    ) {
      verifiedConflictEmail = receiptEmail;
    } else {
      throw promotionError(
        pendingConflict
          ? 'The stored and newly found addresses differ. Review the email choice before promotion.'
          : 'The address conflict could not be restored. Retry the check or create a repair request before promotion.',
        409,
        pendingConflict ? 'email_mismatch' : 'conflict_record_unavailable',
        { storedEmail, foundEmail },
      );
    }
  }

  const email = manualEmail || verifiedConflictEmail || storedEmail || foundEmail;
  const source = manualEmail
    ? 'manual'
    : (storedEmail ? currentPerson?.wmkf_emailsource : vetted?.source);
  if (!email) {
    throw promotionError(
      'Add and verify an email before promoting this reviewer',
      422,
      'missing_verified_email',
      { decision: 'missing_email' },
    );
  }

  const desiredReadiness = emailConfidence({ email, emailSource: source });
  const currentReadiness = emailConfidence(currentPerson || {});
  // Advise-only (owner decision 2026-12-29): an unchecked address no longer
  // needs a receipt. One is still read when it exists, so an optional staff
  // verification keeps upgrading the address. A receipt stays REQUIRED only
  // where a stored address is contradicted.
  const requiresReceipt = currentReadiness.action === 'blocked'
    // A staff-selected side of a stored/found mismatch is always an explicit
    // adjudication, even if the earlier conflict-state write failed and the
    // stored source would otherwise classify as ready.
    || !!verifiedConflictEmail;
  let needsAttestation = requiresReceipt
    || desiredReadiness.action === 'quick_check'
    || desiredReadiness.action === 'research_only';

  if (needsAttestation) {
    if (!receipt) {
      try {
        receipt = await findAddressTrustReceipt(requestId, rosterCandidate.candidateKey);
      } catch {
        if (requiresReceipt) {
          throw promotionError(
            'Could not verify the saved address attestation. Retry before promotion.',
            503,
            'identity_unavailable',
          );
        }
        receipt = null;
      }
    }
    const receiptEmail = typeof receipt?.email === 'string' ? receipt.email.trim().toLowerCase() : '';
    if (!receipt?.receiptId || receipt.personConfirmed !== true || receiptEmail !== email) {
      if (requiresReceipt) {
        throw promotionError(
          'Verify this exact address from the Find card before promoting the reviewer.',
          422,
          'address_verification_required',
          { decision: 'needs_address_verification' },
        );
      }
      // No matching verification: promote with the address as it stands.
      needsAttestation = false;
      receipt = null;
    }
  }

  let addressTrustStateJson;
  let persistedSource = source;
  if (needsAttestation) {
    const currentTrust = parseAddressTrustState(
      currentPerson?.wmkf_addresstruststatejson,
      { storedEmail: currentPerson?.wmkf_emailaddress },
    );
    const preservedChoice = receipt?.evidenceType === 'staff_address_choice'
      && currentTrust.valid
      && currentTrust.state.status === 'staff_verified'
      ? staffAddressChoiceProjection(currentTrust.state, {
          email,
          requestId,
          candidateKey: rosterCandidate.candidateKey,
          receipt,
        })
      : null;
    if (receipt?.evidenceType === 'staff_address_choice' && preservedChoice) {
      addressTrustStateJson = JSON.stringify(currentTrust.state);
    } else if (currentTrust.valid && currentTrust.state.status === 'conflict_pending') {
      const allowed = new Set([
        currentTrust.state.conflict.storedEmail,
        currentTrust.state.conflict.foundEmail,
      ]);
      if (!allowed.has(email)) {
        throw promotionError(
          'The address conflict changed. Review the current email choice again.',
          409,
          'address_verification_required',
          { decision: 'needs_address_verification' },
        );
      }
      if (!receiptCanResolveConflict(receipt, currentTrust.state.conflict)) {
        throw promotionError(
          'The saved verification predates the current address conflict. Review the email choice again.',
          409,
          'address_verification_required',
          { decision: 'needs_address_verification' },
        );
      }
      addressTrustStateJson = JSON.stringify(createStaffVerifiedState({
        email,
        actorProfileId: receipt.actorProfileId,
        actorSystemUserId: receipt.actorSystemUserId,
        requestId,
        candidateKey: rosterCandidate.candidateKey,
        evidenceType: receipt.evidenceType,
        evidenceUrl: receipt.evidenceUrl,
        note: receipt.note,
        attestedAt: receipt.attestedAt,
        resolution: {
          conflict: currentTrust.state.conflict,
          decision: email === currentTrust.state.email ? 'keep_stored' : 'use_found',
          actorProfileId: receipt.actorProfileId || null,
          actorSystemUserId: receipt.actorSystemUserId || null,
          resolvedAt: new Date().toISOString(),
        },
      }));
    } else if (receipt?.evidenceType === 'staff_address_choice') {
      throw promotionError(
        'The recorded email choice no longer matches this reviewer. Reload and review the current choice again.',
        409,
        'address_verification_required',
        { decision: 'needs_address_verification' },
      );
    } else {
      addressTrustStateJson = JSON.stringify(createStaffVerifiedState({
        email,
        actorProfileId: receipt.actorProfileId,
        actorSystemUserId: receipt.actorSystemUserId,
        requestId,
        candidateKey: rosterCandidate.candidateKey,
        evidenceType: receipt.evidenceType,
        evidenceUrl: receipt.evidenceUrl,
        note: receipt.note,
        attestedAt: receipt.attestedAt,
        resolution: null,
      }));
    }
    persistedSource = 'staff_verified';
  }

  return {
    currentPerson,
    email,
    source: persistedSource,
    addressTrustStateJson,
    shouldWrite: manualEmail.length > 0 || !storedEmail || !!addressTrustStateJson,
    attested: needsAttestation,
    // The plan fills an address onto a record that had none when it was read.
    fillsEmptyAddress: !manualEmail && !storedEmail,
    // The stored address the plan was built from.
    plannedStoredEmail: storedEmail,
    receipt: needsAttestation ? receipt : null,
  };
}

/**
 * Promote one applicant-recommended suggestion (flip selected), persist the
 * PD's safe hand-corrections, bind an exact verified address (using the
 * server-owned roster receipt when required), verify canonical contact, then
 * select the suggestion.
 *
 * @param {Object} args
 * @param {string} args.requestId - GUID (already validated by the shell)
 * @param {string} args.suggestionId - GUID (already validated by the shell)
 * @param {Object|undefined} args.contact - client-marked manual fields only
 * @param {string|undefined} args.expectedAddress - address the card displayed; refused with
 *   409 `reviewer_address_changed` when the address that would be used differs
 * @param {string|number} [args.profileId] Authenticated staff profile for pilot authorization.
 * @param {string|null} args.actingUserSystemId
 * @returns {Promise<{ success: true, suggestionId: string, savedFields: string[],
 *   partialSuccess: boolean, contactError: Object|null }>}
 * @throws {ServiceHttpError} 404 not-for-this-request; 400 not-recommended /
 *   applicant-excluded refusal
 */
export async function promoteApplicantReviewer({ requestId, suggestionId, contact, expectedAddress, actingUserSystemId, profileId }) {
  // The address the card displayed when the PD chose to add this reviewer. When
  // sent, the address actually used must still be that one.
  const expectedEmail = typeof expectedAddress === 'string' ? expectedAddress.trim().toLowerCase() : '';
  const assertExpectedAddress = (email) => {
    if (expectedEmail && String(email || '').trim().toLowerCase() !== expectedEmail) {
      throw promotionError(
        'This reviewer’s address changed after the card was shown. Reload and check it before adding.',
        409,
        'reviewer_address_changed',
      );
    }
  };
  let measurementRosterCandidate = null;
  try {
    const row = await reviewerSuggestionAdapter.findById(suggestionId);
    if (!row || String(row._wmkf_request_value || '').toLowerCase() !== requestId.toLowerCase()) {
      throw new ServiceHttpError('Applicant reviewer suggestion not found for this request', { httpStatus: 404 });
    }
    if (row.wmkf_applicantdisposition !== APPLICANT_DISPOSITION_MAP.recommended) {
      throw new ServiceHttpError('Only applicant-recommended reviewers can be promoted', { httpStatus: 400 });
    }
    const initialEngagement = reviewerEngagementProjection(row);
    if (initialEngagement.handled) {
      const code = initialEngagement.declined ? 'reinvite_unavailable' : 'already_handled';
      throw new ServiceHttpError(
        initialEngagement.declined
          ? 'This reviewer already declined this proposal and can’t be invited to it again.'
          : 'This reviewer has already entered the engagement lifecycle.',
        {
          httpStatus: 409,
          body: {
            error: initialEngagement.declined
              ? 'This reviewer already declined this proposal and can’t be invited to it again.'
              : 'This reviewer has already entered the engagement lifecycle.',
            code,
            stage: initialEngagement.stage,
          },
        },
      );
    }

    // Resolve the request's cycle BEFORE any write, so the selection PATCH can
    // stamp it on rows that arrive without one (J27 intake). A failed read
    // refuses the promotion untouched; the PD retries. An unlinked request
    // (null cycle) promotes without a fill.
    // Built outside the try so a restriction refusal is not reported as a
    // transient read failure (same shape as applicant-reviewers-service).
    const cycleExpand = linkedCycleExpand();
    let grantCycleCode = null;
    try {
      const request = await grantRequestAdapter.getById(requestId, {
        select: 'akoya_requestid',
        expand: cycleExpand,
      });
      if (!request) throw new Error('request not readable');
      grantCycleCode = linkedCycleCode(request);
    } catch {
      throw new ServiceHttpError('Couldn’t read the request’s cycle. Nothing was changed; try again.', {
        httpStatus: 503,
        body: {
          error: 'Couldn’t read the request’s cycle. Nothing was changed; try again.',
          code: 'request_cycle_unavailable',
        },
      });
    }

    const personId = row._wmkf_potentialreviewer_value;
    let binding;
    let bindingError;
    try {
      binding = await resolveReviewerBindCapability({ personId, requestId });
    } catch (error) {
      // Ordinary failures retain the existing roster/identity error precedence.
      // An unverified binding can never obtain the Factory-only exceptions.
      bindingError = error;
    }
    const castPerson = binding?.kind === 'synthetic';
    // Enrollment protects the shared request even for staff using the standard UI.
    const enrolled = hasPilotEnrollment(requestId);
    if (enrolled && (!profileId || !isGuid(actingUserSystemId))) {
      throw new ServiceHttpError('A linked staff account is required to select this reviewer.', { httpStatus: 403 });
    }
    const pilot = enrolled
      || castPerson && grantCycleCode === 'J27' && process.env.J27_REVIEWER_EVIDENCE === 'on'
      && ['development', 'test'].includes(process.env.NODE_ENV);
    if (pilot) {
      await authorizeReviewerRequestMutation({ profileId, callerSystemId: actingUserSystemId, requestIds: [requestId] });
    }

    // The enrichment path records direct deceased evidence in the
    // request-scoped roster before this action can be offered. Treat that
    // server-side evidence as authoritative. This read is a pre-mutation safety
    // boundary, so infrastructure failure must ask the caller to retry rather
    // than permitting an irreversible promotion without the check.
    let rosterCandidate = null;
    try {
      rosterCandidate = await findCandidateBySuggestion(requestId, suggestionId);
    } catch (err) {
      console.error('promote-applicant-reviewer eligibility read failed:', err);
      throw new ServiceHttpError('Reviewer eligibility could not be verified; retry the promotion', {
        httpStatus: 503,
        body: {
          error: 'Reviewer eligibility could not be verified; retry the promotion',
          code: 'eligibility_unavailable',
        },
      });
    }
    if (castPerson && contact && Object.keys(contact).length > 0) {
      throw promotionError('The factory reviewer identity cannot be edited during promotion', 409, 'synthetic_reviewer_identity_immutable');
    }
    if (castPerson && !normalizeAddress(binding.person.wmkf_emailaddress)) {
      throw promotionError('The Factory reviewer needs a valid stored email', 422, 'missing_verified_email');
    }
    // A fictional Factory identity needs no scholarly enrichment. Only the
    // fresh server capability can supply this missing-roster fallback.
    if (!rosterCandidate && castPerson) {
      rosterCandidate = {
        candidateKey: reviewerSuggestionCandidateKey(suggestionId),
        suggestionId,
        potentialReviewerId: personId,
        name: binding.person.wmkf_name || 'Factory test reviewer',
        email: binding.person.wmkf_emailaddress,
        isApplicantRecommended: true,
      };
    }
    if (!rosterCandidate) {
      throw new ServiceHttpError('Verify this reviewer before promoting them', {
        httpStatus: 422,
        body: {
          error: 'Verify this reviewer before promoting them',
          code: 'identity_verification_required',
        },
      });
    }
    if (typeof rosterCandidate.candidateKey !== 'string' || !rosterCandidate.candidateKey.trim()) {
      throw new ServiceHttpError('Verify this reviewer before promoting them', {
        httpStatus: 422,
        body: {
          error: 'Verify this reviewer before promoting them',
          code: 'identity_verification_required',
        },
      });
    }
    if (castPerson && rosterCandidate.rosterStatus
      && !['active', 'saved'].includes(rosterCandidate.rosterStatus)) {
      throw promotionError('This Factory reviewer is no longer active in Find; reload before retrying', 409, 'candidate_not_active');
    }
    // Fictional identities do not contribute scholarly institution measurements.
    measurementRosterCandidate = castPerson ? null : rosterCandidate;
    const eligibilityStatus = rosterCandidate?.eligibilityStatus
      || rosterCandidate?.contactEnrichment?.eligibilityStatus
      || 'unknown';
    if (rosterCandidate?.rosterStatus === 'ineligible' || eligibilityStatus === 'deceased') {
      throw new ServiceHttpError('This reviewer is not eligible because an official source reports the person is deceased', {
        httpStatus: 422,
        body: { error: 'This reviewer is not eligible because an official source reports the person is deceased', code: 'candidate_ineligible' },
      });
    }
    // Advise-only (owner decision 2026-12-29): an applicant-named reviewer whose
    // identity the resolver could not confirm is no longer withheld. This path
    // writes no resolver profile data (ORCID, Scholar, metrics, affiliation).
    // The address step below may use the roster card's address when the record
    // has none, and then only with a source Invite does not treat as ready.

    // Dormant Phase 2 save-boundary parity. When explicitly enabled, applicant
    // promotion uses the same server-loaded PI/applicant institution context and
    // additional-affiliation signal set as ordinary Find saves. This runs before
    // any contact or suggestion mutation; stale/missing evidence and provider
    // failures hold for retry.
    if (!castPerson && reviewerInstitutionPhase2Enabled()) {
      if (!hasServerInstitutionEvidenceReceipt({ requestId, candidate: rosterCandidate })) {
        throw new ServiceHttpError('Reviewer institution evidence is missing or stale; rerun enrichment before promotion', {
          httpStatus: 422,
          body: {
            error: 'Reviewer institution evidence is missing or stale; rerun enrichment before promotion',
            code: 'institution_evidence_required',
          },
        });
      }
      let coiContext;
      let institutionScreen;
      try {
        coiContext = await loadCoiContext(requestId, {
          includeCoPIs: false,
          requireCompleteInstitutions: true,
        });
        if (coiContext.piResolution?.state === 'failed') {
          throw Object.assign(new Error('PI institution resolution failed'), {
            code: 'pi_institution_lookup_unavailable',
          });
        }
        institutionScreen = await recomputeReviewerInstitutionCOI({
          candidate: rosterCandidate,
          institutionEntries: coiContext.institutionEntries,
          serverAffiliations: [
            rosterCandidate.applicantKnownReviewer?.affiliation,
          ].filter(Boolean),
          institutionIdentityResolver: createInstitutionIdentityResolver(),
          includeAdditionalAffiliations: true,
        });
      } catch (error) {
        console.warn('[promote-applicant-reviewer] institution COI screening unavailable:', error?.message || error);
        throw new ServiceHttpError('Reviewer institution conflicts could not be verified; retry the promotion', {
          httpStatus: 503,
          body: {
            error: 'Reviewer institution conflicts could not be verified; retry the promotion',
            code: error?.code || 'institution_coi_unavailable',
          },
        });
      }
      if (institutionScreen.decision && institutionScreen.decision.dropDecision !== 'exempt') {
        throw new ServiceHttpError('Candidate is at a proposal institution (institution COI); not promoted', {
          httpStatus: 422,
          body: {
            error: 'Candidate is at a proposal institution (institution COI); not promoted',
            code: 'institution_coi',
            institutionCOIDetails: institutionScreen.decision.candidate?.institutionCOIDetails || null,
          },
        });
      }
      if (institutionScreen.additionalCoi === 'incomplete') {
        throw new ServiceHttpError('An additional reviewer affiliation could not be classified as current or historical', {
          httpStatus: 422,
          body: {
            error: 'An additional reviewer affiliation could not be classified as current or historical',
            code: 'institution_coi_incomplete',
          },
        });
      }
    }

    const manualEmailAttempted = typeof contact?.email === 'string'
      && contact.email.trim().length > 0;
    if (manualEmailAttempted && isAntiScrapeMunge(contact.email)) {
      throw new ServiceHttpError('Enter a deliverable email address before promoting this reviewer', {
        httpStatus: 422,
        body: {
          error: 'Enter a deliverable email address before promoting this reviewer',
          code: 'anti_scrape_email',
        },
      });
    }
    if (bindingError) {
      if (bindingError.code === 'reviewer_person_inactive') {
        throw promotionError('This reviewer record is inactive and must be repaired before promotion', 422, 'person_inactive');
      }
      throw promotionError('Reviewer binding could not be verified; retry the promotion', 409, 'reviewer_binding_unavailable');
    }
    const addressPlan = castPerson
      ? { shouldWrite: false, email: binding.person.wmkf_emailaddress, source: binding.person.wmkf_emailsource }
      : await prepareApplicantAddressTrust({ requestId, personId, rosterCandidate, contact });
    // Before any mutation.
    if (!castPerson) assertExpectedAddress(addressPlan.email);
    const preflight = await loadApplicantKnownReviewerContext(personId, requestId);
    const preflightKnown = preflight.applicantKnownReviewer;
    // A fresh read, still before any mutation. A hand-entered address is the
    // PD's own change, so only the stored address is held to the card's.
    if (!castPerson && !manualEmailAttempted && preflightKnown.status === 'known' && preflightKnown.email) {
      assertExpectedAddress(preflightKnown.email);
    }
    if (preflightKnown.status === 'unavailable') {
      throw new ServiceHttpError('Reviewer contact could not be verified; retry the promotion', {
        httpStatus: 503,
        body: {
          error: 'Reviewer contact could not be verified; retry the promotion',
          code: 'contact_verification_unavailable',
        },
      });
    }
    if (preflightKnown.status === 'inactive') {
      throw new ServiceHttpError('This reviewer record is inactive and must be repaired before promotion', {
        httpStatus: 422,
        body: {
          error: 'This reviewer record is inactive and must be repaired before promotion',
          code: 'person_inactive',
          decision: 'person_inactive',
        },
      });
    }
    if (preflightKnown.status === 'email_conflict' && !manualEmailAttempted) {
      throw new ServiceHttpError('The stored email is owned by another or ambiguous reviewer record', {
        httpStatus: 409,
        body: {
          error: 'The stored email is owned by another or ambiguous reviewer record',
          code: 'email_conflict',
          decision: 'email_conflict',
        },
      });
    }

    // Resolve contact BEFORE promotion. Applicant rows already own a canonical
    // person/suggestion, but they must not enter Invite until that person has an
    // authoritative email. A duplicate-email conflict therefore withholds the
    // promotion instead of creating a selected-but-unsendable row.
    const { savedFields, contactError } = castPerson
      ? { savedFields: [], contactError: null }
      : await writePromotedContact(personId, contact, { actingUserSystemId });

    let addressWriteError = null;
    if (!contactError && addressPlan.shouldWrite) {
      try {
        const currentForWrite = await potentialReviewerAdapter.getById(personId);
        if (!currentForWrite?._etag) {
          throw Object.assign(new Error('Reviewer address trust write requires a current person ETag.'), {
            code: 'conflict_record_unavailable',
          });
        }
        {
          // The plan was built from one stored address. If another request has
          // changed it since, the fresh ETag must not let this write replace it.
          const nowStored = typeof currentForWrite.wmkf_emailaddress === 'string'
            ? currentForWrite.wmkf_emailaddress.trim().toLowerCase()
            : '';
          if (nowStored !== (addressPlan.plannedStoredEmail || '') && nowStored !== addressPlan.email) {
            throw Object.assign(new Error('The reviewer address changed; reload and review it before promotion.'), {
              code: expectedEmail ? 'reviewer_address_changed' : 'address_verification_required',
            });
          }
        }
        if (addressPlan.fillsEmptyAddress) {
          // The fresh ETag would otherwise let this fill overwrite an address or
          // conflict that another request recorded after the plan was made.
          const nowStored = typeof currentForWrite.wmkf_emailaddress === 'string'
            ? currentForWrite.wmkf_emailaddress.trim().toLowerCase()
            : '';
          if ((nowStored && nowStored !== addressPlan.email)
            || emailConfidence(currentForWrite).action === 'blocked') {
            throw Object.assign(new Error('The reviewer address changed; reload and review it before promotion.'), {
              code: 'address_verification_required',
            });
          }
        }
        let currentAddressTrustStateJson = addressPlan.addressTrustStateJson;
        if (addressPlan.attested && addressPlan.receipt) {
          const currentTrust = parseAddressTrustState(
            currentForWrite.wmkf_addresstruststatejson,
            { storedEmail: currentForWrite.wmkf_emailaddress },
          );
          const preservedChoice = addressPlan.receipt.evidenceType === 'staff_address_choice'
            && currentTrust.valid
            && currentTrust.state.status === 'staff_verified'
            ? staffAddressChoiceProjection(currentTrust.state, {
                email: addressPlan.email,
                requestId,
                candidateKey: rosterCandidate.candidateKey,
                receipt: addressPlan.receipt,
              })
            : null;
          if (addressPlan.receipt.evidenceType === 'staff_address_choice' && preservedChoice) {
            currentAddressTrustStateJson = JSON.stringify(currentTrust.state);
          } else if (currentTrust.valid && currentTrust.state.status === 'conflict_pending') {
            const allowed = new Set([
              currentTrust.state.conflict.storedEmail,
              currentTrust.state.conflict.foundEmail,
            ]);
            if (!allowed.has(addressPlan.email)) {
              throw Object.assign(new Error('The address conflict changed; review the current email choice again.'), {
                code: 'address_verification_required',
              });
            }
            if (!receiptCanResolveConflict(addressPlan.receipt, currentTrust.state.conflict)) {
              throw Object.assign(new Error('The address verification predates the current conflict.'), {
                code: 'address_verification_required',
              });
            }
            currentAddressTrustStateJson = JSON.stringify(createStaffVerifiedState({
              email: addressPlan.email,
              actorProfileId: addressPlan.receipt.actorProfileId,
              actorSystemUserId: addressPlan.receipt.actorSystemUserId,
              requestId,
              candidateKey: rosterCandidate.candidateKey,
              evidenceType: addressPlan.receipt.evidenceType,
              evidenceUrl: addressPlan.receipt.evidenceUrl,
              note: addressPlan.receipt.note,
              attestedAt: addressPlan.receipt.attestedAt,
              resolution: {
                conflict: currentTrust.state.conflict,
                decision: addressPlan.email === currentTrust.state.email ? 'keep_stored' : 'use_found',
                actorProfileId: addressPlan.receipt.actorProfileId || null,
                actorSystemUserId: addressPlan.receipt.actorSystemUserId || null,
                resolvedAt: new Date().toISOString(),
              },
            }));
          } else if (addressPlan.receipt.evidenceType === 'staff_address_choice') {
            throw Object.assign(new Error('The recorded email choice no longer matches this reviewer.'), {
              code: 'address_verification_required',
            });
          } else {
            currentAddressTrustStateJson = JSON.stringify(createStaffVerifiedState({
              email: addressPlan.email,
              actorProfileId: addressPlan.receipt.actorProfileId,
              actorSystemUserId: addressPlan.receipt.actorSystemUserId,
              requestId,
              candidateKey: rosterCandidate.candidateKey,
              evidenceType: addressPlan.receipt.evidenceType,
              evidenceUrl: addressPlan.receipt.evidenceUrl,
              note: addressPlan.receipt.note,
              attestedAt: addressPlan.receipt.attestedAt,
              resolution: null,
            }));
          }
        }
        await potentialReviewerAdapter.update(personId, {
          email: addressPlan.email,
          emailSource: addressPlan.source,
          ...(currentAddressTrustStateJson
            ? { addressTrustStateJson: currentAddressTrustStateJson }
            : {}),
        }, { actingUserSystemId, ifMatch: currentForWrite._etag });
        savedFields.push('email');
      } catch (err) {
        const translated = translateDuplicateKeyError(err);
        addressWriteError = translated
          ? {
              code: 'email_conflict',
              field: 'wmkf_emailaddress',
              value: translated.value || addressPlan.email,
              message: 'That email is already used by another reviewer record — merge or correct it before promoting.',
            }
          : {
              code: err?.code || 'contact_write_failed',
              message: err?.code === 'reviewer_address_changed'
                ? 'This reviewer’s address changed after the card was shown. Reload and check it before adding.'
                : 'The verified address could not be saved; retry or create a repair request.',
            };
      }
    }

    const finalContactError = contactError || addressWriteError;
    if (finalContactError) {
      throw new ServiceHttpError(finalContactError.message, {
        httpStatus: ['email_conflict', 'address_verification_required', 'reviewer_address_changed'].includes(finalContactError.code) ? 409 : 503,
        body: {
          error: finalContactError.message,
          code: finalContactError.code,
          contactError: finalContactError,
        },
      });
    }

    const { applicantKnownReviewer } = await loadApplicantKnownReviewerContext(personId, requestId);
    if (applicantKnownReviewer.status === 'unavailable') {
      throw new ServiceHttpError('Reviewer contact could not be verified; retry the promotion', {
        httpStatus: 503,
        body: {
          error: 'Reviewer contact could not be verified; retry the promotion',
          code: 'contact_verification_unavailable',
        },
      });
    }

    const rosterContactForDecision = (
      addressPlan.shouldWrite && savedFields.includes('email')
    ) ? {
        ...rosterCandidate,
        email: addressPlan.email,
        emailSource: addressPlan.source,
        applicantContactMismatch: false,
        contactEnrichment: {
          ...(rosterCandidate.contactEnrichment || {}),
          email: addressPlan.email,
          emailSource: addressPlan.source,
        },
      }
      : castPerson
        // Scholarly enrichment cannot supply or repair the fictional identity.
        ? { email: binding.person.wmkf_emailaddress }
        : rosterCandidate;
    const canonicalContact = projectCanonicalApplicantContact({
      applicantKnownReviewer,
      candidate: rosterContactForDecision,
    });
    if (canonicalContact.decision === 'person_inactive') {
      throw new ServiceHttpError('This reviewer record is inactive and must be repaired before promotion', {
        httpStatus: 422,
        body: {
          error: 'This reviewer record is inactive and must be repaired before promotion',
          code: 'person_inactive',
          decision: canonicalContact.decision,
        },
      });
    }
    if (canonicalContact.decision === 'email_conflict') {
      throw new ServiceHttpError('The stored email is owned by another or ambiguous reviewer record', {
        httpStatus: 409,
        body: {
          error: 'The stored email is owned by another or ambiguous reviewer record',
          code: 'email_conflict',
          decision: canonicalContact.decision,
        },
      });
    }
    if (canonicalContact.decision === 'contact_claim_mismatch') {
      throw new ServiceHttpError('The stored and enriched email claims disagree; review the contact before promotion', {
        httpStatus: 409,
        body: {
          error: 'The stored and enriched email claims disagree; review the contact before promotion',
          code: 'contact_claim_mismatch',
          decision: canonicalContact.decision,
        },
      });
    }
    if (canonicalContact.decision !== 'ready') {
      throw new ServiceHttpError('Add or verify an email before promoting this reviewer', {
        httpStatus: 422,
        body: {
          error: 'Add or verify an email before promoting this reviewer',
          code: 'missing_verified_email',
          decision: 'missing_email',
        },
      });
    }

    // Again on the freshly re-read record, immediately before selection.
    if (!castPerson) assertExpectedAddress(canonicalContact.email);

    let currentBinding;
    try {
      currentBinding = await resolveReviewerBindCapability({ personId, requestId });
    } catch {
      throw promotionError('Reviewer binding changed; reload before retrying', 409, 'reviewer_binding_unavailable');
    }
    // The read that immediately precedes selection.
    if (!castPerson) assertExpectedAddress(currentBinding.person?.wmkf_emailaddress);
    if (currentBinding.kind !== binding.kind || (castPerson && (
      currentBinding.person.wmkf_emailaddress !== binding.person.wmkf_emailaddress
      || applicantKnownReviewer.email !== normalizeAddress(binding.person.wmkf_emailaddress)
    ))) {
      throw promotionError('Reviewer binding changed; reload before retrying', 409, 'synthetic_reviewer_changed');
    }
    try {
      await reviewerSuggestionAdapter.selectIfUnengaged(suggestionId, {
        // Every promotion selects only the request and person it validated.
        actingUserSystemId, grantCycleCode, expectedPair: { requestId, personId },
      });
    } catch (err) {
      if (!['reviewer_engagement_changed', 'suggestion_etag_missing'].includes(err?.code)) throw err;
      throw new ServiceHttpError('Reviewer engagement changed while promotion was running. Reload before retrying.', {
        httpStatus: 409,
        body: {
          error: 'Reviewer engagement changed while promotion was running. Reload before retrying.',
          code: err.code,
          stage: err?.details?.stage || null,
        },
      });
    }

    let rosterFinalized = false;
    try {
      const finalized = await finalizeCandidatePromotion(requestId, rosterCandidate, {
        candidateKey: rosterCandidate.candidateKey,
        suggestionId,
        potentialReviewerId: personId,
      });
      rosterFinalized = finalized?.saved === true;
    } catch (err) {
      console.error('promote-applicant-reviewer roster finalization failed (non-fatal):', err);
    }
    if (!rosterFinalized) {
      try {
        await NotificationService.notify({
          type: 'reviewer_roster_promotion_finalize_failed',
          severity: 'warning',
          title: 'Applicant reviewer promoted without roster finalization',
          message: `Applicant reviewer suggestion ${suggestionId} was selected for request ${requestId}, but its Find roster row was not finalized.`,
          metadata: {
            requestId,
            suggestionId,
            candidateKey: rosterCandidate.candidateKey,
            potentialReviewerId: personId,
          },
          source: 'workbench/promote-applicant-reviewer',
          category: 'reviewers',
          autoResolveKey: `reviewer-roster-promotion:${requestId}:${rosterCandidate.candidateKey}`,
        });
      } catch (notifyErr) {
        console.warn('promote-applicant-reviewer roster finalization alert failed (non-fatal):', notifyErr?.message || notifyErr);
      }
    }

    await measureApplicantPromotion(requestId, measurementRosterCandidate, 'save_saved', 'saved');
    return {
      success: true,
      suggestionId,
      candidateKey: rosterCandidate.candidateKey,
      savedFields,
      rosterFinalized,
      partialSuccess: !rosterFinalized,
      contactError: null,
      emailAction: canonicalContact.emailReadiness.action,
      emailActionReason: canonicalContact.emailReadiness.reason,
    };
  } catch (err) {
    await measureApplicantPromotion(
      requestId, measurementRosterCandidate, 'save_rejected',
      classifiedOutcome(err?.body?.code || err?.code),
    );
    // Typed-error passthrough FIRST (P1m note 4) — domain errors must not be
    // eaten by the applicant-excluded translation below.
    if (err instanceof ServiceHttpError) {
      const body = err.body && typeof err.body === 'object'
        ? err.body
        : { error: err.message };
      err.body = withRemediation({
        ...body,
        message: body.message || body.error || err.message,
        code: body.code || 'reviewer_promotion_failed',
      });
      throw err;
    }
    if (/applicant-excluded/i.test(err?.message || '')) {
      throw promotionError(
        'Only applicant-recommended reviewers can be promoted',
        400,
        'applicant_excluded',
      );
    }
    throw err;
  }
}
