import { deriveJ27Stage, J27_TASKS, J27_OUTCOMES } from '../../lib/services/workbench/j27-read-model';
import { j27DashboardDto } from '../../lib/services/workbench/j27-read-model-inputs';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';
import {
  J27_REVIEWER_STAGE_LABEL, J27_STANDING_LABEL, J27_WAIT_LABEL, J27_IDLE_LABEL, J27_DEGRADED_NOTE,
  J27_TIMING_LABEL, J27_REVIEW_STANDING_LABEL, J27_TASK_LABEL, J27_MISSING_STEP_LABEL,
} from '../../shared/config/j27Labels';
import {
  isClosedRow, standingKey, rowChip, chipToneKey, rowLine, rowNotes, outstandingReviews, matchesPhaseFilters, matchesSearch, matchesShowing, rowsForTab,
  standingCounts, needsRationale, tabCounts, degradedEverywhere, earlierTaskKeys, J27_SHOWING_KEYS, J27_SHOWING_LABEL,
  reviewerShortfallText,
} from '../../shared/utils/j27CycleRows';

const INVITED = 100000003;
const NOT_INVITED = 100000002;
const NL = { status: 'not-loaded' };
const counts = (over = {}) => ({ status: 'present', candidates: 0, invited: 0, accepted: 0, received: 0, completed: 0, ...over });

/** A dashboard row as the list receives it: the model's stage through the server's slim DTO. */
function row(request = {}, over = {}, extra = {}) {
  const input = {
    request: {
      status: 'present', requestStatus: 'Phase I Pending', statusClass: 'IN_FLIGHT', phaseIStatus: 100000000,
      phaseIStatusLabel: null, phaseIIStatus: null, readyForReview: true, cycleCode: 'J27', ...request,
    },
    rationale: { status: 'present' }, reviewSummary: { status: 'absent' }, visitAssessment: { status: 'absent' },
    rosterMemo: { status: 'absent' },
    reviewers: { status: 'present', counts: counts() },
    integrity: { status: 'present', latest: null },
    // The recommendation read succeeded and found none (D83 slice 1).
    recommendation: { status: 'present', recorded: false, value: null },
    calendar: { status: 'present', today: '2027-01-15', offrampMeetingDate: null },
    capabilities: { status: 'present', readOnly: false },
    features: { status: 'present', chairsRecommendationEnabled: true },
    presentation: NL, roster: NL, boardDraft: NL, transition: NL,
    ...over,
  };
  return {
    requestId: 'r1', requestNumber: '1009001', title: 'Mapping signalling lipids', institution: 'Northfield University',
    projectLeader: 'Alex Sample', programDirector: 'Jordan Example', workRemaining: 'find',
    // As the dashboard does (deriveJ27Tier1 attaches the input), so the timing and review standing are worked out.
    j27: j27DashboardDto({ ...deriveJ27Stage(input), input }), ...extra,
  };
}

const notScored = () => row();
const leadRecommends = (value) => row({}, { recommendation: { status: 'present', recorded: true, value } });
const scored = () => row({ phaseIStatus: SCORING_STATUS.yes });
const recommended = (over) => row({ phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.yes }, over);
const invited = (request = {}, over, extra) => row({ phaseIStatus: INVITED, ...request }, over, extra);

describe('label coverage', () => {
  test('the Showing menu lists open, everything and every ending', () => {
    expect(J27_SHOWING_KEYS.slice(2).sort()).toEqual(J27_OUTCOMES.filter((key) => key !== 'none').sort());
    for (const key of J27_SHOWING_KEYS) expect(typeof J27_SHOWING_LABEL[key]).toBe('string');
  });
  test('the optional tasks are exactly the two the model marks secondary', () => {
    expect(J27_TASKS.filter((task) => task.secondary).map((task) => task.key)).toEqual(['identify-reviewers', 'record-offramp']);
  });
});

