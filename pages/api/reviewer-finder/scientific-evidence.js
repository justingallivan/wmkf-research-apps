import { readPanel, changePanel } from '../../../lib/services/workbench/reviewer-panel';
import { requireAppAccess } from '../../../lib/utils/auth';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { ServiceHttpError } from '../../../lib/services/service-http-error';
import { changeFit, readFit } from '../../../lib/services/workbench/reviewer-fit';
import { loadReviewerEvidence, recordReviewerEvidence } from '../../../lib/services/workbench/reviewer-scientific-evidence';

export const config = { maxDuration: 120 };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (!['GET', 'POST'].includes(req.method)) return res.status(405).json({ error: 'Method not allowed' });
  const access = await requireAppAccess(req, res, 'reviewer-finder', 'reviewers');
  if (!access) return;
  try {
    const read = req.method === 'GET';
    const input = read ? req.query : req.body || {};
    const result = await withDalContext('reviewer-scientific-evidence', () => {
      if (input?.view === 'panel') return read ? readPanel(access, input) : changePanel(access, input);
      if (input?.view === 'fit' || input?.view === 'find-fit') return read ? readFit(access, input) : changeFit(access, input);
      return read ? loadReviewerEvidence(access, input) : recordReviewerEvidence(access, input);
    });
    return res.status(200).json(result);
  } catch (err) {
    const status = err instanceof ServiceHttpError ? err.httpStatus : 503;
    if (status === 503) return res.status(503).json({
      error: 'Reviewer checks are temporarily unavailable. Reload before continuing.',
      ...(err.code === 'phase_setting_unavailable' ? { code: err.code } : {}),
    });
    if (status === 409 && ['proposal_history_conflict', 'roster_review_required'].includes(err.code)) {
      return res.status(status).json({ error: err.message, code: err.code });
    }
    return res.status(status).json({ error: status === 409
      ? 'This reviewer or publication has changed. Reload before editing.'
      : 'Scientific evidence is unavailable. Check the reviewer and your access.' });
  }
}
