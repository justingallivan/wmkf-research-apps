/**
 * Minimal read-only strip for J27 Research requests (step E): the derived
 * phase, the next-step line, and the blockers that touch a task of the model.
 * The next-step line is the cycle list's rule (`rowLine`), so a request reads
 * the same in both places: a wait on the Chairs is said as a wait, and an
 * optional task never leads. The idle sentence waits for a full basis.
 * It renders only what the resolve DTO and the page's existing reads provide;
 * it fetches nothing and gates nothing. Label maps are pinned to the read
 * model's vocabularies in tests/unit/j27-page-stage.test.js.
 */
import { J27_BLOCKERS, J27_OUTCOMES, J27_PHASES, J27_TASKS } from '../../../lib/services/workbench/j27-read-model';

import { J27_ASK_WAITING_LABEL, J27_BLOCKER_LABEL, J27_DEGRADED_NOTE, J27_OUTCOME_LABEL, J27_PHASE_LABEL, J27_TASK_LABEL } from '../../config/j27Labels';
import { earlierTaskKeys, rowLine } from '../../utils/j27CycleRows';
import { J27_CHIP_TONE_CLASS, j27AskRowView } from '../../utils/j27AskView';

const ASK_SENTENCE_TONE = { mine: 'font-medium text-amber-900', help: 'font-medium text-amber-900', muted: 'text-gray-600', neutral: 'font-medium text-gray-900' };

// Critique plan Stage 6 (first screen): the section of a phase tab where a step is done.
// Steps not listed open their phase tab's first section.
const ASK_SECTION = {
  recommend: 'proposal',
  'write-rationale': 'proposal',
  'record-drop-reason': 'proposal',
  'review-integrity': 'integrity',
};

const STEP_SECTION = {
  'review-integrity': 'integrity',
  'identify-reviewers': 'panel',
  'send-invitations': 'panel',
  'read-reports': 'reports',
};

/** The tab (and section) where a J27 task is done, or null for a key that is not a task. */
export function stepTarget(taskKey) {
  const task = J27_TASKS.find((item) => item.key === taskKey);
  return task ? { tab: task.phase, section: STEP_SECTION[taskKey] || null } : null;
}

/**
 * The strip's frame. White, so it is the page's focal point on the gray canvas; an amber
 * left edge when the step counts as the viewer's, by the list rows' rule (J27RequestList
 * `owed`). An inset shadow, as on the rows, so the edge follows the rounded corner.
 */
function StripFrame({ owed, children, action }) {
  return (
    <section aria-label="Where this request stands"
      className={`mb-6 flex flex-col gap-3 rounded-xl border border-gray-200 bg-white px-5 py-4 text-sm text-gray-700 sm:flex-row sm:items-center sm:justify-between sm:gap-6 ${owed ? 'shadow-[inset_4px_0_0_theme(colors.amber.400)]' : ''}`}>
      <div className="min-w-0 space-y-1.5">{children}</div>
      {action}
    </section>
  );
}

function StepButton({ target, currentTab, currentSection, onOpenStep }) {
  if (!target || !onOpenStep) return null;
  if (target.tab === currentTab && (!target.section || target.section === currentSection)) return null;
  return (
    <button type="button" onClick={() => onOpenStep(target.tab, target.section || undefined)}
      className="shrink-0 self-start rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2 sm:self-center">
      {currentTab === 'peer-review' && target.tab === currentTab && target.section === 'panel'
        ? 'Open reviewer panel'
        : 'Open ' + (J27_PHASE_LABEL[target.tab] || target.tab)}
    </button>
  );
}

function PhaseHeading({ stage, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <h2 className="text-lg font-semibold text-gray-900">{J27_PHASE_LABEL[stage.phase] || stage.phase}</h2>
      {children}
    </div>
  );
}

// Labels live in shared/config/j27Labels.js; re-exported under their original names.
export { J27_PHASE_LABEL, J27_TASK_LABEL, J27_BLOCKER_LABEL, J27_OUTCOME_LABEL };
export { J27_OUTCOMES };

const BASIS_NOTE = {
  partial: 'More detail appears as you open tabs.',
  degraded: J27_DEGRADED_NOTE,
};

/**
 * Blockers that touch a task of the current phase or an earlier one. A blocker on a
 * later phase's task is not yet news; presentation-only blockers wait for step I.
 */
export function visibleBlockerKeys(blockerKeys, phase = null) {
  const phaseIndex = J27_PHASES.indexOf(phase);
  const reachable = new Set(J27_TASKS
    .filter((task) => phaseIndex < 0 || J27_PHASES.indexOf(task.phase) <= phaseIndex)
    .map((task) => task.key));
  return (blockerKeys || []).filter((key) => (J27_BLOCKERS[key] || []).some((op) => reachable.has(op)));
}

/**
 * True when, beside the Initial Assessment recommendation card, the strip would only
 * repeat it (critique 2026-12-11): a recommendation chip with no meeting band, no other
 * open step, no blocker, at most the recommendation date or the lead's recommendation,
 * and a headline that is either nothing, the wait for the next triage meeting, or the
 * viewer's own "recommend" step (the card says what to do). Anything else keeps the strip.
 */
export function stripRepeatsRecommendation(askView, { blockers = [], basis = null } = {}) {
  if (!askView || askView.chip?.kind !== 'recommendation' || askView.band) return false;
  if (askView.tags.length > 0 || blockers.length > 0 || basis === 'degraded') return false;
  if (!askView.lines.every((line) => /^(Recommended |Lead PD: )/.test(line))) return false;
  const headline = askView.headline;
  return !headline
    || (headline.kind === 'waiting' && headline.text === J27_ASK_WAITING_LABEL['triage-meeting'])
    || (headline.kind === 'owed' && headline.key === 'recommend' && headline.tone === 'mine');
}

