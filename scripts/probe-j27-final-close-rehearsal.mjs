#!/usr/bin/env node
/** Owner-authorized read-only probe for the J27 final-close rehearsal (2026-12-08, Session 717).
 * GET-only Dataverse reads of J27 Research **test** requests; refuses anything else.
 *
 * Usage:
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-j27-final-close-rehearsal.mjs
 *     Inventory: every J27 Research test request, with its Phase I status and decline fields.
 *   DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-j27-final-close-rehearsal.mjs --check 1004070 1004xxx
 *     After the close: status, decline reason and Other notes, decision-sent date, and the
 *     email activities regarding each request (state, subject, recipients' names and domains only).
 *
 * Plan: docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md (rehearsal).
 */
import { createRequire } from 'node:module';
import { PRODUCTION_HOSTS } from '../lib/dataverse/core/target-registry.js';
import { classifyTestRequestSnapshot } from '../lib/services/test-requests/isolation.js';
const require = createRequire(import.meta.url);
const { loadEnvLocal, getAccessToken, createClient } = require('../lib/dataverse/client.js');

const STATUS = {
  100000000: 'Pending', 100000004: 'Scored', 100000005: 'Not Scored', 707510005: 'Recommended Invite',
  707510006: 'Recommended Do Not Invite', 100000003: 'Invited', 100000002: 'Not Invited',
};
const PARTY = { 1: 'from', 2: 'to', 3: 'cc', 4: 'bcc' };
// One past each limit, so a full page is reported as truncated rather than complete.
const REQUEST_LIMIT = 200;
const EMAIL_LIMIT = 20;
const REQUEST_SELECT = [
  'akoya_requestid', 'akoya_requestnum', 'akoya_requeststatus', 'wmkf_phaseistatus', 'wmkf_readyforreview',
  'wmkf_istestrequest', 'wmkf_testcreationrunid', 'wmkf_declinereason', 'wmkf_denialnotes', 'wmkf_phaseidecisionsent', 'modifiedon',
].join(',');
const FORMATTED = 'odata.include-annotations="*"';

const formatted = (row, field) => row[`${field}@OData.Community.Display.V1.FormattedValue`] ?? null;
const domainOf = (address) => (typeof address === 'string' && address.includes('@') ? address.split('@').pop().toLowerCase() : null);

