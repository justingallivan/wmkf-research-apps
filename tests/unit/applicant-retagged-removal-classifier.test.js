/** @jest-environment node */
const {
  auditDiagnostics,
  classifyRetaggedRemoval,
  RECOMMENDED,
  FIX_CUTOFF,
} = require('../../scripts/lib/applicant-retagged-removal-classifier.cjs');

const EXCLUDED = 100000001;
// modifiedon matches the default re-tag time below.
const LEGACY_REASON = 'Recommended by applicant (legacy reviewer slot).';
const CURRENT = {
  wmkf_selected: false, wmkf_applicantdisposition: RECOMMENDED, wmkf_declined: false,
  wmkf_sources: 'claude,applicant', wmkf_matchreason: LEGACY_REASON, modifiedon: '2026-10-04T00:00:00Z',
};
const candidateOnly = () => true;
let seq = 0;
const ev = (operation, createdOn, oldValue, newValue, extra = {}) => ({
  auditId: `a${(seq += 1)}`, createdOn, operation, transactionId: `tx${seq}`, actor: 'Staff', oldValue, newValue, untrackedFields: [], ...extra,
});
// Created by a search, so sources are evidenced from the start.
const created = (newValue = {}) => ev('Create', '2026-10-01T00:00:00Z', {}, { wmkf_sources: 'claude', ...newValue });
const select = (at = '2026-10-02T00:00:00Z') => ev('Update', at, { wmkf_selected: false }, { wmkf_selected: true });
const remove = (at = '2026-10-03T00:00:00Z', extraOld = {}) => ev('Update', at, { wmkf_selected: true, ...extraOld }, { wmkf_selected: false, wmkf_externaltokenrevoked: true });
const retag = (at = '2026-10-04T00:00:00Z', over = {}) => ev('Update', at,
  { wmkf_applicantdisposition: null, wmkf_sources: 'claude' },
  { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_matchreason: LEGACY_REASON },
  over);

function classify(events, { row = CURRENT, complete = true, guard = candidateOnly } = {}) {
  return classifyRetaggedRemoval({ row, events, historyComplete: complete, isCandidateOnlyRow: guard });
}

test('a staff removal then a later ingestion-shaped re-tag is proven, with the evidence', () => {
  const r = remove();
  const t = retag();
  const out = classify([created({ wmkf_selected: false }), select(), r, t]);
  expect(out).toMatchObject({ decision: 'proven', reason: 'staff_removal_then_retag' });
  expect(out.removal.auditId).toBe(r.auditId);
  expect(out.retag.auditId).toBe(t.auditId);
  expect(out.assumptions).toEqual(expect.arrayContaining(['create_default_disposition']));
});

test('history order is by timestamp, not response order', () => {
  const events = [created(), select(), remove(), retag()];
  expect(classify([events[3], events[2], events[0], events[1]]).decision).toBe('proven');
});

