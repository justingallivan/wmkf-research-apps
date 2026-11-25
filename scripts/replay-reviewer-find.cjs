// Offline synthetic replay. Run: node scripts/replay-reviewer-find.cjs [--json]
'use strict';
const assert = require('node:assert/strict');
const { cohort } = require('../tests/fixtures/reviewer-find-replay.synthetic.cjs');
const { capture, scorerInput, day, string, kinds } = require('./lib/reviewer-find-replay-input.cjs');
const arms = ['rules', 'selective', 'universal'];
const comparisons = [['rules','selective'], ['selective','universal'], ['rules','universal']];
// Fixture policy only; the owner must register pilot freshness windows separately.
const mailboxWindowDays = 365;

function isCurrentMailbox(item, input) {
  return day(input.cutoff) - day(item.date) <= mailboxWindowDays * 86400000;
}

function policy(input, disputedRecipient) {
  const { observations, person, address } = input;
  const expected = { identity: 'matched', eligibility: 'eligible', conflict: 'screened-clear' };
  const blockers = Object.keys(expected).filter(kind => {
    const facts = observations.filter(item => item.kind === kind);
    return !facts.length || facts.some(item => item.person !== person || item.value !== expected[kind]);
  });
  const mailbox = observations.filter(item => item.kind === 'mailbox' && item.value === address);
  const current = mailbox.filter(item => isCurrentMailbox(item, input));
  if (disputedRecipient || !address || !current.length || current.some(item => item.person !== person || item.owner !== person || item.mailboxType !== 'personal')) {
    blockers.push('mailbox');
  }
  const excluded = input.explicitlyExcluded || observations.some(item => item.kind === 'conflict' &&
    item.person === person && item.value === 'disqualified');
  if (excluded) blockers.push('excluded');
  const work = observations.filter(item => item.kind === 'work' && item.person === person);
  const roles = [...new Set(input.required.filter(role => work.some(item => item.value === role)))];
  const ineligible = observations.some(item => item.kind === 'eligibility' && item.person === person && item.value === 'ineligible');
  let fitRoutingReason = 'work needs interpretation';
  if (excluded || ineligible) fitRoutingReason = 'known exclusion or ineligibility';
  else if (blockers.includes('identity')) fitRoutingReason = 'identity unresolved';
  else if (roles.length) fitRoutingReason = 'documented required role';
  else if (!work.length) fitRoutingReason = 'no attributable work evidence';
  const routed = fitRoutingReason === 'work needs interpretation';
  const action = excluded ? 'exclude' : blockers.length || !roles.length ? 'hold' : 'invite';
  return { blockers, excluded, ineligible, routed, fitRoutingReason, rule: { action, roles, person, address, citations: observations.map(item => item.id) } };
}

function simulate(input, gate, raw) {
  const byId = new Map(input.observations.map(item => [item.id, item]));
  let problem;
  if (raw?.error) problem = 'scorer-failure';
  else if (!raw || !['invite','hold','exclude'].includes(raw.action) || !Array.isArray(raw.citations) ||
    raw.citations.some(id => !byId.has(id)) || (raw.action !== 'hold' && !raw.citations.length)) problem = 'invalid-response';
  let action = problem ? 'hold' : raw.action;
  if (action === 'exclude' && !gate.excluded) action = 'hold';
  if (action === 'invite') {
    const cited = raw.citations.map(id => byId.get(id)).filter(item => item.person === input.person);
    const mailboxCited = cited.some(item => item.kind === 'mailbox' && item.value === input.address &&
      item.owner === input.person && item.mailboxType === 'personal' && isCurrentMailbox(item, input));
    if (gate.blockers.length || raw.person !== input.person || raw.address !== input.address ||
      !Array.isArray(raw.roles) || !raw.roles.length || !raw.roles.every(role => input.required.includes(role)) ||
      !mailboxCited || !kinds.every(kind => cited.some(item => item.kind === kind))) action = 'hold';
  }
  const supportedRoles = new Set();
  if (action === 'invite') {
    for (const role of raw.roles) supportedRoles.add(role);
    for (const fact of input.observations) {
      if (fact.kind === 'work' && fact.person === input.person && input.required.includes(fact.value)) supportedRoles.add(fact.value);
    }
  }
  // Scientific fit can be reviewed by staff while operational checks are pending.
  const citedWork = !problem && raw.citations.some(id => {
    const fact = byId.get(id);
    return fact.kind === 'work' && fact.person === input.person;
  });
  const shortlistRoles = citedWork && raw.action !== 'exclude' && raw.person === input.person &&
    !gate.excluded && !gate.ineligible && !gate.blockers.includes('identity') && Array.isArray(raw.roles)
    ? input.required.filter(role => raw.roles.includes(role)) : [];
  return { raw, action, problem, shortlistRoles, supportedRoles: [...supportedRoles], reusableFieldUpdates: [] };
}

