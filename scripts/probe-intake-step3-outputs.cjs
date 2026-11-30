#!/usr/bin/env node
/**
 * Probe: has Connor's Research intake step 3 (AI review) run on a request?
 * Read-only against PRODUCTION: one akoya_request read by request number and
 * one wmkf_ai_run listing for that request. Dataverse GETs only; the sole POST
 * acquires the application's OAuth token.
 *
 * Prints, per step-3 output field, only whether it holds a value (and its
 * length for text), never the text itself; then context fields (MR/SE Program
 * field, Grant program, ready flag, Phase I status, test marker) with their
 * labels; then each AI run row's prompt, status, run source and date.
 *
 * Owner-run:
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-intake-step3-outputs.cjs 1003542
 */
const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '..', '.env.local'), quiet: true });

const TARGET = 'https://wmkf.crm.dynamics.com';
// Step-3 outputs per docs/POWER_AUTOMATE_RESEARCH_INTAKE_FLOWS.md section 5.
const FIELDS = [
  'wmkf_wmkfprojectdescription', 'wmkf_layabstract', 'wmkf_ai_methodologysummary',
  'wmkf_ai_teaminfo', 'wmkf_recommendationrationale', '_wmkf_programareaserved_value',
  'wmkf_ai_keywords', 'wmkf_ai_methodologies', 'wmkf_ai_pdscores',
  'wmkf_ai_injectionflag', 'wmkf_ai_injectionnotes', 'wmkf_ai_compliancecheck',
  'wmkf_ai_complianceissues', 'wmkf_ai_fitassessment', 'wmkf_ai_fitrationale',
];
// Context: whether step 3 set MR/SE (section 10 question 2), and whether the
// request qualifies for a proposal list (ready, Scored, test marker).
const CONTEXT = [
  '_akoya_programid_value', '_wmkf_grantprogram_value', 'wmkf_readyforreview',
  'wmkf_phaseistatus', 'wmkf_istestrequest',
];
const FORMATTED = '@OData.Community.Display.V1.FormattedValue';

async function main() {
  const requestNumber = String(process.argv[2] || '').trim();
  if (!/^\d{6,8}$/.test(requestNumber)) throw new Error('Usage: probe-intake-step3-outputs.cjs <request number>');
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
  async function get(p) {
    const result = await client.get(p, { Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"' });
    if (!result.ok) throw new Error(`GET failed HTTP ${result.status}: ${result.body?.error?.code || 'unknown_code'} ${result.body?.error?.message || ''}`.trim());
    return result.body;
  }

  const select = ['akoya_requestid', 'akoya_requestnum', ...FIELDS, ...CONTEXT].join(',');
  const rows = (await get(`/akoya_requests?$select=${select}&$filter=${encodeURIComponent(`akoya_requestnum eq '${requestNumber}'`)}&$top=2`)).value;
  if (rows.length !== 1) throw new Error(`Expected one request ${requestNumber}, found ${rows.length}`);
  const rec = rows[0];

  console.log(`--- step-3 fields on ${requestNumber} ---`);
  for (const field of FIELDS) {
    const value = rec[field];
    let shown;
    if (value === null || value === undefined || value === '') shown = 'EMPTY';
    else if (typeof value === 'string' && !rec[`${field}${FORMATTED}`]) shown = `set (${value.length} chars)`;
    else shown = `set (${rec[`${field}${FORMATTED}`] ?? value})`;
    console.log(`${field.padEnd(32)} ${shown}`);
  }

  console.log(`\n--- context ---`);
  for (const field of CONTEXT) {
    const value = rec[field];
    const shown = value === null || value === undefined ? 'EMPTY' : (rec[`${field}${FORMATTED}`] ?? String(value));
    console.log(`${field.padEnd(32)} ${shown}`);
  }

  const runs = (await get(`/wmkf_ai_runs?$select=wmkf_ai_status,wmkf_ai_runsource,createdon,_wmkf_ai_prompt_value&$filter=${encodeURIComponent(`_wmkf_ai_request_value eq ${rec.akoya_requestid}`)}&$orderby=createdon asc&$top=200`)).value;
  console.log(`\n--- wmkf_ai_run rows: ${runs.length} ---`);
  for (const run of runs) {
    console.log([
      run.createdon,
      run[`_wmkf_ai_prompt_value${FORMATTED}`] || run._wmkf_ai_prompt_value || '(no prompt)',
      run[`wmkf_ai_status${FORMATTED}`] ?? run.wmkf_ai_status,
      run[`wmkf_ai_runsource${FORMATTED}`] ?? run.wmkf_ai_runsource,
    ].join('  '));
  }
}

main().catch((e) => { console.error(e.message); process.exit(1); });
