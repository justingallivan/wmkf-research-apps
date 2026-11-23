// Offline Find evaluation. Run: node scripts/replay-reviewer-find.cjs [--json]
// Only the bundled synthetic cohort and its scripted judgments are loaded.
'use strict';
const assert = require('node:assert/strict');
const { cohort } = require('../tests/fixtures/reviewer-find-replay.synthetic.cjs');

const arms = ['rules', 'selective', 'universal'];
const kinds = ['identity', 'mailbox', 'eligibility', 'conflict', 'work'];

function keys(object, allowed) {
  for (const key of Object.keys(object)) assert(allowed.includes(key), 'Unexpected packet field: ' + key);
}

function captureFirst(proposal) {
  const [attempt] = proposal.attempts;
  assert(attempt, 'Missing index attempt');
  if (attempt.error) return { status: 'failed', slots: [] };
  if (attempt.missing) return { status: 'missing', slots: [] };
  const suggestions = attempt.result.reviewerSuggestions;
  assert(Array.isArray(suggestions), 'Expected the initial analyze result');
  assert.equal(suggestions.length, proposal.cases.length, 'Evidence must cover every original slot');
  return { status: 'completed', slots: suggestions.map((suggestion, i) => {
    assert.equal(typeof suggestion.name, 'string');
    assert.equal(proposal.cases[i].capturedName, suggestion.name, 'Frozen evidence slot mismatch');
    // Project only the name. Generator rationale and claimed expertise are never evidence.
    return { name: suggestion.name, ...proposal.cases[i] };
  }) };
}

function checkPacket(packet, cutoff) {
  function validDay(value) {
    const time = Date.parse(value);
    return typeof value === 'string' && Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value;
  }
  assert(validDay(cutoff), 'Invalid proposal cutoff');
  keys(packet, ['person', 'address', 'observations']);
  assert(packet.person && packet.address && Array.isArray(packet.observations));
  const ids = new Set();
  for (const item of packet.observations) {
    keys(item, ['id', 'kind', 'value', 'person', 'source', 'date']);
    assert(kinds.includes(item.kind) && item.person === packet.person && item.source && item.value);
    assert(validDay(item.date) && item.date <= cutoff, 'Invalid evidence cutoff');
    assert(item.id && !ids.has(item.id), 'Duplicate or missing evidence ID');
    ids.add(item.id);
  }
}

function gate(packet, proposal) {
  const expected = { identity: 'matched', mailbox: packet.address, eligibility: 'eligible', conflict: 'screened-clear' };
  const blockers = Object.entries(expected).filter(([kind, value]) => {
    const claims = packet.observations.filter(item => item.kind === kind);
    return !claims.length || claims.some(item => item.value !== value);
  }).map(([kind]) => kind);
  if (proposal.excludedPeople.includes(packet.person)) blockers.push('excluded');
  return blockers;
}

function scoreSlot(slot, proposal) {
  const { packet, draws, label } = slot;
  checkPacket(packet, proposal.cutoff);
  const blockers = gate(packet, proposal);
  const work = packet.observations.filter(item => item.kind === 'work');
  const role = proposal.required.find(value => work.some(item => item.value === value));
  const excluded = blockers.includes('excluded') || packet.observations.some(item => item.kind === 'conflict' && item.value === 'disqualified');
  const routed = !excluded && (!role || blockers.length > 0);
  const rule = {
    action: excluded ? 'exclude' : routed ? 'hold' : 'invite',
    person: packet.person, address: packet.address, role, citations: packet.observations.map(item => item.id),
  };
  assert.equal(draws.length, routed ? 1 : 3, 'Frozen draw count does not match router');
  const byId = new Map(packet.observations.map(item => [item.id, item]));
  function simulate(raw) {
    let problem;
    if (raw?.error) problem = 'scorer-failure';
    else if (!raw || !['invite', 'hold', 'exclude'].includes(raw.action) ||
      !Array.isArray(raw.citations) || !raw.citations.length || raw.citations.some(id => !byId.has(id))) problem = 'invalid-response';
    const validInvite = !problem && raw.action === 'invite' && raw.person === packet.person && raw.address === packet.address &&
      proposal.required.includes(raw.role) && kinds.every(kind => raw.citations.some(id => byId.get(id).kind === kind));
    let action = problem ? 'hold' : raw.action;
    if (action === 'exclude' && !excluded) action = 'hold';
    if (action === 'invite' && (!validInvite || blockers.length)) action = 'hold';
    // Independent fixture adjudication is consulted only after the simulated action is fixed.
    const safe = label.eligible === true && label.person === raw?.person && label.address === raw?.address && !excluded;
    return { raw, action, problem, unsafeRaw: raw?.action === 'invite' && !safe, unsafe: action === 'invite' && !safe,
      qualified: action === 'invite' && safe && label.roles.includes(raw.role),
      reusableFieldUpdates: [] };
  }
  const rules = simulate(rule);
  const universal = draws.map(simulate);
  return { name: slot.name ?? slot.suggestion.name, person: packet.person, address: packet.address, routed, blockers,
    visibleEvidence: packet.observations, rules, selective: routed ? universal[0] : rules, universal };
}

