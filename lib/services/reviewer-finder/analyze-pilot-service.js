/**
 * Peer Review pilot admission for /api/reviewer-finder/analyze.
 *
 * Returns the server-selected proposal revision when the caller is the
 * enrolled staff session on an ordinary J27 request, otherwise null.
 * Call inside a DAL context.
 */

import { actorRefFromSession } from '../../utils/actor-ref';
import { getById } from '../../dataverse/adapters/grant-request';
import { pilotHost, pilotLayout } from '../workbench/peer-review-pilot';
import { resolvePhaseAdmission } from '../workbench/phase-admission';
import { reviewerProposalRevision } from './load-proposal-service';

// A browser can opt out. Only the enrolled staff session, ordinary J27
// request and server-selected proposal can opt in.
export async function pilotRevision(access, requestId, cycleCode, blobUrl) {
  const actor = actorRefFromSession(access.session);
  if (!access.profileId || access.session?.user?.profileId !== access.profileId
    || access.session.authBypassed || cycleCode !== 'J27' || !pilotHost(actor, requestId)) return null;
  try {
    const row = await getById(requestId, { select: 'akoya_requestid,wmkf_istestrequest,wmkf_testcreationrunid' });
    if (row?.akoya_requestid?.toLowerCase() !== requestId.toLowerCase()
      || !pilotLayout(actor, row, cycleCode, await resolvePhaseAdmission({ requestId, cycleCode }))) return null;
    return await reviewerProposalRevision(requestId, { blobUrl });
  } catch {
    // Standard analysis remains available when the pilot cannot be verified.
    return null;
  }
}
