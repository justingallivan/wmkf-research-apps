/**
 * @jest-environment node
 *
 * Unit tests for lib/services/review-manager/send-emails-service.js
 * (Route→Service Consolidation Plan, stage 2b — the logic-level layer that
 * could not exist while the logic lived in the route).
 *
 * The service is exercised directly through its (args, onEvent) contract:
 * event order incl. a mixed batch (sent + failed + skipped arrays),
 * fail-closed templateType (one error event, RESOLVES, no result/complete),
 * lifecycle-after-send ordering + failure-skips-lifecycle, and the shared
 * cycle-config projection shape.
 */

const createAndSendEmail = jest.fn(async () => ({ emailId: 'email-1' }));
// J27 Chairs invitation hold (owner, 2026-12-05): allowed here; its own
// behavior is in invitation-chairs-hold.test.js.
const mockInvitationHold = jest.fn(async () => 'allowed');
jest.mock('../../lib/services/review-manager/invitation-chairs-hold', () => ({
  INVITATION_HOLD: { allowed: 'allowed', held: 'held', unavailable: 'unavailable' },
  INVITATION_HOLD_MESSAGE: jest.requireActual('../../shared/config/invitationHold.js').INVITATION_HOLD_MESSAGE,
  invitationHoldForRequest: (...a) => mockInvitationHold(...a),
}));
jest.mock('../../lib/external/reviewer-materials', () => ({
  ...jest.requireActual('../../lib/external/reviewer-materials'),
  listReviewerMaterialsWithAvailability: jest.fn(async () => ({ files: [{ name: 'proposal.pdf' }], unavailable: false })),
}));
jest.mock('../../lib/services/reviewer-engagement/materials-release-store',
  () => require('../helpers/materials-release-store-mock').createMaterialsReleaseStoreMock());
jest.mock('../../lib/services/alert-service', () => ({ __esModule: true, default: { autoResolve: jest.fn(async () => {}) } }));
jest.mock('../../lib/services/dynamics-service', () => ({
  DynamicsService: { createAndSendEmail: (...a) => createAndSendEmail(...a) },
}));
// S404 Plan v4 send-time token authority gate. Default: current, recipient-
// matching token — the happy path every pre-existing test in this file
// exercises. Tests of the gate itself (describe block below) override this
// per-call with mockResolvedValueOnce / mockImplementationOnce.
const verifySuggestionToken = jest.fn(async () => ({
  ok: true,
  payload: { suggestionId: SUG_OK, requestId: REQUEST_ID },
}));
jest.mock('../../lib/external/verify-suggestion-token', () => ({
  verifySuggestionToken: (...a) => verifySuggestionToken(...a),
}));
const mintAndStore = jest.fn(async () => ({ jwt: 'aaa.bbb.ccc' }));
jest.mock('../../lib/external/token-lifecycle', () => ({
  mintAndStore: (...a) => mintAndStore(...a),
  SEND_TIME_TOKEN_PLACEHOLDER_JWT: 'send_time_token.pending_authority.not_live',
}));

const findById = jest.fn(async (id) => SUGGESTIONS[id] ?? null);
const updateLifecycle = jest.fn(async () => {});
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  findById: (...a) => findById(...a),
  updateLifecycle: (...a) => updateLifecycle(...a),
  REVIEW_STATUS_MAP: { accepted: 100000000, materials_sent: 100000001, under_review: 100000002 },
}));
const getPersonById = jest.fn(async (id) => PERSONS[id] ?? null);
const mockSetContactLink = jest.fn(async () => {});
jest.mock('../../lib/dataverse/adapters/potential-reviewer', () => ({
  getByIdWithSelect: (...a) => getPersonById(...a),
  setContactLink: (...a) => mockSetContactLink(...a),
}));
const mockFindOrCreateByEmail = jest.fn(async () => ({ id: 'c-1', created: false }));
jest.mock('../../lib/dataverse/adapters/contact', () => ({
  findOrCreateByEmail: (...a) => mockFindOrCreateByEmail(...a),
}));
const getSystemUserById = jest.fn(async () => ({
  systemuserid: 'pd-1',
  fullname: 'PD',
  internalemailaddress: 'pd@wmkeck.org',
  isdisabled: false,
}));
jest.mock('../../lib/dataverse/adapters/system-user', () => ({
  getByIdWithSelect: (...a) => getSystemUserById(...a),
}));
const updateRequestById = jest.fn(async () => {});
const getRequestById = jest.fn(async (id) => id === REQUEST_ID_2 ? REQUEST_TWO : REQUEST);
// The calendar due-date step is stubbed to pass the request's stored date
// through, so the fixtures' fingerprints are unchanged; send-emails-service.test.js
// exercises the real D48 rules in its own describe block.
const mockEnsureRequestReviewDueDate = jest.fn(async (req) => ({ ok: true, date: req?.wmkf_reviewduedate ?? null, source: 'request' }));
jest.mock('../../lib/services/review-due-date-service', () => ({
  ensureRequestReviewDueDate: (...a) => mockEnsureRequestReviewDueDate(...a),
}));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  getById: (...a) => getRequestById(...a),
  updateById: (...a) => updateRequestById(...a),
}));
const mockBackPropReviewerOrcidToContact = jest.fn(async () => ({ action: 'noop' }));
jest.mock('../../lib/services/backprop-reviewer-orcid', () => ({
  backPropReviewerOrcidToContact: (...a) => mockBackPropReviewerOrcidToContact(...a),
}));
jest.mock('../../lib/services/settings-service', () => ({
  getSettingStrict: jest.fn(async () => ({ found: false, value: null })),
}));
const findByShortCode = jest.fn(async () => CYCLE);
jest.mock('../../lib/services/grant-cycles-dataverse', () => ({
  findByShortCode: (...a) => findByShortCode(...a),
}));
jest.mock('../../lib/utils/public-blob-fetch', () => ({ fetchPublicBlob: jest.fn(), isPublicBlobUrl: jest.fn(() => false) }));
jest.mock('../../lib/utils/uploaded-blob', () => ({ readUploadedBlobBuffer: jest.fn(async () => Buffer.from('PDF')) }));
jest.mock('../../lib/utils/cycle-material-ref', () => ({
  isPrivateCycleMaterialPathname: (p) => typeof p === 'string' && p.startsWith('cycle-materials/'),
}));
// Stage 6D: send-emails-service now reads co-PIs (fingerprint input). Mocked
// directly (default empty), same as render-emails-service.test.js, rather
// than exercising the real app-request-person adapter.
const fetchCoPIs = jest.fn(async () => []);
jest.mock('../../lib/services/proposal-participants', () => ({
  fetchCoPIs: (...a) => fetchCoPIs(...a),
}));
const mockRecordDeliveredInvitation = jest.fn(async ({ suggestionId, actingUserSystemId }) => (
  updateLifecycle(suggestionId, {
    invited: true,
    emailSentAt: new Date().toISOString(),
    respondReminderSentAt: null,
  }, { actingUserSystemId })
));
jest.mock('../../lib/services/reviewer-engagement/record-invitation', () => ({
  recordDeliveredInvitation: (...a) => mockRecordDeliveredInvitation(...a),
}));
const mockScreenFirstManualInvitationInstitutionCOI = jest.fn(async () => ({ applicable: false, screened: false }));
jest.mock('../../lib/services/reviewer-first-manual-invitation-coi', () => {
  const actual = jest.requireActual('../../lib/services/reviewer-first-manual-invitation-coi');
  return {
    ...actual,
    screenFirstManualInvitationInstitutionCOI: (...a) => mockScreenFirstManualInvitationInstitutionCOI(...a),
  };
});

const { sendEmails } = require('../../lib/services/review-manager/send-emails-service');
const { loadCycleConfigs } = require('../../lib/services/review-manager/cycle-config-loader');
const { stampFingerprint } = require('../helpers/draft-fingerprint');
const { isFirstManualInvitation } = require('../../lib/services/reviewer-first-manual-invitation-coi');
const materialsReleaseStore = require('../../lib/services/reviewer-engagement/materials-release-store');
const AlertService = require('../../lib/services/alert-service').default;
const { listReviewerMaterialsWithAvailability } = require('../../lib/external/reviewer-materials');

const SUG_OK = '11111111-1111-4111-8111-111111111111';
const SUG_NO_EMAIL = '22222222-2222-4222-8222-222222222222';
const SUG_MISSING = '33333333-3333-4333-8333-333333333333';
const REQUEST_ID = '44444444-4444-4444-8444-444444444444';
const SUG_OK_2 = '55555555-5555-4555-8555-555555555555';
const REQUEST_ID_2 = '66666666-6666-4666-8666-666666666666';

let SUGGESTIONS;
let PERSONS;
let REQUEST;
let REQUEST_TWO;
let CYCLE;

function suggestion(id, over = {}) {
  return {
    wmkf_appreviewersuggestionid: id,
    _wmkf_potentialreviewer_value: `person-${id}`,
    _wmkf_request_value: REQUEST_ID,
    wmkf_accepted: false,
    wmkf_invited: false,
    wmkf_reviewstatus: null,
    _etag: 'W/"1"',
    ...over,
  };
}
function person(id, over = {}) {
  return {
    wmkf_potentialreviewersid: id,
    wmkf_name: 'Dr. Reviewer',
    wmkf_emailaddress: 'rev@example.org',
    _wmkf_contact_value: 'c-1',
    wmkf_emailsource: 'orcid',
    wmkf_identitystatus: 'confirmed',
    ...over,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  verifySuggestionToken.mockImplementation(async () => ({
    ok: true,
    payload: { suggestionId: SUG_OK, requestId: REQUEST_ID },
  }));
  mockScreenFirstManualInvitationInstitutionCOI.mockReset();
  mockScreenFirstManualInvitationInstitutionCOI.mockResolvedValue({ applicable: false, screened: false });
  getSystemUserById.mockImplementation(async (pdId) => pdId === 'pd-2'
    ? { systemuserid: 'pd-2', fullname: 'PD Two', internalemailaddress: 'pd-two@wmkeck.org', isdisabled: false }
    : { systemuserid: 'pd-1', fullname: 'PD', internalemailaddress: 'pd@wmkeck.org', isdisabled: false });
  SUGGESTIONS = { [SUG_OK]: suggestion(SUG_OK) };
  PERSONS = { [`person-${SUG_OK}`]: person(`person-${SUG_OK}`) };
  REQUEST = {
    akoya_requestid: REQUEST_ID,
    akoya_requestnum: 'REQ-001',
    _wmkf_grantcycle_value: null,
    _wmkf_programdirector_value: 'pd-1',
  };
  REQUEST_TWO = {
    akoya_requestid: REQUEST_ID_2,
    akoya_requestnum: 'REQ-002',
    _wmkf_grantcycle_value: null,
    _wmkf_programdirector_value: 'pd-2',
  };
  getRequestById.mockImplementation(async (id) => id === REQUEST_ID_2 ? REQUEST_TWO : REQUEST);
  CYCLE = null;
  delete process.env.REVIEWER_EMAIL_DELIVERY_MODE;
  mintAndStore.mockResolvedValue({ jwt: TOKEN });
});

