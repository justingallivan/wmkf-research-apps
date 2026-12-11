import { requireAppAccess } from '../../../lib/utils/auth';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { manageDirectory } from '../../../lib/services/board-directory/staff';
import { ServiceHttpError } from '../../../lib/services/service-http-error';

export const config = { maxDuration: 300 };
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'POST') return res.status(405).end();
  const access = await requireAppAccess(req, res, 'reviewers');
  if (!access) return;
  if (!req.headers['content-type']?.startsWith('application/json') || !req.body?.action) {
    return res.status(400).json({ error: 'Expected a JSON action.' });
  }
  try {
    const data = await withDalContext('board-directory-staff', () =>
      manageDirectory(access.session?.user?.dynamicsSystemuserId, req.body));
    return res.status(200).json(data);
  } catch (error) {
    if (error instanceof ServiceHttpError) return res.status(error.httpStatus).json({ error: error.message });
    if (error.code === '23505') return res.status(409).json({ error: 'Already created. Refresh to see the current status.' });
    console.error('[board-directory/staff] operation failed', { code: /^[A-Z0-9_]{1,32}$/.test(error.code || '') ? error.code : 'UNEXPECTED' });
    return res.status(500).json({ error: 'Could not complete this action. Refresh to confirm the current status.' });
  }
}
