// Read-only J27 inventory. Optional --private-preview writes applicant metadata
// ONLY to a new owner-only file in a private temporary directory. Never commit it.
// --files checks active root names only, without downloading document contents.
import { createRequire } from 'node:module';
import { writeFile, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
createRequire(import.meta.url)('../lib/dataverse/client').loadEnvLocal();
const { bypassDynamicsRestrictions } = await import('../lib/services/dynamics-context.js');
const { listActive } = await import('../lib/dataverse/adapters/grant-program.js');
const { readinessOnlyProgramIds } = await import('../lib/services/workbench/program-scope-service.js');
const { queryAllRequests } = await import('../lib/dataverse/adapters/grant-request.js');
const { linkedCycleFilter } = await import('../lib/dataverse/adapters/operations-grant-cycle.js');
const { classifyTestRequestSnapshot } = await import('../lib/services/test-requests/isolation.js');
const { listAll } = await import('../lib/dataverse/adapters/keyword.js');
const { getRequestSharePointBuckets } = await import('../lib/utils/sharepoint-buckets.js');
const { GraphService } = await import('../lib/services/graph-service.js');

function counts(values) {
  const totals = new Map();
  for (const value of values) totals.set(value, (totals.get(value) || 0) + 1);
  return Object.fromEntries([...totals].sort((a, b) => b[1] - a[1]));
}

async function checkFile(row) {
  const buckets = await getRequestSharePointBuckets(row.akoya_requestid, row.akoya_requestnum,
    { requireCompleteResults: true, requireResolvedParents: true });
  const roots = buckets.filter(b => b.source === 'dynamics' && b.library.toLowerCase() === 'akoya_request');
  if (roots.length !== 1) return 'no unique root';
  const files = await GraphService.listFiles(roots[0].library, roots[0].folder, { failOnTruncation: true });
  const suffix = '_staff-version_' + row.akoya_requestnum + '.pdf';
  const matches = files.filter(f => f.name.length > suffix.length && f.name.toLowerCase().endsWith(suffix));
  return matches.length === 1 ? 'matched' : matches.length ? 'duplicate' : 'missing';
}

await bypassDynamicsRestrictions({ reason: 'Read-only J27 Board directory inventory' }, async () => {
  const programs = await listActive({ top: 100 });
  const [research] = readinessOnlyProgramIds(programs.records || programs);
  if (!research || programs.hasMore) throw new Error('Cannot identify Research');
  const requests = await queryAllRequests({
    select: 'akoya_requestid,akoya_requestnum,akoya_title,_akoya_applicantid_value,_wmkf_projectleader_value,_wmkf_programareaserved_value,_wmkf_programlevel3_value,wmkf_ai_keywords,wmkf_readyforreview,wmkf_istestrequest,wmkf_testcreationrunid',
    filter: '(' + linkedCycleFilter('J27') + ') and _wmkf_grantprogram_value eq ' + research,
    orderby: 'akoya_requestnum asc',
  });
  const taxonomy = await listAll();
  if ([requests, taxonomy].some(r => r.hasMore || r.capped || !r.records.length)) throw new Error('Incomplete read');
  const index = new Map(taxonomy.records.filter(k => k.wmkf_keywordtype_formatted === 'Discipline')
    .map(k => [k.wmkf_programlevel3id, k]));
  const ordinary = requests.records.filter(r => classifyTestRequestSnapshot(r).kind === 'ordinary');
  console.log('Isolation reasons', counts(requests.records.map(r => classifyTestRequestSnapshot(r).reason)));
  console.log('Classification', counts(requests.records.map(r => classifyTestRequestSnapshot(r).kind)),
    'Keyword catalog', counts(taxonomy.records.map(k => k.wmkf_keywordtype_formatted)));
  const data = ordinary.map(r => {
    const k = index.get(r._wmkf_programareaserved_value);
    return {
      title: r.akoya_title?.trim(), institution: r._akoya_applicantid_value_formatted?.trim(),
      pi: r._wmkf_projectleader_value_formatted?.trim(), ready: r.wmkf_readyforreview === true,
      branch: k?.wmkf_keyworddisciplinebranch_formatted || 'Unassigned',
      group: k?.wmkf_keyworddisciplinegroup_formatted || 'Unassigned', keyword: k?.wmkf_name,
    };
  });
  for (const rows of [data, data.filter(d => d.ready)]) {
    console.log(rows.length, 'institutions', new Set(rows.map(d => d.institution).filter(Boolean)).size,
      'missing title, institution, PI', ...['title', 'institution', 'pi'].map(key => rows.filter(d => !d[key]).length),
      'branches', counts(rows.map(d => d.branch)), 'groups', new Set(rows.map(d => d.group)).size,
      'terms', new Set(rows.map(d => d.keyword).filter(Boolean)).size);
  }
  console.log('Groups', counts(data.map(d => d.branch + ' / ' + d.group)));
  console.log('Distinct numbers', new Set(ordinary.map(r => r.akoya_requestnum)).size,
    'distinct accounts', new Set(ordinary.map(r => r._akoya_applicantid_value)).size);
  console.log('Other lookup, AI keywords', ordinary.filter(r => r._wmkf_programlevel3_value).length,
    ordinary.filter(r => r.wmkf_ai_keywords?.trim()).length);
  if (process.argv.includes('--private-preview')) {
    const file = join(await mkdtemp(join(tmpdir(), 'board-j27-')), 'data.json');
    await writeFile(file, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    console.log('Private preview data', file);
  }
  if (process.argv.includes('--files')) {
    const pending = ordinary.slice();
    const results = [];
    async function worker() {
      while (pending.length) {
        const row = pending.shift();
        const status = await checkFile(row).catch(() => 'unverified');
        if (status !== 'matched') console.log('File exception', row.akoya_requestnum, status);
        results.push({ status, ready: row.wmkf_readyforreview === true });
        if (results.length % 100 === 0) console.log(results.length, counts(results.map(r => r.status)));
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    console.log('Files', counts(results.map(r => r.status)), 'ready', counts(results.filter(r => r.ready).map(r => r.status)));
  }
});
