/**
 * @jest-environment node
 *
 * lib/services/workbench/applicant-reviewers-service — logic-level tests
 * (adapters mocked), Stage 4 series A extraction. Pins the branches the
 * route-level characterization can't reach cheaply: slot dedupe, per-slot
 * partial failure (recommendedFailed/recommendedComplete), extraction
 * failure isolation, and the 404 typed error.
 */

const getById = jest.fn();
jest.mock('../../lib/dataverse/adapters/grant-request.js', () => ({
  getById: (...a) => getById(...a),
}));

// Grant Cycle link helpers: real strings and the real row reader, without the
// restriction context the adapter-mocked service never establishes.
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle.js', () => ({
  linkedCycleExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  linkedCycleCode: (row) => {
    const code = row?.wmkf_GrantCycle?.wmkf_cyclecode;
    return typeof code === 'string' && /^[JD]\d{2}$/.test(code) ? code : null;
  },
}));

const ensureApplicantRecommended = jest.fn();
const findApplicantRecommendedByRequest = jest.fn(async () => []);
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  ensureApplicantRecommended: (...a) => ensureApplicantRecommended(...a),
  findApplicantRecommendedByRequest: (...a) => findApplicantRecommendedByRequest(...a),
}));

const extractExcludedReviewers = jest.fn();
jest.mock('../../lib/services/reviewer-exclusion-parser', () => ({
  extractExcludedReviewers: (...a) => extractExcludedReviewers(...a),
}));

const loadApplicantKnownReviewer = jest.fn();
const loadApplicantKnownReviewerContext = jest.fn();
jest.mock('../../lib/services/workbench/applicant-known-reviewer-service', () => ({
  loadApplicantKnownReviewerContext: (...a) => loadApplicantKnownReviewerContext(...a),
}));

const resolveReviewerBindCapability = jest.fn();
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability.js', () => ({
  resolveReviewerBindCapability: (...a) => resolveReviewerBindCapability(...a),
}));

const loadModelOverrides = jest.fn(async () => {});
jest.mock('../../lib/services/model-override-loader', () => ({
  loadModelOverrides: (...a) => loadModelOverrides(...a),
}));

import { applicantListedFromSuggestionRow, ingestApplicantReviewers } from '../../lib/services/workbench/applicant-reviewers-service';
import { ServiceHttpError } from '../../lib/services/service-http-error';

const REQ = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const P1 = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const P2 = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

const baseRequest = (over = {}) => ({
  akoya_requestid: REQ,
  akoya_requestnum: '1002788',
  akoya_title: 'Engineered gene circuits',
  wmkf_meetingdate: null,
  wmkf_excludedreviewers: null,
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  loadApplicantKnownReviewerContext.mockImplementation(async (...a) => ({ applicantKnownReviewer: await loadApplicantKnownReviewer(...a) }));
  getById.mockResolvedValue(baseRequest());
  ensureApplicantRecommended.mockResolvedValue({ id: 'sug-1', created: true, skippedExcluded: false });
  extractExcludedReviewers.mockResolvedValue({ names: [], substantive: false, parseFailed: false });
  loadApplicantKnownReviewer.mockImplementation(async (personId) => ({
    status: 'known',
    code: null,
    potentialReviewerId: personId,
    name: 'Known Reviewer',
    email: 'known@example.edu',
    emailSource: null,
    emailReadiness: { action: 'quick_check', level: 'low', reason: 'Check' },
  }));
  resolveReviewerBindCapability.mockResolvedValue({ kind: 'ordinary' });
});

const args = { requestId: REQ, actingUserSystemId: 'u-1', userProfileId: 7 };

test('unresolvable request → ServiceHttpError 404 with the historical message', async () => {
  getById.mockRejectedValue(new Error('not found'));
  await expect(ingestApplicantReviewers(args)).rejects.toMatchObject({
    httpStatus: 404,
    message: `No request found for ${REQ}`,
  });
  await expect(ingestApplicantReviewers(args)).rejects.toBeInstanceOf(ServiceHttpError);
});

