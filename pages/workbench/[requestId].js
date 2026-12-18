/**
 * Request Workbench shell. Sandbox J27 development uses five workflow phases,
 * with legacy tab links resolved to their existing components. Other targets
 * retain the existing tab layout. Existing server authorization and storage
 * contracts are unchanged. Reviewer `sub` navigation remains independent of
 * phase `section` navigation.
 */

import { j27IntegrityTarget, j27ChairsRecommendationEnabled, j27ChairsRecommendationRehearsalRequestId, j27IntegritySimulationRequestIds } from '../../lib/utils/j27-integrity-readiness';
import { rationaleFieldReady, reviewSummaryFieldsReady, rosterFieldReady } from '../../lib/utils/workbench-field-readiness';
import { workbenchPhaseReleaseAdmitted } from '../../lib/utils/workbench-phase-release';
import TriageRecommendation from '../../shared/components/workbench/TriageRecommendation';
import AdvisorPicks from '../../shared/components/workbench/AdvisorPicks';
import { usePdNotesStore, isDirty } from '../../shared/utils/usePdNotesStore';
import { staffVisibleText } from '../../shared/utils/staff-html';
import AssessmentForm from '../../shared/components/workbench/AssessmentForm';
import MeetingRoster from '../../shared/components/workbench/MeetingRoster';
import StaffVisitAssessment from '../../shared/components/workbench/StaffVisitAssessment';
import StaffReviewSummary from '../../shared/components/workbench/StaffReviewSummary';
import OfframpControl from '../../shared/components/workbench/OfframpControl';
import PdNotesPanel from '../../shared/components/workbench/PdNotesEditor';
import { DiscussionProvider, DraftNotice } from '../../shared/components/workbench/ProposalDiscussion';
import InitialAssessmentJobs from '../../shared/components/workbench/InitialAssessmentJobs';
import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/router';
import { useSession } from 'next-auth/react';
import Link from 'next/link';
import Layout, { Card } from '../../shared/components/Layout';
import RequireAppAccess from '../../shared/components/RequireAppAccess';
import TestRequestBadge from '../../shared/components/TestRequestBadge';
import J27StageStrip from '../../shared/components/workbench/J27StageStrip';
import { validJ27Viewer } from '../../shared/components/workbench/useJ27CycleRows';
import useReviewerProgress from '../../shared/components/workbench/useReviewerProgress';
import { deriveJ27PageStage } from '../../shared/utils/j27PageStage';
import { useAppAccess } from '../../shared/context/AppAccessContext';
import { useProfile } from '../../shared/context/ProfileContext';
import { readEmailSignaturePreference } from '../../shared/config/reviewerFinderPreferences';
import { evaluationLayoutForRequest } from '../../shared/components/reviewers/CandidateEvaluationContext';
import ReviewersTab from '../../shared/components/reviewers/ReviewersTab';
import ReviewsTab from '../../shared/components/workbench/ReviewsTab';
import ConsultantFeedbackSection from '../../shared/components/workbench/ConsultantFeedbackSection';
import { deriveRecorded } from '../../lib/services/workbench/j27-read-model';
import { isChairsRecommendationEditable } from '../../shared/config/j27Scoring';
import ScoringCard from '../../shared/components/workbench/ScoringCard';
import ProposalTab, { FieldPrimer, ProposalReadLine } from '../../shared/components/workbench/ProposalTab';
import { ApplicantAnswers, IntakeFindings } from '../../shared/components/workbench/IntakeFields';
import IntegrityTab from '../../shared/components/workbench/IntegrityTab';
import OverviewTab from '../../shared/components/workbench/OverviewTab';
import AwardeeTab from '../../shared/components/workbench/AwardeeTab';
import InitialAssessmentTab from '../../shared/components/workbench/InitialAssessmentTab';
import StaffDeliberationsTab from '../../shared/components/workbench/StaffDeliberationsTab';
import ReviewPanelTab from '../../shared/components/workbench/ReviewPanelTab';
import FinalWriteupTab from '../../shared/components/workbench/FinalWriteupTab';
import { computeCanManage } from '../../shared/components/reviewers/reviewer-modes';
import { requestEnvelope } from '../../shared/utils/api-request';
import { classifyTarget } from '../../lib/dataverse/core/interlock';
import useRequestLeaveGuard, { hasDraft, reportDraft } from '../../shared/components/workbench/useRequestLeaveGuard';
import { isGuid } from '../../lib/utils/guid';
import { openedSet, recordOpened, lastRequestTab, rememberRequestTab } from '../../shared/utils/useOpenedRequests';
import { awaitingRecommendation, LIST_SNAPSHOT_PREFIX, listQueue, markRecommendationSaved } from '../../shared/utils/listSnapshots';
import { j27RequestHref } from '../../shared/components/workbench/J27RequestList';
import { workbenchBackHref } from '../../shared/components/workbench/workbench-location';
import { requestLayoutMode } from '../../lib/utils/workbench-request-layout';
import { useRequestLayout } from '../../shared/components/workbench/request-layout';
import { J27StatusDetails, J27StatusLine, j27StatusModel } from '../../shared/components/workbench/J27StatusLine';

// Resolve same-tab queue navigation before paint without touching storage on the server.
const useQueueLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

// Implemented tabs: Overview, Proposal, Initial Assessment, Reviewers, Reviews,
// Review Panel (S511; visible only with the `review-panel` app grant — `gate`),
// Staff Deliberations (the merged site-visit writeup workspace, S466), Awardee,
// Final Writeup now supplies the governed group-review handoff and Word launch.
// A tab with `gate` is hidden (and its deep link falls back to Overview) unless
// useAppAccess().hasAccess(gate) is true — fail-closed while access loads.
const TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'proposal', label: 'Proposal' },
  { key: 'integrity', label: 'Integrity', gate: 'integrity-screener' },
  { key: 'initial-writeup', label: 'Initial Assessment' },
  { key: 'reviewers', label: 'Reviewers' },
  { key: 'reviews', label: 'Reviews' },
  { key: 'review-panel', label: 'Review Panel', gate: 'review-panel' },
  { key: 'staff-deliberations', label: 'Staff Deliberations' },
  { key: 'final-writeup', label: 'Final writeup' },
  { key: 'awardee', label: 'Awardee' },
];
/** Tabs the current viewer may see: ungated tabs always; gated tabs only when the app grant is present. */
export function visibleTabsFor(hasAccess) {
  return TABS.filter((t) => !t.gate || (typeof hasAccess === 'function' && hasAccess(t.gate) === true));
}
// Deep links and onSelectTab callers from before the S466 merge keep working.
const LEGACY_TAB_ALIASES = {
  'pre-site-visit': 'staff-deliberations',
  'site-visit': 'staff-deliberations',
};

// Preserve the existing section key for saved links.
const AI_REVIEW_PANEL = { key: 'group-review', label: 'AI Review Panel' };

