import { requireAppAccess } from '../../../lib/utils/auth';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { ServiceHttpError } from '../../../lib/services/service-http-error';
import { loadReviewerEvidence, recordReviewerEvidence } from '../../../lib/services/workbench/reviewer-scientific-evidence';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  const access = await requireAppAccess(req, res, 'reviewer-finder', 'reviewers');
  if (!access) return;
  try {
    const result = await withDalContext('reviewer-scientific-evidence', () => req.method === 'GET'
      ? loadReviewerEvidence(access, req.query)
      : recordReviewerEvidence(access, req.body || {}));
    return res.status(200).json(result);
  } catch (err) {
    const status = err instanceof ServiceHttpError ? err.httpStatus : 503;
    return res.status(status).json({ error: status === 409
      ? 'This reviewer or publication has changed. Reload before editing.'
      : 'Scientific evidence is unavailable. Check the reviewer and your access.' });
  }
}
