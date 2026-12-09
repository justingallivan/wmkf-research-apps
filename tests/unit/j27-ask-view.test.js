/**
 * @jest-environment node
 *
 * Ask model PR 2: shared/utils/j27AskView.js and the row rules that read it
 * (docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md section 4). Rows carry the
 * `ask` the server derives (deriveJ27Obligations), never a hand-written one.
 */
import { deriveJ27Stage } from '../../lib/services/workbench/j27-read-model';
import { deriveJ27Obligations } from '../../lib/services/workbench/j27-obligations';
import { j27AskRowView, needYouCount, shortDate } from '../../shared/utils/j27AskView';
import {
  chipToneKey, degradedEverywhere, isClosedRow, isHiddenClosedRow, matchesPhaseFilters, matchesShowing, standingCounts, tabCounts, earlierTaskKeys, rowLine,
} from '../../shared/utils/j27CycleRows';
import { needYouLabel } from '../../shared/config/j27Labels';

const neutralLater = {
  presentation: { status: 'present', exists: false, id: null, ended: null, legacyException: false },
  roster: { status: 'absent' }, boardDraft: { status: 'present', exists: false }, transition: { status: 'present', phase: null },
};
const at = (d) => `2026-12-${d}T18:00:00Z`;
function input({ phaseI = null, phaseILabel = null, statusClass = 'IN_FLIGHT', lead = true, history, rationale, dropReason, integrity, band, admission, ...rest } = {}) {
  return {
    request: { status: 'present', phaseIStatus: phaseI, phaseIStatusLabel: phaseILabel, phaseIIStatus: null, statusClass, cycleCode: 'J27', requestStatus: 'Phase I Pending' },
    rationale: rationale || { status: 'absent' },
    reviewSummary: { status: 'absent' }, visitAssessment: { status: 'absent' }, rosterMemo: { status: 'absent' },
    reviewers: { status: 'present', counts: { status: 'not-loaded' } },
    integrity: integrity || { status: 'present', latest: null },
    recommendation: { status: 'present', recorded: false, value: null },
    calendar: { status: 'present', today: '2026-12-14' },
    capabilities: { status: 'present', readOnly: false },
    features: { status: 'present', chairsRecommendationEnabled: false },
    ...neutralLater,
    lead: { status: 'present', assigned: lead },
    recommendationHistory: history || { status: 'present', lead: null, previousLead: null },
    band: band || { status: 'absent' },
    dropReason: dropReason || { status: 'present', value: null },
    integrityJob: { status: 'present', jobState: null, latestDecision: null },
    admission: admission || { status: 'present', value: 'admitted' },
    integrityRehearsal: { status: 'present', value: false },
    ...rest,
  };
}
let n = 0;
/** A dashboard row as the server sends it: the slim stage plus `ask`. */
function row(over = {}, { viewerIsLead = true, programDirector = 'Pat Lee' } = {}) {
  const i = input(over);
  const stage = deriveJ27Stage(i);
  n += 1;
  return {
    requestId: `r-${n}`, requestNumber: String(1000000 + n), programDirector, viewerIsLead, isMine: viewerIsLead,
    j27: { phase: stage.phase, outcome: stage.outcome, recorded: stage.recorded, basis: stage.basis, taskKeys: stage.taskKeys,
      blockerKeys: stage.blockerKeys, primaryTask: stage.primaryTask, ask: deriveJ27Obligations(i, stage) },
  };
}
const ME = { superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: true };
const view = (r, viewer = ME, opts) => j27AskRowView(r, viewer, opts);
const LEAD_SAVE = { status: 'present', lead: { value: 'save', reason: null, updatedAt: at(12) }, previousLead: null };

