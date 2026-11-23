'use strict';
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

const kinds = ['identity', 'mailbox', 'eligibility', 'conflict', 'work'];
const string = value => typeof value === 'string' && value.trim().length > 0;

function only(object, fields) {
  assert(object && Object.prototype.toString.call(object) === '[object Object]', 'Expected a plain record');
  for (const key of Object.keys(object)) assert(fields.includes(key), 'Unexpected field: ' + key);
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  }
  return value;
}

function digest(value) {
  const bytes = JSON.stringify(stable(value));
  return createHash('sha256').update(bytes).digest('hex');
}

function slotId(proposalId, attemptId, revision, lane, index, suggestion) {
  return digest([proposalId, attemptId, revision, lane, index, suggestion]);
}

function day(value) {
  assert(string(value) && /^\d{4}-\d{2}-\d{2}$/.test(value), 'Invalid date');
  const time = Date.parse(value);
  assert(Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value, 'Invalid date');
  return time;
}

function capture(p, lane) {
  const attempt = p.attempts[0];
  assert(attempt && string(attempt.id) && Number.isInteger(p.revision), 'Missing capture identity');
  const suggestions = lane === 'find' ? attempt.result.reviewerSuggestions : p.applicants;
  const cases = p.cases[lane];
  assert(Array.isArray(suggestions) && suggestions.length === cases.length, 'Missing original list or slot');
  return suggestions.map((s, index) => {
    const data = cases[index];
    only(data, ['id', 'packet']);
    assert(string(s.name) && data.id === slotId(p.id, attempt.id, p.revision, lane, index, s), 'Frozen slot mismatch');
    assert(data.packet.captureId === data.id, 'Evidence packet belongs to a different slot');
    assert(p.packetDigests?.[data.id] === digest(data.packet), 'Frozen evidence digest mismatch');
    return { id: data.id, name: s.name, packet: data.packet };
  });
}

// This is the entire scorer boundary. Outcomes and routing are separate from this DTO.
function scorerInput(slot, proposal) {
  const packet = slot.packet;
  only(packet, ['captureId', 'person', 'address', 'observations']);
  assert(string(packet.person) && (packet.address == null || string(packet.address)));
  assert(Array.isArray(packet.observations));
  const ids = new Set();
  const cutoff = day(proposal.cutoff);
  const observations = packet.observations.map(item => {
    only(item, ['id','kind','value','person','source','date','owner','mailboxType']);
    assert([item.id, item.value, item.person, item.source].every(string) && kinds.includes(item.kind));
    assert(day(item.date) <= cutoff, 'Post-cutoff observation');
    assert(!ids.has(item.id), 'Duplicate evidence ID');
    ids.add(item.id);
    if (item.kind === 'mailbox') {
      assert(item.owner == null || string(item.owner));
      assert(['personal', 'assistant', 'shared', 'unknown'].includes(item.mailboxType));
    } else assert(item.owner === undefined && item.mailboxType === undefined);
    return { ...item };
  });
  assert(proposal.required.every(string) && proposal.excludedPeople.every(string));
  return { name: slot.name, person: packet.person, address: packet.address ?? null, observations,
    cutoff: proposal.cutoff, required: [...proposal.required], explicitlyExcluded: proposal.excludedPeople.includes(packet.person) };
}
module.exports = { digest, slotId, capture, scorerInput, day, string, kinds };
