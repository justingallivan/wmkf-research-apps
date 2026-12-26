/**
 * @jest-environment node
 *
 * lib/services/workbench/manual-reviewer-service — logic-level tests
 * (adapters mocked), Stage 4 series A extraction. Pins the typed-error
 * envelopes (all 409 conflict codes, in-pipeline 400s, 404) and the
 * exclusion-before-enrichment ordering the route characterization also pins.
 */

const getRequestById = jest.fn();
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  getById: (...a) => getRequestById(...a),
}));

// Grant Cycle link helpers: real strings and the real row reader, without the
// restriction context the adapter-mocked service never establishes.
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  linkedCycleCode: (row) => {
    const code = row?.wmkf_GrantCycle?.wmkf_cyclecode;
    return typeof code === 'string' && /^[JD]\d{2}$/.test(code) ? code : null;
  },
}));

const PR = '11111111-2222-3333-4444-555555555555';
const CONTACT = '22222222-3333-4444-5555-666666666666';
const createReviewer = jest.fn();
const getReviewerById = jest.fn();
const setContactLink = jest.fn(async () => ({ action: 'link' }));
const findAllByExactEmail = jest.fn(async () => []);
jest.mock('../../lib/dataverse/adapters/potential-reviewer', () => ({
  create: (...a) => createReviewer(...a),
  getById: (...a) => getReviewerById(...a),
  setContactLink: (...a) => setContactLink(...a),
  findAllByExactEmail: (...a) => findAllByExactEmail(...a),
}));

const assertReviewerIsolationReady = jest.fn();
const resolveReviewerBindCapability = jest.fn(async () => ({ kind: 'ordinary' }));
jest.mock('../../lib/services/test-requests/synthetic-reviewer-capability.js', () => ({
  assertReviewerIsolationReady: (...a) => assertReviewerIsolationReady(...a),
  resolveReviewerBindCapability: (...a) => resolveReviewerBindCapability(...a),
}));

const getContactById = jest.fn();
jest.mock('../../lib/dataverse/adapters/contact', () => ({
  getById: (...a) => getContactById(...a),
}));

const upsertByPotentialReviewer = jest.fn(async () => ({ id: 'pr-1', created: false }));
jest.mock('../../lib/dataverse/adapters/researcher', () => ({
  upsertByPotentialReviewer: (...a) => upsertByPotentialReviewer(...a),
}));

const ensureStaffManualCandidate = jest.fn();
jest.mock('../../lib/dataverse/adapters/reviewer-suggestion', () => ({
  ensureStaffManualCandidate: (...a) => ensureStaffManualCandidate(...a),
}));

const lookupReviewerIdentity = jest.fn();
jest.mock('../../lib/services/reviewer-identity-lookup', () => ({
  lookupReviewerIdentity: (...a) => lookupReviewerIdentity(...a),
}));

import { addManualReviewer, ManualReviewerError } from '../../lib/services/workbench/manual-reviewer-service';
import { ServiceHttpError } from '../../lib/services/service-http-error';

const REQ = '11111111-1111-1111-1111-111111111111';

const args = (over = {}) => ({
  requestId: REQ,
  name: 'Ada Lovelace',
  email: '',
  affiliation: '',
  note: '',
  referredBy: '',
  orcid: null,
  resolution: null,
  actingUserSystemId: 'u-1',
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  findAllByExactEmail.mockResolvedValue([]);
  resolveReviewerBindCapability.mockResolvedValue({ kind: 'ordinary' });
  getRequestById.mockResolvedValue({
    akoya_requestid: REQ,
    akoya_title: 'Manual add proposal',
    wmkf_meetingdate: '2026-06-01',
    wmkf_GrantCycle: { wmkf_cyclecode: 'J26' },
    _wmkf_programareaserved_value_formatted: 'Science',
  });
  createReviewer.mockResolvedValue({ id: PR, created: true });
  getReviewerById.mockResolvedValue({ wmkf_potentialreviewersid: PR });
  getContactById.mockResolvedValue(null);
  lookupReviewerIdentity.mockResolvedValue({ outcome: 'none' });
  ensureStaffManualCandidate.mockResolvedValue({ id: 'sug-1', created: true, selected: true });
});

