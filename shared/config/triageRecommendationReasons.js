/**
 * The five triage reasons a Program Director picks when recommending Triage
 * (D83 (12), owner 2026-12-02). Each value is an existing wmkf_declinereason
 * option (shared/config/triageReasons.js), so a meeting-confirmed triage can be
 * written to Dataverse unchanged. The labels are the new wording; the Dataverse
 * option labels are renamed to match with the meeting screen (D83 (19)), because
 * the Not Scored reason save checks exact live labels until then.
 */
import { GOOD_NOT_GREAT_TRIAGE_REASON, OTHER_TRIAGE_REASON, TRIAGE_REASONS } from './triageReasons';

/**
 * `requiresLive`: offered and accepted only once the Dataverse option exists, so a
 * close never meets a reason it cannot write (owner, 2026-12-08). Servers filter
 * with `offeredTriageRecommendationReasons`; the label lookup below lists them all.
 */
export const TRIAGE_RECOMMENDATION_REASONS = Object.freeze([
  { value: 682090001, label: 'Too applied or translational' },
  { value: 682090000, label: 'Limited impact or incremental' },
  { value: 682090002, label: 'Unclear basic science question' },
  { value: 682090004, label: 'Feasibility' },
  { value: GOOD_NOT_GREAT_TRIAGE_REASON, label: TRIAGE_REASONS.find((reason) => reason.value === GOOD_NOT_GREAT_TRIAGE_REASON).label, requiresLive: true },
  { value: OTHER_TRIAGE_REASON, label: 'Other' },
]);

/** The reasons to offer, given the values Dataverse has live; a live-only reason is left out otherwise. */
export function offeredTriageRecommendationReasons(liveValues) {
  const live = liveValues instanceof Set ? liveValues : new Set();
  return TRIAGE_RECOMMENDATION_REASONS
    .filter((reason) => !reason.requiresLive || live.has(reason.value))
    .map(({ value, label }) => ({ value, label }));
}

export const TRIAGE_NOTES_MAX_LENGTH = 2000;

export function triageRecommendationReasonLabel(value) {
  return TRIAGE_RECOMMENDATION_REASONS.find((reason) => reason.value === value)?.label ?? null;
}