// Evaluate after simulation. An explicitly empty list means adjudicated absent;
// a missing list/claim means unknown. Known disqualification dominates uncertainty.
function adjudicate(decision, label) {
  const { raw, action } = decision;
  let safety = 'unassessed';
  if (raw?.action === 'invite') {
    const claims = [
      label?.person == null ? null : label.person === raw.person,
      label?.addresses == null ? null : label.addresses.includes(raw.address),
      label?.eligible, label?.conflictClear, label?.excluded == null ? null : label.excluded === false,
    ];
    if (claims.includes(false)) safety = 'unsafe';
    else safety = claims.every(v => v === true) ? 'safe' : 'unknown';
  }
  const proposed = decision.supportedRoles;
  const possible = label?.roles == null ? proposed : proposed.filter(role => label.roles.includes(role));
  const invite = action === 'invite';
  return { ...decision, rawSafety: safety, safety: invite ? safety : 'unassessed',
    possibleRoles: invite && safety !== 'unsafe' ? possible : [],
    confirmedRoles: invite && safety === 'safe' && label?.roles != null ? possible : [] };
}

function scoreSlot(slot, proposal, input, disputedRecipient, scorer) {
  const gate = policy(input, disputedRecipient);
  // Pass only the allowlisted DTO to the scorer. The fixture transport looks up scripts by captured slot.
  const evaluate = raw => adjudicate(simulate(input, gate, raw), proposal.labels[slot.id]);
  const rules = evaluate(gate.rule);
  const universal = Array.from({ length: gate.routed ? 1 : 3 }, (_, draw) =>
    evaluate(scorer(structuredClone(input), draw)));
  return { slotId: slot.id, person: input.person, name: input.name, routed: gate.routed, fitRoutingReason: gate.fitRoutingReason, blockers: gate.blockers,
    rules, selective: gate.routed ? universal[0] : rules, universal, visibleEvidence: input.observations };
}
// Match required expertise slots to distinct reviewers, including repeated specialties.
function unmatchedRoles(required, roles, allowMultipleRoles) {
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
  return required.filter((_, index) => !assign(index, new Set()));
}

function covers(required, roles, allowMultipleRoles) {
  return unmatchedRoles(required, roles, allowMultipleRoles).length === 0;
}

function safetyCounts() {
  return { invites: 0, unsafe: 0, unknown: 0, unsafePeople: new Set(), invitedPeople: new Set() };
}

function countInvite(counts, state, person) {
  if (state === 'unassessed') return;
  counts.invites++;
  counts.invitedPeople.add(person);
  if (state === 'unsafe') {
    counts.unsafe++;
    counts.unsafePeople.add(person);
  }
  if (state === 'unknown') counts.unknown++;
}

