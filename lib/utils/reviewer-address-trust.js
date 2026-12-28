/**
 * Pure contract for the versioned `wmkf_addresstruststatejson` bundle.
 *
 * The bundle grants authority only when it is structurally valid and bound to
 * the exact email currently stored on the reviewer person. Unknown versions,
 * malformed/oversized JSON, and email mismatches fail closed. This module owns
 * current-state validation only; authentication, ETag writes, and evidence
 * authorization remain server-service concerns.
 */

const ADDRESS_TRUST_VERSION = 1;
const MAX_ADDRESS_TRUST_BYTES = 48000;
const MAX_CANDIDATE_KEY_LENGTH = 1200;
const MAX_NOTE_LENGTH = 1000;
const MAX_URL_LENGTH = 2000;

const EVIDENCE_TYPES = new Set([
  'publication_corresponding_author',
  'institution_page',
  'direct_correspondence',
  'staff_address_choice',
  'other',
]);

const STAFF_ADDRESS_CHOICE_REASON = 'Staff selected this address after reviewing the stored and found values';

const CONFLICT_REASONS = new Set([
  'email_mismatch',
  'orcid_email_split',
  'contact_linked_elsewhere',
  'email_conflict',
]);

function utf8Bytes(value) {
  if (typeof Buffer !== 'undefined') return Buffer.byteLength(value, 'utf8');
  return new TextEncoder().encode(value).byteLength;
}

function boundedString(value, maxLength, { required = false } = {}) {
  const out = typeof value === 'string' ? value.trim() : '';
  if (!out) {
    if (required) throw new Error('Required text value is missing');
    return null;
  }
  if (out.length > maxLength) throw new Error(`Text value exceeds ${maxLength} characters`);
  return out;
}

function normalizeAddress(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!normalized || normalized.length > 254) return null;
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(normalized)) {
    return null;
  }
  return normalized;
}

function normalizeHttpUrl(value, { required = false } = {}) {
  const raw = boundedString(value, MAX_URL_LENGTH, { required });
  if (!raw) return null;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('Evidence URL must be a valid HTTP(S) URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Evidence URL must use HTTP(S)');
  }
  return parsed.toString();
}

function validIsoTimestamp(value) {
  return typeof value === 'string'
    && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString() === value;
}

// Staff can record ownership of a held Find lead independently of any CRM
// adjudication or reviewer identity decision.
function heldFindContactEmails(candidate) {
  const ce = candidate?.contactEnrichment || {};
  const review = ce.tierResults?.find_mailbox || candidate?.findProfileReview;
  if (!candidate || candidate.email || ce.email || candidate.addressChoice || candidate.addressTrustReceipt
      || candidate.staffIdentityConfirmation || candidate.isApplicantRecommended || candidate.suggestionId
      || candidate.manualContactFields?.includes('email')
      || candidate.eligibilityStatus === 'deceased' || ce.eligibilityStatus === 'deceased'
      || review?.reason !== 'search_ownership' || review.disposition !== 'staff_review') return [];
  const leads = Array.isArray(ce.contactLeads) ? ce.contactLeads : [];
  if (leads.some(lead => lead?.source === 'search_contested')) return [];
  return [...new Set(leads.filter(lead => lead?.type === 'email'
    && ['ownership_unconfirmed', 'profile_alternative'].includes(lead.rejectedReason))
    .map(lead => normalizeAddress(lead.value)).filter(Boolean))];
}

function buildAttestation({
  actorProfileId = null,
  actorSystemUserId = null,
  requestId,
  candidateKey,
  evidenceType,
  evidenceUrl = null,
  note = null,
  attestedAt = new Date().toISOString(),
}) {
  if (!EVIDENCE_TYPES.has(evidenceType)) throw new Error('Unsupported address evidence type');
  const urlRequired = evidenceType === 'publication_corresponding_author'
    || evidenceType === 'institution_page';
  const normalizedNote = boundedString(note, MAX_NOTE_LENGTH, { required: evidenceType === 'other' });
  if (!validIsoTimestamp(attestedAt)) throw new Error('Attestation timestamp must be canonical ISO-8601');
  return {
    actorProfileId: boundedString(actorProfileId, 128),
    actorSystemUserId: boundedString(actorSystemUserId, 128),
    requestId: boundedString(requestId, 64, { required: true }),
    candidateKey: boundedString(candidateKey, MAX_CANDIDATE_KEY_LENGTH, { required: true }),
    evidenceType,
    evidenceUrl: normalizeHttpUrl(evidenceUrl, { required: urlRequired }),
    note: normalizedNote,
    attestedAt,
  };
}

