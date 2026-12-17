// Only the same active-folder staff PDF or narrative offered by ProposalLinks.
// Bind the selection, Graph identity, version and exact bytes to confirmation.
import { createHash } from 'node:crypto';
import { GraphService } from '../../graph-service';
import { getById, SELECT_PROFILES } from '../../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../../dataverse/adapters/operations-grant-cycle';
import { listProposalDocuments } from '../../workbench-proposal-documents';
import { resolvePhaseAdmission } from '../phase-admission';
import { pdNotesFieldReady, staffReviewSummaryEnabled } from '../../../utils/workbench-field-readiness';
import { listActive } from '../../../dataverse/adapters/grant-program';
import { readinessOnlyProgramIds, WORKBENCH_PROGRAM_MAX } from '../program-scope-service';
import { isRequestReadyForStaff } from '../../../../shared/config/requestReadiness';

const maxBytes = 20 * 1024 * 1024;

export async function admittedRequest(requestId) {
  if (!pdNotesFieldReady() && !staffReviewSummaryEnabled()) return null;
  const row = await getById(requestId, {
    select: [...SELECT_PROFILES.DOCUMENT_SCOPE, '_wmkf_grantprogram_value', 'wmkf_readyforreview'],
    expand: linkedCycleExpand(),
  });
  const cycleCode = linkedCycleCode(row);
  if (
    cycleCode !== 'J27' ||
    !row?.akoya_requestnum ||
    !isRequestReadyForStaff(row) ||
    row.akoya_requestid?.toLowerCase() !== requestId.toLowerCase() ||
    !(await resolvePhaseAdmission({ requestId, cycleCode }))
  )
    return null;
  const result = await listActive({ top: WORKBENCH_PROGRAM_MAX });
  const programs = result?.records ?? result;
  if (!Array.isArray(programs) || programs.length >= WORKBENCH_PROGRAM_MAX || result.hasMore || result.capped)
    return null;
  if (!readinessOnlyProgramIds(programs).includes(row._wmkf_grantprogram_value?.toLowerCase())) return null;
  return { requestId, number: row.akoya_requestnum, cycleCode, narrative: true };
}

export function selectProposal(listing, narrativeOnly = false) {
  if (listing.layout !== 'single-submission' || listing.errors?.length || listing.staffVersion?.duplicate)
    return null;
  const file = !narrativeOnly && listing.staffVersion?.found
    ? listing.staffVersion
    : listing.aiMaterials?.find((f) => f.key === 'proposalNarrative' && f.found && !f.duplicate);
  return file && /\.pdf$/i.test(file.name) ? file : null;
}

export async function proposalSnapshot({ requestId, number, cycleCode, narrative }) {
  const file = selectProposal(await listProposalDocuments(requestId, number, cycleCode), narrative);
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
  // A new confirmation binds this exact file revision and delivery mode.
  const hash = createHash('sha256');
  if (narrative) hash.update('narrative-full-pages-v2:');
  const fingerprint = hash.update(identity(before)).update(buffer).digest('hex');
  return { buffer, fingerprint, filename };
}
