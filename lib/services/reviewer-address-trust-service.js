/**
 * Server orchestration for reviewer exact-address trust actions.
 *
 * Pre-promotion verification writes a server-owned Postgres roster receipt.
 * When an exact stable person has a pending conflict, the same action also
 * resolves person-scoped Dataverse state before clearing the roster block;
 * an already-promoted exact suggestion writes that person directly under ETag.
 * Repair requests are durable system_alerts rows and never unblock alone.
 */

import { isGuid } from '../utils/guid';
import { hasPilotEnrollment } from './workbench/peer-review-pilot';
import { authorizeReviewerRequestMutation } from './reviewer-request-authorization';
import { ServiceHttpError } from './service-http-error';
import { createHash } from 'crypto';
import NotificationService from './notification-service';
import AlertService from './alert-service';
import * as grantRequestAdapter from '../dataverse/adapters/grant-request';
import { isCandidateOnlyRow } from '../../shared/utils/reviewer-engagement-policy.js';
import * as suggestionAdapter from '../dataverse/adapters/reviewer-suggestion';
import * as potentialReviewerAdapter from '../dataverse/adapters/potential-reviewer';
import { translateDuplicateKeyError } from '../dataverse/duplicate-key';
import {
  attestAddress,
  clearAddressTrustBlocks,
  findCandidatesByKeys,
  recordSurfaced,
} from './reviewer-roster-store';
import { resolveTrustedReviewerPerson } from './reviewer-contact-reconciliation';
import { withRemediation } from '../utils/reviewer-remediation';
import { emailConfidence } from '../utils/reviewer-invite';
import { reviewerSuggestionCandidateKey } from '../utils/reviewer-candidate-key';
import {
  addressConflictDisposition,
  createConflictPendingState,
  createStaffVerifiedState,
  normalizeAddress,
  parseAddressTrustState,
  receiptCanResolveConflict,
  staffAddressChoiceProjection,
} from '../utils/reviewer-address-trust';
import { getFindCandidateRepairGuidanceAction } from '../../shared/components/reviewers/reviewer-search-logic';
import {
  assertReviewerIsolationReady,
  resolveReviewerBindCapability,
} from './test-requests/synthetic-reviewer-capability';

const REPAIR_ALERT_TYPE = 'reviewer_address_repair_requested';
const STRUCTURAL_RETRY_CODES = new Set([
  'person_inactive',
  'email_conflict',
  'ambiguous_email_owner',
  'inactive_email_owner',
  'contact_linked_elsewhere',
]);

