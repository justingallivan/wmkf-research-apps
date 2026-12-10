// model-override-warming:ignore reason=final-close-only-queues-the-integrity-workflow-and-does-not-resolve-an-LLM-model
/**
 * API: /api/workbench/triage-meeting — J27 triage meeting screen
 * (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md; close: slice 2b,
 * docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md).
 *
 * GET  ?cycleCode=J27                → meeting state (rows, bands, driver, version, unfinished close),
 *                                      plus readOnly and pdNotesReady (whether cards show PD Notes).
 * GET  ?cycleCode=J27&versionOnly=1  → the polling version only (Postgres only).
 * POST { action: 'take-over', cycleCode }
 * POST { action: 'move', cycleCode, requestId, from, to, reason?, notes? }
 * POST { action: 'close-run', cycleCode, kind, scope, replacesRunId, confirmed } → starts a close from a
 *      manifest the server plans and checks against the confirmed list: kind 'ordinary'
 *      (Below the line → Not Scored) or 'about-50' (also Above the line → Scored); scope
 *      'real' (ordinary proposals only) or 'rehearsal' (test requests only). Staff-
 *      attributed (impersonation required).
 * POST { action: 'close-run', cycleCode, runId } → resumes that close's stored manifest.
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
import { pdNotesFieldReady } from '../../../lib/utils/workbench-field-readiness';
import {
  getMeetingState, getMeetingVersion, moveProposal, resumeClose, startClose, takeOverMeeting,
} from '../../../lib/services/workbench/triage-meeting-service';

export const config = { api: { bodyParser: { sizeLimit: '256kb' } }, maxDuration: 300 };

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
        return res.status(200).json({ ...await getMeetingState({ cycleCode, actor: isGuid(actor) ? actor : null }),
          readOnly: resolvePreviewReadOnly(), pdNotesReady: pdNotesFieldReady() });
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
      // The manifest close (slice 2b). A distinct action from #714's 'close-scoped-batch',
      // so during a rollback an older deployment answers 400 Unknown action rather than
      // running a close without a manifest. Start sends kind, scope and the confirmed
      // list; resume sends only the run id, and the stored manifest drives it.
      if (action === 'close-run') {
        if (process.env.DYNAMICS_IMPERSONATION_ENABLED !== 'true') {
          return res.status(503).json({ error: 'Staff-attributed saves are unavailable.' });
        }
        const resuming = body.runId !== undefined && body.runId !== null;
        if (resuming && (body.kind !== undefined || body.scope !== undefined || body.confirmed !== undefined || body.replacesRunId !== undefined)) {
          return res.status(400).json({ error: 'A resumed close takes only its run id.' });
        }
        if (!resuming && body.replacesRunId !== null && !isGuid(body.replacesRunId)) {
          return res.status(400).json({ error: 'replacesRunId must be a GUID or null.' });
        }
        // The final close reserves integrity screens in the driver's app profile.
        const profileId = access.profileId ?? null;
        const outcome = resuming
          ? await resumeClose({ cycleCode, runId: body.runId, actor, actorName, profileId })
          : await startClose({ cycleCode, kind: body.kind, scope: body.scope, confirmed: body.confirmed, replacesRunId: body.replacesRunId, actor, actorName, profileId });
        return res.status(200).json({ success: true, ...outcome });
      }
      return res.status(400).json({ error: 'Unknown action.' });
    } catch (error) {
      if (error instanceof ServiceHttpError) return res.status(error.httpStatus).json({ error: error.message });
      console.error('Workbench triage meeting failed:', error);
      return res.status(500).json({ error: 'The triage meeting could not be loaded or saved.' });
    }
  });
}
