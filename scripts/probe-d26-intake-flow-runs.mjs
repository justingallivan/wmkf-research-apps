#!/usr/bin/env node
/**
 * Read-only, owner-run: candidate Power Automate intake passes on the D26
 * Research requests, from the Dataverse `audits` table.
 *
 * Power Automate run history is not in Dataverse. Calibration on five D26
 * requests (scripts/probe-d26-audit-caller-calibration.mjs, 2026-12-06)
 * showed: app writes carry a distinct calling user (staff "via" the app's
 * application user) or the app user itself; Connor's flows write under his
 * own account with no calling user, the same as his manual edits; vendor
 * automations write as the akoyaGO accounts. So this probe does not claim
 * runs. For each field group below and each writer (raw user id + calling
 * user id), it takes only that writer's changes touching the group and
 * groups them into batches (no gap over 10 minutes between matching
 * changes). Groups overlap: one batch can count in two groups.
 *   applicationData  step-1 request fields, abstract, excluded reviewers, Program
 *   suggestedReviewerSlots  wmkf_potentialreviewer1-5 (not in Connor's map)
 *   aiReview         every wmkf_ai_* field plus the other step-3 outputs
 *   acceptance       akoya_submissionaccepted
 *   staffVersion     wmkf_phistaffversioncompleteflag
 * A request with more than one batch in a group by the same writer is a
 * candidate rerun; the timestamps are in the detail file. These are batches
 * of audited changes, not runs: a rerun writing unchanged values leaves no
 * row, a run pausing over 10 minutes splits, and Connor's manual edits to the
 * same fields carry the same identity. The audit mask has no values, so an
 * acceptance or staff-version touch may be a set or a clear.
 *
 * It also reads the audits of every reviewer-suggestion row on those
 * requests and reports which writers changed them, with fields.
 *
 * Cohort: akoya_request with a December 2026 meeting date, Program =
 * Science and Engineering Research or Medical Research (the pre-2027
 * membership rule), test requests excluded. The whole December 2026 set is
 * also tallied by Program so excluded requests are visible.
 *
 * Dataverse GETs only. Any failed read marks the run incomplete and exits
 * nonzero. Detail goes to outputs/intake-flow-runs/ (mode 0600).
 *
 * Usage: DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-d26-intake-flow-runs.mjs
 */
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client');
const { RESEARCH_PROGRAM_IDS } = await import('../shared/config/researchPrograms.js');

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TARGET_HOST = 'wmkf.crm.dynamics.com';
const DECEMBER_2026 = [
  'wmkf_meetingdate ge 2026-12-01T00:00:00Z and wmkf_meetingdate lt 2027-01-01T00:00:00Z',
  '(wmkf_istestrequest eq null or wmkf_istestrequest eq false)',
].join(' and ');
const APPLICATION_DATA = new Set([
  'wmkf_abstract', 'wmkf_excludedreviewers', 'wmkf_projectleader', 'wmkf_type', 'wmkf_grantprogram',
  'wmkf_request_type', 'wmkf_phaseistatus', 'wmkf_numberofyearsoffunding', 'wmkf_grantcycle', 'akoya_programid',
]);
// Step-3 outputs outside the wmkf_ai_ prefix (flow map section 5).
const AI_REVIEW_EXTRA = new Set(['wmkf_layabstract', 'wmkf_recommendationrationale', 'wmkf_wmkfprojectdescription', 'wmkf_programareaserved']);
const GROUPS = {
  applicationData: (field) => APPLICATION_DATA.has(field),
  suggestedReviewerSlots: (field) => /^wmkf_potentialreviewer[1-5]$/.test(field),
  aiReview: (field) => field.startsWith('wmkf_ai_') || AI_REVIEW_EXTRA.has(field),
  acceptance: (field) => field === 'akoya_submissionaccepted',
  staffVersion: (field) => field === 'wmkf_phistaffversioncompleteflag',
};
const BATCH_GAP_MS = 10 * 60 * 1000;
const ANNOTATIONS = { Prefer: 'odata.include-annotations="*"' };

function invariant(condition, message) {
  if (!condition) throw new Error(message);
}

const failures = [];

async function getAll(client, pathAndQuery, label) {
  const rows = [];
  rows.ok = true;
  let next = pathAndQuery;
  for (let page = 0; next && page < 100; page += 1) {
    const response = await client.get(next, ANNOTATIONS);
    if (!response.ok || !Array.isArray(response.body?.value)) {
      failures.push({ label, status: response.status, error: response.body?.error?.message?.slice(0, 200) ?? null });
      rows.ok = false;
      return rows;
    }
    rows.push(...response.body.value);
    next = response.body['@odata.nextLink'] || null;
  }
  if (next) { failures.push({ label, status: 'page_cap' }); rows.ok = false; }
  return rows;
}

