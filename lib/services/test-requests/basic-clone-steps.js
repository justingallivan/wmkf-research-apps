import { PREPARED_FIXTURE_CONTRACT, assertPreparedPackage, isPreparedCycle } from './prepared-fixture-contract.js';
/**
 * Test Request Factory "Basic clone" step bodies (build order item 5,
 * slice 5b), extracted from scripts/rehearse-test-request-sandbox.mjs so a
 * bounded resumable runner (lib/services/test-requests/run-runner.js) and
 * the CLI script can call the identical logic.
 *
 * Design doc: docs/plans/TEST_REQUEST_FACTORY_DESIGN_2026-09-19.md,
 * "Operation contract and recovery".
 *
 * Every step here is INJECTED-dependency and does no receipt or file I/O of
 * its own: callers (the CLI script's file receipt, or the ledger-backed
 * runner) supply a `journal` callback that is invoked at exactly the points
 * the original single-file script persisted state before/after a dispatch,
 * and are responsible for actually persisting whatever the journal callback
 * is handed. `client` is a lib/dataverse/client.js instance; `graph` is a
 * GraphService-shaped object (getSiteId, getDriveId, ensureFolderPath,
 * listFiles, getFileMetadataById, downloadFile, getFileMetadataByPath,
 * uploadFile, clearGraphCaches); `sharePointTarget` is
 * `() => configuredSharePointTargetInfo()`.
 */

import crypto from 'node:crypto';
import { escape as escapeOdata } from '../../dataverse/core/odata.js';
import { compileTestRequestDraft } from './policy.js';
import {
  createBypassSignalFence,
  isGoverifyDeactivationUncertain,
  throwIfInterrupted,
} from './bypass-signal-fence.js';
import {
  assertCopiedSourceValues,
  assertCopiedAbstractValue,
  assertSourceUnchanged,
  cloneCycleFromCalendarRow,
  expectedRequestFolder,
  verifyCloneRequestReadback,
} from './sandbox-clone.js';
import { readSourceBundle } from './source-bundle.js';
import {
  SANDBOX_REHEARSAL_COPY_POLICY,
  assertBundleFresh,
  copyPolicyDigest,
  copyPolicyForManifest,
  BUILT_REVIEWER_PROPOSAL_KIND,
  NARRATIVE_BIBLIOGRAPHY_KIND,
  bundleManifestFileCountOk,
  planBundleFileCopies,
  reverifyCopiedItems,
  verifyCopiedFiles,
} from './bundle-file-copy.js';
import { REVIEW_FILE_COPY_POLICY, reviewFileCopyPolicyDigest } from './review-file-copy.js';
import { SINGLE_SUBMISSION_DOCUMENT_LAYOUT } from './file-plan.js';
import { getProposalDocumentConfig } from '../../../shared/config/workbenchProposalDocuments.js';
import { recipeSeedsReviewers } from './recipe-capabilities.js';
import { buildIntakeMetadata } from './intake-fields.js';
import { manifestPeople } from './clone-people.js';
import { PRODUCTION_HOSTS, SANDBOX_HOSTS } from '../../dataverse/core/target-registry.js';
import { CYCLE_CALENDAR_BOARD_DATE, CYCLE_CODE_PATTERN, dateOnly } from '../../../shared/config/cycleCalendar.js';

export const SANDBOX_URL = 'https://orgd9e66399.crm.dynamics.com';
export const PRODUCTION_URL = 'https://wmkf.crm.dynamics.com';
/**
 * The two Factory destinations (production plan P1, MVP build list item 1).
 * A manifest names one by `targetEnvironment`; a manifest without the key is
 * a sandbox manifest, so every pre-P1 manifest and ledger run keeps its
 * meaning and its digests.
 */
export const TARGET_URLS = Object.freeze({ sandbox: SANDBOX_URL, production: PRODUCTION_URL });
const TARGET_HOSTS = Object.freeze({ sandbox: SANDBOX_HOSTS, production: PRODUCTION_HOSTS });
/** The production clone lands where reviewer invitation starts (Workbench visibility, My Proposals). */
export const PRODUCTION_REQUEST_STATUS = 'Phase II Pending';
export const PRODUCTION_GRANT_PROGRAM_NAME = 'Research';
/**
 * Create-body fields a production clone adds so it is visible and invitable
 * (S546 invite-path check), and the synthetic cast PI (`wmkf_projectleader`)
 * and Liaison (`akoya_primarycontactid`) every production clone binds
 * (cast-and-status plan, slice B; owner decision: mandatory).
 */
export const PRODUCTION_CREATE_FIELDS = Object.freeze([
  'akoya_requeststatus', 'wmkf_readyforreview', 'wmkf_programdirector', 'wmkf_grantprogram', 'wmkf_projectleader', 'akoya_primarycontactid', 'wmkf_researchleader',
]);
const PRODUCTION_LOOKUPS = Object.freeze({
  wmkf_programdirector: 'systemuser',
  wmkf_grantprogram: 'wmkf_grantprogram',
  wmkf_projectleader: 'contact',
  wmkf_researchleader: 'contact',
  akoya_primarycontactid: 'contact',
});
const GUID_SHAPE = /^[0-9a-f-]{36}$/i;

export function targetEnvironmentOf(manifest) {
  return manifest?.targetEnvironment ?? 'sandbox';
}

/**
 * The destination a Dataverse client is bound to, from its own base URL. A
 * client without a base URL (unit-test doubles) is treated as the sandbox:
 * production behaviour needs positive identification, so an unidentified
 * client can never compile or validate a production body.
 */
export function clientTargetEnvironment(client) {
  if (!client?.baseUrl) return 'sandbox';
  const host = new URL(String(client.baseUrl)).hostname.toLowerCase();
  if (TARGET_HOSTS.production.includes(host)) return 'production';
  if (TARGET_HOSTS.sandbox.includes(host)) return 'sandbox';
  throw new Error(`Dataverse client host ${host} is not a registered Factory target.`);
}

export function targetHostOf(manifest) {
  return new URL(manifest.target).hostname.toLowerCase();
}
export const FOUNDATION_NAME = 'W. M. Keck Foundation';
export const REQUEST_LIBRARY = 'akoya_request';
export const MANIFEST_TTL_MS = 60 * 60 * 1000;
export const POLL_MS = 5_000;
export const OBSERVATION_MS = 60_000;
// 60 s, not 15 s (live proof 2026-09-24, Session 542): the sandbox's GoVerify
// deactivation PATCH committed server-side ~8 s in but had not responded by
// 15 s, so the client aborted, the fail-closed rule refused to restore, and
// the operator had to re-activate the workflow by hand (activation measured
// at 9.0 s). The bound still exists; the signal fence still covers interrupts.
export const BYPASS_REQUEST_TIMEOUT_MS = 60_000;
// 60 s, not 30 s: in Production the Request POST waits on the GoVerify
// refresh of the Foundation account; J27 runs on 2026-11-03 and 2026-11-14
// (run 174e770e) both timed out at 30 s while the create committed. A timeout
// is still recovered by exact-GUID readback, never a second POST.
export const CREATE_REQUEST_TIMEOUT_MS = 60_000;
export const GOVERIFY_WORKFLOW = Object.freeze({
  definitionId: 'a5d850ee-e5b4-409c-a7e5-65ac82ff9ceb',
  name: 'GOverify- check Publication 78 on create of a request record',
  primaryEntity: 'akoya_request',
});

export const CREATE_FIELDS = Object.freeze([
  'akoya_requestid',
  'akoya_applicantid',
  'akoya_title',
  'akoya_purpose',
  'wmkf_abstract',
  'akoya_request',
  'akoya_fiscalyear',
  'akoya_requesttype',
  'wmkf_meetingdate',
  'wmkf_grantcycle',
  'wmkf_istestrequest',
  'wmkf_testcreationrunid',
  'wmkf_respondreminderenabled',
  'wmkf_reviewduereminderenabled',
]);

export const READBACK_FIELDS = Object.freeze([
  'akoya_requestid',
  'akoya_requestnum',
  'akoya_title',
  'akoya_purpose',
  'wmkf_abstract',
  'akoya_request',
  'akoya_fiscalyear',
  'akoya_requesttype',
  'wmkf_meetingdate',
  'wmkf_istestrequest',
  'wmkf_testcreationrunid',
  'wmkf_respondreminderenabled',
  'wmkf_reviewduereminderenabled',
  'akoya_requeststatus',
  'wmkf_phaseiistatus',
  'akoya_recommendedamount',
  'akoya_originalgrantamount',
  'akoya_submissionaccepted',
  '_akoya_applicantid_value',
  '_akoya_payee_value',
  '_akoya_primarycontactid_value',
  '_wmkf_projectleader_value',
  '_wmkf_researchleader_value',
  '_wmkf_programdirector_value',
  '_wmkf_grantprogram_value',
  '_wmkf_grantcycle_value',
  'createdon',
  'modifiedon',
  '_createdby_value',
  '_ownerid_value',
]);

export const SOURCE_SELECT = [
  'akoya_requestid', 'akoya_requestnum', 'akoya_requesttype', 'akoya_purpose',
  'akoya_request', 'akoya_fiscalyear', 'wmkf_meetingdate', 'wmkf_abstract', 'versionnumber',
].join(',');

export const MANIFEST_V3 = 'test-request-sandbox-rehearsal-manifest/v3';
export const MANIFEST_V4 = 'test-request-sandbox-rehearsal-manifest/v4';

export function isBundleManifest(manifest) {
  return manifest?.kind === MANIFEST_V4;
}

