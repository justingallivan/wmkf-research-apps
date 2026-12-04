/**
 * The production Foundation-account transition contract (MVP item 5; plan
 * open questions 4 and 7): lib/services/test-requests/foundation-transition.js.
 */
import {
  FOUNDATION_BASELINE_V2_KIND, PROJECTION_EXCLUSIONS, captureFoundationBaseline, evaluateFoundationTransition, readFoundationAccount, recheckFoundationTransition,
  sameFoundationBaseline,
} from '../../lib/services/test-requests/foundation-transition.js';
import { assertLedgerReceipt } from '../../lib/services/test-requests/run-ledger.js';

const ORG_ID = '66666666-6666-4666-8666-666666666666';
const CAPTURED = new Date('2026-09-28T18:00:00.000Z');
const VERIFIED = new Date('2026-09-28T18:05:00.000Z');
const GOVERIFY_PDF = 'https://appriver3651007194.sharepoint.com/sites/akoyaGO/akoya_goverify/GOverify_847325CFE3C0F111AAAF000D3A361C1F/GOverifyUpdate_20260928180115945.pdf';
const OBSERVED_GOVERIFY_PDF = 'https://appriver3651007194.sharepoint.com/sites/akoyaGO/akoya_goverify/GOverify_847325CFE3C0F111AAAF000D3A361C1F/GOverifyUpdate_20261005174015945.pdf';

function account(overrides = {}) {
  return {
    '@odata.etag': 'W/"100"',
    accountid: ORG_ID,
    name: 'W. M. Keck Foundation',
    _primarycontactid_value: null,
    telephone1: '555-0100',
    versionnumber: 100,
    modifiedon: '2026-09-01T00:00:00Z',
    _modifiedby_value: '55555555-5555-4555-8555-555555555555',
    akoya_taxstatus: 100000001,
    wmkf_bmf509: 'Undetermined',
    akoya_goverifyexception: null,
    akoya_goverifypdfurl: null,
    akoya_goverifytrigger: '2026-08-03T18:15:12Z',
    akoya_dexempt: '2026-08-03',
    akoya_countofrequests: 10,
    akoya_countofrequests_date: '2026-09-01T00:00:00Z',
    akoya_countofrequests_state: 1,
    akoya_countofawards: 0,
    wmkf_countofdiscretionarygrant: 0,
    wmkf_countofprogramgrants: 0,
    akoya_totalgrants: 0,
    wmkf_sumofdiscretionarygrants: 0,
    wmkf_sumofprogramgrants: 0,
    akoya_mostrecentgrant: null,
    akoya_totalgrants_date: '2026-09-01T00:00:00Z',
    opendeals: 0,
    opendeals_date: '2026-09-01T00:00:00Z',
    akoya_guidestarcode: 'G1',
    akoya_guidestardescription: 'Private foundation',
    akoya_guidestarirsbmfsubsection: '03',
    akoya_guidestarorganizationname: 'Keck',
    ...overrides,
  };
}

const CONTACTS = [{ contactid: '77777777-7777-4777-8777-777777777777', versionnumber: 5 }];
const baseline = () => captureFoundationBaseline(account(), CONTACTS, CAPTURED);
const evaluate = (after, contacts = CONTACTS, verifiedAt = VERIFIED) => evaluateFoundationTransition(baseline(), after, contacts, { verifiedAt });

/** What the observed GoVerify refresh on a clone create looks like (plan P0b). */
const refreshed = (overrides = {}) => account({
  versionnumber: 140, modifiedon: '2026-09-28T18:01:00Z', _modifiedby_value: '88888888-8888-4888-8888-888888888888',
  akoya_goverifytrigger: '2026-09-28T18:01:00Z', akoya_dexempt: '2026-09-28',
  akoya_countofrequests: 11, akoya_countofrequests_date: '2026-09-28T18:01:05Z', akoya_totalgrants_date: '2026-09-28T18:01:05Z',
  ...overrides,
});

