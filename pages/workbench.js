/**
 * Request Workbench — the single-page shell (see
 * shared/components/workbench/WorkbenchShell.js). The URL carries the view,
 * Grant Program, cycle, and per-view filters so back navigation and shared
 * links land on exactly what the PD saw.
 */

import { useSession } from 'next-auth/react';
import RequireAppAccess from '../shared/components/RequireAppAccess';
import { WorkbenchShell } from '../shared/components/workbench/WorkbenchShell';
import { j27IntegrityTarget } from '../lib/utils/j27-integrity-readiness';
import { resolvePreviewReadOnly } from '../lib/services/workbench/preview-read-only';
import { workbenchPhaseReleaseAdmitted } from '../lib/utils/workbench-phase-release';
import { requestLayoutMode } from '../lib/utils/workbench-request-layout';
import { useAppAccess } from '../shared/context/AppAccessContext';
import { useRequestLayout } from '../shared/components/workbench/request-layout';

export async function getServerSideProps() {
  return { props: {
    previewReadOnly: resolvePreviewReadOnly(),
    j27IntegrityEnabled: Boolean(j27IntegrityTarget()),
    phaseRelease: workbenchPhaseReleaseAdmitted(),
    requestLayout: requestLayoutMode(),
  } };
}

export default function WorkbenchGuard({ requestLayout = 'off', ...props }) {
  const { data: session } = useSession();
  // Layout v2 PR 4: the request page's switch and per-browser choice decide where a row opens.
  const { isSuperuser, isLoading: accessLoading } = useAppAccess();
  const layoutV2 = useRequestLayout(requestLayout, { isSuperuser, accessLoading }).v2;
  return (
    <RequireAppAccess appKey="reviewers">
      <WorkbenchShell {...props} layoutV2={layoutV2} viewerProfileId={session?.user?.profileId ?? null} />
    </RequireAppAccess>
  );
}
