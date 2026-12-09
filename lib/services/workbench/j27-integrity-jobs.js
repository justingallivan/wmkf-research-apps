/** Target-scoped queue for one automatic screen per request recommended to Chairs. */
import { randomUUID } from 'node:crypto';
import { sql as appSql } from '@vercel/postgres';
import { requireLedgerUrl } from '../../db/ledger-guard';
import { pgLedgerDb } from '../test-requests/run-ledger-db';
import { createRunLedger } from '../test-requests/run-ledger';
import { getJ27IntegritySimulationSql } from './j27-integrity-simulation';
import { getById, findByIds } from '../../dataverse/adapters/grant-request';
import { linkedCycleCode, linkedCycleExpand } from '../../dataverse/adapters/operations-grant-cycle';
import { isJ27ScopeCycle } from './j27-read-model';
import { PRODUCTION_HOSTS } from '../../dataverse/core/target-registry';
import { classifyTestRequestSnapshot } from '../test-requests/isolation';
import { eqGuid } from '../../dataverse/core/odata';
import { isDataverseRecordNotFound } from '../../dataverse/core/errors';
import { isGuid } from '../../utils/guid';
import { j27IntegrityTarget, isJ27IntegritySimulationRequest } from '../../utils/j27-integrity-readiness';
import { CHAIRS_RECOMMENDATION_STATUS } from '../../../shared/config/j27Scoring';

const sql = (strings, ...values) => (getJ27IntegritySimulationSql() || appSql)(strings, ...values);

const candidates = `wmkf_phaseistatus eq ${CHAIRS_RECOMMENDATION_STATUS.yes} or wmkf_phaseistatus eq 100000003`;

export async function isJ27SandboxFactoryRequest({ target, requestId, runId }) {
  const { rows } = await sql`
    SELECT 1 FROM test_request_runs
    WHERE run_id = ${runId} AND destination_request_id = ${requestId}
      AND destination_environment = 'sandbox' AND destination_dataverse_host = ${target}
      AND status = 'ready'
  `;
  return rows.length > 0;
}

export async function isJ27ProductionFactoryRequest({ target, requestId, runId }, { openDb = pgLedgerDb } = {}) {
  try {
    const url = requireLedgerUrl('production', process.env);
    const db = openDb(url, { pool: { max: 2, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 5_000 } });
    try {
      const run = await createRunLedger(db).getRun(runId);
      return run?.status === 'ready' && run.destinationEnvironment === 'production'
        && run.destinationDataverseHost === target && isGuid(requestId)
        && run.destinationRequestId?.toLowerCase() === requestId.toLowerCase();
    } finally {
      await db.end();
    }
  } catch {
    return false;
  }
}

export async function queueJ27IntegrityScreen({ target, requestId, profileId, version }) {
  // Reserve before the Dataverse PATCH. A delayed worker will check the
  // actual status after the save service confirms its own conditional write.
  const simulation = isJ27IntegritySimulationRequest(requestId);
  const { rows } = await sql`
    INSERT INTO j27_integrity_jobs (
      target_host, request_id, actor_profile_id, expected_version, state, available_at
    ) VALUES (
      ${target}, ${requestId}, ${profileId}, ${version}, 'queued', NOW() + INTERVAL '10 seconds'
    )
    ON CONFLICT (target_host, request_id) DO UPDATE
      SET actor_profile_id = EXCLUDED.actor_profile_id, expected_version = EXCLUDED.expected_version,
          state = 'queued', reservation_token = NULL, available_at = EXCLUDED.available_at, confirmed_at = NULL, failure_code = NULL, updated_at = NOW()
      WHERE NOT ${simulation}::boolean AND (j27_integrity_jobs.state = 'skipped'
        OR (j27_integrity_jobs.state = 'queued'
          AND j27_integrity_jobs.expected_version <> EXCLUDED.expected_version))
    RETURNING request_id
  `;
  if (rows.length) return true;
  if (simulation) return false;
  // A start that failed after the row was reserved can be retried with the
  // same ETag. In-flight and completed screens never need another dispatch.
  const existing = await sql`
    SELECT state FROM j27_integrity_jobs WHERE target_host = ${target} AND request_id = ${requestId}
  `;
  return existing.rows[0]?.state === 'queued';
}

