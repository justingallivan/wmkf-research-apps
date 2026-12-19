/**
 * 6c-ii Stage A, plan "Read-side fan-out of the marker" -- Workbench Reviews
 * tab DTO. A person row shown with its own identity emits a derived
 * `isSyntheticReviewer` boolean, never the raw field, gated exactly like
 * `testRequestVisibilityDto`: absent while SYNTHETIC_REVIEWER_ISOLATION is
 * off (byte-for-byte compatible with today's shape), present (true/false)
 * once on.
 *
 * @jest-environment node
 */

const updateLifecycle = jest.fn(async () => {});
const findByRequest = jest.fn();
const findEndedAfterAcceptanceByRequest = jest.fn();
const findAcceptedByPD = jest.fn();
const findAcceptedByCycle = jest.fn();
jest.mock('../../lib/services/workbench/program-scope-service.js', () => ({
  resolveWorkbenchProgramScope: jest.fn(async () => ({
    programs: [{ programId: '11111111-1111-4111-8111-111111111111', name: 'Research' }],
    defaultProgramId: '11111111-1111-4111-8111-111111111111',
    programId: '11111111-1111-4111-8111-111111111111',
    programName: 'Research',
  })),
}));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  updateLifecycle: (...a) => updateLifecycle(...a),
  findByRequest: (...a) => findByRequest(...a),
  findEndedAfterAcceptanceByRequest: async (...a) => (await findEndedAfterAcceptanceByRequest(...a)) || [],
  findAcceptedByPD: (...a) => findAcceptedByPD(...a),
  findAcceptedByCycle: (...a) => findAcceptedByCycle(...a),
  DECLINE_REASON_BY_VALUE: {},
  RESPONSE_TYPE_BY_VALUE: {},
  HONORARIUM_ELIGIBILITY_BY_VALUE: {},
}));
const getRequestById = jest.fn();
// Grant Cycle link helpers: real strings and the real row reader, without the
// restriction context the adapter-mocked service never establishes.
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  linkedCycleBoardDateExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode,wmkf_meetingdate)',
  linkedCycleCode: (row) => {
    const code = row?.wmkf_GrantCycle?.wmkf_cyclecode;
    return typeof code === 'string' && /^[JD]\d{2}$/.test(code) ? code : null;
  },
  linkedCycleBoardDate: (row) => {
    const cycle = row?.wmkf_GrantCycle;
    return typeof cycle?.wmkf_cyclecode === 'string' && /^[JD]\d{2}$/.test(cycle.wmkf_cyclecode)
      && typeof cycle.wmkf_meetingdate === 'string' && cycle.wmkf_meetingdate.trim() !== ''
      ? cycle.wmkf_meetingdate : null;
  },
}));
const mockQueryAccounts = jest.fn(async () => ({ records: [] }));
jest.mock('../../lib/dataverse/adapters/account', () => ({ queryAccounts: (...a) => mockQueryAccounts(...a) }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  getById: (...a) => getRequestById(...a),
  queryRequests: jest.fn(async () => ({ records: [] })),
}));
const queryReviewers = jest.fn(async () => ({ records: [] }));
jest.mock('../../lib/dataverse/adapters/potential-reviewer', () => ({
  queryReviewers: (...a) => queryReviewers(...a),
}));
jest.mock('../../lib/services/program-director-resolver', () => ({
  resolveByEmail: jest.fn(),
}));
jest.mock('../../lib/services/review-answers', () => ({
  fetchAnswersBySuggestion: jest.fn(async () => ({})),
}));
jest.mock('../../lib/external/review-answer-snapshot', () => ({
  ratingsFromAnswers: jest.fn(() => ({ riskLevel: null, overallAssessment: null })),
}));
jest.mock('../../lib/external/review-question-fetcher', () => ({
  getActiveQuestionSet: jest.fn(async () => []),
}));
jest.mock('../../lib/services/review-synthesis-job-service', () => ({
  getReviewSynthesisJobState: jest.fn(async () => ({
    current: false, status: 'not_started', mode: null, runId: null, attempts: 0,
    lastError: null, createdAt: null, updatedAt: null, startedAt: null,
    completedAt: null, currentRunId: null, currentCompletedAt: null,
  })),
}));
jest.mock('@vercel/postgres', () => ({ sql: () => { throw new Error('no SQL expected'); } }));

const REQ = '11111111-1111-4111-8111-111111111111';
const SUG = '22222222-2222-4222-8222-222222222222';
const PERSON = 'person-1';

let getReviewers;
let getWriteupRoster;
beforeAll(async () => {
  ({ getReviewers, getWriteupRoster } = await import('../../lib/services/review-manager/reviewers-service'));
});