export function sha256(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function guidEqual(left, right) {
  return typeof left === 'string' && typeof right === 'string' && left.toLowerCase() === right.toLowerCase();
}

export function odataString(value) {
  return escapeOdata(value);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function bodyOrThrow(label, response) {
  if (!response?.ok) {
    const detail = String(response?.text || '').replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 500);
    throw new Error(`${label} failed (${response?.status ?? 'no status'}): ${detail}`);
  }
  return response.body || {};
}

const GRANT_CYCLE_SELECT = `wmkf_grantcycleid,wmkf_cyclecode,${CYCLE_CALENDAR_BOARD_DATE.column}`;

function grantCycleRow(row) {
  return { grantCycleId: row.wmkf_grantcycleid, cycleCode: row.wmkf_cyclecode, boardDate: dateOnly(row[CYCLE_CALENDAR_BOARD_DATE.column]) };
}

/**
 * Every J/D Grant Cycle row in the destination calendar, read through the
 * Factory's target client (never the deployment's own Dynamics), for the admin
 * cycle picker: `{ cycleCode, boardDate }` in Board-date order. Production
 * holds real cycles only (owner, 2026-10-30).
 */
export async function listDestinationGrantCycles(client) {
  const filter = encodeURIComponent("startswith(wmkf_cyclecode,'J') or startswith(wmkf_cyclecode,'D')");
  const body = bodyOrThrow('Grant Cycle list', await client.get(`/wmkf_grantcycles?$select=${GRANT_CYCLE_SELECT}&$filter=${filter}&$top=500`));
  if (!Array.isArray(body.value) || body['@odata.nextLink']) throw new Error('Grant Cycle list is missing or paged.');
  return body.value
    .filter((row) => CYCLE_CODE_PATTERN.test(row.wmkf_cyclecode || ''))
    .map((row) => { const { cycleCode, boardDate } = grantCycleRow(row); return { cycleCode, boardDate }; })
    .sort((a, b) => String(a.boardDate ?? '9999').localeCompare(String(b.boardDate ?? '9999')) || a.cycleCode.localeCompare(b.cycleCode));
}

/**
 * The one destination Grant Cycle row with this code, as the clone's cycle
 * values (`cloneCycleFromCalendarRow`). The browser sends a code; the row id
 * is resolved here, in the destination environment.
 */
export async function resolveDestinationGrantCycle(client, cycleCode) {
  if (typeof cycleCode !== 'string' || !CYCLE_CODE_PATTERN.test(cycleCode)) throw new Error('Grant Cycle code must be J or D and two digits.');
  const filter = encodeURIComponent(`wmkf_cyclecode eq '${escapeOdata(cycleCode)}'`);
  const body = bodyOrThrow('Grant Cycle lookup', await client.get(`/wmkf_grantcycles?$select=${GRANT_CYCLE_SELECT}&$filter=${filter}&$top=2`));
  const rows = Array.isArray(body.value) ? body.value : [];
  if (rows.length !== 1) throw new Error(`Expected one Grant Cycle ${cycleCode}; found ${rows.length}.`);
  return cloneCycleFromCalendarRow(grantCycleRow(rows[0]));
}

export function sanitizedRequestIdentity(request) {
  if (!request) return null;
  return {
    akoya_requestid: request.akoya_requestid,
    akoya_requestnum: request.akoya_requestnum,
    akoya_title: request.akoya_title,
    akoya_requesttype: request.akoya_requesttype,
    _akoya_applicantid_value: request._akoya_applicantid_value,
    _createdby_value: request._createdby_value,
    _ownerid_value: request._ownerid_value,
    wmkf_istestrequest: request.wmkf_istestrequest,
    wmkf_testcreationrunid: request.wmkf_testcreationrunid,
  };
}

export function compareSnapshots(before, after, idField) {
  const beforeMap = new Map(before.map((row) => [String(row[idField]).toLowerCase(), row]));
  const afterMap = new Map(after.map((row) => [String(row[idField]).toLowerCase(), row]));
  const changes = [];
  for (const [id, row] of beforeMap) {
    const next = afterMap.get(id);
    if (!next) changes.push({ id, kind: 'removed' });
    else if (String(row.versionnumber) !== String(next.versionnumber) || row.modifiedon !== next.modifiedon) {
      changes.push({ id, kind: 'modified', beforeModifiedOn: row.modifiedon, afterModifiedOn: next.modifiedon });
    }
  }
  for (const id of afterMap.keys()) if (!beforeMap.has(id)) changes.push({ id, kind: 'added' });
  return changes;
}

/* -------------------------------------------------------------------- */
/* Read helpers shared with the script's (unextracted) inspect mode.    */
/* -------------------------------------------------------------------- */

export async function getRequest(client, requestId) {
  const fields = clientTargetEnvironment(client) === 'production' ? [...READBACK_FIELDS, 'wmkf_readyforreview'] : READBACK_FIELDS;
  const response = await client.get(`/akoya_requests(${requestId})?$select=${fields.join(',')}`);
  return bodyOrThrow('created Request readback', response);
}

export async function getLocations(client, requestId) {
  const filter = `_regardingobjectid_value eq ${requestId}`;
  const response = await client.get(
    '/sharepointdocumentlocations' +
      '?$select=sharepointdocumentlocationid,name,relativeurl,absoluteurl,_parentsiteorlocation_value,_createdby_value,_ownerid_value,createdon' +
      `&$filter=${encodeURIComponent(filter)}&$top=20`,
  );
  const body = bodyOrThrow('Request SharePoint locations', response);
  if (body['@odata.nextLink']) throw new Error('Request SharePoint locations exceeded 20 rows.');
  return body.value || [];
}

export async function getRequestLibraryParent(client) {
  const filter = `relativeurl eq '${REQUEST_LIBRARY}'`;
  const response = await client.get(
    '/sharepointdocumentlocations' +
      '?$select=sharepointdocumentlocationid,name,relativeurl,_parentsiteorlocation_value' +
      `&$filter=${encodeURIComponent(filter)}&$top=10`,
  );
  const body = bodyOrThrow('Request library parent lookup', response);
  if (body['@odata.nextLink'] || body.value?.length !== 1) {
    throw new Error(`Expected exactly one ${REQUEST_LIBRARY} document-location parent.`);
  }
  return body.value[0];
}

export async function resolveLocationParents(client, locations) {
  const parents = [];
  for (const location of locations) {
    const parentId = location._parentsiteorlocation_value;
    if (!parentId) {
      parents.push(null);
      continue;
    }
    const response = await client.get(
      `/sharepointdocumentlocations(${parentId})` +
        '?$select=sharepointdocumentlocationid,name,relativeurl,absoluteurl,_parentsiteorlocation_value',
    );
    parents.push(bodyOrThrow('SharePoint location parent', response));
  }
  return parents;
}

export async function getPayments(client, requestId) {
  const filter = `_akoya_requestlookup_value eq ${requestId}`;
  const response = await client.get(
    '/akoya_requestpayments?$select=akoya_requestpaymentid,akoya_paymentnum,akoya_type,createdon' +
      `&$filter=${encodeURIComponent(filter)}&$top=50`,
  );
  return bodyOrThrow('Request payments', response).value || [];
}

export async function getEmails(client, requestId) {
  const filter = `_regardingobjectid_value eq ${requestId}`;
  const response = await client.get(
    '/emails?$select=activityid,subject,createdon,senton,statecode,statuscode,directioncode,_createdby_value,_regardingobjectid_value' +
      `&$filter=${encodeURIComponent(filter)}&$top=50`,
  );
  return bodyOrThrow('regarding emails', response).value || [];
}

export async function getFoundationSnapshot(client) {
  const filter = `name eq '${odataString(FOUNDATION_NAME)}' and statecode eq 0`;
  const response = await client.get(
    `/accounts?$select=accountid,name,modifiedon,versionnumber,statecode` +
      `&$filter=${encodeURIComponent(filter)}&$top=3`,
  );
  const rows = bodyOrThrow('Foundation account lookup', response).value || [];
  if (rows.length !== 1 || rows[0].name !== FOUNDATION_NAME) {
    throw new Error(`Expected exactly one active exact-name ${FOUNDATION_NAME} account; found ${rows.length}.`);
  }
  return rows[0];
}

/**
 * SHA-256 over a canonical serialization of the Foundation account's and its
 * Contacts' identity-and-version fields only (never names or other content),
 * so the Initial Assessment recipe's `verify` step can record a receipt
 * value proving no Foundation/Contact row changed between the Basic clone's
 * own verification and the IA steps that follow it (`verifyClone`'s own
 * before/after pair is taken seconds apart inside one step and cannot see a
 * change made between steps). Contacts are sorted by ID for a stable digest
 * regardless of query ordering. Slice 6b's `verify_initial_assessment` step
 * recomputes this over its own fresh Foundation/Contact reads and compares
 * it against the ledger-recorded value.
 */
export function foundationBaselineDigest(foundation, contacts) {
  const canonical = {
    account: { accountid: String(foundation.accountid).toLowerCase(), versionnumber: String(foundation.versionnumber) },
    contacts: [...contacts]
      .map((row) => ({ contactid: String(row.contactid).toLowerCase(), versionnumber: String(row.versionnumber) }))
      .sort((a, b) => (a.contactid < b.contactid ? -1 : a.contactid > b.contactid ? 1 : 0)),
  };
  return sha256(canonical);
}

export async function getContactSnapshot(client, accountId) {
  const filter = `_parentcustomerid_value eq ${accountId}`;
  const response = await client.get(
    `/contacts?$select=contactid,fullname,modifiedon,versionnumber,statecode` +
      `&$filter=${encodeURIComponent(filter)}&$orderby=contactid asc&$top=500`,
  );
  const body = bodyOrThrow('Foundation contact snapshot', response);
  if (body['@odata.nextLink']) throw new Error('Foundation contact snapshot exceeded 500 rows.');
  return body.value || [];
}

async function getSharePointSites(client) {
  const response = await client.get(
    '/sharepointsites?$select=sharepointsiteid,name,absoluteurl,relativeurl&$top=20',
  );
  const rows = bodyOrThrow('sandbox SharePoint site inventory', response).value || [];
  return rows.map((row) => ({
    sharepointsiteid: row.sharepointsiteid,
    name: row.name || null,
    absoluteurl: row.absoluteurl || null,
    relativeurl: row.relativeurl || null,
  }));
}

async function getAttributeRows(client, fieldNames = CREATE_FIELDS) {
  const filter = fieldNames.map((field) => `LogicalName eq '${field}'`).join(' or ');
  const response = await client.get(
    `/EntityDefinitions(LogicalName='akoya_request')/Attributes` +
      `?$select=LogicalName,AttributeType,IsValidForCreate,RequiredLevel` +
      `&$filter=${encodeURIComponent(filter)}`,
  );
  const rows = bodyOrThrow('request attribute metadata', response).value || [];
  const byName = new Map(rows.map((row) => [row.LogicalName, row]));
  const missing = fieldNames.filter((field) => !byName.has(field));
  // In production this is the marker-column preflight (MVP item 3): wave29's
  // columns are in CREATE_FIELDS, so a target without them refuses here.
  if (missing.length) throw new Error(`Required target attributes are absent: ${missing.join(', ')}`);
  return byName;
}

async function getMaxLength(client, field, cast) {
  const response = await client.get(
    `/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='${field}')` +
      `/Microsoft.Dynamics.CRM.${cast}AttributeMetadata?$select=MaxLength`,
  );
  return bodyOrThrow(`${field} max length`, response).MaxLength;
}

async function getApplicantTarget(client) {
  const response = await client.get(
    "/EntityDefinitions(LogicalName='akoya_request')/ManyToOneRelationships" +
      "?$select=ReferencedEntity,ReferencingAttribute,SchemaName" +
      `&$filter=${encodeURIComponent("ReferencingAttribute eq 'akoya_applicantid'")}`,
  );
  const rows = bodyOrThrow('applicant relationship metadata', response).value || [];
  const targets = [...new Set(rows.map((row) => row.ReferencedEntity).filter(Boolean))];
  if (targets.length !== 1 || targets[0] !== 'account') {
    throw new Error(`Applicant relationship target is not exactly account: ${targets.join(', ') || 'none'}`);
  }
  return 'accounts';
}

/** A lookup's single target entity and its navigation property, from live relationship metadata. */
async function getLookupBinding(client, field, expectedEntity) {
  const response = await client.get(
    "/EntityDefinitions(LogicalName='akoya_request')/ManyToOneRelationships" +
      '?$select=ReferencedEntity,ReferencingAttribute,ReferencingEntityNavigationPropertyName' +
      `&$filter=${encodeURIComponent(`ReferencingAttribute eq '${field}'`)}`,
  );
  const rows = bodyOrThrow(`${field} relationship metadata`, response).value || [];
  if (rows.length !== 1 || rows[0].ReferencedEntity !== expectedEntity || !rows[0].ReferencingEntityNavigationPropertyName) {
    throw new Error(`${field} is not exactly one lookup to ${expectedEntity}.`);
  }
  return { lookupEntity: expectedEntity, navigationProperty: rows[0].ReferencingEntityNavigationPropertyName };
}

function optionLabel(option) {
  return option?.Label?.UserLocalizedLabel?.Label ||
    option?.Label?.LocalizedLabels?.find((label) => label.LanguageCode === 1033)?.Label || null;
}

export async function getGrantOption(client) {
  const response = await client.get(
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='akoya_requesttype')" +
      '/Microsoft.Dynamics.CRM.PicklistAttributeMetadata?$expand=OptionSet',
  );
  const options = bodyOrThrow('request type options', response).OptionSet?.Options || [];
  const matches = options.filter((option) => optionLabel(option) === 'Grant');
  if (matches.length !== 1 || !Number.isInteger(matches[0].Value)) {
    throw new Error(`Expected exactly one numeric Grant request type; found ${matches.length}.`);
  }
  return { label: 'Grant', value: matches[0].Value };
}