test('a hidden cast email owner blocks a new person before creation', async () => {
  findAllByExactEmail.mockResolvedValue([{ wmkf_issyntheticreviewer: true, wmkf_potentialreviewersid: PR }]);
  await expect(addManualReviewer(args({ email: 'cast@example.edu' })))
    .rejects.toMatchObject({ code: 'synthetic_reviewer_email_collision' });
  expect(createReviewer).not.toHaveBeenCalled();
});

test('explicit reuse of a cast person refuses before a person write or suggestion bind', async () => {
  resolveReviewerBindCapability.mockRejectedValueOnce(Object.assign(new Error('cast refused'), {
    code: 'synthetic_reviewer_not_bindable',
  }));
  await expect(addManualReviewer(args({ resolution: { mode: 'reuse_reviewer', reviewerId: PR } })))
    .rejects.toMatchObject({ code: 'synthetic_reviewer_not_bindable' });
  expect(createReviewer).not.toHaveBeenCalled();
  expect(ensureStaffManualCandidate).not.toHaveBeenCalled();
});

test('404: unresolvable request → ServiceHttpError with historical message', async () => {
  getRequestById.mockRejectedValue(new Error('nope'));
  const err = await addManualReviewer(args()).catch((e) => e);
  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(404);
  expect(err.message).toBe(`No request found for ${REQ}`);
});

test('409 resolution_required: candidates outcome without explicit resolution carries the lookup in body', async () => {
  const lookup = { outcome: 'candidates', candidates: [{ reviewerId: PR, contactId: null }] };
  lookupReviewerIdentity.mockResolvedValue(lookup);
  const err = await addManualReviewer(args()).catch((e) => e);
  expect(err).toBeInstanceOf(ManualReviewerError);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toEqual({
    error: 'Reviewer identity needs staff confirmation before adding.',
    code: 'resolution_required',
    lookup,
  });
});

test('409 conflict passthrough: lookup conflict + non-create resolution → identity-conflict envelope', async () => {
  lookupReviewerIdentity.mockResolvedValue({ outcome: 'conflict', reason: 'orcid_mismatch', details: { a: 1 } });
  const err = await addManualReviewer(args({ resolution: { mode: 'reuse_reviewer', reviewerId: PR } })).catch((e) => e);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toEqual({ error: 'Manual reviewer identity conflict', code: 'orcid_mismatch', details: { a: 1 } });
});

test('409 stale_resolution: chosen id not among lookup candidates', async () => {
  const lookup = { outcome: 'candidates', candidates: [{ reviewerId: 'other-id', contactId: null }] };
  lookupReviewerIdentity.mockResolvedValue(lookup);
  const err = await addManualReviewer(args({ resolution: { mode: 'reuse_reviewer', reviewerId: PR } })).catch((e) => e);
  expect(err.httpStatus).toBe(409);
  expect(err.body.code).toBe('stale_resolution');
  expect(err.body.lookup).toBe(lookup);
});

test('in-pipeline 400s: missing reviewerId/contactId for reuse modes (default { error } body)', async () => {
  lookupReviewerIdentity.mockResolvedValue({ outcome: 'none' });
  let err = await addManualReviewer(args({ resolution: { mode: 'reuse_reviewer' } })).catch((e) => e);
  expect(err.httpStatus).toBe(400);
  expect(err.message).toBe('resolution.reviewerId is required for reuse_reviewer');
  expect(err.body).toBeUndefined();

  err = await addManualReviewer(args({ resolution: { mode: 'reuse_contact' } })).catch((e) => e);
  expect(err.httpStatus).toBe(400);
  expect(err.message).toBe('resolution.contactId is required for reuse_contact');
});

test('409 email_mismatch on reuse_contact with a different typed email', async () => {
  getContactById.mockResolvedValue({ contactid: CONTACT, fullname: 'Ada Lovelace', emailaddress1: 'ada@crm.edu' });
  const err = await addManualReviewer(args({
    email: 'ada@typed.edu',
    resolution: { mode: 'reuse_contact', contactId: CONTACT },
  })).catch((e) => e);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toEqual({
    error: 'Manual reviewer identity conflict',
    code: 'email_mismatch',
    details: { contactId: CONTACT, typedEmail: 'ada@typed.edu', contactEmail: 'ada@crm.edu' },
  });
  expect(createReviewer).not.toHaveBeenCalled();
});

