#!/usr/bin/env node
/**
 * READ-ONLY probe: which Board members the Workbench offers as advisor picks.
 *
 * Resolves the list the same way the app does in Production: active roster
 * profiles with role Board (`eligibleRoster(['Board'])`, which the recipient
 * directory behind advisor picks uses when EXPERTISE_ROSTER_BACKEND=dataverse).
 * For each, prints the numeric roster id, name, role, affiliation, whether a
 * Contact is linked, and how many requests are ticked for them in
 * `proposal_list_advisor_picks`. Never prints email addresses.
 *
 * Dataverse reads only (no writes); Postgres SELECTs only.
 *
 * Usage (owner-run; production):
 *   DATAVERSE_ALLOW_PROD_READS=yes node --import ./scripts/lib/use-extensionless.mjs scripts/probe-board-advisor-roster.mjs
 */
import { readFileSync } from 'node:fs';

try {
  const env = readFileSync(new URL('../.env.local', import.meta.url), 'utf8');
  for (const line of env.split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
  }
} catch {}

// Production's roster backend; set for this process only.
process.env.EXPERTISE_ROSTER_BACKEND = 'dataverse';

if (!process.env.POSTGRES_URL) {
  console.error('POSTGRES_URL missing.');
  process.exit(2);
}

const { enterDynamicsBypassForScript } = await import('../lib/services/dynamics-context.js');
enterDynamicsBypassForScript('probe-board-advisor-roster');
const { eligibleRoster } = await import('../lib/services/expertise-finder/roster-consumer-service.js');
const { sql } = await import('@vercel/postgres');

let board;
try {
  board = await eligibleRoster(['Board']);
} catch (error) {
  console.error(`Roster read failed: ${error.message}`);
  process.exit(2);
}

const picks = await sql`SELECT roster_id, COUNT(*)::int AS n FROM proposal_list_advisor_picks GROUP BY roster_id`;
const pickCounts = new Map(picks.rows.map((row) => [Number(row.roster_id), row.n]));

console.log(`Board members offered as advisor picks: ${board.length}\n`);
for (const person of board) {
  const linked = person.dataverse_contact_id ? 'contact linked' : 'no contact';
  const ticked = pickCounts.get(Number(person.id)) || 0;
  console.log(`#${person.id}  ${person.name}`);
  console.log(`    role: ${person.role || '-'} | affiliation: ${person.affiliation || '-'} | ${linked} | ticked on ${ticked} request(s)`);
}
process.exit(0);
