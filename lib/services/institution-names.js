/**
 * Institution names shown to people (owner rule, 2026-12-19,
 * .claude-memory/project-apps-show-institution-aka.md): an institution appears
 * by its applicant account's common name (`akoya_aka`, "Boston University"),
 * and by its formal name ("Trustees of Boston University") only when the
 * account has no AKA.
 *
 * AKAs come from account-adapter reads, which run the ordinary restriction
 * check on the account table. A request `$expand` of `akoya_applicantid` would
 * not (lib/services/dynamics/restrictions.js matches a restricted table only by
 * the navigation property's name), so do not fetch the AKA that way.
 *
 * `requestInstitution` (shared/utils/institution.js) stays the formal-name
 * accessor for identity uses: conflict matching, filenames, saved flags.
 * Plan: docs/plans/INSTITUTION_AKA_DISPLAY_PLAN_2026-12-19.md.
 */
import { queryAccounts } from '../dataverse/adapters/account.js';
import { isGuid } from '../utils/guid.js';
import { ServiceHttpError } from './service-http-error.js';
import { requestInstitution } from '../../shared/utils/institution.js';

const CHUNK = 25;

function applicantId(request) {
  const id = String(request?._akoya_applicantid_value || '').toLowerCase();
  return isGuid(id) ? id : null;
}

function refuse(message) {
  throw new ServiceHttpError(message, { httpStatus: 409, code: 'institution_names_unavailable' });
}

/**
 * The trimmed AKA of every applicant account behind `requests`, keyed by
 * lowercase account id. An account with a blank AKA is left out (its formal
 * name is shown). A truncated response or an account missing from a response
 * throws, as does a refused or failed read; callers choose whether to fail or,
 * for an ephemeral display only, fall back (see `loadApplicantAkasOrNone`).
 *
 * @param {object[]} requests rows carrying `_akoya_applicantid_value`
 * @param {Function} [query] account query (tests)
 * @returns {Promise<Map<string, string>>}
 */
export async function loadApplicantAkas(requests, query = queryAccounts) {
  return (await loadApplicantDetails(requests, query, false)).akas;
}

async function loadApplicantDetails(requests, query, includeGeography) {
  const geography = new Map();
  const ids = [...new Set((requests || []).map(applicantId).filter(Boolean))];
  const akas = new Map();
  const chunks = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  // Chunks are read together (a 221-applicant cycle is nine reads), then checked in order.
  const results = await Promise.all(chunks.map((chunk) => query({
    select: includeGeography ? 'accountid,akoya_aka,wmkf_eastwest' : 'accountid,akoya_aka',
    filter: chunk.map(id => 'accountid eq ' + id).join(' or '), top: 50,
  })));
  for (const [index, chunk] of chunks.entries()) {
    const result = results[index];
    if (!Array.isArray(result?.records) || result.hasMore || result.capped
        || (result.totalCount != null && result.totalCount !== result.records.length)) refuse('Incomplete read. Retry the check.');
    const returned = new Set();
    for (const account of result.records) {
      const id = String(account.accountid || '').toLowerCase();
      returned.add(id);
      const aka = String(account.akoya_aka || '').trim();
      if (aka) akas.set(id, aka);
      if (includeGeography) {
        if (account.wmkf_eastwest === 100000000) geography.set(id, 'East');
        if (account.wmkf_eastwest === 100000001) geography.set(id, 'West');
      }
    }
    // Only a returned account with a blank AKA keeps its formal name.
    if (chunk.some(id => !returned.has(id))) refuse('Some applicant institutions could not be read. Retry the check.');
  }
  return { akas, geography };
}

/** The name to show for `request`: its account's AKA from `akas`, else the formal name. */
export function displayInstitution(request, akas) {
  const id = applicantId(request);
  return (id && akas?.get(id)) || requestInstitution(request);
}

/**
 * For ephemeral displays only (a staff list or a page rendered per view, never
 * a hashed, fingerprinted, persisted or filed output): AKAs when they can be
 * read, otherwise an empty map so every row shows its formal name. The owner
 * treats a wrong institution label at the display tier as cheap.
 */
export async function loadApplicantAkasOrNone(requests, { query = queryAccounts, label = 'display' } = {}) {
  try {
    return await loadApplicantAkas(requests, query);
  } catch (error) {
    console.warn(`[institution-names] ${label}: showing formal names; AKAs unavailable (${error?.code || error?.message || 'error'})`);
    return new Map();
  }
}

/**
 * `requests` with `displayInstitution` set on each, for ephemeral displays
 * (staff lists, pages rendered per view, email bodies staff review before
 * sending). One batched read; an unreadable account shows formal names, as
 * `loadApplicantAkasOrNone` does. Read the label with `shownInstitution`.
 */
export async function withDisplayInstitutions(requests, { query = queryAccounts, label = 'display', includeGeography = false } = {}) {
  const rows = requests || [];
  if (includeGeography) {
    try {
      const { akas, geography } = await loadApplicantDetails(rows.filter(Boolean), query, true);
      return rows.map(row => row && ({
        ...row, displayInstitution: displayInstitution(row, akas),
        institutionGeography: geography.get(applicantId(row)) || null,
      }));
    } catch {
      // A restriction on geography alone must not prevent the ordinary AKA lookup.
      console.warn(`[institution-names] ${label}: geography unavailable; retrying names only`);
    }
  }
  const akas = await loadApplicantAkasOrNone(rows.filter(Boolean), { query, label });
  return rows.map((row) => (row ? { ...row, displayInstitution: displayInstitution(row, akas) } : row));
}

/** The label for a row from `withDisplayInstitutions`; the formal name if it has none. */
export function shownInstitution(request) {
  return request?.displayInstitution || requestInstitution(request);
}

/**
 * `request` with `displayInstitution` set, for one-request ephemeral displays
 * (a page or an email body staff review before sending). An unreadable
 * account shows the formal name, as `loadApplicantAkasOrNone` does.
 */
export async function withDisplayInstitution(request, { query = queryAccounts, label = 'display' } = {}) {
  if (!request) return request;
  return (await withDisplayInstitutions([request], { query, label }))[0];
}

/**
 * `request` with `displayInstitution` from a strict read, for outputs that are
 * hashed, stored or sent (an email body staff approve, a scheduled reminder):
 * an unreadable or missing account throws instead of showing the formal name.
 */
export async function withStrictDisplayInstitution(request, { query = queryAccounts } = {}) {
  if (!request) return request;
  return { ...request, displayInstitution: displayInstitution(request, await loadApplicantAkas([request], query)) };
}
