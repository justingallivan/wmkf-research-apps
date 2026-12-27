/**
 * @jest-environment node
 *
 * /api/workbench/reviewer-roster (S224) — auth gate, GUID validation, method
 * dispatch, and payload contracts. The store is mocked; `pruneCandidateForRoster`
 * runs for real (pure) so we also confirm the route prunes server-side.
 */
jest.mock('../../lib/services/workbench/peer-review-pilot', () => ({
  ...jest.requireActual('../../lib/services/workbench/peer-review-pilot'),
  hasPilotEnrollment: jest.fn(() => false),
}));
jest.mock('../../lib/services/contact-enrichment/staff-contact-scope', () => ({
  staffContactRequestEnabled: jest.fn(async () => true),
}));
jest.mock('../../lib/services/reviewer-request-authorization', () => ({
  authorizeReviewerRequestMutation: jest.fn(async () => ({})),
}));
import { authorizeReviewerRequestMutation } from '../../lib/services/reviewer-request-authorization';
import { ServiceHttpError } from '../../lib/services/service-http-error';
jest.mock('../../lib/utils/auth', () => ({ requireAppAccess: jest.fn(async () => ({ profileId: 5 })) }));
jest.mock('../../lib/services/reviewer-candidate-attestation', () => {
  const actual = jest.requireActual('../../lib/services/reviewer-candidate-attestation');
  return {
    ...actual,
    verifyAutomatedIdentityAttestation: jest.fn(async () => ({ valid: false, reason: 'no_token' })),
  };
});
jest.mock('../../lib/services/reviewer-institution-evidence-attestation', () => {
  const actual = jest.requireActual('../../lib/services/reviewer-institution-evidence-attestation');
  return {
    ...actual,
    verifyInstitutionEvidenceAttestation: jest.fn(async () => ({ valid: false, reason: 'no_token' })),
  };
});
const mockResolveProposalPI = jest.fn(async () => ({
  resolved: true,
  canonicalName: 'Patricia Investigator',
  contactName: 'Patricia Investigator',
}));
const mockFetchCoPIs = jest.fn(async () => ['Casey Collaborator']);
jest.mock('../../lib/services/proposal-pi-identity', () => ({
  resolveProposalPI: (...args) => mockResolveProposalPI(...args),
}));
jest.mock('../../lib/services/proposal-participants', () => ({
  fetchCoPIs: (...args) => mockFetchCoPIs(...args),
}));
jest.mock('../../lib/services/reviewer-find-handoff', () => ({
  getFindHandoff: jest.fn(async () => null), completeFindHandoff: jest.fn(),
}));
jest.mock('../../lib/services/reviewer-roster-store', () => ({
  listForRequest: jest.fn(async () => ({ active: [], excluded: [], ineligible: [], blocked: [], savedKeys: [], allNames: [] })),
  recordSurfaced: jest.fn(async (_requestId, candidates, options = {}) => (
    options.includeOutcomes
      ? {
          recorded: 0,
          outcomes: candidates.map((candidate, inputIndex) => ({
            inputIndex,
            candidateKey: candidate?.candidateKey || null,
            status: 'unchanged',
          })),
        }
      : 0
  )),
  setExcluded: jest.fn(async () => ({ outcome: 'excluded' })),
  promote: jest.fn(async () => ({ name: 'Bob Roe' })),
  confirmIdentity: jest.fn(async () => ({ confirmationId: 'confirm-1', candidate: { name: 'Ann Lee' } })),
  updateContactDraft: jest.fn(async (_requestId, candidateKey, updates) => ({
    name: 'Ann Lee',
    candidateKey,
    ...updates,
  })),
  saveFindContactOnly: jest.fn(async () => 'new-revision'),
  markSaved: jest.fn(async () => 1),
  findCandidateBySuggestion: jest.fn(async () => null),
  // S387: the roster route resolves an applicant row by its Dataverse ANCHOR, so an
  // anchor-stamped row still carrying a pre-anchor placeholder key can be excluded /
  // marked saved / identity-confirmed instead of 409-ing with no way forward.
  findCandidateBySuggestionAnchor: jest.fn(async () => null),
  findCandidatesByKeys: jest.fn(async () => []),
  removePreviousActiveSearchResults: jest.fn(async () => ({
    removed: 2,
    removedKeys: ['candidate:old-a', 'candidate:old-b'],
    active: [{ name: 'Applicant Person', provenance: { kind: 'applicant_suggested' } }],
    excluded: [{ name: 'Excluded Person' }],
    allNames: ['Applicant Person', 'Excluded Person', 'Saved Person'],
  })),
}));
const mockReconcileRosterEngagement = jest.fn(async ({ roster }) => roster);
const mockValidateRosterPromotionEngagement = jest.fn(async () => ({ allowed: true }));
jest.mock('../../lib/services/workbench/reviewer-roster-projection-service', () => ({
  reconcileRosterEngagement: (...args) => mockReconcileRosterEngagement(...args),
  validateRosterPromotionEngagement: (...args) => mockValidateRosterPromotionEngagement(...args),
}));
const mockListOpenAddressRepairRequests = jest.fn(async () => []);
jest.mock('../../lib/services/reviewer-address-trust-service', () => ({
  listOpenAddressRepairRequests: (...args) => mockListOpenAddressRepairRequests(...args),
}));

import handler from '../../pages/api/workbench/reviewer-roster';
import { requireAppAccess } from '../../lib/utils/auth';
import {
  hasServerIdentityDecisionReceipt,
  verifyAutomatedIdentityAttestation,
} from '../../lib/services/reviewer-candidate-attestation';
import {
  createServerInstitutionEvidenceReceipt,
  hasServerInstitutionEvidenceReceipt,
  verifyInstitutionEvidenceAttestation,
} from '../../lib/services/reviewer-institution-evidence-attestation';
import * as store from '../../lib/services/reviewer-roster-store';
import { reviewerCandidateKey } from '../../shared/components/reviewers/reviewer-search-logic';

const REQ = '11111111-1111-1111-1111-111111111111';

function res() {
  return { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(b) { this.body = b; return this; } };
}

beforeEach(() => {
  jest.clearAllMocks();
  requireAppAccess.mockResolvedValue({ profileId: 5 });
  verifyAutomatedIdentityAttestation.mockResolvedValue({ valid: false, reason: 'no_token' });
  verifyInstitutionEvidenceAttestation.mockResolvedValue({ valid: false, reason: 'no_token' });
  store.findCandidateBySuggestion.mockResolvedValue(null);
  store.findCandidateBySuggestionAnchor.mockResolvedValue(null);
  store.findCandidatesByKeys.mockResolvedValue([]);
  mockValidateRosterPromotionEngagement.mockResolvedValue({ allowed: true });
  mockListOpenAddressRepairRequests.mockResolvedValue([]);
});

describe('auth', () => {
  it('short-circuits without calling the store when access is denied', async () => {
    requireAppAccess.mockResolvedValueOnce(null);
    const r = res();
    await handler({ method: 'GET', query: { requestId: REQ } }, r);
    expect(store.listForRequest).not.toHaveBeenCalled();
  });
});

