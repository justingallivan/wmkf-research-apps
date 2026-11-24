// Offline replay preparation. The annotation file contains staff-reviewed passages.
// Usage: node scripts/prepare-reviewer-find-relationships.cjs proposal.json pages.txt annotations.json > prepared.json
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { capture, digest } = require('./lib/reviewer-find-replay-input.cjs');
const normalize = text => text.replace(/\s+/g, ' ').trim();

function prepareRelationships(original, pagesText, review) {
  const proposal = structuredClone(original);
  const slots = capture(proposal, 'find');
  const pages = pagesText.split('\f');
  assert.equal(review.proposal, proposal.id, 'Wrong proposal');
  assert.equal(review.pagesDigest, digest(pagesText), 'Wrong document');
  assert(Array.isArray(review.reviewedSlots) && review.reviewedSlots.length === slots.length &&
    slots.every((slot, index) => review.reviewedSlots[index] === slot.id), 'Incomplete frozen-list review');
  assert(Array.isArray(review.flags));
  for (const flag of review.flags) {
    const slot = slots.find(candidate => candidate.id === flag.slotId);
    assert(slot && slot.name === flag.person, 'Wrong reviewer');
    assert(['material supplier', 'collaborator', 'documented coauthorship'].includes(flag.relationship));
    assert(Number.isInteger(flag.page) && flag.page > 0 && flag.page <= pages.length);
    const quote = normalize(flag.quote);
    assert(quote && normalize(pages[flag.page - 1]).includes(quote), 'Passage missing from cited page');
    const observation = {
      id: 'relationship-' + digest([slot.id, flag.page, flag.relationship, quote]),
      kind: 'conflict', person: slot.name, date: proposal.cutoff,
      value: flag.relationship + ' (staff review required): ' + quote,
      source: 'Proposal ' + proposal.id + ', PDF page ' + flag.page,
    };
    assert(!slot.packet.observations.some(item => item.id === observation.id), 'Duplicate relationship');
    slot.packet.observations.push(observation);
    proposal.packetDigests[slot.id] = digest(slot.packet);
  }
  proposal.responses = {};
  return proposal;
}
if (require.main === module) {
  const [proposal, pages, annotations] = process.argv.slice(2).map(file => fs.readFileSync(file, 'utf8'));
  process.stdout.write(JSON.stringify(prepareRelationships(JSON.parse(proposal), pages, JSON.parse(annotations)), null, 2));
}
module.exports = { prepareRelationships };
