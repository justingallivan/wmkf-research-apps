/**
 * @jest-environment node
 *
 * lib/services/workbench/enrich-recommended-service — logic-level tests with
 * a recording onEvent (Stage 4 series B extraction, 2s template). Pins:
 * happy-path event ordering, empty/no-candidates frames, mid-stream
 * per-candidate failure staying non-terminal, and terminal failures emitting
 * ONE error event and RESOLVING (never throwing). The route characterization
 * (tests/integration/enrich-recommended-route.test.js) pins framing + the
 * full card payload.
 */

const findApplicantRecommendedByRequest = jest.fn();
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability', () => ({
  resolveReviewerBindCapability: jest.fn(async ({ personId }) => ({
    kind: 'ordinary',
    person: await require('../../lib/dataverse/adapters/potential-reviewer').getById(personId),
  })),
}));
const setMatchReason = jest.fn(async () => {});
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  findApplicantRecommendedByRequest: (...a) => findApplicantRecommendedByRequest(...a),
  setMatchReason: (...a) => setMatchReason(...a),
}));

const getPersonById = jest.fn();
const findPersonByEmailCandidates = jest.fn();
const updatePerson = jest.fn();
jest.mock('../../lib/dataverse/adapters/potential-reviewer', () => ({
  getById: (...a) => getPersonById(...a),
  findByEmailCandidates: (...a) => findPersonByEmailCandidates(...a),
  update: (...a) => updatePerson(...a),
}));

const upsertByPotentialReviewer = jest.fn(async () => ({}));
const writeIdentityDecision = jest.fn(async () => {});
const clearIdentityFields = jest.fn(async () => {});
jest.mock('../../lib/dataverse/adapters/researcher', () => ({
  upsertByPotentialReviewer: (...a) => upsertByPotentialReviewer(...a),
  writeIdentityDecision: (...a) => writeIdentityDecision(...a),
  clearIdentityFields: (...a) => clearIdentityFields(...a),
}));

const mockBackPropReviewerOrcidToContact = jest.fn(async () => {});
jest.mock('../../lib/services/backprop-reviewer-orcid', () => ({
  backPropReviewerOrcidToContact: (...args) => mockBackPropReviewerOrcidToContact(...args),
}));

const verifyClaudeSuggestions = jest.fn();
jest.mock('../../lib/services/discovery-service', () => ({
  DiscoveryService: {
    pubMedVerificationContract: jest.fn(({ searchPubmed }) => ({ enabled: !!searchPubmed })),
    isClearlyNonBiomedicalVerifierArea: jest.fn(() => false),
    verifyClaudeSuggestions: (...a) => verifyClaudeSuggestions(...a),
    checkCoauthorshipsForCandidates: jest.fn(async (c) => c),
    YEARS_LOOKBACK: 5,
  },
}));

const institutionDirectMatch = jest.fn((left, right) => {
  const normalize = (value) => String(value || '').trim().toLowerCase();
  const l = normalize(left);
  const r = normalize(right);
  return !!l && !!r && (l === r || l.includes(r) || r.includes(l));
});
const markInstitutionCOIResolved = jest.fn(async (c) => c);
jest.mock('../../lib/services/deduplication-service', () => ({
  DeduplicationService: {
    markInstitutionCOIResolved: (...a) => markInstitutionCOIResolved(...a),
    institutionDirectMatch: (...a) => institutionDirectMatch(...a),
  },
}));

const keepAlive = jest.fn(async () => {});
jest.mock('../../lib/utils/keep-alive', () => ({ keepAlive: (...a) => keepAlive(...a) }));
const runEnrichmentShadowComparisons = jest.fn(async () => ({ attempted: 0, skipped: 0 }));
jest.mock('../../lib/services/reviewer-identity-runtime', () => {
  const actual = jest.requireActual('../../lib/services/reviewer-identity-runtime');
  return {
    ...actual,
    ReviewerIdentityRuntime: { runEnrichmentShadowComparisons: (...a) => runEnrichmentShadowComparisons(...a) },
  };
});
const enrichCandidates = jest.fn();
jest.mock('../../lib/services/contact-enrichment-service', () => ({
  ContactEnrichmentService: { enrichCandidates: (...a) => enrichCandidates(...a) },
}));

jest.mock('../../lib/services/openalex-service', () => ({
  OpenAlexService: { getWorksByAuthor: jest.fn(async () => ({ totalCount: 12 })) },
}));

jest.mock('../../lib/services/claude-reviewer-service', () => ({
  ClaudeReviewerService: { analyzeProposal: jest.fn() },
}));

jest.mock('../../lib/services/proposal-pi-identity', () => ({
  resolveProposalPI: jest.fn(async () => null),
  appendPiName: jest.fn((names) => names || []),
  piInstitutions: jest.fn((_pi, fallback) => fallback ? [fallback] : []),
}));

jest.mock('../../lib/utils/proposal-authors', () => ({
  deriveProposalAuthorNames: jest.fn(() => []),
}));

jest.mock('../../lib/services/reviewer-identity-resolver', () => ({
  mayPersistIdentity: jest.fn((s) => s === 'confirmed' || s === 'probable'),
  RESOLVER_SOURCED_FIELDS: ['wmkf_orcid'],
}));

const areInstitutionsConsistent = jest.fn(async () => false);
jest.mock('../../lib/services/institution-affiliation-consistency', () => ({
  createInstitutionConsistencyChecker: jest.fn(() => ({
    areConsistent: (...a) => areInstitutionsConsistent(...a),
  })),
}));

const evaluateInstitutionStage2 = jest.fn();
const createInstitutionStage2Evaluator = jest.fn(() => ({
  evaluate: (...a) => evaluateInstitutionStage2(...a),
}));
jest.mock('../../lib/services/institution-affiliation-stage2', () => ({
  createInstitutionStage2Evaluator: (...a) => createInstitutionStage2Evaluator(...a),
}));

const getReviewerTimeBudgetSeconds = jest.fn(async () => 600);
jest.mock('../../lib/services/reviewer-time-budget', () => ({
  getReviewerTimeBudgetSeconds: (...a) => getReviewerTimeBudgetSeconds(...a),
}));

jest.mock('../../lib/services/reviewer-request-context', () => ({
  loadReviewerRequestContext: jest.fn(async () => ({})),
}));

jest.mock('../../shared/utils/reviewer-roster-projection', () => ({
  APPLICANT_ENRICHMENT_CACHE_VERSION: 4,
  pruneCandidateForRoster: jest.fn((c) => c),
}));

const recordSurfaced = jest.fn(async () => 1);
const findCandidateBySuggestion = jest.fn(async () => null);
jest.mock('../../lib/services/reviewer-roster-store', () => ({
  recordSurfaced: (...a) => recordSurfaced(...a),
  findCandidateBySuggestion: (...a) => findCandidateBySuggestion(...a),
}));

jest.mock('../../lib/utils/public-blob-fetch', () => ({ fetchPublicBlob: jest.fn() }));
jest.mock('../../lib/utils/contact-parser', () => ({
  ContactParser: { isNameConsistentEmail: jest.fn(() => true) },
}));
jest.mock('../../lib/utils/name-normalization', () => ({ normalizeName: (n) => String(n).toLowerCase() }));

const { ClaudeReviewerService } = require('../../lib/services/claude-reviewer-service');
const { fetchPublicBlob } = require('../../lib/utils/public-blob-fetch');
const { findProposalPdf } = require('../fixtures/find-proposal-pdf');

const { ContactParser } = require('../../lib/utils/contact-parser');
const {
  createConflictPendingState,
  createStaffVerifiedState,
} = require('../../lib/utils/reviewer-address-trust');
const { projectCanonicalApplicantContact } = require('../../lib/utils/applicant-known-reviewer');
import {
  enrichRecommended,
  stage2EvidenceAssertion,
  stage2RecordedAssertion,
} from '../../lib/services/workbench/enrich-recommended-service';

