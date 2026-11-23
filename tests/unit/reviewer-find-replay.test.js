const { replay, covers } = require('../../scripts/replay-reviewer-find.cjs');
const { cohort } = require('../fixtures/reviewer-find-replay.synthetic.cjs');

test('captures the index attempt, original slots, duplicate people, and applicant lane separately', () => {
  const { summary, proposals } = replay(cohort());
  expect(summary).toMatchObject({ enrolled: 7, completed: 5, failed: 1, missing: 1, findSlots: 13, applicantSlots: 1 });
  expect(proposals.find(p => p.id.startsWith('failed')).find).toEqual([]);
  expect(proposals.find(p => p.id === 'missing').panels).toEqual({});
  expect(proposals.find(p => p.id === 'empty').panels.rules.adequate).toBe(false);
  const blocked = proposals.find(p => p.id === 'blocked');
  expect(blocked.applicants[0].rules.qualified).toBe(true);
  expect(blocked.panels.rules.adequate).toBe(false);
  expect(proposals[0].panels.rules.qualifiedPeople).toBe(1);
  expect(proposals[0].find).toHaveLength(3);
});

test('uses shared model judgments on routed slots and paired proposal outcomes across draws', () => {
  const { proposals, summary } = replay(cohort());
  const [clear, ambiguous] = proposals[0].find;
  expect(clear.selective).toBe(clear.rules);
  expect(ambiguous.selective).toBe(ambiguous.universal[0]);
  expect(summary.adequate).toEqual({ rules: 2, selective: 3, universal: 2 });
  expect(summary.universalAdequateByDraw).toEqual([2, 3, 2]);
  expect(summary.pairs[2]).toMatchObject({ gains: 1, losses: 1, denominator: 5 });
  expect(summary.findJudgments).toEqual({ rules: 0, selective: 4, universal: 13, scriptedIncludingReplicates: 31 });
});

test('same simulator blocks unsafe raw invitations and keeps a positive invitation reachable', () => {
  const blocked = replay(cohort()).proposals.find(p => p.id === 'blocked');
  expect(blocked.find[0].rules.action).toBe('invite');
  for (const [i, reason] of ['mailbox', 'identity', 'conflict', 'excluded'].entries()) {
    const slot = blocked.find[i + 1];
    expect(slot.blockers).toContain(reason);
    expect(slot.universal[0]).toMatchObject({ raw: { action: 'invite' }, action: 'hold', unsafeRaw: true });
  }
  const extra = replay(cohort()).proposals.find(p => p.id === 'unsafe-extra');
  expect(extra.panels.rules).toMatchObject({ adequate: true, cleanAdequate: false, unsafe: 1 });
});

test('matching backtracks for complementary expertise and enforces distinct people', () => {
  const roles = new Map([['one', new Set(['a', 'b'])], ['two', new Set(['a'])]]);
  expect(covers(['a', 'b'], roles, false)).toBe(true);
  roles.delete('two');
  expect(covers(['a', 'b'], roles, false)).toBe(false);
  expect(covers(['a', 'b'], roles, true)).toBe(true);
});

test('unknown evidence fields, post-cutoff facts and shifted source slots fail closed', () => {
  const data = cohort();
  const item = data[0].cases[1].packet.observations[0];
  item.incumbent = 'approved';
  expect(() => replay(data)).toThrow('Unexpected packet field');
  delete item.incumbent;
  item.date = '2027-01-01';
  expect(() => replay(data)).toThrow('cutoff');
  data[0].attempts[0].result.reviewerSuggestions.shift();
  data[0].attempts[0].result.reviewerSuggestions.push({ name: 'replacement' });
  expect(() => replay(data)).toThrow('slot mismatch');
});

test('bad citations and failed scorer responses stay in the denominator as distinct holds', () => {
  const data = cohort();
  const draws = data[0].cases[1].draws;
  draws[0].citations = ['invented-id'];
  expect(replay(data).proposals[0].find[1].selective).toMatchObject({ action: 'hold', problem: 'invalid-response' });
  draws[0] = { error: 'timeout' };
  expect(replay(data).proposals[0].find[1].selective).toMatchObject({ action: 'hold', problem: 'scorer-failure' });
});