// Owner, 2026-12-08 (plan D.3): later meetings still place a Scored proposal, so its lead PD
// owes the Save for now / Triage recommendation; with one, the row waits for the meeting.
describe('Scored rows before the next triage meeting', () => {
  const off = { features: { status: 'present', chairsRecommendationEnabled: false } };
  const scoredWith = (recommendation, over = {}) => row({ phaseIStatus: SCORING_STATUS.yes }, { ...off, recommendation, ...over });
  const waiting = { kind: 'wait', key: 'triage-meeting-pending', text: J27_WAIT_LABEL['triage-meeting-pending'] };
  test('no recommendation: the recommendation step leads and counts in the tab badge', () => {
    const r = scoredWith({ status: 'present', recorded: false, value: null });
    expect(rowChip(r).key).toBe('scored');
    expect(rowLine(r)).toEqual({ kind: 'next', key: 'record-scoring', text: J27_TASK_LABEL['record-scoring'] });
  // Ask model PR 2 (B9): the Initial Assessment badge is the viewer's personal count, null
  // with no viewer; it is pinned with server-derived rows in j27-ask-view.test.js.
    expect(tabCounts([r])['initial-assessment']).toBeNull();
  });
  test.each(['save', 'triage'])('a %s recommendation: waiting for the triage meeting, not idle and not counted', (value) => {
    const r = scoredWith({ status: 'present', recorded: true, value });
    expect(rowLine(r)).toEqual(waiting);
    expect(tabCounts([r])['initial-assessment']).toBeNull();
  });
  test('a failed recommendation read raises no step and claims nothing', () => {
    const r = scoredWith({ status: 'unavailable' });
    expect(r.j27.taskKeys).not.toContain('record-scoring');
    expect(r.j27.triageRecommendation).toBe('unknown');
    expect(r.j27.basis).toBe('degraded');
    expect(rowLine(r)).toEqual({ kind: 'none', text: null });
  });
  test('an unscored row with a failed recommendation read is not "Nothing is waiting"', () => {
    const r = row({}, { ...off, recommendation: { status: 'unavailable' } });
    expect(r.j27.basis).toBe('degraded');
    expect(rowLine(r)).toEqual({ kind: 'none', text: null });
    expect(rowLine(row({}, { ...off, recommendation: { status: 'present', recorded: true, value: 'save' } })).kind).toBe('idle');
  });
  test('no step where the editor cannot show (rationale not provisioned)', () => {
    const r = scoredWith({ status: 'present', recorded: false, value: null }, { rationale: { status: 'not-provisioned' } });
    expect(r.j27.taskKeys).not.toContain('record-scoring');
  });
});

// Slice 2b "Rationale needed": an overlapping filter over Recommended Invite rows.
describe('Rationale needed', () => {
  const owes = recommended({ rationale: { status: 'absent' } });
  const written = recommended();
  const unread = recommended({ rationale: { status: 'unavailable' } });
  const scoredNoRationale = row({ phaseIStatus: SCORING_STATUS.yes }, {
    rationale: { status: 'absent' }, recommendation: { status: 'present', recorded: true, value: 'save' },
  });
  test('marks only a recommended row whose rationale is known to be missing', () => {
    expect([owes, written, unread, scoredNoRationale].map(needsRationale)).toEqual([true, false, false, false]);
    expect(rowLine(owes)).toMatchObject({ kind: 'next', key: 'record-rationale' });
  });
  test('overlaps Recommended Invite: both filters and both counts include the row', () => {
    expect(standingKey(owes)).toBe('recommended');
    expect(matchesPhaseFilters(owes, { standing: 'rationale-needed' })).toBe(true);
    expect(matchesPhaseFilters(owes, { standing: 'recommended' })).toBe(true);
    expect(matchesPhaseFilters(written, { standing: 'rationale-needed' })).toBe(false);
    expect(standingCounts([owes, written, unread, scoredNoRationale])).toMatchObject({ recommended: 3, scored: 1, 'rationale-needed': 1 });
  });
  test('an Invited row that still owes it is not on Initial Assessment, so not in the filter', () => {
    const r = invited({}, { rationale: { status: 'absent' } });
    expect(r.j27.taskKeys).toContain('record-rationale');
    expect(needsRationale(r)).toBe(false);
  });
});