describe('GET', () => {
  it('400 on a non-GUID requestId', async () => {
    const r = res();
    await handler({ method: 'GET', query: { requestId: 'not-a-guid' } }, r);
    expect(r.statusCode).toBe(400);
    expect(store.listForRequest).not.toHaveBeenCalled();
  });

  it('lists the roster for a valid requestId', async () => {
    const candidate = { name: 'Ann', candidateKey: 'candidate:ann' };
    store.listForRequest.mockResolvedValueOnce({ active: [candidate], excluded: [], allNames: ['Ann'] });
    mockListOpenAddressRepairRequests.mockResolvedValueOnce([{
      alertId: 491,
      candidateKey: candidate.candidateKey,
      status: 'acknowledged',
      adminUrl: '/admin#system-alerts',
    }]);
    const r = res();
    await handler({ method: 'GET', query: { requestId: REQ } }, r);
    expect(r.statusCode).toBe(200);
    expect(store.listForRequest).toHaveBeenCalledWith(REQ);
    expect(mockReconcileRosterEngagement).toHaveBeenCalledWith({
      requestId: REQ,
      roster: { active: [candidate], excluded: [], allNames: ['Ann'] },
    });
    expect(mockListOpenAddressRepairRequests).toHaveBeenCalledWith({
      requestId: REQ,
      candidateKeys: [candidate.candidateKey],
    });
    expect(r.body.active).toEqual([candidate]);
    expect(r.body.repairRequests).toEqual([expect.objectContaining({
      alertId: 491,
      candidateKey: candidate.candidateKey,
      status: 'acknowledged',
    })]);
  });

  it('preserves the roster but marks repair creation unavailable when the alert lookup fails', async () => {
    const candidate = { name: 'Ann', candidateKey: 'candidate:ann' };
    store.listForRequest.mockResolvedValueOnce({ active: [candidate], excluded: [], allNames: ['Ann'] });
    mockListOpenAddressRepairRequests.mockRejectedValueOnce(new Error('alert store unavailable'));
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    const r = res();
    await handler({ method: 'GET', query: { requestId: REQ } }, r);

    expect(r.statusCode).toBe(200);
    expect(r.body.active).toEqual([candidate]);
    expect(r.body.repairRequests).toEqual([]);
    expect(r.body.repairRequestsUnavailable).toBe(true);
    expect(consoleSpy).toHaveBeenCalledWith(
      'reviewer-roster repair request lookup failed:',
      'alert store unavailable',
    );
    consoleSpy.mockRestore();
  });
});

