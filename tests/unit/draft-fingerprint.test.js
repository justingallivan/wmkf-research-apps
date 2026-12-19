/**
 * Unit tests for lib/services/review-manager/draft-fingerprint.js (Reviewer
 * Lifecycle Stage 6D).
 *
 * Golden hashes below were computed once by hand (a throwaway script that
 * imported the production module directly) and are pasted here as literals —
 * NOT recomputed by importing draft-fingerprint.js at test time — so a
 * canonicalization regression (a normalization rule silently changing) fails
 * this suite instead of passing vacuously against itself.
 */

const { buildDraftFingerprintInputs, fingerprintDraft } = require('../../lib/services/review-manager/draft-fingerprint');
const { computeFixtureFingerprint } = require('../helpers/draft-fingerprint');

function baseArgs() {
  return {
    templateType: 'materials',
    suggestionId: '22222222-2222-4222-8222-222222222222',
    suggestion: { wmkf_reviewduedateoverride: null },
    person: { wmkf_name: 'Dr. Jane Roe', wmkf_primaryaffiliation: 'Uni A' },
    request: {
      akoya_title: 'Proposal T',
      wmkf_abstract: 'Abstract text',
      _wmkf_projectleader_value_formatted: 'Dr. Sam PI',
      _wmkf_programdirector_value: 'PD-A',
      _akoya_applicantid_value_formatted: 'Org A',
      wmkf_organizationname: 'N/A',
      wmkf_reviewduedate: '2099-01-01',
      _wmkf_grantcycle_value: '27272727-2727-4727-8727-272727272727',
    },
    coPINames: ['Dr. Alex Co', 'Dr. Bea Co'],
    cycle: { program_name: 'Program', review_deadline: '2099-02-01', custom_fields: { foo: 'bar' } },
    honorariumAmount: 250,
  };
}

// Golden hash for baseArgs() above — the canonical fixture every other case
// in this file is diffed against.
// Re-pinned 2026-12-19 for the AKA version bump (invitation v3→v4, others v2→v3);
// earlier: 2026-10-29 for the D48 bump (v1→v2 for non-invitations).
const BASE_HASH = 'b559e452d1007bf606a4bb829ccba16769d3bc8f503e737c35daa6909241907e';

