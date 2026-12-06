/** @jest-environment node */
const { classifyRetaggedRemoval, RECOMMENDED } = require('../../scripts/lib/applicant-retagged-removal-classifier.cjs');

const CURRENT = { wmkf_selected: false, wmkf_applicantdisposition: RECOMMENDED, wmkf_declined: false };
const candidateOnly = () => true;
const created = (newValue = {}) => ({ auditId: 'a0', createdOn: '2026-10-01T00:00:00Z', operation: 'Create', actor: 'Staff', newValue });
const update = (auditId, createdOn, oldValue, newValue, actor = 'Staff') => ({ auditId, createdOn, operation: 'Update', actor, oldValue, newValue });

function classify(events, { row = CURRENT, complete = true, guard = candidateOnly } = {}) {
  return classifyRetaggedRemoval({ row, events, historyComplete: complete, isCandidateOnlyRow: guard });
}

const SELECT = update('a1', '2026-10-02T00:00:00Z', { wmkf_selected: false }, { wmkf_selected: true });
const REMOVE = update('a2', '2026-10-03T00:00:00Z', { wmkf_selected: true }, { wmkf_selected: false, wmkf_externaltokenrevoked: true });
const RETAG = update('a3', '2026-10-04T00:00:00Z', { wmkf_applicantdisposition: null, wmkf_sources: 'claude' }, { wmkf_applicantdisposition: RECOMMENDED, wmkf_sources: 'claude,applicant', wmkf_matchreason: 'Recommended by applicant.' }, 'Program Director');

test('a staff removal followed by a null -> Recommended re-tag is proven, with the ingestion field shape', () => {
  const out = classify([created({ wmkf_selected: false }), SELECT, REMOVE, RETAG]);
  expect(out).toMatchObject({ decision: 'proven', reason: 'staff_removal_then_retag', writerShape: 'applicant_ingestion_fields_only' });
  expect(out.removal.auditId).toBe('a2');
  expect(out.retag.auditId).toBe('a3');
});

test('history order is by timestamp, not response order', () => {
  expect(classify([RETAG, REMOVE, created(), SELECT]).decision).toBe('proven');
});

test('born Recommended and never selected is legitimate', () => {
  expect(classify([created({ wmkf_applicantdisposition: RECOMMENDED })])).toMatchObject({
    decision: 'legitimate', reason: 'recommended_before_any_staff_removal',
  });
});

test('a promoted applicant later removed in Invite (Recommended before removal) is legitimate', () => {
  const promote = update('p1', '2026-10-02T00:00:00Z', { wmkf_selected: false }, { wmkf_selected: true });
  const remove = update('p2', '2026-10-03T00:00:00Z', { wmkf_selected: true }, { wmkf_selected: false });
  expect(classify([created({ wmkf_applicantdisposition: RECOMMENDED }), promote, remove]).decision).toBe('legitimate');
});

test('a re-tag of a never-selected row (a legitimate intake correction) is not proven', () => {
  expect(classify([created(), RETAG])).toMatchObject({ decision: 'legitimate', reason: 'recommended_before_any_staff_removal' });
});

test('selection again between the removal and the re-tag is not proven', () => {
  const reselect = update('r1', '2026-10-03T12:00:00Z', { wmkf_selected: false }, { wmkf_selected: true });
  const reremove = update('r2', '2026-10-03T13:00:00Z', { wmkf_selected: true }, { wmkf_selected: false });
  // The second removal is the latest R; the re-tag follows it, so still proven.
  expect(classify([created(), SELECT, REMOVE, reselect, reremove, RETAG]).decision).toBe('proven');
  // Selected at the re-tag: not proven.
  const retagWhileSelected = update('a3', '2026-10-03T12:30:00Z', { wmkf_applicantdisposition: null }, { wmkf_applicantdisposition: RECOMMENDED });
  expect(classify([created(), SELECT, REMOVE, reselect, retagWhileSelected]).decision).not.toBe('proven');
});

test('a selection after the re-tag supersedes it', () => {
  const later = update('a4', '2026-10-05T00:00:00Z', { wmkf_selected: false }, { wmkf_selected: true });
  expect(classify([created(), SELECT, REMOVE, RETAG, later])).toMatchObject({ decision: 'legitimate', reason: 'changed_after_retag' });
});

test('incomplete history, missing history, or history starting after create is insufficient', () => {
  expect(classify([created(), SELECT, REMOVE, RETAG], { complete: false }).reason).toBe('history_incomplete');
  expect(classify([]).reason).toBe('no_history');
  // No Create and no old value for disposition: its state at the removal is unknown.
  expect(classify([REMOVE, update('a3', '2026-10-04T00:00:00Z', {}, { wmkf_applicantdisposition: RECOMMENDED })]).decision).toBe('insufficient_evidence');
});

test('without a Create, explicit old values establish the state', () => {
  const removeWithState = update('a2', '2026-10-03T00:00:00Z', { wmkf_selected: true, wmkf_applicantdisposition: null }, { wmkf_selected: false });
  // The removal delta names a null disposition only if Dataverse recorded it; an explicit old value suffices.
  expect(classify([removeWithState, RETAG]).decision).toBe('proven');
});

test('engagement on the current row is protected; rows outside the population are left alone', () => {
  expect(classify([created(), SELECT, REMOVE, RETAG], { guard: () => false }).decision).toBe('protected');
  expect(classify([], { row: { ...CURRENT, wmkf_declined: true } }).reason).toBe('not_in_candidate_population');
});

test('a re-tag that also changes other fields is flagged for the owner', () => {
  const wide = update('a3', '2026-10-04T00:00:00Z', { wmkf_applicantdisposition: null }, { wmkf_applicantdisposition: RECOMMENDED, wmkf_invited: false });
  expect(classify([created(), SELECT, REMOVE, wide])).toMatchObject({ decision: 'proven', writerShape: 'other_fields_changed' });
});