test('does NOT warm model overrides itself — warming is the shell\'s job (check:model-override-warming contract; the endpoint test pins the once-only route-level call)', async () => {
  getById.mockResolvedValue(baseRequest({ wmkf_excludedreviewers: 'Mya Breitbart' }));
  extractExcludedReviewers.mockResolvedValue({ names: [{ name: 'Mya Breitbart', affiliation: null }], substantive: true, parseFailed: false });
  await ingestApplicantReviewers(args);
  expect(loadModelOverrides).not.toHaveBeenCalled();
});

test('dedupes the same person across slots (single response entry, slotsPopulated counts distinct)', async () => {
  getById.mockResolvedValue(baseRequest({
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
    _wmkf_potentialreviewer2_value: P1, // duplicate person
    _wmkf_potentialreviewer3_value: '00000000-0000-0000-0000-000000000000', // zero GUID skipped
    _wmkf_potentialreviewer4_value: P2,
    _wmkf_potentialreviewer4_value_formatted: 'Dr. Two',
  }));
  const body = await ingestApplicantReviewers(args);
  expect(ensureApplicantRecommended).toHaveBeenCalledTimes(2);
  expect(body.recommended.map((r) => r.slot)).toEqual([1, 4]);
  expect(body.slotsPopulated).toBe(2);
  expect(body.recommendedCreated).toBe(2);
  expect(body.recommendedComplete).toBe(true);
  expect(body.knownLookupComplete).toBe(true);
});

test('a staff-removed applicant-named person is reported as staffRemoved, not as a recommendation', async () => {
  getById.mockResolvedValue(baseRequest({
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
    _wmkf_potentialreviewer2_value: P2,
    _wmkf_potentialreviewer2_value_formatted: 'Dr. Two',
  }));
  ensureApplicantRecommended
    .mockResolvedValueOnce({ id: 'sug-1', created: false, selected: false, skippedStaffRemoved: true })
    .mockResolvedValueOnce({ id: 'sug-2', created: true, skippedExcluded: false });
  const body = await ingestApplicantReviewers(args);
  expect(body.recommended.map((r) => r.potentialReviewerId)).toEqual([P2]);
  expect(body.staffRemoved).toEqual([{ slot: 1, potentialReviewerId: P1, name: 'Dr. One', suggestionId: 'sug-1' }]);
  expect(body.slotsPopulated).toBe(2);
  expect(body.recommendedComplete).toBe(true);
  expect(body.recommendedFailed).toBeUndefined();
});

test('every slot staff-removed: no recommendations, complete, and staffRemoved lists them', async () => {
  getById.mockResolvedValue(baseRequest({ _wmkf_potentialreviewer1_value: P1, _wmkf_potentialreviewer1_value_formatted: 'Dr. One' }));
  ensureApplicantRecommended.mockResolvedValueOnce({ id: 'sug-1', created: false, selected: false, skippedStaffRemoved: true });
  const body = await ingestApplicantReviewers(args);
  expect(body.recommended).toEqual([]);
  expect(body.staffRemoved).toHaveLength(1);
  expect(body.recommendedComplete).toBe(true);
  expect(body.errors || []).toHaveLength(0);
});

test('per-slot failure is partial: failed slot lands in recommendedFailed/errors, others still materialize', async () => {
  getById.mockResolvedValue(baseRequest({
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
    _wmkf_potentialreviewer2_value: P2,
    _wmkf_potentialreviewer2_value_formatted: 'Dr. Two',
  }));
  ensureApplicantRecommended
    .mockRejectedValueOnce(new Error('junction write failed'))
    .mockResolvedValueOnce({ id: 'sug-2', created: true, skippedExcluded: false });
  const body = await ingestApplicantReviewers(args);
  expect(body.recommended).toHaveLength(1);
  expect(body.recommended[0].potentialReviewerId).toBe(P2);
  expect(body.recommendedFailed).toEqual([
    { slot: 1, potentialReviewerId: P1, name: 'Dr. One', error: 'junction write failed' },
  ]);
  expect(body.recommendedComplete).toBe(false);
  expect(body.slotsPopulated).toBe(2);
  expect(body.errors).toHaveLength(1);
});

