/** @jest-environment node */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { start } from 'workflow/api';
import { scheduleJ27IntegrityScreen } from '../../lib/services/workbench/j27-integrity-dispatch';

jest.mock('workflow/api', () => ({ start: jest.fn() }));
jest.mock('../../lib/services/workbench/j27-integrity-workflow', () => ({ j27IntegrityWorkflow: jest.fn() }));
import {
  claimJ27IntegrityScreen, confirmJ27IntegritySchedule, expireJ27IntegrityClaim, releaseJ27IntegrityReservation,
  reserveJ27IntegrityScreen,
} from '../../lib/services/workbench/j27-integrity-jobs';

let mockClient;
jest.mock('@vercel/postgres', () => ({
  sql: (strings, ...values) => mockClient.query(
    strings.reduce((text, part, i) => text + (i ? '$' + i : '') + part, ''), values),
}));
jest.mock('../../lib/services/workbench/j27-integrity-simulation', () => ({ getJ27IntegritySimulationSql: () => null }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({}));

const url = process.env.TEST_REQUEST_LEDGER_TEST_URL;
if (url) {
  const parsed = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.search ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) || url === process.env.POSTGRES_URL) {
    throw new Error('Isolated loopback database required');
  }
}
if (!url && process.env.TEST_REQUEST_LEDGER_REQUIRE === '1') throw new Error('Missing loopback ledger URL');