const formatted = (record, key) => record?.[`${key}@OData.Community.Display.V1.FormattedValue`] ?? null;
const bump = (tally, key, by = 1) => { tally[key] = (tally[key] || 0) + by; };
const month = (iso) => String(iso || '').slice(0, 7) || 'unknown';

async function columnMap(client, entity) {
  const response = await client.get(`/EntityDefinitions(LogicalName='${entity}')/Attributes?$select=LogicalName,ColumnNumber`);
  invariant(response.ok, `${entity} attribute metadata read failed (${response.status})`);
  return new Map(response.body.value.map((a) => [String(a.ColumnNumber), a.LogicalName]));
}

// Create and update audit rows only, as { at, time, writer, fields }.
async function readWrites(client, objectType, objectId, columns, label) {
  const rows = await getAll(client,
    `/audits?$select=createdon,operation,attributemask,_userid_value,_callinguserid_value&$filter=${encodeURIComponent(`objecttypecode eq '${objectType}' and _objectid_value eq ${objectId}`)}&$orderby=createdon asc`,
    label);
  const writes = rows
    .filter((row) => row.operation === 1 || row.operation === 2)
    .map((row) => {
      const user = row._userid_value ?? 'none';
      const caller = row._callinguserid_value ?? null;
      return {
        at: row.createdon,
        time: Date.parse(row.createdon),
        op: row.operation === 1 ? 'create' : 'update',
        writer: `${user}|${caller ?? ''}`,
        fields: String(row.attributemask || '').split(',').filter(Boolean)
          .map((n) => columns.get(n) || `column:${n}`)
          .filter((field) => !field.endsWith('_base')),
      };
    })
    .filter((row) => Number.isFinite(row.time));
  return { ok: rows.ok, writes };
}

// One writer's changes that touch `test`, with no gap over 10 minutes.
function batches(writes, test) {
  const open = new Map();
  const done = [];
  const matching = writes
    .map((write) => ({ ...write, fields: write.fields.filter(test) }))
    .filter((write) => write.fields.length)
    .sort((a, b) => a.time - b.time);
  for (const write of matching) {
    const current = open.get(write.writer);
    if (current && write.time - current.last <= BATCH_GAP_MS) {
      current.last = write.time;
      for (const field of write.fields) current.fields.add(field);
      continue;
    }
    const group = { at: write.at, last: write.time, writer: write.writer, fields: new Set(write.fields) };
    open.set(write.writer, group);
    done.push(group);
  }
  return done;
}

