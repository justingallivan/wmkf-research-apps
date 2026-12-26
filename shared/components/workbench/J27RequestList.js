/**
 * The J27 Research cycle page's request list: one row shape on every request
 * tab (design brief docs/plans/J27_CYCLE_PAGE_DESIGN_BRIEF_2026-11-09.md).
 * Left: who the request is (number and title / institution, PI and PD).
 * Right: where it stands (chip) and what is next (one line).
 *
 * Read-only. The shell loads the rows once (useJ27CycleRows) and owns every
 * filter in the URL; this component filters and renders. Chip, line, filters
 * and counts are decided in shared/utils/j27CycleRows.js.
 */
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Card } from '../Layout';
import ScopeSegment from './ScopeSegment';
import { TOOLBAR_CONTROL_HEIGHT_CLASS, TOOLBAR_SELECT_CLASS } from '../ToolbarSelect';
import { useUrlMirroredInput } from './useUrlMirroredInput';
import { WORKBENCH_SEARCH_MAX, withListSearch } from './workbench-location';
import { J27ReviewProgress, ReviewProgressKey } from './J27ReviewProgress';
import ReviewerStatusIndicator from './ReviewerStatusIndicator';
import { isTestRequestRow } from '../../utils/useShowTestRequests';
import { useRequestListGrouping } from '../../utils/useRequestListGrouping';
import { useOpenedRequests } from '../../utils/useOpenedRequests';
import { awaitingRecommendation, newListSnapshotId, saveListSnapshot } from '../../utils/listSnapshots';
import {
  J27_ASK_BLOCKED_LIST_NOTE, J27_ASK_FILTER_LABEL, J27_DEGRADED_LIST_NOTE, J27_PHASE_LABEL, J27_STANDING_LABEL,
  J27_NEEDS_STEP_UNAVAILABLE, J27_BAND_UNKNOWN_LABEL,
} from '../../config/j27Labels';
import {
  J27_ASK_FILTER_KEYS, J27_SHOWING_KEYS, J27_SHOWING_LABEL, J27_STANDING_KEYS, degradedEverywhere, isHiddenClosedRow, matchesPhaseFilters,
  chipToneKey, groupByDiscipline, groupByInstitution, groupByProgramDirector, groupByRecommendation, recommendationStatus, matchesSearch, matchesShowing, rowChip, rowLine, rowNotes, rowsForTab, standingCounts, personalStepBreakdown,
} from '../../utils/j27CycleRows';
import { J27_CHIP_TONE_CLASS, j27AskRowView } from '../../utils/j27AskView';

// Chip colour on every tab (owner, 2026-12-09): green moving on, red out or done,
// yellow needs work or undecided, grey otherwise (j27AskView J27_CHIP_TONE_CLASS).
const toneClass = (key) => J27_CHIP_TONE_CLASS[key] || J27_CHIP_TONE_CLASS.neutral;
const chipTone = (chip) => toneClass(chipToneKey(chip));

const PHASES_WITH_A_PAGE_TAB = new Set(['initial-assessment', 'peer-review', 'deliberations', 'final-assessment']);

/**
 * The request page: on its Overview when this browser has not opened it before
 * (`opened` is the set from useOpenedRequests), otherwise on its current phase.
 * With no usable set (`null`), the phase, as before (first-visit plan 2.3).
 *
 * In v2 omit tab so the destination can resume the latest visit, even
 * when the list has stayed open in another window.
 */
export function j27RequestHref(row, opened = null, back = '', list = '', landing = null, explicitTab = null) {
  const params = new URLSearchParams();
  const unseen = opened instanceof Set && !opened.has(String(row.requestId || '').trim().toLowerCase());
  const phaseTab = PHASES_WITH_A_PAGE_TAB.has(row.j27?.phase) ? row.j27.phase : null;
  // Explicit Overview, so the page keeps its loading card and Retry (plan 2.3).
  if (explicitTab) params.set('tab', explicitTab);
  else if (landing !== 'resume') {
    if (unseen) params.set('tab', 'overview');
    else if (phaseTab) params.set('tab', phaseTab);
  }
  if (row.requestNumber) params.set('n', row.requestNumber);
  // The list's own query, so the request page's Back returns here (workbenchBackHref).
  if (back) params.set('back', back);
  // The order this list showed, so the request page can offer Next (critique Stage 2).
  if (list) params.set('list', list);
  const query = params.toString();
  return `/workbench/${row.requestId}${query ? `?${query}` : ''}`;
}

// Peer Review rows add reviewer progress at the right, as on today's Request
// list; no other tab shows it (owner, 2026-11-09).
const ROW_GRID = 'lg:grid-cols-[minmax(0,1fr)_19rem]';
const ROW_GRID_WITH_REVIEWERS = 'lg:grid-cols-[minmax(0,1fr)_16rem_16rem]';

// Ask model PR 2 (B6): your own work amber; other people's muted, with their name.
const ASK_HEADLINE_TONE = {
  mine: 'font-medium text-amber-900',
  help: 'text-amber-900',
  muted: 'text-gray-600',
  neutral: 'text-gray-900',
};
const ASK_TAG_TONE = {
  mine: 'bg-amber-50 text-amber-900',
  help: 'bg-amber-50 text-amber-900',
};