async function buildCompilerMetadata(client, targetEnvironment = 'sandbox') {
  const rows = await getAttributeRows(client);
  const fields = {};
  for (const field of CREATE_FIELDS) {
    const row = rows.get(field);
    const requiredLevel = row.RequiredLevel?.Value;
    fields[field] = {
      createable: row.IsValidForCreate === true,
      requiredLevel,
      type: row.AttributeType === 'DateTime' ? 'DateTime' : row.AttributeType,
    };
  }
  for (const field of ['akoya_title', 'akoya_fiscalyear', 'wmkf_testcreationrunid']) {
    fields[field].maxLength = await getMaxLength(client, field, 'String');
  }
  fields.akoya_purpose.maxLength = await getMaxLength(client, 'akoya_purpose', 'Memo');
  fields.wmkf_abstract.maxLength = await getMaxLength(client, 'wmkf_abstract', 'Memo');
  const amountMeta = await client.get(
    "/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='akoya_request')" +
      '/Microsoft.Dynamics.CRM.MoneyAttributeMetadata?$select=MinValue,MaxValue',
  );
  const amountRange = bodyOrThrow('requested amount metadata', amountMeta);
  fields.akoya_request.minValue = amountRange.MinValue;
  fields.akoya_request.maxValue = amountRange.MaxValue;
  fields.akoya_applicantid.lookupTarget = await getApplicantTarget(client);
  Object.assign(fields.wmkf_grantcycle, await getLookupBinding(client, 'wmkf_grantcycle', 'wmkf_grantcycle'));
  if (targetEnvironment === 'production') {
    const extra = await getAttributeRows(client, PRODUCTION_CREATE_FIELDS);
    for (const field of PRODUCTION_CREATE_FIELDS) {
      const row = extra.get(field);
      fields[field] = { createable: row.IsValidForCreate === true, requiredLevel: row.RequiredLevel?.Value, type: row.AttributeType };
    }
    fields.akoya_requeststatus.maxLength = await getMaxLength(client, 'akoya_requeststatus', 'String');
    for (const [field, entity] of Object.entries(PRODUCTION_LOOKUPS)) {
      Object.assign(fields[field], await getLookupBinding(client, field, entity));
    }
  }
  return { entity: 'akoya_request', fields };
}

async function getAppUser(client) {
  const applicationId = process.env.DYNAMICS_CLIENT_ID;
  if (!/^[0-9a-f-]{36}$/i.test(applicationId || '')) throw new Error('Configured Dataverse application ID is invalid.');
  const response = await client.get(
    '/systemusers?$select=systemuserid,fullname,applicationid,accessmode,isdisabled' +
      `&$filter=${encodeURIComponent(`applicationid eq ${applicationId}`)}&$top=3`,
  );
  const body = bodyOrThrow('app-suite system user lookup', response);
  if (body['@odata.nextLink'] || body.value?.length !== 1 ||
      body.value[0].isdisabled !== false || body.value[0].accessmode !== 4 ||
      body.value[0].fullname !== '# WMK: Research Review App Suite') {
    throw new Error('Expected exactly one active app-suite Dataverse application user.');
  }
  return body.value[0];
}

/**
 * Full sandbox/Graph preflight. Moved as-is from the script; `graph` is a
 * GraphService-shaped object and `sharePointTarget` is
 * `() => configuredSharePointTargetInfo()` -- both injected so this module
 * never imports Graph or the SharePoint target registry itself.
 */
// `intake` (2026-12-03): the intake field names a bundle carries; the target's
// metadata for exactly those is read too, only where a body carrying them is
// compiled (intake-fields.js).
export async function runPreflight(client, graph, sharePointTarget, { intake = [] } = {}) {
  const targetEnvironment = clientTargetEnvironment(client);
  const [metadata, grantOption, foundation, sharePointSites, requestLibraryParent, appUser] = await Promise.all([
    buildCompilerMetadata(client, targetEnvironment),
    getGrantOption(client),
    getFoundationSnapshot(client),
    getSharePointSites(client),
    getRequestLibraryParent(client),
    getAppUser(client),
  ]);
  const sharePoint = sharePointTarget();
  if (!sharePoint.registered || sharePoint.key !== 'akoyago-shared' ||
      !sharePointSites.some((site) => site.absoluteurl === sharePoint.siteUrl)) {
    throw new Error('Sandbox Dataverse and Graph do not resolve to the registered akoyaGO site.');
  }
  const registeredDataverseSite = sharePointSites.find((site) => site.absoluteurl === sharePoint.siteUrl);
  if (!guidEqual(requestLibraryParent._parentsiteorlocation_value, registeredDataverseSite.sharepointsiteid)) {
    throw new Error('Request library parent is not under the registered Dataverse SharePoint site.');
  }
  const siteId = await graph.getSiteId();
  const driveId = await graph.getDriveId(REQUEST_LIBRARY, { siteId });
  if (!siteId || !driveId) throw new Error('Request SharePoint library did not resolve.');
  const contacts = await getContactSnapshot(client, foundation.accountid);
  const grantProgram = targetEnvironment === 'production' ? await getActiveGrantProgram(client) : null;
  const intakeMetadata = Array.isArray(intake) && intake.length ? await buildIntakeMetadata(client, intake) : null;
  return {
    targetEnvironment, metadata, grantOption, foundation, contacts, sharePointSites, requestLibraryParent, appUser, siteId, driveId,
    ...(grantProgram ? { grantProgram } : {}),
    ...(intakeMetadata ? { intakeMetadata } : {}),
  };
}

/** The one active grant program a production clone joins (Workbench's default scope). */
export async function getActiveGrantProgram(client) {
  const filter = `wmkf_name eq '${escapeOdata(PRODUCTION_GRANT_PROGRAM_NAME)}' and statecode eq 0`;
  const response = await client.get(
    `/wmkf_grantprograms?$select=wmkf_grantprogramid,wmkf_name&$filter=${encodeURIComponent(filter)}&$top=3`,
  );
  const rows = bodyOrThrow('grant program lookup', response).value || [];
  if (rows.length !== 1 || !/^[0-9a-f-]{36}$/i.test(rows[0].wmkf_grantprogramid || '')) {
    throw new Error(`Expected exactly one active ${PRODUCTION_GRANT_PROGRAM_NAME} grant program; found ${rows.length}.`);
  }
  return { grantprogramid: rows[0].wmkf_grantprogramid.toLowerCase(), name: rows[0].wmkf_name };
}

function assertProgramDirectorRow(row, label) {
  if (!row || row.isdisabled !== false || row.accessmode !== 0 || !row.internalemailaddress
      || !/^[0-9a-f-]{36}$/i.test(row.systemuserid || '')) {
    throw new Error(`${label} is not an enabled staff user with an internal email address.`);
  }
  return { systemuserid: row.systemuserid.toLowerCase(), fullname: row.fullname };
}

/**
 * The cloning admin as the clone's program director (owner, S546), resolved
 * from their sign-in name. The default; since 2026-12-04 the form may instead
 * name a Program Director from `listCycleProgramDirectors`, which the server
 * re-derives before accepting (never a free caller-supplied GUID).
 */
export async function resolveProgramDirector(client, signIn) {
  const normalized = String(signIn || '').trim().toLowerCase();
  if (!/^[^\s@']+@[^\s@']+$/.test(normalized)) throw new Error('Program director sign-in must be an email-shaped sign-in name.');
  const response = await client.get(
    '/systemusers?$select=systemuserid,fullname,isdisabled,accessmode,internalemailaddress' +
      `&$filter=${encodeURIComponent(`domainname eq '${escapeOdata(normalized)}'`)}&$top=3`,
  );
  const rows = bodyOrThrow('program director lookup', response).value || [];
  if (rows.length !== 1) throw new Error(`Expected exactly one system user for ${normalized}; found ${rows.length}.`);
  return assertProgramDirectorRow(rows[0], `Program director ${normalized}`);
}

const PD_SELECT = 'systemuserid,fullname,isdisabled,accessmode,internalemailaddress';
const ID_BATCH = 50;

/** Rows for every id, read `ID_BATCH` ids at a time (an or-chain per read). */
async function readByIds(client, what, set, select, key, ids) {
  const rows = [];
  for (let i = 0; i < ids.length; i += ID_BATCH) {
    const batch = ids.slice(i, i + ID_BATCH);
    const filter = encodeURIComponent(batch.map((id) => `${key} eq ${id}`).join(' or '));
    rows.push(...(bodyOrThrow(what, await client.get(`${set}?$select=${select}&$filter=${filter}&$top=${ID_BATCH}`)).value || []));
  }
  return rows;
}

function enabledDirector(row) {
  try { return assertProgramDirectorRow(row, 'Program director'); } catch { return null; }
}

/**
 * The Program Directors a production clone may name (owner, 2026-12-04): the
 * enabled staff users who are Program Director on at least one real (not
 * test) Research request in a Grant Cycle, keyed by cycle code, each list
 * sorted by name. One distinct read lists the (cycle, director) pairs; batched
 * reads name the users and the cycles. A failed read throws.
 *
 * @returns {Promise<Record<string, Array<{ systemuserid: string, fullname: string }>>>}
 */
export async function listCycleProgramDirectors(client, { grantProgramId, grantCycleId = null }) {
  if (!/^[0-9a-f-]{36}$/i.test(grantProgramId || '')) throw new Error('Grant program is not a GUID.');
  if (grantCycleId !== null && !/^[0-9a-f-]{36}$/i.test(grantCycleId)) throw new Error('Grant Cycle is not a GUID.');
  // Older real requests leave the test marker empty, so "not true" is written out.
  // FetchXML distinct, not OData $apply: this org refuses groupby on lookups (probed 2026-12-04).
  const cycleCondition = grantCycleId ? `<condition attribute="wmkf_grantcycle" operator="eq" value="${grantCycleId}"/>` : '';
  const fetchXml = '<fetch distinct="true"><entity name="akoya_request">'
    + '<attribute name="wmkf_grantcycle"/><attribute name="wmkf_programdirector"/>'
    + `<filter type="and"><condition attribute="wmkf_grantprogram" operator="eq" value="${grantProgramId}"/>`
    + '<condition attribute="wmkf_programdirector" operator="not-null"/><condition attribute="wmkf_grantcycle" operator="not-null"/>'
    + `${cycleCondition}<filter type="or"><condition attribute="wmkf_istestrequest" operator="eq" value="0"/>`
    + '<condition attribute="wmkf_istestrequest" operator="null"/></filter></filter></entity></fetch>';
  const body = bodyOrThrow('Program Director lookup', await client.get(`/akoya_requests?fetchXml=${encodeURIComponent(fetchXml)}`));
  const groups = body.value;
  if (!Array.isArray(groups) || body['@odata.nextLink'] || body['@Microsoft.Dynamics.CRM.morerecords']) {
    throw new Error('Program Director lookup returned no list, or more than one page.');
  }
  const cycleIds = [...new Set(groups.map((g) => String(g._wmkf_grantcycle_value || '').toLowerCase()).filter(Boolean))];
  const directorIds = [...new Set(groups.map((g) => String(g._wmkf_programdirector_value || '').toLowerCase()).filter(Boolean))];
  if (!directorIds.length || !cycleIds.length) return {};
  const guid = (id) => /^[0-9a-f-]{36}$/.test(id);
  const users = await readByIds(client, 'Program Director names', '/systemusers', PD_SELECT, 'systemuserid', directorIds.filter(guid));
  const cycles = await readByIds(client, 'Grant Cycle codes', '/wmkf_grantcycles', GRANT_CYCLE_SELECT, 'wmkf_grantcycleid', cycleIds.filter(guid));
  const enabled = new Map(users.map(enabledDirector).filter(Boolean).map((d) => [d.systemuserid, d]));
  const codeOf = new Map(cycles.map((row) => [String(row.wmkf_grantcycleid).toLowerCase(), row.wmkf_cyclecode]));
  const out = {};
  for (const group of groups) {
    const code = codeOf.get(String(group._wmkf_grantcycle_value || '').toLowerCase());
    const director = enabled.get(String(group._wmkf_programdirector_value || '').toLowerCase());
    if (!code || !CYCLE_CODE_PATTERN.test(code) || !director) continue;
    (out[code] ??= []);
    if (!out[code].some((d) => d.systemuserid === director.systemuserid)) out[code].push(director);
  }
  for (const list of Object.values(out)) list.sort((a, b) => String(a.fullname).localeCompare(String(b.fullname)));
  return out;
}

