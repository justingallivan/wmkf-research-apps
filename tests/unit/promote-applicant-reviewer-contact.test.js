/**
 * @jest-environment node
 *
 * Fix (S306): promoting an applicant-suggested reviewer must persist the PD's
 * hand-corrections (the "lowest-trust input" routinely has no email or a wrong-
 * namesake identity). Previously promote-applicant-reviewer ONLY flipped
 * wmkf_selected=true, so the corrected contact was dropped. Now it flips selected
 * first, then writes ONLY the client-marked manual fields to the suggestion's OWN
 * person record, forcing source 'manual', and reports a partial-success contactError
 * (instead of failing the promote) when the email collides with another record.
 */

const getRequestById = jest.fn(async () => ({ akoya_requestid: 'req', wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } }));
jest.mock('../../lib/dataverse/adapters/grant-request.js', () => ({
  getById: (...a) => getRequestById(...a),
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle.js', () => ({
  linkedCycleExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  linkedCycleCode: (row) => row?.wmkf_GrantCycle?.wmkf_cyclecode ?? null,
}));
jest.mock('../../lib/utils/auth', () => ({
  requireAppAccess: jest.fn(async () => ({ session: { user: { dynamicsSystemuserId: 'sys-1' } } })),
}));
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability', () => ({
  resolveReviewerBindCapability: jest.fn(async ({ personId }) => ({
    kind: 'ordinary',
    person: await require('../../lib/dataverse/adapters/potential-reviewer').getById(personId),
  })),
}));
jest.mock('../../lib/services/dynamics-context', () => ({
  bypassDynamicsRestrictions: jest.fn((_label, fn) => fn()),
}));
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  __esModule: true,
  findById: jest.fn(),
  selectIfUnengaged: jest.fn(async () => ({ selected: true })),
  APPLICANT_DISPOSITION_MAP: { recommended: 100000000 },
}));
let mockPersonEmail = null;
let mockPersonEmailSource = null;
jest.mock('../../lib/dataverse/adapters/potential-reviewer', () => ({
  __esModule: true,
  update: jest.fn(async (_id, updates) => {
    if (updates?.email) mockPersonEmail = updates.email;
    if (updates?.emailSource !== undefined) mockPersonEmailSource = updates.emailSource;
  }),
  getById: jest.fn(async () => ({
    wmkf_potentialreviewersid: '22222222-2222-2222-2222-222222222222',
    wmkf_emailaddress: mockPersonEmail,
    wmkf_emailsource: mockPersonEmailSource,
    statecode: 0,
  })),
  findByEmailCandidates: jest.fn(async () => ({
    one: true,
    id: '22222222-2222-2222-2222-222222222222',
    row: { wmkf_potentialreviewersid: '22222222-2222-2222-2222-222222222222', statecode: 0 },
  })),
}));
jest.mock('../../lib/dataverse/adapters/researcher', () => ({
  __esModule: true,
  updateById: jest.fn(async () => undefined),
}));
jest.mock('../../lib/dataverse/duplicate-key', () => ({ translateDuplicateKeyError: jest.fn() }));
jest.mock('../../lib/services/reviewer-roster-store', () => ({
  __esModule: true,
  findCandidateBySuggestion: jest.fn(async () => null), // no roster row by default → no backfill
  finalizeCandidatePromotion: jest.fn(async () => ({ saved: true })),
  findAddressTrustReceipt: jest.fn(async () => null),
}));
jest.mock('../../lib/services/notification-service', () => ({
  __esModule: true,
  default: { notify: jest.fn(async () => ({ id: 'alert-1' })) },
}));

const suggestionAdapter = require('../../lib/dataverse/adapters/reviewer-suggestion');
const potentialReviewerAdapter = require('../../lib/dataverse/adapters/potential-reviewer');
const researcherAdapter = require('../../lib/dataverse/adapters/researcher');
const { translateDuplicateKeyError } = require('../../lib/dataverse/duplicate-key');
const { findCandidateBySuggestion, finalizeCandidatePromotion, findAddressTrustReceipt } = require('../../lib/services/reviewer-roster-store');

const REQUEST_ID = '11111111-1111-1111-1111-111111111111';
const SUGGESTION_ID = '33333333-3333-3333-3333-333333333333';
const PERSON_ID = '22222222-2222-2222-2222-222222222222';
const { emailConfidence } = jest.requireActual('../../lib/utils/reviewer-invite');