describe('captureFoundationBaseline', () => {
  test('the receipt carries digests, the count and the GoVerify stamps only, and the ledger accepts it', () => {
    const receipt = baseline();
    expect(Object.keys(receipt).sort()).toEqual([
      'capturedAt', 'count', 'exemptionCheckedAt', 'foundationContactsSha256', 'foundationGoverifyResultSha256',
      'foundationGuidestarSha256', 'foundationProjectionSha256', 'goverifyTriggerAt', 'kind', 'organizationId',
    ]);
    expect(receipt).toMatchObject({ kind: 'foundation_transition', count: 10, organizationId: ORG_ID, goverifyTriggerAt: '2026-08-03T18:15:12Z' });
    expect(JSON.stringify(receipt)).not.toMatch(/Undetermined|555-0100|Keck|Private foundation/);
    expect(() => assertLedgerReceipt(receipt)).not.toThrow();
  });

  test('a null stamp is omitted, not journaled', () => {
    const receipt = captureFoundationBaseline(account({ akoya_dexempt: null }), CONTACTS, CAPTURED);
    expect(receipt).not.toHaveProperty('exemptionCheckedAt');
  });

  test.each(['_primarycontactid_value', 'akoya_taxstatus', 'wmkf_bmf509', 'akoya_goverifytrigger', 'akoya_dexempt', 'akoya_countofrequests', 'akoya_mostrecentgrant', 'akoya_guidestarcode'])(
    'fails closed when the contract column %s is absent from the read',
    (field) => {
      const row = account();
      delete row[field];
      expect(() => captureFoundationBaseline(row, CONTACTS, CAPTURED)).toThrow(new RegExp(field));
    },
  );

  test('refuses a count that is not a non-negative integer', () => {
    expect(() => captureFoundationBaseline(account({ akoya_countofrequests: null }), CONTACTS, CAPTURED)).toThrow(/non-negative integer/);
  });

  test('sameFoundationBaseline ignores only the capture time', () => {
    const later = captureFoundationBaseline(account(), CONTACTS, VERIFIED);
    expect(sameFoundationBaseline(baseline(), later)).toBe(true);
    expect(sameFoundationBaseline(baseline(), captureFoundationBaseline(account({ telephone1: 'x' }), CONTACTS, CAPTURED))).toBe(false);
    expect(sameFoundationBaseline(baseline(), captureFoundationBaseline(account({ akoya_goverifytrigger: '2026-09-01T00:00:00Z' }), CONTACTS, CAPTURED))).toBe(false);
  });
});

