import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

// Read-only display of selected receipts and live commitments. Neither the
// stage nor the token/synthesis state can be inferred from these counts.
const TARGET = 3;
const slots = {
  received: { label: 'Received', mark: '✓', style: 'bg-emerald-700 text-white' },
  outstanding: { label: 'Accepted', mark: '●', style: 'border border-blue-400 bg-blue-100 text-blue-800' },
  open: { label: 'Open slot', mark: '', style: 'border border-dashed border-gray-500' },
};

function Slot({ kind }) {
  const { mark, style } = slots[kind];
  return <span aria-hidden="true" className={`inline-flex h-4 w-6 items-center justify-center rounded text-xs font-bold ${style}`}>{mark}</span>;
}

export function ReviewProgressKey() {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-gray-700">
      <strong>Review target: {TARGET}</strong>
      {Object.entries(slots).map(([kind, slot]) => (
        <span key={kind} className="inline-flex items-center gap-1.5"><Slot kind={kind} />{slot.label}</span>
      ))}
    </div>
  );
}

const messages = {
  overdue: 'Review overdue',
  reply_overdue: 'Reply overdue',
  extra_reply_overdue: 'Extra reply overdue',
  owed: 'Target met. Another report is still owed.',
  blocking: 'Check open invitation. It blocks synthesis.',
  awaiting: 'Awaiting reply',
  unavailable: 'Follow-up details unavailable',
};

function FollowUp({ signals, requestNumber, retry, trackHref, children }) {
  const [open, setOpen] = useState(false);
  const root = useRef(null);
  const button = useRef(null);
  useEffect(() => {
    if (!open) return;
    function outside(event) {
      if (!root.current?.contains(event.target)) setOpen(false);
    }
    function escape(event) {
      if (event.key !== 'Escape') return;
      if (root.current?.contains(document.activeElement)) button.current?.focus();
      setOpen(false);
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);

  const urgent = signals.some(key => ['overdue', 'reply_overdue', 'extra_reply_overdue', 'owed', 'blocking'].includes(key));
  return (
    <div ref={root} className="relative grid grid-cols-[auto_1fr] lg:grid-cols-[1fr_auto] text-xs w-60 max-w-full lg:ml-auto"
      onMouseLeave={() => { if (!root.current.contains(document.activeElement)) setOpen(false); }}
      onBlur={event => { if (!root.current.contains(event.relatedTarget)) setOpen(false); }}>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
      <button type="button" ref={button} onMouseEnter={() => setOpen(true)} aria-expanded={open} aria-label={`Follow-up for #${requestNumber}`}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        className="flex h-9 w-7 items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-blue-700">
        <span className={`w-5 rounded-full py-0.5 font-bold ${urgent ? 'bg-amber-100 text-amber-900' : 'bg-blue-50 text-blue-800'}`}>
          {urgent ? '!' : 'i'}
        </span>
      </button>
      {open && (
        <div role="status" className="col-span-2 z-10 space-y-1 rounded border bg-white p-2 text-gray-800 shadow">
          {signals.map(key => <p key={key}>{messages[key]}</p>)}
          {trackHref && urgent && <Link data-review-action="track" href={trackHref} className="font-medium text-blue-800 underline">Open Track</Link>}
          {signals.includes('unavailable') && retry && <button type="button" className="underline" onClick={retry}>Retry</button>}
        </div>
      )}
    </div>
  );
}

export function J27ReviewProgress({ reviewers, requestNumber, signals, retry, reportsHref, trackHref }) {
  const { received, outstanding, completed, candidates, progress, needed } = reviewers || {};
  const { pending, declined, released, uninvited } = progress || {};
  const counts = [received, outstanding, completed, candidates, pending, declined, released, uninvited];
  if (needed !== TARGET || !counts.every(n => Number.isSafeInteger(n) && n >= 0)
    || received + outstanding > candidates || completed > received) {
    return <span className="text-xs text-gray-600">Review progress unavailable</span>;
  }

  const open = Math.max(0, TARGET - received - outstanding);
  const summary = `${received} received, ${outstanding} awaiting report, ${open} open`;
  const progressDetails = (
    <>
      {reportsHref && received > 0 && (
        <Link data-review-action="reports" href={reportsHref} aria-label={`Read reviews for #${requestNumber}`}
          className="relative inline-flex min-h-9 items-center text-sm font-semibold text-blue-800 underline">Read reviews</Link>
      )}
      <details className="relative w-fit text-xs text-gray-700 lg:ml-auto">
        <summary
          aria-label={`Review progress for #${requestNumber}: ${summary}`}
          className="flex min-h-9 cursor-pointer lg:justify-end list-none items-center gap-1 rounded px-1 hover:bg-gray-100 focus-visible:ring-2 focus-visible:ring-blue-700"
        >
          {Array.from({ length: TARGET }, (_, i) => (
            <Slot key={i} kind={i < received ? 'received' : i < received + outstanding ? 'outstanding' : 'open'} />
          ))}
          <span aria-hidden="true" className="ml-1 text-gray-600">▾</span>
        </summary>
        <div className="max-w-60 space-y-1 py-1 lg:text-right">
          <p>{summary}</p>
          {pending > 0 && <p>{pending} awaiting reply</p>}
          {uninvited > 0 && <p>{uninvited} not invited</p>}
          {(declined > 0 || released > 0) && <p>{declined} declined · {released} ended</p>}
          {received > 0 && <p>{completed} of {received} closed out</p>}
        </div>
      </details>
    </>
  );
  if (!signals?.length) return <div className="flex flex-wrap items-center gap-2 lg:pr-7">{progressDetails}</div>;
  return (
    <FollowUp trackHref={trackHref} signals={signals} requestNumber={requestNumber} retry={retry}>
      {progressDetails}
    </FollowUp>
  );
}