beforeEach(() => {
  jest.clearAllMocks();
  delete process.env.SYNTHETIC_REVIEWER_ISOLATION;
  getRequestById.mockResolvedValue({
    akoya_requestid: REQ,
    akoya_requestnum: 'R-1001',
    akoya_title: 'T',
    _wmkf_grantprogram_value: '11111111-1111-4111-8111-111111111111',
    wmkf_meetingdate: null,
    wmkf_reviewduedate: null,
  });
  findByRequest.mockResolvedValue([{
    wmkf_appreviewersuggestionid: SUG,
    _wmkf_request_value: REQ,
    _wmkf_potentialreviewer_value: PERSON,
    wmkf_accepted: true,
  }]);
});

afterEach(() => { delete process.env.SYNTHETIC_REVIEWER_ISOLATION; });

test('switch OFF: no isSyntheticReviewer key at all, and no marker named in the person select', async () => {
  queryReviewers.mockResolvedValueOnce({ records: [{ wmkf_potentialreviewersid: PERSON, wmkf_name: 'Ada' }] });
  const out = await getReviewers({ proposalId: REQ, azureEmail: 'pd@wmkeck.org' });
  expect(out.proposals[0].reviewers[0]).not.toHaveProperty('isSyntheticReviewer');
  const [options] = queryReviewers.mock.calls[0];
  expect(options.select).not.toMatch(/wmkf_issyntheticreviewer/);
});

test('switch ON: emits derived isSyntheticReviewer=true for a marker-true person, never the raw field', async () => {
  process.env.SYNTHETIC_REVIEWER_ISOLATION = 'on';
  queryReviewers.mockResolvedValueOnce({
    records: [{ wmkf_potentialreviewersid: PERSON, wmkf_name: 'TEST · Ada', wmkf_issyntheticreviewer: true }],
  });
  const out = await getReviewers({ proposalId: REQ, azureEmail: 'pd@wmkeck.org' });
  expect(out.proposals[0].reviewers[0].isSyntheticReviewer).toBe(true);
  expect(out.proposals[0].reviewers[0]).not.toHaveProperty('wmkf_issyntheticreviewer');
});

test('switch ON: emits isSyntheticReviewer=false for an ordinary person', async () => {
  process.env.SYNTHETIC_REVIEWER_ISOLATION = 'on';
  queryReviewers.mockResolvedValueOnce({
    records: [{ wmkf_potentialreviewersid: PERSON, wmkf_name: 'Ada', wmkf_issyntheticreviewer: false }],
  });
  const out = await getReviewers({ proposalId: REQ, azureEmail: 'pd@wmkeck.org' });
  expect(out.proposals[0].reviewers[0].isSyntheticReviewer).toBe(false);
});

// P3 (Opus round 1): the other person projections in this file (the
// Pre-RP writeup roster, ~606) get the same derived field.
test('getWriteupRoster: switch ON emits isSyntheticReviewer on its reviewers array', async () => {
  process.env.SYNTHETIC_REVIEWER_ISOLATION = 'on';
  queryReviewers.mockResolvedValueOnce({
    records: [{ wmkf_potentialreviewersid: PERSON, wmkf_name: 'TEST · Ada', wmkf_issyntheticreviewer: true }],
  });
  const out = await getWriteupRoster({ requestId: REQ });
  expect(out.reviewers[0].isSyntheticReviewer).toBe(true);
  expect(out.reviewers[0]).not.toHaveProperty('wmkf_issyntheticreviewer');
});

test('getWriteupRoster: switch OFF emits no isSyntheticReviewer key', async () => {
  queryReviewers.mockResolvedValueOnce({ records: [{ wmkf_potentialreviewersid: PERSON, wmkf_name: 'Ada' }] });
  const out = await getWriteupRoster({ requestId: REQ });
  expect(out.reviewers[0]).not.toHaveProperty('isSyntheticReviewer');
});

test('the proposal institution is the applicant AKA (AKA rule, 2026-12-19)', async () => {
  const account = 'cccccccc-1111-4111-8111-111111111111';
  const base = await getRequestById(REQ, {});
  getRequestById.mockResolvedValueOnce({ ...base, _akoya_applicantid_value: account, _akoya_applicantid_value_formatted: 'Regents of Example' });
  mockQueryAccounts.mockResolvedValueOnce({ records: [{ accountid: account, akoya_aka: 'Example U' }] });
  const out = await getReviewers({ proposalId: REQ, azureEmail: 'pd@wmkeck.org' });
  expect(out.proposals[0].proposalInstitution).toBe('Example U');
});
