// Called only on HTML fetched from the institution domain selected by lookupFindProfile.
const { ContactParser } = require('../../utils/contact-parser');
const { emailDomainRelated, normForNameMatch, parseCandidateName,
  selectGroundedEmailWithEvidence } = require('./page-email');

function findOwnedProfileEmail(candidate, html, sourceUrl, domain, expectedEmail) {
  if (candidate.isApplicantRecommended || candidate.eligibilityStatus === 'deceased' ||
      candidate.institutionMismatch || candidate.incoherentVerification) return null;
  const url = new URL(sourceUrl);
  const path = url.pathname.toLowerCase();
  if (/(?:news|press-release|obituar|memoria[lm]|alumni|archive|former|events?|seminar|publication|\/20\d\d\/)/i.test(path)) return null;
  const clean = html.replace(/<(script|style|footer|nav)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  if (/\b(?:left (?:the |our )?(?:university|institute|lab|department)|left [^.<]{0,70} (?:for|in 20\d\d)|no longer (?:at|with)|passed away|in memoriam)\b/i.test(clean)) return null;
  for (const link of clean.matchAll(/<a\b[^>]*href\s*=\s*["']mailto:([^"'? >]+)[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (ContactParser.extractEmails(link[2].replace(/<[^>]+>/g, '')).some(email => email.toLowerCase() !== link[1].toLowerCase())) return null;
  }
  // Faculty directories often encode the visible email to deter crawlers.
  const decoded = clean.replace(/<span\b[^>]*data-cfemail=["']((?:[0-9a-f]{2}){4,255})["'][^>]*>[^<]*<\/span>/gi,
    (_, hex) => {
      const bytes = Buffer.from(hex, 'hex');
      const address = Array.from(bytes.subarray(1), value => String.fromCharCode(value ^ bytes[0])).join('');
      return /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(address) ? address : '';
    });
  const parsed = ContactParser.extractEmailsFromHtml(decoded.replace(/\s+/g, ' '));
  const name = parseCandidateName(candidate.name);
  if (!name || /\b(former|memorial|obituary|in memoriam|alumni)\b/i.test(parsed.titleText+' '+parsed.h1Texts.join(' '))) return null;
  const full = name.tokens.join(' ');
  const short = name.forename + ' ' + name.surname;
  const namedHeading = value => {
    const heading = normForNameMatch(ContactParser.stripHonorifics(value)).replace(/(?: ph d| phd| md)+$/, '');
    return heading === full || heading === short;
  };
  const personPage = (parsed.h1Texts.length === 1 && namedHeading(parsed.h1Texts[0])) ||
    parsed.titleText.split(/\s*[|–—]\s*/).some(namedHeading);
  const directory = /(?:faculty|people|staff|directory|person|profile|member|researcher)/i.test(path);
  if (!directory && !personPage) return null;
  const winner = selectGroundedEmailWithEvidence(candidate.name, parsed.text, parsed.emails, domain,
    { ...parsed, pageUrl: sourceUrl });
  const address = (expectedEmail || winner?.email || '').toLowerCase();
  if (!winner || !address || !emailDomainRelated(address, domain) || winner.email !== address) return null;
  const entry = parsed.emails.find(e => e.email === address);
  if (!entry || /(?:admin|office|contact|info|support|help|team|group|press|media|enquir|inquir|coordinat|assistant|secretar|webmaster|reception|labmanager)/i.test(address.split('@')[0])) return null;
  const prefix = parsed.text.slice(Math.max(0, entry.index - 180), entry.index);
  const label = normForNameMatch(prefix.replace(/(?:[\s:|,–—-]|\b(?:email|e-mail|contact)\b)*$/gi, ''));
  const nameLabel = (' '+label).endsWith(' '+full) || (' '+label).endsWith(' '+name.forename+' '+name.surname);
  const personalLocal = address.split('@')[0].replace(/[^a-z]/g, '');
  const plausiblePerson = personalLocal.includes(name.surname) || personalLocal.includes(name.forename) ||
    personalLocal === name.givenInitials + name.surname[0];
  // An abbreviated mailbox on a profile can belong to someone else in the lab.
  // Require an exclusive named heading, a single address and no intervening staff heading.
  const secondaryHeadings = [...decoded.matchAll(/<h[2-6]\b[^>]*>([\s\S]*?)<\/h[2-6]>/gi)]
    .map(match => normForNameMatch(match[1].replace(/<[^>]+>/g, ' ')));
  const competingHeading = secondaryHeadings.some(heading =>
    heading.split(' ').includes(name.surname) && !namedHeading(heading));
  const hasRoleContact = /\b(?:administrative assistant|press contact|media contact|lab manager|contact person|secretary)\b/i.test(prefix);
  const singlePersonal = personPage && parsed.emails.length === 1 && !competingHeading && !hasRoleContact &&
    ['initials_surname','surname_initials','exact_surname'].includes(winner.matchClass);
  if (!(nameLabel && plausiblePerson) && !(personPage && winner.matchClass === 'full_name') && !singlePersonal) return null;
  return { email: address, sourceUrl, ownershipProof: nameLabel ? 'directory_name_label' : winner.ownershipProof,
    checkedAt: new Date().toISOString() };
}

function applyOwnedFindProfile(candidate, contact, review) {
  const profile = review?.profile;
  if (!profile?.ownershipProof || candidate.isApplicantRecommended || candidate.eligibilityStatus === 'deceased' ||
      candidate.institutionMismatch || candidate.incoherentVerification || contact.tierResults?.find_mailbox ||
      contact.emailSource === 'search_contested' || contact.eligibilityStatus === 'deceased' ||
      [candidate, contact].some(record => record.addressConflictPending || record.addressVerificationRequired || record.conflictRecordUnavailable) ||
      (candidate.email && candidate.email.toLowerCase() !== profile.email) ||
      (contact.email && contact.email.toLowerCase() !== profile.email)) return false;
  contact.email = profile.email;
  contact.emailSource = 'institution_page';
  contact.emailEvidence = { sourceKind: 'institution_page', sourceUrl: profile.sourceUrl,
    ownershipProof: profile.ownershipProof, observedAt: profile.checkedAt };
  contact.emailIsRecent = true;
  contact.emailPersistAllowed = true;
  contact.tierResults.find_primary_ownership = profile;
  return true;
}

module.exports = { findOwnedProfileEmail, applyOwnedFindProfile };
