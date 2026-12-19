// Scored proposals reader (plan step B): the directory reader's route with the Scored verifier.
import { verifyBoardScoredToken, publicDirectory, directoryDocument } from '../../../../../lib/services/board-directory/access';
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
    const link = await verifyBoardScoredToken(token);
    await recordTokenOutcome(req, token, Boolean(link));
    if (!link) return res.status(401).send('This link is inactive. Please contact the Foundation.');
    if (request === undefined) return res.status(200).json(publicDirectory(link));
    const file = await withDalContext('board-scored-document', () => directoryDocument(link, request));
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="Proposal-' + request + '.pdf"');
    return res.status(200).send(file.buffer);
  } catch (e) {
    if (e.httpStatus === 404) return res.status(404).send('PDF unavailable. Please try again later or contact the Foundation.');
    console.error('[board-scored/reader] operation failed', { code: /^[A-Z0-9_]{1,32}$/.test(e.code || '') ? e.code : 'UNEXPECTED' });
    return res.status(503).send('Unable to read the materials. Please try again.');
  }
}
export const config = { api: { responseLimit: '60mb' } };