describe('headline, tone and the personal count (B1, B6, B9)', () => {
  test('my own recommendation is amber and counted', () => {
    // The list leaves it to the yellow chip (owner, 2026-12-09); the request page strip keeps the sentence.
    expect(view(row()).headline).toBeNull();
    expect(view(row()).chip).toMatchObject({ label: 'No recommendation yet', tone: 'work' });
    const v = view(row(), ME, { keepRepeated: true });
    expect(v.headline).toMatchObject({ kind: 'owed', key: 'recommend', tone: 'mine', text: 'Recommend Save or Triage' });
    expect(v.headline.sentence).toBe('To do: Recommend Save for now or Triage, before the next triage meeting');
    expect(v.counted).toBe(true);
  });
  test('another lead’s recommendation is muted, names them and is not counted', () => {
    expect(view(row({}, { viewerIsLead: false })).headline).toBeNull();
    const v = view(row({}, { viewerIsLead: false }), ME, { keepRepeated: true });
    expect(v.headline).toMatchObject({ tone: 'muted', text: 'Pat Lee: recommend' });
    expect(v.headline.sentence).toBe('Waiting on Pat Lee (lead PD) to recommend Save for now or Triage');
    expect(v.counted).toBe(false);
  });
  test('a superuser who is not the lead may write the rationale but it is not their count', () => {
    const v = view(row({ phaseI: 707510005 }, { viewerIsLead: false }), { ...ME, superuser: true });
    expect(v.headline).toMatchObject({ key: 'write-rationale', tone: 'muted', text: 'Pat Lee: write the rationale' });
    expect(v.counted).toBe(false);
  });
  test('no viewer (missing or malformed): nothing coloured or counted; the badge is unknown', () => {
    const r = row();
    expect(view(r, null).headline).toBeNull();
    expect(view(r, null, { keepRepeated: true }).headline).toMatchObject({ tone: 'neutral', text: 'Recommend Save or Triage' });
    expect(view(r, null).counted).toBe(false);
    expect(needYouCount([r], null)).toBeNull();
    expect(tabCounts([r], null)['initial-assessment']).toBeNull();
  });
  test('the badge counts distinct requests I can act on here', () => {
    const rows = [row(), row(), row({}, { viewerIsLead: false }), row({ history: LEAD_SAVE })];
    expect(needYouCount(rows, ME)).toBe(2);
    expect(tabCounts(rows, ME)['initial-assessment']).toBe(2);
    expect(needYouLabel(1)).toBe('1 needs you');
    expect(needYouLabel(2)).toBe('2 need you');
  });
});

describe('capability: blocked here and needs help (B3, B7)', () => {
  test('field not ready: named with the clause, not counted; said once drops the clause', () => {
    const r = row();
    const v = view(r, { ...ME, rationaleFieldReady: false });
    expect(v.headline.text).toBe('Recommend Save or Triage (cannot be recorded on this site)');
    expect(v.headline.sentence).toBe('To do: Recommend Save for now or Triage, before the next triage meeting. It cannot be recorded on this site.');
    expect(v.counted).toBe(false);
    expect(v.siteBlocked).toBe(true);
    expect(view(r, { ...ME, rationaleFieldReady: false }, { siteBlockSaidOnce: true }).headline.text).toBe('Recommend Save or Triage');
  });
  test('rollout off for the request: blocked here; admission unreadable: not counted, not blocked', () => {
    expect(view(row({ admission: { status: 'present', value: 'off' } })).siteBlocked).toBe(true);
    const unknown = view(row({ admission: { status: 'present', value: 'cannot-tell' } }));
    expect(unknown.counted).toBe(false);
    expect(unknown.siteBlocked).toBe(false);
    // Never a definite "no" for a read that failed.
    expect(unknown.headline).toMatchObject({ tone: 'help', text: 'Recommend Save or Triage: cannot tell whether it can be recorded here' });
    expect(unknown.headline.sentence).toMatch(/could not be checked\. Reload to try again\.$/);
  });
  test('integrity counts only for the lead holding integrity access; otherwise it says who can act', () => {
    const flagged = { status: 'present', latest: { flagged: true, reviewed: false, provenance: 'automated' } };
    const r = row({ phaseI: 707510005, rationale: { status: 'present' }, integrity: flagged });
    expect(view(r).headline).toMatchObject({ key: 'review-integrity', tone: 'mine' });
    expect(view(r).counted).toBe(true);
    const noAccess = view(r, { ...ME, integrityScreener: false });
    expect(noAccess.headline).toMatchObject({ tone: 'help', text: 'Review the integrity findings: needs someone with integrity access' });
    expect(noAccess.counted).toBe(false);
  });
});