// Stage 6D: stamp a real, matching draftFingerprint onto every draft this
// suite hands to sendEmails, computed from the CURRENT SUGGESTIONS/PERSONS/
// REQUEST fixture state at the moment `run()` is called (synchronously,
// before sendEmails does any of its own — later — reads), via the same
// independent test helper draft-fingerprint.test.js cross-checks against
// production. This suite is about send-emails' OTHER behavior, not about
// fingerprinting itself, so every pre-existing fixture should reach the send
// path exactly as it did before Stage 6D. Every test in this file never sets
// meetingdate/CYCLE, so cycleConfigByCode is always {} here (see beforeEach) —
// cycle: {} matches. A draft that already carries an explicit
// `draftFingerprint` (own property, any value including undefined — the
// Stage 6D tests below use this to construct a deliberately missing or stale
// value) is left untouched.
function autoStampDraft(d, templateType) {
  if (!d || typeof d !== 'object' || Object.prototype.hasOwnProperty.call(d, 'draftFingerprint')) return d;
  const sug = SUGGESTIONS[d.suggestionId];
  const per = (sug && PERSONS[sug._wmkf_potentialreviewer_value]) || PERSONS[`person-${d.suggestionId}`];
  const req = sug?._wmkf_request_value === REQUEST_ID_2 ? REQUEST_TWO : REQUEST;
  return stampFingerprint(d, {
    templateType,
    suggestionId: d.suggestionId,
    suggestion: sug,
    person: per,
    request: req,
    coPINames: [],
    cycle: {},
    honorariumAmount: 250,
  });
}

async function run(requestBody, {
  authorizedProgramDirectorByRequestId = {
    [REQUEST_ID]: REQUEST._wmkf_programdirector_value,
    [REQUEST_ID_2]: REQUEST_TWO._wmkf_programdirector_value,
  },
} = {}) {
  const emitted = [];
  const stampedBody = {
    ...requestBody,
    drafts: Array.isArray(requestBody.drafts)
      ? requestBody.drafts.map((d) => autoStampDraft(d, requestBody.templateType))
      : requestBody.drafts,
  };
  await sendEmails(
    {
      requestBody: stampedBody,
      fromEmail: 'staff@wmkeck.org',
      actorProfileId: 7,
      actingUserSystemId: 'u-1',
      authorizedProgramDirectorByRequestId,
    },
    (e) => emitted.push(e),
  );
  return emitted;
}
const names = (emitted) => emitted.map((e) => e.event);
const resultOf = (emitted) => emitted.find((e) => e.event === 'result')?.data;
const coiError = (code) => Object.assign(new Error('institution screen result'), { code });
// A real three-base64url-segment shape (content is irrelevant — verifySuggestionToken
// is mocked above) so both the invitation body-integrity gate AND the S404 send-time
// token-authority gate's extraction regex match it.
const TOKEN = 'aaa.bbb.ccc';
// Body carries a secure-review link by default so invitation-templateType
// drafts clear the body-integrity gate (missing_secure_link / unresolved_placeholder)
// and exercise the real send path — tests of the gate itself override body.
// externalLinkExpected:true matches the render-emails-service stamp for a
// template that referenced {{externalLink}} — the S404 gate below then calls
// the (mocked, default-happy) verifySuggestionToken before dispatch.
const draft = (id) => ({
  suggestionId: id,
  subject: 'S',
  body: `B\nhttps://reviews.example.org/external/review/${TOKEN}`,
  externalLinkExpected: true,
});
const followupDraft = (id) => ({
  suggestionId: id,
  subject: 'Reminder',
  body: 'Please use your original materials-email link.',
  externalLinkExpected: false,
});

describe('send-emails-service — fail-closed templateType', () => {
  test('unknown templateType: ONE error event, resolves, no result/complete, no adapter work', async () => {
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'bogus' });
    expect(names(emitted)).toEqual(['error']);
    expect(emitted[0].data.message).toBe('Unknown templateType: bogus');
    expect(findById).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test('input-guard errors also resolve with a single error event (empty drafts, bad GUID)', async () => {
    expect(names(await run({ drafts: [], templateType: 'invitation' }))).toEqual(['error']);
    expect(names(await run({ drafts: [{ suggestionId: 'nope', subject: 'S', body: 'B' }], templateType: 'invitation' }))).toEqual(['error']);
    expect(findById).not.toHaveBeenCalled();
  });

  test('a flattened materials draft is refused before any recipient lookup or send', async () => {
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'Review Materials',
        body: 'Dear Reviewer, Please review: https://reviews.example.org/external/review/tok-1 Thank you.',
      }],
      templateType: 'materials',
    });

    expect(names(emitted)).toEqual(['error']);
    expect(emitted[0].data.message)
      .toBe('Materials email body lost its line breaks. Regenerate the preview before sending.');
    expect(findById).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });
});

describe('send-emails-service — event order, mixed batch', () => {
  test('sent + skipped + failed arrays populate; terminal sequence is result -> complete, never error', async () => {
    SUGGESTIONS = {
      [SUG_OK]: suggestion(SUG_OK),
      [SUG_NO_EMAIL]: suggestion(SUG_NO_EMAIL),
      // SUG_MISSING absent → failed
    };
    PERSONS = {
      [`person-${SUG_OK}`]: person(`person-${SUG_OK}`),
      [`person-${SUG_NO_EMAIL}`]: person(`person-${SUG_NO_EMAIL}`, { wmkf_emailaddress: null }),
    };
    const emitted = await run({
      drafts: [draft(SUG_OK), draft(SUG_NO_EMAIL), draft(SUG_MISSING)],
      templateType: 'invitation',
    });

    const seq = names(emitted);
    expect(seq).not.toContain('error');
    expect(seq.slice(-2)).toEqual(['result', 'complete']);
    const stages = emitted.filter((e) => e.event === 'progress').map((e) => e.data.stage);
    expect(stages.slice(0, 4)).toEqual(['starting', 'resolving_recipients', 'fetching_attachments', 'sending']);
    // Pure-invitation batch: the invitation lifecycle stamp now runs INLINE in the
    // send loop, so the post-loop 'updating_lifecycle' pass never fires.
    expect(stages).not.toContain('updating_lifecycle');
    expect(seq.indexOf('email_sent')).toBeLessThan(seq.indexOf('result'));
    expect(seq.indexOf('email_failed')).toBeLessThan(seq.indexOf('result'));

    const r = resultOf(emitted);
    expect(r.stats).toMatchObject({ sent: 1, failed: 1, skipped: 1, unconfirmed: 0, total: 3 });
    expect(r.unconfirmed).toEqual([]);
    expect(r.sent.map((s) => s.suggestionId)).toEqual([SUG_OK]);
    expect(r.skipped.map((s) => ({ id: s.suggestionId, reason: s.reason }))).toEqual([{ id: SUG_NO_EMAIL, reason: 'no_email' }]);
    expect(r.failed.map((f) => f.suggestionId)).toEqual([SUG_MISSING]);
  });
});

describe('send-emails-service — duplicate suggestionId dedup', () => {
  test('a repeated suggestionId in one batch sends ONCE (no double-invite to a real reviewer)', async () => {
    const emitted = await run({ drafts: [draft(SUG_OK), draft(SUG_OK)], templateType: 'invitation' });
    expect(names(emitted)).not.toContain('error');
    // The duplicate is dropped before hydration and the send loop.
    expect(findById).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    // total (starting progress) and the result reflect the deduped batch.
    const startTotal = emitted.find((e) => e.event === 'progress' && e.data.stage === 'starting')?.data.total;
    expect(startTotal).toBe(1);
    const r = resultOf(emitted);
    expect(r.sent.map((s) => s.suggestionId)).toEqual([SUG_OK]);
    expect(r.stats).toMatchObject({ sent: 1, total: 1 });
  });
});

describe('send-emails-service — lifecycle-after-send ordering', () => {
  test('createAndSendEmail is invoked BEFORE updateLifecycle for the same recipient', async () => {
    await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(updateLifecycle).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail.mock.invocationCallOrder[0])
      .toBeLessThan(updateLifecycle.mock.invocationCallOrder[0]);
    expect(updateLifecycle).toHaveBeenCalledWith(
      SUG_OK,
      { invited: true, emailSentAt: expect.any(String), respondReminderSentAt: null },
      { actingUserSystemId: 'u-1' },
    );
  });

  test('a successful send never creates, links, or mutates a CRM contact', async () => {
    PERSONS[`person-${SUG_OK}`] = person(`person-${SUG_OK}`, {
      _wmkf_contact_value: null,
      wmkf_orcid: '0000-0002-1825-0097',
    });

    const emitted = await run({
      drafts: [draft(SUG_OK)],
      templateType: 'invitation',
    });

    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(mockFindOrCreateByEmail).not.toHaveBeenCalled();
    expect(mockSetContactLink).not.toHaveBeenCalled();
    expect(mockBackPropReviewerOrcidToContact).not.toHaveBeenCalled();
    expect(resultOf(emitted).sent[0]).toMatchObject({
      contactPromoted: false,
      orcidBackprop: null,
    });
  });

  test('an invitation send-time failure lands in unconfirmed[] (not failed[]) via email_unconfirmed; batch ends result -> complete', async () => {
    // A throw from createAndSendEmail may have dispatched before failing, so an
    // invitation is recorded as "possibly sent" rather than plain failed — a blind
    // retry would risk double-emailing a real external reviewer.
    createAndSendEmail.mockImplementationOnce(async () => { throw new Error('boom'); });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(names(emitted)).not.toContain('error');
    expect(names(emitted)).not.toContain('email_failed');
    expect(names(emitted)).toContain('email_unconfirmed');
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
    const r = resultOf(emitted);
    expect(r.failed).toEqual([]);
    expect(r.unconfirmed).toHaveLength(1);
    expect(r.unconfirmed[0]).toMatchObject({ suggestionId: SUG_OK, error: 'boom' });
    expect(r.stats).toMatchObject({ sent: 0, failed: 0, unconfirmed: 1 });
  });

  test('a non-invitation ambiguous send-time failure lands in unconfirmed[]', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    createAndSendEmail.mockImplementationOnce(async () => { throw new Error('boom'); });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });
    expect(names(emitted)).toContain('email_unconfirmed');
    expect(names(emitted)).not.toContain('email_failed');
    const r = resultOf(emitted);
    expect(r.unconfirmed).toHaveLength(1);
    expect(r.failed).toEqual([]);
    expect(r.unconfirmed[0]).toMatchObject({ suggestionId: SUG_OK, error: 'boom' });
  });

  test('an invitation lifecycle-stamp failure after a successful send is non-terminal: sent[] carries inviteRecorded: false, no post-loop lifecycle pass', async () => {
    updateLifecycle.mockImplementationOnce(async () => { throw new Error('patch failed'); });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(names(emitted)).not.toContain('error');
    // Inline stamp failure is logged (console.error), not a progress warning, and
    // the pure-invitation batch never reaches the post-loop 'updating_lifecycle' pass.
    expect(emitted.some((e) => e.event === 'progress' && e.data.stage === 'updating_lifecycle')).toBe(false);
    const r = resultOf(emitted);
    expect(r.stats.sent).toBe(1);
    expect(r.sent[0]).toMatchObject({ suggestionId: SUG_OK, inviteRecorded: false });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('non-invitation sent records do not carry an inviteRecorded key', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });
    const r = resultOf(emitted);
    expect(r.sent[0]).not.toHaveProperty('inviteRecorded');
  });
});