/** The right column of an Initial Assessment row (ask model PR 2, B1-B4). */
function AskColumn({ view }) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`inline-flex max-w-full items-center break-words rounded-md px-2 py-0.5 text-xs font-semibold ${toneClass(view.chip.tone)}`}>
          {view.chip.label}
        </span>
        {view.band && (
          <span className={`inline-flex max-w-full items-center break-words rounded-md px-2 py-0.5 text-xs font-semibold ${toneClass(view.bandTone)}`}>
            {view.band}
          </span>
        )}
      </div>
      {view.headline?.text && (
        <p className={`mt-0.5 text-sm ${ASK_HEADLINE_TONE[view.headline.tone] || ASK_HEADLINE_TONE.muted}`}>{view.headline.text}</p>
      )}
      {view.lines.length > 0 && <div className="flex flex-wrap gap-x-2 text-xs text-gray-600">
        {view.lines.map(text => <span key={text}>{text}</span>)}
      </div>}
      {view.tags.length > 0 && (
        <ul className="mt-1 flex flex-wrap gap-1.5">
          {view.tags.map((tag) => (
            <li key={tag.text} className={`rounded-md px-1.5 py-0.5 text-xs font-medium ${ASK_TAG_TONE[tag.tone] || 'bg-gray-100 text-gray-700'}`}>{tag.text}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function RequestRow({ row, reload, showReviewers, showSlots, suppressDegraded, view, opened = null, back = '', list = '', landing = null }) {
  const chip = view ? null : rowChip(row);
  // Keep actual tasks and the shortfall cue. The coarse "Sufficient coverage"
  // or "In review" label can disagree with live commitments after release.
  const hideStage = showSlots && chip?.kind === 'reviewer-stage' && ['done', 'review'].includes(chip.key);
  const line = view ? { kind: 'none' } : rowLine(row);
  const notes = rowNotes(row, { suppressDegraded });
  // Phase-list plan part B.1: an amber left edge when the row counts in its tab's amber
  // badge (tabCounts): the viewer's own step on Initial Assessment, a "Next:" line elsewhere.
  // An inset shadow, not a border: the list's divide-gray-200 would recolour a border.
  const owed = view ? view.counted === true : line.kind === 'next';
  // B8 (phase-list plan part C, owner 2026-12-08): PI and PD on one line as labelled
  // fields spaced apart, never with a separator character (supersedes 2026-12-05).
  const people = [
    row.projectLeader && `PI: ${row.projectLeader}`,
    row.programDirector && `PD: ${row.programDirector}`,
  ].filter(Boolean);
  return (
    <li className={`relative grid grid-cols-1 gap-x-5 gap-y-2 px-3 py-2 transition-colors ${owed ? 'shadow-[inset_4px_0_0_theme(colors.amber.400)]' : ''} hover:bg-gray-50 focus-within:bg-gray-50 lg:items-start ${showReviewers ? ROW_GRID_WITH_REVIEWERS : ROW_GRID}`}>
      <div className="min-w-0">
        <div className="flex min-w-0 items-baseline gap-2">
          {/* Stretched link: the whole row opens the request, and it is a real
              link (new tab, copy address). */}
          <Link
            href={j27RequestHref(row, opened, back, list, landing)}
            data-request-row={row.requestId}
            aria-label={`${isTestRequestRow(row) ? 'Test request: ' : ''}#${row.requestNumber} ${row.title || 'Untitled request'}`}
            className="shrink-0 text-sm font-semibold tabular-nums text-gray-900 after:absolute after:inset-0 after:content-[''] focus:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-gray-500"
          >
            #{row.requestNumber}
          </Link>
          {isTestRequestRow(row) && (
            <span aria-hidden="true" className="shrink-0 rounded bg-violet-100 px-1.5 py-0.5 text-xs font-bold text-violet-900">TEST</span>
          )}
          <span className="min-w-0 break-words text-sm font-semibold text-gray-900 md:truncate" title={row.title || undefined}>
            {row.title || 'Untitled request'}
          </span>
        </div>
        <div className="mt-1 flex min-w-0 flex-wrap gap-x-4 text-xs text-gray-500">
          {row.institution && <span className="min-w-0 truncate" title={row.institution}>{row.institution}</span>}
          {people.map((person) => <span key={person.slice(0, 3)} className="min-w-0 truncate" title={person}>{person}</span>)}
        </div>
      </div>
      <div className="min-w-0">
        {view && <AskColumn view={view} />}
        {chip && !hideStage && (
          <span className={`inline-flex max-w-full items-center break-words rounded-md px-2 py-0.5 text-xs font-semibold ${chipTone(chip)}`}>
            {chip.label}
          </span>
        )}
        {line.kind === 'next' && <p className="mt-0.5 text-sm text-gray-900">Next: {line.text}</p>}
        {line.kind === 'next' && line.note && <p className="text-sm text-gray-600">{line.note}</p>}
        {line.kind === 'wait' && <p className="mt-0.5 text-sm text-gray-600">{line.text}</p>}
        {line.kind === 'idle' && !showSlots && <p className="mt-0.5 text-sm text-gray-500">{line.text}</p>}
        {notes.map((note) => (
          <p key={note.key ? `${note.kind}-${note.key}` : note.kind} className={`mt-0.5 text-xs ${note.kind === 'outstanding' || note.kind === 'earlier' ? 'font-medium text-amber-800' : 'text-gray-500'}`}>{note.text}</p>
        ))}
      </div>
      {showReviewers && (
        <div className="lg:[&>div]:items-end">
          {showSlots
            ? <J27ReviewProgress reportsHref={j27RequestHref(row, null, back, list, null, 'reviews')}
                trackHref={j27RequestHref(row, null, back, list, null, 'reviewers') + '&sub=track'}
                signals={row.reviewSignals} retry={reload} reviewers={row.reviewers} requestNumber={row.requestNumber} />
            : <ReviewerStatusIndicator reviewers={row.reviewers} />}
        </div>
      )}
    </li>
  );
}

export function PlaceholderRows() {
  return (
    <ul aria-hidden="true" className="divide-y divide-gray-200 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      {[0, 1, 2, 3, 4].map((index) => (
        <li key={index} className="grid grid-cols-1 gap-x-5 gap-y-2 px-4 py-2.5 lg:grid-cols-[minmax(0,1fr)_19rem]">
          <div className="space-y-2">
            <div className="h-4 w-4/5 rounded bg-gray-100" />
            <div className="h-3 w-1/3 rounded bg-gray-100" />
          </div>
          <div className="space-y-2">
            <div className="h-5 w-28 rounded-md bg-gray-100" />
            <div className="h-4 w-3/5 rounded bg-gray-100" />
          </div>
        </li>
      ))}
    </ul>
  );
}

const EMPTY_PHASE = {
  'initial-assessment': 'No requests are in Initial Assessment. A request arrives here when it is marked ready for review.',
  'peer-review': 'No requests are in Peer Review yet. A request arrives here once the Chairs’ outcome is recorded as Invited.',
  deliberations: 'No requests are in Deliberations yet. A request arrives here once its research presentation is on the calendar.',
  'final-assessment': 'No requests are in Final Assessment yet. A request arrives here once its Draft Writeup is shared for review.',
};

/**
 * @param {object} props
 * @param {'requests'|'initial-assessment'|'peer-review'|'deliberations'|'final-assessment'} props.tab
 * @param {{rows: Array, hasSnapshot: boolean, loading: boolean, error: string|null, reload: Function}} props.rowsState
 * @param {boolean} props.loadingCycles   the shell is still resolving the cycle
 * @param {'my'|'all'} props.scope        the scope in effect
 * @param {number} [props.myCount]
 * @param {Function} props.onScopeChange
 * @param {string} props.search           Current list
 * @param {Function} props.onSearchChange
 * @param {string} props.showing          All requests only
 * @param {Function} props.onShowingChange
 * @param {boolean} props.showClosed      phase tabs only
 * @param {Function} props.onShowClosedChange
 * @param {string} props.standing         Initial Assessment only; '' = all
 * @param {Function} props.onStandingChange
 * @param {React.ReactNode} [props.leading] section switch, first in the control row
 * @param {string} [props.meetingHref]    Initial Assessment only: the triage meeting, shown as the view's main action
 * @param {boolean} [props.showTestRequests] test requests are listed (hidden by default)
 * @param {Function} [props.onShowTestRequestsChange]
 */
/**
 * The triage meeting as the Initial Assessment view's main action (owner review,
 * 2026-12-06: the meeting was hard to find). No counts: the list's standing
 * counts are scoped, include test requests and skip Scored rows, so they would
 * not match the meeting's own (Codex review, 2026-12-06).
 */
function TriageMeetingButton({ href }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className="ml-auto inline-flex min-h-12 items-center rounded-xl bg-gray-900 px-2 text-xs sm:px-4 sm:text-sm font-semibold text-white hover:bg-gray-700 focus-visible:ring-2 focus-visible:ring-blue-600">
      Open triage meeting
    </a>
  );
}

function GeographyPill({ rows, label, tone, onOpen }) {
  const east = rows.filter(row => row.institutionGeography === 'East').length;
  const west = rows.filter(row => row.institutionGeography === 'West').length;
  const unknown = rows.length - east - west;
  return (
    <ListDisclosure label={label} pillClass={`rounded-full border px-2.5 py-1 font-semibold hover:border-gray-600 focus-visible:ring-2 focus-visible:ring-blue-600 ${tone}`}>
      <p className="mb-2 font-semibold">East / West</p>
      {rows.length === 0 ? <p>No proposals</p> : (
        <dl className="space-y-1 tabular-nums">
          {[['East', east], ['West', west], ['Unknown', unknown]].map(([name, count]) => (
            name === 'Unknown' && !count ? null : (
              <div key={name} className="flex justify-between">
                <dt>{name}</dt>
                <dd>{count} ({Math.round(100 * count / rows.length)}%)</dd>
              </div>
            )
          ))}
        </dl>
      )}
      {onOpen && <button type="button" className="mt-3 font-medium text-indigo-700 underline" onClick={onOpen}>Open tasks</button>}
    </ListDisclosure>
  );
}

// Non-modal disclosure: ordinary buttons and form controls keep their native keyboard behavior.
function ListDisclosure({ label, description, active, alignRight = false, pillClass, children }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const trigger = useRef(null);
  const stateId = useId();
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    const dismiss = event => {
      if (!root.current?.contains(event.target)) setOpen(false);
    };
    // A pointer click can open the disclosure without focusing its trigger.
    const escape = event => { if (event.key === 'Escape') close(); };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);
  return (
    <div ref={root} className={pillClass ? 'sm:relative' : alignRight ? 'ml-auto max-w-full' : 'max-w-full'}>
      {alignRight && active && <span id={stateId} hidden>{label}</span>}
      <button ref={trigger} type="button" aria-expanded={open}
        aria-label={alignRight ? 'View options' : undefined}
        aria-describedby={alignRight && active ? stateId : description}
        aria-current={!alignRight && active ? 'true' : undefined} onClick={() => setOpen(!open)}
        className={pillClass || `inline-flex max-w-full items-center gap-2 border px-3 py-1.5 text-sm font-semibold hover:border-gray-500 focus-visible:ring-2 focus-visible:ring-blue-600 ${alignRight ? 'rounded-lg' : 'rounded-full'} ${active ? 'border-gray-900 bg-gray-200 text-gray-900' : alignRight ? 'border-transparent text-gray-700' : 'border-gray-300 bg-white text-gray-700'}`}>
        {alignRight && <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M1 6h4m4 0h10M1 14h10m4 0h4" /><circle cx="7" cy="6" r="2" /><circle cx="13" cy="14" r="2" />
        </svg>}
        {label}{!pillClass && <span aria-hidden="true">▾</span>}
      </button>
      {open && <div onClick={event => { if (event.target.closest('button')) close(); }}
        className={pillClass ? 'absolute left-0 z-20 mt-1 w-48 max-w-full rounded-xl border border-gray-200 bg-white p-3 text-gray-900 shadow-lg sm:left-1/2 sm:max-w-none sm:-translate-x-1/2' : `absolute z-20 mt-1 w-72 max-w-full rounded-xl border border-gray-200 bg-white p-2 text-sm text-gray-900 shadow-lg ${alignRight ? 'right-0' : 'left-0 sm:left-12'}`}>
        {children}
      </div>}
    </div>
  );
}