/** Re-check, before the create, that the pinned program director is still an enabled staff user. */
export async function assertProgramDirectorEnabled(client, systemUserId) {
  const response = await client.get(
    `/systemusers(${systemUserId})?$select=systemuserid,fullname,isdisabled,accessmode,internalemailaddress`,
  );
  return assertProgramDirectorRow(bodyOrThrow('program director readback', response), 'The pinned program director');
}

export function preflightSummary(preflight) {
  return {
    target: TARGET_URLS[preflight.targetEnvironment ?? 'sandbox'],
    ...(preflight.grantProgram ? { grantProgram: preflight.grantProgram } : {}),
    organization: {
      accountid: preflight.foundation.accountid,
      name: preflight.foundation.name,
      modifiedon: preflight.foundation.modifiedon,
      versionnumber: preflight.foundation.versionnumber,
    },
    childContactCount: preflight.contacts.length,
    requestType: preflight.grantOption,
    requiredFields: Object.fromEntries(CREATE_FIELDS.map((field) => [field, {
      createable: preflight.metadata.fields[field].createable,
      requiredLevel: preflight.metadata.fields[field].requiredLevel,
      type: preflight.metadata.fields[field].type,
    }])),
    sharePointSites: preflight.sharePointSites,
    requestLibraryParent: preflight.requestLibraryParent,
    appUser: { systemuserid: preflight.appUser.systemuserid, fullname: preflight.appUser.fullname },
    graphSiteId: preflight.siteId,
    graphDriveId: preflight.driveId,
  };
}

/**
 * `intakeFields` (2026-12-03): a v5 bundle's intake section, copied as
 * intake-fields.js allows; needs a preflight run with `{ intake: true }`.
 */
export function compileBody(preflight, values, sourceRequest, sourceAbstract = undefined, intakeFields = undefined) {
  if (Object.hasOwn(values, 'preparedFixture') && (values.preparedFixture !== PREPARED_FIXTURE_CONTRACT
      || !isPreparedCycle(values.cycleCode) || !values.programDirectorId)) throw new Error('Invalid prepared-fixture discriminator.');
  const compiled = compileTestRequestDraft({
    recipe: 'basic',
    sourceRequest,
    ...(sourceAbstract !== undefined ? { sourceAbstract } : {}),
    ...(intakeFields !== undefined ? {
      intake: {
        fields: intakeFields,
        metadata: preflight.intakeMetadata,
        bindLookups: (preflight.targetEnvironment ?? 'sandbox') === 'production',
      },
    } : {}),
    testLabel: values.testLabel,
    fiscalYear: values.fiscalYear,
    meetingDate: values.meetingDate,
    ...(values.grantCycleId !== undefined ? { grantCycleId: values.grantCycleId } : {}),
    requestType: preflight.grantOption.value,
    metadata: preflight.metadata,
    requestId: values.requestId,
    runId: values.runId,
    testOrganizationId: preflight.foundation.accountid,
    ...(values.programDirectorId ? {
      production: {
        ...(values.preparedFixture === PREPARED_FIXTURE_CONTRACT
          ? { preparedFixture: PREPARED_FIXTURE_CONTRACT }
          : { requestStatus: PRODUCTION_REQUEST_STATUS }),
        programDirectorId: values.programDirectorId,
        grantProgramId: values.grantProgramId,
        piContactId: values.piContactId,
        liaisonContactId: values.liaisonContactId,
        researchLeaderContactId: values.researchLeaderContactId,
      },
    } : {}),
  });
  if (compiled.blockers.length || !compiled.createBody) {
    throw new Error(`Draft compiler blocked the rehearsal: ${JSON.stringify(compiled.blockers)}`);
  }
  return compiled.createBody;
}

/**
 * The destination document layout a manifest was prepared with: the
 * single-submission layout for a J27-or-later Grant Cycle, otherwise null
 * (the D26 layout). Read only from the manifest, never re-derived on resume,
 * so a run prepared before this field existed keeps its D26 destinations.
 */
export function manifestDocumentLayout(manifest) {
  const values = manifest?.values;
  if (!values || !Object.hasOwn(values, 'documentLayout')) return null;
  if (values.documentLayout !== SINGLE_SUBMISSION_DOCUMENT_LAYOUT
      || getProposalDocumentConfig(values.cycleCode).layout !== SINGLE_SUBMISSION_DOCUMENT_LAYOUT) {
    throw new Error('Invalid manifest document layout.');
  }
  return SINGLE_SUBMISSION_DOCUMENT_LAYOUT;
}

export const NARRATIVE_BIBLIOGRAPHY_BUILT = 'built';

/**
 * Whether the manifest promises the combined Narrative-Bibliography file.
 * Absent means it does not (every manifest prepared before 2026-11-15, and a
 * J27 run whose source lacks one of the two inputs). Any other value refuses.
 */
export function manifestBuildsNarrativeBibliography(manifest) {
  const values = manifest?.values;
  if (!values || !Object.hasOwn(values, 'narrativeBibliography')) return false;
  if (values.narrativeBibliography !== NARRATIVE_BIBLIOGRAPHY_BUILT || !manifestDocumentLayout(manifest)) {
    throw new Error('Invalid manifest narrativeBibliography value.');
  }
  return true;
}

export const REVIEWER_PROPOSAL_BUILT = 'built';

/**
 * Whether the manifest promises a reviewer copy built from the narrative and
 * bibliography (current copy policy, J27 layout, source without one; owner
 * 2026-12-03). Absent means it does not; any other value refuses.
 */
export function manifestBuildsReviewerProposal(manifest) {
  const values = manifest?.values;
  if (!values || !Object.hasOwn(values, 'reviewerProposal')) return false;
  if (values.reviewerProposal !== REVIEWER_PROPOSAL_BUILT || !manifestDocumentLayout(manifest)) {
    throw new Error('Invalid manifest reviewerProposal value.');
  }
  return true;
}