describe('send-emails-service — fresh post-send bookkeeping', () => {
  test('a receipt committed during materials transport is not regressed to materials_sent', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
      wmkf_accepted: true,
      wmkf_reviewstatus: 100000000,
    });
    createAndSendEmail.mockImplementationOnce(async () => {
      SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
        wmkf_accepted: true,
        wmkf_reviewstatus: 100000003,
        wmkf_reviewreceivedat: '2026-09-04T18:00:00.000Z',
        _etag: 'W/"2"',
      });
      return { emailId: 'email-receipt-race' };
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(updateLifecycle).toHaveBeenCalledWith(
      SUG_OK,
      { materialsSentAt: expect.any(String) },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"2"' },
    );
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('a follow-up increments the count read after delivery and writes that exact version', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
      wmkf_accepted: true,
      wmkf_reviewstatus: 100000001,
      wmkf_remindercount: 7,
    });
    createAndSendEmail.mockImplementationOnce(async () => {
      SUGGESTIONS[SUG_OK] = { ...SUGGESTIONS[SUG_OK], wmkf_remindercount: 8, _etag: 'W/"2"' };
      return { emailId: 'email-count-race' };
    });

    const emitted = await run({
      drafts: [followupDraft(SUG_OK)],
      templateType: 'followup',
    });

    expect(updateLifecycle).toHaveBeenCalledWith(
      SUG_OK,
      { reminderSentAt: expect.any(String), reminderCount: 9, reviewStatus: 'under_review' },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"2"' },
    );
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('numeric 412 re-reads and recomputes bookkeeping without another transport send', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
      wmkf_accepted: true,
      wmkf_reviewstatus: 100000001,
      wmkf_remindercount: 7,
    });
    updateLifecycle.mockImplementationOnce(async () => {
      SUGGESTIONS[SUG_OK] = {
        ...SUGGESTIONS[SUG_OK],
        wmkf_remindercount: 8,
        wmkf_reviewstatus: 100000003,
        wmkf_reviewreceivedat: '2026-09-04T18:00:00.000Z',
        _etag: 'W/"2"',
      };
      throw Object.assign(new Error('concurrent write'), { status: 412 });
    });

    const emitted = await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).toHaveBeenCalledTimes(2);
    expect(updateLifecycle).toHaveBeenNthCalledWith(1, SUG_OK,
      { reminderSentAt: expect.any(String), reminderCount: 8, reviewStatus: 'under_review' },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"1"' });
    expect(updateLifecycle).toHaveBeenNthCalledWith(2, SUG_OK,
      { reminderSentAt: expect.any(String), reminderCount: 9 },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"2"' });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test.each([
    ['missing ETag', { _etag: undefined }],
    ['empty ETag', { _etag: '' }],
    ['wildcard ETag', { _etag: '*' }],
    ['non-string ETag', { _etag: 2 }],
    ['unquoted ETag', { _etag: '2' }],
    ['newline ETag', { _etag: 'W/"2"\n' }],
    ['empty quoted ETag', { _etag: 'W/""' }],
    ['changed request', { _wmkf_request_value: SUG_MISSING }],
    ['changed person', { _wmkf_potentialreviewer_value: 'other-person' }],
    ['missing request', { _wmkf_request_value: null }],
    ['missing person', { _wmkf_potentialreviewer_value: null }],
  ])('%s after delivery warns without a lifecycle write or transport resend', async (_label, patch) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    createAndSendEmail.mockImplementationOnce(async () => {
      SUGGESTIONS[SUG_OK] = { ...SUGGESTIONS[SUG_OK], ...patch };
      return { emailId: 'email-already-sent' };
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(emitted).toContainEqual({ event: 'progress', data: {
      stage: 'updating_lifecycle', message: expect.stringContaining('Warning: lifecycle update failed'),
    } });
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test.each([400, 404, 409, 429, 500, '412', undefined])('write error status %s is not retried', async (status) => {
    updateLifecycle.mockRejectedValueOnce(Object.assign(new Error('write failed'), { status }));

    const emitted = await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('numeric 412 contention is bounded to three bookkeeping attempts', async () => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      updateLifecycle.mockRejectedValueOnce(Object.assign(new Error('concurrent write'), { status: 412 }));
    }

    const emitted = await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).toHaveBeenCalledTimes(3);
    expect(findById).toHaveBeenCalledTimes(4); // Hydration plus one fresh read per attempt.
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test.each([
    ['receipt with accepted status', { wmkf_reviewstatus: 100000000, wmkf_reviewreceivedat: '2026-09-04T18:00:00.000Z' }],
    ['received status without timestamp', { wmkf_reviewstatus: 100000003 }],
  ])('follow-up %s records delivery without status advancement', async (_label, patch) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { ...patch, wmkf_remindercount: 2 });

    await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).toHaveBeenCalledWith(SUG_OK,
      { reminderSentAt: expect.any(String), reminderCount: 3 },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"1"' });
  });

  test.each([null, undefined, 100000000, 100000001, 100000002, 100000003])(
    'follow-up known open/received review status %s preserves its advancement rule', async (status) => {
      SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_reviewstatus: status });

      await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

      expect(updateLifecycle).toHaveBeenCalledWith(SUG_OK, {
        reminderSentAt: expect.any(String), reminderCount: 1,
        ...([100000000, 100000001].includes(status) ? { reviewStatus: 'under_review' } : {}),
      }, { actingUserSystemId: 'u-1', ifMatch: 'W/"1"' });
    },
  );

  test.each([
    ['complete', { wmkf_reviewstatus: 100000004 }],
    ['withdrew', { wmkf_reviewstatus: 100000005 }],
    ['released', { wmkf_reviewstatus: 100000006 }],
    ['unknown status', { wmkf_reviewstatus: 199999999 }],
    ['numeric-string status', { wmkf_reviewstatus: '100000000' }],
    ['empty status', { wmkf_reviewstatus: '' }],
    ['completed timestamp with old status', { wmkf_completedat: '2026-09-04T18:00:00.000Z' }],
  ])('%s after transport receives no materials/follow-up bookkeeping', async (_label, patch) => {
    for (const templateType of ['materials', 'followup']) {
      SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
      createAndSendEmail.mockImplementationOnce(async () => {
        SUGGESTIONS[SUG_OK] = { ...SUGGESTIONS[SUG_OK], ...patch, _etag: 'W/"2"' };
        return { emailId: 'email-closed-race' };
      });

      const emitted = await run({ drafts: [templateType === 'materials' ? draft(SUG_OK) : followupDraft(SUG_OK)], templateType });

      expect(updateLifecycle).not.toHaveBeenCalled();
      expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
      expect(emitted).toContainEqual({ event: 'progress', data: {
        stage: 'updating_lifecycle', message: expect.stringContaining('Warning: lifecycle update failed'),
      } });
      expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
    }
    expect(createAndSendEmail).toHaveBeenCalledTimes(2);
  });

  test.each([-1, 1.5, '2', '', NaN, Infinity, 2147483647])('invalid/overflow reminder count %s is not overwritten', async (count) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_remindercount: count });

    const emitted = await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('markAsSent:false is refused for materials before any send (the release row needs its bookkeeping)', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials', markAsSent: false });

    expect(names(emitted)).toEqual(['error']);
    expect(materialsReleaseStore.claimMaterialsRelease).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test.each(['followup', 'thankyou'])('markAsSent:false skips all %s bookkeeping reads and writes', async (templateType) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });

    const emitted = await run({
      drafts: [followupDraft(SUG_OK)],
      templateType, markAsSent: false,
    });

    expect(findById).toHaveBeenCalledTimes(1);
    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
  });

  test.each([null, Object.assign(new Error('read missing'), { status: 404 }), Object.assign(new Error('read failed'), { status: 412 })])(
    'missing/failed fresh row %s leaves delivery successful and does not retry the read', async (freshResult) => {
      findById.mockResolvedValueOnce(SUGGESTIONS[SUG_OK]);
      if (freshResult instanceof Error) findById.mockRejectedValueOnce(freshResult);
      else findById.mockResolvedValueOnce(freshResult);

      const emitted = await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

      expect(findById).toHaveBeenCalledTimes(2);
      expect(updateLifecycle).not.toHaveBeenCalled();
      expect(createAndSendEmail).toHaveBeenCalledTimes(1);
      expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
      expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
    },
  );

  test.each([
    ['receipt status', { wmkf_reviewstatus: 100000003 }],
    ['receipt timestamp only', { wmkf_reviewreceivedat: '2026-09-04T18:00:00.000Z' }],
  ])('materials %s arriving before the first conditional PATCH is preserved on retry', async (_label, receipt) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    updateLifecycle.mockImplementationOnce(async () => {
      SUGGESTIONS[SUG_OK] = { ...SUGGESTIONS[SUG_OK], ...receipt, _etag: 'W/"2"' };
      throw Object.assign(new Error('receipt won'), { status: 412 });
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(updateLifecycle).toHaveBeenCalledTimes(2);
    expect(updateLifecycle).toHaveBeenLastCalledWith(SUG_OK,
      { materialsSentAt: expect.any(String) },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"2"' });
    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
  });

  test('a retry increments the fresh count without moving a newer reminder timestamp backwards', async () => {
    let newerTimestamp;
    updateLifecycle.mockImplementationOnce(async (_id, patch) => {
      newerTimestamp = new Date(Date.parse(patch.reminderSentAt) + 1000).toISOString();
      SUGGESTIONS[SUG_OK] = {
        ...SUGGESTIONS[SUG_OK], wmkf_remindercount: 1,
        wmkf_remindersentat: newerTimestamp, _etag: 'W/"2"',
      };
      throw Object.assign(new Error('another reminder won'), { status: 412 });
    });

    await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).toHaveBeenCalledTimes(2);
    expect(updateLifecycle).toHaveBeenLastCalledWith(SUG_OK,
      { reminderSentAt: newerTimestamp, reminderCount: 2 },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"2"' });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
  });

  test('case-insensitive original bindings and a strong ETag remain usable', async () => {
    SUGGESTIONS[SUG_OK]._wmkf_request_value = 'abcd4444-4444-4444-8444-444444444444';
    createAndSendEmail.mockImplementationOnce(async () => {
      SUGGESTIONS[SUG_OK] = {
        ...SUGGESTIONS[SUG_OK],
        _wmkf_request_value: SUGGESTIONS[SUG_OK]._wmkf_request_value.toUpperCase(),
        _wmkf_potentialreviewer_value: SUGGESTIONS[SUG_OK]._wmkf_potentialreviewer_value.toUpperCase(),
        _etag: '"2"',
      };
      return { emailId: 'email-case' };
    });

    await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).toHaveBeenCalledWith(SUG_OK,
      { reminderSentAt: expect.any(String), reminderCount: 1 },
      { actingUserSystemId: 'u-1', ifMatch: '"2"' });
  });

  test('capture mode performs conditional bookkeeping without calling email transport', async () => {
    process.env.REVIEWER_EMAIL_DELIVERY_MODE = 'capture';

    const emitted = await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).toHaveBeenCalledWith(SUG_OK,
      { reminderSentAt: expect.any(String), reminderCount: 1 },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"1"' });
    expect(resultOf(emitted).sent[0]).toMatchObject({ deliveryMode: 'capture', capturedEmail: expect.any(Object) });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('one failed bookkeeping row does not stop a successfully delivered sibling', async () => {
    SUGGESTIONS[SUG_NO_EMAIL] = suggestion(SUG_NO_EMAIL);
    PERSONS[`person-${SUG_NO_EMAIL}`] = person(`person-${SUG_NO_EMAIL}`);
    updateLifecycle.mockRejectedValueOnce(Object.assign(new Error('bookkeeping failed'), { status: 500 }));

    const emitted = await run({ drafts: [followupDraft(SUG_OK), followupDraft(SUG_NO_EMAIL)], templateType: 'followup' });

    expect(createAndSendEmail).toHaveBeenCalledTimes(2);
    expect(updateLifecycle).toHaveBeenCalledTimes(2);
    expect(updateLifecycle).toHaveBeenLastCalledWith(SUG_NO_EMAIL,
      { reminderSentAt: expect.any(String), reminderCount: 1 },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"1"' });
    expect(resultOf(emitted).sent.map((sent) => sent.suggestionId)).toEqual([SUG_OK, SUG_NO_EMAIL]);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 2, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('the largest incrementable Dataverse reminder count reaches the field maximum', async () => {
    SUGGESTIONS[SUG_OK].wmkf_remindercount = 2147483646;

    await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(updateLifecycle).toHaveBeenCalledWith(SUG_OK,
      { reminderSentAt: expect.any(String), reminderCount: 2147483647 },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"1"' });
  });
});

describe('send-emails-service — one-time materials delivery', () => {
  test('a recorded materials receipt skips before token mint or transport', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
      wmkf_accepted: true,
      wmkf_reviewstatus: 100000001,
      wmkf_materialssentat: '2026-08-18T20:00:00.000Z',
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'materials_already_sent' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test.each([100000001, 100000002, 100000003, 100000004])(
    'post-materials review status %s prevents a duplicate send even without a receipt timestamp',
    async (reviewStatus) => {
      SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
        wmkf_accepted: true,
        wmkf_reviewstatus: reviewStatus,
        wmkf_materialssentat: null,
      });

      const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

      expect(resultOf(emitted).skipped[0]).toMatchObject({
        suggestionId: SUG_OK,
        reason: 'materials_already_sent',
      });
      expect(mintAndStore).not.toHaveBeenCalled();
      expect(createAndSendEmail).not.toHaveBeenCalled();
    },
  );

  test('an accepted reviewer with no delivery evidence can receive first-time materials', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
      wmkf_accepted: true,
      wmkf_reviewstatus: 100000000,
      wmkf_materialssentat: null,
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
  });

  test('an accepted reviewer with revoked token authority cannot receive materials', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
      wmkf_accepted: true,
      wmkf_reviewstatus: 100000000,
      wmkf_materialssentat: null,
      wmkf_externaltokenrevoked: true,
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).skipped[0]).toMatchObject({
      suggestionId: SUG_OK,
      reason: 'materials_release_ineligible',
    });
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test.each([100000005, 100000006, 199999999])(
    'terminal or unknown review status %s cannot mint a materials link',
    async (reviewStatus) => {
      SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
        wmkf_accepted: true,
        wmkf_reviewstatus: reviewStatus,
        wmkf_materialssentat: null,
      });

      const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

      expect(resultOf(emitted).skipped[0]).toMatchObject({
        suggestionId: SUG_OK,
        reason: 'materials_release_ineligible',
      });
      expect(mintAndStore).not.toHaveBeenCalled();
      expect(createAndSendEmail).not.toHaveBeenCalled();
    },
  );
});

