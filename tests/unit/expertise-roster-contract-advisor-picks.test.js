/**
 * Roster contract: the advisor-picks hold-back flag (alignment log D83 (11);
 * Dataverse wave43 `wmkf_AdvisorPicksHeld`).
 *
 * @jest-environment node
 */
const contract = require('../../lib/services/expertise-finder/roster-contract.cjs');
const spec = require('../../lib/dataverse/schema/wave43-expertise-profile-advisor-picks-hold/wmkf_expertiseprofile.json');

const record = (overrides = {}) => ({
  wmkf_expertiseprofileid: '11111111-1111-4111-8111-111111111111', wmkf_name: 'Board Person',
  wmkf_category: contract.CATEGORIES.Board, statecode: 0, wmkf_leadpdeligible: false, ...overrides,
});

test('a row read before the column existed, or left blank, is offered', () => {
  expect(contract.decode(record()).advisor_picks_held).toBe(false);
  expect(contract.decode(record({ wmkf_advisorpicksheld: null })).advisor_picks_held).toBe(false);
  expect(contract.decode(record({ wmkf_advisorpicksheld: true })).advisor_picks_held).toBe(true);
});

test('new rows default to offered; the flag must be a boolean and is written to its column', () => {
  const created = contract.normalize({ name: 'New Board Person', role_type: 'Board' });
  expect(created.advisor_picks_held).toBe(false);
  expect(contract.encode({ ...created, advisor_picks_held: true }).wmkf_advisorpicksheld).toBe(true);
  expect(() => contract.normalize({ name: 'X', role_type: 'Board', advisor_picks_held: 'yes' })).toThrow('advisor_picks_held must be a boolean.');
  expect(() => contract.normalize({ name: 'X', role_type: 'Board', advisor_picks_held: null })).toThrow('advisor_picks_held must be a boolean.');
});

test('an edit that omits the flag keeps the saved value', () => {
  const current = contract.decode(record({ wmkf_advisorpicksheld: true }));
  expect(contract.normalize({ name: 'Renamed' }, current).advisor_picks_held).toBe(true);
});

test('the wave spec adds one optional Boolean to the roster profile table, defaulting to No', () => {
  expect(spec).toMatchObject({ kind: 'extensions-on-existing', entityLogicalName: 'wmkf_expertiseprofile' });
  expect(spec.attributes).toEqual([expect.objectContaining({ type: 'Boolean', schemaName: 'wmkf_AdvisorPicksHeld', default: false })]);
});