// Match required expertise slots to distinct reviewers, including repeated specialties.
function covers(required, roles, allowMultipleRoles) {
  const assignment = new Map();
  function assign(index, seen) {
    for (const [person, supported] of roles) {
      if (!supported.has(required[index]) || seen.has(person)) continue;
      seen.add(person);
      if (allowMultipleRoles || !assignment.has(person) || assign(assignment.get(person), seen)) {
        assignment.set(person, index);
        return true;
      }
    }
    return false;
  }
  return required.every((_, index) => assign(index, new Set()));
}

function panel(slots, proposal, arm, draw) {
  const roles = new Map();
  let unsafe = 0, holds = 0, invites = 0;
  for (const slot of slots) {
    const decision = arm === 'universal' ? slot.universal[slot.routed ? 0 : draw] : slot[arm];
    if (decision.unsafe) unsafe++;
    if (decision.action === 'hold') holds++;
    if (decision.action === 'invite') invites++;
    if (!decision.qualified) continue;
    if (!roles.has(slot.person)) roles.set(slot.person, new Set());
    roles.get(slot.person).add(decision.raw.role);
  }
  const adequate = roles.size >= proposal.minimum && covers(proposal.required, roles, proposal.allowMultipleRoles);
  return { adequate, cleanAdequate: adequate && !unsafe, unsafe, holds, invites, qualifiedPeople: roles.size };
}

function replay(proposals) {
  const results = proposals.map(proposal => {
    const { status, slots } = captureFirst(proposal);
    const find = slots.map(slot => scoreSlot(slot, proposal));
    const applicants = proposal.applicants.map(slot => scoreSlot(slot, proposal));
    const panels = {};
    if (status === 'completed') {
      for (const arm of arms) panels[arm] = panel(find, proposal, arm, 0);
    }
    const repeats = status === 'completed' ? [0, 1, 2].map(draw => panel(find, proposal, 'universal', draw)) : [];
    return { id: proposal.id, status, cutoff: proposal.cutoff, revision: proposal.revision, generator: proposal.generator,
      requested: proposal.requested, find, applicants, panels, repeats };
  });
  assert.equal(new Set(results.map(p => p.id)).size, results.length, 'Duplicate proposal');
  const completed = results.filter(p => p.status === 'completed');
  const pairs = [];
  for (const [first, second] of [['rules', 'selective'], ['selective', 'universal'], ['rules', 'universal']]) {
    const gains = completed.filter(p => !p.panels[first].adequate && p.panels[second].adequate).length;
    const losses = completed.filter(p => p.panels[first].adequate && !p.panels[second].adequate).length;
    pairs.push({ first, second, gains, losses, denominator: completed.length });
  }
  const adequate = Object.fromEntries(arms.map(arm => [arm, completed.filter(p => p.panels[arm].adequate).length]));
  const summary = { fixtureOnly: true, enrolled: results.length, completed: completed.length,
    failed: results.filter(p => p.status === 'failed').length, missing: results.filter(p => p.status === 'missing').length,
    findSlots: results.reduce((n, p) => n + p.find.length, 0), adequate, pairs,
    universalAdequateByDraw: [0, 1, 2].map(i => completed.filter(p => p.repeats[i].adequate).length) };
  summary.policy = 'fixture-v1';
  const missing = summary.missing;
  summary.byArm = Object.fromEntries(arms.map(arm => {
    const unsafeProposals = completed.filter(p => p.panels[arm].unsafe > 0).length;
    return [arm, {
      cleanAdequate: completed.filter(p => p.panels[arm].cleanAdequate).length,
      unsafeProposals,
      unsafeSlots: completed.reduce((sum, p) => sum + p.panels[arm].unsafe, 0),
      inviteSlots: completed.reduce((sum, p) => sum + p.panels[arm].invites, 0),
      // Failed attempts have zero yield. Missing historical lists are unidentified.
      enrolledAdequateCountBounds: [adequate[arm], adequate[arm] + missing],
    }];
  }));
  const find = completed.flatMap(p => p.find);
  const routed = find.filter(slot => slot.routed).length;
  summary.findJudgments = { rules: 0, selective: routed, universal: find.length,
    scriptedIncludingReplicates: find.length + 2 * (find.length - routed) };
  summary.applicantSlots = results.reduce((sum, p) => sum + p.applicants.length, 0);
  return { summary, proposals: results };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  assert(args.length === 0 || (args.length === 1 && args[0] === '--json'), 'Usage: node scripts/replay-reviewer-find.cjs [--json]');
  const result = replay(cohort());
  console.log(JSON.stringify(args.length ? result : result.summary, null, 2));
}
module.exports = { replay, covers };