describe('cannot tell, per obligation (B4)', () => {
  test('a failed recommendation read: only the recommendation is unknown; the row stays listed', () => {
    const r = row({ recommendationHistory: { status: 'unavailable' } });
    const v = view(r);
    expect(v.headline).toMatchObject({ kind: 'cannot-tell', text: 'Cannot tell: recommendation' });
    expect(v.counted).toBe(false);
    expect(v.attention).toBe(true);
    expect(matchesPhaseFilters(r, { viewer: ME })).toBe(true);
  });
  test('a failed read of one fact leaves the others standing, named as a tag', () => {
    const v = view(row({ phaseI: 707510005, rationale: { status: 'absent' }, integrity: { status: 'unavailable' } }));
    expect(v.headline).toMatchObject({ key: 'write-rationale', tone: 'mine' });
    expect(v.tags).toEqual([expect.objectContaining({ tone: 'muted', text: 'Cannot tell: integrity screening' })]);
    expect(v.counted).toBe(true);
  });
});

describe('standing chip, band and the recommendation line (B2)', () => {
  test('unscored, not placed: the lead’s recommendation and its date; no duplicate', () => {
    const v = view(row({ history: LEAD_SAVE }));
    expect(v.chip).toEqual({ kind: 'recommendation', label: 'Save for now', tone: 'go' });
    expect(v.lines).toEqual([`Recommended ${shortDate(at(12))}`]);
    expect(v.headline).toMatchObject({ kind: 'waiting', text: 'Waiting for the next meeting' });
  });
  test('unscored, placed Below with a reason; recommendation changed since placed; previous lead', () => {
    const history = {
      status: 'present',
      lead: { value: 'save', reason: null, updatedAt: at(14) },
      previousLead: { value: 'triage', reason: 682090004, updatedAt: at(10) },
    };
    const band = { status: 'present', band: 'below', reason: 682090004, placed: true, recommendationChanged: true };
    const v = view(row({ history, band }));
    expect(v.chip).toEqual({ kind: 'band', label: 'Below: Feasibility', tone: 'out' });
    expect(v.lines).toEqual([
      `Lead PD: Save for now, ${shortDate(at(14))}`,
      'Recommendation changed since placed',
      `Previous lead: Triage: Feasibility, ${shortDate(at(10))}`,
    ]);
  });
  test('Scored shows its band beside it; an unreadable band says so', () => {
    expect(view(row({ phaseI: 100000004, history: LEAD_SAVE, band: { status: 'present', band: 'bubble', reason: null, placed: true, recommendationChanged: false } })))
      .toMatchObject({ chip: { label: 'Scored' }, band: 'Bubble' });
    expect(view(row({ phaseI: 100000004, history: LEAD_SAVE, band: { status: 'unavailable' } })).band).toBe('Band unavailable');
    // Unscored with a failed placement read: not shown as if unplaced.
    const unscored = view(row({ history: LEAD_SAVE, band: { status: 'unavailable' } }));
    expect(unscored.band).toBe('Band unavailable');
  });
  test('Recommended Invite with a rationale waits on the Chairs', () => {
    expect(view(row({ phaseI: 707510005, rationale: { status: 'present' } })).headline)
      .toMatchObject({ kind: 'waiting', text: 'Waiting for the Chairs’ decision' });
  });
});

