#!/usr/bin/env node
/**
 * Owner-run, one-off: give J27 test requests that lack a staff version a copy
 * of one test request's staff version, so advisor links and the Workbench can
 * be rehearsed on them (owner, 2026-12-03, Session 712). Connor's intake step 5
 * writes the staff version for real requests; Factory clones made before the
 * `factory-j27-intake-2026-12-03` copy policy never got one. Since that policy
 * the Factory copies the source's staff version when the source has one.
 *
 * Source: the staff version of --source (a test request), found exactly as the
 * app finds it (`listProposalDocuments` → `staffVersion`). Targets: every
 * request marked as a test request (`wmkf_istestrequest eq true`) linked to
 * --cycle whose listing is clean and shows no staff version. Each copy goes to
 * the root of the target's single active akoya_request folder as
 * `TEST_Staff-Version_{target number}.pdf` (the app matches any prefix).
 * The bytes are the source's; the PDF still shows the source's content.
 *
 * Default is a dry run that lists sources and targets and writes nothing.
 * --execute uploads with conflictBehavior 'fail' (never overwrites), then
 * lists each target again and reports whether the app now finds the copy.
 * Never touches a request that is not marked as a test request.
 *
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/copy-staff-version-to-test-requests.mjs --source 1003546 --cycle J27 [--only 1003456,1003517] [--execute]
 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('../lib/dataverse/client').loadEnvLocal();

const { DynamicsService } = await import('../lib/services/dynamics-service.js');
const { bypassDynamicsRestrictions } = await import('../lib/services/dynamics-context.js');
const { listProposalDocuments } = await import('../lib/services/workbench-proposal-documents.js');
const { getRequestSharePointBuckets } = await import('../lib/utils/sharepoint-buckets.js');
const { GraphService } = await import('../lib/services/graph-service.js');
const { linkedCycleCode, linkedCycleExpand } = await import('../lib/dataverse/adapters/operations-grant-cycle.js');

const args = process.argv.slice(2);
const valueOf = (flag) => { const at = args.indexOf(flag); return at >= 0 ? args[at + 1] : null; };
const sourceNumber = valueOf('--source');
const cycle = valueOf('--cycle');
const execute = args.includes('--execute');
// Optional: only these request numbers (still each checked as above).
const only = valueOf('--only') ? valueOf('--only').split(',').map((n) => n.trim()).filter(Boolean) : null;
if (only && only.some((n) => !/^\d{1,12}$/.test(n))) {
  console.error('--only takes comma-separated request numbers.');
  process.exit(1);
}
if (!/^\d{1,12}$/.test(sourceNumber || '') || !/^[JD]\d{2}$/.test(cycle || '')) {
  console.error('Usage: --source <request number> --cycle <J27|...> [--execute]');
  process.exit(1);
}

const read = (fn) => bypassDynamicsRestrictions({ reason: 'owner-run: copy a test staff version to test requests' }, fn);
const SELECT = 'akoya_requestid,akoya_requestnum,wmkf_istestrequest';

async function staffVersionOf(request) {
  const result = await read(() => listProposalDocuments(request.akoya_requestid, request.akoya_requestnum, cycle));
  return { staffVersion: result?.staffVersion || null, errors: Array.isArray(result?.errors) ? result.errors.length : 0 };
}

async function activeRoot(request) {
  const buckets = await read(() => getRequestSharePointBuckets(request.akoya_requestid, request.akoya_requestnum, { requireResolvedParents: true }));
  const active = buckets.filter((b) => b.source === 'dynamics' && String(b.library).toLowerCase() === 'akoya_request');
  if (active.length !== 1) return null;
  return { library: active[0].library, folder: String(active[0].folder || '').replace(/\/+$/, '') };
}

// Source.
const { records: sourceRows } = await read(() => DynamicsService.queryRecords('akoya_requests', {
  select: SELECT, expand: linkedCycleExpand(), filter: `akoya_requestnum eq '${sourceNumber}'`, top: 2,
}));
if (sourceRows.length !== 1) { console.error(`Source ${sourceNumber}: expected one request, found ${sourceRows.length}.`); process.exit(1); }
const source = sourceRows[0];
if (source.wmkf_istestrequest !== true) { console.error(`Source ${sourceNumber} is not marked as a test request; refusing.`); process.exit(1); }
const sourceStaff = await staffVersionOf(source);
if (sourceStaff.staffVersion?.found !== true) { console.error(`Source ${sourceNumber}: no single staff version found.`); process.exit(1); }
const { library: sLib, folder: sFolder, name: sName } = sourceStaff.staffVersion;
const file = await GraphService.downloadFileByPath(String(sLib), String(sFolder), String(sName));
if (!Buffer.isBuffer(file?.buffer) || file.buffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
  console.error(`Source ${sourceNumber}: the staff version is not a PDF; refusing.`);
  process.exit(1);
}
console.log(`Source ${sourceNumber}: ${sName} (${file.buffer.length} bytes)`);

// Targets: marked test requests in the cycle with a clean listing and no staff version.
const { records: marked } = await read(() => DynamicsService.queryRecords('akoya_requests', {
  select: SELECT, expand: linkedCycleExpand(), filter: 'wmkf_istestrequest eq true', top: 500,
}));
const inCycle = marked.filter((r) => linkedCycleCode(r) === cycle && r.akoya_requestnum !== sourceNumber
  && (!only || only.includes(String(r.akoya_requestnum))))
  .sort((a, b) => String(a.akoya_requestnum).localeCompare(String(b.akoya_requestnum), undefined, { numeric: true }));
console.log(`Marked test requests in ${cycle} (excluding the source): ${inCycle.length}`);

const targets = [];
for (const r of inCycle) {
  const n = r.akoya_requestnum;
  try {
    const { staffVersion, errors } = await staffVersionOf(r);
    if (errors) { console.log(`${n}: skipped, listing errors (${errors})`); continue; }
    if (staffVersion?.found === true) { console.log(`${n}: has a staff version already`); continue; }
    const root = await activeRoot(r);
    if (!root?.folder) { console.log(`${n}: skipped, no single active request folder`); continue; }
    targets.push({ request: r, root, filename: `TEST_Staff-Version_${n}.pdf` });
    console.log(`${n}: will copy to ${root.library}/${root.folder}/TEST_Staff-Version_${n}.pdf`);
  } catch (error) {
    console.log(`${n}: skipped, check failed (${error?.message || error})`);
  }
}

if (!execute) {
  console.log(`\nDry run: ${targets.length} request(s) would get a copy. Re-run with --execute to write.`);
  process.exit(0);
}

let ok = 0;
for (const { request, root, filename } of targets) {
  const n = request.akoya_requestnum;
  try {
    await GraphService.uploadFile(root.library, root.folder, filename, file.buffer, 'application/pdf', { conflictBehavior: 'fail' });
    const { staffVersion } = await staffVersionOf(request);
    if (staffVersion?.found === true && staffVersion.name === filename) {
      ok += 1;
      console.log(`${n}: copied; the app now finds it`);
    } else {
      console.log(`${n}: copied, but the app does not find exactly one staff version; check the folder`);
    }
  } catch (error) {
    console.log(`${n}: copy failed (${error?.message || error})`);
  }
}
console.log(`\n${ok} of ${targets.length} copied and verified.`);
process.exit(ok === targets.length ? 0 : 1);