async function main() {
  loadEnvLocal();
  invariant(process.env.DATAVERSE_ALLOW_PROD_READS === 'yes', 'DATAVERSE_ALLOW_PROD_READS must equal "yes"');
  invariant(process.env.DATAVERSE_TARGET_INTERLOCK === 'on', 'DATAVERSE_TARGET_INTERLOCK must equal "on"');
  const resource = process.env.DYNAMICS_URL;
  invariant(new URL(resource).hostname.toLowerCase() === TARGET_HOST, `DYNAMICS_URL must target ${TARGET_HOST}`);
  const client = createClient({ resourceUrl: resource, token: await getAccessToken(resource) });

  const requestColumns = await columnMap(client, 'akoya_request');
  const suggestionColumns = await columnMap(client, 'wmkf_appreviewersuggestion');

  const users = new Map();
  async function writerName(writer) {
    const name = async (id) => {
      if (!users.has(id)) {
        const response = await client.get(`/systemusers(${id})?$select=fullname,applicationid`);
        if (!response.ok) failures.push({ label: `user lookup ${id}`, status: response.status });
        users.set(id, response.ok
          ? `${response.body.fullname ?? id}${response.body.applicationid ? ' [app user]' : ''}`
          : `${id} [lookup failed ${response.status}]`);
      }
      return users.get(id);
    };
    const [user, caller] = writer.split('|');
    const userName = user === 'none' ? 'unknown' : await name(user);
    const callerPart = !caller ? 'no calling user' : caller === user ? 'calling user = user' : `via ${await name(caller)}`;
    return `${userName} (${callerPart}) [${writer}]`;
  }

  const december = await getAll(client,
    `/akoya_requests?$select=akoya_requestid,akoya_requestnum,createdon,_akoya_programid_value&$filter=${encodeURIComponent(DECEMBER_2026)}&$orderby=akoya_requestnum asc`,
    'December 2026 requests');
  invariant(!failures.length, `Cohort read failed: ${JSON.stringify(failures)}`);
  const decemberByProgram = {};
  for (const row of december) bump(decemberByProgram, formatted(row, '_akoya_programid_value') ?? '(blank)');
  const cohort = december.filter((row) => RESEARCH_PROGRAM_IDS.includes(row._akoya_programid_value));

  const perGroupWriter = {}; // `${group}::${writer}` -> { requests, batches, histogram, months }
  const suggestionWriters = {};
  const perRequest = [];
  let suggestionRows = 0;
  const historyFailed = [];
  for (const request of cohort) {
    const history = await readWrites(client, 'akoya_request', request.akoya_requestid, requestColumns, `audits ${request.akoya_requestnum}`);
    if (!history.ok) historyFailed.push(request.akoya_requestnum);
    const groups = {};
    if (history.ok) {
      for (const [group, test] of Object.entries(GROUPS)) {
        const byWriter = {};
        for (const batch of batches(history.writes, test)) {
          (byWriter[batch.writer] ||= []).push({ at: batch.at, fields: [...batch.fields].sort() });
        }
        for (const [writer, list] of Object.entries(byWriter)) {
          const entry = perGroupWriter[`${group}::${writer}`] ||= { requests: 0, batches: 0, histogram: {}, months: {} };
          entry.requests += 1;
          entry.batches += list.length;
          bump(entry.histogram, `${list.length} batch${list.length === 1 ? '' : 'es'}`);
          for (const item of list) bump(entry.months, month(item.at));
        }
        if (Object.keys(byWriter).length) groups[group] = byWriter;
      }
    }

    const suggestions = await getAll(client,
      `/wmkf_appreviewersuggestions?$select=wmkf_appreviewersuggestionid&$filter=${encodeURIComponent(`_wmkf_request_value eq ${request.akoya_requestid}`)}`,
      `suggestions ${request.akoya_requestnum}`);
    for (const suggestion of suggestions) {
      suggestionRows += 1;
      const rowHistory = await readWrites(client, 'wmkf_appreviewersuggestion', suggestion.wmkf_appreviewersuggestionid, suggestionColumns, `suggestion audits ${request.akoya_requestnum}`);
      for (const write of rowHistory.writes) {
        const entry = suggestionWriters[write.writer] ||= { writes: 0, rows: new Set(), requests: new Set(), ops: {}, months: {}, fields: {} };
        entry.writes += 1;
        entry.rows.add(suggestion.wmkf_appreviewersuggestionid);
        entry.requests.add(request.akoya_requestnum);
        bump(entry.ops, write.op);
        bump(entry.months, month(write.at));
        for (const field of write.fields) bump(entry.fields, field);
      }
    }

    perRequest.push({ request: request.akoya_requestnum, createdOn: request.createdon, historyRead: history.ok, auditWrites: history.writes.length, suggestionRows: suggestions.length, groups });
  }

  // Name writers only after all reads, then rewrite keys.
  const byGroup = {};
  for (const [key, entry] of Object.entries(perGroupWriter)) {
    const [group, writer] = key.split('::');
    (byGroup[group] ||= {})[await writerName(writer)] = entry;
  }
  for (const group of Object.values(byGroup)) {
    for (const entry of Object.values(group)) entry.requestsWithMoreThanOneBatch = entry.requests - (entry.histogram['1 batch'] || 0);
  }
  const suggestionsByWriter = {};
  for (const [writer, entry] of Object.entries(suggestionWriters)) {
    suggestionsByWriter[await writerName(writer)] = {
      writes: entry.writes, rows: entry.rows.size, requests: entry.requests.size, ops: entry.ops, months: entry.months,
      fields: Object.fromEntries(Object.entries(entry.fields).sort((a, b) => b[1] - a[1]).slice(0, 10)),
    };
  }
  for (const row of perRequest) {
    for (const [group, byWriter] of Object.entries(row.groups)) {
      const named = {};
      for (const [writer, list] of Object.entries(byWriter)) named[await writerName(writer)] = list;
      row.groups[group] = named;
    }
  }

  const summary = {
    observedAt: new Date().toISOString(),
    complete: failures.length === 0,
    failures: failures.slice(0, 20),
    failureCount: failures.length,
    cohort: 'December 2026 meeting date, Program = S&E Research or Medical Research, test requests excluded',
    december2026ByProgram: decemberByProgram,
    requests: perRequest.length,
    requestsWithFailedHistory: historyFailed,
    note: 'Per group and writer: requests = requests with at least one matching batch (out of the requests above with a readable history). Groups overlap.',
    requestsCreatedByMonth: perRequest.reduce((tally, row) => (bump(tally, month(row.createdOn)), tally), {}),
    requestsWithNoAuditWrites: perRequest.filter((row) => row.historyRead && !row.auditWrites).length,
    batchesByGroupAndWriter: byGroup,
    suggestionRows,
    suggestionWritesByWriter: suggestionsByWriter,
  };

  const dir = path.join(ROOT, 'outputs', 'intake-flow-runs');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, `d26-research-${summary.observedAt.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ summary, requests: perRequest }, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ output: path.relative(ROOT, file), ...summary }, null, 2));
  if (!summary.complete) process.exitCode = 1;
}

main().catch((error) => { console.error(`Intake flow probe failed: ${error.message}`); process.exitCode = 1; });
