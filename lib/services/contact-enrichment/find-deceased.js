/** Additional Find eligibility evidence, anchored to the originally suggested person and institution. */
const { ContactParser } = require('../../utils/contact-parser');
const { safeFetchInstitutionPage } = require('../../utils/safe-fetch');
const psl = require('psl');
const { SerpContactService } = require('../serp-contact-service');
const { parsedName, classifyEligibilityPage, evidenceSentence } = require('./eligibility-evidence');

const normalize = value => ContactParser.normalizeNameForMatch(value || '').toLowerCase();
const institutionName = candidate => candidate.suggestedInstitution?.split(/[,(/]/)[0].trim();

async function searchAcademy(first, last, signal) {
  const url = new URL('https://www.nasonline.org/wp-json/wp/v2/directory-entry');
  url.search = new URLSearchParams({ search: first + ' ' + last, per_page: '25',
    _fields: 'link,acf.member_directory_first_name,acf.member_directory_middle_name,acf.member_directory_last_name,acf.member_directory_suffix,acf.member_directory_primary_institution,acf.member_directory_deceased_date' });
  const response = await fetch(url, { signal, redirect: 'error' });
  if (!response.ok) throw new Error('Academy directory unavailable');
  return response.json();
}

function academyEvidence(candidate, name, entries) {
  const matches = entries.filter(({ acf: a }) => a && normalize(a.member_directory_first_name) === name.first
    && normalize(a.member_directory_last_name) === name.last
    && normalize(a.member_directory_primary_institution) === normalize(institutionName(candidate))
    && !a.member_directory_suffix
    && (name.tokens.length === 2 || (name.tokens.length === 3 && (name.tokens[1].length === 1
      ? normalize(a.member_directory_middle_name).startsWith(name.tokens[1])
      : normalize(a.member_directory_middle_name) === name.tokens[1]))));
  if (matches.length !== 1) return null;
  const { acf, link } = matches[0];
  const date = String(acf.member_directory_deceased_date || '');
  if (!/^\d{8}$/.test(date) || !/^https:\/\/(?:www\.)?nasonline\.org\/directory-entry\//.test(link)) return null;
  const iso = date.slice(0, 4) + '-' + date.slice(4, 6) + '-' + date.slice(6);
  const day = new Date(iso);
  if (!Number.isFinite(day.valueOf()) || day > new Date() || day.toISOString().slice(0, 10) !== iso) return null;
  return { status: 'deceased', reason: 'The matching National Academy of Sciences member record lists a death date.',
    evidence: { status: 'deceased', url: link, title: [acf.member_directory_first_name, acf.member_directory_middle_name,
      acf.member_directory_last_name].filter(Boolean).join(' '), snippet: acf.member_directory_primary_institution + ' · ' + iso,
      sourceDomain: 'nasonline.org', checkedAt: new Date().toISOString() } };
}

// Resolve hosts independently of search links, including research groups on subdomains.
async function registryOrganizations(params, signal) {
  const url = new URL('https://api.ror.org/v2/organizations');
  url.search = new URLSearchParams(params);
  const response = await fetch(url, { signal, redirect: 'error' });
  if (!response.ok) throw Error('Research Organization Registry unavailable');
  return (await response.json()).items || [];
}

function organizationDomains(org) {
  return [...(org.domains || []), ...(org.links || []).filter(l => l.type === 'website' && URL.canParse(l.value))
    .map(l => new URL(l.value).hostname.replace(/^www\./, ''))];
}

function partnerNotice(html, name, domains, page, sourceUrl) {
  // A collaborating institution must link to a named memorial at the proposed employer.
  // This can corroborate a partner's notice even after a university changes its URLs.
  const linked = Array.from(html.matchAll(/href=["'](https?:[^"'<> ]+)["']/gi), m => m[1]).some(value => {
    if (!URL.canParse(value)) return false;
    const { hostname, pathname } = new URL(value);
    const tokens = pathname.toLowerCase().split(/[^a-z]+/);
    return domains.some(d => hostname === d || hostname.endsWith('.' + d)) &&
      tokens.includes(name.first) && tokens.includes(name.last) &&
      tokens.some(t => ['obituary', 'nachruf', 'memoriam', 'recuerdo'].includes(t));
  });
  if (!linked || !/mourning|trauer|obituary|in memoriam/i.test(page.titleText)) return null;
  // Require a direct, candidate-bound death sentence in the fetched notice itself.
  const snippet = evidenceSentence(page.text, name, 'deceased');
  if (!snippet) return null;
  return { status: 'deceased', reason: 'A research institution reports the death and links to the employer’s memorial for this researcher.',
    evidence: { status: 'deceased', title: page.titleText, url: sourceUrl, sourceDomain: new URL(sourceUrl).hostname,
      checkedAt: new Date().toISOString(), snippet } };
}

async function findDeceasedEvidence(candidate, { credentials, useSerpSearch, signal, deadlineAt,
  academy = searchAcademy, registry = registryOrganizations,
  search = (...args) => SerpContactService.searchOrganicResults(...args), fetchPage = safeFetchInstitutionPage,
  onUnavailable = () => {} } = {}) {
  const name = parsedName(candidate?.name);
  if (!name || !useSerpSearch || !credentials?.serpApiKey || candidate.isApplicantRecommended
      || typeof candidate.suggestedInstitution !== 'string' || !institutionName(candidate)) return null;
  const timeout = AbortSignal.timeout(Math.max(1, Math.min(30000, (deadlineAt ?? Infinity) - Date.now())));
  const bounded = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const result = academyEvidence(candidate, name, await academy(name.first, name.last,
      AbortSignal.any([bounded, AbortSignal.timeout(4000)])));
    if (result) return result;
  } catch (error) {
    if (signal?.aborted) throw error;
    onUnavailable('academy');
  }
  try {
    const institution = institutionName(candidate);
    const records = await registry({ query: institution }, bounded);
    const matched = records.filter(r => r.status === 'active' && r.names.some(n => normalize(n.value) === normalize(institution)));
    if (matched.length !== 1) return null;
    const domains = organizationDomains(matched[0]);
    if (!domains.length) return null;
    const query = `${ContactParser.stripHonorifics(candidate.name)} ${institution} obituary`;
    const hits = await search(query, credentials.serpApiKey, { engine: 'duckduckgo', limit: 10, signal: bounded });
    for (const hit of hits) {
      if (!URL.canParse(hit.link) || !/obituar|memoriam|memor[yia]|recuerdo|falleci|nachruf|trauer|mourning|verstorben|died|dies\b|passed away|\d{4}\s*[–−-]\s*\d{4}/i.test([hit.title, hit.link, hit.snippet].join(' '))) continue;
      const url = new URL(hit.link);
      if (url.protocol !== 'https:' || ContactParser.isDocumentUrl(hit.link)) continue;
      const domain = domains.find(d => url.hostname === d || url.hostname.endsWith('.' + d));
      let partnerDomain;
      if (!domain) {
        if (!/mourning|trauer|obituary|in memoriam/i.test(hit.title)) continue;
        const root = psl.get(url.hostname);
        if (!root || !/^[a-z0-9.-]+$/.test(root)) continue;
        const partners = await registry({ 'query.advanced': `domains:"${root}"` }, bounded);
        if (!partners.some(r => r.status === 'active' && r.types?.includes('education') && r.domains.includes(root))) continue;
        partnerDomain = root;
      }
      try {
        const page = await fetchPage(hit.link, { allowedDomain: domain || partnerDomain, signal: bounded, timeoutMs: 5000 });
        if (!page?.ok) continue;
        const parsed = ContactParser.extractEmailsFromHtml(page.text);
        const decision = domain ? classifyEligibilityPage(candidate.name, parsed, page.finalUrl || hit.link)
          : partnerNotice(page.text, name, domains, parsed, page.finalUrl || hit.link);
        if (decision?.status === 'deceased') return decision;
      } catch (error) {
        if (bounded.aborted) throw error;
        onUnavailable('page');
      }
    }
  } catch (error) {
    if (signal?.aborted) throw error;
    onUnavailable('institutional_lookup');
  }
  return null;
}

module.exports = { findDeceasedEvidence };