describe('the four January samples (build plan finding 1)', () => {
  test('not yet scored: chip and the scoring task', () => {
    const r = notScored();
    expect(rowChip(r)).toMatchObject({ kind: 'standing', key: 'no-recommendation', label: 'No recommendation yet' });
    expect(J27_STANDING_LABEL['no-recommendation']).toBe('No recommendation yet');
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'record-scoring' });
  });
  test('unscored with the lead PD recommendation: Save for now or Triage chip, no scoring task (D83)', () => {
    const save = leadRecommends('save');
    expect(rowChip(save)).toMatchObject({ kind: 'standing', key: 'save-for-now', label: 'Save for now' });
    expect(save.j27.taskKeys).not.toContain('record-scoring');
    const triage = leadRecommends('triage');
    expect(rowChip(triage)).toMatchObject({ kind: 'standing', key: 'triage', label: 'Triage' });
    expect(triage.j27.taskKeys).not.toContain('record-scoring');
    expect(matchesPhaseFilters(triage, { standing: 'triage' })).toBe(true);
    expect(matchesPhaseFilters(save, { standing: 'triage' })).toBe(false);
  });
  test('a failed recommendation read: no standing, the phase chip, and no scoring task', () => {
    const r = row({}, { recommendation: { status: 'unavailable' } });
    expect(r.j27.triageRecommendation).toBe('unknown');
    expect(standingKey(r)).toBeNull();
    expect(rowChip(r)).toMatchObject({ kind: 'phase', key: 'initial-assessment' });
    expect(r.j27.taskKeys).not.toContain('record-scoring');
    expect(standingCounts([r])).toEqual({ 'needs-step': null, 'needs-attention': 0, 'no-recommendation': 0, 'save-for-now': 0, triage: 0, scored: 0, recommended: 0, 'rationale-needed': 0 });
  });
  test('an older payload without triageRecommendation has no standing', () => {
    const r = notScored();
    const { triageRecommendation, ...older } = r.j27;
    expect(triageRecommendation).toBeNull();
    expect(standingKey({ ...r, j27: older })).toBeNull();
  });
  test('scored: the lead PD recommendation leads, then the Chairs recommendation', () => {
    const r = scored();
    expect(rowChip(r).key).toBe('scored');
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'record-scoring' });
    expect(r.j27.taskKeys).toContain('record-chairs-recommendation');
  });
  test('recommended: the model says Identify reviewers; the row says it is waiting on the Chairs', () => {
    const r = recommended();
    expect(r.j27.primaryTask).toBe('identify-reviewers');
    expect(rowChip(r).key).toBe('recommended');
    expect(rowLine(r)).toEqual({ kind: 'wait', key: 'chairs-outcome-pending', text: J27_WAIT_LABEL['chairs-outcome-pending'] });
  });
  test('invited without the Phase II status: Identify reviewers leads in Peer Review', () => {
    const r = invited();
    expect(r.j27.phase).toBe('peer-review');
    expect(r.j27.blockerKeys).toContain('phase-two-status-pending');
    expect(rowChip(r)).toMatchObject({ kind: 'reviewer-stage', label: J27_REVIEWER_STAGE_LABEL.find });
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'identify-reviewers' });
  });
});

