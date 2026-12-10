/**
 * Workbench — Proposal-tab document listing service
 * (Route→Service Consolidation Plan, Stage 4 wave).
 *
 * Holds ALL business logic for GET /api/workbench/proposal-documents; the
 * route is a thin shell (method dispatch, auth, GUID validation, DAL context,
 * HTTP mapping). Request number + cycle are resolved server-side (never
 * trusted from the client); downloads go through
 * /api/workbench/download-proposal-document, which re-validates scope.
 *
 * Contract (plan Decision 3): plain args, plain 200 body, ServiceHttpError
 * 404 (default `{ error }` envelope) when the request does not resolve;
 * ASSUMES a trusted DAL context already exists.
 */

import { boardReferences } from '../board-writeups/reader';
import * as grantRequestAdapter from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { listProposalDocuments } from '../workbench-proposal-documents';
import { ServiceHttpError } from '../service-http-error';

/**
 * @param {Object} args
 * @param {string} args.requestId - GUID (already validated by the shell)
 * @returns {Promise<Object>} { success, slots, reviewerMaterials, phaseIIDocuments, aiMaterials, otherDocuments, libraries, errors }
 * @throws {ServiceHttpError} 404 when the request does not resolve
 */
export async function listWorkbenchProposalDocuments({ requestId }) {
  let rec;
  // Outside the try: a restriction refusal is not a missing request.
  const expand = linkedCycleExpand();
  try {
    rec = await grantRequestAdapter.getById(requestId, { select: grantRequestAdapter.SELECT_PROFILES.DOCUMENT_SCOPE, expand });
  } catch {
    throw new ServiceHttpError(`No request found for ${requestId}`, { httpStatus: 404 });
  }
  const requestNumber = rec.akoya_requestnum;
  const cycleCode = linkedCycleCode(rec);

  // Derive scope only from the resolved record, never the raw query param.
  const [listing, board] = await Promise.allSettled([
    listProposalDocuments(rec.akoya_requestid, requestNumber, cycleCode),
    boardReferences(rec.akoya_requestid),
  ]);
  if (listing.status === 'rejected') throw listing.reason;
  if (board.status === 'rejected') throw board.reason;
  return { success: true, ...listing.value, boardWriteups: board.value };
}