test('an omitted old disposition on the re-tag reads as null (this org omits null old values), and says so', () => {
  const t = ev('Update', '2026-10-04T00:00:00Z', { wmkf_sources: 'claude' }, { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant' });
  const out = classify([created(), select(), remove(), t], { row: { ...CURRENT, wmkf_matchreason: null } });
  // Decided on writer grounds; the omitted-null reading is still recorded.
  expect(out.assumptions).toContain('omitted_old_disposition_read_as_null');
  const slot = retag(undefined, {});
  delete slot.oldValue.wmkf_applicantdisposition;
  const proven = classify([created(), select(), remove(), slot]);
  expect(proven.decision).toBe('proven');
  expect(proven.assumptions).toContain('omitted_old_disposition_read_as_null');
});

test('a disposition-only re-tag on a row already carrying `applicant` (a direct-intake correction shape) is not proven', () => {
  const intake = created({ wmkf_sources: 'applicant' });
  const t = ev('Update', '2026-10-04T00:00:00Z', {}, { wmkf_applicantdisposition: RECOMMENDED });
  expect(classify([intake, select(), remove(), t], { row: { ...CURRENT, wmkf_sources: 'applicant', wmkf_matchreason: null } }).reason)
    .toBe('writer_ambiguous_ingestion_merge_or_intake');
});

test('born Recommended, or Recommended before a removal (promoted then removed), is legitimate', () => {
  expect(classify([created({ wmkf_applicantdisposition: RECOMMENDED })]).decision).toBe('legitimate');
  expect(classify([created({ wmkf_applicantdisposition: RECOMMENDED }), select(), remove()])).toMatchObject({
    decision: 'legitimate', reason: 'recommended_before_any_staff_removal',
  });
});

test('a re-tag of a never-selected row (an intake correction) is legitimate', () => {
  expect(classify([created(), retag()]).decision).toBe('legitimate');
});

test('selection between removal and re-tag is not proven; a later removal resets it', () => {
  const reselect = select('2026-10-03T12:00:00Z');
  expect(classify([created(), select(), remove(), reselect, retag('2026-10-03T12:30:00Z')])).toMatchObject({
    decision: 'insufficient_evidence', reason: 'selected_between_removal_and_retag',
  });
  expect(classify([created(), select(), remove(), reselect, remove('2026-10-03T13:00:00Z'), retag()]).decision).toBe('proven');
});

test('any audited change after the re-tag disqualifies it, even one leaving selection and disposition alone', () => {
  const laterSources = ev('Update', '2026-10-05T00:00:00Z', { wmkf_sources: 'claude,applicant' }, { wmkf_sources: 'applicant' });
  const out = classify([created(), select(), remove(), retag(), laterSources]);
  expect(out).toMatchObject({ decision: 'insufficient_evidence', reason: 'changed_after_retag' });
  expect(out.afterRetag.auditId).toBe(laterSources.auditId);
});

test('a removal and re-tag sharing a timestamp or transaction are not ordered, in either response order', () => {
  const r = remove('2026-10-03T00:00:00Z');
  const t = retag('2026-10-03T00:00:00Z');
  for (const events of [[created(), select(), r, t], [created(), select(), t, r]]) {
    expect(classify(events).decision).toBe('insufficient_evidence');
  }
  const r2 = remove();
  const t2 = retag(undefined, { transactionId: r2.transactionId });
  expect(classify([created(), select(), r2, t2]).reason).toBe('removal_and_retag_not_ordered');
});

test('a re-tag at or after the #698 fix is not this bug', () => {
  expect(classify([created(), select(), remove(), retag(FIX_CUTOFF)], { row: { ...CURRENT, modifiedon: FIX_CUTOFF } }).reason).toBe('retag_after_fix');
});

test('a row modified after the last audited event (an unaudited write) is not proven', () => {
  expect(classify([created(), select(), remove(), retag()], { row: { ...CURRENT, modifiedon: '2026-11-15T00:00:00Z' } }).reason)
    .toBe('row_modified_after_retag');
  expect(classify([created(), select(), remove(), retag()], { row: { ...CURRENT, modifiedon: undefined } }).reason)
    .toBe('row_modified_after_retag');
  // Small clock skew between the audit and the row is tolerated.
  expect(classify([created(), select(), remove(), retag()], { row: { ...CURRENT, modifiedon: '2026-10-04T00:00:01Z' } }).decision)
    .toBe('proven');
});

test('any other event at the re-tag instant leaves its finality unknown, in either order', () => {
  const t = retag();
  const tied = ev('Update', t.createdOn, {}, { wmkf_matchreason: 'Recommended by applicant.' });
  for (const events of [[created(), select(), remove(), tied, t], [created(), select(), remove(), t, tied]]) {
    expect(classify(events).decision).toBe('insufficient_evidence');
  }
});

test('only a slot match-reason fill is proven; merge, race-path and intake shapes are reported, not proposed', () => {
  expect(classify([created(), select(), remove(), retag()]).writer).toBe('applicant_ingestion');
  const mergeShaped = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant' });
  expect(classify([created(), select(), remove(), mergeShaped], { row: { ...CURRENT, wmkf_matchreason: null } }).reason)
    .toBe('writer_ambiguous_ingestion_merge_or_intake');
  // Power Automate intake: appends applicant, sets Recommended, fills its label.
  const intakeShaped = ev('Update', '2026-11-23T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_suggestionlabel: 'Prof — Ada Lovelace' });
  expect(classify([created(), select(), remove(), intakeShaped], {
    row: { ...CURRENT, wmkf_matchreason: null, wmkf_suggestionlabel: 'Prof — Ada Lovelace', modifiedon: '2026-11-23T00:00:00Z' },
  }).decision).toBe('insufficient_evidence');
});

test('a re-tag delta the ingestion writer could not produce is not proven', () => {
  // Added a token the writer never adds.
  const extraToken = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,staff_manual,applicant' });
  expect(classify([created(), select(), remove(), extraToken]).reason).toBe('retag_writer_unclear');
  // Cleared an invitation timestamp (present only in OldValue).
  const clearsEmail = retag(undefined, {});
  clearsEmail.oldValue = { ...clearsEmail.oldValue, wmkf_emailsentat: '2026-10-03T00:00:00Z' };
  expect(classify([created(), select(), remove(), clearsEmail]).reason).toBe('retag_writer_unclear');
  // Dropped an existing source token instead of adding to it.
  const replacesSource = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_applicantdisposition: null, wmkf_sources: 'staff' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'applicant' });
  expect(classify([created({ wmkf_sources: 'staff' }), select(), remove(), replacesSource]).reason).toBe('retag_writer_unclear');
  // Overwrote a non-empty descriptive field (ingestion only fills empty ones).
  const overwrites = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_applicantdisposition: null, wmkf_matchreason: 'Staff note' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_matchreason: 'Recommended by applicant.' });
  expect(classify([created({ wmkf_matchreason: 'Staff note' }), select(), remove(), overwrites]).reason).toBe('retag_writer_unclear');
});

