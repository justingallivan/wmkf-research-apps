#!/usr/bin/env node
/**
 * Read-only, owner-run calibration: can Dataverse audit data tell an app
 * write from a person's edit or a Power Automate flow on D26 requests?
 *
 * The app writes as the signed-in staff member via MSCRMCallerID, so an app
 * write should carry a staff user AND a different calling user (the app's
 * application user). A person in Dynamics, or a flow on a personal
 * connection, should carry no different calling user. This reads the
 * `audits` table directly (it stores the calling user; the change-history
 * function may not return it) for five D26 requests spread across the
 * cohort, and prints, per (user, calling user) pair: raw IDs, names, whether
 * each is an application user, operation counts, months and changed fields.
 *
 * Control: the same read on up to three invited or selected reviewer-suggestion
 * rows per sampled request. Staff select and invite in the app, so those rows show
 * what an app write looks like in this tenant's audit data. Only create and
 * update rows count toward the pairs; other operations are tallied apart.
 * Any failed read marks the run incomplete and exits nonzero.
 *
 * Dataverse GETs only. Prints a summary; writes the raw rows to
 * outputs/intake-flow-runs/ (mode 0600).
 *
 * Usage: DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-d26-audit-caller-calibration.mjs
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET_HOST = 'wmkf.crm.dynamics.com';
const SAMPLE_SIZE = 5;
const COHORT_FILTER = [
  'wmkf_meetingdate ge 2026-12-01T00:00:00Z and wmkf_meetingdate lt 2027-01-01T00:00:00Z',
  '(wmkf_istestrequest eq null or wmkf_istestrequest eq false)',
].join(' and ');
const ANNOTATIONS = { Prefer: 'odata.include-annotations="*"' };

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

async function getAll(client, pathAndQuery, label) {
  const rows = [];
  let next = pathAndQuery;
  for (let page = 0; next && page < 60; page += 1) {
    const response = await client.get(next, ANNOTATIONS);
    if (!response.ok || !Array.isArray(response.body?.value)) {
      return { ok: false, status: response.status, error: response.body?.error?.message?.slice(0, 300) ?? null, rows };
    }
    rows.push(...response.body.value);
    next = response.body['@odata.nextLink'] || null;
  }
  return { ok: !next, status: next ? 'page_cap' : 200, rows };
}

const formatted = (record, key) => record?.[`${key}@OData.Community.Display.V1.FormattedValue`] ?? null;
const bump = (tally, key, by = 1) => { tally[key] = (tally[key] || 0) + by; };

async function main() {
  loadEnvLocal();
  invariant(process.env.DATAVERSE_ALLOW_PROD_READS === 'yes', 'DATAVERSE_ALLOW_PROD_READS must equal "yes"');
  invariant(process.env.DATAVERSE_TARGET_INTERLOCK === 'on', 'DATAVERSE_TARGET_INTERLOCK must equal "on"');
  const resource = process.env.DYNAMICS_URL;
  invariant(new URL(resource).hostname.toLowerCase() === TARGET_HOST, `DYNAMICS_URL must target ${TARGET_HOST}`);
  const client = createClient({ resourceUrl: resource, token: await getAccessToken(resource) });

  // Column number -> logical name, to read audit attributemask.
  const columns = await client.get("/EntityDefinitions(LogicalName='akoya_request')/Attributes?$select=LogicalName,ColumnNumber");
  invariant(columns.ok, `attribute metadata read failed (${columns.status})`);
  const columnName = new Map(columns.body.value.map((a) => [String(a.ColumnNumber), a.LogicalName]));

  const cohort = await getAll(client,
    `/akoya_requests?$select=akoya_requestid,akoya_requestnum,createdon&$filter=${encodeURIComponent(COHORT_FILTER)}&$orderby=akoya_requestnum asc`,
    'D26 requests');
  invariant(cohort.ok && cohort.rows.length >= SAMPLE_SIZE, `D26 cohort read failed (${cohort.status})`);
  const step = cohort.rows.length / SAMPLE_SIZE;
  const sample = Array.from({ length: SAMPLE_SIZE }, (_, i) => cohort.rows[Math.floor(i * step)]);

  const users = new Map();
  async function userInfo(id) {
    if (!id) return null;
    if (users.has(id)) return users.get(id);
    const response = await client.get(`/systemusers(${id})?$select=fullname,applicationid,accessmode,isdisabled`, ANNOTATIONS);
    const info = response.ok
      ? { id, name: response.body.fullname ?? null, applicationId: response.body.applicationid ?? null, accessMode: formatted(response.body, 'accessmode') ?? response.body.accessmode ?? null }
      : { id, name: null, readFailed: response.status };
    users.set(id, info);
    return info;
  }

  const failures = [];
  const otherOperations = {};
  function newTally() { return { pairs: {}, writeRows: 0, rowsWithDistinctCaller: 0, rowsWithNoCaller: 0 }; }
  const requestTally = newTally();
  const controlTally = newTally();

  async function readAudits(label, objectType, objectId, tally, fieldNames) {
    const result = await getAll(client,
      `/audits?$select=createdon,operation,action,attributemask,transactionid,_userid_value,_callinguserid_value&$filter=${encodeURIComponent(`objecttypecode eq '${objectType}' and _objectid_value eq ${objectId}`)}&$orderby=createdon asc`,
      'audits');
    if (!result.ok) failures.push({ label, status: result.status, error: result.error || null });
    const rows = [];
    for (const row of result.rows) {
      const user = row._userid_value ?? null;
      const caller = row._callinguserid_value ?? null;
      const operation = formatted(row, 'operation') ?? String(row.operation);
      const fields = String(row.attributemask || '').split(',').filter(Boolean).map((n) => (fieldNames ? fieldNames.get(n) || `column:${n}` : `column:${n}`));
      rows.push({ at: row.createdon, operation, action: formatted(row, 'action') ?? row.action, transactionId: row.transactionid ?? null, user, caller, fields });
      if (row.operation !== 1 && row.operation !== 2) { bump(otherOperations, operation); continue; }
      tally.writeRows += 1;
      const distinct = Boolean(user && caller && caller !== user);
      if (distinct) tally.rowsWithDistinctCaller += 1;
      if (!caller) tally.rowsWithNoCaller += 1;
      const key = `${user || 'none'} | ${caller || 'none'}`;
      const pair = tally.pairs[key] || (tally.pairs[key] = {
        user: await userInfo(user),
        caller: distinct ? await userInfo(caller) : caller ? 'same as user' : null,
        rows: 0, operations: {}, months: {}, fields: {}, objects: new Set(),
      });
      pair.rows += 1;
      pair.objects.add(label);
      bump(pair.operations, operation);
      bump(pair.months, String(row.createdon || '').slice(0, 7));
      for (const field of fields) bump(pair.fields, field);
    }
    return { label, auditRead: result.ok ? 'ok' : `failed (${result.status})`, rows };
  }

  const perRequest = [];
  const controls = [];
  for (const request of sample) {
    perRequest.push({ createdOn: request.createdon, ...await readAudits(request.akoya_requestnum, 'akoya_request', request.akoya_requestid, requestTally, columnName) });
    const invited = await getAll(client,
      `/wmkf_appreviewersuggestions?$select=wmkf_appreviewersuggestionid&$filter=${encodeURIComponent(`_wmkf_request_value eq ${request.akoya_requestid} and (wmkf_invited eq true or wmkf_selected eq true)`)}&$top=3`,
      'invited suggestions');
    if (!invited.ok) failures.push({ label: `${request.akoya_requestnum} invited suggestions`, status: invited.status, error: invited.error || null });
    for (const row of invited.rows.slice(0, 3)) {
      controls.push(await readAudits(`${request.akoya_requestnum} suggestion ${row.wmkf_appreviewersuggestionid}`, 'wmkf_appreviewersuggestion', row.wmkf_appreviewersuggestionid, controlTally, null));
    }
  }

  const tallySummary = (tally) => ({
    writeRows: tally.writeRows,
    rowsWithDistinctCaller: tally.rowsWithDistinctCaller,
    rowsWithNoCaller: tally.rowsWithNoCaller,
    byUserAndCaller: Object.fromEntries(Object.entries(tally.pairs)
      .sort((a, b) => b[1].rows - a[1].rows)
      .map(([key, pair]) => [key, {
        user: pair.user, caller: pair.caller, rows: pair.rows, objects: pair.objects.size,
        operations: pair.operations, months: pair.months,
        fields: Object.fromEntries(Object.entries(pair.fields).sort((a, b) => b[1] - a[1]).slice(0, 15)),
      }])),
  });

  const summary = {
    observedAt: new Date().toISOString(),
    complete: failures.length === 0,
    failures,
    sample: perRequest.map((r) => ({ request: r.label, createdOn: r.createdOn, auditRead: r.auditRead, auditRows: r.rows.length, firstAuditRow: r.rows[0]?.at ?? null })),
    requests: tallySummary(requestTally),
    controlInvitedSuggestions: { rowsRead: controls.length, ...tallySummary(controlTally) },
    otherOperations,
  };

  const dir = path.join(ROOT, 'outputs', 'intake-flow-runs');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `d26-caller-calibration-${summary.observedAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ summary, requests: perRequest, controls }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ output: path.relative(ROOT, file), ...summary }, null, 2));
  if (!summary.complete) process.exitCode = 1;
}

main().catch((error) => { console.error(`Calibration probe failed: ${error.message}`); process.exitCode = 1; });
