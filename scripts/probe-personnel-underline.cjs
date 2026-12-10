#!/usr/bin/env node
/**
 * Probe: where the Personnel paragraph (akoya_request.wmkf_ai_teaminfo)
 * underlines only part of an investigator's name, for example
 * "Ada <u>Lovelace</u>" rather than "<u>Ada Lovelace</u>".
 * The intake.personnel prompt asks for the full name at first mention.
 *
 * Read-only against PRODUCTION. Prints request numbers and counts only,
 * never names or proposal text.
 *
 * Owner-run:
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-personnel-underline.cjs
 *     Every request with a Personnel paragraph: counts of full-name,
 *     split (surname-only after a capitalised word) and other one-word
 *     underlines; lists the requests with any split.
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-personnel-underline.cjs <request number>
 *     Also reads that request's intake.personnel runs (wmkf_ai_run) and
 *     says whether the model's own output already had the split, and
 *     whether the stored paragraph still equals that output. Also prints
 *     the request's created and submit dates and every run's time, prompt
 *     name and version (no text).
 */
const path = require('node:path');

const TARGET = 'https://wmkf.crm.dynamics.com';
const FORMATTED = '@OData.Community.Display.V1.FormattedValue';

function stripTags(html) {
  return String(html).replace(/<[^>]*>/g, '');
}