describe('closed rows and the listed-by-default rule (B14, B15, B11)', () => {
  test('Not Scored with no drop reason stays listed, owes the reason and needs attention', () => {
    const r = row({ phaseI: 100000005 });
    const v = view(r);
    expect(v.chip).toEqual({ kind: 'closed', label: 'Not Scored', tone: 'out' });
    expect(v.headline).toMatchObject({ key: 'record-drop-reason', tone: 'mine' });
    expect(v.attention).toBe(true);
    expect(isClosedRow(r)).toBe(true);
    expect(isHiddenClosedRow(r)).toBe(false);
    expect(matchesPhaseFilters(r, { viewer: ME })).toBe(true);
    expect(matchesShowing(r, 'open')).toBe(true);
    expect(matchesShowing(r, 'not-scored')).toBe(true);
  });
  test('Not Scored with its reason is closed and hidden, its reason on the chip', () => {
    const r = row({ phaseI: 100000005, dropReason: { status: 'present', value: 682090004 } });
    expect(view(r).chip.label).toBe('Not Scored: Feasibility');
    expect(isHiddenClosedRow(r)).toBe(true);
    expect(matchesPhaseFilters(r, { viewer: ME })).toBe(false);
    expect(matchesPhaseFilters(r, { viewer: ME, showClosed: true })).toBe(true);
  });
  test('one of the six closed statuses is closed with its Dynamics label', () => {
    const r = row({ phaseI: 707510004, phaseILabel: 'Incomplete' });
    expect(view(r).chip).toEqual({ kind: 'closed', label: 'Incomplete', tone: 'neutral' });
    expect(isHiddenClosedRow(r)).toBe(true);
  });
  test('any other unmapped status is not recognised: open, named with its raw label, needs attention', () => {
    const r = row({ phaseI: 999999999, phaseILabel: 'Something new' });
    const v = view(r);
    expect(v.chip).toEqual({ kind: 'cannot-tell', label: 'Status not recognised: Something new', tone: 'work' });
    expect(v.headline.text).toBe('Cannot tell: status');
    expect(v.attention).toBe(true);
    expect(isClosedRow(r)).toBe(false);
    expect(matchesPhaseFilters(r, { viewer: ME })).toBe(true);
    // It counts under no standing chip.
    expect(standingCounts([r], ME)).toMatchObject({ 'no-recommendation': 0, 'save-for-now': 0, triage: 0, scored: 0 });
  });
  test('no lead PD: named, needs attention, counted for no one (D88)', () => {
    const r = row({ lead: false });
    const v = view(r);
    expect(v.headline).toMatchObject({ text: 'No lead PD', tone: 'muted' });
    expect(v.attention).toBe(true);
    expect(v.counted).toBe(false);
  });
});

describe('filters share the badge rule (B10, B11)', () => {
  test('"Needs a step" lists exactly the counted rows; "Needs attention" the recovery rows', () => {
    const mine = row();
    const theirs = row({}, { viewerIsLead: false });
    const noLead = row({ lead: false });
    const dropped = row({ phaseI: 100000005 });
    const rows = [mine, theirs, noLead, dropped];
    expect(rows.filter((r) => matchesPhaseFilters(r, { standing: 'needs-step', viewer: ME }))).toEqual([mine, dropped]);
    expect(rows.filter((r) => matchesPhaseFilters(r, { standing: 'needs-attention', viewer: ME }))).toEqual([noLead, dropped]);
    expect(standingCounts(rows, ME)).toMatchObject({ 'needs-step': 2, 'needs-attention': 2 });
    expect(needYouCount(rows, ME)).toBe(2);
  });
});

describe('B5: the Chairs’ recommendation is not a PD step', () => {
  test('never the next step or an earlier-phase note on a later row', () => {
    const later = { j27: { phase: 'peer-review', outcome: 'none', basis: 'full', taskKeys: ['record-chairs-recommendation', 'identify-reviewers'], blockerKeys: [], primaryTask: 'record-chairs-recommendation' } };
    expect(earlierTaskKeys(later)).toEqual([]);
    expect(rowLine(later)).toMatchObject({ kind: 'next', key: 'identify-reviewers' });
  });
});

