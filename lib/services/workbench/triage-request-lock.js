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
  return withTriageTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`triage:${host}:${requestId.trim().toLowerCase()}`]);
    return write(client);
  });
}

/**
 * @template T
 * @param {(client: import('@vercel/postgres').VercelPoolClient) => Promise<T>} write
 */
export async function withTriageTransaction(write) {
  const client = await db.connect();
  let discard = false;
  try {
    await client.query('BEGIN');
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
