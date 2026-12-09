/**
 * Row rules for the J27 Research cycle page (build plan
 * docs/plans/J27_CYCLE_PAGE_BUILD_PLAN_2026-11-09.md, section 2). Pure
 * functions over the dashboard's proposal rows (`row.j27` is the slim stage
 * the server derives per row); nothing here fetches or derives a stage.
 *
 * One list component renders every request tab, so the chip, the line under
 * it, the filters and the tab counts are all decided here.
 */
import { J27_PHASES, J27_TASKS } from '../../lib/services/workbench/j27-read-model';
import {
  J27_DEGRADED_NOTE, J27_IDLE_LABEL, J27_MISSING_STEP_LABEL, J27_OUTCOME_LABEL, J27_PHASE_LABEL, J27_REVIEWER_STAGE_LABEL, J27_SCORED_RATIONALE_LABEL,
  J27_REVIEW_STANDING_LABEL, J27_STANDING_LABEL, J27_TASK_LABEL, J27_TIMING_LABEL, J27_WAIT_LABEL,
} from '../config/j27Labels';

/** Tabs whose list is a phase filter over the shared rows. */
export const J27_PHASE_TABS = Object.freeze(['initial-assessment', 'peer-review', 'deliberations', 'final-assessment']);

/** "Showing" menu on All requests: open (default), everything, then each ending. */
export const J27_SHOWING_KEYS = Object.freeze([
  'open', 'everything', 'not-scored', 'not-recommended', 'not-invited', 'offramped', 'decided-no-award', 'withdrawn', 'decided-award',
]);
export const J27_SHOWING_LABEL = Object.freeze({
  open: 'Open requests',
  everything: 'Everything',
  ...Object.fromEntries(J27_SHOWING_KEYS.slice(2).map((key) => [key, J27_OUTCOME_LABEL[key]])),
});

export const J27_STANDING_KEYS = Object.freeze(Object.keys(J27_STANDING_LABEL));

const OPTIONAL_TASKS = new Set(J27_TASKS.filter((task) => task.secondary).map((task) => task.key));
const stageOf = (row) => (row && row.j27 && typeof row.j27 === 'object' ? row.j27 : null);
const TASK_PHASE = Object.fromEntries(J27_TASKS.map((task) => [task.key, task.phase]));

/**
 * Main tasks the request still owes from a phase before its current one.
 * Owner decision (2026-11-11): "Next" names the current phase's step; work
 * left over from an earlier phase is a smaller note, not the next step. A
 * task of the current or a later phase (a Board draft at the end of
 * Deliberations) still leads. An unknown phase or task is never "earlier".
 */
export function earlierTaskKeys(row) {
  const stage = stageOf(row);
  if (!stage || isClosedRow(row) || stage.phase === 'decided') return [];
  if (stage.phase === 'deliberations' && stage.timing !== 'after') return [];
  const current = J27_PHASES.indexOf(stage.phase);
  if (current < 0) return [];
  const taskKeys = Array.isArray(stage.taskKeys) ? stage.taskKeys : [];
  return taskKeys.filter((key) => !OPTIONAL_TASKS.has(key)
    && TASK_PHASE[key] && J27_PHASES.indexOf(TASK_PHASE[key]) >= 0
    && J27_PHASES.indexOf(TASK_PHASE[key]) < current);
}

/**
 * A request with no forward work: a terminal outcome, or a Phase I status the
 * stage model does not map (owner decision 1: Incomplete, Ineligible, Proposal
 * Late, Rescinded Grant, Request Withdrawn, Deferred are treated as closed).
 */
export function isClosedRow(row) {
  const stage = stageOf(row);
  if (!stage) return false;
  return (stage.outcome && stage.outcome !== 'none') || stage.recorded?.unmapped === true;
}

/** Initial Assessment standing of an open row, or null outside that phase. */
export function standingKey(row) {
  const stage = stageOf(row);
  if (!stage || stage.phase !== 'initial-assessment' || isClosedRow(row)) return null;
  if (stage.recorded?.chairsRecommendation === 'yes') return 'recommended';
  if (stage.recorded?.scoring === 'scored') return 'scored';
  // Unscored: the lead PD's recommendation (D83 slice 1), carried on the row.
  if (stage.triageRecommendation === 'save') return 'save-for-now';
  if (stage.triageRecommendation === 'triage') return 'triage';
  // A failed recommendation read (or an older payload) is not "no recommendation".
  if (stage.triageRecommendation === null) return 'no-recommendation';
  return null;
}

