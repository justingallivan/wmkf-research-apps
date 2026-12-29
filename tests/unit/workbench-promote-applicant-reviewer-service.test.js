/**
 * @jest-environment node
 *
 * lib/services/workbench/promote-applicant-reviewer-service — logic-level
 * tests (adapters mocked), Stage 4 series A extraction. The two route
 * characterization suites pin the full partial-success matrix; this suite
 * pins the service's typed errors, canonical-contact gate, savedFields, and
 * server-owned roster finalization.
 */

const findById = jest.fn();
const updateLifecycle = jest.fn(async () => {});
const selectIfUnengaged = jest.fn(async () => ({}));
const getRequestById = jest.fn(async () => ({ akoya_requestid: 'req', wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } }));
jest.mock('../../lib/dataverse/adapters/grant-request.js', () => ({
  getById: (...a) => getRequestById(...a),
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle.js', () => ({
  linkedCycleExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  linkedCycleCode: (row) => row?.wmkf_GrantCycle?.wmkf_cyclecode ?? null,
}));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  APPLICANT_DISPOSITION_MAP: { recommended: 100000000, excluded: 100000001 },
  findById: (...a) => findById(...a),
  updateLifecycle: (...a) => updateLifecycle(...a),
  selectIfUnengaged: (...a) => selectIfUnengaged(...a),
}));

const update = jest.fn(async () => {});
const getById = jest.fn(async () => ({ wmkf_emailaddress: 'existing@example.edu' }));
jest.mock('../../lib/dataverse/adapters/potential-reviewer', () => ({
  update: (...a) => update(...a),
  getById: (...a) => getById(...a),
}));

const updateById = jest.fn(async () => {});
jest.mock('../../lib/dataverse/adapters/researcher', () => ({
  updateById: (...a) => updateById(...a),
}));

const translateDuplicateKeyError = jest.fn();
jest.mock('../../lib/dataverse/duplicate-key', () => ({
  translateDuplicateKeyError: (...a) => translateDuplicateKeyError(...a),
}));

const findCandidateBySuggestion = jest.fn(async () => null);
const findAddressTrustReceipt = jest.fn(async () => null);
const finalizeCandidatePromotion = jest.fn(async () => ({ saved: true, candidateKey: 'candidate:applicant' }));
jest.mock('../../lib/services/reviewer-roster-store', () => ({
  findCandidateBySuggestion: (...a) => findCandidateBySuggestion(...a),
  findAddressTrustReceipt: (...a) => findAddressTrustReceipt(...a),
  finalizeCandidatePromotion: (...a) => finalizeCandidatePromotion(...a),
}));
jest.mock('../../lib/services/notification-service', () => ({
  __esModule: true,
  default: { notify: jest.fn(async () => ({ id: 'alert-1' })) },
}));
const recordInstitutionMeasurement = jest.fn(async () => 'disabled');
jest.mock('../../lib/services/reviewer-institution-measurement', () => ({
  recordInstitutionMeasurement: (...args) => recordInstitutionMeasurement(...args),
  classifiedOutcome: (code) => code === 'identity_confirmation_required' ? 'identity_hold' : 'other',
}));

const loadCoiContext = jest.fn();
jest.mock('../../lib/services/reviewer-request-context', () => ({
  loadCoiContext: (...args) => loadCoiContext(...args),
}));
const createInstitutionIdentityResolver = jest.fn(() => ({ resolve: jest.fn() }));
jest.mock('../../lib/services/institution-identity-resolver', () => ({
  createInstitutionIdentityResolver: (...args) => createInstitutionIdentityResolver(...args),
}));
const recomputeReviewerInstitutionCOI = jest.fn();
jest.mock('../../lib/services/reviewer-institution-coi-screen', () => ({
  recomputeReviewerInstitutionCOI: (...args) => recomputeReviewerInstitutionCOI(...args),
}));
const reviewerInstitutionPhase2Enabled = jest.fn(() => false);
const hasServerInstitutionEvidenceReceipt = jest.fn(() => false);
jest.mock('../../lib/services/reviewer-institution-evidence-attestation', () => ({
  reviewerInstitutionPhase2Enabled: (...args) => reviewerInstitutionPhase2Enabled(...args),
  hasServerInstitutionEvidenceReceipt: (...args) => hasServerInstitutionEvidenceReceipt(...args),
}));

const loadApplicantKnownReviewerContext = jest.fn();
jest.mock('../../lib/services/workbench/applicant-known-reviewer-service', () => ({
  loadApplicantKnownReviewerContext: (...a) => loadApplicantKnownReviewerContext(...a),
}));
const resolveReviewerBindCapability = jest.fn();
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability.js', () => ({
  resolveReviewerBindCapability: (...a) => resolveReviewerBindCapability(...a),
}));

import { promoteApplicantReviewer } from '../../lib/services/workbench/promote-applicant-reviewer-service';
import { ServiceHttpError } from '../../lib/services/service-http-error';
import {
  createConflictPendingState,
  createStaffVerifiedState,
} from '../../lib/utils/reviewer-address-trust';

const REQ = '11111111-1111-1111-1111-111111111111';
const SUG = '33333333-3333-3333-3333-333333333333';
const PERSON = '22222222-2222-2222-2222-222222222222';

const args = (over = {}) => ({ requestId: REQ, suggestionId: SUG, contact: undefined, actingUserSystemId: 'u-1', ...over });

test('cast promotion selects the suggestion without editing person or researcher identity', async () => {
  resolveReviewerBindCapability.mockResolvedValue({
    kind: 'synthetic',
    person: { wmkf_potentialreviewersid: PERSON, wmkf_emailaddress: 'existing@example.edu' },
  });
  const result = await promoteApplicantReviewer(args());
  expect(result.success).toBe(true);
  expect(selectIfUnengaged).toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
});

