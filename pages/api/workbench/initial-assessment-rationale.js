import { getAssessment, saveAssessment } from '../../../lib/services/workbench/assessment-service';
import { getNotScoredReason, saveNotScoredReason } from '../../../lib/services/workbench/not-scored-reason-service';
import { getTriageRecommendation, saveTriageRecommendation } from '../../../lib/services/workbench/triage-recommendation-service';
import { requireAppAccess } from '../../../lib/utils/auth';
import { actorRefFromSession } from '../../../lib/utils/actor-ref';
import { isGuid } from '../../../lib/utils/guid';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { ServiceHttpError } from '../../../lib/services/service-http-error';
import {
  getInitialAssessmentRationale, saveInitialAssessmentRationale,
} from '../../../lib/services/workbench/initial-assessment-rationale-service';
import { rationaleFieldReady } from '../../../lib/utils/workbench-field-readiness';
import { phaseRouteAdmitted } from '../../../lib/services/workbench/phase-admission';

import { validateStaffHtml } from '../../../lib/services/workbench/validate-staff-html';

const UNAVAILABLE = 'Staff rationale is unavailable.';

export const config = { api: { bodyParser: { sizeLimit: '64kb' } } };

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const access = await requireAppAccess(req, res, 'reviewers');
  if (!access) return;
  if (!rationaleFieldReady()) return res.status(404).json({ error: UNAVAILABLE });

  const requestId = req.method === 'GET' ? req.query.requestId : req.body?.requestId;
  if (typeof requestId !== 'string' || !isGuid(requestId)) {
    return res.status(400).json({ error: 'requestId must be a GUID' });
  }
  // One admission policy with the request page (phase-admission.js), on every call.
  const admitted = () => phaseRouteAdmitted(requestId, rationaleFieldReady);
  if (!(await admitted())) return res.status(404).json({ error: UNAVAILABLE });
  return withDalContext('workbench-initial-assessment-rationale', async () => {
    try {
      const mode = (req.method === 'GET' ? req.query.mode : req.body?.mode) ?? 'rationale';
      if (!['rationale', 'not-scored', 'assessment', 'recommendation'].includes(mode)) return res.status(400).json({ error: 'Unknown assessment editor.' });
      if (mode === 'recommendation') {
        // Postgres working state only (D83 slice 1): no Dataverse write, so no impersonation gate.
        const actor = actorRefFromSession(access.session);
        if (req.method === 'GET') return res.status(200).json(await getTriageRecommendation({ requestId, actor: isGuid(actor) ? actor : null }));
        if (!isGuid(actor)) return res.status(403).json({ error: 'A mapped staff identity is required.' });
        const saved = await saveTriageRecommendation({ requestId, actor,
          recommendation: req.body.recommendation, reason: req.body.reason, notes: req.body.notes,
          beforeWrite: async () => { if (!(await admitted())) throw new ServiceHttpError(UNAVAILABLE, { httpStatus: 404 }); } });
        return res.status(200).json({ success: true, recommendation: saved });
      }
      if (req.method === 'GET' && mode === 'assessment') return res.status(200).json(await getAssessment(requestId));
      if (req.method === 'GET') return res.status(200).json(await (mode === 'not-scored' ? getNotScoredReason(requestId) : getInitialAssessmentRationale(requestId)));
      const actor = actorRefFromSession(access.session);
      if (!isGuid(actor)) return res.status(403).json({ error: 'A mapped staff identity is required.' });
      if (process.env.DYNAMICS_IMPERSONATION_ENABLED !== 'true') {
        return res.status(503).json({ error: 'Staff-attributed saves are unavailable.' });
      }
      const { rationale, version } = req.body;
      if (mode === 'rationale' || (mode === 'assessment' && rationale !== undefined)) {
        try {
          validateStaffHtml(req.body.format, rationale, 10000);
        } catch (error) {
          if (mode === 'assessment' && error instanceof ServiceHttpError && error.httpStatus === 409) {
            return res.status(409).json({ error: error.message, code: 'stale_format' });
          }
          throw error;
        }
      }
      if (mode === 'assessment') {
        if (typeof version !== 'string' || !/^W\/"[0-9]+"$/.test(version)) return res.status(400).json({ error: 'A valid request version is required.' });
        const receipt = await saveAssessment({ requestId, version, actor, profileId: access.profileId,
          decision: req.body.decision, rationale, reason: req.body.reason, notes: req.body.notes,
          beforeWrite: async () => { if (!(await admitted())) throw new ServiceHttpError(UNAVAILABLE, { httpStatus: 404 }); } });
        return res.status(200).json(receipt ?? { success: true });
      }
      if (mode === 'not-scored') {
        if (!Number.isInteger(req.body.reason) || typeof version !== 'string' || !/^W\/"[0-9]+"$/.test(version)) {
          return res.status(400).json({ error: 'A valid reason and request version are required.' });
        }
        await saveNotScoredReason({ requestId, reason: req.body.reason, notes: req.body.notes, version, actor,
          beforeWrite: async () => { if (!(await admitted())) throw new ServiceHttpError(UNAVAILABLE, { httpStatus: 404 }); } });
        return res.status(200).json({ success: true });
      }
      if (typeof rationale !== 'string' || rationale.length > 10000
          || typeof version !== 'string' || !/^W\/"[0-9]+"$/.test(version)) {
        return res.status(400).json({ error: 'A valid rationale and request version are required.' });
      }
      await saveInitialAssessmentRationale({ requestId, rationale: rationale.trim(), version, actor, profileId: access.profileId, beforeWrite: async () => {
        if (!(await admitted())) throw new ServiceHttpError(UNAVAILABLE, { httpStatus: 404 });
      } });
      return res.status(200).json({ success: true });
    } catch (error) {
      if (error instanceof ServiceHttpError) return res.status(error.httpStatus).json({ error: error.message, ...(error.code && { code: error.code }) });
      console.error('Workbench staff rationale failed:', error);
      return res.status(500).json({ error: 'Staff rationale could not be accessed.' });
    }
  });
}
