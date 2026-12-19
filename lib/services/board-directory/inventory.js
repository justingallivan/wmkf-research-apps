import { createHash } from 'node:crypto';
import { listActive } from '../../dataverse/adapters/grant-program';
import { getById, queryAllRequests } from '../../dataverse/adapters/grant-request';
import { linkedCycleFilter, linkedCycleExpand, linkedCycleCode } from '../../dataverse/adapters/operations-grant-cycle';
import { listAll } from '../../dataverse/adapters/keyword';
import { loadApplicantAkas } from '../institution-names.js';
import { readinessOnlyProgramIds } from '../workbench/program-scope-service';
import { classifyTestRequestSnapshot } from '../test-requests/isolation';
import { buildKeywordIndex, sectionForRequest } from '../proposal-lists/list-snapshot-service';
import { PHASE_I_CHAIRS } from '../workbench/j27-read-model';
import { CHAIRS_RECOMMENDATION_STATUS, SCORING_STATUS } from '../../../shared/config/j27Scoring';
import { requestInstitution } from '../../../shared/utils/institution';
import { isGuid } from '../../utils/guid';
import { GraphService } from '../graph-service';
import { getRequestSharePointBuckets } from '../../utils/sharepoint-buckets';
import { ServiceHttpError } from '../service-http-error';

export function refuse(message, httpStatus = 409) {
  throw new ServiceHttpError(message, { httpStatus });
}

export function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

// Inventory already has current Dataverse metadata. On a later open, never
// substitute the edition's frozen subject for the live discipline.
async function liveSubject(requestId, number) {
  const request = await getById(requestId, { select: 'akoya_requestnum,_wmkf_programareaserved_value' });
  const key = request?._wmkf_programareaserved_value?.toLowerCase();
  if (String(request?.akoya_requestnum) !== number || !isGuid(key)) return '';
  const taxonomy = complete(await listAll());
  if (!buildKeywordIndex(taxonomy).has(key)) return '';
  return taxonomy.find(row => row.wmkf_programlevel3id?.toLowerCase() === key)?.wmkf_name || '';
}

function byDiscipline(matches, subject, suffix) {
  const keyword = subject.trim().toLowerCase();
  if (!keyword) return [];
  return matches.filter(file => {
    // Refuse ambiguous boundaries such as Institution_Nonlinear_Optics.
    const parts = file.name.slice(0, -suffix.length).split('_');
    return parts.length === 2 && parts[0].trim() && parts[1].toLowerCase() === keyword;
  });
}

// Only the active root can supply the staff file. Do not scan archives or subfolders.
export async function staffFiles(requestId, number, inventorySubject) {
  const buckets = await getRequestSharePointBuckets(requestId, number,
    { requireCompleteResults: true, requireResolvedParents: true });
  const roots = buckets.filter(b => b.source === 'dynamics' && b.library.toLowerCase() === 'akoya_request');
  if (!roots.length) return { staffVersion: { found: false } };
  if (roots.length !== 1) return { staffVersion: { found: false, duplicate: true } };
  const { library, folder } = roots[0];
  let files;
  try {
    files = await GraphService.listFiles(library, folder, { failOnTruncation: true });
  } catch (error) {
    if (error.code === 'graph_folder_not_found') return { staffVersion: { found: false } };
    throw error;
  }
  const suffix = '_staff-version_' + number + '.pdf';
  const matches = files.filter(f => f.name.length > suffix.length && f.name.toLowerCase().endsWith(suffix));
  const selected = matches.length > 1
    ? byDiscipline(matches, inventorySubject ?? await liveSubject(requestId, number), suffix)
    : matches;
  return { staffVersion: selected.length === 1
    ? { found: true, library, folder, name: selected[0].name }
    : { found: false, duplicate: matches.length > 1 } };
}

function complete(result) {
  if (!Array.isArray(result.records) || result.hasMore || result.capped
      || (result.totalCount != null && result.totalCount !== result.records.length)) refuse('Incomplete read. Retry the check.');
  return result.records;
}

