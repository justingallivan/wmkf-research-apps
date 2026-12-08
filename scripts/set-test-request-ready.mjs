#!/usr/bin/env node
/**
 * Owner-run: set `wmkf_readyforreview = true` on Factory test requests, so a
 * 2027+ test request appears in the Workbench and the triage meeting
 * (shared/config/workbenchVisibility.js isDiscoverableRequestRow).
 *
 *   node scripts/set-test-request-ready.mjs --target=prod 1003700,1003712   # dry run
 *   node scripts/set-test-request-ready.mjs --target=prod --all-unready     # dry run: list every unready test request
 *   ... --execute                                                           # write
 *
 * Only synthetic test requests are touched: the test marker true and a valid
 * Factory run id (lib/services/test-requests/isolation.js
 * classifyTestRequestSnapshot). Anything else is refused and named. Each write
 * is one ETag-conditional PATCH of that single field, read back afterwards.
 * Requests already ready are left alone. Ordinary requests are never written.
 *
 * Target and guards (scripts/lib/dataverse-script-target.cjs): --target=prod
 * needs DATAVERSE_TARGET_INTERLOCK=on and DATAVERSE_ALLOW_PROD_READS=yes, and
 * --execute also a same-UTC-day DATAVERSE_PROD_WRITE_ACK, checked before the
 * first Dataverse call.
 *
 * Caution: a prepared Factory fixture (every Production J27+ clone) stamps
 * readiness itself, last, through the readiness finalizer, which refuses a
 * request already set ready outside it. On branch claude/factory-ready-default
 * (not on main) the form does that as soon as the clone verifies, at any phase.
 * Do not run this on a prepared fixture whose finalization is still pending;
 * it is for clones verified before that change, such as 1003700.
 */
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { classifyTestRequestSnapshot } from '../lib/services/test-requests/isolation.js';

const require = createRequire(import.meta.url);
const SELECT = 'akoya_requestid,akoya_requestnum,akoya_requeststatus,wmkf_istestrequest,wmkf_testcreationrunid,wmkf_readyforreview';
const MAX_REQUESTS = 50;

export function parseArgs(argv) {
  const options = { target: null, execute: false, all: false, numbers: [] };
  for (const value of argv.slice(2)) {
    if (value === '--execute') options.execute = true;
    else if (value === '--all-unready') options.all = true;
    else if (value.startsWith('--target=')) options.target = value.slice('--target='.length);
    else if (value === '--help' || value === '-h') options.help = true;
    else if (value.startsWith('--')) throw new Error(`Unknown flag: ${value}`);
    else options.numbers.push(...value.split(',').map((n) => n.trim()).filter(Boolean));
  }
  if (options.help) return options;
  if (!['prod', 'sandbox'].includes(options.target)) throw new Error('Pass --target=prod or --target=sandbox.');
  if (options.all === Boolean(options.numbers.length)) throw new Error('Name request numbers, or pass --all-unready (not both).');
  if (options.numbers.some((n) => !/^\d{7}$/.test(n))) throw new Error('Request numbers are seven digits.');
  options.numbers = [...new Set(options.numbers)];
  if (options.numbers.length > MAX_REQUESTS) throw new Error(`At most ${MAX_REQUESTS} requests per run.`);
  return options;
}

/** What to do with one row: 'set', 'already', or a refusal reason. */
export function planRow(row) {
  const { kind } = classifyTestRequestSnapshot(row);
  if (kind !== 'synthetic') return { action: 'refuse', reason: `not a Factory test request (${kind})` };
  if (row.wmkf_readyforreview === true) return { action: 'already' };
  return { action: 'set' };
}

/** The client returns { ok, status, body }; a failed read stops the run. */
async function read(client, path) {
  const res = await client.get(path);
  if (!res?.ok) throw new Error(`Dataverse read failed (HTTP ${res?.status ?? 'unknown'}).`);
  return res.body;
}

export async function run({ options, client, log = console.log }) {
  const rows = [];
  if (options.all) {
    const filter = "wmkf_istestrequest eq true and wmkf_testcreationrunid ne null and (wmkf_readyforreview eq false or wmkf_readyforreview eq null)";
    const found = (await read(client, `/akoya_requests?$select=${SELECT}&$filter=${encodeURIComponent(filter)}&$orderby=akoya_requestnum&$top=${MAX_REQUESTS + 1}`))?.value ?? [];
    if (found.length > MAX_REQUESTS) throw new Error(`More than ${MAX_REQUESTS} unready test requests; name them explicitly.`);
    rows.push(...found);
  } else {
    for (const number of options.numbers) {
      const found = (await read(client, `/akoya_requests?$select=${SELECT}&$filter=${encodeURIComponent(`akoya_requestnum eq '${number}'`)}`))?.value ?? [];
      if (found.length !== 1) { log(`${number}: refused (${found.length} requests have this number)`); continue; }
      rows.push(found[0]);
    }
  }
  const toSet = [];
  for (const row of rows) {
    const plan = planRow(row);
    const label = `${row.akoya_requestnum} (${row.akoya_requeststatus || 'no status'})`;
    if (plan.action === 'refuse') log(`${label}: refused, ${plan.reason}`);
    else if (plan.action === 'already') log(`${label}: already ready, left alone`);
    else { log(`${label}: will set ready`); toSet.push(row); }
  }
  if (!options.execute) {
    log(toSet.length ? `Dry run; nothing written. Add --execute to set ${toSet.length} request(s) ready.` : 'Nothing to set.');
    return { written: 0 };
  }
  let written = 0;
  for (const row of toSet) {
    const id = row.akoya_requestid;
    const etag = row['@odata.etag'];
    if (!/^W\/"\d{1,20}"$/.test(etag || '')) { log(`${row.akoya_requestnum}: refused, no concrete ETag`); continue; }
    const res = await client.patchWithOptions(`/akoya_requests(${id})`, { wmkf_readyforreview: true }, { 'If-Match': etag });
    if (!res?.ok) { log(`${row.akoya_requestnum}: not written (HTTP ${res?.status}${res?.status === 412 ? ', it changed since it was read; run again' : ''})`); continue; }
    const after = await read(client, `/akoya_requests(${id})?$select=${SELECT}`);
    if (after?.wmkf_readyforreview !== true) { log(`${row.akoya_requestnum}: written, but the read-back is not ready; check it`); continue; }
    written += 1;
    log(`${row.akoya_requestnum}: set ready (read back)`);
  }
  log(`Done: ${written} of ${toSet.length} set ready.`);
  return { written };
}

async function main() {
  const options = parseArgs(process.argv);
  if (options.help) {
    console.log('Usage: node scripts/set-test-request-ready.mjs --target=prod|sandbox (<number,...> | --all-unready) [--execute]');
    return;
  }
  if (process.env.VERCEL_ENV) throw new Error('Run locally, not inside a deployment.');
  const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client.js');
  loadEnvLocal();
  const { resolveTargetResource } = require('./lib/dataverse-script-target.cjs');
  // Guards first: no Dataverse call is made unless they pass.
  const resourceUrl = resolveTargetResource({ target: options.target, write: options.execute, env: process.env });
  console.log(`Target: ${new URL(resourceUrl).hostname} (--target=${options.target}, ${options.execute ? 'execute' : 'dry run'})`);
  const client = createClient({ resourceUrl, token: await getAccessToken(resourceUrl) });
  await run({ options, client });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(`FATAL: ${error.message}`);
    process.exit(1);
  });
}