const SAFE_ROSTER_CANDIDATE = {
  candidateKey: 'candidate:applicant',
  suggestionId: SUGGESTION_ID,
  identityStatus: 'probable',
  needsIdentification: false,
};

function mockAddressReceipt(email) {
  findAddressTrustReceipt.mockResolvedValue({
    receiptId: `receipt:${email}`,
    personConfirmed: true,
    email,
    evidenceType: 'institution_page',
    evidenceUrl: 'https://example.edu/reviewer',
    attestedAt: '2026-07-31T12:00:00.000Z',
  });
}

function mockRes() {
  const res = {};
  res.statusCode = 200;
  res.body = null;
  res.status = jest.fn((c) => { res.statusCode = c; return res; });
  res.json = jest.fn((b) => { res.body = b; return res; });
  res.setHeader = jest.fn();
  return res;
}

describe('promote-applicant-reviewer — persist hand-corrections', () => {
  let handler;

  beforeAll(() => {
    handler = require('../../pages/api/workbench/promote-applicant-reviewer').default;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPersonEmail = 'existing@example.org';
    mockPersonEmailSource = 'scholarly_multi';
    potentialReviewerAdapter.update.mockImplementation(async (_id, updates) => {
      if (updates?.email) mockPersonEmail = updates.email;
      if (updates?.emailSource !== undefined) mockPersonEmailSource = updates.emailSource;
    });
    potentialReviewerAdapter.getById.mockImplementation(async () => ({
      wmkf_potentialreviewersid: PERSON_ID,
      wmkf_emailaddress: mockPersonEmail,
      wmkf_emailsource: mockPersonEmailSource,
      _etag: 'W/"person"',
      statecode: 0,
    }));
    finalizeCandidatePromotion.mockResolvedValue({ saved: true });
    suggestionAdapter.findById.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      _wmkf_request_value: REQUEST_ID,
      _wmkf_potentialreviewer_value: PERSON_ID,
      wmkf_applicantdisposition: 100000000, // recommended
    });
    findCandidateBySuggestion.mockResolvedValue(SAFE_ROSTER_CANDIDATE);
  });

  test('flips selected and persists the marked contact, stamping email manual', async () => {
    mockAddressReceipt('ava.mercer@example.org');
    const req = {
      method: 'POST',
      body: {
        requestId: REQUEST_ID,
        suggestionId: SUGGESTION_ID,
        contact: { affiliation: 'Example Research Lab', email: 'ava.mercer@example.org' },
        // A bogus client person id must be IGNORED — the route uses findById's value.
        potentialReviewerId: '99999999-9999-9999-9999-999999999999',
      },
    };
    const res = mockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.partialSuccess).toBe(false);
    expect(res.body.savedFields).toEqual(expect.arrayContaining(['affiliation', 'email']));

    // selected flipped.
    expect(suggestionAdapter.selectIfUnengaged).toHaveBeenCalledWith(
      SUGGESTION_ID, expect.anything(),
    );
    // Writes target the suggestion's OWN person, never the client-supplied id.
    expect(potentialReviewerAdapter.update).toHaveBeenCalledWith(PERSON_ID, { affiliation: 'Example Research Lab' }, expect.anything());
    expect(potentialReviewerAdapter.update).toHaveBeenCalledWith(PERSON_ID, expect.objectContaining({
      email: 'ava.mercer@example.org',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }), expect.anything());
    expect(potentialReviewerAdapter.update).not.toHaveBeenCalledWith('99999999-9999-9999-9999-999999999999', expect.anything(), expect.anything());
    // S387: emailSource is forced manual in the SAME patch as the address, never as a
    // follow-up write — a source must not be able to outlive the address it describes.
    expect(researcherAdapter.updateById).not.toHaveBeenCalledWith(
      PERSON_ID, { emailSource: 'manual' }, expect.anything(),
    );
  });

  test('email collision withholds promotion and returns a conflict', async () => {
    mockAddressReceipt('ava.mercer@example.org');
    potentialReviewerAdapter.update.mockImplementation(async (_id, updates) => {
      if (updates && 'email' in updates) throw new Error('alt-key duplicate');
      return undefined;
    });
    translateDuplicateKeyError.mockReturnValue({ field: 'wmkf_emailaddress', value: 'ava.mercer@example.org' });

    const req = {
      method: 'POST',
      body: {
        requestId: REQUEST_ID,
        suggestionId: SUGGESTION_ID,
        contact: { affiliation: 'Example Research Lab', email: 'ava.mercer@example.org' },
      },
    };
    const res = mockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(409);
    expect(res.body.contactError).toMatchObject({ code: 'email_conflict', value: 'ava.mercer@example.org' });
    expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
  });

  test('no contact payload: behaves as a plain promote (selected only)', async () => {
    const req = { method: 'POST', body: { requestId: REQUEST_ID, suggestionId: SUGGESTION_ID } };
    const res = mockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.partialSuccess).toBe(false);
    expect(res.body.savedFields).toEqual([]);
    expect(suggestionAdapter.selectIfUnengaged).toHaveBeenCalledWith(SUGGESTION_ID, expect.anything());
    expect(potentialReviewerAdapter.update).not.toHaveBeenCalled();
    expect(researcherAdapter.updateById).not.toHaveBeenCalled();
  });

  test('a wrong-request suggestion is rejected before any write', async () => {
    suggestionAdapter.findById.mockResolvedValue({
      _wmkf_request_value: '00000000-0000-0000-0000-000000000000',
      _wmkf_potentialreviewer_value: PERSON_ID,
      wmkf_applicantdisposition: 100000000,
    });
    const req = { method: 'POST', body: { requestId: REQUEST_ID, suggestionId: SUGGESTION_ID, contact: { email: 'reviewer@example.org' } } };
    const res = mockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(404);
    expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
    expect(potentialReviewerAdapter.update).not.toHaveBeenCalled();
  });
});

