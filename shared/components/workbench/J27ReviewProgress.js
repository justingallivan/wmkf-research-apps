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

export function J27ReviewProgress({ reviewers, requestNumber }) {
  const { received, outstanding, completed, candidates, progress, needed } = reviewers || {};
  const { pending, declined, released, uninvited } = progress || {};
  const counts = [received, outstanding, completed, candidates, pending, declined, released, uninvited];
  if (needed !== TARGET || !counts.every(n => Number.isSafeInteger(n) && n >= 0)
    || received + outstanding > candidates || completed > received) {
    return <span className="text-xs text-gray-600">Review progress unavailable</span>;
  }

  const open = Math.max(0, TARGET - received - outstanding);
  const summary = `${received} received, ${outstanding} awaiting report, ${open} open`;
  return (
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
  );
}
