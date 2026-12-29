/**
 * The address an applicant listed for a suggested reviewer, read from a raw
 * reviewer-suggestion row. Used only to word an unchecked address as "Listed
 * by the applicant" (see `emailConfidence`'s `applicantListedEmail`); it never
 * changes an address's standing.
 *
 * Null unless the row is an applicant recommendation at a stage before the
 * reviewer answers: a reviewer's contact edits on accept or decline rewrite
 * `wmkf_revieweremail`. The stages match `applicantListedFromSuggestionRow`
 * in lib/services/workbench/applicant-reviewers-service.js.
 */
import { reviewerEngagementProjection } from '../../shared/utils/reviewer-engagement';
import { APPLICANT_DISPOSITION_MAP } from '../../shared/config/reviewerLifecycle.js';

const LISTED_STAGES = new Set([null, 'selected', 'invited']);

/**
 * @param {object|null} row raw wmkf_appreviewersuggestion row
 * @returns {string|null}
 */
export function applicantListedEmailFromSuggestion(row) {
  if (!row || row.wmkf_applicantdisposition !== APPLICANT_DISPOSITION_MAP.recommended) return null;
  if (!LISTED_STAGES.has(reviewerEngagementProjection(row).stage)) return null;
  const email = typeof row.wmkf_revieweremail === 'string' ? row.wmkf_revieweremail.trim() : '';
  return email || null;
}