export function resolveRequestTab(query, asPath, { phaseLayout, showAwardee, showInitialRationale, hasAccess, waitingForContext, resumeTab }) {
  const phaseTabs = [
    { key: 'overview', label: 'Overview' },
    { key: 'initial-assessment', label: 'Initial Assessment' },
    { key: 'peer-review', label: 'Peer Review' },
    { key: 'deliberations', label: 'Deliberations' },
    { key: 'final-assessment', label: 'Final Assessment' },
    ...(showAwardee ? [{ key: 'awardee', label: 'Awardee' }] : []),
  ];
  const visibleTabs = phaseLayout ? phaseTabs : visibleTabsFor(hasAccess);
  const visibleTabKeys = new Set(visibleTabs.map((t) => t.key));
  const defaultTab = (phaseLayout || waitingForContext) && query.tab == null ? resumeTab : null;
  const rawTabParam = typeof query.tab === 'string' ? query.tab : defaultTab;
  const phaseLinkPending = waitingForContext
    && ['initial-assessment', 'peer-review', 'deliberations', 'final-assessment', 'overview', 'awardee'].includes(rawTabParam);
  const tabParam = rawTabParam ? (LEGACY_TAB_ALIASES[rawTabParam] || rawTabParam) : null;
  const legacySections = {
    // The proposal, its abstract and documents now live on the Overview.
    proposal: ['overview', null],
    integrity: ['initial-assessment', 'integrity'],
    'initial-writeup': ['initial-assessment', 'assessment'],
    reviewers: ['peer-review', 'panel'],
    reviews: ['peer-review', 'reports'],
    'review-panel': ['peer-review', 'group-review'],
    'staff-deliberations': ['deliberations', null],
    'final-writeup': ['final-assessment', null],
  };
  const legacy = phaseLayout && tabParam === 'staff-deliberations'
    && asPath?.endsWith('#deliberations-writeup')
    ? legacySections['final-writeup']
    : phaseLayout ? legacySections[tabParam] : null;
  // Preserve the former Overview/Awardee bookmark for requests with an award.
  const awardeeBookmark = showAwardee && tabParam === 'overview' && query.section === 'awardee';
  const phase = awardeeBookmark ? 'awardee'
    : legacy?.[0] || (tabParam && visibleTabKeys.has(tabParam) ? tabParam : 'overview');
  const requestedSection = legacy?.[1] || (typeof query.section === 'string' ? query.section : null);
  const sections = !phaseLayout ? [] : phase === 'initial-assessment' ? [
    { key: 'proposal', label: showInitialRationale ? 'Assessment' : 'Proposal' },
    ...(hasAccess('integrity-screener') === true ? [{ key: 'integrity', label: 'Integrity' }] : []),
    // Keep the route for existing document links while staff use the in-app assessment.
    { key: 'assessment', label: 'Assessment', legacyOnly: showInitialRationale },
  ] : phase === 'peer-review' ? [
    { key: 'panel', label: 'Reviewers' }, { key: 'reports', label: 'Reports' },
    ...(hasAccess('review-panel') === true ? [AI_REVIEW_PANEL] : []),
  ] : [];
  const section = sections.some((item) => item.key === requestedSection) ? requestedSection : sections[0]?.key;
  const visibleSections = sections.filter((item) => !item.legacyOnly);
  const phaseContent = {
    'initial-assessment': { proposal: 'proposal', integrity: 'integrity', assessment: 'initial-writeup' },
    'peer-review': { panel: 'reviewers', reports: 'reviews', 'group-review': 'review-panel' },
    awardee: { default: 'awardee' },
    deliberations: { default: 'staff-deliberations' },
    'final-assessment': { default: 'final-writeup' },
  };
  const activeTab = phaseLayout ? (phaseContent[phase]?.[section || 'default'] || 'overview')
    : (tabParam && visibleTabKeys.has(tabParam) ? tabParam : 'overview');
  return { phaseTabs, visibleTabs, phaseLinkPending, legacySections, phase, section, visibleSections, activeTab };
}

const queueLinkClass = 'rounded-md border border-gray-300 bg-white px-1 py-2 text-center font-medium hover:border-gray-400 hover:bg-gray-50 focus-visible:ring-2 focus-visible:ring-blue-600 sm:px-3';

