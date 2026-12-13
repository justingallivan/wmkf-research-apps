/**
 * Layout v2 frame for a J27 request (docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md):
 * one status line under the title, the same on every tab, and the strip's remaining facts
 * below the tabs. It reads exactly what J27StageStrip reads (the page stage, the ask view,
 * the list's next-step rule) and fetches nothing; v1 keeps J27StageStrip unchanged.
 *
 * Where each J27StageStrip element goes in v2 (PR 1):
 *   phase heading (h2)           the active tab names the phase; the Overview button names it too
 *   ask chip, meeting band       status line, chips
 *   ask headline sentence        status line, sentence; plain text since PR 3 (owner 2026-12-12)
 *   later-phase "Next: …" line   status line, sentence
 *   outcome chip                 status line, chip
 *   "Open <phase>" step button   status line, one "Open <phase> →" button on Overview only: the
 *                                current phase, or Initial Assessment for an Initial Assessment ask;
 *                                it opens (and focuses) the step's section, as the sentence link did
 *   amber owed edge              dropped: the sentence's tone says it is the viewer's
 *   basis note, ask lines,       J27StatusDetails below the tabs, until PRs 2–3 give them homes
 *   "Also open", earlier-phase
 *   tasks, blockers
 */
import { J27_BLOCKER_LABEL, J27_DEGRADED_NOTE, J27_OUTCOME_LABEL, J27_PHASE_LABEL, J27_TASK_LABEL } from '../../config/j27Labels';
import { earlierTaskKeys, rowLine } from '../../utils/j27CycleRows';
import { J27_CHIP_TONE_CLASS, j27AskRowView } from '../../utils/j27AskView';
import { Button } from '../Layout';
import { stepTarget, stripRepeatsRecommendation, visibleBlockerKeys } from './J27StageStrip';

const SENTENCE_TONE = { mine: 'font-medium text-amber-900', help: 'font-medium text-amber-900', muted: 'text-gray-600', neutral: 'font-medium text-gray-900' };
const ASK_SECTION = { recommend: 'proposal', 'write-rationale': 'proposal', 'record-drop-reason': 'proposal', 'review-integrity': 'integrity' };
const BASIS_NOTE = { partial: 'More detail appears as you open tabs.', degraded: J27_DEGRADED_NOTE };
const WORKSPACE_PHASES = new Set(['initial-assessment', 'peer-review', 'deliberations', 'final-assessment']);

/** Pure: what the v2 frame and details say for a page stage. Null for no stage or an unclassified one. */
export function j27StatusModel({ stage, viewer = null, viewerIsLead = false, leadName = null }) {
  if (!stage || stage.phase === 'unclassified') return null;
  const blockers = visibleBlockerKeys(stage.blockerKeys, stage.phase);
  const note = BASIS_NOTE[stage.basis] || null;
  const workspace = WORKSPACE_PHASES.has(stage.phase) ? stage.phase : null;
  const askView = j27AskRowView({ j27: stage, viewerIsLead, programDirector: leadName }, viewer, { keepRepeated: true });
  // The section of the current phase where the next step is done, as v1's step button opened it.
  const openSection = (target) => (target && target.tab === workspace ? target.section : null);
  if (askView) {
    const askKey = askView.headline?.key;
    return {
      // The sentence only reports (owner 2026-12-12), so the Overview button opens the asked
      // step. An Initial Assessment ask (recommend, rationale, drop reason, integrity) is done on
      // that tab even after the request has moved on, so the button goes there.
      askView, workspace, blockers,
      ...(ASK_SECTION[askKey]
        ? { buttonTab: 'initial-assessment', openSection: ASK_SECTION[askKey], focusKey: askKey }
        : { buttonTab: workspace, openSection: openSection(askKey ? stepTarget(askKey) : null), focusKey: null }), note, basis: stage.basis,
      chips: [{ label: askView.chip.label, tone: askView.chip.tone },
        ...(askView.band ? [{ label: askView.band, tone: askView.bandTone }] : [])],
      sentence: askView.headline?.sentence ? { text: askView.headline.sentence, tone: askView.headline.tone, askKey: askView.headline.key } : null,
      details: [...askView.lines.length ? [`${askView.lines.join('. ')}.`] : [],
        ...askView.tags.length ? [`Also open: ${askView.tags.map((tag) => tag.text).join('; ')}`] : []],
    };
  }
  const computed = stage.phase === 'decided' ? { kind: 'none' } : rowLine({ j27: stage });
  // As J27StageStrip: "nothing is waiting" is said only once every fact behind it is in.
  const claimsNothingOwed = computed.kind === 'idle' || computed.key === 'triage-meeting-pending';
  const line = claimsNothingOwed && stage.basis !== 'full' ? { kind: 'none' } : computed;
  const earlier = earlierTaskKeys({ j27: stage });
  const outcome = stage.outcome && stage.outcome !== 'none' ? J27_OUTCOME_LABEL[stage.outcome] : null;
  return {
    askView: null, workspace, buttonTab: workspace, openSection: openSection(line.kind === 'next' ? stepTarget(line.key) : null), blockers, note, basis: stage.basis,
    chips: [{ label: J27_PHASE_LABEL[stage.phase] || stage.phase, tone: 'neutral' }, ...(outcome ? [{ label: outcome, tone: 'neutral' }] : [])],
    sentence: line.kind === 'next' ? { text: `Next: ${line.text}${line.note ? ` · ${line.note}` : ''}`, tone: 'neutral' }
      : line.kind === 'none' ? null : { text: line.text, tone: 'muted' },
    details: earlier.length ? [`Still open from an earlier phase: ${earlier.map((key) => J27_TASK_LABEL[key] || key).join(', ')}`] : [],
  };
}

