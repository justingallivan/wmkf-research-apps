// D26 retrieval-only trial. The caller supplies recorded Factory evidence, never labels.
// Directory ownership and downstream invitation holds stay with their existing consumers.
const {
  ContactParser
} = require('../../utils/contact-parser');
const {
  registrableDomainFromUrl
} = require('../openalex-service');
const {
  hostWithinDomain
} = require('../../utils/safe-fetch');
const {
  currentOrcidInstitutionNames
} = require('./domain-evidence');
const {
  mayPersistIdentity
} = require('../reviewer-identity-resolver');
const {
  findOwnedProfileEmail
} = require('./find-profile-ownership');
function normalizedInstitution(name) {
  return String(name || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\d]+/gu, ' ').trim().replace(/^the /, '');
}
function institutionMatches(record, names) {
  if (record.status !== 'active') return false;
  return record.names.some(alias => names.some(input => {
    const a = normalizedInstitution(alias.value),
      b = normalizedInstitution(input);
    if (!a || !b) return false;
    if (a === b) return true;
    // A named school or department can be nested under the named university.
    return a.length >= 8 && b.startsWith(a + ' ') && /^(?:school|faculty|department|college) of /.test(b.slice(a.length + 1));
  }));
}
async function recoverContact(row, baseline, institutions, providers, signal, parse = findOwnedProfileEmail) {
  const candidate = row.candidate || {
    name: row.name,
    suggestedInstitution: row.institution,
    verified: false
  };
  const contact = row.contact || {};
  const result = {
    pages: [],
    institutions: [],
    status: 'no_proof'
  };
  if (signal.aborted || baseline.status === 'lookup_incomplete') return {
    ...result,
    status: 'incomplete_baseline'
  };
  if ([candidate, contact].some(r => r.addressConflictPending || r.addressVerificationRequired || r.conflictRecordUnavailable || r.manualContactFields?.includes('email') || r.addressChoice?.decision || r.addressTrustReceipt?.personConfirmed)) return {
    ...result,
    status: 'protected_contact'
  };
  if (baseline.action === 'ready' || baseline.action === 'blocked' || baseline.action === 'research_only' || candidate.isApplicantRecommended || candidate.institutionMismatch || candidate.incoherentVerification || candidate.eligibilityStatus === 'deceased' || contact.eligibilityStatus === 'deceased' || contact.emailSource === 'search_contested' || contact.tierResults?.find_mailbox || ['identity_conflict', 'contested_hold'].includes(baseline.disposition) || baseline.primary && !['serp_search', 'claude_search'].includes(contact.emailSource)) {
    return {
      ...result,
      status: 'retain_prior_decision'
    };
  }
  const expected = contact.email || baseline.profile?.email || null;
  if (contact.email && baseline.profile && contact.email.toLowerCase() !== baseline.profile.email.toLowerCase()) {
    return {
      ...result,
      status: 'competing_mailboxes'
    };
  }
  const current = mayPersistIdentity(contact.identity?.status) ? currentOrcidInstitutionNames(contact) : [];
  const names = current.length ? current : [candidate.suggestedInstitution, row.institution].filter(Boolean)
    .map(value => value.split(/[(,;]?\s*\b(?:formerly|previously)\b/i)[0]);
  const directoryNames = [...new Set(names.flatMap(name => [name, ...name.split(/[,(/]/).map(s => s.trim())]).filter(Boolean))];
  const approved = new Map(institutions.filter(i => i.domain && i.homepageUrl && i.openAlexId &&
    (!current.length || institutionMatches({status:'active',names:[{value:i.displayName}]},current))).map(i => [i.domain, {
    domain: i.domain,
    record: i.openAlexId,
    homepage: i.homepageUrl
  }]));
  const tried = new Set(baseline.pages || []);
  const name = ContactParser.stripHonorifics(candidate.name);
  const urls = [contact.emailEvidence?.sourceUrl, contact.facultyPageUrl, contact.website, ...(contact.contactLeads || []).filter(l => l.type === 'email' && (!expected || l.value?.toLowerCase() === expected.toLowerCase())).map(l => l.sourceUrl)];
  const registryDomains = new Map();
  let stage;
  async function visit(link) {
    signal.throwIfAborted();
    if (!URL.canParse(link) || tried.has(link) || ContactParser.isDocumentUrl(link) || result.pages.length >= 6) return;
    const url = new URL(link);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return;
    tried.add(link);
    let org = [...approved.values()].find(i => hostWithinDomain(url.hostname, i.domain));
    if (!org) {
      const domain = registrableDomainFromUrl(link);
      if (!domain || (!registryDomains.has(domain) && registryDomains.size >= 5)) return;
      stage = 'institution_registry';
      if (!registryDomains.has(domain)) registryDomains.set(domain, await providers.registry(domain, signal));
      const records = registryDomains.get(domain);
      const supported = records.filter(r => institutionMatches(r, directoryNames) && r.links.some(l => l.type === 'website' && registrableDomainFromUrl(l.value) === domain));
      if (supported.length === 1) {
        const r = supported[0];
        org = {
          domain,
          record: r.id,
          homepage: r.links.find(l => l.type === 'website' && registrableDomainFromUrl(l.value) === domain).value
        };
        approved.set(domain, org);
      }
    }
    if (!org) return;
    stage = 'institution_page';
    const page = await providers.page(link, org.domain, signal);
    const observation = {
      url: link,
      domain: org.domain,
      record: org.record,
      homepage: org.homepage,
      finalUrl: page.finalUrl,
      status: page.status,
      hash: page.hash,
      observedAt: page.observedAt
    };
    result.pages.push(observation);
    signal.throwIfAborted();
    if (!page.ok) return;
    stage = 'ownership_parser';
    const proof = parse(candidate, page.text, page.finalUrl, org.domain, expected);
    if (proof) {
      result.profile = proof;
      result.status = 'found';
    }
  }
  try {
    for (const link of urls) {
      await visit(link);
      if (result.profile) break;
    }
    if (!result.profile) {
      // Use the full person and institutional directory intent. Search hits are
      // hints; each page still needs independent institutional domain authority.
      const query = [name.replace(/\b[A-Z]\.\s+/g, ''), names.at(-1), 'faculty staff directory email'].join(' ');
      stage = 'directory_search';
      const hits = await providers.search(query, signal);
      for (const hit of hits) {
        await visit(hit.link);
        if (result.profile || result.pages.length >= 6) break;
      }
    }
  } catch (error) {
    result.status = signal.aborted ? 'timeout' : 'provider_error';
    result.failedStage = stage;
    if (Number.isInteger(error?.status)) result.httpStatus = error.status;
    if (['ERR_REQUIRE_ESM','MODULE_NOT_FOUND','ENOENT','ENOTFOUND','ECONNRESET'].includes(error?.code)) result.errorCode = error.code;
  }
  result.institutions = [...approved.values()];
  return result;
}
module.exports = {
  recoverContact,
  institutionMatches
};
