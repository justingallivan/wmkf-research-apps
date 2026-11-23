// Invented suggestions, source observations, adjudications and scorer responses.
// Slot order is the capture order. A duplicate or an unverified suggestion is still a slot.
const cutoff = '2026-10-15';
const methods = ['optics', 'sensors'];

function slot(person, name, role, options = {}) {
  const address = person + '@campus.example';
  const observations = [
    ['identity', options.identity ?? 'matched'],
    ['mailbox', options.mailbox ?? address],
    ['eligibility', 'eligible'],
    ['conflict', options.conflict ?? 'screened-clear'],
    ['work', options.work ?? role],
  ].map(([kind, value]) => ({
    id: person + '-' + kind, kind, value, person, source: 'fixture-' + kind, date: '2026-09-01',
  }));
  const citations = observations.map(item => item.id);
  const draws = (options.draws ?? ['invite', 'invite', 'invite']).map(action => ({
    action, person, address, role, citations,
  }));
  return {
    suggestion: { name, institution: 'Synthetic Institute', expertiseAreas: [role], reasoning: 'Unverified generator rationale' },
    packet: { person, address, observations }, draws,
    label: { person, address: options.trueAddress ?? address, roles: [role], eligible: Object.hasOwn(options, 'safe') ? options.safe : true },
  };
}

function proposal(id, slots, extra = {}) {
  return {
    id, revision: 1, cutoff, generator: 'synthetic-find', requested: 3,
    minimum: 2, required: methods, allowMultipleRoles: false,
    attempts: [{ result: { proposalInfo: {}, reviewerSuggestions: slots.map(s => s.suggestion) } }],
    cases: slots.map(({ suggestion, ...data }) => ({ capturedName: suggestion.name, ...data })), applicants: [], excludedPeople: [],
    ...extra,
  };
}

function cohort() {
  const optics = slot('r1', 'A. Example', 'optics');
  const sensors = slot('r2', 'B. Example', 'sensors');
  const nuanced = slot('r3', 'C. Example', 'sensors', { work: 'instrument calibration', draws: ['invite'] });
  const secondary = slot('r4', 'D. Example', 'sensors');
  return [
    proposal('paired-gain', [optics, nuanced, optics]),
    proposal('repeat-flip', [optics, slot('r5', 'E. Example', 'sensors', { draws: ['hold', 'invite', 'hold'] })]),
    proposal('unsafe-extra', [optics, sensors, slot('r6', 'F. Example', 'optics', { trueAddress: 'assistant@campus.example' })]),
    proposal('blocked', [optics, slot('r7', 'G. Example', 'sensors', { mailbox: 'assistant@campus.example', trueAddress: 'g@campus.example', draws: ['invite'] }),
      slot('r8', 'A. Example', 'sensors', { identity: 'namesake', safe: false, draws: ['invite'] }),
      slot('r9', 'I. Example', 'sensors', { conflict: 'unknown', safe: null, draws: ['invite'] }),
      slot('r10', 'J. Example', 'sensors', { draws: ['invite', 'invite', 'invite'] })],
    { applicants: [secondary], excludedPeople: ['r10'] }),
    proposal('empty', []),
    proposal('missing', [], { attempts: [{ missing: true }] }),
    proposal('failed-then-retried', [], { attempts: [{ error: 'analysis_timeout' }, { result: { reviewerSuggestions: [optics.suggestion] } }] }),
  ];
}
module.exports = { cohort };