describe('send-emails-service — shared materials release claim (D46/D49)', () => {
  const acceptedFresh = () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true, wmkf_reviewstatus: 100000000, wmkf_materialssentat: null });
  };
  const leaseRow = (state) => ({ suggestion_id: SUG_OK, state, lease_token: 'lease-1' });

  test('claims before the mint, then link_minted → sent → recorded and resolves the release alert', async () => {
    acceptedFresh();
    const order = [];
    materialsReleaseStore.claimMaterialsRelease.mockImplementationOnce(async () => { order.push('claim'); return { claimed: true, release: leaseRow('claimed') }; });
    mintAndStore.mockImplementationOnce(async () => { order.push('mint'); return { jwt: 'new.jwt.value' }; });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(order).toEqual(['claim', 'mint']);
    expect(materialsReleaseStore.claimMaterialsRelease).toHaveBeenCalledWith({
      suggestionId: SUG_OK, requestId: REQUEST_ID, source: 'manual', actorProfileId: 7,
    });
    expect(materialsReleaseStore.markMaterialsLinkMinted).toHaveBeenCalledWith(SUG_OK, 'lease-1');
    expect(materialsReleaseStore.markMaterialsSent).toHaveBeenCalledWith(SUG_OK, 'lease-1');
    expect(materialsReleaseStore.recordMaterialsRelease).toHaveBeenCalledWith(SUG_OK);
    expect(AlertService.autoResolve).toHaveBeenCalledWith(`reviewer-materials-release:${SUG_OK}`);
  });

  test.each([
    ['claimed', 'materials_release_in_progress'],
    ['link_minted', 'materials_release_in_progress'],
    ['uncertain', 'materials_release_in_progress'],
    ['sent', 'materials_already_sent'],
    ['recorded', 'materials_already_sent'],
  ])('an existing %s release row refuses with %s before mint or send', async (state, reason) => {
    acceptedFresh();
    materialsReleaseStore.claimMaterialsRelease.mockResolvedValueOnce({ claimed: false, release: leaseRow(state) });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).skipped).toEqual([expect.objectContaining({ suggestionId: SUG_OK, reason })]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a claim that cannot be checked fails closed before the mint', async () => {
    acceptedFresh();
    materialsReleaseStore.claimMaterialsRelease.mockRejectedValueOnce(new Error('pg down'));

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'materials_release_unavailable' });
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a mint failure stops the release as failed and leaves both materials markers unset', async () => {
    acceptedFresh();
    mintAndStore.mockRejectedValueOnce(new Error('mint boom'));

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).failed[0]).toMatchObject({ code: 'external_link_mint_failed' });
    expect(materialsReleaseStore.markMaterialsReleaseStopped).toHaveBeenCalledWith(SUG_OK, 'lease-1', 'failed', 'external_link_mint_failed');
    expect(materialsReleaseStore.markMaterialsLinkMinted).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test('the mint is bound to the row version re-read after the claim', async () => {
    acceptedFresh();
    const order = [];
    materialsReleaseStore.claimMaterialsRelease.mockImplementationOnce(async () => { order.push('claim'); return { claimed: true, release: leaseRow('claimed') }; });
    findById.mockImplementationOnce(async (id) => SUGGESTIONS[id]); // hydration
    findById.mockImplementationOnce(async (id) => { order.push('recheck'); return { ...SUGGESTIONS[id], _etag: 'W/"9"' }; });
    mintAndStore.mockImplementationOnce(async () => { order.push('mint'); return { jwt: 'new.jwt.value' }; });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(order).toEqual(['claim', 'recheck', 'mint']);
    expect(mintAndStore).toHaveBeenCalledWith(expect.objectContaining({ suggestionId: SUG_OK, ifMatch: 'W/"9"' }));
  });

  test.each([
    ['declined since the batch started', { wmkf_accepted: false, wmkf_declined: true }],
    ['link revoked by staff', { wmkf_externaltokenrevoked: true }],
    ['moved to a terminal status', { wmkf_reviewstatus: 100000005 }],
    ['materials recorded meanwhile', { wmkf_materialssentat: '2026-10-31T00:00:00Z' }],
    ['review received meanwhile', { wmkf_reviewreceivedat: '2026-10-31T00:00:00Z' }],
  ])('a reviewer %s after hydration gets nothing; the claim stops as failed', async (_name, change) => {
    acceptedFresh();
    findById.mockImplementationOnce(async (id) => SUGGESTIONS[id]); // hydration: still accepted
    findById.mockImplementationOnce(async (id) => ({ ...SUGGESTIONS[id], ...change, _etag: 'W/"9"' }));

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'materials_reviewer_changed' });
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(materialsReleaseStore.markMaterialsReleaseStopped).toHaveBeenCalledWith(SUG_OK, 'lease-1', 'failed', 'materials_reviewer_changed');
  });

  test.each([
    ['read fails', () => findById.mockRejectedValueOnce(new Error('dv down'))],
    ['row has no usable ETag', () => findById.mockImplementationOnce(async (id) => ({ ...SUGGESTIONS[id], _etag: '*' }))],
  ])('a recheck that %s fails closed before the mint', async (_name, arrange) => {
    acceptedFresh();
    findById.mockImplementationOnce(async (id) => SUGGESTIONS[id]);
    arrange();

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).failed[0]).toMatchObject({ code: 'materials_reviewer_unavailable' });
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a change that lands between the recheck and the mint loses the precondition: nothing sent', async () => {
    acceptedFresh();
    mintAndStore.mockRejectedValueOnce(Object.assign(new Error('Precondition Failed'), { status: 412 }));

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).failed[0]).toMatchObject({ code: 'materials_reviewer_changed' });
    expect(materialsReleaseStore.markMaterialsReleaseStopped).toHaveBeenCalledWith(SUG_OK, 'lease-1', 'failed', 'materials_reviewer_changed');
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a lost lease after the mint sends nothing', async () => {
    acceptedFresh();
    materialsReleaseStore.markMaterialsLinkMinted.mockResolvedValueOnce(null);

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).failed[0]).toMatchObject({ code: 'materials_release_lease_lost' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test.each([
    [false, 'failed', 'materials_send_failed'],
    [undefined, 'uncertain', 'materials_send_unconfirmed'],
  ])('a dispatch throw (dispatched=%s) stops the release as %s and leaves both markers unset', async (dispatched, state, code) => {
    acceptedFresh();
    createAndSendEmail.mockRejectedValueOnce(Object.assign(new Error('send boom'), dispatched === false ? { dispatched: false } : {}));

    await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(materialsReleaseStore.markMaterialsReleaseStopped).toHaveBeenCalledWith(SUG_OK, 'lease-1', state, code);
    expect(materialsReleaseStore.markMaterialsSent).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  const past = () => new Date(Date.now() - 60000).toISOString();
  const future = () => new Date(Date.now() + 60000).toISOString();

  test('a failed (definitely unsent) release is retaken by a normal send', async () => {
    acceptedFresh();
    materialsReleaseStore.claimMaterialsRelease.mockResolvedValueOnce({ claimed: false, release: leaseRow('failed') });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(materialsReleaseStore.retakeFailedMaterialsRelease).toHaveBeenCalledWith({ suggestionId: SUG_OK, actorProfileId: 7 });
    expect(materialsReleaseStore.reclaimMaterialsRelease).not.toHaveBeenCalled();
    expect(materialsReleaseStore.markMaterialsLinkMinted).toHaveBeenCalledWith(SUG_OK, 'lease-retake');
  });

  test.each([
    ['uncertain', null],
    ['claimed', 'past'],
    ['link_minted', 'past'],
  ])('a %s release (lease %s) is not resent by a normal send but offers send_again', async (state, lease) => {
    acceptedFresh();
    materialsReleaseStore.claimMaterialsRelease.mockResolvedValueOnce({
      claimed: false, release: { ...leaseRow(state), lease_until: lease === 'past' ? past() : null },
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).skipped[0]).toMatchObject({ reason: 'materials_release_in_progress', materialsRecoveryAction: 'send_again' });
    expect(materialsReleaseStore.reclaimMaterialsRelease).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
  });

  test.each(['uncertain', 'link_minted'])('staff "Send again" reclaims a stopped or abandoned %s release and sends', async (state) => {
    acceptedFresh();
    materialsReleaseStore.claimMaterialsRelease.mockResolvedValueOnce({
      claimed: false, release: { ...leaseRow(state), lease_until: past() },
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials', recoverMaterialsReleaseIds: [SUG_OK] });

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(materialsReleaseStore.reclaimMaterialsRelease).toHaveBeenCalledWith({ suggestionId: SUG_OK, actorProfileId: 7 });
    expect(materialsReleaseStore.markMaterialsSent).toHaveBeenCalledWith(SUG_OK, 'lease-reclaim');
  });

  test('"Send again" never reclaims a release still under a live lease', async () => {
    acceptedFresh();
    materialsReleaseStore.claimMaterialsRelease.mockResolvedValueOnce({
      claimed: false, release: { ...leaseRow('claimed'), lease_until: future() },
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials', recoverMaterialsReleaseIds: [SUG_OK] });

    expect(resultOf(emitted).skipped[0]).toMatchObject({ reason: 'materials_release_in_progress' });
    expect(resultOf(emitted).skipped[0].materialsRecoveryAction).toBeUndefined();
    expect(materialsReleaseStore.reclaimMaterialsRelease).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('"Send again" still refuses when the reviewer row already shows delivery (checked before the claim)', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true, wmkf_reviewstatus: 100000001, wmkf_materialssentat: '2026-10-30T10:00:00.000Z' });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials', recoverMaterialsReleaseIds: [SUG_OK] });

    expect(resultOf(emitted).skipped[0]).toMatchObject({ reason: 'materials_already_sent' });
    expect(materialsReleaseStore.claimMaterialsRelease).not.toHaveBeenCalled();
    expect(materialsReleaseStore.reclaimMaterialsRelease).not.toHaveBeenCalled();
  });

  test('a sent release offers mark_delivered; a recorded one offers nothing', async () => {
    acceptedFresh();
    materialsReleaseStore.claimMaterialsRelease
      .mockResolvedValueOnce({ claimed: false, release: leaseRow('sent') });
    let emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });
    expect(resultOf(emitted).skipped[0]).toMatchObject({ reason: 'materials_already_sent', materialsRecoveryAction: 'mark_delivered' });

    materialsReleaseStore.claimMaterialsRelease
      .mockResolvedValueOnce({ claimed: false, release: leaseRow('recorded') });
    emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });
    expect(resultOf(emitted).skipped[0].materialsRecoveryAction).toBeUndefined();
  });

  test('follow-up sends never touch the release table', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });

    await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });

    expect(materialsReleaseStore.claimMaterialsRelease).not.toHaveBeenCalled();
  });
});