describe('Stage 2 publication currentness producer', () => {
  test.each(['pubmed', 'openalex'])('undated %s evidence remains unknown', (verificationSource) => {
    expect(stage2EvidenceAssertion({ verificationSource }, 'Synthetic institution')).toMatchObject({
      sourceType: 'publication',
      currentness: 'unknown',
      observedAt: null,
      authorSpecific: true,
    });
  });

  test('undated PubMed-derived recorded evidence remains unknown', () => {
    expect(stage2RecordedAssertion({}, { affiliationSource: 'pubmed_recency' }, 'Synthetic institution'))
      .toMatchObject({
        sourceType: 'publication',
        currentness: 'unknown',
        observedAt: null,
      });
  });
});

const REQ = '11111111-1111-1111-1111-111111111111';
const PR = '22222222-2222-2222-2222-222222222222';
const SUG = '33333333-3333-3333-3333-333333333333';

function recorder() {
  const events = [];
  return { events, onEvent: (e) => events.push(e) };
}

const args = (over = {}) => ({
  requestId: REQ,
  blobUrl: undefined,
  analysisResult: { proposalInfo: { authorInstitution: 'PI University', proposalAuthors: 'Dr. PI', primaryResearchArea: 'Biology' } },
  proposalKey: 'key-1',
  apiKey: 'test-key',
  actingUserSystemId: 'u-1',
  userProfileId: 7,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.NEXT_PUBLIC_INSTITUTION_STAGE2_PRESENTATION;
  ContactParser.isNameConsistentEmail.mockReturnValue(true);
  areInstitutionsConsistent.mockResolvedValue(false);
  getReviewerTimeBudgetSeconds.mockResolvedValue(600);
  findCandidateBySuggestion.mockResolvedValue(null);
  findApplicantRecommendedByRequest.mockResolvedValue([
    { _wmkf_potentialreviewer_value: PR, _wmkf_potentialreviewer_value_formatted: 'Dr. Rec One', wmkf_appreviewersuggestionid: SUG },
  ]);
  getPersonById.mockResolvedValue({ wmkf_primaryaffiliation: 'Rec University' });
  findPersonByEmailCandidates.mockResolvedValue({
    one: true,
    id: PR,
    row: { wmkf_potentialreviewersid: PR, statecode: 0 },
  });
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({ ...s, verified: true, publications: [] })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      contactEnrichment: { identity: { status: 'probable' } },
    })),
  }));
  upsertByPotentialReviewer.mockResolvedValue({});
  updatePerson.mockResolvedValue(undefined);
});

afterEach(() => jest.restoreAllMocks());

afterAll(() => {
  delete process.env.NEXT_PUBLIC_INSTITUTION_STAGE2_PRESENTATION;
});

test('reads the narrative and last reference from a Factory-built proposal PDF', async () => {
  const { response, body, lastReference } = await findProposalPdf();
  fetchPublicBlob.mockResolvedValueOnce(response);
  const blobUrl = 'https://example.test/combined.pdf';
  ClaudeReviewerService.analyzeProposal.mockResolvedValueOnce(args().analysisResult);
  const { events, onEvent } = recorder();
  await enrichRecommended(args({ blobUrl, analysisResult: undefined }), onEvent);
  expect(events.at(-1).event).toBe('complete');
  expect(ClaudeReviewerService.analyzeProposal).toHaveBeenCalledTimes(1);
  const [text] = ClaudeReviewerService.analyzeProposal.mock.calls[0];
  expect(text).toContain(body);
  expect(text.indexOf(lastReference)).toBeGreaterThan(text.indexOf(body));
});

test('happy path: progress frames strictly precede one terminal complete; never touches res', async () => {
  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  const names = events.map((e) => e.event);
  expect(names[names.length - 1]).toBe('complete');
  expect(names.slice(0, -1).every((n) => n === 'progress')).toBe(true);
  expect(names.filter((n) => n === 'complete')).toHaveLength(1);
  const complete = events[events.length - 1].data;
  expect(complete.recommended).toHaveLength(1);
  expect(complete.recommended[0]).toMatchObject({
    candidateKey: `suggestion:${SUG}`,
    potentialReviewerId: PR,
    suggestionId: SUG,
    enrichedProposalKey: 'key-1',
    name: 'Dr. Rec One',
    isApplicantRecommended: true,
  });
  expect(recordSurfaced).toHaveBeenCalledTimes(1);
  expect(recordSurfaced).toHaveBeenCalledWith(
    REQ,
    [expect.objectContaining({ applicantEnrichmentCacheVersion: 4 })],
    { expectedUpdatedAt: null },
  );
});

test.each([
  ['declined recommendation', { wmkf_selected: false, wmkf_declined: true }, 'declined'],
  ['invited selected recommendation', { wmkf_selected: true, wmkf_invited: true }, 'invited'],
])('handled engagement is emitted as a compact terminal entry and never enriched: %s', async (_label, engagement, stage) => {
  findApplicantRecommendedByRequest.mockResolvedValue([{
    _wmkf_potentialreviewer_value: PR,
    _wmkf_potentialreviewer_value_formatted: 'Dr. Handled',
    wmkf_appreviewersuggestionid: SUG,
    ...engagement,
  }]);

  const rec = recorder();
  await enrichRecommended(args({ analysisResult: undefined, apiKey: undefined }), rec.onEvent);

  expect(verifyClaudeSuggestions).not.toHaveBeenCalled();
  expect(enrichCandidates).not.toHaveBeenCalled();
  expect(recordSurfaced).not.toHaveBeenCalled();
  expect(rec.events).toEqual([{
    event: 'complete',
    data: {
      recommended: [],
      handled: [{
        suggestionId: SUG,
        candidateKey: `suggestion:${SUG}`,
        name: 'Dr. Handled',
        stage,
      }],
    },
  }]);
});

test('an enrichment write uses the pre-run roster token and leaves a concurrently changed row untouched', async () => {
  findCandidateBySuggestion.mockResolvedValueOnce({
    candidateKey: `suggestion:${SUG}`,
    suggestionId: SUG,
    name: 'Dr. Rec One',
    identityStatus: 'unresolved',
    rosterUpdatedAt: '2026-07-20 10:00:00+00',
  });
  recordSurfaced.mockResolvedValueOnce(0);

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(recordSurfaced).toHaveBeenCalledWith(
    REQ,
    [expect.objectContaining({ suggestionId: SUG })],
    { expectedUpdatedAt: '2026-07-20 10:00:00+00' },
  );
  expect(events).toContainEqual({
    event: 'progress',
    data: { message: '1 reviewer row(s) changed while enrichment was running and were left unchanged.' },
  });
  expect(events.at(-1).event).toBe('complete');
});

test('rerun preserves an authenticated staff-confirmed row without automated overwrite', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: 'suggestion:33333333-3333-3333-3333-333333333333',
    suggestionId: SUG,
    name: 'Dr. Rec One',
    email: 'staff-confirmed@example.edu',
    identityStatus: 'unresolved',
    needsIdentification: true,
    isApplicantRecommended: true,
    pdIdentityConfirmed: true,
    pdIdentityConfirmationId: 'confirm-1',
    staffIdentityConfirmation: { confirmationId: 'confirm-1', source: 'staff_confirmed' },
  });

  const { events, onEvent } = recorder();
  await enrichRecommended(args({ analysisResult: undefined, apiKey: undefined }), onEvent);

  expect(verifyClaudeSuggestions).not.toHaveBeenCalled();
  expect(enrichCandidates).not.toHaveBeenCalled();
  expect(events).toEqual([{
    event: 'complete',
    data: {
      recommended: [expect.objectContaining({
        candidateKey: 'suggestion:33333333-3333-3333-3333-333333333333',
        enrichedProposalKey: 'key-1',
        email: 'staff-confirmed@example.edu',
        pdIdentityConfirmed: true,
        pdIdentityConfirmationId: 'confirm-1',
      })],
    },
  }]);
  expect(recordSurfaced).toHaveBeenCalledWith(
    REQ,
    [expect.objectContaining({
      email: 'staff-confirmed@example.edu',
      pdIdentityConfirmed: true,
      pdIdentityConfirmationId: 'confirm-1',
    })],
    { expectedUpdatedAt: null },
  );
});