describe('Codex PR 2 review fixes', () => {
  test('a Not Scored request with no lead names the drop reason it still owes', () => {
    const v = view(row({ phaseI: 100000005, lead: false }));
    const texts = [v.headline?.text, ...v.tags.map((t) => t.text)];
    expect(texts).toContain('Record the drop reason (no lead PD)');
    expect(v.attention).toBe(true);
    expect(v.counted).toBe(false);
  });
  test('"Needs attention" includes every row that shows "Cannot tell"', () => {
    // A known obligation beside an unreadable integrity screening.
    expect(view(row({ phaseI: 707510005, rationale: { status: 'absent' }, integrity: { status: 'unavailable' } })).attention).toBe(true);
    // An unreadable admission (capability cannot tell).
    expect(view(row({ admission: { status: 'present', value: 'cannot-tell' } })).attention).toBe(true);
    // A plain recommendation owed is not attention.
    expect(view(row()).attention).toBe(false);
  });
  test('only a site-wide block is said once; a rehearsal request keeps its clause', () => {
    const rehearsal = row({ phaseI: 707510005, rationale: { status: 'present' }, integrity: { status: 'present', latest: { flagged: true, reviewed: false, provenance: 'automated' } }, integrityRehearsal: { status: 'present', value: true } });
    const v = view(rehearsal, ME, { siteBlockSaidOnce: true });
    expect(v.siteBlocked).toBe(false);
    const integrityTexts = [v.headline?.text, ...v.tags.map((t) => t.text)].filter((t) => /integrity/i.test(t || ''));
    expect(integrityTexts).toHaveLength(1);
    expect(integrityTexts[0]).toMatch(/cannot be recorded on this site/);
  });
  test('with no viewer, "Needs a step" is unavailable, not zero', () => {
    expect(standingCounts([row()], null)['needs-step']).toBeNull();
    expect(standingCounts([row()], ME)['needs-step']).toBe(1);
  });
  test('the degraded note never covers healthy ask rows listed beside degraded rows', () => {
    const degraded = (id) => ({ requestId: id, j27: { phase: 'peer-review', basis: 'degraded', outcome: null, taskKeys: [], blockerKeys: [] } });
    expect(degradedEverywhere([degraded('d1'), degraded('d2')])).toBe(true);
    expect(degradedEverywhere([degraded('d1'), degraded('d2'), row()])).toBe(false);
  });
});

describe('chip colour (owner, 2026-12-09)', () => {
  test('green moving on, red out or done, yellow needs work or undecided, grey otherwise', () => {
    const tone = (over) => view(row(over)).chip.tone;
    expect(tone({})).toBe('work'); // No recommendation yet
    expect(tone({ history: LEAD_SAVE })).toBe('go');
    expect(tone({ history: { status: 'present', lead: { value: 'triage', reason: 682090004, updatedAt: at(12) }, previousLead: null } })).toBe('out');
    const placed = (band) => ({ history: LEAD_SAVE, band: { status: 'present', band, reason: null, placed: true, recommendationChanged: false } });
    expect(tone(placed('above'))).toBe('go');
    expect(tone(placed('bubble'))).toBe('work');
    expect(tone(placed('below'))).toBe('out');
    expect(tone({ phaseI: 100000004, history: LEAD_SAVE })).toBe('go'); // Scored
    expect(view(row({ phaseI: 100000004, ...placed('bubble') })).bandTone).toBe('work');
    expect(tone({ phaseI: 707510005, rationale: { status: 'present' } })).toBe('go'); // Recommended Invite
    expect(tone({ phaseI: 100000005, dropReason: { status: 'present', value: 682090004 } })).toBe('out'); // Not Scored
  });
  test('a recommendation that is blocked here keeps its line', () => {
    const v = view(row(), { ...ME, rationaleFieldReady: false });
    expect(v.headline.text).toBe('Recommend Save or Triage (cannot be recorded on this site)');
  });
  test('the other tabs: reviewer stage, timing, review and outcomes', () => {
    expect(chipToneKey({ kind: 'reviewer-stage', key: 'find' })).toBe('work');
    expect(chipToneKey({ kind: 'reviewer-stage', key: 'done' })).toBe('go');
    expect(chipToneKey({ kind: 'timing', key: 'not-scheduled' })).toBe('work');
    expect(chipToneKey({ kind: 'timing', key: 'before' })).toBe('go');
    expect(chipToneKey({ kind: 'review', key: 'board-draft' })).toBe('work');
    expect(chipToneKey({ kind: 'closed', key: 'decided-award' })).toBe('go');
    expect(chipToneKey({ kind: 'closed', key: 'not-invited' })).toBe('out');
    expect(chipToneKey({ kind: 'closed', key: 'withdrawn' })).toBe('neutral');
    expect(chipToneKey({ kind: 'phase', key: 'peer-review' })).toBe('neutral');
  });
});