/**
 * The status line: chips, one sentence and "Open <current phase> →". The button's slot is on
 * every tab and outside the wrapping text, so the text wraps the same way everywhere and the
 * tabs below never move; off Overview the button is invisible and out of the tab order. Its
 * height is reserved (min-h-9, the small button's height). `model` null while the request
 * loads: an empty reserved row.
 */
export function J27StatusLine({ model, currentTab = null, onOpenStep = null, canOpenIntegrity = false }) {
  const sentence = model?.sentence;
  // Integrity opens only for those who can use it; others land on the phase.
  const section = model?.openSection === 'integrity' && !canOpenIntegrity ? null : model?.openSection;
  const openHere = currentTab === 'overview' && Boolean(onOpenStep);
  return (
    <div aria-label="Where this request stands" role="group" data-testid="j27-status-line"
      className="mt-3 flex min-h-9 items-center gap-4 text-sm">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        {model?.chips.map((chip) => (
          <span key={chip.label} className={`rounded-md px-2 py-0.5 text-xs font-semibold ${J27_CHIP_TONE_CLASS[chip.tone] || J27_CHIP_TONE_CLASS.neutral}`}>{chip.label}</span>
        ))}
        {sentence && (
          <p className={`min-w-0 ${SENTENCE_TONE[sentence.tone] || SENTENCE_TONE.muted}`}>
            {sentence.text}
          </p>
        )}
      </div>
      {model?.buttonTab && (
        <Button type="button" size="sm" className={openHere ? 'shrink-0' : 'shrink-0 invisible'}
          aria-hidden={openHere ? undefined : 'true'} tabIndex={openHere ? undefined : -1}
          onClick={openHere ? () => onOpenStep(model.buttonTab, section || undefined, section ? model.focusKey || undefined : undefined) : undefined}>
          Open {J27_PHASE_LABEL[model.buttonTab]} →
        </Button>
      )}
    </div>
  );
}

/**
 * The strip's other facts, below the tabs. Beside the Initial Assessment recommendation card
 * the same rule as v1 hides what the card already says.
 */
export function J27StatusDetails({ model, besideRecommendation = false }) {
  if (!model) return null;
  if (besideRecommendation && model.askView && stripRepeatsRecommendation(model.askView, { blockers: model.blockers, basis: model.basis })) return null;
  if (!model.note && model.details.length === 0 && model.blockers.length === 0) return null;
  return (
    <section aria-label="More about where this request stands" className="mb-6 space-y-1 text-sm text-gray-600">
      {model.note && <p className="text-gray-500">{model.note}</p>}
      {model.details.map((text) => <p key={text}>{text}</p>)}
      {model.blockers.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-gray-700">
          {model.blockers.map((key) => <li key={key}>{J27_BLOCKER_LABEL[key] || key}</li>)}
        </ul>
      )}
    </section>
  );
}