test('transient person-read failure preserves prior actor-confirmed canonical evidence and reports a retryable failure', async () => {
  findCandidateBySuggestion.mockResolvedValue({
    candidateKey: `suggestion:${SUG}`,
    suggestionId: SUG,
    name: 'Dr. Rec One',
    email: 'staff-confirmed@example.edu',
    identityStatus: 'unresolved',
    needsIdentification: true,
    isApplicantRecommended: true,
    applicantKnownReviewer: {
      status: 'known',
      potentialReviewerId: PR,
      email: 'staff-confirmed@example.edu',
      emailSource: 'manual',
    },
    pdIdentityConfirmed: true,
    pdIdentityConfirmationId: 'confirm-1',
    staffIdentityConfirmation: { confirmationId: 'confirm-1', source: 'staff_confirmed' },
  });
  getPersonById.mockRejectedValue(new Error('Dataverse unavailable'));

  const rec = recorder();
  await enrichRecommended(args({ analysisResult: undefined, apiKey: undefined }), rec.onEvent);

  expect(rec.events).toContainEqual({
    event: 'progress',
    data: expect.objectContaining({
      stage: 'applicant_hydration',
      status: 'failed',
      suggestionId: SUG,
      potentialReviewerId: PR,
      code: 'person_unavailable',
    }),
  });
  expect(rec.events.at(-1)).toEqual({
    event: 'complete',
    data: {
      recommended: [expect.objectContaining({
        pdIdentityConfirmed: true,
        applicantKnownReviewer: expect.objectContaining({
          status: 'known',
          email: 'staff-confirmed@example.edu',
        }),
      })],
    },
  });
});

test('one failed exact-person read coexists with a successful sibling that still runs request COI', async () => {
  const pr2 = '44444444-4444-4444-4444-444444444444';
  const sug2 = '55555555-5555-5555-5555-555555555555';
  findApplicantRecommendedByRequest.mockResolvedValue([
    {
      _wmkf_potentialreviewer_value: PR,
      _wmkf_potentialreviewer_value_formatted: 'Failed Reviewer',
      wmkf_appreviewersuggestionid: SUG,
    },
    {
      _wmkf_potentialreviewer_value: pr2,
      _wmkf_potentialreviewer_value_formatted: 'Successful Reviewer',
      wmkf_appreviewersuggestionid: sug2,
    },
  ]);
  getPersonById.mockImplementation(async (personId) => {
    if (personId === PR) throw new Error('one person unavailable');
    return {
      wmkf_potentialreviewersid: pr2,
      wmkf_name: 'Successful Reviewer',
      wmkf_primaryaffiliation: 'Rec University',
      wmkf_emailaddress: null,
      statecode: 0,
    };
  });

  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);

  const completed = rec.events.at(-1).data.recommended;
  expect(completed).toHaveLength(2);
  expect(completed).toEqual(expect.arrayContaining([
    expect.objectContaining({
      potentialReviewerId: PR,
      applicantKnownReviewer: expect.objectContaining({ status: 'unavailable' }),
    }),
    expect.objectContaining({
      potentialReviewerId: pr2,
      applicantKnownReviewer: expect.objectContaining({ status: 'known' }),
    }),
  ]));
  expect(markInstitutionCOIResolved).toHaveBeenCalledWith(
    expect.arrayContaining([expect.objectContaining({ potentialReviewerId: pr2 })]),
    expect.anything(),
    expect.anything(),
  );
  expect(recordSurfaced).toHaveBeenCalledTimes(2);
});

test('empty junctions complete empty; malformed linked rows complete with an explicit unresolved result', async () => {
  findApplicantRecommendedByRequest.mockResolvedValue([]);
  let rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  expect(rec.events).toEqual([{ event: 'complete', data: { recommended: [] } }]);

  findApplicantRecommendedByRequest.mockResolvedValue([{ _wmkf_potentialreviewer_value: null }]);
  rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  expect(rec.events.some((event) => (
    event.event === 'progress'
    && event.data?.stage === 'applicant_hydration'
    && event.data?.code === 'person_unavailable'
  ))).toBe(true);
  const complete = rec.events.find((event) => event.event === 'complete');
  expect(complete.data.recommended).toHaveLength(1);
  expect(complete.data.recommended[0]).toMatchObject({
    candidateKey: null,
    isApplicantRecommended: true,
    needsIdentification: true,
    applicantKnownReviewer: { status: 'unavailable' },
  });
});

test('hydration-failure DTOs with a suggestion anchor still carry the canonical candidate key', async () => {
  findApplicantRecommendedByRequest.mockResolvedValue([{
    _wmkf_potentialreviewer_value: null,
    _wmkf_potentialreviewer_value_formatted: 'Unavailable Reviewer',
    wmkf_appreviewersuggestionid: SUG,
  }]);
  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  expect(rec.events.at(-1).data.recommended[0]).toMatchObject({
    suggestionId: SUG,
    candidateKey: `suggestion:${SUG}`,
  });
});

test('stored Dataverse ORCID and affiliation reach verification/contact enrichment as identity hints', async () => {
  getPersonById.mockResolvedValue({
    wmkf_potentialreviewersid: PR,
    wmkf_name: 'Dr. Rec One',
    wmkf_primaryaffiliation: 'Canonical University',
    wmkf_orcid: '0000-0001-2345-6789',
    statecode: 0,
  });
  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  expect(verifyClaudeSuggestions).toHaveBeenCalledWith(
    [expect.objectContaining({
      potentialReviewerId: PR,
      name: 'Dr. Rec One',
      affiliation: 'Canonical University',
      orcid: '0000-0001-2345-6789',
      applicantKnownReviewer: expect.objectContaining({
        status: 'known',
        orcid: '0000-0001-2345-6789',
      }),
    })],
    expect.any(Function),
    expect.any(Object),
  );
  expect(enrichCandidates).toHaveBeenCalledWith(
    [expect.objectContaining({ orcid: '0000-0001-2345-6789' })],
    expect.any(Object),
  );
});

test('all exact-person reads failing returns unresolved rows instead of false clean empty success', async () => {
  getPersonById.mockRejectedValue(new Error('Dataverse unavailable'));
  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  expect(verifyClaudeSuggestions).not.toHaveBeenCalled();
  expect(enrichCandidates).not.toHaveBeenCalled();
  const failure = rec.events.find((event) => (
    event.event === 'progress'
    && event.data?.stage === 'applicant_hydration'
  ));
  expect(failure?.data).toMatchObject({
    status: 'failed',
    suggestionId: SUG,
    potentialReviewerId: PR,
    code: 'person_unavailable',
  });
  const complete = rec.events.find((event) => event.event === 'complete');
  expect(complete.data.recommended).toEqual([
    expect.objectContaining({
      suggestionId: SUG,
      needsIdentification: true,
      applicantKnownReviewer: expect.objectContaining({ status: 'unavailable' }),
    }),
  ]);
});

test('stored A plus enriched B surfaces a mismatch and never relabels A with B provenance', async () => {
  getPersonById.mockResolvedValue({
    wmkf_potentialreviewersid: PR,
    wmkf_name: 'Dr. Rec One',
    wmkf_primaryaffiliation: 'Rec University',
    wmkf_emailaddress: 'stored@example.edu',
    wmkf_emailsource: null,
    statecode: 0,
  });
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((candidate) => ({
      ...candidate,
      email: 'new@example.edu',
      contactEnrichment: {
        identity: { status: 'probable' },
        email: 'new@example.edu',
        emailSource: 'scholarly_multi',
      },
    })),
  }));
  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({ email: null, emailSource: null }),
    expect.objectContaining({
      actingUserSystemId: 'u-1',
      automatedIdentityDecision: { decision: expect.any(Object), persistDecision: true },
    }),
  );
  const complete = rec.events.find((event) => event.event === 'complete');
  expect(complete.data.recommended[0]).toMatchObject({
    email: 'stored@example.edu',
    emailSource: null,
    applicantContactMismatch: true,
    applicantKnownReviewer: {
      status: 'known',
      email: 'stored@example.edu',
      emailSource: null,
    },
  });
  expect(rec.events.some((event) => event.data?.code === 'contact_claim_mismatch')).toBe(true);
});

