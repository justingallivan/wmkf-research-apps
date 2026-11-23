// Read-only D26 Research inventory. Load .env.local and set DATAVERSE_ALLOW_PROD_READS=yes.
// Prints request numbers, source categories and PDF measurements only. No content is persisted.
import assert from 'node:assert/strict';
import dv from '../lib/dataverse/client.js';
import { PRODUCTION_HOSTS } from '../lib/dataverse/core/target-registry.js';
import { withDalContext } from '../lib/dataverse/core/context.js';
import { createStrictTestRequestSourceDependencies, discoverTestRequestSourceDocuments,
  assertTestRequestSourceReadLimits, hydrateTestRequestSourceDocument } from '../lib/services/test-requests/admin-preview-service.js';
import { buildNarrativeBibliographyPdf } from '../lib/services/test-requests/narrative-bibliography.js';
import parsePdf from 'pdf-parse';

const args = process.argv.slice(2);
const requestNumber = /^--request-number=(\d+)$/.exec(args[0] ?? '')?.[1];
assert(args.length === 0 || (args.length === 1 && (args[0] === '--package-metadata' || requestNumber)), 'Unexpected arguments');
const metadataOnly = args.includes('--package-metadata');
const resourceUrl = process.env.DYNAMICS_URL;
assert(process.env.DATAVERSE_ALLOW_PROD_READS === 'yes' && PRODUCTION_HOSTS.includes(new URL(resourceUrl).hostname));
const client = dv.createClient({ resourceUrl, token: await dv.getAccessToken(resourceUrl) });
const params = new URLSearchParams({
  $select: 'akoya_requestid,akoya_requestnum',
  $filter: "wmkf_GrantCycle/wmkf_cyclecode eq 'D26' and wmkf_GrantProgram/wmkf_name eq 'Research' and wmkf_phaseistatus eq 100000003 and (wmkf_istestrequest eq null or wmkf_istestrequest eq false)",
  $orderby: 'akoya_requestnum asc,akoya_requestid asc', $top: '20',
});
const roster = await client.get('/akoya_requests?' + params);
assert(roster.ok && roster.body.value.length === 20, 'Expected 20 D26 proposals');
// Keep applicant text out of the output (and off disk).
const ids = roster.body.value.map(row => row.akoya_requestid);
assert(ids.every(id => /^[0-9a-f-]{36}$/i.test(id)));
const abstractQuery = new URLSearchParams({ $select: 'akoya_requestnum,wmkf_abstract',
  $filter: ids.map(id => 'akoya_requestid eq ' + id).join(' or '), $top: '20' });
const abstracts = await client.get('/akoya_requests?' + abstractQuery);
assert(abstracts.ok && abstracts.body.value.length === 20);
const hasAbstract = new Set(abstracts.body.value.filter(row => row.wmkf_abstract?.trim()).map(row => row.akoya_requestnum));
const rows = roster.body.value.filter(row => !requestNumber || row.akoya_requestnum === requestNumber);
assert(rows.length > 0, 'Request must be inside the fixed cohort');
const deps = createStrictTestRequestSourceDependencies();
const kinds = ['proposalNarrative', 'proposalBibliography'];
async function inspect(row) {
  const result = { number: row.akoya_requestnum };
  const { documents, errors } = await discoverTestRequestSourceDocuments(row, deps);
  result.hasAbstract = hasAbstract.has(row.akoya_requestnum);
  result.canonicalReviewerFiles = documents.filter(d => d.kind === 'reviewerProposal').length;
  result.discoveryErrors = errors.map(e => e.code);
  try {
    assertTestRequestSourceReadLimits(documents);
    result.fullInventoryWithinReadLimits = true;
  } catch (error) {
    result.fullInventoryWithinReadLimits = false;
    result.packageLimitCode = error.code;
  }
  if (metadataOnly) return result;
  const selected = documents.filter(d => kinds.includes(d.kind));
  assertTestRequestSourceReadLimits(selected);
  const bytes = {};
  for (const kind of kinds) {
    const doc = selected.find(d => d.kind === kind);
    if (!doc) { result[kind] = errors.length ? 'unverified' : 'missing'; continue; }
    const part = result[kind] = { source: doc.label.includes('Phase II original') ? 'Phase II' : 'AI Materials', bytes: doc.size };
    try {
      let buffer;
      await hydrateTestRequestSourceDocument(doc, { ...deps, downloadFile: async (...args) => {
        const file = await deps.downloadFile(...args);
        buffer = file.buffer;
        return file;
      } });
      bytes[kind] = buffer;
      const pdf = await parsePdf(new Uint8Array(buffer));
      part.pages = pdf.numpages;
      part.textChars = pdf.text.trim().length;
    } catch (error) {
      part.error = error.code || error.name;
      part.http = error.status || /\b(429|5\d\d)\b/.exec(error.message)?.[1];
    }
  }
  if (bytes.proposalNarrative && bytes.proposalBibliography) {
    const joined = await buildNarrativeBibliographyPdf(bytes.proposalNarrative, bytes.proposalBibliography);
    const pdf = await parsePdf(new Uint8Array(joined.buffer));
    result.joined = { pages: pdf.numpages, chars: pdf.text.trim().length };
  }
  return result;
}
await withDalContext('probe-d26-find-pilot-documents', async () => {
  async function report(row) {
    try { console.log('INVENTORY ' + JSON.stringify(await inspect(row))); }
    catch (error) { console.log('INVENTORY ' + JSON.stringify({ number: row.akoya_requestnum, error: error.code || error.name })); }
  }
  // Small bounded batches limit pressure on the document libraries.
  for (let start = 0; start < rows.length; start += 2) {
    await Promise.all(rows.slice(start, start + 2).map(report));
  }
});
