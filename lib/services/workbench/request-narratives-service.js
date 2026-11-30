/**
 * Optional Request narrative text: explicit staff saves only, no generation.
 * Caller supplies a trusted DAL context and session-derived identity. Reads are
 * organization-open like resolve-request; writes require the lead PD/superuser.
 * A concrete request ETag fences authorization and text together; no retries.
 *
 * Request text exists only for 2027-or-later cycles (owner, 2026-11-29: earlier
 * cycles never had an Executive Summary), so an earlier or unlinked request
 * reads `cycleScope: false` and refuses saves. The one-page fields (Methodology,
 * Personnel) are read and written only for a 2027-or-later Research request
 * (`isJ27StageRow` with the live program catalog; an unreadable catalog means
 * not in scope), in a second, separately caught read so a missing hand-made
 * column marks them unavailable instead of failing the Executive Summary
 * (docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md).
 */
import { getById, updateById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { getUserRole } from '../../utils/auth';
import { isGuid } from '../../utils/guid';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { ServiceHttpError } from '../service-http-error';
import { resolvePreviewReadOnly } from './preview-read-only';
import { isJ27ScopeCycle } from './j27-read-model';
import { isJ27StageRow } from './j27-read-model-inputs';
import { resolveDiscoveryScope } from './program-scope-service';
import { REQUEST_NARRATIVE_FIELDS } from '../../../shared/config/requestNarratives';

const entries = Object.entries(REQUEST_NARRATIVE_FIELDS);
const BASE_KEYS = entries.filter(([, field]) => !field.onePage).map(([key]) => key);
const ONE_PAGE_KEYS = entries.filter(([, field]) => field.onePage).map(([key]) => key);
const SELECT = ['akoya_requestid', '_wmkf_programdirector_value', '_wmkf_grantprogram_value',
  ...BASE_KEYS.map(key => REQUEST_NARRATIVE_FIELDS[key].column)].join(',');
const ONE_PAGE_SELECT = ['akoya_requestid', ...ONE_PAGE_KEYS.map(key => REQUEST_NARRATIVE_FIELDS[key].column)].join(',');
const conflict = () => new ServiceHttpError(
  'The request changed. Your draft has been kept. Reload the saved text and review it before saving again.',
  { httpStatus: 409 },
);

async function readRequest(requestId) {
  if (!isGuid(requestId)) throw new ServiceHttpError('requestId must be a GUID.', { httpStatus: 400 });
  const row = await getById(requestId, { select: SELECT, expand: linkedCycleExpand() }).catch(error => {
    if (isDataverseRecordNotFound(error)) return null;
    throw error;
  });
  if (!row?.akoya_requestid) throw new ServiceHttpError('Request not found.', { httpStatus: 404 });
  return row;
}

/** Fail closed: no cycle, an earlier cycle, another program or an unreadable catalog are all out of scope. */
async function inOnePageScope(row) {
  if (!isJ27ScopeCycle(linkedCycleCode(row))) return false;
  const scope = await resolveDiscoveryScope().catch(() => ({ readinessOnlyProgramIds: [] }));
  return isJ27StageRow(row, scope);
}

/** The one-page columns, or null when they cannot be read on this target. */
async function readOnePage(requestId) {
  try {
    const row = await getById(requestId, { select: ONE_PAGE_SELECT });
    return row?.akoya_requestid ? row : null;
  } catch (error) {
    console.warn('[request-narratives] one-page fields unavailable', { status: error?.status });
    return null;
  }
}

async function canEdit(row, profileId, callerSystemId) {
  if (!isGuid(callerSystemId) || resolvePreviewReadOnly()
    || process.env.DYNAMICS_IMPERSONATION_ENABLED !== 'true') return false;
  return row._wmkf_programdirector_value?.toLowerCase() === callerSystemId.toLowerCase()
    || await getUserRole(profileId) === 'superuser';
}

const values = (row, keys) => Object.fromEntries(keys.map(key => [key, row[REQUEST_NARRATIVE_FIELDS[key].column] ?? null]));

export async function readRequestNarratives({ requestId, profileId, callerSystemId }) {
  const row = await readRequest(requestId);
  const cycleScope = isJ27ScopeCycle(linkedCycleCode(row));
  let onePage = 'off';
  let onePageValues = {};
  let version = row._etag || null;
  if (await inOnePageScope(row)) {
    const extra = await readOnePage(requestId);
    onePage = extra ? 'available' : 'unavailable';
    if (extra) {
      onePageValues = values(extra, ONE_PAGE_KEYS);
      // The request changed between the two reads: no version, so the client reloads before saving.
      if ((extra._etag || null) !== version) version = null;
    }
  }
  return {
    success: true, requestId: row.akoya_requestid, version, cycleScope, onePage,
    canEdit: await canEdit(row, profileId, callerSystemId),
    ...values(row, BASE_KEYS), ...onePageValues,
  };
}

export async function saveRequestNarratives({ requestId, profileId, callerSystemId, version, changes }) {
  if (typeof version !== 'string' || !/^W\/"[0-9]+"$/.test(version)) {
    throw new ServiceHttpError('A concrete request version is required.', { httpStatus: 400 });
  }
  if (!changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length
    || Object.entries(changes).some(([key, value]) => !Object.hasOwn(REQUEST_NARRATIVE_FIELDS, key)
      || (value !== null && typeof value !== 'string'))) {
    throw new ServiceHttpError('Supply only the request text fields.', { httpStatus: 400 });
  }
  const tooLong = Object.entries(changes).find(([key, value]) => typeof value === 'string'
    && value.length > REQUEST_NARRATIVE_FIELDS[key].maxLength);
  if (tooLong) {
    const field = REQUEST_NARRATIVE_FIELDS[tooLong[0]];
    throw new ServiceHttpError(`${field.label} is longer than the field can store (${field.maxLength.toLocaleString('en-US')} characters). Your draft has been kept.`, { httpStatus: 400 });
  }
  const row = await readRequest(requestId);
  if (!await canEdit(row, profileId, callerSystemId)) {
    throw new ServiceHttpError('Only the lead Program Director or a superuser with a linked staff identity can edit these fields.', { httpStatus: 403 });
  }
  if (!isJ27ScopeCycle(linkedCycleCode(row))) {
    throw new ServiceHttpError('Request text can be edited only on 2027-or-later requests.', { httpStatus: 400 });
  }
  if (row._etag !== version) throw conflict();
  let current = row;
  if (Object.keys(changes).some(key => REQUEST_NARRATIVE_FIELDS[key].onePage)) {
    if (!await inOnePageScope(row)) {
      throw new ServiceHttpError('Methodology and Personnel can be edited only on 2027-or-later Research requests.', { httpStatus: 400 });
    }
    const extra = await readOnePage(requestId);
    if (!extra) throw new ServiceHttpError('Methodology and Personnel are unavailable right now. Your draft has been kept.', { httpStatus: 503 });
    if (extra._etag !== version) throw conflict();
    current = { ...row, ...extra };
  }
  // Only explicitly changed keys participate. Omitted fields and other Request
  // content are never sent to Dataverse, and whitespace is preserved verbatim.
  const patch = Object.fromEntries(Object.entries(changes)
    .filter(([key, value]) => (current[REQUEST_NARRATIVE_FIELDS[key].column] ?? '') !== (value ?? ''))
    .map(([key, value]) => [REQUEST_NARRATIVE_FIELDS[key].column, value === '' ? null : value]));
  if (Object.keys(patch).length) {
    try {
      await updateById(requestId, patch, { ifMatch: version, actingUserSystemId: callerSystemId, noFallback: true });
    } catch (error) {
      if (error?.status === 412) throw conflict();
      throw error;
    }
  }
  // Do not turn a successful PATCH into a reported failed save if a second read
  // fails. The client separately reloads and requires a fresh version to save.
  return { success: true, requestId };
}