test('cast promotion refuses hand-corrections before person writes', async () => {
  resolveReviewerBindCapability.mockResolvedValue({
    kind: 'synthetic',
    person: { wmkf_potentialreviewersid: PERSON, wmkf_emailaddress: 'existing@example.edu' },
  });
  await expect(promoteApplicantReviewer(args({ contact: { affiliation: 'Other Institute' } })))
    .rejects.toMatchObject({ body: expect.objectContaining({ code: 'synthetic_reviewer_identity_immutable' }) });
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

beforeEach(() => {
  jest.clearAllMocks();
  resolveReviewerBindCapability.mockResolvedValue({ kind: 'ordinary' });
  findById.mockResolvedValue({
    wmkf_appreviewersuggestionid: SUG,
    _wmkf_request_value: REQ,
    _wmkf_potentialreviewer_value: PERSON,
    wmkf_applicantdisposition: 100000000,
  });
  update.mockResolvedValue(undefined);
  updateById.mockResolvedValue(undefined);
  getById.mockResolvedValue({
    wmkf_emailaddress: 'existing@example.edu',
    wmkf_emailsource: 'scholarly_multi',
    _etag: 'W/"person"',
  });
  findAddressTrustReceipt.mockResolvedValue({
    receiptId: 'receipt-existing',
    personConfirmed: true,
    email: 'existing@example.edu',
    evidenceType: 'publication_corresponding_author',
    evidenceUrl: 'https://example.edu/paper',
    attestedAt: '2026-07-31T12:00:00.000Z',
  });
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:applicant',
    suggestionId: SUG,
    identityStatus: 'probable',
    needsIdentification: false,
  });
  finalizeCandidatePromotion.mockResolvedValue({ saved: true, candidateKey: 'candidate:applicant' });
  translateDuplicateKeyError.mockReturnValue(null);
  loadApplicantKnownReviewerContext.mockResolvedValue({
    applicantKnownReviewer: {
      status: 'known',
      code: null,
      potentialReviewerId: PERSON,
      email: 'existing@example.edu',
      emailSource: 'scholarly_multi',
      emailReadiness: {
        level: 'high',
        action: 'ready',
        reason: 'Address source: scholarly_multi',
      },
    },
    contactId: null,
  });
  reviewerInstitutionPhase2Enabled.mockReturnValue(false);
  hasServerInstitutionEvidenceReceipt.mockReturnValue(false);
  loadCoiContext.mockResolvedValue({
    institutionEntries: ['Applicant University'],
    piResolution: { state: 'ok' },
  });
  recomputeReviewerInstitutionCOI.mockResolvedValue({
    decision: null,
    additionalCoi: 'clear',
  });
});

