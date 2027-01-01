/**
 * ReviewerManagePanel — the request-scoped reviewer-management substance.
 *
 * Extracted from `pages/review-manager.js`'s `ProposalDetailTab` (Phase 2 of the
 * Request Workbench build — see `docs/REQUEST_WORKBENCH_BUILD_PLAN.md`). Both the
 * standalone Review Manager page and the Workbench per-request shell render this.
 *
 * The proposal-selector dropdown, the standalone proposal info card, and the
 * per-app signature Settings bar are intentionally NOT here — they stay in the
 * Review Manager page (request context comes from the host in the Workbench).
 *
 * Props:
 *   - proposal   : the request projection ({ proposalId, proposalTitle, reviewDeadline, ... })
 *   - reviewers  : the reviewer rows to manage (already scoped to this request)
 *   - loading    : optional; shows a subtle spinner in the actions bar
 *   - onRefresh  : called after any mutation so the host re-fetches
 *   - settings   : { signature, ... } — feeds the email templates (sender is
 *                  always the signed-in MS account; signature is freeform text)
 *   - mode       : undefined|'all' → every reviewer (Review Manager behavior);
 *                  'track' → Workbench post-acceptance lifecycle sub-tab
 *   - canManage  : UI display gate for request-owner controls. When false,
 *                  write controls are hidden and the table is read-only. Each
 *                  mutation route must enforce its own server authorization;
 *                  this prop is never an authorization boundary.
 *   - showReviewReminderAction : exposes the review-due reminder composer in the
 *                  consolidated follow-up page without changing other hosts.
 *   - previewReadOnly : shows that reminder control disabled so a Preview backed
 *                  by production Dataverse remains visibly fail-closed.
 */

import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import ReviewerDueDateEditor from './ReviewerDueDateEditor';
import ReviewerActivityDrawer from './ReviewerActivityDrawer';
import ReviewerCloseoutModal from './ReviewerCloseoutModal';
import AcceptedReviewerReleaseModal from './AcceptedReviewerReleaseModal';
import StaffWithdrawalModal from './StaffWithdrawalModal';
import { reviewerDocumentIsPending } from './reviewer-document-state';
import { latestActivitySummary } from './reviewer-activity-history';
import { acceptedReviewerRemoveWarning } from './remove-reviewer-confirm';
import { Card, Button } from '../Layout';
import {
  getStatusInfo,
  reviewStatusLabel,
  filterByMode,
  canTransitionToTerminal,
} from './reviewer-modes';
import { isGuid } from '../../../lib/utils/guid';
import { FollowUpSummary, PendingReplyRow, followUpRoster } from './FollowUpRoster';
import RespondReminderModal from './RespondReminderModal';
import ReleaseMaterialsModal from './ReleaseMaterialsModal';
import { proposalKeyFor } from './reviewer-draft-keys';
import { TokenActionsMenu, TokenStateBadge } from './TokenActionsMenu';
import { ReviewReminderAction } from './ReviewReminderAction';
import { requestEnvelope } from '../../utils/api-request';

// Sentinel for updateStatus's PATCH: distinguishes "body failed to parse" from
// a legitimately empty/null 2xx body without losing envelope.status (which a
// thrown parse error under strict tolerantBody would). See :743.
const MALFORMED_BODY = Symbol('malformed-body');

// Pure status-pipeline / mode-bucketing logic lives in ./reviewer-modes
// (React-free + unit-tested). Re-export the pipeline so existing importers of
// it from this module keep working.
export { STATUS_PIPELINE, MODE_STATUSES, MODE_WORK_REMAINING, filterByMode } from './reviewer-modes';
export { TokenActionsMenu, TokenStateBadge } from './TokenActionsMenu';
export { ReviewReminderAction } from './ReviewReminderAction';
export { PREVIEW_RENDER_TIMEOUT_MS } from './ReleaseMaterialsModal';

// ─── Template Defaults ──────────────────────────────────────────────────────
// Resolution + per-PD persistence live in email-template-store.js (consumed by
// ReleaseMaterialsModal.js since Stage 6C): the org default (admin "Email
// Defaults" panel, Dataverse wmkf_appsystemsetting) with a per-PD override
// layered on top (wmkf_appuserpreferences, EMAIL_TEMPLATES).

// ─── Status Badge ───────────────────────────────────────────────────────────