function assertBundleSize(bundle) {
  const encoded = JSON.stringify(bundle);
  if (utf8Bytes(encoded) > MAX_ADDRESS_TRUST_BYTES) {
    throw new Error(`Address trust bundle exceeds ${MAX_ADDRESS_TRUST_BYTES} bytes`);
  }
  return bundle;
}

function normalizeResolution(value) {
  if (value === null || value === undefined) return null;
  const conflict = value?.conflict;
  const storedEmail = normalizeAddress(conflict?.storedEmail);
  const foundEmail = normalizeAddress(conflict?.foundEmail);
  const resolvedAt = value?.resolvedAt;
  if (!value || typeof value !== 'object' || !CONFLICT_REASONS.has(conflict?.reason)
    || !storedEmail || !foundEmail || storedEmail === foundEmail
    || !validIsoTimestamp(conflict?.detectedAt) || !validIsoTimestamp(resolvedAt)
    || Date.parse(resolvedAt) < Date.parse(conflict.detectedAt)
    || !['keep_stored', 'use_found'].includes(value.decision)
    || !boundedString(conflict.requestId, 64)
    || !boundedString(conflict.candidateKey, MAX_CANDIDATE_KEY_LENGTH)) {
    throw new Error('Address conflict resolution is malformed or stale');
  }
  const selectedEmail = value.decision === 'keep_stored' ? storedEmail : foundEmail;
  return {
    conflict: {
      ...conflict,
      storedEmail,
      foundEmail,
    },
    decision: value.decision,
    actorProfileId: boundedString(value.actorProfileId, 128),
    actorSystemUserId: boundedString(value.actorSystemUserId, 128),
    resolvedAt,
    selectedEmail,
  };
}

function createStaffVerifiedState({ email, resolution = null, ...attestation }) {
  const normalizedEmail = normalizeAddress(email);
  if (!normalizedEmail) throw new Error('A valid exact email is required for address attestation');
  const normalizedAttestation = buildAttestation(attestation);
  const normalizedResolution = normalizeResolution(resolution);
  if (normalizedAttestation.evidenceType === 'staff_address_choice') {
    if (!normalizedResolution) {
      throw new Error('A staff address choice requires an exact conflict resolution');
    }
    if (
      normalizedResolution.conflict.requestId !== normalizedAttestation.requestId
      || normalizedResolution.conflict.candidateKey !== normalizedAttestation.candidateKey
    ) {
      throw new Error('A staff address choice must resolve the same request and candidate');
    }
  }
  return assertBundleSize({
    version: ADDRESS_TRUST_VERSION,
    email: normalizedEmail,
    status: 'staff_verified',
    attestation: normalizedAttestation,
    conflict: null,
    resolution: normalizedResolution,
  });
}

function staffAddressChoiceProjection(state, {
  email = null,
  requestId = null,
  candidateKey = null,
  receipt = null,
} = {}) {
  if (
    state?.status !== 'staff_verified'
    || state?.attestation?.evidenceType !== 'staff_address_choice'
    || !state?.resolution
  ) return null;
  const selectedEmail = normalizeAddress(state.resolution.selectedEmail);
  if (!selectedEmail || selectedEmail !== normalizeAddress(state.email)) return null;
  if (email && selectedEmail !== normalizeAddress(email)) return null;
  if (requestId && (
    state.attestation.requestId !== requestId
    || state.resolution.conflict?.requestId !== requestId
  )) return null;
  if (candidateKey && (
    state.attestation.candidateKey !== candidateKey
    || state.resolution.conflict?.candidateKey !== candidateKey
  )) return null;
  if (receipt && (
    receipt.personConfirmed !== true
    || receipt.evidenceType !== 'staff_address_choice'
    || normalizeAddress(receipt.email) !== selectedEmail
    || receipt.requestId !== state.attestation.requestId
    || receipt.candidateKey !== state.attestation.candidateKey
    || receipt.attestedAt !== state.attestation.attestedAt
  )) return null;
  return {
    decision: state.resolution.decision,
    selectedEmail,
  };
}