export function buildCloneManifest(preflight, {
  source, fiscalYear, meetingDate, testLabel, bundle = null, recipe = 'basic', programDirector = null, cast = null,
  // The destination Grant Cycle row the clone links to ({ grantCycleId, cycleCode });
  // the admin Factory always supplies it, the CLI does not.
  grantCycleId = undefined, cycleCode = undefined,
  // Optional caller-supplied { requestId, runId, locationId } (the admin form derives them
  // deterministically from the actor and idempotency key); the CLI passes nothing.
  ids = null,
  // Optional people plan from clone-people.js planClonePeople (the admin form,
  // production only, 2026-12-04): the cast PI row and cast reviewer suggestions.
  people = null,
}) {
  const targetEnvironment = preflight.targetEnvironment ?? 'sandbox';
  if (people && targetEnvironment !== 'production') throw new Error('The clone people are attached only on a production target.');
  if (targetEnvironment === 'production') {
    // MVP scope (owner, S546): production runs the basic recipe from a bundle only.
    if (recipe !== 'basic') throw new Error('A production target supports only the basic recipe.');
    if (!bundle) throw new Error('A production target requires a source bundle.');
    if (!programDirector?.systemuserid || !preflight.grantProgram?.grantprogramid) {
      throw new Error('A production target requires a resolved program director and grant program.');
    }
    // Owner decision (cast-and-status plan, slice B): every production clone
    // binds the journaled cast PI, Liaison and Research Leader; no production
    // manifest without them.
    const castIds = [cast?.piContactId, cast?.liaisonContactId, cast?.researchLeaderContactId];
    if (!castIds.every((id) => GUID_SHAPE.test(id || ''))) {
      throw new Error('A production target requires the cast PI, Liaison and Research Leader contact IDs.');
    }
    if (new Set(castIds.map((id) => id.toLowerCase())).size !== castIds.length) {
      throw new Error('The cast PI, Liaison and Research Leader must be different contacts.');
    }
    // Owner decision (2026-10-30): a production clone links to a real Grant Cycle row.
    if (!GUID_SHAPE.test(grantCycleId || '')) throw new Error('A production target requires a Grant Cycle.');
  } else if (programDirector) {
    throw new Error('A program director is set only on a production target.');
  } else if (cast) {
    throw new Error('The cast PI and Liaison are bound only on a production target.');
  }
  if (ids) {
    const supplied = [ids.requestId, ids.runId, ids.locationId];
    if (!supplied.every((id) => GUID_SHAPE.test(id || ''))) throw new Error('Supplied request, run and location ids must each be a GUID.');
    if (new Set(supplied.map((id) => id.toLowerCase())).size !== supplied.length) throw new Error('Supplied request, run and location ids must be distinct.');
  }
  const documentLayout = grantCycleId !== undefined
    && getProposalDocumentConfig(cycleCode).layout === SINGLE_SUBMISSION_DOCUMENT_LAYOUT
    ? SINGLE_SUBMISSION_DOCUMENT_LAYOUT
    : null;
  const requestId = ids?.requestId ?? crypto.randomUUID();
  const runId = ids?.runId ?? crypto.randomUUID();
  const locationId = ids?.locationId ?? crypto.randomUUID();
  const values = {
    requestId,
    runId,
    locationId,
    testLabel: testLabel || `Codex sandbox request factory rehearsal ${new Date().toISOString().slice(0, 10)} ${runId.slice(0, 8)}`,
    fiscalYear,
    meetingDate,
    ...(grantCycleId !== undefined ? { grantCycleId, cycleCode } : {}),
    ...(documentLayout ? { documentLayout } : {}),
    ...(targetEnvironment === 'production' && isPreparedCycle(cycleCode) ? { preparedFixture: PREPARED_FIXTURE_CONTRACT } : {}),
    ...(targetEnvironment === 'production' ? {
      programDirectorId: programDirector.systemuserid,
      grantProgramId: preflight.grantProgram.grantprogramid,
      piContactId: cast.piContactId.toLowerCase(),
      liaisonContactId: cast.liaisonContactId.toLowerCase(),
      researchLeaderContactId: cast.researchLeaderContactId.toLowerCase(),
    } : {}),
  };
  if (values.preparedFixture === PREPARED_FIXTURE_CONTRACT) assertPreparedPackage(bundle);
  const createBody = compileBody(preflight, values, source, bundle?.version === 5 ? bundle.abstract : undefined,
    bundle?.version === 5 ? bundle.intakeFields : undefined);
  // A bundle manifest carries the validated bundle so execute never reads the
  // production source: destinations stay templates until the server assigns
  // the new request number.
  const plannedFiles = bundle ? planBundleFileCopies(bundle, { destinationLayout: documentLayout }) : [];
  // The combined Narrative-Bibliography file (D60) is part of what this run
  // promises: recorded in values and bound into the plan digest, so a
  // manifest cannot drop it without changing the reservation.
  if (plannedFiles.some((file) => file.kind === NARRATIVE_BIBLIOGRAPHY_KIND)) {
    values.narrativeBibliography = NARRATIVE_BIBLIOGRAPHY_BUILT;
  }
  // Likewise a reviewer copy built from the narrative and bibliography.
  if (plannedFiles.some((file) => file.kind === BUILT_REVIEWER_PROPOSAL_KIND)) {
    values.reviewerProposal = REVIEWER_PROPOSAL_BUILT;
  }
  // Likewise the people the attach_people step writes (after the create body,
  // which they are not part of); manifestPeople refuses a malformed plan.
  if (people) {
    values.people = people;
    manifestPeople({ values });
  }
  // A prepared reviewer fixture must actually plan a reviewer copy, copied or built.
  if (values.preparedFixture === PREPARED_FIXTURE_CONTRACT
      && !plannedFiles.some((file) => file.kind === 'reviewerProposal' || file.kind === BUILT_REVIEWER_PROPOSAL_KIND)) {
    throw Object.assign(new Error('Prepared fixture requires a reviewer proposal, or a narrative and bibliography to build one from.'), { code: 'factory_prepared_package_incomplete' });
  }
  // A bundle manifest expires when either the manifest TTL or the bundle
  // freshness window ends, whichever is earlier.
  const preparedAt = Date.now();
  const expiresAt = Math.min(preparedAt + MANIFEST_TTL_MS, bundle ? assertBundleFresh(bundle, preparedAt) : Infinity);
  return {
    kind: bundle ? MANIFEST_V4 : MANIFEST_V3,
    preparedAt: new Date(preparedAt).toISOString(),
    expiresAt: new Date(expiresAt).toISOString(),
    target: TARGET_URLS[targetEnvironment],
    ...(targetEnvironment === 'production' ? { targetEnvironment } : {}),
    recipe,
    values,
    expectedOrganization: {
      accountid: preflight.foundation.accountid,
      name: preflight.foundation.name,
    },
    expectedRequestType: preflight.grantOption,
    expectedAppUserId: preflight.appUser.systemuserid,
    expectedGraphSiteId: preflight.siteId,
    expectedGraphDriveId: preflight.driveId,
    source: {
      requestId: source.akoya_requestid,
      requestNumber: source.akoya_requestnum,
      requestType: source.akoya_requesttype,
      revision: source.revision,
      ...(bundle ? {
        dataverseHost: bundle.source.dataverseHost,
        exportedAt: bundle.exportedAt,
        bundleSha256: sha256(bundle),
      } : {}),
    },
    ...(bundle ? {
      bundle,
      plannedFiles,
      copyPolicy: { version: SANDBOX_REHEARSAL_COPY_POLICY.version, digest: copyPolicyDigest() },
      // F2 (Codex slice 6c-ii Stage C round 1): the reviews recipe's file
      // copies are governed by a SEPARATE policy (review-file-copy.js) from
      // the Basic/IA copyPolicy above; a reviews manifest must bind to it
      // too, so a stale review-file policy is caught the same way a stale
      // copyPolicy is -- never only for non-reviews recipes.
      ...(recipeSeedsReviewers(recipe) ? {
        reviewFilePolicy: { version: REVIEW_FILE_COPY_POLICY.version, digest: reviewFileCopyPolicyDigest() },
      } : {}),
    } : {}),
    createBody,
    createBodySha256: sha256(createBody),
    invariants: {
      exactlyOneCreate: true,
      retryOnAmbiguousCreate: false,
      retryOnAmbiguousFileUpload: false,
      deleteOrReset: false,
      expectedPayments: 0,
      expectedRegardingEmails: 0,
      expectedDynamicsLocations: 1,
      expectedSharePointFiles: plannedFiles.length,
    },
  };
}

/** Re-validate the embedded bundle and return its projected source Request. */
export function bundleSourceOf(manifest, { allowStale = false } = {}) {
  const bundle = readSourceBundle(manifest.bundle);
  if (sha256(manifest.bundle) !== manifest.source?.bundleSha256) throw new Error('Embedded source bundle hash mismatch.');
  const request = bundle.source.request;
  if (request.akoya_requestid !== String(manifest.source.requestId).toLowerCase()
      || request.akoya_requestnum !== manifest.source.requestNumber
      || request.revision !== manifest.source.revision
      || request.akoya_requesttype !== manifest.source.requestType
      || bundle.source.dataverseHost !== manifest.source.dataverseHost) {
    throw new Error('Embedded source bundle does not match the manifest source.');
  }
  // The current policy, or the earlier one a run may have been reserved
  // under (2026-12-03): that run keeps planning exactly as it did.
  const copyPolicy = copyPolicyForManifest(manifest);
  // F2: a `reviews` manifest must bind to the CURRENT review-file copy
  // policy (fail closed the same way a stale copyPolicy does above); a
  // non-`reviews` manifest carrying a `reviewFilePolicy` at all is refused
  // on the complement, since that recipe never plans reviewer-upload copies.
  if (recipeSeedsReviewers(manifest.recipe ?? 'basic')) {
    if (manifest.reviewFilePolicy?.version !== REVIEW_FILE_COPY_POLICY.version
        || manifest.reviewFilePolicy?.digest !== reviewFileCopyPolicyDigest()) {
      throw new Error('Manifest review-file copy policy does not match the current review-file copy policy; re-prepare.');
    }
  } else if (manifest.reviewFilePolicy) {
    throw new Error('Manifest carries a review-file copy policy for a non-reviews recipe; refusing.');
  }
  if (!allowStale) assertBundleFresh(bundle);
  return { bundle, request, copyPolicy };
}

/**
 * Compute the plan digest a reservation binds to (F2, Codex slice 6c-ii
 * Stage C round 1): moved out of scripts/rehearse-test-request-sandbox.mjs
 * into this shared helper so the runner's pre-lease check
 * (`assertRunMatchesManifestAndBundle`) can recompute the SAME digest from
 * the manifest plus the ledger's own reviewer-assignment addresses, rather
 * than trusting the run row's `planDigest` column alone.
 *
 * For `basic`/`initial_assessment` manifests this is BYTE-IDENTICAL to the
 * pre-F2 formula (key order and fields unchanged; no reviewer fields at
 * all) -- an existing reserved run's `planDigest` must still match after
 * this refactor, so this key order must never change without a migration
 * story.
 *
 * `reviewerAddressDigests` is every reviewer assignment's ALREADY-NORMALIZED
 * `addressSha256` for a `reviews` manifest (ignored otherwise), sorted (so a
 * same-key retry naming the same reviewers in a different order still
 * matches) plus the assignment count. This takes digests, never plaintext
 * addresses: `run-ledger.js`'s `listRunReviewerAssignments` never returns a
 * plaintext address (migration 054's own "no plaintext" posture), so the
 * runner's pre-lease recompute can only ever have the digest, and the
 * reservation script must normalize through `reviewerAddressSha256` itself
 * (exactly as it always has) BEFORE calling this helper, so both callers
 * feed it the same shape. `reviewFilePolicyDigest` binds the reviews-only
 * review-file copy policy (F2 change 3), so a stale review-file policy
 * changes the plan digest the same way a stale `copyPolicy` already does.
 */
export function computeRunPlanDigest({ manifest, reviewerAddressDigests = [] }) {
  return sha256({
    runId: manifest.values.runId,
    recipe: manifest.recipe,
    destinationRequestId: manifest.values.requestId,
    destinationLocationId: manifest.values.locationId,
    sourceRequestId: manifest.source.requestId,
    sourceRevision: manifest.source.revision,
    bundleSha256: manifest.source.bundleSha256,
    copyPolicyDigest: manifest.copyPolicy.digest,
    createBodySha256: manifest.createBodySha256,
    // Only a production manifest adds the key, so every sandbox digest is unchanged.
    ...(targetEnvironmentOf(manifest) === 'production' ? { targetEnvironment: 'production', target: manifest.target } : {}),
    // Only a single-submission manifest adds the key (J27 file destinations,
    // 2026-11-14), so every earlier digest is unchanged and the layout that
    // decides the copy destinations is bound to the reservation.
    ...(manifestDocumentLayout(manifest) ? { documentLayout: manifestDocumentLayout(manifest) } : {}),
    // Only a manifest that builds the combined Narrative-Bibliography file adds
    // the key (2026-11-15), so every earlier digest is unchanged.
    ...(manifestBuildsNarrativeBibliography(manifest) ? { narrativeBibliography: NARRATIVE_BIBLIOGRAPHY_BUILT } : {}),
    // Only a manifest that builds the reviewer copy adds the key (2026-12-03).
    ...(manifestBuildsReviewerProposal(manifest) ? { reviewerProposal: REVIEWER_PROPOSAL_BUILT } : {}),
    // Only a manifest that attaches the cast people adds the key (2026-12-04).
    // The PI contact and cycle code the rows are written with are bound too, so
    // an edited manifest cannot change who the PI row names or which cycle the
    // suggestions carry after the Request is created.
    ...(manifestPeople(manifest) ? {
      people: { ...manifestPeople(manifest), piContactId: manifest.values.piContactId, cycleCode: manifest.values.cycleCode ?? null },
    } : {}),
    ...(recipeSeedsReviewers(manifest.recipe ?? 'basic') ? {
      reviewerAddressDigests: [...reviewerAddressDigests].sort(),
      reviewerAssignmentCount: reviewerAddressDigests.length,
      reviewFilePolicyDigest: manifest.reviewFilePolicy.digest,
    } : {}),
  });
}