test('wrong-request suggestion → 404 typed error, no lifecycle write', async () => {
  findById.mockResolvedValue({ _wmkf_request_value: '00000000-0000-0000-0000-000000000000', wmkf_applicantdisposition: 100000000 });
  const err = await promoteApplicantReviewer(args()).catch((e) => e);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(404);
  expect(err.message).toBe('Applicant reviewer suggestion not found for this request');
  expect(err.body.remediation).not.toHaveLength(0);
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('non-recommended row → 400; adapter applicant-excluded refusal → same 400 message', async () => {
  findById.mockResolvedValueOnce({ _wmkf_request_value: REQ, wmkf_applicantdisposition: null });
  let err = await promoteApplicantReviewer(args()).catch((e) => e);
  expect(err.httpStatus).toBe(400);
  expect(err.message).toBe('Only applicant-recommended reviewers can be promoted');

  findById.mockRejectedValueOnce(new Error('refusing to act on an applicant-excluded suggestion'));
  err = await promoteApplicantReviewer(args()).catch((e) => e);
  expect(err.httpStatus).toBe(400);
  expect(err.message).toBe('Only applicant-recommended reviewers can be promoted');
  expect(err.body).toMatchObject({
    code: 'applicant_excluded',
    remediation: expect.any(Array),
  });
  expect(err.body.remediation).not.toHaveLength(0);
});

test.each([
  ['declined', { wmkf_selected: false, wmkf_declined: true }, 'reinvite_unavailable'],
  ['invited', { wmkf_selected: true, wmkf_invited: true }, 'already_handled'],
])('%s engagement is refused before any person/contact mutation', async (_label, engagement, code) => {
  findById.mockResolvedValue({
    wmkf_appreviewersuggestionid: SUG,
    _wmkf_request_value: REQ,
    _wmkf_potentialreviewer_value: PERSON,
    wmkf_applicantdisposition: 100000000,
    ...engagement,
  });
  const err = await promoteApplicantReviewer(args({
    contact: { email: 'new@example.edu', manualEmail: true },
  })).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toMatchObject({ code, stage: expect.any(String) });
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('typed 404 is NOT eaten by the applicant-excluded regex translation (P1m note 4)', async () => {
  // A message that would ALSO match the regex must still surface as its own typed error.
  findById.mockResolvedValue({ _wmkf_request_value: 'other', wmkf_applicantdisposition: 100000000 });
  const err = await promoteApplicantReviewer(args()).catch((e) => e);
  expect(err.httpStatus).toBe(404);
});

test('plain promote: canonical email verified, selected flipped, roster finalized', async () => {
  const body = await promoteApplicantReviewer(args());
  expect(selectIfUnengaged).toHaveBeenCalledWith(SUG, { actingUserSystemId: 'u-1', grantCycleCode: 'J27', expectedPair: expect.any(Object) });
  expect(body).toEqual({
    success: true,
    suggestionId: SUG,
    candidateKey: 'candidate:applicant',
    savedFields: [],
    rosterFinalized: true,
    partialSuccess: false,
    contactError: null,
    emailAction: 'ready',
    emailActionReason: 'Address source: scholarly_multi',
  });
  expect(recordInstitutionMeasurement).toHaveBeenCalledWith(expect.objectContaining({
    requestId: REQ,
    eventType: 'save_saved',
    outcomeCategory: 'saved',
    candidate: expect.objectContaining({ candidateKey: 'candidate:applicant' }),
  }));
  expect(loadCoiContext).not.toHaveBeenCalled();
});

test('Phase 2 missing evidence holds before any contact or suggestion mutation', async () => {
  reviewerInstitutionPhase2Enabled.mockReturnValue(true);
  const error = await promoteApplicantReviewer(args({
    contact: { affiliation: 'Edited University' },
  })).catch((caught) => caught);
  expect(error).toBeInstanceOf(ServiceHttpError);
  expect(error.body).toMatchObject({ code: 'institution_evidence_required' });
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('Phase 2 screens the actual extra affiliation and blocks its COI before writes', async () => {
  reviewerInstitutionPhase2Enabled.mockReturnValue(true);
  hasServerInstitutionEvidenceReceipt.mockReturnValue(true);
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:applicant',
    suggestionId: SUG,
    identityStatus: 'probable',
    needsIdentification: false,
    affiliation: 'Stanford University',
    affiliationAssertions: [{
      rawText: 'Applicant University',
      sourceType: 'publication',
      currentness: 'current',
      authorSpecific: true,
    }],
  });
  recomputeReviewerInstitutionCOI.mockResolvedValue({
    decision: {
      dropDecision: 'dropped',
      candidate: {
        institutionCOIDetails: {
          reviewerInstitution: 'Applicant University',
          matchedAffiliationSource: 'pubmed_additional',
        },
      },
    },
    additionalCoi: 'conflict',
  });

  const error = await promoteApplicantReviewer(args({
    contact: { affiliation: 'Edited University' },
  })).catch((caught) => caught);
  expect(error).toBeInstanceOf(ServiceHttpError);
  expect(error.body).toMatchObject({
    code: 'institution_coi',
    institutionCOIDetails: {
      reviewerInstitution: 'Applicant University',
      matchedAffiliationSource: 'pubmed_additional',
    },
  });
  expect(recomputeReviewerInstitutionCOI).toHaveBeenCalledWith(expect.objectContaining({
    candidate: expect.objectContaining({
      affiliationAssertions: [expect.objectContaining({ rawText: 'Applicant University' })],
    }),
    includeAdditionalAffiliations: true,
  }));
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('Phase 2 incomplete additional-affiliation screening holds before writes', async () => {
  reviewerInstitutionPhase2Enabled.mockReturnValue(true);
  hasServerInstitutionEvidenceReceipt.mockReturnValue(true);
  recomputeReviewerInstitutionCOI.mockResolvedValue({
    decision: null,
    additionalCoi: 'incomplete',
  });

  const error = await promoteApplicantReviewer(args({
    contact: { affiliation: 'Edited University' },
  })).catch((caught) => caught);

  expect(error).toBeInstanceOf(ServiceHttpError);
  expect(error.body).toMatchObject({ code: 'institution_coi_incomplete' });
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('a held applicant has a rejected observation and telemetry failure cannot alter successful promotion', async () => {
  // An unresolved identity alone is no longer a hold (advise-only, 2026-12-29);
  // a deceased reviewer still is.
  findCandidateBySuggestion.mockResolvedValueOnce({
    candidateKey: 'candidate:applicant', suggestionId: SUG,
    eligibilityStatus: 'deceased',
  });
  const held = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(held).toBeInstanceOf(ServiceHttpError);
  expect(held.body.code).toBe('candidate_ineligible');
  expect(recordInstitutionMeasurement).toHaveBeenCalledWith(expect.objectContaining({
    eventType: 'save_rejected',
  }));

  recordInstitutionMeasurement.mockRejectedValueOnce(new Error('telemetry failed'));
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  await expect(promoteApplicantReviewer(args())).resolves.toMatchObject({ success: true });
  warn.mockRestore();
});

test('source-null canonical contact requires evidence and becomes exact-bundle ready', async () => {
  getById.mockResolvedValue({
    wmkf_emailaddress: 'existing@example.edu',
    wmkf_emailsource: null,
    _etag: 'W/"person"',
  });
  loadApplicantKnownReviewerContext.mockResolvedValueOnce({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: 'existing@example.edu',
      emailSource: null,
      emailReadiness: {
        level: 'low',
        action: 'quick_check',
        reason: 'Email source not recorded — confirm before sending',
      },
    },
  }).mockResolvedValueOnce({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: 'existing@example.edu',
      emailSource: 'staff_verified',
      addressTrustVerified: true,
      emailReadiness: { level: 'high', action: 'ready', reason: 'Exact address verified by staff' },
    },
  });
  const body = await promoteApplicantReviewer(args());
  expect(update).toHaveBeenCalledWith(
    PERSON,
    expect.objectContaining({
      email: 'existing@example.edu',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }),
    { actingUserSystemId: 'u-1', ifMatch: 'W/"person"' },
  );
  expect(body).toMatchObject({ success: true, emailAction: 'ready' });
});

test('research-only canonical contact requires evidence and becomes exact-bundle ready', async () => {
  getById.mockResolvedValue({
    wmkf_emailaddress: 'existing@example.edu',
    wmkf_emailsource: 'serp_search',
    _etag: 'W/"person"',
  });
  loadApplicantKnownReviewerContext.mockResolvedValueOnce({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: 'existing@example.edu',
      emailSource: 'serp_search',
      emailReadiness: {
        level: 'low',
        action: 'research_only',
        reason: 'Search lead lacks address-specific first-party evidence',
      },
    },
  }).mockResolvedValueOnce({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: 'existing@example.edu',
      emailSource: 'staff_verified',
      addressTrustVerified: true,
      emailReadiness: { level: 'high', action: 'ready', reason: 'Exact address verified by staff' },
    },
  });
  const body = await promoteApplicantReviewer(args());
  expect(selectIfUnengaged).toHaveBeenCalled();
  expect(body).toMatchObject({ success: true, emailAction: 'ready' });
});

test('promotion replay preserves a resolved staff email choice instead of minting a resolution-free bundle', async () => {
  const candidateKey = 'candidate:applicant';
  const receipt = {
    receiptId: 'receipt-choice',
    email: 'found@example.edu',
    personConfirmed: true,
    requestId: REQ,
    candidateKey,
    evidenceType: 'staff_address_choice',
    evidenceUrl: null,
    attestedAt: '2026-08-20T20:00:00.000Z',
  };
  const conflict = createConflictPendingState({
    email: 'stored@example.edu',
    foundEmail: receipt.email,
    reason: 'email_mismatch',
    requestId: REQ,
    candidateKey,
    detectedAt: '2026-08-20T19:00:00.000Z',
  });
  const resolved = createStaffVerifiedState({
    email: receipt.email,
    requestId: REQ,
    candidateKey,
    evidenceType: receipt.evidenceType,
    attestedAt: receipt.attestedAt,
    resolution: {
      conflict: conflict.conflict,
      decision: 'use_found',
      resolvedAt: receipt.attestedAt,
    },
  });
  getById.mockResolvedValue({
    wmkf_emailaddress: receipt.email,
    wmkf_emailsource: 'staff_verified',
    wmkf_addresstruststatejson: JSON.stringify(resolved),
    _etag: 'W/"person"',
  });
  findAddressTrustReceipt.mockResolvedValue(receipt);
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey,
    suggestionId: SUG,
    identityStatus: 'probable',
    needsIdentification: false,
    email: receipt.email,
    emailSource: 'staff_verified',
  });
  loadApplicantKnownReviewerContext.mockResolvedValue({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: receipt.email,
      emailSource: 'staff_verified',
      addressTrustVerified: true,
      emailReadiness: { level: 'high', action: 'ready', reason: 'Staff selected this address' },
    },
    contactId: null,
  });

  await promoteApplicantReviewer(args({ contact: { email: receipt.email } }));

  const trustWrite = update.mock.calls
    .map((call) => call[1]?.addressTrustStateJson)
    .find(Boolean);
  expect(JSON.parse(trustWrite).resolution).toMatchObject({ decision: 'use_found' });
});

test.each([
  ['inactive', 'person_inactive', 422],
  ['email_conflict', 'email_conflict', 409],
  ['unavailable', 'contact_verification_unavailable', 503],
])('%s exact-person state blocks promotion with a stable code', async (status, code, httpStatus) => {
  loadApplicantKnownReviewerContext.mockResolvedValue({
    applicantKnownReviewer: {
      status,
      code: status === 'unavailable' ? 'person_unavailable' : code,
      potentialReviewerId: PERSON,
      email: status === 'unavailable' ? null : 'existing@example.edu',
      emailSource: null,
    },
  });
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(httpStatus);
  expect(err.body).toMatchObject({ code });
  expect(updateLifecycle).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

test('an inactive-person binding refusal retains the repairable promotion result', async () => {
  resolveReviewerBindCapability.mockRejectedValueOnce(Object.assign(new Error('inactive'), {
    code: 'reviewer_person_inactive',
  }));
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(422);
  expect(err.body).toMatchObject({ code: 'person_inactive' });
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('known exact person with no stored or vetted email remains in Find', async () => {
  loadApplicantKnownReviewerContext.mockResolvedValue({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: null,
      emailSource: null,
    },
  });
  getById.mockResolvedValue({});
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err.httpStatus).toBe(422);
  expect(err.body).toMatchObject({
    code: 'missing_verified_email',
    decision: 'missing_email',
  });
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('stored/enriched email mismatch blocks promotion and does not select the suggestion', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:applicant',
    suggestionId: SUG,
    identityStatus: 'probable',
    needsIdentification: false,
    email: 'new@example.edu',
  });
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toMatchObject({ code: 'contact_claim_mismatch' });
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('applicant promotion cannot use a receipt when the address conflict was never durably recorded', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:applicant',
    suggestionId: SUG,
    identityStatus: 'probable',
    needsIdentification: false,
    email: 'found@example.edu',
    emailSource: 'scholarly_multi',
    emailPersistAllowed: true,
    applicantContactMismatch: true,
    conflictRecordUnavailable: true,
    addressTrustReceipt: {
      receiptId: 'old-receipt',
      personConfirmed: true,
      email: 'found@example.edu',
    },
    contactEnrichment: {
      email: 'found@example.edu',
      emailSource: 'scholarly_multi',
      emailPersistAllowed: true,
      conflictRecordUnavailable: true,
    },
  });
  getById.mockResolvedValueOnce({
    wmkf_emailaddress: 'existing@example.edu',
    wmkf_emailsource: 'scholarly_multi',
    wmkf_addresstruststatejson: null,
    _etag: 'W/"person"',
  });
  const error = await promoteApplicantReviewer(args()).catch((caught) => caught);

  expect(error).toBeInstanceOf(ServiceHttpError);
  expect(error.httpStatus).toBe(409);
  expect(error.body).toMatchObject({
    code: 'conflict_record_unavailable',
    remediation: expect.arrayContaining([
      expect.objectContaining({ action: 'retry_check' }),
      expect.objectContaining({ action: 'create_repair_request' }),
      expect.objectContaining({ action: 'set_aside' }),
    ]),
  });
  expect(findAddressTrustReceipt).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('a manual applicant address cannot bypass a failed conflict write', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:applicant',
    suggestionId: SUG,
    identityStatus: 'probable',
    needsIdentification: false,
    email: 'found@example.edu',
    emailSource: 'manual',
    manualContactFields: ['email'],
    applicantContactMismatch: true,
    conflictRecordUnavailable: true,
    contactEnrichment: {
      email: 'found@example.edu',
      emailSource: 'manual',
      emailPersistAllowed: true,
      conflictRecordUnavailable: true,
    },
  });
  getById.mockResolvedValueOnce({
    wmkf_emailaddress: 'existing@example.edu',
    wmkf_emailsource: 'scholarly_multi',
    wmkf_addresstruststatejson: null,
    _etag: 'W/"person"',
  });

  const error = await promoteApplicantReviewer(args({
    contact: { email: 'found@example.edu' },
  })).catch((caught) => caught);

  expect(error).toBeInstanceOf(ServiceHttpError);
  expect(error.body).toMatchObject({ code: 'conflict_record_unavailable' });
  expect(findAddressTrustReceipt).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('actor-confirmed manual correction clears a historical mismatch, writes first, then passes the fresh exact-person gate', async () => {
  findAddressTrustReceipt.mockResolvedValueOnce({
    receiptId: 'receipt-corrected',
    personConfirmed: true,
    email: 'corrected@example.edu',
    evidenceType: 'direct_correspondence',
    attestedAt: '2026-07-31T12:00:00.000Z',
  });
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:applicant',
    suggestionId: SUG,
    identityStatus: 'unresolved',
    needsIdentification: true,
    email: 'corrected@example.edu',
    emailSource: 'manual',
    manualContactFields: ['email'],
    applicantContactMismatch: true,
    pdIdentityConfirmed: true,
    pdIdentityConfirmationId: 'confirm-1',
    staffIdentityConfirmation: { confirmationId: 'confirm-1', source: 'staff_confirmed' },
  });
  loadApplicantKnownReviewerContext
    .mockResolvedValueOnce({
      applicantKnownReviewer: {
        status: 'known',
        potentialReviewerId: PERSON,
        email: 'stored@example.edu',
        emailSource: null,
      },
    })
    .mockResolvedValueOnce({
      applicantKnownReviewer: {
        status: 'known',
        potentialReviewerId: PERSON,
        email: 'corrected@example.edu',
        emailSource: 'staff_verified',
        addressTrustVerified: true,
        emailReadiness: {
          level: 'high',
          action: 'ready',
          reason: 'Exact address verified by staff',
        },
      },
    });

  const body = await promoteApplicantReviewer(args({
    contact: { email: 'corrected@example.edu' },
  }));

  expect(update).toHaveBeenCalledWith(
    PERSON,
    expect.objectContaining({
      email: 'corrected@example.edu',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }),
    { actingUserSystemId: 'u-1', ifMatch: 'W/"person"' },
  );
  expect(selectIfUnengaged).toHaveBeenCalled();
  expect(body).toMatchObject({ success: true, emailAction: 'ready' });
});

