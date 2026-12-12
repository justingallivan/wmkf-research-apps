/** Initial Assessment: one staff-attributed, ETag-conditional request PATCH.
 * Saves the Staff rationale and the reason only. Scored / Not Scored and the
 * Chairs recommendation are written by the triage meeting close, never here
 * (slice 2b plan, decision 2 and Q9). The recorded status decides which fields
 * may be saved; hidden notes/rationale are never cleared.
 */
import { readSavedAt, recordFieldSave } from './field-save-ledger';
import { sql } from '@vercel/postgres';
import { getById, updateById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { getUserRole } from '../../utils/auth';
import { ServiceHttpError } from '../service-http-error';
import { deriveRecorded, isJ27ScopeCycle } from './j27-read-model';
import { getReasonMetadata } from './not-scored-reason-service';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../../shared/config/j27Scoring';
import { OTHER_TRIAGE_REASON } from '../../../shared/config/triageReasons';

const fail = (message, httpStatus, code = undefined) => { throw new ServiceHttpError(message, { httpStatus, code }); };
const STATUS_CHANGED = 'This proposal\'s status changed. Reload the saved assessment before trying again.';
// The Staff rationale (the one-page Chairs rationale, owner 2026-11-29) is the lead
// PD's or a superuser's; reason/notes stay open to staff.
const isLeadOrSuperuser = async (row, actor, profileId) => {
  const lead = row._wmkf_programdirector_value;
  return Boolean(lead && actor && lead.toLowerCase() === actor.toLowerCase()) || await getUserRole(profileId) === 'superuser';
};
/** The recorded Phase I status as the form names it. */
export function assessmentStatus(status) {
  const recorded = deriveRecorded(status);
  if (recorded.unmapped) return 'unmapped';
  if (['unset', 'scored', 'not-scored'].includes(recorded.scoring)) return recorded.scoring;
  if (recorded.chairsRecommendation === 'yes') return 'chairs-yes';
  if (recorded.chairsRecommendation === 'no') return 'chairs-no';
  return recorded.chairsOutcome; // invited / not-invited
}
// Scored or past it carries the rationale (5c); Not Scored and Recommended Do Not
// Invite carry the reason (decision 3, Q7).
export const rationaleAllowed = status => ['scored', 'inferred-scored'].includes(deriveRecorded(status).scoring);
const reasonAllowed = status => status === SCORING_STATUS.no || status === CHAIRS_RECOMMENDATION_STATUS.no;
async function read(requestId) {
  const row = await getById(requestId, {
    select: 'akoya_requestid,_wmkf_programdirector_value,wmkf_phaseistatus,wmkf_initialassessmentrationale,wmkf_declinereason,wmkf_denialnotes',
    expand: linkedCycleExpand(),
  }).catch(error => { if (isDataverseRecordNotFound(error)) return null; throw error; });
  if (!row?.akoya_requestid || !isJ27ScopeCycle(linkedCycleCode(row))) fail('Request not found.', 404);
  return row;
}
/**
 * When a triage meeting close on this Dataverse host wrote the status the request
 * holds now: the latest close that wrote this request, and only if what it wrote is
 * still the status. An earlier close's matching write does not count once a later
 * close wrote something else (a hand reversal is not that earlier meeting's). Null
 * when no close did, or when the close log cannot be read: the line then names the
 * status without a date.
 */
async function closedAt(requestId, status) {
  if (status === null || status === undefined) return null;
  let host = null;
  try { host = new URL(String(process.env.DYNAMICS_URL || '')).hostname.toLowerCase(); } catch { host = null; }
  if (!host) return null;
  try {
    const { rows } = await sql`
      SELECT i.settled_at, i.written_status FROM triage_close_items i JOIN triage_close_runs r USING (run_id)
       WHERE r.target_host = ${host} AND i.request_id = ${requestId.toLowerCase()}
         AND i.state IN ('confirmed', 'failed') AND i.written_status IS NOT NULL
       ORDER BY i.settled_at DESC LIMIT 1`;
    const latest = rows[0];
    return latest && Number(latest.written_status) === status ? new Date(latest.settled_at).toISOString() : null;
  } catch (error) {
    console.error('Initial Assessment close date read failed:', error?.message || error);
    return null;
  }
}
export async function getAssessment(requestId) {
  const row = await read(requestId);
  const status = row.wmkf_phaseistatus ?? null;
  return { status: assessmentStatus(status), closedAt: await closedAt(requestId, status),
    savedAt: await readSavedAt(requestId, 'assessment', row),
    rationaleEditable: rationaleAllowed(status), reasonEditable: reasonAllowed(status),
    rationale: row.wmkf_initialassessmentrationale ?? '', reason: row.wmkf_declinereason ?? null,
    notes: row.wmkf_denialnotes ?? '', version: row._etag ?? null, ...await getReasonMetadata() };
}
export async function saveAssessment({ requestId, decision, rationale, reason, notes, version, actor, profileId, beforeWrite }) {
  if (typeof beforeWrite !== 'function') throw new TypeError('beforeWrite is required');
  // The status itself is never written here, by anyone (Q9): refuse rather than ignore.
  if (decision !== undefined) fail('Scored / Not Scored is set when a triage meeting confirms it.', 400);
  if (rationale === undefined && reason === undefined && notes === undefined) fail('Nothing to save.', 400);
  const row = await read(requestId);
  if (row._etag !== version) fail('The request changed. Reload the saved assessment before trying again.', 409, 'version_changed');
  const current = row.wmkf_phaseistatus ?? null;
  if ((rationale !== undefined && !rationaleAllowed(current))
    || ((reason !== undefined || notes !== undefined) && !reasonAllowed(current))) fail(STATUS_CHANGED, 409, 'status_changed');
  const patch = {};
  if (rationale !== undefined) {
    if (typeof rationale !== 'string' || rationale.length > 10000) fail('A valid staff rationale is required.', 400);
    patch.wmkf_initialassessmentrationale = rationale.trim() || null;
    if ((row.wmkf_initialassessmentrationale ?? null) !== patch.wmkf_initialassessmentrationale
      && !await isLeadOrSuperuser(row, actor, profileId)) {
      fail('Only the lead Program Director or a superuser can edit the staff rationale.', 403);
    }
  }
  if (reason !== undefined || notes !== undefined) {
    const schema = await getReasonMetadata();
    if (!schema.options.some(option => option.value === reason && option.available)) fail('This reason is not available.', 400);
    patch.wmkf_declinereason = reason;
    if (reason === OTHER_TRIAGE_REASON) {
      if (typeof notes !== 'string' || !notes.trim() || notes.length > schema.maxLength) fail('Enter an Other rationale within the field limit.', 400);
      patch.wmkf_denialnotes = notes;
    } else if (notes !== undefined) fail('Notes can only be edited when Other is selected.', 400);
  }
  if (Object.entries(patch).every(([key, value]) => (row[key] ?? null) === value)) return { success: true, changed: false };
  await beforeWrite();
  try {
    await updateById(requestId, patch, { ifMatch: version, actingUserSystemId: actor, noFallback: true });
  } catch (error) {
    if (error?.status === 412) fail('The request changed. Reload the saved assessment before trying again.', 409, 'version_changed');
    throw error;
  }
  await recordFieldSave(requestId, 'assessment', { ...row, ...patch }, actor);
  return { success: true, changed: true };
}
