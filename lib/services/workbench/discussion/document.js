// Claude discussions use the exact combined PDF in the active AI Materials folder.
// Bind the selection, Graph identity, version and exact bytes to confirmation.
import { createHash } from 'node:crypto';
import { queryAllPersons } from '../../../dataverse/adapters/app-request-person';
import { getByIdWithSelect } from '../../../dataverse/adapters/contact';
import { eqGuid } from '../../../dataverse/core/odata';
import { GraphService } from '../../graph-service';
import { getById, SELECT_PROFILES } from '../../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../../dataverse/adapters/operations-grant-cycle';
import { expectedNarrativeBibliographyFilename } from '../../../utils/proposal-document-names';
import { listProposalDocuments, resolveActiveAiMaterialsFolder } from '../../workbench-proposal-documents';
import { resolvePhaseAdmission } from '../phase-admission';
import { pdNotesFieldReady, staffReviewSummaryEnabled } from '../../../utils/workbench-field-readiness';
import { listActive } from '../../../dataverse/adapters/grant-program';
import { readinessOnlyProgramIds, WORKBENCH_PROGRAM_MAX } from '../program-scope-service';
import { isRequestReadyForStaff } from '../../../../shared/config/requestReadiness';
import { loadApplicantAkasOrNone, displayInstitution } from '../../institution-names.js';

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

// Explicit projection for Claude. Never serialize a Dataverse row or use AI summaries.
const statements = {
  'Scientific question': 'wmkf_summaryscientificquestion',
  'Potential impact': 'wmkf_summarypotentialimpact',
  Risks: 'wmkf_summaryrisks',
  'Enabling advances': 'wmkf_summaryenablingadvances',
  'New area': 'wmkf_summarynewarea',
  'Peer groups': 'wmkf_summarypeergroups',
};
const contactFields = ['fullname', 'firstname', 'lastname', 'department', 'adx_organizationname', '_parentcustomerid_value'];
const text = value => typeof value === 'string' && value.trim() ? value : null;

function person(role, contact, fallbackName) {
  return {
    role,
    name: text(contact?.fullname) || text([contact?.firstname, contact?.lastname].filter(Boolean).join(' ')) ||
      text(fallbackName),
    institution: text(contact?.adx_organizationname) || text(contact?._parentcustomerid_value_formatted) ||
      text(contact?.['_parentcustomerid_value@OData.Community.Display.V1.FormattedValue']),
    department: text(contact?.department),
  };
}

export async function narrativeContext(requestId, number) {
  const [row, roster] = await Promise.all([
    getById(requestId, { select: [...SELECT_PROFILES.DOCUMENT_SCOPE, 'akoya_title',
      '_wmkf_projectleader_value', '_akoya_applicantid_value', ...Object.values(statements)] }),
    queryAllPersons({
      select: '_wmkf_contact_value,wmkf_role,wmkf_authorposition',
      expand: 'wmkf_Contact($select=' + contactFields.join(',') + ')',
      filter: eqGuid('_wmkf_request_value', requestId) + ' and wmkf_role eq 100000001',
      orderby: 'wmkf_authorposition asc,createdon asc',
    }),
  ]);
  if (row?.akoya_requestid?.toLowerCase() !== requestId.toLowerCase() || row.akoya_requestnum !== number ||
      !Array.isArray(roster?.records) || roster.capped || roster.hasMore) throw Error('Incomplete proposal context');
  const pi = row._wmkf_projectleader_value?.toLowerCase();
  const contact = pi ? await getByIdWithSelect(pi, contactFields) : null;
  const investigators = [person('PI', contact, row._wmkf_projectleader_value_formatted)];
  const seen = new Set([pi]);
  for (const member of roster.records) {
    const id = member._wmkf_contact_value?.toLowerCase();
    if (member.wmkf_role !== 100000001 || !id || seen.has(id)) continue;
    seen.add(id);
    investigators.push(person('Co-PI', member.wmkf_Contact, member._wmkf_contact_value_formatted));
  }
  return {
    record: { requestNumber: number, title: text(row.akoya_title),
      // The AKA (owner rule, 2026-12-19); the formal name if the account cannot be read.
      applicantInstitution: text(displayInstitution(row, await loadApplicantAkasOrNone([row], { label: 'discussion context' }))), investigators },
    claims: Object.fromEntries(Object.entries(statements).map(([label, field]) => [label, text(row[field])])),
  };
}

export function selectProposal(listing) {
  if (listing.layout !== 'single-submission' || listing.errors?.length || listing.staffVersion?.duplicate)
    return null;
  const file = listing.staffVersion?.found
    ? listing.staffVersion
    : listing.aiMaterials?.find((f) => f.key === 'proposalNarrative' && f.found && !f.duplicate);
  return file && /\.pdf$/i.test(file.name) ? file : null;
}

export async function proposalSnapshot({ requestId, number, cycleCode, narrative }) {
  const maxBytes = (narrative ? 30 : 20) * 1024 * 1024;
  let file;
  if (narrative) {
    const location = await resolveActiveAiMaterialsFolder(requestId, number);
    const name = expectedNarrativeBibliographyFilename(number);
    if (!location || !name) return null;
    file = { ...location, name };
  } else {
    file = selectProposal(await listProposalDocuments(requestId, number, cycleCode));
  }
  if (
    !file ||
    file.folder.split('/')[0].toUpperCase() !==
      String(number) + '_' + requestId.replaceAll('-', '').toUpperCase()
  )
    return null;
  const metadata = () => GraphService.getFileMetadataByPath(file.library, file.folder, file.name);
  const before = await metadata();
  if (narrative && before?.name === file.name && before.size > maxBytes)
    throw Object.assign(Error('Combined PDF exceeds 30 MiB'), { code: 'pdf_input_limit' });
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
  if (narrative) hash.update('narrative-bibliography-v3:');
  const fingerprint = hash.update(identity(before)).update(buffer).digest('hex');
  return { buffer, fingerprint, filename, context: narrative ? await narrativeContext(requestId, number) : null };
}
