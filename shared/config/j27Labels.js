/**
 * Staff-facing labels for the J27 Research stage model, in one place so the
 * request page's stage strip and the cycle page's request lists cannot name a
 * phase, task, blocker, outcome or standing differently
 * (docs/plans/J27_CYCLE_PAGE_REDESIGN_PLAN_2026-11-09.md, rule 14).
 *
 * The first four maps are pinned to the read model's vocabularies in
 * tests/unit/j27-page-stage.test.js; the rest in tests/unit/j27-cycle-rows.test.js.
 */

export const J27_PHASE_LABEL = {
  'initial-assessment': 'Initial Assessment',
  'peer-review': 'Peer Review',
  deliberations: 'Deliberations',
  'final-assessment': 'Final Assessment',
  decided: 'Decided',
  unclassified: 'Not classified',
};

export const J27_TASK_LABEL = {
  'record-rationale': 'Record the staff rationale',
  'record-scoring': 'Recommend Save for now or Triage',
  'record-chairs-recommendation': 'Record the recommendation to Chairs',
  'review-integrity': 'Review the integrity findings',
  'identify-reviewers': 'Identify reviewers',
  'send-invitations': 'Send reviewer invitations',
  'read-reports': 'Read the reviewer reports',
  'record-offramp': 'Record an offramp decision if one is needed',
  'confirm-roster': 'Confirm presentation attendance',
  'write-visit-assessment': 'Write the staff presentation assessment',
  'write-board-draft': 'Write the Draft Writeup',
  'start-group-review': 'Start group review',
};

export const J27_BLOCKER_LABEL = {
  'chairs-outcome-pending': 'Reviewer invitations wait for the Chairs’ outcome',
  'phase-two-status-pending': 'Reviewer invitations open once the Phase II status is Pending Committee Review',
  'integrity-unreviewed': 'Integrity findings need a Program Director’s review before invitations or scheduling',
  offramped: 'This request took the offramp; it is not invited or presented',
  'presentation-not-ended': 'Group review starts after the presentation ends',
  'presentation-end-unverified': 'The presentation’s end has not been verified yet',
  'presentation-schedule-unavailable': 'The presentation schedule could not be read',
  'evidence-stale': 'Reviewer reports changed after the staff summary was saved',
  'roster-stale': 'The confirmed attendance no longer matches the presentation',
};

export const J27_OUTCOME_LABEL = {
  none: null,
  'not-scored': 'Not Scored',
  'not-recommended': 'Recommended Do Not Invite',
  'not-invited': 'Not Invited',
  offramped: 'Offramped',
  'decided-award': 'Awarded',
  'decided-no-award': 'Not awarded',
  withdrawn: 'Withdrawn',
};

/** Where an open Initial Assessment request stands (cycle page chip and filter). */
export const J27_STANDING_LABEL = {
  // Before a meeting scores it, the lead PD's recommendation (D83 slice 1).
  'no-recommendation': 'No recommendation yet',
  'save-for-now': 'Save for now',
  triage: 'Triage',
  scored: 'Scored',
  // Dynamics' own labels for the Chairs values (owner, 2026-12-08).
  recommended: 'Recommended Invite',
  // Not a standing of its own: an overlapping filter over Recommended Invite rows
  // that still owe the Staff rationale (slice 2b "Rationale needed", D83 (18b)).
  'rationale-needed': 'Rationale needed',
};

/**
 * The reviewer stage on a Peer Review row; keys are the dashboard's `workRemaining`.
 * Each names a state, not a task: the row's "Next:" line names the task
 * (owner review, 2026-12-06: "Find reviewers" over "Next: Identify reviewers" read as two tasks).
 * They describe the active (selected) pool only: a declined reviewer is archived, so
 * "No active candidates" can follow an earlier invitation (Codex review, 2026-12-06).
 */
export const J27_REVIEWER_STAGE_LABEL = {
  find: 'No active candidates',
  invite: 'Candidates not yet invited',
  awaiting: 'Awaiting replies',
  review: 'In review',
  done: 'Sufficient coverage',
};

/** A quiet status line for a request that is waiting; keyed by the blocker that causes the wait. */
export const J27_WAIT_LABEL = {
  'chairs-outcome-pending': 'Awaiting the Chairs’ outcome',
  'phase-two-status-pending': 'Reviewer invitations are not open yet',
  // List-only: a Scored proposal with nothing owed waits for the triage meeting (owner, 2026-12-08).
  'triage-meeting-pending': 'Waiting for the triage meeting to set the Chairs recommendation',
};

/** Presentation timing on a Deliberations row; keys are the feed's `j27.timing`. */
export const J27_TIMING_LABEL = {
  'not-scheduled': 'Not scheduled',
  before: 'Before presentation',
  after: 'After presentation',
  unconfirmed: 'Presentation time not confirmed',
};

/** Where a Final Assessment row stands; keys are the feed's `j27.review`. */
export const J27_REVIEW_STANDING_LABEL = {
  'board-draft': 'Draft Writeup',
  'group-review': 'Group review',
  'leadership-review': 'Leadership review',
};

/**
 * A main step still open from a phase before the request's current one, shown
 * as a warning on the list (owner, 2026-12-05). Rare by design: once the Chairs
 * invite, scoring and the Chairs recommendation are settled, so only a missing
 * rationale or an unreviewed integrity finding can be left. A task not listed
 * here falls back to its J27_TASK_LABEL.
 */
export const J27_MISSING_STEP_LABEL = {
  'record-rationale': 'Staff rationale missing',
  'record-scoring': 'Save for now / Triage recommendation missing',
  'record-chairs-recommendation': 'Recommendation to Chairs missing',
  'review-integrity': 'Integrity findings not reviewed',
};

export const J27_IDLE_LABEL = 'Nothing is waiting on staff right now.';
/** "Next" on a Scored row whose lead PD recommends Save for now without a rationale (owner, 2026-12-08). */
export const J27_SCORED_RATIONALE_LABEL = 'Record the staff rationale (Save for now recommended)';
export const J27_DEGRADED_NOTE = 'Some details could not be read.';
/** Shown once above the list when every request is affected, in place of the note on each row. */
export const J27_DEGRADED_LIST_NOTE = 'Some details could not be read for these requests.';