export function WorkbenchRequest({ previewReadOnly = false, staffReviewSummary = false, meetingRosterEnabled = false, initialRationaleEnabled = false, chairsRecommendationEnabled = false, chairsRecommendationRehearsalRequestId = null, integritySimulationIds = [], automaticIntegrityEnabled = false, requestLayout = 'off' }) {
  const router = useRouter();
  const { data: session } = useSession();
  const { isSuperuser, hasAccess, isLoading: accessLoading } = useAppAccess();
  const layoutChoice = useRequestLayout(requestLayout, { isSuperuser, accessLoading });
  const { preferences } = useProfile();
  const requestId = typeof router.query.requestId === 'string' ? router.query.requestId.toLowerCase() : null;

  const [ctx, setCtx] = useState(null);
  const [ctxOwnerGeneration, setCtxOwnerGeneration] = useState(-1);
  const [error, setError] = useState(null);
  const [errorRequestId, setErrorRequestId] = useState(null);
  const ctxLoadGeneration = useRef(0);
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [draftRemoved, setDraftRemoved] = useState(false);
  const tabScrollerRef = useRef(null);
  const routeRequestId = requestId || null;
  // Exact match: isGuid trims, but the load below compares the untrimmed route id.
  const routeIsRecordId = !!routeRequestId && routeRequestId === routeRequestId.trim() && isGuid(routeRequestId);
  const routeKey = routeRequestId || '';
  const [visitEditorRequestId, setVisitEditorRequestId] = useState(null);
  const [rationaleEditorRequestId, setRationaleEditorRequestId] = useState(null);
  // Step E (plan C7): facts the tabs already load, keyed by request so a
  // navigation never carries one request's reads into another's stage.
  const [j27Facts, setJ27Facts] = useState({ requestId: null });
  const j27RouteRef = useRef('');
  j27RouteRef.current = routeKey;
  // Only the request on the current route may report facts: a late callback from a
  // previous request is dropped, never merged and never allowed to replace the set.
  // Each report is stamped with the order it landed in, so the composer can let
  // the latest report of a shared key win (j27PageStage.js composeJ27PageInput).
  const j27ReportSeq = useRef(0);
  const reportJ27Facts = useCallback((factsRequestId, patch) => {
    const key = String(factsRequestId || '').toLowerCase();
    if (!key || key !== j27RouteRef.current) return;
    j27ReportSeq.current += 1;
    const stamp = Object.fromEntries(Object.keys(patch || {}).map((name) => [name, j27ReportSeq.current]));
    setJ27Facts((prev) => (prev.requestId === key
      ? { ...prev, ...patch, order: { ...(prev.order || {}), ...stamp } }
      : { requestId: key, ...patch, order: stamp }));
  }, []);
  useEffect(() => { setJ27Facts({ requestId: routeKey }); }, [routeKey]);
  const routeStateRef = useRef({ key: routeKey, generation: 0 });
  if (routeStateRef.current.key !== routeKey) {
    routeStateRef.current = {
      key: routeKey,
      generation: routeStateRef.current.generation + 1,
    };
  }
  const routeGeneration = routeStateRef.current.generation;
  const contextMatchesRoute = !!routeRequestId
    && typeof ctx?.requestId === 'string'
    && ctx.requestId.toLowerCase() === routeRequestId.toLowerCase();
  const visibleContext = contextMatchesRoute && ctxOwnerGeneration === routeGeneration ? ctx : null;
  // First visit opens Overview (owner, 2026-12-09): remember this request once its
  // context has loaded for this route. Stale, denied and failed loads record nothing.
  const openedRequestId = visibleContext?.requestId || null;
  useEffect(() => { if (openedRequestId) recordOpened(openedRequestId); }, [openedRequestId]);
  // The strip needs reviewer counts on whichever tab the request opens on (a Peer
  // Review list row links to the Peer Review tab), so a 2027-or-later page loads the
  // rollup here and the Overview reads this state (C7 amendment, 2026-11-12).
  // Each opening of the Overview reads the counts again, as the Overview's own fetch
  // did on every mount, so guidance is current after invitations or reports.
  const [overviewVisit, setOverviewVisit] = useState(0);
  const j27ReviewerProgress = useReviewerProgress(visibleContext?.j27 ? routeRequestId : null, overviewVisit);
  useEffect(() => {
    if (visibleContext?.j27 && routeRequestId && j27ReviewerProgress.status !== 'loading') {
      reportJ27Facts(routeRequestId, { progress: j27ReviewerProgress });
    }
  }, [visibleContext, routeRequestId, j27ReviewerProgress, reportJ27Facts]);
  const j27Stage = useMemo(() => (visibleContext?.j27?.input
    ? deriveJ27PageStage(visibleContext.j27.input, j27Facts.requestId === routeKey ? j27Facts : {})
    : null), [visibleContext, j27Facts, routeKey]);
  const visibleError = error && errorRequestId?.toLowerCase() === routeRequestId?.toLowerCase()
    ? error
    : null;

  // The redesigned shell follows the same sandbox boundary as the tested fields.
  // The server decides per request (phase-admission.js via resolve-request); the prop only says the
  // deployment could admit any, so a phase address waits for the context instead of flashing the old tabs.
  const phaseLayout = staffReviewSummary && visibleContext?.phaseLayout === true;
  const showInitialRationale = phaseLayout && initialRationaleEnabled;
  const rehearsalIds = chairsRecommendationRehearsalRequestId ? [chairsRecommendationRehearsalRequestId] : integritySimulationIds;
  const showChairsRecommendation = showInitialRationale && chairsRecommendationEnabled && (rehearsalIds.length
    ? rehearsalIds.includes(routeKey) : visibleContext.isTestRequest === true);
  const showAwardee = phaseLayout && visibleContext.statusClass === 'DECIDED_AWARD';
  const viewerProfileId = session?.user?.profileId ?? null;
  // Snapshot on entry only. Switching tabs must not rewrite the destination
  // of a previous history entry that had no explicit tab.
  const resumeTab = useMemo(() => layoutChoice.v2 && staffReviewSummary
    ? lastRequestTab(viewerProfileId, routeKey) : null,
  [layoutChoice.v2, staffReviewSummary, viewerProfileId, routeKey]);
  const layout = { resumeTab, phaseLayout, showAwardee, showInitialRationale, hasAccess,
    waitingForContext: staffReviewSummary && !visibleContext };
  const { phaseTabs, visibleTabs, phaseLinkPending, legacySections, phase, section, visibleSections, activeTab }
    = resolveRequestTab(router.query, router.asPath, layout);

  const reviewerSurfaceReadOnly = previewReadOnly && ['reviewers', 'reviews'].includes(activeTab);
  // Layout v2 (WORKBENCH_REQUEST_LAYOUT): only the phase shell has the v2 frame.
  const layoutV2 = phaseLayout && layoutChoice.v2;
  useEffect(() => {
    if (layoutV2 && openedRequestId) rememberRequestTab(viewerProfileId, openedRequestId, phase);
  }, [layoutV2, openedRequestId, viewerProfileId, phase]);
  const j27StatusModelForPage = useMemo(() => (layoutV2 && j27Stage ? j27StatusModel({
    stage: j27Stage, viewer: validJ27Viewer(visibleContext?.viewer),
    viewerIsLead: visibleContext?.viewerIsLead === true, leadName: visibleContext?.programDirector || null,
  }) : null), [layoutV2, j27Stage, visibleContext]);
  const editingInitialRationale = showInitialRationale && activeTab === 'proposal';


  useEffect(() => {
    if (editingInitialRationale) setRationaleEditorRequestId(routeRequestId);
  }, [editingInitialRationale, routeRequestId]);


  useEffect(() => {
    if (activeTab === 'staff-deliberations') setVisitEditorRequestId(routeRequestId);
  }, [activeTab, routeRequestId]);

  const panelOpen = phaseLayout && activeTab === 'proposal';
  const keepAssessment = showInitialRationale && (panelOpen || rationaleEditorRequestId === routeKey);
  const notesStore = usePdNotesStore();
  const { load: loadNotes, dismiss, get: getNotes } = notesStore;
  const notes = notesStore.entries[routeKey];
  const needsNotes = phaseLayout && (phase === 'overview' || phase === 'initial-assessment');
  useEffect(() => {
    // Recheck the live entry for Strict Mode's second effect.
    if (needsNotes && getNotes(routeKey).status === 'idle') loadNotes(routeKey);
  }, [needsNotes, routeKey, notes?.status, loadNotes, getNotes]);
  const notesDirty = phaseLayout && isDirty(notes);
  useEffect(() => {
    reportDraft('notes', notesDirty);
    return () => reportDraft('notes', false);
  }, [notesDirty, routeKey]);

  const [focusRequest, setFocusRequest] = useState(null);
  const navigation = useRef(null);
  const events = router.events;
  // The router may render the new request before it emits completion.
  const committedNotesId = useRef(routeKey);
  if (!committedNotesId.current && routeKey) committedNotesId.current = routeKey;
  useEffect(() => {
    if (!events) return;
    const cancel = () => { navigation.current = null; setFocusRequest(null); };
    const start = url => {
      const target = navigation.current;
      // Next may emit the start asynchronously. Consume only our own first start.
      const { pathname, searchParams } = new URL(url, window.location.href);
      if (target && !target.started && pathname.toLowerCase() === '/workbench/' + target.id
        && searchParams.get('tab') === 'initial-assessment'
        && searchParams.get('section') === target.section) target.started = true;
      else cancel();
    };
    const departed = url => {
      const path = new URL(url, window.location.href).pathname.toLowerCase();
      const next = path.match(/^\/workbench\/([^/]+)\/?$/)?.[1] || '';
      if (committedNotesId.current && committedNotesId.current !== next) dismiss(committedNotesId.current);
      committedNotesId.current = next;
    };
    events.on('routeChangeStart', start);
    events.on('hashChangeStart', cancel);
    events.on('routeChangeComplete', departed);
    return () => {
      events.off('routeChangeStart', start);
      events.off('hashChangeStart', cancel);
      events.off('routeChangeComplete', departed);
    };
  }, [events, dismiss]);
  useRequestLeaveGuard(routeKey, (query, hash) => resolveRequestTab(query, hash, layout));

  useEffect(() => {
    if (!focusRequest || focusRequest.id !== routeKey || phase !== 'initial-assessment'
      || section !== focusRequest.section) return;
    const region = document.getElementById(section === 'integrity' ? 'integrity-section' : 'decision-panel');
    if (!region) return;
    const selectors = {
      recommend: 'input[type="radio"]',
      'write-rationale': '[aria-label="Staff rationale"] [contenteditable="true"], textarea[aria-label="Staff rationale"]',
      'record-drop-reason': '[aria-label="Initial assessment"] select',
      'private-draft': 'textarea[aria-label="Private Claude draft"]',
      notes: '[aria-labelledby="pd-notes-heading"] [contenteditable="true"], [aria-labelledby="pd-notes-heading"] textarea',
      'review-integrity': '#integrity-review-notes',
    };
    const focus = () => {
      const control = (focusRequest.key === 'recommend' && region.querySelector('input[type="radio"]:checked'))
        || region.querySelector(selectors[focusRequest.key]);
      if (!control) return false;
      // Layout v2: PD Notes sit in a folded step of the "What to do here" card.
      const fold = control.closest('details');
      if (fold && !fold.open) fold.open = true;
      // Avoid scrolling a visible decision out of context when the radio
      // buttons mount after the rest of the proposal.
      control.scrollIntoView?.({ block: focusRequest.key === 'recommend' ? 'nearest' : 'center' });
      if (!control.disabled && !control.readOnly) control.focus({ preventScroll: true });
      setFocusRequest(null);
      return true;
    };
    if (focus()) return;
    const fallback = {
      recommend: '[aria-label="Triage recommendation"]',
      'write-rationale': '[aria-label="Staff rationale"]',
      'record-drop-reason': '[aria-label="Initial assessment"]',
      notes: '[aria-labelledby="pd-notes-heading"]',
    }[focusRequest.key];
    const place = fallback && region.querySelector(fallback);
    (place || region).scrollIntoView?.({ block: focusRequest.key === 'recommend' ? 'nearest' : 'start' });
    const observer = new MutationObserver(() => { if (focus()) observer.disconnect(); });
    observer.observe(region, { childList: true, subtree: true, attributes: true, attributeFilter: ['contenteditable'] });
    return () => observer.disconnect();
  }, [focusRequest, phase, section, routeKey]);

  // Returning to the Overview from another tab reads the reviewer counts again;
  // the first load already reads them, so it is not counted as a return.
  const previousTabRef = useRef(activeTab);
  useEffect(() => {
    if (activeTab === 'overview' && previousTabRef.current !== 'overview') setOverviewVisit((n) => n + 1);
    previousTabRef.current = activeTab;
  }, [activeTab]);

  useEffect(() => {
    const scroller = tabScrollerRef.current;
    const activeButton = scroller?.querySelector('[aria-current="page"]');
    if (!scroller || !activeButton || scroller.scrollWidth <= scroller.clientWidth) return;
    scroller.scrollLeft = Math.max(
      0,
      activeButton.offsetLeft - (scroller.clientWidth - activeButton.offsetWidth) / 2,
    );
  }, [activeTab, visibleTabs.length, routeIsRecordId]);

  // Request context (header, PD for the canManage gate, title for the panel).
  // Resolved by GUID — which the route always has — so it loads on direct/
  // bookmarked links too, not only when the dashboard passes ?n= (Codex S209).
  const requestNumber = typeof router.query.n === 'string' ? router.query.n : null;
  // The list this request was opened from (critique 2026-12-10, keep my place).
  const backQuery = typeof router.query.back === 'string' ? router.query.back : '';
  // Critique Stage 2: the order the list showed, saved by the list (shared/utils/listSnapshots.js).
  // Next opens the row below this one, on the tab a list click would; read after
  // mount, since storage is only in the browser.
  const listId = typeof router.query.list === 'string' && isGuid(router.query.list) ? router.query.list.trim().toLowerCase() : '';
  // Keep list navigation available while the destination is resolving.
  // The phase workspace itself still waits for server admission.
  const queueV2 = layoutV2 || (layoutChoice.v2 && staffReviewSummary && !visibleContext);
  const [queue, setQueue] = useState(null);
  const [savedGeneration, setSavedGeneration] = useState(null);
  useQueueLayoutEffect(() => {
    const readQueue = () => {
      const snapshot = listId && routeIsRecordId ? listQueue(listId, viewerProfileId, routeRequestId) : null;
      const linkTo = next => next ? j27RequestHref({ requestId: next.requestId, j27: { phase: next.phase } },
        openedSet(), backQuery, listId, queueV2 ? 'resume' : null) : null;
      setQueue(snapshot ? { ...snapshot, href: linkTo(snapshot.next), previousHref: linkTo(snapshot.previous), listId, viewerProfileId, routeKey } : null);
    };
    readQueue();
    if (!listId) return undefined;
    const onStorage = (event) => {
      if (event.key === null || event.key === LIST_SNAPSHOT_PREFIX + listId) readQueue();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [listId, viewerProfileId, routeRequestId, routeIsRecordId, routeKey, backQuery, queueV2]);
  const currentQueue = queue?.routeKey === routeKey && queue.listId === listId && queue.viewerProfileId === viewerProfileId ? queue : null;
  const nextHref = currentQueue?.href;
  const returnAnchor = queueV2 && currentQueue?.position && backQuery
    ? `#request-${routeRequestId.toLowerCase()}-${currentQueue.next?.requestId || 'end'}` : '';
  // A confirmed save counts immediately, even if the subsequent context refresh fails.
  const awaiting = savedGeneration === routeGeneration ? false : awaitingRecommendation(j27Stage);
  const remaining = currentQueue?.awaitingOthers != null && awaiting != null
    ? currentQueue.awaitingOthers + Number(awaiting) : null;
  const loadCtx = useCallback(async (id, previous = null) => {
    const loadGeneration = (ctxLoadGeneration.current += 1);
    const ownerGeneration = routeGeneration;
    setRefreshFailed(false);
    setError(null);
    setErrorRequestId(null);
    const current = () => ctxLoadGeneration.current === loadGeneration && routeKey === id.toLowerCase()
      && routeStateRef.current.generation === ownerGeneration;
    try {
      const envelope = await requestEnvelope(`/api/workbench/resolve-request?requestId=${encodeURIComponent(id)}`, {
        tolerantBody: true,
      });
      if (!envelope.ok) throw Object.assign(
        new Error(envelope.data?.error || `Failed to load request (${envelope.status})`), { status: envelope.status });
      if (envelope.data?.success !== true || typeof envelope.data.requestId !== 'string'
        || (previous && typeof envelope.data.phaseLayout !== 'boolean')
        || (previous && envelope.data.phaseLayout && (
          (envelope.data.programDirectorId !== null && typeof envelope.data.programDirectorId !== 'string')
          || (envelope.data.phaseIStatus !== null && !Number.isInteger(envelope.data.phaseIStatus))))
        || envelope.data.requestId.toLowerCase() !== id.toLowerCase()) {
        throw new Error('Request context did not match the requested request');
      }
      if (!current()) return false;
      const next = envelope.data;
      if (previous && ((!next.phaseLayout && (hasDraft('notes') || hasDraft('assessment') || hasDraft('recommendation')))
        || (hasDraft('recommendation') && recommendationKey(previous) !== recommendationKey(next)))) {
        setDraftRemoved(true);
      }
      setSavedGeneration(null);
      setCtx(next);
      setCtxOwnerGeneration(ownerGeneration);
      return true;
    } catch (e) {
      if (!current()) return false;
      if (previous && ![401, 403, 404].includes(e.status)) {
        setRefreshFailed(true);
      } else {
        setCtx(null);
        setCtxOwnerGeneration(-1);
        setError(e.message);
        setErrorRequestId(id);
        setDraftRemoved(false);
      }
      return false;
    }
  }, [routeKey, routeGeneration]);

  useEffect(() => {
    setDraftRemoved(false);
    ctxLoadGeneration.current += 1;
    setCtx(null);
    setCtxOwnerGeneration(-1);
    setError(null);
    setErrorRequestId(null);
    if (routeIsRecordId) loadCtx(requestId);
    return () => {
      ctxLoadGeneration.current += 1;
    };
  }, [requestId, routeIsRecordId, loadCtx]);

  const refreshPhaseIStatus = async () => {
    if (routeStateRef.current.generation !== routeGeneration) return false;
    // A save on this page makes the Overview's earlier memo reads stale: drop them so
    // the reloaded server context decides the strip (Codex PR 2 review).
    setJ27Facts((prev) => (prev.overview
      ? { ...prev, overview: { ...prev.overview, rationale: undefined, review: undefined, visit: undefined } }
      : prev));
    return loadCtx(routeRequestId, visibleContext);
  };

  const recommendationSaved = () => {
    if (routeStateRef.current.generation !== routeGeneration) return;
    setSavedGeneration(routeGeneration);
    markRecommendationSaved(listId, viewerProfileId, routeKey);
    return refreshPhaseIStatus();
  };

  const selectTab = async (key, nextSection, focusKey) => {
    const target = focusKey && { id: routeKey, key: focusKey, section: nextSection };
    navigation.current = null;
    if (target && phase === key && section === nextSection) {
      setFocusRequest(target);
      return;
    }
    navigation.current = target;
    setFocusRequest(null);
    const destination = phaseLayout ? legacySections[key] : null;
    const destinationPhase = destination?.[0] || key;
    const openingRoster = key === 'peer-review' && (!nextSection || nextSection === 'panel');
    const reviewerQuery = phaseLayout && phase === 'peer-review' && destinationPhase === 'peer-review'
      ? Object.fromEntries(['sub', 'proposalFile', 'repairCandidate', 'repairSuggestion']
        .filter((name) => (!openingRoster || name === 'proposalFile') && typeof router.query[name] === 'string')
        .map((name) => [name, router.query[name]]))
      : {};
    try {
      const pushed = router.push(
        { pathname: `/workbench/${requestId}`, query: { ...reviewerQuery, ...(requestNumber ? { n: requestNumber } : {}), ...(backQuery ? { back: backQuery } : {}), ...(listId ? { list: listId } : {}), tab: destination?.[0] || key, ...((destination?.[1] || nextSection) ? { section: destination?.[1] || nextSection } : {}) } },
        undefined,
        { shallow: true },
      );
      if (await pushed !== false && target && navigation.current === target) setFocusRequest(target);
    } catch (navigationError) {
      if (!navigationError?.cancelled) throw navigationError;
    } finally {
      if (navigation.current === target) navigation.current = null;
    }
  };

  // Fail-closed UI gate. Protected mutation routes independently enforce their
  // server-side policy; this client projection is never authorization.
  const myUserId = session?.user?.dynamicsSystemuserId || null;
  const pdId = visibleContext?.programDirectorId || null;
  const canManage = computeCanManage({ isSuperuser, pdId, myUserId });

  // Per-user invite signature — the unified email_signature preference, with
  // legacy SENDER_INFO fallback (sender identity is always the signed-in MS
  // account; this only resolves the {{signature}} placeholder in templates).
  // Falls back to the freeform signature → sender name → profile display name.
  const reviewerSettings = useMemo(() => {
    const sender = readEmailSignaturePreference(preferences);
    return { signature: sender.signature || sender.name || session?.user?.profileName || '' };
  }, [preferences, session?.user?.profileName]);

  // App links carry the request's record id. Anything else (a typed request
  // number, a truncated paste) cannot load, so say so once instead of letting
  // every card fail on its own.
  if (routeRequestId && !routeIsRecordId) {
    return (
      <Layout title="Request Workbench">
        <Card hover={false}>
          <h1 className="text-base font-semibold text-gray-900">This link doesn’t open a request.</h1>
          <p className="mt-2 text-sm text-gray-600">Use Find and open a request on the Workbench to look it up by number.</p>
          <Link href="/workbench" className="mt-3 inline-block text-sm font-medium underline">Go to the Workbench</Link>
        </Card>
      </Layout>
    );
  }

  // One browser tab per request opened from the list: name each by its number.
  const headerNumber = visibleContext?.requestNumber || requestNumber || (queueV2 && currentQueue?.requestNumber) || null;
  const loadingPosition = queueV2 && currentQueue?.position && !visibleContext && !visibleError
    ? `Request ${currentQueue.position} of ${currentQueue.total}` : null;
  const headerTitle = typeof visibleContext?.title === 'string' && visibleContext.title.trim() ? visibleContext.title.trim() : null;
  const pageTitle = headerNumber ? `#${headerNumber} · Request Workbench` : loadingPosition || 'Request Workbench';

  return (
    <Layout title={pageTitle}>
      <DiscussionProvider notes={notes} requestId={phaseLayout && !previewReadOnly ? routeKey : null}>
      <div className={queueV2 ? 'mb-3 flex flex-wrap items-center gap-2' : 'mb-4 flex flex-wrap items-center gap-x-4 gap-y-1'}>
        {queueV2 ? (
          <nav aria-label="Request navigation" className="grid w-full items-center gap-x-4 gap-y-2 text-base text-gray-700 md:grid-cols-[1fr_auto_1fr]">
            <Link href={workbenchBackHref(backQuery) + returnAnchor} className="w-fit py-1 font-medium hover:text-gray-900 hover:underline">
              ← Back to Workbench
            </Link>
            {currentQueue?.position && (
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 tabular-nums sm:gap-3 md:grid-cols-[7rem_auto_7rem]">
                {currentQueue.previousHref && (
                  <Link href={currentQueue.previousHref} className={queueLinkClass}>← Previous</Link>
                )}
                <span role="status" className="col-start-2 row-start-1 text-center font-medium">
                  {currentQueue.position} of {currentQueue.total}
                </span>
                {nextHref && (
                  <Link href={nextHref} className={`col-start-3 row-start-1 ${queueLinkClass}`}>Next →</Link>
                )}
              </div>
            )}
            {currentQueue?.position && remaining != null && (
              <span role="status" className="text-center text-sm text-gray-600 md:col-span-3 lg:col-span-1 lg:text-right">
                {remaining === 0 ? 'No outstanding recommendations in this list' : `${remaining} awaiting recommendation in this list`}
              </span>
            )}
          </nav>
        ) : (
          <>
            <Link href={workbenchBackHref(backQuery)} className="text-sm text-gray-500 hover:text-gray-700">← Back to Workbench</Link>
            {nextHref && (
              <Link href={nextHref} className="text-sm text-gray-500 hover:text-gray-700">Next →</Link>
            )}
          </>
        )}
        {phaseLayout && layoutChoice.canToggle && (
          <div role="group" aria-label="Page layout (testers only)" className="ml-auto flex items-center gap-1 text-xs text-gray-500">
            <span className="mr-1">Layout</span>
            {[['v1', 'Current'], ['v2', 'New']].map(([value, label]) => (
              <button key={value} type="button" aria-pressed={(layoutV2 ? 'v2' : 'v1') === value}
                onClick={() => layoutChoice.setChoice(value)}
                className={`rounded-md px-2 py-1 font-medium focus-visible:ring-2 focus-visible:ring-blue-600 ${(layoutV2 ? 'v2' : 'v1') === value ? 'bg-gray-900 text-white' : 'text-gray-600 hover:bg-gray-100'}`}>
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className={layoutV2 ? 'mb-2' : 'mb-6'}>
        {/* Critique plan Stage 6: the title leads; the number moves to the metadata line.
            Without a title (loading, error) the number stays the heading (Identity-Always). */}
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold text-gray-900 text-balance">
            {headerTitle || (headerNumber ? `Request #${headerNumber}` : loadingPosition || 'Request Workbench')}
          </h1>
          <TestRequestBadge isTestRequest={visibleContext?.isTestRequest} />
        </div>
        {visibleContext && (
          <p className="text-sm text-gray-500 mt-1">
            {(layoutV2
              // Layout v2 (plan PR 2, owner 2026-12-11): the PI's name joins the line; the budget does not.
              ? [headerTitle && headerNumber ? `#${headerNumber}` : null,
                visibleContext.proposalInfo?.pi ? `PI: ${visibleContext.proposalInfo.pi}` : null,
                visibleContext.institution, visibleContext.cycleLabel, visibleContext.grantProgram,
                visibleContext.viewerIsLead === true ? 'Lead PD: you' : visibleContext.programDirector ? `Lead PD: ${visibleContext.programDirector}` : null]
              : [headerTitle && headerNumber ? `#${headerNumber}` : null, visibleContext.cycleLabel, visibleContext.grantProgram, visibleContext.institution]
            ).filter(Boolean).join(' · ')}
          </p>
        )}
        {refreshFailed && visibleContext && <p role="alert" className="text-sm text-amber-600 mt-1">Couldn’t refresh this request’s status.{' '}
          <button type="button" className="font-medium underline" onClick={refreshPhaseIStatus}>Retry</button></p>}
        {draftRemoved && visibleContext && <p role="alert" className="text-sm text-amber-600 mt-1">This request changed; your unsaved text could not be kept.</p>}
        {visibleError && <p className="text-sm text-amber-600 mt-1">Couldn’t load request details: {visibleError}</p>}
        {layoutV2 && (
          <J27StatusLine model={j27StatusModelForPage} currentTab={phase}
            onOpenStep={selectTab} canOpenIntegrity={hasAccess('integrity-screener') === true} />
        )}
      </div>

      <DraftNotice onReview={() => selectTab('initial-assessment', 'proposal', 'private-draft')} />

      {j27Stage && !layoutV2 && !layoutChoice.pending && (
        <J27StageStrip
          stage={j27Stage}
          viewer={validJ27Viewer(visibleContext?.viewer)}
          viewerIsLead={visibleContext?.viewerIsLead === true}
          leadName={visibleContext?.programDirector || null}
          canOpenIntegrity={hasAccess('integrity-screener') === true}
          onOpenStep={phaseLayout ? selectTab : null}
          currentTab={phaseLayout ? phase : null}
          currentSection={phaseLayout ? section : null}
          besideRecommendation={panelOpen && keepAssessment}
        />
      )}

      {reviewerSurfaceReadOnly && !layoutV2 && (
        <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950" role="status">
          <span className="font-semibold">Preview is read-only for reviewer work.</span>{' '}
          This Preview is not connected to the reviewer sandbox. Reviewer changes are disabled here.
        </div>
      )}

      {/* Tab strip */}
      <div hidden={phaseLinkPending} ref={tabScrollerRef} className={`border-b border-gray-200 overflow-x-auto ${layoutV2 ? 'mb-2' : 'mb-6'}`}>
        <nav className="flex gap-1 min-w-max" aria-label="Request sections">
          {visibleTabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => selectTab(t.key)}
              aria-current={(phaseLayout ? phase : activeTab) === t.key ? 'page' : undefined}
              className={`px-3 py-2 text-sm font-medium border-b-2 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${
                (phaseLayout ? phase : activeTab) === t.key
                  ? 'border-gray-900 text-gray-900'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {visibleSections.length > 0 && (
        <nav className={`flex flex-wrap gap-2 ${layoutV2 ? 'mb-3' : 'mb-6'}`} aria-label={`${phaseTabs.find((item) => item.key === phase)?.label || 'Phase'} sections`}>
          {visibleSections.map((item) => (
            <button key={item.key} type="button" onClick={() => selectTab(phase, item.key)}
              aria-current={section === item.key ? 'page' : undefined}
              className={`rounded-lg px-3 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-600 ${section === item.key ? 'bg-gray-200 text-gray-900' : 'text-gray-600 hover:bg-gray-100'}`}>
              {item.label}
            </button>
          ))}
        </nav>
      )}

      {layoutV2 && reviewerSurfaceReadOnly && (
        <div className="mb-6 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-950" role="status">
          <span className="font-semibold">Preview is read-only for reviewer work.</span>{' '}
          This Preview is not connected to the reviewer sandbox. Reviewer changes are disabled here.
        </div>
      )}
      {layoutV2 && <J27StatusDetails model={j27StatusModelForPage} besideRecommendation={panelOpen && keepAssessment} />}

      <div className={panelOpen ? 'grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px]' : undefined}>
        <aside id="decision-panel" hidden={!panelOpen} aria-label="Your decision"
          className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1 lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          {layoutV2 ? <>
            {/* Layout v2 PR 3: the "What to do here" card; Scoring (when a meeting has set it) follows. */}
            {keepAssessment && <InitialAssessmentJobs key={`jobs:${routeKey}`} requestId={routeKey} notesStore={notesStore}
              recommendationKey={`recommendation:${routeKey}:${recommendationKey(visibleContext)}`}
              required={j27StatusModelForPage?.sentence?.askKey === 'recommend'} readOnly={previewReadOnly}
              withNotes={phase !== 'overview'}
              reportDraft={reportDraft} onSaved={recommendationSaved} />}
            {keepAssessment && <AssessmentForm reportDraft={reportDraft} key={routeKey} requestId={routeKey}
              previewReadOnly={previewReadOnly} canManage={canManage && !previewReadOnly} claudeRationale={visibleContext?.intake?.rationale}
              phaseIStatus={visibleContext?.phaseIStatus} onSaved={refreshPhaseIStatus} />}
            {/* Without the card (no rationale access) PD Notes keep their own panel, as in v1. Overview has its own copy. */}
            {!keepAssessment && phaseLayout && (needsNotes || notes) && phase !== 'overview' && <PdNotesPanel key={`pd-notes:${routeKey}`} store={notesStore}
              requestId={routeKey} readOnly={previewReadOnly} />}
          </> : <>
          {keepAssessment && <TriageRecommendation key={`recommendation:${routeKey}:${recommendationKey(visibleContext)}`}
            requestId={routeKey} previewReadOnly={previewReadOnly} reportDraft={reportDraft} onSaved={recommendationSaved} />}
          {keepAssessment && <AssessmentForm reportDraft={reportDraft} key={routeKey} requestId={routeKey}
            previewReadOnly={previewReadOnly} canManage={canManage && !previewReadOnly} claudeRationale={visibleContext?.intake?.rationale}
            phaseIStatus={visibleContext?.phaseIStatus} onSaved={refreshPhaseIStatus} />}
          {phaseLayout && (needsNotes || notes) && <PdNotesPanel key={`pd-notes:${routeKey}`} store={notesStore}
            requestId={routeKey} readOnly={previewReadOnly} />}
          {keepAssessment && <AdvisorPicks key={`advisors:${routeKey}`} requestId={routeKey} />}
          </>}
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-1">
          {phaseLayout && !layoutV2 && phase === 'overview' && notes?.status !== 'unavailable' && (
            <button type="button" onClick={() => selectTab('initial-assessment', 'proposal', 'notes')}
              className="mb-4 flex w-full items-center gap-2 rounded-xl border border-gray-200 bg-white px-5 py-3 text-left text-sm focus-visible:ring-2 focus-visible:ring-blue-600">
              <span className="shrink-0 font-semibold underline">PD Notes</span>
              <span className="truncate">{notes?.status === 'error' ? 'Couldn’t load PD Notes'
                : notes?.status !== 'ready' ? 'Loading PD Notes…' : staffVisibleText(notes.draft).trim().split('\n')[0] || 'No notes yet'}</span>
              {notesDirty && <span className="shrink-0 text-xs text-amber-900">Unsaved changes</span>}
            </button>
          )}
          {phaseLinkPending ? (
        <Card hover={false}>
          <p className="text-sm text-gray-600" role="status">
            {visibleError ? 'Request details are required to open this phase.' : 'Loading request details…'}
          </p>
          {visibleError && <button type="button" className="mt-3 text-sm font-medium underline"
            onClick={() => loadCtx(routeRequestId)}>Retry</button>}
        </Card>
      ) : activeTab === 'overview' ? (
        <OverviewTab
          key={routeRequestId || ''}
          context={visibleContext}
          requestId={routeRequestId || ''}
          onSelectTab={selectTab}
          j27Handoffs={phaseLayout}
          initialRationaleEnabled={initialRationaleEnabled}
          chairsRecommendationEnabled={showChairsRecommendation}
          meetingRosterEnabled={meetingRosterEnabled}
          onJ27Facts={visibleContext?.j27 ? reportJ27Facts : null}
          reviewerProgress={visibleContext?.j27 ? j27ReviewerProgress : null}
          nextStepInStrip={Boolean(j27Stage && j27Stage.phase !== 'unclassified')}
          layoutV2={layoutV2}
          currentPhase={layoutV2 ? (j27StatusModelForPage?.workspace || null) : null}
          railNotes={layoutV2 ? <PdNotesPanel key={`pd-notes:${routeKey}`} store={notesStore}
            requestId={routeKey} readOnly={previewReadOnly} /> : null}
        />
      ) : activeTab === 'reviewers' ? (
        <ReviewersTab
          // Key by requestId so the whole subtree remounts on request
          // navigation (matches AwardeeTab below). Without this, the reused
          // instance + its children (ReviewerFindPanel's proposal/applicant
          // loaders) can leak a prior request's data into the new one via
          // in-flight fetches; a fresh mount starts clean.
          key={routeKey}
          requestId={routeKey}
          context={visibleContext}
          canChangeDeadline={Boolean(myUserId && pdId && myUserId.toLowerCase() === pdId.toLowerCase())}
          deadlineActorContext={`${myUserId}:${pdId}`}
          canManage={canManage}
          settings={reviewerSettings}
          previewReadOnly={reviewerSurfaceReadOnly}
          phaseLayout={phaseLayout}
        />
      ) : activeTab === 'proposal' ? (
        phaseLayout ? (
          // Phase layout: Claude's intake findings and the on-demand Field Primer;
          // the decision panel stays mounted beside this evidence.
          <div className="space-y-4">
            {/* One card opens the evidence column, level with the recommendation card. */}
            {/* Layout v2: one card with the whole proposal, so a PD reads and decides on this tab;
                intake findings live on Overview (owner 2026-12-11). */}
            {layoutV2 ? (
              <Card hover={false}>
                <ProposalReadLine key={`proposal-read:${routeRequestId}`} requestId={routeRequestId} inCard />
                <p className="text-xs uppercase tracking-wide text-gray-500">Abstract</p>
                <p className="mt-1 max-w-[75ch] whitespace-pre-wrap text-sm text-gray-700">
                  {visibleContext?.proposalInfo?.abstract || <span className="text-gray-500">No abstract on the request.</span>}
                </p>
                <ApplicantAnswers intake={visibleContext?.intake} plain />
              </Card>
            ) : visibleContext?.intake
              ? <IntakeFindings intake={visibleContext.intake}
                lead={<ProposalReadLine key={`proposal-read:${routeRequestId}`} requestId={routeRequestId} inCard />} />
              : <ProposalReadLine key={`proposal-read:${routeRequestId}`} requestId={routeRequestId} />}
            {visibleContext && (
              <Card hover={false}>
                <FieldPrimer
                  key={`field-primer:${routeRequestId}`}
                  requestId={routeRequestId}
                  initialRaw={visibleContext.aiContent?.fieldPrimer || null}
                  exportMeta={{
                    requestNumber: visibleContext.requestNumber || '',
                    title: visibleContext.title || '',
                    institution: visibleContext.institution || '',
                    pi: visibleContext.proposalInfo?.pi || '',
                  }}
                />
              </Card>
            )}
          </div>
        ) : (
          <ProposalTab key={routeRequestId || ''} context={visibleContext} requestId={routeRequestId || ''} />
        )
      ) : activeTab === 'integrity' ? (
        <div id="integrity-section"><IntegrityTab key={routeRequestId || ''} requestId={routeRequestId || ''} onReviewSaved={refreshPhaseIStatus} /></div>
      ) : activeTab === 'initial-writeup' ? (
        <InitialAssessmentTab
          key={routeKey}
          requestId={routeKey}
          isSuperuser={isSuperuser}
        />
      ) : activeTab === 'reviews' ? (
        <ReviewsTab
          key={routeKey}
          requestId={routeKey}
          previewReadOnly={reviewerSurfaceReadOnly}
          trackHref={evaluationLayoutForRequest(routeKey, visibleContext) ? {
            pathname: router.pathname,
            query: { ...router.query, tab: 'peer-review', section: 'panel', sub: 'track' },
          } : null}
          showStaffReviewSummary={phaseLayout}
        />
      ) : activeTab === 'review-panel' ? (
        <ReviewPanelTab
          key={routeKey}
          requestId={routeKey}
          title={phaseLayout ? AI_REVIEW_PANEL.label : undefined}
        />
      ) : activeTab === 'staff-deliberations' ? (
        <StaffDeliberationsTab
          key={routeKey}
          requestId={routeKey}
          requestNumber={visibleContext?.requestNumber || requestNumber || ''}
          isSuperuser={isSuperuser}
          onSelectTab={selectTab}
          mode={phaseLayout ? 'presentation' : 'legacy'}
          presentationContext={phaseLayout ? (
            <>
              <StaffReviewSummary key={routeRequestId} requestId={routeRequestId} readOnly
                onOpenReports={() => selectTab('reviews')} onJ27Facts={visibleContext?.j27 ? reportJ27Facts : null} />
              <OfframpControl key={`offramp:${routeRequestId}`} requestId={routeRequestId}
                onStatusChange={refreshPhaseIStatus} />
            </>
          ) : null}
        />
      ) : activeTab === 'final-writeup' ? (
        <>
          <FinalWriteupTab
            key={routeRequestId || ''}
            requestId={routeRequestId || ''}
            onJ27Facts={visibleContext?.j27 ? reportJ27Facts : null}
            renderBoardDraft={phaseLayout ? (props) => (
              <StaffDeliberationsTab
                requestId={routeRequestId}
                requestNumber={visibleContext?.requestNumber || requestNumber || ''}
                isSuperuser={isSuperuser}
                mode="board-draft"
                {...props}
              />
            ) : null}
          />
          {phaseLayout && (
            <details key={routeRequestId} className="mt-4 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
              <summary className="cursor-pointer font-semibold text-gray-900">Supporting evidence</summary>
              <div className="mt-2 divide-y divide-gray-200">
                <StaffReviewSummary requestId={routeRequestId} readOnly />
                {meetingRosterEnabled && <MeetingRoster requestId={routeRequestId} readOnly />}
                <StaffVisitAssessment requestId={routeRequestId} readOnly />
              </div>
            </details>
          )}
        </>
      ) : activeTab === 'awardee' ? (
        <AwardeeTab
          key={routeKey}
          requestId={routeKey}
          context={visibleContext}
        />
      ) : (
        <Card hover={false}>
          <p className="text-sm text-gray-500">This panel is coming in a later update.</p>
        </Card>
      )}

      {editingInitialRationale && (
        // Board and consultant replies can be recorded while triage is under
        // way (D83 (11)); the same section also stays on Peer Review → Reports.
        <ConsultantFeedbackSection key={`feedback:${routeRequestId}`} requestId={routeRequestId} previewReadOnly={previewReadOnly} collapseWhenEmpty />
      )}
      {showChairsRecommendation && activeTab === 'proposal' && isChairsRecommendationEditable(visibleContext.phaseIStatus) && (
        <div className="mt-4">
          <ScoringCard
            key={`chairs-recommendation:${routeRequestId}`}
            context={visibleContext}
            canManage={canManage && !previewReadOnly}
            refresh={refreshPhaseIStatus}
            automaticIntegrityEnabled={automaticIntegrityEnabled}
          />
        </div>
      )}

        </div>
      </div>

      {phaseLayout && (activeTab === 'staff-deliberations' || visitEditorRequestId === routeRequestId) && (
        <div hidden={activeTab !== 'staff-deliberations'} className="mt-4">
          {meetingRosterEnabled && <MeetingRoster key={`meeting-roster-editor:${routeRequestId}`} requestId={routeRequestId} />}
          <StaffVisitAssessment key={`staff-visit-editor:${routeRequestId}`} requestId={routeRequestId} />
        </div>
      )}

      </DiscussionProvider>
    </Layout>
  );
}

export async function getServerSideProps() {
  const previewReadOnly = process.env.VERCEL_ENV === 'preview'
    && classifyTarget(process.env.DYNAMICS_URL) !== 'sandbox';
  // Whether this deployment could admit any request to the phase layout; each request's
  // admission comes from the request context.
  const staffReviewSummary = workbenchPhaseReleaseAdmitted() && reviewSummaryFieldsReady();
  return { props: {
    previewReadOnly, staffReviewSummary, meetingRosterEnabled: rosterFieldReady(),
    initialRationaleEnabled: rationaleFieldReady(), chairsRecommendationEnabled: j27ChairsRecommendationEnabled(),
    chairsRecommendationRehearsalRequestId: j27ChairsRecommendationRehearsalRequestId(),
    integritySimulationIds: j27IntegritySimulationRequestIds(),
    automaticIntegrityEnabled: Boolean(j27IntegrityTarget()),
    requestLayout: requestLayoutMode(),
  } };
}

export default function WorkbenchRequestGuard(props) {
  return (
    <RequireAppAccess appKey="reviewers">
      <WorkbenchRequest {...props} />
    </RequireAppAccess>
  );
}

// A recommendation belongs to the current lead and closes when triage decides.
function recommendationKey(context) {
  const status = context.phaseIStatus;
  const recorded = deriveRecorded(status);
  const open = !recorded.unmapped && ['unset', 'scored'].includes(recorded.scoring);
  return `${context.programDirectorId?.toLowerCase()}:${open ? 'open' : status}`;
}