async function readRequests(cycleCode, scored) {
  const programs = await listActive({ top: 100 });
  const [program] = readinessOnlyProgramIds(Array.isArray(programs) ? programs : complete(programs));
  if (!program) refuse('Could not identify the Research program.');
  return complete(await queryAllRequests({
    select: 'akoya_requestid,akoya_requestnum,akoya_title,_akoya_applicantid_value,_wmkf_projectleader_value,_wmkf_programareaserved_value,wmkf_readyforreview,wmkf_istestrequest,wmkf_testcreationrunid'
      + (scored ? ',wmkf_phaseistatus' : ''),
    filter: '(' + linkedCycleFilter(cycleCode) + ') and _wmkf_grantprogram_value eq ' + program,
    expand: linkedCycleExpand(), orderby: 'akoya_requestnum asc',
  }));
}

/**
 * One cycle's inventory (cycle validated by the caller). Courtesy lists every
 * ready ordinary Research proposal; Scored lists those with a recommendation
 * to Chairs, in two sections, and reads the Phase I status explicitly.
 */
export async function inventory(cycleCode, kind = 'courtesy') {
  const scored = kind === 'scored';
  const requests = await readRequests(cycleCode, scored);
  return prepare(requests, complete(await listAll()), staffFiles, cycleCode, await loadApplicantAkas(requests), { scored });
}

/**
 * Every Phase I status of a ready Scored-tab proposal, mapped to exactly one
 * outcome (plan decisions 42 to 46). Only the two recommendations are listed;
 * the chairs' vote freezes the cycle; everything else blocks approval except
 * an explicit Not Scored. Unknown values block, never fall through.
 */
export function scoredOutcome(status) {
  switch (status) {
    case CHAIRS_RECOMMENDATION_STATUS.yes: return 'invite';
    case CHAIRS_RECOMMENDATION_STATUS.no: return 'do-not-invite';
    case SCORING_STATUS.yes: return 'awaiting';
    case SCORING_STATUS.no: return 'not-scored';
    case PHASE_I_CHAIRS.invited:
    case PHASE_I_CHAIRS.notInvited: return 'voted';
    case null:
    case undefined:
    case 100000000: return 'unscored'; // Pending Committee Review
    default: return 'unrecognised';
  }
}

/**
 * The outcome of each ready ordinary proposal, as `number:outcome`. Refuses
 * when a status is missing or the chairs' vote is recorded (decision 44).
 * Approve compares it again after the PDF scan.
 */
export function scoredStatuses(requests) {
  const statuses = [];
  let voted = 0;
  for (const row of requests) {
    if (classifyTestRequestSnapshot(row).kind !== 'ordinary') continue;
    // A missing or malformed readiness value must not hide a proposal from
    // the hold or the vote freeze (Codex review): only true, false or null.
    if (!Object.hasOwn(row, 'wmkf_readyforreview') || ![true, false, null].includes(row.wmkf_readyforreview)) {
      refuse('Readiness is missing. Retry the check.');
    }
    if (row.wmkf_readyforreview !== true) continue;
    // Only a present value means anything; a missing field must never
    // quietly shrink or empty the Scored set.
    if (!Object.hasOwn(row, 'wmkf_phaseistatus')) refuse('Scoring status is missing. Retry the check.');
    const outcome = scoredOutcome(row.wmkf_phaseistatus);
    if (outcome === 'voted') voted += 1;
    statuses.push(String(row.akoya_requestnum || '') + ':' + outcome);
  }
  if (voted) {
    refuse(`The chairs' decisions are recorded for ${voted} ${voted === 1 ? 'proposal' : 'proposals'} in this cycle. `
      + 'The Scored proposals cannot be replaced after the vote. To withdraw a page, revoke its link.');
  }
  return statuses.sort();
}

/** Reads the cycle again and refuses if any ready proposal's outcome changed. */
export async function confirmScoredStatuses(cycleCode, statuses) {
  const now = scoredStatuses(await readRequests(cycleCode, true));
  if (digest(now) !== digest(statuses)) {
    refuse('Scoring statuses changed during the check. Return to the previous step and prepare a new preview.');
  }
}

