/**
 * Corresponding-author evidence for an address we already hold.
 *
 * Asks Europe PMC one question: on which papers is this exact address carried
 * by exactly one author entry, and that entry has this surname and first
 * initial? The address is
 * the search key, so no institution-name matching is involved and a namesake
 * at another institution cannot match. Europe PMC copies an affiliation line
 * (address included) onto co-authors in the same department, so a paper where
 * any other author's entry also carries the address is not counted: on such a
 * paper the record cannot say whose address it is. On the J27 sample this
 * costs 1 of 63 confirmations.
 *
 * Display evidence only. It grants no address source, identity decision or
 * send permission. Plan:
 * docs/plans/APPLICANT_ADDRESS_PUBLIC_RECORD_LOOKUP_PLAN_2026-12-29.md.
 */

const { ContactParser } = require('../../utils/contact-parser');
const { authorAffiliations, normalizePublication, publicationKeys } = require('./scholarly-email');

const EUROPE_PMC_SEARCH_URL = 'https://www.ebi.ac.uk/europepmc/webservices/rest/search';
const PAGE_SIZE = 25;
const TIMEOUT_MS = 8000;
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;

function nameKey(value) {
  return String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

/** Exact normalized surname and a present, equal first initial. */
function authorIsPerson(author, { firstName, lastName }) {
  const surname = nameKey(lastName);
  const initial = nameKey(firstName).slice(0, 1);
  if (!surname || !initial) return false;
  if (nameKey(author?.lastName) !== surname) return false;
  return nameKey(author?.firstName || author?.initials).slice(0, 1) === initial;
}

function authorCarriesAddress(author, email) {
  return authorAffiliations(author).some((affiliation) =>
    ContactParser.extractEmails(affiliation)
      .some((found) => String(found).replace(/\.+$/, '') === email));
}

/**
 * @param {{email: string, firstName: string, lastName: string}} person
 * @param {{signal?: AbortSignal, fetchImpl?: typeof fetch, now?: Date}} [options]
 * @returns {Promise<
 *   {status: 'found', paperCount: number, orMore: boolean, latestYear: number}
 *   | {status: 'none'} | {status: 'unavailable'}>}
 *   `unavailable` covers timeouts, rate limits and provider errors; callers
 *   must not treat or remember it as `none`.
 */
async function findCorrespondingAuthorPapers(person, { signal, fetchImpl = fetch, now = new Date() } = {}) {
  const email = String(person?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) return { status: 'none' };
  if (!nameKey(person?.lastName) || !nameKey(person?.firstName)) return { status: 'none' };

  const params = new URLSearchParams({
    query: `"${email}"`,
    format: 'json',
    resultType: 'core',
    pageSize: String(PAGE_SIZE),
    sort: 'P_PDATE_D desc',
  });
  const contactEmail = process.env.SCHOLARLY_POLITE_MAILTO || process.env.NOTIFICATION_EMAIL_FROM;
  if (contactEmail) params.set('email', contactEmail);

  let payload;
  try {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const response = await fetchImpl(`${EUROPE_PMC_SEARCH_URL}?${params}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) return { status: 'unavailable' };
    payload = await response.json();
  } catch {
    return { status: 'unavailable' };
  }
  const results = payload?.resultList?.result;
  if (!Array.isArray(results)) return { status: 'unavailable' };

  const currentYear = now.getFullYear();
  const seen = new Set();
  const years = [];
  for (const raw of results) {
    const publication = normalizePublication(raw, 'europe_pmc');
    // One paper can come back as two records with overlapping identifiers.
    const keys = publicationKeys(publication);
    if (!keys.length || keys.some((key) => seen.has(key))) continue;
    keys.forEach((key) => seen.add(key));
    const carriers = publication.authors.filter((author) => authorCarriesAddress(author, email));
    if (carriers.length === 1 && authorIsPerson(carriers[0], person)) years.push(publication.year);
  }
  if (!years.length) return { status: 'none' };
  const known = years.filter((year) => Number.isFinite(year) && year > 0);
  if (!known.length) return { status: 'none' };
  return {
    status: 'found',
    paperCount: years.length,
    // The search returns the most recent page only; a longer record is a floor.
    orMore: Number(payload?.hitCount) > results.length,
    // An issue dated next year reads oddly as "latest"; cap at this year.
    latestYear: Math.min(Math.max(...known), currentYear),
  };
}

module.exports = { findCorrespondingAuthorPapers, authorIsPerson, authorCarriesAddress };