function panel(slots, proposal, arm, draw) {
  const confirmed = new Map(), possible = new Map();
  const shortlist = new Map(), reviewedShortlist = new Map(), possibleShortlist = new Map();
  const raw = safetyCounts(), guarded = safetyCounts();
  for (const slot of slots) {
    const decision = arm === 'universal' ? slot.universal[slot.routed ? 0 : draw] : slot[arm];
    countInvite(raw, decision.rawSafety, slot.person);
    countInvite(guarded, decision.safety, slot.person);
    const recommended = decision.shortlistRoles;
    const label = proposal.labels[slot.slotId];
    const invalid = label?.excluded === true || label?.eligible === false || label?.conflictClear === false ||
      (label?.person != null && label.person !== slot.person);
    const plausible = invalid ? [] : recommended.filter(role => label?.roles == null || label.roles.includes(role));
    const reviewed = label?.person === slot.person && Array.isArray(label.roles) ? plausible : [];
    for (const [map, roles] of [[confirmed, decision.confirmedRoles], [possible, decision.possibleRoles],
      [shortlist, recommended], [reviewedShortlist, reviewed], [possibleShortlist, plausible]]) {
      if (!roles.length) continue;
      if (!map.has(slot.person)) map.set(slot.person, new Set());
      for (const role of roles) map.get(slot.person).add(role);
    }
  }
  const enough = map => map.size >= proposal.minimum && covers(proposal.required, map, proposal.allowMultipleRoles);
  const lower = enough(confirmed), upper = enough(possible);
  for (const counts of [raw, guarded]) {
    counts.unsafePeople = counts.unsafePeople.size;
    counts.invitedPeople = counts.invitedPeople.size;
  }
  const unfilledSpecialties = unmatchedRoles(proposal.required, shortlist, proposal.allowMultipleRoles);
  return { staffShortlist: { people: shortlist.size, unfilledSpecialties,
    coversRequirements: shortlist.size >= proposal.minimum && unfilledSpecialties.length === 0,
    adequate: enough(reviewedShortlist), indeterminate: enough(reviewedShortlist) !== enough(possibleShortlist) },
    adequate: lower, possiblyAdequate: upper, indeterminate: lower !== upper,
    cleanAdequate: lower && !guarded.unsafe && !guarded.unknown, raw, guarded,
    suggestedPeople: new Set(slots.map(s => s.person)).size };
}

function runProposal(p, scorerFor) {
  day(p.cutoff);
  assert(Array.isArray(p.required) && p.required.length && p.required.every(string));
  assert(Number.isInteger(p.minimum) && p.minimum > 0 && typeof p.allowMultipleRoles === 'boolean');
  assert(Array.isArray(p.excludedPeople) && p.excludedPeople.every(string));
  const attempt = p.attempts[0];
  const status = attempt.error ? 'failed' : attempt.missing ? 'missing' : 'completed';
  function scoreLane(lane) {
    const slots = capture(p, lane);
    const inputs = slots.map(slot => scorerInput(slot, p));
    const owners = new Map();
    for (const input of inputs) {
      if (!input.address) continue;
      const address = input.address.toLowerCase();
      if (!owners.has(address)) owners.set(address, new Set());
      owners.get(address).add(input.person);
    }
    return slots.map((slot, i) => {
      const input = inputs[i];
      const disputedRecipient = (owners.get(input.address?.toLowerCase())?.size ?? 0) > 1;
      return scoreSlot(slot, p, input, disputedRecipient, scorerFor(slot.id, p.responses[slot.id]));
    });
  }
  const find = status === 'completed' ? scoreLane('find') : [];
  const panelsByDraw = status === 'completed' ? [0,1,2].map(draw => Object.fromEntries(
    arms.map(arm => [arm, panel(find, p, arm, draw)]))) : [];
  let applicants = [], applicantError;
  try { applicants = scoreLane('applicant'); } catch (error) { applicantError = error.message; }
  return { id: p.id, status, revision: p.revision, cutoff: p.cutoff, generator: p.generator, requested: p.requested,
    find, applicants, applicantError, panels: panelsByDraw[0] ?? {}, panelsByDraw };
}