test('anti-scrape manual correction is rejected before any person write', async () => {
  const err = await promoteApplicantReviewer(args({
    contact: { email: 'reviewer@nospam.example.edu', affiliation: 'Example U' },
  })).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(422);
  expect(err.body).toMatchObject({ code: 'anti_scrape_email' });
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('missing authoritative roster row is rejected before lifecycle promotion', async () => {
  findCandidateBySuggestion.mockResolvedValue(null);
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(422);
  expect(err.body).toMatchObject({ code: 'identity_verification_required' });
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('deceased applicant-recommended reviewer is rejected before lifecycle promotion', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    name: 'Dr Deceased',
    candidateKey: 'candidate:deceased',
    suggestionId: SUG,
    eligibilityStatus: 'deceased',
  });
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(422);
  expect(err.body).toMatchObject({ code: 'candidate_ineligible' });
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('durable ineligible status blocks promotion even when the candidate blob lacks its marker', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    name: 'Dr Deceased',
    candidateKey: 'candidate:deceased',
    suggestionId: SUG,
    rosterStatus: 'ineligible',
  });
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(422);
  expect(updateLifecycle).not.toHaveBeenCalled();
});

// Advise-only (owner decision 2026-12-29): an applicant-named reviewer whose
// identity the resolver could not confirm is promoted as the PD chose.
test('identity-review applicant is promoted without server confirmation', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    name: 'Dr Namesake',
    candidateKey: 'candidate:namesake',
    suggestionId: SUG,
    needsIdentification: true,
    identityStatus: 'unresolved',
    verificationStatus: 'unresolved',
  });
  const body = await promoteApplicantReviewer(args());
  expect(body.success).toBe(true);
  expect(selectIfUnengaged).toHaveBeenCalledWith(SUG, { actingUserSystemId: 'u-1', grantCycleCode: 'J27', expectedPair: expect.any(Object) });
});

