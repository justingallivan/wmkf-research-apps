/** Existing Production values verified by owner-run probe, 2026-11-19.
 * The final three values are reserved by the additive provisioning script;
 * readers/writers verify exact live labels before offering or accepting them.
 *
 * Four labels were renamed to the D83 (12) wording by the owner on 2026-12-02
 * (scripts/rename-request-decline-reasons.mjs, published and read back). A
 * `previousLabel` may be added again for a future rename window.
 *
 * 682090008 "Solid not spectacular" (owner wording 2026-12-09; proposed 2026-12-08 as "Good but not great"; label subject to the
 * CSO): a quick reason with no explanation for a large triage meeting. Offered only
 * once Dataverse has it, added by scripts/extend-request-decline-reasons.mjs.
 */
export const TRIAGE_REASONS = Object.freeze([
  { value: 682090001, label: 'Too applied or translational' },
  { value: 682090000, label: 'Limited impact or incremental' },
  { value: 682090003, label: 'Continuation/incremental' },
  { value: 682090002, label: 'Unclear basic science question' },
  { value: 682090004, label: 'Feasibility' },
  { value: 682090005, label: 'Overlap with existing funding' },
  { value: 682090006, label: 'Overlap with a recent Keck award' },
  { value: 682090008, label: 'Solid not spectacular', requiresLive: true },
  { value: 682090007, label: 'Other' },
]);

/** True when a live Dataverse label is this reason's label, or its `previousLabel` during a rename window. */
export function matchesTriageReasonLabel(option, liveLabel) {
  return liveLabel === option.label || (Boolean(option.previousLabel) && liveLabel === option.previousLabel);
}
export const OTHER_TRIAGE_REASON = 682090007;
export const SOLID_NOT_SPECTACULAR_TRIAGE_REASON = 682090008;