test('a re-tag that is not ingestion-shaped, or on a row without the applicant token, is not proven', () => {
  const wide = ev('Update', '2026-10-04T00:00:00Z', { wmkf_applicantdisposition: null }, { wmkf_applicantdisposition: RECOMMENDED, wmkf_invited: false });
  expect(classify([created(), select(), remove(), wide]).reason).toBe('retag_writer_unclear');
  expect(classify([created(), select(), remove(), retag(undefined, { untrackedFields: ['wmkf_notes'] })]).reason).toBe('retag_writer_unclear');
  expect(classify([created(), select(), remove(), retag()], { row: { ...CURRENT, wmkf_sources: 'claude' } }).reason).toBe('retag_writer_unclear');
});

test('a contradictory or unsupported old value makes the row inconclusive', () => {
  const excludedToRecommended = ev('Update', '2026-10-04T00:00:00Z', { wmkf_applicantdisposition: EXCLUDED }, { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant' });
  expect(classify([created(), select(), remove(), excludedToRecommended]).decision).toBe('insufficient_evidence');
  const stringBool = ev('Update', '2026-10-03T00:00:00Z', { wmkf_selected: 'True' }, { wmkf_selected: 'False' });
  expect(classify([created(), select(), stringBool, retag()]).decision).toBe('insufficient_evidence');
});

test('missing audit records, incomplete history, or unknown state is insufficient', () => {
  expect(classify([created(), select(), remove(), { ...retag(), auditId: null }]).reason).toBe('audit_record_missing');
  expect(classify([created(), select(), remove(), retag()], { complete: false }).reason).toBe('history_incomplete');
  expect(classify([]).reason).toBe('no_history');
  // No Create: the disposition at the removal is unknown.
  expect(classify([remove(), retag()])).toMatchObject({ decision: 'insufficient_evidence', reason: 'disposition_unknown_at_removal' });
  // Disposition established by an explicit old value, but decline never established.
  expect(classify([remove(undefined, { wmkf_applicantdisposition: null }), retag()])).toMatchObject({
    decision: 'insufficient_evidence', reason: 'selection_or_decline_unknown_at_retag',
  });
  // Both established by the removal's own delta (it also cleared a decline): proven without a Create.
  const removeClearingDecline = ev('Update', '2026-10-03T00:00:00Z',
    { wmkf_selected: true, wmkf_applicantdisposition: null, wmkf_declined: true },
    { wmkf_selected: false, wmkf_declined: false });
  expect(classify([removeClearingDecline, retag()]).decision).toBe('proven');
});

test('current sources that contradict what the re-tag left are not proven', () => {
  // T wrote 'claude,applicant', but the row now has something else.
  expect(classify([created(), select(), remove(), retag()], { row: { ...CURRENT, wmkf_sources: 'staff,applicant' } }).reason)
    .toBe('retag_writer_unclear');
  // T did not change sources; the row's value is one the writer would have normalized.
  const noSources = ev('Update', '2026-10-04T00:00:00Z', {}, { wmkf_applicantdisposition: RECOMMENDED });
  expect(classify([created(), select(), remove(), noSources], { row: { ...CURRENT, wmkf_sources: 'claude, applicant,applicant' } }).reason)
    .toBe('retag_writer_unclear');
});

test('a filled match reason that is not a slot-writer literal is not proven', () => {
  const staffReason = ev('Update', '2026-10-04T00:00:00Z', {},
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_matchreason: 'Staff verified by phone' });
  const withApplicant = created({ wmkf_sources: 'claude,applicant' });
  expect(classify([withApplicant, select(), remove(), staffReason], { row: { ...CURRENT, wmkf_matchreason: 'Staff verified by phone' } }).reason)
    .toBe('retag_writer_unclear');
  const legacy = ev('Update', '2026-10-04T00:00:00Z', {},
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_matchreason: LEGACY_REASON });
  expect(classify([withApplicant, select(), remove(), legacy]).decision).toBe('proven');
});