describe('send-emails-service — a J27 invitation waits for the Chairs (owner, 2026-12-05)', () => {
  const invite = () => run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

  test.each([
    ['held', 'chairs_invitation_pending'],
    ['unavailable', 'chairs_invitation_unavailable'],
  ])('a %s request is skipped with %s before the PDF check, due-date write, mint, or send', async (hold, reason) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK);
    mockInvitationHold.mockResolvedValueOnce(hold);

    const emitted = await invite();

    expect(resultOf(emitted).skipped[0]).toMatchObject({ suggestionId: SUG_OK, reason });
    expect(mockInvitationHold).toHaveBeenCalledWith(REQUEST_ID);
    expect(listReviewerMaterialsWithAvailability).not.toHaveBeenCalled();
    expect(mockEnsureRequestReviewDueDate).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test.each([
    ['the invited flag', { wmkf_invited: true }],
    ['only a sent timestamp', { wmkf_emailsentat: '2027-03-01T00:00:00Z' }],
  ])('a Re-invite to a reviewer contacted by %s is not held', async (_label, over) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, over);
    mockInvitationHold.mockClear();
    mockInvitationHold.mockResolvedValueOnce('held');
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation', allowResend: true });
    expect(mockInvitationHold).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped.map((x) => x.reason)).not.toContain('chairs_invitation_pending');
    mockInvitationHold.mockReset();
    mockInvitationHold.mockImplementation(async () => 'allowed');
  });

  test('the hold is read once per request in a batch and never for a follow-up', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK);
    SUGGESTIONS[SUG_OK_2] = suggestion(SUG_OK_2);
    mockInvitationHold.mockClear();
    await run({ drafts: [draft(SUG_OK), draft(SUG_OK_2)], templateType: 'invitation' });
    expect(mockInvitationHold).toHaveBeenCalledTimes(1);

    mockInvitationHold.mockClear();
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_invited: true, wmkf_emailsentat: '2027-03-01T00:00:00Z' });
    await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });
    expect(mockInvitationHold).not.toHaveBeenCalled();
  });
});

describe('send-emails-service — invitation needs the proposal PDF (D48)', () => {
  const invite = () => run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

  test.each([
    [{ files: [], unavailable: false, unavailableSources: [] }, 'proposal_pdf_missing'],
    // Archive-only "folder not found" is already filtered out of unavailableSources by the helper.
    [{ files: [], unavailable: true, unavailableSources: [] }, 'proposal_pdf_missing'],
    [{ files: [], unavailable: true, unavailableSources: ['archive'] }, 'proposal_pdf_unavailable'],
    [{ files: [], unavailable: true, unavailableSources: ['dynamics'] }, 'proposal_pdf_unavailable'],
  ])('listing %j refuses with %s before the due-date write, mint, or send', async (listing, reason) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK);
    listReviewerMaterialsWithAvailability.mockResolvedValueOnce(listing);

    const emitted = await invite();

    expect(resultOf(emitted).skipped[0]).toMatchObject({ suggestionId: SUG_OK, reason });
    expect(mockEnsureRequestReviewDueDate).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a listing that throws is unavailable, not missing', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK);
    listReviewerMaterialsWithAvailability.mockRejectedValueOnce(new Error('graph down'));

    const emitted = await invite();

    expect(resultOf(emitted).skipped[0]).toMatchObject({ reason: 'proposal_pdf_unavailable' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a listed PDF lets the invitation through even if another folder could not be listed', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK);
    listReviewerMaterialsWithAvailability.mockResolvedValueOnce({ files: [{ name: 'p.pdf' }], unavailable: true });

    const emitted = await invite();

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(listReviewerMaterialsWithAvailability).toHaveBeenCalledWith(REQUEST_ID, REQUEST.akoya_requestnum);
  });

  test('the check runs once per request in a batch and never for materials sends', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK);
    SUGGESTIONS[SUG_OK_2] = suggestion(SUG_OK_2);
    await run({ drafts: [draft(SUG_OK), draft(SUG_OK_2)], templateType: 'invitation' });
    expect(listReviewerMaterialsWithAvailability).toHaveBeenCalledTimes(1);

    listReviewerMaterialsWithAvailability.mockClear();
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true, wmkf_reviewstatus: 100000000 });
    await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });
    expect(listReviewerMaterialsWithAvailability).not.toHaveBeenCalled();
  });
});

describe('send-emails-service — thank-you is independent from closeout', () => {
  test.each([null, 100000003, 100000004, 100000005, 100000006, 199999999])('thank-you stamps only delivery for status %s', async (statusValue) => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true, wmkf_reviewstatus: statusValue });
    await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'Thank you',
        body: 'Thank you for submitting your review.',
        externalLinkExpected: false,
      }],
      templateType: 'thankyou',
    });
    expect(updateLifecycle).toHaveBeenCalledWith(
      SUG_OK,
      { thankYouSentAt: expect.any(String) },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"1"' },
    );
  });

  test('manual thank-you retries a conflict with only a delivery stamp even after closeout', async () => {
    updateLifecycle.mockImplementationOnce(async () => {
      SUGGESTIONS[SUG_OK] = {
        ...SUGGESTIONS[SUG_OK], wmkf_reviewstatus: 100000004,
        wmkf_completedat: '2026-09-04T18:00:00.000Z', _etag: 'W/"2"',
      };
      throw Object.assign(new Error('closeout won'), { status: 412 });
    });

    const emitted = await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'Thank you', body: 'Thank you.', externalLinkExpected: false }],
      templateType: 'thankyou',
    });

    expect(updateLifecycle).toHaveBeenCalledTimes(2);
    expect(updateLifecycle).toHaveBeenLastCalledWith(SUG_OK,
      { thankYouSentAt: expect.any(String) },
      { actingUserSystemId: 'u-1', ifMatch: 'W/"2"' });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(resultOf(emitted).stats).toMatchObject({ sent: 1, failed: 0 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });
});

describe('send-emails-service — invitation body-integrity gate', () => {
  test('invitation renders one paired accept/decline CTA and sends from the assigned Program Director', async () => {
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'Invitation',
        body: `Please respond:\nhttps://reviews.example.org/external/review/${TOKEN}`,
        externalLinkExpected: true,
      }],
      templateType: 'invitation',
    });

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(createAndSendEmail).toHaveBeenCalledWith(expect.objectContaining({
      from: 'pd@wmkeck.org',
      actingUserSystemId: 'pd-1',
      noFallback: true,
      body: expect.stringContaining('?action=accept'),
    }));
    const html = createAndSendEmail.mock.calls[0][0].body;
    expect((html.match(/Yes, I Can Review/g) || [])).toHaveLength(1);
    expect((html.match(/No, Not This Time/g) || [])).toHaveLength(1);
    expect(html).toContain('?action=decline');
    expect(html).toContain('PD');
    expect(html).toContain('mailto:pd@wmkeck.org');
  });

  test.each([
    ['disabled Program Director', { request: {}, pd: { systemuserid: 'pd-1', internalemailaddress: 'pd@wmkeck.org', isdisabled: true } }],
    ['Program Director without email', { request: {}, pd: { systemuserid: 'pd-1', internalemailaddress: '', isdisabled: false } }],
  ])('%s fails closed before invitation transport', async (_label, setup) => {
    REQUEST = { ...REQUEST, ...setup.request };
    if (setup.pd) getSystemUserById.mockResolvedValue(setup.pd);

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped[0]).toMatchObject({
      suggestionId: SUG_OK,
      reason: 'program_director_sender_unavailable',
    });
  });

  test('an invitation with no assigned Program Director fails closed as assignment drift', async () => {
    REQUEST = { ...REQUEST, _wmkf_programdirector_value: null };

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped[0]).toMatchObject({
      suggestionId: SUG_OK,
      reason: 'program_director_changed',
    });
  });

  test('non-invitation email preserves the authenticated staff sender', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });
    expect(createAndSendEmail).toHaveBeenCalledWith(expect.objectContaining({
      from: 'staff@wmkeck.org',
      actingUserSystemId: 'u-1',
      noFallback: false,
    }));
  });

  test('an invitation impersonation-disabled guard failure lands in failed[] (provably never dispatched), not unconfirmed[]', async () => {
    createAndSendEmail.mockImplementationOnce(async () => {
      throw Object.assign(new Error('Dynamics impersonation is disabled; noFallback requested'), {
        code: 'impersonation_disabled',
        dispatched: false,
      });
    });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(names(emitted)).not.toContain('email_unconfirmed');
    expect(names(emitted)).toContain('email_failed');
    const r = resultOf(emitted);
    expect(r.unconfirmed).toEqual([]);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0].error).toContain('was not sent');
  });

  test('any invitation throw tagged dispatched:false (create/attachment stage) lands in failed[] with its own message', async () => {
    createAndSendEmail.mockImplementationOnce(async () => {
      throw Object.assign(new Error('Failed to create email activity (403): PrincipalPrivilegeDenied'), {
        dispatched: false,
      });
    });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(names(emitted)).not.toContain('email_unconfirmed');
    const r = resultOf(emitted);
    expect(r.unconfirmed).toEqual([]);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0].error).toContain('Failed to create email activity');
  });

  test('an invitation with no secure link is skipped missing_secure_link and never sent', async () => {
    const emitted = await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'S', body: 'No link here.' }],
      templateType: 'invitation',
    });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
    const r = resultOf(emitted);
    expect(r.skipped).toEqual([
      { suggestionId: SUG_OK, candidateName: 'Dr. Reviewer', candidateEmail: 'rev@example.org', reason: 'missing_secure_link' },
    ]);
  });

  test('an invitation with an unresolved {{token}} is skipped unresolved_placeholder and never sent', async () => {
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'S',
        body: 'Link: https://reviews.example.org/external/review/tok-1 Hi {{firstName}}',
      }],
      templateType: 'invitation',
    });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    const r = resultOf(emitted);
    expect(r.skipped[0]).toMatchObject({ suggestionId: SUG_OK, reason: 'unresolved_placeholder' });
  });

  test('a malformed hardcoded reviewer path is skipped invalid_secure_link even when the template did not expect a link', async () => {
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'S',
        body: 'Hardcoded: https://reviews.example.org/external/review/token.value',
        externalLinkExpected: false,
      }],
      templateType: 'invitation',
    });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped[0]).toMatchObject({
      suggestionId: SUG_OK,
      reason: 'invalid_secure_link',
    });
  });

  test('the body-integrity gate does not apply to non-invitation templateTypes', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'S',
        body: 'No link here.',
        externalLinkExpected: false,
      }],
      templateType: 'followup',
    });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });
});

