#!/usr/bin/env node
/**
 * Probe: which existing J27 narrative values would display differently once the
 * staff text format (docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md) is on?
 * Read-only against PRODUCTION: one akoya_request listing filtered to requests
 * linked to the J27 Grant Cycle. Dataverse GETs only; the sole POST acquires the
 * application's OAuth token.
 *
 * Prints, per field, counts only: values present, values containing any of the
 * format's symbols (* ~ ^ + \), and values containing a mark-shaped run, by mark.
 * For mark-shaped runs it lists request numbers, never the text.
 *
 * The mark patterns approximate the plan's grammar (no parser exists yet). They
 * err toward flagging: a flagged value may still display as written.
 *
 * Owner-run:
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-staff-text-collisions.cjs
 */
const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env.local'), quiet: true });

const TARGET = 'https://wmkf.crm.dynamics.com';
const CYCLE = 'J27';
// The plan's formatted fields, plus the AI draft rationale its prompt will format.
const FIELDS = [
  'wmkf_layabstract', 'wmkf_ai_methodologysummary', 'wmkf_ai_teaminfo',
  'wmkf_initialassessmentrationale', 'wmkf_recommendationrationale',
];
const SYMBOLS = /[*~^+\\]/;
const MARKS = {
  bold: /\*\*(?=\S)[^\n]*?\S\*\*/,
  italic: /(?:^|[^*\\])\*(?=[^\s*])[^*\n]*?[^\s*\\]\*(?!\*)/m,
  underline: /\+\+(?=\S)[^\n]*?\S\+\+/,
  superscript: /\^[A-Za-z0-9]+[+\-−]?\^/,
  subscript: /~[A-Za-z0-9]+[+\-−]?~/,
};

async function main() {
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

  const select = ['akoya_requestnum', ...FIELDS].join(',');
  const filter = encodeURIComponent(`wmkf_GrantCycle/wmkf_cyclecode eq '${CYCLE}'`);
  const result = await client.get(`/akoya_requests?$select=${select}&$filter=${filter}&$top=5000`);
  if (!result.ok) {
    throw new Error(`GET failed HTTP ${result.status}: ${result.body?.error?.code || 'unknown_code'} ${result.body?.error?.message || ''}`.trim());
  }
  if (result.body['@odata.nextLink']) throw new Error('More than one page of requests; extend the probe to page.');
  const rows = result.body.value;
  console.log(`${rows.length} requests linked to ${CYCLE}\n`);

  for (const field of FIELDS) {
    const present = rows.filter((row) => typeof row[field] === 'string' && row[field].length > 0);
    const withSymbols = present.filter((row) => SYMBOLS.test(row[field]));
    console.log(`--- ${field}: ${present.length} set, ${withSymbols.length} contain * ~ ^ + or \\ ---`);
    const angle = present.filter(row => /[<>]/.test(row[field])).length;
    const entity = present.filter(row => /&(?:[a-z]+|#\d+|#x[\da-f]+);/i.test(row[field])).length;
    const paragraph = present.filter(row => /^\s*<p(?:\s|>)/i.test(row[field]));
    console.log(`  literal angle brackets: ${angle}; entity-shaped: ${entity}; paragraph-shaped: ${paragraph.length}`);
    if (paragraph.length) console.log('  inspect privately:', paragraph.map(row => row.akoya_requestnum).join(', '));
    for (const [mark, pattern] of Object.entries(MARKS)) {
      const hits = present.filter((row) => pattern.test(row[field])).map((row) => row.akoya_requestnum);
      if (hits.length) console.log(`  ${mark.padEnd(12)} ${hits.length}: ${hits.join(', ')}`);
    }
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
