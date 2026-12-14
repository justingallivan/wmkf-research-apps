import { MODE_WORK_REMAINING } from './reviewer-modes';
import { isYmd } from '../../../lib/utils/date-ymd';

export function followUpRoster(reviewers, pending, today = new Date().toISOString().slice(0, 10)) {
  const known = new Set(reviewers.map(r => r.suggestionId));
  const rows = reviewers.map(reviewer => {
    const open = reviewer.lifecycleValid !== false && !reviewer.submitted && !reviewer.reviewReceivedAt && !reviewer.endedAt
      && MODE_WORK_REMAINING.track.includes(reviewer.reviewStatus);
    const missing = open && !isYmd(reviewer.effectiveReviewDeadline);
    const overdue = open && !missing && reviewer.effectiveReviewDeadline < today;
    return { reviewer, overdue, missing, rank: overdue ? 0 : missing ? 1 : open ? 3 : 4 };
  });
  for (const reviewer of pending) {
    if (!reviewer.suggestionId || known.has(reviewer.suggestionId) || !reviewer.invited
      || reviewer.accepted || reviewer.responseType || reviewer.declined || reviewer.reviewReceivedAt) continue;
    known.add(reviewer.suggestionId);
    rows.push({ reviewer, pending: true, rank: 2 });
  }
  return rows.sort((a, b) => a.rank - b.rank);
}

export function FollowUpSummary({ rows }) {
  const received = rows.filter(row => row.reviewer.reviewReceivedAt).length;
  const pending = rows.filter(row => row.pending).length;
  const owed = rows.filter(row => !row.pending && row.rank < 4).length;
  return <span>{received} received · {owed} outstanding · {pending} awaiting reply</span>;
}

export function PendingReplyRow({ reviewer, history, remind, manage, selection, action, more, disabled }) {
  const last = reviewer.respondReminderSentAt || reviewer.emailSentAt;
  return (
    <tr className="text-sm hover:bg-gray-50">
      {selection && <td />}
      <td className="px-4 py-3 align-top max-lg:w-[90%]">
        <button type="button" className="break-words text-left font-medium text-blue-800 hover:underline" onClick={history}>
          {reviewer.name || 'Unnamed reviewer'}
        </button>
        <p className="break-words text-xs text-gray-600">{reviewer.affiliation}</p>
        <p className="break-all text-xs text-gray-600">{reviewer.email}</p>
      </td>
      <td className="px-4 py-3 align-top text-blue-800">Awaiting reply</td>
      <td className="px-4 py-3 align-top text-xs text-gray-600">Reply date unavailable</td>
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