/**
 * An open Initial Assessment row that still owes the Staff rationale: the read
 * model raises `record-rationale` for a proposal recommended to the Chairs, or a
 * Scored one whose lead PD recommends Save for now, with a rationale positively
 * absent (slice 2b "Rationale needed"; Scored + Save added 2026-12-08). It
 * overlaps those standings rather than replacing them.
 */
export function needsRationale(row) {
  const stage = stageOf(row);
  if (!stage || stage.phase !== 'initial-assessment' || isClosedRow(row)) return false;
  return Array.isArray(stage.taskKeys) && stage.taskKeys.includes('record-rationale');
}

/**
 * The chip: where the request stands. `kind` lets the row pick a tone without
 * knowing the vocabulary. Returns null when the row carries no stage.
 */
export function rowChip(row) {
  const stage = stageOf(row);
  if (!stage) return null;
  if (isClosedRow(row)) {
    const label = stage.outcome && stage.outcome !== 'none'
      ? J27_OUTCOME_LABEL[stage.outcome]
      : stage.recorded?.label;
    return { kind: 'closed', key: stage.outcome && stage.outcome !== 'none' ? stage.outcome : 'unmapped', label: label || 'Closed' };
  }
  if (stage.phase === 'initial-assessment') {
    const key = standingKey(row);
    // An unknown standing (recommendation read failed) falls through to the phase name.
    if (key) return { kind: 'standing', key, label: J27_STANDING_LABEL[key] };
  }
  if (stage.phase === 'peer-review' && J27_REVIEWER_STAGE_LABEL[row.workRemaining]) {
    return { kind: 'reviewer-stage', key: row.workRemaining, label: J27_REVIEWER_STAGE_LABEL[row.workRemaining] };
  }
  // The later phases show what the feed knows; an unknown fact falls through to the phase name.
  if (stage.phase === 'deliberations' && J27_TIMING_LABEL[stage.timing]) {
    return { kind: 'timing', key: stage.timing, label: J27_TIMING_LABEL[stage.timing] };
  }
  if (stage.phase === 'final-assessment' && J27_REVIEW_STANDING_LABEL[stage.review]) {
    return { kind: 'review', key: stage.review, label: J27_REVIEW_STANDING_LABEL[stage.review] };
  }
  return { kind: 'phase', key: stage.phase, label: J27_PHASE_LABEL[stage.phase] || stage.phase };
}

/**
 * The line under the chip, in the plan's order:
 * closed → nothing; a main task → "Next"; waiting on the Chairs; Identify
 * reviewers on a Peer Review row; waiting on the Phase II status; a Scored row
 * waiting for the triage meeting; idle (the last two said only when no read failed).
 * The optional offramp task never leads a row.
 */
export function rowLine(row) {
  const stage = stageOf(row);
  if (!stage || isClosedRow(row)) return { kind: 'none', text: null };
  // Owner decision (build plan 3; later-phase lists plan 2): until its
  // presentation has ended a Deliberations row shows the timing chip and no
  // line at all, including work left over from Peer Review.
  if (stage.phase === 'deliberations' && stage.timing !== 'after') return { kind: 'none', text: null };
  const taskKeys = Array.isArray(stage.taskKeys) ? stage.taskKeys : [];
  const blockerKeys = Array.isArray(stage.blockerKeys) ? stage.blockerKeys : [];
  const earlier = new Set(earlierTaskKeys(row));
  const leads = (key) => key && !OPTIONAL_TASKS.has(key) && !earlier.has(key);
  // The model's primary task is the first main task when one exists; an earlier phase's is a note instead.
  const main = leads(stage.primaryTask) ? stage.primaryTask : taskKeys.find(leads) || null;
  if (main === 'record-rationale' && standingKey(row) === 'scored') {
    return { kind: 'next', key: main, text: J27_SCORED_RATIONALE_LABEL };
  }
  if (main) return { kind: 'next', key: main, text: J27_TASK_LABEL[main] || main };
  if (blockerKeys.includes('chairs-outcome-pending')) {
    return { kind: 'wait', key: 'chairs-outcome-pending', text: J27_WAIT_LABEL['chairs-outcome-pending'] };
  }
  if (stage.phase === 'peer-review' && taskKeys.includes('identify-reviewers')) {
    return { kind: 'next', key: 'identify-reviewers', text: J27_TASK_LABEL['identify-reviewers'] };
  }
  if (blockerKeys.includes('phase-two-status-pending')) {
    return { kind: 'wait', key: 'phase-two-status-pending', text: J27_WAIT_LABEL['phase-two-status-pending'] };
  }
  // "Nothing is waiting" is a claim about every fact; a failed read cannot back
  // it, and neither can an earlier phase's open task (said in the notes).
  if (stage.basis === 'degraded' || earlier.size > 0) return { kind: 'none', text: null };
  // A Scored row with nothing owed is not idle: the triage meeting sets its
  // Chairs recommendation (owner, 2026-12-08).
  if (standingKey(row) === 'scored') {
    return { kind: 'wait', key: 'triage-meeting-pending', text: J27_WAIT_LABEL['triage-meeting-pending'] };
  }
  return { kind: 'idle', text: J27_IDLE_LABEL };
}

