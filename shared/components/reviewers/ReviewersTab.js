/**
 * ReviewersTab — the Reviewers tab inside the Request Workbench (tier-3).
 *
 * Hosts the reviewer sub-tabs for a single request:
 *   - Find       : ReviewerFindPanel (Phase 3) — applicant-reviewer ingestion
 *                  (recommended → candidates, excluded → per-request soft-block),
 *                  auto-loaded proposal, and the in-panel reviewer search
 *                  (ReviewerSearchSection: inline analyze→discover→enrich→save).
 *   - Invite Reviewers : saved candidates ready for invitation.
 *   - Track Reviewers  : accepted reviewers across the full post-acceptance
 *                        lifecycle (accepted → complete).
 *
 * Reviewer data comes from the existing Review Manager GET, scoped to one
 * request via `?proposalId=<guid>` (accepted reviewers only — the same set the
 * Review Manager manages). Track Reviewers reuses the shared ReviewerManagePanel
 * with `mode="track"`.
 *
 * Sub-tab selection is query-string driven (`?tab=reviewers&sub=track`) for
 * deep-links; legacy `invite`/`completed` links normalize to Track Reviewers.
 * A server-validated manual proposal choice is retained in `?proposalFile=` so
 * the Find document binding survives refresh without becoming file authority.
 *
 * Props:
 *   - requestId : the akoya_request GUID
 *   - context   : light request context from resolve-request (title, etc.)
 *   - canManage : UI display gate for request-owner controls. Mutation
 *                 routes independently enforce their applicable server policy.
 *   - settings  : { signature } for the email templates
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import { isAwaitingAnswer } from './ShortlistComparison';
import { TrackDecisions } from './FollowUpRoster';
import ReviewerRosterOverview from './ReviewerRosterOverview';
import ReviewerManagePanel from './ReviewerManagePanel';
import { reviewerDocumentIsPending } from './reviewer-document-state';
import { evaluationLayoutForRequest } from './CandidateEvaluationContext';
import ReviewerFindPanel from './ReviewerFindPanel';
import ReviewerInvitePanel from './ReviewerInvitePanel';
import EmailTemplatesModal from './EmailTemplatesModal';
import CampaignConfigModal from './CampaignConfigModal';
import { SubTabBadge } from './SubTabBadges';
import { countForMode, workRemainingForMode, computeDefaultSub } from './reviewer-modes';
import { requestEnvelope } from '../../utils/api-request';

const SUB_TABS = [
  { key: 'find', label: 'Find' },
  { key: 'candidates', label: 'Invite Reviewers' },
  { key: 'track', label: 'Track Reviewers' },
];
// Phase layout (J27 onward): the three work views in the order the work
// happens, then the read-only roster summary (owner, 2026-11-11: a summary
// should not be the first thing seen before anyone is found or invited).
const PANEL_TABS = [
  { key: 'find', label: 'Find' },
  { key: 'candidates', label: 'Invite' },
  { key: 'track', label: 'Track' },
  { key: 'roster', label: 'Roster' },
];
const PILOT_TABS = PANEL_TABS.filter(t => t.key !== 'roster');
const SUB_TAB_KEYS = new Set(SUB_TABS.map((t) => t.key));
const PANEL_TAB_KEYS = new Set(PANEL_TABS.map((t) => t.key));

// How long a confirmed-invite overlay is allowed to stand before a plain
// refetch repaints pure server truth. The overlay asserts a PAST fact (the
// send stamp existed when the send stream confirmed it), so a concurrent
// lifecycle reset landing inside the refresh window — remove → restore clears
// wmkf_invited (ENGAGEMENT_STAMP_RESET) — would otherwise be repainted as
// invited until the next incidental refresh (Codex S401 adversarial finding).
// Time-bounding the overlay closes that for EVERY resetting writer, current or
// future, without version-plumbing the send stream and roster DTO.
const OVERLAY_RECONCILE_MS = 4000;

// The canonical structured-review DOCX sweep runs hourly. While a just-closed
// review is waiting for that durable SharePoint pointer, refresh server truth
// quietly once a minute so the download control becomes active without a page
// reload. Seventy attempts cover the next scheduled tick plus its bounded
// five-minute run window; after that, an operational failure should remain
// visible rather than poll forever.
const REVIEW_DOCUMENT_RECONCILE_MS = 60_000;
const REVIEW_DOCUMENT_RECONCILE_MAX_ATTEMPTS = 70;

export default function ReviewersTab({
  requestId,
  context,
  canManage = true,
  canChangeDeadline = false,
  deadlineActorContext = null,
  settings = {},
  previewReadOnly = false,
  phaseLayout = false,
}) {
  const router = useRouter();
  const [proposal, setProposal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [candidates, setCandidates] = useState([]);
  const [removedCandidates, setRemovedCandidates] = useState([]);
  // The server's J27 Chairs hold for a new invitation ('allowed' | 'held' | 'unavailable'), from the candidates read.
  const [invitationHold, setInvitationHold] = useState(null);
  useEffect(() => { setInvitationHold(null); }, [requestId]);
  const [candidatesLoading, setCandidatesLoading] = useState(true);
  const [landing, setLanding] = useState(null); // { requestId, sub }: the phase layout's opening view
  const [candidateLoadError, setCandidateLoadError] = useState(null);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [declineReferrals, setDeclineReferrals] = useState([]);
  // The parent currently keys ReviewersTab by requestId, which remounts it across
  // request navigations. Keep the in-flight guards below as defense in depth:
  // they also prevent a late response from painting stale data if the parent
  // keying contract changes or a request is reloaded in place.
  const currentRequestIdRef = useRef(requestId);
  currentRequestIdRef.current = requestId;
  // Same-request overlap guards: two in-flight calls to the SAME loader (e.g. a
  // mutation refresh racing a mount/prior refresh) must resolve newest-wins —
  // without this, a slower stale response repaints over the fresh one. The
  // requestId ref above only covers cross-request navigation.
  const candidatesGenRef = useRef(0);
  const reviewersGenRef = useRef(0);
  const referralsGenRef = useRef(0);
  const reviewDocumentPollAttemptsRef = useRef(0);
  const reviewDocumentPollInFlightRef = useRef(false);
  // Pending overlay-reconcile timer (see OVERLAY_RECONCILE_MS). Cleared on
  // unmount so a late firing can't set state on a dead component; a firing
  // that outlives a request navigation is already dropped by the loader's
  // requestId guard.
  const reconcileTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(reconcileTimerRef.current), []);
  // Per-referral inline action state for the Track Reviewers decline-referral
  // callout, keyed by the per-item referralId (with suggestionId as a legacy
  // fallback). Drives structured add/identity confirmation and per-referral
  // dismissal without conflating those workflows.
  const [referralActions, setReferralActions] = useState({});
  const canEdit = canManage && !previewReadOnly;

  const reviewers = proposal?.reviewers || [];
  const findSavedPool = useMemo(() => [
    ...candidates,
    ...removedCandidates.filter((candidate) => (
      candidate?.declined || candidate?.responseType === 'declined'
    )),
  ], [candidates, removedCandidates]);
  // Staff can record a received report without an invitation or acceptance.
  // Such rows belong to Track and Reports, even with both flags unset.
  const inviteCandidates = candidates.filter((c) => !c.reviewReceivedAt);
  const candidatesToInvite = inviteCandidates.filter((c) => (
    !c.invited && !c.accepted && !c.declined && !c.responseType && c.canRemove !== false
  )).length;
  // Invited, no answer yet, not closed by a response type. These never reach
  // the reviewers roster (accepted onward), yet synthesis waits on them, so
  // Track Reviewers lists them as a trailing group and counts them (owner,
  // 2026-09-09: an unanswered invite was invisible everywhere but Invite).
  const pendingInvites = inviteCandidates.filter(isAwaitingAnswer);

  const subParam = typeof router.query.sub === 'string' ? router.query.sub : null;
  const normalizedSubParam = subParam === 'invite' || subParam === 'completed' ? 'track' : subParam;
  const activeSub = normalizedSubParam && (phaseLayout ? PANEL_TAB_KEYS : SUB_TAB_KEYS).has(normalizedSubParam)
    ? normalizedSubParam : null;
  const proposalFileKey = typeof router.query.proposalFile === 'string'
    ? router.query.proposalFile
    : null;
  const repairCandidateKey = typeof router.query.repairCandidate === 'string'
    ? router.query.repairCandidate
    : null;
  const repairSuggestionId = typeof router.query.repairSuggestion === 'string'
    ? router.query.repairSuggestion
    : null;

  // A deliberate proposal override is navigation state, not component memory.
  // The Find loader still revalidates this opaque key against the request's
  // server-listed SharePoint files before it can download or analyze anything.
  const persistProposalFileKey = useCallback((fileKey) => {
    const query = { ...router.query };
    if (fileKey) query.proposalFile = fileKey;
    else delete query.proposalFile;
    router.replace(
      { pathname: router.pathname, query },
      undefined,
      { shallow: true },
    );
  }, [router]);

  const loadReviewers = useCallback(async ({ background = false } = {}) => {
    if (!requestId) return;
    const rid = requestId;
    const gen = ++reviewersGenRef.current;
    const isCurrent = () => rid === currentRequestIdRef.current && gen === reviewersGenRef.current;
    if (!background) {
      setLoading(true);
      setError(null);
    }
    try {
      const { ok, status, data } = await requestEnvelope(
        `/api/review-manager/reviewers?proposalId=${encodeURIComponent(rid)}`,
        { tolerantBody: true },
      );
      if (!isCurrent()) return; // request changed or a newer load superseded this one
      if (!ok || !data.success) {
        throw new Error(data.error || `Failed to load reviewers (${status})`);
      }
      setProposal((data.proposals && data.proposals[0]) || null);
    } catch (e) {
      if (isCurrent() && !background) {
        setError(e.message);
        // A transient refetch error must not blank the panel or invalidate an
        // open materials-modal session for the same request (Stage 6B3d) — keep
        // the last committed proposal when it belongs to this request. A
        // proposal from another request is still dropped.
        // GUID compare is case-insensitive: the URL param may be mis-cased while
        // Dataverse returns lowercase ids.
        setProposal((prev) => (
          prev && String(prev.proposalId).toLowerCase() === String(rid).toLowerCase() ? prev : null
        ));
      }
    } finally {
      if (isCurrent() && !background) setLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    loadReviewers();
  }, [loadReviewers]);

  // Saved-candidate roster (all selected suggestion rows for the request,
  // regardless of accepted) — the data behind the Candidates tab + its badge.
  // confirmedInvites = { invitedSuggestionIds, sentAt } | null. When present
  // (post-invite-send refresh), those rows are painted invited on top of the
  // refetched roster: the send stream already confirmed their wmkf_invited
  // stamp committed, so the overlay is server-confirmed fact — not optimism —
  // and a read that lags the just-committed write can't re-render the rows as
  // still invitable (S400 finding 2).
  const loadCandidates = useCallback(async (confirmedInvites = null) => {
    if (!requestId) return;
    const rid = requestId;
    const gen = ++candidatesGenRef.current;
    const isCurrent = () => rid === currentRequestIdRef.current && gen === candidatesGenRef.current;
    setCandidatesLoading(true);
    setCandidateLoadError(null);
    try {
      const { ok, data, error: loadError } = await requestEnvelope(
        `/api/reviewer-finder/my-candidates?requestId=${encodeURIComponent(rid)}`,
        { tolerantBody: true },
      );
      if (!isCurrent()) return; // request changed or a newer load superseded this one
      if (!ok) throw new Error(loadError.message);
      if (!Array.isArray(data.proposals)) throw new Error('Saved candidate data was unavailable.');
      const prop = (data.proposals && data.proposals[0]) || null;
      const rows = (prop && prop.candidates) || [];
      const removed = (prop && prop.removedCandidates) || [];
      let next = Array.isArray(rows) ? rows : [];
      if (confirmedInvites) {
        const ids = new Set(confirmedInvites.invitedSuggestionIds);
        next = next.map((c) => (ids.has(c.suggestionId)
          ? { ...c, invited: true, emailSentAt: c.emailSentAt || confirmedInvites.sentAt || null }
          : c));
      }
      setCandidates(next);
      if (confirmedInvites) {
        // Server truth unconditionally reasserts shortly after the overlay
        // actually paints. Starting this clock earlier would let a slow
        // overlay-carrying response lose the newest-generation guard to its
        // own reconciling refetch before the confirmed invite can render.
        clearTimeout(reconcileTimerRef.current);
        reconcileTimerRef.current = setTimeout(() => loadCandidates(), OVERLAY_RECONCILE_MS);
      }
      setRemovedCandidates(Array.isArray(removed) ? removed : []);
      setInvitationHold(typeof data.invitationHold === 'string' ? data.invitationHold : null);
    } catch (e) {
      if (isCurrent()) {
        setCandidateLoadError(e.message);
        setCandidates([]);
        setRemovedCandidates([]);
        setInvitationHold(null);
      }
    } finally {
      if (isCurrent()) setCandidatesLoading(false);
    }
  }, [requestId]);

  useEffect(() => {
    loadCandidates();
  }, [loadCandidates]);

  // Decline-referrals: names a declining reviewer suggested on the external
  // portal (captured to wmkf_declinereferral). Read via a dedicated endpoint so
  // it surfaces even when no reviewer has accepted yet (the review-manager GET
  // early-returns in that case). Fail-soft: an empty list on any error.
  const loadDeclineReferrals = useCallback(async () => {
    if (!requestId) return;
    const rid = requestId;
    const gen = ++referralsGenRef.current;
    const isCurrent = () => rid === currentRequestIdRef.current && gen === referralsGenRef.current;
    try {
      const { ok, data } = await requestEnvelope(
        `/api/workbench/decline-referrals?requestId=${encodeURIComponent(rid)}`,
        { tolerantBody: true },
      );
      if (!isCurrent()) return; // request changed or a newer load superseded this one
      setDeclineReferrals(ok && Array.isArray(data.referrals) ? data.referrals : []);
    } catch {
      if (isCurrent()) setDeclineReferrals([]);
    }
  }, [requestId]);

  useEffect(() => {
    // Clear immediately on request change so a slow fetch can't leave the prior
    // request's referrals visible while the new one loads.
    setDeclineReferrals([]);
    loadDeclineReferrals();
  }, [loadDeclineReferrals]);

  // Refresh BOTH data sources after any mutation. An accepted reviewer appears in
  // both the Candidates roster (my-candidates) and the Invite/Track lists
  // (review-manager/reviewers); removing/editing/inviting from one surface must
  // refresh the other or the untouched tab shows stale state (Codex S213: removing
  // an accepted candidate refreshed only the candidates list, leaving the Invite
  // tab still showing the removed reviewer).
  // Accepts an optional { invitedSuggestionIds, sentAt } payload from the
  // post-invite-send path (see loadCandidates). refreshAll is handed around as a
  // bare callback (onSaved/onRefresh/onClick), so anything that isn't that exact
  // shape — click events included — is ignored rather than trusted.
  const [standardFor, setStandardFor] = useState(null);
  const enrolled = context?.peerReviewPilot === true && evaluationLayoutForRequest(requestId, context);
  const pilot = enrolled && standardFor !== requestId;
  const rehearsal = enrolled ? pilot : evaluationLayoutForRequest(requestId, context);
  const pilotRows = rows => pilot ? rows.map(row => row.isSyntheticReviewer ? row
    : { ...row, pilotReviewer: true, showScientificEvidence: true }) : rows;
  const refreshAll = useCallback((confirmedInvites) => {
    if (requestId !== currentRequestIdRef.current) return;
    if (rehearsal) {
      try { localStorage.setItem('j27:review-refresh', String(Date.now())); } catch { /* focus refresh still works */ }
    }
    const overlay = confirmedInvites
      && Array.isArray(confirmedInvites.invitedSuggestionIds)
      && confirmedInvites.invitedSuggestionIds.length > 0
      ? { invitedSuggestionIds: confirmedInvites.invitedSuggestionIds, sentAt: confirmedInvites.sentAt || null }
      : null;
    loadCandidates(overlay);
    loadReviewers();
    loadDeclineReferrals();
  }, [loadCandidates, loadReviewers, loadDeclineReferrals, requestId, rehearsal]);

  useEffect(() => {
    if (!rehearsal) return;
    function refreshPeer(event) {
      if (event.type === 'storage' && event.key !== 'j27:review-refresh') return;
      loadCandidates();
      loadReviewers();
    }
    window.addEventListener('storage', refreshPeer);
    window.addEventListener('j27-review-refresh', refreshPeer);
    return () => {
      window.removeEventListener('storage', refreshPeer);
      window.removeEventListener('j27-review-refresh', refreshPeer);
    };
  }, [rehearsal, loadCandidates, loadReviewers]);

  const selectSub = (key, focus) => {
    const query = { ...router.query, sub: key };
    delete query.focusReviewer;
    if (focus === 'reserves') query.focusReviewer = 'reserves';
    if (key === 'roster') {
      delete query.repairCandidate;
      delete query.repairSuggestion;
    }
    router.push(
      { pathname: router.pathname, query },
      undefined,
      { shallow: true },
    );
  };

  // "Add as candidate" on a decline referral: add the suggested person straight
  // into this request's candidate pool in place (no tab hop). The server
  // resolves identity itself — a confident match or a clearly-new person is
  // added immediately; an ambiguous/conflicting identity returns 409 + `lookup`,
  // which we surface as an inline picker on the referral row (staff confirm → we
  // re-POST with the chosen resolution). Every structured row also has an exact
  // dismissal action. Legacy free-text suggestions are never submitted as one
  // person's name and retain their note-level dismissal action.
  // On success we refresh both lists and land on
  // the Invite Reviewers sub-tab where the new candidate now appears.
  const addReferralCandidate = async (referral, resolution) => {
    if (!canEdit) return;
    const sid = referral?.suggestionId;
    const actionKey = referral?.referralId || sid;
    if (referral?.legacy) return;
    const name = (referral?.referralName || '').trim();
    if (!sid || !name || !requestId) return;
    const rid = requestId;
    setReferralActions((prev) => ({ ...prev, [actionKey]: { status: 'adding' } }));
    try {
      const { ok, status, data } = await requestEnvelope('/api/workbench/manual-reviewer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: rid,
          name,
          email: referral?.email || undefined,
          affiliation: referral?.institution || undefined,
          // The source row is known to be a reviewer decline even if its linked
          // person display-name read failed. Keep durable `referred` provenance
          // in that rare case instead of silently downgrading to staff_manual.
          referredBy: referral?.reviewerName || 'Declining reviewer',
          resolution: resolution || undefined,
        }),
        tolerantBody: true,
      });
      if (rid !== currentRequestIdRef.current) return; // request changed mid-flight — drop stale result
      if (ok && data.success) {
        if (['promotion_required', 'reinvite_unavailable', 'already_handled'].includes(data.outcome)) {
          setReferralActions((prev) => ({
            ...prev,
            [actionKey]: {
              status: 'remedy',
              outcome: data.outcome,
              remedy: data.remedy,
              suggestionId: data.suggestionId,
              stage: data.stage,
            },
          }));
          refreshAll();
          return;
        }
        setReferralActions((prev) => ({
          ...prev,
          [actionKey]: {
            status: 'added',
            addedName: data.candidate?.name || name,
            invitable: !!data.candidate?.invitable,
          },
        }));
        refreshAll();
        selectSub('candidates'); // land on Invite Reviewers, where the new row shows
        return;
      }
      if (status === 409 && data.lookup) {
        setReferralActions((prev) => ({ ...prev, [actionKey]: { status: 'confirm', lookup: data.lookup } }));
        return;
      }
      const message = data.code === 'applicant_excluded'
        ? 'This person is excluded for this request.'
        : (data.error || `Couldn’t add (${status}).`);
      setReferralActions((prev) => ({ ...prev, [actionKey]: { status: 'error', error: message } }));
    } catch (e) {
      if (rid !== currentRequestIdRef.current) return;
      setReferralActions((prev) => ({ ...prev, [actionKey]: { status: 'error', error: e.message } }));
    }
  };

  const dismissDeclineReferral = async (referral) => {
    if (!canEdit) return;
    const sid = referral?.suggestionId;
    const actionKey = referral?.referralId || sid;
    if (!sid || !requestId) return;
    if (!referral?.dismissible || !referral?.referralVersion) return;
    if (!referral?.legacy && !Number.isInteger(referral?.referralIndex)) return;
    const rid = requestId;
    setReferralActions((prev) => ({ ...prev, [actionKey]: { status: 'dismissing' } }));
    try {
      const { ok, status, data } = await requestEnvelope('/api/workbench/decline-referrals', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: rid,
          suggestionId: sid,
          referralVersion: referral.referralVersion,
          ...(!referral?.legacy ? { referralIndex: referral.referralIndex } : {}),
        }),
        tolerantBody: true,
      });
      if (rid !== currentRequestIdRef.current) return;
      if (!ok || !data.success) {
        setReferralActions((prev) => ({
          ...prev,
          [actionKey]: {
            status: 'error',
            operation: 'dismiss',
            error: data.error || `Couldn’t dismiss the referral (${status}).`,
          },
        }));
        return;
      }
      setReferralActions((prev) => ({ ...prev, [actionKey]: { status: 'dismissed' } }));
      loadDeclineReferrals();
    } catch (error) {
      if (rid !== currentRequestIdRef.current) return;
      setReferralActions((prev) => ({
        ...prev,
        [actionKey]: { status: 'error', operation: 'dismiss', error: error.message },
      }));
    }
  };

  const dismissReferralAction = (sid) => {
    setReferralActions((prev) => {
      if (!(sid in prev)) return prev;
      const next = { ...prev };
      delete next[sid];
      return next;
    });
  };

  // Explicit sub-tab links retain their tools. Otherwise every layout opens on
  // the step with work waiting, once reviewer data has loaded. The phase
  // layout also opens on Invite when saved candidates wait (owner,
  // 2026-11-11), so it waits for the candidate read too, and it settles the
  // opening view once per request: the candidate list reloads after every
  // invitation, and a recomputed default would move staff off Invite as soon
  // as the last candidate was invited.
  const landingReady = !loading && !(phaseLayout && candidatesLoading);
  const settledLanding = landing && landing.requestId === requestId ? landing.sub : null;
  const computedLanding = landingReady
    ? computeDefaultSub(reviewers, phaseLayout ? { candidatesToInvite, pendingInvites: pendingInvites.length } : {})
    : null;
  useEffect(() => {
    if (phaseLayout && landingReady && settledLanding === null) setLanding({ requestId, sub: computedLanding });
  }, [phaseLayout, landingReady, settledLanding, requestId, computedLanding]);
  const current = activeSub || (phaseLayout ? (settledLanding || computedLanding) : computedLanding);
  // Keep bookmarked roster URLs and browser history as the filter state.
  const activeTab = pilot && current === 'roster' ? 'track' : current;
  const pendingReviewDocumentKey = current === 'track'
    ? reviewers
      .filter(reviewerDocumentIsPending)
      .map((reviewer) => reviewer.suggestionId)
      .sort()
      .join(',')
    : '';

  useEffect(() => {
    reviewDocumentPollAttemptsRef.current = 0;
    if (!pendingReviewDocumentKey) return undefined;

    const intervalId = setInterval(async () => {
      if (reviewDocumentPollInFlightRef.current) return;
      if (reviewDocumentPollAttemptsRef.current >= REVIEW_DOCUMENT_RECONCILE_MAX_ATTEMPTS) {
        clearInterval(intervalId);
        return;
      }
      reviewDocumentPollAttemptsRef.current += 1;
      reviewDocumentPollInFlightRef.current = true;
      try {
        await loadReviewers({ background: true });
      } finally {
        reviewDocumentPollInFlightRef.current = false;
      }
    }, REVIEW_DOCUMENT_RECONCILE_MS);

    return () => clearInterval(intervalId);
  }, [pendingReviewDocumentKey, loadReviewers]);

  // A synthetic proposal so the panel can render its empty state even before any
  // reviewer has accepted (the GET returns no projection until then) and even
  // when request context didn't load — keyed on requestId, which is always
  // present. Never null, so the manage panels never render blank (Codex S209).
  const panelProposal = proposal || {
    proposalId: (context && context.requestId) || requestId || null,
    proposalTitle: (context && context.title)
      || (context && context.requestNumber ? `Request ${context.requestNumber}` : 'Request'),
    reviewDeadline: null,
    reviewers: [],
  };

  return (
    <div className="space-y-4">
      {enrolled && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-blue-50 p-3 text-sm">
        <span>{pilot ? 'Peer Review pilot · Manual ratings. Invite is draft only. Switch to standard to send. Track remains live.'
          : 'Standard Peer Review · Invitations can be sent here.'}</span>
        <button type="button" className="font-semibold underline" onClick={() => {
          if (window.confirm('Switch views? Unsaved edits and open drafts will close.')) setStandardFor(pilot ? requestId : null);
        }}>{pilot ? 'Switch to standard' : 'Return to pilot'}</button>
      </div>}
      <div className={rehearsal ? 'flex flex-wrap items-center justify-between gap-2' : phaseLayout ? 'space-y-3' : 'border-b border-gray-200 flex flex-wrap items-center justify-between'}>
        <nav className={`flex flex-wrap gap-x-2 ${phaseLayout ? 'border-b border-gray-200' : ''}`}
          aria-label={phaseLayout ? 'Reviewer panel views' : 'Reviewer tools'}>
          {(pilot ? PILOT_TABS : phaseLayout ? PANEL_TABS : SUB_TABS).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => selectSub(t.key)}
              aria-current={activeTab === t.key ? 'page' : undefined}
              className={`flex items-center py-2 text-sm font-medium border-b-2 ${phaseLayout ? 'min-h-11 px-3' : 'px-4'} ${
                activeTab === t.key
                  ? 'border-gray-900 text-gray-900'
                  : 'border-transparent text-gray-500 hover:text-gray-700'
              }`}
            >
              {t.label}
              {t.key === 'candidates' ? (
                <SubTabBadge count={candidatesToInvite} workRemaining={phaseLayout && computedLanding === 'track' ? 0 : candidatesToInvite} />
              ) : t.key === 'track' ? (
                // Track Reviewers folds in pending decline-referrals so the tab
                // signals them (amber) even when no reviewer has accepted yet —
                // otherwise the badge reads 0 and staff never open the tab where
                // the referral callout lives (the all-declined-before-accept case).
                <SubTabBadge
                  count={countForMode(reviewers, t.key) + declineReferrals.length + pendingInvites.length}
                  workRemaining={workRemainingForMode(reviewers, t.key) + declineReferrals.length + pendingInvites.length}
                />
              ) : null}
            </button>
          ))}
        </nav>
        {(!phaseLayout || current === 'candidates') && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1" aria-label="Invitation settings">
            <button
              type="button"
              onClick={() => setCampaignOpen(true)}
              disabled={!canEdit}
              className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40"
              title={previewReadOnly
                ? 'Campaign settings are disabled in read-only Preview'
                : !canManage
                  ? 'Only the lead Program Director or a superuser can edit campaign settings'
                : "Edit this request's reviewer campaign settings (days to respond, review due date)"}
            >
              ⚙ Campaign settings
            </button>
            <button
              type="button"
              onClick={() => setTemplatesOpen(true)}
              disabled={previewReadOnly}
              className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1 whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40"
              title={previewReadOnly
                ? 'Email templates are disabled in read-only Preview'
                : 'Edit your default reviewer email templates'}
            >
              ✎ Email templates
            </button>
            {previewReadOnly ? (
              <span
                className="px-1 py-1 text-xs text-gray-400 opacity-40 whitespace-nowrap"
                title="Template management is disabled in read-only Preview"
                aria-disabled="true"
              >
                Manage in Profile →
              </span>
            ) : (
              <Link
                href="/profile-settings"
                className="text-xs text-gray-400 hover:text-gray-700 px-1 py-1 whitespace-nowrap"
                title="Manage all your email templates in Profile Settings"
              >
                Manage in Profile →
              </Link>
            )}
          </div>
        )}
      </div>

      {templatesOpen && !previewReadOnly && <EmailTemplatesModal onClose={() => setTemplatesOpen(false)} />}
      {campaignOpen && requestId && canEdit && (
        <CampaignConfigModal requestId={requestId} onSaved={rehearsal ? refreshAll : undefined} onClose={() => setCampaignOpen(false)} />
      )}

      {current !== 'roster' && candidateLoadError && (
        <div className="p-3 bg-amber-50 text-amber-800 rounded-lg text-sm" role="status">
          Couldn’t load reviewers: {candidateLoadError}{' '}
          <button type="button" onClick={() => loadCandidates()} className="underline">Retry</button>
        </div>
      )}

      {current !== 'roster' && error && (
        <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
          Couldn’t load reviewers: {error}{' '}
          <button type="button" onClick={loadReviewers} disabled={loading} className="underline">
            Retry
          </button>
        </div>
      )}

      {pilot && activeTab === 'track' && (
        <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
          Show
          <select
            className="min-h-11 rounded-md border border-gray-300 bg-white px-3 text-gray-900"
            value={current}
            onChange={event => selectSub(event.target.value)}
          >
            <option value="track">Follow-up</option>
            <option value="roster">All reviewers</option>
          </select>
        </label>
      )}
      {rehearsal && current === 'track' && (
        <TrackDecisions key={requestId} requestId={requestId} proposal={proposal}
          pending={pendingInvites} candidates={candidates} removed={removedCandidates}
          unavailable={Boolean(error || loading)} candidatesUnavailable={Boolean(candidateLoadError || candidatesLoading)}
          reportsHref={{ pathname: router.pathname, query: { ...router.query, tab: 'reviews' } }}
          canEdit={canEdit} onRefresh={refreshAll} onFind={() => selectSub('find')} onInvite={() => selectSub('candidates', 'reserves')} />
      )}
      {current === 'roster' ? (
        <ReviewerRosterOverview
          candidates={candidates}
          reviewers={[...reviewers, ...(proposal?.noResponseHistory || [])]}
          loading={loading || candidatesLoading}
          incomplete={Boolean(error || candidateLoadError)}
          onRetry={refreshAll}
        />
      ) : current === null ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-gray-200 border-t-gray-600 rounded-full animate-spin" />
        </div>
      ) : current === 'find' ? (
        <ReviewerFindPanel
          requestId={requestId}
          key={pilot ? 'pilot' : 'standard'}
          context={enrolled && !pilot ? { ...context, peerReviewPilot: false } : context}
          canManage={canEdit}
          proposalFileKey={proposalFileKey}
          proposalBindingReady={router.isReady !== false}
          onProposalFileKeyChange={persistProposalFileKey}
          savedPool={pilotRows(findSavedPool)}
          onSaved={refreshAll}
          onNavigate={selectSub}
          repairCandidateKey={repairCandidateKey}
        />
      ) : current === 'candidates' ? (
        <ReviewerInvitePanel
          key={pilot ? 'pilot' : 'standard'}
          pilot={pilot}
          draftOnly={pilot}
          shortlist={rehearsal}
          focusReserves={rehearsal && router.query.focusReviewer === 'reserves'}
          reviewers={reviewers}
          commitmentsUnavailable={Boolean(error || loading)}
          receivedCandidates={pilotRows(candidates.filter(c => c.reviewReceivedAt))}
          requestId={requestId}
          candidates={pilotRows(inviteCandidates)}
          removedCandidates={removedCandidates}
          invitationHold={invitationHold}
          loading={candidatesLoading}
          onRefresh={refreshAll}
          settings={settings}
          canManage={canEdit}
          repairSuggestionId={repairSuggestionId}
        />
      ) : (
        <div className="request-reviewer-table">
          <ReviewerManagePanel
            followUp={rehearsal}
            shortlistCount={candidatesLoading || candidateLoadError ? null : candidatesToInvite}
            focusReviewerId={rehearsal ? router.query.focusReviewer : undefined}
            proposal={panelProposal}
            reviewers={reviewers}
            noResponseHistory={proposal?.noResponseHistory || []}
            loading={loading}
            onRefresh={refreshAll}
            settings={settings}
            mode={current}
            canManage={canEdit}
            canChangeDeadline={canChangeDeadline && !previewReadOnly}
            deadlineActorContext={deadlineActorContext}
            showReviewReminderAction={current === 'track'}
            previewReadOnly={previewReadOnly}
            degraded={Boolean(error)}
            declineReferrals={declineReferrals}
            onManagePending={pilot ? () => {
              if (!window.confirm('Switch to standard Invite to manage unanswered invitations? Unsaved edits and open drafts will close.')) return;
              setStandardFor(requestId);
              selectSub('candidates');
            } : undefined}
            pendingInvites={pendingInvites}
            referralActions={referralActions}
            onAddReferral={addReferralCandidate}
            onDismissDeclineReferral={dismissDeclineReferral}
            onGoToInvite={() => selectSub('candidates')}
            onNavigate={selectSub}
            onDismissReferral={dismissReferralAction}
          />
          <style jsx global>{`
            .request-reviewer-table table td span.rounded,
            .request-reviewer-table table td span.rounded-full,
            .request-reviewer-table table td a.rounded-full,
            .request-reviewer-table table td button.rounded-full {
              display: inline-flex;
              min-height: 1.75rem;
              align-items: center;
              border-radius: 9999px;
              line-height: 1.25;
              padding: 0.25rem 0.625rem;
            }
            .request-reviewer-table table td button[aria-label^='Manage '] {
              display: inline-flex;
              width: 2.25rem;
              height: 2.25rem;
              align-items: center;
              justify-content: center;
              border: 1px solid #d1d5db;
              border-radius: 0.5rem;
              color: #374151;
              background: #fff;
            }
            .request-reviewer-table table td button[aria-label^='Manage ']:hover {
              border-color: #9ca3af;
              background: #f9fafb;
              color: #111827;
            }
          `}</style>
        </div>
      )}
    </div>
  );
}
