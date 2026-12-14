#!/usr/bin/env node

/**
 * Read-only: why a staff member is or is not listed under Final writeup staffing.
 * That list is enabled systemusers holding `WMKF Final Writeup Reviewer` directly
 * (lib/dataverse/adapters/system-user.js listEnabledBySecurityRoleName).
 * Pins the production target; prints no GUIDs or credentials.
 * Usage: DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-staff-reviewer-eligibility.js --last=Rowat
 */

const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client.js');
// Mirrors FINAL_WRITEUP_REVIEWER_ROLE_NAME in shared/config/finalWriteupPersonas.js (ESM).
const ROLE = 'WMKF Final Writeup Reviewer';

const PRODUCTION_URL = 'https://wmkf.crm.dynamics.com';
const lastArg = process.argv.find((arg) => arg.startsWith('--last='));
const LAST_NAME = lastArg?.slice('--last='.length);
if (!/^[A-Za-z][A-Za-z -]{1,40}$/.test(LAST_NAME ?? '') || process.argv.length !== 3) {
  throw new Error('Pass exactly one --last=LASTNAME argument.');
}

async function get(client, path) {
  const response = await client.get(path, { Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"' });
  if (!response.ok) throw new Error(`GET ${path.split('?')[0]} returned HTTP ${response.status}.`);
  return response.body;
}

async function main() {
  loadEnvLocal();
  if (process.env.DATAVERSE_ALLOW_PROD_READS !== 'yes') {
    throw new Error('Production reads require DATAVERSE_ALLOW_PROD_READS=yes.');
  }
  if (process.env.DYNAMICS_URL !== PRODUCTION_URL) {
    throw new Error('DYNAMICS_URL does not match the pinned production target.');
  }
  const client = createClient({ resourceUrl: PRODUCTION_URL, token: await getAccessToken(PRODUCTION_URL) });
  const select = 'systemuserid,fullname,internalemailaddress,isdisabled,islicensed,accessmode,azureactivedirectoryobjectid,createdon';
  const filter = encodeURIComponent(`lastname eq '${LAST_NAME}'`);
  const users = (await get(client, `/systemusers?$select=${select}&$filter=${filter}`
    + '&$expand=systemuserroles_association($select=name),teammembership_association($select=teamid,name,isdefault)&$top=10')).value || [];

  const results = [];
  for (const user of users) {
    const directRoles = (user.systemuserroles_association || []).map((role) => role.name).sort();
    const teams = [];
    for (const team of user.teammembership_association || []) {
      const roles = (await get(client, `/teams(${team.teamid})?$select=name&$expand=teamroles_association($select=name)`))
        .teamroles_association?.map((role) => role.name) || [];
      teams.push({ name: team.name, isDefaultBusinessUnitTeam: team.isdefault === true, roles: roles.sort() });
    }
    const email = user.internalemailaddress || '';
    const reviewerDirect = directRoles.includes(ROLE);
    results.push({
      fullName: user.fullname,
      email,
      createdOn: user.createdon ?? null,
      enabled: user.isdisabled === false,
      licensed: user.islicensed ?? null,
      accessMode: user['accessmode@OData.Community.Display.V1.FormattedValue'] ?? user.accessmode ?? null,
      hasEntraIdentity: Boolean(user.azureactivedirectoryobjectid),
      wmkfEmail: /@wmkeck\.org$/i.test(email),
      directRoles,
      teams,
      reviewerRoleDirect: reviewerDirect,
      reviewerRoleViaTeamOnly: !reviewerDirect && teams.some((team) => team.roles.includes(ROLE)),
      listedUnderFinalWriteupStaffing: user.isdisabled === false && reviewerDirect,
    });
  }
  console.log(JSON.stringify({
    mode: 'READ_ONLY_PRODUCTION_STAFF_REVIEWER_ELIGIBILITY',
    checkedAt: new Date().toISOString(),
    lastName: LAST_NAME,
    role: ROLE,
    matches: results.length,
    users: results,
    note: 'App-side requirements (active profile, Identity linkage, App access) are visible on the Admin People & Access tabs.',
  }, null, 2));
}

main().catch((error) => {
  console.error(`FATAL: ${error.message}`);
  process.exitCode = 1;
});
