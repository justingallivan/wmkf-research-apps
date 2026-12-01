#!/usr/bin/env node
/**
 * Probe: the exact stored text of the staff-text fields on ONE TEST request,
 * for the staff text formatting rehearsal
 * (docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md, Rollout step 4).
 * Read-only against PRODUCTION: one akoya_request read by request number.
 * Refuses to print anything unless the request is marked as a test request
 * (wmkf_istestrequest), so real proposal text is never shown.
 *
 * Owner-run:
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-staff-text-values.cjs 1003544
 */
const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env.local'), quiet: true });

const TARGET = 'https://wmkf.crm.dynamics.com';
const FIELDS = [
  'wmkf_layabstract', 'wmkf_ai_methodologysummary', 'wmkf_ai_teaminfo',
  'wmkf_initialassessmentrationale', 'wmkf_recommendationrationale',
];

async function main() {
  const requestNumber = String(process.argv[2] || '').trim();
  if (!/^\d{6,8}$/.test(requestNumber)) throw new Error('Usage: probe-staff-text-values.cjs <test request number>');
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

  const select = ['akoya_requestnum', 'wmkf_istestrequest', ...FIELDS].join(',');
  const filter = encodeURIComponent(`akoya_requestnum eq '${requestNumber}'`);
  const result = await client.get(`/akoya_requests?$select=${select}&$filter=${filter}&$top=2`);
  if (!result.ok) throw new Error(`GET failed HTTP ${result.status}: ${result.body?.error?.code || 'unknown_code'}`);
  const rows = result.body.value;
  if (rows.length !== 1) throw new Error(`Expected one request ${requestNumber}, found ${rows.length}`);
  const rec = rows[0];
  if (rec.wmkf_istestrequest !== true) throw new Error(`Request ${requestNumber} is not marked as a test request; refusing to print its text.`);

  for (const field of FIELDS) {
    const value = rec[field];
    console.log(`--- ${field} (${typeof value === 'string' ? `${value.length} chars` : 'empty'}) ---`);
    if (typeof value === 'string') console.log(JSON.stringify(value));
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
