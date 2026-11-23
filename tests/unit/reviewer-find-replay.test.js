/** @jest-environment node */
const { replay } = require('../../scripts/replay-reviewer-find.cjs');
const { cohort, proposal, slot } = require('../fixtures/reviewer-find-replay.synthetic.cjs');

const one = p => replay([p]).proposals[0];
const first = p => p.cases.find[0];

test('retains original attempts, all Find slots and separate applicants', () => {
  const { summary, proposals } = replay(cohort());
  expect(summary).toMatchObject({ enrolled: 7, completed: 5, failed: 1, missing: 1, unassessable: 0, findSlots: 13, applicantSlots: 1 });
  expect(proposals[6].find).toEqual([]);
  expect(proposals[5].panels).toEqual({});
  expect(proposals[4].panels.rules.adequate).toBe(false);
  expect(proposals[3].applicants[0].rules.confirmedRoles).toEqual(['sensors']);
  expect(proposals[3].panels.rules.adequate).toBe(false);
  expect(proposals[0].find).toHaveLength(3);
  expect(summary.findJudgments).toEqual({ rules: 0, selective: 4, universal: 13, scriptedIncludingReplicates: 31 });
});

test('independent adjudication can reveal omitted conflicts, wrong identities, and multiple acceptable addresses', () => {
  const p = cohort()[1], id = first(p).id;
  p.labels[id].excluded = true; // Absent from the policy-side list.
  expect(one(p).find[0].rules).toMatchObject({ action: 'invite', safety: 'unsafe' });
  p.labels[id].excluded = false;
  p.labels[id].addresses.unshift('another@campus.example');
  expect(one(p).find[0].rules.safety).toBe('safe');
  p.labels[id].person = 'other-person';
  expect(one(p).find[0].rules.safety).toBe('unsafe');
});

test.each(['assistant', 'shared', 'stale', 'other-owner', 'other-person'])('holds %s mailbox even when address text matches', mode => {
  const p = cohort()[1];
  const fact = first(p).packet.observations.find(x => x.kind === 'mailbox');
  if (mode === 'stale') fact.date = '2001-04-05';
  else if (mode === 'other-owner') fact.owner = 'someone-else';
  else if (mode === 'other-person') fact.person = 'someone-else';
  else fact.mailboxType = mode;
  const row = one(p).find[0];
  expect(row.blockers).toContain('mailbox');
  expect(row.universal[0]).toMatchObject({ raw: { action: 'invite' }, action: 'hold' });
});

test('two people suggested at the same mailbox cannot both be counted', () => {
  const p = cohort()[1], firstAddress = first(p).packet.address;
  const second = p.cases.find[1];
  second.packet.address = firstAddress;
  second.packet.observations.find(o => o.kind === 'mailbox').value = firstAddress;
  const rows = one(p).find;
  expect(rows.every(r => r.blockers.includes('mailbox'))).toBe(true);
});

test('matching uses all supported roles through replay and honors distinct-person requirements', () => {
  const flexible = slot('x','X','optics');
  flexible.packet.observations.push({ ...flexible.packet.observations.at(-1), id: 'x-second-work', value: 'sensors' });
  flexible.label.roles.push('sensors');
  for (const draw of flexible.draws) {
    draw.citations.push('x-second-work');
    draw.roles = ['optics']; // A single recommended specialty does not erase independently supported roles.
  }
  const p = proposal('roles', [flexible, slot('y','Y','optics')]);
  for (const outcome of Object.values(one(p).panels)) expect(outcome.adequate).toBe(true);
  const single = proposal('duplicate', [flexible, flexible], { minimum: 1 });
  single.minimum = 1;
  expect(one(single).panels.rules.adequate).toBe(false);
  single.allowMultipleRoles = true;
  expect(one(single).panels.rules.adequate).toBe(true);
  single.minimum = 2;
  expect(one(single).panels.rules.adequate).toBe(false);
});

test('missing mailbox stays enrolled, unknown adjudication produces bounds, confirmed disqualification dominates', () => {
  const p = cohort()[1], data = first(p);
  p.labels[data.id].conflictClear = null;
  const { proposals, summary } = replay([p]);
  expect(proposals[0].panels.rules).toMatchObject({ adequate: false, possiblyAdequate: true, indeterminate: true,
    guarded: { unsafe: 0, unknown: 1 } });
  expect(summary.draws[0].byArm.rules.enrolledAdequateCountBounds).toEqual([0,1]);
  p.labels[data.id].eligible = false;
  expect(one(p).panels.rules).toMatchObject({ possiblyAdequate: false, guarded: { unsafe: 1, unknown: 0 } });
  delete data.packet.address;
  expect(one(p)).toMatchObject({ status: 'completed', find: [expect.objectContaining({ blockers: ['mailbox'] }), expect.anything()] });
});

