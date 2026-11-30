#!/usr/bin/env node
/**
 * Read-only metadata check for the one-page summary editing plan
 * (docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md, prerequisite 2).
 *
 * For each one-page field on akoya_request, prints its type, maximum length,
 * whether it can be read and updated, and whether field-level audit is on.
 * Also prints whether auditing is on for the akoya_request table and for the
 * organization, since field audit records nothing unless both are on.
 * Metadata only: no request rows, ids or text are read.
 *
 * Dataverse GETs only, through a dryRun client; the sole POST acquires the
 * application's OAuth token. Uses .env.local's DYNAMICS_* credentials.
 * Owner-run:
 *   node scripts/probe-one-page-summary-fields.cjs --target=prod
 *   node scripts/probe-one-page-summary-fields.cjs --target=sandbox
 */
const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client');

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const FIELDS = [
  { name: 'wmkf_layabstract', label: 'Executive Summary' },
  { name: 'wmkf_ai_methodologysummary', label: 'Methodology' },
  { name: 'wmkf_ai_teaminfo', label: 'Personnel' },
  { name: 'wmkf_initialassessmentrationale', label: 'Staff rationale' },
  { name: 'wmkf_recommendationrationale', label: "Claude's rationale (read-only draft)" },
];

(async () => {
  if (process.env.VERCEL_ENV) throw new Error('Run locally, not inside a deployment.');
  const target = arg('target');
  if (target !== 'prod' && target !== 'sandbox') throw new Error('Specify --target=prod or --target=sandbox');
  loadEnvLocal();
  const resourceUrl = target === 'prod' ? process.env.DYNAMICS_URL : process.env.DYNAMICS_SANDBOX_URL;
  if (!resourceUrl) throw new Error(`${target === 'prod' ? 'DYNAMICS_URL' : 'DYNAMICS_SANDBOX_URL'} is not configured`);
  delete process.env.DATAVERSE_PROD_WRITE_ACK;
  Object.assign(process.env, { DATAVERSE_TARGET_INTERLOCK: 'on', DATAVERSE_DAL_ENFORCEMENT: 'on' });
  if (target === 'prod') process.env.DATAVERSE_ALLOW_PROD_READS = 'yes';

  const client = createClient({ resourceUrl, token: await getAccessToken(resourceUrl), dryRun: true });
  const get = async (path) => {
    const r = await client.get(path, {});
    if (!r.ok) {
      const error = new Error(`HTTP ${r.status}: ${r.body?.error?.code || 'unknown_code'}`);
      error.status = r.status;
      throw error;
    }
    return r.body;
  };

  console.log(`# One-page summary fields on akoya_request (${target}: ${new URL(resourceUrl).hostname})\n`);
  let problems = 0;

  try {
    const org = (await get('/organizations?$select=isauditenabled')).value?.[0];
    console.log(`Organization auditing: ${org?.isauditenabled === true ? 'on' : 'OFF'}`);
    if (org?.isauditenabled !== true) problems++;
  } catch (error) {
    problems++;
    console.log(`Organization auditing: could not read (${error.message})`);
  }
  const def = "/EntityDefinitions(LogicalName='akoya_request')";
  try {
    const entity = await get(`${def}?$select=LogicalName,IsAuditEnabled`);
    console.log(`akoya_request table auditing: ${entity.IsAuditEnabled?.Value === true ? 'on' : 'OFF'}\n`);
    if (entity.IsAuditEnabled?.Value !== true) problems++;
  } catch (error) {
    problems++;
    console.log(`akoya_request table auditing: could not read (${error.message})\n`);
  }

  for (const field of FIELDS) {
    let meta;
    try {
      meta = await get(`${def}/Attributes(LogicalName='${field.name}')?$select=LogicalName,AttributeType,IsValidForRead,IsValidForUpdate,IsAuditEnabled`);
    } catch (error) {
      problems++;
      console.log(`${field.label} (${field.name}): ${error.status === 404 ? 'MISSING' : `could not read (${error.message})`}`);
      continue;
    }
    let maxLength = null;
    if (meta.AttributeType === 'Memo' || meta.AttributeType === 'String') {
      const cast = meta.AttributeType === 'Memo' ? 'MemoAttributeMetadata' : 'StringAttributeMetadata';
      maxLength = (await get(`${def}/Attributes(LogicalName='${field.name}')/Microsoft.Dynamics.CRM.${cast}?$select=MaxLength`)).MaxLength;
    }
    const audit = meta.IsAuditEnabled?.Value === true;
    if (!audit || !meta.IsValidForRead || !meta.IsValidForUpdate) problems++;
    console.log(`${field.label} (${field.name}): ${meta.AttributeType}, max ${maxLength ?? 'n/a'} characters, `
      + `read ${meta.IsValidForRead}, update ${meta.IsValidForUpdate}, field audit ${audit ? 'on' : 'OFF'}`);
  }

  console.log(problems
    ? `\n${problems} item(s) need attention (missing field, audit off, or not readable/updatable).`
    : '\nAll fields present, readable, updatable and audited.');
  if (problems) process.exitCode = 1;
})().catch((error) => { console.error(error.message); process.exit(1); });