test('a durable conflict is projected as booleans without sending the trust bundle to the browser', async () => {
  getPersonById.mockResolvedValue({
    wmkf_potentialreviewersid: PR,
    wmkf_name: 'Dr. Rec One',
    wmkf_primaryaffiliation: 'Rec University',
    wmkf_emailaddress: 'stored@example.edu',
    wmkf_emailsource: null,
    wmkf_addresstruststatejson: null,
    statecode: 0,
    _etag: 'W/"person"',
  });
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((candidate) => ({
      ...candidate,
      email: 'new@example.edu',
      contactEnrichment: {
        identity: { status: 'probable' },
        email: 'new@example.edu',
        emailSource: 'scholarly_multi',
        emailPersistAllowed: true,
      },
    })),
  }));

  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  const result = rec.events.find((event) => event.event === 'complete').data.recommended[0];
  expect(result).toMatchObject({
    addressConflictPending: true,
    applicantKnownReviewer: { addressConflictPending: true },
  });
  expect(result).not.toHaveProperty('addressTrustStateJson');
  expect(JSON.stringify(result)).not.toContain('detectedAt');
  expect(updatePerson).toHaveBeenCalledWith(PR, {
    addressTrustStateJson: expect.stringContaining('conflict_pending'),
  }, { actingUserSystemId: 'u-1', ifMatch: 'W/"person"' });
});

test('a missing person ETag leaves the applicant conflict blocked and does not write unconditionally', async () => {
  getPersonById.mockResolvedValue({
    wmkf_potentialreviewersid: PR,
    wmkf_name: 'Dr. Rec One',
    wmkf_primaryaffiliation: 'Rec University',
    wmkf_emailaddress: 'stored@example.edu',
    wmkf_emailsource: null,
    wmkf_addresstruststatejson: null,
    statecode: 0,
  });
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((candidate) => ({
      ...candidate,
      email: 'new@example.edu',
      contactEnrichment: {
        identity: { status: 'probable' },
        email: 'new@example.edu',
        emailSource: 'scholarly_multi',
        emailPersistAllowed: true,
      },
    })),
  }));

  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  const result = rec.events.find((event) => event.event === 'complete').data.recommended[0];

  expect(updatePerson).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    applicantContactMismatch: true,
    conflictRecordUnavailable: true,
  });
  expect(rec.events).toEqual(expect.arrayContaining([
    expect.objectContaining({ data: expect.objectContaining({ code: 'conflict_record_unavailable' }) }),
  ]));
});

test('an already-resolved stored/found pair projects only the canonical address and remains promotable', async () => {
  const priorConflict = createConflictPendingState({
    email: 'stored@example.edu',
    foundEmail: 'new@example.edu',
    reason: 'email_mismatch',
    requestId: REQ,
    candidateKey: `suggestion:${SUG}`,
    detectedAt: '2026-07-31T20:00:00.000Z',
  });
  const resolvedTrust = createStaffVerifiedState({
    email: 'stored@example.edu',
    requestId: REQ,
    candidateKey: `suggestion:${SUG}`,
    evidenceType: 'institution_page',
    evidenceUrl: 'https://example.edu/profile',
    attestedAt: '2026-07-31T21:00:00.000Z',
    resolution: {
      conflict: priorConflict.conflict,
      decision: 'keep_stored',
      resolvedAt: '2026-07-31T21:00:00.000Z',
    },
  });
  getPersonById.mockResolvedValue({
    wmkf_potentialreviewersid: PR,
    wmkf_name: 'Dr. Rec One',
    wmkf_primaryaffiliation: 'Rec University',
    wmkf_emailaddress: 'stored@example.edu',
    wmkf_emailsource: 'staff_verified',
    wmkf_addresstruststatejson: JSON.stringify(resolvedTrust),
    statecode: 0,
    _etag: 'W/"person"',
  });
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((candidate) => ({
      ...candidate,
      email: 'new@example.edu',
      contactEnrichment: {
        identity: { status: 'probable' },
        email: 'new@example.edu',
        emailSource: 'scholarly_multi',
        emailPersistAllowed: true,
      },
    })),
  }));

  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  const result = rec.events.find((event) => event.event === 'complete').data.recommended[0];

  expect(updatePerson).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    email: 'stored@example.edu',
    emailSource: 'staff_verified',
    applicantContactMismatch: false,
    addressConflictPending: false,
    contactEnrichment: {
      email: 'stored@example.edu',
      emailSource: 'staff_verified',
      emailPersistAllowed: false,
    },
  });
  expect(projectCanonicalApplicantContact({
    applicantKnownReviewer: result.applicantKnownReviewer,
    candidate: result,
  })).toMatchObject({ decision: 'ready', reusable: true });
});

test('vetted email for a person with no stored address stays paired in the roster but does not orphan its source in Dataverse', async () => {
  getPersonById.mockResolvedValue({
    wmkf_potentialreviewersid: PR,
    wmkf_name: 'Dr. Rec One',
    wmkf_primaryaffiliation: 'Rec University',
    wmkf_emailaddress: null,
    wmkf_emailsource: null,
    statecode: 0,
  });
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((candidate) => ({
      ...candidate,
      email: 'new@example.edu',
      contactEnrichment: {
        identity: { status: 'probable' },
        email: 'new@example.edu',
        emailSource: 'scholarly_multi',
        emailPersistAllowed: true,
      },
    })),
  }));

  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);

  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({
      email: 'new@example.edu',
      emailSource: null,
    }),
    expect.objectContaining({
      actingUserSystemId: 'u-1',
      automatedIdentityDecision: { decision: expect.any(Object), persistDecision: true },
    }),
  );
  expect(rec.events.at(-1).data.recommended[0]).toMatchObject({
    email: 'new@example.edu',
    emailSource: 'scholarly_multi',
    contactEnrichment: {
      email: 'new@example.edu',
      emailSource: 'scholarly_multi',
      emailPersistAllowed: true,
    },
    applicantKnownReviewer: {
      status: 'known',
      email: null,
      emailSource: null,
    },
  });
});

test('pre-pipeline aborts emit exactly one error event and resolve', async () => {
  // no analysisResult + no apiKey
  let rec = recorder();
  await expect(enrichRecommended(args({ analysisResult: undefined, apiKey: undefined }), rec.onEvent)).resolves.toBeUndefined();
  expect(rec.events).toEqual([{ event: 'error', data: { message: 'Claude API key not configured on server' } }]);

  // proposalInfo without authors/institution
  rec = recorder();
  await enrichRecommended(args({ analysisResult: { proposalInfo: {} } }), rec.onEvent);
  expect(rec.events).toHaveLength(1);
  expect(rec.events[0].event).toBe('error');
});

test('mid-stream per-candidate writeback failure is a NON-terminal progress frame; complete still terminal', async () => {
  upsertByPotentialReviewer.mockRejectedValue(new Error('sidecar down'));
  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(events.some((e) => e.event === 'progress' && /Could not save metrics for Dr\. Rec One: sidecar down/.test(e.data.message))).toBe(true);
  expect(events[events.length - 1].event).toBe('complete');
});

test('structured author-affiliation evidence preserves an opaque scholarly email local part', async () => {
  ContactParser.isNameConsistentEmail.mockReturnValue(false);
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      email: 'lab-director@stanford.edu',
      contactEnrichment: {
        email: 'lab-director@stanford.edu',
        emailSource: 'scholarly_multi',
        emailPersistAllowed: true,
        identity: { status: 'probable' },
      },
    })),
  }));

  const rec = recorder();
  await enrichRecommended(args(), rec.onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({
      email: 'lab-director@stanford.edu',
      emailSource: null,
    }),
    expect.anything(),
  );
  const complete = rec.events.at(-1).data.recommended[0];
  expect(complete).toMatchObject({
    email: 'lab-director@stanford.edu',
    emailSource: 'scholarly_multi',
    contactEnrichment: {
      email: 'lab-director@stanford.edu',
      emailSource: 'scholarly_multi',
      emailPersistAllowed: true,
    },
  });
});