/** Counts each <u>…</u> span as full (several words), split or single. */
function classifyUnderlines(html) {
  const counts = { full: 0, split: 0, single: 0 };
  if (typeof html !== 'string') return counts;
  for (const match of html.matchAll(/<u>([\s\S]*?)<\/u>/gi)) {
    const inner = stripTags(match[1]).trim();
    if (!inner) continue;
    if (/\s/.test(inner)) { counts.full += 1; continue; }
    const before = stripTags(html.slice(0, match.index));
    if (/(^|[\s(])\p{Lu}[\p{L}'’.-]*\s+$/u.test(before)) counts.split += 1;
    else counts.single += 1;
  }
  return counts;
}

/** Every string inside a JSON value (the run's raw output), or the raw text. */
function outputStrings(raw) {
  if (typeof raw !== 'string') return [];
  try {
    const found = [];
    const walk = (v) => {
      if (typeof v === 'string') found.push(v);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(JSON.parse(raw));
    return found;
  } catch {
    return [raw];
  }
}

function addCounts(a, b) {
  return { full: a.full + b.full, split: a.split + b.split, single: a.single + b.single };
}

async function main() {
  const dotenv = require('dotenv');
  dotenv.config({ path: path.join(__dirname, '..', '.env.local'), quiet: true });
  const requestNumber = String(process.argv[2] || '').trim();
  if (requestNumber && !/^\d{6,8}$/.test(requestNumber)) {
    throw new Error('Usage: probe-personnel-underline.cjs [request number]');
  }
  if (process.env.VERCEL_ENV) throw new Error('Run locally, not inside a deployment.');
  if (!process.env.DYNAMICS_URL || new URL(process.env.DYNAMICS_URL).origin !== TARGET) {
    throw new Error(`DYNAMICS_URL in .env.local is not ${TARGET}`);
  }
  if (process.env.DATAVERSE_ALLOW_PROD_READS !== 'yes') {
    throw new Error('Production read acknowledgment required (DATAVERSE_ALLOW_PROD_READS=yes).');
  }
  delete process.env.DATAVERSE_PROD_WRITE_ACK;
  Object.assign(process.env, { DATAVERSE_TARGET_INTERLOCK: 'on', DATAVERSE_DAL_ENFORCEMENT: 'on' });
  const { createClient, getAccessToken } = require('../lib/dataverse/client.js');
  const client = createClient({ resourceUrl: TARGET, token: await getAccessToken(TARGET) });
  async function get(p) {
    const result = await client.get(p, {
      Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue",odata.maxpagesize=500',
    });
    if (!result.ok) throw new Error(`GET failed HTTP ${result.status}: ${result.body?.error?.code || 'unknown_code'}`);
    return result.body;
  }

  // 1. Every request with a Personnel paragraph.
  const select = 'akoya_requestid,akoya_requestnum,wmkf_istestrequest,wmkf_ai_teaminfo';
  let next = `/akoya_requests?$select=${select}&$filter=${encodeURIComponent('wmkf_ai_teaminfo ne null')}&$orderby=akoya_requestnum asc`;
  const rows = [];
  while (next) {
    const page = await get(next);
    rows.push(...page.value);
    next = page['@odata.nextLink'] || null;
  }
  let total = { full: 0, split: 0, single: 0 };
  let underlined = 0;
  const splitRequests = [];
  for (const row of rows) {
    const counts = classifyUnderlines(row.wmkf_ai_teaminfo);
    total = addCounts(total, counts);
    if (counts.full + counts.split + counts.single > 0) underlined += 1;
    if (counts.split > 0) splitRequests.push({ row, counts });
  }
  console.log(`Requests with a Personnel paragraph: ${rows.length}; with any underline: ${underlined}`);
  console.log(`Underlines: full name ${total.full}, split (surname only) ${total.split}, other one-word ${total.single}`);
  console.log(`Requests with a split underline: ${splitRequests.length}`);
  for (const { row, counts } of splitRequests) {
    console.log(`  ${row.akoya_requestnum}${row.wmkf_istestrequest ? ' (test)' : ''}  split ${counts.split}, full ${counts.full}, other ${counts.single}`);
  }

  if (!requestNumber) return;

  // 2. One request: did the model write the split, and is the stored text still its output?
  const rec = rows.find((r) => r.akoya_requestnum === requestNumber);
  if (!rec) {
    console.log(`\nRequest ${requestNumber}: no Personnel paragraph stored (or not found).`);
    return;
  }
  const dates = await get(`/akoya_requests(${rec.akoya_requestid})?$select=createdon,akoya_submitdate,akoya_submitdatetime`);
  console.log(`\nRequest ${requestNumber} dates: created ${dates.createdon}; submit date ${dates.akoya_submitdate ?? '(empty)'}; submit date-time ${dates.akoya_submitdatetime ?? '(empty)'}`);
  const stored = rec.wmkf_ai_teaminfo;
  console.log(`\nRequest ${requestNumber} stored paragraph: ${JSON.stringify(classifyUnderlines(stored))}`);
  const runFilter = encodeURIComponent(`_wmkf_ai_request_value eq ${rec.akoya_requestid}`);
  const runs = (await get(`/wmkf_ai_runs?$select=createdon,wmkf_ai_status,wmkf_ai_promptversion,wmkf_ai_rawoutput,_wmkf_ai_prompt_value&$filter=${runFilter}&$orderby=createdon asc`)).value;
  const personnelRuns = runs.filter((r) => /personnel/i.test(String(r[`_wmkf_ai_prompt_value${FORMATTED}`] || '')));
  console.log(`Run-log rows for this request: ${runs.length}; personnel runs: ${personnelRuns.length}`);
  for (const run of runs) {
    console.log(`  run ${run.createdon}  ${run[`_wmkf_ai_prompt_value${FORMATTED}`] || '(no prompt)'}  v${run.wmkf_ai_promptversion ?? '?'}`);
  }
  for (const run of personnelRuns) {
    const strings = outputStrings(run.wmkf_ai_rawoutput);
    const counts = strings.reduce((acc, s) => addCounts(acc, classifyUnderlines(s)), { full: 0, split: 0, single: 0 });
    const equal = strings.some((s) => s === stored);
    console.log([
      `  ${run.createdon}`,
      run[`_wmkf_ai_prompt_value${FORMATTED}`],
      `v${run.wmkf_ai_promptversion ?? '?'}`,
      run[`wmkf_ai_status${FORMATTED}`] ?? run.wmkf_ai_status,
      `output ${JSON.stringify(counts)}`,
      `stored text equals this output: ${equal ? 'yes' : 'no'}`,
    ].join('  '));
  }
}

if (require.main === module) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { classifyUnderlines, outputStrings };
