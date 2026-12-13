// Only the same active-folder staff PDF or narrative offered by ProposalLinks.
// Bind the selection, Graph identity, version and exact bytes to confirmation.
import { createHash } from 'node:crypto';
import { GraphService } from '../../graph-service';
import { getById, SELECT_PROFILES } from '../../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../../dataverse/adapters/operations-grant-cycle';
import { listProposalDocuments } from '../../workbench-proposal-documents';
import { resolvePhaseAdmission } from '../phase-admission';
import { pdNotesFieldReady, staffReviewSummaryEnabled } from '../../../utils/workbench-field-readiness';

const maxBytes = 20 * 1024 * 1024;
export async function admittedRequest(requestId) {
  if (!pdNotesFieldReady() && !staffReviewSummaryEnabled()) return null;
  const row = await getById(requestId, {
    select: SELECT_PROFILES.DOCUMENT_SCOPE,
    expand: linkedCycleExpand(),
  });
  const cycleCode = linkedCycleCode(row);
  if (
    !row?.akoya_requestnum ||
    row.akoya_requestid?.toLowerCase() !== requestId.toLowerCase() ||
    !(await resolvePhaseAdmission({ requestId, cycleCode }))
  )
    return null;
  return { requestId, number: row.akoya_requestnum, cycleCode };
}

export function selectProposal(listing) {
  if (listing.layout !== 'single-submission' || listing.errors?.length || listing.staffVersion?.duplicate)
    return null;
  const file = listing.staffVersion?.found
    ? listing.staffVersion
    : listing.aiMaterials?.find((f) => f.key === 'proposalNarrative' && f.found && !f.duplicate);
  return file && /\.pdf$/i.test(file.name) ? file : null;
}

export async function proposalSnapshot({ requestId, number, cycleCode }) {
  const file = selectProposal(await listProposalDocuments(requestId, number, cycleCode));
  if (
    !file ||
    file.folder.split('/')[0].toUpperCase() !==
      String(number) + '_' + requestId.replaceAll('-', '').toUpperCase()
  )
    return null;
  const metadata = () => GraphService.getFileMetadataByPath(file.library, file.folder, file.name);
  const before = await metadata();
  if (
    !before?.driveId ||
    !before.id ||
    !before.eTag ||
    before.name !== file.name ||
    !Number.isInteger(before.size) ||
    before.size < 1 ||
    before.size > maxBytes
  )
    return null;
  const identity = (m) => JSON.stringify([m.driveId, m.id, m.eTag, m.versionId, m.name, m.size]);
  const { buffer, filename } = await GraphService.downloadFile(before.driveId, before.id, { maxBytes });
  const after = await metadata();
  if (
    !after ||
    identity(before) !== identity(after) ||
    filename !== file.name ||
    buffer.length !== before.size ||
    buffer.subarray(0, 5).toString() !== '%PDF-'
  )
    return null;
  const fingerprint = createHash('sha256').update(identity(before)).update(buffer).digest('hex');
  return { buffer, fingerprint, filename };
}