test('a top-level email cannot borrow the scholarly name-guard bypass for another address', async () => {
  ContactParser.isNameConsistentEmail.mockReturnValue(false);
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      email: 'unproven-address@stanford.edu',
      contactEnrichment: {
        email: 'proven-address@stanford.edu',
        emailSource: 'scholarly_multi',
        identity: { status: 'probable' },
      },
    })),
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({
      email: null,
      emailSource: null,
    }),
    expect.anything(),
  );
});

test('applicant reviewer with no claimed expertise: accepted OpenAlex research topics are written as sentence-cased keywords (top three)', async () => {
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      expertiseAreas: [],
      contactEnrichment: {
        identity: { status: 'probable' },
        tierResults: { openalex_author: { openAlexId: 'https://openalex.org/A1' } },
        openAlexResearchTopics: [
          'Research Data Management Practices',
          'CRISPR Gene Editing',
          'Bacteriophage Biology and Therapy',
          'A Fourth Topic That Is Dropped',
        ],
      },
    })),
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({
      keywords: 'Research data management practices; CRISPR gene editing; Bacteriophage biology and therapy',
    }),
    expect.anything(),
  );
});

// Codex adversarial review: the old sentence-caser lowercased every word not
// matching a strict all-caps-acronym regex, which destroyed scientific
// tokens whose casing IS the information (mTOR, scRNA-seq, p53). Only a
// plain Title-Case word may be changed now.
test('sentence-casing preserves mixed-case/hyphenated/digit-bearing scientific tokens untouched', async () => {
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      expertiseAreas: [],
      contactEnrichment: {
        identity: { status: 'probable' },
        tierResults: { openalex_author: { openAlexId: 'https://openalex.org/A1' } },
        openAlexResearchTopics: [
          'mTOR Signaling Pathways',
          'scRNA-seq Analysis Methods',
          'p53 Tumor Suppressor Function',
        ],
      },
    })),
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({
      keywords: 'mTOR signaling pathways; scRNA-seq analysis methods; p53 tumor suppressor function',
    }),
    expect.anything(),
  );
});

// The first-word capitalization rule only fires when the first word is
// already ALL lowercase; a provider string that already starts lowercase
// (not Title Case) must still be capitalized for the stored-keyword
// convention ("Microbial ecology").
test('sentence-casing capitalizes an all-lowercase first word from the provider', async () => {
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      expertiseAreas: [],
      contactEnrichment: {
        identity: { status: 'probable' },
        tierResults: { openalex_author: { openAlexId: 'https://openalex.org/A1' } },
        openAlexResearchTopics: ['scientometrics and bibliometrics research'],
      },
    })),
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({
      keywords: 'Scientometrics and bibliometrics research',
    }),
    expect.anything(),
  );
});

test('OpenAlex research topics are NOT written when the OpenAlex match was skipped (blockScholar), mirroring the h-index gate', async () => {
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      expertiseAreas: [],
      contactEnrichment: {
        identity: { status: 'probable' },
        tierResults: { openalex_author: { skipped: 'identity_gate_failed' } },
        openAlexResearchTopics: ['Namesake Topic'],
      },
    })),
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({ keywords: null }),
    expect.anything(),
  );
});

test('claimed expertise areas the verifier checked win over OpenAlex research topics', async () => {
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      expertiseAreas: ['Phage biology', 'Microbial ecology'],
      contactEnrichment: {
        identity: { status: 'probable' },
        tierResults: { openalex_author: { openAlexId: 'https://openalex.org/A1' } },
        openAlexResearchTopics: ['Something Else'],
      },
    })),
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    expect.objectContaining({ keywords: 'Phage biology; Microbial ecology' }),
    expect.anything(),
  );
});

test('a stored affiliation does not exempt an applicant reviewer from the identity gate', async () => {
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      email: 'namesake@wrong.edu',
      affiliation: 'Wrong University',
      hIndex: 99,
      expertiseAreas: ['wrong-person topic'],
      contactEnrichment: {
        email: 'namesake@wrong.edu',
        emailSource: 'claude_search',
        website: 'https://wrong.edu/namesake',
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  const candidate = events.at(-1).data.recommended[0];
  expect(candidate).toMatchObject({
    name: 'Dr. Rec One',
    needsIdentification: true,
    identityStatus: 'unresolved',
    verificationStatus: 'unresolved',
    affiliation: null,
    email: null,
    hIndex: null,
  });
  expect(candidate.reasoning).toMatch(/identity resolver did not establish a probable match/i);
  expect(candidate.identityOutcome).toMatch(/^(no_match|not_evaluated)$/);
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
  expect(clearIdentityFields).not.toHaveBeenCalled();
  expect(setMatchReason).not.toHaveBeenCalled();
  expect(recordSurfaced).toHaveBeenCalledWith(
    REQ,
    [expect.objectContaining({ needsIdentification: true, identityStatus: 'unresolved', email: null })],
    { expectedUpdatedAt: null },
  );
});

test('an institution contradiction overrides a probable identity verdict and leaves Dataverse unchanged', async () => {
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'pubmed',
      institutionMismatch: true,
      suggestedInstitution: 'Expected University',
      affiliation: 'Different University',
      publications: [{ title: 'Namesake paper', year: 2025 }],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      email: 'namesake@different.edu',
      hasInstitutionCOI: true,
      contactEnrichment: {
        email: 'namesake@different.edu',
        emailSource: 'claude_search',
        identity: { status: 'probable' },
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  const candidate = events.at(-1).data.recommended[0];
  expect(candidate).toMatchObject({
    needsIdentification: true,
    identityStatus: 'unresolved',
    identityOutcome: 'institution_contradicted',
    verificationStatus: 'unresolved',
    institutionMismatch: true,
    suggestedInstitution: 'Expected University',
    affiliation: null,
    email: null,
    hasInstitutionCOI: false,
  });
  // S400 increment B: the contradiction copy names BOTH compared institutions
  // instead of the old vague "contradict the listed institution".
  expect(candidate.reasoning).toMatch(/place them at “Expected University”/);
  expect(candidate.reasoning).toMatch(/could not be reconciled with their recorded affiliation “Different University”/);
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
  expect(setMatchReason).not.toHaveBeenCalled();
});

test('Stage 2 explanation never changes the incumbent institution hold or write gate', async () => {
  process.env.NEXT_PUBLIC_INSTITUTION_STAGE2_PRESENTATION = 'on';
  evaluateInstitutionStage2.mockResolvedValue({
    assessment: { relationship: 'same', evidenceContext: 'compatible' },
    presentation: {
      version: 'institution-stage2-presentation/v1',
      visible: true,
      kind: 'compatible',
      tone: 'neutral',
      heading: 'Affiliations appear compatible',
      detail: 'The affiliations resolve as compatible. Existing identity verification still requires confirmation before Invite.',
      relationship: 'same',
      evidenceContext: 'compatible',
      remedies: ['confirm_identity', 'not_a_fit'],
      legacyHold: true,
    },
  });
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'pubmed',
      institutionMismatch: true,
      suggestedInstitution: 'Expected University',
      affiliation: 'Different University',
      affiliationHistory: ['Expected University'],
      publications: [{ title: 'Namesake paper', year: 2025 }],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      email: 'namesake@different.edu',
      contactEnrichment: {
        email: 'namesake@different.edu',
        emailSource: 'claude_search',
        identity: { status: 'probable' },
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  const candidate = events.at(-1).data.recommended[0];
  expect(candidate).toMatchObject({
    needsIdentification: true,
    institutionMismatch: true,
    institutionPresentation: {
      kind: 'compatible',
      legacyHold: true,
    },
    email: null,
  });
  expect(candidate.reasoning).toMatch(/did not confirm a current mismatch/i);
  expect(evaluateInstitutionStage2).toHaveBeenCalledWith(expect.objectContaining({
    consumer: 'candidate_card',
    independentIdentity: null,
    legacyHold: true,
    evidenceAssertion: expect.objectContaining({
      sourceType: 'publication',
      currentness: 'unknown',
      authorSpecific: true,
    }),
  }), expect.any(Object));
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
});

test('Stage 2 does not present compact ORCID history as dated publication evidence', async () => {
  process.env.NEXT_PUBLIC_INSTITUTION_STAGE2_PRESENTATION = 'on';
  evaluateInstitutionStage2.mockResolvedValue({
    assessment: { relationship: 'unresolved', evidenceContext: 'unresolved' },
    presentation: {
      version: 'institution-stage2-presentation/v1',
      visible: true,
      kind: 'unresolved',
      tone: 'neutral',
      heading: 'Institution comparison unresolved',
      detail: 'The available evidence could not establish compatibility.',
      relationship: 'unresolved',
      evidenceContext: 'unresolved',
      remedies: [],
      legacyHold: false,
    },
  });
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'orcid',
      institutionMismatch: false,
      affiliation: 'Current University',
      affiliationHistory: ['Earlier University'],
      publications: [],
    })),
    unverified: [],
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(evaluateInstitutionStage2).toHaveBeenCalledWith(expect.objectContaining({
    evidenceAssertion: expect.objectContaining({
      sourceType: 'orcid_employment',
      currentness: 'unknown',
      authorSpecific: true,
    }),
  }), expect.any(Object));
});