test('each slot literal only in its own period, and it must still be on the row', () => {
  const withApplicant = created({ wmkf_sources: 'claude,applicant' });
  const shortOct = ev('Update', '2026-10-04T00:00:00Z', {}, { wmkf_applicantdisposition: RECOMMENDED, wmkf_matchreason: 'Recommended by applicant.' });
  expect(classify([withApplicant, select(), remove(), shortOct], { row: { ...CURRENT, wmkf_matchreason: 'Recommended by applicant.' } }).reason)
    .toBe('retag_writer_unclear');
  const shortNov = ev('Update', '2026-11-25T00:00:00Z', {}, { wmkf_applicantdisposition: RECOMMENDED, wmkf_matchreason: 'Recommended by applicant.' });
  expect(classify([withApplicant, select(), remove(), shortNov], {
    row: { ...CURRENT, wmkf_matchreason: 'Recommended by applicant.', modifiedon: '2026-11-25T00:00:00Z' },
  }).decision).toBe('proven');
  // T filled the legacy literal, but the row no longer has it.
  expect(classify([created(), select(), remove(), retag()], { row: { ...CURRENT, wmkf_matchreason: null } }).reason)
    .toBe('retag_writer_unclear');
});

test('a slot-shaped fill that leaves no match reason is not proven', () => {
  const labelOnly = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_suggestionlabel: 'Request title' });
  expect(classify([created(), select(), remove(), labelOnly], {
    row: { ...CURRENT, wmkf_matchreason: null, wmkf_suggestionlabel: 'Request title' },
  }).reason).toBe('retag_writer_unclear');
});

test('a fill of a field the history shows was already set is not proven, even with its old value omitted', () => {
  const t = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_matchreason: LEGACY_REASON });
  expect(classify([created({ wmkf_matchreason: 'Staff note' }), select(), remove(), t]).decision).toBe('insufficient_evidence');
});

