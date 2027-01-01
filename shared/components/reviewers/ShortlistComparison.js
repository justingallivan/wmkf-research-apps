import { useCallback, useRef, useState } from 'react';
import ReviewerPanelPlan, { PanelNote, ReadOnlyEvidence } from './ReviewerPanelPlan';
import ScientificEvidence, { FindLinkStatus } from './ScientificEvidence';
import { Bookmark, Check, Mail, FileCheck, SquareCheck, Clock, MailWarning } from 'lucide-react';
import { MODE_WORK_REMAINING } from './reviewer-modes';

// The candidate endpoint supplies canRemove from isCandidateOnlyRow. A false
// value can mean a historical outcome even when the invitation flag is absent.
export function isShortlisted(c) {
  return c.canRemove === true && !c.invited && !c.emailSentAt && !c.accepted
    && !c.declined && !c.responseType && !c.reviewReceivedAt;
}

// Advise-only (owner decision 2026-12-29): only a missing address or an address
// conflict holds a reviewer back. An address that has not been checked can be
// selected and invited; Verify stays available for it as an optional step.
export function needsVerification(c) {
  return !c.email?.trim() || c.addressAction === 'blocked';
}

export function addressUnchecked(c) {
  return Boolean(c.email?.trim()) && c.addressAction != null
    && c.addressAction !== 'ready' && c.addressAction !== 'blocked';
}

export function isAwaitingAnswer(c) {
  return Boolean(c?.invited && !c.invitationRevoked && !c.reviewReceivedAt && !c.accepted && !c.declined && !c.responseType);
}