test('Stage 2 labels a suggested-institution fallback as applicant evidence', async () => {
  process.env.NEXT_PUBLIC_INSTITUTION_STAGE2_PRESENTATION = 'on';
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'pubmed',
      suggestedInstitution: 'Applicant University',
      affiliation: 'Recorded University',
      affiliationHistory: [],
      publications: [{ title: 'Paper without a parseable affiliation', year: 2025 }],
    })),
    unverified: [],
  }));

  const { onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(evaluateInstitutionStage2).toHaveBeenCalledWith(expect.objectContaining({
    evidenceAssertion: expect.objectContaining({
      rawText: 'Applicant University',
      sourceType: 'applicant_record',
      currentness: 'unknown',
      authorSpecific: 'unknown',
    }),
  }), expect.any(Object));
});

test('Stage 2 presentation failure is non-terminal and falls back to the legacy card payload', async () => {
  process.env.NEXT_PUBLIC_INSTITUTION_STAGE2_PRESENTATION = 'on';
  evaluateInstitutionStage2.mockRejectedValue(new Error('ROR presentation unavailable'));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(events.at(-1)).toMatchObject({ event: 'complete' });
  expect(events.at(-1).data.recommended[0].institutionPresentation).toMatchObject({
    version: 'institution-stage2-presentation/v1',
    visible: false,
    kind: 'unresolved',
  });
  expect(events.filter((event) => event.event === 'error')).toHaveLength(0);
});

test('a late namesake substitution is rejected even when PubMed matched the listed institution before enrichment', async () => {
  getPersonById.mockResolvedValue({
    wmkf_primaryaffiliation: 'University of Illinois Urbana-Champaign',
  });
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'pubmed',
      institutionMismatch: false,
      affiliation: 'University of Illinois Urbana-Champaign',
      affiliationHistory: ['University of Illinois Urbana-Champaign'],
      publications: [{ title: 'Illinois biomedical paper', year: 2025 }],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      affiliation: 'York University',
      email: 'rbashir@illinois.edu',
      website: 'https://lassonde.yorku.ca/users/rashid-bashir',
      hIndex: 4,
      totalCitations: 69,
      contactEnrichment: {
        email: 'rbashir@illinois.edu',
        emailSource: 'pubmed',
        website: 'https://lassonde.yorku.ca/users/rashid-bashir',
        orcidId: '0000-0002-2089-7957',
        orcidUrl: 'https://orcid.org/0000-0002-2089-7957',
        orcidAffiliation: 'York University',
        identity: { status: 'probable' },
        tierResults: {
          orcid: {
            affiliations: [{ organization: 'York University', current: true }],
          },
        },
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  // Wave 6 composite (b9f023ef): the seam runs the legacy arm first and the
  // staged arm only when legacy does not clear. The default mock returns false,
  // so both arms run — and both must compare the SAME pair (current-run PubMed
  // evidence vs the enriched final affiliation). Asserting the whole call list,
  // rather than a bare count, keeps this pinned to the pair and still fails if
  // either arm is dropped from the composite.
  const expectedPair = [
    'University of Illinois Urbana-Champaign',
    'York University',
    expect.objectContaining({ signal: expect.anything() }),
  ];
  expect(areInstitutionsConsistent.mock.calls).toEqual([expectedPair, expectedPair]);
  expect(events.at(-1).data.recommended[0]).toMatchObject({
    name: 'Dr. Rec One',
    needsIdentification: true,
    identityStatus: 'unresolved',
    affiliation: null,
    email: null,
    website: null,
    orcidUrl: null,
    hIndex: null,
    totalCitations: null,
    publications: [],
  });
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
  expect(setMatchReason).not.toHaveBeenCalled();
});

test('current-run PubMed evidence prevents a previously contaminated affiliation from self-confirming on rerun', async () => {
  // Simulate the persisted shape after the original bad run: automated
  // enrichment filled primary affiliation with York, while PubMed still finds
  // the intended Illinois researcher during this run.
  getPersonById.mockResolvedValue({
    wmkf_primaryaffiliation: 'York University',
    wmkf_organizationname: 'University of Illinois Urbana-Champaign',
  });
  // The legacy final gate compared only the stored suggestion (York) with the
  // final affiliation (York), cleared the earlier PubMed mismatch, and accepted.
  // Pair-sensitive behavior makes this test fail if the new current-run PubMed
  // comparison is removed.
  areInstitutionsConsistent.mockImplementation(async (left, right) =>
    institutionDirectMatch(left, right));
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'pubmed',
      institutionMismatch: true,
      affiliation: 'University of Illinois Urbana-Champaign',
      affiliationHistory: ['University of Illinois Urbana-Champaign'],
      publications: [{ title: 'Illinois biomedical paper', year: 2025 }],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      affiliation: 'York University',
      website: 'https://lassonde.yorku.ca/users/rashid-bashir',
      hIndex: 4,
      contactEnrichment: {
        website: 'https://lassonde.yorku.ca/users/rashid-bashir',
        orcidId: '0000-0002-2089-7957',
        orcidUrl: 'https://orcid.org/0000-0002-2089-7957',
        orcidAffiliation: 'York University',
        identity: { status: 'probable' },
        tierResults: {
          orcid: {
            affiliations: [{ organization: 'York University', current: true }],
          },
        },
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(events.at(-1).data.recommended[0]).toMatchObject({
    needsIdentification: true,
    identityStatus: 'unresolved',
    affiliation: null,
    website: null,
    orcidUrl: null,
    hIndex: null,
    publications: [],
  });
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
});

test('current-run verifier institution is not vetoed by a stale stored applicant institution', async () => {
  getPersonById.mockResolvedValue({ wmkf_primaryaffiliation: 'York University' });
  areInstitutionsConsistent.mockImplementation(async (left, right) =>
    institutionDirectMatch(left, right));
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'pubmed',
      institutionMismatch: true,
      affiliation: 'University of Illinois Urbana-Champaign',
      affiliationHistory: ['University of Illinois Urbana-Champaign'],
      publications: [{ title: 'Illinois biomedical paper', year: 2025 }],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      affiliation: 'University of Illinois Urbana-Champaign',
      email: 'rbashir@illinois.edu',
      hIndex: 4,
      contactEnrichment: {
        email: 'rbashir@illinois.edu',
        emailSource: 'pubmed',
        orcidAffiliation: 'University of Illinois Urbana-Champaign',
        identity: { status: 'probable' },
        tierResults: {
          orcid: {
            affiliations: [{ organization: 'University of Illinois Urbana-Champaign', current: true }],
          },
        },
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(areInstitutionsConsistent).not.toHaveBeenCalled();
  expect(events.at(-1).data.recommended[0]).toMatchObject({
    needsIdentification: false,
    identityStatus: 'probable',
    affiliation: 'University of Illinois Urbana-Champaign',
    email: 'rbashir@illinois.edu',
    hIndex: 4,
  });
  expect(upsertByPotentialReviewer).toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
  expect(upsertByPotentialReviewer.mock.calls.at(-1)[2]).toMatchObject({
    automatedIdentityDecision: { decision: expect.any(Object), persistDecision: true },
  });
});

test('ORCID employment history connects a legitimate institutional move without a network reconciliation call', async () => {
  getPersonById.mockResolvedValue({ wmkf_primaryaffiliation: 'Northwestern University' });
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      verificationSource: 'pubmed',
      institutionMismatch: true,
      affiliation: 'Stanford University',
      affiliationHistory: ['Stanford University', 'Northwestern University'],
      publications: [{ title: 'Current Stanford paper', year: 2025 }],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      affiliation: 'Stanford University',
      email: 'mover@stanford.edu',
      contactEnrichment: {
        email: 'mover@stanford.edu',
        emailSource: 'orcid',
        orcidAffiliation: 'Stanford University',
        identity: { status: 'probable' },
        tierResults: {
          orcid: {
            affiliations: [
              { organization: 'Stanford University', current: true },
              { organization: 'Northwestern University', current: false, endYear: 2023 },
            ],
          },
        },
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(areInstitutionsConsistent).not.toHaveBeenCalled();
  expect(events.at(-1).data.recommended[0]).toMatchObject({
    needsIdentification: false,
    identityStatus: 'probable',
    affiliation: 'Stanford University',
    email: 'mover@stanford.edu',
  });
  expect(upsertByPotentialReviewer).toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
});

test('ORCID back-prop uses only a successful canonical person reread', async () => {
  mockBackPropReviewerOrcidToContact.mockClear();
  upsertByPotentialReviewer.mockResolvedValueOnce({ updated: true });
  getPersonById.mockResolvedValue({
    wmkf_potentialreviewersid: PR,
    wmkf_orcid: '0000-0002-1111-2222',
    wmkf_identitystatus: 'confirmed',
    _wmkf_contact_value: 'CONTACT-CANONICAL',
    wmkf_primaryaffiliation: 'Rec University',
  });
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      orcidId: '0000-0002-9999-9999',
      contactEnrichment: { identity: { status: 'probable', anchors: [{ canonicalKey: 'openalex:A' }] } },
    })),
  }));
  await enrichRecommended(args(), recorder().onEvent);
  expect(mockBackPropReviewerOrcidToContact).toHaveBeenCalledWith(expect.objectContaining({
    reviewer: expect.objectContaining({ wmkf_orcid: '0000-0002-1111-2222' }),
    contactId: 'CONTACT-CANONICAL',
    actingUserSystemId: 'u-1',
  }));
});