function sameId(a, b) {
  return !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

function isActivePerson(person) {
  return !!person && (person.statecode === undefined || person.statecode === 0);
}

function isPreconditionFailure(error) {
  return error?.status === 412 || error?.response?.status === 412;
}

function identityEditBlocked() {
  return withRemediation({
    success: false,
    decision: 'blocked',
    code: 'reviewer_identity_edit_blocked',
    message: 'Reviewer identity edits are unavailable for this record or configuration.',
  });
}

async function canEditExistingPerson(personId, requestId) {
  try {
    await resolveReviewerBindCapability({ personId, requestId, allowSynthetic: false });
    return true;
  } catch {
    return false;
  }
}

function reviewerIsolationReady() {
  try {
    assertReviewerIsolationReady();
    return true;
  } catch {
    return false;
  }
}

function repairKey(requestId, candidateKey) {
  const digest = createHash('sha256')
    .update(`${requestId}\n${candidateKey}`)
    .digest('hex')
    .slice(0, 32);
  return `reviewer-address-repair:${digest}`;
}

export async function listOpenAddressRepairRequests({ requestId, candidateKeys }) {
  const allowedKeys = new Set((Array.isArray(candidateKeys) ? candidateKeys : [])
    .filter((key) => typeof key === 'string' && key.length > 0));
  if (!requestId || allowedKeys.size === 0) return [];

  const alerts = await AlertService.getOpenAlertsByTypeAndRequestId(REPAIR_ALERT_TYPE, requestId);
  const seen = new Set();
  const requests = [];
  for (const alert of alerts) {
    const candidateKey = alert?.metadata?.candidateKey;
    if (!allowedKeys.has(candidateKey) || seen.has(candidateKey)) continue;
    seen.add(candidateKey);
    requests.push({
      alertId: alert.id,
      candidateKey,
      status: alert.status,
    });
  }
  return requests;
}

function matchesRepairCorrelation(alert, {
  candidateKeys,
  suggestionIds,
  potentialReviewerIds,
}) {
  const metadata = alert?.metadata || {};
  return candidateKeys.has(metadata.candidateKey)
    || suggestionIds.has(String(metadata.suggestionId || '').toLowerCase())
    || potentialReviewerIds.has(String(metadata.potentialReviewerId || '').toLowerCase());
}

async function closeResolvedAddressRepairAlerts({ requestId, candidateKey, candidate }) {
  const candidateKeys = new Set([candidateKey, candidate?.candidateKey].filter(Boolean));
  const suggestionIds = new Set();
  const potentialReviewerIds = new Set();
  if (candidate?.suggestionId) {
    suggestionIds.add(String(candidate.suggestionId).toLowerCase());
    candidateKeys.add(reviewerSuggestionCandidateKey(candidate.suggestionId));
  }
  if (candidate?.potentialReviewerId) {
    potentialReviewerIds.add(String(candidate.potentialReviewerId).toLowerCase());
  }

  let alerts;
  try {
    alerts = await AlertService.getOpenAlertsByTypeAndRequestId(REPAIR_ALERT_TYPE, requestId);
  } catch (error) {
    return {
      expectedCount: 0,
      resolvedCount: 0,
      status: 'incomplete',
    };
  }
  const matched = alerts.filter((alert) => matchesRepairCorrelation(alert, {
    candidateKeys,
    suggestionIds,
    potentialReviewerIds,
  }));
  if (matched.length === 0) {
    return { expectedCount: 0, resolvedCount: 0, status: 'not_applicable' };
  }

  let resolvedCount = 0;
  const resolvedKeys = new Set();
  for (const alert of matched) {
    const key = typeof alert?.auto_resolve_key === 'string' ? alert.auto_resolve_key : '';
    if (!key || resolvedKeys.has(key)) continue;
    resolvedKeys.add(key);
    try {
      const count = await AlertService.autoResolve(key);
      if (Number.isInteger(count) && count > 0) resolvedCount += count;
    } catch {
      // The person and roster are already durably resolved. Alert cleanup is
      // best-effort metadata and must never turn that success into a retry that
      // could duplicate the adjudication.
    }
  }
  return {
    expectedCount: matched.length,
    resolvedCount,
    status: resolvedCount >= matched.length ? 'resolved' : 'incomplete',
  };
}

function safeEvidenceUrl(value) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  try {
    const parsed = new URL(value);
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function repairEvidenceLinks(candidate) {
  const enrichment = candidate?.contactEnrichment || {};
  const emailEvidence = enrichment.emailEvidence || {};
  const publications = Array.isArray(emailEvidence.publications) ? emailEvidence.publications : [];
  const candidates = [
    { label: 'Institution or lab profile', url: candidate?.website || enrichment.website },
    {
      label: 'ORCID profile',
      url: candidate?.orcidUrl
        || enrichment.orcidUrl
        || ((candidate?.orcid || enrichment.orcidId)
          ? `https://orcid.org/${candidate?.orcid || enrichment.orcidId}`
          : null),
    },
    { label: 'Email evidence', url: emailEvidence.sourceUrl },
    ...publications.slice(0, 3).map((publication, index) => ({
      label: publication?.title || `Supporting publication ${index + 1}`,
      url: publication?.url,
    })),
  ];
  const seen = new Set();
  return candidates.flatMap(({ label, url }) => {
    const safeUrl = safeEvidenceUrl(url);
    if (!safeUrl || seen.has(safeUrl)) return [];
    seen.add(safeUrl);
    return [{ label: String(label || 'Evidence').slice(0, 160), url: safeUrl }];
  }).slice(0, 4);
}

async function requireRosterCandidate(requestId, candidateKey, allowedStatuses = null) {
  const [candidate] = await findCandidatesByKeys(requestId, [candidateKey]);
  if (!candidate) return null;
  if (allowedStatuses && !allowedStatuses.has(candidate.rosterStatus)) return null;
  return candidate;
}

async function resolveConflictPerson(requestId, candidate) {
  if (candidate?.suggestionId) {
    const suggestion = await suggestionAdapter.findById(candidate.suggestionId);
    if (!suggestion || !sameId(suggestion._wmkf_request_value, requestId)) return null;
    const personId = suggestion._wmkf_potentialreviewer_value || null;
    const person = personId ? await potentialReviewerAdapter.getById(personId) : null;
    return personId && person ? { personId, person } : null;
  }
  return resolveTrustedReviewerPerson(candidate, { allowInactive: true });
}

function partialReceiptFailure(recorded, {
  code,
  message,
  personUpdated = false,
} = {}) {
  return withRemediation({
    success: false,
    decision: 'blocked',
    code,
    message,
    partialSuccess: true,
    receiptRecorded: true,
    personUpdated,
    receiptId: recorded.receiptId,
    candidate: recorded.candidate,
  });
}

export async function getAddressConflict({ requestId, candidateKey }) {
  const candidate = await requireRosterCandidate(requestId, candidateKey, new Set(['active']));
  if (!candidate) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The reviewer is no longer in the current Find roster. Reload the request.',
    });
  }
  const resolved = await resolveConflictPerson(requestId, candidate);
  if (resolved && !isActivePerson(resolved.person)) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'person_inactive',
      message: 'This reviewer record is inactive and must be repaired before its address can be reviewed.',
    });
  }
  if (candidate.conflictRecordUnavailable === true && !resolved) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'conflict_record_unavailable',
      message: 'The exact reviewer record could not be re-established. Retry or create a repair request.',
    });
  }
  const parsed = resolved ? parseAddressTrustState(
    resolved.person.wmkf_addresstruststatejson,
    { storedEmail: resolved.person.wmkf_emailaddress },
  ) : null;
  if (!parsed?.valid || parsed.state.status !== 'conflict_pending') {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The address conflict is no longer current. Reload or create a repair request from this reviewer card.',
    });
  }
  return {
    success: true,
    decision: 'review_address_conflict',
    code: 'address_conflict_pending',
    candidateKey,
    conflict: {
      storedEmail: parsed.state.conflict.storedEmail,
      foundEmail: parsed.state.conflict.foundEmail,
      reason: parsed.state.conflict.reason,
      detectedAt: parsed.state.conflict.detectedAt,
    },
    remediation: [],
  };
}

async function resolveRepairCandidate(requestId, candidateKey, suggestionId) {
  if (candidateKey) {
    const candidate = await requireRosterCandidate(requestId, candidateKey);
    if (candidate) return { candidate, candidateKey };
  }
  if (!suggestionId) return null;
  const suggestion = await suggestionAdapter.findById(suggestionId);
  if (!suggestion || !sameId(suggestion._wmkf_request_value, requestId)) return null;
  const personId = suggestion._wmkf_potentialreviewer_value || null;
  const person = personId ? await potentialReviewerAdapter.getById(personId) : null;
  return {
    candidateKey: reviewerSuggestionCandidateKey(suggestionId),
    candidate: {
      suggestionId,
      potentialReviewerId: personId,
      name: person?.wmkf_name || null,
      email: person?.wmkf_emailaddress || null,
    },
  };
}