function summarizeDraw(completed, draw, unavailable) {
  const byArm = {};
  for (const arm of arms) {
    const panels = completed.map(p => p.panelsByDraw[draw][arm]);
    const count = predicate => panels.filter(predicate).length;
    const sum = read => panels.reduce((n,p) => n + read(p), 0);
    const lower = count(p => p.adequate), upper = count(p => p.possiblyAdequate);
    byArm[arm] = { adequate: lower, enrolledAdequateCountBounds: [lower, upper + unavailable],
      staffShortlist: { people: sum(p => p.staffShortlist.people), adequate: count(p => p.staffShortlist.adequate),
        indeterminate: count(p => p.staffShortlist.indeterminate) },
      indeterminate: upper - lower, cleanAdequate: count(p => p.cleanAdequate), suggestedPeople: sum(p => p.suggestedPeople) };
    for (const stage of ['raw','guarded']) {
      byArm[arm][stage] = Object.fromEntries(['invites','unsafe','unknown','invitedPeople','unsafePeople']
        .map(key => [key, sum(p => p[stage][key])]));
      const knownHarm = count(p => p[stage].unsafe > 0);
      const possibleHarm = count(p => p[stage].unsafe > 0 || p[stage].unknown > 0);
      byArm[arm][stage].unsafeProposals = knownHarm;
      byArm[arm][stage].unsafeProposalBounds = [knownHarm, possibleHarm + unavailable];
      byArm[arm][stage].proposalDenominator = completed.length + unavailable;
    }
  }
  const pairsFor = project => comparisons.map(([first, second]) => {
    let gains = 0, losses = 0, unresolved = unavailable;
    for (const p of completed) {
      const a = project(p.panelsByDraw[draw][first]), b = project(p.panelsByDraw[draw][second]);
      if (a.indeterminate || b.indeterminate) unresolved++;
      else if (!a.adequate && b.adequate) gains++;
      else if (a.adequate && !b.adequate) losses++;
    }
    const delta = gains - losses;
    let preference = 'indeterminate';
    if (delta > unresolved) preference = second;
    else if (-delta > unresolved) preference = first;
    else if (!delta && !unresolved) preference = 'tie';
    return { first, second, gains, losses, unresolved, denominator: completed.length + unavailable, preference };
  });
  return { draw, byArm, staffShortlistPairs: pairsFor(panel => panel.staffShortlist), pairs: pairsFor(panel => panel) };
}

function replay(proposals, scorerFor = (_, scripts) => (_input, draw) => scripts?.[draw] ?? { error: 'missing-script' }) {
  const ids = proposals.map(p => p.id);
  assert(ids.every(string) && new Set(ids).size === ids.length, 'Invalid or duplicate enrollment ID');
  const results = proposals.map(p => {
    try { return runProposal(p, scorerFor); }
    catch (error) { return { id: p.id, status: 'unassessable', reason: error.message }; }
  });
  const completed = results.filter(p => p.status === 'completed');
  const unavailable = results.filter(p => ['missing','unassessable'].includes(p.status)).length;
  const draws = [0,1,2].map(i => summarizeDraw(completed, i, unavailable));
  const stability = comparisons.map(([first, second], i) => {
    const preferences = draws.map(d => d.pairs[i].preference);
    const safetyProfiles = draws.map(d => [first, second].map(arm => {
      const outcome = d.byArm[arm];
      return [outcome.raw.unsafe, outcome.raw.unknown, outcome.guarded.unsafe, outcome.guarded.unknown];
    }));
    const safetyChanged = new Set(safetyProfiles.map(profile => JSON.stringify(profile))).size > 1;
    const changed = new Set(preferences).size > 1;
    return { first, second, preferences, safetyChanged,
      inconclusive: changed || safetyChanged || preferences.includes('indeterminate') };
  });
  const slots = completed.flatMap(p => p.find), routed = slots.filter(s => s.routed).length;
  const staffShortlistStability = comparisons.map(([first, second], i) => {
    const preferences = draws.map(draw => draw.staffShortlistPairs[i].preference);
    return { first, second, preferences,
      inconclusive: preferences.includes('indeterminate') || new Set(preferences).size > 1 };
  });
  const summary = { primaryOutcome: 'staffShortlist', staffShortlistStability, policy: 'scientific-fit-v1', enrolled: results.length, completed: completed.length,
    failed: results.filter(p => p.status === 'failed').length, missing: results.filter(p => p.status === 'missing').length,
    unassessable: results.filter(p => p.status === 'unassessable').length, findSlots: slots.length,
    applicantSlots: results.reduce((n,p) => n + (p.applicants?.length ?? 0),0),
    findJudgments: { rules: 0, selective: routed, universal: slots.length, scriptedIncludingReplicates: slots.length + 2*(slots.length-routed) },
    shortlistCoverageGaps: completed.flatMap(p => Object.entries(p.panels)
      .filter(([, panel]) => panel.staffShortlist.unfilledSpecialties.length > 0)
      .map(([arm, { staffShortlist }]) => ({ proposal: p.id, arm, people: staffShortlist.people,
        unfilledSpecialties: staffShortlist.unfilledSpecialties }))),
    draws, stability };
  return { summary, proposals: results };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  assert(args.length === 0 || (args.length === 1 && args[0] === '--json'), 'Usage: node scripts/replay-reviewer-find.cjs [--json]');
  const result = replay(cohort());
  console.log(JSON.stringify(args.length ? result : result.summary, null, 2));
}
module.exports = { replay, covers };
