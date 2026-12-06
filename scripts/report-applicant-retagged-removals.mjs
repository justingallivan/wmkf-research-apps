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
 *     [--output=outputs/applicant-retag-repair/report-YYYY-MM-DD.json]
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

function plainDelta(value) {
  if (!value || typeof value !== 'object') return {};
  const out = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key.startsWith('@') || key.includes('@OData.')) continue;
    if (TRACKED_FIELDS.has(key)) out[key] = entry;
  }
  return out;
}

function operationName(record) {
  const label = formatted(record, 'operation') ?? formatted(record, 'action');
  if (label) return /create/i.test(label) ? 'Create' : /update/i.test(label) ? 'Update' : String(label);
  // Dataverse audit operation codes: 1 Create, 2 Update, 3 Delete.
  return record?.operation === 1 ? 'Create' : record?.operation === 2 ? 'Update' : String(record?.operation ?? 'unknown');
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
      events.push({
        auditId: record.auditid ?? null,
        createdOn: record.createdon ?? null,
        operation: operationName(record),
        actor: formatted(record, '_userid_value') ?? record._userid_value ?? null,
        callingActor: formatted(record, '_callinguserid_value') ?? record._callinguserid_value ?? null,
        oldValue: plainDelta(detail.OldValue),
        newValue: plainDelta(detail.NewValue),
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
  const requestFilter = arg('request');
  invariant(!requestFilter || GUID.test(requestFilter), '--request must be a GUID');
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
    'wmkf_selected', 'wmkf_applicantdisposition', 'wmkf_declined', 'wmkf_sources', 'wmkf_matchreason',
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
  let next = `/${ENTITY_SET}?$select=${select}&$filter=${encodeURIComponent(filter)}&$orderby=createdon asc`;
  let populationComplete = false;
  for (let page = 0; page < MAX_POPULATION_PAGES && next; page += 1) {
    const body = bodyOrThrow('candidate population', await client.get(next, {
      Prefer: 'odata.include-annotations="*",odata.maxpagesize=200',
    }));
    rows.push(...(body.value || []));
    next = body['@odata.nextLink'] || null;
    if (!next) populationComplete = true;
  }

  const results = [];
  for (const row of rows) {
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
    population: rows.length,
    counts,
    approvalRule: 'Only `proven` rows may enter a repair manifest, after owner review. A repair sets wmkf_applicantdisposition to null with the reviewed ETag and changes nothing else.',
    rows: results,
  };

  const output = path.resolve(ROOT, arg('output') || `outputs/applicant-retag-repair/report-${report.observedAt.slice(0, 10)}.json`);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  console.log(JSON.stringify({ output: path.relative(ROOT, output), populationComplete, population: rows.length, counts, auditCoverageNow: report.auditCoverageNow }, null, 2));
}

main().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