describe('evaluateFoundationTransition', () => {
  test('the observed refresh passes as refreshed', () => {
    expect(evaluate(refreshed())).toEqual({ failures: [], outcome: 'refreshed' });
  });

  test('accepts only the audited null-to-generated GoVerify PDF transition when it alone restores the baseline projection', () => {
    expect(evaluate(refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF })))
      .toEqual({ failures: [], outcome: 'refreshed' });
  });

  test('accepts the observed production GoVerify PDF filename and case in the run window', () => {
    const before = captureFoundationBaseline(account(), CONTACTS, new Date('2026-10-05T17:39:54.795Z'));
    const after = refreshed({
      akoya_goverifypdfurl: OBSERVED_GOVERIFY_PDF,
      akoya_goverifytrigger: '2026-10-05T17:40:15.945Z',
      akoya_dexempt: '2026-10-05',
    });
    expect(evaluateFoundationTransition(before, after, CONTACTS, { verifiedAt: new Date('2026-10-05T17:45:00.000Z') }))
      .toEqual({ failures: [], outcome: 'refreshed' });
  });

  test.each([
    ['wrong SharePoint host', GOVERIFY_PDF.replace('appriver3651007194.sharepoint.com', 'example.com')],
    ['wrong site or folder', GOVERIFY_PDF.replace('/sites/akoyaGO/akoya_goverify/GOverify_847325CFE3C0F111AAAF000D3A361C1F/', '/sites/other/akoya_goverify/GOverify_847325CFE3C0F111AAAF000D3A361C1F/')],
    ['invalid calendar timestamp', GOVERIFY_PDF.replace('20260928180115945', '20260932180115945')],
    ['timestamp outside the run window', GOVERIFY_PDF.replace('20260928180115945', '20260928185959999')],
    ['query string', `${GOVERIFY_PDF}?download=1`],
  ])('keeps the PDF transition protected for %s', (_label, value) => {
    expect(evaluate(refreshed({ akoya_goverifypdfurl: value })).failures)
      .toEqual(['Foundation account protected columns changed during the run']);
  });

  test('does not accept a PDF link without a valid moved GoVerify trigger', () => {
    expect(evaluate(account({ akoya_goverifypdfurl: GOVERIFY_PDF })).failures)
      .toEqual(['Foundation account protected columns changed during the run']);
  });

  test('does not accept the PDF exception when any other protected column also changes', () => {
    expect(evaluate(refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF, telephone1: '555-0199' })).failures)
      .toEqual(['Foundation account protected columns changed during the run']);
  });

  test('accepts an existing generated PDF replacement only with the exact prior digest preimage', () => {
    const prior = GOVERIFY_PDF.replace('20260928180115945', '20260927180115945');
    const before = captureFoundationBaseline(account({ akoya_goverifypdfurl: prior }), CONTACTS, CAPTURED);
    const after = refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF });
    const options = { verifiedAt: VERIFIED, previousGoVerifyPdf: prior };
    expect(evaluateFoundationTransition(before, after, CONTACTS, options)).toEqual({ failures: [], outcome: 'refreshed' });
    expect(evaluateFoundationTransition(before, after, CONTACTS, { verifiedAt: VERIFIED }).failures).toMatchObject([expect.stringMatching(/protected columns/)]);
    for (const candidate of [GOVERIFY_PDF, prior.replace('20260927', '20260926'), 'previous-link']) {
      expect(evaluateFoundationTransition(before, after, CONTACTS, { ...options, previousGoVerifyPdf: candidate }).failures).toContain('Foundation account protected columns changed during the run');
    }
    expect(evaluateFoundationTransition(before, { ...after, telephone1: 'changed' }, CONTACTS, options).failures).toContain('Foundation account protected columns changed during the run');
    expect(evaluateFoundationTransition(before, { ...after, akoya_taxstatus: null }, CONTACTS, options).failures).toContain('Foundation Tax Status or BMF 509 differs from its pre-run value');
    expect(evaluateFoundationTransition(before, { ...after, akoya_countofrequests: 12 }, CONTACTS, options).failures).toContain('Foundation akoya_countofrequests is neither unchanged nor +1');
    expect(evaluateFoundationTransition(before, after, [], options).failures).toContain('Foundation contact rows changed during the run');
    expect(evaluateFoundationTransition(before, { ...after, akoya_goverifytrigger: account().akoya_goverifytrigger }, CONTACTS, options).failures).toContain('Foundation account protected columns changed during the run');
    expect(evaluateFoundationTransition(before, { ...after, akoya_goverifypdfurl: null }, CONTACTS, options).failures).toContain('Foundation account protected columns changed during the run');
  });

  test.each([
    ['wrong host', GOVERIFY_PDF.replace('appriver3651007194.sharepoint.com', 'example.com')],
    ['future', GOVERIFY_PDF],
    ['invalid date', GOVERIFY_PDF.replace('20260928180115945', '20260932180115945')],
    ['query', GOVERIFY_PDF.replace('20260928', '20260927') + '?download=1'],
  ])('refuses even a matching baseline preimage when the prior PDF is %s', (_label, prior) => {
    const before = captureFoundationBaseline(account({ akoya_goverifypdfurl: prior }), CONTACTS, CAPTURED);
    const after = refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF.replace('20260928180115945', '20260928180215945') });
    expect(evaluateFoundationTransition(before, after, CONTACTS, { verifiedAt: VERIFIED, previousGoVerifyPdf: prior }).failures).toContain('Foundation account protected columns changed during the run');
  });

  test('supplied prior evidence never falls back to the null path and must predate capture', () => {
    const prior = GOVERIFY_PDF.replace('20260928', '20260927');
    const after = refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF });
    expect(evaluateFoundationTransition(baseline(), after, CONTACTS, { verifiedAt: VERIFIED, previousGoVerifyPdf: prior }).failures).toContain('Foundation account protected columns changed during the run');
    const atCapture = GOVERIFY_PDF.replace('20260928180115945', '20260928180000000');
    const before = captureFoundationBaseline(account({ akoya_goverifypdfurl: atCapture }), CONTACTS, CAPTURED);
    expect(evaluateFoundationTransition(before, after, CONTACTS, { verifiedAt: VERIFIED, previousGoVerifyPdf: atCapture }).failures).toContain('Foundation account protected columns changed during the run');
  });

  test('does not accept the PDF exception when it was already non-null in the baseline', () => {
    const before = captureFoundationBaseline(account({ akoya_goverifypdfurl: 'previous-link' }), CONTACTS, CAPTURED);
    expect(evaluateFoundationTransition(before, refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF }), CONTACTS, { verifiedAt: VERIFIED }).failures)
      .toEqual(['Foundation account protected columns changed during the run']);
  });

  test('does not accept the PDF exception when the field was absent from the baseline row', () => {
    const before = account();
    delete before.akoya_goverifypdfurl;
    const prior = captureFoundationBaseline(before, CONTACTS, CAPTURED);
    expect(evaluateFoundationTransition(prior, refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF }), CONTACTS, { verifiedAt: VERIFIED }).failures)
      .toEqual(['Foundation account protected columns changed during the run']);
  });

  test('a throttled refresh (no GoVerify field moved) passes as not_refreshed, with or without the count rising', () => {
    expect(evaluate(account())).toEqual({ failures: [], outcome: 'not_refreshed' });
    expect(evaluate(account({ akoya_countofrequests: 11, versionnumber: 101 }))).toEqual({ failures: [], outcome: 'not_refreshed' });
  });

  test('an exemption date returned as a midnight timestamp is compared by day', () => {
    expect(evaluate(refreshed({ akoya_dexempt: '2026-09-28T07:00:00Z' })).outcome).toBe('refreshed');
    expect(evaluate(refreshed({ akoya_dexempt: '2026-09-28T00:00:00Z' })).outcome).toBe('refreshed');
    expect(evaluate(refreshed({ akoya_dexempt: '2026-09-30T07:00:00Z' })).failures).toEqual(['Foundation akoya_dexempt changed to a value outside the run window']);
  });

  test('a same-day refresh that leaves the date-only exemption stamp unchanged passes', () => {
    expect(evaluate(refreshed({ akoya_dexempt: '2026-08-03' })).outcome).toBe('refreshed');
  });

  test.each([
    ['Tax Status left empty', { akoya_taxstatus: null }, /Tax Status or BMF 509/],
    ['Tax Status changed', { akoya_taxstatus: 100000002 }, /Tax Status or BMF 509/],
    ['BMF 509 changed', { wmkf_bmf509: 'Private foundation' }, /Tax Status or BMF 509/],
    ['an unnamed column changed', { telephone1: '555-0199' }, /protected columns/],
    ['a protected GoVerify result field changed', { akoya_goverifyexception: 'x' }, /protected columns/],
    ['the Foundation primary contact set', { _primarycontactid_value: '99999999-9999-4999-8999-999999999999' }, /protected columns/],
    ['a new column appeared', { wmkf_newcolumn: 1 }, /protected columns/],
    ['the Request count rose by two', { akoya_countofrequests: 12 }, /neither unchanged nor \+1/],
    ['the Request count fell', { akoya_countofrequests: 9 }, /neither unchanged nor \+1/],
    ['another Request rollup moved', { akoya_countofawards: 1 }, /protected columns/],
    ['the most recent grant moved', { akoya_mostrecentgrant: '2026-09-28' }, /protected columns/],
    ['a non-Request rollup value moved', { opendeals: 1 }, /protected columns/],
    ['a GuideStar column changed', { akoya_guidestarirsbmfsubsection: '04' }, /GuideStar columns \(not audited\)/],
    ['a GuideStar column cleared', { akoya_guidestarcode: null }, /GuideStar columns \(not audited\)/],
    ['the trigger stamp moved outside the window', { akoya_goverifytrigger: '2026-09-28T19:00:00Z' }, /akoya_goverifytrigger changed to a value outside/],
    ['the trigger stamp moved before the window', { akoya_goverifytrigger: '2026-09-28T17:00:00Z' }, /akoya_goverifytrigger changed to a value outside/],
    ['the trigger stamp cleared', { akoya_goverifytrigger: null }, /akoya_goverifytrigger changed to a value outside/],
    ['the exemption date moved far outside the window', { akoya_dexempt: '2026-09-30' }, /akoya_dexempt changed to a value outside/],
    ['the trigger stamp is not a timestamp', { akoya_goverifytrigger: 'yes' }, /not a date or UTC timestamp/],
  ])('fails when %s', (_label, overrides, expected) => {
    const result = evaluate(refreshed(overrides));
    expect(result.outcome).toBeNull();
    expect(result.failures.join('; ')).toMatch(expected);
  });

  test('an exemption date moving without the trigger fails', () => {
    const result = evaluate(account({ akoya_dexempt: '2026-09-28' }));
    expect(result.failures).toEqual(['Foundation akoya_dexempt moved without a GoVerify trigger']);
  });

  test('every account rollup companion may move on a recalculation (probe section 10)', () => {
    const recalculated = refreshed({
      opendeals_date: '2026-09-28T15:30:49Z', openrevenue_date: '2026-09-28T15:30:49Z', openrevenue_state: 1,
      wmkf_countofconcepts_date: '2026-09-28T15:30:49Z', wmkf_countofconcepts_state: 1,
    });
    expect(evaluate(recalculated)).toEqual({ failures: [], outcome: 'refreshed' });
  });

  test.each([0, 2, 3, 4, 5, 6, 7])('a rollup left in state %s after the run fails, even with its value unchanged', (state) => {
    const result = evaluate(refreshed({ wmkf_countofconcepts_state: state }));
    expect(result.outcome).toBeNull();
    expect(result.failures).toEqual([`Foundation wmkf_countofconcepts rollup is not Calculated (state ${state})`]);
  });

  test('a baseline with an unhealthy rollup is refused before the create', () => {
    expect(() => captureFoundationBaseline(account({ akoya_countofawards_state: 2 }), CONTACTS, CAPTURED))
      .toThrow(/akoya_countofawards rollup is not Calculated \(state 2\)/);
  });

  test('a GuideStar change is reported separately from the protected projection', () => {
    expect(evaluate(refreshed({ akoya_guidestardescription: 'Other' })).failures).toEqual(['Foundation GuideStar columns (not audited) changed during the run']);
  });

  test('the rollup companions and write metadata may move', () => {
    const after = refreshed({ akoya_countofawards_date: '2026-09-28T18:02:00Z', akoya_countofawards_state: 1, _modifiedonbehalfby_value: ORG_ID });
    expect(evaluate(after).failures).toEqual([]);
    expect(PROJECTION_EXCLUSIONS).toEqual(expect.arrayContaining(['akoya_countofawards_date', 'akoya_mostrecentgrant_state', 'versionnumber']));
  });

  test('a changed or added Contact fails', () => {
    expect(evaluate(refreshed(), [{ ...CONTACTS[0], versionnumber: 6 }]).failures).toEqual(['Foundation contact rows changed during the run']);
    expect(evaluate(refreshed(), [...CONTACTS, { contactid: ORG_ID, versionnumber: 1 }]).failures).toEqual(['Foundation contact rows changed during the run']);
  });

  test('a missing or foreign baseline fails closed', () => {
    expect(evaluateFoundationTransition(null, refreshed(), CONTACTS, { verifiedAt: VERIFIED }).failures).toEqual(['Foundation pre-create baseline is missing or unreadable']);
    expect(evaluateFoundationTransition({ ...baseline(), kind: 'foundation_baseline' }, refreshed(), CONTACTS, { verifiedAt: VERIFIED }).outcome).toBeNull();
    expect(evaluate(refreshed({ accountid: '99999999-9999-4999-8999-999999999999' })).failures).toEqual(['Foundation account identity differs from the pre-create baseline']);
  });

  test('a contract column missing from the after-read fails closed', () => {
    const after = refreshed();
    delete after.wmkf_bmf509;
    expect(evaluate(after).failures.join('; ')).toMatch(/lacks transition-contract column\(s\): wmkf_bmf509/);
  });
});

