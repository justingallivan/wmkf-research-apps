import { getById, updateById } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { isJ27ScopeCycle } from './j27-read-model';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { ServiceHttpError } from '../service-http-error';
import { rationaleAllowed } from './assessment-service';
import { getUserRole } from '../../utils/auth';

const conflict = () => new ServiceHttpError('The request changed. Review the saved rationale before trying again.', { httpStatus: 409 });

async function readRow(requestId) {
  const row = await getById(requestId, {
    select: 'akoya_requestid,_wmkf_programdirector_value,wmkf_phaseistatus,wmkf_initialassessmentrationale',
    expand: linkedCycleExpand(),
  }).catch(error => {
    if (isDataverseRecordNotFound(error)) return null;
    throw error;
  });
  if (!row?.akoya_requestid || !isJ27ScopeCycle(linkedCycleCode(row))) {
    throw new ServiceHttpError('Request not found.', { httpStatus: 404 });
  }
  return row;
}

export async function getInitialAssessmentRationale(requestId) {
  const row = await readRow(requestId);
  return { rationale: row.wmkf_initialassessmentrationale ?? '', version: row._etag ?? null };
}

/** `beforeWrite` is required: the route's admission re-check, run just before the conditional write. */
export async function saveInitialAssessmentRationale({ requestId, rationale, version, actor, profileId, beforeWrite }) {
  if (typeof beforeWrite !== 'function') throw new TypeError('beforeWrite is required');
  const row = await readRow(requestId);
  if ((row._etag ?? null) !== version) throw conflict();
  // Same status rule as the assessment save: Scored or past it (slice 2b, Codex review).
  if (!rationaleAllowed(row.wmkf_phaseistatus ?? null)) {
    throw new ServiceHttpError('Staff rationale is saved only for Scored proposals or later.', { httpStatus: 409 });
  }
  if ((row.wmkf_initialassessmentrationale ?? '') === rationale) return;
  // Same rule as the assessment save: the Staff rationale is the lead PD's or a superuser's.
  const lead = row._wmkf_programdirector_value?.toLowerCase();
  if (!(lead && typeof actor === 'string' && lead === actor.toLowerCase()) && await getUserRole(profileId) !== 'superuser') {
    throw new ServiceHttpError('Only the lead Program Director or a superuser can edit the staff rationale.', { httpStatus: 403 });
  }
  await beforeWrite();
  try {
    await updateById(requestId, { wmkf_initialassessmentrationale: rationale || null }, {
      ifMatch: version, actingUserSystemId: actor, noFallback: true,
    });
  } catch (error) {
    if (error?.status === 412) throw conflict();
    throw error;
  }
}