export function validateCloneManifest(manifest, { allowExpired = false, forExecute = false } = {}) {
  if (!['test-request-sandbox-rehearsal-manifest/v1', 'test-request-sandbox-rehearsal-manifest/v2', MANIFEST_V3, MANIFEST_V4].includes(manifest?.kind)) {
    throw new Error('Unsupported manifest kind.');
  }
  if (forExecute && ![MANIFEST_V3, MANIFEST_V4].includes(manifest.kind)) {
    throw new Error('Only a source-bound v3 or bundle v4 manifest can execute a sandbox clone.');
  }
  if (forExecute && (manifest.recipe ?? 'basic') !== 'basic') {
    throw new Error('Only a basic recipe manifest can execute the legacy one-shot sandbox clone.');
  }
  const targetEnvironment = targetEnvironmentOf(manifest);
  if (!Object.hasOwn(TARGET_URLS, targetEnvironment) || manifest.target !== TARGET_URLS[targetEnvironment]
      || !TARGET_HOSTS[targetEnvironment].includes(targetHostOf(manifest))) {
    throw new Error('Manifest target is not a registered Factory target.');
  }
  if (targetEnvironment === 'production') {
    if (forExecute) throw new Error('The legacy one-shot execute is sandbox-only; a production run goes through the ledger runner.');
    if (manifest.kind !== MANIFEST_V4 || (manifest.recipe ?? 'basic') !== 'basic'
        || !/^[0-9a-f-]{36}$/i.test(manifest.values?.programDirectorId || '')
        || !/^[0-9a-f-]{36}$/i.test(manifest.values?.grantProgramId || '')) {
      throw new Error('A production manifest must be a basic bundle manifest with a program director and grant program.');
    }
    const castIds = [manifest.values?.piContactId, manifest.values?.liaisonContactId, manifest.values?.researchLeaderContactId];
    if (!castIds.every((id) => GUID_SHAPE.test(id || '')) || new Set(castIds.map((id) => id.toLowerCase())).size !== castIds.length) {
      throw new Error('A production manifest must bind three different cast contacts as PI, Liaison and Research Leader.');
    }
  } else if (manifest.values?.piContactId != null || manifest.values?.liaisonContactId != null || manifest.values?.researchLeaderContactId != null) {
    throw new Error('A sandbox manifest never binds cast contacts.');
  }
  // The cast people plan (2026-12-04): production only, and well formed.
  if (manifestPeople(manifest) && targetEnvironment !== 'production') throw new Error('A sandbox manifest never attaches cast people.');
  const sourceBound = manifest.kind === MANIFEST_V3 || manifest.kind === MANIFEST_V4;
  if (sourceBound && (!/^[0-9a-f-]{36}$/i.test(manifest.source?.requestId || '') ||
      !manifest.source?.revision || !Number.isInteger(manifest.source?.requestType) ||
      !String(manifest.createBody?.akoya_title || '').startsWith('TEST: '))) {
    throw new Error('Source-bound manifest provenance is invalid.');
  }
  if (isBundleManifest(manifest)) {
    const { bundle, copyPolicy } = bundleSourceOf(manifest, { allowStale: allowExpired });
    // P3 (Opus round 1, 6c-ii Stage A): bundle.documents never carries a
    // reviewerUpload document (rejected at export time), so this count check
    // is Basic-recipe file plan only, never reviewer files. Stage C's
    // reviews-recipe file plan/count is a separate invariant over
    // bundle.reviewers[].files.
    // The J27 layout plans one more file than the bundle holds: the combined
    // Narrative-Bibliography PDF (bundle-file-copy.js planNarrativeBibliography).
    // A manifest prepared before that file existed plans only the bundle
    // documents; it stays valid and its run copies only those
    // (run-runner.js stepCopyFile slices the plan to the manifest's count).
    if (!bundleManifestFileCountOk(manifest, bundle, manifestDocumentLayout(manifest), manifestBuildsNarrativeBibliography(manifest), {
      policy: copyPolicy, buildsReviewerProposal: manifestBuildsReviewerProposal(manifest),
    })
        || manifest.invariants?.retryOnAmbiguousFileUpload !== false
        || !manifest.expectedGraphSiteId || !manifest.expectedGraphDriveId) {
      throw new Error('Bundle manifest file plan is invalid.');
    }
  }
  if (!manifest.expiresAt || (!allowExpired && Date.parse(manifest.expiresAt) <= Date.now())) throw new Error('Manifest is expired.');
  if (manifest.createBodySha256 !== sha256(manifest.createBody)) throw new Error('Manifest create body hash mismatch.');
  if (!guidEqual(manifest.createBody.akoya_requestid, manifest.values?.requestId) ||
      !guidEqual(manifest.createBody.wmkf_testcreationrunid, manifest.values?.runId) ||
      (!manifest.kind.endsWith('/v1') && (!/^[0-9a-f-]{36}$/i.test(manifest.values?.locationId || '') ||
        !/^[0-9a-f-]{36}$/i.test(manifest.expectedAppUserId || '')))) {
    throw new Error('Manifest identity mismatch.');
  }
  if (manifest.invariants?.exactlyOneCreate !== true || manifest.invariants?.retryOnAmbiguousCreate !== false) {
    throw new Error('Manifest create invariants are invalid.');
  }
}

async function getSourceRequestById(client, requestId, requestOptions = null) {
  const requestPath = `/akoya_requests(${requestId})?$select=${SOURCE_SELECT}`;
  const response = requestOptions
    ? await client.getWithOptions(requestPath, undefined, requestOptions)
    : await client.get(requestPath);
  if (response.status === 404) throw new Error('Source Request no longer exists.');
  return bodyOrThrow('source Request revalidation', response);
}

/**
 * Fence the source before a write. A v3 manifest re-reads its sandbox source;
 * a v4 manifest re-validates the embedded production bundle instead, because
 * the sandbox client must never read production. Called three separate times
 * by the script's executeManifest (pre-create, immediately pre-POST after
 * any GoVerify bypass, and post-observation) with different failure
 * semantics at each call site -- this function itself is identical each
 * time; callers decide whether a thrown error is fatal or a soft
 * verification failure.
 */
/** An ETag (W/"123") and a bare versionnumber ("123") name the same revision. */
function normalizeRevision(value) {
  if (value == null) return null;
  const match = /^W\/"(\d+)"$/.exec(String(value));
  return match ? match[1] : String(value);
}

export async function fenceSource(client, manifest, grantType, requestOptions = null) {
  let source;
  let sourceBundle = null;
  if (isBundleManifest(manifest)) {
    ({ bundle: sourceBundle, request: source } = bundleSourceOf(manifest));
    if (source.akoya_requesttype !== grantType) throw new Error('Bundle source is not a Grant Request for the sandbox Grant option.');
    if (targetEnvironmentOf(manifest) === 'production') {
      // Same org (MVP item 2): the live source must still be at the exported
      // revision, before the create and again at verify.
      const live = await getSourceRequestById(client, manifest.source.requestId, requestOptions);
      const liveRevision = live['@odata.etag'] || (live.versionnumber != null ? String(live.versionnumber) : null);
      if (normalizeRevision(liveRevision) === null || normalizeRevision(liveRevision) !== normalizeRevision(manifest.source.revision)) {
        throw new Error('Source Request changed since the bundle export.');
      }
      if (sourceBundle.version === 5) assertCopiedAbstractValue(sourceBundle.abstract, live.wmkf_abstract);
    }
  } else {
    source = assertSourceUnchanged(
      manifest.source,
      await getSourceRequestById(client, manifest.source.requestId, requestOptions),
      grantType,
    );
  }
  assertCopiedSourceValues(source, manifest.createBody);
  if (sourceBundle?.version === 5) assertCopiedAbstractValue(sourceBundle.abstract, manifest.createBody.wmkf_abstract);
  return source;
}

/** The preallocated destination GUID must be absent before the sole create POST. */
export async function checkPreallocatedRequestAbsent(client, requestId) {
  const existing = await client.get(`/akoya_requests(${requestId})?$select=akoya_requestid`);
  if (existing.status !== 404) {
    throw Object.assign(new Error(`Preallocated request GUID is not absent (status ${existing.status}).`), {
      code: 'preallocated_request_present',
    });
  }
}

/* -------------------------------------------------------------------- */
/* GoVerify bypass helpers (internal to createRequestWithGoverifyBypass) */
/* -------------------------------------------------------------------- */

async function getGoverifyWorkflow(client, requestOptions = null) {
  const fields = [
    'workflowid', 'workflowidunique', 'name', 'category', 'type', 'mode', 'primaryentity',
    'statecode', 'statuscode', 'componentstate', 'triggeroncreate', 'triggeronupdateattributelist',
    'modifiedon', 'versionnumber',
  ];
  const requestPath = `/workflows(${GOVERIFY_WORKFLOW.definitionId})?$select=${fields.join(',')}`;
  const response = requestOptions
    ? await client.getWithOptions(requestPath, undefined, requestOptions)
    : await client.get(requestPath);
  return bodyOrThrow('GoVerify workflow readback', response);
}

async function getGoverifyActivations(client, requestOptions = null) {
  const filter = `_parentworkflowid_value eq ${GOVERIFY_WORKFLOW.definitionId} and type eq 2`;
  const requestPath = '/workflows?$select=workflowid,name,type,primaryentity,statecode,statuscode,_parentworkflowid_value' +
    `&$filter=${encodeURIComponent(filter)}`;
  const response = requestOptions
    ? await client.getWithOptions(requestPath, undefined, requestOptions)
    : await client.get(requestPath);
  const body = bodyOrThrow('GoVerify activation readback', response);
  // $top=5 truncated old activation history without a continuation link,
  // hiding the current active version after repeated sandbox rehearsals.
  // Use a complete server page or stop; never infer state from a truncated set.
  if (body['@odata.nextLink']) throw new Error('GoVerify activation readback requires another page; refusing an incomplete state check.');
  return body.value || [];
}

async function assertGoverifyActivationState(client, expectedActive, requestOptions = null) {
  const activations = await getGoverifyActivations(client, requestOptions);
  const unexpectedIdentity = activations.find((workflow) =>
    workflow.name !== GOVERIFY_WORKFLOW.name ||
    workflow.primaryentity !== GOVERIFY_WORKFLOW.primaryEntity ||
    workflow.type !== 2 ||
    !guidEqual(workflow._parentworkflowid_value, GOVERIFY_WORKFLOW.definitionId));
  if (unexpectedIdentity) throw new Error('GoVerify activation identity mismatch.');
  const active = activations.filter((workflow) => workflow.statecode === 1 && workflow.statuscode === 2);
  const invalidInactive = activations.filter((workflow) =>
    workflow.statecode !== 1 && !(workflow.statecode === 0 && workflow.statuscode === 1));
  if (invalidInactive.length) {
    throw new Error(`Found ${invalidInactive.length} GoVerify activation(s) in an unexpected inactive state.`);
  }
  if (expectedActive && active.length !== 1) {
    throw new Error(`Expected one active GoVerify activation; found ${active.length} active of ${activations.length}.`);
  }
  if (!expectedActive && active.length !== 0) {
    throw new Error(`Expected no active GoVerify activation; found ${active.length}.`);
  }
  return activations;
}

function assertExpectedGoverifyWorkflow(workflow, expectedState) {
  const mismatches = [];
  if (!guidEqual(workflow.workflowid, GOVERIFY_WORKFLOW.definitionId)) mismatches.push('workflow ID');
  if (workflow.name !== GOVERIFY_WORKFLOW.name) mismatches.push('workflow name');
  if (workflow.primaryentity !== GOVERIFY_WORKFLOW.primaryEntity) mismatches.push('primary entity');
  if (workflow.category !== 0) mismatches.push('category');
  if (workflow.type !== 1) mismatches.push('type');
  if (workflow.mode !== 1) mismatches.push('mode');
  if (workflow.componentstate !== 0) mismatches.push('component state');
  if (workflow.triggeroncreate !== true) mismatches.push('create trigger');
  if (workflow.statecode !== expectedState.statecode) mismatches.push('state');
  if (workflow.statuscode !== expectedState.statuscode) mismatches.push('status');
  if (mismatches.length) {
    throw new Error(`GoVerify workflow precondition mismatch: ${mismatches.join(', ')}.`);
  }
}

async function setGoverifyWorkflowState(client, before, nextState, requestOptions = null) {
  const patchPath = `/workflows(${GOVERIFY_WORKFLOW.definitionId})`;
  const headers = { 'If-Match': before['@odata.etag'] };
  const response = requestOptions
    ? await client.patchWithOptions(patchPath, nextState, headers, requestOptions)
    : await client.patch(patchPath, nextState, headers);
  bodyOrThrow('GoVerify workflow state change', response);
  const after = await getGoverifyWorkflow(client, requestOptions);
  assertExpectedGoverifyWorkflow(after, nextState);
  await assertGoverifyActivationState(client, nextState.statecode === 1, requestOptions);
  return after;
}