test('server-recorded staff confirmation permits promotion of an identity-review applicant', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    name: 'Dr Namesake',
    candidateKey: 'candidate:namesake',
    suggestionId: SUG,
    needsIdentification: true,
    identityStatus: 'unresolved',
    pdIdentityConfirmed: true,
    pdIdentityConfirmationId: 'confirm-1',
    staffIdentityConfirmation: { confirmationId: 'confirm-1', source: 'staff_confirmed' },
  });
  const body = await promoteApplicantReviewer(args());
  expect(body.success).toBe(true);
  expect(selectIfUnengaged).toHaveBeenCalledWith(SUG, { actingUserSystemId: 'u-1', grantCycleCode: 'J27', expectedPair: expect.any(Object) });
});

test('manual email collision withholds promotion and returns a merge-required conflict', async () => {
  findAddressTrustReceipt.mockResolvedValueOnce({
    receiptId: 'receipt-manual',
    personConfirmed: true,
    email: 'a@b.edu',
    evidenceType: 'direct_correspondence',
    attestedAt: '2026-07-31T12:00:00.000Z',
  });
  update.mockImplementation(async (_id, updates) => {
    if (updates && 'email' in updates) throw new Error('alt-key duplicate');
  });
  translateDuplicateKeyError.mockReturnValue({ field: 'wmkf_emailaddress', value: 'a@b.edu' });
  const err = await promoteApplicantReviewer(args({ contact: { affiliation: 'JILA', email: 'a@b.edu' } }))
    .catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(409);
  expect(err.body.contactError).toMatchObject({ code: 'email_conflict', value: 'a@b.edu' });
  expect(findCandidateBySuggestion).toHaveBeenCalledTimes(1);
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('B1 backfill: vetted roster email written with roster provenance when no manual email', async () => {
  findAddressTrustReceipt.mockResolvedValueOnce({
    receiptId: 'receipt-kaang',
    personConfirmed: true,
    email: 'kaang@snu.ac.kr',
    evidenceType: 'publication_corresponding_author',
    evidenceUrl: 'https://example.edu/paper',
    attestedAt: '2026-07-31T12:00:00.000Z',
  });
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:kaang',
    suggestionId: SUG,
    identityStatus: 'probable',
    email: 'kaang@snu.ac.kr',
    emailSource: 'claude_search',
    contactEnrichment: {
      identity: { status: 'probable' },
      email: 'kaang@snu.ac.kr',
      emailSource: 'claude_search',
      emailPersistAllowed: true,
    },
  });
  getById
    .mockResolvedValueOnce({})
    .mockResolvedValueOnce({
      wmkf_emailaddress: 'kaang@snu.ac.kr',
      wmkf_emailsource: 'claude_search',
      _etag: 'W/"kaang"',
    });
  loadApplicantKnownReviewerContext.mockResolvedValue({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: 'kaang@snu.ac.kr',
      emailSource: 'claude_search',
    },
  });
  const body = await promoteApplicantReviewer(args());
  expect(body.savedFields).toEqual(['email']);
  // S387: the vetted address and its roster provenance land in ONE patch, so a rejected
  // address cannot leave the row labelled with a source for a different one.
  expect(update).toHaveBeenCalledWith(
    PERSON,
    expect.objectContaining({
      email: 'kaang@snu.ac.kr',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }),
    { actingUserSystemId: 'u-1', ifMatch: 'W/"kaang"' },
  );
  expect(updateById).not.toHaveBeenCalledWith(PERSON, { emailSource: 'claude_search' }, { actingUserSystemId: 'u-1' });
});