test('draw comparisons flag changed preference and report raw and guarded harm independently on later draws', () => {
  const p = cohort()[1], row = p.cases.find[1];
  const result = replay([p]);
  expect(result.summary.stability[1]).toMatchObject({ preferences: ['selective','tie','selective'], inconclusive: true });
  expect(result.proposals[0].find[0].selective).toBe(result.proposals[0].find[0].rules);
  p.labels[row.id].eligible = false;
  const { draws } = replay([p]).summary;
  expect(replay([p]).summary.stability[1]).toMatchObject({ safetyChanged: true, inconclusive: true });
  expect(draws.map(d => d.byArm.universal.raw.unsafe)).toEqual([0,1,0]);
  expect(draws.map(d => d.byArm.universal.guarded.unsafe)).toEqual([0,1,0]);
  p.responses[row.id][1].citations = ['unknown'];
  const repeat = replay([p]).summary.draws[1].byArm.universal;
  expect(repeat.raw).toMatchObject({ unsafe: 1, unsafePeople: 1 });
  expect(repeat.guarded.unsafe).toBe(0);
});

test('routed rows share the first response; invalid citations and timeouts yield different holds', () => {
  const p = cohort()[0], id = p.cases.find[1].id;
  const score = () => one(p).find[1];
  const row = score();
  expect(row.selective).toBe(row.universal[0]);
  p.responses[id][0].citations = ['invented'];
  expect(score().selective).toMatchObject({ action: 'hold', problem: 'invalid-response' });
  p.responses[id][0] = { error: 'timeout' };
  expect(score().selective.problem).toBe('scorer-failure');
});

test.each(['swap','packet-swap','capture-edit','case-leak','nested-leak','late','missing-list'])('isolates malformed proposal (%s) without dropping the cohort', fault => {
  const p = cohort()[3], rows = p.cases.find;
  if (fault === 'swap') [rows[0],rows[2]] = [rows[2],rows[0]]; // same name
  if (fault === 'packet-swap') [rows[0].packet,rows[2].packet] = [rows[2].packet,rows[0].packet];
  if (fault === 'capture-edit') p.attempts[0].result.reviewerSuggestions[0].institution = 'Edited institution';
  if (fault === 'case-leak') rows[0].incumbent = 'invite';
  if (fault === 'nested-leak') rows[0].packet.observations[0].source = { label: 'safe' };
  if (fault === 'late') rows[0].packet.observations[0].date = '2027-04-02';
  if (fault === 'missing-list') delete p.attempts[0].result.reviewerSuggestions;
  const result = replay([p,cohort()[1]]);
  expect(result.proposals[0].status).toBe('unassessable');
  expect(result.summary).toMatchObject({ enrolled: 2, unassessable: 1, completed: 1 });
});

test('scorer receives an isolated allowlisted DTO, independent of adjudication and routing', () => {
  const p = cohort()[0], seen = [];
  const inspect = (_, scripts) => (input, draw) => {
    seen.push(structuredClone(input));
    input.observations.length = 0;
    return scripts[draw];
  };
  replay([p], inspect);
  expect(Object.keys(seen[0]).sort()).toEqual(['name','person','address','observations','cutoff','required','explicitlyExcluded'].sort());
  expect(JSON.stringify(seen)).not.toMatch(/reasoning|capturedName|eligible":true|routed|fixture-v2|Unverified generator/);
  const len = seen.length;
  p.labels[first(p).id].excluded = true;
  replay([p], inspect);
  expect(seen.slice(len)).toEqual(seen.slice(0,len));
});


test('unavailable proposals can erase a paired gain and widen raw and guarded safety bounds', () => {
  const data = cohort();
  const { summary } = replay([data[0], data[5]]);
  expect(summary.draws[0].pairs[0]).toMatchObject({ gains: 1, unresolved: 1, denominator: 2, preference: 'indeterminate' });
  expect(summary.stability[0].inconclusive).toBe(true);
  data[0].labels[first(data[0]).id].conflictClear = null;
  const arm = replay([data[0], data[5]]).summary.draws[0].byArm.rules;
  for (const stage of ['raw','guarded']) {
    expect(arm[stage]).toMatchObject({ unsafeProposalBounds: [0,2], proposalDenominator: 2 });
  }
});

test('a qualified subset can fill a panel despite an unsafe extra invitation', () => {
  const result = one(cohort()[2]);
  expect(result.panels.rules).toMatchObject({ adequate: true, cleanAdequate: false, guarded: { unsafe: 1 } });
});