function requestView(row) {
  return {
    requestNumber: row.akoya_requestnum,
    requestId: row.akoya_requestid,
    requestStatus: row.akoya_requeststatus ?? null,
    phaseI: STATUS[row.wmkf_phaseistatus] || formatted(row, 'wmkf_phaseistatus') || row.wmkf_phaseistatus,
    phaseIValue: row.wmkf_phaseistatus ?? null,
    readyForReview: row.wmkf_readyforreview ?? null,
    factoryRun: Boolean(row.wmkf_testcreationrunid),
    // The close's own classifier: only 'synthetic' is in a rehearsal's scope (inCloseScope).
    closeClass: classifyTestRequestSnapshot(row).kind,
    declineReason: row.wmkf_declinereason == null ? null : `${row.wmkf_declinereason} ${formatted(row, 'wmkf_declinereason') || ''}`.trim(),
    otherNotes: row.wmkf_denialnotes ?? null,
    decisionSent: row.wmkf_phaseidecisionsent ?? null,
    modifiedOn: row.modifiedon,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const check = args[0] === '--check';
  const numbers = check ? args.slice(1) : [];
  if ((!check && args.length) || (check && (!numbers.length || numbers.length > 10 || !numbers.every((n) => /^\d{7}$/.test(n))))) {
    throw new Error('Usage: [--check <request number> ...] (up to 10 seven-digit numbers).');
  }
  loadEnvLocal();
  const resourceUrl = process.env.DYNAMICS_URL;
  if (!PRODUCTION_HOSTS.includes(new URL(resourceUrl).hostname.toLowerCase()) || process.env.DATAVERSE_ALLOW_PROD_READS !== 'yes') {
    throw new Error('Production read acknowledgment required.');
  }
  const client = createClient({ resourceUrl, token: await getAccessToken(resourceUrl) });
  const get = async (path) => {
    const result = await client.get(path, { Prefer: FORMATTED });
    if (!result.ok) throw Object.assign(new Error(`Read failed (${result.status}).`), { status: result.status });
    return result.body;
  };

  const programs = await get("/wmkf_grantprograms?$select=wmkf_grantprogramid&$filter=wmkf_name%20eq%20'Research'%20and%20statecode%20eq%200&$top=2");
  if (programs?.value?.length !== 1) throw new Error('Exact Research program required.');
  const programId = programs.value[0].wmkf_grantprogramid;
  if (!/^[0-9a-f-]{36}$/i.test(programId || '')) throw new Error('Invalid Research program identity.');

  const scope = `_wmkf_grantprogram_value eq ${programId} and wmkf_GrantCycle/wmkf_cyclecode eq 'J27' and wmkf_istestrequest eq true`;
  const filter = check ? `${scope} and (${numbers.map((n) => `akoya_requestnum eq '${n}'`).join(' or ')})` : scope;
  const params = new URLSearchParams({ $select: REQUEST_SELECT, $filter: filter, $orderby: 'akoya_requestnum asc', $top: String(REQUEST_LIMIT + 1) });
  const body = await get(`/akoya_requests?${params}`);
  if (!Array.isArray(body?.value) || body['@odata.nextLink']) throw new Error('Incomplete request read.');
  if (body.value.length > REQUEST_LIMIT) throw new Error(`More than ${REQUEST_LIMIT} J27 Research test requests; the inventory would be incomplete.`);
  const rows = body.value;
  const report = { checkedAt: new Date().toISOString(), readOnly: true, scope: 'J27 Research test requests', count: rows.length };

  if (!check) {
    report.requests = rows.map(requestView);
    console.log(JSON.stringify(report, null, 2));
    return;
  }

  const missing = numbers.filter((n) => !rows.some((row) => row.akoya_requestnum === n));
  if (missing.length) report.notJ27ResearchTestRequests = missing;
  report.requests = [];
  for (const row of rows) {
    const emailParams = new URLSearchParams({
      $select: 'activityid,subject,statecode,statuscode,directioncode,createdon,modifiedon',
      $filter: `_regardingobjectid_value eq ${row.akoya_requestid}`,
      $orderby: 'createdon desc', $top: String(EMAIL_LIMIT + 1),
    });
    const emails = await get(`/emails?${emailParams}`);
    // An unreadable or continued email list is not evidence that no draft exists.
    if (!Array.isArray(emails?.value)) throw new Error(`Email read for ${row.akoya_requestnum} returned no list.`);
    const emailRows = emails.value;
    const listed = [];
    for (const email of emailRows.slice(0, EMAIL_LIMIT)) {
      // Read each email's recipients as their own collection: its top-level paging says whether
      // the list is complete (a nested expansion can carry a continuation link even when it is).
      const partyParams = new URLSearchParams({
        $select: 'participationtypemask,addressused,_partyid_value',
        $filter: `_activityid_value eq ${email.activityid} and (participationtypemask eq 2 or participationtypemask eq 3 or participationtypemask eq 4)`,
        $top: '51',
      });
      const parties = await get(`/activityparties?${partyParams}`);
      const partyRows = Array.isArray(parties?.value) ? parties.value : null;
      listed.push({
        subject: email.subject,
        state: formatted(email, 'statecode') || email.statecode,
        status: formatted(email, 'statuscode') || email.statuscode,
        outgoing: email.directioncode ?? null,
        createdOn: email.createdon,
        recipientsComplete: Boolean(partyRows) && partyRows.length <= 50 && !parties['@odata.nextLink'],
        recipients: (partyRows || []).slice(0, 50).map((party) => ({
          as: PARTY[party.participationtypemask] || party.participationtypemask,
          name: formatted(party, '_partyid_value'),
          type: party['_partyid_value@Microsoft.Dynamics.CRM.lookuplogicalname'] || null,
          domain: domainOf(party.addressused),
        })),
      });
    }
    report.requests.push({
      ...requestView(row),
      // A full page means older emails were left out: say so rather than imply none exist.
      emailsTruncated: emailRows.length > EMAIL_LIMIT || Boolean(emails['@odata.nextLink']),
      emails: listed,
    });
  }
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(JSON.stringify({ failed: true, status: error.status || null, message: String(error.message || '').replace(/https?:\/\/\S+/g, '[URL]').slice(0, 200) }));
  process.exitCode = 1;
});