test('409 contact_linked_elsewhere: reviewer already linked to a different contact', async () => {
  getReviewerById.mockResolvedValue({ wmkf_potentialreviewersid: PR, _wmkf_contact_value: 'zzzzzzzz-1111-2222-3333-444444444444' });
  getContactById.mockResolvedValue({ contactid: CONTACT, fullname: 'Ada Lovelace' });
  const err = await addManualReviewer(args({
    resolution: { mode: 'reuse_reviewer', reviewerId: PR, contactId: CONTACT },
  })).catch((e) => e);
  expect(err.httpStatus).toBe(409);
  expect(err.body.code).toBe('contact_linked_elsewhere');
});

test('409 applicant_excluded fires BEFORE any identity-bearing enrichment write', async () => {
  ensureStaffManualCandidate.mockResolvedValue({ id: 'sug-x', created: false, skippedExcluded: true });
  const err = await addManualReviewer(args({ email: 'ada@example.edu', orcid: '0000-0002-1825-0097' })).catch((e) => e);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toEqual({
    error: 'This reviewer is excluded for this request and was not added.',
    code: 'applicant_excluded',
    suggestionId: 'sug-x',
  });
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
});

test('setContactLink structured conflict is translated; untyped errors propagate (P1m note 4 ordering)', async () => {
  lookupReviewerIdentity.mockResolvedValue({
    outcome: 'confident',
    match: { reviewerId: null, contactId: CONTACT, matchKey: 'email', nameConsistent: true },
  });
  getContactById.mockResolvedValue({ contactid: CONTACT, fullname: 'Ada Lovelace', emailaddress1: 'ada@crm.edu' });
  const linkErr = new Error('conflict');
  linkErr.status = 409;
  linkErr.code = 'contact_linked_elsewhere';
  linkErr.details = { contactId: CONTACT };
  setContactLink.mockRejectedValueOnce(linkErr);
  let err = await addManualReviewer(args({ email: 'ada@crm.edu' })).catch((e) => e);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toEqual({ error: 'Manual reviewer identity conflict', code: 'contact_linked_elsewhere', details: { contactId: CONTACT } });

  setContactLink.mockRejectedValueOnce(new Error('network down'));
  err = await addManualReviewer(args({ email: 'ada@crm.edu' })).catch((e) => e);
  expect(err).not.toBeInstanceOf(ServiceHttpError);
  expect(err.message).toBe('network down');
});

test('the suggestion is stamped with the linked Grant Cycle code read with the expand', async () => {
  await addManualReviewer(args());
  expect(getRequestById).toHaveBeenCalledWith(REQ, expect.objectContaining({
    expand: 'wmkf_GrantCycle($select=wmkf_cyclecode)',
  }));
  expect(ensureStaffManualCandidate.mock.calls[0][0].grantCycleCode).toBe('J26');
});

test('a June meeting date without a Grant Cycle link stamps no cycle', async () => {
  getRequestById.mockResolvedValue({
    akoya_requestid: REQ,
    akoya_title: 'Manual add proposal',
    wmkf_meetingdate: '2026-06-01',
  });
  await addManualReviewer(args());
  expect(ensureStaffManualCandidate.mock.calls[0][0].grantCycleCode).toBeNull();
});

test('referral: match reason + dual source tokens + provenanceKind in the DTO', async () => {
  const body = await addManualReviewer(args({ referredBy: 'Dr. Abby Doyle', note: 'Synthesis expert.' }));
  expect(ensureStaffManualCandidate).toHaveBeenCalledWith(
    expect.objectContaining({
      // The clause owns line 1 so the period inside "Dr." cannot be mistaken for
      // the name's terminator on reload.
      matchReason: 'Referred by Dr. Abby Doyle.\nSynthesis expert.',
      sources: ['staff_manual', 'referred'],
    }),
    { actingUserSystemId: 'u-1' },
  );
  expect(body.candidate).toMatchObject({
    referredBy: 'Dr. Abby Doyle',
    provenanceKind: 'referred',
    sources: ['staff_manual', 'referred'],
  });
  expect(body.created).toEqual({ person: true, suggestion: true });
});

