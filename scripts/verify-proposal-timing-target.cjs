'use strict';
const fs = require('node:fs');
const path = require('node:path');
const env = process.env;
const stop = label => { throw Error('Sandbox timing preflight failed: ' + label); };
if (env.VERCEL_ENV !== 'preview' || env.VERCEL_GIT_COMMIT_REF !== 'codex/j27-proposal-timing') stop('deployment scope');
if (!/^[a-f0-9]{40}$/.test(env.VERCEL_GIT_COMMIT_SHA || '')) stop('source revision');
const checkedUrl = (key) => {
  try { return new URL(env[key]); } catch { stop(key); }
};
const dv = checkedUrl('DYNAMICS_URL');
if (dv.origin !== 'https://orgd9e66399.crm.dynamics.com' || dv.username || dv.password) stop('Dataverse sandbox');
for (const key of ['POSTGRES_URL','DATABASE_URL']) {
  const db = checkedUrl(key);
  if (!['postgresql:','postgres:'].includes(db.protocol) ||
      !db.hostname.startsWith('ep-aged-wave-af1lprhm-pooler.') ||
      !db.hostname.endsWith('.neon.tech') || db.pathname !== '/neondb' ||
      !db.password || /[•*]/.test(db.password) || db.searchParams.has('host')) stop(key);
}
for (const key of ['DATAVERSE_DAL_ENFORCEMENT','DATAVERSE_TARGET_INTERLOCK','INITIAL_RATIONALE_SCHEMA_READY','MEETING_ROSTER_SCHEMA_READY','CHAIRS_RECOMMENDATION_ENABLED','FINAL_WRITEUP_SCHEMA_READY','FINAL_WRITEUP_ACKNOWLEDGEMENT_SCHEMA_READY']) {
  if (env[key] !== 'on') stop(key);
}
if (env.AUTH_REQUIRED !== 'true' || env.EMERGENCY_AUTH_BYPASS === 'true') stop('staff authentication');
for (const key of ['BOARD_WRITEUP_SCHEMA_READY','SITE_VISIT_MATERIALS_BACKGROUND_SCHEMA_READY']) {
  if (env[key]) stop(key);
}
fs.writeFileSync(path.join('public','proposal-timing-revision.txt'),env.VERCEL_GIT_COMMIT_SHA+'\n');
console.log('Sandbox timing preflight passed for the J27 database, Dataverse target, staff authentication and feature flags.');
