#!/usr/bin/env node
/**
 * READ-ONLY probe for the advisor-links plan, open question 1
 * (docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md, "Advisor links"):
 * does each proposal an advisor may be ticked for already have a staff
 * version in SharePoint? An advisor link opens only the staff version, and the
 * document route answers "not available yet" when there is none.
 *
 * Checks the requests that carry an advisor pick today, or the request numbers
 * given after --cycle. Prints request number, whether a staff version was
 * found, and whether the SharePoint listing reported errors. No titles, no
 * file contents. Performs NO writes.
 *
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-advisor-pick-staff-versions.mjs --cycle J27 [1003046 1003542 ...]
 */
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
require('../lib/dataverse/client').loadEnvLocal();

const { DynamicsService } = await import('../lib/services/dynamics-service.js');
const { bypassDynamicsRestrictions } = await import('../lib/services/dynamics-context.js');
const { listAllPicks } = await import('../lib/services/proposal-lists/list-store.js');
const { listProposalDocuments } = await import('../lib/services/workbench-proposal-documents.js');

const args = process.argv.slice(2);
const cycleAt = args.indexOf('--cycle');
const cycle = cycleAt >= 0 ? args[cycleAt + 1] : null;
if (!/^[JD]\d{2}$/.test(cycle || '')) {
  console.error('Usage: --cycle <J27|D27|...> [request numbers]');
  process.exit(1);
}
const numbers = args.filter((a, i) => i !== cycleAt && i !== cycleAt + 1);
if (numbers.some((n) => !/^\d{1,12}$/.test(n))) {
  console.error('Request numbers must be digits only.');
  process.exit(1);
}

const read = (fn) => bypassDynamicsRestrictions({ reason: 'read-only probe: staff versions for advisor picks' }, fn);
const SELECT = 'akoya_requestid,akoya_requestnum';

let requests;
if (numbers.length) {
  requests = [];
  for (const n of numbers) {
    const { records } = await read(() => DynamicsService.queryRecords('akoya_requests', { select: SELECT, filter: `akoya_requestnum eq '${n}'`, top: 1 }));
    if (records[0]) requests.push(records[0]); else console.log(`${n}: request not found`);
  }
} else {
  const ids = [...new Set((await listAllPicks()).map((p) => p.requestId))];
  console.log(`Requests with an advisor pick: ${ids.length}`);
  requests = [];
  for (const id of ids) {
    const record = await read(() => DynamicsService.getRecord('akoya_requests', id, { select: SELECT })).catch(() => null);
    if (record) requests.push(record); else console.log(`${id}: request not readable`);
  }
}

let found = 0;
for (const r of requests) {
  try {
    const result = await read(() => listProposalDocuments(r.akoya_requestid, r.akoya_requestnum, cycle));
    const ok = result?.staffVersion?.found === true;
    if (ok) found += 1;
    const errors = Array.isArray(result?.errors) ? result.errors.length : 0;
    console.log(`${r.akoya_requestnum}: staff version ${ok ? 'FOUND' : 'not found'}${errors ? ` (listing errors: ${errors})` : ''}`);
  } catch (error) {
    console.log(`${r.akoya_requestnum}: check failed (${error?.message || error})`);
  }
}
console.log(`\n${found} of ${requests.length} have a staff version.`);
process.exit(0);
