// Browser side only. The staff launch click authorizes the current combined PDF.
// The connector cannot start a discussion with its token.
import { requireAppAccess } from '../../../lib/utils/auth';
import { isGuid } from '../../../lib/utils/guid';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { discussionConfig, discussionActor } from '../../../lib/services/workbench/discussion/access';
import { admittedRequest, proposalSnapshot } from '../../../lib/services/workbench/discussion/document';
import {
  loadPilot,
  auditActor,
  auditCall,
  permitsRequest,
  withDocumentBudget,
} from '../../../lib/services/workbench/discussion/pilot';
import { savedNotesContainDraft } from '../../../lib/services/workbench/pd-notes-service';
import { pdNotesFieldReady } from '../../../lib/utils/workbench-field-readiness';
import { renderNarrative } from '../../../lib/services/workbench/discussion/render';
import * as store from '../../../lib/services/workbench/discussion/store';

export const maxDuration = 60;
export const config = { api: { bodyParser: { sizeLimit: '4kb' } } };
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const audit = auditCall(res, 'staff');
  const unavailable = () =>
    res.status(404).json({ error: 'Discussion unavailable for this proposal or account.' });
  try {
    const cfg = await loadPilot(discussionConfig(req));
    if (!cfg) return unavailable();
    if (req.method !== 'POST') return res.status(405).end();
    if (
      req.headers.origin !== cfg.origin ||
      !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')
    )
      return res.status(403).end();
    const access = await requireAppAccess(req, res, 'reviewers');
    if (!access) return;
    const user = access.session.user;
    if (user.userType !== 'staff' || !access.profileId) return unavailable();
    const actor = await discussionActor(cfg, user.azureId, access.profileId);
    if (!actor) return unavailable();
    audit.actorTag = auditActor(cfg, user.azureId);
    if (actor.limited) return res.status(429).json({ error: 'Too many checks. Try again in a minute.' });
    const { requestId, action, reference, fingerprint } = req.body || {};
    if (!isGuid(requestId) || !['capability', 'launch', 'prepare', 'begin', 'check', 'review', 'end'].includes(action))
      return res.status(400).end();
    audit.operation = action;
    return await withDalContext('proposal-discussion-staff', async () => {
      if (action === 'end') {
        if (!isGuid(reference) || !(await store.end(actor, requestId, reference))) return unavailable();
        return res.json({ ended: true });
      }
      const allowed = await permitsRequest(actor, requestId);
      const request = allowed ? await admittedRequest(requestId) : null;
      if (action === 'capability')
        return res.json({ eligible: Boolean(request && (await permitsRequest(actor, requestId))) });
      if (!request) return unavailable();
      const launching = action === 'launch';
      if (launching && !request.narrative) return unavailable();
      const mode = request.narrative ? { narrative: true } : {};
      if (action === 'review') {
        const { revision } = req.body;
        if (!isGuid(reference) || typeof revision !== 'string' || !/^[a-f0-9]{64}$/.test(revision))
          return res.status(400).end();
        if (!(await store.markReviewed(actor, requestId, reference, revision))) return res.status(409).end();
        return res.json({ reviewed: true });
      }
      if (action === 'check') {
        const current = await store.current(actor, requestId);
        if (!current) return res.json({ discussion: null });
        const inNotes = Boolean(current.draft && !current.reviewed && pdNotesFieldReady() &&
          await savedNotesContainDraft(requestId, current.draft));
        return res.json({ discussion: { ...current, ...mode, inNotes } });
      }
      const { limited, value: snapshot } = await withDocumentBudget(actor, async () => {
        const file = await proposalSnapshot(request);
        // Check the exact revision before offering access. Never cache or send the preview pixels.
        if ((launching || action === 'prepare') && request.narrative && file) {
          try {
            await renderNarrative(file.buffer, file.context);
          } catch {
            return { unsupported: true };
          }
        }
        return file;
      });
      if (limited) return res.status(429).json({ error: 'Discussion busy. Try again in a minute.' });
      if (!(await permitsRequest(actor, requestId))) return unavailable();
      if (snapshot?.unsupported)
        return res.status(422).json({ error: 'Could not prepare the full narrative and bibliography within the connector limits (100 pages, 3 MB response). No access was granted.' });
      if (!snapshot && launching)
        return res.status(422).json({ error: 'Could not verify the combined narrative and bibliography PDF in AI Materials. No access was granted.' });
      if (!snapshot) return unavailable();
      if (action === 'prepare')
        return res.json({ ...mode, filename: snapshot.filename, fingerprint: snapshot.fingerprint });
      // Older open tabs still confirm a preview. One-click launches always use
      // the server fingerprint from the same preflight that rendered all pages.
      if (!launching && snapshot.fingerprint !== fingerprint)
        return res.status(409).json({ error: 'The proposal changed. Review it again.' });
      const row = await store.begin(actor, requestId, snapshot.fingerprint);
      if (!row && !(await permitsRequest(actor, requestId))) return unavailable();
      if (!row)
        return res
          .status(409)
          .json({ error: 'An active discussion exists. Check PD Notes before starting another.' });
      return res.json({ ...row, ...mode });
    });
  } catch {
    return res.status(503).json({ error: 'Discussion unavailable. Please try again.' });
  }
}