export function StatusBadge({ status, label, href, onClick, ariaLabel, working = false }) {
  const info = getStatusInfo(status);
  const text = label || info.label;
  const className = `inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-xs font-medium ${working ? 'bg-blue-50 text-blue-800' : info.color}`;
  if (href) {
    return (
      <a
        href={href}
        className={`${className} underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-1`}
        title="View submitted review"
      >
        {text}
      </a>
    );
  }
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${className} focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-1`}
        aria-label={ariaLabel}
        title="View activity history"
      >
        {text}
      </button>
    );
  }
  return <span className={className}>{text}</span>;
}

// Small honorarium-eligibility pill shown next to the status badge for
// completed reviews (the compact Track Reviewers table rendering).
const HONORARIUM_PILL_INFO = Object.freeze({
  eligible: { text: 'Eligible', label: 'Honorarium eligibility: eligible', tone: 'neutral' },
  not_eligible: { text: 'None', label: 'Honorarium eligibility: not eligible', tone: 'neutral' },
  not_applicable: { text: 'N/A', label: 'Honorarium eligibility: not applicable', tone: 'neutral' },
  // The API emits this literal when the stored picklist integer doesn't map
  // to a known value (lib/services/review-manager/reviewers-service.js) --
  // distinct from "not recorded"; it needs a technical fix, not a decision.
  unknown: {
    text: 'Needs review',
    label: 'Honorarium eligibility: saved disposition not recognized; technical repair required',
    tone: 'amber',
  },
});

function honorariumEligibilityPillInfo(value) {
  return HONORARIUM_PILL_INFO[value] || {
    text: 'Undecided',
    label: 'Honorarium eligibility not recorded',
    tone: 'amber',
  };
}

export function reviewerHasReceivedReview(reviewer) {
  return Boolean(
    reviewer?.reviewReceivedAt
    || reviewer?.submitted === true
    || ['review_received', 'complete'].includes(reviewer?.reviewStatus),
  );
}

// Next-action button for the closeout flow. A completed review with a
// disposition already recorded (eligible/not_eligible/not_applicable, or the
// unrecognised 'unknown' value) has no outstanding to-do, so the Next-action
// cell shows nothing for it -- editing stays available via the More menu.
function closeoutNextAction(reviewer) {
  if (reviewer?.reviewStatus === 'review_received') return { label: 'Mark complete' };
  if (reviewer?.reviewStatus === 'complete' && reviewer?.honorariumEligibility == null) {
    return { label: 'Record closeout' };
  }
  return null;
}

export const _managePanelInternals = { closeoutNextAction, honorariumEligibilityPillInfo };

// ─── Decline-referral inline add helpers ────────────────────────────────────

// Map an identity-lookup match/candidate to the resolution the manual-reviewer
// route expects. A reviewer id reuses the person row; a bare contact id reuses
// the contact. Returns null when neither id is present (nothing to reuse).
function referralResolutionFor(candidate) {
  if (!candidate) return null;
  if (candidate.reviewerId) {
    return { mode: 'reuse_reviewer', reviewerId: candidate.reviewerId, contactId: candidate.contactId || undefined };
  }
  if (candidate.contactId) {
    return { mode: 'reuse_contact', contactId: candidate.contactId };
  }
  return null;
}

function referralContextLine(context) {
  if (!context) return '';
  return [context.email, context.affiliation, context.hasOrcid ? 'ORCID' : null].filter(Boolean).join(' · ');
}

// The compact right-side action for one referral row (structured add/dismiss or
// legacy dismissal). The 'confirm' state renders a full-width picker below —
// see ReferralConfirm — so it is not handled here.
function ReferralAction({ referral, state, canManage, onAdd, onDismiss, onGoToInvite, onNavigate }) {
  const dismiss = referral?.dismissible ? onDismiss : null;
  const status = state?.status;
  if (status === 'adding') {
    return <span className="shrink-0 text-xs text-amber-800">Adding…</span>;
  }
  if (status === 'dismissing') {
    return <span className="shrink-0 text-xs text-amber-800">Dismissing…</span>;
  }
  if (status === 'dismissed') {
    return <span className="shrink-0 text-xs font-medium text-green-700">✓ Dismissed</span>;
  }
  if (status === 'added') {
    return (
      <div className="shrink-0 text-right">
        <p className="text-xs font-medium text-green-700">✓ Added {state.addedName}</p>
        {onGoToInvite && (
          <button type="button" onClick={onGoToInvite} className="text-xs text-amber-900 underline hover:text-amber-950">
            Go to Invite Reviewers →
          </button>
        )}
        {state.invitable === false && (
          <p className="text-xs text-gray-500 mt-0.5">Add an email there to invite.</p>
        )}
      </div>
    );
  }
  if (status === 'error') {
    return (
      <div className="shrink-0 text-right max-w-[16rem]">
        <p className="text-xs text-red-700">{state.error}</p>
        {canManage && (state.operation === 'dismiss' ? dismiss : onAdd) && (
          <button
            type="button"
            onClick={() => (state.operation === 'dismiss' ? dismiss(referral) : onAdd(referral))}
            className="text-xs text-amber-900 underline"
          >
            Try again
          </button>
        )}
      </div>
    );
  }
  if (status === 'remedy') {
    const target = state.outcome === 'promotion_required'
      ? 'find'
      : state.stage === 'selected'
        ? 'candidates'
        : 'track';
    const targetLabel = target === 'find'
      ? 'Open Find'
      : target === 'candidates'
          ? 'Open Invite'
          : 'Open Track';
    return (
      <div className="shrink-0 text-right max-w-[18rem]">
        <p className="text-xs font-medium text-amber-800">Already known to this request</p>
        <p className="text-xs text-amber-700">{state.remedy}</p>
        {onNavigate && (
          <button type="button" onClick={() => onNavigate(target)} className="text-xs text-amber-900 underline">
            {targetLabel}
          </button>
        )}
      </div>
    );
  }
  if (!canManage) return null;
  if (referral.legacy) {
    return dismiss ? (
      <button
        type="button"
        onClick={() => dismiss(referral)}
        className="shrink-0 text-xs font-medium text-amber-900 border border-amber-300 rounded-md px-2 py-1 hover:bg-amber-100"
      >
        Dismiss resolved note
      </button>
    ) : null;
  }
  if (!onAdd && !dismiss) return null;
  return (
    <div className="shrink-0 flex flex-wrap items-center justify-end gap-2">
      {dismiss && (
        <button
          type="button"
          onClick={() => dismiss(referral)}
          className="text-xs font-medium text-gray-600 border border-gray-300 rounded-md px-2 py-1 hover:bg-gray-50"
        >
          Dismiss
        </button>
      )}
      {onAdd && (
        <button
          type="button"
          onClick={() => onAdd(referral)}
          className="text-xs font-medium text-amber-900 border border-amber-300 rounded-md px-2 py-1 hover:bg-amber-100"
        >
          Add as candidate
        </button>
      )}
    </div>
  );
}

// Full-width identity-confirm picker shown when the server couldn't confidently
// resolve the suggested name (409 + lookup). Staff pick the right existing
// person or add as new; a free-text suggestion is never auto-resolved to a
// namesake.
function ReferralConfirm({ referral, lookup, onChoose, onCancel }) {
  const options = [];
  if (lookup?.outcome === 'confident' && lookup.match) options.push(lookup.match);
  if (lookup?.outcome === 'candidates') options.push(...(lookup.candidates || []));
  return (
    <div className="mt-2 border border-amber-200 bg-amber-50 rounded p-2 text-sm">
      <p className="font-medium text-amber-900">
        Confirm who “{referral.referralName || referral.referralText}” is before adding
      </p>
      {lookup?.outcome === 'conflict' && (
        <p className="text-xs text-red-700 mt-1">
          Existing records disagree ({lookup.reason}). Add as a new person only if this is someone different.
        </p>
      )}
      {options.length > 0 && (
        <div className="mt-2 space-y-1.5">
          {options.map((c, idx) => {
            const resolution = referralResolutionFor(c);
            if (!resolution) return null;
            const ctx = referralContextLine(c.context);
            return (
              <button
                key={`${c.source || 'match'}-${c.reviewerId || c.contactId || idx}`}
                type="button"
                onClick={() => onChoose(resolution)}
                className="w-full text-left border border-amber-200 bg-white rounded p-2 hover:border-amber-400"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-medium text-gray-900">{c.context?.name || 'Existing person'}</span>
                  <span className="text-xs text-gray-500">
                    {c.source || 'match'}{c.matchKey ? ` · ${c.matchKey}` : ''}{c.context?.active === false ? ' · inactive' : ''}
                  </span>
                </span>
                {ctx && <span className="block text-xs text-gray-600 mt-0.5">{ctx}</span>}
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => onChoose({ mode: 'create_new' })}
          className="text-xs font-medium text-amber-900 border border-amber-300 rounded px-2 py-1 bg-white hover:bg-amber-100"
        >
          Add as new person
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-xs text-gray-500 hover:text-gray-700">
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Reviewer Manage Panel ──────────────────────────────────────────────────

export default function ReviewerManagePanel({
  proposal,
  reviewers: reviewersProp,
  followUp = false,
  focusReviewerId,
  loading = false,
  onRefresh,
  settings = {},
  mode,
  canManage = true,
  canChangeDeadline = false,
  deadlineActorContext = null,
  showReviewReminderAction = false,
  previewReadOnly = false,
  degraded = false,
  declineReferrals = [],
  pendingInvites = [],
  referralActions = {},
  onAddReferral,
  onDismissDeclineReferral,
  onGoToInvite,
  onManagePending,
  shortlistCount = null,
  onNavigate,
  onDismissReferral,
  noResponseHistory = [],
}) {
  const [selectedReviewers, setSelectedReviewers] = useState(new Set());
  const [releaseModalOpen, setReleaseModalOpen] = useState(false);
  const [activityDrawerId, setActivityDrawerId] = useState(null); // suggestionId
  const [closeoutReviewerId, setCloseoutReviewerId] = useState(null); // suggestionId
  const [acceptedReleaseReviewerId, setAcceptedReleaseReviewerId] = useState(null);
  // Track Reviewers "Record reviewer withdrawal" dialog (outcomes slice 3b-3).
  // The open dialog is bound to the context it was opened in ({ suggestionId,
  // epoch, valid }); the reconcile effect below closes it for good on a
  // request/mode/permission change or row absence, like an attempt.
  const [withdrawalDialog, setWithdrawalDialog] = useState(null);
  const withdrawalDialogRef = useRef(null);
  // Stage 6B3: the one-use completion-cause the ReleaseMaterialsModal hands
  // back after a send finishes, so its own session effect can recognize the
  // selection-clear THIS attempt caused (and not reset the summary it just
  // showed) while still invalidating for any other selection change. Set
  // synchronously BEFORE the selection clear below; cleared in every OTHER
  // selection setter path so a cause never outlives its own transition.
  const selectionCauseRef = useRef(null);

  const allReviewers = reviewersProp || proposal?.reviewers || [];
  const reviewers = filterByMode(allReviewers, mode);
  const unified = followUp && mode === 'track';
  const rows = unified ? followUpRoster(reviewers, pendingInvites, undefined, proposal?.respondOffsetDays) : reviewers.map(reviewer => ({ reviewer }));
  const targetRow = useRef(null);
  const focusedReviewer = useRef(null);
  const targetId = unified && focusReviewerId && rows.some(row => row.reviewer.suggestionId === focusReviewerId)
    ? focusReviewerId : null;
  useEffect(() => {
    if (!focusReviewerId) focusedReviewer.current = null;
    if (targetId && !loading && targetRow.current && focusedReviewer.current !== targetId) {
      focusedReviewer.current = targetId;
      targetRow.current?.focus({ preventScroll: true });
      targetRow.current?.scrollIntoView?.({ block: 'center' });
    }
  }, [targetId, loading, focusReviewerId]);
  const [replyId, setReplyId] = useState(null);
  const reply = replyId && rows.find(row => row.pending && row.reviewer.suggestionId === replyId)?.reviewer;
  if (replyId && !reply) setReplyId(null);

  // The mutex belongs to this mounted panel, not the server or other panels.
  // Invalidating feedback never releases an in-flight write: A → B → A and a
  // disappearing/returning row must still wait for the original attempt.
  const statusOperationsRef = useRef(new Map());
  const statusContextRef = useRef({ mounted: false, epoch: 0 });
  const [pendingStatusTokens, setPendingStatusTokens] = useState(() => new Map());
  // Rows whose End engagement write is in flight (suggestionId → attempt
  // token, like pendingStatusTokens). The write can take ~20s when an
  // honorarium is involved, so the row says so instead of looking idle. Only
  // the attempt that set an entry may clear it.
  const [savingTerminalTokens, setSavingTerminalTokens] = useState(() => new Map());
  // Stage 6B1: feedback-ownership registry for the token/removal/terminal
  // actions below. One entry per `${kind}:${suggestionId}` key holding the
  // latest attempt for that action+row; a newer call for the same key simply
  // replaces the map entry, which is how an older attempt gets superseded
  // (checked via token identity in isAttemptCurrent) without cancelling or
  // repeating its already-dispatched request. `valid` is flipped permanently
  // false by the two layout effects below on unmount or observed row absence,
  // the same way statusOperationsRef's operations are — this is required
  // because a row that disappears and returns would otherwise look current
  // again by the time an attempt settles.
  const actionAttemptsRef = useRef(new Map());

  useLayoutEffect(() => {
    const context = statusContextRef.current;
    const operations = statusOperationsRef.current;
    const attempts = actionAttemptsRef.current;
    context.mounted = true;
    return () => {
      context.mounted = false;
      context.epoch += 1;
      for (const operation of operations.values()) operation.valid = false;
      for (const attempt of attempts.values()) attempt.valid = false;
    };
  }, []);

  // Reconcile only committed props. Object/callback replacement is ordinary
  // refresh behavior; request/mode/permission changes and observed row absence
  // permanently invalidate feedback, even if those values later return.
  useLayoutEffect(() => {
    const context = statusContextRef.current;
    if (context.requestId !== proposal?.proposalId || context.mode !== mode
        || context.canManage !== canManage || context.previewReadOnly !== previewReadOnly) {
      context.epoch += 1;
    }
    context.requestId = proposal?.proposalId;
    context.mode = mode;
    context.canManage = canManage;
    context.previewReadOnly = previewReadOnly;
    context.reviewers = new Map(reviewers.map(row => [row.suggestionId, row]));
    context.onRefresh = onRefresh;
    for (const operation of statusOperationsRef.current.values()) {
      if (operation.epoch !== context.epoch || !context.reviewers.has(operation.suggestionId)) {
        operation.valid = false;
      }
    }
    for (const attempt of actionAttemptsRef.current.values()) {
      if (attempt.epoch !== context.epoch || !context.reviewers.has(attempt.suggestionId)) {
        attempt.valid = false;
      }
    }
    const dialog = withdrawalDialogRef.current;
    if (dialog && (dialog.epoch !== context.epoch || !context.reviewers.has(dialog.suggestionId))) {
      dialog.valid = false;
      withdrawalDialogRef.current = null;
      setWithdrawalDialog(null);
    }
  });

  // Capture stable requestId/suggestionId/kind/epoch and a unique attempt
  // token BEFORE the caller's first await. Returns null (caller must no-op)
  // when the row is already gone or the committed context cannot currently
  // accept a mutation — this is the "revalidate after confirm() before
  // dispatch" checkpoint for revoke/remove/terminal, since beginAttempt is
  // always called only after confirm() has returned.
  const canStartAction = (suggestionId) => {
    const context = statusContextRef.current;
    const row = context.reviewers.get(suggestionId);
    return Boolean(context.mounted && context.canManage && !context.previewReadOnly && row);
  };

  const beginAttempt = (kind, suggestionId) => {
    const context = statusContextRef.current;
    if (!canStartAction(suggestionId)) return null;
    const attempt = {
      token: Symbol(kind),
      kind,
      suggestionId,
      requestId: context.requestId,
      epoch: context.epoch,
      valid: true,
    };
    actionAttemptsRef.current.set(`${kind}:${suggestionId}`, attempt);
    return attempt;
  };

  // Currentness checkpoint: same-context row/callback replacement stays
  // valid; request/mode/permission change (epoch bump), observed row
  // absence (attempt.valid flipped by the effects above) and a superseding
  // later attempt for the same action+row (token mismatch in the registry)
  // all invalidate.
  const isAttemptCurrent = (attempt) => {
    const context = statusContextRef.current;
    return Boolean(attempt) && attempt.valid && context.mounted
      && context.epoch === attempt.epoch && context.requestId === attempt.requestId
      && context.canManage && !context.previewReadOnly
      && context.reviewers.has(attempt.suggestionId)
      && actionAttemptsRef.current.get(`${attempt.kind}:${attempt.suggestionId}`)?.token === attempt.token;
  };

  const finishAttempt = (attempt) => {
    const key = `${attempt.kind}:${attempt.suggestionId}`;
    if (actionAttemptsRef.current.get(key)?.token === attempt.token) {
      actionAttemptsRef.current.delete(key);
    }
  };

  // Reset selection when the proposal OR the active mode changes — a
  // selection made under one sub-tab shouldn't leak into another's visible set.
  useEffect(() => {
    selectionCauseRef.current = null;
    setSelectedReviewers(new Set());
  }, [proposal?.proposalId, mode]);

  // The open drawer is a pure projection of the CURRENT row, looked up fresh each
  // render, so a re-fetch after a row mutation flows straight into it — that is the
  // "refresh" half of the Phase 1 staleness policy. The only case left is the row
  // vanishing (removed, or filtered out by a mode/status change), which closes it.
  const activityReviewer = activityDrawerId
    ? [...rows.map(row => row.reviewer), ...noResponseHistory].find(r => r.suggestionId === activityDrawerId) || null
    : null;
  const closeoutReviewer = closeoutReviewerId
    ? reviewers.find(r => r.suggestionId === closeoutReviewerId) || null
    : null;
  const withdrawalReviewer = withdrawalDialog?.valid
    ? reviewers.find(r => r.suggestionId === withdrawalDialog.suggestionId) || null
    : null;
  const acceptedReleaseReviewer = acceptedReleaseReviewerId
    ? reviewers.find(r => r.suggestionId === acceptedReleaseReviewerId) || null
    : null;

  useEffect(() => {
    if (activityDrawerId && !activityReviewer) setActivityDrawerId(null);
  }, [activityDrawerId, activityReviewer]);

  const acceptedReviewers = reviewers.filter(r => r.reviewStatus === 'accepted');
  const selectedList = acceptedReviewers.filter(r => selectedReviewers.has(r.suggestionId));
  const showSelectionColumn = canManage && acceptedReviewers.length > 0;
  const allSelected = showSelectionColumn
    && acceptedReviewers.every(r => selectedReviewers.has(r.suggestionId));
  const showFollowUpColumn = showReviewReminderAction;
  const showActionsColumn = canManage;
  const showActionColumn = showFollowUpColumn || showActionsColumn;
  const reviewerColumnWidth = showActionColumn
    ? showSelectionColumn ? 'w-[30%]' : 'w-[34%]'
    : 'w-[38%]';
  const tableMinWidth = showActionColumn ? 'min-w-[58rem]' : 'min-w-[48rem]';

  const toggleSelectAll = () => {
    selectionCauseRef.current = null;
    if (allSelected) {
      setSelectedReviewers(new Set());
    } else {
      setSelectedReviewers(new Set(acceptedReviewers.map(r => r.suggestionId)));
    }
  };

  const toggleSelect = (id) => {
    selectionCauseRef.current = null;
    setSelectedReviewers(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // ── External-link lifecycle actions ─────────────────────────────────────
  // These hit the Phase 5 staff endpoints. All are no-ops in dev when the
  // suggestion has never had a token minted (regenerate is the entry point);
  // revoke + mark-received are 404-tolerant on the backend.
  const handleRegenerateToken = async (suggestionId) => {
    const attempt = beginAttempt('regenerate', suggestionId);
    if (!attempt) return;
    const isCurrent = () => isAttemptCurrent(attempt);
    try {
      let envelope;
      try {
        envelope = await requestEnvelope('/api/review-manager/regenerate-token', {
          method: 'POST',
          body: { suggestionId },
          tolerantBody: true,
        });
      } catch (err) {
        if (isCurrent()) alert(`Network error generating link: ${err.message}`);
        return;
      }
      if (!isCurrent()) return;
      const data = envelope.data;
      if (!envelope.ok || !data.ok) {
        alert(`Could not generate a new link: ${data.message || data.reason || envelope.status}`);
        return;
      }
      // A new token already exists server-side at this point (mintAndStore
      // persists before the route responds). If we've gone stale, we must
      // never copy or display it — but there is nothing to roll back either.
      if (!isCurrent()) return;
      let copied = false;
      try {
        await navigator.clipboard.writeText(data.url);
        copied = true;
      } catch {
        // Clipboard can fail on insecure contexts — show the URL anyway.
        copied = false;
      }
      // A copy that already started cannot be cancelled by navigation, but we
      // can still suppress the alert/prompt/refresh that would follow it.
      if (!isCurrent()) return;
      if (copied) {
        alert(`Link copied to clipboard. Expires ${new Date(data.expiresAt).toLocaleDateString()}.`);
      } else {
        prompt('Reviewer link (copy manually):', data.url);
      }
      const currentOnRefresh = statusContextRef.current.onRefresh;
      if (currentOnRefresh) {
        try {
          await currentOnRefresh();
        } catch {
          if (isCurrent()) {
            alert('The link was generated, but the reviewer list could not be refreshed. Reload to see the current list.');
          }
        }
      }
    } finally {
      finishAttempt(attempt);
    }
  };

  const handleRevokeToken = async (suggestionId) => {
    if (!confirm('Revoke this reviewer\'s magic link? They will no longer be able to use it.')) return;
    // Revalidate after confirm() and before dispatch: beginAttempt reads the
    // current committed context, so a row/permission/request change while the
    // confirm dialog was open makes it return null and we no-op.
    const attempt = beginAttempt('revoke', suggestionId);
    if (!attempt) return;
    const isCurrent = () => isAttemptCurrent(attempt);
    try {
      let envelope;
      try {
        envelope = await requestEnvelope('/api/review-manager/revoke-token', {
          method: 'POST',
          body: { suggestionId },
          tolerantBody: true,
        });
      } catch (err) {
        if (isCurrent()) alert(`Network error: ${err.message}`);
        return;
      }
      if (!isCurrent()) return;
      const data = envelope.data;
      if (!envelope.ok || !data.ok) {
        alert(`Revoke failed: ${data.reason || envelope.status}`);
        return;
      }
      const currentOnRefresh = statusContextRef.current.onRefresh;
      if (currentOnRefresh) {
        try {
          await currentOnRefresh();
        } catch {
          if (isCurrent()) {
            alert('The link was revoked, but the reviewer list could not be refreshed. Reload to see the current list.');
          }
        }
      }
    } finally {
      finishAttempt(attempt);
    }
  };

  // Remove a reviewer from THIS request. The my-candidates DELETE endpoint is
  // server-authoritative (S213, Codex BUG-1 fix): it revokes any live magic link
  // FIRST, then soft-deletes (sets the suggestion wmkf_selected=false). It never
  // touches the global wmkf_potentialreviewer person / promoted contact, which
  // are reused across requests; the engagement row + its history are preserved,
  // just dropped from the request's lists. Doing the revoke server-side means we
  // don't rely on a stale client tokenState to decide whether a link needs
  // killing — `hasLiveLink` here only tailors the confirm wording. A revoke
  // failure on the server fails the whole DELETE (non-ok), so the row is kept and
  // we never leave an unselected row with a live link.
  const handleRemoveReviewer = async (reviewer) => {
    const hasLiveLink = reviewer.tokenState === 'active';
    // An accepted reviewer who backed out should be recorded as a withdrawal
    // (same menu, "Record reviewer withdrawal"), not removed — Remove erases
    // the acceptance. Warn first; the staffer still decides.
    const msg = `Remove ${reviewer.name || 'this reviewer'} from this request?\n\n`
      + acceptedReviewerRemoveWarning({
        accepted: reviewer.responseType === 'accepted',
        // The menu only offers withdrawal while the review is outstanding.
        withdrawalLocation: canTransitionToTerminal(reviewer) ? 'same-menu' : 'track-reviewers',
      })
      + 'This drops them from your reviewer list for this proposal. '
      + (hasLiveLink ? 'Their review link will be revoked. ' : '')
      + 'Their reviewer record and any review history are preserved.';
    if (!confirm(msg)) return;

    // Revalidate after confirm() and before dispatch (see handleRevokeToken).
    const attempt = beginAttempt('remove', reviewer.suggestionId);
    if (!attempt) return;
    const isCurrent = () => isAttemptCurrent(attempt);
    try {
      let envelope;
      try {
        envelope = await requestEnvelope('/api/reviewer-finder/my-candidates', {
          method: 'DELETE',
          body: { suggestionId: reviewer.suggestionId },
          tolerantBody: true,
        });
      } catch (err) {
        if (isCurrent()) alert(`Network error removing reviewer: ${err.message}`);
        return;
      }
      if (!isCurrent()) return;
      if (!envelope.ok) {
        const data = envelope.data;
        const detail = data.error || data.message || data.details || envelope.status;
        alert(`Could not remove the reviewer: ${detail}`);
        return;
      }
      const currentOnRefresh = statusContextRef.current.onRefresh;
      if (currentOnRefresh) {
        try {
          await currentOnRefresh();
        } catch {
          if (isCurrent()) {
            alert('The reviewer was removed, but the reviewer list could not be refreshed. Reload to see the current list.');
          }
        }
      }
    } finally {
      finishAttempt(attempt);
    }
  };

  const updateStatus = async (suggestionId, newStatus) => {
    const context = statusContextRef.current;
    const row = context.reviewers.get(suggestionId);
    if (!context.mounted || !context.canManage || context.previewReadOnly || !row
        || statusOperationsRef.current.has(suggestionId)) return;

    const operation = {
      token: Symbol('reviewer-status'),
      suggestionId,
      requestId: context.requestId,
      epoch: context.epoch,
      reviewerLabel: row.name || row.email || suggestionId,
      submittedIds: [suggestionId.trim().toLowerCase()],
      valid: true,
    };
    // Acquire synchronously; React state alone cannot block two same-tick events.
    statusOperationsRef.current.set(suggestionId, operation);
    setPendingStatusTokens(previous => new Map(previous).set(suggestionId, operation.token));

    const isCurrent = () => {
      const current = statusContextRef.current;
      return current.mounted && operation.valid
        && current.epoch === operation.epoch && current.requestId === operation.requestId
        && current.canManage && !current.previewReadOnly
        && current.reviewers.has(suggestionId)
        && statusOperationsRef.current.get(suggestionId)?.token === operation.token;
    };
    const reviewerIdentity = `${operation.reviewerLabel} (${suggestionId})`;
    const reportUnconfirmed = (detail, includeIdentity = false) => {
      if (isCurrent()) {
        const label = includeIdentity ? reviewerIdentity : operation.reviewerLabel;
        const recovery = includeIdentity ? ' Review the current status before submitting another update.' : '';
        alert(`Could not confirm the status update for ${label}. ${detail} Reload before trying again.${recovery}`);
      }
    };

    try {
      let envelope;
      try {
        envelope = await requestEnvelope('/api/review-manager/reviewers', {
          method: 'PATCH',
          body: { suggestionId, reviewStatus: newStatus },
          // Function form: keeps envelope.status available on a malformed
          // body (2xx or non-2xx) instead of throwing before status is known
          // or silently substituting {} into the outcome logic below.
          tolerantBody: () => MALFORMED_BODY,
        });
      } catch (error) {
        reportUnconfirmed(`Network error${error?.message ? `: ${error.message}` : ''}.`);
        return;
      }
      if (!isCurrent()) return;
      // The function-form tolerantBody only fires for a 2xx body; a non-2xx
      // body is always parsed tolerantly by the helper regardless, recording
      // the native error as envelope.error.parseError instead (rule ii).
      if (envelope.data === MALFORMED_BODY || envelope.error?.parseError) {
        reportUnconfirmed(`Invalid response from the server (HTTP ${envelope.status}).`);
        return;
      }

      const response = { ok: envelope.ok, status: envelope.status };
      const data = envelope.data;
      const outcomeKeys = ['savedIds', 'failedIds', 'notAttemptedIds'];
      const hasOutcomes = data != null && outcomeKeys.some(key => Object.hasOwn(data, key));
      const isResponseObject = data !== null && typeof data === 'object' && !Array.isArray(data);
      if (!isResponseObject) {
        reportUnconfirmed('Invalid response from the server.', hasOutcomes);
        return;
      }
      const detail = [data.error, data.message, data.reason]
        .find(value => typeof value === 'string' && value.trim());
      const hasError = Object.hasOwn(data, 'error');
      if (hasOutcomes) {
        // One own key opts into the entire protocol. Never salvage a claimed
        // saved prefix from a malformed result or accept another row's outcome.
        const hasArrays = outcomeKeys.every(key => Object.hasOwn(data, key) && Array.isArray(data[key]));
        const returnedIds = hasArrays ? [...data.savedIds, ...data.failedIds, ...data.notAttemptedIds] : [];
        const matchesSubmission = hasArrays && returnedIds.length === operation.submittedIds.length
          && returnedIds.every((id, index) => isGuid(id) && id.trim().toLowerCase() === operation.submittedIds[index]);
        const confirmed = matchesSubmission && response.status === 200 && response.ok
          && data.success === true && !hasError
          && data.savedIds.length === operation.submittedIds.length
          && data.failedIds.length === 0 && data.notAttemptedIds.length === 0;
        const uncertain = matchesSubmission && response.status === 500 && !response.ok
          && data.success === false && data.failedIds.length === 1;
        if (!confirmed && !uncertain) {
          reportUnconfirmed('Invalid response: the reported outcomes do not confirm this status update.', true);
          return;
        }
        if (uncertain) {
          // A rejected adapter call may have committed before losing its reply.
          reportUnconfirmed(detail?.trim() || 'The server could not confirm this update.', true);
          return;
        }
      } else if (!response.ok || data.success !== true || hasError) {
        reportUnconfirmed(detail?.trim() || (response.ok
          ? 'Invalid response: the server did not confirm success.'
          : `The server returned HTTP ${response.status}.`));
        return;
      }

      // A confirmed write and a failed host refresh are different outcomes.
      // Void callbacks and hosts that catch their own read failures cannot
      // certify successful reconciliation; keep their existing contracts.
      if (!isCurrent()) return;
      try {
        await statusContextRef.current.onRefresh?.();
      } catch {
        if (isCurrent()) {
          alert(`Status saved for ${hasOutcomes ? reviewerIdentity : operation.reviewerLabel}, but the reviewer list could not be refreshed. Reload to see the current status.`);
        }
        return;
      }
      if (hasOutcomes && isCurrent()) {
        alert(`Status saved for ${reviewerIdentity}.`);
      }
    } finally {
      if (statusOperationsRef.current.get(suggestionId)?.token === operation.token) {
        statusOperationsRef.current.delete(suggestionId);
      }
      // Owned pending cleanup is allowed after invalidation, but never after
      // unmount and never for a different operation's display token.
      if (statusContextRef.current.mounted) {
        setPendingStatusTokens(previous => {
          if (previous.get(suggestionId) !== operation.token) return previous;
          const next = new Map(previous);
          next.delete(suggestionId);
          return next;
        });
      }
    }
  };

  const closeWithdrawalDialog = () => {
    if (withdrawalDialogRef.current) withdrawalDialogRef.current.valid = false;
    withdrawalDialogRef.current = null;
    setWithdrawalDialog(null);
  };

  const transitionTerminal = async (reviewer, terminalStatus, withdrawal) => {
    if (terminalStatus === 'released') {
      if (!canStartAction(reviewer.suggestionId)) return;
      setAcceptedReleaseReviewerId(reviewer.suggestionId);
      return;
    }
    // A withdrawal first collects why it is ending; the dialog calls back here
    // with its choice, which replaces the confirm() below.
    if (terminalStatus === 'withdrew' && withdrawal === undefined) {
      if (!canStartAction(reviewer.suggestionId)) return;
      const dialog = { suggestionId: reviewer.suggestionId, epoch: statusContextRef.current.epoch, valid: true };
      withdrawalDialogRef.current = dialog;
      setWithdrawalDialog(dialog);
      return;
    }
    const outcome = {
      did_not_submit: 'did not submit a review',
    }[terminalStatus] || 'was released by WMKF';
    const consequence = terminalStatus === 'withdrew' || terminalStatus === 'did_not_submit'
      ? 'This changes their response to declined, updates reviewer counts, and revokes their portal link. '
        + 'Any linked honorarium request is kept and marked Withdrawn; a paid or payment-authorized honorarium stops this change.\n\n'
        + 'Saving can take up to half a minute.'
      : 'This ends the engagement and revokes their portal link.';
    if (terminalStatus !== 'withdrew'
        && !confirm(`Confirm that ${reviewer.name || 'this reviewer'} ${outcome}?\n\n${consequence}`)) return;
    // Revalidate after confirm() and before dispatch (see handleRevokeToken).
    // Both terminal choices for a given row share one generation, since only
    // one of them can meaningfully be in flight for that row at a time.
    const attempt = beginAttempt('terminal', reviewer.suggestionId);
    if (!attempt) return;
    const isCurrent = () => isAttemptCurrent(attempt);
    setSavingTerminalTokens(previous => new Map(previous).set(reviewer.suggestionId, attempt.token));
    // Captured at dispatch time, not read live from `proposal` later — a
    // request switch after this point must not relabel this payload.
    const requestId = attempt.requestId;
    try {
      let envelope;
      try {
        envelope = await requestEnvelope('/api/review-manager/terminal-transition', {
          method: 'POST',
          body: {
            requestId,
            suggestionIds: [reviewer.suggestionId],
            terminalStatus,
            ...(withdrawal ? { withdrawal } : {}),
          },
          tolerantBody: true,
        });
      } catch (transitionError) {
        if (isCurrent()) alert(`Network error ending engagement: ${transitionError.message}`);
        return;
      }
      if (!isCurrent()) return;
      const data = envelope.data;
      if (!envelope.ok || data.transitioned !== 1) {
        // A 409 with results[0].status === 'write_failed' may have partially
        // committed server-side; there is no client-side replay or repair.
        const reason = data.results?.[0]?.status || data.error || envelope.status;
        alert(`Could not end the engagement: ${reason}. Reload and try again.`);
        return;
      }
      const currentOnRefresh = statusContextRef.current.onRefresh;
      if (currentOnRefresh) {
        try {
          await currentOnRefresh();
        } catch {
          if (isCurrent()) {
            alert('The engagement change was recorded, but the reviewer list could not be refreshed. Reload to see the current status.');
          }
        }
      }
    } finally {
      setSavingTerminalTokens(previous => {
        if (previous.get(reviewer.suggestionId) !== attempt.token) return previous;
        const next = new Map(previous);
        next.delete(reviewer.suggestionId);
        return next;
      });
      finishAttempt(attempt);
    }
  };

  const releaseAcceptedReviewer = async (reviewer, releasePayload) => {
    const attempt = beginAttempt('terminal', reviewer.suggestionId);
    if (!attempt) return { ok: false, error: 'The reviewer is no longer available for this action.' };
    const isCurrent = () => isAttemptCurrent(attempt);
    try {
      let envelope;
      try {
        envelope = await requestEnvelope('/api/review-manager/terminal-transition', {
          method: 'POST',
          body: {
            requestId: attempt.requestId,
            suggestionIds: [reviewer.suggestionId],
            terminalStatus: 'released',
            ...releasePayload,
          },
          tolerantBody: true,
        });
      } catch (releaseError) {
        if (!isCurrent()) return { ok: false, error: 'The reviewer context changed while the release was being saved.' };
        throw releaseError;
      }
      if (!isCurrent()) return { ok: false, error: 'The reviewer context changed while the release was being saved.' };
      const data = envelope.data;
      if (!isCurrent()) return { ok: false, error: 'The reviewer context changed while the release was being saved.' };
      if (!envelope.ok || data.transitioned !== 1) {
        const status = data.results?.[0]?.status;
        return { ok: false, data, error: status || data.error || `Release failed (${envelope.status})` };
      }
      try {
        await statusContextRef.current.onRefresh?.();
      } catch {
        if (isCurrent()) {
          alert('The reviewer was released, but the reviewer list could not be refreshed. Reload to see the current status.');
        }
      }
      return { ok: true, data };
    } finally {
      finishAttempt(attempt);
    }
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  if (!proposal) return null;

  const emptyLabel = mode && mode !== 'all'
    ? 'No reviewers in this stage.'
    : 'No reviewers yet.';

  return (
    <div className="space-y-4">
      {/* Decline referrals are structured for new portal submissions and remain
          backward-readable for legacy free text. They surface only on Track
          Reviewers — the home base once invites are out. "Add as candidate"
          routes through the normal identity-resolution flow. */}
      {!unified && mode === 'track' && pendingInvites.length > 0 && (
        <section
          className="rounded-lg border border-amber-200 bg-amber-50 p-4"
          aria-labelledby="pending-invites-heading"
          data-testid="pending-invites"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p id="pending-invites-heading" className="text-sm font-semibold text-amber-900">
                {pendingInvites.length} invited, awaiting response
              </p>
              <p className="text-xs text-amber-800 mt-1">
                Synthesis waits on every open invitation. Send a reminder, or remove the invitation if no answer is expected.
              </p>
            </div>
            {onGoToInvite && (
              <button
                type="button"
                onClick={onGoToInvite}
                className="text-xs font-medium text-amber-900 underline hover:text-amber-950"
              >
                Manage in Invite Reviewers
              </button>
            )}
          </div>
          <ul className="mt-3 space-y-1.5">
            {pendingInvites.map((c) => (
              <li key={c.suggestionId || c.id || c.email} className="rounded-md bg-white/70 border border-amber-100 px-3 py-2 text-sm">
                <span className="font-medium text-gray-900">{c.name || 'Unnamed reviewer'}</span>
                {c.affiliation && <span className="text-gray-600"> — {c.affiliation}</span>}
                <span className="block text-xs text-gray-500">
                  {c.emailSentAt ? `Invited ${new Date(c.emailSentAt).toLocaleDateString()}` : 'Invited'}
                  {c.email ? ` · ${c.email}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {mode === 'track' && declineReferrals.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="text-sm font-semibold text-amber-900 mb-1">
            {declineReferrals.length} referral{declineReferrals.length !== 1 ? 's' : ''} from reviewers who declined
          </p>
          <p className="text-xs text-amber-800 mb-3">
            Add useful referrals as candidates, or dismiss suggestions that have already been considered.
          </p>
          <ul className="space-y-2">
            {declineReferrals.map((r) => {
              const actionKey = r.referralId || r.suggestionId;
              const state = referralActions[actionKey];
              const confirming = state?.status === 'confirm';
              return (
                <li
                  key={actionKey}
                  className="rounded-md bg-white/70 border border-amber-100 p-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900 break-words">
                        {r.referralName || r.referralText}
                      </p>
                      {r.institution && <p className="text-xs text-gray-600">{r.institution}</p>}
                      {r.email && <p className="text-xs text-gray-600">{r.email}</p>}
                      <p className="text-xs text-gray-500">
                        suggested by {r.reviewerName || 'a declining reviewer'}
                      </p>
                      {r.legacy && r.dismissible && (
                        <p className="text-xs text-amber-700 mt-1">
                          Older free-text note. If everyone listed has already been handled, dismiss the resolved note.
                        </p>
                      )}
                      {r.legacy && !r.dismissible && (
                        <p className="text-xs text-red-700 mt-1">
                          This saved referral cannot be dismissed safely. Ask an administrator to repair it.
                        </p>
                      )}
                    </div>
                    {!confirming && (
                      <ReferralAction
                        referral={r}
                        state={state}
                        canManage={canManage}
                        onAdd={onAddReferral}
                        onDismiss={onDismissDeclineReferral}
                        onGoToInvite={onGoToInvite}
                        onNavigate={onNavigate}
                      />
                    )}
                  </div>
                  {confirming && (
                    <ReferralConfirm
                      referral={r}
                      lookup={state.lookup}
                      onChoose={(resolution) => onAddReferral && onAddReferral(r, resolution)}
                      onCancel={onDismissReferral ? () => onDismissReferral(actionKey) : undefined}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {/* Actions bar. Counts use selectedList (eligible + visible + selected), not the raw
          selectedReviewers set, which can retain IDs no longer visible after a
          refresh removes a reviewer — that would overcount (Codex S209). */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-600">
            {selectedList.length > 0
              ? `${selectedList.length} accepted reviewer${selectedList.length !== 1 ? 's' : ''} selected`
              : unified ? <FollowUpSummary rows={rows} /> : `${reviewers.length} reviewer${reviewers.length !== 1 ? 's' : ''}`}
          </span>
          {loading && (
            <div className="w-4 h-4 border-2 border-gray-200 border-t-gray-600 rounded-full animate-spin" />
          )}
        </div>
        <div className="flex items-center gap-2">
          {/* Release proposal to reviewers (reviewer-engagement §3.A): a one-click
              materials send to accepted-awaiting-materials reviewers, even
              though Track Reviewers also shows later lifecycle statuses.
              If the user has selected a subset of accepted reviewers (using
              selectedList's visible+selected semantics, not the raw
              selectedReviewers set — see Codex S209 note above), release
              targets only that subset; otherwise it targets all accepted
              reviewers. Accepted-only is also enforced server-side in
              send-emails. */}
          {canManage && acceptedReviewers.length > 0 && (
            <Button
              onClick={() => {
                const releaseTargets = selectedList.length > 0
                  ? selectedList
                  : acceptedReviewers;
                selectionCauseRef.current = null;
                setSelectedReviewers(new Set(releaseTargets.map(r => r.suggestionId)));
                setReleaseModalOpen(true);
              }}
              disabled={degraded}
              title={degraded ? 'Reviewer data could not be refreshed - retry before making changes' : undefined}
            >
              Release proposal to reviewers ({selectedList.length > 0 ? selectedList.length : acceptedReviewers.length})
            </Button>
          )}
        </div>
      </div>

      {unified && showSelectionColumn && (
        <label className="flex items-center gap-2 text-sm lg:hidden">
          <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
          Select all awaiting materials
        </label>
      )}
      {/* Reviewers table */}
      {rows.length === 0 ? (
        <Card hover={false}>
          {unified && !loading && !degraded && shortlistCount !== null && onNavigate ? (
            <div className="py-3 text-center text-sm text-gray-700">
              No active invitations or reviews.{' '}
              <button type="button" className="font-medium text-blue-800 underline"
                onClick={() => onNavigate(shortlistCount ? 'candidates' : 'find')}>
                {shortlistCount ? `Review ${shortlistCount} shortlisted ${shortlistCount === 1 ? 'candidate' : 'candidates'}` : 'Find reviewers'}
              </button>
            </div>
          ) : <p className="text-sm text-gray-500 text-center py-6">{emptyLabel}</p>}
        </Card>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className={`w-full table-fixed divide-y divide-gray-200 ${unified
            ? 'max-lg:block max-lg:[&_colgroup]:hidden max-lg:[&_tbody]:block max-lg:[&_tbody_tr]:flex max-lg:[&_tbody_tr]:flex-wrap max-lg:[&_tbody_tr]:items-center max-lg:[&_tbody_tr]:gap-2 max-lg:[&_tbody_tr]:p-4 max-lg:[&_td]:p-0 max-lg:[&_td]:min-w-0 max-lg:[&_td]:max-w-full'
            : tableMinWidth}`}>
            {/* Status and link form one progress signal. Follow-up controls,
                downloads, and secondary controls each get a dedicated lane so
                their labels and triggers remain aligned at narrow widths. */}
            <colgroup>
              {showSelectionColumn && <col className="w-[4%]" />}
              <col className={showActionColumn ? 'w-[27%]' : reviewerColumnWidth} />
              <col className={showActionColumn ? 'w-[16%]' : 'w-[20%]'} />
              <col className={showActionColumn ? 'w-[13%]' : 'w-[17%]'} />
              <col className={showActionColumn ? 'w-[14%]' : 'w-[25%]'} />
              {showActionColumn && <col className="w-[14%]" />}
              {showActionsColumn && <col className="w-[8%]" />}
              {showActionsColumn && <col className="w-[8%]" />}
            </colgroup>
            <thead className={unified ? 'bg-gray-50 max-lg:sr-only max-lg:[&_input]:hidden' : 'bg-gray-50'}>
              <tr>
                {showSelectionColumn && (
                  <th className="px-3 py-3 w-10">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all reviewers awaiting materials"
                      className="rounded border-gray-300"
                    />
                  </th>
                )}
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Reviewer</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Progress</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Due date</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Last Action</th>
                {showActionColumn && (
                  <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                    Next action
                  </th>
                )}
                {showActionsColumn && (
                  <>
                    <th className="whitespace-nowrap px-2 py-3 text-center text-xs font-medium uppercase text-gray-500 tracking-wider" aria-label="Download review">
                      Download
                    </th>
                    <th className="whitespace-nowrap px-2 py-3 text-center text-xs font-medium uppercase text-gray-500 tracking-wider" aria-label="More">
                      More
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map(({ reviewer: r, pending, overdue, missing, replyBy }) => {
                const targetRef = targetId && targetId === r.suggestionId ? targetRow : undefined;
                if (pending) return (
                  <PendingReplyRow key={r.suggestionId} reviewer={r} targetRef={targetRef} replyBy={replyBy} overdue={overdue}
                    history={() => setActivityDrawerId(r.suggestionId)}
                    remind={canManage && !previewReadOnly ? () => setReplyId(r.suggestionId) : null}
                    manage={onManagePending || onGoToInvite} disabled={loading || degraded}
                    selection={showSelectionColumn} action={showActionColumn} more={showActionsColumn} />
                );
                // Terminal status has no guaranteed timestamp, so it takes precedence
                // without being fabricated as a dated timeline event.
                const lastEvent = latestActivitySummary(r);
                const receivedReview = reviewerHasReceivedReview(r);
                const nextAction = closeoutNextAction(r);
                const honorariumPill = r.reviewStatus === 'complete'
                  ? honorariumEligibilityPillInfo(r.honorariumEligibility)
                  : null;

                return (
                  <tr key={r.suggestionId} ref={targetRef} tabIndex={targetRef ? -1 : undefined}
                    className="scroll-mt-24 hover:bg-gray-50 transition-colors focus:bg-amber-50 focus:outline-blue-800">
                    {showSelectionColumn && (
                      <td className="px-3 py-3 align-top">
                        {r.reviewStatus === 'accepted' && (
                          <input
                            type="checkbox"
                            checked={selectedReviewers.has(r.suggestionId)}
                            onChange={() => toggleSelect(r.suggestionId)}
                            aria-label={`Select ${r.name || 'reviewer'} for proposal release`}
                            className="rounded border-gray-300"
                          />
                        )}
                      </td>
                    )}
                    <td className={unified ? 'px-4 py-3 align-top max-lg:w-[90%]' : 'px-4 py-3 align-top'}>
                      {unified ? (
                        <button type="button" className="break-words text-left text-sm font-medium text-blue-800 hover:underline"
                          onClick={() => setActivityDrawerId(r.suggestionId)}>{r.name || 'Unnamed reviewer'}</button>
                      ) : <p className="line-clamp-2 break-words text-sm font-medium text-gray-900" title={r.name || ''}>{r.name}</p>}
                      <p className="line-clamp-2 break-words text-xs leading-5 text-gray-500" title={r.affiliation || ''}>{r.affiliation || ''}</p>
                      {r.email && <p className={unified ? 'break-all text-xs leading-5 text-gray-600' : 'truncate text-xs leading-5 text-gray-400'} title={r.email}>{r.email}</p>}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge
                          status={r.reviewStatus}
                          label={reviewStatusLabel(r)}
                          working={unified && ['accepted', 'under_review', 'materials_sent'].includes(r.reviewStatus)}
                          href={['review_received', 'complete'].includes(r.reviewStatus)
                            ? `/workbench/${encodeURIComponent(proposal.proposalId)}?tab=reviews`
                            : undefined}
                          onClick={['materials_sent', 'under_review'].includes(r.reviewStatus)
                            ? () => setActivityDrawerId(r.suggestionId)
                            : undefined}
                          ariaLabel={`View activity history for ${r.name || 'reviewer'}`}
                        />
                        {honorariumPill && (
                          <span
                            className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
                              honorariumPill.tone === 'amber'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-gray-100 text-gray-700'
                            }`}
                            title={honorariumPill.label}
                          >
                            {/* Compact visual text is hidden from AT; the sr-only span carries the full wording. */}
                            <span aria-hidden="true">$</span>
                            <span aria-hidden="true">{honorariumPill.text}</span>
                            <span className="sr-only">{honorariumPill.label}</span>
                            
                          </span>
                        )}
                        {!receivedReview && (!unified || r.tokenState !== 'active' || r.proposalFirstAccessedAt) && (
                          <TokenStateBadge
                            state={r.tokenState}
                            expiresAt={r.tokenExpiresAt}
                            firstAccessedAt={r.proposalFirstAccessedAt}
                            onClick={r.proposalFirstAccessedAt
                              ? () => setActivityDrawerId(r.suggestionId)
                              : undefined}
                            ariaLabel={`View activity history for ${r.name || 'reviewer'}`}
                          />
                        )}
                      </div>
                      {!receivedReview && r.reminderCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setActivityDrawerId(r.suggestionId)}
                          className="mt-1.5 inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 hover:border-amber-300 hover:bg-amber-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-1"
                          aria-label={`View activity history for ${r.name || 'reviewer'}`}
                          title="View activity history"
                        >
                          {r.reminderCount} reminder{r.reminderCount !== 1 ? 's' : ''}
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 align-top">
                      {overdue && <p className="mb-1 text-xs font-semibold text-amber-900">Review overdue</p>}
                      {missing && <p className="mb-1 text-xs text-amber-900">Deadline unavailable</p>}
                      {unified && receivedReview && <span className="text-gray-500 max-lg:hidden">—</span>}
                      {(!unified || !receivedReview) && <ReviewerDueDateEditor
                        suggestionId={r.suggestionId}
                        requestContextId={proposal?.proposalId}
                        reviewerName={r.name}
                        overrideDate={r.reviewDueDateOverride}
                        effectiveDate={r.effectiveReviewDeadline}
                        defaultDate={proposal.reviewDeadline}
                        assignedPdContext={deadlineActorContext}
                        canManage={canChangeDeadline && canManage
                          && mode === 'track'
                          && ['accepted', 'materials_sent', 'under_review'].includes(r.reviewStatus)
                          && !r.reviewReceivedAt}
                        onSaved={onRefresh}
                      />}
                    </td>
                    <td className={unified ? 'px-4 py-3 align-top text-xs text-gray-600 max-lg:w-full max-lg:flex max-lg:gap-1' : 'px-4 py-3 align-top text-xs text-gray-500'}>
                      {lastEvent ? (
                        <>
                          <p className="text-gray-700">{lastEvent.label}</p>
                          {lastEvent.dated === false ? null : <p>{formatDate(lastEvent.at)}</p>}
                        </>
                      ) : (
                        <p>—</p>
                      )}
                      {!unified && <button
                        type="button"
                        onClick={() => setActivityDrawerId(r.suggestionId)}
                        className="mt-1 text-blue-700 hover:text-blue-900 hover:underline"
                        aria-label={`View activity history for ${r.name || 'reviewer'}`}
                      >
                        History
                      </button>}
                    </td>
                    {showActionColumn && (
                      <td className="px-4 py-3 align-top">
                        <div className="flex min-h-9 items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {showFollowUpColumn
                              && ['materials_sent', 'under_review'].includes(r.reviewStatus)
                              && !r.reviewReceivedAt
                              && r.submitted !== true && (
                              <ReviewReminderAction
                                requestId={proposal.proposalId}
                                reviewer={r}
                                onSent={onRefresh}
                                previewReadOnly={previewReadOnly || !canManage}
                                degraded={degraded}
                              />
                            )}
                            {showActionsColumn && nextAction && (
                              <button
                                type="button"
                                onClick={() => setCloseoutReviewerId(r.suggestionId)}
                                disabled={degraded}
                                title={degraded ? 'Reviewer data could not be refreshed - retry before making changes' : undefined}
                                className={`min-h-9 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-2 ${
                                  unified && r.reviewStatus === 'review_received'
                                    ? 'border border-gray-300 bg-white text-gray-700 hover:bg-gray-50'
                                    : 'bg-gray-900 text-white hover:bg-gray-800'
                                }`}
                              >
                                {nextAction.label}
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    )}
                    {showActionsColumn && (
                      <>
                        <td className="px-2 py-3 align-top text-center">
                          {/* Download received review from SharePoint via Graph. */}
                          {r.reviewSharePointFolder ? (
                            <a
                              href={`/api/review-manager/download-review?suggestionId=${encodeURIComponent(r.suggestionId)}`}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg p-2 text-green-600 hover:bg-green-50 hover:text-green-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-600"
                              title={`Download: ${r.reviewFilename || 'review'}`}
                              aria-label={`Download review from ${r.name || 'reviewer'}`}
                            >
                              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                              </svg>
                            </a>
                          ) : reviewerDocumentIsPending(r) ? (
                            <span
                              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg p-2 text-gray-400 animate-pulse"
                              title="Review document is being prepared; download will become available automatically."
                              aria-label={`Review document for ${r.name || 'reviewer'} is being prepared`}
                              aria-disabled="true"
                            >
                              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
                              </svg>
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-3 align-top text-center">
                          {/* Secondary magic-link and lifecycle actions. */}
                          <div className="flex w-full items-center justify-center gap-1">
                            {savingTerminalTokens.has(r.suggestionId) && (
                              <span role="status" className="text-xs text-gray-500">Saving…</span>
                            )}
                            <TokenActionsMenu
                              reviewer={r}
                              onRegenerate={() => handleRegenerateToken(r.suggestionId)}
                              onRevoke={() => handleRevokeToken(r.suggestionId)}
                              onRemove={() => handleRemoveReviewer(r)}
                              onStatusChange={(newStatus) => updateStatus(r.suggestionId, newStatus)}
                              statusPending={pendingStatusTokens.has(r.suggestionId)}
                              onTransition={(terminalStatus) => transitionTerminal(r, terminalStatus)}
                              // review_received keeps its closeout action primary-only (no
                              // menu duplicate, per "Refine reviewer follow-up table layout").
                              // complete rows without a next-action button need the menu as
                              // their only edit path, so only they get it wired here.
                              onCloseReview={r.reviewStatus === 'complete'
                                ? () => setCloseoutReviewerId(r.suggestionId)
                                : undefined}
                              degraded={degraded}
                            />
                          </div>
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {mode === 'track' && noResponseHistory.length > 0 && (
        <section
          className="rounded-xl border border-slate-200 bg-slate-50 p-4"
          aria-labelledby="no-response-history-heading"
          data-testid="no-response-history"
        >
          <h2 id="no-response-history-heading" className="text-sm font-semibold text-slate-800">
            No-response history ({noResponseHistory.length})
          </h2>
          <p className="mt-1 text-xs text-slate-600">
            History-only records. These engagements are not part of reviewer status counts or available actions.
          </p>
          <ul className="mt-3 space-y-1.5">
            {noResponseHistory.map((r) => (
              <li key={r.suggestionId} className="flex items-center justify-between gap-3 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm">
                <span className="min-w-0 truncate font-medium text-gray-900">{r.name || 'Unnamed reviewer'}</span>
                <button
                  type="button"
                  onClick={() => setActivityDrawerId(r.suggestionId)}
                  className="shrink-0 text-blue-700 hover:text-blue-900 hover:underline"
                  aria-label={`View activity history for ${r.name || 'reviewer'}`}
                >
                  History
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Read-only, so it renders regardless of the canManage UI gate. */}
      {reply && canManage && !previewReadOnly && !degraded && (
        <RespondReminderModal key={reply.suggestionId} requestId={proposal.proposalId} candidate={reply}
          onClose={() => setReplyId(null)} onSent={onRefresh} onStale={onRefresh} />
      )}

      {activityReviewer && (
        <ReviewerActivityDrawer
          reviewer={activityReviewer}
          onClose={() => setActivityDrawerId(null)}
        />
      )}

      {closeoutReviewer && (
        <ReviewerCloseoutModal
          isOpen
          reviewer={closeoutReviewer}
          proposal={proposal}
          requestId={proposal?.proposalId}
          canManage={canManage}
          previewReadOnly={previewReadOnly}
          onClose={() => setCloseoutReviewerId(null)}
          onSaved={() => (onRefresh ? onRefresh() : undefined)}
        />
      )}

      {withdrawalReviewer && (
        <StaffWithdrawalModal
          reviewer={withdrawalReviewer}
          onClose={closeWithdrawalDialog}
          onConfirm={(payload) => {
            const dialog = withdrawalDialogRef.current;
            // Consent belongs to the context the dialog opened in.
            const current = Boolean(dialog?.valid) && dialog.epoch === statusContextRef.current.epoch;
            closeWithdrawalDialog();
            if (current) transitionTerminal(withdrawalReviewer, 'withdrew', payload);
          }}
        />
      )}

      {acceptedReleaseReviewer && (
        <AcceptedReviewerReleaseModal
          reviewer={acceptedReleaseReviewer}
          requestId={proposal?.proposalId}
          onClose={() => setAcceptedReleaseReviewerId(null)}
          onRelease={(payload) => releaseAcceptedReviewer(acceptedReleaseReviewer, payload)}
        />
      )}

      {/* Modals */}
      {canManage && (
        <>
          <ReleaseMaterialsModal
            isOpen={releaseModalOpen}
            onClose={() => setReleaseModalOpen(false)}
            reviewers={selectedList}
            proposalTitle={proposal.proposalTitle}
            // Stage 6B3c: by-VALUE key over the proposal fields the rendered
            // draft body embeds (see proposalKeyFor above) — never the
            // proposal object itself, which this call site rebuilds fresh
            // every render.
            proposalKey={proposalKeyFor(proposal)}
            requestId={proposal?.proposalId}
            settings={{
              ...settings,
              reviewDueDate: proposal.reviewDeadline,
            }}
            // Deliberate ref read during render (Stage 6B3 D4): the modal's
            // session effect needs the LATEST committed cause at the moment
            // this transition commits, not a value captured a render early
            // via useState (which would itself need an extra commit and could
            // race the very membership change it's meant to validate). The
            // ref only carries plain data and never affects this component's
            // own render output.
            // eslint-disable-next-line react-hooks/refs
            membershipCause={selectionCauseRef.current}
            degraded={degraded}
            onEmailsSent={(cause) => {
              // Tag the clear synchronously BEFORE it commits — see
              // selectionCauseRef's declaration above and the modal's own
              // session-effect consumption of this exact prop.
              selectionCauseRef.current = cause;
              setSelectedReviewers(new Set());
              if (onRefresh) onRefresh();
            }}
          />
        </>
      )}
    </div>
  );
}