describe('Foundation Primary Contact and the cast Liaison (cast-and-status plan, owner decision 1)', () => {
  const PRIOR = '13131313-1313-4131-8131-131313131313';
  const LIAISON = '99999999-9999-4999-8999-999999999999';
  const OTHER = '12121212-1212-4121-8121-121212121212';
  const before = () => account({ _primarycontactid_value: PRIOR });
  const journaled = (liaisonContactId = LIAISON) => captureFoundationBaseline(before(), CONTACTS, CAPTURED, { journalPrimaryContact: true, liaisonContactId });
  const evaluateJournaled = (after, liaisonContactId = LIAISON) => evaluateFoundationTransition(journaled(liaisonContactId), after, CONTACTS, { verifiedAt: VERIFIED });

  test('passes with the Primary Contact unchanged (the copy is allowed, not required)', () => {
    expect(evaluateJournaled(refreshed({ _primarycontactid_value: PRIOR }))).toEqual({ failures: [], outcome: 'refreshed' });
  });

  test('passes when the Primary Contact became the run\'s cast Liaison, compared case-insensitively', () => {
    expect(evaluateJournaled(refreshed({ _primarycontactid_value: LIAISON.toUpperCase() }))).toEqual({ failures: [], outcome: 'refreshed' });
  });

  test.each([
    ['another contact', OTHER],
    ['blank', null],
  ])('fails when the Primary Contact became %s', (_label, value) => {
    expect(evaluateJournaled(refreshed({ _primarycontactid_value: value })).failures)
      .toEqual(['Foundation Primary Contact changed to a contact other than the run\'s cast Liaison']);
  });

  test('fails a change to the Liaison when the baseline journaled no Liaison', () => {
    expect(evaluateJournaled(refreshed({ _primarycontactid_value: LIAISON }), null).failures)
      .toEqual(['Foundation Primary Contact changed to a contact other than the run\'s cast Liaison']);
  });

  test('still protects every other column alongside an allowed Liaison copy', () => {
    expect(evaluateJournaled(refreshed({ _primarycontactid_value: LIAISON, telephone1: '555-0199' })).failures)
      .toEqual(['Foundation account protected columns changed during the run']);
  });

  test('a baseline without the journaled Primary Contact (runs before S548) fails any change to it, Liaison or not', () => {
    const legacy = captureFoundationBaseline(before(), CONTACTS, CAPTURED);
    expect(legacy).not.toHaveProperty('primaryContactId');
    const after = refreshed({ _primarycontactid_value: LIAISON });
    expect(evaluateFoundationTransition(legacy, after, CONTACTS, { verifiedAt: VERIFIED }).failures)
      .toEqual(['Foundation account protected columns changed during the run']);
    expect(evaluateFoundationTransition(legacy, refreshed({ _primarycontactid_value: PRIOR }), CONTACTS, { verifiedAt: VERIFIED }))
      .toEqual({ failures: [], outcome: 'refreshed' });
  });

  test('the journaled Primary Contact and Liaison are allowlisted ledger receipt keys', () => {
    expect(journaled()).toMatchObject({ primaryContactId: PRIOR, liaisonContactId: LIAISON });
    expect(() => assertLedgerReceipt(journaled())).not.toThrow();
  });

  test('an account with no Primary Contact journals null, and a Liaison copy onto it passes', () => {
    const empty = captureFoundationBaseline(account({ _primarycontactid_value: null }), CONTACTS, CAPTURED, { journalPrimaryContact: true, liaisonContactId: LIAISON });
    expect(empty.primaryContactId).toBeNull();
    expect(evaluateFoundationTransition(empty, refreshed({ _primarycontactid_value: LIAISON }), CONTACTS, { verifiedAt: VERIFIED }))
      .toEqual({ failures: [], outcome: 'refreshed' });
  });

  test('the run\'s cast PI and Liaison, Foundation children, may change during the run; every other Foundation contact stays protected', () => {
    const PI = '14141414-1414-4141-8141-141414141414';
    const staff = CONTACTS[0];
    const before = [staff, { contactid: PI, versionnumber: 1 }, { contactid: LIAISON, versionnumber: 1 }];
    const withCast = captureFoundationBaseline(account({ _primarycontactid_value: PRIOR }), before, CAPTURED,
      { journalPrimaryContact: true, liaisonContactId: LIAISON, piContactId: PI });
    expect(withCast).toMatchObject({ piContactId: PI, liaisonContactId: LIAISON });
    expect(() => assertLedgerReceipt(withCast)).not.toThrow();
    const touched = [staff, { contactid: PI, versionnumber: 9 }, { contactid: LIAISON.toUpperCase(), versionnumber: 4 }];
    expect(evaluateFoundationTransition(withCast, refreshed({ _primarycontactid_value: PRIOR }), touched, { verifiedAt: VERIFIED }))
      .toEqual({ failures: [], outcome: 'refreshed' });
    const staffTouched = [{ ...staff, versionnumber: 6 }, ...touched.slice(1)];
    expect(evaluateFoundationTransition(withCast, refreshed({ _primarycontactid_value: PRIOR }), staffTouched, { verifiedAt: VERIFIED }).failures)
      .toEqual(['Foundation contact rows changed during the run']);
    // A baseline that journaled no cast (before S548) still protects every child, cast or not.
    const legacy = captureFoundationBaseline(account(), before, CAPTURED);
    expect(evaluateFoundationTransition(legacy, refreshed(), touched, { verifiedAt: VERIFIED }).failures)
      .toEqual(['Foundation contact rows changed during the run']);
  });

  test('the run\'s Research Leader is journaled and excluded; an Org Leader contact (a Foundation child not bound to the clone) stays protected', () => {
    const PI = '14141414-1414-4141-8141-141414141414';
    const RL = '15151515-1515-4151-8151-151515151515';
    const ORG_LEADER = '16161616-1616-4161-8161-161616161616';
    const before = [CONTACTS[0], { contactid: PI, versionnumber: 1 }, { contactid: LIAISON, versionnumber: 1 }, { contactid: RL, versionnumber: 1 }, { contactid: ORG_LEADER, versionnumber: 1 }];
    const withCast = captureFoundationBaseline(account({ _primarycontactid_value: PRIOR }), before, CAPTURED,
      { journalPrimaryContact: true, liaisonContactId: LIAISON, piContactId: PI, researchLeaderContactId: RL });
    expect(withCast).toMatchObject({ researchLeaderContactId: RL });
    expect(() => assertLedgerReceipt(withCast)).not.toThrow();
    const rlTouched = before.map((row) => (row.contactid === RL ? { ...row, versionnumber: 8 } : row));
    expect(evaluateFoundationTransition(withCast, refreshed({ _primarycontactid_value: PRIOR }), rlTouched, { verifiedAt: VERIFIED }))
      .toEqual({ failures: [], outcome: 'refreshed' });
    const orgLeaderTouched = before.map((row) => (row.contactid === ORG_LEADER ? { ...row, versionnumber: 8 } : row));
    expect(evaluateFoundationTransition(withCast, refreshed({ _primarycontactid_value: PRIOR }), orgLeaderTouched, { verifiedAt: VERIFIED }).failures)
      .toEqual(['Foundation contact rows changed during the run']);
    expect(() => captureFoundationBaseline(account(), before, CAPTURED, { journalPrimaryContact: true, researchLeaderContactId: 'nope' }))
      .toThrow(/Research Leader is not a GUID/);
  });

  test('a non-GUID Liaison is refused at capture', () => {
    expect(() => journaled('not-a-guid')).toThrow(/Liaison is not a GUID/);
  });

  test('recheckFoundationTransition judges against the run\'s journaled Liaison only (a later cast replacement does not change the audit)', async () => {
    const client = {
      get: async (path) => {
        if (path === `/accounts(${ORG_ID})`) return { ok: true, status: 200, body: refreshed({ _primarycontactid_value: LIAISON }) };
        return { ok: true, status: 200, body: { value: CONTACTS } };
      },
    };
    const resources = [{ step: 'fence_source', resourceKind: 'foundation_transition', plannedIdentity: journaled() }];
    await expect(recheckFoundationTransition({ client, organizationId: ORG_ID, resources, verifiedAt: VERIFIED }))
      .resolves.toEqual({ failures: [], outcome: 'refreshed' });
    // The same account against a run that journaled another Liaison (the cast was replaced since) fails.
    const rotated = [{ step: 'fence_source', resourceKind: 'foundation_transition', plannedIdentity: journaled(OTHER) }];
    const other = await recheckFoundationTransition({ client, organizationId: ORG_ID, resources: rotated, verifiedAt: VERIFIED });
    expect(other.failures).toEqual(['Foundation Primary Contact changed to a contact other than the run\'s cast Liaison']);
  });
});

