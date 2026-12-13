/**
 * Request Workbench shell — one page a PD moves across left to right through a
 * cycle. The shell owns the Grant Program and cycle (in the URL, see
 * workbench-location.js), loads the program's cycle list once, and mounts the
 * selected view as a panel below a shared toolbar. Every view is a panel; the
 * old per-view pages redirect here.
 *
 * Cycle default: the dashboard cycle list's `defaultCycleCode` (the working
 * cycle = the upcoming board meeting, per lib/utils/cycle-code.js) when the
 * URL carries no cycle and the program has ordinary requests. If its cycles
 * contain only Test Requests, staff pick a cycle explicitly. A resolved cycle
 * is written back into the URL so the address is always shareable. A
 * well-formed `?cycleCode=` is honored even when the program's list omits it
 * (a Final writeups or Awardees cycle need not have pending requests) and is
 * rendered as an extra option.
 *
 * J27 Research layout: for a 2027-or-later cycle of a program the cycle list
 * names in `stageProgramIds`, the tabs are All requests, the request page's
 * four phases, and Awardees (docs/plans/J27_CYCLE_PAGE_BUILD_PLAN_2026-11-09.md).
 * The shell loads the request rows once and hands them to the request tabs.
 * Every other program and cycle renders exactly as before.
 *
 * Data: /api/workbench/dashboard (no cycleCode = cycle list for a program).
 */

