/** @jest-environment node */
import { validateFitAnswer, frozenWorks } from '../../lib/services/workbench/reviewer-fit-fixture';

const receipt = { kind: 'archive', requestedModel: 'claude-sonnet-5-5', providerReportedModel: 'claude-sonnet-5-5' };
const rating = { role: 1, fit: 'Strong', reason: 'Direct measurement (E1).', citations: ['E1'] };
const check = (ratings, proof = receipt) => validateFitAnswer({ ratings }, [1], new Set(['E1']), proof);

test.each([
  [], [rating, rating], [{ role: 2 }], [{ fit: 'Maybe' }], [{ reason: ' ' }],
  [{ citations: [] }], [{ citations: ['E2'] }], [{ citations: ['E1', 'E1'] }],
  [{ reason: 'Invented record E99' }], [{ fit: 'No match', citations: [] }],
].map(changes => [changes]))('rejects unsupported output %#', changes => {
  expect(check(changes.map(change => ({ ...rating, ...change })))).toBeNull();
});

test('archive provenance never falls back to the requested ID', () => {
  expect(check([rating])).toEqual([rating]);
  expect(check([{ ...rating, fit: 'Insufficient evidence', reason: 'Too little information', citations: [] }])).toHaveLength(1);
  for (const proof of [null, { kind: 'fixture' }, { ...receipt, providerReportedModel: null },
    { ...receipt, providerReportedModel: 'other' }]) expect(check([rating], proof)).toBeNull();
});

test('a namesake, changed paper, unconfirmed attribution or extra work blocks the frozen answer', () => {
  const works = [
    ['doi:10.0000/stage1-fictional', 'Synthetic study of heat transport', 2024],
    ['doi:10.0000/new-find', 'Synthetic spectroscopy', 2025],
  ].map(([workId, title, year]) => ({
    workId, status: 'confirmed', revision: 2, publication: { title, year, authors: ['Evidence Retest'], attribution: 'Checked' },
  }));
  const name = 'TEST · Evidence Retest';
  expect(frozenWorks(works, name)).toHaveLength(2);
  expect(frozenWorks(works, 'Other')).toBeNull();
  expect(frozenWorks([...works, works[0]], name)).toBeNull();
  expect(frozenWorks([{ ...works[0], status: 'withdrawn' }, works[1]], name)).toBeNull();
  for (const changed of [{ title: 'Other' }, { authors: ['Namesake'] }, { attribution: '' }, { year: 2026 }]) {
    expect(frozenWorks([{ ...works[0], publication: { ...works[0].publication, ...changed } }, works[1]], name)).toBeNull();
  }
});