(url ? describe : describe.skip)('final-close reservation on migration 096', () => {
  const schema = 'integrity_' + randomUUID().replaceAll('-', '');
  const target = 'test.invalid', requestId = randomUUID();
  const old = { target, requestId, profileId: 1, version: 'old' };
  const next = { ...old, profileId: 2, version: 'new' };
  let first, second;
  beforeAll(async () => {
    first = new pg.Client({ connectionString: url });
    second = new pg.Client({ connectionString: url });
    await first.connect();
    await second.connect();
    await first.query('CREATE SCHEMA ' + schema);
    for (const client of [first, second]) await client.query('SET search_path TO ' + schema);
    await first.query('CREATE TABLE user_profiles(id integer PRIMARY KEY); INSERT INTO user_profiles VALUES (1),(2)');
    await first.query('CREATE TABLE integrity_screenings(id integer PRIMARY KEY); INSERT INTO integrity_screenings VALUES (1)');
    await first.query(fs.readFileSync('lib/db/migrations/096_j27_integrity_jobs.sql', 'utf8'));
  });
  afterAll(async () => {
    try { await first?.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); }
    finally { await first?.end(); await second?.end(); }
  });
  beforeEach(async () => {
    mockClient = first;
    await first.query('TRUNCATE j27_integrity_jobs');
    expect(await reserveJ27IntegrityScreen(old)).toEqual({ outcome: 'reserved', version: 'old' });
  });

  // Run the losing statement while the winning transaction holds the row lock.
  // Observe the actual wait before committing so scheduler timing cannot fake a race.
  async function race(winner, loser) {
    await first.query('BEGIN');
    let pending;
    try {
      await winner();
      mockClient = second;
      pending = loser();
      const deadline = Date.now() + 2000;
      while (true) {
        const { rows } = await first.query('SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS waiting', [second.processID]);
        if (rows[0].waiting) break;
        if (Date.now() >= deadline) throw new Error('Second connection did not block on first');
      }
      await first.query('COMMIT');
      return await pending;
    } finally {
      await first.query('ROLLBACK');
      await pending;
    }
  }

  test('recovery adopts the actor and ETag, fencing a waiting stale confirmation', async () => {
    const confirmed = await race(async () => {
      expect(await reserveJ27IntegrityScreen(next)).toEqual({ outcome: 'recovered', version: 'new' });
    }, () => confirmJ27IntegritySchedule(old));
    expect(confirmed).toBe(false);
    const { rows } = await first.query('SELECT expected_version, actor_profile_id, confirmed_at FROM j27_integrity_jobs');
    expect(rows).toEqual([{ expected_version: 'new', actor_profile_id: 2, confirmed_at: null }]);
    expect(await confirmJ27IntegritySchedule(next)).toBe(true);
  });

  test.each(['confirmed_queued', 'running', 'failed'])('reservation respects concurrent transition to %s', async outcome => {
    if (outcome === 'running' || outcome === 'failed') {
      expect(await confirmJ27IntegritySchedule(old)).toBe(true);
      await first.query('UPDATE j27_integrity_jobs SET available_at = NOW()');
    }
    if (outcome === 'failed') expect(await claimJ27IntegrityScreen(target, requestId, old.version)).toBeTruthy();
    const observed = await race(async () => {
      if (outcome === 'failed') {
        // A claimed job whose lease lapsed may have paid a provider: it stays for staff.
        await first.query("UPDATE j27_integrity_jobs SET lease_until = NOW() - INTERVAL '1 second'");
        await expireJ27IntegrityClaim(target, requestId, old.version);
      } else if (outcome === 'running') {
        expect(await claimJ27IntegrityScreen(target, requestId, old.version)).toBeTruthy();
      } else {
        expect(await confirmJ27IntegritySchedule(old)).toBe(true);
      }
    }, () => reserveJ27IntegrityScreen(next));
    expect(observed).toEqual({ outcome, version: null });
    const { rows } = await first.query('SELECT expected_version, actor_profile_id, failure_code FROM j27_integrity_jobs');
    expect(rows[0]).toEqual({ expected_version: 'old', actor_profile_id: 1,
      failure_code: outcome === 'failed' ? 'screen_completion_unconfirmed' : null });
  });

  test('the per-request editor leaves a timed-out job failed and starts no workflow', async () => {
    await first.query("UPDATE j27_integrity_jobs SET available_at = NOW() - INTERVAL '2 minutes'");
    await expireJ27IntegrityClaim(target, requestId, old.version);
    expect(await scheduleJ27IntegrityScreen(next)).toBe('existing');
    expect(start).not.toHaveBeenCalled();
    const { rows } = await first.query('SELECT state, expected_version, failure_code FROM j27_integrity_jobs');
    expect(rows).toEqual([{ state: 'failed', expected_version: 'old', failure_code: 'screen_never_claimed' }]);
  });

  test('a job that timed out before any claim is retried by the final close; a claimed one is not', async () => {
    expect(await confirmJ27IntegritySchedule(old)).toBe(true);
    await first.query("UPDATE j27_integrity_jobs SET available_at = NOW() - INTERVAL '2 minutes'");
    await expireJ27IntegrityClaim(target, requestId, old.version);
    expect(await reserveJ27IntegrityScreen(next)).toEqual({ outcome: 'recovered', version: 'new' });
    const { rows } = await first.query('SELECT state, expected_version, actor_profile_id, confirmed_at, failure_code FROM j27_integrity_jobs');
    expect(rows).toEqual([{ state: 'queued', expected_version: 'new', actor_profile_id: 2, confirmed_at: null, failure_code: null }]);
    // A stale workflow of the old version can neither confirm nor expire the retried job.
    expect(await confirmJ27IntegritySchedule(old)).toBe(false);
    await expireJ27IntegrityClaim(target, requestId, old.version);
    expect((await first.query('SELECT state FROM j27_integrity_jobs')).rows).toEqual([{ state: 'queued' }]);

    expect(await confirmJ27IntegritySchedule(next)).toBe(true);
    await first.query('UPDATE j27_integrity_jobs SET available_at = NOW()');
    expect(await claimJ27IntegrityScreen(target, requestId, next.version)).toBeTruthy();
    await first.query("UPDATE j27_integrity_jobs SET lease_until = NOW() - INTERVAL '1 second'");
    await expireJ27IntegrityClaim(target, requestId, next.version);
    expect(await reserveJ27IntegrityScreen(old)).toEqual({ outcome: 'failed', version: null });
  });

  test('a clean abort releases only its own unconfirmed reservation', async () => {
    expect(await releaseJ27IntegrityReservation(next)).toBe(false);
    expect(await confirmJ27IntegritySchedule(old)).toBe(true);
    expect(await releaseJ27IntegrityReservation(old)).toBe(false);
    await first.query('UPDATE j27_integrity_jobs SET confirmed_at = NULL');
    expect(await releaseJ27IntegrityReservation(old)).toBe(true);
    expect((await first.query('SELECT count(*)::int AS n FROM j27_integrity_jobs')).rows).toEqual([{ n: 0 }]);
  });

  test('preserves a completed job', async () => {
    await first.query("UPDATE j27_integrity_jobs SET state='completed', screening_id=1");
    const read = async () => (await first.query('SELECT * FROM j27_integrity_jobs')).rows;
    const before = await read();
    expect(await reserveJ27IntegrityScreen(next)).toEqual({ outcome: 'completed', version: null });
    expect(await read()).toEqual(before);
  });

  test('recovers a job the worker skipped before any search', async () => {
    await first.query("UPDATE j27_integrity_jobs SET state='skipped'");
    expect(await reserveJ27IntegrityScreen(next)).toEqual({ outcome: 'recovered', version: 'new' });
    expect((await first.query('SELECT state, expected_version, confirmed_at FROM j27_integrity_jobs')).rows)
      .toEqual([{ state: 'queued', expected_version: 'new', confirmed_at: null }]);
  });

  test('competing insert outside the snapshot returns unknown', async () => {
    await first.query('TRUNCATE j27_integrity_jobs');
    expect(await race(() => reserveJ27IntegrityScreen(old), () => reserveJ27IntegrityScreen(next)))
      .toEqual({ outcome: 'unknown', version: null });
  });
});
