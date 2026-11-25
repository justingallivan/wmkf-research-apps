/** Resolve competing Find mailbox evidence without approving a recipient or changing identity. */
const { checkInstitutionMismatch } = require('../discovery/match-signals');
const { mayPersistIdentity } = require('../reviewer-identity-resolver');
const { SerpContactService } = require('../serp-contact-service');
const { OpenAlexService } = require('../openalex-service');
const { ContactParser } = require('../../utils/contact-parser');
const { safeFetchInstitutionPage, hostWithinDomain } = require('../../utils/safe-fetch.js');
const { strongInstitutionDisplayMatch } = require('./domain-evidence');
const { SEARCH_EMAIL_SOURCES } = require('./constants');
const { addContactLead } = require('./email-adjudication');
const { selectGroundedEmailWithEvidence } = require('./page-email');

const { findOwnedProfileEmail, applyOwnedFindProfile } = require('./find-profile-ownership');

function mailboxReviewReason(candidate, ce) {
  if (!ce.email || candidate.isApplicantRecommended) return null;
  if (ce.emailSource === 'search_contested') return 'search_ownership';
  if (!candidate.suggestedInstitution) return null;
  if (ce.emailSource === 'orcid' && ce.tierResults?.orcid?.institutionCorroborated === false) {
    return 'orcid_institution_unconfirmed';
  }
  if (SEARCH_EMAIL_SOURCES.has(ce.emailSource)) {
    return 'search_ownership';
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
  if (useSerpSearch && credentials?.serpApiKey) {
    const ownershipCheck = reason === 'search_ownership';
    Object.assign(review, await lookupFindProfile(candidate, { credentials, signal, deadlineAt,
      ownershipCheck, expectedEmail: ownershipCheck ? ce.email : null, profileUrls: ownershipCheck ? [ce.facultyPageUrl, sourceUrl] : [] }));
  }
  applyFindMailboxReview(candidate, ce, review);
}

function applyFindMailboxReview(candidate, ce, review) {
  const { reason } = review;
  const original = ce.email;
  const matches = review.profile?.email.toLowerCase() === original.toLowerCase();
  if (reason === 'search_ownership') {
    const contested = ce.emailSource === 'search_contested';
    const conflictingIdentity = candidate.institutionMismatch === true && candidate.expertiseMismatch === true;
    if (!contested && !conflictingIdentity && matches) {
      if (!applyOwnedFindProfile(candidate, ce, review)) ce.tierResults.find_primary_ownership = review.profile;
      return;
    }
    // Keep the review address outside all primary/save/invite fields. A second
    // address for the same scientist is not evidence that the first is wrong.
    delete review.previousEmail;
    if (contested || conflictingIdentity) {
      review.disposition = contested ? 'contested_hold' : 'identity_conflict';
      review.withheldEmail = original;
      if (matches) delete review.profile;
    } else {
      review.disposition = 'staff_review';
      addContactLead(ce, { value: original, source: ce.emailSource, sourceUrl: ce.emailEvidence?.sourceUrl,
        confidence: 'medium', rejectedReason: 'ownership_unconfirmed' });
    }
    if (review.profile) addContactLead(ce, { value: review.profile.email, source: 'institution_page',
      sourceUrl: review.profile.sourceUrl, confidence: 'medium', rejectedReason: 'profile_alternative' });
  } else {
    const sourceUrl = ce.emailSource === 'orcid' ? ce.tierResults.orcid.orcidUrl : ce.emailEvidence?.sourceUrl;
    addContactLead(ce, { value: original, source: ce.emailSource, sourceUrl,
      confidence: 'rejected', rejectedReason: reason });
  }
  ce.tierResults.find_mailbox = review;
  ce.email = null;
  ce.emailSource = null;
  ce.emailEvidence = null;
  ce.emailYear = null;
  ce.emailIsRecent = false;
  ce.emailPersistAllowed = false;
}

async function lookupFindProfile(candidate, { credentials, signal, deadlineAt, ownershipCheck = false, expectedEmail, profileUrls = [], fetchPage = safeFetchInstitutionPage } = {}) {
  const review = { status: 'needs_profile', pages: [] };
  if (!credentials?.serpApiKey || typeof candidate.name !== 'string' || !candidate.name.trim() ||
      typeof candidate.suggestedInstitution !== 'string' || !candidate.suggestedInstitution.trim() ||
      candidate.isApplicantRecommended || candidate.eligibilityStatus === 'deceased') return review;
  const name = ContactParser.stripHonorifics(candidate.name);
  const institution = candidate.suggestedInstitution;
  const timeout = AbortSignal.timeout(Math.max(1, Math.min(18000, (deadlineAt ?? Infinity) - Date.now())));
  let verifiedSearchAddress;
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
    const links = [...profileUrls, ...hits.map(hit => hit.link)];
    for (const link of links) {
      if (!URL.canParse(link) || review.pages.includes(link)) continue;
      const url = new URL(link);
      const domain = domains.find(d => hostWithinDomain(url.hostname, d));
      if (!domain || url.protocol !== 'https:' || ContactParser.isDocumentUrl(link)) continue;
      review.pages.push(link);
      let page;
      try {
        page = await fetchPage(link, { allowedDomain: domain, signal: lookupSignal, timeoutMs: 4000 });
      } catch (err) {
        if (lookupSignal.aborted) throw err;
        continue;
      }
      if (!page?.ok || !page.text) continue;
      const owned = findOwnedProfileEmail(candidate, page.text, page.finalUrl || link, domain, expectedEmail);
      if (owned && ownershipCheck) verifiedSearchAddress = owned;
      const parsed = ContactParser.extractEmailsFromHtml(page.text.replace(/\s+/g, ' '));
      const grounded = selectGroundedEmailWithEvidence(name, parsed.text, parsed.emails, domain,
        { ...parsed, pageUrl: page.finalUrl || link });
      if (!grounded) continue;
      if (ownershipCheck && grounded.matchClass === 'name_adjacent') {
        // Directory footers, coordinators and media contacts may follow a reviewer's name.
        // Accept opaque handles only when the mailbox directly follows a personal name label.
        const entry = parsed.emails.find(item => item.email === grounded.email);
        const before = parsed.text.slice(Math.max(0, entry.index - 120), entry.index);
        const label = before.replace(/(?:[\s:|,–—-]|\b(?:e-?mail|address|contact)\b)*$/gi, '').trim();
        const surname = name.trim().split(/\s+/).pop().toLowerCase();
        if (!label.toLowerCase().endsWith(' ' + surname)) continue;
      }
      review.status = 'profile_found';
      review.profile = !ownershipCheck && owned?.email === grounded.email ? owned :
        { email: grounded.email, sourceUrl: page.finalUrl || link, checkedAt: new Date().toISOString() };
      return review;
    }
  } catch (err) {
    if (signal?.aborted) throw err;
    review.status = 'lookup_incomplete';
  }
  if (verifiedSearchAddress && review.status === 'needs_profile') {
    return { ...review, status: 'profile_found', profile: verifiedSearchAddress };
  }
  return review;
}

module.exports = { mailboxReviewReason, reviewFindMailbox, lookupFindProfile, applyFindMailboxReview };