describe('line ordering', () => {
  // Owner, 2026-12-05: reviewers found in advance do not start Peer Review.
  test('a recommended request with reviewers found in advance stays in Initial Assessment and waits on the Chairs', () => {
    const r = recommended({ reviewers: { status: 'present', counts: counts({ candidates: 2 }) } });
    expect(r.j27.phase).toBe('initial-assessment');
    expect(rowLine(r).key).toBe('chairs-outcome-pending');
  });
  test('a main task outranks a wait', () => {
    const r = recommended({ rationale: { status: 'absent' } });
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'record-rationale' });
  });
  test('an unreviewed integrity finding is a main task', () => {
    const r = recommended({ integrity: { status: 'present', latest: { flagged: true, reviewed: false } } });
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'review-integrity' });
  });
  test('invited, reviewers complete, Phase II status missing: the invitations line', () => {
    const r = invited({}, {
      reviewSummary: { status: 'present' },
      reviewers: { status: 'present', counts: counts({ candidates: 3, invited: 3, accepted: 3, received: 3, completed: 3 }) },
    });
    expect(r.j27.taskKeys).toEqual(['record-offramp']);
    expect(rowLine(r)).toEqual({ kind: 'wait', key: 'phase-two-status-pending', text: J27_WAIT_LABEL['phase-two-status-pending'] });
  });
  test('the optional offramp task never leads: an invited, fully reviewed request is idle', () => {
    const r = invited({ requestStatus: 'Phase II Pending' }, {
      reviewSummary: { status: 'present' },
      reviewers: { status: 'present', counts: counts({ candidates: 3, invited: 3, accepted: 3, received: 3, completed: 3 }) },
    });
    expect(r.j27.primaryTask).toBe('record-offramp');
    expect(rowLine(r)).toEqual({ kind: 'idle', text: J27_IDLE_LABEL });
  });
  test('an idle row says nothing when a read failed', () => {
    const r = invited({ requestStatus: 'Phase II Pending' }, {
      integrity: { status: 'unavailable' },
      reviewSummary: { status: 'present' },
      reviewers: { status: 'present', counts: counts({ candidates: 3, invited: 3, accepted: 3, received: 3, completed: 3 }) },
    });
    expect(r.j27.basis).toBe('degraded');
    expect(rowLine(r)).toEqual({ kind: 'none', text: null });
  });
  test('a memo-placed Deliberations row: plain phase chip, no optional task leading', () => {
    const r = invited({ requestStatus: 'Phase II Pending' }, {
      reviewSummary: { status: 'present' }, visitAssessment: { status: 'present' },
      reviewers: { status: 'present', counts: counts({ candidates: 3, invited: 3, accepted: 3, received: 3, completed: 3 }) },
    });
    expect(r.j27.phase).toBe('deliberations');
    expect(rowChip(r)).toEqual({ kind: 'phase', key: 'deliberations', label: 'Deliberations' });
    // No known presentation timing: a Deliberations row shows no line, so the optional task cannot lead.
    expect(rowLine(r)).toEqual({ kind: 'none', text: null });
    expect(rowLine(r).text).not.toBe(J27_TASK_LABEL['identify-reviewers']);
  });
});

