/**
 * @jest-environment node
 *
 * Group by discipline (owner, 2026-12-09): the dashboard places each row by its
 * primary keyword (`_wmkf_programareaserved_value`) in the keyword table.
 */
const listAll = jest.fn();
jest.mock('../../lib/dataverse/adapters/keyword.js', () => ({ listAll: (...a) => listAll(...a) }));

import { disciplineFor, loadDisciplineIndex } from '../../lib/services/workbench/dashboard-service';

const NEURO = '11111111-1111-4111-8111-111111111111';
const METHOD = '22222222-2222-4222-8222-222222222222';
const records = [
  { wmkf_programlevel3id: NEURO, wmkf_keywordtype_formatted: 'Discipline', wmkf_keyworddisciplinebranch_formatted: 'Life Sciences', wmkf_keyworddisciplinegroup_formatted: 'Neuroscience and Behavior' },
  { wmkf_programlevel3id: METHOD, wmkf_keywordtype_formatted: 'Method', wmkf_keyworddisciplinebranch_formatted: null, wmkf_keyworddisciplinegroup_formatted: 'Imaging' },
];

test('a Discipline keyword places the row by branch and group; anything else is unplaced', async () => {
  listAll.mockResolvedValue({ records, capped: false });
  const index = await loadDisciplineIndex();
  expect(disciplineFor({ _wmkf_programareaserved_value: NEURO.toUpperCase() }, index)).toEqual({ branch: 'Life Sciences', group: 'Neuroscience and Behavior' });
  expect(disciplineFor({ _wmkf_programareaserved_value: METHOD }, index)).toBeNull();
  expect(disciplineFor({}, index)).toBeNull();
});

test('a failed, capped or empty keyword read is unknown on every row, never a failed list', async () => {
  listAll.mockRejectedValueOnce(new Error('down'));
  expect(disciplineFor({ _wmkf_programareaserved_value: NEURO }, await loadDisciplineIndex())).toBe('unknown');
  listAll.mockResolvedValueOnce({ records, capped: true });
  expect(await loadDisciplineIndex()).toBeNull();
  listAll.mockResolvedValueOnce({ records: [], capped: false });
  expect(await loadDisciplineIndex()).toBeNull();
});