/**
 * Final-close reservation. Only reserved/recovered authorize starting the returned
 * version. Recovers the states in which no provider was called: an unconfirmed
 * queued attempt, a job the worker skipped as ineligible before any search, and
 * a failed job that was never claimed (`J27_SCREEN_NEVER_CLAIMED`). Running,
 * completed, confirmed-queued and other failures are returned and left alone.
 */
export async function reserveJ27IntegrityScreen({ target, requestId, profileId, version }) {
  const reservationToken = randomUUID();
  const { rows } = await sql`
    WITH existing AS (
      SELECT target_host, request_id, expected_version, state, confirmed_at
      FROM j27_integrity_jobs WHERE target_host = ${target} AND request_id = ${requestId}
      FOR UPDATE
    ), inserted AS (
      INSERT INTO j27_integrity_jobs (target_host, request_id, actor_profile_id, expected_version, reservation_token, state, available_at)
      SELECT ${target}, ${requestId}::uuid, ${profileId}::integer, ${version}, ${reservationToken}::uuid, 'queued', NOW() + INTERVAL '10 seconds'
      WHERE NOT EXISTS (SELECT 1 FROM existing)
      ON CONFLICT (target_host, request_id) DO NOTHING
      RETURNING 'reserved' AS outcome, expected_version AS version, reservation_token AS "reservationToken"
    ), recovered AS (
      UPDATE j27_integrity_jobs AS job
      SET expected_version = ${version}, reservation_token = ${reservationToken}, actor_profile_id = ${profileId}, state = 'queued',
          confirmed_at = NULL, failure_code = NULL,
          available_at = NOW() + INTERVAL '10 seconds', updated_at = NOW()
      FROM existing
      WHERE job.target_host = existing.target_host AND job.request_id = existing.request_id
        AND job.expected_version = existing.expected_version
        AND ((job.state = 'queued' AND job.confirmed_at IS NULL)
          OR job.state = 'skipped'
          OR (job.state = 'failed' AND job.failure_code = ${J27_SCREEN_NEVER_CLAIMED}))
      RETURNING 'recovered' AS outcome, job.expected_version AS version, job.reservation_token AS "reservationToken"
    )
    SELECT * FROM inserted UNION ALL SELECT * FROM recovered
    UNION ALL
    SELECT CASE WHEN state = 'queued' AND confirmed_at IS NOT NULL THEN 'confirmed_queued'
                WHEN state IN ('running', 'completed', 'skipped', 'failed') THEN state
                ELSE 'unknown' END, NULL, NULL
    FROM existing WHERE NOT EXISTS (SELECT 1 FROM recovered)
  `;
  // A concurrent insert can win the unique key outside this statement's snapshot.
  return rows[0] || { outcome: 'unknown', version: null };
}

export async function confirmJ27IntegritySchedule({ target, requestId, version }) {
  const { rows } = await sql`
    UPDATE j27_integrity_jobs SET confirmed_at = NOW(), updated_at = NOW()
    WHERE target_host = ${target} AND request_id = ${requestId}
      AND expected_version = ${version} AND state = 'queued'
    RETURNING request_id
  `;
  return rows.length > 0;
}

/**
 * Undo this close's own reservation after a clean abort (no Dataverse write):
 * only the exact unconfirmed queued attempt. A workflow already started for it
 * finds no row and ends without a claim.
 */
export async function releaseJ27IntegrityReservation({ target, requestId, version, reservationToken }) {
  const { rows } = await sql`
    DELETE FROM j27_integrity_jobs
    WHERE target_host = ${target} AND request_id = ${requestId}
      AND expected_version = ${version} AND reservation_token = ${reservationToken}
      AND state = 'queued' AND confirmed_at IS NULL
    RETURNING request_id
  `;
  return rows.length > 0;
}

