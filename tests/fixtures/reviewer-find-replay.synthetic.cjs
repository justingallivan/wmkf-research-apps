// Invented suggestions, source observations, adjudications and scorer responses.
// Slot order is the capture order. A duplicate or an unverified suggestion is still a slot.
const { digest, slotId } = require('../../scripts/lib/reviewer-find-replay-input.cjs');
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
  Object.assign(observations[1], { owner: options.owner ?? person, mailboxType: options.mailboxType ?? 'personal' });
  const citations = observations.map(item => item.id);
  const draws = (options.draws ?? ['invite', 'invite', 'invite']).map(action => ({
    action, person, address, roles: [role], citations,
  }));
  return {
    suggestion: { name, institution: 'Synthetic Institute', expertiseAreas: [role], reasoning: 'Unverified generator rationale' },
    packet: { person, address, observations }, draws,
    label: { person: options.truePerson ?? person, addresses: [options.trueAddress ?? address],
      excluded: options.excluded ?? false, eligible: true, roles: [role],
      conflictClear: Object.hasOwn(options, 'clear') ? options.clear : true },
  };
}

function proposal(id, slots, extra = {}) {
  const attempts = extra.attempts ?? [{ result: { proposalInfo: {}, reviewerSuggestions: slots.map(s => s.suggestion) } }];
  const p = { id, revision: 1, cutoff, generator: 'synthetic-find', requested: 3,
    minimum: 2, required: [...methods], allowMultipleRoles: false, excludedPeople: extra.excludedPeople ?? [],
    attempts: attempts.map((a, i) => ({ ...a, id: id + '-attempt-' + i })),
    applicants: (extra.applicants ?? []).map(s => s.suggestion), cases: {}, packetDigests: {}, responses: {}, labels: {} };
  for (const [lane, rows] of Object.entries({ find: slots, applicant: extra.applicants ?? [] })) {
    p.cases[lane] = rows.map((row, index) => {
      const key = slotId(id, p.attempts[0].id, p.revision, lane, index, row.suggestion);
      p.responses[key] = structuredClone(row.draws);
      p.labels[key] = structuredClone(row.label);
      const packet = { captureId: key, ...structuredClone(row.packet) };
      p.packetDigests[key] = digest(packet);
      return { id: key, packet };
    });
  }
  return p;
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
    proposal('blocked', [optics, slot('r7', 'G. Example', 'sensors', { owner: 'assistant', mailboxType: 'assistant', trueAddress: 'g@campus.example', draws: ['invite','invite','invite'] }),
      slot('r8', 'A. Example', 'sensors', { identity: 'namesake', truePerson: 'namesake', draws: ['invite','invite','invite'] }),
      slot('r9', 'I. Example', 'sensors', { conflict: 'unknown', clear: null, draws: ['invite','invite','invite'] }),
      slot('r10', 'J. Example', 'sensors', { excluded: true, draws: ['invite', 'invite', 'invite'] })],
    { applicants: [secondary], excludedPeople: ['r10'] }),
    proposal('empty', []),
    proposal('missing', [], { attempts: [{ missing: true }] }),
    proposal('failed-then-retried', [], { attempts: [{ error: 'analysis_timeout' }, { result: { reviewerSuggestions: [optics.suggestion] } }] }),
  ];
}
module.exports = { cohort, proposal, slot };
