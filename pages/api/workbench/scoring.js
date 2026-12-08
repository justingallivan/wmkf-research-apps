// model-override-warming:ignore reason=chairs-recommendation-save-writes-a-status-and-does-not-resolve-an-LLM-model
import { requireAppAccess, actorRefFromSession } from '../../../lib/utils/auth';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { isGuid } from '../../../lib/utils/guid';
import { ServiceHttpError } from '../../../lib/services/service-http-error';
import { saveChairsRecommendation } from '../../../lib/services/workbench/scoring-service';

export const config = { api: { bodyParser: { sizeLimit: '8kb' } } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const access = await requireAppAccess(req, res, 'reviewers');
  if (!access) return;

  // Scored / Not Scored is written only by the triage meeting close (slice 2b, Q9):
  // this route saves the Chairs recommendation and nothing else.
  if (req.body?.stage !== 'chairs-recommendation') {
    return res.status(400).json({ error: 'Scored / Not Scored is set when a triage meeting confirms it.' });
  }
  const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId.trim() : '';
  const { decision, version } = req.body;
  if (!isGuid(requestId)) return res.status(400).json({ error: 'requestId must be a GUID' });
  if ((decision !== 'yes' && decision !== 'no') || typeof version !== 'string' || !/^W\/"[0-9]+"$/.test(version)) {
    return res.status(400).json({ error: 'A Yes/No decision and request version are required' });
  }

  return withDalContext('workbench-scoring', async () => {
    try {
      const result = await saveChairsRecommendation({
        requestId, decision, version, profileId: access.profileId,
        callerSystemId: actorRefFromSession(access.session),
      });
      return res.status(200).json(result);
    } catch (error) {
      if (error instanceof ServiceHttpError) return res.status(error.httpStatus).json({ error: error.message });
      console.error('Workbench Phase I decision save failed:', error);
      return res.status(500).json({ error: 'Could not save the recommendation to Chairs. Refresh the request before trying again.' });
    }
  });
}