export async function readJ27IntegrityAttempt(target, requestId, version) {
  const { rows } = await sql`
    SELECT state FROM j27_integrity_jobs
    WHERE target_host = ${target} AND request_id = ${requestId} AND expected_version = ${version}
  `;
  return rows[0]?.state || null;
}

export async function claimJ27IntegrityScreen(target, requestId, version) {
  const token = randomUUID();
  const { rows } = await sql`
    UPDATE j27_integrity_jobs
    SET state = 'running', lease_token = ${token}, lease_until = NOW() + INTERVAL '6 minutes', updated_at = NOW()
    WHERE target_host = ${target} AND request_id = ${requestId}
      AND expected_version = ${version} AND state = 'queued' AND confirmed_at IS NOT NULL
      AND available_at <= NOW() AND available_at > NOW() - INTERVAL '15 minutes'
    RETURNING *
  `;
  return rows[0] || null;
}

/** A queued job that timed out before any worker claimed it: nothing was paid for. */
export const J27_SCREEN_NEVER_CLAIMED = 'screen_never_claimed';

export async function expireJ27IntegrityClaim(target, requestId, version) {
  // A worker can die after invoking a paid provider. Preserve the uncertain
  // outcome for staff to inspect rather than automatically repeating spend.
  // A queued job was never claimed, so no provider was called: it gets its own
  // code, and reserveJ27IntegrityScreen may retry it (owner, 2026-12-07).
  await sql`
    UPDATE j27_integrity_jobs
    SET state = 'failed',
        failure_code = CASE WHEN state = 'queued' THEN ${J27_SCREEN_NEVER_CLAIMED} ELSE 'screen_completion_unconfirmed' END,
        lease_token = NULL, lease_until = NULL, updated_at = NOW()
    WHERE target_host = ${target} AND request_id = ${requestId} AND expected_version = ${version}
      AND ((state = 'running' AND lease_until <= NOW()) OR (state = 'queued' AND available_at <= NOW() - INTERVAL '1 minute'))
  `;
}

export async function finishJ27IntegrityClaim(job, state, failureCode = null) {
  await sql`
    UPDATE j27_integrity_jobs
    SET state = ${state}, failure_code = ${failureCode},
        lease_token = NULL, lease_until = NULL, updated_at = NOW()
    WHERE target_host = ${job.target_host} AND request_id = ${job.request_id}
      AND lease_token = ${job.lease_token} AND lease_until > NOW()
  `;
}

export async function confirmJ27IntegrityEligibility(job) {
  const request = await getById(job.request_id, {
    select: 'akoya_requestid,wmkf_phaseistatus,wmkf_istestrequest,wmkf_testcreationrunid',
    expand: linkedCycleExpand(),
  }).catch(error => {
    if (isDataverseRecordNotFound(error)) return null;
    throw error;
  });
  if (!request || !isJ27ScopeCycle(linkedCycleCode(request))
    || ![CHAIRS_RECOMMENDATION_STATUS.yes, 100000003].includes(request.wmkf_phaseistatus)) return false;
  return isJ27IntegrityScreenable({ target: job.target_host, requestId: job.request_id, request });
}

/**
 * May this request be screened on this host? The worker's rule, shared with the
 * final close's preflight (which checks it before writing Recommended Invite):
 * a designated Preview simulation request; an ordinary request on a Production
 * host; or a Factory test request with a ready ledger run for this exact host and
 * request (the Production ledger on Production, the sandbox ledger elsewhere).
 * Anomalous or unclassifiable requests never.
 * @param {{ target: string, requestId: string, request: Record<string, any> }} args
 */