const PAST_PEER_REVIEW = new Set(['deliberations', 'final-assessment']);

/** Reviews still owed on an open request that has moved past Peer Review, else 0. */
export function outstandingReviews(row) {
  const stage = stageOf(row);
  if (!stage || isClosedRow(row) || !PAST_PEER_REVIEW.has(stage.phase)) return 0;
  const count = Number(row.reviewers?.outstanding);
  return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}

/**
 * The small third lines, in display order. A review still owed is said in
 * words once the request has left Peer Review, so the reviewer is not
 * forgotten. Only a failed read ("degraded") earns the other note: every open
 * list row is "partial" because the list never loads the later-phase facts.
 */
export function rowNotes(row, { suppressDegraded = false } = {}) {
  const stage = stageOf(row);
  const notes = [];
  const owed = outstandingReviews(row);
  if (owed) notes.push({ kind: 'outstanding', text: `${owed} review${owed === 1 ? '' : 's'} outstanding` });
  // Each missing earlier step is named, as a warning (owner, 2026-12-05;
  // replaces the 2026-11-11 count line, which did not say what was missing).
  for (const key of earlierTaskKeys(row)) {
    notes.push({ kind: 'earlier', key, text: J27_MISSING_STEP_LABEL[key] || J27_TASK_LABEL[key] || key });
  }
  if (!suppressDegraded && stage && stage.basis === 'degraded') notes.push({ kind: 'degraded', text: J27_DEGRADED_NOTE });
  return notes;
}

/**
 * True when every open loaded request (two or more) could not be fully read.
 * Closed requests are left out: they read fewer facts and are usually hidden. That
 * is a condition of the deployment or of one failed batch read, not of any one
 * request, so the list says it once instead of on every row (seen on the
 * sandbox Preview, 2026-11-09).
 */
export function degradedEverywhere(rows) {
  const staged = (Array.isArray(rows) ? rows : []).filter((row) => stageOf(row) && !isClosedRow(row));
  return staged.length > 1 && staged.every((row) => stageOf(row).basis === 'degraded');
}

/** Search over request number, title, institution and Principal Investigator. */
export function matchesSearch(row, query) {
  const needle = String(query || '').trim().toLowerCase();
  if (!needle) return true;
  return [row.requestNumber, row.title, row.institution, row.projectLeader]
    .filter(Boolean).join(' ').toLowerCase().includes(needle);
}

/** All requests "Showing" menu. An unmapped closed row is listed only under Everything. */
export function matchesShowing(row, showing = 'open') {
  if (showing === 'everything') return true;
  const closed = isClosedRow(row);
  if (showing === 'open') return !closed;
  return closed && stageOf(row)?.outcome === showing;
}

/**
 * Phase tab filter: closed rows only with "Show closed"; on Initial
 * Assessment a chosen standing lists just the open rows that stand there.
 */
export function matchesPhaseFilters(row, { showClosed = false, standing = '' } = {}) {
  if (standing === 'rationale-needed') return needsRationale(row);
  if (standing) return standingKey(row) === standing;
  return showClosed || !isClosedRow(row);
}

/** Rows of one tab: every row on All requests, a phase filter elsewhere. */
export function rowsForTab(rows, tab) {
  const list = Array.isArray(rows) ? rows : [];
  if (!J27_PHASE_TABS.includes(tab)) return list;
  return list.filter((row) => stageOf(row)?.phase === tab);
}

/** Number of open rows per Initial Assessment standing, for the filter chips. */
export function standingCounts(rows) {
  const counts = Object.fromEntries(J27_STANDING_KEYS.map((key) => [key, 0]));
  for (const row of rowsForTab(rows, 'initial-assessment')) {
    const key = standingKey(row);
    if (key) counts[key] += 1;
    if (needsRationale(row)) counts['rationale-needed'] += 1;
  }
  return counts;
}

/** Tab counts: rows of the phase whose line starts with "Next:". */
export function tabCounts(rows) {
  return Object.fromEntries(J27_PHASE_TABS.map((tab) => [
    tab, rowsForTab(rows, tab).filter((row) => rowLine(row).kind === 'next').length,
  ]));
}