// A phase tab shows its request list, or today's panel for that phase:
// Reviewer follow-up, Staff deliberations (temporary, until the J27
// pre-presentation step is decided) or Final writeups.
const SECTION_LABEL = { reviewers: 'Reviewers', drafts: 'Drafts', 'writeup-review': 'Writeup review' };
function SectionSwitch({ section, second, onChange }) {
  const options = [['', 'Requests'], [second, SECTION_LABEL[second]]];
  return (
    <div role="group" aria-labelledby="phase-section-label" className="flex flex-col gap-1.5">
      <span id="phase-section-label" className="text-sm font-medium text-gray-700">Show</span>
      <div className={`inline-flex ${TOOLBAR_CONTROL_HEIGHT_CLASS} overflow-hidden rounded-xl border border-gray-300 bg-white`}>
        {options.map(([key, label], index) => (
          <button
            key={label}
            type="button"
            onClick={() => onChange(key)}
            aria-pressed={section === key}
            className={`px-4 py-2 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${index ? 'border-l border-gray-300 ' : ''}${section === key ? 'bg-gray-200 text-gray-900' : 'text-gray-700 hover:bg-gray-50'}`}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/router';
import { requestEnvelope } from '../../utils/api-request';
import Layout from '../Layout';
import IntegrityAlerts from './IntegrityAlerts';
import ToolbarSelect from '../ToolbarSelect';
import WorkbenchViewsNav, { VIEWS, J27_VIEWS } from './WorkbenchViewsNav';
import { RequestLocator } from './RequestLocator';
import RequestListPanel from './RequestListPanel';
import ReviewerFollowUpPanel from './ReviewerFollowUpPanel';
import { FinalWriteupsPanel } from '../final-writeups/FinalWriteupsViews';
import AwardeesPanel from './AwardeesPanel';
import InitialAssessmentsPanel from './InitialAssessmentsPanel';
import StaffDeliberationsPanel from './StaffDeliberationsPanel';
import { cycleCodeToLabel } from '../../../lib/utils/cycle-code.js';
import {
  STAGE_SECTION, WORKBENCH_LOCATION_KEYS, buildWorkbenchHref, readWorkbenchQuery, isStageLayout, isStageLayoutCycle, resolveWorkbenchView,
} from './workbench-location';
import J27RequestList, { PlaceholderRows } from './J27RequestList';
import { useJ27CycleRows } from './useJ27CycleRows';
import { J27_PHASE_TABS, tabCounts } from '../../utils/j27CycleRows';
import { needYouLabel } from '../../config/j27Labels';

const IA_COUNT_LABELS = Object.freeze({ 'initial-assessment': needYouLabel });
import { TOOLBAR_CONTROL_HEIGHT_CLASS } from '../ToolbarSelect';
import { isTestRequestRow, useShowTestRequests } from '../../utils/useShowTestRequests';

const sameLocation = (a, b) => WORKBENCH_LOCATION_KEYS.every((key) => a[key] === b[key]);

// `phaseRelease`: the server's merge-dark admission
// (lib/utils/workbench-phase-release.js). Without it the shell never chooses
// or anticipates the J27 layout, so it never reads J27 rows.
export function WorkbenchShell({ previewReadOnly = false, j27IntegrityEnabled = false, phaseRelease = false, viewerProfileId = null, layoutV2 = false }) {
  const router = useRouter();
  // layoutV2 (PR 4): the page resolves the same switch and per-browser choice as the request page;
  // it decides where a row opens.

  // URL-mirrored state. Local state is the render source; every change is
  // written to the URL (push for navigations, replace for filter tweaks), and
  // an external navigation (back/forward, a nav link) is adopted from the URL
  // once no write of ours is still in flight.
  const [location, setLocation] = useState(() => readWorkbenchQuery(router.query));
  const [ready, setReady] = useState(false);
  // Local, not URL-mirrored: resets on a full page load, survives a shallow
  // view switch (this component does not remount when `location.view`
  // changes — it re-renders the same instance with a different panel below).
  const [locatorOpen, setLocatorOpen] = useState(false);
  const locationRef = useRef(location);
  const pendingWritesRef = useRef(0);

  useEffect(() => {
    if (!router.isReady) return;
    if (ready && pendingWritesRef.current > 0) return;
    const next = readWorkbenchQuery(router.query);
    if (ready && sameLocation(next, locationRef.current)) return;
    locationRef.current = next;
    setLocation(next);
    setReady(true);
  }, [router.isReady, router.query, ready]);

  const routerRef = useRef(router);
  routerRef.current = router;
  const navigate = useCallback((patch, { push = false } = {}) => {
    const next = { ...locationRef.current, ...patch };
    // 'all' is always written to the address, so it always reads back as chosen.
    if (next.scope === 'all') next.scopeSet = true;
    locationRef.current = next;
    setLocation(next);
    pendingWritesRef.current += 1;
    const { push: routerPush, replace: routerReplace } = routerRef.current;
    Promise.resolve((push ? routerPush : routerReplace)(buildWorkbenchHref(next), undefined, { shallow: true, scroll: false }))
      .catch(() => {})
      .finally(() => { pendingWritesRef.current -= 1; });
  }, []);

  // Cycle list for the program in the URL (absent = the server's default).
  const [cycles, setCycles] = useState([]);
  const [programs, setPrograms] = useState([]);
  const [resolvedProgramId, setResolvedProgramId] = useState('');
  const [stageProgramIds, setStageProgramIds] = useState([]);
  const [defaultCycleCode, setDefaultCycleCode] = useState(null);
  const [loadingCycles, setLoadingCycles] = useState(true);
  // Which program the loaded list belongs to. Derived readiness (rather than
  // the loading flag alone) keeps the render after a program change from
  // reading the previous program's default cycle before its effect resets it.
  const [loadedProgramKey, setLoadedProgramKey] = useState(null);
  const [cyclesError, setCyclesError] = useState(null);
  const cyclesGenerationRef = useRef(0);
  const [cyclesGeneration, setCyclesGeneration] = useState(0);
  const cyclesLoadRef = useRef(0);
  const [cyclesAttempt, setCyclesAttempt] = useState(0);

  const requestedProgramId = location.programId;
  useEffect(() => {
    if (!ready) return undefined;
    const token = ++cyclesLoadRef.current;
    setLoadingCycles(true);
    setCyclesError(null);
    setCycles([]);
    setDefaultCycleCode(null);
    (async () => {
      try {
        const { ok: resOk, status: resStatus, data: body } = await requestEnvelope(`/api/workbench/dashboard${requestedProgramId ? `?programId=${encodeURIComponent(requestedProgramId)}` : ''}`, {
          tolerantBody: true,
        });
        if (!resOk) {
          const responseError = body && typeof body === 'object' ? body.error : null;
          throw new Error(responseError || `Failed to load cycles (${resStatus})`);
        }
        if (cyclesLoadRef.current !== token) return;
        cyclesGenerationRef.current += 1;
        setCyclesGeneration(cyclesGenerationRef.current);
        setCycles(body.cycles || []);
        setPrograms(Array.isArray(body.programs) ? body.programs : []);
        setResolvedProgramId(body.programId || '');
        setStageProgramIds(Array.isArray(body.stageProgramIds) ? body.stageProgramIds : []);
        setDefaultCycleCode(body.defaultCycleCode || null);
        setLoadedProgramKey(requestedProgramId);
      } catch (e) {
        if (cyclesLoadRef.current === token) setCyclesError(e.message);
      } finally {
        if (cyclesLoadRef.current === token) setLoadingCycles(false);
      }
    })();
    return () => { cyclesLoadRef.current += 1; };
  }, [ready, requestedProgramId, cyclesAttempt]);

  // The cycle the panels see: the URL's cycle when it has one, else the
  // working cycle, which is written back so the URL stays honest. Compared
  // against this render's location (not the ref) so an adoption committed by
  // the effect above cannot be undone by this one.
  const cyclesReady = !loadingCycles && !cyclesError && loadedProgramKey === requestedProgramId;
  const urlCycleCode = location.cycleCode;
  // A fully explicit program + cycle URL is sufficient to start the request
  // row read while the cycle metadata catches up. The default path still waits
  // for the server-resolved program/cycle before loading rows.
  const explicitCycleArm = Boolean(requestedProgramId && urlCycleCode);
  const cycleCode = cyclesReady ? (urlCycleCode || defaultCycleCode) : null;
  const requestListCycleCode = cyclesReady ? cycleCode : (explicitCycleArm ? urlCycleCode : null);
  const visiblePrograms = cyclesReady ? programs : [];
  const visibleCycles = cyclesReady ? cycles : [];
  const cycleOptions = cycleCode && !visibleCycles.some((cycle) => cycle.code === cycleCode)
    ? [...visibleCycles, { code: cycleCode, label: cycleCodeToLabel(cycleCode) || cycleCode }]
    : visibleCycles;
  useEffect(() => {
    if (!cyclesReady || !cycleCode || cycleCode === urlCycleCode) return;
    navigate({ cycleCode });
  }, [cyclesReady, cycleCode, urlCycleCode, navigate]);

  const patchCycleCounts = useCallback((code, { myDelta = 0, mySetAsideDelta = 0 }, generation) => {
    if (generation !== cyclesGenerationRef.current) return;
    setCycles((previousCycles) => previousCycles.map((cycle) => {
      if (cycle.code !== code) return cycle;
      const myCount = Math.max(0, Number(cycle.myCount) || 0);
      const mySetAsideCount = Math.max(0, Number(cycle.mySetAsideCount) || 0);
      return {
        ...cycle,
        myCount: Math.max(0, myCount + myDelta),
        mySetAsideCount: Math.max(0, mySetAsideCount + mySetAsideDelta),
      };
    }));
  }, []);

  // The URL's program shows immediately on a change; otherwise the server's default.
  const programId = location.programId || resolvedProgramId;
  const changeProgram = (nextProgramId) => {
    if (!nextProgramId || nextProgramId === programId) return;
    // A new program has its own cycle list; the cycle resolves from it.
    navigate({ programId: nextProgramId, cycleCode: '' }, { push: true });
  };

  // Final writeups and Awardees do not accept a program filter (their data
  // contracts are cycle-only, not program-scoped), but the select still
  // drives which cycle list loads, so it stays live on those views; the
  // hint explains that the rows themselves are not filtered by program.
  // Layout. Known once the cycle list has loaded; until then a 2027-or-later
  // (or not yet resolved) cycle is "pending", so the tabs never flash from one
  // set to the other and an old link is not mapped before the program is known.
  const stageLayout = phaseRelease && cyclesReady && isStageLayout({ cycleCode, programId, stageProgramIds });
  const layoutPending = phaseRelease && !cyclesReady && !cyclesError && (!urlCycleCode || isStageLayoutCycle(urlCycleCode));
  const { view, section } = resolveWorkbenchView(location, stageLayout);
  const selectedCycle = visibleCycles.find((cycle) => cycle.code === cycleCode);
  const myCount = cyclesReady ? Math.max(0, Number(selectedCycle?.myCount) || 0) : undefined;
  // Someone who leads no requests in the cycle opens on "All in program",
  // unless they chose "Assigned to me" (then the address says so).
  const stageScope = location.scopeSet ? location.scope : (cyclesReady && myCount === 0 ? 'all' : 'my');
  const chooseScope = (scope) => navigate({ scope, scopeSet: true });
  // The explicit program + cycle address starts the row read before the cycle
  // list returns, as the Request list does; a non-stage program discards it.
  const rowsState = useJ27CycleRows({
    enabled: stageLayout || (layoutPending && explicitCycleArm),
    programId,
    cycleCode: requestListCycleCode,
    scope: stageScope,
  });
  // Test requests are hidden unless staff choose to show them (owner, 2026-12-06);
  // the tab counts follow what the lists show.
  const [showTestRequests, setShowTestRequests] = useShowTestRequests();
  const countedRows = showTestRequests ? rowsState.rows : rowsState.rows.filter((row) => !isTestRequestRow(row));
  // Ask model PR 2 (B9): Initial Assessment counts what you can act on here; the
  // viewer rides the rows' snapshot. B12: a kept snapshot after a failed refresh is not current.
  const counts = stageLayout && rowsState.hasSnapshot ? tabCounts(countedRows, rowsState.viewer) : {};
  const countsStale = Boolean(stageLayout && rowsState.hasSnapshot && rowsState.error);
  // The server's assigned count leaves test requests out; add the caller's own
  // shown test rows so the badge matches the list (rows carry isMine in either scope).
  const myShownTests = showTestRequests ? rowsState.rows.filter((row) => isTestRequestRow(row) && row.isMine).length : 0;

  // The Final writeups panel ignores the program; the Final Assessment request list does not.
  const programHint = view === 'final-writeups' || (stageLayout && view === 'final-assessment' && section === 'writeup-review')
    ? 'Not filtered by program'
    : view === 'awardees'
      ? 'Research programs only'
      : undefined;
  const activeViewMeta = layoutPending ? null : (stageLayout ? J27_VIEWS : VIEWS)[view];
  const listProps = {
    rowsState,
    layoutV2,
    showTestRequests,
    onShowTestRequestsChange: setShowTestRequests,
    loadingCycles: !cyclesReady && !cyclesError && !explicitCycleArm,
    scope: stageScope,
    myCount: myCount === undefined ? undefined : myCount + myShownTests,
    onScopeChange: chooseScope,
    search: location.search,
    onSearchChange: (search) => navigate({ search }),
    showing: location.showing,
    onShowingChange: (showing) => navigate({ showing }),
    showClosed: location.showClosed,
    onShowClosedChange: (showClosed) => navigate({ showClosed }),
    standing: location.standing,
    onStandingChange: (standing) => navigate({ standing }),
    onClearFilters: () => navigate({ search: '', standing: '', showing: 'open' }),
    // This list's address with the resolved program and cycle, so a request opened
    // from it returns here (critique 2026-12-10, keep my place).
    // On the J27 lists the scope shown can be a default worked out from the caller's
    // assignments; Back records it as chosen so it cannot flip if they change meanwhile.
    // The signed-in profile, so a list's saved order is offered as Next only to them (critique Stage 2).
    viewerProfileId,
    backQuery: buildWorkbenchHref({
      ...location, programId, cycleCode: cycleCode || '',
      ...(stageLayout ? { scope: stageScope, scopeSet: true } : {}),
    }).split('?')[1] || '',
  };
  const sectionSwitch = stageLayout && STAGE_SECTION[view]
    ? <SectionSwitch section={section} second={STAGE_SECTION[view]} onChange={(next) => navigate({ view, section: next, search: '' })} />
    : null;

  return (
    <Layout title="Workbench">
      {/* DESIGN.md Page Structure: left header with the program/cycle filters
          and request search on the title row; content starts right below. */}
      <div className={stageLayout ? 'py-2' : 'pt-6 pb-5'}>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <h1 className="text-2xl font-semibold text-gray-900">Workbench</h1>
          <div className="flex flex-wrap items-end gap-3">
            <ToolbarSelect
              id="workbench-program"
              label="Grant program"
              value={programId}
              disabled={!cyclesReady || programs.length === 0}
              onChange={(e) => changeProgram(e.target.value)}
              aria-describedby={programHint ? 'workbench-program-hint' : undefined}
              className="w-56"
            >
              {visiblePrograms.length === 0 && <option value="">Loading programs…</option>}
              {visiblePrograms.map((program) => (
                <option key={program.programId} value={program.programId}>{program.name}</option>
              ))}
            </ToolbarSelect>
            <ToolbarSelect
              id="workbench-cycle"
              label="Grant cycle"
              value={cycleCode || ''}
              disabled={!cyclesReady || cycleOptions.length === 0}
              onChange={(e) => navigate({ cycleCode: e.target.value, uncycled: false }, { push: true })}
              className="w-48"
            >
              {cyclesReady && !cycleCode && (
                <option value="">{cycleOptions.length ? 'Select a cycle…' : 'No cycles available'}</option>
              )}
              {cycleOptions.map((c) => (
                <option key={c.code} value={c.code}>{c.label || c.code}</option>
              ))}
            </ToolbarSelect>
            <button
              type="button"
              id="workbench-locator-toggle"
              aria-expanded={locatorOpen}
              aria-controls="workbench-locator-panel"
              onClick={() => setLocatorOpen((open) => !open)}
              className={`inline-flex h-12 items-center gap-2 rounded-xl border px-4 text-sm font-semibold shadow-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-2 ${
                locatorOpen
                  ? 'border-gray-900 bg-gray-900 text-white'
                  : 'border-gray-300 bg-white text-gray-900 hover:bg-gray-50'
              }`}
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
                <circle cx="11" cy="11" r="6.5" />
                <path strokeLinecap="round" d="m20 20-4.2-4.2" />
              </svg>
              Find and open a request
            </button>
          </div>
        </div>
        {programHint && (
          <p id="workbench-program-hint" className="mt-2 text-right text-xs text-gray-500">{programHint}</p>
        )}
        {locatorOpen && programId && (
          <div id="workbench-locator-panel" role="region" aria-labelledby="workbench-locator-toggle" className="mt-4 rounded-xl border border-gray-200 bg-white p-4">
            <p className="mb-3 text-sm text-gray-600">
              Search current and past requests. Search options do not change the Workbench context.
            </p>
            <RequestLocator key={programId} programId={programId} backQuery={listProps.backQuery} />
          </div>
        )}
      </div>

      {j27IntegrityEnabled && <IntegrityAlerts />}

      {cyclesError && (
        <div className="mb-6 p-4 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm" role="alert">
          {cyclesError}{' '}
          <button type="button" className="underline font-medium" onClick={() => setCyclesAttempt((n) => n + 1)}>Try again</button>
        </div>
      )}

      <WorkbenchViewsNav
        activeKey={view}
        cycleCode={cycleCode}
        programId={location.programId}
        scope={stageLayout ? stageScope : location.scope}
        scopeSet={stageLayout ? location.scopeSet : false}
        counts={counts}
        countLabels={IA_COUNT_LABELS}
        stale={countsStale}
        layout={layoutPending ? 'pending' : stageLayout ? 'j27' : 'legacy'}
      />

      {/* Phase-list plan part A: the J27 phase tabs drop the description sentence. */}
      {activeViewMeta?.description && !(stageLayout && (view === 'requests' || J27_PHASE_TABS.includes(view))) && (
        <p className="mb-5 text-sm text-gray-600">{activeViewMeta.description}</p>
      )}

      {cyclesReady && !cycleCode ? (
        <div className="rounded-xl border border-gray-200 bg-white p-6 text-sm text-gray-600" role="status">
          {cycleOptions.length
            ? 'Select a grant cycle to view this workspace.'
            : 'No grant cycles are available for this program. Use Find and open a request to look up an individual request.'}
        </div>
      ) : layoutPending ? (
        <div role="status" aria-label="Loading Workbench"><span className="sr-only">Loading Workbench…</span><PlaceholderRows /></div>
      ) : stageLayout && (view === 'requests' || view === 'initial-assessment') ? (
        <J27RequestList key={`${programId}:${view}`} tab={view} {...listProps}
          onOpenTask={(standing) => navigate({
            view: 'initial-assessment', programId, cycleCode, scope: stageScope, scopeSet: true,
            standing, section: '', search: '', showing: 'open', showClosed: false,
          }, { push: true })}
          meetingHref={view === 'initial-assessment' && cycleCode
            ? `/workbench/triage-meeting?cycleCode=${encodeURIComponent(cycleCode)}` : null} />
      ) : stageLayout && view === 'peer-review' && section !== 'reviewers' ? (
        <J27RequestList key={`${programId}:${view}`} tab={view} {...listProps} leading={sectionSwitch} />
      ) : stageLayout && view === 'peer-review' ? (
        <>
          <div className="mb-4">{sectionSwitch}</div>
          <ReviewerFollowUpPanel
            key={programId}
            programId={programId}
            backQuery={listProps.backQuery}
            cycleCode={cycleCode}
            loadingCycles={!cyclesReady && !cyclesError}
            previewReadOnly={previewReadOnly}
            scope={stageScope}
            reviewersView={location.reviewersView}
            search={location.search}
            onScopeChange={chooseScope}
            onReviewersViewChange={(reviewersView) => navigate({ reviewersView })}
            onSearchChange={(search) => navigate({ search })}
            showTestRequests={showTestRequests}
            onShowTestRequestsChange={setShowTestRequests}
          />
        </>
      ) : view === 'requests' ? (
        <RequestListPanel
          key={programId}
          programId={programId}
          cycleCode={requestListCycleCode}
          cycles={visibleCycles}
          cyclesGeneration={cyclesGeneration}
          patchCycleCounts={patchCycleCounts}
          loadingCycles={!cyclesReady && !cyclesError}
          scope={location.scope}
          includeSetAside={location.includeSetAside}
          onScopeChange={(scope) => navigate({ scope })}
          onIncludeSetAsideChange={(includeSetAside) => navigate({ includeSetAside })}
          cycleMetadataReady={cyclesReady}
          allowRowsWhileCyclesLoading={explicitCycleArm}
          showTestRequests={showTestRequests}
          onShowTestRequestsChange={setShowTestRequests}
        />
      ) : view === 'reviewer-follow-up' ? (
        <ReviewerFollowUpPanel
          key={programId}
          programId={programId}
          backQuery={listProps.backQuery}
          cycleCode={cycleCode}
          loadingCycles={!cyclesReady && !cyclesError}
          previewReadOnly={previewReadOnly}
          scope={location.scope}
          reviewersView={location.reviewersView}
          search={location.search}
          onScopeChange={(scope) => navigate({ scope })}
          onReviewersViewChange={(reviewersView) => navigate({ reviewersView })}
          onSearchChange={(search) => navigate({ search })}
          showTestRequests={showTestRequests}
          onShowTestRequestsChange={setShowTestRequests}
        />
      ) : stageLayout && (view === 'deliberations' || view === 'final-assessment') && !section ? (
        <J27RequestList key={`${programId}:${view}`} tab={view} {...listProps} leading={sectionSwitch} />
      ) : view === 'final-writeups' || view === 'final-assessment' ? (
        <>
        {sectionSwitch && <div className="mb-4">{sectionSwitch}</div>}
        <FinalWriteupsPanel
          cycleCode={cycleCode}
          loadingCycles={!cyclesReady && !cyclesError}
          writeupsView={location.writeupsView}
          pd={location.pd}
          search={location.search}
          uncycled={location.uncycled}
          onWriteupsViewChange={(writeupsView) => navigate({ writeupsView })}
          onPdChange={(pd) => navigate({ pd })}
          onSearchChange={(search) => navigate({ search })}
          onUncycledChange={(uncycled) => navigate({ uncycled }, { push: true })}
          onCycleChange={(code) => navigate({ cycleCode: code, uncycled: false }, { push: true })}
          showTestRequests={showTestRequests}
          onShowTestRequestsChange={setShowTestRequests}
        />
        </>
      ) : view === 'staff-deliberations' || view === 'deliberations' ? (
        <>
        {sectionSwitch && <div className="mb-4">{sectionSwitch}</div>}
        <StaffDeliberationsPanel
          programId={programId}
          cycleCode={cycleCode}
          loadingCycles={!cyclesReady && !cyclesError}
          scope={stageLayout ? stageScope : location.scope}
          onScopeChange={stageLayout ? chooseScope : (scope) => navigate({ scope })}
          showTestRequests={showTestRequests}
          onShowTestRequestsChange={setShowTestRequests}
        />
        </>
      ) : view === 'awardees' ? (
        <AwardeesPanel
          cycleCode={cycleCode}
          loadingCycles={!cyclesReady && !cyclesError}
          scope={stageLayout ? stageScope : location.scope}
          onScopeChange={stageLayout ? chooseScope : (scope) => navigate({ scope })}
          onCycleChange={(code) => navigate({ cycleCode: code }, { push: true })}
        />
      ) : (
        <InitialAssessmentsPanel cycleCode={cycleCode} loadingCycles={!cyclesReady && !cyclesError}
          showTestRequests={showTestRequests} onShowTestRequestsChange={setShowTestRequests} />
      )}
    </Layout>
  );
}

export default WorkbenchShell;