export async function isJ27IntegrityScreenable({ target, requestId, request }) {
  if (isJ27IntegritySimulationRequest(requestId)) return true;
  const classification = classifyTestRequestSnapshot(request);
  const production = PRODUCTION_HOSTS.includes(target);
  if (classification.kind === 'ordinary') return production;
  if (classification.kind !== 'synthetic') return false;
  const verifyRun = production ? isJ27ProductionFactoryRequest : isJ27SandboxFactoryRequest;
  return verifyRun({ target, requestId, runId: classification.runId });
}

/** The writer's own flag predicate, over results rather than match_count alone. */
export function isFlaggedIntegrityResults(results) {
  return Array.isArray(results) && results.some(result => result?.hasConcerns === true || Number(result?.matchCount) > 0);
}

export async function saveJ27IntegrityRun(job, { screenedPeople, results, matchCount }) {
  const flagged = isFlaggedIntegrityResults(results);
  // Fence the paid result to the worker lease and save both records atomically.
  // A failure before this transaction commits cannot create a partial history row.
  const { rows } = await sql`
    WITH claim AS (
      SELECT target_host, request_id, actor_profile_id FROM j27_integrity_jobs
      WHERE target_host = ${job.target_host} AND request_id = ${job.request_id}
        AND lease_token = ${job.lease_token} AND lease_until > NOW()
      FOR UPDATE
    ), saved AS (
      INSERT INTO integrity_screenings (
        user_profile_id, screening_type, screened_names, results, match_count, status, request_id
      )
      SELECT actor_profile_id, 'workbench', ${JSON.stringify(screenedPeople)}::jsonb,
        ${JSON.stringify(results)}::jsonb, ${matchCount}, 'pending', request_id FROM claim
      RETURNING id, created_at, screened_names, results, match_count, status
    ), completed AS (
      UPDATE j27_integrity_jobs AS job
      SET state = 'completed', screening_id = saved.id, flagged = ${flagged},
          lease_token = NULL, lease_until = NULL, updated_at = NOW()
      FROM claim, saved
      WHERE job.target_host = claim.target_host AND job.request_id = claim.request_id
      RETURNING job.screening_id
    )
    SELECT saved.* FROM saved JOIN completed ON completed.screening_id = saved.id
  `;
  return rows[0] || null;
}

/**
 * Latest integrity screening state per request for the J27 read model (plan
 * C1 `integrity`). Winner per request is the latest screening that belongs to
 * this deployment, `ORDER BY created_at DESC, id DESC`, with the same host
 * predicate the Integrity panel and disposition endpoint use
 * (`integrity-service.js`): an automated screening whose job ran against
 * another Dataverse host is excluded BEFORE selection, so the list, the panel
 * and the review guard agree on one latest run. Provenance comes from the job
 * association, never `screening_type` (both writers store 'workbench').
 * `integrity_screenings` has no target column, so manual evidence is accepted
 * for the GUID and labeled `manual-unverified-target`. A null host filters
 * nothing.
 * @param {string|null} targetHost
 * @param {string[]} requestIds
 * @returns {Promise<Map<string, object>>} lower-cased GUID → key `{ status, latest | detail }`;
 *   requests with no screening are absent from the map
 */
export async function readLatestIntegrityStates(targetHost, requestIds) {
  const out = new Map();
  const ids = (requestIds || []).filter(isGuid);
  if (!ids.length) return out;
  // Database per request, as the Integrity endpoint selects it: designated
  // simulation requests read the isolated Preview store, every other request
  // the application database (Codex build review, finding 1). A failed
  // partition marks only its own requests unavailable.
  const simulated = ids.filter(id => isJ27IntegritySimulationRequest(id));
  const ordinary = ids.filter(id => !isJ27IntegritySimulationRequest(id));
  const partitions = [
    ordinary.length ? { ids: ordinary, db: appSql } : null,
    simulated.length ? { ids: simulated, db: getJ27IntegritySimulationSql() } : null,
  ].filter(Boolean);
  await Promise.all(partitions.map(async ({ ids: partitionIds, db }) => {
    try {
      const rows = await queryLatestIntegrityRows(db, partitionIds, targetHost);
      for (const row of rows) out.set(String(row.request_id).toLowerCase(), latestIntegrityState(row));
    } catch {
      for (const id of partitionIds) out.set(id.toLowerCase(), { status: 'unavailable', detail: 'read-failed' });
    }
  }));
  return out;
}