describe('send-emails-service — address action gate', () => {
  test.each(['invitation', 'materials', 'followup', 'thankyou'])(
    'pending person-scoped conflict blocks %s even when other lifecycle gates pass',
    async (templateType) => {
      SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
        wmkf_accepted: templateType !== 'invitation',
        wmkf_reviewstatus: templateType === 'invitation' ? null : 100000000,
      });
      PERSONS[`person-${SUG_OK}`] = person(`person-${SUG_OK}`, {
        wmkf_addresstruststatejson: JSON.stringify({
          version: 1,
          email: 'rev@example.org',
          status: 'conflict_pending',
          attestation: null,
          conflict: {
            reason: 'email_mismatch',
            storedEmail: 'rev@example.org',
            foundEmail: 'reviewer@example.org',
            source: 'institution_page',
            requestId: REQUEST_ID,
            candidateKey: `suggestion:${SUG_OK}`,
            detectedAt: '2026-07-31T12:00:00.000Z',
          },
          resolution: null,
        }),
      });
      const emitted = await run({
        drafts: [draft(SUG_OK)],
        templateType,
        confirmedLowConfidenceIds: [SUG_OK],
      });
      expect(createAndSendEmail).not.toHaveBeenCalled();
      expect(mintAndStore).not.toHaveBeenCalled();
      expect(resultOf(emitted).skipped[0]).toMatchObject({
        suggestionId: SUG_OK,
        reason: 'address_conflict_pending',
        emailConfidence: { action: 'blocked' },
      });
    },
  );

  test('quick-check address requires recipient-specific confirmation', async () => {
    PERSONS[`person-${SUG_OK}`] = person(`person-${SUG_OK}`, { wmkf_emailsource: 'scholarly_single' });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped[0]).toMatchObject({
      suggestionId: SUG_OK,
      reason: 'email_unconfirmed',
      emailConfidence: { action: 'quick_check' },
    });
  });

  test('confirmed quick-check address may be invited', async () => {
    PERSONS[`person-${SUG_OK}`] = person(`person-${SUG_OK}`, { wmkf_emailsource: 'scholarly_single' });
    const emitted = await run({
      drafts: [draft(SUG_OK)],
      templateType: 'invitation',
      confirmedLowConfidenceIds: [SUG_OK],
    });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });

  test('research-only address cannot be invited even when client claims confirmation', async () => {
    PERSONS[`person-${SUG_OK}`] = person(`person-${SUG_OK}`, { wmkf_emailsource: 'serp_search' });
    const emitted = await run({
      drafts: [draft(SUG_OK)],
      templateType: 'invitation',
      confirmedLowConfidenceIds: [SUG_OK],
    });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped[0]).toMatchObject({
      suggestionId: SUG_OK,
      reason: 'email_research_only',
      emailConfidence: { action: 'research_only' },
    });
  });
});

// v4 send-time token authority: final draft shape is checked, real legacy/edit
// tokens retain the v3 verification gate, and the authoritative token is then
// minted and substituted immediately before dispatch.
describe('send-emails-service — send-time token authority gate (S404 Plan v4)', () => {
  test('S2: one embedded JWT (with ?action=) is passed verbatim to verifySuggestionToken', async () => {
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(verifySuggestionToken).toHaveBeenCalledWith(TOKEN);
    expect(mintAndStore).toHaveBeenCalledWith(expect.objectContaining({
      suggestionId: SUG_OK,
      requestId: REQUEST_ID,
      expiresAt: expect.any(Date),
      actingUserSystemId: 'u-1',
    }));
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });

  test('send-time mint uses the accepted reviewer override instead of the request default', async () => {
    const override = '2099-09-15';
    const expectedExpiry = new Date(
      Date.parse(`${override}T23:59:59Z`) + 90 * 24 * 60 * 60 * 1000,
    );
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, {
      wmkf_accepted: true,
      wmkf_reviewduedateoverride: override,
    });
    REQUEST = { ...REQUEST, wmkf_reviewduedate: '2099-09-01' };

    await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(mintAndStore).toHaveBeenCalledWith(expect.objectContaining({
      suggestionId: SUG_OK,
      expiresAt: expectedExpiry,
    }));
  });

  test('S2: a JWT located in the SUBJECT with none in the body is extracted and verified (extraction domain matches the stamp domain)', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: `Your link: https://reviews.example.org/external/review/${TOKEN}`,
        body: 'No link in the body — the subject carried it instead.',
        externalLinkExpected: true,
      }],
      templateType: 'materials',
    });
    expect(verifySuggestionToken).toHaveBeenCalledWith(TOKEN);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });

  test('S2: repeated identical copies of the same JWT verify once (dedup) and send', async () => {
    // Long-standing tolerated input (button + plain-text fallback, or a PD
    // duplicating the link line while editing): identical copies dedupe to one
    // token; only DISTINCT tokens are ambiguous. Send-time substitution
    // replaces every occurrence.
    const body = `Body: https://reviews.example.org/external/review/${TOKEN} again: https://reviews.example.org/external/review/${TOKEN}`;
    await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'S', body, externalLinkExpected: true }],
      templateType: 'invitation',
    });
    expect(verifySuggestionToken).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
  });

  test('S2: two DISTINCT JWTs fail the row closed (external_link_ambiguous), no dispatch', async () => {
    const body = `Body: https://reviews.example.org/external/review/${TOKEN} and: https://reviews.example.org/external/review/xxx.yyy.zzz`;
    const emitted = await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'S', body, externalLinkExpected: true }],
      templateType: 'invitation',
    });
    expect(verifySuggestionToken).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'external_link_ambiguous' });
  });

  test('S2: a verified token whose payload suggestionId does not match this recipient fails external_link_recipient_mismatch', async () => {
    verifySuggestionToken.mockResolvedValueOnce({ ok: true, payload: { suggestionId: 'someone-else', requestId: REQUEST_ID } });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'external_link_recipient_mismatch' });
  });

  test('S2: a verified token whose payload requestId does not match this recipient\'s request fails external_link_recipient_mismatch', async () => {
    verifySuggestionToken.mockResolvedValueOnce({ ok: true, payload: { suggestionId: SUG_OK, requestId: 'some-other-request' } });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'external_link_recipient_mismatch' });
  });

  test('S2: suggestionId/requestId match is case-insensitive', async () => {
    verifySuggestionToken.mockResolvedValueOnce({
      ok: true,
      payload: { suggestionId: SUG_OK.toUpperCase(), requestId: REQUEST_ID.toUpperCase() },
    });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });

  test('S3: externalLinkExpected:false with no reviewer URL dispatches without calling verifySuggestionToken', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'S', body: 'No link here.', externalLinkExpected: false }],
      templateType: 'followup',
    });
    expect(verifySuggestionToken).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });

  test('a materials draft without the reviewer link fails closed (materials always mint under the release claim)', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'S', body: 'No link here.', externalLinkExpected: false }],
      templateType: 'materials',
    });
    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'external_link_missing' });
    expect(resultOf(emitted).failed[0].error).toContain('{{externalLink}}');
    expect(materialsReleaseStore.claimMaterialsRelease).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('S3: externalLinkExpected:false plus a manually-introduced reviewer URL DOES call verifySuggestionToken', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'S',
        body: `Manually pasted:\nhttps://reviews.example.org/external/review/${TOKEN}`,
        externalLinkExpected: false,
      }],
      templateType: 'materials',
    });
    expect(verifySuggestionToken).toHaveBeenCalledWith(TOKEN);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });

  test('follow-up refuses a manually introduced reviewer URL and never verifies, mints, or dispatches it', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true, wmkf_reviewstatus: 100000001 });
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'Reminder',
        body: `Manually pasted:\nhttps://reviews.example.org/external/review/${TOKEN}`,
        externalLinkExpected: false,
      }],
      templateType: 'followup',
    });

    expect(verifySuggestionToken).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed[0]).toMatchObject({
      suggestionId: SUG_OK,
      code: 'external_link_forbidden',
    });
  });

  test('link-free follow-up dispatches without rotating token authority', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true, wmkf_reviewstatus: 100000001 });
    const emitted = await run({
      drafts: [{
        suggestionId: SUG_OK,
        subject: 'Reminder',
        body: 'Please use the link in your original materials email.',
        externalLinkExpected: false,
      }],
      templateType: 'followup',
    });

    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).sent).toHaveLength(1);
  });

  test('S4: zero JWTs when one was expected fails external_link_missing, no dispatch, batch continues to a healthy sibling', async () => {
    // Invitation's pre-existing body-integrity gate already skips a link-less
    // body as missing_secure_link before this gate is reached (see the
    // "never runs before the invitation body-integrity gate" pin below) — use
    // a non-invitation templateType to exercise THIS gate's own missing case.
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const SUG_OK2 = '55555555-5555-4555-8555-555555555555';
    SUGGESTIONS[SUG_OK2] = suggestion(SUG_OK2, { wmkf_accepted: true });
    PERSONS[`person-${SUG_OK2}`] = person(`person-${SUG_OK2}`);
    verifySuggestionToken.mockResolvedValueOnce({ ok: true, payload: { suggestionId: SUG_OK2, requestId: REQUEST_ID } });
    const emitted = await run({
      drafts: [
        { suggestionId: SUG_OK, subject: 'S', body: 'No link here.', externalLinkExpected: true },
        draft(SUG_OK2),
      ],
      templateType: 'materials',
    });
    const r = resultOf(emitted);
    expect(r.failed).toEqual([
      expect.objectContaining({
        suggestionId: SUG_OK,
        code: 'external_link_missing',
        error: expect.stringContaining('missing or no longer valid'),
      }),
    ]);
    expect(r.sent.map((s) => s.suggestionId)).toEqual([SUG_OK2]);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
  });

  test('S4: a missing/non-boolean externalLinkExpected marker fails external_link_expectation_missing (deploy-transition draft — a render predating this gate)', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'S', body: `Body:\nhttps://reviews.example.org/external/review/${TOKEN}` }],
      templateType: 'materials',
    });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'external_link_expectation_missing' });
  });

  test('S4: verifySuggestionToken reason hash_mismatch maps to external_link_superseded with the superseded-copy message', async () => {
    verifySuggestionToken.mockResolvedValueOnce({ ok: false, reason: 'hash_mismatch' });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed[0]).toMatchObject({
      suggestionId: SUG_OK,
      code: 'external_link_superseded',
      error: 'This email’s secure reviewer link was replaced by a newer preview. Regenerate the preview and send this recipient again.',
    });
  });

  test.each(['revoked', 'token_expires_passed', 'not_found', 'invalid_signature', 'expired'])(
    'S4: verifySuggestionToken reason %s maps to external_link_invalid with the generic message',
    async (reason) => {
      verifySuggestionToken.mockResolvedValueOnce({ ok: false, reason });
      const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
      expect(createAndSendEmail).not.toHaveBeenCalled();
      expect(resultOf(emitted).failed[0]).toMatchObject({
        suggestionId: SUG_OK,
        code: 'external_link_invalid',
        error: 'This email’s secure reviewer link is missing or no longer valid. Regenerate the preview and send this recipient again.',
      });
    },
  );

  test('S4: a verifySuggestionToken exception is a per-row failure (external_link_invalid), not a terminal batch error', async () => {
    verifySuggestionToken.mockRejectedValueOnce(new Error('Dataverse read failed'));
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(names(emitted)).not.toContain('error');
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed[0]).toMatchObject({ suggestionId: SUG_OK, code: 'external_link_invalid' });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('the token gate never runs before the invitation body-integrity gate (missing link short-circuits earlier, as skipped not failed)', async () => {
    const emitted = await run({
      drafts: [{ suggestionId: SUG_OK, subject: 'S', body: 'No link here.', externalLinkExpected: true }],
      templateType: 'invitation',
    });
    expect(verifySuggestionToken).not.toHaveBeenCalled();
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped[0]).toMatchObject({ suggestionId: SUG_OK, reason: 'missing_secure_link' });
  });

  test('a send-time mint failure is a per-row email_failed and healthy siblings continue', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const SUG_OK2 = '55555555-5555-4555-8555-555555555555';
    SUGGESTIONS[SUG_OK2] = suggestion(SUG_OK2, { wmkf_accepted: true });
    PERSONS[`person-${SUG_OK2}`] = person(`person-${SUG_OK2}`);
    verifySuggestionToken
      .mockResolvedValueOnce({ ok: true, payload: { suggestionId: SUG_OK, requestId: REQUEST_ID } })
      .mockResolvedValueOnce({ ok: true, payload: { suggestionId: SUG_OK2, requestId: REQUEST_ID } });
    mintAndStore
      .mockRejectedValueOnce(new Error('hash write failed'))
      .mockResolvedValueOnce({ jwt: TOKEN });

    const emitted = await run({
      drafts: [draft(SUG_OK), draft(SUG_OK2)],
      templateType: 'materials',
    });

    expect(names(emitted)).not.toContain('error');
    expect(resultOf(emitted).failed).toEqual([
      expect.objectContaining({
        suggestionId: SUG_OK,
        code: 'external_link_mint_failed',
        error: 'This email’s secure reviewer link could not be created. Try sending this recipient again.',
      }),
    ]);
    expect(resultOf(emitted).sent.map((row) => row.suggestionId)).toEqual([SUG_OK2]);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
  });

  test('send-time substitution changes only JWT path segments in edited subject and body', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    mintAndStore.mockResolvedValueOnce({ jwt: 'new.jwt.sig' });
    // Identical copies in subject AND body are a tolerated input (dedup to one
    // token); substitution must replace every occurrence while preserving
    // query strings and surrounding prose.
    const subject = `Prefix https://reviews.example.org/external/review/${TOKEN}?action=accept suffix`;
    const body = `Before\nhttps://reviews.example.org/external/review/${TOKEN}?x=1\nAfter`;

    await run({
      drafts: [{ suggestionId: SUG_OK, subject, body, externalLinkExpected: true }],
      templateType: 'materials',
    });

    expect(createAndSendEmail).toHaveBeenCalledWith(expect.objectContaining({
      subject: 'Prefix https://reviews.example.org/external/review/new.jwt.sig?action=accept suffix',
      body: expect.stringContaining('Before'),
    }));
    const html = createAndSendEmail.mock.calls[0][0].body;
    expect(html).toContain('https://reviews.example.org/external/review/new.jwt.sig?x=1');
    expect(html).toContain('After');
    expect(html).not.toContain(TOKEN);
  });
});