test('ORCID back-prop is skipped when the guarded person write abstains', async () => {
  mockBackPropReviewerOrcidToContact.mockClear();
  upsertByPotentialReviewer.mockResolvedValueOnce({ updated: false, reason: 'binding_conflict' });
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      orcidId: '0000-0002-9999-9999',
      contactEnrichment: { identity: { status: 'probable', anchors: [{ canonicalKey: 'openalex:B' }] } },
    })),
  }));
  await enrichRecommended(args(), recorder().onEvent);
  expect(mockBackPropReviewerOrcidToContact).not.toHaveBeenCalled();
});

test('a resolved co-affiliation suppresses the string mismatch instead of creating staff work', async () => {
  areInstitutionsConsistent.mockResolvedValue(true);
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      institutionMismatch: true,
      suggestedInstitution: 'Broad Institute',
      affiliation: 'Massachusetts Institute of Technology',
      publications: [],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      email: 'reviewer@mit.edu',
      contactEnrichment: {
        email: 'reviewer@mit.edu',
        emailSource: 'affiliation',
        identity: { status: 'probable' },
      },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(areInstitutionsConsistent).toHaveBeenCalledWith(
    'Broad Institute',
    'Massachusetts Institute of Technology',
    expect.objectContaining({ signal: expect.anything() }),
  );
  expect(events.at(-1).data.recommended[0]).toMatchObject({
    needsIdentification: false,
    identityStatus: 'probable',
    email: 'reviewer@mit.edu',
    // S400 increment D: the DTO carries the RECONCILED verdict — the cleared
    // contradiction must not leave the stale pre-comparison mismatch flag
    // (and its banner) on a verified card.
    institutionMismatch: false,
  });
  expect(upsertByPotentialReviewer).toHaveBeenCalled();
});

test('a co-affiliation checker error keeps the contradiction gated and emits a retryable progress reason', async () => {
  areInstitutionsConsistent.mockRejectedValue(new Error('OpenAlex unavailable'));
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      institutionMismatch: true,
      suggestedInstitution: 'Broad Institute',
      affiliation: 'Massachusetts Institute of Technology',
      publications: [],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({
      ...c,
      contactEnrichment: { identity: { status: 'probable' } },
    })),
  }));

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(events).toContainEqual({
    event: 'progress',
    data: { message: 'Could not reconcile institution affiliations for Dr. Rec One: OpenAlex unavailable' },
  });
  expect(events.at(-1).data.recommended[0]).toMatchObject({
    identityStatus: 'unresolved',
    identityOutcome: 'comparison_error',
    needsIdentification: true,
    institutionMismatch: true,
  });
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  expect(writeIdentityDecision).not.toHaveBeenCalled();
});

test('a deadline abort during co-affiliation checking remains a terminal timeout', async () => {
  getReviewerTimeBudgetSeconds.mockResolvedValue(0);
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s,
      verified: true,
      institutionMismatch: true,
      suggestedInstitution: 'Broad Institute',
      affiliation: 'Massachusetts Institute of Technology',
      publications: [],
    })),
    unverified: [],
  }));
  areInstitutionsConsistent.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    throw new Error('checker aborted');
  });

  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);

  expect(events.at(-1)).toMatchObject({
    event: 'error',
    data: { timeout: true },
  });
  expect(events.some((event) => event.event === 'complete')).toBe(false);
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
});

test('pipeline throw: resolves (never throws) with one generic terminal error', async () => {
  findApplicantRecommendedByRequest.mockRejectedValue(new Error('dataverse down'));
  const { events, onEvent } = recorder();
  await expect(enrichRecommended(args(), onEvent)).resolves.toBeUndefined();
  expect(events).toEqual([{ event: 'error', data: { message: 'dataverse down' } }]);
});

test('time-budget abort: resolves with the timeout error variant', async () => {
  getReviewerTimeBudgetSeconds.mockResolvedValue(0);
  findApplicantRecommendedByRequest.mockImplementation(
    () => new Promise((_, reject) => setTimeout(() => reject(new Error('aborted mid-flight')), 25)),
  );
  const { events, onEvent } = recorder();
  await expect(enrichRecommended(args(), onEvent)).resolves.toBeUndefined();
  expect(events).toHaveLength(1);
  expect(events[0].event).toBe('error');
  expect(events[0].data.timeout).toBe(true);
  expect(events[0].data.message).toMatch(/time budget/);
});

test('an interrupted institution comparison is recorded as such even when no identity was matched', async () => {
  areInstitutionsConsistent.mockRejectedValue(new Error('OpenAlex unavailable'));
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s, verified: true, institutionMismatch: true,
      suggestedInstitution: 'Broad Institute', affiliation: 'Massachusetts Institute of Technology', publications: [],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({ ...c, contactEnrichment: { identity: { status: 'unresolved' } } })),
  }));
  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(events.at(-1).data.recommended[0]).toMatchObject({
    identityStatus: 'unresolved', identityOutcome: 'comparison_error',
  });
});