export function shortlistGroups(candidates, reviewers) {
  const open = new Set(reviewers
    .filter(r => r.lifecycleValid === true && !r.reviewReceivedAt && !r.endedAt
      && MODE_WORK_REMAINING.track.includes(r.reviewStatus))
    .map(r => r.suggestionId));
  const groups = { saved: [], contact: [], active: [], pending: [], other: [] };
  for (const c of candidates) {
    if (isShortlisted(c)) groups[needsVerification(c) ? 'contact' : 'saved'].push(c);
    else if (c.accepted && !c.declined && open.has(c.suggestionId)) groups.active.push(c);
    else if (isAwaitingAnswer(c)) groups.pending.push(c);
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

const stages = ['Saved', 'Invited', 'Accepted', 'Received'];

function ReviewerTracker({ candidate: c, state }) {
  // Staff can enter a report without recording the invitation or acceptance.
  // Temporary batch selection never advances the saved stage.
  const reached = [true, Boolean(c.invited || c.emailSentAt),
    Boolean(c.accepted || c.responseType === 'accepted'), state === 'received'];
  const current = reached.lastIndexOf(true);
  return (
    <ol aria-label={`Review progress for ${c.name}`} className="-mx-3 my-3 flex text-center text-[11px] sm:text-xs">
      {stages.map((label, i) => {
        const here = i === current;
        const received = here && i === 3;
        const done = reached[i] && !here;
        return (
          <li key={label} className="relative flex-1" aria-current={here ? 'step' : undefined}>
            {i < 3 && (
              <span aria-hidden="true" className={`absolute left-[calc(50%+10px)] right-[calc(-50%+10px)] top-1.5 h-0.5 ${done && reached[i + 1] ? 'bg-slate-600' : 'bg-gray-300'}`} />
            )}
            <span aria-hidden="true" className={`mx-auto mb-1 flex h-3.5 w-3.5 items-center justify-center rounded-full ${received
              ? 'bg-emerald-700' : done ? 'bg-slate-600' : here ? 'border-[3px] border-blue-600 bg-white' : 'border-2 border-gray-300 bg-white'}`}>
              {(done || received) && <Check className="h-2.5 w-2.5 text-white" strokeWidth={3.5} />}
            </span>
            <span className={received ? 'font-semibold text-emerald-800' : here ? 'font-semibold text-blue-800' : 'text-gray-600'}>
              {label}
              {!here && <span className="sr-only">{done ? ' (completed)' : ' (not recorded)'}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

const appearance = {
  pending: { label: 'Awaiting reply', Icon: Mail, card: 'border-gray-300 bg-white', ink: 'text-blue-800' },
  received: { label: 'Report received', Icon: FileCheck, card: 'border-gray-300 bg-white', ink: 'text-emerald-800' },
  active: { label: 'Review owed', Icon: Clock, card: 'border-gray-300 bg-white', ink: 'text-blue-800' },
  selected: { label: 'Selected for invitation', Icon: SquareCheck, card: 'border-blue-600 bg-white outline outline-1 outline-blue-600', ink: 'text-blue-800' },
  reserve: { label: 'In reserve', Icon: Bookmark, card: 'border-gray-300 bg-white', ink: 'text-gray-600' },
  contact: { label: 'Needs email', Icon: MailWarning, card: 'border-amber-400 bg-amber-50 text-amber-950 [&_.text-gray-600]:text-amber-900', ink: 'text-amber-900' },
};

export default function ShortlistComparison({ requestId, coverage, groups, receivedCandidates, batch, clear, toggle, editContact, disabled, firstRound, incomplete, deliveryPending, heldRows = [], reviewDrafts, focusReserves = false, pilot = false }) {
  const picked = new Set(batch.map(c => c.suggestionId));
  const reserves = groups.saved.filter(c => !picked.has(c.suggestionId));
  // Keep keyboard focus and visual order stable when someone joins or leaves the batch.
  const reports = receivedCandidates.filter(c => Number.isFinite(Date.parse(c.reviewReceivedAt)));
  const rows = [...groups.active, ...groups.saved, ...groups.pending, ...reports, ...groups.contact];
  const [changes, setChanges] = useState(0);
  const roster = [...rows, ...(groups.other || [])];
  const anchor = requestId && roster.find(c =>
    c.showScientificEvidence && (c.isSyntheticReviewer || c.pilotReviewer) && c.potentialReviewerId);
  // Keep the editor's DOM only while its exact authorized person remains present.
  // Roster changes take effect as soon as the editor finishes. Never cache the form.
  const interrupted = useRef(null);
  const onDragInterrupted = useCallback(() => {
    const node = interrupted.current;
    if (node) {
      node.textContent = 'The shortlist changed. Move canceled. Check the refreshed reserve order.';
      node.focus();
    }
  }, []);
  const [pinned, setPinned] = useState(null);
  const allRows = [...roster, ...heldRows];
  const rosterKey = JSON.stringify([requestId, changes, roster.map(c => [
    c.suggestionId, c.potentialReviewerId, c.invited, c.accepted, c.declined, c.responseType, c.reviewReceivedAt,
    c.invitationRevoked, c.addressAction, c.email, c.name])]);
  const keep = pinned && pinned.requestId === requestId && allRows.find(c =>
    c.showScientificEvidence && (c.isSyntheticReviewer || c.pilotReviewer) && c.suggestionId === pinned.id
    && c.potentialReviewerId === pinned.reviewerId && c.name === pinned.name);
  const activeKey = keep ? pinned.key : rosterKey;
  const panelAnchor = keep || anchor;
  return (
    <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 text-sm text-gray-700">
      {!pilot && <p>{firstRound
        ? 'A typical first round invites five people for three reviews.'
        : !incomplete
          ? coverage
          : 'Check current commitments before choosing additional reviewers.'}
        {batch.length > 0 && ' Leaving Invite clears the batch, but keeps the shortlist.'}
      </p>}
      {deliveryPending && !keep && <ReadOnlyEvidence roster={allRows} requestId={requestId} />}
      {deliveryPending && <p>Resolve pending delivery before reviewing the panel plan.</p>}
      {focusReserves && !panelAnchor && !deliveryPending && <p>Reserve rankings unavailable. Review the saved shortlist.</p>}
      {pilot && <p role="status" tabIndex={-1} ref={interrupted} className="empty:hidden" />}
      {panelAnchor && (!deliveryPending || keep) && <ReviewerPanelPlan
        pilot={pilot} onDragInterrupted={onDragInterrupted} focusReserves={focusReserves} editContact={editContact} key={activeKey} rosterKey={activeKey} onPin={setPinned} suspended={!!keep && (deliveryPending || activeKey !== rosterKey)}
        roster={allRows} saved={groups.saved} reviewDrafts={reviewDrafts} disabled={disabled || incomplete || deliveryPending}
        target={{ requestId, suggestionId: panelAnchor.suggestionId, reviewerId: panelAnchor.potentialReviewerId }} />}
      {incomplete && <p className="text-amber-800">Commitments may be incomplete. Check Track before preparing replacements.</p>}
      {batch.length > 0 && <div className="w-full border-y border-gray-200 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong aria-live="polite">{batch.length} selected for this invitation</strong>
          <button type="button" className="text-blue-800 underline" onClick={clear}>Clear batch</button>
        </div>
        <ul className="mt-1 [overflow-wrap:anywhere]">
          {batch.map(c => <li key={c.suggestionId}>{c.name} · {c.email}</li>)}
        </ul>
        {reserves.length > 0 && <p className="mt-2 text-xs [overflow-wrap:anywhere]">{anchor ? 'Outside this batch' : 'In reserve'} · {reserves.map(c => c.name).join(', ')}</p>}
      </div>}
      {!pilot && anchor && reviewDrafts !== undefined && <h3 className="mt-4 w-full font-semibold">Contact checks, manual batches and follow-up</h3>}
      {!pilot && rows.length > 0 && (
        <details className="min-w-0 open:w-full">
          <summary className="cursor-pointer font-medium text-blue-800">Compare expertise and sources</summary>
          <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {rows.map(c => {
              const selected = picked.has(c.suggestionId);
              const state = reports.includes(c) ? 'received' : groups.pending.includes(c) ? 'pending'
                : groups.active.includes(c) ? 'active' : groups.contact.includes(c) ? 'contact'
                : selected ? 'selected' : 'reserve';
              const { label, Icon, card, ink } = appearance[state];
              return (
                <div key={c.suggestionId} className={`flex min-w-0 flex-col rounded-lg border p-4 [overflow-wrap:anywhere] ${card}`}>
                  <p className={`flex items-center gap-2 text-sm font-semibold ${ink}`}>
                    <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />{state === 'contact' && c.email?.trim() ? 'Needs verification' : anchor && state === 'reserve' ? 'Saved' : label}
                  </p>
                  <h4 className="mt-2 text-base font-semibold text-gray-900">{c.name}</h4>
                  <p className="text-sm text-gray-600">{c.affiliation}</p>
                  <ReviewerTracker candidate={c} state={state} />
                  {reviewDrafts === undefined && requestId && c.applicantRecommended && c.showScientificEvidence && (c.isSyntheticReviewer || c.pilotReviewer) && c.potentialReviewerId &&
                    <FindLinkStatus key={['link', requestId, c.suggestionId, c.potentialReviewerId].join(':')}
                      requestId={requestId} suggestionId={c.suggestionId} reviewerId={c.potentialReviewerId} />}
                  {reviewDrafts === undefined && requestId && c.showScientificEvidence && (c.isSyntheticReviewer || c.pilotReviewer) && c.potentialReviewerId && (
                    <ScientificEvidence onChange={() => setChanges(n => n + 1)} key={[requestId, c.suggestionId, c.potentialReviewerId].join(':')}
                      target={{ requestId, suggestionId: c.suggestionId, reviewerId: c.potentialReviewerId }}
                      disabled={disabled} />
                  )}
                  {c.pilotReviewer ? <PanelNote candidate={c} /> : <>
                    <p>{typeof c.keywords === 'string' && c.keywords.trim()
                      ? 'Researcher keywords · ' + c.keywords : 'No saved expertise keywords'}</p>
                    {c.reasoning && <p className="mt-2 text-sm">Selection note · {c.reasoning}</p>}
                  </>}
                  <p className="mt-1 text-xs text-gray-600">Source · {source(c)}</p>
                  <div className="mt-auto pt-3">
                    {state === 'received' ? (
                      <p className="py-1.5 text-sm text-gray-600">Read report in Reports</p>
                    ) : state === 'pending' ? (
                      <p className="py-1.5 text-sm text-gray-600">Check response in Track</p>
                    ) : state === 'active' ? (
                      <p className="py-1.5 text-sm text-gray-600">Follow up in Track</p>
                    ) : state === 'contact' ? (
                      <button type="button" disabled={disabled} onClick={() => editContact(c)}
                        aria-label={`Verify contact for ${c.name}`}
                        className="rounded-md border border-amber-600 bg-white px-3 py-1.5 font-medium text-amber-900 disabled:opacity-50">
                        Verify contact
                      </button>
                    ) : (
                      <button type="button" aria-label={`Include ${c.name} in batch`} aria-pressed={selected}
                        className={selected ? 'py-1.5 text-blue-800 underline disabled:opacity-50'
                          : 'rounded-md border border-gray-400 px-3 py-1.5 font-medium text-gray-900 hover:bg-gray-50 disabled:opacity-50'}
                        disabled={disabled} onClick={() => toggle(c)}>
                        {selected ? anchor ? 'Remove from batch' : 'Return to reserve' : 'Include in batch'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}