describe('work left over from an earlier phase (owner, 2026-11-11)', () => {
  const fullyReviewed = { status: 'present', counts: counts({ candidates: 3, invited: 3, accepted: 3, received: 3, completed: 3 }) };
  const leftoverNote = { kind: 'earlier', key: 'record-rationale', text: 'Staff rationale missing' };

  test('a Peer Review request leads with its own step; the missing rationale is a note', () => {
    const r = invited({}, { rationale: { status: 'absent' } });
    expect(r.j27.phase).toBe('peer-review');
    // The model still lists the earlier task, and would have led with it.
    expect(r.j27.taskKeys).toContain('record-rationale');
    expect(r.j27.primaryTask).toBe('record-rationale');
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'identify-reviewers' });
    expect(earlierTaskKeys(r)).toEqual(['record-rationale']);
    expect(rowNotes(r)).toContainEqual(leftoverNote);
  });
  test('each missing earlier step is its own named warning (owner, 2026-12-05)', () => {
    // Invited by the Chairs with the rationale and the integrity review still open.
    const r = invited({}, {
      rationale: { status: 'absent' }, integrity: { status: 'present', latest: { flagged: true, reviewed: false } },
      reviewers: { status: 'present', counts: counts({ candidates: 1 }) },
    });
    expect(r.j27.phase).toBe('peer-review');
    expect(earlierTaskKeys(r)).toEqual(['record-rationale', 'review-integrity']);
    expect(rowNotes(r).filter((note) => note.kind === 'earlier')).toEqual([
      { kind: 'earlier', key: 'record-rationale', text: 'Staff rationale missing' },
      { kind: 'earlier', key: 'review-integrity', text: 'Integrity findings not reviewed' },
    ]);
  });
  test('every missing-step label names a main Initial Assessment task', () => {
    const initial = J27_TASKS.filter((task) => task.phase === 'initial-assessment' && !task.secondary).map((task) => task.key);
    expect(Object.keys(J27_MISSING_STEP_LABEL).sort()).toEqual([...initial].sort());
  });
  test('a current-phase main task leads over the leftover', () => {
    const r = invited({ requestStatus: 'Phase II Pending' }, {
      rationale: { status: 'absent' },
      reviewers: { status: 'present', counts: counts({ candidates: 3, invited: 1 }) },
    });
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'send-invitations' });
    expect(rowNotes(r)).toContainEqual(leftoverNote);
  });
  test('with only a leftover open the row is not called idle', () => {
    const r = invited({ requestStatus: 'Phase II Pending' }, {
      rationale: { status: 'absent' }, reviewSummary: { status: 'present' }, reviewers: fullyReviewed,
    });
    expect(r.j27.basis).not.toBe('degraded');
    expect(rowLine(r)).toEqual({ kind: 'none', text: null });
    expect(rowNotes(r)).toContainEqual(leftoverNote);
    // A leftover-only row is not counted as having a next step on its tab.
    expect(tabCounts([r])['peer-review']).toBe(0);
  });
  test('an Initial Assessment request still leads with its own rationale task', () => {
    const r = row({ phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.yes }, { rationale: { status: 'absent' } });
    expect(r.j27.phase).toBe('initial-assessment');
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'record-rationale' });
    expect(earlierTaskKeys(r)).toEqual([]);
  });
  // D83 (18b): a proposal recommended not to invite carries a reason instead of the rationale.
  test('a Recommended Do Not Invite request with no rationale owes no rationale task', () => {
    const r = row({ phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.no }, { rationale: { status: 'absent' } });
    expect(r.j27.taskKeys).not.toContain('record-rationale');
  });
  // D83 (18b): only the proposals recommended to the Chairs need the written rationale.
  test.each([
    ['Scored', SCORING_STATUS.yes], ['Recommended Do Not Invite', CHAIRS_RECOMMENDATION_STATUS.no],
  ])('a %s request with no rationale owes no rationale task', (_name, phaseIStatus) => {
    const r = row({ phaseIStatus }, { rationale: { status: 'absent' }, recommendation: { status: 'present', recorded: true, value: 'save' } });
    expect(r.j27.taskKeys).not.toContain('record-rationale');
  });
  test('a Deliberations row before its presentation shows neither the line nor the leftover', () => {
    const r = invited({ requestStatus: 'Phase II Pending' }, {
      rationale: { status: 'absent' }, reviewSummary: { status: 'present' }, reviewers: fullyReviewed,
      presentation: { status: 'present', exists: true, id: 'v1', ended: false, legacyException: false },
    });
    expect(r.j27.phase).toBe('deliberations');
    expect(r.j27.taskKeys).toContain('record-rationale');
    expect(rowLine(r)).toEqual({ kind: 'none', text: null });
    expect(earlierTaskKeys(r)).toEqual([]);
  });
  test('a later phase\'s task still leads: the Board draft at the end of Deliberations', () => {
    const r = invited({ requestStatus: 'Phase II Pending' }, {
      rationale: { status: 'absent' }, reviewSummary: { status: 'present' }, reviewers: fullyReviewed,
      visitAssessment: { status: 'present' },
      presentation: { status: 'present', exists: true, id: 'v1', ended: true, legacyException: false },
      roster: { status: 'present', stale: false },
      boardDraft: { status: 'present', exists: false }, transition: { status: 'present', phase: null },
    });
    expect(r.j27.phase).toBe('deliberations');
    expect(r.j27.timing).toBe('after');
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'write-board-draft' });
    expect(earlierTaskKeys(r)).toEqual(['record-rationale']);
  });
  test('a closed request carries no leftover', () => {
    const r = row({ statusClass: 'DECLINED' }, { rationale: { status: 'absent' } });
    expect(earlierTaskKeys(r)).toEqual([]);
  });
});

