import { sql } from '@vercel/postgres';

export async function withEvidenceDatabase(run) {
  // PGlite dynamically imports WASM support outside Jest's VM.
  const { Worker, MessageChannel } = require('node:worker_threads');
  const db = new Worker(`
    const { parentPort } = require('node:worker_threads');
    const { PGlite } = require('@electric-sql/pglite');
    const db = new PGlite();
    parentPort.on('message', async ({ query, args, port }) => {
      try {
        const { rows } = args === null ? (await db.exec(query)).at(-1) : await db.query(query, args);
        port.postMessage({ rows });
      } catch (e) {
        port.postMessage({ error: e.message });
      }
    });
  `, { eval: true });
  const query = (text, args = []) => new Promise((resolve, reject) => {
    const { port1, port2 } = new MessageChannel();
    port1.once('message', result => {
      port1.close();
      if (result.error) reject(new Error(result.error));
      else resolve(result);
    });
    db.postMessage({ query: text, args, port: port2 }, [port2]);
  });
  try {
    await query(require('fs').readFileSync('lib/db/migrations/134_reviewer_scientific_evidence.sql', 'utf8'));
    await query(require('fs').readFileSync('lib/db/migrations/138_reviewer_find_science.sql', 'utf8'), null);
    sql.mockImplementation((parts, ...args) => query(parts.reduce((q, part, i) => q + '$' + i + part), args));
    await run(query);
  } finally {
    await db.terminate();
  }
}
