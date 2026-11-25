/** Resolve competing Find mailbox evidence without approving a recipient or changing identity. */
const { checkInstitutionMismatch } = require('../discovery/match-signals');
const { mayPersistIdentity } = require('../reviewer-identity-resolver');
const { SerpContactService } = require('../serp-contact-service');
const { OpenAlexService } = require('../openalex-service');
const { ContactParser } = require('../../utils/contact-parser');
const { safeFetchInstitutionPage, hostWithinDomain } = require('../../utils/safe-fetch.js');
const { strongInstitutionDisplayMatch } = require('./domain-evidence');
const { addContactLead } = require('./email-adjudication');
const { selectGroundedEmailWithEvidence } = require('./page-email');

function mailboxReviewReason(candidate, ce) {
  if (!ce.email || !candidate.suggestedInstitution || candidate.isApplicantRecommended) return null;
  if (ce.emailSource === 'orcid' && ce.tierResults?.orcid?.institutionCorroborated === false) {
    return 'orcid_institution_unconfirmed';
  }
  if (mayPersistIdentity(ce.identity?.status)) return null;
  if (ce.emailSource === 'scholarly_multi' &&
      checkInstitutionMismatch(candidate.affiliation, candidate.suggestedInstitution)) {
    return 'publication_institution_mismatch';
  }
  return null;
}

async function reviewFindMailbox(candidate, ce, { useSerpSearch, credentials, signal, deadlineAt } = {}) {
  const reason = mailboxReviewReason(candidate, ce);
  if (!reason) return;

  const evidence = ce.emailEvidence;
  const sourceUrl = ce.emailSource === 'orcid' ? ce.tierResults.orcid.orcidUrl : evidence?.sourceUrl;
  const review = { reason, status: 'needs_profile', previousEmail: ce.email, pages: [] };
  ce.tierResults.find_mailbox = review;
  addContactLead(ce, { value: ce.email, source: ce.emailSource, sourceUrl,
    confidence: 'rejected', rejectedReason: reason });
  ce.email = null;
  ce.emailSource = null;
  ce.emailEvidence = null;
  ce.emailYear = null;
  ce.emailIsRecent = false;
  ce.emailPersistAllowed = false;
  if (!useSerpSearch || !credentials?.serpApiKey) return;

  Object.assign(review, await lookupFindProfile(candidate, { credentials, signal, deadlineAt }));
}

async function lookupFindProfile(candidate, { credentials, signal, deadlineAt } = {}) {
  const review = { status: 'needs_profile', pages: [] };
  if (!credentials?.serpApiKey || typeof candidate.name !== 'string' || !candidate.name.trim() ||
      typeof candidate.suggestedInstitution !== 'string' || !candidate.suggestedInstitution.trim() ||
      candidate.isApplicantRecommended || candidate.eligibilityStatus === 'deceased') return review;
  const name = ContactParser.stripHonorifics(candidate.name);
  const institution = candidate.suggestedInstitution;
  const timeout = AbortSignal.timeout(Math.max(1, Math.min(18000, (deadlineAt ?? Infinity) - Date.now())));
  const lookupSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const institutionNames = institution.split(/[,(/]/).map(s => s.trim()).filter(Boolean).slice(0, 2);
    const matches = await Promise.all(institutionNames.map(async institutionName => {
      const rows = await OpenAlexService.searchInstitutions(institutionName, { signal: lookupSignal, limit: 3 });
      return rows.filter(i => i.domain && strongInstitutionDisplayMatch(institutionName, i.displayName)).map(i => i.domain);
    }));
    const domains = [...new Set(matches.flat())];
    if (!domains.length) { review.status = 'no_institution_domain'; return review; }
    const site = domains.map(d => `site:${d}`).join(' OR ');
    const hits = await SerpContactService.searchOrganicResults(
      `"${name}" (${site}) email contact`, credentials.serpApiKey, { signal: lookupSignal, limit: 6 });
    const links = hits.map(hit => hit.link);
    for (const link of links) {
      if (!URL.canParse(link) || review.pages.includes(link)) continue;
      const url = new URL(link);
      const domain = domains.find(d => hostWithinDomain(url.hostname, d));
      if (!domain || url.protocol !== 'https:' || ContactParser.isDocumentUrl(link)) continue;
      review.pages.push(link);
      let page;
      try {
        page = await safeFetchInstitutionPage(link, { allowedDomain: domain, signal: lookupSignal, timeoutMs: 4000 });
      } catch (err) {
        if (lookupSignal.aborted) throw err;
        continue;
      }
      if (!page?.ok || !page.text) continue;
      const parsed = ContactParser.extractEmailsFromHtml(page.text.replace(/\s+/g, ' '));
      const grounded = selectGroundedEmailWithEvidence(name, parsed.text, parsed.emails, domain,
        { ...parsed, pageUrl: page.finalUrl || link });
      if (!grounded) continue;
      review.status = 'profile_found';
      review.profile = { email: grounded.email, sourceUrl: page.finalUrl || link, checkedAt: new Date().toISOString() };
      return review;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    review.status = 'lookup_incomplete';
  }
  return review;
}

module.exports = { mailboxReviewReason, reviewFindMailbox, lookupFindProfile };
