import { useEffect, useState } from 'react';
import { Button } from '../Layout';

function RecentSave({ children }) {
  const [recent, setRecent] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setRecent(false), 10000);
    return () => clearTimeout(timer);
  }, []);
  return recent ? 'Saved just now' : children;
}

// showSave (layout v2 recommendation only): Save stays in view, disabled until there is
// something to save, so the step always shows how it is finished. Discard stays dirty-only.
export default function DecisionSaveLine({ part, dirty, busy, canSubmit, onDiscard, saved, saveLabel = 'Save', showSave = false, children }) {
  return <div className={`flex items-center gap-2 text-sm text-gray-700 ${showSave ? 'min-h-10 flex-wrap [&>button]:whitespace-nowrap' : 'h-10 flex-nowrap'}`}>
    <span role="status" aria-live="polite" className="min-w-0">
      {dirty ? (busy ? 'Saving…' : 'Unsaved changes') : saved ? <RecentSave>{children}</RecentSave> : children}
    </span>
    {(dirty || showSave) && <Button type="submit" size="sm" aria-label={`Save ${part}`} disabled={busy || !canSubmit || !dirty}>{saveLabel}</Button>}
    {dirty && <Button type="button" variant="link" disabled={busy} onClick={onDiscard}>Discard</Button>}
  </div>;
}
