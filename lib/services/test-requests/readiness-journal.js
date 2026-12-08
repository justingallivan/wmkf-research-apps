/** Typed readiness attempts for completed prepared Factory runs. Operational ledger
 * only. One open attempt per run; attempt-bound CAS selects one sender. Owner
 * recovery abandons (never erases) an attempt; a later finalization plans afresh
 * after verifying the copied package and reading the current ETag.
 */
import { assertLedgerReceipt, sanitizeErrorMessage } from './run-ledger.js';
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NO_WRITE_412 = 'The Request changed since it was read (412); nothing was written.';

export function completedHistoryVersion(changes) {
  const done = changes.filter(change => change.status === 'complete');
  return { count: done.length, sequence: done.reduce((max, change) => Math.max(max, change.sequence), 0) };
}

export function sameHistoryVersion(left, right) {
  return left?.sequence === right.sequence && left?.count === right.count;
}

// Open attempts keep the status journal watermark in their existing numeric receipt fields.
// For attempts predating that receipt, use the original cutoff at PostgreSQL precision.
async function latestAttempt(tx, runId) {
  return (await tx.query(`SELECT r.*, COALESCE(r.effects, (
      SELECT jsonb_build_object('sequence', COALESCE(MAX(sequence), 0), 'count', COUNT(*))
      FROM test_request_status_changes WHERE run_id=r.run_id AND status='complete' AND completed_at < r.created_at
    )) AS history_version FROM test_request_readiness_finalizations r
    WHERE r.run_id=$1::uuid ORDER BY attempt DESC LIMIT 1`, [runId])).rows[0] || null;
}
async function lockReadyRun(tx, runId) {
  return (await tx.query("SELECT run_id FROM test_request_runs WHERE run_id=$1::uuid AND status='ready' AND destination_environment='production' FOR UPDATE", [runId])).rows[0];
}
async function historyMatches(tx, runId, version) {
  const { rows } = await tx.query(`SELECT COUNT(*) FILTER (WHERE status='complete')::int AS count,
      COALESCE(MAX(sequence) FILTER (WHERE status='complete'), 0) AS sequence,
      COUNT(*) FILTER (WHERE NOT (status='complete' OR (status='needs_attention' AND error IS NOT DISTINCT FROM $2)))::int AS unresolved
    FROM test_request_status_changes WHERE run_id=$1::uuid`, [runId, NO_WRITE_412]);
  return rows[0].unresolved === 0 && rows[0].count === version.count && rows[0].sequence === version.sequence;
}
export function createReadinessJournal(db) {
  const one = async (sql, args) => (await db.query(sql, args)).rows[0] || null;
  const check = (runId, attempt = 1) => { if (!GUID.test(runId || '') || !Number.isInteger(attempt) || attempt < 1) throw new Error('Invalid readiness attempt identity.'); };
  const precondition = (etag, before) => { if (!/^W\/"\d{1,20}"$/.test(etag || '') || ![false, null].includes(before)) throw new Error('Invalid readiness precondition.'); };
  return {
    async get(runId) { check(runId); return latestAttempt(db, runId); },
    async plan(runId, etag, before, version) {
      check(runId); precondition(etag, before);
      return db.transaction(async tx => {
        if (!await lockReadyRun(tx, runId) || !await historyMatches(tx, runId, version)) return null;
        const latest = await latestAttempt(tx, runId);
        if (latest && latest.status !== 'abandoned') {
          return latest.status === 'planned' && latest.history_version.sequence === version.sequence
            && latest.history_version.count === version.count ? latest : null;
        }
        return (await tx.query(`INSERT INTO test_request_readiness_finalizations (run_id,attempt,etag_before,ready_before,effects)
          VALUES ($1::uuid,$2,$3,$4,$5::jsonb) RETURNING *, effects AS history_version`, [runId, (latest?.attempt ?? 0) + 1, etag, before,
          JSON.stringify({ sequence: version.sequence, count: version.count })])).rows[0];
      });
    },
    async dispatch(runId, attempt = 1) {
      check(runId, attempt);
      return db.transaction(async tx => {
        if (!await lockReadyRun(tx, runId)) return null;
        const entry = await latestAttempt(tx, runId);
        if (entry?.attempt !== attempt || entry.status !== 'planned' || !await historyMatches(tx, runId, entry.history_version)) return null;
        return (await tx.query(`UPDATE test_request_readiness_finalizations SET status='dispatched', dispatched_at=NOW(), updated_at=NOW()
          WHERE run_id=$1::uuid AND attempt=$2 AND status='planned' RETURNING *`, [runId, attempt])).rows[0] || null;
      });
    },
    async applied(runId, attempt = 1) { check(runId, attempt); return one(`UPDATE test_request_readiness_finalizations SET status='applied', ready_after=TRUE, updated_at=NOW() WHERE run_id=$1::uuid AND attempt=$2 AND status='dispatched' RETURNING *`, [runId, attempt]); },
    async complete(runId, effects, attempt = 1) {
      check(runId, attempt); assertLedgerReceipt(effects, 'readiness effects');
      return one(`UPDATE test_request_readiness_finalizations SET status='complete', completed_at=NOW(), effects=$2::jsonb, updated_at=NOW() WHERE run_id=$1::uuid AND attempt=$3 AND status='applied' AND ready_after IS TRUE RETURNING *`, [runId, JSON.stringify(effects), attempt]);
    },
    async attention(runId, error, attempt = 1, effects = null) {
      check(runId, attempt); if (effects) assertLedgerReceipt(effects, 'readiness effects');
      return one(`UPDATE test_request_readiness_finalizations SET status='needs_attention', error=$2, effects=$4::jsonb, updated_at=NOW() WHERE run_id=$1::uuid AND attempt=$3 AND status IN ('dispatched','applied') RETURNING *`, [runId, sanitizeErrorMessage(error), attempt, effects ? JSON.stringify(effects) : null]);
    },
    async recover(runId, previous) {
      check(runId, previous.attempt);
      if (!['planned','dispatched','needs_attention'].includes(previous.status)) throw new Error('Attempt cannot recover.');
      return db.transaction(async tx => {
        if (!await lockReadyRun(tx, runId)) return null;
        const abandoned = (await tx.query(`UPDATE test_request_readiness_finalizations SET status='abandoned', updated_at=NOW()
          WHERE run_id=$1::uuid AND attempt=$2 AND status=$3 AND etag_before=$4
          AND NOT EXISTS (SELECT 1 FROM test_request_readiness_finalizations WHERE run_id=$1::uuid AND attempt>$2) RETURNING *`, [runId, previous.attempt, previous.status, previous.etag_before])).rows[0];
        if (!abandoned) return null;
        return abandoned;
      });
    },
  };
}