test.each([
  ['promotion_required', 'recommended', 'Promote this applicant-recommended reviewer from Find.'],
  ['reinvite_unavailable', 'declined', 'This reviewer already declined this proposal and can’t be invited to it again. Their response is in Track Reviewers.'],
  ['already_handled', 'invited', 'Open Track Reviewers to continue from the current engagement stage.'],
  ['already_handled', 'selected', 'Open Invite Reviewers to continue from the selected stage.'],
])('typed %s/%s result returns a remedy instead of a false Added success', async (outcome, stage, remedy) => {
  lookupReviewerIdentity.mockResolvedValue({
    outcome: 'confident',
    match: { reviewerId: PR, nameConsistent: true },
  });
  ensureStaffManualCandidate.mockResolvedValue({
    id: 'sug-applicant',
    created: false,
    selected: false,
    outcome,
    stage,
  });

  const body = await addManualReviewer(args({
    referredBy: 'Declining Reviewer',
    email: 'ada@example.edu',
  }));

  expect(body).toEqual(expect.objectContaining({
    success: true,
    outcome,
    suggestionId: 'sug-applicant',
    remedy,
  }));
  expect(body.candidate).toBeUndefined();
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  expect(setContactLink).not.toHaveBeenCalled();
});

test('an unselected adapter result without a recognized remedy fails closed', async () => {
  ensureStaffManualCandidate.mockResolvedValue({
    id: 'sug-unknown',
    created: false,
    selected: false,
  });

  const err = await addManualReviewer(args()).catch((error) => error);

  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toMatchObject({
    code: 'reviewer_not_actionable',
    suggestionId: 'sug-unknown',
  });
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
});

test('an unknown adapter outcome fails closed instead of falling through to Added', async () => {
  ensureStaffManualCandidate.mockResolvedValue({
    id: 'sug-future',
    created: false,
    selected: true,
    outcome: 'future_state',
  });

  const err = await addManualReviewer(args()).catch((error) => error);

  expect(err).toBeInstanceOf(ServiceHttpError);
  expect(err.httpStatus).toBe(409);
  expect(err.body).toMatchObject({
    code: 'unsupported_manual_reviewer_outcome',
    suggestionId: 'sug-future',
  });
  expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
});

test('reuse_contact fills email from the contact and links it (fill-only enrichment single round-trip)', async () => {
  getContactById.mockResolvedValue({ contactid: CONTACT, fullname: 'Ada Lovelace', emailaddress1: 'ada@crm.edu', wmkf_orcid: '0000-0002-1825-0097' });
  const body = await addManualReviewer(args({ resolution: { mode: 'reuse_contact', contactId: CONTACT } }));
  expect(body.candidate.email).toBe('ada@crm.edu');
  expect(body.candidate.orcid).toBe('0000-0002-1825-0097');
  expect(upsertByPotentialReviewer).toHaveBeenCalledWith(
    PR,
    { emailSource: 'manual', orcid: '0000-0002-1825-0097', orcidUrl: 'https://orcid.org/0000-0002-1825-0097' },
    { actingUserSystemId: 'u-1' },
  );
  expect(setContactLink).toHaveBeenCalledWith(PR, CONTACT, { actingUserSystemId: 'u-1' });
});

test.each([
  ['Ada@EXAMPLE.edu', null, false],
  ['ada@example.edu', '0000-0002-1825-0097', false],
  ['other@example.edu', null, true],
])('reused person with %s and ORCID %s preserves provenance only for the same mailbox', async (email, orcid, manual) => {
  getReviewerById.mockResolvedValue({ wmkf_potentialreviewersid: PR,
    wmkf_emailaddress: ' ada@example.edu ', wmkf_emailsource: 'staff_verified' });
  const result = await addManualReviewer(args({ resolution: { mode: 'reuse_reviewer', reviewerId: PR }, email, orcid }));
  expect(result.success).toBe(true);
  if (!manual && !orcid) expect(upsertByPotentialReviewer).not.toHaveBeenCalled();
  else expect(upsertByPotentialReviewer).toHaveBeenCalledWith(PR,
    expect.objectContaining({ emailSource: manual ? 'manual' : undefined, orcid: orcid || undefined }), expect.anything());
});