async function queryLatestIntegrityRows(db, ids, host) {
  const { rows } = await db`
    SELECT DISTINCT ON (screening.request_id)
      screening.request_id, screening.results,
      (job.screening_id IS NOT NULL) AS automated,
      EXISTS (
        SELECT 1 FROM integrity_screening_reviews AS review WHERE review.screening_id = screening.id
      ) AS reviewed
    FROM integrity_screenings AS screening
    LEFT JOIN j27_integrity_jobs AS job ON job.screening_id = screening.id
    WHERE screening.request_id = ANY(${ids}::uuid[])
      AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = screening.id AND other_job.target_host <> ${host})
    ORDER BY screening.request_id, screening.created_at DESC, screening.id DESC
  `;
  return rows;
}

function latestIntegrityState(row) {
  return {
    status: 'present',
    latest: {
      flagged: isFlaggedIntegrityResults(row.results),
      reviewed: row.reviewed === true,
      provenance: row.automated ? 'automated' : 'manual-unverified-target',
    },
  };
}

/**
 * Ask model PR 1: per request, the integrity job's effective state and the
 * latest disposition on the latest screening, driven by request ids (a queued
 * job with no screening yet is found). The latest screening is chosen exactly
 * as `readLatestIntegrityStates` chooses it (same host exclusion, same order),
 * so `latestDecision` describes the screening whose `reviewed` bit the list
 * already reads; that bit is not changed here. The job state follows the run
 * route's rule (`readJ27IntegrityJob`): an expired lease or a queue more than
 * 15 minutes overdue counts as failed. With no integrity target on this
 * deployment the job state is `not-provisioned`. Same database partitioning as
 * `readLatestIntegrityStates`; a failed partition marks only its own requests
 * unavailable. Every valid id gets an entry.
 * @param {string|null} screeningHost the host passed to readLatestIntegrityStates
 * @param {string[]} requestIds
 * @returns {Promise<Map<string, { status: 'present', jobState: string|null, latestDecision: 'approved'|'hold'|null } | { status: 'unavailable' }>>}
 */
export async function readJ27IntegrityDetails(screeningHost, requestIds) {
  const out = new Map();
  const ids = [...new Set((requestIds || []).filter(isGuid).map(id => id.toLowerCase()))];
  if (!ids.length) return out;
  const jobTarget = j27IntegrityTarget();
  const simulated = ids.filter(id => isJ27IntegritySimulationRequest(id));
  const ordinary = ids.filter(id => !isJ27IntegritySimulationRequest(id));
  // The simulation connection is opened inside its partition's try: a broken
  // simulation store marks only the simulated requests unavailable.
  const partitions = [
    ordinary.length ? { ids: ordinary, connect: () => appSql } : null,
    simulated.length ? { ids: simulated, connect: getJ27IntegritySimulationSql } : null,
  ].filter(Boolean);
  await Promise.all(partitions.map(async ({ ids: partitionIds, connect }) => {
    try {
      const db = connect();
      const { rows } = await db`
        SELECT requested.request_id,
          (SELECT CASE
              WHEN job.state = 'running' AND job.lease_until <= NOW() THEN 'failed'
              WHEN job.state = 'queued' AND job.available_at <= NOW() - INTERVAL '15 minutes' THEN 'failed'
              ELSE job.state END
             FROM j27_integrity_jobs AS job
            WHERE job.target_host = ${jobTarget} AND job.request_id = requested.request_id) AS job_state,
          (SELECT review.decision FROM integrity_screening_reviews AS review
            WHERE review.screening_id = latest.id
            ORDER BY review.created_at DESC, review.id DESC LIMIT 1) AS latest_decision
        FROM unnest(${partitionIds}::uuid[]) AS requested(request_id)
        LEFT JOIN LATERAL (
          SELECT screening.id FROM integrity_screenings AS screening
          WHERE screening.request_id = requested.request_id
            AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = screening.id AND other_job.target_host <> ${screeningHost})
          ORDER BY screening.created_at DESC, screening.id DESC
          LIMIT 1
        ) AS latest ON TRUE
      `;
      const byId = new Map(rows.map(row => [String(row.request_id).toLowerCase(), row]));
      for (const id of partitionIds) {
        const row = byId.get(id);
        const decision = row?.latest_decision;
        out.set(id, {
          status: 'present',
          jobState: jobTarget ? (row?.job_state || null) : 'not-provisioned',
          latestDecision: decision === 'approved' || decision === 'hold' ? decision : null,
        });
      }
    } catch {
      for (const id of partitionIds) out.set(id, { status: 'unavailable' });
    }
  }));
  return out;
}