describe('POST recordSurfaced', () => {
  it('400 on a missing candidates array', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ } }, r);
    expect(r.statusCode).toBe(400);
  });

  it('400 when too many candidates', async () => {
    const many = Array.from({ length: 101 }, (_, i) => ({ name: `R${i}` }));
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: many } }, r);
    expect(r.statusCode).toBe(400);
    expect(store.recordSurfaced).not.toHaveBeenCalled();
  });

  it('rejects browser attempts to mint server-managed applicant suggestion rows', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Applicant Reviewer',
      suggestionId: '33333333-3333-3333-3333-333333333333',
      candidateKey: 'suggestion:33333333-3333-3333-3333-333333333333',
      isApplicantRecommended: true,
      identityStatus: 'probable',
      email: 'forged@example.edu',
      emailPersistAllowed: true,
    }] } }, r);

    expect(r.statusCode).toBe(400);
    expect(r.body).toMatchObject({ code: 'server_managed_applicant_candidate' });
    expect(store.recordSurfaced).not.toHaveBeenCalled();
  });

  it.each([
    { isApplicantRecommended: true, provenance: {} },
    { isApplicantRecommended: 'yes', provenance: { kind: 'literature_retrieved' } },
    { applicantRecommended: true, provenance: {} },
    { applicantRecommended: 'yes', provenance: { kind: 'literature_retrieved' } },
  ])('rejects applicant flags even when untrusted provenance would short-circuit inference: %p', async (applicantFields) => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Legacy Applicant Reviewer',
      email: 'legacy-applicant@example.edu',
      ...applicantFields,
    }] } }, r);

    expect(r.statusCode).toBe(400);
    expect(r.body).toMatchObject({ code: 'server_managed_applicant_candidate' });
    expect(store.recordSurfaced).not.toHaveBeenCalled();
  });

  it('re-derives an untrusted browser candidate key before writing the roster', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Mallory Example',
      candidateKey: 'candidate:existing-victim',
      email: 'mallory@example.edu',
      affiliation: 'Example University',
    }] } }, r);

    expect(r.statusCode).toBe(200);
    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].candidateKey).toEqual(expect.any(String));
    expect(passed[0].candidateKey).not.toBe('candidate:existing-victim');
    expect(store.findCandidatesByKeys).toHaveBeenCalledWith(
      REQ,
      [passed[0].candidateKey],
    );
  });

  it('returns one ordered outcome per original input and only final server candidate keys', async () => {
    store.recordSurfaced.mockImplementationOnce(async (_requestId, passed, options) => {
      expect(options.includeOutcomes).toBe(true);
      return {
        recorded: 1,
        outcomes: [
          { inputIndex: 0, candidateKey: passed[0].candidateKey, status: 'recorded' },
          { inputIndex: 1, candidateKey: passed[1].candidateKey, status: 'failed' },
        ],
      };
    });
    const duplicate = {
      name: 'Same Reviewer',
      email: 'same@example.edu',
      candidateKey: 'candidate:existing-victim',
    };
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [
      { name: '' }, duplicate, duplicate,
    ] } }, r);

    expect(r.statusCode).toBe(200);
    expect(r.body).toMatchObject({ success: false, recorded: 1 });
    expect(r.body.outcomes).toHaveLength(3);
    expect(r.body.outcomes.map(({ inputIndex, status }) => [inputIndex, status])).toEqual([
      [0, 'invalid'], [1, 'recorded'], [2, 'failed'],
    ]);
    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed).toHaveLength(2);
    expect(r.body.outcomes.slice(1).map(({ candidateKey }) => candidateKey)).toEqual([
      passed[0].candidateKey,
      passed[1].candidateKey,
    ]);
    expect(r.body.outcomes[1].candidateKey).not.toBe('candidate:existing-victim');
  });

  it('preserves a receipt-bound immutable roster candidate key', async () => {
    verifyAutomatedIdentityAttestation.mockResolvedValueOnce({
      valid: true,
      rosterCandidateKey: 'candidate:receipt-bound',
      eligibilityEvidenceBound: false,
    });
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Receipt Bound',
      candidateKey: 'candidate:receipt-bound',
      automatedIdentityAttestation: 'signed',
    }] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].candidateKey).toBe('candidate:receipt-bound');
  });

  it('stores institution evidence only when its token binds the final server candidate key', async () => {
    const candidate = {
      name: 'Bound Evidence',
      affiliation: 'Example University',
      affiliationAssertions: [{
        rawText: 'Example University',
        sourceType: 'publication',
        sourceReference: 'pmid:123',
        currentness: 'unknown',
        authorSpecific: true,
        publicationYear: 2026,
      }],
      institutionEvidenceAttestation: 'signed-institution-evidence',
    };
    const candidateKey = reviewerCandidateKey(candidate);
    verifyInstitutionEvidenceAttestation.mockResolvedValueOnce({
      valid: true,
      candidateKey,
      expiresAt: '2099-12-31T00:00:00.000Z',
    });

    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [candidate] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].candidateKey).toBe(candidateKey);
    expect(passed[0].affiliationAssertions).toHaveLength(1);
    expect(passed[0].institutionEvidenceAttestation).toBeUndefined();
    expect(hasServerInstitutionEvidenceReceipt({ requestId: REQ, candidate: passed[0] })).toBe(true);
  });

  it('rejects institution evidence when the browser key is replaced at the roster boundary', async () => {
    verifyInstitutionEvidenceAttestation.mockResolvedValueOnce({
      valid: true,
      candidateKey: 'candidate:existing-victim',
      expiresAt: '2099-12-31T00:00:00.000Z',
    });
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Mallory Evidence',
      candidateKey: 'candidate:existing-victim',
      affiliationAssertions: [{
        rawText: 'Victim University',
        sourceType: 'publication',
        sourceReference: 'pmid:999',
        currentness: 'current',
        authorSpecific: true,
        publicationYear: 2026,
      }],
      institutionEvidenceAttestation: 'signed-for-victim',
    }] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].candidateKey).not.toBe('candidate:existing-victim');
    expect(passed[0].independentIdentity).toBeUndefined();
    expect(passed[0].affiliationAssertions).toBeUndefined();
    expect(passed[0].serverInstitutionEvidenceReceipt).toBeUndefined();
  });

  it('restores valid stored institution evidence when a browser refresh omits it', async () => {
    const incoming = { name: 'Stored Evidence', affiliation: 'Example University' };
    const candidateKey = reviewerCandidateKey(incoming);
    const stored = {
      ...incoming,
      candidateKey,
      affiliationAssertions: [{
        rawText: 'Second University',
        sourceType: 'orcid_employment',
        sourceReference: 'orcid:employment:1',
        currentness: 'current',
        authorSpecific: true,
        startYear: 2024,
      }],
    };
    stored.serverInstitutionEvidenceReceipt = createServerInstitutionEvidenceReceipt({
      requestId: REQ,
      candidate: stored,
      expiresAt: '2099-12-31T00:00:00.000Z',
    });
    store.findCandidatesByKeys.mockResolvedValueOnce([stored]);

    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [incoming] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].affiliationAssertions).toEqual(stored.affiliationAssertions);
    expect(hasServerInstitutionEvidenceReceipt({ requestId: REQ, candidate: passed[0] })).toBe(true);
  });

  it('stores identity-decision authority only from a valid server attestation', async () => {
    verifyAutomatedIdentityAttestation.mockResolvedValueOnce({
      valid: true,
      rosterCandidateKey: 'candidate:receipt-bound',
      identityDecisionBound: true,
      eligibilityEvidenceBound: false,
    });
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Receipt Bound',
      candidateKey: 'candidate:receipt-bound',
      orcid: '0000-0002-1825-0097',
      automatedIdentityAttestation: 'signed',
      serverIdentityDecisionReceipt: { version: 1, source: 'forged', identityDigest: 'forged' },
      contactEnrichment: {
        orcidId: '0000-0002-1825-0097',
        identity: {
          status: 'probable',
          anchors: [{ type: 'orcid_public', canonicalKey: 'orcid:0000-0002-1825-0097' }],
        },
      },
    }] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].serverIdentityDecisionReceipt).toMatchObject({
      version: 1,
      source: 'automated_resolver',
      identityDigest: expect.any(String),
    });
  });

  it('strips a browser-forged identity-decision receipt when no valid token or stored receipt backs it', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Forged Receipt',
      serverIdentityDecisionReceipt: {
        version: 1,
        source: 'automated_resolver',
        identityDigest: 'forged',
      },
    }] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].serverIdentityDecisionReceipt).toBeUndefined();
  });

  it('preserves a stored server identity-review marker when the browser re-post omits it', async () => {
    const incoming = {
      name: 'Review Required',
      email: 'review@example.edu',
      affiliation: 'Example University',
    };
    const candidateKey = reviewerCandidateKey(incoming);
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      ...incoming,
      candidateKey,
      serverIdentityReviewReason: 'manual_contact_changed',
    }]);
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [incoming] } }, r);

    expect(r.statusCode).toBe(200);
    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0]).toMatchObject({
      candidateKey,
      serverIdentityReviewReason: 'manual_contact_changed',
    });
  });

  it('strips a browser-forged server identity-review marker when no stored marker backs it', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Forged Review Marker',
      serverIdentityReviewReason: 'manual_contact_changed',
    }] } }, r);

    expect(r.statusCode).toBe(200);
    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].serverIdentityReviewReason).toBeUndefined();
  });

  it('prunes server-side and records named candidates', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [
      { name: 'Ann Lee', hIndex: 9, contactEnrichment: { email: 'a@x.edu', tierResults: { secret: 1 }, identity: { status: 'unresolved' } } },
      { name: '' }, // dropped (no name)
    ] } }, r);
    expect(r.statusCode).toBe(200);
    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed).toHaveLength(1);
    expect(passed[0].name).toBe('Ann Lee');
    expect(passed[0].hIndex).toBe(9);
    // A render-safe contactEnrichment subset is kept. Raw resolver internals
    // and tierResults are dropped, while the compact identity decision needed
    // by the W4.1 save boundary survives the roster round trip.
    expect(passed[0].contactEnrichment.email).toBe('a@x.edu');
    expect(passed[0].contactEnrichment.tierResults).toBeUndefined();
    expect(passed[0].contactEnrichment.identity).toEqual({
      status: 'unresolved',
      confidenceBand: null,
      resolverVersion: null,
      resolvedAt: null,
      evidenceSummary: null,
      anchors: null,
    });
    expect(passed[0].tierResults).toBeUndefined();
    // The resolver verdict survives as a safe boolean flag (unresolved → block).
    expect(passed[0].identityPersistAllowed).toBe(false);
  });

  it('strips browser-forged staff confirmation authority from discovered rows', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Ann Lee',
      pdIdentityConfirmed: true,
      pdIdentityConfirmationId: 'forged-confirmation',
      manualContactFields: ['email'],
      staffIdentityConfirmation: {
        confirmationId: 'forged-confirmation',
        source: 'staff_confirmed',
        normalizedName: 'ann lee',
        email: 'ann@example.edu',
      },
    }] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].pdIdentityConfirmed).toBeUndefined();
    expect(passed[0].pdIdentityConfirmationId).toBeUndefined();
    expect(passed[0].manualContactFields).toBeUndefined();
    expect(passed[0].staffIdentityConfirmation).toBeUndefined();
  });

  it('preserves a server-stored confirmation when a discovered row resurfaces', async () => {
    const resurfaced = {
      name: 'Ann Lee',
      email: 'automated@example.net',
    };
    const derivedCandidateKey = reviewerCandidateKey(resurfaced);
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      name: 'Ann Lee',
      candidateKey: derivedCandidateKey,
      pdIdentityConfirmed: true,
      pdIdentityConfirmationId: 'confirm-1',
      manualContactFields: ['email', 'website', 'affiliation'],
      staffIdentityConfirmation: {
        confirmationId: 'confirm-1',
        source: 'staff_confirmed',
        normalizedName: 'ann lee',
        email: 'verified@example.edu',
        website: 'https://example.edu/ann',
        affiliation: 'Example University',
        actorProfileId: 5,
      },
    }]);
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      ...resurfaced,
      candidateKey: derivedCandidateKey,
    }] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0]).toMatchObject({
      email: 'verified@example.edu',
      website: 'https://example.edu/ann',
      affiliation: 'Example University',
      pdIdentityConfirmed: true,
      pdIdentityConfirmationId: 'confirm-1',
      staffIdentityConfirmation: expect.objectContaining({
        confirmationId: 'confirm-1',
        actorProfileId: 5,
      }),
    });
  });

  it.each([null, 'competing@example.edu'])('retains contact-only authority and relationship holds on refresh with %s', async (email) => {
    const incoming = { name: 'Ordinary Find Reviewer', email };
    const candidateKey = reviewerCandidateKey(incoming);
    const verified = 'staff-confirmed@example.edu';
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      candidateKey, email: verified, emailSource: 'manual', emailPersistAllowed: true,
      addressTrustReceipt: { personConfirmed: true, email: verified },
      manualContactFields: ['email'], hasCoauthorCOI: true, coauthorCOIStrength: 'likely',
      coauthorships: [{ title: 'Existing work' }], hasInstitutionCOI: true,
      rosterUpdatedAt: 'reviewed-revision',
    }]);
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [incoming] } }, res());
    const [, [row], options] = store.recordSurfaced.mock.calls[0];
    expect(row).toMatchObject({
      email: verified, hasCoauthorCOI: true, hasInstitutionCOI: true,
      coauthorships: [{ title: 'Existing work' }], addressVerificationRequired: Boolean(email),
      contactEnrichment: { email: verified, addressVerificationRequired: Boolean(email) },
    });
    expect(row.pdIdentityConfirmed).toBeFalsy();
    expect(options.revisions.get(candidateKey)).toBe('reviewed-revision');
  });

  it('preserves a J27 Research row’s identity and repair holds before the first contact receipt', async () => {
    const candidate = { name: 'Held Pilot Reviewer' };
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      candidateKey: reviewerCandidateKey(candidate), needsIdentification: true,
      serverRepairReason: 'address_conflict', rosterUpdatedAt: 'held-revision',
    }]);
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [candidate] } }, res());
    const [, [row]] = store.recordSurfaced.mock.calls[0];
    expect(row).toMatchObject({ needsIdentification: true, serverRepairReason: 'address_conflict' });
    expect(row.contactOnlyVerification).toBeUndefined();
  });

  it('binds contact-only evidence to the stored row, and holds a different incoming lead', async () => {
    const candidate = { name: 'Ordinary Reviewer', findProfileReview: { reason: 'search_ownership', disposition: 'staff_review' },
      contactEnrichment: { contactLeads: [{type: 'email', value: 'new@example.org', rejectedReason: 'ownership_unconfirmed'}] },
      contactOnlyVerification: { email: 'new@example.org', evidenceUrl: 'https://unverified.example.org' },
    };
    const evidence = { email: 'saved@example.org', actorProfileId: '5', evidenceUrl: 'https://example.org/staff' };
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      candidateKey: reviewerCandidateKey(candidate), email: evidence.email, contactOnlyVerification: evidence,
      needsIdentification: true, addressConflictPending: true, hasCoauthorCOI: true, rosterUpdatedAt: 'rev',
    }]);
    await handler({ method: 'POST', body: {requestId: REQ, candidates: [candidate]} }, res());
    const [, [saved]] = store.recordSurfaced.mock.calls[0];
    expect(saved).toMatchObject({email: evidence.email, contactOnlyVerification: evidence,
      needsIdentification: true, addressConflictPending: true, hasCoauthorCOI: true, addressVerificationRequired: true});
    expect(saved.addressTrustReceipt).toBeUndefined();
    await handler({ method: 'POST', body: {requestId: REQ, candidates: [candidate]} }, res());
    expect(store.recordSurfaced.mock.calls[1][1][0].contactOnlyVerification).toBeUndefined();
  });
  it('preserves stored address blocks without carrying email persistence authority to a resurfaced card', async () => {
    const resurfaced = {
      name: 'Blocked Reviewer',
      email: 'found@example.edu',
      emailPersistAllowed: false,
      contactEnrichment: {
        email: 'found@example.edu',
        emailPersistAllowed: false,
      },
    };
    const derivedCandidateKey = reviewerCandidateKey(resurfaced);
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      ...resurfaced,
      candidateKey: derivedCandidateKey,
      emailPersistAllowed: true,
      addressConflictPending: true,
      conflictRecordUnavailable: true,
      addressVerificationRequired: true,
      contactEnrichment: {
        ...resurfaced.contactEnrichment,
        emailPersistAllowed: true,
        addressConflictPending: true,
        conflictRecordUnavailable: true,
        addressVerificationRequired: true,
      },
    }]);
    const r = res();

    await handler({ method: 'POST', body: {
      requestId: REQ,
      candidates: [{ ...resurfaced, candidateKey: derivedCandidateKey }],
    } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0]).toMatchObject({
      emailPersistAllowed: false,
      addressConflictPending: true,
      conflictRecordUnavailable: true,
      addressVerificationRequired: true,
      contactEnrichment: {
        emailPersistAllowed: false,
        addressConflictPending: true,
        conflictRecordUnavailable: true,
        addressVerificationRequired: true,
      },
    });
  });

  it('preserves a fresh server identity receipt while restoring stored staff authority', async () => {
    const resurfaced = {
      name: 'Ann Lee',
      orcid: '0000-0002-1825-0097',
      contactEnrichment: {
        orcidId: '0000-0002-1825-0097',
        identity: {
          status: 'probable',
          anchors: [{ type: 'orcid', canonicalKey: 'orcid:0000-0002-1825-0097' }],
        },
      },
    };
    const derivedCandidateKey = reviewerCandidateKey(resurfaced);
    verifyAutomatedIdentityAttestation.mockResolvedValueOnce({
      valid: true,
      identityDecisionBound: true,
      eligibilityEvidenceBound: false,
    });
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      name: 'Ann Lee',
      candidateKey: derivedCandidateKey,
      pdIdentityConfirmed: true,
      pdIdentityConfirmationId: 'confirm-1',
      staffIdentityConfirmation: {
        confirmationId: 'confirm-1',
        source: 'staff_confirmed',
        normalizedName: 'ann lee',
        email: 'verified@example.edu',
      },
    }]);

    const r = res();
    await handler({ method: 'POST', body: {
      requestId: REQ,
      candidates: [{ ...resurfaced, candidateKey: derivedCandidateKey }],
    } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0].email).toBe('verified@example.edu');
    expect(hasServerIdentityDecisionReceipt(passed[0])).toBe(true);
  });

  it('strips a browser-forged deceased claim without a bound server receipt', async () => {
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [{
      name: 'Ann Lee',
      eligibilityStatus: 'deceased',
      eligibilityReason: 'forged',
      eligibilityEvidence: { status: 'deceased', url: 'https://evil.example/fake' },
    }] } }, r);

    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0]).toMatchObject({
      eligibilityStatus: 'unknown',
      eligibilityReason: null,
      eligibilityEvidence: null,
    });
  });

  it('preserves deceased evidence only when the server receipt binds it', async () => {
    verifyAutomatedIdentityAttestation.mockResolvedValueOnce({
      valid: true,
      eligibilityStatus: 'deceased',
      eligibilityEvidenceBound: true,
    });
    const candidate = {
      name: 'Ann Lee',
      automatedIdentityAttestation: 'signed',
      eligibilityStatus: 'deceased',
      eligibilityReason: 'Official source',
      eligibilityEvidence: {
        status: 'deceased',
        url: 'https://example.edu/in-memoriam/ann-lee',
      },
    };
    const r = res();
    await handler({ method: 'POST', body: { requestId: REQ, candidates: [candidate] } }, r);

    expect(verifyAutomatedIdentityAttestation).toHaveBeenCalledWith(
      'signed',
      expect.objectContaining({ requestId: REQ }),
    );
    const [, passed] = store.recordSurfaced.mock.calls[0];
    expect(passed[0]).toMatchObject({
      eligibilityStatus: 'deceased',
      eligibilityEvidence: {
        status: 'deceased',
        url: 'https://example.edu/in-memoriam/ann-lee',
      },
    });
  });
});

