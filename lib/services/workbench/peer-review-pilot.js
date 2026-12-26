/** Server-only J27 staff admission. A pair never grants a role or replaces phase admission. */
import { classifyDeployment, classifyTarget } from '../../dataverse/core/interlock';
import { isGuid } from '../../utils/guid';
import { classifyTestRequestSnapshot } from '../test-requests/isolation';

export function pilotHost(actor, request) {
  const raw = process.env.J27_PEER_REVIEW_PILOT;
  if (!raw || !isGuid(actor) || !isGuid(request)
    || process.env.TEST_REQUEST_ISOLATION !== 'on' || process.env.SYNTHETIC_REVIEWER_ISOLATION !== 'on'
    || process.env.DATAVERSE_TARGET_INTERLOCK !== 'on' || process.env.DATAVERSE_DAL_ENFORCEMENT !== 'on') return null;
  try {
    const { target, pairs } = JSON.parse(raw);
    const deployment = classifyDeployment();
    if (target !== classifyTarget(process.env.DYNAMICS_URL)
      || !(target === 'production' && deployment === 'production' && process.env.NODE_ENV === 'production'
        || target === 'sandbox' && ['local', 'test', 'preview'].includes(deployment))) return null;
    if (!Array.isArray(pairs) || pairs.length > 200 || !pairs.every(pair =>
      Array.isArray(pair) && pair.length === 2 && pair.every(id => isGuid(id)))) return null;
    if (!pairs.some(([a, r]) => a.toLowerCase() === actor.toLowerCase() && r.toLowerCase() === request.toLowerCase())) return null;
    // A real request uses its own GUID as the partition key in the legacy
    // synthetic_run_id column. A tagged host makes the namespaces disjoint.
    return 'staff@' + new URL(process.env.DYNAMICS_URL).hostname;
  } catch {
    return null;
  }
}

// Only for adding restrictions on shared roster writes. This does not
// admit the current viewer to the pilot or grant access to its evidence.
export function hasPilotEnrollment(request) {
  const raw = process.env.J27_PEER_REVIEW_PILOT;
  if (!raw || !isGuid(request)) return false;
  try {
    const pair = JSON.parse(raw).pairs?.find(item => item?.[1]?.toLowerCase() === request.toLowerCase());
    return !!pair && !!pilotHost(pair[0], request);
  } catch {
    return false;
  }
}

export function pilotLayout(actor, row, cycle, admitted) {
  return cycle === 'J27' && admitted === true && !!pilotHost(actor, row?.akoya_requestid)
    && classifyTestRequestSnapshot(row).kind === 'ordinary';
}
