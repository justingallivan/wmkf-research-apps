/** Not Scored reasons: existing Request picklist + Invite/Decline Notes.
 * One conditional, staff-attributed PATCH; other reasons NEVER write notes.
 * Live metadata bounds the notes and gates the options before every save.
 */
import { getById, updateById } from '../../dataverse/adapters/grant-request';
import { getMetadataBatch } from '../../dataverse/adapters/metadata';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { ServiceHttpError } from '../service-http-error';
import { isJ27ScopeCycle } from './j27-read-model';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../../shared/config/j27Scoring';
import { TRIAGE_REASONS, OTHER_TRIAGE_REASON, matchesTriageReasonLabel } from '../../../shared/config/triageReasons';

// Not Scored and Recommended Do Not Invite both carry a reason (slice 2b, Q7).
const reasonEditable = status => status === SCORING_STATUS.no || status === CHAIRS_RECOMMENDATION_STATUS.no;

const ROOT = "/EntityDefinitions(LogicalName='akoya_request')/Attributes";
const fail = (message, httpStatus) => { throw new ServiceHttpError(message, { httpStatus }); };
async function read(requestId) {
  const row = await getById(requestId, { select: 'akoya_requestid,wmkf_phaseistatus,wmkf_declinereason,wmkf_denialnotes', expand: linkedCycleExpand() })
    .catch(error => { if (isDataverseRecordNotFound(error)) return null; throw error; });
  if (!row?.akoya_requestid || !isJ27ScopeCycle(linkedCycleCode(row))) fail('Request not found.', 404);
  return row;
}
export async function getReasonMetadata() {
  const [choice, memo] = await getMetadataBatch([
    `${ROOT}(LogicalName='wmkf_declinereason')/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$select=LogicalName&$expand=OptionSet($select=Options)`,
    `${ROOT}(LogicalName='wmkf_denialnotes')/Microsoft.Dynamics.CRM.MemoAttributeMetadata?$select=MaxLength`,
  ]);
  if (!Array.isArray(choice?.OptionSet?.Options) || !Number.isInteger(memo?.MaxLength) || memo.MaxLength < 1) {
    fail('Reason fields are unavailable. Please try again later.', 503);
  }
  const options = TRIAGE_REASONS.map(option => ({ value: option.value, label: option.label, requiresLive: option.requiresLive === true,
    available: choice.OptionSet.Options.some(live =>
      live.Value === option.value && live.Label?.LocalizedLabels?.some(label => label.LanguageCode === 1033 && matchesTriageReasonLabel(option, label.Label))) }));
  return {
    // A live-only reason is left out, not shown disabled, until Dataverse has it (its label may still change).
    options: options.filter(option => option.available || !option.requiresLive).map(({ requiresLive, ...option }) => option),
    maxLength: Math.min(memo.MaxLength, 10000),
  };
}
// The meeting screen polls every 5 s, so the live-only reason check is cached briefly;
// a failed read is cached for a minute so an outage does not slow every poll and move.
const LIVE_REASON_TTL_MS = 5 * 60 * 1000;
const LIVE_REASON_FAILURE_TTL_MS = 60 * 1000;
let liveReasonCache = null;
/** Test hook: forget the cached live reasons. */
export function resetLiveTriageReasonCache() { liveReasonCache = null; }
/**
 * Values of the triage reasons Dataverse has live, for offering a live-only reason
 * (`requiresLive` in triageRecommendationReasons.js). A failed read yields an empty
 * set, cached for a minute: the live-only reason stays hidden, the others are unaffected.
 */
export async function liveTriageReasonValues(now = Date.now()) {
  if (liveReasonCache && now - liveReasonCache.at < liveReasonCache.ttl) return liveReasonCache.values;
  try {
    const { options } = await getReasonMetadata();
    const values = new Set(options.filter(option => option.available).map(option => option.value));
    liveReasonCache = { at: now, ttl: LIVE_REASON_TTL_MS, values };
    return values;
  } catch (error) {
    console.error('Triage reason metadata read failed; live-only reasons hidden:', error?.message || error);
    liveReasonCache = { at: now, ttl: LIVE_REASON_FAILURE_TTL_MS, values: new Set() };
    return liveReasonCache.values;
  }
}
export async function getNotScoredReason(requestId) {
  const row = await read(requestId);
  const schema = await getReasonMetadata();
  return { reason: row.wmkf_declinereason ?? null, notes: row.wmkf_denialnotes ?? '',
    version: row._etag ?? null, editable: reasonEditable(row.wmkf_phaseistatus), ...schema };
}
export async function saveNotScoredReason({ requestId, reason, notes, version, actor, beforeWrite }) {
  if (typeof beforeWrite !== 'function') throw new TypeError('beforeWrite is required');
  const row = await read(requestId);
  if (row._etag !== version) fail('The request changed. Reload the saved reason before trying again.', 409);
  if (!reasonEditable(row.wmkf_phaseistatus)) fail('Reasons can only be saved for Not Scored or Recommended Do Not Invite proposals.', 409);
  const schema = await getReasonMetadata();
  if (!schema.options.some(option => option.value === reason && option.available)) fail('This reason is not available yet.', 400);
  const patch = { wmkf_declinereason: reason };
  if (reason === OTHER_TRIAGE_REASON) {
    if (typeof notes !== 'string' || !notes.trim() || notes.length > schema.maxLength) fail('Enter an Other rationale within the field limit.', 400);
    patch.wmkf_denialnotes = notes; // Preserve existing whitespace; edit only explicitly submitted Other notes.
  } else if (notes !== undefined) fail('Notes can only be edited when Other is selected.', 400);
  if (row.wmkf_declinereason === reason && (reason !== OTHER_TRIAGE_REASON || row.wmkf_denialnotes === notes)) return;
  await beforeWrite();
  try {
    await updateById(requestId, patch, { ifMatch: version, actingUserSystemId: actor, noFallback: true });
  } catch (error) {
    if (error?.status === 412) fail('The request changed. Reload the saved reason before trying again.', 409);
    throw error;
  }
}