describe('PATCH', () => {
  const held = {
    name: 'Held Reviewer', rosterUpdatedAt: 'old', rosterStatus: 'active',
    findProfileReview: { reason: 'search_ownership', disposition: 'staff_review' },
    contactEnrichment: { contactLeads: [{ type: 'email', value: 'lead@example.org', rejectedReason: 'ownership_unconfirmed' }] },
  };
  const saveLead = { requestId: REQ, action: 'save_find_contact_only', candidateKey: 'candidate:held',
    updates: { revision: 'old', email: 'lead@example.org', evidenceUrl: 'https://example.org/staff' } };

  it('refuses contact-only saves outside J27 Research before any row write', async () => {
    require('../../lib/services/contact-enrichment/staff-contact-scope').staffContactRequestEnabled.mockResolvedValueOnce(false);
    const r = res();
    await handler({ method: 'PATCH', body: saveLead }, r);
    expect(r.statusCode).toBe(404);
    expect(store.saveFindContactOnly).not.toHaveBeenCalled();
  });
  it.each([403, 404, 502])('returns the public ownership-check failure %i before reading or writing the held contact', async status => {
    authorizeReviewerRequestMutation.mockRejectedValueOnce(new ServiceHttpError('Internal detail', {httpStatus: status}));
    const r = res();
    await handler({ method: 'PATCH', body: saveLead }, r);
    expect(r.statusCode).toBe(status);
    expect(r.body.error).not.toContain('Internal detail');
    expect(store.findCandidatesByKeys).not.toHaveBeenCalled();
    expect(store.saveFindContactOnly).not.toHaveBeenCalled();
  });
  it('records ownership evidence even when separate identity, relationship and CRM holds are present', async () => {
    store.findCandidatesByKeys.mockResolvedValueOnce([{ ...held, needsIdentification: true,
      addressConflictPending: true, hasInstitutionCOI: true, hasCoauthorCOI: true }]);
    const r = res();
    await handler({ method: 'PATCH', body: saveLead }, r);
    expect(r.statusCode).toBe(200);
    expect(store.saveFindContactOnly).toHaveBeenCalledWith(REQ, saveLead.candidateKey, 'old', expect.objectContaining({
      email: 'lead@example.org', evidenceType: 'institution_page', evidenceUrl: 'https://example.org/staff',
      actorProfileId: '5', requestId: REQ, candidateKey: saveLead.candidateKey,
    }));
    expect(r.body.contactOnlyVerification).not.toHaveProperty('personConfirmed');
    expect(store.confirmIdentity).not.toHaveBeenCalled();
  });

  it.each([
    { rosterUpdatedAt: 'new' }, { email: 'existing@example.org' }, { isApplicantRecommended: true },
    { rosterStatus: 'excluded' }, { eligibilityStatus: 'deceased' }, { addressChoice: {decision: 'keep_stored'} },
    { findProfileReview: { reason: 'search_ownership', disposition: 'contested_hold' } },
  ])('rejects stale or protected contact lead %j', async flags => {
    store.findCandidatesByKeys.mockResolvedValueOnce([{ ...held, ...flags }]);
    const r = res();
    await handler({ method: 'PATCH', body: saveLead }, r);
    expect(r.statusCode).toBe(409);
    expect(store.saveFindContactOnly).not.toHaveBeenCalled();
  });
  it('requires the institutional evidence URL and a matching revision at write time', async () => {
    store.findCandidatesByKeys.mockResolvedValue([held]);
    const invalid = res();
    await handler({ method: 'PATCH', body: { ...saveLead, updates: { ...saveLead.updates, evidenceUrl: '' } } }, invalid);
    expect(invalid.statusCode).toBe(400);
    expect(store.saveFindContactOnly).not.toHaveBeenCalled();
    store.saveFindContactOnly.mockResolvedValueOnce(null);
    const stale = res();
    await handler({ method: 'PATCH', body: saveLead }, stale);
    expect(stale.statusCode).toBe(409);
    store.findCandidatesByKeys.mockResolvedValue([]);
  });
  it('exclude → setExcluded with the pruned candidate', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: { requestId: REQ, action: 'exclude', candidate: { name: 'Bob Roe' } } }, r);
    expect(r.statusCode).toBe(200);
    expect(store.setExcluded).toHaveBeenCalledWith(REQ, expect.objectContaining({ name: 'Bob Roe' }));
  });

  // S387 regression: before the anchor lookup, an applicant row whose key was still a
  // migration-025 placeholder could not be resolved at all, so exclude/saved/
  // confirm_identity 409'd and staff could not even set the card aside.
  it('exclude works for an anchor-stamped row still keyed with a pre-anchor placeholder', async () => {
    const suggestionId = '44444444-4444-4444-4444-444444444444';
    store.findCandidateBySuggestionAnchor.mockResolvedValueOnce({
      name: 'Legacy Applicant',
      suggestionId,
      candidateKey: 'legacy-row:369',
      isApplicantRecommended: true,
    });
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'exclude',
      candidate: { name: 'Legacy Applicant', suggestionId, candidateKey: 'legacy-row:369' },
    } }, r);

    expect(r.statusCode).toBe(200);
    expect(store.setExcluded).toHaveBeenCalledWith(REQ, expect.objectContaining({
      name: 'Legacy Applicant',
      candidateKey: 'legacy-row:369',
    }));
  });

  // The anchor lookup widened WHICH row is found, not WHOSE claim is trusted: the client
  // must still be acting on the row the server actually stored.
  it('still refuses when the client key disagrees with the stored row', async () => {
    const suggestionId = '55555555-5555-5555-5555-555555555555';
    store.findCandidateBySuggestionAnchor.mockResolvedValueOnce({
      name: 'Legacy Applicant',
      suggestionId,
      candidateKey: 'legacy-row:369',
      isApplicantRecommended: true,
    });
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'exclude',
      candidate: { name: 'Legacy Applicant', suggestionId, candidateKey: `suggestion:${suggestionId}` },
    } }, r);

    expect(r.statusCode).toBe(409);
    expect(store.setExcluded).not.toHaveBeenCalled();
  });

  it('exclude of an applicant row uses the existing server blob, not the browser blob', async () => {
    const suggestionId = '33333333-3333-3333-3333-333333333333';
    store.findCandidateBySuggestionAnchor.mockResolvedValueOnce({
      name: 'Applicant Reviewer',
      suggestionId,
      candidateKey: `suggestion:${suggestionId}`,
      identityStatus: 'unresolved',
      needsIdentification: true,
      isApplicantRecommended: true,
      pdIdentityConfirmed: true,
      pdIdentityConfirmationId: 'confirm-1',
      manualContactFields: ['email'],
      staffIdentityConfirmation: {
        confirmationId: 'confirm-1',
        source: 'staff_confirmed',
        normalizedName: 'applicant reviewer',
        email: 'verified@example.edu',
      },
    });
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'exclude',
      candidate: {
        name: 'Applicant Reviewer',
        suggestionId,
        candidateKey: `suggestion:${suggestionId}`,
        identityStatus: 'probable',
        email: 'forged@example.edu',
      },
    } }, r);

    expect(r.statusCode).toBe(200);
    expect(store.setExcluded).toHaveBeenCalledWith(
      REQ,
      expect.objectContaining({
        identityStatus: 'unresolved',
        needsIdentification: true,
        email: null,
        pdIdentityConfirmed: true,
        pdIdentityConfirmationId: 'confirm-1',
        manualContactFields: ['email'],
        staffIdentityConfirmation: expect.objectContaining({ confirmationId: 'confirm-1' }),
      }),
    );
  });

  it('strips browser-forged confirmation authority from a non-applicant exclude', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'exclude',
      candidate: {
        name: 'Bob Roe',
        candidateKey: 'candidate:bob',
        pdIdentityConfirmed: true,
        pdIdentityConfirmationId: 'forged',
        manualContactFields: ['email'],
        staffIdentityConfirmation: { confirmationId: 'forged', source: 'staff_confirmed' },
      },
    } }, r);
    const persisted = store.setExcluded.mock.calls[0][1];
    expect(persisted).not.toHaveProperty('pdIdentityConfirmed');
    expect(persisted).not.toHaveProperty('pdIdentityConfirmationId');
    expect(persisted).not.toHaveProperty('manualContactFields');
    expect(persisted).not.toHaveProperty('staffIdentityConfirmation');
  });

  it('strips browser-carried institution evidence from a non-applicant exclude', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'exclude',
      candidate: {
        name: 'Browser Evidence',
        candidateKey: 'candidate:browser-evidence',
        independentIdentity: { version: 'independent-identity/v1', result: 'sufficient' },
        affiliationAssertions: [{
          rawText: 'Applicant University',
          sourceType: 'publication',
          currentness: 'current',
          authorSpecific: true,
        }],
        affiliationAssertionsComplete: true,
        institutionEvidenceAttestation: 'forged-token',
        serverInstitutionEvidenceReceipt: { source: 'forged' },
      },
    } }, r);

    const persisted = store.setExcluded.mock.calls[0][1];
    expect(persisted).not.toHaveProperty('independentIdentity');
    expect(persisted).not.toHaveProperty('affiliationAssertions');
    expect(persisted).not.toHaveProperty('affiliationAssertionsComplete');
    expect(persisted).not.toHaveProperty('institutionEvidenceAttestation');
    expect(persisted).not.toHaveProperty('serverInstitutionEvidenceReceipt');
  });

  it('preserves the canonical server confirmation on a non-applicant exclude', async () => {
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      name: 'Bob Roe',
      candidateKey: 'candidate:bob',
      pdIdentityConfirmed: true,
      pdIdentityConfirmationId: 'confirm-1',
      manualContactFields: ['email'],
      staffIdentityConfirmation: {
        confirmationId: 'confirm-1',
        source: 'staff_confirmed',
        normalizedName: 'bob roe',
        email: 'verified@example.edu',
        website: '',
        affiliation: 'Example University',
        actorSystemUserId: 'system-5',
      },
    }]);
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'exclude',
      candidate: { name: 'Bob Roe', candidateKey: 'candidate:bob', email: 'forged@example.net' },
    } }, r);

    expect(store.setExcluded).toHaveBeenCalledWith(REQ, expect.objectContaining({
      email: 'verified@example.edu',
      pdIdentityConfirmationId: 'confirm-1',
      staffIdentityConfirmation: expect.objectContaining({ actorSystemUserId: 'system-5' }),
    }));
  });

  it('exclude → 400 without a candidate', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: { requestId: REQ, action: 'exclude' } }, r);
    expect(r.statusCode).toBe(400);
  });

  it('promote keeps the stored applicant evidence out of the PATCH response', async () => {
    const row = { candidateKey: `suggestion:${REQ}`, suggestionId: REQ, rosterStatus: 'excluded',
      scientificCitations: { identity: 'private' }, staffIdentityConfirmation: { email: 'private@example.invalid' } };
    store.findCandidatesByKeys.mockResolvedValueOnce([row]);
    store.promote.mockResolvedValueOnce(row);
    const r = res();
    await handler({ method: 'PATCH', body: { requestId: REQ, action: 'promote', candidateKey: row.candidateKey } }, r);
    expect(r.body).toEqual({ success: true });
  });

  it('promote → returns the restored blob', async () => {
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      name: 'Bob Roe',
      candidateKey: 'candidate:bob',
      rosterStatus: 'excluded',
    }]);
    const r = res();
    await handler({ method: 'PATCH', body: { requestId: REQ, action: 'promote', candidateKey: 'candidate:bob' } }, r);
    expect(r.statusCode).toBe(200);
    expect(store.promote).toHaveBeenCalledWith(REQ, 'candidate:bob');
    expect(r.body.candidate).toEqual({ name: 'Bob Roe' });
  });

  it('promote → 409 when the candidate is no longer excluded', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: { requestId: REQ, action: 'promote', candidateKey: 'candidate:stale' } }, r);
    expect(r.statusCode).toBe(409);
    expect(r.body).toMatchObject({
      success: false,
      code: 'candidate_not_excluded',
    });
    expect(store.promote).not.toHaveBeenCalled();
  });

  it('promote → 409 when Dataverse says the anchored reviewer is handled', async () => {
    store.findCandidatesByKeys.mockResolvedValueOnce([{
      name: 'Handled Reviewer',
      candidateKey: `suggestion:${REQ}`,
      suggestionId: REQ,
      rosterStatus: 'excluded',
    }]);
    mockValidateRosterPromotionEngagement.mockResolvedValueOnce({
      allowed: false,
      code: 'reviewer_already_handled',
      stage: 'declined',
      error: 'This reviewer has already entered the engagement lifecycle.',
    });
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'promote',
      candidateKey: `suggestion:${REQ}`,
    } }, r);
    expect(r.statusCode).toBe(409);
    expect(r.body).toMatchObject({ code: 'reviewer_already_handled', stage: 'declined' });
    expect(store.promote).not.toHaveBeenCalled();
  });

  it('saved → 409 because promotion services own the roster transition', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'saved',
      candidates: [{ name: 'Ann Lee', candidateKey: 'candidate:ann' }],
    } }, r);
    expect(r.statusCode).toBe(409);
    expect(r.body).toMatchObject({ code: 'server_owned_transition' });
    expect(store.markSaved).not.toHaveBeenCalled();
  });

  it('does not inspect or persist browser-forged authority on a saved request', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'saved',
      candidates: [{
        name: 'Ann Lee',
        candidateKey: 'candidate:ann',
        pdIdentityConfirmed: true,
        pdIdentityConfirmationId: 'forged',
        manualContactFields: ['email'],
        staffIdentityConfirmation: { confirmationId: 'forged', source: 'staff_confirmed' },
      }],
    } }, r);
    expect(r.statusCode).toBe(409);
    expect(store.findCandidatesByKeys).not.toHaveBeenCalled();
    expect(store.markSaved).not.toHaveBeenCalled();
  });

  it('rejects a stale applicant mark-saved payload instead of creating an authoritative row', async () => {
    const suggestionId = '33333333-3333-3333-3333-333333333333';
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'saved',
      candidates: [{
        name: 'Applicant Reviewer',
        suggestionId,
        candidateKey: `suggestion:${suggestionId}`,
        isApplicantRecommended: true,
      }],
    } }, r);

    expect(r.statusCode).toBe(409);
    expect(store.markSaved).not.toHaveBeenCalled();
  });

  it('rejects even an applicant saved payload with a complete server confirmation', async () => {
    const suggestionId = '33333333-3333-3333-3333-333333333333';
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'saved',
      candidates: [{
        name: 'Applicant Reviewer',
        suggestionId,
        candidateKey: `suggestion:${suggestionId}`,
        isApplicantRecommended: true,
        pdIdentityConfirmationId: 'forged',
      }],
    } }, r);

    expect(r.statusCode).toBe(409);
    expect(store.findCandidateBySuggestionAnchor).not.toHaveBeenCalled();
    expect(store.markSaved).not.toHaveBeenCalled();
  });

  it.each([null, REQ])('pilot confirmation rejects missing or unauthorized staff actors (%s)', async systemId => {
    require('../../lib/services/workbench/peer-review-pilot').hasPilotEnrollment.mockReturnValueOnce(true);
    requireAppAccess.mockResolvedValueOnce({ profileId: 5, session: { user: { dynamicsSystemuserId: systemId } } });
    if (systemId) authorizeReviewerRequestMutation.mockRejectedValueOnce(new ServiceHttpError('Internal', { httpStatus: 403 }));
    const r = res();
    await handler({ method: 'PATCH', body: { requestId: REQ, action: 'confirm_identity',
      candidate: { name: 'Ann Lee', email: 'ann@example.invalid' } } }, r);
    expect(r.statusCode).toBe(403);
    if (systemId) expect(r.body.error).toContain('confirm this reviewer');
    expect(authorizeReviewerRequestMutation).toHaveBeenCalledTimes(systemId ? 1 : 0);
    expect(store.confirmIdentity).not.toHaveBeenCalled();
  });

  it('confirm_identity records an actor-bound server confirmation', async () => {
    requireAppAccess.mockResolvedValueOnce({
      profileId: 5,
      session: { user: { dynamicsSystemuserId: 'SYS-5' } },
    });
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'confirm_identity',
      candidate: { name: 'Ann Lee', email: 'ANN@EXAMPLE.EDU', affiliation: 'Example U' },
    } }, r);
    expect(r.statusCode).toBe(200);
    expect(store.confirmIdentity).toHaveBeenCalledWith(
      REQ,
      expect.objectContaining({ name: 'Ann Lee', email: 'ANN@EXAMPLE.EDU' }),
      { actorProfileId: 5, actorSystemUserId: 'SYS-5' },
    );
    expect(r.body.confirmationId).toBe('confirm-1');
  });

  it('confirm_identity strips browser-carried institution evidence before persistence', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'confirm_identity',
      candidate: {
        name: 'Ann Lee',
        email: 'ann@example.edu',
        affiliation: 'Example U',
        independentIdentity: { version: 'independent-identity/v1', result: 'sufficient' },
        affiliationAssertions: [{
          rawText: 'Applicant University',
          sourceType: 'publication',
          currentness: 'current',
          authorSpecific: true,
        }],
        affiliationAssertionsComplete: true,
        institutionEvidenceAttestation: 'forged-token',
        serverInstitutionEvidenceReceipt: { source: 'forged' },
      },
    } }, r);

    const persisted = store.confirmIdentity.mock.calls[0][1];
    expect(persisted).not.toHaveProperty('independentIdentity');
    expect(persisted).not.toHaveProperty('affiliationAssertions');
    expect(persisted).not.toHaveProperty('affiliationAssertionsComplete');
    expect(persisted).not.toHaveProperty('institutionEvidenceAttestation');
    expect(persisted).not.toHaveProperty('serverInstitutionEvidenceReceipt');
  });

  it('confirm_identity rejects a rescued candidate matching the server-resolved PI name variant', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'confirm_identity',
      candidate: { name: 'P. Investigator', email: 'pi@example.edu' },
    } }, r);

    expect(mockResolveProposalPI).toHaveBeenCalledWith(REQ);
    expect(r.statusCode).toBe(422);
    expect(r.body).toMatchObject({
      success: false,
      code: 'proposal_author_candidate',
    });
    expect(store.confirmIdentity).not.toHaveBeenCalled();
  });

  it('confirm_identity keeps applicant identity evidence from the server row', async () => {
    const suggestionId = '33333333-3333-3333-3333-333333333333';
    store.findCandidateBySuggestionAnchor.mockResolvedValueOnce({
      name: 'Applicant Reviewer',
      suggestionId,
      candidateKey: `suggestion:${suggestionId}`,
      identityStatus: 'unresolved',
      verificationStatus: 'unresolved',
      needsIdentification: true,
      isApplicantRecommended: true,
      applicantKnownReviewer: {
        status: 'known',
        potentialReviewerId: '22222222-2222-2222-2222-222222222222',
        email: null,
        emailSource: null,
      },
    });
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'confirm_identity',
      candidate: {
        name: 'Applicant Reviewer',
        email: 'verified@example.edu',
        suggestionId,
        candidateKey: `suggestion:${suggestionId}`,
        identityStatus: 'probable',
        needsIdentification: false,
      },
    } }, r);

    expect(r.statusCode).toBe(200);
    expect(store.confirmIdentity).toHaveBeenCalledWith(
      REQ,
      expect.objectContaining({
        suggestionId,
        identityStatus: 'unresolved',
        verificationStatus: 'unresolved',
        needsIdentification: true,
        email: 'verified@example.edu',
      }),
      expect.anything(),
    );
  });

  it('confirm_identity rejects an applicant row whose exact person hydration is unavailable', async () => {
    const suggestionId = '33333333-3333-3333-3333-333333333333';
    store.findCandidateBySuggestionAnchor.mockResolvedValueOnce({
      name: 'Applicant Reviewer',
      suggestionId,
      candidateKey: `suggestion:${suggestionId}`,
      identityStatus: 'unresolved',
      needsIdentification: true,
      isApplicantRecommended: true,
      applicantKnownReviewer: {
        status: 'unavailable',
        code: 'person_unavailable',
        potentialReviewerId: '22222222-2222-2222-2222-222222222222',
      },
    });
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'confirm_identity',
      candidate: {
        name: 'Applicant Reviewer',
        email: 'verified@example.edu',
        suggestionId,
        candidateKey: `suggestion:${suggestionId}`,
        isApplicantRecommended: true,
      },
    } }, r);

    expect(r.statusCode).toBe(422);
    expect(r.body).toMatchObject({ code: 'applicant_hydration_required' });
    expect(store.confirmIdentity).not.toHaveBeenCalled();
  });

  it('confirm_identity returns 409 when the active roster row is gone', async () => {
    store.confirmIdentity.mockResolvedValueOnce(null);
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'confirm_identity',
      candidate: { name: 'Ann Lee', email: 'ann@example.edu' },
    } }, r);
    expect(r.statusCode).toBe(409);
  });

  it('update_contact_draft persists only roster-safe website and affiliation fields', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'update_contact_draft',
      candidateKey: 'orcid:0000-0002-4517-2318',
      updates: {
        website: ' https://profiles.arizona.edu/person/reiners ',
        affiliation: ' University of Arizona ',
      },
    } }, r);

    expect(r.statusCode).toBe(200);
    expect(store.updateContactDraft).toHaveBeenCalledWith(
      REQ,
      'orcid:0000-0002-4517-2318',
      {
        website: 'https://profiles.arizona.edu/person/reiners',
        affiliation: 'University of Arizona',
      },
    );
    expect(r.body.candidate).toMatchObject({
      website: 'https://profiles.arizona.edu/person/reiners',
      affiliation: 'University of Arizona',
    });
  });

  it('update_contact_draft rejects address and unknown-field edits', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'update_contact_draft',
      candidateKey: 'candidate:ann',
      updates: { email: 'ann@example.edu' },
    } }, r);

    expect(r.statusCode).toBe(400);
    expect(r.body).toMatchObject({ code: 'invalid_contact_draft' });
    expect(store.updateContactDraft).not.toHaveBeenCalled();
  });

  it('update_contact_draft rejects an oversized candidate key before the store', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'update_contact_draft',
      candidateKey: `candidate:${'x'.repeat(1024)}`,
      updates: { affiliation: 'Example University' },
    } }, r);

    expect(r.statusCode).toBe(400);
    expect(store.updateContactDraft).not.toHaveBeenCalled();
  });

  it.each([
    'javascript:alert(1)',
    'data:text/html,unsafe',
    'https://example.edu/reviewer-cv.pdf',
  ])('update_contact_draft rejects unsafe or document website %s', async (website) => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'update_contact_draft',
      candidateKey: 'candidate:ann',
      updates: { website },
    } }, r);

    expect(r.statusCode).toBe(400);
    expect(r.body).toMatchObject({ code: 'invalid_contact_draft' });
    expect(store.updateContactDraft).not.toHaveBeenCalled();
  });

  it('update_contact_draft translates store profile-page rejection without a 500', async () => {
    const error = new Error('Website must be an individual profile page.');
    error.code = 'invalid_contact_draft';
    store.updateContactDraft.mockRejectedValueOnce(error);
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'update_contact_draft',
      candidateKey: 'candidate:ann',
      updates: { website: 'https://example.edu/directory/' },
    } }, r);

    expect(r.statusCode).toBe(400);
    expect(r.body).toMatchObject({ code: 'invalid_contact_draft' });
  });

  it('update_contact_draft returns a reload conflict when the row changed or is gone', async () => {
    store.updateContactDraft.mockResolvedValueOnce(null);
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'update_contact_draft',
      candidateKey: 'candidate:gone',
      updates: { website: 'https://example.edu/profile' },
    } }, r);

    expect(r.statusCode).toBe(409);
    expect(r.body).toMatchObject({ code: 'candidate_stale' });
  });

  it('remove_previous_results deletes only through the scoped store helper and returns the refreshed roster', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'remove_previous_results',
      candidateRefs: [
        { candidateKey: 'candidate:old-a', updatedAt: '2026-07-19T12:00:00.000Z' },
        { candidateKey: 'candidate:old-b', updatedAt: '2026-07-19T13:00:00.000Z' },
      ],
    } }, r);
    expect(r.statusCode).toBe(200);
    expect(store.removePreviousActiveSearchResults).toHaveBeenCalledWith(
      REQ,
      [
        { candidateKey: 'candidate:old-a', updatedAt: '2026-07-19T12:00:00.000Z' },
        { candidateKey: 'candidate:old-b', updatedAt: '2026-07-19T13:00:00.000Z' },
      ],
    );
    expect(store.listForRequest).not.toHaveBeenCalled();
    expect(r.body).toMatchObject({
      success: true,
      removed: 2,
      removedKeys: ['candidate:old-a', 'candidate:old-b'],
      active: [{ name: 'Applicant Person', provenance: { kind: 'applicant_suggested' } }],
      excluded: [{ name: 'Excluded Person' }],
      allNames: ['Applicant Person', 'Excluded Person', 'Saved Person'],
    });
  });

  it('remove_previous_results returns the Dataverse-reconciled roster, not the raw store buckets', async () => {
    mockReconcileRosterEngagement.mockImplementationOnce(async ({ roster }) => ({
      ...roster,
      active: [],
      handled: [{ suggestionId: 'sid-removed', candidateKey: 'suggestion:sid-removed', name: 'Applicant Person', stage: 'staff_removed' }],
    }));
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'remove_previous_results',
      candidateRefs: [{ candidateKey: 'candidate:old-a', updatedAt: '2026-07-19T12:00:00.000Z' }],
    } }, r);
    expect(r.statusCode).toBe(200);
    expect(mockReconcileRosterEngagement).toHaveBeenCalledWith(expect.objectContaining({
      requestId: REQ,
      roster: expect.objectContaining({ removedKeys: ['candidate:old-a', 'candidate:old-b'] }),
    }));
    expect(r.body).toMatchObject({
      success: true,
      removed: 2,
      removedKeys: ['candidate:old-a', 'candidate:old-b'],
      active: [],
      handled: [{ suggestionId: 'sid-removed', stage: 'staff_removed' }],
    });
  });

  it('remove_previous_results still reports a committed deletion when reconciliation fails', async () => {
    mockReconcileRosterEngagement.mockRejectedValueOnce(new Error('dataverse down'));
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'remove_previous_results',
      candidateRefs: [{ candidateKey: 'candidate:old-a', updatedAt: '2026-07-19T12:00:00.000Z' }],
    } }, r);
    warn.mockRestore();
    expect(r.statusCode).toBe(200);
    expect(r.body).toEqual({
      success: true,
      removed: 2,
      removedKeys: ['candidate:old-a', 'candidate:old-b'],
      rosterRefreshFailed: true,
    });
  });

  it('remove_previous_results accepts bounded generated keys longer than 256 characters', async () => {
    const candidateKey = `candidate:${'a'.repeat(680)}`;
    const candidateRefs = [{
      candidateKey,
      updatedAt: '2026-07-19T12:00:00.000Z',
    }];
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'remove_previous_results',
      candidateRefs,
    } }, r);
    expect(r.statusCode).toBe(200);
    expect(store.removePreviousActiveSearchResults).toHaveBeenCalledWith(REQ, candidateRefs);
  });

  it('remove_previous_results rejects a missing candidate-ref scope', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: {
      requestId: REQ,
      action: 'remove_previous_results',
    } }, r);
    expect(r.statusCode).toBe(400);
    expect(store.removePreviousActiveSearchResults).not.toHaveBeenCalled();
  });

  it('remove_previous_results rejects malformed or oversized candidate-ref scopes', async () => {
    for (const candidateRefs of [
      [{ candidateKey: 'candidate:valid', updatedAt: '' }],
      [{ candidateKey: 'candidate:valid', updatedAt: 12345 }],
      [{ candidateKey: '', updatedAt: '2026-07-19T12:00:00.000Z' }],
      Array.from({ length: 301 }, (_, i) => ({
        candidateKey: `candidate:${i}`,
        updatedAt: '2026-07-19T12:00:00.000Z',
      })),
    ]) {
      const r = res();
      await handler({ method: 'PATCH', body: {
        requestId: REQ,
        action: 'remove_previous_results',
        candidateRefs,
      } }, r);
      expect(r.statusCode).toBe(400);
    }
    expect(store.removePreviousActiveSearchResults).not.toHaveBeenCalled();
  });

  it('unknown action → 400', async () => {
    const r = res();
    await handler({ method: 'PATCH', body: { requestId: REQ, action: 'frobnicate' } }, r);
    expect(r.statusCode).toBe(400);
  });
});

describe('method', () => {
  it('405 on an unsupported method', async () => {
    const r = res();
    await handler({ method: 'PUT', body: { requestId: REQ } }, r);
    expect(r.statusCode).toBe(405);
  });
});