export default function J27RequestList({
  tab,
  rowsState,
  loadingCycles = false,
  scope,
  myCount,
  onScopeChange,
  search = '',
  onSearchChange = () => {},
  showing = 'open',
  onShowingChange = () => {},
  showClosed = false,
  onShowClosedChange = () => {},
  standing = '',
  onStandingChange = () => {},
  onClearFilters,
  leading = null,
  onOpenTask = null,
  meetingHref = null,
  showTestRequests = false,
  onShowTestRequestsChange = () => {},
  backQuery = '',
  viewerProfileId = null,
  layoutV2 = false,
}) {
  const snapshotIds = useRef(new Map());
  const viewer = rowsState.viewer ?? null;
  const allRequests = tab === 'requests';
  const searchRef = useRef(null);
  const [searchInput, setSearchInput] = useUrlMirroredInput(search, onSearchChange);
  const { rows, hasSnapshot, loading, error, reload } = rowsState;

  const phaseRows = rowsForTab(rows, tab);
  const testCount = phaseRows.filter(isTestRequestRow).length;
  const tabRows = showTestRequests ? phaseRows : phaseRows.filter((row) => !isTestRequestRow(row));
  // Over this tab's rows only, so a note never describes rows another tab lists (Codex PR 2 review).
  const allDegraded = degradedEverywhere(tabRows);
  // B14/B15: one "listed by default" rule; a closed row that still owes a drop reason stays listed.
  const query = searchInput;
  const matching = tabRows.filter(row => matchesSearch(row, query));
  const closedCount = matching.filter(isHiddenClosedRow).length;
  // Back returns to this list with the search on screen, not the address's lagging copy.
  const rowBack = withListSearch(backQuery, searchInput);
  const standingFilter = tab === 'initial-assessment' ? standing : '';
  const byStanding = tab === 'initial-assessment' ? standingCounts(tabRows, viewer) : null;
  const personalFilter = standingFilter?.startsWith('my-');
  const taskRows = allRequests && onOpenTask && viewer ? rowsForTab(tabRows, 'initial-assessment') : null;
  const myRows = taskRows?.filter(row => row.viewerIsLead) || [];
  const incomplete = myRows.some(row => recommendationStatus(row) === 'unknown');
  const triaged = myRows.filter(row => recommendationStatus(row) === 'triage');
  const saved = myRows.filter(row => recommendationStatus(row) === 'save');
  const breakdown = taskRows
    ? personalStepBreakdown(taskRows, viewer)
    : byStanding && (byStanding['needs-step'] || personalFilter)
      ? personalStepBreakdown(tabRows, viewer, standingFilter) : [];
  const visible = matching.filter((row) => (allRequests
    ? matchesShowing(row, showing)
    : matchesPhaseFilters(row, { showClosed, standing: standingFilter, viewer })));
  // A site-level block (field off, read-only, not admitted) is said once above the
  // list when it applies to every listed row that owes something (ask model 1.3).
  const askViews = new Map(visible.map((row) => [row.requestId, j27AskRowView(row, viewer)]));
  const owedViews = [...askViews.values()].filter((view) => view?.headline?.kind === 'owed');
  const siteBlockSaidOnce = owedViews.length > 1 && owedViews.every((view) => view.siteBlocked);
  // Phase tabs count the scope from this tab's rows, on the list's open/test basis
  // (owner, 2026-12-08, plan D.1). Only the selected scope's rows are loaded, so
  // "All in program" is counted only while it is selected; rows carry isMine in
  // either scope. All requests keeps the shell's cycle-wide count.
  // A standing chip lists open rows only, whatever Show closed says (matchesPhaseFilters).
  const scopeBasis = allRequests || !hasSnapshot ? null : tabRows.filter((row) => (showClosed && !standingFilter) || !isHiddenClosedRow(row));
  const scopeMyCount = scopeBasis ? (scope === 'all' ? scopeBasis.filter((row) => row.isMine).length : scopeBasis.length) : (allRequests ? myCount : undefined);
  const scopeAllCount = scopeBasis && scope === 'all' ? scopeBasis.length : undefined;
  const searching = query.trim().length > 0;
  const showLoading = loadingCycles || (!hasSnapshot && !error);
  // Display choice is shared by every J27 list tab, including All requests.
  const [preference, setGrouped] = useRequestListGrouping();
  const canGroupRecommendations = allRequests || tab === 'initial-assessment';
  const groupedChoice = preference === 'recommendation' && !canGroupRecommendations ? 'none' : preference;
  const displayChoices = ['none', 'discipline', 'institution', 'program director'];
  if (canGroupRecommendations) displayChoices.push('recommendation');
  // First visit opens Overview (owner, 2026-12-09; Current layout only, see j27RequestHref `landing`):
  // requests this browser has opened.
  const opened = useOpenedRequests();
  const grouping = groupedChoice === 'institution' ? groupByInstitution(visible)
    : groupedChoice === 'program director' ? groupByProgramDirector(visible)
    : groupedChoice === 'recommendation' ? groupByRecommendation(visible)
    : groupedChoice === 'discipline' ? groupByDiscipline(visible) : null;
  // Critique Stage 2: the rows in the order drawn (grouped or not), saved when a
  // row is about to be opened so the request page can offer Next. One id per
  // displayed order in this mount; shared/utils/listSnapshots.js.
  const shownRows = grouping?.available
    ? grouping.sections.flatMap((s) => s.groups.flatMap((g) => g.rows))
    : visible;
  const snapshotRows = shownRows.map((row) => ({ requestId: row.requestId, requestNumber: row.requestNumber, phase: row.j27?.phase ?? null, awaiting: awaitingRecommendation(row.j27) }));
  const orderKey = viewerProfileId !== null && viewerProfileId !== undefined && viewerProfileId !== '' && snapshotRows.length > (layoutV2 ? 0 : 1)
    ? JSON.stringify([String(viewerProfileId), snapshotRows])
    : '';
  let listId = null;
  if (orderKey && typeof window !== 'undefined') {
    listId = snapshotIds.current.get(orderKey) || newListSnapshotId();
    // Each search keystroke is a new order; forget old ones rather than grow without bound.
    if (snapshotIds.current.size > 20) snapshotIds.current.clear();
    if (listId) snapshotIds.current.set(orderKey, listId);
  }
  const saveSnapshot = (event) => {
    if (listId && event.target?.closest?.('a[data-request-row], a[data-review-action]')) saveListSnapshot(listId, viewerProfileId, snapshotRows);
  };

  // Return to the same link after async loading. A completed task may have
  // left this filter. Resume at its successor, since earlier rows may also have left.
  const listRef = useRef(null);
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !hasSnapshot || loading || showLoading) return;
    const match = /^#request-([a-f0-9-]{36})-([a-f0-9-]{36}|end)$/.exec(window.location.hash);
    if (!match) return;
    const links = Array.from(listRef.current.querySelectorAll('a[data-request-row]'));
    const byId = id => links.find(link => link.dataset.requestRow?.toLowerCase() === id);
    const target = byId(match[1]) || byId(match[2]) || links[links.length - 1];
    restored.current = true;
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView?.({ block: 'center' });
    }
  }, [hasSnapshot, loading, showLoading]);

  const showTasks = allRequests && hasSnapshot && !showLoading && (breakdown.length > 0 || triaged.length > 0 || saved.length > 0 || incomplete);
  const showMeeting = tab === 'initial-assessment' && meetingHref;
  const standingOptions = byStanding && J27_STANDING_KEYS.map(key => (
    <option key={key} value={key} disabled={!byStanding[key]}>{J27_STANDING_LABEL[key]} ({byStanding[key]})</option>
  ));
  const filtered = searching || Boolean(standingFilter) || (allRequests && showing !== 'open');
  const showResultCount = filtered || (allRequests && (scope === 'all' || visible.length !== myCount));
  const total = allRequests
    ? (showing === 'open' && searching ? tabRows.filter(row => matchesShowing(row, showing)).length : tabRows.length)
    : scopeBasis?.length;
  const selectedTask = breakdown.find(item => item.key === standingFilter);
  const taskName = {
    'my-recommend': 'To recommend',
    'my-write-rationale': 'Rationale needed',
    'my-review-integrity': 'Integrity review',
    'my-record-drop-reason': 'Drop reason needed',
  }[standingFilter];
  const showClosedOption = !allRequests && !standingFilter && (showClosed || closedCount > 0);
  const viewState = [
    grouping?.available && `By ${groupedChoice}`,
    showClosedOption && showClosed && 'Closed shown',
    showTestRequests && testCount > 0 && 'Tests shown',
  ].filter(Boolean).join(' · ');
  const viewOptions = (
    <ListDisclosure alignRight label={viewState || 'View options'} active={Boolean(viewState)}>
      <fieldset className="border-b border-gray-200 pb-2">
        <legend className="px-2 py-1 text-xs font-semibold text-gray-600">Display</legend>
        {displayChoices.map(choice => (
          <label key={choice} className="flex cursor-pointer items-center gap-2 rounded-lg p-2 hover:bg-gray-50">
            <input type="radio" name="request-list-display" checked={groupedChoice === choice} onChange={() => setGrouped(choice)} />
            {choice === 'none' ? 'One list' : `Group by ${choice}`}
          </label>
        ))}
      </fieldset>
      {showClosedOption && <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 hover:bg-gray-50">
        <input type="checkbox" checked={showClosed} onChange={event => onShowClosedChange(event.target.checked)} />
        Include closed requests ({closedCount})
      </label>}
      {testCount > 0 && <>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg p-2 hover:bg-gray-50">
          <input type="checkbox" checked={showTestRequests} onChange={event => onShowTestRequestsChange(event.target.checked)} />
          Include test requests ({testCount})
        </label>
        <p className="px-2 pb-1 text-xs text-gray-600">Test visibility applies across staff lists in this browser.</p>
      </>}
    </ListDisclosure>
  );

  // Local rehearsal only. No live cohort until the server pilot is agreed.
  const rehearse = layoutV2 && tab === 'peer-review' && hasSnapshot && !error;
  const showSlotsFor = (row) => rehearse && row.cycleCode === 'J27' && (row.peerReviewPilot === true
    || (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') && isTestRequestRow(row))
    && row.j27?.phase === 'peer-review' && ['partial', 'full'].includes(row.j27.basis);

  const rowList = (list) => (
    <ul className="divide-y divide-gray-200 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      {list.map((row) => (
        <RequestRow
          key={row.requestId}
          row={row}
          showSlots={showSlotsFor(row)}
          reload={reload}
          showReviewers={tab === 'peer-review'}
          suppressDegraded={allDegraded}
          view={askViews.get(row.requestId) ? j27AskRowView(row, viewer, { siteBlockSaidOnce }) : null}
          opened={opened}
          back={rowBack}
          list={listId || ''}
          landing={layoutV2 ? 'resume' : null}
        />
      ))}
    </ul>
  );

  return (
    <section
      aria-label={allRequests ? 'All requests' : J27_PHASE_LABEL[tab]}
      ref={listRef}
      onPointerDownCapture={saveSnapshot}
      onKeyDownCapture={saveSnapshot}
      onContextMenuCapture={saveSnapshot}
      onClickCapture={saveSnapshot}
    >
      {showTasks && (
        <div role="group" aria-labelledby="tasks-heading" className="relative mb-2 flex flex-wrap items-center gap-1 text-sm">
          <span id="tasks-heading" className="mr-1 font-medium text-gray-700">My Initial Assessment tasks{error && ' (not current)'}</span>
          {breakdown.map(({ key, text }) => key === 'my-recommend' ? (
            <GeographyPill key={key} label={text} tone="border-amber-200 bg-amber-50 text-amber-950"
              rows={taskRows.filter(row => matchesPhaseFilters(row, { standing: key, viewer }))}
              onOpen={() => onOpenTask(key)} />
          ) : (
            <button key={key} type="button" onClick={() => onOpenTask(key)}
              className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 font-semibold text-amber-950 hover:border-gray-600">
              {text}
            </button>
          ))}
          {incomplete ? (
            <span className="text-gray-600">Recommendation totals unavailable</span>
          ) : myRows.length > 0 && (
            <>
              <GeographyPill label={`${triaged.length} triaged`} rows={triaged} tone="border-rose-200 bg-rose-50 text-rose-900" />
              <GeographyPill label={`${saved.length} saved for now`} rows={saved} tone="border-emerald-200 bg-emerald-50 text-emerald-900" />
            </>
          )}
        </div>
      )}
      <div className="relative mb-3 flex flex-wrap items-end gap-2">
        {leading}
        <ScopeSegment scope={scope} onChange={onScopeChange} compact={!allRequests} myCount={scopeMyCount} allCount={scopeAllCount} showLabel={false}
          countBasis={allRequests || (showClosed && !standingFilter) ? 'total' : 'open'} />
        <label className={`relative flex min-w-0 flex-1 flex-col text-sm font-medium text-gray-700 ${showMeeting ? 'basis-32 md:basis-56' : 'basis-56'}`}>
          <svg aria-hidden="true" className="pointer-events-none absolute left-3 top-4 h-4 w-4 text-gray-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="10" cy="10" r="7" /><path d="M15 15l6 6" />
          </svg>
          <span className="sr-only">Search</span>
          <input
            ref={searchRef}
            type="search"
            maxLength={WORKBENCH_SEARCH_MAX}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="PI, institution, title or number"
            className={`${TOOLBAR_CONTROL_HEIGHT_CLASS} peer w-full max-w-md rounded-xl border border-gray-300 bg-white pl-9 pr-2 text-base font-normal text-gray-900 placeholder:text-gray-500 max-sm:placeholder:text-transparent shadow-sm focus:border-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-400/30`}
          />
          <span aria-hidden="true" className="pointer-events-none absolute left-9 top-3 hidden text-base font-normal text-gray-500 max-sm:peer-placeholder-shown:block after:content-['Search']" />
        </label>
        {showMeeting && <TriageMeetingButton href={meetingHref} />}
        {allRequests && (
          <label className="flex w-64 max-w-full flex-col gap-1.5 text-sm font-medium text-gray-700">
            <span className="sr-only">Showing</span>
            <select
              value={showing}
              onChange={(event) => onShowingChange(event.target.value)}
              className={`${TOOLBAR_SELECT_CLASS} font-normal`}
            >
              {J27_SHOWING_KEYS.map((key) => <option key={key} value={key}>{J27_SHOWING_LABEL[key]}{key === 'open' && closedCount > 0 ? ` (${closedCount} closed hidden)` : ''}</option>)}
            </select>
          </label>
        )}
        {!byStanding && hasSnapshot && !showLoading && viewOptions}
      </div>
      {byStanding && hasSnapshot && !showLoading && (
        <div role="group" aria-label="Standing" className="relative mb-4 flex flex-wrap items-center gap-1.5">
          <span id="personal-steps" hidden>{breakdown.map(item => item.text).join(' · ')}</span>
          <select aria-label="Filter requests" className="w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm min-[380px]:hidden"
            value={standingFilter} onChange={event => onStandingChange(event.target.value)}>
            <option value="">All standings</option>
            {J27_ASK_FILTER_KEYS.map(key => (
              <option key={key} value={key} disabled={!byStanding[key]}>
                {J27_ASK_FILTER_LABEL[key]}{byStanding[key] != null && ` (${byStanding[key]})`}
              </option>
            ))}
            {personalFilter && !breakdown.some(item => item.key === standingFilter) && (
              <option value={standingFilter} disabled>Personal task unavailable</option>
            )}
            {breakdown.map(({ key, text }) => <option key={key} value={key}>{text}</option>)}
            {standingOptions}
          </select>
          {['', ...J27_ASK_FILTER_KEYS].map((key) => {
            const count = key ? byStanding[key] : null;
            const work = key === 'needs-step';
            const selected = standingFilter === key || (work && personalFilter);
            // Phase-list plan part A: a chip with nothing to list is hidden, unless selected.
            // A count that cannot be computed (no viewer) is hidden the same way, never shown as 0.
            if (key && (count === 0 || count === null) && !selected) return null;
            const label = work && personalFilter ? (selectedTask ? taskName : 'Personal task unavailable')
              : key ? J27_ASK_FILTER_LABEL[key] : 'All';
            if (work && breakdown.length > 1) return (
              <div key={key} className="hidden min-[380px]:block">
                <ListDisclosure label={label} active={selected} description="personal-steps">
                  {[{ key, text: `All my outstanding work (${count})` }, ...breakdown].map(item => (
                    <button type="button" key={item.key} aria-pressed={item.key === standingFilter}
                      className="block w-full rounded-lg p-2 text-left hover:bg-gray-100 aria-pressed:bg-gray-200"
                      onClick={() => onStandingChange(item.key)}>
                      {item.text}
                    </button>
                  ))}
                </ListDisclosure>
              </div>
            );
            return (
              <button
                key={key || 'all'}
                type="button"
                disabled={Boolean(key) && count === 0}
                aria-pressed={selected}
                aria-describedby={key === 'needs-step' && breakdown.length ? 'personal-steps' : undefined}
                onClick={() => onStandingChange(key)}
                className={`hidden min-[380px]:inline-flex rounded-full border px-3 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                  selected ? 'border-gray-900 bg-gray-200 text-gray-900'
                    : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {label}{key === 'needs-attention' && count !== null && ` (${count})`}
              </button>
            );
          })}
          <div className={`relative hidden max-w-full min-[380px]:block ${J27_STANDING_KEYS.includes(standingFilter) ? '' : 'w-40'}`}>
            <select
              aria-label="More standings"
              value={J27_STANDING_KEYS.includes(standingFilter) ? standingFilter : ''}
              onChange={(event) => onStandingChange(event.target.value)}
              className={`w-full appearance-none rounded-full border pl-3 pr-8 py-1.5 text-sm font-semibold ${
                J27_STANDING_KEYS.includes(standingFilter) ? 'border-gray-900 bg-gray-200 text-gray-900' : 'border-gray-300 bg-white text-gray-700'
              }`}
            >
              <option value="">{J27_STANDING_KEYS.includes(standingFilter) ? 'All standings' : 'More standings'}</option>
              {standingOptions}
            </select>
            <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5"
              className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-600">
              <path d="m4 6 4 4 4-4" />
            </svg>
          </div>
          {viewOptions}
        </div>
      )}
      {hasSnapshot && !showLoading && standingFilter === 'needs-attention' && (
        <p className="mb-2 text-sm text-gray-700">These requests lack a lead PD, need a drop reason or have an unclear status. They may be assigned to someone else.</p>
      )}
      {hasSnapshot && !showLoading && (
        <div aria-live="polite" className={showResultCount ? 'mb-2 text-sm text-gray-600' : 'sr-only'}>
          <span className="font-semibold text-gray-900">{visible.length}</span>{filtered && ` of ${total}`} request{(filtered ? total : visible.length) === 1 ? '' : 's'}
          {filtered && <> · <button type="button" className="underline" onClick={() => {
            searchRef.current?.focus();
            setSearchInput('');
            if (onClearFilters) onClearFilters();
            else if (allRequests) onShowingChange('open');
            else if (standingFilter) onStandingChange('');
          }}>Clear filters</button></>}
        </div>
      )}
      {hasSnapshot && !showLoading && grouping && !grouping.available && (
        <p className="mb-2 text-sm text-gray-600">Grouping by discipline is unavailable right now</p>
      )}
      {hasSnapshot && !showLoading && siteBlockSaidOnce && (
        <p className="-mt-1 mb-4 text-xs text-gray-500">{J27_ASK_BLOCKED_LIST_NOTE}</p>
      )}
      {hasSnapshot && !showLoading && allDegraded && visible.length > 0 && (
        <p className="-mt-1 mb-4 text-xs text-gray-500">{J27_DEGRADED_LIST_NOTE}</p>
      )}
      {hasSnapshot && !showLoading && Array.from(askViews.values()).some(view => view?.chip.kind === 'band' || (view?.band && view.band !== J27_BAND_UNKNOWN_LABEL)) && (
        <details className="mb-3 text-sm text-gray-700">
          <summary className="w-fit cursor-pointer underline underline-offset-2">What do the triage bands mean?</summary>
          <p className="mt-1">Above the line means still in consideration. Bubble means undecided. Below means proposed for Not Scored.</p>
        </details>
      )}

      {error && (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
          <span>{error}</span>{' '}
          <button type="button" className="font-medium underline" onClick={reload}>Retry</button>
        </div>
      )}

      {loading && hasSnapshot && <p className="mb-3 text-xs text-gray-500" role="status">Updating…</p>}

      {!showLoading && visible.some(showSlotsFor) && <ReviewProgressKey />}
      {error && !hasSnapshot ? null : showLoading ? (
        <div role="status" aria-label="Loading requests"><span className="sr-only">Loading requests…</span><PlaceholderRows /></div>
      ) : visible.length === 0 ? (
        <Card hover={false}>
          {searching ? (
            <p className="text-gray-700">
              No requests match “{query.trim()}”.{' '}
              <button type="button" className="font-medium underline" onClick={() => setSearchInput('')}>Clear search</button>
            </p>
          ) : (
            <p className="text-gray-700">
              {allRequests
                ? (showing === 'open' || showing === 'everything'
                  ? 'No requests to show for this program, cycle and scope.'
                  : `No requests ended as ${J27_SHOWING_LABEL[showing]}.`)
                : standingFilter
                  ? (personalFilter
                    ? (!viewer ? J27_NEEDS_STEP_UNAVAILABLE : 'No work left in this group. Choose All to see the other requests.')
                    : standingFilter === 'needs-step'
                    ? (byStanding?.['needs-step'] === null
                      ? J27_NEEDS_STEP_UNAVAILABLE
                      : `Nothing in ${J27_PHASE_LABEL[tab]} needs work from you.`)
                    : standingFilter === 'needs-attention'
                    ? `No requests in ${J27_PHASE_LABEL[tab]} need attention.`
                    : standingFilter === 'rationale-needed'
                    ? `No requests in ${J27_PHASE_LABEL[tab]} need a Staff rationale.`
                    : `No requests in ${J27_PHASE_LABEL[tab]} are ${J27_STANDING_LABEL[standingFilter]}.`)
                  : (testCount > 0 && !showTestRequests && phaseRows.length === testCount
                    ? `Only test requests are in ${J27_PHASE_LABEL[tab]}, and they are hidden.`
                    : EMPTY_PHASE[tab])}
            </p>
          )}
        </Card>
      ) : (
        grouping?.available ? (
          <div className="space-y-6">
            {grouping.sections.map((section) => (
              <section key={section.key ?? section.label} aria-label={section.label}>
                <h3 className="mb-2 text-sm font-semibold text-gray-900">
                  {section.label} <span className="font-normal text-gray-500">({section.count})</span>
                </h3>
                <div className="space-y-3">
                  {section.groups.map((group) => (
                    <div key={group.label || 'rows'}>
                      {group.label && (
                        <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
                          {group.label} ({group.rows.length})
                        </h4>
                      )}
                      {rowList(group.rows)}
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        ) : rowList(visible)
      )}
    </section>
  );
}
