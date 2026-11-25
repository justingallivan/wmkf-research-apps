// Offline policy replay. Inputs are the original contact stage and its separately
// frozen profile lookup. Labels are joined only after this command finishes.
const fs = require('node:fs');
const path = require('node:path');
const { applyFindMailboxReview } = require('../lib/services/contact-enrichment/find-mailbox');
const { collectContactLeads } = require('../lib/services/contact-enrichment/email-adjudication');
const { mergeEnrichment, isCandidateSelectable } = require('../shared/components/reviewers/reviewer-search-logic');
const { pruneCandidateForRoster } = require('../shared/utils/reviewer-roster-projection');

const [contacts, profiles, destination] = process.argv.slice(2);
const results = [];
for (const file of fs.readdirSync(contacts).filter(name => name.endsWith('.json'))) {
  const row = JSON.parse(fs.readFileSync(path.join(contacts, file)));
  const prior = JSON.parse(fs.readFileSync(path.join(profiles, file)));
  if (row.id !== prior.slot || row.n !== prior.proposal) throw Error('Frozen slot mismatch');
  const result = { ...prior, staff: [], primary: prior.email, profile: prior.review?.profile?.email || null };
  if (prior.route === 'primary ownership check') {
    const ce = row.contact;
    const lookup = prior.email ? { profile: prior.review, status: 'profile_found', pages: [prior.review.sourceUrl] } : prior.review;
    if (!lookup || (prior.email && prior.email !== ce.email) || (!prior.email && lookup.previousEmail !== ce.email)) {
      throw Error('Missing or mismatched primary ownership evidence');
    }
    applyFindMailboxReview(row.candidate, ce, { ...lookup, reason: 'search_ownership' });
    collectContactLeads(ce);
    const [card] = mergeEnrichment([row.candidate], [{ ...row.candidate, contactEnrichment: ce }]);
    const stored = pruneCandidateForRoster(card);
    const review = ce.tierResults.find_mailbox;
    result.disposition = review?.disposition || 'corroborated';
    result.primary = stored.email;
    result.profile = review?.profile?.email || null;
    result.staff = stored.contactEnrichment.contactLeads.filter(l => l.type === 'email');
    result.selectable = isCandidateSelectable(card);
    if (review && (stored.email || stored.contactEnrichment.email || result.selectable)) throw Error('Held address promoted');
  }
  results.push(result);
}
fs.writeFileSync(destination, JSON.stringify(results, null, 2));