describe('readFoundationAccount', () => {
  test('reads the whole row by ID and refuses a different row', async () => {
    const paths = [];
    const client = { get: async (path) => { paths.push(path); return { ok: true, status: 200, body: account() }; } };
    await expect(readFoundationAccount(client, ORG_ID)).resolves.toMatchObject({ accountid: ORG_ID });
    expect(paths).toEqual([`/accounts(${ORG_ID})`]);
    await expect(readFoundationAccount(client, '99999999-9999-4999-8999-999999999999')).rejects.toThrow(/different row/);
    await expect(readFoundationAccount(client, "x' or 1")).rejects.toThrow(/not a GUID/);
  });
});

describe('recheckFoundationTransition', () => {
  const client = (row) => ({
    get: async (path) => {
      if (path === `/accounts(${ORG_ID})`) return { ok: true, status: 200, body: row };
      if (path.startsWith('/contacts')) return { ok: true, status: 200, body: { value: CONTACTS } };
      throw new Error(`unexpected path ${path}`);
    },
  });
  const resources = (identity) => [
    { step: 'fence_source', resourceKind: 'foundation_transition', plannedIdentity: identity },
    { step: 'verify', resourceKind: 'foundation_transition', plannedIdentity: { kind: 'foundation_transition', outcome: 'not_refreshed' } },
  ];

  test('evaluates fresh reads against the fence_source baseline, not the verify outcome row', async () => {
    await expect(recheckFoundationTransition({ client: client(refreshed()), organizationId: ORG_ID, resources: resources(baseline()), verifiedAt: VERIFIED }))
      .resolves.toEqual({ failures: [], outcome: 'refreshed' });
    const late = await recheckFoundationTransition({ client: client(refreshed({ telephone1: '555-0199' })), organizationId: ORG_ID, resources: resources(baseline()), verifiedAt: VERIFIED });
    expect(late.failures).toEqual(['Foundation account protected columns changed during the run']);
  });

  test('read-only recheck accepts the same single-field GoVerify PDF transition', async () => {
    await expect(recheckFoundationTransition({
      client: client(refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF })),
      organizationId: ORG_ID,
      resources: resources(baseline()),
      verifiedAt: VERIFIED,
    })).resolves.toEqual({ failures: [], outcome: 'refreshed' });
  });

  test('read-only recheck propagates prior-PDF evidence without writing or changing the baseline', async () => {
    const prior = GOVERIFY_PDF.replace('20260928', '20260927');
    const original = captureFoundationBaseline(account({ akoya_goverifypdfurl: prior }), CONTACTS, CAPTURED);
    const saved = JSON.stringify(original);
    await expect(recheckFoundationTransition({ client: client(refreshed({ akoya_goverifypdfurl: GOVERIFY_PDF })), organizationId: ORG_ID,
      resources: resources(original), verifiedAt: VERIFIED, previousGoVerifyPdf: prior })).resolves.toEqual({ failures: [], outcome: 'refreshed' });
    expect(JSON.stringify(original)).toBe(saved);
  });

  test('fails closed with no baseline or two baselines', async () => {
    const none = await recheckFoundationTransition({ client: client(account()), organizationId: ORG_ID, resources: [], verifiedAt: VERIFIED });
    expect(none.failures).toEqual(['Foundation pre-create baseline is missing or unreadable']);
    const two = [...resources(baseline()), { step: 'fence_source', resourceKind: 'foundation_transition', plannedIdentity: baseline() }];
    const doubled = await recheckFoundationTransition({ client: client(account()), organizationId: ORG_ID, resources: two, verifiedAt: VERIFIED });
    expect(doubled.outcome).toBeNull();
  });
});

