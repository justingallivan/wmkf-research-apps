#!/usr/bin/env node
/**
 * Read-only: who/what last modified each file in a Research Board Materials
 * cycle folder, with recent SharePoint versions. Diagnoses board_source_changed
 * archive holds (eTag moved after "Confirm and start archival").
 * No writes: boardFolder is called without create; only Graph GETs.
 * Usage: DATAVERSE_ALLOW_PROD_READS=yes node scripts/probe-board-folder-modifications.mjs --cycle=D26 [--since=2026-12-14T18:15:00Z]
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
const arg = name => process.argv.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const CYCLE = arg('cycle');
const SINCE = arg('since') || '2026-12-14T18:15:00Z'; // archive confirmed 10:15 a.m. Pacific
if (!/^[JD]\d{2}$/.test(CYCLE || '')) throw new Error('Pass --cycle=D26 (or another J/D cycle code).');
if (Number.isNaN(Date.parse(SINCE))) throw new Error('--since must be an ISO timestamp.');

const { GraphService } = await import('../lib/services/graph-service.js');
const who = by => by?.user?.displayName || (by?.application ? `app:${by.application.displayName || 'unnamed'}` : null);

const { folder, items } = await GraphService.boardChildren(CYCLE);
if (!folder) throw new Error(`Board folder for ${CYCLE} not found.`);
const files = items.filter(item => item.file);
const rows = [];
for (const item of files) {
  const versions = await GraphService.listFileVersions(folder.driveId, item.id, { limit: 5 });
  const list = Array.isArray(versions) ? versions : versions?.versions || [];
  rows.push({
    name: item.name,
    lastModified: item.lastModifiedDateTime,
    lastModifiedBy: who(item.lastModifiedBy),
    changedSinceConfirm: Date.parse(item.lastModifiedDateTime) > Date.parse(SINCE),
    recentVersions: list.slice(0, 5).map(v => `${v.versionId} ${v.lastModified} ${v.lastModifiedBy || '?'}${v.size != null ? ` ${v.size}B` : ''}`),
  });
}
rows.sort((a, b) => String(b.lastModified).localeCompare(String(a.lastModified)));
console.log(JSON.stringify({
  mode: 'READ_ONLY_BOARD_FOLDER_MODIFICATIONS',
  checkedAt: new Date().toISOString(),
  cycle: CYCLE,
  since: SINCE,
  files: rows.length,
  changedSinceConfirm: rows.filter(r => r.changedSinceConfirm).length,
  modifiersSinceConfirm: [...new Set(rows.filter(r => r.changedSinceConfirm).map(r => r.lastModifiedBy))],
  rows,
}, null, 2));
