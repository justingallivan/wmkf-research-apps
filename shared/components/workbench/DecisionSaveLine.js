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

export default function DecisionSaveLine({ part, dirty, busy, canSubmit, onDiscard, saved, saveLabel = 'Save', children }) {
  return <div className="flex h-10 flex-nowrap items-center gap-2 text-sm text-gray-700">
    <span role="status" aria-live="polite" className="min-w-0">
      {dirty ? (busy ? 'Saving…' : 'Unsaved changes') : saved ? <RecentSave>{children}</RecentSave> : children}
    </span>
    {dirty && <>
      <Button type="submit" size="sm" aria-label={`Save ${part}`} disabled={busy || !canSubmit}>{saveLabel}</Button>
      <Button type="button" variant="link" disabled={busy} onClick={onDiscard}>Discard</Button>
    </>}
  </div>;
}