test('existing research-only person email is upgraded only after exact attestation', async () => {
  findAddressTrustReceipt.mockResolvedValueOnce({
    receiptId: 'receipt-x',
    personConfirmed: true,
    email: 'x@y.edu',
    evidenceType: 'publication_corresponding_author',
    evidenceUrl: 'https://example.edu/paper',
    attestedAt: '2026-07-31T12:00:00.000Z',
  });
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'candidate:x',
    suggestionId: SUG,
    identityStatus: 'probable',
    email: 'x@y.edu',
    emailSource: 'claude_search',
    emailPersistAllowed: true,
  });
  getById.mockResolvedValue({
    wmkf_emailaddress: 'x@y.edu',
    wmkf_emailsource: 'claude_search',
    _etag: 'W/"x"',
  });
  loadApplicantKnownReviewerContext.mockResolvedValue({
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PERSON,
      email: 'x@y.edu',
      emailSource: 'claude_search',
    },
  });
  const body = await promoteApplicantReviewer(args());
  expect(body.savedFields).toEqual(['email']);
  expect(update).toHaveBeenCalledWith(
    PERSON,
    expect.objectContaining({
      email: 'x@y.edu',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }),
    { actingUserSystemId: 'u-1', ifMatch: 'W/"x"' },
  );
});

test('eligibility roster read failure returns retryable 503 before lifecycle mutation', async () => {
  findCandidateBySuggestion.mockRejectedValue(new Error('roster down'));
  const err = await promoteApplicantReviewer(args()).catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(503);
  expect(err.body).toMatchObject({ code: 'eligibility_unavailable' });
  expect(updateLifecycle).not.toHaveBeenCalled();
});

test('safe-field write failure blocks promotion with a retryable error', async () => {
  update.mockImplementation(async (_id, updates) => {
    if (updates && 'affiliation' in updates) throw new Error('boom');
  });
  const err = await promoteApplicantReviewer(args({ contact: { affiliation: 'JILA' } }))
    .catch((error) => error);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(503);
  expect(err.body.contactError).toMatchObject({ code: 'contact_write_failed' });
  expect(updateLifecycle).not.toHaveBeenCalled();
});