/**
 * The paired GoVerify deactivate -> Request create -> GoVerify restore
 * sequence, in the same try/finally as the original single-file script: the
 * restore is unconditionally attempted whenever a deactivation was started,
 * regardless of whether the create succeeded, failed, or was ambiguous, and
 * can itself throw and mask/replace the create's own error (matching the
 * original executeManifest exactly).
 *
 * `journal(patch)` is called at every point the original script wrote a
 * receipt field before or after a dispatch; the caller (script or runner)
 * persists `patch` however it stores state (a merged file receipt, or a
 * ledger resource row). Patch shapes:
 *   - `{ goverifyBypass: {...} }` -- merge into the bypass state.
 *   - `{ createAttempted, createAttemptedAt }` -- before the create POST.
 *   - `{ createResponseStatus, createResponseReceivedAt }` -- after the POST.
 *   - `{ postCreateStepsSkipped, postCreateStepsSkippedReason }` -- set only
 *     from the restore's own failure paths (the outer catch-all fallback for
 *     every OTHER kind of post-create failure remains the caller's job, as
 *     it always has been).
 *
 * A signal fence (SIGINT/SIGTERM) is created and disposed inside this one
 * call only when `bypassGoverify` is true; it cannot span multiple bounded
 * runner invocations (see run-runner.js's per-call re-entry rules instead).
 *
 * Returns `{ created, goverifyBypass }` where `created` is the raw
 * `postWithOptions` response for the sole Request create.
 */
export async function createRequestWithGoverifyBypass({
  client, manifest, preflightBefore, bypassGoverify = false, journal,
}) {
  if (bypassGoverify && targetEnvironmentOf(manifest) === 'production') {
    throw Object.assign(new Error('The GoVerify bypass is never used on a production target.'), { code: 'create_rejected' });
  }
  let created;
  let goverifyBypass = null;
  let signalFence = null;
  let goverifyRestoreRequired = false;
  let createAttempted = false;
  try {
    if (bypassGoverify) {
      const workflowBefore = await getGoverifyWorkflow(client);
      assertExpectedGoverifyWorkflow(workflowBefore, { statecode: 1, statuscode: 2 });
      await assertGoverifyActivationState(client, true);
      goverifyBypass = {
        workflowId: workflowBefore.workflowid,
        workflowName: workflowBefore.name,
        originalVersionNumber: workflowBefore.versionnumber,
        deactivationAttemptedAt: new Date().toISOString(),
        restored: false,
        restoreVerified: false,
      };
      signalFence = createBypassSignalFence();
      // From this point forward a failed or ambiguous PATCH still requires
      // a readback and explicit restoration attempt in the finally block.
      goverifyRestoreRequired = true;
      await journal({ goverifyBypass });
      throwIfInterrupted(signalFence);
      goverifyBypass = { ...goverifyBypass, deactivationPatchAttemptedAt: new Date().toISOString() };
      await journal({ goverifyBypass });
      let workflowDeactivated;
      try {
        workflowDeactivated = await setGoverifyWorkflowState(
          client,
          workflowBefore,
          { statecode: 0, statuscode: 1 },
          { signal: signalFence.signal, timeoutMs: BYPASS_REQUEST_TIMEOUT_MS },
        );
      } catch (error) {
        // Keep the original failure (PATCH status/body, readback mismatch, or
        // activation-count assertion) so the manual-recheck reason below says
        // WHY deactivation was not verified instead of masking it.
        goverifyBypass = { ...goverifyBypass, deactivationError: String(error?.message || error).slice(0, 600) };
        throw error;
      }
      goverifyBypass = {
        ...goverifyBypass,
        deactivatedAt: new Date().toISOString(),
        deactivatedVersionNumber: workflowDeactivated.versionnumber,
      };
      await journal({ goverifyBypass });
      throwIfInterrupted(signalFence);
    }

    // Fence the source again after any optional automation change and just
    // before the sole Request POST.
    await fenceSource(
      client,
      manifest,
      preflightBefore.grantOption.value,
      signalFence ? { signal: signalFence.signal, timeoutMs: BYPASS_REQUEST_TIMEOUT_MS } : null,
    );
    throwIfInterrupted(signalFence);

    const createAttemptedAt = new Date().toISOString();
    createAttempted = true;
    await journal({ createAttempted: true, createAttemptedAt });
    const createRequestOptions = { timeoutMs: CREATE_REQUEST_TIMEOUT_MS };
    if (signalFence) createRequestOptions.signal = signalFence.signal;
    created = await client.postWithOptions('/akoya_requests', manifest.createBody, {
      Prefer: 'return=representation',
    }, createRequestOptions);
    await journal({ createResponseStatus: created.status, createResponseReceivedAt: new Date().toISOString() });
  } finally {
    try {
      if (goverifyRestoreRequired) {
        goverifyBypass = { ...goverifyBypass, restoreAttemptedAt: new Date().toISOString() };
        try {
          await journal({ goverifyBypass });
        } catch (error) {
          // A journal I/O failure must not prevent the safety restoration.
          goverifyBypass = { ...goverifyBypass, restoreIntentPersistError: error.message };
        }
        let workflowRestored;
        try {
          if (isGoverifyDeactivationUncertain(goverifyBypass)) {
            const reason = 'GoVerify deactivation PATCH was attempted but its inactive state was not verified; the server may still commit it. Manually recheck the workflow before resuming.'
              + (goverifyBypass.deactivationError ? ` Deactivation error: ${goverifyBypass.deactivationError}` : '');
            goverifyBypass = {
              ...goverifyBypass,
              restoreVerified: false,
              restoreManualRecheckRequired: true,
              restoreManualRecheckReason: reason,
              restoreError: reason,
            };
            const patch = { goverifyBypass };
            if (createAttempted) {
              patch.postCreateStepsSkipped = true;
              patch.postCreateStepsSkippedReason = reason;
            }
            await journal(patch);
            throw new Error(`${reason} Workflow ID: ${goverifyBypass.workflowId}.`);
          }
          const restoreOptions = { timeoutMs: BYPASS_REQUEST_TIMEOUT_MS };
          const workflowCurrent = await getGoverifyWorkflow(client, restoreOptions);
          workflowRestored = workflowCurrent;
          if (workflowCurrent.statecode === 0 && workflowCurrent.statuscode === 1) {
            assertExpectedGoverifyWorkflow(workflowCurrent, { statecode: 0, statuscode: 1 });
            workflowRestored = await setGoverifyWorkflowState(
              client,
              workflowCurrent,
              { statecode: 1, statuscode: 2 },
              restoreOptions,
            );
          } else {
            assertExpectedGoverifyWorkflow(workflowCurrent, { statecode: 1, statuscode: 2 });
            goverifyBypass = { ...goverifyBypass, restoreWasAlreadyActive: true };
          }
        } catch (error) {
          goverifyBypass = {
            ...goverifyBypass,
            restoreError: error.message,
            restored: false,
            restoreVerified: false,
          };
          const patch = { goverifyBypass };
          if (createAttempted) {
            patch.postCreateStepsSkipped = true;
            patch.postCreateStepsSkippedReason = 'GoVerify restoration failed; inspect the destination Request by its preallocated GUID.';
          }
          await journal(patch);
          throw error;
        }
        goverifyBypass = {
          ...goverifyBypass,
          restored: true,
          restoreVerified: true,
          restoredAt: new Date().toISOString(),
          restoredVersionNumber: workflowRestored.versionnumber,
        };
        await journal({ goverifyBypass });
      }
    } finally {
      signalFence?.dispose();
    }
  }
  throwIfInterrupted(signalFence);
  if (!created?.ok) bodyOrThrow('single Request create', created);
  return { created, goverifyBypass };
}

/** Fresh readback of the just-created Request, for correctMeetingDate's precondition. */
export async function readRequestForCorrection(client, requestId) {
  return getRequest(client, requestId);
}

/**
 * ETag-guarded, single-shot, never-retried meeting-date correction. `request`
 * must be a fresh readback (readRequestForCorrection) taken immediately
 * before this call in the SAME invocation, since the ETag is not re-fetched.
 * `journal(patch)` merges into `meetingDateCorrection`.
 */
export async function correctMeetingDate(client, manifest, request, journal) {
  if (!guidEqual(request.akoya_requestid, manifest.values.requestId) ||
      !guidEqual(request.wmkf_testcreationrunid, manifest.values.runId) ||
      !guidEqual(request._createdby_value, manifest.expectedAppUserId) ||
      !guidEqual(request._ownerid_value, manifest.expectedAppUserId) ||
      request.wmkf_istestrequest !== true || !request['@odata.etag']) {
    throw new Error('Fresh synthetic Request readback failed the meeting-date correction precondition.');
  }
  const desired = manifest.values.meetingDate;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desired)) throw new Error('Manifest meeting date is invalid.');
  const before = request.wmkf_meetingdate || null;
  let correction = { desired, before, patchAttempted: false };
  if (String(before).slice(0, 10) === desired) return request;
  // Production never re-writes the date (owner, S546): the PATCH exists to undo
  // the sandbox's WMKF_Set Meeting Date business rule, which production lacks,
  // and a post-create update would reach automation with no precedent.
  if (targetEnvironmentOf(manifest) === 'production') {
    throw Object.assign(
      new Error(`Production create returned meeting date ${String(before).slice(0, 10) || 'empty'}, not ${desired}; no correction is written in production.`),
      { code: 'meeting_date_readback_mismatch' },
    );
  }

  correction = { ...correction, patchAttempted: true, patchAttemptedAt: new Date().toISOString() };
  await journal(correction);
  let patched = null;
  let patchError = null;
  try {
    patched = await client.patch(
      `/akoya_requests(${request.akoya_requestid})`,
      { wmkf_meetingdate: desired },
      { 'If-Match': request['@odata.etag'] },
    );
    correction = {
      ...correction,
      patchResponseStatus: patched.status,
      patchResponseReceivedAt: new Date().toISOString(),
    };
    await journal(correction);
  } catch (error) {
    patchError = error;
    correction = {
      ...correction,
      patchResponseError: error.message,
      patchResponseReceivedAt: new Date().toISOString(),
    };
    await journal(correction);
  }
  // The one-field PATCH is never retried. A lost response is reconciled by
  // rereading the same Request and exact date/marker/owner identities.
  const after = await getRequest(client, request.akoya_requestid);
  correction = { ...correction, after: after.wmkf_meetingdate || null, readbackAt: new Date().toISOString() };
  await journal(correction);
  if (!guidEqual(after.akoya_requestid, manifest.values.requestId) ||
      !guidEqual(after.wmkf_testcreationrunid, manifest.values.runId) ||
      after.wmkf_istestrequest !== true ||
      !guidEqual(after._createdby_value, manifest.expectedAppUserId) ||
      !guidEqual(after._ownerid_value, manifest.expectedAppUserId) ||
      String(after.wmkf_meetingdate || '').slice(0, 10) !== desired) {
    if (patchError) {
      throw Object.assign(new Error('Meeting-date PATCH outcome is ambiguous; no retry is allowed.', { cause: patchError }), {
        code: 'meeting_date_patch_failed',
      });
    }
    bodyOrThrow('single meeting-date correction', patched);
    throw Object.assign(new Error('Meeting-date correction readback did not match the planned Request state.'), {
      code: 'meeting_date_readback_mismatch',
    });
  }
  return after;
}

/**
 * App-owned SharePoint document-location provisioning: exactly one create
 * with the preallocated location GUID, reconciled by that GUID on any
 * ambiguous response, never a second POST. `journal(patch)` merges into
 * `locationProvision`.
 */
