#!/usr/bin/env node
/** Read-only: has anything ever been written to akoya_request.wmkf_ai_riskflags?
 * Checks (1) Requests that hold a value now, (2) audit records of creates/updates that touched the
 * column (catches values written and later cleared; only as far back as audit retention and only
 * if auditing was on), and (3) AI run raw outputs that mention "riskflag".
 * Owner-run only (production reads need DATAVERSE_ALLOW_PROD_READS=yes set by the owner).
 * Usage: node scripts/probe-riskflags-ever-written.cjs --target=prod */
const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client');
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const FIELD = 'wmkf_ai_riskflags';
(async () => {
  if (arg('target') !== 'prod') throw new Error('Specify --target=prod');
  loadEnvLocal();
  const resourceUrl = process.env.DYNAMICS_URL;
  if (!resourceUrl) throw new Error('Target URL is not configured');
  const c = createClient({ resourceUrl, token: await getAccessToken(resourceUrl), dryRun: true });
  const ann = { Prefer: 'odata.include-annotations="*"' };
  const must = (label, r) => { if (!r.ok) throw new Error(`${label} HTTP ${r.status}`); return r.body; };

  // 1. Current values.
  const now = must('Current-value read', await c.get(
    `/akoya_requests?$filter=${FIELD} ne null&$select=akoya_requestnum,modifiedon,${FIELD}&$orderby=modifiedon desc&$top=25&$count=true`, ann));
  console.log(`=== 1. Requests with a value in ${FIELD} now: ${now['@odata.count'] ?? now.value.length}`);
  for (const r of now.value) {
    const v = String(r[FIELD]);
    console.log(`  ${r.akoya_requestnum}  modified ${r.modifiedon}  ${v.length} chars  ${JSON.stringify(v.slice(0, 120))}`);
  }

  // 2. Audit history.
  const org = must('Org audit read', await c.get('/organizations?$select=isauditenabled,auditretentionperiodv2'));
  const ent = must('Entity audit read', await c.get("/EntityDefinitions(LogicalName='akoya_request')?$select=IsAuditEnabled"));
  const att = must('Column metadata read', await c.get(
    `/EntityDefinitions(LogicalName='akoya_request')/Attributes(LogicalName='${FIELD}')?$select=IsAuditEnabled,ColumnNumber,CreatedOn`));
  const o = org.value[0] || {};
  console.log(`\n=== 2. Audit history`);
  console.log(`  auditing on: org=${o.isauditenabled} (retention days=${o.auditretentionperiodv2 ?? '?'}), table=${ent.IsAuditEnabled?.Value}, column=${att.IsAuditEnabled?.Value}`);
  console.log(`  column created: ${att.CreatedOn ?? 'unknown'}; column number ${att.ColumnNumber}`);
  const audits = await c.get(
    `/audits?$filter=objecttypecode eq 'akoya_request' and (operation eq 1 or operation eq 2) and contains(attributemask,',${att.ColumnNumber},')` +
    `&$select=createdon,operation,_objectid_value,_userid_value&$orderby=createdon desc&$top=25&$count=true`, ann);
  if (!audits.ok) {
    console.log(`  audit search unavailable (HTTP ${audits.status}); this check is inconclusive`);
  } else {
    console.log(`  creates/updates that touched the column: ${audits.body['@odata.count'] ?? audits.body.value.length}`);
    for (const a of audits.body.value) {
      console.log(`  ${a.createdon}  ${a['operation@OData.Community.Display.V1.FormattedValue'] ?? a.operation}  request ${a._objectid_value}  by ${a['_userid_value@OData.Community.Display.V1.FormattedValue'] ?? a._userid_value}`);
    }
  }

  // 3. AI run outputs that mention the field.
  const runs = await c.get(
    `/wmkf_ai_runs?$filter=contains(wmkf_ai_rawoutput,'riskflag')&$select=createdon,_wmkf_ai_request_value,wmkf_ai_model&$orderby=createdon desc&$top=10&$count=true`, ann);
  console.log(`\n=== 3. AI run outputs mentioning "riskflag"`);
  if (!runs.ok) console.log(`  search unavailable (HTTP ${runs.status}); this check is inconclusive`);
  else {
    console.log(`  matches: ${runs.body['@odata.count'] ?? runs.body.value.length}`);
    for (const x of runs.body.value) {
      console.log(`  ${x.createdon}  request ${x['_wmkf_ai_request_value@OData.Community.Display.V1.FormattedValue'] ?? x._wmkf_ai_request_value ?? '(none)'}  ${x.wmkf_ai_model ?? ''}`);
    }
  }
})().catch((e) => { console.error(`Probe failed: ${/HTTP|Specify|Target/.test(e.message) ? e.message : 'authentication or transport failure'}`); process.exitCode = 1; });
