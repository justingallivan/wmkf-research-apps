#!/usr/bin/env node
/**
 * Stage 0, lane A. Usage is in scripts/lib/workbench-document-baseline.md.
 * Only the private worker sees service diagnostics. fd 3 carries its sanitized report.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');
const { build } = require('esbuild');
const { FLAGS, PROJECTION_FLAGS } = require('./lib/workbench-document-baseline.cjs');
const root = path.resolve(__dirname, '..');
const entry = path.join(__dirname, 'lib/workbench-document-baseline-entry.js');

// Decorate the real exports only in this ephemeral bundle. Leave their consumers,
// arguments, promise resolution, adapters, caches and error handling in place.
const seams = new Map(Object.entries({
  'lib/dataverse/adapters/grant-request.js': 'getById',
  'lib/dataverse/adapters/sharepoint-document-location.js': 'findByRegardingObject',
  'lib/services/board-writeups/reader.js': 'boardReferences',
  'lib/services/workbench-proposal-documents.js': 'listProposalDocuments',
  'lib/utils/sharepoint-buckets.js': 'getRequestSharePointBuckets',
  'lib/services/site-visit-materials/recursive-reader-filter.js': 'createSiteVisitMaterialsRecursiveReaderFilter',
}).map(([file, name]) => [path.join(root, file), name]));
const plugin = {
  name: 'document-read-spans',
  setup(builder) {
    builder.onResolve({ filter: /^\./ }, args => {
      if (!args.importer || args.namespace === 'probe') return;
      const file = require.resolve(path.resolve(args.resolveDir, args.path));
      if (seams.has(file)) return { path: file, namespace: 'probe' };
    });
    builder.onLoad({ filter: /.*/, namespace: 'probe' }, ({ path: file }) => {
      const name = seams.get(file);
      const source = JSON.stringify(file);
      return { resolveDir: root, contents:
        'import * as actual from ' + source + '; export * from ' + source + ';' +
        'export const ' + name + ' = (...args) => globalThis.probeCall(' + JSON.stringify(name) + ', actual.' + name + ', args);' };
    });
  }
};
async function main() {
  const [mode, ...extra] = process.argv.slice(2);
  if (!['--fixture', '--owner-read'].includes(mode) || extra.length > 1 ||
      (extra.length && (mode !== '--fixture' || !['throttle', 'archive', 'pagination', 'permission', 'unavailable', 'drift', 'projection-off', 'empty-folder-drift', 'registry-drift'].includes(extra[0])))) throw Error();
  const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const sha = git(['rev-parse', 'HEAD']);
  if (mode === '--owner-read' && git(['status', '--porcelain', '--untracked-files=all'])) throw Error();
  const input = mode === '--fixture' ? {} : JSON.parse(fs.readFileSync(0, 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wmkf-doc-reader-'));
  try {
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(tmp, 'node_modules'));
    const outfile = path.join(tmp, 'worker.cjs');
    await build({ entryPoints: [entry], outfile, bundle: true, platform: 'node', format: 'cjs', packages: 'external',
      logLevel: 'silent', plugins: [plugin], define: { 'import.meta.url': '__probeUrl' },
      banner: { js: "const __probeUrl = require('node:url').pathToFileURL(__filename).href;" } });
    const env = {};
    if (mode === '--owner-read') {
      // Do not supply database, storage, LLM, mail or other service credentials.
      const allowed = /^(?:DYNAMICS_(?:URL|TENANT_ID|CLIENT_ID|CLIENT_SECRET)|DATAVERSE_(?:TARGET_INTERLOCK|ALLOW_PROD_READS|PROD_WRITE_ACK|REHEARSAL_GRANT|DAL_ENFORCEMENT)|SHAREPOINT_SITE_URL|NODE_ENV|VERCEL_ENV)$/;
      for (const [key,value] of Object.entries(process.env)) if (allowed.test(key) || FLAGS.includes(key) || PROJECTION_FLAGS.includes(key)) env[key] = value;
    }
    const child = spawnSync(process.execPath, [outfile], { cwd: tmp, env, input: JSON.stringify({ mode, sha, input, fault: extra[0] }),
      encoding: 'utf8', stdio: ['pipe', 'ignore', 'ignore', 'pipe'], maxBuffer: 4 * 1024 * 1024 });
    if (!child.output?.[3]) throw Error();
    process.stdout.write(child.output[3]);
    process.exitCode = child.status ?? 1;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
main().catch(() => { process.stderr.write('Probe could not start. Check mode, input, clean checkout and installed dependencies.\n'); process.exitCode = 1; });