/**
 * @param {object} props
 * @param {object} props.stage        the page stage (deriveJ27PageStage), with `ask` in Initial Assessment
 * @param {object|null} [props.viewer] the resolve response's viewer, validated (validJ27Viewer)
 * @param {boolean} [props.viewerIsLead]
 * @param {string|null} [props.leadName] the lead PD's name, for "Waiting on … (lead PD)"
 * @param {function|null} [props.onOpenStep] (tab, section) => void; the page's selectTab, phase layout only
 * @param {string|null} [props.currentTab] the open phase tab, so the button never points at it
 * @param {string|null} [props.currentSection]
 * @param {boolean} [props.besideRecommendation] the recommendation card is on screen; hide what it repeats
 */
export default function J27StageStrip({ stage, viewer = null, viewerIsLead = false, leadName = null,
  canOpenIntegrity = false, onOpenStep = null, currentTab = null, currentSection = null, besideRecommendation = false }) {
  if (!stage || stage.phase === 'unclassified') return null;
  const blockers = visibleBlockerKeys(stage.blockerKeys, stage.phase);
  const note = BASIS_NOTE[stage.basis];
  // Ask model PR 2: an Initial Assessment request reads as it does on the list, in full sentences.
  const askView = j27AskRowView({ j27: stage, viewerIsLead, programDirector: leadName }, viewer, { keepRepeated: true });
  if (askView && besideRecommendation && stripRepeatsRecommendation(askView, { blockers, basis: stage.basis })) return null;
  if (askView) {
    const askKey = askView.headline?.key;
    const section = ASK_SECTION[askKey];
    const actionable = section && onOpenStep && (section !== 'integrity' || canOpenIntegrity);
    return (
      <StripFrame owed={askView.counted === true}
        action={<StepButton target={!section && askKey ? stepTarget(askKey) : null} currentTab={currentTab} currentSection={currentSection} onOpenStep={onOpenStep} />}>
        <PhaseHeading stage={stage}>
          <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${J27_CHIP_TONE_CLASS[askView.chip.tone] || J27_CHIP_TONE_CLASS.neutral}`}>{askView.chip.label}</span>
          {askView.band && <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${J27_CHIP_TONE_CLASS[askView.bandTone] || J27_CHIP_TONE_CLASS.neutral}`}>{askView.band}</span>}
        </PhaseHeading>
        {askView.headline?.sentence && (
          <p className={`text-base ${ASK_SENTENCE_TONE[askView.headline.tone] || ASK_SENTENCE_TONE.muted}`}>
            {actionable ? <button type="button" className="text-left underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-blue-600"
              onClick={() => onOpenStep('initial-assessment', section, askKey)}>{askView.headline.sentence}</button>
              : askView.headline.sentence}
          </p>
        )}
        {note && <p className="text-gray-500">{note}</p>}
        {askView.lines.length > 0 && <p className="text-gray-600">{askView.lines.join('. ')}.</p>}
        {askView.tags.length > 0 && (
          <p className="text-gray-600">Also open: {askView.tags.map((tag) => tag.text).join('; ')}</p>
        )}
        {blockers.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-gray-700">
            {blockers.map((key) => <li key={key}>{J27_BLOCKER_LABEL[key] || key}</li>)}
          </ul>
        )}
      </StripFrame>
    );
  }
  const computed = stage.phase === 'decided' ? { kind: 'none' } : rowLine({ j27: stage });
  // The list always has reviewer counts; the page gets them, and the later-phase
  // facts, only as tabs load. "Nothing is waiting" is said only once every fact
  // behind it is in; until then the basis note stands alone.
  // The Scored "waiting for the triage meeting" line makes the same claim as idle (nothing owed).
  const claimsNothingOwed = computed.kind === 'idle' || computed.key === 'triage-meeting-pending';
  const line = claimsNothingOwed && stage.basis !== 'full' ? { kind: 'none' } : computed;
  // Owner decision (2026-11-11): an earlier phase's open task is a smaller note, not "Next".
  const earlier = earlierTaskKeys({ j27: stage });
  return (
    <StripFrame owed={line.kind === 'next'}
      action={line.kind === 'next' ? <StepButton target={stepTarget(line.key)} currentTab={currentTab} currentSection={currentSection} onOpenStep={onOpenStep} /> : null}>
      <PhaseHeading stage={stage}>
        {stage.outcome && stage.outcome !== 'none' && J27_OUTCOME_LABEL[stage.outcome] && (
          <span className="rounded-md bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-800">{J27_OUTCOME_LABEL[stage.outcome]}</span>
        )}
      </PhaseHeading>
      {line.kind === 'next' ? (
        <p className="text-base font-medium text-gray-900">Next: {line.text}{line.note && <span className="font-normal text-gray-600"> · {line.note}</span>}</p>
      ) : line.kind === 'none' ? null : (
        <p className="text-base text-gray-600">{line.text}</p>
      )}
      {note && <p className="text-gray-500">{note}</p>}
      {earlier.length > 0 && (
        <p className="text-gray-600">
          Still open from an earlier phase: {earlier.map((key) => J27_TASK_LABEL[key] || key).join(', ')}
        </p>
      )}
      {blockers.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-gray-700">
          {blockers.map((key) => <li key={key}>{J27_BLOCKER_LABEL[key] || key}</li>)}
        </ul>
      )}
    </StripFrame>
  );
}
