/**
 * The J27 viewer facts for the ask model (PR 1; plan section 2, "The viewer,
 * computed on the server"). Response-wide only: no system user id, no profile
 * id, nothing a browser could replay. Identity comes from the authenticated
 * session the route already checked, never from request input.
 *
 * Every read here is caught: a response that succeeds today still succeeds,
 * and a fact that could not be read is `null` ("cannot tell"), never false.
 */
import { getUserRole } from '../../utils/auth';
import { listAppKeysForUser } from '../app-access-service';
import { isGuid } from '../../utils/guid';
import { rationaleFieldReady } from '../../utils/workbench-field-readiness';
import { withDeadline, J27_OPTIONAL_READ_DEADLINE_MS } from './j27-read-model-inputs';

/**
 * @param {{ profileId: number|null, callerSystemId: string|null, isSuperuser?: boolean|null }} args
 *   `isSuperuser` when the caller already read the role (the dashboard does); omitted, it is read here.
 * @returns {Promise<{ superuser: boolean|null, mapped: boolean, integrityScreener: boolean|null, rationaleFieldReady: boolean, impersonation: boolean }>}
 */
export async function loadJ27Viewer({ profileId, callerSystemId, isSuperuser, env = process.env }) {
  let superuser = typeof isSuperuser === 'boolean' ? isSuperuser : null;
  if (superuser === null && profileId) {
    superuser = await getUserRole(profileId).then((role) => role === 'superuser', () => null);
  }
  // requireAppAccess lets a superuser through every app gate (auth.js), so the
  // integrity routes do too.
  let integrityScreener = null;
  if (superuser === true) integrityScreener = true;
  else if (profileId) {
    integrityScreener = await withDeadline(listAppKeysForUser(profileId, { throwOnError: true }), J27_OPTIONAL_READ_DEADLINE_MS, 'app grants')
      .then((keys) => Array.isArray(keys) && keys.includes('integrity-screener'), () => null);
  }
  return {
    superuser,
    mapped: isGuid(callerSystemId),
    integrityScreener,
    rationaleFieldReady: rationaleFieldReady() === true,
    impersonation: env.DYNAMICS_IMPERSONATION_ENABLED === 'true',
  };
}

/** True when the session's system user is the request's lead PD. */
export function isLeadPd(leadPdId, callerSystemId) {
  return Boolean(leadPdId && callerSystemId && isGuid(callerSystemId)
    && String(leadPdId).toLowerCase() === String(callerSystemId).toLowerCase());
}