function createConflictPendingState({
  currentState = null,
  email,
  reason,
  foundEmail,
  source = null,
  requestId,
  candidateKey,
  detectedAt = new Date().toISOString(),
}) {
  const storedEmail = normalizeAddress(email);
  const normalizedFound = normalizeAddress(foundEmail);
  if (!storedEmail || !normalizedFound) throw new Error('Stored and found emails must both be valid');
  if (!CONFLICT_REASONS.has(reason)) throw new Error('Unsupported address conflict reason');
  if (!validIsoTimestamp(detectedAt)) throw new Error('Conflict timestamp must be canonical ISO-8601');
  return assertBundleSize({
    version: ADDRESS_TRUST_VERSION,
    email: storedEmail,
    status: 'conflict_pending',
    attestation: currentState?.attestation || null,
    conflict: {
      reason,
      storedEmail,
      foundEmail: normalizedFound,
      source: boundedString(source, 64),
      requestId: boundedString(requestId, 64, { required: true }),
      candidateKey: boundedString(candidateKey, MAX_CANDIDATE_KEY_LENGTH, { required: true }),
      detectedAt,
    },
    resolution: null,
  });
}

function sameAddressPair(leftStored, leftFound, rightStored, rightFound) {
  const left = [normalizeAddress(leftStored), normalizeAddress(leftFound)].sort();
  const right = [normalizeAddress(rightStored), normalizeAddress(rightFound)].sort();
  return left[0] && left[1] && left[0] === right[0] && left[1] === right[1];
}

/**
 * Classify a freshly rediscovered contradiction without destroying a prior
 * staff adjudication. A resolved A/B pair stays resolved even when the chosen
 * side became the person's stored address; a genuinely new C address replaces
 * the pending conflict so staff never adjudicate stale evidence.
 */
function addressConflictDisposition(currentState, {
  email,
  foundEmail,
  reason,
}) {
  const storedEmail = normalizeAddress(email);
  const normalizedFound = normalizeAddress(foundEmail);
  if (!storedEmail || !normalizedFound || storedEmail === normalizedFound) return 'none';

  if (currentState?.status === 'conflict_pending') {
    const conflict = currentState.conflict;
    if (conflict?.reason === reason && sameAddressPair(
      conflict.storedEmail,
      conflict.foundEmail,
      storedEmail,
      normalizedFound,
    )) return 'existing';
    return 'write';
  }

  const resolvedConflict = currentState?.status === 'staff_verified'
    ? currentState.resolution?.conflict
    : null;
  if (
    resolvedConflict?.reason === reason
    && sameAddressPair(
      resolvedConflict.storedEmail,
      resolvedConflict.foundEmail,
      storedEmail,
      normalizedFound,
    )
  ) return 'resolved';

  return 'write';
}

function receiptCanResolveConflict(receipt, conflict) {
  if (!receipt?.personConfirmed || !validIsoTimestamp(receipt.attestedAt)
    || !validIsoTimestamp(conflict?.detectedAt)) return false;
  return Date.parse(receipt.attestedAt) >= Date.parse(conflict.detectedAt);
}

