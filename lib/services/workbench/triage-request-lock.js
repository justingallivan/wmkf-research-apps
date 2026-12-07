// @ts-check
import { db } from '@vercel/postgres';

/**
 * Serialize recommendation saves and close claims even before either row exists.
 * The guarded statement reads a fresh snapshot after obtaining the request lock.
 * @template T
 * @param {string} host @param {string} requestId
 * @param {(client: import('@vercel/postgres').VercelPoolClient) => Promise<T>} write
 */
export async function withTriageRequestLock(host, requestId, write) {
  return withLock(`triage:${host}:${requestId.toLowerCase()}`, 'request', write);
}

/**
 * Dispatch holds a shared cycle lock through the Dataverse response. Take-over
 * requires exclusive access, including when a previous dispatch is still waiting for a token.
 * @template T
 * @param {string} host @param {string} cycle @param {'dispatch'|'take-over'} mode
 * @param {(client: import('@vercel/postgres').VercelPoolClient) => Promise<T>} write
 */
export function withTriageDriverLock(host, cycle, mode, write) {
  return withLock(`triage-driver:${host}:${cycle}`, mode, write);
}

/**
 * @template T
 * @param {string} key @param {'request'|'dispatch'|'take-over'} mode
 * @param {(client: import('@vercel/postgres').VercelPoolClient) => Promise<T>} write
 */
async function withLock(key, mode, write) {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
    if (mode === 'take-over') await client.query("SET LOCAL lock_timeout = '3s'");
    await client.query(mode === 'dispatch'
      ? 'SELECT pg_advisory_xact_lock_shared(hashtextextended($1, 0))'
      : 'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [key]);
    const result = await write(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}