// Factory identities are fictional. Their exact server binding replaces the
// scholarly identity gate, never the immutable-person or unique-email guards.
function factoryBinding(over = {}) {
  return { kind: 'synthetic', person: {
    wmkf_potentialreviewersid: PERSON, wmkf_name: 'TEST Factory Reviewer',
    wmkf_emailaddress: 'existing@example.edu', ...over,
  } };
}

test.each([null, {
  candidateKey: `suggestion:${SUG}`, suggestionId: SUG, rosterStatus: 'active',
  needsIdentification: true, identityStatus: 'unresolved',
  applicantContactMismatch: true, email: 'fictional-ai-claim@example.edu',
}])('bound Factory reviewer promotes without scholarly confirmation or person mutation (%j)', async (candidate) => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  findCandidateBySuggestion.mockResolvedValue(candidate);
  reviewerInstitutionPhase2Enabled.mockReturnValue(true);
  const result = await promoteApplicantReviewer(args());
  expect(result).toMatchObject({ success: true, suggestionId: SUG, savedFields: [], partialSuccess: false });
  expect(selectIfUnengaged).toHaveBeenCalledWith(SUG, { actingUserSystemId: 'u-1', grantCycleCode: 'J27', expectedPair: expect.any(Object) });
  expect(finalizeCandidatePromotion).toHaveBeenCalledWith(REQ, expect.objectContaining({
    candidateKey: `suggestion:${SUG}`,
  }), expect.objectContaining({ suggestionId: SUG, potentialReviewerId: PERSON }));
  expect(update).not.toHaveBeenCalled();
  expect(updateById).not.toHaveBeenCalled();
  expect(findAddressTrustReceipt).not.toHaveBeenCalled();
  expect(loadCoiContext).not.toHaveBeenCalled();
});

test.each(['excluded', 'blocked', 'coi_dropped', 'ineligible'])('Factory promotion holds protected roster status %s', async (rosterStatus) => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  findCandidateBySuggestion.mockResolvedValue({ candidateKey: `suggestion:${SUG}`, rosterStatus });
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ body: { code: 'candidate_not_active' } });
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('Factory promotion still holds an active deceased-evidence row', async () => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  findCandidateBySuggestion.mockResolvedValue({ candidateKey: `suggestion:${SUG}`, rosterStatus: 'active', eligibilityStatus: 'deceased' });
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ body: { code: 'candidate_ineligible' } });
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test.each(['reviewer_isolation_not_ready', 'test_request_isolation_not_ready', 'synthetic_reviewer_pair_unverified', 'reviewer_person_inactive'])('unverified capability %s cannot use the Factory exception', async (code) => {
  resolveReviewerBindCapability.mockRejectedValue(Object.assign(new Error('held'), { code }));
  await expect(promoteApplicantReviewer(args())).rejects.toBeInstanceOf(ServiceHttpError);
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test.each(['email_conflict', 'unavailable', 'inactive'])('Factory canonical contact status %s holds selection', async (status) => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  loadApplicantKnownReviewerContext.mockResolvedValue({ applicantKnownReviewer: { status } });
  await expect(promoteApplicantReviewer(args())).rejects.toBeInstanceOf(ServiceHttpError);
  expect(selectIfUnengaged).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();
});

test.each([null, 'name [at] example.edu'])('Factory missing/obfuscated canonical email %s holds selection', async (email) => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding({ wmkf_emailaddress: email }));
  loadApplicantKnownReviewerContext.mockResolvedValue({ applicantKnownReviewer: { status: 'known', email } });
  await expect(promoteApplicantReviewer(args())).rejects.toBeInstanceOf(ServiceHttpError);
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('Factory email change on final capability read holds selection', async () => {
  resolveReviewerBindCapability.mockResolvedValueOnce(factoryBinding())
    .mockResolvedValueOnce(factoryBinding({ wmkf_emailaddress: 'changed@example.edu' }));
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ body: { code: 'synthetic_reviewer_changed' } });
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('ordinary candidate cannot obtain Factory exception by a browser/roster hint', async () => {
  findCandidateBySuggestion.mockResolvedValue({ candidateKey: `suggestion:${SUG}`, needsIdentification: true,
    factoryTestReviewer: true, applicantKnownReviewer: { factoryTestReviewer: true } });
  // The hint grants nothing: the row is promoted as an ordinary reviewer, so the
  // ordinary address step (skipped for a Factory person) still reads the person.
  await expect(promoteApplicantReviewer(args({ factoryTestReviewer: true }))).resolves.toMatchObject({ success: true });
  expect(getById).toHaveBeenCalled();
});

test('Factory committed selection reports roster partial success without identity mutation', async () => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  finalizeCandidatePromotion.mockRejectedValueOnce(new Error('store unavailable'));
  const result = await promoteApplicantReviewer(args());
  expect(result).toMatchObject({ success: true, suggestionId: SUG, partialSuccess: true, rosterFinalized: false });
  expect(selectIfUnengaged).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();
});

test('Factory roster read failure cannot become the missing-row fallback', async () => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  findCandidateBySuggestion.mockRejectedValueOnce(new Error('database unavailable'));
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ body: { code: 'eligibility_unavailable' } });
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('Factory engagement race remains a guarded conflict', async () => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  selectIfUnengaged.mockRejectedValueOnce(Object.assign(new Error('already invited'), { code: 'reviewer_engagement_changed' }));
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ body: { code: 'reviewer_engagement_changed' } });
  expect(finalizeCandidatePromotion).not.toHaveBeenCalled();
});

