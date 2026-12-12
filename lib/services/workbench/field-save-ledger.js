/** Optional Workbench save dates. Dataverse owns the content and concurrency.
 * Never log the row, SQL parameters or error message (may include staff text).
 */
import { createHash } from 'crypto';
import { sql } from '@vercel/postgres';

function targetHost() {
  const host = new URL(process.env.DYNAMICS_URL).hostname.toLowerCase();
  if (!host) throw new Error('Missing Dataverse host');
  return host;
}

function valueHash(part, row) {
  if (part === 'pd-notes') return row.notesHash;
  if (part !== 'assessment') throw new Error('Unknown Workbench part');
  return createHash('sha256').update(JSON.stringify([
    row.wmkf_initialassessmentrationale?.trim() || null,
    row.wmkf_declinereason == null ? null : Number(row.wmkf_declinereason),
    row.wmkf_denialnotes ?? null,
  ])).digest('hex');
}

export async function readSavedAt(requestId, part, row) {
  try {
    const { rows } = await sql`
      SELECT saved_at, value_hash FROM workbench_field_saves
       WHERE target_host = ${targetHost()} AND request_id = ${requestId} AND part = ${part}`;
    return rows[0]?.value_hash === valueHash(part, row) ? new Date(rows[0].saved_at).toISOString() : null;
  } catch {
    console.error('Workbench field save date read failed');
    return null;
  }
}

export async function recordFieldSave(requestId, part, row, actor) {
  try {
    const { rows } = await sql`
      INSERT INTO workbench_field_saves (target_host, request_id, part, saved_at, saved_by, value_hash)
      VALUES (${targetHost()}, ${requestId}, ${part}, NOW(), ${actor}, ${valueHash(part, row)})
      ON CONFLICT (target_host, request_id, part) DO UPDATE
         SET saved_at = EXCLUDED.saved_at, saved_by = EXCLUDED.saved_by, value_hash = EXCLUDED.value_hash
       WHERE workbench_field_saves.saved_at <= EXCLUDED.saved_at
      RETURNING saved_at`;
    return rows.length ? new Date(rows[0].saved_at).toISOString() : null;
  } catch {
    console.error('Workbench field save date write failed');
    return null;
  }
}
