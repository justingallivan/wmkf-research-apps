/** Private worker entry. Only the parent CLI should invoke this bundled module. */
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { classifyDeployment, classifyTarget } from '../../lib/dataverse/core/interlock.js';
import { configuredSharePointTargetInfo } from '../../lib/services/sharepoint-target-registry.js';
import { requestDocumentSelect } from '../../lib/dataverse/adapters/request-document.js';
import { REQUEST_DOCUMENT_ARTIFACT_TYPE } from '../../shared/config/requestDocument.js';
import { GraphService } from '../../lib/services/graph-service.js';
import { withDalContext } from '../../lib/dataverse/core/context.js';
import { listWorkbenchProposalDocuments } from '../../lib/services/workbench/proposal-documents-service.js';
import { listProposalDocuments } from '../../lib/services/workbench-proposal-documents.js';
import { getProposalDocumentConfig } from '../../shared/config/workbenchProposalDocuments.js';
import { preflight, runBaseline, publicSample, COUNTS, requiredFlags } from './workbench-document-baseline.cjs';
import { checkedFetch } from './workbench-document-read-guard.cjs';
import { fixtureRun } from './workbench-document-baseline-fixture.cjs';

const reply = record => fs.writeFileSync(3, JSON.stringify(record) + '\n');
const scope = {};
const resolvedArgs = new Map();
let current, guard, provenance;
const completed = [];
const fixedReasons = new Set(['approval','cohort','schema','target','request_denied','interlock_unconfirmed',
  'transport_failed','throttled','unexpected_http_status','access_denied','dependency_unavailable','scope_mismatch','incomplete_inventory','archive_unknown','read_failed']);