test('Factory final capability denial is a typed conflict, never a route 500', async () => {
  resolveReviewerBindCapability.mockResolvedValueOnce(factoryBinding())
    .mockRejectedValueOnce(Object.assign(new Error('pair changed'), { code: 'synthetic_reviewer_pair_unverified' }));
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ httpStatus: 409, body: { code: 'reviewer_binding_unavailable' } });
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('ordinary-to-Factory marker drift cannot select after ordinary checks', async () => {
  resolveReviewerBindCapability.mockResolvedValueOnce({ kind: 'ordinary' }).mockResolvedValueOnce(factoryBinding());
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ httpStatus: 409, body: { code: 'synthetic_reviewer_changed' } });
  expect(selectIfUnengaged).not.toHaveBeenCalled();
});

test('ordinary binding error preserves the earlier missing-roster refusal', async () => {
  resolveReviewerBindCapability.mockRejectedValueOnce(new Error('unavailable'));
  findCandidateBySuggestion.mockResolvedValueOnce(null);
  await expect(promoteApplicantReviewer(args())).rejects.toMatchObject({ body: { code: 'identity_verification_required' } });
});

test('synthetic nonempty contact is immutable even when the attempted email is munged', async () => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  await expect(promoteApplicantReviewer(args({ contact: { email: 'remove-me@example.edu' } })))
    .rejects.toMatchObject({ body: { code: 'synthetic_reviewer_identity_immutable' } });
  expect(update).not.toHaveBeenCalled();
});

test('unengaged saved Factory suggestion retains the incumbent server re-promotion path', async () => {
  resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
  findCandidateBySuggestion.mockResolvedValue({ candidateKey: `suggestion:${SUG}`, rosterStatus: 'saved', needsIdentification: true });
  expect((await promoteApplicantReviewer(args())).success).toBe(true);
  expect(selectIfUnengaged).toHaveBeenCalledTimes(1);
  expect(recordInstitutionMeasurement).not.toHaveBeenCalled();
});

test('a failed request-cycle read refuses promotion before any write, and a retry succeeds', async () => {
  getRequestById.mockRejectedValueOnce(new Error('Dataverse 503'));
  const error = await promoteApplicantReviewer(args()).catch((caught) => caught);
  expect(error).toBeInstanceOf(ServiceHttpError);
  expect(error.httpStatus).toBe(503);
  expect(error.body).toMatchObject({ code: 'request_cycle_unavailable' });
  expect(selectIfUnengaged).not.toHaveBeenCalled();
  expect(update).not.toHaveBeenCalled();

  const body = await promoteApplicantReviewer(args());
  expect(body.success).toBe(true);
  expect(selectIfUnengaged).toHaveBeenCalledWith(SUG, { actingUserSystemId: 'u-1', grantCycleCode: 'J27', expectedPair: expect.any(Object) });
});

test('a request with no linked cycle promotes without a cycle fill', async () => {
  getRequestById.mockResolvedValueOnce({ akoya_requestid: REQ, wmkf_GrantCycle: null });
  await promoteApplicantReviewer(args());
  expect(selectIfUnengaged).toHaveBeenCalledWith(SUG, { actingUserSystemId: 'u-1', grantCycleCode: null, expectedPair: expect.any(Object) });
});

jest.mock('../../lib/services/reviewer-request-authorization', () => ({ authorizeReviewerRequestMutation: jest.fn() }));

test('a J27 pilot Factory save checks the authenticated lead before any selection', async () => {
  const { authorizeReviewerRequestMutation } = require('../../lib/services/reviewer-request-authorization');
  const env = process.env;
  process.env = { ...env, J27_REVIEWER_EVIDENCE: 'on' };
  try {
    resolveReviewerBindCapability.mockResolvedValue(factoryBinding());
    authorizeReviewerRequestMutation.mockRejectedValueOnce(new ServiceHttpError('Denied', { httpStatus: 403 }));
    await expect(promoteApplicantReviewer(args({ profileId: 17 }))).rejects.toMatchObject({ httpStatus: 403 });
    expect(authorizeReviewerRequestMutation).toHaveBeenCalledWith({ callerSystemId: 'u-1', profileId: 17, requestIds: [REQ] });
    expect(selectIfUnengaged).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  } finally {
    process.env = env;
  }
});

test('pilot request ownership applies to staff outside the enrolled pair before any promotion write', async () => {
  const pilot = require('../../lib/services/workbench/peer-review-pilot');
  const { authorizeReviewerRequestMutation } = require('../../lib/services/reviewer-request-authorization');
  const env = process.env;
  process.env = { ...env, VERCEL_ENV: 'preview', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com',
    TEST_REQUEST_ISOLATION: 'on', SYNTHETIC_REVIEWER_ISOLATION: 'on', DATAVERSE_TARGET_INTERLOCK: 'on',
    DATAVERSE_DAL_ENFORCEMENT: 'on', J27_PEER_REVIEW_PILOT: JSON.stringify({ target: 'sandbox', pairs: [[SUG, REQ]] }) };
  const other = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  try {
    expect(pilot.pilotHost(other, REQ)).toBeNull();
    await expect(promoteApplicantReviewer(args({ profileId: 17, actingUserSystemId: null })))
      .rejects.toMatchObject({ httpStatus: 403 });
    authorizeReviewerRequestMutation.mockRejectedValueOnce(new ServiceHttpError('Denied', { httpStatus: 403 }));
    await expect(promoteApplicantReviewer(args({ profileId: 17, actingUserSystemId: other })))
      .rejects.toMatchObject({ httpStatus: 403 });
    expect(pilot.hasPilotEnrollment(REQ)).toBe(true);
    expect(authorizeReviewerRequestMutation).toHaveBeenCalledWith({ callerSystemId: other, profileId: 17, requestIds: [REQ] });
    expect(selectIfUnengaged).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  } finally {
    process.env = env;
  }
});