describe('send-emails-service — complete event message wording', () => {
  test('unconfirmed count appends "; N possibly sent (verify before retry)"; skipped wording drops "(no email)"', async () => {
    SUGGESTIONS = {
      [SUG_OK]: suggestion(SUG_OK),
      [SUG_NO_EMAIL]: suggestion(SUG_NO_EMAIL),
    };
    PERSONS = {
      [`person-${SUG_OK}`]: person(`person-${SUG_OK}`),
      [`person-${SUG_NO_EMAIL}`]: person(`person-${SUG_NO_EMAIL}`, { wmkf_emailaddress: null }),
    };
    createAndSendEmail.mockImplementationOnce(async () => { throw new Error('boom'); });
    const emitted = await run({
      drafts: [draft(SUG_OK), draft(SUG_NO_EMAIL)],
      templateType: 'invitation',
    });
    const complete = emitted.find((e) => e.event === 'complete').data;
    expect(complete.unconfirmed).toBe(1);
    expect(complete.message).toContain('; 1 possibly sent (verify before retry)');
    expect(complete.message).toContain('; 1 skipped');
    expect(complete.message).not.toContain('skipped (no email)');
  });
});

describe('cycle-config-loader — per-caller projection shape', () => {
  test('send-emails projection: short_code + review_template_blob_url + additional_attachments only', async () => {
    findByShortCode.mockResolvedValueOnce({
      shortCode: 'CYC',
      reviewTemplateBlobUrl: 'https://blob/template.docx',
      additionalAttachments: [{ pathname: 'cycle-materials/p.pdf' }],
      name: 'Cycle Name',
      programName: 'SE',
    });
    const out = await loadCycleConfigs(['CYC'], {
      fields: {
        review_template_blob_url: 'reviewTemplateBlobUrl',
        additional_attachments: 'additionalAttachments',
      },
    });
    expect(out.CYC).toEqual({
      short_code: 'CYC',
      review_template_blob_url: 'https://blob/template.docx',
      additional_attachments: [{ pathname: 'cycle-materials/p.pdf' }],
      review_deadline: undefined,
    });
  });

  test('render-emails projection: short_code + name/program_name/review_deadline/custom_fields only', async () => {
    findByShortCode.mockResolvedValueOnce({
      shortCode: 'CYC',
      name: 'Cycle Name',
      programName: 'SE',
      reviewDeadline: '2026-08-01',
      customFields: { honorarium: '500' },
      reviewTemplateBlobUrl: 'https://blob/template.docx',
    });
    const out = await loadCycleConfigs(['CYC'], {
      fields: {
        name: 'name',
        program_name: 'programName',
        review_deadline: 'reviewDeadline',
        custom_fields: 'customFields',
      },
    });
    expect(out.CYC).toEqual({
      short_code: 'CYC',
      name: 'Cycle Name',
      program_name: 'SE',
      review_deadline: '2026-08-01',
      custom_fields: { honorarium: '500' },
    });
  });

  test('missing/null cycles are silent; empty input returns {}', async () => {
    expect(await loadCycleConfigs([], { fields: {} })).toEqual({});
    findByShortCode.mockResolvedValueOnce(null);
    expect(await loadCycleConfigs(['NOPE'], { fields: {} })).toEqual({});
  });
});

