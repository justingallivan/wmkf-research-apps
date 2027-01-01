import { useState } from 'react';
import { synthesisStatus } from './synthesisStatus';
import Link from 'next/link';
import ReleaseEmailModal from './ReleaseEmailModal';
import { deliveryState } from './invitation-delivery';
import { isAwaitingAnswer, isShortlisted, needsVerification } from './ShortlistComparison';
import { MODE_WORK_REMAINING } from './reviewer-modes';
import { reviewerReplyBy } from '../../../lib/utils/reviewer-reply-by';
import { currentYmdInTimeZone, isYmd } from '../../../lib/utils/date-ymd';

export function followUpRoster(reviewers, pending, today, respondOffsetDays) {
  const reviewToday = today ?? new Date().toISOString().slice(0, 10);
  const replyToday = today ?? currentYmdInTimeZone();
  const known = new Set(reviewers.map(r => r.suggestionId));
  const rows = reviewers.map(reviewer => {
    const open = reviewer.lifecycleValid !== false && !reviewer.submitted && !reviewer.reviewReceivedAt && !reviewer.endedAt
      && MODE_WORK_REMAINING.track.includes(reviewer.reviewStatus);
    const missing = open && !isYmd(reviewer.effectiveReviewDeadline);
    const overdue = open && !missing && reviewer.effectiveReviewDeadline < reviewToday;
    return { reviewer, overdue, missing, rank: overdue ? 0 : missing ? 1 : open ? 3 : 4 };
  });
  for (const reviewer of pending) {
    if (!reviewer.suggestionId || known.has(reviewer.suggestionId) || !isAwaitingAnswer(reviewer)) continue;
    known.add(reviewer.suggestionId);
    const replyBy = reviewerReplyBy(reviewer.emailSentAt, respondOffsetDays);
    const overdue = Boolean(replyBy && replyBy < replyToday);
    rows.push({ reviewer, pending: true, replyBy, overdue, rank: overdue ? 0 : 2 });
  }
  return rows.sort((a, b) => a.rank - b.rank);
}

export function FollowUpSummary({ rows }) {
  const received = rows.filter(row => row.reviewer.reviewReceivedAt).length;
  const pending = rows.filter(row => row.pending).length;
  const owed = rows.filter(row => !row.pending && row.rank < 4).length;
  return <span>{received} received · {owed} outstanding · {pending} awaiting reply</span>;
}