/**
 * Build read-only, server-owned context for one durable repair alert.
 * The alert's stored keys are correlation hints only: current request, roster,
 * person, conflict, and evidence values are re-read before being shown.
 */
export async function getAddressRepairRequestContext({
  requestId,
  candidateKey,
  suggestionId = null,
  code = 'unknown',
  repairSurface = null,
}) {
  const resolved = await resolveRepairCandidate(requestId, candidateKey, suggestionId);
  if (!resolved) return null;

  const candidate = resolved.candidate;
  const [requestResult, personResult] = await Promise.allSettled([
    grantRequestAdapter.getById(requestId, { select: 'akoya_requestnum,akoya_title' }),
    resolveConflictPerson(requestId, candidate),
  ]);
  const request = requestResult.status === 'fulfilled' ? requestResult.value : null;
  const resolvedPerson = personResult.status === 'fulfilled' ? personResult.value : null;
  const parsedTrust = resolvedPerson?.person
    ? parseAddressTrustState(resolvedPerson.person.wmkf_addresstruststatejson, {
        storedEmail: resolvedPerson.person.wmkf_emailaddress,
      })
    : null;
  const conflict = parsedTrust?.valid && parsedTrust.state.status === 'conflict_pending'
    ? parsedTrust.state.conflict
    : null;
  const foundEmail = conflict?.foundEmail
    || candidate?.contactEnrichment?.email
    || candidate?.email
    || null;
  const normalizedCode = typeof code === 'string' ? code.slice(0, 100) : 'unknown';
  const conflictResolved = normalizedCode === 'address_conflict_pending'
    && parsedTrust?.valid
    && parsedTrust.state.status === 'staff_verified'
    && candidate?.addressConflictPending !== true
    && candidate?.conflictRecordUnavailable !== true;
  const inviteSurface = candidate?.rosterStatus === 'saved'
    || repairSurface === 'invite'
    || (!candidate?.rosterStatus && !!suggestionId);
  const workbenchSurface = inviteSurface ? 'invite' : 'find';
  const recommendedAction = conflictResolved
    ? 'resolve_alert'
    : inviteSurface && conflict
      ? 'review_repair'
      : conflict
        ? getFindCandidateRepairGuidanceAction(candidate)
        : 'use_primary_action';
  const workbenchQuery = inviteSurface
    ? `tab=reviewers&sub=candidates&repairSuggestion=${encodeURIComponent(candidate?.suggestionId || suggestionId || '')}`
    : `tab=reviewers&sub=find&repairCandidate=${encodeURIComponent(resolved.candidateKey)}`;

  return {
    request: {
      id: requestId,
      number: request?.akoya_requestnum || null,
      title: request?.akoya_title || null,
    },
    reviewer: {
      candidateKey: resolved.candidateKey,
      name: candidate?.name || resolvedPerson?.person?.wmkf_name || null,
      affiliation: candidate?.affiliation
        || candidate?.contactEnrichment?.affiliation
        || resolvedPerson?.person?.wmkf_primaryaffiliation
        || resolvedPerson?.person?.wmkf_organizationname
        || null,
    },
    issue: {
      code: normalizedCode,
      status: conflict ? 'conflict_pending' : conflictResolved ? 'ready_to_close' : 'repair_required',
      storedEmail: conflict?.storedEmail || resolvedPerson?.person?.wmkf_emailaddress || null,
      foundEmail,
      source: conflict?.source || candidate?.emailSource || candidate?.contactEnrichment?.emailSource || null,
      detectedAt: conflict?.detectedAt || null,
      recommendedAction,
    },
    evidenceLinks: repairEvidenceLinks(candidate),
    workbenchSurface,
    workbenchUrl: `/workbench/${encodeURIComponent(requestId)}?${workbenchQuery}`,
    warnings: [
      ...(requestResult.status === 'rejected' ? ['request_context_unavailable'] : []),
      ...(personResult.status === 'rejected' ? ['person_context_unavailable'] : []),
    ],
  };
}

async function authorizePilotAddressWrite(requestId, actorProfileId, actorSystemUserId) {
  // Both targets can change trust. A roster attestation can also replace
  // an identity receipt. Restrict the request even for staff outside the pilot.
  if (hasPilotEnrollment(requestId)) {
    if (!actorProfileId || !isGuid(actorSystemUserId)) {
      throw new ServiceHttpError('A linked staff account is required.', { httpStatus: 403 });
    }
    await authorizeReviewerRequestMutation({
      profileId: actorProfileId, callerSystemId: actorSystemUserId, requestIds: [requestId],
    });
  }
}

