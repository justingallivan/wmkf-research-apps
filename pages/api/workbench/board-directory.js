import { requireAppAccess } from '../../../lib/utils/auth';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { manageDirectory } from '../../../lib/services/board-directory/staff';
import {
  directoryEmailStatus, getDirectoryEmailTemplate, markDirectoryEmailSent, markDirectoryLinkSentByHand,
  maySendDirectoryEmail, prepareDirectoryEmail, saveDirectoryEmailTemplate, sendDirectoryEmail,
} from '../../../lib/services/board-directory/email-service';
import { ServiceHttpError } from '../../../lib/services/service-http-error';

const EMAIL_ACTIONS = new Set(['email-template', 'save-email-template', 'prepare-email', 'send-email', 'mark-email-sent', 'sent-by-hand']);

/**
 * The origin this request arrived on: the deployment the sender is using,
 * whose reader will verify the emailed link (plan "Sending by email").
 */
function requestOrigin(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || (process.env.VERCEL ? 'https' : 'http')).split(',')[0].trim();
  return host && /^https?$/.test(proto) ? proto + '://' + host : null;
}

function emailAction(action, body, actor, origin) {
  const cycleCode = String(body.cycle || '');
  // Absent means All proposals; the services refuse an unknown kind. A send
  // and a Mark as sent take the kind from the link's own validated scope.
  const kind = body.kind ?? 'courtesy';
  switch (action) {
    case 'email-template': return getDirectoryEmailTemplate({ actor, kind });
    case 'save-email-template': return saveDirectoryEmailTemplate({ subject: body.subject, message: body.message, actor, kind });
    case 'prepare-email': return prepareDirectoryEmail({ linkId: String(body.linkId || ''), cycleCode, kind, subject: body.subject, message: body.message, actor, requestOrigin: origin });
    case 'send-email': return sendDirectoryEmail({ operationId: String(body.operationId || ''), previewHash: String(body.previewHash || ''), reconcileOnly: body.reconcileOnly === true, actor, requestOrigin: origin });
    case 'mark-email-sent': return markDirectoryEmailSent({ operationId: String(body.operationId || ''), actor });
    default: return markDirectoryLinkSentByHand({ linkId: String(body.linkId || ''), cycleCode, kind, actor });
  }
}

export const config = { maxDuration: 300 };
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).end();
  const access = await requireAppAccess(req, res, 'reviewers');
  if (!access) return;
  if (!req.headers['content-type']?.startsWith('application/json') || !req.body?.action) {
    return res.status(400).json({ error: 'Expected a JSON action.' });
  }
  const user = access.session?.user || {};
  // Identity comes only from the session; the email actions send as azureEmail, never user.email.
  const actor = { systemUserId: user.dynamicsSystemuserId || null, azureEmail: user.azureEmail || null, profileId: access.profileId || null };
  try {
    const data = await withDalContext('board-directory-staff', async () => {
      if (EMAIL_ACTIONS.has(req.body.action)) return emailAction(req.body.action, req.body, actor, requestOrigin(req));
      const result = await manageDirectory(user.dynamicsSystemuserId, req.body);
      if (req.body.action !== 'overview') return result;
      const ids = (result.links || []).map(link => link.id);
      const [emailStatus, canSend] = await Promise.all([
        directoryEmailStatus(ids, actor).catch(() => null),
        maySendDirectoryEmail(actor).catch(() => false),
      ]);
      return { ...result, emailStatus, canSend };
    });
    return res.status(200).json(data);
  } catch (error) {
    if (error instanceof ServiceHttpError) return res.status(error.httpStatus).json(error.body || { error: error.message });
    if (error.code === '23505') return res.status(409).json({ error: 'Already created. Refresh to see the current status.' });
    console.error('[board-directory/staff] operation failed', { code: /^[A-Z0-9_]{1,32}$/.test(error.code || '') ? error.code : 'UNEXPECTED' });
    return res.status(500).json({ error: 'Could not complete this action. Refresh to confirm the current status.' });
  }
}