describe('fingerprintDraft golden hashes', () => {
  test('base fixture hashes to the pinned golden value', () => {
    expect(fingerprintDraft(buildDraftFingerprintInputs(baseArgs()))).toBe(BASE_HASH);
  });

  test('request.wmkf_organizationname is not a body input: changing it leaves the hash at the golden value', () => {
    const args = baseArgs();
    args.request.wmkf_organizationname = 'Some Other Org';
    expect(fingerprintDraft(buildDraftFingerprintInputs(args))).toBe(BASE_HASH);
  });

  test('the request meeting date is not an input: the Grant Cycle link names the cycle (owner, 2026-10-29)', () => {
    const args = baseArgs();
    args.request.wmkf_meetingdate = '2099-12-01';
    expect(fingerprintDraft(buildDraftFingerprintInputs(args))).toBe(BASE_HASH);
  });

  test('only invitation fingerprints use v4 and bind the normalized request Program Director', () => {
    const invite = { ...baseArgs(), templateType: 'invitation' };
    const first = buildDraftFingerprintInputs(invite);
    expect(first.v).toBe(4);
    expect(first.request.programDirectorId).toBe('pd-a');

    invite.request._wmkf_programdirector_value = 'pd-b';
    expect(fingerprintDraft(buildDraftFingerprintInputs(invite)))
      .not.toBe(fingerprintDraft(first));

    const materials = buildDraftFingerprintInputs(baseArgs());
    expect(materials.v).toBe(3);
    expect(materials.request).not.toHaveProperty('programDirectorId');
    expect(fingerprintDraft(materials)).toBe(BASE_HASH);
  });

  test('determinism: same inputs (fresh objects) hash identically', () => {
    const a = fingerprintDraft(buildDraftFingerprintInputs(baseArgs()));
    const b = fingerprintDraft(buildDraftFingerprintInputs(baseArgs()));
    expect(a).toBe(b);
    expect(a).toBe(BASE_HASH);
  });

  test('string-trim normalisation: leading/trailing whitespace on candidate name does not change the hash', () => {
    const args = baseArgs();
    args.person.wmkf_name = '  Dr. Jane Roe  ';
    expect(fingerprintDraft(buildDraftFingerprintInputs(args))).toBe(BASE_HASH);
  });

  test('suggestionId is lower-cased before hashing: casing does not change the hash', () => {
    const args = baseArgs();
    args.suggestionId = args.suggestionId.toUpperCase();
    expect(fingerprintDraft(buildDraftFingerprintInputs(args))).toBe(BASE_HASH);
  });

  test('null-normalisation: candidate.affiliation with no primary/org affiliation hashes differently (not equal to a missing-key omission)', () => {
    const args = baseArgs();
    args.person.wmkf_primaryaffiliation = null;
    args.person.wmkf_organizationname = null;
    const hash = fingerprintDraft(buildDraftFingerprintInputs(args));
    expect(hash).toBe('351bf40fde2708b09566cb151939e785fbbcc84994281488045fe2c6f82cef8b');
    expect(hash).not.toBe(BASE_HASH);
  });

  // Table-driven: each fingerprinted input, changed alone, must flip the hash.
  // This is the coverage the plan asks for ("a table-driven case per input
  // field proving each flips the hash") plus the co-PI *order* sensitivity
  // case (order is part of the body — the plan documents this explicitly).
  test.each([
    ['templateType (invitation v4)', (a) => { a.templateType = 'invitation'; }, '9280c5b18f470779eb1b08154752bf3a649f6fe24451c392277309bb4b73dcfa'],
    ['suggestionId (a different GUID)', (a) => { a.suggestionId = '33333333-3333-4333-8333-333333333333'; }, 'dcefebf17fb2941ef7313248d96f4cb0c0fb53b936fe8491d5468ff5e4f4513d'],
    ['candidate.name', (a) => { a.person.wmkf_name = 'Dr. Other Name'; }, '0a19305c9780e90fee1c8a29f1c66f7c0562ff88f45377e9cb09250f398b6b88'],
    ['candidate.affiliation', (a) => { a.person.wmkf_primaryaffiliation = 'Uni B'; }, '141a552f384813c2e1ce4f43b2678fbf96775b3fe6722da78e5ed4aafdcb429c'],
    ['proposal.title', (a) => { a.request.akoya_title = 'Different title'; }, '14817186d003fe0bb97669fc3940f947038afd253948ae428a54e37a514e2049'],
    ['proposal.abstract', (a) => { a.request.wmkf_abstract = 'Different abstract'; }, '535865c5424f10bbfc31b1d68d0d52ca577e4fa3b7178eb593593b39d2fab9dd'],
    ['proposal.authors', (a) => { a.request._wmkf_projectleader_value_formatted = 'Dr. Other PI'; }, '498e145185eda4a14036ed802281e602d22846381b282f6fdb9ad6e533159ab1'],
    ['proposal.institution', (a) => { a.request._akoya_applicantid_value_formatted = 'Org B'; }, 'b1a1ef27c38452fbea6459aaec8f5ab5b52ace00eafa30a7a9721cc1a73cba2f'],
    ['proposal.coInvestigators (membership)', (a) => { a.coPINames = ['Dr. Alex Co']; }, '3a92eb334c205acb14fc491eae6068bb2b4d795145abf11eb676930f5fe2483c'],
    ['proposal.coInvestigators (order only, same membership)', (a) => { a.coPINames = ['Dr. Bea Co', 'Dr. Alex Co']; }, '8e04a2a6fbe5ba4faa7c48f15d96115022a812803756fe6495d686b74ca23183'],
    ['engagement.reviewDueDateOverride', (a) => { a.suggestion = { wmkf_reviewduedateoverride: '2099-03-01' }; }, '5c05e4d8adef1f2bf6d7594c403ad8f069601730db8651723fc8f61555be0570'],
    ['request.reviewDueDate', (a) => { a.request.wmkf_reviewduedate = '2099-04-01'; }, 'f692e56258516ac0f82452c729e5e93b79a24534687fcb70a15820fec86c4a1e'],
    ['request.grantCycleId', (a) => { a.request._wmkf_grantcycle_value = '26262626-2626-4626-8626-262626262626'; }, '767a7505bcedb0f39e9b71ff06b7f8d2d52b0b2892fcb48fb1ee11a971d50fde'],
    ['cycle.programName', (a) => { a.cycle.program_name = 'Different Program'; }, '7ce99494b4a02a141bf2f910dbbf1c22f54172392f6f7202216263526ffd5190'],
    ['cycle.customFields', (a) => { a.cycle.custom_fields = { foo: 'baz' }; }, '9ec4c609bfd8a2c8b134e1ee18642ead406b162a1939e5a41593552c50fceac5'],
    ['honorariumAmount', (a) => { a.honorariumAmount = 999; }, '10659465293de94d9998866041fe096e4e241a0c2ddeeb75ce2a9a818feb6130'],
  ])('changing %s alone flips the hash away from the base golden value', (label, mutate, goldenForMutation) => {
    const args = baseArgs();
    mutate(args);
    const hash = fingerprintDraft(buildDraftFingerprintInputs(args));
    expect(hash).not.toBe(BASE_HASH);
    expect(hash).toBe(goldenForMutation);
  });
});

