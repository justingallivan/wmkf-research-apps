#!/usr/bin/env node

/**
 * READ-ONLY metadata probe: is Dataverse auditing on for the roster setting
 * "Offer for advisor picks" (wmkf_expertiseprofile.wmkf_advisorpicksheld,
 * wave 43)? The wave 43 schema script does not set auditing, so this confirms
 * whether changes to the setting are recorded.
 *
 * Checks, all GET, metadata only (no record data is read):
 *   1. Org-level isauditenabled (master switch).
 *   2. Entity-level IsAuditEnabled for wmkf_expertiseprofile.
 *   3. Attribute-level IsAuditEnabled for wmkf_advisorpicksheld.
 * Changes are audited only when all three are on.
 *
 * Usage (owner-run; production):
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-advisor-picks-held-audit.mjs
 */

import { readFileSync } from 'fs';
import { resolve } from 'path';

for (const envFile of ['.env', '.env.local']) {
  try {
    const c = readFileSync(resolve(process.cwd(), envFile), 'utf8');
    for (const line of c.split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i === -1) continue;
      const k = t.slice(0, i).trim();
      const v = t.slice(i + 1).trim().replace(/^["']|["']$/g, '');
      if (!process.env[k]) process.env[k] = v;
    }
  } catch {}
}

if (process.env.DATAVERSE_ALLOW_PROD_READS !== 'yes') {
  console.error('Refusing to run: set DATAVERSE_ALLOW_PROD_READS=yes (owner-run metadata read).');
  process.exit(2);
}

const { DYNAMICS_URL, DYNAMICS_TENANT_ID, DYNAMICS_CLIENT_ID, DYNAMICS_CLIENT_SECRET } = process.env;
if (!DYNAMICS_URL || !DYNAMICS_TENANT_ID || !DYNAMICS_CLIENT_ID || !DYNAMICS_CLIENT_SECRET) {
  console.error('Missing Dynamics credentials in env');
  process.exit(1);
}

const tokenResp = await fetch(
  `https://login.microsoftonline.com/${DYNAMICS_TENANT_ID}/oauth2/v2.0/token`,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: DYNAMICS_CLIENT_ID,
      client_secret: DYNAMICS_CLIENT_SECRET,
      scope: `${DYNAMICS_URL}/.default`,
    }).toString(),
  },
);
const token = (await tokenResp.json()).access_token;
if (!token) { console.error('Failed to acquire token'); process.exit(1); }

const base = `${DYNAMICS_URL}/api/data/v9.2`;
async function get(path) {
  const r = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch {}
  return { ok: r.ok, status: r.status, json, text };
}

const org = await get('/organizations?$select=isauditenabled');
const orgOn = org.json?.value?.[0]?.isauditenabled;
console.log(`1. Org auditing:                 ${org.ok ? orgOn : `ERROR ${org.status}: ${org.text.slice(0, 200)}`}`);

const ent = await get("/EntityDefinitions(LogicalName='wmkf_expertiseprofile')?$select=IsAuditEnabled");
const entOn = ent.json?.IsAuditEnabled?.Value;
console.log(`2. wmkf_expertiseprofile:        ${ent.ok ? entOn : `ERROR ${ent.status}: ${ent.text.slice(0, 200)}`}`);

const attr = await get("/EntityDefinitions(LogicalName='wmkf_expertiseprofile')/Attributes(LogicalName='wmkf_advisorpicksheld')?$select=IsAuditEnabled");
const attrOn = attr.json?.IsAuditEnabled?.Value;
console.log(`3. wmkf_advisorpicksheld column: ${attr.ok ? attrOn : `ERROR ${attr.status}: ${attr.text.slice(0, 200)}`}`);

if (org.ok && ent.ok && attr.ok) {
  console.log(orgOn && entOn && attrOn
    ? '\nResult: changes to "Offer for advisor picks" are audited.'
    : '\nResult: NOT audited — at least one level above is off.');
}