export async function verifyPersonAndAddress({
  requestId,
  candidateKey,
  suggestionId = null,
  email,
  verifiedContact = null,
  evidenceType,
  evidenceUrl,
  note,
  actorProfileId,
  actorSystemUserId,
}) {
  await authorizePilotAddressWrite(requestId, actorProfileId, actorSystemUserId);
  if (!reviewerIsolationReady()) return identityEditBlocked();
  if (suggestionId && !candidateKey) {
    const suggestion = await suggestionAdapter.findById(suggestionId);
    if (!suggestion || !sameId(suggestion._wmkf_request_value, requestId)) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'candidate_stale',
        message: 'The reviewer is no longer attached to this request. Reload before verifying.',
      });
    }
    const personId = suggestion._wmkf_potentialreviewer_value;
    const person = personId ? await potentialReviewerAdapter.getById(personId) : null;
    if (person && !isActivePerson(person)) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'person_inactive',
        message: 'This reviewer record is inactive and must be repaired before its address can be verified.',
      });
    }
    if (person && !await canEditExistingPerson(personId, requestId)) return identityEditBlocked();
    const exactEmail = normalizeAddress(email);
    const currentTrust = parseAddressTrustState(person?.wmkf_addresstruststatejson, {
      storedEmail: person?.wmkf_emailaddress,
    });
    const pendingConflict = currentTrust.valid && currentTrust.state.status === 'conflict_pending'
      ? currentTrust.state.conflict
      : null;
    if (evidenceType === 'staff_address_choice' && !pendingConflict) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'invalid_address_attestation',
        message: 'A stored-versus-found address choice requires a current address conflict. Reload before choosing.',
      });
    }
    const permittedEmails = new Set([
      normalizeAddress(person?.wmkf_emailaddress),
      pendingConflict ? normalizeAddress(pendingConflict.foundEmail) : null,
    ].filter(Boolean));
    // Verify binds the reviewed person and previous address to the version
    // displayed. A conflict must still resolve to one of the two known choices.
    const adding = verifiedContact?.expectedEmptyEmailEtag !== undefined;
    const reviewing = verifiedContact?.expectedPersonEtag !== undefined;
    const allowed = adding || reviewing
      ? suggestion.wmkf_selected === true && !suggestion.wmkf_accepted && !suggestion.wmkf_responsetype
        && isCandidateOnlyRow(suggestion)
        && sameId(personId, verifiedContact.expectedPersonId)
        && (adding
          ? !reviewing && person?._etag === verifiedContact.expectedEmptyEmailEtag
            && !person?.wmkf_emailaddress && !pendingConflict
          : person?._etag === verifiedContact.expectedPersonEtag
            && !!normalizeAddress(verifiedContact.expectedEmail)
            && normalizeAddress(verifiedContact.expectedEmail) === normalizeAddress(person?.wmkf_emailaddress)
            && emailConfidence(person).action !== 'ready'
            && (!pendingConflict || permittedEmails.has(exactEmail)))
        && (!person?.wmkf_addresstruststatejson || currentTrust.valid)
        && (verifiedContact.affiliation === undefined || typeof verifiedContact.affiliation === 'string')
      : permittedEmails.has(exactEmail);
    if (!person?._etag || !exactEmail || !allowed) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'candidate_stale',
        message: 'The reviewer address changed. Reload and verify the current value.',
      });
    }
    const readiness = emailConfidence(person);
    if (readiness.action === 'ready') {
      return {
        success: true,
        decision: 'already_ready',
        code: 'address_already_ready',
        message: 'This reviewer address already has invite-ready provenance.',
        suggestionId,
        remediation: [],
      };
    }
    const stableCandidateKey = reviewerSuggestionCandidateKey(suggestionId);
    const attestedAt = new Date().toISOString();
    if (pendingConflict && !receiptCanResolveConflict({
      personConfirmed: true,
      attestedAt,
    }, pendingConflict)) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'candidate_stale',
        message: 'The address conflict changed while it was being reviewed. Reload and try again.',
      });
    }
    const resolution = currentTrust.valid && currentTrust.state.status === 'conflict_pending'
      ? {
          conflict: currentTrust.state.conflict,
          decision: exactEmail === currentTrust.state.email ? 'keep_stored' : 'use_found',
          actorProfileId: actorProfileId || null,
          actorSystemUserId: actorSystemUserId || null,
          resolvedAt: attestedAt,
        }
      : null;
    const verifiedState = createStaffVerifiedState({
      email: exactEmail,
      actorProfileId,
      actorSystemUserId,
      requestId,
      candidateKey: stableCandidateKey,
      evidenceType,
      evidenceUrl,
      note,
      attestedAt,
      resolution,
    });
    const addressTrustStateJson = JSON.stringify(verifiedState);
    try {
      await potentialReviewerAdapter.update(personId, {
        email: exactEmail,
        ...((adding || reviewing) && verifiedContact.affiliation !== undefined ? { affiliation: verifiedContact.affiliation } : {}),
        emailSource: 'staff_verified',
        addressTrustStateJson,
      }, {
        actingUserSystemId: actorSystemUserId,
        ifMatch: person._etag,
      });
    } catch (error) {
      if (translateDuplicateKeyError(error)) {
        return withRemediation({
          success: false,
          decision: 'blocked',
          code: 'email_conflict',
          message: 'That address belongs to another reviewer record. Fix the duplicate email owner in AkoyaGO, then use Retry record check.',
        });
      }
      if (isPreconditionFailure(error)) {
        return withRemediation({
          success: false,
          decision: 'blocked',
          code: 'candidate_stale',
          message: 'The reviewer changed while the address was being verified. Reload and review the current value.',
        });
      }
      throw error;
    }
    const alertCloseout = pendingConflict
      ? await closeResolvedAddressRepairAlerts({
          requestId,
          candidateKey: stableCandidateKey,
          candidate: { suggestionId },
        })
      : { expectedCount: 0, resolvedCount: 0, status: 'not_applicable' };
    return {
      success: true,
      decision: 'person_address_verified',
      code: 'address_attested',
      message: 'The exact reviewer address and evidence were recorded.',
      suggestionId,
      selectedDecision: resolution?.decision || null,
      personUpdated: true,
      alertCloseout,
      remediation: [],
    };
  }
  const rosterCandidate = await requireRosterCandidate(
    requestId,
    candidateKey,
    new Set(['active', 'saved']),
  );
  if (!rosterCandidate) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The reviewer is no longer in the current Find roster. Reload before verifying.',
    });
  }
  const conflictPerson = await resolveConflictPerson(requestId, rosterCandidate);
  if (conflictPerson && !isActivePerson(conflictPerson.person)) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'person_inactive',
      message: 'This reviewer record is inactive and must be repaired before its address can be verified.',
    });
  }
  if (conflictPerson && !await canEditExistingPerson(conflictPerson.personId, requestId)) return identityEditBlocked();
  const conflictTrust = conflictPerson ? parseAddressTrustState(
    conflictPerson.person.wmkf_addresstruststatejson,
    { storedEmail: conflictPerson.person.wmkf_emailaddress },
  ) : null;
  const pendingConflict = conflictTrust?.valid && conflictTrust.state.status === 'conflict_pending'
    ? conflictTrust.state.conflict
    : null;
  const exactEmail = normalizeAddress(email);
  if (evidenceType === 'staff_address_choice' && !pendingConflict) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'invalid_address_attestation',
      message: 'A stored-versus-found address choice requires a current address conflict. Reload before choosing.',
    });
  }
  if (rosterCandidate.conflictRecordUnavailable === true && !pendingConflict) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'conflict_record_unavailable',
      message: 'The stored and newly found addresses cannot be compared until the conflict record is restored. Retry the check or create a repair request.',
    });
  }
  if (rosterCandidate.addressConflictPending === true && !pendingConflict) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The address conflict changed. Retry the check before choosing an address.',
    });
  }
  if (pendingConflict && !new Set([
    normalizeAddress(pendingConflict.storedEmail),
    normalizeAddress(pendingConflict.foundEmail),
  ]).has(exactEmail)) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'Choose one of the two current conflict addresses after reloading the card.',
    });
  }
  const recorded = await attestAddress(requestId, candidateKey, {
    email,
    evidenceType,
    evidenceUrl,
    note,
    verifiedContact,
    actorProfileId,
    actorSystemUserId,
  });
  if (!recorded) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The reviewer or displayed address changed. Reload and verify the current value.',
    });
  }
  if (pendingConflict) {
    if (!receiptCanResolveConflict(recorded.receipt, pendingConflict)) {
      return partialReceiptFailure(recorded, {
        code: 'candidate_stale',
        message: 'The conflict changed while it was being verified. Reload and try again.',
      });
    }
    if (!conflictPerson.person._etag) {
      return partialReceiptFailure(recorded, {
        code: 'candidate_stale',
        message: 'The reviewer version could not be confirmed after the evidence was recorded. Reload and retry.',
      });
    }
    const resolution = {
      conflict: pendingConflict,
      decision: exactEmail === normalizeAddress(pendingConflict.storedEmail) ? 'keep_stored' : 'use_found',
      actorProfileId: actorProfileId || null,
      actorSystemUserId: actorSystemUserId || null,
      resolvedAt: recorded.receipt.attestedAt,
    };
    const verifiedState = createStaffVerifiedState({
      email: exactEmail,
      actorProfileId,
      actorSystemUserId,
      requestId,
      candidateKey,
      evidenceType,
      evidenceUrl,
      note,
      attestedAt: recorded.receipt.attestedAt,
      resolution,
    });
    const addressTrustStateJson = JSON.stringify(verifiedState);
    try {
      await potentialReviewerAdapter.update(conflictPerson.personId, {
        email: exactEmail,
        emailSource: 'staff_verified',
        addressTrustStateJson,
      }, {
        actingUserSystemId: actorSystemUserId,
        ifMatch: conflictPerson.person._etag,
      });
    } catch (error) {
      if (translateDuplicateKeyError(error)) {
        return partialReceiptFailure(recorded, {
          code: 'email_conflict',
          message: 'That address belongs to another reviewer record. Fix the duplicate email owner in AkoyaGO, then use Retry record check.',
        });
      }
      if (isPreconditionFailure(error)) {
        return partialReceiptFailure(recorded, {
          code: 'candidate_stale',
          message: 'The reviewer changed after the evidence was recorded. Reload and review the current address.',
        });
      }
      return partialReceiptFailure(recorded, {
        code: 'conflict_record_unavailable',
        message: 'The evidence was recorded, but the reviewer address could not be updated. Retry or create a repair request.',
      });
    }
    const cleared = await clearAddressTrustBlocks(requestId, candidateKey, {
      receiptId: recorded.receiptId,
      expectedUpdatedAt: recorded.candidate.rosterUpdatedAt,
      addressChoice: staffAddressChoiceProjection(verifiedState, {
        email: exactEmail,
        requestId,
        candidateKey,
        receipt: recorded.receipt,
      }),
    });
    if (!cleared) {
      return partialReceiptFailure(recorded, {
        code: 'candidate_stale',
        message: 'The person address was resolved, but the card changed meanwhile. Reload the request.',
        personUpdated: true,
      });
    }
    const alertCloseout = await closeResolvedAddressRepairAlerts({
      requestId,
      candidateKey,
      candidate: cleared,
    });
    return {
      success: true,
      decision: 'address_conflict_resolved',
      code: 'address_attested',
      message: 'The address conflict was resolved and the selected address is invite-ready.',
      receiptId: recorded.receiptId,
      candidateKey,
      candidate: cleared,
      selectedDecision: resolution.decision,
      personUpdated: true,
      rosterCleared: true,
      alertCloseout,
      remediation: [],
    };
  }
  return {
    success: true,
    decision: 'attested_pending_promotion',
    code: 'address_attested',
    message: 'The exact address is verified and will be bound to the reviewer when promoted.',
    receiptId: recorded.receiptId,
    candidateKey,
    candidate: recorded.candidate,
    remediation: [],
  };
}