function parseAddressTrustState(raw, { storedEmail } = {}) {
  if (raw === null || raw === undefined || raw === '') return { valid: false, reason: 'absent', state: null };
  let state;
  try {
    const encoded = typeof raw === 'string' ? raw : JSON.stringify(raw);
    if (utf8Bytes(encoded) > MAX_ADDRESS_TRUST_BYTES) {
      return { valid: false, reason: 'oversized', state: null };
    }
    state = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    return { valid: false, reason: 'malformed', state: null };
  }
  if (!state || typeof state !== 'object' || Array.isArray(state)) return { valid: false, reason: 'malformed', state: null };
  if (state.version !== ADDRESS_TRUST_VERSION) return { valid: false, reason: 'unknown_version', state: null };
  const bundleEmail = normalizeAddress(state.email);
  if (!bundleEmail) return { valid: false, reason: 'invalid_email', state: null };
  const normalizedStored = storedEmail === undefined ? null : normalizeAddress(storedEmail);
  if (storedEmail !== undefined && (!normalizedStored || normalizedStored !== bundleEmail)) {
    return { valid: false, reason: 'email_mismatch', state: null };
  }
  if (state.status === 'staff_verified') {
    try {
      const rebuilt = buildAttestation(state.attestation || {});
      const resolution = normalizeResolution(state.resolution);
      if (resolution && resolution.selectedEmail !== bundleEmail) {
        return { valid: false, reason: 'invalid_resolution', state: null };
      }
      if (rebuilt.evidenceType === 'staff_address_choice' && (
        !resolution
        || resolution.conflict.requestId !== rebuilt.requestId
        || resolution.conflict.candidateKey !== rebuilt.candidateKey
      )) {
        return { valid: false, reason: 'invalid_staff_address_choice', state: null };
      }
      return {
        valid: true,
        reason: null,
        state: { ...state, email: bundleEmail, attestation: rebuilt, conflict: null, resolution },
      };
    } catch {
      return { valid: false, reason: 'invalid_attestation_or_resolution', state: null };
    }
  }
  if (state.status === 'conflict_pending') {
    const conflict = state.conflict;
    const foundEmail = normalizeAddress(conflict?.foundEmail);
    if (!conflict || !CONFLICT_REASONS.has(conflict.reason)
      || normalizeAddress(conflict.storedEmail) !== bundleEmail
      || !foundEmail || !validIsoTimestamp(conflict.detectedAt)
      || !boundedString(conflict.requestId, 64)
      || !boundedString(conflict.candidateKey, MAX_CANDIDATE_KEY_LENGTH)) {
      return { valid: false, reason: 'invalid_conflict', state: null };
    }
    return { valid: true, reason: null, state: { ...state, email: bundleEmail } };
  }
  return { valid: false, reason: 'unknown_status', state: null };
}

function addressTrustDecision(person) {
  const email = person?.wmkf_emailaddress ?? person?.email ?? null;
  const raw = person?.wmkf_addresstruststatejson ?? person?.addressTrustStateJson ?? null;
  const parsed = parseAddressTrustState(raw, { storedEmail: email });
  if (!parsed.valid) return { status: 'untrusted', reason: parsed.reason, state: null };
  if (parsed.state.status === 'conflict_pending') {
    return { status: 'conflict_pending', reason: parsed.state.conflict.reason, state: parsed.state };
  }
  return { status: 'staff_verified', reason: null, state: parsed.state };
}

// Display and measurement only. A hold never establishes ownership.
function findEmailHold(enrichment, restoredReview) {
  const review = enrichment?.tierResults?.find_mailbox || restoredReview;
  if (review?.reason !== 'search_ownership') return null;
  if (review.disposition === 'contested_hold') return 'email_contested';
  if (review.disposition === 'identity_conflict') return 'email_identity_conflict';
  if (review.disposition !== 'staff_review') return null;
  const leads = enrichment?.contactLeads;
  return Array.isArray(leads) && leads.some(lead => lead?.type === 'email'
    && ['ownership_unconfirmed', 'profile_alternative'].includes(lead.rejectedReason) && normalizeAddress(lead.value))
    ? 'email_lead' : 'email_withheld';
}

module.exports = {
  findEmailHold,
  heldFindContactEmails,
  ADDRESS_TRUST_VERSION,
  MAX_ADDRESS_TRUST_BYTES,
  EVIDENCE_TYPES,
  CONFLICT_REASONS,
  STAFF_ADDRESS_CHOICE_REASON,
  normalizeAddress,
  buildAttestation,
  createStaffVerifiedState,
  staffAddressChoiceProjection,
  createConflictPendingState,
  addressConflictDisposition,
  receiptCanResolveConflict,
  parseAddressTrustState,
  addressTrustDecision,
};
