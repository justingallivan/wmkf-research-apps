import { MODE_WORK_REMAINING } from './reviewer-modes';

// The candidate endpoint supplies canRemove from isCandidateOnlyRow. A false
// value can mean a historical outcome even when the invitation flag is absent.
export function isShortlisted(c) {
  return c.canRemove === true && !c.invited && !c.emailSentAt && !c.accepted
    && !c.declined && !c.responseType && !c.reviewReceivedAt;
}

export function shortlistGroups(candidates, reviewers) {
  const open = new Set(reviewers
    .filter(r => r.lifecycleValid === true && !r.reviewReceivedAt && !r.endedAt
      && MODE_WORK_REMAINING.track.includes(r.reviewStatus))
    .map(r => r.suggestionId));
  const groups = { saved: [], contact: [], active: [], pending: [], other: [] };
  for (const c of candidates) {
    if (isShortlisted(c)) groups[c.email?.trim() ? 'saved' : 'contact'].push(c);
    else if (c.accepted && !c.declined && open.has(c.suggestionId)) groups.active.push(c);
    else if (c.invited && !c.accepted && !c.declined && !c.responseType) groups.pending.push(c);
    else groups.other.push(c);
  }
  return groups;
}

function source(c) {
  const labels = [];
  if (c.applicantRecommended) labels.push('Applicant suggestion');
  if (c.referredBy) labels.push('Referred by ' + c.referredBy);
  if (c.manualAdded) labels.push('Added by staff');
  if (Array.isArray(c.sources)) {
    labels.push(...c.sources.filter(s => typeof s === 'string' && s && !(c.manualAdded && s === 'staff_manual') && !(c.applicantRecommended && s === 'applicant_suggested')));
  }
  return [...new Set(labels)].join(', ') || 'Source unavailable';
}

export default function ShortlistComparison({ groups, batch, clear, toggle, disabled, firstRound, incomplete }) {
  const picked = new Set(batch.map(c => c.suggestionId));
  const reserves = groups.saved.filter(c => !picked.has(c.suggestionId));
  // Keep keyboard focus and visual order stable when someone joins or leaves the batch.
  const rows = [...groups.active, ...groups.saved, ...groups.contact];
  return (
    <div className="mb-4 space-y-3 text-sm text-gray-700">
      <p>{firstRound
        ? 'A typical first round invites five people for three reviews. Choose who to include.'
        : 'Check current commitments before choosing additional reviewers.'}
        {' '}Unchecked candidates stay saved. Leaving Invite clears the batch.
      </p>
      {incomplete && <p className="text-amber-800">Commitments may be incomplete. Check Track before preparing replacements.</p>}
      <div className="rounded-lg bg-blue-50 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong aria-live="polite">{batch.length} selected for invitation</strong>
          {batch.length > 0 && <button type="button" className="text-blue-800 underline" onClick={clear}>Clear batch</button>}
        </div>
        {batch.length > 0 && <ul className="mt-1 [overflow-wrap:anywhere]">
          {batch.map(c => <li key={c.suggestionId}>{c.name} · {c.email}</li>)}
        </ul>}
        {reserves.length > 0 && <p className="mt-2 text-xs [overflow-wrap:anywhere]">In reserve · {reserves.map(c => c.name).join(', ')}</p>}
      </div>
      {rows.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium text-blue-800">Compare expertise and sources</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map(c => (
              <div key={c.suggestionId} className="min-w-0 rounded-lg border p-3 [overflow-wrap:anywhere]">
                <p className="text-xs font-medium text-blue-800">{groups.active.includes(c) ? 'Review owed'
                  : picked.has(c.suggestionId) ? 'Selected' : groups.contact.includes(c) ? 'Needs contact' : 'In reserve'}</p>
                <h4 className="mt-1 font-semibold text-gray-900">{c.name}</h4>
                <p className="text-xs text-gray-600">{c.affiliation}</p>
                <p className="mt-2">{typeof c.keywords === 'string' && c.keywords.trim()
                  ? 'Researcher keywords · ' + c.keywords : 'No saved expertise keywords'}</p>
                {c.reasoning && <p className="mt-2 text-xs">Selection note · {c.reasoning}</p>}
                <p className="mt-2 text-xs text-gray-600">Source · {source(c)}</p>
                {groups.saved.includes(c) && (
                  <button type="button" className="mt-3 text-blue-800 underline disabled:opacity-50"
                    aria-label={`Include ${c.name} in batch`} aria-pressed={picked.has(c.suggestionId)}
                    disabled={disabled} onClick={() => toggle(c)}>
                    {picked.has(c.suggestionId) ? 'Return to reserve' : 'Include in batch'}
                  </button>
                )}
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
