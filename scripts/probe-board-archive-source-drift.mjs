#!/usr/bin/env node
/**
 * Read-only: for each Board archive entry, compare the source metadata frozen at
 * "Confirm and start archival" (board_writeup_runs journal) with current Graph
 * metadata, field by field. Diagnoses board_source_changed holds.
 * No writes: one SELECT via readCycle plus Graph metadata GETs.
 * Prints eTag version suffixes only (no item GUIDs) and booleans for equality.
 * Usage: DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-board-archive-source-drift.mjs --cycle=D26
 */
import fs from 'fs';
import './lib/use-extensionless.mjs';

for (const file of ['.env', '.env.local']) {
  try {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (m && !(m[1] in process.env)) {
        process.env[m[1]] = m[2].trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1');
      }
    }
  } catch {}
}

if (process.env.DATAVERSE_ALLOW_PROD_READS !== 'yes') throw new Error('Requires DATAVERSE_ALLOW_PROD_READS=yes (owner-run production read).');
const CYCLE = process.argv.find(a => a.startsWith('--cycle='))?.slice(8);
if (!/^[JD]\d{2}$/.test(CYCLE || '')) throw new Error('Pass --cycle=D26 (or another J/D cycle code).');

const { readCycle } = await import('../lib/services/board-writeups/store.js');
const { GraphService } = await import('../lib/services/graph-service.js');

const suffix = tag => (typeof tag === 'string' ? (tag.match(/,(\d+)"?$/)?.[1] ?? '?') : null);
const { revision, state } = await readCycle(CYCLE);
const rows = [];
for (const [requestId, item] of Object.entries(state.archives || {})) {
  const frozen = item.source || {};
  let current = null, readError = null;
  try { current = await GraphService.getFileMetadataById(frozen.driveId, frozen.itemId); }
  catch (error) { readError = error.code || error.message; }
  rows.push({
    number: state.releases?.[requestId]?.source?.number || null,
    state: item.state, error: item.error || null, failureAt: item.failureAt || null, archivedAt: item.archivedAt || null,
    frozenKeys: Object.keys(frozen).sort().join(','),
    readError,
    currentFound: Boolean(current),
    eTagEqual: current ? current.eTag === frozen.eTag : null,
    eTagVersion: { frozen: suffix(frozen.eTag), current: suffix(current?.eTag) },
    cTagEqual: current ? current.cTag === frozen.cTag : null,
    versionId: { frozen: frozen.versionId ?? null, current: current?.versionId ?? null },
    size: { frozen: frozen.size ?? null, current: current?.size ?? null },
    lastModified: { frozen: frozen.lastModified ?? null, current: current?.lastModified ?? null },
    driveIdPresent: Boolean(frozen.driveId), itemIdPresent: Boolean(frozen.itemId),
  });
}
rows.sort((a, b) => String(a.number).localeCompare(String(b.number)));
console.log(JSON.stringify({
  mode: 'READ_ONLY_BOARD_ARCHIVE_SOURCE_DRIFT',
  checkedAt: new Date().toISOString(),
  cycle: CYCLE, journalRevision: revision,
  archiveStartedAt: state.archiveStartedAt, archiveCompletedAt: state.archiveCompletedAt,
  entries: rows.length,
  summary: {
    eTagChanged: rows.filter(r => r.eTagEqual === false).length,
    versionIdChanged: rows.filter(r => r.versionId.frozen !== r.versionId.current).length,
    sizeChanged: rows.filter(r => r.size.frozen !== r.size.current).length,
  },
  rows,
}, null, 2));
process.exit(0);