test('exact-person hydration failure does not recast a successful materialization as failed', async () => {
  getById.mockResolvedValue(baseRequest({
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
  }));
  loadApplicantKnownReviewer.mockResolvedValue({
    status: 'unavailable',
    code: 'person_unavailable',
    potentialReviewerId: P1,
  });
  const body = await ingestApplicantReviewers(args);
  expect(body.recommended).toHaveLength(1);
  expect(body.recommendedComplete).toBe(true);
  expect(body.recommendedFailed).toBeUndefined();
  expect(body.knownLookupComplete).toBe(false);
  expect(body.knownLookupFailed).toEqual([{
    slot: 1,
    potentialReviewerId: P1,
    suggestionId: 'sug-1',
    code: 'person_unavailable',
  }]);
});

test('extraction failure never blocks recommended ingestion (excludedParseFailed + stage error)', async () => {
  getById.mockResolvedValue(baseRequest({
    _wmkf_potentialreviewer1_value: P1,
    wmkf_excludedreviewers: 'some text',
  }));
  extractExcludedReviewers.mockRejectedValue(new Error('llm down'));
  const body = await ingestApplicantReviewers(args);
  expect(body.recommended).toHaveLength(1);
  expect(body.excludedParseFailed).toBe(true);
  expect(body.excluded).toEqual([]);
  expect(body.excludedRaw).toBe('some text');
  expect(body.errors).toEqual([{ stage: 'excluded-extraction', error: 'llm down' }]);
});

test('slot materializations run concurrently — every populated slot is dispatched before any resolves (increment D, S399)', async () => {
  getById.mockResolvedValue(baseRequest({
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
    _wmkf_potentialreviewer2_value: P2,
    _wmkf_potentialreviewer2_value_formatted: 'Dr. Two',
  }));
  let inFlight = 0;
  let maxInFlight = 0;
  ensureApplicantRecommended.mockImplementation(async () => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setImmediate(resolve));
    inFlight -= 1;
    return { id: 'sug-1', created: true, skippedExcluded: false };
  });
  await ingestApplicantReviewers(args);
  expect(maxInFlight).toBe(2);
});

test('response slot ordering is preserved even when a later slot resolves first', async () => {
  getById.mockResolvedValue(baseRequest({
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
    _wmkf_potentialreviewer2_value: P2,
    _wmkf_potentialreviewer2_value_formatted: 'Dr. Two',
  }));
  let resolveSlot1;
  ensureApplicantRecommended
    .mockImplementationOnce(() => new Promise((resolve) => {
      resolveSlot1 = () => resolve({ id: 'sug-1', created: true, skippedExcluded: false });
    }))
    .mockImplementationOnce(async () => {
      // Slot 2 resolves immediately, then releases slot 1.
      setImmediate(() => resolveSlot1());
      return { id: 'sug-2', created: true, skippedExcluded: false };
    });
  const body = await ingestApplicantReviewers(args);
  expect(body.recommended.map((r) => r.slot)).toEqual([1, 2]);
  expect(body.recommended.map((r) => r.suggestionId)).toEqual(['sug-1', 'sug-2']);
});

