import { useEffect } from 'react';
import { reportDraft } from './useRequestLeaveGuard';

export default function useDistributionUnsavedChanges(dirty, recovery = false, preferencePending = false) {
  useEffect(() => {
    const message = recovery
      ? 'Leaving loses the local retry state for this email. Reconcile the original email before sending another. Leave this page?'
      : preferencePending
        ? 'Leaving discards unsaved email edits and local default results. A default wording change is pending or unconfirmed and may already be saved. Leave this page? Reload defaults before another change.'
        : 'Discard your unsaved email changes?';
    reportDraft('distribution', dirty, message, recovery ? 2 : preferencePending ? 1 : 0,
      destination => !destination.phaseLinkPending && destination.activeTab === 'staff-deliberations');
    return () => reportDraft('distribution', false);
  }, [dirty, recovery, preferencePending]);
}