test.each(['probable', 'unresolved'])('an institution concern carried with no decided comparison is recorded as flagged (resolver verdict %s)', async (verdict) => {
  // No institutions to compare this run: the flag is carried, nothing is decided.
  verifyClaudeSuggestions.mockImplementation(async (suggestions) => ({
    verified: suggestions.map((s) => ({
      ...s, verified: true, institutionMismatch: true, suggestedInstitution: null, affiliation: null, publications: [],
    })),
    unverified: [],
  }));
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => ({ ...c, affiliation: null, contactEnrichment: { identity: { status: verdict } } })),
  }));
  const { events, onEvent } = recorder();
  await enrichRecommended(args(), onEvent);
  expect(events.at(-1).data.recommended[0]).toMatchObject({
    identityStatus: 'unresolved', identityOutcome: 'institution_flagged',
  });
});

test('hands shadow comparison inputs to the runtime only after the complete event', async () => {
  // eslint-disable-next-line global-require
  const { attachIdentityShadowInput } = jest.requireActual('../../lib/services/reviewer-identity-runtime');
  const order = [];
  enrichCandidates.mockImplementation(async (candidates) => ({
    enriched: candidates.map((c) => {
      const out = { ...c, contactEnrichment: { identity: { status: 'probable' } } };
      attachIdentityShadowInput(out, { name: c.name }, { status: 'unresolved' });
      return out;
    }),
  }));
  keepAlive.mockImplementation(async () => { order.push('keepAlive'); });
  await enrichRecommended(args(), ({ event }) => { if (event === 'complete') order.push('complete'); });
  expect(order).toEqual(['complete', 'keepAlive']);
  expect(runEnrichmentShadowComparisons).toHaveBeenCalledWith([
    { suggestion: { name: 'Dr. Rec One' }, legacyResult: { status: 'unresolved' } },
  ]);
});

test('does not schedule shadow work when no enrichment result carries an input', async () => {
  await enrichRecommended(args(), () => {});
  expect(keepAlive).not.toHaveBeenCalled();
  expect(runEnrichmentShadowComparisons).not.toHaveBeenCalled();
});

test('synthetic Find persists the citation after pruning and an empty verified retry', async () => {
  const { resolveReviewerBindCapability } = require('../../lib/services/test-requests/synthetic-reviewer-capability');
  const { pruneCandidateForRoster } = require('../../shared/utils/reviewer-roster-projection');
  const { withDalContext } = require('../../lib/dataverse/core/context');
  const original = process.env;
  process.env = { ...original, J27_REVIEWER_EVIDENCE: 'on', VERCEL_ENV: 'development',
    DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };
  try {
    const person = { wmkf_potentialreviewersid: PR, wmkf_name: 'Test Reviewer', statecode: 0 };
    const synthetic = { kind: 'synthetic', person, requestState: { kind: 'synthetic', runId: REQ } };
    const paper = { title: 'Test paper', year: 2025, authors: ['Test Reviewer'], pmid: '345' };
    verifyClaudeSuggestions.mockImplementationOnce(async rows => ({
      verified: rows.map(r => ({ ...r, verified: true, publications: [paper] })), unverified: [],
    }));
    for (let i = 0; i < 2; i++) {
      resolveReviewerBindCapability.mockResolvedValueOnce(synthetic).mockResolvedValueOnce(synthetic);
      pruneCandidateForRoster.mockImplementationOnce(({ name, suggestionId }) => ({ name, suggestionId }));
      await withDalContext('test-archive', () => enrichRecommended(args(), recorder().onEvent));
      const row = recordSurfaced.mock.calls[i][1][0];
      expect(row.scientificCitations).toMatchObject({
        reviewerId: PR, suggestionId: SUG, works: [{ title: paper.title, workId: 'pmid:345' }],
      });
      if (i === 0) findCandidateBySuggestion.mockResolvedValueOnce({ ...row, rosterUpdatedAt: 'v1' });
    }
    expect(recordSurfaced.mock.calls[1][2].expectedUpdatedAt).toBe('v1');
  } finally {
    process.env = original;
  }
});

jest.mock('../../lib/services/workbench/reviewer-scientific-evidence', () => ({
  ...jest.requireActual('../../lib/services/workbench/reviewer-scientific-evidence'),
  staffCitationScope: jest.fn(),
  preserveFindCitations: jest.fn().mockResolvedValue(null),
}));

test.each(['saved', 'stale', 'write failed'])('J27 preserved coauthor retry respects the roster and conflict write (%s)', async outcome => {
  const { staffCitationScope, preserveFindCitations } = require('../../lib/services/workbench/reviewer-scientific-evidence');
  const { DiscoveryService } = require('../../lib/services/discovery-service');
  const { deriveProposalAuthorNames } = require('../../lib/utils/proposal-authors');
  const receipt = { confirmationId: 'confirm-1', source: 'staff_confirmed' };
  const existing = { suggestionId: SUG, potentialReviewerId: PR, name: 'Dr. Rec One',
    email: 'staff-confirmed@example.edu', identityStatus: 'probable', rosterStatus: 'active',
    pdIdentityConfirmed: true, pdIdentityConfirmationId: 'confirm-1', staffIdentityConfirmation: receipt,
    scientificCitations: { works: [] }, coauthorCheckStatus: 'incomplete', hasCoauthorCOI: false };
  findCandidateBySuggestion.mockResolvedValue(existing);
  getPersonById.mockResolvedValue({ wmkf_name: existing.name, wmkf_primaryaffiliation: 'Rec University' });
  const prior = process.env.J27_PEER_REVIEW_PILOT;
  try {
    process.env.J27_PEER_REVIEW_PILOT = 'test';
    staffCitationScope.mockResolvedValueOnce({ cycle: 'J27', staff: 'sandbox' });
    const { events, onEvent } = recorder();
    await enrichRecommended(args({ analysisResult: undefined }), onEvent);
    expect(events.at(-1).event).toBe('complete');
    expect(ClaudeReviewerService.analyzeProposal).not.toHaveBeenCalled();
    expect(DiscoveryService.checkCoauthorshipsForCandidates).not.toHaveBeenCalled();
    expect(setMatchReason).not.toHaveBeenCalled();
    if (outcome === 'stale') recordSurfaced.mockResolvedValueOnce(0);
    if (outcome === 'write failed') setMatchReason.mockRejectedValueOnce(new Error('unavailable'));
    preserveFindCitations.mockClear();
    staffCitationScope.mockResolvedValueOnce({ cycle: 'J27', staff: 'sandbox' });
    deriveProposalAuthorNames.mockReturnValueOnce(['Dr. PI']);
    DiscoveryService.checkCoauthorshipsForCandidates.mockImplementationOnce(async ([c]) =>
      [{ ...c, coauthorCheckStatus: 'complete', hasCoauthorCOI: true }]);
    const retry = recorder();
    await enrichRecommended(args(), retry.onEvent);
    if (outcome === 'stale') expect(setMatchReason).not.toHaveBeenCalled();
    else expect(setMatchReason).toHaveBeenCalledWith(SUG, expect.stringContaining('Coauthor COI'), { actingUserSystemId: 'u-1' });
    expect(retry.events.at(-1).event).toBe(outcome === 'write failed' ? 'error' : 'complete');
    expect(preserveFindCitations).toHaveBeenCalledTimes(1);
    expect(verifyClaudeSuggestions).not.toHaveBeenCalled();
    expect(enrichCandidates).not.toHaveBeenCalled();
    expect(recordSurfaced).toHaveBeenCalledWith(REQ, [expect.objectContaining({
      coauthorCheckStatus: 'complete', hasCoauthorCOI: true, staffIdentityConfirmation: receipt,
      email: existing.email, scientificCitations: existing.scientificCitations,
    })], expect.anything());
  } finally {
    if (prior === undefined) delete process.env.J27_PEER_REVIEW_PILOT;
    else process.env.J27_PEER_REVIEW_PILOT = prior;
  }
});