test('passes acting user + request-derived label/cycle/programArea to the adapter', async () => {
  getById.mockResolvedValue(baseRequest({
    wmkf_meetingdate: '2026-06-01',
    wmkf_GrantCycle: { wmkf_cyclecode: 'J26' },
    _wmkf_programareaserved_value_formatted: 'Science',
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
  }));
  await ingestApplicantReviewers(args);
  expect(ensureApplicantRecommended).toHaveBeenCalledWith({
    potentialReviewerId: P1,
    requestId: REQ,
    suggestionLabel: 'Engineered gene circuits — Dr. One',
    grantCycleCode: 'J26',
    programArea: 'Science',
    matchReason: 'Recommended by applicant.',
  }, { actingUserSystemId: 'u-1', allowInactiveOrdinary: true });
  expect(getById).toHaveBeenCalledWith(REQ, expect.objectContaining({
    expand: 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  }));
  expect(getById.mock.calls[0][1].select.split(',')).not.toContain('wmkf_meetingdate');
});

test('a June meeting date without a Grant Cycle link stamps no cycle', async () => {
  getById.mockResolvedValue(baseRequest({
    wmkf_meetingdate: '2026-06-01',
    _wmkf_potentialreviewer1_value: P1,
    _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
  }));
  const body = await ingestApplicantReviewers(args);
  // The response carries no cycle code; no screen reads one (§3.6).
  expect(body).not.toHaveProperty('cycleCode');
  expect(ensureApplicantRecommended.mock.calls[0][0].grantCycleCode).toBeNull();
});

test('Factory display hint is emitted on the recommendation only after scoped hydration verifies it', async () => {
  getById.mockResolvedValue(baseRequest({ _wmkf_potentialreviewer1_value: P1 }));
  loadApplicantKnownReviewerContext.mockResolvedValueOnce({
    applicantKnownReviewer: { status: 'known', potentialReviewerId: P1 }, factoryTestReviewer: true,
  });
  const result = await ingestApplicantReviewers(args);
  expect(result.recommended[0]).toMatchObject({ factoryTestReviewer: true });
  expect(loadApplicantKnownReviewerContext).toHaveBeenCalledWith(P1, REQ);
  expect(result.recommended[0].applicantKnownReviewer.factoryTestReviewer).toBeUndefined();
});

describe('existing applicant-recommended rows (J27 intake: slots empty)', () => {
  afterEach(() => { findApplicantRecommendedByRequest.mockReset(); findApplicantRecommendedByRequest.mockResolvedValue([]); });
  const P3 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const row = (over = {}) => ({
    wmkf_appreviewersuggestionid: 'row-1',
    _wmkf_potentialreviewer_value: P3,
    _wmkf_potentialreviewer_value_formatted: 'Dr. Three',
    wmkf_selected: false,
    wmkf_applicantdisposition: 100000000,
    ...over,
  });

  test('lists row-only recommendations read-only, with no repair write', async () => {
    findApplicantRecommendedByRequest.mockResolvedValue([row()]);
    const body = await ingestApplicantReviewers(args);
    expect(findApplicantRecommendedByRequest).toHaveBeenCalledWith(REQ);
    expect(ensureApplicantRecommended).not.toHaveBeenCalled();
    expect(body.recommended).toHaveLength(1);
    expect(body.recommended[0]).toMatchObject({
      slot: null,
      potentialReviewerId: P3,
      name: 'Dr. Three',
      suggestionId: 'row-1',
      created: false,
      skippedExcluded: false,
      handled: false,
    });
    expect(body.recommended[0].applicantKnownReviewer).toMatchObject({ status: 'known' });
    expect(body.slotsPopulated).toBe(0);
    expect(body.recommendedComplete).toBe(true);
    expect(body.applicantRowsReadFailed).toBe(false);
  });

  test('does not duplicate a person already emitted from a slot', async () => {
    getById.mockResolvedValue(baseRequest({
      _wmkf_potentialreviewer1_value: P1,
      _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
    }));
    findApplicantRecommendedByRequest.mockResolvedValue([
      row({ wmkf_appreviewersuggestionid: 'sug-1', _wmkf_potentialreviewer_value: P1 }),
      row(),
    ]);
    const body = await ingestApplicantReviewers(args);
    expect(body.recommended.map((r) => r.potentialReviewerId)).toEqual([P1, P3]);
    expect(body.recommended.map((r) => r.slot)).toEqual([1, null]);
  });

  test('a slot whose ensure write failed is recovered from its persisted row', async () => {
    getById.mockResolvedValue(baseRequest({
      _wmkf_potentialreviewer1_value: P1,
      _wmkf_potentialreviewer1_value_formatted: 'Dr. One',
    }));
    ensureApplicantRecommended.mockRejectedValueOnce(new Error('PATCH 412'));
    findApplicantRecommendedByRequest.mockResolvedValue([
      row({ wmkf_appreviewersuggestionid: 'sug-p1', _wmkf_potentialreviewer_value: P1 }),
    ]);
    const body = await ingestApplicantReviewers(args);
    expect(body.recommended).toHaveLength(1);
    expect(body.recommended[0]).toMatchObject({ potentialReviewerId: P1, suggestionId: 'sug-p1', slot: null });
    expect(body.recommendedFailed).toBeUndefined();
    expect(body.recommendedComplete).toBe(true);
    expect(body.errors).toEqual([expect.objectContaining({ potentialReviewerId: P1, error: 'PATCH 412' })]);
  });

  test('a failed row read is reported, never an empty list', async () => {
    findApplicantRecommendedByRequest.mockRejectedValue(new Error('Dataverse 503'));
    const body = await ingestApplicantReviewers(args);
    expect(body.recommended).toEqual([]);
    expect(body.applicantRowsReadFailed).toBe(true);
    expect(body.recommendedComplete).toBe(false);
    expect(body.errors).toEqual([{ stage: 'applicant-rows', error: 'Dataverse 503' }]);
  });

  test('a row with no linked person is reported as a lookup failure', async () => {
    findApplicantRecommendedByRequest.mockResolvedValue([row({ _wmkf_potentialreviewer_value: null })]);
    const body = await ingestApplicantReviewers(args);
    expect(body.recommended).toEqual([]);
    expect(body.knownLookupComplete).toBe(false);
    expect(body.knownLookupFailed).toEqual([
      { slot: null, potentialReviewerId: null, suggestionId: 'row-1', code: 'person_unavailable' },
    ]);
  });
});