// Reviewer Lifecycle Stage 6D: server-side draft fingerprint. Everywhere else
// in this file `run()` auto-stamps a MATCHING fingerprint (see autoStampDraft
// above) so pre-existing fixtures are unaffected; the tests below construct
// an explicit (pre-stamped, or deliberately invalid) fingerprint via the
// shared test helper to exercise the new gate itself.
describe('send-emails-service — Stage 6D draft fingerprint', () => {
  function fingerprintFor(over = {}) {
    return {
      templateType: 'materials',
      suggestionId: SUG_OK,
      suggestion: SUGGESTIONS[SUG_OK],
      person: PERSONS[`person-${SUG_OK}`],
      request: REQUEST,
      coPINames: [],
      cycle: {},
      honorariumAmount: 250,
      ...over,
    };
  }

  test('(a) a fingerprint matching send-time reads sends normally (no behavior change)', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });
    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(resultOf(emitted).skipped).toEqual([]);
  });

  test('(b) a request field changed after render is skipped draft_stale before any token mint or transport; stream still ends result -> complete', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const staleDraft = stampFingerprint(draft(SUG_OK), fingerprintFor());
    // A CRM edit to the title made after the preview was rendered, before send.
    REQUEST = { ...REQUEST, akoya_title: 'A CRM edit made after the preview was rendered' };

    const emitted = await run({ drafts: [staleDraft], templateType: 'materials' });

    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'draft_stale' }),
    ]);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 0, skipped: 1, total: 1 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('(c) a missing/malformed draftFingerprint is skipped draft_fingerprint_missing before any token mint or transport', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    const badDraft = { ...draft(SUG_OK), draftFingerprint: 'not-a-valid-hash' };

    const emitted = await run({ drafts: [badDraft], templateType: 'materials' });

    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'draft_fingerprint_missing' }),
    ]);
    expect(resultOf(emitted).stats).toMatchObject({ sent: 0, skipped: 1, total: 1 });
    expect(names(emitted).slice(-2)).toEqual(['result', 'complete']);
  });

  test('(c2) a draft with no draftFingerprint property at all is skipped draft_fingerprint_missing', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    // undefined (an own property, so auto-stamp does not fill it in) exercises
    // the exact `typeof !== 'string'` guard the service checks.
    const badDraft = { ...draft(SUG_OK), draftFingerprint: undefined };

    const emitted = await run({ drafts: [badDraft], templateType: 'materials' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'draft_fingerprint_missing' }),
    ]);
  });

  test('(d) skip ordering: a draft that is both not_accepted and stale reports not_accepted (existing guards win)', async () => {
    // wmkf_accepted stays false (default suggestion()) so the pre-existing
    // not_accepted guard fires before the fingerprint check ever runs.
    const staleDraft = stampFingerprint(draft(SUG_OK), fingerprintFor());
    REQUEST = { ...REQUEST, akoya_title: 'Edited after render' };

    const emitted = await run({ drafts: [staleDraft], templateType: 'materials' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'not_accepted' }),
    ]);
  });

  test('(d2) skip ordering: a stale invitation draft with a missing secure link reports draft_stale, not missing_secure_link', async () => {
    const noLinkDraft = {
      suggestionId: SUG_OK,
      subject: 'S',
      body: 'No link here.',
      externalLinkExpected: false,
    };
    const staleNoLinkDraft = stampFingerprint(noLinkDraft, fingerprintFor({ templateType: 'invitation' }));
    REQUEST = { ...REQUEST, akoya_title: 'Edited after render' };

    const emitted = await run({ drafts: [staleNoLinkDraft], templateType: 'invitation' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'draft_stale' }),
    ]);
  });

  test('(e) a co-PI added to the request after render is skipped draft_stale (the headline gap)', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    // Rendered when the request had NO co-PI.
    const renderedDraft = stampFingerprint(draft(SUG_OK), fingerprintFor({ coPINames: [] }));
    // A co-PI is added in Dynamics before this batch is sent.
    fetchCoPIs.mockResolvedValueOnce(['Dr. New CoPI']);

    const emitted = await run({ drafts: [renderedDraft], templateType: 'materials' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'draft_stale' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('an invitation preview is stale when the request Program Director changes before send', async () => {
    const previewed = stampFingerprint(draft(SUG_OK), fingerprintFor({ templateType: 'invitation' }));
    REQUEST = { ...REQUEST, _wmkf_programdirector_value: 'pd-b' };
    getSystemUserById.mockResolvedValue({
      systemuserid: 'pd-b', fullname: 'PD B', internalemailaddress: 'pd-b@wmkeck.org', isdisabled: false,
    });

    const emitted = await run({ drafts: [previewed], templateType: 'invitation' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'draft_stale' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('an assignment cleared after authorization is treated as invitation drift', async () => {
    REQUEST = { ...REQUEST, _wmkf_programdirector_value: null };

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' }, {
      authorizedProgramDirectorByRequestId: { [REQUEST_ID]: 'pd-1' },
    });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'program_director_changed' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test('a PD reassignment detected at the pre-mint read skips before mint or transport', async () => {
    let reads = 0;
    getRequestById.mockImplementation(async (id) => {
      reads += 1;
      if (reads === 1) return REQUEST; // send-time hydration sees the authorized PD
      return { ...REQUEST, _wmkf_programdirector_value: 'pd-b' }; // fresh pre-mint guard
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(reads).toBe(2);
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'program_director_changed' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test('an invitation with no server authorization snapshot is skipped before mint or transport', async () => {
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' }, {
      authorizedProgramDirectorByRequestId: null,
    });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'program_director_changed' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a fresh assignment read failure skips before mint or transport', async () => {
    let reads = 0;
    getRequestById.mockImplementation(async () => {
      reads += 1;
      if (reads === 1) return REQUEST;
      throw new Error('Dataverse request read failed');
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(reads).toBe(2);
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'program_director_changed' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
  });

  test('a PD change during token mint is rechecked after the delivery-bound await and withholds transport', async () => {
    mintAndStore.mockImplementationOnce(async () => {
      REQUEST = { ...REQUEST, _wmkf_programdirector_value: 'pd-b' };
      return { jwt: 'minted.before.pd.drift' };
    });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'program_director_changed' }),
    ]);
    expect(updateLifecycle).not.toHaveBeenCalled();
  });

  test('a mixed batch keeps an earlier healthy invite recorded when a later request is reassigned', async () => {
    SUGGESTIONS[SUG_OK_2] = suggestion(SUG_OK_2, {
      _wmkf_request_value: REQUEST_ID_2,
      wmkf_invited: false,
    });
    PERSONS[`person-${SUG_OK_2}`] = person(`person-${SUG_OK_2}`);
    let requestTwoReads = 0;
    getRequestById.mockImplementation(async (id) => {
      if (id === REQUEST_ID) return REQUEST;
      requestTwoReads += 1;
      return requestTwoReads === 1
        ? REQUEST_TWO
        : { ...REQUEST_TWO, _wmkf_programdirector_value: 'pd-new' };
    });
    getSystemUserById.mockImplementation(async (pdId) => ({
      systemuserid: pdId,
      fullname: pdId,
      internalemailaddress: `${pdId}@wmkeck.org`,
      isdisabled: false,
    }));

    const secondDraft = {
      ...draft(SUG_OK_2),
      body: `B\nhttps://reviews.example.org/external/review/${SUG_OK_2}.${REQUEST_ID_2}.sig`,
    };
    verifySuggestionToken.mockImplementation(async (jwt) => {
      const [suggestionId, requestId] = String(jwt).split('.');
      return { ok: true, payload: { suggestionId, requestId } };
    });

    const firstDraft = {
      ...draft(SUG_OK),
      body: `B\nhttps://reviews.example.org/external/review/${SUG_OK}.${REQUEST_ID}.sig`,
    };
    const emitted = await run({ drafts: [firstDraft, secondDraft], templateType: 'invitation' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK_2, reason: 'program_director_changed' }),
    ]);
    expect(resultOf(emitted).sent.map((row) => row.suggestionId)).toEqual([SUG_OK]);
    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(mockRecordDeliveredInvitation).toHaveBeenCalledTimes(1);
    expect(mockRecordDeliveredInvitation).toHaveBeenCalledWith({ suggestionId: SUG_OK, actingUserSystemId: 'u-1' });
  });

  test('a first-manual-invitation COI conflict skips before token mint and delivery bookkeeping', async () => {
    mockScreenFirstManualInvitationInstitutionCOI.mockRejectedValueOnce(coiError('manual_institution_coi'));

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledTimes(1);
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledWith({
      suggestionId: SUG_OK,
      expectedRequestId: REQUEST_ID,
      expectedPersonId: `person-${SUG_OK}`,
    });
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'manual_institution_coi' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mockRecordDeliveredInvitation).not.toHaveBeenCalled();
  });

  test('an unavailable first-manual-invitation COI check has its own actionable skip reason', async () => {
    mockScreenFirstManualInvitationInstitutionCOI.mockRejectedValueOnce(coiError('manual_institution_coi_unavailable'));

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'manual_institution_coi_unavailable' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mockRecordDeliveredInvitation).not.toHaveBeenCalled();
  });

  test('a COI conflict on the post-mint check withholds transport and invitation bookkeeping', async () => {
    mockScreenFirstManualInvitationInstitutionCOI
      .mockResolvedValueOnce({ applicable: true, screened: true, reason: 'clear' })
      .mockRejectedValueOnce(coiError('manual_institution_coi'));

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledTimes(2);
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenNthCalledWith(1, {
      suggestionId: SUG_OK,
      expectedRequestId: REQUEST_ID,
      expectedPersonId: `person-${SUG_OK}`,
    });
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenNthCalledWith(2, {
      suggestionId: SUG_OK,
      expectedRequestId: REQUEST_ID,
      expectedPersonId: `person-${SUG_OK}`,
    });
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'manual_institution_coi' }),
    ]);
    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mockRecordDeliveredInvitation).not.toHaveBeenCalled();
  });

  test('a later COI conflict preserves the earlier healthy invitation send and stamp', async () => {
    SUGGESTIONS[SUG_OK_2] = suggestion(SUG_OK_2, { _wmkf_request_value: REQUEST_ID_2 });
    PERSONS[`person-${SUG_OK_2}`] = person(`person-${SUG_OK_2}`);
    mockScreenFirstManualInvitationInstitutionCOI.mockImplementation(async ({ suggestionId }) => {
      if (suggestionId === SUG_OK_2) throw coiError('manual_institution_coi');
      return { applicable: true, screened: true, reason: 'clear' };
    });
    verifySuggestionToken.mockImplementation(async (jwt) => {
      const [suggestionId, requestId] = String(jwt).split('.');
      return { ok: true, payload: { suggestionId, requestId } };
    });

    const firstDraft = {
      ...draft(SUG_OK),
      body: `B\nhttps://reviews.example.org/external/review/${SUG_OK}.${REQUEST_ID}.sig`,
    };
    const secondDraft = {
      ...draft(SUG_OK_2),
      body: `B\nhttps://reviews.example.org/external/review/${SUG_OK_2}.${REQUEST_ID_2}.sig`,
    };
    const emitted = await run({ drafts: [firstDraft, secondDraft], templateType: 'invitation' });

    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledTimes(3);
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenNthCalledWith(1, {
      suggestionId: SUG_OK,
      expectedRequestId: REQUEST_ID,
      expectedPersonId: `person-${SUG_OK}`,
    });
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenNthCalledWith(2, {
      suggestionId: SUG_OK,
      expectedRequestId: REQUEST_ID,
      expectedPersonId: `person-${SUG_OK}`,
    });
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenNthCalledWith(3, {
      suggestionId: SUG_OK_2,
      expectedRequestId: REQUEST_ID_2,
      expectedPersonId: `person-${SUG_OK_2}`,
    });
    expect(resultOf(emitted).sent.map((row) => row.suggestionId)).toEqual([SUG_OK]);
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK_2, reason: 'manual_institution_coi' }),
    ]);
    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(mockRecordDeliveredInvitation).toHaveBeenCalledTimes(1);
    expect(mockRecordDeliveredInvitation).toHaveBeenCalledWith({ suggestionId: SUG_OK, actingUserSystemId: 'u-1' });
  });

  test('a hydrated first-manual invitation is withheld if the pre-mint screen says it is no longer applicable', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_sources: 'staff_manual' });
    expect(isFirstManualInvitation(SUGGESTIONS[SUG_OK])).toBe(true);
    mockScreenFirstManualInvitationInstitutionCOI.mockResolvedValueOnce({ applicable: false, screened: false });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledTimes(1);
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'manual_invitation_changed' }),
    ]);
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mockRecordDeliveredInvitation).not.toHaveBeenCalled();
  });

  test('a hydrated first-manual invitation is withheld if it leaves scope after mint', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_sources: 'staff_manual' });
    expect(isFirstManualInvitation(SUGGESTIONS[SUG_OK])).toBe(true);
    mockScreenFirstManualInvitationInstitutionCOI
      .mockResolvedValueOnce({ applicable: true, screened: true, reason: 'clear' })
      .mockResolvedValueOnce({ applicable: false, screened: false });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledTimes(2);
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'manual_invitation_changed' }),
    ]);
    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mockRecordDeliveredInvitation).not.toHaveBeenCalled();
  });

  test('a non-manual invitation remains sendable when both fresh screens say not applicable', async () => {
    expect(isFirstManualInvitation(SUGGESTIONS[SUG_OK])).toBe(false);

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledTimes(2);
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenNthCalledWith(1, {
      suggestionId: SUG_OK,
      expectedRequestId: REQUEST_ID,
      expectedPersonId: `person-${SUG_OK}`,
    });
    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenNthCalledWith(2, {
      suggestionId: SUG_OK,
      expectedRequestId: REQUEST_ID,
      expectedPersonId: `person-${SUG_OK}`,
    });
    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(resultOf(emitted).skipped).toEqual([]);
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
    expect(mockRecordDeliveredInvitation).toHaveBeenCalledTimes(1);
  });

  test('a fresh unknown-institution first-manual result latches the state and blocks a later non-applicable result', async () => {
    expect(isFirstManualInvitation(SUGGESTIONS[SUG_OK])).toBe(false);
    mockScreenFirstManualInvitationInstitutionCOI
      .mockResolvedValueOnce({ applicable: true, screened: false, reason: 'institution_unknown' })
      .mockResolvedValueOnce({ applicable: false, screened: false });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });

    expect(mockScreenFirstManualInvitationInstitutionCOI).toHaveBeenCalledTimes(2);
    expect(resultOf(emitted).skipped).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, reason: 'manual_invitation_changed' }),
    ]);
    expect(mintAndStore).toHaveBeenCalledTimes(1);
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(mockRecordDeliveredInvitation).not.toHaveBeenCalled();
  });

  test('non-invitation sends do not call the first-manual-invitation COI screen', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });

    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(resultOf(emitted).sent).toHaveLength(1);
    expect(mockScreenFirstManualInvitationInstitutionCOI).not.toHaveBeenCalled();
  });

  test('send-time selects widened to match render: person/request reads include the fingerprinted fields', async () => {
    SUGGESTIONS[SUG_OK] = suggestion(SUG_OK, { wmkf_accepted: true });
    await run({ drafts: [draft(SUG_OK)], templateType: 'materials' });

    expect(getPersonById).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      select: expect.stringContaining('wmkf_primaryaffiliation'),
    }));
    expect(getPersonById).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      select: expect.stringContaining('wmkf_organizationname'),
    }));
  });
});

describe('send-emails-service — Test Request isolation (Stage 1b)', () => {
  afterEach(() => { delete process.env.TEST_REQUEST_ISOLATION; });

  test('with the switch on, a reviewer email whose request cannot be resolved is refused, not sent unlinked', async () => {
    process.env.TEST_REQUEST_ISOLATION = 'on';
    REQUEST = { ...REQUEST, akoya_requestid: null };
    const emitted = await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed).toEqual([
      expect.objectContaining({
        suggestionId: SUG_OK,
        error: 'The request for this reviewer could not be resolved, so the email was not sent.',
      }),
    ]);
  });

  test('with the switch on, a test request is refused before any reviewer-token mint', async () => {
    process.env.TEST_REQUEST_ISOLATION = 'on';
    REQUEST = { ...REQUEST, wmkf_istestrequest: true, wmkf_testcreationrunid: '22222222-2222-4222-8222-222222222222' };
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(mintAndStore).not.toHaveBeenCalled();
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).failed).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, code: 'test_request_reviewer_email_unbound' }),
    ]);
  });

  test('a Request changing at the send-time binding check is a definite non-send', async () => {
    process.env.TEST_REQUEST_ISOLATION = 'on';
    mintAndStore.mockImplementationOnce(async () => {
      REQUEST = { ...REQUEST, wmkf_istestrequest: true, wmkf_testcreationrunid: '22222222-2222-4222-8222-222222222222' };
      return { jwt: 'aaa.bbb.ccc' };
    });
    const emitted = await run({ drafts: [draft(SUG_OK)], templateType: 'invitation' });
    expect(createAndSendEmail).not.toHaveBeenCalled();
    expect(resultOf(emitted).unconfirmed).toEqual([]);
    expect(resultOf(emitted).failed).toEqual([
      expect.objectContaining({ suggestionId: SUG_OK, code: 'test_request_reviewer_email_unbound' }),
    ]);
  });

  test('with the switch off, behavior is unchanged', async () => {
    REQUEST = { ...REQUEST, akoya_requestid: null };
    await run({ drafts: [followupDraft(SUG_OK)], templateType: 'followup' });
    expect(createAndSendEmail).toHaveBeenCalledTimes(1);
  });
});
