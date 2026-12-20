import { verifyFeedbackToken, publicFeedback } from '../../../../../lib/services/proposal-lists/feedback-request';
import { assertAdvisorLinkWithinBoardDate } from '../../../../../lib/services/proposal-lists/advisor-link-service';
import { resolveStaffVersionPdf } from '../../../../../lib/services/proposal-lists/list-page-service';
import { checkRateLimit, recordTokenOutcome } from '../../../../../lib/external/rate-limit';
import { withDalContext } from '../../../../../lib/dataverse/core/context';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') return res.status(405).end();
  const { token, request } = req.query;
  try {
    const limit = await checkRateLimit(req, token);
    if (!limit.ok) {
      res.setHeader('Retry-After', String(limit.retryAfterSeconds));
      return res.status(429).send('Please wait a minute and try again.');
    }
    const link = await verifyFeedbackToken(token);
    await recordTokenOutcome(req, token, Boolean(link));
    if (!link) return res.status(401).send('This link is inactive. Please contact the Foundation.');
    await withDalContext('advisor-feedback-date', () => assertAdvisorLinkWithinBoardDate(link));
    if (request === undefined) return res.status(200).json(publicFeedback(link));
    const item = link.items.find(row => row.request_number === request);
    if (!item) return res.status(404).send('Proposal unavailable.');
    const file = await withDalContext('advisor-feedback-document', () => resolveStaffVersionPdf({
      requestId: item.request_id, requestNumber: item.request_number, cycleCode: link.cycle_code,
    }));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Proposal-' + request + '.pdf"');
    return res.status(200).send(file.buffer);
  } catch (e) {
    if (e.httpStatus === 401) return res.status(401).send('This link is inactive. Please contact the Foundation.');
    if (e.httpStatus === 404) return res.status(404).send('PDF unavailable. Please try again later or contact the Foundation.');
    console.error('[feedback/reader] operation failed', { code: /^[A-Z0-9_]{1,32}$/.test(e.code || '') ? e.code : 'UNEXPECTED' });
    return res.status(503).send('Unable to read the materials. Please try again.');
  }
}
export const config = { api: { responseLimit: '60mb' } };
