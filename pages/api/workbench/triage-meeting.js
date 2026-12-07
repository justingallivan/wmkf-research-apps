/**
 * API: /api/workbench/triage-meeting — J27 triage meeting screen, slice 2a
 * (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md).
 *
 * GET  ?cycleCode=J27                → meeting state (rows, bands, driver, version).
 * GET  ?cycleCode=J27&versionOnly=1  → the polling version only (Postgres only).
 * POST { action: 'take-over', cycleCode }
 * POST { action: 'move', cycleCode, requestId, from, to, reason?, notes? }
 * POST { action: 'close-scoped-batch', cycleCode, confirmed, scope, runId? } → Below the line → Not Scored,
 *      staff-attributed (impersonation required). scope is 'real' (ordinary proposals only)
 *      or 'rehearsal' (test requests only). The first batch omits runId; the
 *      response's runId is sent with every later batch of the same close.
 *
 * A read-only Preview (resolvePreviewReadOnly) may read but never POST: Preview can
 * share Production Postgres, and the Dataverse interlock does not cover these rows.
 *
 * Existing `reviewers` app access is the Workbench gate; anyone with it may drive.
 */
import { requireAppAccess } from '../../../lib/utils/auth';
import { actorRefFromSession } from '../../../lib/utils/actor-ref';
import { isGuid } from '../../../lib/utils/guid';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { ServiceHttpError } from '../../../lib/services/service-http-error';
import { workbenchPhaseReleaseAdmitted } from '../../../lib/utils/workbench-phase-release';
import { resolvePreviewReadOnly } from '../../../lib/services/workbench/preview-read-only';
import {
  closeMeetingBatch, getMeetingState, getMeetingVersion, moveProposal, takeOverMeeting,
} from '../../../lib/services/workbench/triage-meeting-service';

export const config = { api: { bodyParser: { sizeLimit: '256kb' } } };

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  const access = await requireAppAccess(req, res, 'reviewers');
  if (!access) return;
  if (!workbenchPhaseReleaseAdmitted()) return res.status(404).json({ error: 'The triage meeting is unavailable.' });

  return withDalContext('workbench-triage-meeting', async () => {
    try {
      const actor = actorRefFromSession(access.session);
      if (req.method === 'GET') {
        const cycleCode = req.query.cycleCode;
        if (req.query.versionOnly === '1') return res.status(200).json({ version: await getMeetingVersion(cycleCode) });
        return res.status(200).json({ ...await getMeetingState({ cycleCode, actor: isGuid(actor) ? actor : null }), readOnly: resolvePreviewReadOnly() });
      }
      const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      if (resolvePreviewReadOnly()) return res.status(403).json({ error: 'This preview is read-only.' });
      if (!isGuid(actor)) return res.status(403).json({ error: 'A mapped staff identity is required.' });
      const actorName = typeof access.session?.user?.name === 'string' ? access.session.user.name.slice(0, 200) : null;
      const { action, cycleCode } = body;
      if (action === 'take-over') {
        return res.status(200).json({ success: true, driver: await takeOverMeeting({ cycleCode, actor, actorName }) });
      }
      if (action === 'move') {
        if (typeof body.requestId !== 'string' || !isGuid(body.requestId)) return res.status(400).json({ error: 'requestId must be a GUID' });
        await moveProposal({ cycleCode, requestId: body.requestId, from: body.from, to: body.to,
          reason: body.reason, notes: body.notes, actor, actorName });
        return res.status(200).json({ success: true });
      }
      // A distinct action from slice 2a's unscoped 'close-batch', so a scoped close never
      // reaches an older deployment's handler during a rollback (it answers 400 Unknown action).
      if (action === 'close-scoped-batch') {
        if (process.env.DYNAMICS_IMPERSONATION_ENABLED !== 'true') {
          return res.status(503).json({ error: 'Staff-attributed saves are unavailable.' });
        }
        return res.status(200).json({ success: true,
          ...await closeMeetingBatch({ cycleCode, runId: body.runId, confirmed: body.confirmed, scope: body.scope, actor, actorName }) });
      }
      return res.status(400).json({ error: 'Unknown action.' });
    } catch (error) {
      if (error instanceof ServiceHttpError) return res.status(error.httpStatus).json({ error: error.message });
      console.error('Workbench triage meeting failed:', error);
      return res.status(500).json({ error: 'The triage meeting could not be loaded or saved.' });
    }
  });
}