export async function readJ27IntegrityJob(requestId) {
  const target = j27IntegrityTarget();
  if (!target) return null;
  const { rows } = await sql`
    SELECT CASE
      WHEN state = 'running' AND lease_until <= NOW() THEN 'failed'
      WHEN state = 'queued' AND available_at <= NOW() - INTERVAL '15 minutes' THEN 'failed'
      ELSE state END AS state
    FROM j27_integrity_jobs WHERE target_host = ${target} AND request_id = ${requestId}
  `;
  return rows[0]?.state || null;
}

export async function listJ27IntegrityAlerts(leadPdId) {
  const target = j27IntegrityTarget();
  if (!target || !isGuid(leadPdId)) return [];
  // Recheck ownership in Dataverse so a reassignment follows the current lead
  // PD. Acknowledged or superseded screens don't remain as inbox alerts; only
  // a newer screen for this host (or a manual one) supersedes, as in the panel.
  const { rows } = await sql`
    SELECT job.request_id FROM j27_integrity_jobs AS job
    JOIN integrity_screenings AS screened ON screened.id = job.screening_id
    WHERE job.target_host = ${target} AND job.state = 'completed' AND job.flagged
      AND NOT EXISTS (
        SELECT 1 FROM integrity_screening_reviews AS review WHERE review.screening_id = job.screening_id
      )
      AND NOT EXISTS (
        SELECT 1 FROM integrity_screenings AS newer
        WHERE newer.request_id = job.request_id
          AND (newer.created_at, newer.id) > (screened.created_at, screened.id)
          AND NOT EXISTS (SELECT 1 FROM j27_integrity_jobs AS other_job WHERE other_job.screening_id = newer.id AND other_job.target_host <> ${target})
      )
    ORDER BY job.updated_at DESC
  `;
  const alerts = [];
  for (let offset = 0; offset < rows.length; offset += 25) {
    const ids = rows.slice(offset, offset + 25).map(row => row.request_id);
    const { records } = await findByIds(ids, {
      select: 'akoya_requestid,akoya_requestnum,akoya_title,wmkf_istestrequest,wmkf_testcreationrunid',
      expand: linkedCycleExpand(),
      filter: `${eqGuid('_wmkf_programdirector_value', leadPdId)} and (${candidates})`,
    });
    for (const request of records) {
      if (!isJ27ScopeCycle(linkedCycleCode(request))) continue;
      if (!isJ27IntegritySimulationRequest(request.akoya_requestid)) {
        const { kind } = classifyTestRequestSnapshot(request);
        if (!['ordinary', 'synthetic'].includes(kind)) continue;
        if (kind === 'ordinary' && !PRODUCTION_HOSTS.includes(target)) continue;
      }
      alerts.push({ requestId: request.akoya_requestid, number: request.akoya_requestnum, title: request.akoya_title });
    }
  }
  return alerts;
}