export async function retryAddressCheck({
  requestId,
  candidateKey,
  code = null,
  actorProfileId = null,
  actorSystemUserId = null,
}) {
  // Retry can apply a prior address decision to the Dataverse person.
  await authorizePilotAddressWrite(requestId, actorProfileId, actorSystemUserId);
  if (!reviewerIsolationReady()) return identityEditBlocked();
  const candidate = await requireRosterCandidate(requestId, candidateKey, new Set(['active']));
  if (!candidate) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The reviewer is no longer in the current Find roster. Reload the request.',
    });
  }
  const structuralCode = STRUCTURAL_RETRY_CODES.has(code) ? code : null;
  if (
    candidate.conflictRecordUnavailable !== true
    && candidate.addressConflictPending !== true
    && !structuralCode
  ) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'This reviewer no longer has an address check that needs retrying. Reload the request.',
    });
  }
  if (structuralCode) {
    let trusted = null;
    try {
      trusted = await resolveTrustedReviewerPerson(candidate, { allowInactive: true });
    } catch {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'identity_unavailable',
        message: 'The reviewer record could not be rechecked. Retry after confirming the AkoyaGO change was saved.',
      });
    }
    const resolved = trusted || await resolveConflictPerson(requestId, candidate);
    if (!resolved) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: structuralCode,
        message: 'The exact reviewer record is still not available. Confirm the record in AkoyaGO, then retry.',
      });
    }
    if (!isActivePerson(resolved.person)) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'person_inactive',
        message: 'The reviewer record is still inactive in AkoyaGO.',
      });
    }
    if (!await canEditExistingPerson(resolved.personId, requestId)) return identityEditBlocked();
    if (structuralCode === 'contact_linked_elsewhere' && !trusted) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: structuralCode,
        message: 'The reviewer/contact linkage still conflicts in AkoyaGO.',
      });
    }
    if (new Set(['email_conflict', 'ambiguous_email_owner', 'inactive_email_owner']).has(structuralCode)) {
      const exactEmail = normalizeAddress(
        candidate.email
          || candidate.contactEnrichment?.email
          || resolved.person.wmkf_emailaddress,
      );
      let owner;
      try {
        owner = await potentialReviewerAdapter.findByEmailCandidates(exactEmail);
      } catch {
        return withRemediation({
          success: false,
          decision: 'blocked',
          code: 'identity_unavailable',
          message: 'Email ownership could not be rechecked. Retry after confirming the AkoyaGO change was saved.',
        });
      }
      const ownerId = owner?.id || owner?.row?.wmkf_potentialreviewersid;
      const ownerActive = owner?.one === true && isActivePerson(owner?.row);
      if (!ownerActive || !sameId(ownerId, resolved.personId)) {
        const unresolvedCode = owner?.ambiguous
          ? 'ambiguous_email_owner'
          : owner?.one === true && !isActivePerson(owner?.row)
            ? 'inactive_email_owner'
            : 'email_conflict';
        return withRemediation({
          success: false,
          decision: 'blocked',
          code: unresolvedCode,
          message: 'The email address still belongs to a different or inactive reviewer record in AkoyaGO.',
        });
      }
    }

    const refreshed = {
      ...candidate,
      potentialReviewerId: resolved.personId,
      ...(candidate.applicantKnownReviewer ? {
        applicantKnownReviewer: {
          ...candidate.applicantKnownReviewer,
          status: 'known',
          code: null,
          potentialReviewerId: resolved.personId,
        },
      } : {}),
      contactEnrichment: {
        ...(candidate.contactEnrichment || {}),
        ...(structuralCode === 'contact_linked_elsewhere' ? {
          dataverseContactEvidence: {
            ...(candidate.contactEnrichment?.dataverseContactEvidence || {}),
            status: 'known',
            reason: null,
            checkedAt: new Date().toISOString(),
          },
        } : {}),
      },
    };
    delete refreshed.serverRepairReason;
    delete refreshed.rosterUpdatedAt;
    delete refreshed.rosterStatus;
    const recorded = await recordSurfaced(requestId, [refreshed], {
      expectedUpdatedAt: candidate.rosterUpdatedAt,
    });
    if (!recorded) {
      return withRemediation({
        success: false,
        decision: 'blocked',
        code: 'candidate_stale',
        message: 'The reviewer card changed while the record was being rechecked. Reload and try again.',
      });
    }
    const current = await requireRosterCandidate(requestId, candidateKey);
    return {
      success: true,
      decision: 'structural_state_refreshed',
      code: 'candidate_refreshed',
      message: 'The AkoyaGO record now passes this check. Add the reviewer to Invite again.',
      candidateKey,
      candidate: current,
      remediation: [],
    };
  }
  const refreshed = {
    ...candidate,
    addressConflictPending: false,
    conflictRecordUnavailable: false,
    contactEnrichment: {
      ...(candidate.contactEnrichment || {}),
      addressConflictPending: false,
      conflictRecordUnavailable: false,
    },
  };
  delete refreshed.rosterUpdatedAt;
  delete refreshed.rosterStatus;
  const resolved = await resolveConflictPerson(requestId, candidate);
  if (!resolved) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'conflict_record_unavailable',
      message: 'The exact reviewer record could not be re-established. Retry or create a repair request.',
    });
  }
  if (!isActivePerson(resolved.person)) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'person_inactive',
      message: 'This reviewer record is inactive and must be repaired before its address can be checked.',
    });
  }
  if (!await canEditExistingPerson(resolved.personId, requestId)) return identityEditBlocked();
  const currentTrust = parseAddressTrustState(
    resolved.person.wmkf_addresstruststatejson,
    { storedEmail: resolved.person.wmkf_emailaddress },
  );
  const storedEmail = normalizeAddress(resolved.person.wmkf_emailaddress);
  const foundEmail = normalizeAddress(candidate.contactEnrichment?.email || candidate.email);
  const receipt = candidate.addressTrustReceipt || null;
  const receiptEmail = normalizeAddress(receipt?.email);
  const projectResolved = (person = resolved.person) => {
    const readiness = emailConfidence(person);
    const parsedTrust = parseAddressTrustState(person.wmkf_addresstruststatejson, {
      storedEmail: person.wmkf_emailaddress,
    });
    const addressChoice = staffAddressChoiceProjection(parsedTrust.state, {
      email: storedEmail,
      requestId,
      candidateKey,
      receipt,
    });
    refreshed.applicantContactMismatch = false;
    refreshed.addressConflictPending = false;
    refreshed.addressChoice = addressChoice;
    refreshed.email = storedEmail;
    refreshed.emailSource = person.wmkf_emailsource || null;
    refreshed.emailPersistAllowed = false;
    refreshed.contactEnrichment.addressConflictPending = false;
    refreshed.contactEnrichment.email = storedEmail;
    refreshed.contactEnrichment.emailSource = person.wmkf_emailsource || null;
    refreshed.contactEnrichment.emailPersistAllowed = false;
    if (refreshed.applicantKnownReviewer) {
      refreshed.applicantKnownReviewer = {
        ...refreshed.applicantKnownReviewer,
        email: storedEmail,
        emailSource: person.wmkf_emailsource || null,
        addressConflictPending: false,
        addressChoice,
        addressTrustVerified: readiness.action === 'ready',
        emailReadiness: {
          level: readiness.level,
          action: readiness.action,
          reason: readiness.reason,
        },
      };
    }
  };

  // A receipt can replay only an already-durable conflict whose exact A/B pair
  // it postdates. If no conflict bundle exists, retry must first persist the
  // contradiction below; one-sided evidence cannot manufacture adjudication.
  if (
    receipt?.personConfirmed === true
    && receiptEmail
    && currentTrust.valid
    && currentTrust.state.status === 'conflict_pending'
  ) {
    const conflict = currentTrust.state.conflict;
    const allowed = new Set([
      normalizeAddress(conflict.storedEmail),
      normalizeAddress(conflict.foundEmail),
    ]);
    if (allowed.has(receiptEmail) && receiptCanResolveConflict(receipt, conflict)) {
      if (!resolved.person._etag) {
        return withRemediation({
          success: false,
          decision: 'blocked',
          code: 'candidate_stale',
          message: 'The reviewer version could not be confirmed. Reload before retrying the recorded evidence.',
        });
      }
      const verifiedState = createStaffVerifiedState({
        email: receiptEmail,
        actorProfileId: receipt.actorProfileId,
        actorSystemUserId: receipt.actorSystemUserId,
        requestId,
        candidateKey,
        evidenceType: receipt.evidenceType,
        evidenceUrl: receipt.evidenceUrl,
        note: receipt.note,
        attestedAt: receipt.attestedAt,
        resolution: {
          conflict,
          decision: receiptEmail === normalizeAddress(conflict.storedEmail) ? 'keep_stored' : 'use_found',
          actorProfileId: receipt.actorProfileId || null,
          actorSystemUserId: receipt.actorSystemUserId || null,
          resolvedAt: receipt.attestedAt,
        },
      });
      try {
        await potentialReviewerAdapter.update(resolved.personId, {
          email: receiptEmail,
          emailSource: 'staff_verified',
          addressTrustStateJson: JSON.stringify(verifiedState),
        }, {
          actingUserSystemId: actorSystemUserId,
          ifMatch: resolved.person._etag,
        });
      } catch (error) {
        if (translateDuplicateKeyError(error)) {
          return withRemediation({
            success: false,
            decision: 'blocked',
            code: 'email_conflict',
            message: 'That address belongs to another reviewer record. Fix the duplicate email owner in AkoyaGO, then use Retry record check.',
          });
        }
        if (isPreconditionFailure(error)) {
          return withRemediation({
            success: false,
            decision: 'blocked',
            code: 'candidate_stale',
            message: 'The reviewer changed while the recorded evidence was being retried. Reload and review the current address.',
          });
        }
        return withRemediation({
          success: false,
          decision: 'blocked',
          code: 'conflict_record_unavailable',
          message: 'The evidence remains recorded, but the reviewer address still could not be updated. Retry or create a repair request.',
        });
      }
      const cleared = await clearAddressTrustBlocks(requestId, candidateKey, {
        receiptId: receipt.receiptId,
        expectedUpdatedAt: candidate.rosterUpdatedAt,
        addressChoice: staffAddressChoiceProjection(verifiedState, {
          email: receiptEmail,
          requestId,
          candidateKey,
          receipt,
        }),
      });
      if (!cleared) {
        return withRemediation({
          success: false,
          decision: 'blocked',
          code: 'candidate_stale',
          message: 'The reviewer address was resolved, but the card changed meanwhile. Reload the request.',
          partialSuccess: true,
          personUpdated: true,
        });
      }
      const alertCloseout = await closeResolvedAddressRepairAlerts({
        requestId,
        candidateKey,
        candidate: cleared,
      });
      return {
        success: true,
        decision: 'address_conflict_resolved',
        code: 'address_attested',
        message: 'The recorded evidence was applied and the reviewer address is invite-ready.',
        candidateKey,
        candidate: cleared,
        selectedDecision: verifiedState.resolution.decision,
        personUpdated: true,
        rosterCleared: true,
        alertCloseout,
        remediation: [],
      };
    }
  }

  if (currentTrust.valid && currentTrust.state.status === 'conflict_pending') {
    refreshed.addressConflictPending = true;
    refreshed.contactEnrichment.addressConflictPending = true;
  } else {
    const canRecordContradiction = !!storedEmail && !!foundEmail
      && storedEmail !== foundEmail
      && candidate.contactEnrichment?.emailPersistAllowed === true;
    if (canRecordContradiction) {
      const disposition = addressConflictDisposition(currentTrust.state, {
        email: storedEmail,
        foundEmail,
        reason: 'email_mismatch',
      });
      if (disposition === 'write') {
        const conflictState = createConflictPendingState({
          currentState: currentTrust.state,
          email: storedEmail,
          reason: 'email_mismatch',
          foundEmail,
          source: candidate.contactEnrichment?.emailSource || null,
          requestId,
          candidateKey,
        });
        if (!resolved.person._etag) {
          return withRemediation({
            success: false,
            decision: 'blocked',
            code: 'candidate_stale',
            message: 'The reviewer version could not be confirmed. Reload before retrying the conflict check.',
          });
        }
        try {
          await potentialReviewerAdapter.update(resolved.personId, {
            addressTrustStateJson: JSON.stringify(conflictState),
          }, {
            actingUserSystemId: actorSystemUserId,
            ifMatch: resolved.person._etag,
          });
        } catch (error) {
          if (isPreconditionFailure(error)) {
            return withRemediation({
              success: false,
              decision: 'blocked',
              code: 'candidate_stale',
              message: 'The reviewer changed while the conflict check was retried. Reload and review the current address.',
            });
          }
          return withRemediation({
            success: false,
            decision: 'blocked',
            code: 'conflict_record_unavailable',
            message: 'The conflict still could not be recorded. Retry or create a repair request.',
          });
        }
      }
      if (disposition === 'resolved') projectResolved();
      else {
        refreshed.addressConflictPending = true;
        refreshed.contactEnrichment.addressConflictPending = true;
      }
    } else if (currentTrust.valid && currentTrust.state.status === 'staff_verified') {
      projectResolved();
    }
  }
  const recorded = await recordSurfaced(requestId, [refreshed], {
    expectedUpdatedAt: candidate.rosterUpdatedAt,
  });
  if (!recorded) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The reviewer changed while the check was running. Reload and retry.',
    });
  }
  const current = await requireRosterCandidate(requestId, candidateKey);
  return {
    success: true,
    decision: 'refreshed',
    code: 'candidate_refreshed',
    candidateKey,
    candidate: current,
    remediation: [],
  };
}