export function PendingReplyRow({ reviewer, targetRef, replyBy, overdue, history, remind, manage, selection, action, more, disabled }) {
  const last = reviewer.respondReminderSentAt || reviewer.emailSentAt;
  return (
    <tr ref={targetRef} tabIndex={targetRef ? -1 : undefined} className="scroll-mt-24 text-sm hover:bg-gray-50 focus:bg-amber-50 focus:outline-blue-800">
      {selection && <td />}
      <td className="px-4 py-3 align-top max-lg:w-[90%]">
        <button type="button" className="break-words text-left font-medium text-blue-800 hover:underline" onClick={history}>
          {reviewer.name || 'Unnamed reviewer'}
        </button>
        <p className="break-words text-xs text-gray-600">{reviewer.affiliation}</p>
        <p className="break-all text-xs text-gray-600">{reviewer.email}</p>
      </td>
      <td className={overdue ? 'px-4 py-3 align-top font-semibold text-amber-900' : 'px-4 py-3 align-top text-blue-800'}>
        {overdue ? 'Reply overdue' : 'Awaiting reply'}
      </td>
      <td className="px-4 py-3 align-top text-xs text-gray-600">
        {replyBy ? <time dateTime={replyBy}>{overdue ? 'Due' : 'Reply by'} {new Date(replyBy).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}</time> : 'Reply date unavailable'}
      </td>
      <td className="px-4 py-3 align-top text-xs text-gray-600 max-lg:w-full max-lg:flex max-lg:gap-1">
        {reviewer.respondReminderSentAt ? 'Reminder recorded' : 'Invited'}
        {last && Number.isFinite(Date.parse(last)) && <p>{new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</p>}
      </td>
      {action && <td className="px-4 py-3 align-top">
        {remind && <button type="button" disabled={disabled} className="min-h-9 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-semibold text-gray-700 disabled:opacity-50" onClick={remind}>Request reply</button>}
      </td>}
      {more && <td colSpan={2} className="px-2 py-3 align-top">
        {manage && <button type="button" onClick={manage} className="text-left text-blue-800 underline">Manage in Invite</button>}
      </td>}
    </tr>
  );
}

// Keep report access independent of automatic synthesis eligibility.
export function TrackDecisions({ requestId, proposal, pending, candidates, removed, unavailable, candidatesUnavailable,
  reportsHref, canEdit, onRefresh, onInvite, onFind }) {
  const [releaseIds, setReleaseIds] = useState(null);
  const current = !unavailable && (!proposal || proposal.proposalId?.toLowerCase() === requestId?.toLowerCase());
  const reviewers = proposal?.reviewers || [];
  const rows = followUpRoster(reviewers, pending, undefined, proposal?.respondOffsetDays);
  const received = reviewers.filter(r => Number.isFinite(Date.parse(r.reviewReceivedAt))).length;
  const outstanding = rows.filter(row => !row.pending && row.rank < 4).length;
  const state = proposal?.reviewSynthesisState;
  const blockers = current && state?.ready === false && received > 0 && !state.current && !['queued', 'running'].includes(state.status)
    ? (state.blockers || []).filter(b => b.reason === 'active_invitation') : [];
  const decline = current && !candidatesUnavailable && [...candidates, ...removed].some(c => c.declined || c.responseType === 'declined');
  const complete = received > 0 && !outstanding && !rows.some(row => row.pending) && state?.ready === true;
  const viewReserves = !complete && decline && canEdit && candidates.some(c => isShortlisted(c) && !needsVerification(c) && !deliveryState(requestId, c.suggestionId));
  const waiting = rows.filter(row => row.pending).length;
  return (
    <>
      {current && (received > 0 || viewReserves || (decline && canEdit && onFind)) && (
        <section aria-label="Review next steps" className="space-y-2 text-sm text-gray-800">
          {received > 0 && (
            <Link className="inline-flex min-h-10 items-center rounded-lg bg-gray-900 px-4 font-semibold text-white hover:bg-gray-800"
              href={reportsHref}>Read reviews</Link>
          )}
          {received > 0 && <p role="status">{state
            ? synthesisStatus(state, proposal.reviewSynthesis, false, true)
            : 'Check synthesis status in Reviews.'}</p>}
          {blockers.map(b => {
            const open = !candidatesUnavailable && !b.accepted && rows.find(row => row.pending && row.reviewer.suggestionId === b.suggestionId);
            return (
              <div key={b.suggestionId} className="flex flex-wrap items-center gap-2 border-l-2 border-amber-500 pl-3">
                <span>Automatic synthesis is waiting on {b.name || 'a reviewer'}{open ? ' to reply' : ''}.</span>
                {canEdit && open && (
                  <button type="button" className="min-h-9 font-medium text-blue-800 underline"
                    onClick={() => setReleaseIds([b.suggestionId])}>Review release options</button>
                )}
              </div>
            );
          })}
          {!complete && decline && canEdit && <p className={received + outstanding < 3 ? 'text-amber-900' : 'text-slate-700'}>
            Reviewer declined · {received} received · {outstanding} accepted and outstanding · {waiting} awaiting reply.
          </p>}
          {!complete && decline && canEdit && !viewReserves && onFind && <button type="button" className="text-blue-800 underline"
            onClick={onFind}>Find another reviewer</button>}
          {viewReserves && (
            <button type="button" className="block min-h-9 font-medium text-blue-800 underline" onClick={onInvite}>
              View reserve order
            </button>
          )}
        </section>
      )}
      {releaseIds && canEdit && (
        <ReleaseEmailModal requestId={requestId} suggestionIds={releaseIds} reviewers={pending}
          onClose={() => setReleaseIds(null)} onReleased={() => onRefresh()} />
      )}
    </>
  );
}
