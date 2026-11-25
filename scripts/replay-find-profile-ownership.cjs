// Inputs are pre-adjudication Factory decisions, contact stage snapshots and cached
// HTML from the institution pages visited in that lookup. No audit input is read.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { findOwnedProfileEmail, applyOwnedFindProfile } = require('../lib/services/contact-enrichment/find-profile-ownership');
const { getCandidateEmailReadiness, mergeEnrichment } = require('../shared/components/reviewers/reviewer-search-logic');

const [baselinePath, contactDir, pageDir, destination] = process.argv.slice(2);
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const baseline = read(baselinePath);
const results = baseline.map(row => {
  const { proposal, slot, name } = row;
  const stored = read(path.join(contactDir, proposal + '-' + slot + '.json'));
  assert.equal(stored.id, slot);
  assert.equal(stored.n, proposal);
  const result = { proposal, slot, name, baseline: row.primary, primary: row.primary, promoted: false };
  const search = row.disposition === 'staff_review';
  if (row.primary || (search && (row.profile || row.review?.status !== 'needs_profile')) || !(search || (row.route === 'new lookup' && row.profile))) return result;
  const candidate = stored.candidate || { name, suggestedInstitution: stored.institution, verified: false };
  const contact = stored.contact || { tierResults: {} };
  const originalContact = structuredClone(contact);
  const expected = search ? contact.email : null;
  if (search && !expected) throw Error('Missing original search address');
  for (const url of row.review.pages) {
    const hash = crypto.createHash('sha256').update(url).digest('hex');
    const page = read(path.join(pageDir, hash + '.json'));
    assert.equal(page.url, url);
    if (!page.ok || (!search && page.finalUrl !== row.review.profile.sourceUrl)) continue;
    // Frozen fetch records retain the approved URL, but not the parent domain
    // resolved by OpenAlex. Use the page hostname (conservative for sibling domains).
    const profile = findOwnedProfileEmail(candidate, page.text, page.finalUrl, new URL(url).hostname.replace(/^www\./, ''), expected);
    if (!profile || (!search && profile.email !== row.profile.toLowerCase())) continue;
    if (!applyOwnedFindProfile(candidate, contact, {profile})) break;
    const [card] = mergeEnrichment([candidate], [{ ...candidate, contactEnrichment: contact }]);
    // Run the same merge with and without this contact-only patch. COI and
    // eligibility projections must be identical, including any recomputed COI.
    const [priorCard] = mergeEnrichment([candidate], [{ ...candidate, contactEnrichment: originalContact }]);
    for (const field of ['hasCoauthorCOI','hasInstitutionCOI','institutionCOIDetails','eligibilityStatus',
      'identityStatus','addressVerificationRequired','addressConflictPending','conflictRecordUnavailable']) {
      assert.deepEqual(card[field], priorCard[field]);
    }
    const readiness = getCandidateEmailReadiness(card);
    result.primary = card.email;
    result.promoted = readiness.action === 'ready';
    result.readiness = readiness.action;
    result.source = profile.sourceUrl;
    result.proof = profile.ownershipProof;
    result.route = search ? 'search' : 'profile';
    break;
  }
  return result;
});
assert.equal(results.length, 291);
assert.equal(new Set(results.map(r => r.proposal + ':' + r.slot)).size, results.length);
fs.writeFileSync(destination, JSON.stringify(results, null, 2), { flag: 'wx' });
