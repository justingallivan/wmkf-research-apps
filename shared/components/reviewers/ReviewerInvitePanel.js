/**
 * ReviewerInvitePanel — the Workbench "Invite Reviewers" sub-tab (was CandidatesPanel;
 * renamed S291. The sub-tab key `candidates` / `?sub=candidates` deep-link is unchanged).
 * The persistent roster of
 * every saved candidate for a request (applicant-recommended + search-found),
 * with their invitation status, and the surface to actually INVITE them.
 *
 * Data: GET /api/reviewer-finder/my-candidates?requestId=<guid> (returns ALL
 * selected suggestion rows for the request, regardless of accepted). Sending an
 * invitation runs through InviteEmailModal (render-emails → send-emails,
 * templateType 'invitation' → real Dynamics email with an accept/decline magic
 * link; sets invited=true). Once a candidate accepts in the external portal they
 * move into the Track Reviewers tab (accepted-only).
 *
 * Props:
 *   - requestId
 *   - candidates : [{ suggestionId, name, affiliation, email, hIndex, totalCitations,
 *                     relevanceScore, reasoning (referrer-prefixed for referrals — see
                     CandidateRationale), keywords, website, googleScholarUrl,
 *                     googleScholarId, orcidUrl, applicantRecommended, manualAdded, invited, accepted,
 *                     declined, emailSentAt, respondReminderSentAt, responseType }]
 *
 * Each candidate carries the persisted selection rationale (reasoning) + metrics
 * (h-index, citations, relevance) + profile links so a PD returning to the list
 * across multiple invite rounds can refresh their memory without re-running a
 * search. NB: recent papers are NOT persisted (live-only during a search) — the
 * Scholar link is the way to pull them up again.
 *   - loading, onRefresh, settings ({ signature })
 *     onRefresh(confirmedInvites?) — after an invite send it is called with the
 *     modal's { invitedSuggestionIds, sentAt } payload (see InviteEmailModal
 *     onSent) so the parent refetch can paint those rows invited.
 */

import { Fragment, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Bell, Star } from 'lucide-react';
import { Card } from '../Layout';
import { deliveryState, listenForDelivery } from './invitation-delivery';
import { followUpRoster, FollowUpSummary } from './FollowUpRoster';
import ShortlistComparison, { addressUnchecked, isAwaitingAnswer, isShortlisted, needsVerification, shortlistGroups } from './ShortlistComparison';
import InviteEmailModal from './InviteEmailModal';
import CandidateEditModal from './CandidateEditModal';
import RemoveEntirelyModal from './RemoveEntirelyModal';
import ReleaseEmailModal from './ReleaseEmailModal';
import RespondReminderModal from './RespondReminderModal';
import StaffPendingOutcomeModal from './StaffPendingOutcomeModal';
import { buildScholarSearchUrl, isRealScholarProfileUrl } from '../../../lib/utils/scholar-url';
import { ContactParser } from '../../../lib/utils/contact-parser';
import { splitReferredByReason } from '../../../lib/utils/reviewer-provenance';
import { acceptedReviewerRemoveWarning } from './remove-reviewer-confirm';
import { requestJson, requestEnvelope } from '../../utils/api-request';
import { correspondingAuthorNote, addressEvidenceFor } from './address-evidence';
import { INVITATION_HOLD_MESSAGE as INVITATION_HOLD_NOTE } from '../../config/invitationHold';

export const VIP_FLAGS_LOAD_TIMEOUT_MS = 10000;

