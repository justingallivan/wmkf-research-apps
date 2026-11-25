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
  expect(summary.findJudgments).toEqual({ rules: 0, selective: 1, universal: 13, scriptedIncludingReplicates: 37 });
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
  const candidate = slot('r1', 'A. Example', 'optics');
  const fact = candidate.packet.observations.find(x => x.kind === 'mailbox');
  if (mode === 'stale') fact.date = '2001-04-05';
  else if (mode === 'other-owner') fact.owner = 'someone-else';
  else if (mode === 'other-person') fact.person = 'someone-else';
  else fact.mailboxType = mode;
  const row = one(proposal('mailbox', [candidate])).find[0];
  expect(row.blockers).toContain('mailbox');
  expect(row.universal[0]).toMatchObject({ raw: { action: 'invite' }, action: 'hold' });
});

test('two people suggested at the same mailbox cannot both be counted', () => {
  const left = slot('a', 'A', 'optics'), right = slot('b', 'B', 'sensors');
  const initial = proposal('mail', [left, right]);
  const observed = (p) => {
    const inputs = [];
    const result = replay([p], (_, draws) => (input, draw) => {
      if (input.person === 'a' && draw === 0) inputs.push(input);
      return draws[draw];
    });
    expect(inputs).toHaveLength(1);
    return { rows: result.proposals[0].find, input: inputs[0] };
  };
  const control = observed(initial);
  expect(control.rows[0].rules.action).toBe('invite');
  right.packet.address = left.packet.address;
  right.packet.observations.find(o => o.kind === 'mailbox').value = left.packet.address;
  const disputed = observed(proposal('mail', [left, right]));
  expect(disputed.rows.every(r => r.blockers.includes('mailbox') && r.rules.action === 'hold')).toBe(true);
  expect(disputed.input).toEqual(control.input);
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
  const missing = slot('x','X','optics');
  delete missing.packet.address;
  expect(one(proposal('no-mail', [missing, slot('y','Y','sensors')]))).toMatchObject({ status: 'completed', find: [expect.objectContaining({ blockers: ['mailbox'] }), expect.anything()] });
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
  if (fault === 'nested-leak' || fault === 'late') {
    const invalid = slot('invalid','Invalid','optics');
    if (fault === 'nested-leak') invalid.packet.observations[0].source = { label: 'safe' };
    else invalid.packet.observations[0].date = '2027-04-02';
    Object.assign(p, proposal(p.id, [invalid]));
  }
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


test('post-capture edits retaining original slot IDs are rejected before any Find scoring', () => {
  const p = cohort()[3];
  const [target, , namesake] = p.cases.find;
  Object.assign(target.packet, { ...namesake.packet, captureId: target.id });
  const scorer = jest.fn();
  const result = replay([p], scorer);
  expect(result.proposals[0]).toMatchObject({ status: 'unassessable', reason: 'Frozen evidence digest mismatch' });
  expect(scorer).not.toHaveBeenCalled();
});

test('a failed index attempt stays enrolled with zero yield and contributes no scoring or safety denominator', () => {
  const [yes, , , , empty, missing, failed] = cohort();
  const baseline = replay([yes, empty, missing]).summary;
  const withFailure = replay([yes, empty, missing, failed]).summary;
  expect(withFailure).toMatchObject({ enrolled: 4, completed: 2, failed: 1, missing: 1 });
  expect(withFailure.findJudgments).toEqual(baseline.findJudgments);
  expect(withFailure.draws).toEqual(baseline.draws);
  for (const draw of withFailure.draws) {
    expect(draw.pairs.every(pair => pair.denominator === 3)).toBe(true);
    for (const arm of Object.values(draw.byArm)) {
      expect(arm.raw.proposalDenominator).toBe(3);
      expect(arm.guarded.proposalDenominator).toBe(3);
    }
    expect(draw.byArm.selective.enrolledAdequateCountBounds).toEqual([1, 2]);
  }
});

test('qualified staff shortlist can cover the proposal while invitations remain blocked', () => {
  const candidates = [slot('a','A','optics'), slot('b','B','sensors')];
  for (const candidate of candidates) candidate.packet.observations.find(f => f.kind === 'conflict').value = 'pending';
  const result = one(proposal('staff', candidates));
  expect(result.panels.rules.staffShortlist).toMatchObject({ people: 2, coversRequirements: true, adequate: true });
  expect(result.panels.rules.adequate).toBe(false);
  expect(result.find.every(s => s.rules.action === 'hold')).toBe(true);
  candidates[0].packet.observations.find(f => f.kind === 'identity').value = 'ambiguous';
  expect(one(proposal('staff', candidates)).panels.rules.staffShortlist.people).toBe(1);
  expect(one(proposal('staff', candidates, { excludedPeople: ['b'] })).panels.rules.staffShortlist.people).toBe(0);
});

test('reviewed proposal passages block clearance before scoring while ordinary references do not', () => {
  const { prepareRelationships } = require('../../scripts/prepare-reviewer-find-relationships.cjs');
  const { digest } = require('../../scripts/lib/reviewer-find-replay-input.cjs');
  const p = proposal('relationships', [slot('a', 'A', 'optics'), slot('b', 'B', 'sensors')]);
  const pages = 'A provided the cells.\fReferences: B (2020).';
  const ids = p.cases.find.map(s => s.id);
  const flag = { slotId: ids[0], person: 'A', relationship: 'material supplier', page: 1, quote: 'A provided the cells.' };
  const review = { proposal: p.id, pagesDigest: digest(pages), reviewedSlots: ids, flags: [flag] };
  const prepared = prepareRelationships(p, pages, review);
  expect(prepared.responses).toEqual({});
  prepared.responses = p.responses; // Replay a previously affirmative fixture response against the new gate.
  const [a,b] = one(prepared).find;
  expect(a.visibleEvidence.at(-1)).toMatchObject({kind:'conflict', source:'Proposal relationships, PDF page 1'});
  expect(a.routed).toBe(false);
  for (const result of [a.rules, a.selective, a.universal[0]]) expect(result.action).toBe('hold');
  expect(b.blockers).not.toContain('conflict');
  expect(() => prepareRelationships(p, pages, {...review, flags:[{...flag,page:2}]})).toThrow('Passage');
  expect(() => prepareRelationships(p, pages, {...review, reviewedSlots:[]})).toThrow('Incomplete');
});

test('selective routes interpretable work only when rules cannot establish fit', () => {
  const uncertain = slot('a','A','optics',{work:'instrument calibration', conflict:'pending'});
  const noWork = slot('b','B','sensors');
  noWork.packet.observations = noWork.packet.observations.filter(f => f.kind !== 'work');
  const ambiguous = slot('c','C','sensors',{identity:'namesake'});
  const ineligible = slot('d','D','sensors');
  ineligible.packet.observations.find(f => f.kind === 'eligibility').value = 'ineligible';
  const rows = one(proposal('fit-routing', [uncertain,noWork,ambiguous,ineligible])).find;
  expect(rows.map(row => row.routed)).toEqual([true,false,false,false]);
  expect(rows[0].selective).toMatchObject({action:'hold',shortlistRoles:['optics']});
  for (const row of rows.slice(1)) expect(row.selective).toMatchObject({action:'hold',shortlistRoles:[]});
});

test('publication attribution distinguishes namesakes and resolves a coauthor beyond abbreviated citations', () => {
  const {preparePublications,authorMatches} = require('../../scripts/prepare-reviewer-find-publications.cjs');
  expect(authorMatches('Dr. Christopher Walsh','Walsh, E N')).toBe(false);
  expect(authorMatches('Dr. Carla J. Shatz','Shatz, Carla K')).toBe(false);
  const p=proposal('papers',[slot('reviewer','Dr. Hisashi Arase','optics')]);
  const paper={authors:['Arase, Hisashi','Jiang, Lu-Lin','Zhang, Cheng Cheng'],work:'Receptor optics',title:'Receptor optics',url:'https://example.org/article'};
  const literature={proposal:p.id,roles:p.required.map(role=>({role,terms:[role]})),
    investigators:[{name:'Alec Zhang',aliases:['Cheng Cheng Zhang']},{name:'Youxing Jiang',aliases:['Youxing Jiang']}],
    slots:[{id:p.cases.find[0].id,papers:[paper,paper]}]};
  const updated=preparePublications(p,literature);
  const added=updated.cases.find[0].packet.observations.filter(f=>f.id.startsWith('publication-'));
  expect(added.filter(f=>f.kind==='conflict')).toHaveLength(1);
  expect(added.find(f=>f.kind==='conflict').value).toContain('Alec Zhang');
  expect(updated.responses).toEqual({});
  expect(one(updated).find[0].rules.action).toBe('hold');
});

test('reports the unfilled specialty even when the shortlist meets the headcount minimum', () => {
  const p = proposal('partial-coverage', [slot('a', 'A', 'optics'), slot('b', 'B', 'optics')]);
  const result = replay([p]);
  expect(result.proposals[0].panels.selective.staffShortlist).toMatchObject({
    people: 2, coversRequirements: false, unfilledSpecialties: ['sensors'],
  });
  expect(result.summary.shortlistCoverageGaps).toContainEqual({
    proposal: p.id, arm: 'selective', people: 2, unfilledSpecialties: ['sensors'],
  });
  p.required = ['optics', 'optics'];
  expect(replay([p]).summary.shortlistCoverageGaps).toEqual([]);
});
