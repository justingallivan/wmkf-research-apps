/**
 * Corresponding-author evidence for the addresses applicants listed for their
 * suggested reviewers on one request. Read-only: one Dataverse read of the
 * request's applicant-recommended rows, then one free Europe PMC lookup per
 * listed address. Nothing is stored and no address source, identity status or
 * send rule changes. The address always comes from the suggestion row, never
 * from the caller.
 *
 * Plan: docs/plans/APPLICANT_ADDRESS_PUBLIC_RECORD_LOOKUP_PLAN_2026-12-29.md.
 */

import * as reviewerSuggestionAdapter from '../../dataverse/adapters/reviewer-suggestion.js';
import { applicantListedEmailFromSuggestion } from '../../utils/applicant-listed-email.js';
import correspondingAuthorAddress from '../contact-enrichment/corresponding-author-address.js';

const MAX_LOOKUPS = 40;
const CONCURRENCY = 4;
const MIN_PAPERS = 2;
const RECENT_YEARS = 3;
// The note is optional text: never hold a page's request open for it.
const BATCH_DEADLINE_MS = 15000;

/**
 * @param {{requestId: string}} args - GUID, already validated by the route
 * @param {{lookup?: Function}} [deps]
 * @returns {Promise<{success: true, evidence: Object<string, {email: string, paperCount: number, orMore: boolean, latestYear: number}>}>}
 *   keyed by lower-cased suggestion id; only addresses with evidence appear.
 */
export async function getApplicantAddressEvidence({ requestId }, {
  lookup = correspondingAuthorAddress.findCorrespondingAuthorPapers,
} = {}) {
  const rows = await reviewerSuggestionAdapter.findApplicantRecommendedByRequest(requestId);
  const jobs = [];
  for (const row of rows) {
    const suggestionId = row?.wmkf_appreviewersuggestionid;
    const email = applicantListedEmailFromSuggestion(row);
    const firstName = String(row?.wmkf_reviewerfirstname || '').trim();
    const lastName = String(row?.wmkf_reviewerlastname || '').trim();
    if (!suggestionId || !email || !firstName || !lastName) continue;
    jobs.push({ suggestionId: String(suggestionId).toLowerCase(), email: email.toLowerCase(), firstName, lastName });
    if (jobs.length >= MAX_LOOKUPS) break;
  }

  const evidence = {};
  if (!jobs.length) return { success: true, evidence };
  const deadline = AbortSignal.timeout(BATCH_DEADLINE_MS);
  let next = 0;
  let providerDown = false;
  const worker = async () => {
    while (next < jobs.length && !providerDown && !deadline.aborted) {
      const job = jobs[next++];
      const result = await lookup(
        { email: job.email, firstName: job.firstName, lastName: job.lastName },
        { signal: deadline },
      );
      // A timeout, rate limit or error: stop asking and return what we have.
      if (result?.status === 'unavailable') { providerDown = true; return; }
      // The bar the owner hand-checked: two or more papers, one within three
      // years. Anything less shows no note.
      if (result?.status === 'found' && result.paperCount >= MIN_PAPERS
        && result.latestYear >= new Date().getFullYear() - RECENT_YEARS) {
        evidence[job.suggestionId] = {
          email: job.email,
          paperCount: result.paperCount,
          orMore: result.orMore === true,
          latestYear: result.latestYear,
        };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, worker));
  return { success: true, evidence };
}