function StatusChip({ c }) {
  const tones = {
    declined: 'bg-red-100 text-red-700',
    accepted: 'bg-green-100 text-green-700',
    invited: 'bg-amber-100 text-amber-800',
    closed: 'bg-gray-100 text-gray-500',
    none: 'bg-gray-100 text-gray-600',
  };
  // Reviewer-engagement Phase 4: a set responseType (withdrawn_sufficient / no_response /
  // held) is a resolved state — don't keep showing the row as "awaiting response".
  const withdrawn = c.responseType === 'withdrawn_sufficient';
  const noResponse = c.responseType === 'no_response';
  const label = c.declined ? 'Declined'
    : c.accepted ? 'Accepted'
    : withdrawn ? 'Released — no longer needed'
    : noResponse ? 'No response'
    : c.invited && c.invitationRevoked ? 'Invitation revoked'
    : c.invited ? 'Invited — awaiting response'
    : 'Not invited';
  const tone = c.declined ? tones.declined
    : c.accepted ? tones.accepted
    : (withdrawn || noResponse || c.invitationRevoked) ? tones.closed
    : c.invited ? tones.invited
    : tones.none;
  return <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${tone}`}>{label}</span>;
}

function isManualAdded(c) {
  return c.manualAdded === true || (Array.isArray(c.sources) && c.sources.includes('staff_manual'));
}

// The persisted selection rationale — the key "refresh my memory" content when a PD
// returns to the list across invite rounds.
//
// A referral's referrer has no Dataverse field of its own (S249 D1): it is encoded
// into the head of that same match reason. Split it back out and label it, rather
// than leaving the PD to spot "Referred by X." inside a sentence — an attribution
// they act on shouldn't read as free text. Both halves are optional: a referral
// captured with no note has only a referrer, an ordinary candidate only a rationale.
function CandidateRationale({ reasoning }) {
  const { referredBy, rest } = splitReferredByReason(reasoning);
  if (!referredBy && !rest) return null;
  return (
    <>
      {referredBy && (
        <p className="text-xs text-gray-700 mt-1.5">
          <span className="font-medium">Referred by: </span>{referredBy}
        </p>
      )}
      {rest && (
        <p className="text-xs text-gray-700 mt-1.5">
          <span className="font-medium">Why: </span>{rest}
        </p>
      )}
    </>
  );
}

function candidateContactPageUrl(c) {
  const facultyPageUrl = c.facultyPageUrl && !ContactParser.isDocumentUrl(c.facultyPageUrl) ? c.facultyPageUrl : null;
  return facultyPageUrl || c.website;
}

const REMOVE_MENU_WIDTH = 264; // wide enough for the permanent-delete subtitle
const REMOVE_MENU_ITEM_H = 56;  // two two-line items — drives the upward-flip estimate

// The single "Remove ▾" control on an active candidate row, surfacing the two
// distinct removals directly (S347 discoverability fix — permanent delete used
// to be reachable ONLY after a soft-remove + expanding the "Removed" section):
//   • "Remove from this proposal" → recoverable per-request drop (removeCandidate)
//   • "Delete permanently…"       → opens RemoveEntirelyModal (engagement +
//                                    honorarium + reviews; contact-delete is that
//                                    modal's own nested opt-in)
//   • "Record outcome…"           → invited, not yet answered only: opens
//                                    StaffPendingOutcomeModal (conflict of
//                                    interest / Other, saved as Declined)
// Every destination carries its own confirm, so this menu is just routing.
// Mirrors TokenActionsMenu's portalled, outside-click-closing, upward-flipping
// pattern so the menu escapes the row's clipping/stacking context.
function RowRemoveMenu({ candidate, disabled = false, onRemoveFromProposal, onDeletePermanently, onRecordOutcome }) {
  // Server-computed with softDelete's own rule (never invited, no recorded
  // outcome); anything else keeps its response (INVITED_REVIEWER_OUTCOMES_PLAN).
  const invited = candidate?.canRemove !== true;
  // Mirrors the server's still-pending rule (record-pending-outcome.js).
  const canRecordOutcome = Boolean(onRecordOutcome) && isAwaitingAnswer(candidate);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState(null); // { left, top } in viewport px, or null
  const btnRef = useRef(null);
  const menuRef = useRef(null);

  const place = useCallback(() => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const estHeight = (canRecordOutcome ? 3 : 2) * REMOVE_MENU_ITEM_H + 8;
    const openUp = rect.bottom + estHeight > window.innerHeight && rect.top > estHeight;
    setCoords({
      left: Math.max(8, rect.right - REMOVE_MENU_WIDTH),
      top: openUp ? rect.top - estHeight - 4 : rect.bottom + 4,
    });
  }, [canRecordOutcome]);

  useEffect(() => {
    if (!open) return;
    place();
    // Close only when the click is outside BOTH the trigger and the portalled menu.
    const onDocClick = (e) => {
      if (btnRef.current?.contains(e.target) || menuRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    // Position is computed once on open; close on scroll/resize so a stale fixed
    // position can never be shown detached from its row.
    const onReflow = () => setOpen(false);
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('scroll', onReflow, true);
    window.addEventListener('resize', onReflow);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('scroll', onReflow, true);
      window.removeEventListener('resize', onReflow);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={disabled}
        className="flex items-center gap-0.5 px-1.5 py-1 text-xs text-gray-600 hover:text-red-700 disabled:opacity-50 rounded hover:bg-gray-100"
        title="Remove this candidate"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        Remove
        <span aria-hidden="true" className="text-[10px]">▾</span>
      </button>
      {open && coords && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="menu"
          style={{ position: 'fixed', left: coords.left, top: coords.top, width: REMOVE_MENU_WIDTH }}
          className="bg-white border border-gray-200 rounded-lg shadow-lg z-50 py-1 text-sm"
        >
          {canRecordOutcome && (
            <button
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); onRecordOutcome(); }}
              className="w-full text-left px-3 py-2 hover:bg-gray-50 border-b border-gray-100"
            >
              Record outcome…
              <span className="block text-xs text-gray-400">Conflict of interest or other ending, before they answer</span>
            </button>
          )}
          {invited ? (
            <div role="menuitem" aria-disabled="true" className="px-3 py-2 text-gray-400">
              Remove from this proposal
              <span className="block text-xs">Not available: this reviewer was invited, so their response stays on record</span>
            </div>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); onRemoveFromProposal(); }}
              className="w-full text-left px-3 py-2 hover:bg-gray-50"
            >
              Remove from this proposal
              <span className="block text-xs text-gray-400">Recoverable — moves to Removed below</span>
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); onDeletePermanently(); }}
            className="w-full text-left px-3 py-2 hover:bg-gray-50 text-red-700 border-t border-gray-100"
          >
            Delete permanently…
            <span className="block text-xs text-red-400">Engagement, honorarium &amp; reviews — cannot be undone</span>
          </button>
        </div>,
        document.body,
      )}
    </>
  );
}

const PENDING_OUTCOME_FAILURES = Object.freeze({
  not_pending: 'the reviewer has already answered or the invitation has ended. The list has been refreshed.',
  changed_skipped: 'the reviewer record changed while saving. The list has been refreshed; check it and try again.',
  wrong_request: 'this reviewer does not belong to this proposal.',
  not_found: 'the reviewer record was not found.',
  honorarium_linked: 'this reviewer already has an honorarium request. Ask for help before recording an outcome.',
});

function ReviewerInvitePanelForRequest({
  pilot: pilotLayout, focusReserves = false, shortlist = false, draftOnly = false, reviewers = [], commitmentsUnavailable = false, receivedCandidates = [],
  requestId, candidates = [], removedCandidates = [], loading = false, onRefresh, settings = {}, canManage = true, repairSuggestionId = null, invitationHold }) {
  // J27 Chairs hold (owner, 2026-12-05): the server answers per request; only
  // 'allowed' sends. Undefined (a caller that does not pass it) keeps the old
  // behavior; null (still loading) and held/unavailable disable Send invitation.
  const invitationHeld = shortlist
    ? !canManage || loading || invitationHold !== 'allowed'
    : invitationHold !== undefined && invitationHold !== 'allowed';
  const [selected, setSelected] = useState(() => new Set());
  const [modal, setModal] = useState(null); // { candidates, allowResend } | null
  const [verifying, setVerifying] = useState(null);
  const [editing, setEditing] = useState(null); // candidate row being edited | null
  const [removingId, setRemovingId] = useState(null);
  const [releaseModal, setReleaseModal] = useState(null); // { suggestionIds } | null
  const [restoringId, setRestoringId] = useState(null);
  const [showRemoved, setShowRemoved] = useState(true);
  const [removeEntirelyTarget, setRemoveEntirelyTarget] = useState(null); // candidate row | null
  const [outcomeTargetId, setOutcomeTargetId] = useState(null); // suggestionId | null
  const [recordingOutcome, setRecordingOutcome] = useState(false);
  const recordingOutcomeRef = useRef(false); // same-tick double-submit guard
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(null);
  const [nudgeTarget, setNudgeTarget] = useState(null); // active invited candidate | null
  // Per-(lead PD, reviewer person) VIP flags: flagged people's invitation
  // drafts render as full editable previews in the send modal; others
  // collapse to a batch summary. Stored against the request's lead PD
  // (resolved server-side); any staff member here may curate them.
  const [vipIds, setVipIds] = useState(() => new Set()); // potentialReviewerId Set
  const [vipLoaded, setVipLoaded] = useState(false); // false until the GET succeeds
  const [vipLoading, setVipLoading] = useState(false);
  const [vipLoadError, setVipLoadError] = useState(null);
  const [vipSavingId, setVipSavingId] = useState(null);
  const vipLoadAbortRef = useRef(null);
  const exportingRef = useRef(false);
  const repairTargetRef = useRef(null);

  // Corresponding-author evidence for applicant-listed addresses. Display
  // only and best effort: a failure leaves today's wording.
  const [addressEvidence, setAddressEvidence] = useState({ requestId: null, bySuggestion: {} });
  const hasListedAddress = candidates.some((c) => c?.addressListedByApplicant === true);
  useEffect(() => {
    // Only when a listed row could show it.
    if (!requestId || !hasListedAddress) return undefined;
    let current = true;
    (async () => {
      try {
        const result = await requestEnvelope(
          `/api/workbench/applicant-address-evidence?requestId=${encodeURIComponent(requestId)}`,
          { tolerantBody: true },
        );
        if (current && result?.ok && result.data?.success) {
          setAddressEvidence({ requestId, bySuggestion: result.data.evidence || {} });
        }
      } catch { /* display only */ }
    })();
    return () => { current = false; };
  }, [requestId, hasListedAddress]);
  const listedAddressLabel = (c) => {
    const note = correspondingAuthorNote(addressEvidenceFor(
      addressEvidence.requestId === requestId ? addressEvidence.bySuggestion : null, c.suggestionId, c.email,
    ));
    return note
      ? `Saved, address listed by the applicant. ${note}`
      : 'Saved, address listed by the applicant, not independently checked';
  };

  const loadVipFlags = useCallback(async () => {
    if (!requestId) return;
    if (vipLoadAbortRef.current) vipLoadAbortRef.current.abort();
    // Toggles stay disabled until this GET succeeds (vipLoaded), so no PUT
    // can land while the load is in flight — a slow initial GET can never
    // clobber a just-completed toggle with its pre-PUT snapshot.
    setVipLoaded(false);
    setVipLoading(true);
    setVipLoadError(null);
    const controller = new AbortController();
    vipLoadAbortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), VIP_FLAGS_LOAD_TIMEOUT_MS);
    try {
      // The catch below never surfaces this error's message (it always shows
      // the fixed "VIP flags unavailable" string), so the exact wording here
      // is not load-bearing -- only the throw-on-!ok and abort-passthrough
      // behavior are.
      const data = await requestJson(
        `/api/review-manager/reviewer-vip-flags?requestId=${encodeURIComponent(requestId)}`,
        { signal: controller.signal },
      );
      if (controller.signal.aborted || vipLoadAbortRef.current !== controller) return;
      setVipIds(new Set(data.flaggedPotentialReviewerIds || []));
      setVipLoaded(true);
    } catch {
      if (vipLoadAbortRef.current === controller) {
        // Fail CLOSED: vipLoaded stays false, so the modal opens with
        // vipUnknown and renders every draft as a full card. The separate
        // error state makes the disabled stars recoverable through Retry.
        setVipLoadError('VIP flags unavailable');
      }
    } finally {
      clearTimeout(timeoutId);
      if (vipLoadAbortRef.current === controller) {
        vipLoadAbortRef.current = null;
        setVipLoading(false);
      }
    }
  }, [requestId]);

  useEffect(() => {
    loadVipFlags();
    return () => {
      const controller = vipLoadAbortRef.current;
      vipLoadAbortRef.current = null;
      if (controller) controller.abort();
    };
  }, [loadVipFlags]);

  const toggleVip = async (candidate) => {
    const personId = candidate.potentialReviewerId;
    if (!personId || !vipLoaded || vipSavingId) return;
    const flagged = !vipIds.has(personId);
    setVipSavingId(personId);
    // Optimistic so a star-then-immediately-Send modal snapshot sees the
    // staffer's latest choice even while the PUT is still in flight.
    setVipIds((prev) => {
      const next = new Set(prev);
      if (flagged) next.add(personId); else next.delete(personId);
      return next;
    });
    try {
      const envelope = await requestEnvelope('/api/review-manager/reviewer-vip-flags', {
        method: 'PUT',
        body: { requestId, potentialReviewerId: personId, flagged },
        tolerantBody: true,
      });
      if (!envelope.ok) {
        const data = envelope.data;
        setVipIds((prev) => {
          const next = new Set(prev);
          if (flagged) next.delete(personId); else next.add(personId);
          return next;
        });
        alert(`Could not update the VIP flag: ${data.error || envelope.status}`);
        return;
      }
    } catch (err) {
      setVipIds((prev) => {
        const next = new Set(prev);
        if (flagged) next.delete(personId); else next.add(personId);
        return next;
      });
      alert(`Network error updating the VIP flag: ${err.message}`);
    } finally {
      setVipSavingId(null);
    }
  };

  useEffect(() => {
    if (
      repairSuggestionId
      && candidates.some((candidate) => String(candidate.suggestionId) === String(repairSuggestionId))
      && typeof repairTargetRef.current?.scrollIntoView === 'function'
    ) {
      repairTargetRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [candidates, repairSuggestionId]);

  // Export the saved candidate list to Excel (same Request Info + Candidates
  // workbook the Find tab builds, server-side). The persisted rows carry only
  // invite-stage fields (contact, affiliation, rationale, expertise, metrics) —
  // search-time COI / publication counts aren't persisted, so those columns read
  // as "None noted"/blank, matching what this tab shows. Board-writeup identity
  // (rank/department/institution) is captured at acceptance, not here.
  const exportCandidates = async () => {
    if (exportingRef.current || candidates.length === 0) return;
    exportingRef.current = true;
    setExporting(true);
    setExportError(null);
    try {
      const rows = candidates.map((c) => ({
        name: c.name,
        affiliation: c.affiliation || null,
        email: c.email || null,
        reasoning: c.reasoning || null,
        isApplicantRecommended: !!c.applicantRecommended,
        keywords: c.keywords || null,
        orcidUrl: c.orcidUrl || null,
        scholarUrl: c.googleScholarUrl || buildScholarSearchUrl(c.name, c.affiliation),
        hasRealScholar: isRealScholarProfileUrl(c.googleScholarUrl),
        hIndex: c.hIndex ?? null,
      }));
      // eslint-disable-next-line no-restricted-syntax -- raw fetch: blob download (reads response.headers for Content-Disposition), allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
      const res = await fetch('/api/workbench/export-candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, candidates: rows }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match ? match[1] : 'reviewer-candidates.xlsx';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setExportError(e.message);
    } finally {
      exportingRef.current = false;
      setExporting(false);
    }
  };

  // Remove a candidate from THIS request. Same server-authoritative DELETE the
  // Track Reviewers rows use (my-candidates → soft-delete wmkf_selected=false + revoke
  // any link atomically) — never touches the global person/contact. fetch() doesn't
  // throw on 4xx/5xx, so we check resp.ok before refreshing.
  const removeCandidate = async (c) => {
    const msg = `Remove ${c.name || 'this candidate'} from this request?\n\n`
      // Accepted reviewers who back out belong in "Record reviewer withdrawal"
      // (Track Reviewers), not Remove — Remove erases the acceptance.
      + acceptedReviewerRemoveWarning({ accepted: c.accepted === true, withdrawalLocation: 'track-reviewers' })
      + 'This drops them from the candidate list for this proposal'
      + (c.invited && !c.accepted ? ' and revokes their invitation link' : '')
      + '. Their reviewer record is preserved, and you can restore them from the '
      + 'Removed list at the bottom of this tab.';
    if (!confirm(msg)) return;
    setRemovingId(c.suggestionId);
    try {
      const envelope = await requestEnvelope('/api/reviewer-finder/my-candidates', {
        method: 'DELETE',
        body: { suggestionId: c.suggestionId },
        tolerantBody: true,
      });
      if (!envelope.ok) {
        const data = envelope.data;
        alert(`Could not remove candidate: ${data.error || data.message || data.details || envelope.status}`);
        return;
      }
      if (onRefresh) onRefresh();
    } catch (err) {
      alert(`Network error removing candidate: ${err.message}`);
    } finally {
      setRemovingId(null);
    }
  };

  // Record outcome… for an invited reviewer who has not answered. The panel is
  // remounted per request (see the default export), so the dialog cannot
  // outlive its request; the row must still be listed and still awaiting an
  // answer when staff confirm, and the server re-checks both.
  const recordPendingOutcome = async (outcome) => {
    const row = candidates.find((c) => c.suggestionId === outcomeTargetId);
    if (recordingOutcomeRef.current) return;
    if (!row || !isAwaitingAnswer(row) || !canManage) {
      setOutcomeTargetId(null);
      return;
    }
    recordingOutcomeRef.current = true;
    setRecordingOutcome(true);
    try {
      const envelope = await requestEnvelope('/api/review-manager/pending-outcome', {
        method: 'POST',
        body: { requestId, suggestionId: row.suggestionId, outcome },
        tolerantBody: true,
      });
      if (!envelope.ok) {
        const data = envelope.data;
        const reason = PENDING_OUTCOME_FAILURES[data.status] || data.error || envelope.status;
        alert(`Could not record the outcome: ${reason}`);
        if (data.status === 'not_pending' || data.status === 'changed_skipped') {
          setOutcomeTargetId(null);
          if (onRefresh) onRefresh();
        }
        return;
      }
      setOutcomeTargetId(null);
      if (onRefresh) onRefresh();
    } catch (err) {
      alert(`Network error recording the outcome: ${err.message}`);
    } finally {
      recordingOutcomeRef.current = false;
      setRecordingOutcome(false);
    }
  };

  // Reverse the X: re-select a removed candidate so it returns to the list above.
  // PATCH { restore:true } → server re-selects (never un-revokes a token). Same
  // resp.ok guard as removeCandidate (fetch doesn't throw on 4xx/5xx).
  const restoreCandidate = async (c) => {
    setRestoringId(c.suggestionId);
    try {
      const envelope = await requestEnvelope('/api/reviewer-finder/my-candidates', {
        method: 'PATCH',
        body: { suggestionId: c.suggestionId, restore: true },
        tolerantBody: true,
      });
      if (!envelope.ok) {
        const data = envelope.data;
        alert(`Could not restore candidate: ${data.error || data.message || data.details || envelope.status}`);
        return;
      }
      if (onRefresh) onRefresh();
    } catch (err) {
      alert(`Network error restoring candidate: ${err.message}`);
    } finally {
      setRestoringId(null);
    }
  };

  const outcomeTarget = outcomeTargetId
    ? candidates.find((c) => c.suggestionId === outcomeTargetId && isAwaitingAnswer(c)) || null
    : null;

  const unverifiedCommitment = shortlist && candidates.some(c => c.accepted
    && !reviewers.some(r => r.suggestionId === c.suggestionId && r.lifecycleValid === true));
  // Read again on storage changes, including a send from another tab.
  const blocked = useSyncExternalStore(
    shortlist ? listenForDelivery : () => () => {},
    () => shortlist ? candidates.filter(c => isShortlisted(c) && deliveryState(requestId, c.suggestionId))
      .map(c => c.suggestionId).join(',') : '',
    () => '',
  );
  const heldIds = new Set(blocked ? blocked.split(',') : []);
  const heldRows = candidates.filter(c => heldIds.has(c.suggestionId));
  const groups = shortlist ? shortlistGroups(candidates.filter(c => !heldIds.has(c.suggestionId)), commitmentsUnavailable ? [] : reviewers) : null;
  const [recovery, setRecovery] = useState(null);
  const verifyTarget = useRef(null);
  useEffect(() => { setRecovery(null); }, [requestId]);
  const pilot = shortlist && draftOnly && (pilotLayout ?? candidates.some(c => c.pilotReviewer));
  const reserveRef = useRef(null);
  const reserveFocused = useRef(false);
  const firstReserve = !pilot && focusReserves && groups?.saved[0];
  useEffect(() => {
    if (!focusReserves) reserveFocused.current = false;
    if (firstReserve && !loading && canManage && reserveRef.current && !reserveFocused.current) {
      reserveFocused.current = true;
      reserveRef.current?.focus({ preventScroll: true });
      reserveRef.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [firstReserve, focusReserves, loading, canManage]);
  useEffect(() => {
    if (!loading && recovery?.target && recovery.requestId === requestId && verifyTarget.current) {
      verifyTarget.current.focus({ preventScroll: true });
      verifyTarget.current.scrollIntoView?.({ block: 'center' });
      setRecovery({ ...recovery, target: null });
    }
  }, [loading, recovery, requestId, candidates]);
  const needsContact = c => shortlist && isShortlisted(c) && needsVerification(c);
  // Verify is required only when needsContact; it stays on offer for an
  // address that has not been checked.
  const canVerify = c => needsContact(c) || (shortlist && isShortlisted(c) && addressUnchecked(c));
  const openContact = c => canVerify(c) ? setVerifying(c) : setEditing(c);
  const sections = shortlist ? [
    [focusReserves ? 'Available replacements' : 'Saved shortlist', groups.saved],
    ['Verify', groups.contact],
    ['Current commitments', groups.active],
    ['Awaiting reply', groups.pending],
    ['Other engagements', groups.other],
  ] : [['', candidates]];
  // A selection must not silently become a release or follow a changed address.
  const selectionKey = c => shortlist
    ? JSON.stringify([c.suggestionId, c.name, c.email, c.addressAction, isAwaitingAnswer(c), isShortlisted(c)])
    : c.suggestionId;
  const invitable = candidates.filter(
    (c) => !c.invited && !c.accepted && !c.declined && !c.responseType && c.email
  );
  const acceptedCount = candidates.filter((c) => c.accepted).length;
  const toggle = (id) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const selectedRows = candidates.filter((c) => !heldIds.has(c.suggestionId) && selected.has(selectionKey(c)));
  // Discard obsolete keys permanently, including a removal followed by restoration.
  if (shortlist && selected.size && selectedRows.length < selected.size) {
    setSelected(new Set(selectedRows.map(selectionKey)));
  }
  // Require an email for the Send set (mirrors the checkbox-disable predicate): if a
  // row was selected and then edited to clear its email mid-session, it must drop out
  // of the invite count + InviteEmailModal rather than ride along as a doomed,
  // server-skipped send (Codex S290 sanity-check #2 — stale `selected` not pruned).
  const selectedNotInvited = shortlist ? groups.saved.filter(c => selected.has(selectionKey(c))) : selectedRows.filter(
    (c) => !c.invited && !c.accepted && !c.declined && !c.responseType && c.email
  );
  // Still-pending = invited, no response yet (not accepted/declined, and no resolved
  // responseType — excludes already-withdrawn/no_response). The only rows the PD may
  // release (reviewer-engagement Phase 4 §3.C). Server re-guards this.
  const selectedPending = selectedRows.filter(isAwaitingAnswer);
  // A selection mixing not-yet-invited and still-pending rows disables BOTH
  // actions (owner decision 2026-08-20): each button silently acting on only
  // its own subset read as ambiguous. Staff pick one kind at a time.
  const duplicateAddress = shortlist && new Set(selectedNotInvited.map(c => c.email.trim().toLowerCase())).size < selectedNotInvited.length;
  const mixedSelection = selectedNotInvited.length > 0 && selectedPending.length > 0;

  // Staff choose the release reason and can tune each courtesy email before
  // anything is sent (staff request, 2026-07-27). The release itself still
  // happens server-side in the same call as the optional send.
  const handleWithdraw = () => {
    if (selectedPending.length === 0) return;
    setReleaseModal({ suggestionIds: selectedPending.map((c) => c.suggestionId) });
  };

  const openInvite = (rows, allowResend, panelCheck) => {
    if (shortlist && (invitationHeld || !rows.length || (!allowResend && duplicateAddress))) return;
    setModal({
      panelCheck,
      recovery: shortlist && recovery?.requestId === requestId ? recovery : null,
      candidates: rows.map((c) => ({
        suggestionId: c.suggestionId,
        name: c.name,
        email: c.email,
        ...(shortlist ? { website: candidateContactPageUrl(c) } : {}),
        potentialReviewerId: c.potentialReviewerId || null,
        // VIP routing: flagged people's drafts render as full editable cards;
        // the rest collapse to the batch summary in InviteEmailModal.
        vip: Boolean(c.potentialReviewerId && vipIds.has(c.potentialReviewerId)),
      })),
      allowResend,
      // Fail closed: until the flags GET has succeeded, or while an optimistic
      // save is not yet durable, VIP membership is unknown — the modal must
      // render every draft as a full card rather than collapse someone whose
      // flag we failed to read or whose attempted clear could still roll back.
      vipUnknown: !vipLoaded || Boolean(vipSavingId),
    });
  };

  // confirmedInvites = { invitedSuggestionIds, sentAt } from InviteEmailModal —
  // forwarded so the parent refetch can paint the just-confirmed rows invited
  // instead of trusting the read to already reflect the send.
  const afterSent = (confirmedInvites) => { setRecovery(null); setSelected(new Set()); if (onRefresh) onRefresh(confirmedInvites); };
  const refreshAfterNudge = useCallback(() => { if (onRefresh) onRefresh(); }, [onRefresh]);

  const Actions = pilot ? 'details' : Fragment;
  return (
    <Card hover={false} padding={shortlist ? 'p-4' : 'p-6'}>
      <div className={shortlist ? 'flex flex-wrap items-center justify-between gap-2 mb-1' : 'flex items-center justify-between mb-3'}>
        <p className="font-medium text-gray-900">{shortlist ? (focusReserves ? 'Available replacements' : 'Saved shortlist') : `Invite Reviewers (${candidates.length})`}</p>
        <span className="flex items-center gap-3">
          {candidates.length > 0 && (
            <button
              type="button"
              onClick={exportCandidates}
              disabled={exporting}
              className="text-sm text-gray-600 hover:text-gray-900 underline disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              title="Download the saved candidate list as an Excel workbook"
            >
              {exporting ? 'Exporting…' : '⬇ Export to Excel'}
            </button>
          )}
          {loading && <div className="w-5 h-5 border-2 border-gray-200 border-t-gray-600 rounded-full animate-spin" />}
        </span>
      </div>
      {heldRows.length > 0 && (
        <section role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Verify delivery before another invitation</strong>
          <p>Check Dynamics and refresh the roster. A missing invitation stamp does not prove that nothing was sent.</p>
          <ul>{heldRows.map(c => <li key={c.suggestionId}>{c.name} · {deliveryState(requestId, c.suggestionId) === 'recorded'
            ? 'Already sent or captured. Waiting for the roster.'
            : deliveryState(requestId, c.suggestionId) === 'unavailable'
              ? 'Browser storage unavailable. Sending disabled.' : 'Delivery uncertain or still in progress.'}</li>)}</ul>
          <button type="button" className="underline" disabled={loading} onClick={() => onRefresh?.()}>Refresh roster</button>
        </section>
      )}
      {exportError && (
        <p className="text-xs text-red-600 mb-2">Export failed: {exportError}</p>
      )}
      {vipLoadError && (
        <p className="text-xs text-amber-700 mb-2" role="status">
          VIP flags unavailable —{' '}
          <button
            type="button"
            onClick={loadVipFlags}
            disabled={vipLoading}
            className="font-medium underline disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Retry
          </button>
        </p>
      )}

      {shortlist && (candidates.length > 0 || receivedCandidates.length > 0) && (
        <ShortlistComparison pilot={pilot} focusReserves={pilot && focusReserves}
          deliveryPending={heldRows.length > 0}
          heldRows={heldRows}
          reviewDrafts={!invitationHeld && !selectedRows.length && !modal && !duplicateAddress
            ? (rows, panelCheck) => {
              if (rows.some(c => deliveryState(requestId, c.suggestionId))) return false;
              openInvite(rows, false, panelCheck);
              return true;
            } : null}
          requestId={requestId}
          groups={groups}
          coverage={<FollowUpSummary rows={followUpRoster(reviewers, groups.pending)} />}
          receivedCandidates={receivedCandidates}
          batch={selectedNotInvited}
          disabled={!canManage || loading}
          toggle={c => toggle(selectionKey(c))}
          editContact={openContact}
          clear={() => { setRecovery(null); setSelected(new Set(selectedPending.map(selectionKey))); }}
          incomplete={commitmentsUnavailable || unverifiedCommitment}
          firstRound={!reviewers.length && !receivedCandidates.length && !commitmentsUnavailable && !removedCandidates.length
            && groups.saved.length + groups.contact.length === candidates.length}
        />
      )}
      {candidates.length === 0 ? (
        <p className="text-sm text-gray-600">
          No reviewers awaiting invitation.
        </p>
      ) : (
        <>
          {!shortlist && (
          <p className="text-sm text-gray-600 mb-2">
            Select candidates and send invitations. Each invitation includes a secure accept/decline link; once a
            reviewer accepts they appear in the <span className="font-medium">Track Reviewers</span> tab.
          </p>
          )}

          <Actions {...(pilot ? { className: 'my-3 text-sm',
            open: recovery || heldRows.length || repairSuggestionId ? true : undefined } : {})}>
            {pilot && <summary className="cursor-pointer font-medium text-blue-800">Contacts, manual selection and follow-up
              {!!groups.contact.length && ' · ' + groups.contact.length + ' to verify'}</summary>}
          {sections.map(([title, rows]) => rows.length > 0 && (
          <ul key={title} aria-label={title || undefined} className={shortlist ? 'divide-y divide-gray-100 [overflow-wrap:anywhere]' : 'divide-y divide-gray-100'}>
            {title && rows !== groups?.saved && <li className="mt-4 pb-2 text-sm font-semibold text-gray-900">{title}</li>}
            {rows.map((c) => {
              const isRepairTarget = String(c.suggestionId) === String(repairSuggestionId || '');
              return (
              <li
                key={c.suggestionId}
                ref={isRepairTarget ? repairTargetRef : undefined}
                data-repair-target={isRepairTarget ? 'true' : undefined}
                className={`py-3 flex items-start gap-3 ${isRepairTarget ? 'rounded ring-2 ring-amber-400 ring-offset-2' : ''}`}
              >
                {/* No email ⇒ can't be invited (send-emails skips no_email). Block
                    selection so a doomed invite can't be queued — but let an
                    already-invited row through (email may have been cleared after
                    invite) so it stays releasable. */}
                <input
                  type="checkbox"
                  ref={c === firstReserve ? reserveRef : undefined}
                  autoComplete={shortlist ? 'off' : undefined}
                  className="mt-1"
                  checked={selected.has(selectionKey(c))}
                  disabled={
                    (shortlist && (!canManage || loading || (!groups.saved.includes(c) && (draftOnly || !isAwaitingAnswer(c))))) ||
                    (c.invited && c.invitationRevoked) ||
                    c.accepted ||
                    c.declined ||
                    Boolean(c.responseType) ||
                    (!c.email && !c.invited)
                  }
                  onChange={() => toggle(selectionKey(c))}
                  title={
                    c.declined || c.responseType
                      ? 'This reviewer has already responded and cannot be invited again'
                      : needsContact(c) ? 'Verify this reviewer and email before selecting them'
                      : !c.email && !c.invited
                        ? 'Add an email (✏️ Edit contact) before this candidate can be invited'
                        : undefined
                  }
                  aria-label={shortlist && !draftOnly && isAwaitingAnswer(c) ? `Select ${c.name} for release` : `Select ${c.name}`}
                />
                <div className="flex-1 min-w-0">
                  <div className={shortlist ? 'flex flex-wrap items-center justify-between gap-2' : 'flex items-center justify-between gap-2'}>
                    <span className={shortlist ? 'flex flex-wrap items-center gap-2 min-w-0' : 'flex items-center gap-2 min-w-0'}>
                      <button
                        type="button"
                        disabled={shortlist && !canManage}
                        onClick={() => openContact(c)}
                        className="text-sm font-medium text-gray-900 hover:text-blue-700 hover:underline truncate text-left"
                        title={canVerify(c) ? "Confirm reviewer and email" : "Edit this candidate’s details (name, email, affiliation…)"}
                      >
                        {c.name || '(unnamed)'}
                      </button>
                      {c.applicantRecommended && (
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700 whitespace-nowrap"
                          title="Recommended by the applicant on their proposal"
                        >
                          Applicant-Referred
                        </span>
                      )}
                      {isManualAdded(c) && (
                        <span
                          className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-700 whitespace-nowrap"
                          title="Manually added by staff for this request"
                        >
                          Manually added
                        </span>
                      )}
                    </span>
                    <span className={shortlist ? 'flex flex-wrap items-center gap-1' : 'flex items-center gap-1 flex-shrink-0'}>
                      {canManage && c.potentialReviewerId && (
                        <button
                          type="button"
                          onClick={() => toggleVip(c)}
                          disabled={!vipLoaded || Boolean(vipSavingId)}
                          className={`inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium rounded disabled:opacity-40 disabled:cursor-not-allowed ${
                            vipIds.has(c.potentialReviewerId)
                              ? 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                              : 'text-gray-400 hover:text-amber-700 hover:bg-amber-50'
                          }`}
                          title={vipIds.has(c.potentialReviewerId)
                            ? `VIP: invitations to ${c.name || 'this reviewer'} open as a full editable preview before sending. Click to clear.`
                            : `Mark ${c.name || 'this reviewer'} as VIP: their invitations will open as a full editable preview before sending.`}
                          aria-pressed={vipIds.has(c.potentialReviewerId)}
                          aria-label={`Toggle VIP review for ${c.name || 'reviewer'}`}
                        >
                          <Star
                            size={13}
                            aria-hidden="true"
                            fill={vipIds.has(c.potentialReviewerId) ? 'currentColor' : 'none'}
                          />
                          VIP
                        </button>
                      )}
                      {shortlist && isShortlisted(c)
                        ? <span className="text-xs text-gray-600">{!c.email?.trim() ? 'Needs email' : needsContact(c) ? 'Needs verification' : selected.has(selectionKey(c)) ? 'Selected for this invitation' : addressUnchecked(c) ? (c.addressListedByApplicant ? listedAddressLabel(c) : 'Saved, address not checked') : c.showScientificEvidence ? 'Saved' : 'In reserve'}</span>
                        : shortlist && c.accepted && groups.other.includes(c)
                          ? <span className="text-xs text-gray-600">Check Track for status</span>
                          : <StatusChip c={c} />}
                      {!draftOnly && canManage && isAwaitingAnswer(c) && (
                        <button
                          type="button"
                          onClick={() => setNudgeTarget(c)}
                          className="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-medium text-blue-700 hover:text-blue-900 hover:bg-blue-50 rounded"
                          title="Review and send a respond-by reminder with a fresh secure link"
                          aria-label={`Send reminder to ${c.name || 'reviewer'}`}
                        >
                          <Bell size={13} aria-hidden="true" />
                          Send reminder
                        </button>
                      )}
                      {canManage && (
                        <RowRemoveMenu
                          candidate={c}
                          disabled={removingId === c.suggestionId}
                          onRemoveFromProposal={() => removeCandidate(c)}
                          onDeletePermanently={() => setRemoveEntirelyTarget(c)}
                          onRecordOutcome={draftOnly ? undefined : () => setOutcomeTargetId(c.suggestionId)}
                        />
                      )}
                    </span>
                  </div>
                  {c.affiliation && <p className="text-xs text-gray-500 mt-0.5 truncate">{c.affiliation}</p>}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-gray-500">
                    {c.email ? <span>{c.email}</span> : (
                      <span className="text-amber-700">
                        no email — can’t invite
                        {candidateContactPageUrl(c) && (
                          <>
                            {' · '}
                            <a
                              href={candidateContactPageUrl(c)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-amber-800 underline hover:text-amber-900"
                              title="Open the faculty page to find this reviewer’s email, then add it via Edit"
                            >
                              find on faculty page →
                            </a>
                          </>
                        )}
                      </span>
                    )}
                    {c.hIndex != null && <span>h-index {c.hIndex}</span>}
                    {c.totalCitations != null && <span>{Number(c.totalCitations).toLocaleString()} citations</span>}
                    {c.priorReviewCount > 0 && (
                      <span
                        className="text-gray-600"
                        title="Reviews this person has completed for WMKF across all requests"
                      >
                        reviewed {c.priorReviewCount}×{c.lastReviewAt ? ` · last ${new Date(c.lastReviewAt).toLocaleDateString()}` : ''}
                      </span>
                    )}
                    {c.emailSentAt && <span>invited {new Date(c.emailSentAt).toLocaleDateString()}</span>}
                    {c.respondReminderSentAt && (
                      <span>last nudged {new Date(c.respondReminderSentAt).toLocaleDateString()}</span>
                    )}
                  </div>
                  {!c.email && !c.invited && (
                    <div className="mt-1.5 p-2 rounded border border-amber-300 bg-amber-50 text-xs text-amber-800">
                      <span className="font-medium">Contact withheld / identity review required.</span>{' '}
                      {needsContact(c) ? 'Check an independent source and add the reviewer’s email.' : 'This legacy selected row has no canonical email. Verify the person and add the exact address before inviting.'}
                    </div>
                  )}
                  {isRepairTarget && canManage && (
                    <div className="mt-1.5 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">
                      <span className="font-medium">Repair follow-up:</span>{' '}
                      {needsContact(c) ? 'Check the current address in Verify.' : 'Open the current invitation preview to review the exact address or repair requirement.'}
                      <button
                        type="button"
                        disabled={shortlist && !needsContact(c) && (invitationHeld || (!c.invited && duplicateAddress))}
                        onClick={() => needsContact(c) ? openContact(c) : openInvite([c], Boolean(c.invited))}
                        className="ml-2 font-medium underline hover:text-amber-950"
                      >
                        Review repair
                      </button>
                    </div>
                  )}

                  <CandidateRationale reasoning={c.reasoning} />
                  {c.keywords && (
                    <p className="text-xs text-gray-500 mt-1 truncate" title={c.keywords}>
                      <span className="font-medium text-gray-600">Expertise: </span>{c.keywords}
                    </p>
                  )}

                  {/* Profile links. Recent papers aren't persisted (live-only
                      during a search), so Scholar is how staff pull them up again. */}
                  <div className="mt-1.5 flex items-center flex-wrap gap-3 text-xs">
                    <a
                      href={c.googleScholarUrl || buildScholarSearchUrl(c.name, c.affiliation)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-purple-600 hover:text-purple-800"
                      title={isRealScholarProfileUrl(c.googleScholarUrl) ? 'Open Google Scholar profile to view papers' : 'Search Google Scholar to view papers'}
                    >
                      🎓 {isRealScholarProfileUrl(c.googleScholarUrl) ? 'Scholar profile' : 'Scholar search'} →
                    </a>
                    {c.website && (
                      <a href={c.website} target="_blank" rel="noopener noreferrer" className="text-green-700 hover:text-green-900" title="Faculty / personal website">
                        🔗 Website
                      </a>
                    )}
                    {c.orcidUrl && (
                      <a href={c.orcidUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-700 hover:text-emerald-900" title="ORCID profile">
                        ORCID
                      </a>
                    )}
                    {/* Explicit edit affordance, mirroring the Find tab's "✏️ Edit
                        contact" (ReviewerSearchSection) so staff don't have to discover
                        that the name is clickable. The name opens the same action. */}
                    {canManage && (
                      <button
                        type="button"
                        ref={recovery?.target === c.suggestionId ? verifyTarget : undefined}
                        onClick={() => openContact(c)}
                        className="text-gray-500 hover:text-blue-700 flex items-center gap-1"
                        title={canVerify(c) ? "Confirm reviewer and email" : "Edit this candidate’s details (name, email, affiliation…)"}
                      >
                        {canVerify(c) ? 'Verify contact' : '✏️ Edit contact'}
                      </button>
                    )}
                  </div>
                </div>
              </li>
              );
            })}
          </ul>
          ))}
          </Actions>

          {(invitationHold === 'held' || invitationHold === 'unavailable') && (
            <p id="invitation-hold-note" className="text-xs text-amber-700 mt-3">
              {INVITATION_HOLD_NOTE[invitationHold]}
              {onRefresh && (
                <>
                  {' '}
                  <button type="button" onClick={() => onRefresh()} disabled={loading} className="underline">
                    Check again
                  </button>
                </>
              )}
            </p>
          )}
          {duplicateAddress && <p role="alert" className="mt-3 text-sm text-amber-800">Two selected reviewers share an email address. Check their contacts before preparing invitations.</p>}
          {mixedSelection && (
            <p className="text-xs text-amber-700 mt-3" role="alert">
              Mixed selection: {selectedNotInvited.length} to invite and {selectedPending.length} to
              release. Uncheck one kind to continue — invitations and releases are sent separately.
            </p>
          )}
          {(!pilot || selectedRows.length > 0) && <div className={shortlist ? `${selectedNotInvited.length || selectedPending.length ? 'sticky bottom-0 z-10' : ''} mt-3 flex flex-wrap items-center gap-3 border-t bg-white py-2` : 'flex items-center gap-3 mt-3'}>
            <button
              type="button"
              onClick={() => openInvite(selectedNotInvited, false)}
              disabled={selectedNotInvited.length === 0 || mixedSelection || invitationHeld || duplicateAddress}
              aria-describedby={invitationHeld && invitationHold && invitationHold !== 'allowed' ? 'invitation-hold-note' : undefined}
              className="px-4 py-2 bg-gray-900 text-white text-sm font-medium rounded-lg hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {shortlist ? 'Review drafts' : 'Send invitation'}{selectedNotInvited.length > 0 ? ` (${selectedNotInvited.length})` : ''}
            </button>
            {/* Keep discoverability for pending invitations. The legacy control is always visible —
                owner discoverability report 2026-08-07: the appear-on-selection
                version was unfindable when the quota email said to release
                pending invitees. Promoted from an underlined text link to a
                peer button of Send invitation (owner report 2026-08-20: the
                link form was still too easy to miss). */}
            {!draftOnly && (!shortlist || groups.pending.length > 0) && <button
              type="button"
              onClick={handleWithdraw}
              disabled={selectedPending.length === 0 || mixedSelection || (shortlist && (!canManage || loading))}
              className="px-4 py-2 bg-gray-900 text-white text-sm font-medium rounded-lg hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
              title={
                mixedSelection
                  ? 'Selection mixes reviewers to invite and to release — uncheck one kind to continue'
                  : selectedPending.length === 0
                    ? 'Select an invited reviewer who has not yet responded to release them'
                    : 'Choose the release reason, review the optional courtesy note, then close these pending invitations'
              }
            >
              {selectedPending.length > 0
                ? `Release invitee${selectedPending.length > 1 ? 's' : ''} (${selectedPending.length})`
                : 'Release invitee'}
            </button>}
            {!shortlist && <span className="text-xs text-gray-400">{invitable.length} invitable · {acceptedCount} accepted</span>}
          </div>}
        </>
      )}

      {removedCandidates.length > 0 && (
        <div className="mt-4 border-t border-gray-100 pt-3">
          <button
            type="button"
            onClick={() => setShowRemoved((v) => !v)}
            className="flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-700"
            aria-expanded={showRemoved}
          >
            <span className="text-gray-400">{showRemoved ? '▾' : '▸'}</span>
            Removed ({removedCandidates.length})
          </button>
          {showRemoved && (
            <>
              <p className="text-xs text-gray-400 mt-1.5">
                Candidates removed from this request and reviewers who declined. Only candidates who were
                never invited can be restored; an invited reviewer’s response stays on record.
              </p>
              <ul className="mt-2 divide-y divide-gray-100">
                {removedCandidates.map((c) => (
                  <li key={c.suggestionId} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm text-gray-700 truncate">
                        {c.name || '(unnamed)'}
                        {c.declined ? (
                          <span className="ml-2 text-xs font-medium text-red-600">Declined</span>
                        ) : c.wasInvited && (
                          <span className="ml-2 text-xs text-gray-400">(invite was revoked)</span>
                        )}
                      </p>
                      {c.affiliation && <p className="text-xs text-gray-400 truncate">{c.affiliation}</p>}
                    </div>
                    {canManage && (
                      <span className="flex items-center gap-3 flex-shrink-0">
                        {c.canRestore === true && (
                          <button
                            type="button"
                            onClick={() => restoreCandidate(c)}
                            disabled={restoringId === c.suggestionId}
                            className="text-xs font-medium text-blue-600 hover:text-blue-800 disabled:opacity-50 whitespace-nowrap"
                            title="Restore this candidate to the list above"
                          >
                            {restoringId === c.suggestionId ? 'Restoring…' : 'Restore'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setRemoveEntirelyTarget(c)}
                          className="text-xs font-medium text-red-600 hover:text-red-800 whitespace-nowrap"
                          title="Permanently delete this engagement (cannot be restored)"
                        >
                          Remove entirely
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}

      {modal && (
        <InviteEmailModal
          requestId={requestId}
          candidates={modal.candidates}
          settings={settings}
          allowResend={modal.allowResend}
          vipUnknown={modal.vipUnknown}
          reviewEveryDraft={shortlist}
          draftOnly={draftOnly}
          addressEvidenceBySuggestion={addressEvidence.requestId === requestId ? addressEvidence.bySuggestion : null}
          recovery={modal.recovery}
          panelCheck={modal.panelCheck}
          onReturnToVerify={snapshot => {
            setRecovery(snapshot);
            setModal(null);
            onRefresh?.();
          }}
          previewStale={shortlist && (invitationHeld || modal.candidates.some(saved =>
            !groups.saved.some(c => c.suggestionId === saved.suggestionId && c.email === saved.email
              && c.name === saved.name && (c.potentialReviewerId || null) === saved.potentialReviewerId)))}
          onClose={() => { setRecovery(null); setModal(null); }}
          onSent={afterSent}
        />
      )}

      {outcomeTarget && canManage && (
        <StaffPendingOutcomeModal
          reviewer={outcomeTarget}
          saving={recordingOutcome}
          onClose={() => { if (!recordingOutcome) setOutcomeTargetId(null); }}
          onConfirm={recordPendingOutcome}
        />
      )}

      {!draftOnly && releaseModal && (
        <ReleaseEmailModal
          requestId={requestId}
          suggestionIds={releaseModal.suggestionIds}
          reviewers={candidates}
          onClose={() => setReleaseModal(null)}
          onReleased={() => { setSelected(new Set()); if (onRefresh) onRefresh(); }}
        />
      )}

      {!draftOnly && nudgeTarget && candidates.some(c => c.suggestionId === nudgeTarget.suggestionId && isAwaitingAnswer(c)) && (
        <RespondReminderModal
          requestId={requestId}
          candidate={nudgeTarget}
          onClose={() => setNudgeTarget(null)}
          onSent={refreshAfterNudge}
          onStale={refreshAfterNudge}
        />
      )}

      {removeEntirelyTarget && (
        <RemoveEntirelyModal
          candidate={removeEntirelyTarget}
          onClose={() => setRemoveEntirelyTarget(null)}
          onRemoved={() => { if (onRefresh) onRefresh(); }}
        />
      )}

      {verifying && canManage && (
        <CandidateEditModal
          candidate={verifying}
          verificationRequestId={requestId}
          inviteVerification
          confirmMode
          nameEditable={false}
          onClose={() => setVerifying(null)}
          onConfirm={async ({ email, affiliation }, evidence) => {
            const current = candidates.find(c => c.suggestionId === verifying.suggestionId);
            if (loading || !current || !canVerify(current) || !verifying.personEtag ||
                !verifying.potentialReviewerId || current.personEtag !== verifying.personEtag ||
                current.potentialReviewerId !== verifying.potentialReviewerId) return false;
            const { ok, data } = await requestEnvelope('/api/workbench/reviewer-address-trust', {
              method: 'POST',
              body: {
                requestId, suggestionId: verifying.suggestionId, action: 'verify_person_and_address',
                email, ...evidence,
                verifiedContact: {
                  expectedPersonId: verifying.potentialReviewerId,
                  ...(verifying.email
                    ? { expectedPersonEtag: verifying.personEtag, expectedEmail: verifying.email }
                    : { expectedEmptyEmailEtag: verifying.personEtag }),
                  ...(affiliation !== (verifying.affiliation || '') ? { affiliation } : {}),
                },
              },
              tolerantBody: true,
            });
            if (!ok || data?.success !== true) throw new Error(data?.message || data?.error || 'Could not verify this reviewer.');
            await onRefresh?.();
          }}
        />
      )}
      {editing && (
        <CandidateEditModal
          candidate={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { if (onRefresh) onRefresh(); }}
          onResolveAddressConflict={() => {
            const target = editing;
            setEditing(null);
            openInvite([target], false);
          }}
        />
      )}
    </Card>
  );
}

export default function ReviewerInvitePanel(props) {
  // Request identity owns all selection, disclosure, modal, and async-send state.
  // A request switch intentionally starts with a fresh panel instance.
  return <ReviewerInvitePanelForRequest key={props.requestId} {...props} />;
}
