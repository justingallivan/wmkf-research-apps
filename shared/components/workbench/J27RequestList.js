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
import { useEffect, useRef } from 'react';
import TestRequestsToggle from './TestRequestsToggle';
import Link from 'next/link';
import { Card } from '../Layout';
import ScopeSegment from './ScopeSegment';
import { TOOLBAR_CONTROL_HEIGHT_CLASS, TOOLBAR_SELECT_CLASS } from '../ToolbarSelect';
import { useUrlMirroredInput } from './useUrlMirroredInput';
import { WORKBENCH_SEARCH_MAX, withListSearch } from './workbench-location';
import ReviewerStatusIndicator from './ReviewerStatusIndicator';
import { isTestRequestRow } from '../../utils/useShowTestRequests';
import { useGroupByDiscipline } from '../../utils/useGroupByDiscipline';
import { useOpenedRequests } from '../../utils/useOpenedRequests';
import { awaitingRecommendation, newListSnapshotId, saveListSnapshot } from '../../utils/listSnapshots';
import {
  J27_ASK_BLOCKED_LIST_NOTE, J27_ASK_FILTER_LABEL, J27_DEGRADED_LIST_NOTE, J27_PHASE_LABEL, J27_STANDING_LABEL,
  J27_NEEDS_STEP_UNAVAILABLE, J27_BAND_UNKNOWN_LABEL,
} from '../../config/j27Labels';
import {
  J27_ASK_FILTER_KEYS, J27_SHOWING_KEYS, J27_SHOWING_LABEL, J27_STANDING_KEYS, degradedEverywhere, isHiddenClosedRow, matchesPhaseFilters,
  chipToneKey, groupByDiscipline, matchesSearch, matchesShowing, rowChip, rowLine, rowNotes, rowsForTab, standingCounts, personalStepBreakdown,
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
 * `landing` (layout v2 PR 4, docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md
 * "Landing"): 'phase' opens the current phase's workspace whether or not it was opened
 * before (a phase tab of the list, or Next); 'overview' opens Overview (All requests).
 */
export function j27RequestHref(row, opened = null, back = '', list = '', landing = null) {
  const params = new URLSearchParams();
  const unseen = opened instanceof Set && !opened.has(String(row.requestId || '').trim().toLowerCase());
  const phaseTab = PHASES_WITH_A_PAGE_TAB.has(row.j27?.phase) ? row.j27.phase : null;
  // Explicit Overview, so the page keeps its loading card and Retry (plan 2.3).
  if (landing === 'overview' || (landing !== 'phase' && unseen)) params.set('tab', 'overview');
  else if (phaseTab) params.set('tab', phaseTab);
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

function RequestRow({ row, showReviewers, suppressDegraded, view, opened = null, back = '', list = '', landing = null }) {
  const chip = view ? null : rowChip(row);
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
        {chip && (
          <span className={`inline-flex max-w-full items-center break-words rounded-md px-2 py-0.5 text-xs font-semibold ${chipTone(chip)}`}>
            {chip.label}
          </span>
        )}
        {line.kind === 'next' && <p className="mt-0.5 text-sm text-gray-900">Next: {line.text}</p>}
        {line.kind === 'next' && line.note && <p className="text-sm text-gray-600">{line.note}</p>}
        {line.kind === 'wait' && <p className="mt-0.5 text-sm text-gray-600">{line.text}</p>}
        {line.kind === 'idle' && <p className="mt-0.5 text-sm text-gray-500">{line.text}</p>}
        {notes.map((note) => (
          <p key={note.key ? `${note.kind}-${note.key}` : note.kind} className={`mt-0.5 text-xs ${note.kind === 'outstanding' || note.kind === 'earlier' ? 'font-medium text-amber-800' : 'text-gray-500'}`}>{note.text}</p>
        ))}
      </div>
      {showReviewers && (
        <div className="lg:[&>div]:items-end">
          <ReviewerStatusIndicator reviewers={row.reviewers} />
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
      className="ml-auto inline-flex min-h-8 items-center text-sm font-medium text-gray-700 underline underline-offset-2 hover:text-gray-900 focus-visible:ring-2 focus-visible:ring-blue-600">
      Open triage meeting
    </a>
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
  const breakdown = allRequests && onOpenTask
    ? personalStepBreakdown(rowsForTab(tabRows, 'initial-assessment'), viewer)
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
  const hiddenClosed = (allRequests ? showing === 'open' : !showClosed && !standingFilter) ? closedCount : 0;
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
  const revealClosed = () => (allRequests ? onShowingChange('everything') : onShowClosedChange(true));
  const hiddenLink = hiddenClosed > 0 && (
    <button type="button" className="underline hover:text-gray-900" onClick={revealClosed}>
      {hiddenClosed} closed request{hiddenClosed === 1 ? '' : 's'} hidden
    </button>
  );
  // Phase-list plan part A: closed and test controls fold into the count line, in the
  // test toggle's own pattern; while a standing chip is selected the closed control
  // would do nothing (the chip lists open rows only), so it is not offered (F5).
  const closedShownLink = !allRequests && showClosed && !standingFilter && closedCount > 0 && (
    <button type="button" className="underline hover:text-gray-900" onClick={() => onShowClosedChange(false)}>
      Hide closed requests
    </button>
  );
  // Group by discipline (owner, 2026-12-09): every J27 list tab, All requests included
  // (owner, same day), remembered in this browser.
  const [groupedChoice, setGrouped] = useGroupByDiscipline();
  // First visit opens Overview (owner, 2026-12-09; Current layout only, see j27RequestHref `landing`):
  // requests this browser has opened.
  const opened = useOpenedRequests();
  const grouping = groupedChoice ? groupByDiscipline(visible) : null;
  const groupToggle = hasSnapshot && (
    grouping && !grouping.available ? (
      <>
        <span>Grouping by discipline is unavailable right now</span>
        {' · '}
        <button type="button" className="underline hover:text-gray-900" onClick={() => setGrouped(false)}>Show as one list</button>
      </>
    ) : (
      <button type="button" className="underline hover:text-gray-900" aria-pressed={Boolean(grouping)} onClick={() => setGrouped(!grouping)}>
        {grouping ? 'Show as one list' : 'Group by discipline'}
      </button>
    )
  );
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
    if (listId && event.target?.closest?.('a[data-request-row]')) saveListSnapshot(listId, viewerProfileId, snapshotRows);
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

  const showTasks = hasSnapshot && !showLoading && breakdown.length > 0;
  const showMeeting = tab === 'initial-assessment' && meetingHref;
  const standingOptions = byStanding && J27_STANDING_KEYS.map(key => (
    <option key={key} value={key} disabled={!byStanding[key]}>{J27_STANDING_LABEL[key]} ({byStanding[key]})</option>
  ));
  const taskSummary = viewer && personalFilter && {
    'my-recommend': 'awaiting your recommendation',
    'my-write-rationale': 'awaiting your rationale',
    'my-review-integrity': 'awaiting your integrity review',
    'my-record-drop-reason': 'awaiting your drop reason',
  }[standingFilter];
  const countLine = (
    <p className="mb-2 text-sm text-gray-600" aria-live="polite">
      <span>
        <span className="font-semibold text-gray-900">{visible.length}</span>{' '}
        {taskSummary ? (
          <>{taskSummary}{searching && ' matching your search'}{scope === 'my' && ` · ${scopeMyCount} open assigned to you`}</>
        ) : <>request{visible.length === 1 ? '' : 's'}</>}
        {hiddenLink && <> · {hiddenLink}</>}
        {closedShownLink && <> · {closedShownLink}</>}
        {testCount > 0 && <> · <TestRequestsToggle count={testCount} shown={showTestRequests} onChange={onShowTestRequestsChange} /></>}
        {groupToggle && <> · {groupToggle}</>}
      </span>
    </p>
  );

  const rowList = (list) => (
    <ul className="divide-y divide-gray-200 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
      {list.map((row) => (
        <RequestRow
          key={row.requestId}
          row={row}
          showReviewers={tab === 'peer-review'}
          suppressDegraded={allDegraded}
          view={askViews.get(row.requestId) ? j27AskRowView(row, viewer, { siteBlockSaidOnce }) : null}
          opened={opened}
          back={rowBack}
          list={listId || ''}
          landing={layoutV2 ? (allRequests ? 'overview' : 'phase') : null}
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
      {(showTasks || showMeeting) && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {showTasks && (
            <div role="group" aria-labelledby="tasks-heading" className="flex flex-wrap items-center gap-1 text-sm">
              <span id="personal-steps" hidden>{breakdown.map(item => item.text).join(' · ')}</span>
              <span id="tasks-heading" className="mr-1 font-medium text-gray-700">{allRequests ? 'My Initial Assessment tasks' : 'My tasks'}{error && ' (not current)'}</span>
              {breakdown.map(({ key, text }) => (
                <button key={key} type="button" aria-pressed={allRequests ? undefined : standingFilter === key}
                  onClick={() => allRequests ? onOpenTask(key) : onStandingChange(key)}
                  className="rounded-full border border-amber-200 bg-amber-50 px-1.5 py-1 sm:px-2.5 font-semibold text-amber-950 hover:border-gray-600 focus-visible:ring-2 focus-visible:ring-blue-600 aria-pressed:border-gray-900 aria-pressed:bg-gray-900 aria-pressed:text-white">
                  {text}
                </button>
              ))}
            </div>
          )}
          {showMeeting && <TriageMeetingButton href={meetingHref} />}
        </div>
      )}
      <div className="mb-2 flex flex-wrap items-end gap-2">
        {leading}
        <ScopeSegment scope={scope} onChange={onScopeChange} myCount={taskSummary && scope === 'my' ? undefined : scopeMyCount} allCount={scopeAllCount} showLabel={false}
          countBasis={allRequests || (showClosed && !standingFilter) ? 'total' : 'open'} />
        <label className="flex min-w-0 flex-1 basis-56 flex-col gap-1.5 text-sm font-medium text-gray-700">
          <span className="sr-only">Search</span>
          <input
            type="search"
            maxLength={WORKBENCH_SEARCH_MAX}
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="PI, institution, title or number"
            className={`${TOOLBAR_CONTROL_HEIGHT_CLASS} w-full max-w-md rounded-xl border border-gray-300 bg-white px-4 text-base font-normal text-gray-900 placeholder:text-gray-500 shadow-sm focus:border-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-400/30`}
          />
        </label>
        {allRequests && (
          <label className="flex w-56 flex-col gap-1.5 text-sm font-medium text-gray-700">
            <span className="sr-only">Showing</span>
            <select
              value={showing}
              onChange={(event) => onShowingChange(event.target.value)}
              className={`${TOOLBAR_SELECT_CLASS} font-normal`}
            >
              {J27_SHOWING_KEYS.map((key) => <option key={key} value={key}>{J27_SHOWING_LABEL[key]}</option>)}
            </select>
          </label>
        )}
      </div>
      {byStanding && hasSnapshot && !showLoading && (
        <div role="group" aria-label="Standing" className="mb-2 flex flex-wrap items-center gap-1.5">
          <select aria-label="Filter requests" className="w-full rounded-lg border border-gray-300 bg-white px-2 py-2 text-sm sm:hidden"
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
            const selected = standingFilter === key;
            const parent = key === 'needs-step' && personalFilter;
            // Phase-list plan part A: a chip with nothing to list is hidden, unless selected.
            // A count that cannot be computed (no viewer) is hidden the same way, never shown as 0.
            if (key && (count === 0 || count === null) && !selected && !parent) return null;
            return (
              <button
                key={key || 'all'}
                type="button"
                disabled={Boolean(key) && count === 0}
                aria-pressed={selected}
                aria-describedby={key === 'needs-step' && breakdown.length ? 'personal-steps' : undefined}
                onClick={() => onStandingChange(key)}
                className={`hidden sm:inline-flex rounded-full border px-3 py-1.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${
                  selected ? 'border-gray-900 bg-gray-200 text-gray-900'
                    : parent ? 'border-gray-900 bg-gray-100 text-gray-900' : 'border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                }`}
              >
                {key ? `${J27_ASK_FILTER_LABEL[key]}${count === null || parent ? '' : ` (${count})`}` : 'All'}
              </button>
            );
          })}
          <div className="relative hidden max-w-full sm:block">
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
        </div>
      )}
      {hasSnapshot && !showLoading && standingFilter === 'needs-attention' && (
        <p className="mb-2 text-sm text-gray-700">These requests lack a lead PD, need a drop reason or have an unclear status. They may be assigned to someone else.</p>
      )}
      {hasSnapshot && !showLoading && countLine}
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
              <section key={section.label} aria-label={section.label}>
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