// B1 (S317): promote must also persist the VETTED enrichment email that
// enrich-recommended wrote to the roster but not to Dataverse — read server-side by
// requestId+suggestionId (id anchor), gated exactly like save-candidates, idempotent.
describe('promote-applicant-reviewer — B1 enriched-email backfill', () => {
  let handler;
  beforeAll(() => { handler = require('../../pages/api/workbench/promote-applicant-reviewer').default; });
  beforeEach(() => {
    jest.clearAllMocks();
    // Restore clean adapter defaults — clearAllMocks clears calls but NOT the throwing
    // mockImplementation the describe-1 collision test installs, which would leak here.
    mockPersonEmail = null;
    mockPersonEmailSource = null;
    potentialReviewerAdapter.update.mockImplementation(async (_id, updates) => {
      if (updates?.email) mockPersonEmail = updates.email;
      if (updates?.emailSource !== undefined) mockPersonEmailSource = updates.emailSource;
    });
    potentialReviewerAdapter.getById.mockImplementation(async () => ({
      wmkf_potentialreviewersid: PERSON_ID,
      wmkf_emailaddress: mockPersonEmail,
      wmkf_emailsource: mockPersonEmailSource,
      _etag: 'W/"person"',
      statecode: 0,
    }));
    researcherAdapter.updateById.mockResolvedValue(undefined);
    suggestionAdapter.findById.mockResolvedValue({
      wmkf_appreviewersuggestionid: SUGGESTION_ID,
      _wmkf_request_value: REQUEST_ID,
      _wmkf_potentialreviewer_value: PERSON_ID,
      wmkf_applicantdisposition: 100000000,
    });
    findCandidateBySuggestion.mockResolvedValue(SAFE_ROSTER_CANDIDATE);
    finalizeCandidatePromotion.mockResolvedValue({ saved: true });
  });

  const promote = async () => {
    const req = { method: 'POST', body: { requestId: REQUEST_ID, suggestionId: SUGGESTION_ID } }; // NO manual contact
    const res = mockRes();
    await handler(req, res);
    return res;
  };

  test('backfills a vetted roster email, stamping the roster source (NOT manual)', async () => {
    mockAddressReceipt('noor.patel@example.org');
    findCandidateBySuggestion.mockResolvedValue({
      ...SAFE_ROSTER_CANDIDATE,
      email: 'noor.patel@example.org',
      emailSource: 'claude_search',
      emailPersistAllowed: true,
    });
    const res = await promote();

    expect(res.statusCode).toBe(200);
    expect(res.body.savedFields).toContain('email');
    expect(res.body.partialSuccess).toBe(false);
    // Read is id-anchored on requestId + suggestionId.
    expect(findCandidateBySuggestion).toHaveBeenCalledWith(REQUEST_ID, SUGGESTION_ID);
    // Email written to the suggestion's OWN person.
    expect(potentialReviewerAdapter.update).toHaveBeenCalledWith(PERSON_ID, expect.objectContaining({
      email: 'noor.patel@example.org',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }), expect.anything());
    // Source forced from the vetted roster provenance — NOT 'manual' — and written in the
    // SAME patch as the address (S387), not as a follow-up call.
    expect(researcherAdapter.updateById).not.toHaveBeenCalledWith(PERSON_ID, { emailSource: 'claude_search' }, expect.anything());
  });

  // Advise-only (owner decision 2026-12-29): an address the system would not
  // vouch for is still used, labelled with its real (search) source so Invite
  // warns about it. It is never marked staff-verified.
  test('an unvouched search address is backfilled as a search address, not as verified', async () => {
    findCandidateBySuggestion.mockResolvedValue({
      ...SAFE_ROSTER_CANDIDATE,
      email: 'reviewer@example.org',
      emailSource: 'serp_search',
      emailPersistAllowed: false,
    });
    const res = await promote();
    expect(res.statusCode).toBe(200);
    expect(suggestionAdapter.selectIfUnengaged).toHaveBeenCalled();
    expect(mockPersonEmail).toBe('reviewer@example.org');
    expect(mockPersonEmailSource).toBe('serp_search');
  });

  test('a fill is refused when another request stored a different address first', async () => {
    findCandidateBySuggestion.mockResolvedValue({
      ...SAFE_ROSTER_CANDIDATE,
      email: 'reviewer@example.org',
      emailSource: 'serp_search',
      emailPersistAllowed: false,
    });
    const realGetById = potentialReviewerAdapter.getById.getMockImplementation();
    let reads = 0;
    potentialReviewerAdapter.getById.mockImplementation(async (...args) => {
      reads += 1;
      // The plan reads an empty record; a concurrent request then stores an address.
      if (reads === 2) mockPersonEmail = 'someone-else@example.org';
      return realGetById(...args);
    });
    const res = await promote();
    potentialReviewerAdapter.getById.mockImplementation(realGetById);
    expect(res.statusCode).not.toBe(200);
    expect(mockPersonEmail).toBe('someone-else@example.org');
    expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
  });

  // The card showed an address; adding must use that address or refuse.
  describe('expected address from the card', () => {
    const unresolved = { ...SAFE_ROSTER_CANDIDATE, needsIdentification: true, identityStatus: 'unresolved' };
    const promoteExpecting = async (expectedAddress) => {
      const req = { method: 'POST', body: { requestId: REQUEST_ID, suggestionId: SUGGESTION_ID, expectedAddress } };
      const res = mockRes();
      await handler(req, res);
      return res;
    };

    test('adds when the stored address is the one the card showed', async () => {
      findCandidateBySuggestion.mockResolvedValue(unresolved);
      mockPersonEmail = 'listed@example.org';
      const res = await promoteExpecting(' Listed@Example.org ');
      expect(res.statusCode).toBe(200);
      expect(suggestionAdapter.selectIfUnengaged).toHaveBeenCalled();
    });

    test('capitalisation and spacing in the stored address are not a change, with a saved verification', async () => {
      findCandidateBySuggestion.mockResolvedValue(unresolved);
      mockAddressReceipt('listed@example.org');
      mockPersonEmail = ' Listed@Example.ORG ';
      const res = await promoteExpecting('listed@example.org');
      expect(res.statusCode).toBe(200);
      expect(suggestionAdapter.selectIfUnengaged).toHaveBeenCalled();
    });

    test('refuses before any write when the stored address has changed', async () => {
      findCandidateBySuggestion.mockResolvedValue(unresolved);
      mockPersonEmail = 'changed@example.org';
      const res = await promoteExpecting('listed@example.org');
      expect(res.statusCode).toBe(409);
      expect(res.body).toMatchObject({ code: 'reviewer_address_changed' });
      expect(potentialReviewerAdapter.update).not.toHaveBeenCalled();
      expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
      expect(mockPersonEmail).toBe('changed@example.org');
    });
  });

  // Another request corrects the address at some point during the add. Whichever
  // record read first sees the correction, the add must stop before selecting the
  // reviewer and must leave the correction in place.
  describe.each([
    ['with no saved verification', false],
    ['with a saved verification of the displayed address', true],
  ])('a concurrent address correction, %s', (_label, withReceipt) => {
    test.each([1, 2, 3, 4, 5, 6, 7, 8])('seen first on record read %i', async (changeOnRead) => {
      findCandidateBySuggestion.mockResolvedValue({ ...SAFE_ROSTER_CANDIDATE, needsIdentification: true, identityStatus: 'unresolved' });
      if (withReceipt) mockAddressReceipt('listed@example.org');
      else findAddressTrustReceipt.mockResolvedValue(null);
      mockPersonEmail = 'listed@example.org';
      const realGetById = potentialReviewerAdapter.getById.getMockImplementation();
      let reads = 0;
      let changedBeforeSelection = null;
      potentialReviewerAdapter.getById.mockImplementation(async (...args) => {
        reads += 1;
        if (reads === changeOnRead) {
          changedBeforeSelection = suggestionAdapter.selectIfUnengaged.mock.calls.length === 0;
          mockPersonEmail = 'corrected@example.org';
        }
        return realGetById(...args);
      });
      const req = { method: 'POST', body: { requestId: REQUEST_ID, suggestionId: SUGGESTION_ID, expectedAddress: 'listed@example.org' } };
      const res = mockRes();
      await handler(req, res);
      potentialReviewerAdapter.getById.mockImplementation(realGetById);

      if (changedBeforeSelection) {
        expect(res.statusCode).toBe(409);
        // Earlier guards may be the first to notice; each is a refusal to reload from.
        expect(['reviewer_address_changed', 'email_conflict', 'contact_claim_mismatch']).toContain(res.body.code);
        expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
        expect(mockPersonEmail).toBe('corrected@example.org');
      } else {
        // The record was never read that many times before selection.
        expect(res.statusCode).toBe(200);
        expect(suggestionAdapter.selectIfUnengaged.mock.calls[0][1].expectedPair).toEqual({ requestId: REQUEST_ID, personId: PERSON_ID });
        if (!withReceipt) expect(potentialReviewerAdapter.update).not.toHaveBeenCalled();
      }
    });
  });

  test('a roster card with no address at all is still withheld', async () => {
    findCandidateBySuggestion.mockResolvedValue({ ...SAFE_ROSTER_CANDIDATE, email: undefined, emailSource: undefined });
    const res = await promote();
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ code: 'missing_verified_email' });
    expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
  });

  // Advise-only (owner decision 2026-12-29): an unresolved identity and an
  // unchecked address no longer withhold an applicant-named reviewer.
  test('promotes an identity-unresolved reviewer with an unchecked address, without marking it verified', async () => {
    findCandidateBySuggestion.mockResolvedValue({
      ...SAFE_ROSTER_CANDIDATE,
      email: 'reviewer@example.org',
      emailSource: 'affiliation',
      emailPersistAllowed: true,
      needsIdentification: true,
    });
    const res = await promote();
    expect(res.statusCode).toBe(200);
    expect(suggestionAdapter.selectIfUnengaged).toHaveBeenCalled();
    for (const [, fields] of potentialReviewerAdapter.update.mock.calls) {
      expect(fields.emailSource).not.toBe('staff_verified');
      expect(fields.addressTrustStateJson).toBeUndefined();
    }
  });

  // An unconfirmed identity must never deliver an address that Invite treats
  // as send-ready, whichever rule marked the identity unconfirmed.
  test.each([
    ['needsIdentification', { needsIdentification: true }],
    ['an unresolved identity status', { identityStatus: 'unresolved' }],
    ['an unresolved verification status', { verificationStatus: 'unresolved' }],
    ['an ambiguous verification status', { verificationStatus: 'ambiguous' }],
    ['an institution mismatch', { institutionMismatch: true }],
    ['an unresolved contact status', { contactStatus: 'unresolved' }],
  ])('an ORCID-sourced address on a card with %s is stored without a send-ready source', async (_label, patch) => {
    findCandidateBySuggestion.mockResolvedValue({
      ...SAFE_ROSTER_CANDIDATE,
      email: 'reviewer@example.org',
      emailSource: 'orcid',
      emailPersistAllowed: true,
      ...patch,
    });
    const res = await promote();
    expect(res.statusCode).toBe(200);
    expect(mockPersonEmail).toBe('reviewer@example.org');
    expect(mockPersonEmailSource).not.toBe('orcid');
    expect(emailConfidence({ email: mockPersonEmail, emailSource: mockPersonEmailSource }).action).not.toBe('ready');
    for (const [, fields] of potentialReviewerAdapter.update.mock.calls) {
      expect(fields.addressTrustStateJson).toBeUndefined();
    }
  });

  test('a confirmed identity keeps its ORCID-sourced address send-ready', async () => {
    findCandidateBySuggestion.mockResolvedValue({
      ...SAFE_ROSTER_CANDIDATE,
      email: 'reviewer@example.org',
      emailSource: 'orcid',
      emailPersistAllowed: true,
    });
    const res = await promote();
    expect(res.statusCode).toBe(200);
    expect(mockPersonEmailSource).toBe('orcid');
  });

  test('same research-only email still binds the exact staff attestation', async () => {
    mockAddressReceipt('existing@example.org');
    findCandidateBySuggestion.mockResolvedValue({ ...SAFE_ROSTER_CANDIDATE, email: 'existing@example.org', emailSource: 'claude_search', emailPersistAllowed: true });
    mockPersonEmail = 'existing@example.org';
    mockPersonEmailSource = 'claude_search';
    const res = await promote();
    expect(res.statusCode).toBe(200);
    expect(res.body.savedFields).toContain('email');
    expect(potentialReviewerAdapter.update).toHaveBeenCalledWith(PERSON_ID, expect.objectContaining({
      email: 'existing@example.org',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }), expect.anything());
  });

  test('a manual email wins: backfill is skipped after the eligibility read', async () => {
    mockAddressReceipt('manual@example.org');
    findCandidateBySuggestion.mockResolvedValue({ ...SAFE_ROSTER_CANDIDATE, email: 'roster@example.org', emailSource: 'claude_search', emailPersistAllowed: true });
    const req = { method: 'POST', body: { requestId: REQUEST_ID, suggestionId: SUGGESTION_ID, contact: { email: 'manual@example.org' } } };
    const res = mockRes();
    await handler(req, res);
    // Manual email persisted; the one roster read is the eligibility boundary,
    // and no separate email-backfill lookup occurs.
    expect(potentialReviewerAdapter.update).toHaveBeenCalledWith(PERSON_ID, expect.objectContaining({
      email: 'manual@example.org',
      emailSource: 'staff_verified',
      addressTrustStateJson: expect.any(String),
    }), expect.anything());
    // S387: one atomic patch, not an address write followed by a source write.
    expect(researcherAdapter.updateById).not.toHaveBeenCalledWith(
      PERSON_ID, { emailSource: 'manual' }, expect.anything(),
    );
    expect(findCandidateBySuggestion).toHaveBeenCalledTimes(1);
  });

  test('duplicate-email collision on backfill withholds promotion', async () => {
    mockAddressReceipt('duplicate@example.org');
    findCandidateBySuggestion.mockResolvedValue({ ...SAFE_ROSTER_CANDIDATE, email: 'duplicate@example.org', emailSource: 'serp_search', emailPersistAllowed: true });
    potentialReviewerAdapter.update.mockImplementation(async (_id, updates) => {
      if (updates && 'email' in updates) throw new Error('alt-key duplicate');
      return undefined;
    });
    translateDuplicateKeyError.mockReturnValue({ field: 'wmkf_emailaddress', value: 'duplicate@example.org' });
    const res = await promote();
    expect(res.statusCode).toBe(409);
    expect(res.body.contactError).toMatchObject({ code: 'email_conflict', value: 'duplicate@example.org' });
    expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
  });

  test('no roster row (legacy / no id anchor): fails closed before promotion', async () => {
    findCandidateBySuggestion.mockResolvedValue(null);
    const res = await promote();
    expect(res.statusCode).toBe(422);
    expect(res.body).toMatchObject({ code: 'identity_verification_required' });
    expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
    expect(potentialReviewerAdapter.update).not.toHaveBeenCalled();
  });

  test('a manual email that COLLIDES is not silently overwritten by the roster email', async () => {
    mockAddressReceipt('manual@example.org');
    // PD typed a conflicting email; the manual write 409s → not in savedFields.
    findCandidateBySuggestion.mockResolvedValue({ ...SAFE_ROSTER_CANDIDATE, email: 'roster@example.org', emailSource: 'claude_search', emailPersistAllowed: true });
    potentialReviewerAdapter.update.mockImplementation(async (_id, updates) => {
      if (updates && 'email' in updates) throw new Error('alt-key duplicate');
      return undefined;
    });
    translateDuplicateKeyError.mockReturnValue({ field: 'wmkf_emailaddress', value: 'manual@example.org' });
    const req = { method: 'POST', body: { requestId: REQUEST_ID, suggestionId: SUGGESTION_ID, contact: { email: 'manual@example.org' } } };
    const res = mockRes();
    await handler(req, res);
    // The PD's explicit choice routes to merge — backfill must NOT run.
    expect(findCandidateBySuggestion).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(409);
    expect(res.body.contactError).toMatchObject({ code: 'email_conflict', value: 'manual@example.org' });
    expect(suggestionAdapter.selectIfUnengaged).not.toHaveBeenCalled();
  });
});