export async function prepare(requests, taxonomy, listFiles, cycleCode, commonNames = new Map(), { scored = false } = {}) {
  if (!/^[JD][0-9]{2}$/.test(String(cycleCode || ''))) refuse('Choose a cycle.', 400);
  const index = buildKeywordIndex(taxonomy);
  if (!index.size) refuse('Discipline catalog unavailable.');
  const subjects = new Map(taxonomy.map(k => [k.wmkf_programlevel3id.toLowerCase(), k.wmkf_name]));
  const items = [], pending = [], incomplete = [], excluded = [];
  const notScored = [], unscored = [], awaitingRecommendation = [], unrecognised = [];
  const statuses = scored ? scoredStatuses(requests) : null;
  const ids = new Set(), numbers = new Set();
  for (const row of requests) {
    if (!Object.hasOwn(row, 'wmkf_istestrequest') || !Object.hasOwn(row, 'wmkf_testcreationrunid')) {
      refuse('Test marker fields are missing.');
    }
    const classification = classifyTestRequestSnapshot(row);
    if (classification.kind !== 'ordinary') {
      excluded.push({ number: String(row.akoya_requestnum || 'Unknown'), reason: classification.reason });
      continue;
    }
    const number = String(row.akoya_requestnum || '');
    const id = String(row.akoya_requestid || '').toLowerCase();
    if (!isGuid(id) || !/^\d{1,12}$/.test(number) || linkedCycleCode(row) !== cycleCode
        || ids.has(id) || numbers.has(number)) refuse('Review invalid or duplicate request identifiers.');
    ids.add(id);
    numbers.add(number);
    if (row.wmkf_readyforreview !== true) { pending.push(number); continue; }
    const outcome = scored ? scoredOutcome(row.wmkf_phaseistatus) : null;
    if (scored && outcome !== 'invite' && outcome !== 'do-not-invite') {
      const bucket = { 'not-scored': notScored, unscored, awaiting: awaitingRecommendation, unrecognised }[outcome];
      if (!bucket) refuse('Scoring status changed. Retry the check.');
      bucket.push(number);
      continue;
    }
    const { section, subsection } = sectionForRequest(row, index);
    const key = row._wmkf_programareaserved_value?.toLowerCase();
    const formal = requestInstitution(row) || '';
    const institution = commonNames.get(String(row._akoya_applicantid_value || '').toLowerCase()) || formal;
    const item = { id, number, title: row.akoya_title?.trim() || '', institution,
      pi: row._wmkf_projectleader_value_formatted?.trim() || '', branch: section, group: subsection || 'Unassigned',
      subject: index.has(key) ? subjects.get(key) || '' : '' };
    // Kept for search ("Regents") and for institution flags saved under the formal name.
    if (formal && formal !== institution) item.formalName = formal;
    if (scored) item.recommendation = outcome;
    if (!item.title || !item.institution || !item.pi) incomplete.push(number);
    items.push(item);
  }
  // A Scored set may be empty: approving it as a replacement withdraws every
  // Scored proposal (staff.js refuses an empty first approval).
  if (!items.length && !scored) refuse('No eligible proposals in this cycle.');
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const item = items[cursor++];
      try {
        const { staffVersion } = await listFiles(item.id, item.number, item.subject).catch(async () => {
          await new Promise(resolve => setTimeout(resolve, 300));
          return listFiles(item.id, item.number, item.subject);
        });
        item.problem = staffVersion.found ? null : staffVersion.duplicate ? 'Multiple matches — no unique discipline filename' : 'Missing PDF';
      } catch {
        item.problem = 'Read failed';
        incomplete.push(item.number);
      }
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  const preview = { items, pending, incomplete: incomplete.sort(), excluded,
    ...(scored ? { notScored, unscored, awaitingRecommendation, unrecognised } : {}) };
  return { ...preview, hash: digest(preview), ...(scored ? { statuses } : {}) };
}