describe('applicant-listed details (display only)', () => {
  afterEach(() => { findApplicantRecommendedByRequest.mockReset(); findApplicantRecommendedByRequest.mockResolvedValue([]); });
  const P3 = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const listedRow = (over = {}) => ({
    wmkf_appreviewersuggestionid: 'row-1',
    _wmkf_potentialreviewer_value: P3,
    _wmkf_potentialreviewer_value_formatted: 'Dr. Three',
    wmkf_selected: false,
    wmkf_applicantdisposition: 100000000,
    wmkf_revieweremail: '  three@stanford.edu ',
    wmkf_revieweraffiliation: 'Stanford University',
    wmkf_notes: 'Staff note that must not be shown as the applicant\'s field',
    ...over,
  });

  test('attaches the applicant-typed email and institution to a row-only recommendation', async () => {
    findApplicantRecommendedByRequest.mockResolvedValue([listedRow()]);
    const body = await ingestApplicantReviewers(args);
    expect(body.recommended[0].applicantListed).toEqual({ email: 'three@stanford.edu', institution: 'Stanford University' });
    expect(JSON.stringify(body.recommended[0].applicantListed)).not.toContain('Staff note');
  });

  // `applicantAddressBinding` is recomputed on every load from the fresh linked
  // record: the applicant's listed address is the stored address right now.
  describe('applicant address binding', () => {
    const known = (over = {}) => ({
      applicantKnownReviewer: { status: 'known', potentialReviewerId: P3, email: 'three@stanford.edu', addressConflictPending: false, ...over },
    });
    afterEach(() => { loadApplicantKnownReviewerContext.mockReset(); });

    test('is set when the listed address equals the stored address on a usable record', async () => {
      findApplicantRecommendedByRequest.mockResolvedValue([listedRow({ wmkf_revieweremail: ' Three@Stanford.edu ' })]);
      loadApplicantKnownReviewerContext.mockResolvedValue(known({ email: 'THREE@stanford.edu ' }));
      const body = await ingestApplicantReviewers(args);
      expect(body.recommended[0].applicantAddressBinding).toEqual({ potentialReviewerId: P3, email: 'three@stanford.edu' });
    });

    test.each([
      ['the stored address differs', known({ email: 'other@stanford.edu' }), {}],
      ['the record has a pending address conflict', known({ addressConflictPending: true }), {}],
      ['the record is unavailable', known({ status: 'unavailable' }), {}],
      ['the applicant listed no address', known(), { wmkf_revieweremail: null }],
      ['the reviewer has already responded', known(), { wmkf_accepted: true, wmkf_invited: true }],
    ])('is not set when %s', async (_label, context, rowOver) => {
      findApplicantRecommendedByRequest.mockResolvedValue([listedRow(rowOver)]);
      loadApplicantKnownReviewerContext.mockResolvedValue(context);
      const body = await ingestApplicantReviewers(args);
      expect(body.recommended[0]?.applicantAddressBinding).toBeUndefined();
    });
  });

  test('attaches to a slot-materialized recommendation through its suggestion id', async () => {
    getById.mockResolvedValue(baseRequest({ _wmkf_potentialreviewer1_value: P1 }));
    ensureApplicantRecommended.mockResolvedValue({ id: 'slot-row', created: false, skippedExcluded: false });
    findApplicantRecommendedByRequest.mockResolvedValue([
      listedRow({ wmkf_appreviewersuggestionid: 'slot-row', _wmkf_potentialreviewer_value: P1 }),
    ]);
    const body = await ingestApplicantReviewers(args);
    expect(body.recommended).toHaveLength(1);
    expect(body.recommended[0]).toMatchObject({ slot: 1, suggestionId: 'slot-row' });
    expect(body.recommended[0].applicantListed).toEqual({ email: 'three@stanford.edu', institution: 'Stanford University' });
  });

  test.each([
    ['accepted', { wmkf_accepted: true }],
    ['declined', { wmkf_declined: true }],
    ['responded', { wmkf_responsereceivedat: '2026-11-01T00:00:00Z' }],
    ['review received', { wmkf_reviewreceivedat: '2026-11-02T00:00:00Z' }],
  ])('omits values once the reviewer has %s (they may be the reviewer\'s own edits)', async (_label, over) => {
    findApplicantRecommendedByRequest.mockResolvedValue([listedRow(over)]);
    const body = await ingestApplicantReviewers(args);
    expect(body.recommended[0]?.applicantListed).toBeUndefined();
  });

  test('omits the field entirely when the row carries neither value', () => {
    expect(applicantListedFromSuggestionRow(listedRow({ wmkf_revieweremail: ' ', wmkf_revieweraffiliation: null }))).toBeNull();
    expect(applicantListedFromSuggestionRow(listedRow({ wmkf_revieweremail: null }))).toEqual({ email: null, institution: 'Stanford University' });
    expect(applicantListedFromSuggestionRow(null)).toBeNull();
  });
});

test.each(['J27', 'D26'])('Find evidence display follows the linked cycle for %s Factory recommendations', async cycle => {
  const original = process.env;
  process.env = { ...original, J27_REVIEWER_EVIDENCE: 'on' };
  try {
    getById.mockResolvedValue(baseRequest({ _wmkf_potentialreviewer1_value: P1, wmkf_GrantCycle: { wmkf_cyclecode: cycle } }));
    loadApplicantKnownReviewerContext.mockResolvedValueOnce({
      applicantKnownReviewer: { status: 'known', potentialReviewerId: P1 }, factoryTestReviewer: true,
    });
    const result = await ingestApplicantReviewers(args);
    expect(result.recommended[0].showScientificEvidence).toBe(cycle === 'J27' ? true : undefined);
  } finally {
    process.env = original;
  }
});