test('the retired cycle review deadline is not a fingerprint input (2026-11-01)', () => {
  const args = baseArgs();
  args.cycle.review_deadline = '2099-05-01';
  expect(fingerprintDraft(buildDraftFingerprintInputs(args))).toBe(BASE_HASH);
});

describe('helper cross-check (tests/helpers/draft-fingerprint.js independence)', () => {
  test('the test helper (which does NOT import production) agrees with the production builder over the standard fixture', () => {
    const args = baseArgs();
    const production = fingerprintDraft(buildDraftFingerprintInputs(args));
    const helper = computeFixtureFingerprint(args);
    expect(helper).toBe(production);
    expect(helper).toBe(BASE_HASH);
  });

  test('the two implementations agree over every single-field mutation in the table above', () => {
    const mutations = [
      (a) => { a.templateType = 'invitation'; },
      (a) => { a.suggestionId = a.suggestionId.toUpperCase(); },
      (a) => { a.person.wmkf_name = '  Dr. Jane Roe  '; },
      (a) => { a.person.wmkf_primaryaffiliation = null; a.person.wmkf_organizationname = null; },
      (a) => { a.request.akoya_title = 'Different title'; },
      (a) => { a.coPINames = ['Dr. Bea Co', 'Dr. Alex Co']; },
      (a) => { a.suggestion = { wmkf_reviewduedateoverride: '2099-03-01' }; },
      (a) => { a.cycle.custom_fields = { foo: 'baz' }; },
      (a) => { a.honorariumAmount = null; },
    ];
    for (const mutate of mutations) {
      const args = baseArgs();
      mutate(args);
      expect(computeFixtureFingerprint(args)).toBe(fingerprintDraft(buildDraftFingerprintInputs(args)));
    }
  });
});

// Projection-divergence coverage moved off this file (2026-09-06 correction
// round): calling the pure builder twice with literal objects here never ran
// either service, so a real regression in which projection of a row
// send-emails-service.js actually reads (a narrowed $select) could not fail
// any test — every mock elsewhere returns the same fixed object regardless
// of the `select` string it receives (Opus proved this: narrowing send's
// request $select back to `akoya_title` only left 449/449 tests green). The
// two files below run the REAL renderEmails/sendEmails against
// select-honoring adapter mocks and assert on the mocks' call arguments, so a
// narrowed select fails directly:
//   - tests/unit/send-emails-fingerprint-selects.test.js (select/field
//     inspection: request select, person select, cycle fields map,
//     fetchCoPIs/getHonorariumAmount invocation)
//   - tests/unit/draft-fingerprint-projection-divergence.test.js (Case A:
//     both routes' real selects agree → sent; Case B: a request read whose
//     select omits wmkf_abstract, simulated without touching production code
//     → draft_stale, no dispatch/write)

describe('exclusions (Stage 6D accepted contract)', () => {
  test('wmkf_honorariumoptout is not part of the fingerprint inputs', () => {
    const args = baseArgs();
    const before = fingerprintDraft(buildDraftFingerprintInputs(args));
    // buildDraftFingerprintInputs never reads suggestion.wmkf_honorariumoptout;
    // setting it must not appear in the built inputs at all.
    args.suggestion.wmkf_honorariumoptout = true;
    const after = fingerprintDraft(buildDraftFingerprintInputs(args));
    expect(after).toBe(before);
    expect(JSON.stringify(buildDraftFingerprintInputs(args))).not.toContain('honorariumoptout');
    expect(JSON.stringify(buildDraftFingerprintInputs(args))).not.toContain('honorariumOptOut');
  });

  test('candidate email is not part of the fingerprint inputs', () => {
    const inputs = buildDraftFingerprintInputs({ ...baseArgs(), person: { ...baseArgs().person, wmkf_emailaddress: 'jane@uni.edu' } });
    expect(JSON.stringify(inputs)).not.toContain('jane@uni.edu');
  });

  test('honorarium read failure sentinel (null) is accepted and hashes deterministically', () => {
    const args = baseArgs();
    args.honorariumAmount = null;
    const a = fingerprintDraft(buildDraftFingerprintInputs(args));
    const b = fingerprintDraft(buildDraftFingerprintInputs({ ...baseArgs(), honorariumAmount: null }));
    expect(a).toBe(b);
  });
});

test('D48: a fingerprint computed under the previous contract versions never matches the current one', () => {
  // A preview rendered before deploy carried v2 (invitation) / v1 (others) and
  // could embed a composer due date; send must refuse it as stale.
  for (const templateType of ['invitation', 'materials']) {
    const current = buildDraftFingerprintInputs({ ...baseArgs(), templateType });
    const previous = { ...current, v: templateType === 'invitation' ? 2 : 1 };
    expect(fingerprintDraft(previous)).not.toBe(fingerprintDraft(current));
  }
});