describe('baseline version 2: a generated GoVerify link may be replaced (2026-12-04)', () => {
  // The GOverify_<hex>.pdf shape, in a new folder per refresh (Production, 2026-11-14 and 2026-12-04); made-up IDs.
  const hexLink = (id) => `https://appriver3651007194.sharepoint.com/sites/akoyaGO/akoya_goverify/GOverify_${id.toUpperCase()}/GOverify_${id}.pdf`;
  const OLD_HEX_PDF = hexLink('1111aaaa2222bbbb3333cccc4444dddd');
  const NEW_SHAPE_PDF = hexLink('5555eeee6666ffff7777aaaa8888bbbb');
  const v2 = (before = account()) => captureFoundationBaseline(before, CONTACTS, CAPTURED, { kind: FOUNDATION_BASELINE_V2_KIND });
  const evaluateV2 = (before, after) => evaluateFoundationTransition(v2(before), after, CONTACTS, { verifiedAt: VERIFIED });

  test('the receipt records version 2 and the ledger accepts it', () => {
    expect(v2()).toMatchObject({ kind: 'foundation_transition_v2' });
    expect(() => assertLedgerReceipt(v2())).not.toThrow();
    expect(() => captureFoundationBaseline(account(), CONTACTS, CAPTURED, { kind: 'foundation_transition_v9' })).toThrow(/version/);
  });

  test("today's refresh passes: a generated link in one folder replaced by one in a new folder, with the trigger moved", () => {
    const result = evaluateV2(account({ akoya_goverifypdfurl: OLD_HEX_PDF }), refreshed({ akoya_goverifypdfurl: NEW_SHAPE_PDF }));
    expect(result).toEqual({ failures: [], outcome: 'refreshed' });
    // A dated link replaced by a hex one passes too.
    expect(evaluateV2(account({ akoya_goverifypdfurl: GOVERIFY_PDF }), refreshed({ akoya_goverifypdfurl: NEW_SHAPE_PDF })).failures).toEqual([]);
    // The same change against a version 1 baseline still fails, as it did on the live run.
    expect(evaluateFoundationTransition(captureFoundationBaseline(account({ akoya_goverifypdfurl: GOVERIFY_PDF }), CONTACTS, CAPTURED),
      refreshed({ akoya_goverifypdfurl: NEW_SHAPE_PDF }), CONTACTS, { verifiedAt: VERIFIED }).failures)
      .toContain('Foundation account protected columns changed during the run');
  });

  test('a first generated link passes only when the trigger moved in the run window', () => {
    expect(evaluateV2(account(), refreshed({ akoya_goverifypdfurl: NEW_SHAPE_PDF })).failures).toEqual([]);
    expect(evaluateV2(account(), account({ akoya_goverifypdfurl: NEW_SHAPE_PDF })).failures)
      .toContain('Foundation account protected columns changed during the run');
  });

  test.each([
    ['cleared', null],
    ['another host', NEW_SHAPE_PDF.replace('appriver3651007194', 'elsewhere')],
    ['a different path', NEW_SHAPE_PDF.replace('/akoya_goverify/', '/other/')],
    ['a query string', `${NEW_SHAPE_PDF}?x=1`],
    ['a fragment', `${NEW_SHAPE_PDF}#p1`],
    ['plain http', NEW_SHAPE_PDF.replace('https:', 'http:')],
  ])('a generated link changed to %s fails', (_label, value) => {
    expect(evaluateV2(account({ akoya_goverifypdfurl: GOVERIFY_PDF }), refreshed({ akoya_goverifypdfurl: value })).failures)
      .toContain('Foundation account protected columns changed during the run');
  });

  test('a generated link in any folder passes; a typed value that imitates the internal token fails', () => {
    const before = account({ akoya_goverifypdfurl: OLD_HEX_PDF });
    expect(evaluateV2(before, refreshed({ akoya_goverifypdfurl: hexLink('0000000000000000000000000000aaaa') })).failures).toEqual([]);
    for (const literal of ['generated', JSON.stringify(['generated']), '["generated"]']) {
      expect(evaluateV2(before, refreshed({ akoya_goverifypdfurl: literal })).failures).toContain('Foundation account protected columns changed during the run');
    }
  });

  test('a first timestamped link must date inside the run window; a stale or impossible date fails', () => {
    const dated = (stamp) => `https://appriver3651007194.sharepoint.com/sites/akoyaGO/akoya_goverify/GOverify_847325CFE3C0F111AAAF000D3A361C1F/GOverifyUpdate_${stamp}.pdf`;
    expect(evaluateV2(account(), refreshed({ akoya_goverifypdfurl: dated('20260928180115945') })).failures).toEqual([]);
    expect(evaluateV2(account(), refreshed({ akoya_goverifypdfurl: dated('20250928180115945') })).failures).toContain('Foundation account protected columns changed during the run');
    expect(evaluateV2(account(), refreshed({ akoya_goverifypdfurl: dated('20261399180115945') })).failures).toContain('Foundation account protected columns changed during the run');
  });

  test('any other protected column changing still fails, refresh or not', () => {
    expect(evaluateV2(account({ akoya_goverifypdfurl: GOVERIFY_PDF }), refreshed({ akoya_goverifypdfurl: NEW_SHAPE_PDF, telephone1: '555-0199' })).failures)
      .toContain('Foundation account protected columns changed during the run');
  });

  test('a repeated capture reproduces a version 2 baseline, and a version 1 baseline never equals a version 2 one', () => {
    expect(sameFoundationBaseline(v2(), captureFoundationBaseline(account(), CONTACTS, VERIFIED, { kind: FOUNDATION_BASELINE_V2_KIND }))).toBe(true);
    expect(sameFoundationBaseline(baseline(), v2())).toBe(false);
  });
});