describe('closed rows', () => {
  test('each recorded ending closes the row and shows no line', () => {
    const cases = [
      [row({ phaseIStatus: SCORING_STATUS.no }), 'not-scored', 'Not Scored'],
      [row({ phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.no }), 'not-recommended', 'Recommended Do Not Invite'],
      [row({ phaseIStatus: NOT_INVITED }), 'not-invited', 'Not Invited'],
      [invited({ phaseIIStatus: 682090001 }), 'offramped', 'Offramped'],
      [invited({ statusClass: 'DECIDED_AWARD' }), 'decided-award', 'Awarded'],
      [invited({ statusClass: 'DECIDED_NO_AWARD' }), 'decided-no-award', 'Not awarded'],
      [row({ statusClass: 'WITHDRAWN' }), 'withdrawn', 'Withdrawn'],
    ];
    for (const [r, key, label] of cases) {
      expect(isClosedRow(r)).toBe(true);
      expect(rowChip(r)).toEqual({ kind: 'closed', key, label });
      expect(rowLine(r)).toEqual({ kind: 'none', text: null });
      expect(matchesShowing(r, 'open')).toBe(false);
      expect(matchesShowing(r, key)).toBe(true);
      expect(matchesShowing(r, 'everything')).toBe(true);
    }
  });
  test('a Phase I status the model does not map is closed under its Dataverse label (owner decision 1)', () => {
    const r = row({ phaseIStatus: 999, phaseIStatusLabel: 'Ineligible' });
    expect(r.j27.taskKeys).toContain('record-scoring');
    expect(isClosedRow(r)).toBe(true);
    expect(rowChip(r)).toEqual({ kind: 'closed', key: 'unmapped', label: 'Ineligible' });
    expect(rowLine(r).kind).toBe('none');
    expect(standingKey(r)).toBeNull();
    expect(matchesShowing(r, 'open')).toBe(false);
    expect(matchesShowing(r, 'everything')).toBe(true);
    expect(J27_SHOWING_KEYS.slice(2).some((key) => matchesShowing(r, key))).toBe(false);
  });
});

describe('notes, search, tabs and counts', () => {
  test('only a failed read earns the note; a partial row does not', () => {
    expect(notScored().j27.basis).toBe('partial');
    expect(rowNotes(notScored())).toEqual([]);
    const degraded = row({}, { integrity: { status: 'unavailable' } });
    expect(degraded.j27.basis).toBe('degraded');
    expect(rowNotes(degraded)).toEqual([{ kind: 'degraded', text: J27_DEGRADED_NOTE }]);
  });
  test('when every request is affected the list says it once, not on each row', () => {
    const degraded = () => row({}, { integrity: { status: 'unavailable' } });
    expect(degradedEverywhere([degraded(), degraded()])).toBe(true);
    expect(degradedEverywhere([degraded(), notScored()])).toBe(false);
    expect(degradedEverywhere([degraded()])).toBe(false);
    // A closed request (usually hidden) does not stop the list saying it once.
    const closed = row({ phaseIStatus: NOT_INVITED });
    expect(closed.j27.basis).not.toBe('degraded');
    expect(degradedEverywhere([degraded(), degraded(), closed])).toBe(true);
    expect(degradedEverywhere([])).toBe(false);
    expect(rowNotes(degraded(), { suppressDegraded: true })).toEqual([]);
  });
  test('a review still owed is said in words only once the request has left Peer Review', () => {
    const past = (outstanding, over = {}) => invited({ requestStatus: 'Phase II Pending' }, {
      reviewSummary: { status: 'present' }, visitAssessment: { status: 'present' }, ...over,
    }, { reviewers: { outstanding } });
    expect(past(1).j27.phase).toBe('deliberations');
    expect(rowNotes(past(1))).toEqual([{ kind: 'outstanding', text: '1 review outstanding' }]);
    expect(rowNotes(past(2))).toEqual([{ kind: 'outstanding', text: '2 reviews outstanding' }]);
    expect(rowNotes(past(0))).toEqual([]);
    expect(rowNotes(past(undefined))).toEqual([]);
    // Still in Peer Review: the reviewer bar on that tab carries it.
    expect(outstandingReviews(invited({}, {}, { reviewers: { outstanding: 2 } }))).toBe(0);
    // Closed: nothing is owed.
    expect(outstandingReviews(invited({ phaseIIStatus: 682090001 }, { visitAssessment: { status: 'present' } }, { reviewers: { outstanding: 1 } }))).toBe(0);
    // Both notes can apply.
    expect(rowNotes(past(1, { integrity: { status: 'unavailable' } })).map((note) => note.kind)).toEqual(['outstanding', 'degraded']);
  });
  test('phase filters: Show closed, and a standing lists only the open rows that stand there', () => {
    const closed = row({ phaseIStatus: SCORING_STATUS.no });
    expect(matchesPhaseFilters(closed)).toBe(false);
    expect(matchesPhaseFilters(closed, { showClosed: true })).toBe(true);
    expect(matchesPhaseFilters(closed, { showClosed: true, standing: 'scored' })).toBe(false);
    expect(matchesPhaseFilters(scored(), { standing: 'scored' })).toBe(true);
    expect(matchesPhaseFilters(notScored(), { standing: 'scored' })).toBe(false);
    expect(matchesPhaseFilters(recommended(), { standing: 'recommended' })).toBe(true);
  });
  test('search covers number, title, institution and Principal Investigator', () => {
    const r = notScored();
    for (const q of ['1009001', 'signalling', 'northfield', 'alex sample', '  ', '']) expect(matchesSearch(r, q)).toBe(true);
    expect(matchesSearch(r, 'Jordan Example')).toBe(false);
    expect(matchesSearch(r, 'no such')).toBe(false);
  });
  test('a row without a stage is neither closed nor chipped', () => {
    const bare = { requestId: 'x', requestNumber: '1' };
    expect(isClosedRow(bare)).toBe(false);
    expect(rowChip(bare)).toBeNull();
    expect(rowLine(bare)).toEqual({ kind: 'none', text: null });
    expect(matchesShowing(bare, 'open')).toBe(true);
  });
  test('phase tabs filter by the derived phase; other tabs list every row', () => {
    const rows = [notScored(), scored(), recommended(), invited(), row({ phaseIStatus: SCORING_STATUS.no })];
    expect(rowsForTab(rows, 'requests')).toHaveLength(5);
    expect(rowsForTab(rows, 'initial-assessment')).toHaveLength(4);
    expect(rowsForTab(rows, 'peer-review')).toHaveLength(1);
    expect(standingCounts(rows)).toEqual({ 'needs-step': null, 'needs-attention': 0, 'no-recommendation': 1, 'save-for-now': 0, triage: 0, scored: 1, recommended: 1, 'rationale-needed': 0 });
    expect(standingCounts([...rows, leadRecommends('save'), leadRecommends('triage'), leadRecommends('triage')]))
      .toEqual({ 'needs-step': null, 'needs-attention': 0, 'no-recommendation': 1, 'save-for-now': 1, triage: 2, scored: 1, recommended: 1, 'rationale-needed': 0 });
  });
  test('a tab count is the number of rows of that phase with a Next line', () => {
    const rows = [notScored(), scored(), recommended(), invited(), row({ phaseIStatus: SCORING_STATUS.no })];
    expect(tabCounts(rows)).toEqual({
      // PR 2: the Initial Assessment badge is personal (null with no viewer); the others are unchanged.
      'initial-assessment': null, 'peer-review': 1, deliberations: 0, 'final-assessment': 0,
    });
  });
});

