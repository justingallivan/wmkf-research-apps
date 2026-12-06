#!/usr/bin/env node

/**
 * READ-ONLY owner-review report: production reviewer-suggestion rows that
 * applicant ingestion (before #698) took off Removed in Invite Reviewers by
 * setting Recommended on a staff removal.
 *
 * Population: wmkf_selected eq false, wmkf_applicantdisposition eq Recommended,
 * not declined. Each row's own Dataverse audit history is read and classified
 * by scripts/lib/applicant-retagged-removal-classifier.cjs. Only `proven` rows
 * (staff removal while the disposition was null, then a later null ->
 * Recommended re-tag, nothing after) may go into a repair manifest, and only
 * after the owner reviews this report. This script writes nothing to Dataverse.
 *
 * Every Dataverse call is a GET through the interlocked client; the only POST
 * is the OAuth token request. It never calls the Workbench applicant-reviewers
 * GET, whose handler runs ingestion.
 *
 * Usage (the owner runs this; it reads production):
 *   DATAVERSE_ALLOW_PROD_READS=yes \
 *     node scripts/report-applicant-retagged-removals.mjs \
 *     [--request=<request GUID>] \
 *     [--output=<file name>.json]   (written to outputs/applicant-retag-repair/)
 *
 * The report holds reviewer names and audit actors: it is written mode 0600
 * under outputs/ (gitignored) and must not be committed.
 */

import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client');
const { classifyRetaggedRemoval, RECOMMENDED } = require('./lib/applicant-retagged-removal-classifier.cjs');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXPECTED_TARGET_HOST = 'wmkf.crm.dynamics.com';
const ENTITY = 'wmkf_appreviewersuggestion';
const ENTITY_SET = 'wmkf_appreviewersuggestions';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const AUDITED_FIELDS = ['wmkf_selected', 'wmkf_applicantdisposition', 'wmkf_declined', 'wmkf_sources'];
const TRACKED_FIELDS = new Set([
  ...AUDITED_FIELDS,
  'wmkf_suggestionlabel', 'wmkf_grantcyclecode', 'wmkf_programarea', 'wmkf_matchreason',
  'wmkf_invited', 'wmkf_emailsentat', 'wmkf_responsetype', 'wmkf_accepted',
  'wmkf_externaltokenrevoked', 'wmkf_reviewstatus',
]);
const HISTORY_PAGE_SIZE = 50;
const MAX_HISTORY_PAGES = 40;
const MAX_POPULATION_PAGES = 50;

function arg(name) {
  const prefix = `--${name}=`;
  return process.argv.find((value) => value.startsWith(prefix))?.slice(prefix.length) ?? null;
}

function invariant(condition, message) {
  if (!condition) throw new Error(`Safety invariant failed: ${message}`);
}

function bodyOrThrow(label, response) {
  if (!response.ok) throw new Error(`${label} failed (${response.status}): ${String(response.text || '').slice(0, 300)}`);
  return response.body;
}

function formatted(row, key) {
  return row?.[`${key}@OData.Community.Display.V1.FormattedValue`] ?? null;
}

// System bookkeeping an update can carry; never evidence of another writer.
const BOOKKEEPING_FIELDS = new Set(['modifiedon', '_modifiedby_value', '_modifiedonbehalfby_value', 'versionnumber']);

function attributeKeys(value) {
  if (!value || typeof value !== 'object') return [];
  return Object.keys(value).filter((key) => !key.startsWith('@') && !key.includes('@OData.'));
}

function plainDelta(value) {
  const out = {};
  for (const key of attributeKeys(value)) if (TRACKED_FIELDS.has(key)) out[key] = value[key];
  return out;
}

// Attribute names Dataverse could not render in this detail; any makes the
// delta incomplete.
function auditDiagnostics(detail) {
  const names = (value) => (Array.isArray(value) ? value : value && typeof value === 'object' ? Object.keys(value).filter((k) => !k.startsWith('@')) : [])
    .map(String);
  return [...names(detail.InvalidNewValueAttributes), ...names(detail.DeletedAttributes)].sort();
}

// Names only (no values) of other attributes an audit detail changed.
function untrackedFields(detail) {
  const keys = new Set([...attributeKeys(detail.OldValue), ...attributeKeys(detail.NewValue)]);
  return [...keys].filter((key) => !TRACKED_FIELDS.has(key) && !BOOKKEEPING_FIELDS.has(key)).sort();
}

function operationName(record) {
  const label = formatted(record, 'operation') ?? formatted(record, 'action');
  if (label) return /create/i.test(label) ? 'Create' : /update/i.test(label) ? 'Update' : String(label);
  // Dataverse audit operation codes: 1 Create, 2 Update, 3 Delete.
  return record?.operation === 1 ? 'Create' : record?.operation === 2 ? 'Update' : String(record?.operation ?? 'unknown');
}

