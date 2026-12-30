/**
 * API: /api/workbench/applicant-address-evidence
 *
 * GET ?requestId=<akoya_request GUID>
 *
 * For each reviewer the applicant suggested on this request, reports whether
 * the address the applicant listed appears on papers as that reviewer's
 * corresponding-author address (free Europe PMC lookup). Display only and
 * read-only; nothing is stored. The route takes a request id only: addresses
 * are read from the suggestion rows, never from the caller. Org-open like the
 * other reviewer surfaces.
 *
 * Thin route shell: method dispatch, auth guard, input validation,
 * withDalContext, one service call.
 */

import { requireAppAccess } from '../../../lib/utils/auth';
import { withDalContext } from '../../../lib/dataverse/core/context';
import { getApplicantAddressEvidence } from '../../../lib/services/workbench/applicant-address-evidence-service';

const GUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const access = await requireAppAccess(req, res, 'reviewers');
  if (!access) return;

  const requestId = req.query.requestId ? String(req.query.requestId).trim() : '';
  if (!GUID_RE.test(requestId)) {
    return res.status(400).json({ error: 'requestId must be a GUID' });
  }

  return withDalContext('workbench-applicant-address-evidence', async () => {
    try {
      const body = await getApplicantAddressEvidence({ requestId });
      return res.status(200).json(body);
    } catch (err) {
      console.error('[applicant-address-evidence] lookup failed:', err?.message);
      return res.status(500).json({ error: 'Address evidence could not be loaded' });
    }
  });
}