test('a current value no audit event explains, or a label the slot caller could not emit, is not proven', () => {
  const labelOnly = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_suggestionlabel: 'Title — Dr. A' });
  // Reason blank since Create, not filled at T, yet a staff note now.
  expect(classify([created(), select(), remove(), labelOnly], {
    row: { ...CURRENT, wmkf_matchreason: 'Staff note', wmkf_suggestionlabel: 'Title — Dr. A' },
  }).decision).toBe('insufficient_evidence');
  // An existing reason intact, but a label without the caller's shape.
  const oddLabel = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_suggestionlabel: 'Unformatted label' });
  expect(classify([created({ wmkf_matchreason: LEGACY_REASON }), select(), remove(), oddLabel], {
    row: { ...CURRENT, wmkf_suggestionlabel: 'Unformatted label' },
  }).reason).toBe('retag_writer_unclear');
  // With the caller's label and its reason fill, proven.
  const goodLabel = ev('Update', '2026-10-04T00:00:00Z',
    { wmkf_sources: 'claude' },
    { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_suggestionlabel: 'Title — Dr. A', wmkf_matchreason: LEGACY_REASON });
  expect(classify([created(), select(), remove(), goodLabel], {
    row: { ...CURRENT, wmkf_suggestionlabel: 'Title — Dr. A' },
  }).decision).toBe('proven');
});

test('sources the history evidences before a disposition-only re-tag must match the current row', () => {
  const dispositionOnly = ev('Update', '2026-10-04T00:00:00Z', {}, { wmkf_applicantdisposition: RECOMMENDED });
  // Created with 'claude', never audited as changing, yet the row has 'claude,applicant'.
  expect(classify([created(), select(), remove(), dispositionOnly], { row: { ...CURRENT, wmkf_matchreason: null } }).decision)
    .toBe('insufficient_evidence');
});

test('an audit detail Dataverse marks incomplete makes the row insufficient', () => {
  const t = retag(undefined, { auditDiagnostics: ['wmkf_notes'] });
  const out = classify([created(), select(), remove(), t]);
  expect(out.reason).toBe('audit_detail_incomplete');
  expect(out.flaggedDetails).toEqual([{ auditId: t.auditId, createdOn: t.createdOn, attributes: ['wmkf_notes'] }]);
});

test('engagement on the current row is protected; rows outside the population are left alone', () => {
  expect(classify([created(), select(), remove(), retag()], { guard: () => false }).decision).toBe('protected');
  expect(classify([], { row: { ...CURRENT, wmkf_declined: true } }).reason).toBe('not_in_candidate_population');
});

test('audit diagnostics read Web API collection shapes: empty collections are not flags', () => {
  // Shapes the Web API returns (tests/unit/cycle-calendar-service.test.js).
  expect(auditDiagnostics({ DeletedAttributes: { Count: 0, Keys: [], Values: [] }, InvalidNewValueAttributes: [] })).toEqual([]);
  expect(auditDiagnostics({ DeletedAttributes: {}, InvalidNewValueAttributes: [] })).toEqual([]);
  expect(auditDiagnostics({})).toEqual([]);
  expect(auditDiagnostics({ DeletedAttributes: { '@odata.type': '#x', Count: 0, Keys: [], Values: [] } })).toEqual([]);
  // Real flags.
  expect(auditDiagnostics({ InvalidNewValueAttributes: ['wmkf_notes'] })).toEqual(['wmkf_notes']);
  expect(auditDiagnostics({ DeletedAttributes: { Count: 1, Keys: ['wmkf_sources'], Values: ['x'] } })).toEqual(['wmkf_sources']);
  expect(auditDiagnostics({ DeletedAttributes: { Count: 2, Keys: [], Values: [] } })).toEqual(['unreadable']);
  expect(auditDiagnostics({ DeletedAttributes: 'odd' })).toEqual(['unreadable']);
  expect(auditDiagnostics({ DeletedAttributes: { Keys: [], Values: [123] } })).toEqual(['unreadable']);
  // And through classification: a partial collection on the re-tag is incomplete.
  const t = retag(undefined, { auditDiagnostics: auditDiagnostics({ DeletedAttributes: { Keys: [], Values: [123] } }) });
  expect(classify([created(), select(), remove(), t]).reason).toBe('audit_detail_incomplete');
});
