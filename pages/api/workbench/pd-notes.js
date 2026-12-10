import { requireAppAccess } from '../../../lib/utils/auth';
import { actorRefFromSession } from '../../../lib/utils/actor-ref';
import { isGuid } from '../../../lib/utils/guid';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { ServiceHttpError } from '../../../lib/services/service-http-error';
import { getPdNotes, savePdNotes, PD_NOTES_MAX } from '../../../lib/services/workbench/pd-notes-service';
import { validateStaffHtml } from '../../../lib/services/workbench/validate-staff-html';
import { pdNotesFieldReady } from '../../../lib/utils/workbench-field-readiness';
import { phaseRouteAdmitted } from '../../../lib/services/workbench/phase-admission';

const UNAVAILABLE = 'PD Notes are unavailable.';

// One 100,000-character note plus a fixed-size hash; JSON escaping can double the bytes.
export const config = { api: { bodyParser: { sizeLimit: '1mb' } } };

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const access = await requireAppAccess(req, res, 'reviewers');
  if (!access) return;
  if (!pdNotesFieldReady()) return res.status(404).json({ error: UNAVAILABLE });

  const requestId = req.method === 'GET' ? req.query.requestId : req.body?.requestId;
  if (typeof requestId !== 'string' || !isGuid(requestId)) {
    return res.status(400).json({ error: 'requestId must be a GUID' });
  }
  // One admission policy with the request page (phase-admission.js), on every call.
  const admitted = () => phaseRouteAdmitted(requestId, pdNotesFieldReady);
  if (!(await admitted())) return res.status(404).json({ error: UNAVAILABLE });
  return withDalContext('workbench-pd-notes', async () => {
    try {
      if (req.method === 'GET') return res.status(200).json(await getPdNotes(requestId));
      const actor = actorRefFromSession(access.session);
      if (!isGuid(actor)) return res.status(403).json({ error: 'A mapped staff identity is required.' });
      if (process.env.DYNAMICS_IMPERSONATION_ENABLED !== 'true') {
        return res.status(503).json({ error: 'Staff-attributed saves are unavailable.' });
      }
      const { notes, format, baseHash } = req.body;
      try {
        validateStaffHtml(format, notes, PD_NOTES_MAX);
      } catch (error) {
        // An editor from before a format change: reload, not "someone else changed it".
        if (error instanceof ServiceHttpError && error.httpStatus === 409) {
          return res.status(409).json({ error: error.message, code: 'stale_format' });
        }
        throw error;
      }
      if (typeof baseHash !== 'string' || !/^[a-f0-9]{64}$/.test(baseHash)) {
        return res.status(400).json({ error: 'A valid notes fingerprint is required.' });
      }
      const saved = await savePdNotes({ requestId, notes, baseHash, actor, beforeWrite: async () => {
        if (!(await admitted())) throw new ServiceHttpError(UNAVAILABLE, { httpStatus: 404 });
      } });
      return res.status(200).json({ success: true, ...saved });
    } catch (error) {
      if (error instanceof ServiceHttpError) return res.status(error.httpStatus).json(error.body ?? { error: error.message });
      console.error('Workbench PD Notes failed:', error);
      return res.status(500).json({ error: 'PD Notes could not be accessed.' });
    }
  });
}
