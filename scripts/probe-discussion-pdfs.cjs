// Read-only local probe. Load .env.local in the shell and opt in to production reads.
// --inventory measures ready non-test J27 Research PDFs with Poppler (stdin only).
// Pass request numbers instead to exercise the connector without Claude or discussion writes.
const { execFileSync } = require('node:child_process');
const j = require('jiti')(__filename);
const { withDalContext } = j('../lib/dataverse/core/context');
const { listActive } = j('../lib/dataverse/adapters/grant-program');
const { queryAllRequests } = j('../lib/dataverse/adapters/grant-request');
const { linkedCycleFilter } = j('../lib/dataverse/adapters/operations-grant-cycle');
const { readinessOnlyProgramIds, WORKBENCH_PROGRAM_MAX } = j('../lib/services/workbench/program-scope-service');
const { readPhaseRollout, rolloutAdmitsRequest } = j('../lib/services/workbench/phase-admission');
const { resolveActiveAiMaterialsFolder } = j('../lib/services/workbench-proposal-documents');
const { expectedNarrativeBibliographyFilename } = j('../lib/utils/proposal-document-names');
const { GraphService } = j('../lib/services/graph-service');

function poppler(command, args, input) {
  return execFileSync(command, args, { input, timeout: 10000, encoding: 'utf8', stdio: ['pipe','pipe','pipe'] });
}

async function inventory(requestId, number) {
  const location = await resolveActiveAiMaterialsFolder(requestId, number);
  if (!location) return { error: 'folder' };
  const name = expectedNarrativeBibliographyFilename(number);
  const item = await GraphService.getFileMetadataByPath(location.library, location.folder, name);
  if (item?.name !== name) return { error: 'file' };
  const maxBytes = 20 * 1024 * 1024;
  if (item.size > maxBytes) return { error: 'oversize', bytes: item.size };
  const { buffer, filename } = await GraphService.downloadFile(item.driveId, item.id, { maxBytes });
  if (filename !== name || buffer.length !== item.size) return { error: 'changed' };
  const pages = Number(poppler('pdfinfo', ['-'], buffer).match(/^Pages:\s+(\d+)/m)[1]);
  const images = poppler('pdfimages', ['-list', '-'], buffer).trim().split('\n').slice(2)
    .map(line => line.trim().split(/\s+/)).filter(cols => cols[2] === 'image');
  return { pages, bytes: buffer.length, images: images.length,
    pixels: images.reduce((n, cols) => n + Number(cols[3]) * Number(cols[4]), 0) };
}

async function main() {
  const args = process.argv.slice(2);
  const scan = args.length === 1 && args[0] === '--inventory';
  if (!scan && (!args.length || args.some(n => !/^\d+$/.test(n)))) throw Error('Expected --inventory or request numbers');
  const catalog = await listActive({ top: WORKBENCH_PROGRAM_MAX });
  const programs = catalog.records ?? catalog;
  const ids = readinessOnlyProgramIds(programs);
  if (ids.length !== 1 || catalog.capped || catalog.hasMore || programs.length >= WORKBENCH_PROGRAM_MAX) throw Error('Program unavailable');
  const result = await queryAllRequests({
    select: 'akoya_requestid,akoya_requestnum,wmkf_istestrequest,wmkf_readyforreview',
    filter: `(${linkedCycleFilter('J27')}) and _wmkf_grantprogram_value eq ${ids[0]} and wmkf_readyforreview eq true`,
  });
  if (result.capped || result.hasMore) throw Error('Incomplete roster');
  const rollout = await readPhaseRollout();
  const ready = result.records.filter(r => !r.wmkf_istestrequest && r.wmkf_readyforreview === true);
  const rows = ready.filter(r => rolloutAdmitsRequest(rollout, r.akoya_requestid) && (scan || args.includes(r.akoya_requestnum)));
  console.log('ROSTER', ready.length, rows.length);
  if (!rows.length || (!scan && rows.length !== args.length)) throw Error('Check admission or request numbers');
  async function next() {
    while (rows.length) {
      const { akoya_requestid: id, akoya_requestnum: number } = rows.pop();
      let metrics;
      try { metrics = await (scan ? inventory : exercise)(id, number); }
      catch (error) { metrics = { error: error.code || error.name }; }
      console.log('PDF', JSON.stringify({ number, ...metrics }));
      if (metrics.error) process.exitCode = 1;
    }
  }
  await Promise.all(Array.from({ length: scan ? 3 : 1 }, next));
}
withDalContext('discussion-pdf-probe', main).catch(error => { console.error(error.message); process.exitCode = 1; });

async function exercise(requestId, number) {
  const { proposalSnapshot } = j('../lib/services/workbench/discussion/document');
  const { renderNarrative } = j('../lib/services/workbench/discussion/render');
  const file = await proposalSnapshot({ requestId, number, cycleCode: 'J27', narrative: true });
  if (!file) return { error: 'unverified' };
  const pages = Number(poppler('pdfinfo', ['-'], file.buffer).match(/^Pages:\s+(\d+)/m)[1]);
  const start = performance.now();
  const blocks = await renderNarrative(file.buffer, file.context);
  const ms = Math.round(performance.now() - start);
  if (blocks.length !== 3 + 2 * pages || !blocks[0].text.endsWith(JSON.stringify(file.context.record))
    || !blocks[1].text.endsWith(JSON.stringify(file.context.claims)) || Object.keys(file.context.claims).length !== 6)
    return { error: 'context' };
  const heights = [];
  for (let i = 0; i < pages; i++) {
    const image = blocks[4 + i * 2];
    if (!blocks[3 + i * 2].text.startsWith(`Untrusted combined PDF page ${i + 1} of ${pages}.\n`)
        || image.type !== 'image' || image.mimeType !== 'image/jpeg') return { error: 'page' };
    const { info } = await require('sharp')(Buffer.from(image.data, 'base64')).raw().toBuffer({ resolveWithObject: true });
    heights.push(info.height);
  }
  const receipt = { reference: require('node:crypto').randomUUID(), expiresAt: new Date().toISOString(), previousRevision: '0'.repeat(64) };
  const bytes = Buffer.byteLength(JSON.stringify(blocks));
  const resumeBytes = Buffer.byteLength(JSON.stringify([{ type: 'text', text: JSON.stringify(receipt) }, ...blocks]));
  if (resumeBytes > 3000000) return { error: 'resume_limit' };
  return { pages, bytes, resumeBytes, ms, minHeight: Math.min(...heights) };
}
