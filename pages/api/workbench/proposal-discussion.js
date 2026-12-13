// Browser side only. Staff must confirm the selected document before a
// reference becomes usable. The connector cannot call this using its token.
import { requireAppAccess } from '../../../lib/utils/auth';
import { isGuid } from '../../../lib/utils/guid';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { discussionConfig, discussionActor } from '../../../lib/services/workbench/discussion/access';
import { admittedRequest, proposalSnapshot } from '../../../lib/services/workbench/discussion/document';
import * as store from '../../../lib/services/workbench/discussion/store';

export const config = { api: { bodyParser: { sizeLimit: '4kb' } } };
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  const unavailable = () =>
    res.status(404).json({ error: 'Discussion unavailable for this proposal or account.' });
  try {
    const cfg = discussionConfig(req);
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
    const { requestId, action, reference, fingerprint } = req.body || {};
    if (!isGuid(requestId) || !['prepare', 'begin', 'check', 'end'].includes(action))
      return res.status(400).end();
    return await withDalContext('proposal-discussion-staff', async () => {
      if (action === 'end') {
        if (!isGuid(reference) || !(await store.end(actor, requestId, reference))) return unavailable();
        return res.json({ ended: true });
      }
      const request = await admittedRequest(requestId);
      if (!request) return unavailable();
      if (action === 'check')
        return res.json({ discussion: (await store.current(actor, requestId)) || null });
      const snapshot = await proposalSnapshot(request);
      if (!snapshot) return unavailable();
      if (action === 'prepare')
        return res.json({ filename: snapshot.filename, fingerprint: snapshot.fingerprint });
      if (snapshot.fingerprint !== fingerprint)
        return res.status(409).json({ error: 'The proposal changed. Review it again.' });
      const row = await store.begin(actor, requestId, fingerprint);
      if (!row)
        return res
          .status(409)
          .json({ error: 'An active discussion exists. Check PD Notes before starting another.' });
      return res.json(row);
    });
  } catch {
    return res.status(503).json({ error: 'Discussion unavailable. Please try again.' });
  }
}