const OUTPUT_DIR = path.join(ROOT, 'outputs', 'applicant-retag-repair');

/**
 * The report holds reviewer names and audit actors, so it stays in the
 * gitignored private directory: a bare file name only, no other path.
 */
function resolveOutput(requested) {
  const name = requested || `report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  invariant(/^[A-Za-z0-9._-]+\.json$/.test(name) && !name.startsWith('.'), '--output must be a bare .json file name');
  fs.mkdirSync(OUTPUT_DIR, { recursive: true, mode: 0o700 });
  const realDir = fs.realpathSync(OUTPUT_DIR);
  invariant(realDir === path.join(fs.realpathSync(ROOT), 'outputs', 'applicant-retag-repair'), 'output directory must not be a symlink');
  const output = path.join(realDir, name);
  invariant(!fs.existsSync(output), `${name} already exists; choose a new name`);
  return output;
}

async function readHistory(client, suggestionId) {
  const target = encodeURIComponent(JSON.stringify({ '@odata.id': `${ENTITY_SET}(${suggestionId})` }));
  const headers = { Prefer: 'odata.include-annotations="*"' };
  const events = [];
  let cookie = null;
  for (let page = 1; page <= MAX_HISTORY_PAGES; page += 1) {
    const paging = encodeURIComponent(JSON.stringify({
      Count: HISTORY_PAGE_SIZE, PageNumber: page, ReturnTotalRecordCount: false, ...(cookie ? { PagingCookie: cookie } : {}),
    }));
    const response = await client.get(
      `/RetrieveRecordChangeHistory(Target=@target,PagingInfo=@paginginfo)?@target=${target}&@paginginfo=${paging}`,
      headers,
    );
    if (!response.ok) return { complete: false, status: response.status, events };
    const collection = response.body?.AuditDetailCollection;
    if (!Array.isArray(collection?.AuditDetails)) return { complete: false, status: response.status, events };
    for (const detail of collection.AuditDetails) {
      const record = detail.AuditRecord || {};
      // A detail without its AuditRecord keeps null id/time/operation, which
      // the classifier treats as insufficient evidence.
      events.push({
        auditId: record.auditid ?? null,
        createdOn: record.createdon ?? null,
        operation: record.auditid ? operationName(record) : null,
        transactionId: record.transactionid ?? null,
        actor: formatted(record, '_userid_value') ?? record._userid_value ?? null,
        callingActor: formatted(record, '_callinguserid_value') ?? record._callinguserid_value ?? null,
        oldValue: plainDelta(detail.OldValue),
        newValue: plainDelta(detail.NewValue),
        untrackedFields: untrackedFields(detail),
        auditDiagnostics: auditDiagnostics(detail),
      });
    }
    if (collection.MoreRecords !== true) return { complete: true, status: response.status, events };
    if (typeof collection.PagingCookie !== 'string' || !collection.PagingCookie || collection.PagingCookie === cookie) {
      return { complete: false, status: response.status, events };
    }
    cookie = collection.PagingCookie;
  }
  return { complete: false, status: 'page_cap', events };
}

async function main() {
  loadEnvLocal();
  const requestGiven = process.argv.some((value) => value === '--request' || value.startsWith('--request='));
  const requestFilter = arg('request');
  // An empty or malformed value (an unset shell variable) must not widen a
  // scoped review to every request.
  invariant(!requestGiven || GUID.test(requestFilter || ''), '--request must be a GUID (use --request=<GUID>)');
  const output = resolveOutput(arg('output'));
  invariant(process.env.DATAVERSE_ALLOW_PROD_READS === 'yes', 'DATAVERSE_ALLOW_PROD_READS must equal "yes"');
  invariant(process.env.DATAVERSE_TARGET_INTERLOCK === 'on', 'DATAVERSE_TARGET_INTERLOCK must equal "on"');
  const resource = process.env.DYNAMICS_URL;
  let host = null;
  try { host = new URL(resource).hostname.toLowerCase(); } catch { /* checked below */ }
  invariant(host === EXPECTED_TARGET_HOST, `DYNAMICS_URL must target ${EXPECTED_TARGET_HOST}`);

  const { isCandidateOnlyRow, OUTCOME_GUARD_FIELDS } = await import('../shared/utils/reviewer-engagement-policy.js');
  const token = await getAccessToken(resource);
  const client = createClient({ resourceUrl: resource, token });

  // Audit coverage now (historical coverage is not provable from metadata).
  const entityAudit = bodyOrThrow('entity audit metadata', await client.get(
    `/EntityDefinitions(LogicalName='${ENTITY}')?$select=LogicalName,IsAuditEnabled`,
  ));
  const attributeAudit = {};
  for (const field of AUDITED_FIELDS) {
    const meta = bodyOrThrow(`${field} audit metadata`, await client.get(
      `/EntityDefinitions(LogicalName='${ENTITY}')/Attributes(LogicalName='${field}')?$select=LogicalName,IsAuditEnabled`,
    ));
    attributeAudit[field] = meta?.IsAuditEnabled?.Value ?? null;
  }

  const select = [...new Set([
    'wmkf_appreviewersuggestionid', '_wmkf_request_value', '_wmkf_potentialreviewer_value',
    'wmkf_selected', 'wmkf_applicantdisposition', 'wmkf_declined', 'wmkf_sources',
    'wmkf_suggestionlabel', 'wmkf_grantcyclecode', 'wmkf_programarea', 'wmkf_matchreason',
    'createdon', 'modifiedon', '_createdby_value', '_modifiedby_value',
    ...OUTCOME_GUARD_FIELDS,
  ])].join(',');
  const filter = [
    'wmkf_selected eq false',
    `wmkf_applicantdisposition eq ${RECOMMENDED}`,
    '(wmkf_declined eq false or wmkf_declined eq null)',
    ...(requestFilter ? [`_wmkf_request_value eq ${requestFilter}`] : []),
  ].join(' and ');
  const rows = [];
  // A unique tiebreaker keeps pages stable across equal creation times.
  let next = `/${ENTITY_SET}?$select=${select}&$filter=${encodeURIComponent(filter)}`
    + `&$orderby=${encodeURIComponent('createdon asc,wmkf_appreviewersuggestionid asc')}`;
  let populationComplete = false;
  for (let page = 0; page < MAX_POPULATION_PAGES && next; page += 1) {
    const body = bodyOrThrow('candidate population', await client.get(next, {
      Prefer: 'odata.include-annotations="*",odata.maxpagesize=200',
    }));
    rows.push(...(body.value || []));
    next = body['@odata.nextLink'] || null;
    if (!next) populationComplete = true;
  }
  const seen = new Set();
  const duplicateIds = [];
  for (const row of rows) {
    const id = String(row.wmkf_appreviewersuggestionid).toLowerCase();
    if (seen.has(id)) duplicateIds.push(id);
    seen.add(id);
  }
  if (duplicateIds.length > 0) populationComplete = false;

  const results = [];
  const unique = rows.filter((row, index) => rows.findIndex((r) => (
    String(r.wmkf_appreviewersuggestionid).toLowerCase() === String(row.wmkf_appreviewersuggestionid).toLowerCase()
  )) === index);
  for (const row of unique) {
    const id = row.wmkf_appreviewersuggestionid;
    const history = await readHistory(client, id);
    const classification = classifyRetaggedRemoval({
      row, events: history.events, historyComplete: history.complete, isCandidateOnlyRow,
    });
    results.push({
      suggestionId: id,
      etag: row['@odata.etag'] ?? null,
      requestId: row._wmkf_request_value ?? null,
      request: formatted(row, '_wmkf_request_value'),
      potentialReviewerId: row._wmkf_potentialreviewer_value ?? null,
      reviewer: formatted(row, '_wmkf_potentialreviewer_value'),
      current: {
        sources: row.wmkf_sources ?? null,
        matchReason: row.wmkf_matchreason ?? null,
        createdOn: row.createdon ?? null,
        modifiedOn: row.modifiedon ?? null,
        modifiedBy: formatted(row, '_modifiedby_value'),
      },
      history: { complete: history.complete, status: history.status, events: history.events.length },
      ...classification,
    });
  }

  const counts = results.reduce((acc, r) => ({ ...acc, [r.decision]: (acc[r.decision] || 0) + 1 }), {});
  const report = {
    kind: 'applicant-retagged-removals-report',
    observedAt: new Date().toISOString(),
    targetHost: host,
    requestFilter,
    mode: 'GET-only (OAuth token POST only); no Dataverse writes',
    auditCoverageNow: { entity: entityAudit?.IsAuditEnabled?.Value ?? null, attributes: attributeAudit },
    populationComplete,
    pagingAnomalies: { duplicateIds },
    population: unique.length,
    counts,
    approvalRule: 'Only `proven` rows may enter a repair manifest, after owner review. A repair sets wmkf_applicantdisposition to null with the reviewed ETag and changes nothing else.',
    rows: results,
  };

  // Exclusive create: never truncate (or inherit the permissions of) a file
  // that already exists.
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
  console.log(JSON.stringify({ output: path.relative(ROOT, output), populationComplete, population: unique.length, counts, auditCoverageNow: report.auditCoverageNow }, null, 2));
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