/** A row whose stage is overridden: the feed's j27 with the given fields. */
const withJ27 = (r, patch) => ({ ...r, j27: { ...r.j27, ...patch } });
const deliberations = (patch) => withJ27(row(), { phase: 'deliberations', basis: 'complete', ...patch });
const finalAssessment = (patch) => withJ27(row(), { phase: 'final-assessment', basis: 'complete', ...patch });

describe('later-phase lists', () => {
  test.each(['not-scheduled', 'before', 'unconfirmed'])('a Deliberations row with timing %s: timing chip, no line, even with a read-reports task', (timing) => {
    const r = deliberations({ timing, primaryTask: 'read-reports', taskKeys: ['read-reports'] });
    expect(r.j27.primaryTask).toBe('read-reports');
    expect(rowChip(r)).toEqual({ kind: 'timing', key: timing, label: J27_TIMING_LABEL[timing] });
    expect(rowLine(r)).toEqual({ kind: 'none', text: null });
  });
  test('a Deliberations row after its presentation shows its Next task', () => {
    const r = deliberations({ timing: 'after', primaryTask: 'confirm-roster', taskKeys: ['confirm-roster'] });
    expect(rowChip(r)).toEqual({ kind: 'timing', key: 'after', label: J27_TIMING_LABEL.after });
    const line = rowLine(r);
    expect(line.kind).toBe('next');
    expect(line.text).toBe(J27_TASK_LABEL['confirm-roster']);
  });
  test.each(['board-draft', 'group-review', 'leadership-review'])('a Final Assessment row at %s: review chip', (review) => {
    expect(rowChip(finalAssessment({ review }))).toEqual({ kind: 'review', key: review, label: J27_REVIEW_STANDING_LABEL[review] });
  });
  test('a Final Assessment row with no known review falls back to the phase chip', () => {
    const r = finalAssessment({ review: null });
    expect(r.j27.review).toBeNull();
    expect(rowChip(r)).toEqual({ kind: 'phase', key: 'final-assessment', label: 'Final Assessment' });
  });
  test('rowsForTab filters Deliberations and Final Assessment by phase', () => {
    const d = deliberations({ timing: 'before' });
    const f = finalAssessment({ review: 'board-draft' });
    const rows = [notScored(), d, f, invited()];
    expect(rowsForTab(rows, 'deliberations')).toEqual([d]);
    expect(rowsForTab(rows, 'final-assessment')).toEqual([f]);
  });
  test('tabCounts counts a Deliberations row after its presentation, not one before it that also has a task', () => {
    const after = deliberations({ timing: 'after', primaryTask: 'confirm-roster', taskKeys: ['confirm-roster'] });
    const before = deliberations({ timing: 'before', primaryTask: 'read-reports', taskKeys: ['read-reports'] });
    expect(rowLine(before).kind).toBe('none');
    expect(tabCounts([after, before]).deliberations).toBe(1);
  });
});

