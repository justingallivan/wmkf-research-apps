import { useEffect, useState } from 'react';
import { Button } from '../Layout';

export default function DecisionSaveLine({ part, dirty, busy, canSubmit, onDiscard, saved, children }) {
  const [recent, setRecent] = useState(false);
  useEffect(() => {
    setRecent(Boolean(saved));
    if (!saved) return;
    const timer = setTimeout(() => setRecent(false), 10000);
    return () => clearTimeout(timer);
  }, [saved]);

  return <div className="flex h-10 flex-nowrap items-center gap-2 text-sm text-gray-700">
    <span role="status" aria-live="polite" className="min-w-0">
      {dirty ? (busy ? 'Saving…' : 'Unsaved changes') : recent && saved ? 'Saved just now' : children}
    </span>
    {dirty && <>
      <Button type="submit" size="sm" aria-label={`Save ${part}`} disabled={busy || !canSubmit}>Save</Button>
      <Button type="button" variant="link" disabled={busy} onClick={onDiscard}>Discard</Button>
    </>}
  </div>;
}