export async function provisionSharePointLocation(client, graph, sharePointTarget, manifest, request, journal) {
  if (!guidEqual(request.akoya_requestid, manifest.values.requestId) ||
      !guidEqual(request.wmkf_testcreationrunid, manifest.values.runId) ||
      !guidEqual(request._createdby_value, manifest.expectedAppUserId) ||
      !guidEqual(request._ownerid_value, manifest.expectedAppUserId) ||
      request.wmkf_istestrequest !== true || !request.akoya_requestnum) {
    throw new Error('Fresh synthetic Request readback failed the location-create precondition.');
  }
  const sharePoint = sharePointTarget();
  if (!sharePoint.registered || sharePoint.key !== 'akoyago-shared') {
    throw new Error('The configured SharePoint site is not the registered akoyaGO site.');
  }
  const parent = await getRequestLibraryParent(client);
  const folder = expectedRequestFolder(request.akoya_requestnum, request.akoya_requestid);
  const existing = await getLocations(client, request.akoya_requestid);
  if (existing.length > 0) {
    throw new Error(`Expected no preexisting Request location before app provisioning; found ${existing.length}.`);
  }
  let provision = {
    parentId: parent.sharepointdocumentlocationid,
    folder,
    graphFolderAttempted: true,
    graphFolderAttemptedAt: new Date().toISOString(),
  };
  await journal(provision);
  const graphFolder = await graph.ensureFolderPath(REQUEST_LIBRARY, folder);
  provision = { ...provision, graphFolder, graphFolderReadyAt: new Date().toISOString() };
  await journal(provision);

  const body = {
    sharepointdocumentlocationid: manifest.values.locationId,
    name: 'Documents on Default Site 1',
    relativeurl: folder,
    servicetype: 0,
    locationtype: 0,
    'regardingobjectid_akoya_request@odata.bind': `/akoya_requests(${request.akoya_requestid})`,
    'parentsiteorlocation_sharepointdocumentlocation@odata.bind':
      `/sharepointdocumentlocations(${parent.sharepointdocumentlocationid})`,
  };
  provision = { ...provision, locationCreateAttempted: true, locationCreateAttemptedAt: new Date().toISOString() };
  await journal(provision);
  const created = await client.post('/sharepointdocumentlocations', body, { Prefer: 'return=representation' });
  provision = { ...provision, createResponseStatus: created.status, createResponseReceivedAt: new Date().toISOString() };
  await journal(provision);
  // A dropped response is reconciled by the preallocated ID. Never issue a
  // second POST: Dataverse and Graph cannot participate in one transaction.
  const readback = await getLocations(client, request.akoya_requestid);
  if (readback.length !== 1 ||
      !guidEqual(readback[0].sharepointdocumentlocationid, manifest.values.locationId) ||
      !guidEqual(readback[0]._parentsiteorlocation_value, parent.sharepointdocumentlocationid) ||
      !guidEqual(readback[0]._createdby_value, manifest.expectedAppUserId) ||
      !guidEqual(readback[0]._ownerid_value, manifest.expectedAppUserId) ||
      readback[0].relativeurl !== folder) {
    bodyOrThrow('single Request document-location create', created);
    throw new Error('Request document-location readback did not match the planned identity and parent.');
  }
  provision = { ...provision, locationId: readback[0].sharepointdocumentlocationid };
  await journal(provision);
  return { folder, parentId: parent.sharepointdocumentlocationid, graphFolder };
}

/**
 * The 60-second observation window: polls every `pollMs` until `observationMs`
 * elapses, keeping only the last snapshot (matching the original script,
 * which discards intermediate polls). `observationMs`/`pollMs`/`sleep` are
 * injectable so tests never wait 60 real seconds; defaults match the
 * original constants.
 */
export async function observe(client, requestId, {
  observationMs = OBSERVATION_MS, pollMs = POLL_MS, sleep: sleepFn = sleep,
} = {}) {
  const deadline = Date.now() + observationMs;
  let snapshot = null;
  do {
    const [request, locations, payments, emails] = await Promise.all([
      getRequest(client, requestId),
      getLocations(client, requestId),
      getPayments(client, requestId),
      getEmails(client, requestId),
    ]);
    snapshot = { request, locations, payments, emails };
    if (Date.now() < deadline) await sleepFn(Math.min(pollMs, deadline - Date.now()));
  } while (Date.now() < deadline);
  snapshot.locationParents = await resolveLocationParents(client, snapshot.locations);
  return snapshot;
}

/**
 * Folder census under the destination Request folder. `maxDepth` counts
 * folder levels below the Request folder itself (`Graph listFiles` walks
 * depth 0..maxDepth inclusive), so the default of 3 reaches
 * `Reviewer_Uploads/<reviewer>/attempt_<id>/` but NOT a folder nested inside
 * an attempt folder. Verifiers that must see everything under a deeper
 * tree pass a larger `maxDepth` (Codex slice review round 1, F4).
 *
 * `failOnTruncation` and `failOnDepthLimit` are both on: a census that
 * silently stopped at `maxFiles`, or silently declined to enter a folder at
 * the depth boundary, would report MISSING files rather than the EXTRA ones
 * it never saw, which is the wrong direction for a verifier (Codex slice
 * review round 2). The caller records the thrown `graph_file_list_truncated`
 * error as a Graph inspection failure. The census still sees files only: an
 * EMPTY rogue folder is invisible at any depth (accepted limit).
 */
export const SHAREPOINT_CENSUS_DEFAULTS = Object.freeze({ maxDepth: 3, maxFiles: 100, totalTimeoutMs: 30_000 });

export async function listSharePointFiles(graph, observation, options = {}) {
  if (observation.locations.length !== 1 || observation.locationParents.length !== 1) return null;
  const location = observation.locations[0];
  const parent = observation.locationParents[0];
  if (!parent?.relativeurl || !location.relativeurl) return null;
  const maxDepth = Number.isInteger(options.maxDepth) && options.maxDepth >= SHAREPOINT_CENSUS_DEFAULTS.maxDepth
    ? options.maxDepth : SHAREPOINT_CENSUS_DEFAULTS.maxDepth;
  return graph.listFiles(parent.relativeurl, location.relativeurl, {
    recursive: true,
    maxDepth,
    maxFiles: SHAREPOINT_CENSUS_DEFAULTS.maxFiles,
    totalTimeoutMs: SHAREPOINT_CENSUS_DEFAULTS.totalTimeoutMs,
    failOnTruncation: true,
    failOnDepthLimit: true,
  });
}

/** Pure verification: the original script's `verify`, with regarding emails described and a production Foundation branch. */
export function verifyClone(manifest, preflightBefore, observation, files, foundationAfter, contactsAfter, fileCopies = null) {
  const failures = [];
  const request = observation.request;
  failures.push(...verifyCloneRequestReadback(manifest, request));
  if (targetEnvironmentOf(manifest) === 'production') {
    // Slice B: the create body bound the cast PI and Liaison; both must read back.
    if (!guidEqual(request._wmkf_projectleader_value, manifest.values.piContactId)) failures.push('cast PI mismatch');
    if (!guidEqual(request._akoya_primarycontactid_value, manifest.values.liaisonContactId)) failures.push('cast Liaison mismatch');
    if (!guidEqual(request._wmkf_researchleader_value, manifest.values.researchLeaderContactId)) failures.push('cast Research Leader mismatch');
  }
  if (!request.akoya_requestnum) failures.push('server request number missing');
  if (manifest.values.preparedFixture === PREPARED_FIXTURE_CONTRACT && request.wmkf_readyforreview === true) failures.push('prepared fixture became ready before finalization');
  if (request.wmkf_phaseiistatus != null) failures.push('Phase II status unexpectedly populated');
  if (request.akoya_recommendedamount != null) failures.push('recommended amount unexpectedly populated');
  if (request.akoya_originalgrantamount != null) failures.push('original grant amount unexpectedly populated');
  if (request.akoya_submissionaccepted !== false) failures.push('submission accepted is not the verified false default');
  if (observation.payments.length !== 0) failures.push(`created ${observation.payments.length} payment row(s)`);
  if (observation.emails.length !== 0) {
    // Named for the owner's characterization (plan P5 expected-outcome note), never by subject.
    const described = observation.emails.map((email) => `${email.directioncode === false ? 'incoming' : 'outgoing'} status ${email.statecode}/${email.statuscode}`
      + ` ${email.senton ? 'sent' : 'unsent'}, created ${email.createdon} by ${email._createdby_value}`);
    failures.push(`created ${observation.emails.length} regarding email row(s): ${described.join('; ')}`);
  }
  if (observation.locations.length !== 1) failures.push(`expected one Dynamics SharePoint location, found ${observation.locations.length}`);
  if (observation.locationParents.length !== 1 || !observation.locationParents[0]?.relativeurl) failures.push('SharePoint parent did not resolve');
  if (observation.locations.length === 1) {
    const location = observation.locations[0];
    const expectedFolder = expectedRequestFolder(request.akoya_requestnum, manifest.values.requestId);
    if (!guidEqual(location.sharepointdocumentlocationid, manifest.values.locationId)) failures.push('SharePoint location ID mismatch');
    if (location.relativeurl !== expectedFolder) failures.push('SharePoint folder path mismatch');
    if (!guidEqual(location._createdby_value, manifest.expectedAppUserId)) failures.push('SharePoint location creator mismatch');
    if (!guidEqual(location._ownerid_value, manifest.expectedAppUserId)) failures.push('SharePoint location owner mismatch');
    if (observation.locationParents.length === 1 &&
        !guidEqual(observation.locationParents[0]?.sharepointdocumentlocationid, preflightBefore.requestLibraryParent.sharepointdocumentlocationid)) {
      failures.push('SharePoint location parent identity mismatch');
    }
  }
  if (!Array.isArray(files)) failures.push('SharePoint folder could not be inspected');
  else if (fileCopies) {
    if (fileCopies.length !== manifest.invariants.expectedSharePointFiles) {
      failures.push(`journaled ${fileCopies.length} file copies; manifest expected ${manifest.invariants.expectedSharePointFiles}`);
    }
    failures.push(...verifyCopiedFiles(fileCopies, files));
  } else if (files.length !== 0) failures.push(`SharePoint folder contains ${files.length} file(s)`);

  // A production run checks the Foundation account and Contacts against its
  // pre-create baseline instead (foundation-transition.js, applied by the
  // runner's verify step); this pair is read seconds apart inside verify.
  const production = targetEnvironmentOf(manifest) === 'production';
  const accountChanges = production ? [] : compareSnapshots(
    [preflightBefore.foundation],
    [foundationAfter],
    'accountid',
  );
  const contactChanges = production ? [] : compareSnapshots(preflightBefore.contacts, contactsAfter, 'contactid');
  if (accountChanges.length) failures.push('Foundation account changed during rehearsal');
  if (contactChanges.length) failures.push(`${contactChanges.length} Foundation contact row(s) changed during rehearsal`);

  return { ok: failures.length === 0, failures, accountChanges, contactChanges };
}

/**
 * Final, manifest-authoritative byte re-check by stable ID, injected via a
 * GraphService-shaped object rather than a dynamic import.
 */
export async function reverifyClone(graph, fileCopies) {
  return reverifyCopiedItems(fileCopies, {
    getFileMetadataById: (driveId, itemId) => graph.getFileMetadataById(driveId, itemId),
    downloadFile: (driveId, itemId) => graph.downloadFile(driveId, itemId),
  });
}
