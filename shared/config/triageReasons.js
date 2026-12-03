/** Existing Production values verified by owner-run probe, 2026-11-19.
 * The final three values are reserved by the additive provisioning script;
 * readers/writers verify exact live labels before offering or accepting them.
 *
 * Rename window (D83 (12), (19)): four labels carry the new wording, and
 * `previousLabel` is the live Dataverse label until the owner runs
 * scripts/rename-request-decline-reasons.mjs. Either label is accepted until the
 * rename is verified; then `previousLabel` is removed.
 */
export const TRIAGE_REASONS = Object.freeze([
  { value: 682090001, label: 'Too applied or translational', previousLabel: 'Too applied/translational' },
  { value: 682090000, label: 'Limited impact or incremental', previousLabel: 'Limited impact' },
  { value: 682090003, label: 'Continuation/incremental' },
  { value: 682090002, label: 'Unclear basic science question', previousLabel: 'Basic science question unclear' },
  { value: 682090004, label: 'Feasibility', previousLabel: 'Implementation/risk' },
  { value: 682090005, label: 'Overlap with existing funding' },
  { value: 682090006, label: 'Overlap with a recent Keck award' },
  { value: 682090007, label: 'Other' },
]);

/** True when a live Dataverse label is this reason's current or (during the rename window) previous label. */
export function matchesTriageReasonLabel(option, liveLabel) {
  return liveLabel === option.label || (Boolean(option.previousLabel) && liveLabel === option.previousLabel);
}
export const OTHER_TRIAGE_REASON = 682090007;