function fail(reason) { guard.stop(reason); }
async function span(label, fn) {
  const start = performance.now();
  try { return await fn(); }
  finally { current.spans[label] = (current.spans[label] || 0) + performance.now() - start; }
}
function installSpans() {
  const { getSiteId, getDriveId, listFiles } = GraphService;
  GraphService.getSiteId = async function(...args) {
    scope.siteId = await getSiteId.apply(this, args);
    return scope.siteId;
  };
  GraphService.getDriveId = async function(...args) {
    scope.driveId = await getDriveId.apply(this, args);
    return scope.driveId;
  };
  GraphService.listFiles = async function(library, folder, opts) {
    scope.walk = scope.buckets.find(b => b.library === library && b.folder === folder);
    if (!scope.walk || !folder || folder.split('/').some(s => !s || s === '.' || s === '..')) fail('scope_mismatch');
    scope.driveId = null;
    scope.firstPage404 = false;
    const label = scope.walk.source === 'dynamics' ? 'active_walk' :
      ({ RequestArchive1: 'archive_a', RequestArchive2: 'archive_b', RequestArchive3: 'archive_c' })[library];
    if (!label) fail('scope_mismatch');
    try {
      const files = await span(label, () => listFiles.call(this, library, folder, opts));
      if (files.length >= (opts.maxFiles ?? 500)) fail('incomplete_inventory');
      return files;
    } catch (e) {
      guard.assertRunning();
      if (scope.walk.source === 'archive' && scope.firstPage404 && e.code === 'graph_folder_not_found') {
        current.stats.archiveRootMisses++;
        scope.pages.push([library, folder, 'archive_root_missing']);
      }
      else if (scope.walk.source === 'archive' && e.status === 404) { current.stats.otherArchive404++; fail('archive_unknown'); }
      else fail('read_failed');
      throw e;
    } finally { scope.walk = null; }
  };
  globalThis.probeCall = (name, real, args) => {
    switch (name) {
      case 'getById': return span('scope_lookup', () => real(...args));
      case 'findByRegardingObject': return real(...args).then(result => {
        if (result.hasMore || result.totalCount > result.records.length) fail('incomplete_inventory');
        scope.parents = new Set(result.records.map(row => row._parentsiteorlocation_value));
        return result;
      });
      case 'listProposalDocuments':
        if (args[0]?.toLowerCase() !== scope.id || !args[1] || args[2] !== 'J27' || getProposalDocumentConfig(args[2]).layout !== 'single-submission') fail('scope_mismatch');
        resolvedArgs.set(scope.id, args);
        return real(...args);
      case 'getRequestSharePointBuckets': return span('bucket_lookup', () => real(...args)).then(buckets => {
        scope.buckets = buckets;
        return buckets;
      });
      case 'boardReferences': {
        const before = current.stats.dataverseCalls;
        return span('board_refs', () => real(...args)).finally(() => { current.stats.boardReads += current.stats.dataverseCalls - before; });
      }
      case 'createSiteVisitMaterialsRecursiveReaderFilter': {
        const filter = real(...args);
        return (...input) => {
          const before = current.stats.dataverseCalls;
          return span('filtering', () => filter(...input)).finally(() => { current.stats.filterReads += current.stats.dataverseCalls - before; });
        };
      }
      default: return fail('scope_mismatch');
    }
  };
}
// Keep a repeat in the same process. A terminal decision follows inspection of the first pair.
function confirmOwnerRepeat(results) {
  let fd;
  try {
    fd = fs.openSync('/dev/tty', 'r+');
    const pending = results.flatMap(row => ['full_list_total', 'relist_total'].flatMap(metric => {
      const m = row[metric];
      if (!m.exclusion) return [];
      const { batches, reason, noiseMs } = m.attempts[0];
      return [{ alias: row.alias, metric, batches, reason, noiseMs }];
    }));
    fs.writeSync(fd, JSON.stringify(pending) + '\nReview the failed pairs and the network/cache condition. Type REPEAT to collect one new pair, or press Return to stop.\n');
    const answer = Buffer.alloc(32);
    const n = fs.readSync(fd, answer, 0, answer.length);
    return answer.toString('utf8', 0, n).trim() === 'REPEAT';
  } catch { return false; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}
async function main() {
  const packet = JSON.parse(fs.readFileSync(0, 'utf8'));
  const fixture = packet.mode === '--fixture';
  if (!fixture && packet.mode !== '--owner-read') throw Error('approval');
  const today = new Date().toISOString().slice(0, 10);
  const setup = fixture ? fixtureRun(packet.sha, today, packet.fault) : { input: packet.input, send: globalThis.fetch };
  const site = configuredSharePointTargetInfo();
  const target = { deployment: classifyDeployment(), dataverse: classifyTarget(process.env.DYNAMICS_URL), site: site.key, graphTenant: 'owner-confirmed', postgres: 'unused' };
  const ids = preflight(setup.input, process.env, target, packet.sha, today);
  provenance = {
    condition: fixture ? 'fixture' : 'owner_local_read', sha: packet.sha, dateUtc: today, target,
    productionFlags: Object.fromEntries(requiredFlags(setup.input.productionFlags).map(key => [key, setup.input.productionFlags[key]])),
    interlockConfirmed: false,
  };
  console.info = message => {
    if (message === '[dataverse-interlock] active: mode=on deployment=local target=production caller=dynamics/http.fetchWithTimeout') provenance.interlockConfirmed = true;
  };
  guard = checkedFetch({ origin: process.env.DYNAMICS_URL, tenant: process.env.DYNAMICS_TENANT_ID,
    siteUrl: site.siteUrl, scope, registrySelect: requestDocumentSelect(), boardType: REQUEST_DOCUMENT_ARTIFACT_TYPE.BOARD_WRITEUP, send: setup.send, stats: () => current.stats, activated: () => provenance.interlockConfirmed });
  globalThis.fetch = guard.fetch;
  installSpans();
  const report = await withDalContext('owner-workbench-document-baseline', () => runBaseline(ids, async ({ id, alias, metric, phase, attempt, batch }) => {
    scope.id = id;
    scope.parents = new Set();
    scope.buckets = [];
    scope.pages = [];
    current = { alias, metric, phase, attempt, batch, stats: Object.fromEntries(COUNTS.map(k => [k, 0])), spans: {} };
    current.start = performance.now();
    let result;
    try {
      result = metric === 'full_list_total' ? await listWorkbenchProposalDocuments({ requestId: id }) : await listProposalDocuments(...resolvedArgs.get(id));
      current.ms = performance.now() - current.start;
      guard.assertRunning();
      if (result?.layout !== 'single-submission' || !Array.isArray(result.errors) || result.errors.length) fail('incomplete_inventory');
    } catch {
      current.ms ??= performance.now() - current.start;
      guard.assertRunning();
      fail('read_failed');
    }
    completed.push({alias, metric, phase, attempt, batch, ...publicSample(current)});
    const digest = createHash('sha256').update(JSON.stringify([resolvedArgs.get(id), scope.pages, result])).digest('hex');
    return { ms: current.ms, stats: current.stats, spans: current.spans, digest };
  }, { allowRepeat: fixture || setup.input.allowRepeat === true, confirmRepeat: fixture ? undefined : confirmOwnerRepeat }));
  reply({ status: 'complete', ...provenance, ...report });
  if (Object.values(report.metrics).some(metric => metric.status !== 'pass')) process.exitCode = 2;
}
main().catch(error => {
  const reason = fixedReasons.has(error.message) ? error.message : 'read_failed';
  const failure = current ? { alias: current.alias, metric: current.metric, phase: current.phase, attempt: current.attempt, batch: current.batch, ...publicSample(current) } : null;
  reply({ status: 'stopped', ...provenance, reason, failure, completed });
  process.exitCode = 1;
});