describe('the reason under "Next: Identify reviewers" (owner, 2026-12-10, D94)', () => {
  test('says how many are needed and how many are out', () => {
    expect(reviewerShortfallText({ needed: 3, onTrack: 2, notInvited: 0 })).toBe('3 reviewers needed, only 2 invitations out');
    expect(reviewerShortfallText({ needed: 3, onTrack: 1, notInvited: 1 })).toBe('3 reviewers needed, only 1 invitation out, 1 candidate not yet invited');
    expect(reviewerShortfallText({ needed: 3, onTrack: 0, notInvited: 0 })).toBe('3 reviewers needed, no invitations out');
  });
  test('says nothing without the counts', () => {
    expect(reviewerShortfallText(null)).toBeNull();
    expect(reviewerShortfallText({ needed: 3 })).toBeNull();
  });
  test('the row line carries the reason', () => {
    const r = { j27: { phase: 'peer-review', basis: 'full', taskKeys: ['identify-reviewers'], blockerKeys: [], primaryTask: 'identify-reviewers', reviewerShortfall: { needed: 3, onTrack: 2, notInvited: 0 } } };
    expect(rowLine(r)).toMatchObject({ kind: 'next', key: 'identify-reviewers', note: '3 reviewers needed, only 2 invitations out' });
  });
});

describe('the reviewer chip never reads green while more reviewers are owed (owner, 2026-12-10, D94)', () => {
  const peer = (workRemaining, taskKeys) => ({ workRemaining, j27: { phase: 'peer-review', basis: 'full', taskKeys, blockerKeys: [], primaryTask: taskKeys[0] || null } });
  test('waiting on replies with a shortfall: "Too few reviewers" in the work tone', () => {
    const chip = rowChip(peer('awaiting', ['identify-reviewers']));
    expect(chip).toMatchObject({ kind: 'reviewer-stage', key: 'short', label: 'Too few reviewers' });
    expect(chipToneKey(chip)).toBe('work');
  });
  test('waiting on replies with enough out stays green', () => {
    const chip = rowChip(peer('awaiting', []));
    expect(chip).toMatchObject({ key: 'awaiting', label: 'Awaiting replies' });
    expect(chipToneKey(chip)).toBe('go');
  });
  test('no candidates keeps its own work-tone label', () => {
    expect(rowChip(peer('find', ['identify-reviewers']))).toMatchObject({ key: 'find', label: 'No active candidates' });
  });
});

test('the request page stage carries the reason on its task (D94)', () => {
  const stage = { phase: 'peer-review', basis: 'full', taskKeys: ['identify-reviewers'], blockerKeys: [], primaryTask: 'identify-reviewers',
    tasks: [{ key: 'identify-reviewers', detail: { needed: 3, onTrack: 1, notInvited: 0 } }] };
  expect(rowLine({ j27: stage }).note).toBe('3 reviewers needed, only 1 invitation out');
});
