#!/usr/bin/env node
/**
 * Probe: why does the Workbench say a request's staff version is "not built
 * yet"? Read-only against PRODUCTION: one akoya_request read by request number,
 * its SharePoint document-location buckets, and a recursive Graph listing per
 * bucket. Nothing is downloaded or written.
 *
 * Prints every listed file (library, folder, name, size), then the verdict the
 * app's own `listProposalDocuments` reaches, then any file whose name mentions
 * "staff" so a near-miss (space instead of dash, wrong folder, duplicate copy,
 * other extension) is visible.
 *
 * Owner-run:
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-staff-version-match.mjs 1003542
 */
import { createRequire } from 'node:module';
import { withDalContext } from '../lib/dataverse/core/context.js';
import { PRODUCTION_HOSTS } from '../lib/dataverse/core/target-registry.js';

const require = createRequire(import.meta.url);
const { loadEnvLocal } = require('../lib/dataverse/client.js');

async function main() {
  const requestNumber = String(process.argv[2] || '').trim();
  if (!/^\d{6,8}$/.test(requestNumber)) throw new Error('Usage: probe-staff-version-match.mjs <request number>');
  loadEnvLocal();
  if (process.env.VERCEL_ENV) throw new Error('Run locally, not inside a deployment.');
  const host = new URL(process.env.DYNAMICS_URL).hostname.toLowerCase();
  if (!PRODUCTION_HOSTS.includes(host) || process.env.DATAVERSE_ALLOW_PROD_READS !== 'yes') {
    throw new Error('Production read acknowledgment required (DATAVERSE_ALLOW_PROD_READS=yes).');
  }
  delete process.env.DATAVERSE_PROD_WRITE_ACK;

  const grantRequestAdapter = await import('../lib/dataverse/adapters/grant-request.js');
  const { linkedCycleCode, linkedCycleExpand } = await import('../lib/dataverse/adapters/operations-grant-cycle.js');
  const { getRequestSharePointBuckets } = await import('../lib/utils/sharepoint-buckets.js');
  const { GraphService } = await import('../lib/services/graph-service.js');
  const { listProposalDocuments } = await import('../lib/services/workbench-proposal-documents.js');

  await withDalContext('probe-staff-version-match', async () => {
    const rows = await grantRequestAdapter.findByRequestNumber(requestNumber, {
      select: grantRequestAdapter.SELECT_PROFILES.DOCUMENT_SCOPE,
      expand: linkedCycleExpand(),
    });
    const rec = (rows?.records || rows?.value || rows || [])[0];
    if (!rec?.akoya_requestid) throw new Error(`No request ${requestNumber}`);
    const cycleCode = linkedCycleCode(rec);
    console.log(`Request ${rec.akoya_requestnum}, cycle ${cycleCode || '(none)'}`);

    const buckets = await getRequestSharePointBuckets(rec.akoya_requestid, rec.akoya_requestnum);
    console.log('\n--- buckets ---');
    for (const b of buckets) console.log(`${b.source}  ${b.library}  ${b.folder}`);

    console.log('\n--- files ---');
    const staffish = [];
    for (const b of buckets) {
      try {
        const files = await GraphService.listFiles(b.library, b.folder, { recursive: true, excludeApplicantMaterialsBackgroundUploads: true });
        for (const f of files) {
          const line = `${b.library}  ${f.folder || b.folder}  ${f.name}  (${f.size ?? '?'} bytes)`;
          console.log(line);
          if (/staff/i.test(f.name)) staffish.push(line);
        }
      } catch (e) {
        console.log(`LIST FAILED ${b.library}/${b.folder}: ${e.message}`);
      }
    }

    const result = await listProposalDocuments(rec.akoya_requestid, rec.akoya_requestnum, cycleCode);
    console.log('\n--- app verdict ---');
    console.log(`layout: ${result.layout || '(phase slots, not single-submission)'}`);
    console.log(`staffVersion: ${JSON.stringify(result.staffVersion ?? null)}`);
    console.log(`expected name: *_staff-version_${rec.akoya_requestnum}.pdf at the root of the one active akoya_request folder`);
    if (result.errors?.length) console.log(`listing errors: ${JSON.stringify(result.errors)}`);

    console.log('\n--- names containing "staff" ---');
    console.log(staffish.length ? staffish.join('\n') : '(none)');
  });
}

main().catch((e) => { console.error(e.message); process.exit(1); });