export async function createAddressRepairRequest({
  requestId,
  candidateKey,
  suggestionId = null,
  code,
  actorProfileId,
  actorSystemUserId,
}) {
  const resolved = await resolveRepairCandidate(requestId, candidateKey, suggestionId);
  if (!resolved) {
    return withRemediation({
      success: false,
      decision: 'blocked',
      code: 'candidate_stale',
      message: 'The reviewer is no longer in the current Find roster. Reload before requesting repair.',
    });
  }
  const candidate = resolved.candidate;
  const repairCandidateKey = resolved.candidateKey;
  const [existingRequest] = await listOpenAddressRepairRequests({
    requestId,
    candidateKeys: [repairCandidateKey],
  });
  if (existingRequest) {
    return {
      success: true,
      decision: 'repair_requested',
      code: typeof code === 'string' && code.trim() ? code.trim().slice(0, 100) : 'unknown',
      repairReference: existingRequest.alertId,
      repairRequest: existingRequest,
      message: 'A repair request is already pending. The reviewer remains blocked until it is resolved.',
      remediation: [],
    };
  }
  const normalizedCode = typeof code === 'string' && code.trim()
    ? code.trim().slice(0, 100)
    : 'unknown';
  const alert = await NotificationService.notify({
    type: REPAIR_ALERT_TYPE,
    severity: 'warning',
    title: 'Reviewer address repair requested',
    message: `Staff requested reviewer identity/address repair for request ${requestId}.`,
    metadata: {
      requestId,
      candidateKey: repairCandidateKey,
      candidateName: candidate.name || null,
      suggestionId: candidate.suggestionId || suggestionId || null,
      potentialReviewerId: candidate.potentialReviewerId || null,
      code: normalizedCode,
      requestedByProfileId: actorProfileId || null,
      requestedBySystemUserId: actorSystemUserId || null,
      repairSurface: candidateKey ? 'find' : 'invite',
    },
    source: 'reviewer-address-trust',
    category: 'reviewers',
    autoResolveKey: repairKey(requestId, repairCandidateKey),
  });
  let repairRequest = alert ? {
    alertId: alert.id,
    candidateKey: repairCandidateKey,
    status: 'active',
  } : null;
  if (!repairRequest) {
    [repairRequest] = await listOpenAddressRepairRequests({
      requestId,
      candidateKeys: [repairCandidateKey],
    });
  }
  return {
    success: true,
    decision: 'repair_requested',
    code: normalizedCode,
    repairReference: repairRequest?.alertId || repairKey(requestId, repairCandidateKey),
    repairRequest,
    message: alert
      ? 'Repair request created. The reviewer remains blocked until the underlying record is fixed.'
      : 'An active repair request already exists. The reviewer remains blocked until it is resolved.',
    remediation: [],
  };
}
