/** @jest-environment node */
// Ask model PR 1: readJ27IntegrityDetails, driven by request ids, against real
// Postgres. A queued job with no screening is found; the job state follows the
// run route's rule; the latest disposition is read from the same latest
// screening readLatestIntegrityStates picks, whose `reviewed` bit is unchanged.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

let mockClient;
const query = (strings, ...values) => mockClient.query(
  strings.reduce((text, part, i) => text + (i ? '$' + i : '') + part, ''), values);
jest.mock('@vercel/postgres', () => ({ sql: (...args) => query(...args) }));
jest.mock('../../lib/services/workbench/j27-integrity-simulation', () => ({ getJ27IntegritySimulationSql: () => null }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ findByIds: jest.fn(), getById: jest.fn() }));
let mockTarget = 'local.invalid';
jest.mock('../../lib/utils/j27-integrity-readiness', () => ({
  ...jest.requireActual('../../lib/utils/j27-integrity-readiness'),
  j27IntegrityTarget: () => mockTarget,
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleCode: () => null, linkedCycleExpand: () => '' }));

import { readJ27IntegrityDetails, readLatestIntegrityStates } from '../../lib/services/workbench/j27-integrity-jobs';

const url = process.env.TEST_REQUEST_LEDGER_TEST_URL;
if (url) {
  const parsed = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.search ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) || url === process.env.POSTGRES_URL) {
    throw new Error('Isolated loopback database required');
  }
}
if (!url && process.env.TEST_REQUEST_LEDGER_REQUIRE === '1') throw new Error('Missing loopback ledger URL');

(url ? describe : describe.skip)('readJ27IntegrityDetails', () => {
  const schema = 'integrity_details_' + randomUUID().replaceAll('-', '');
  const LOCAL = 'local.invalid', OTHER = 'other.invalid';
  const ids = {
    queuedNoScreen: randomUUID(), overdueQueue: randomUUID(), expiredLease: randomUUID(), running: randomUUID(),
    failed: randomUUID(), skipped: randomUUID(), held: randomUUID(), heldThenApproved: randomUUID(),
    supersededHold: randomUUID(), otherHostNewer: randomUUID(), nothing: randomUUID(),
  };
  let client;
  const flagged = JSON.stringify([{ hasConcerns: true, matchCount: 1 }]);
  let nextScreening = 1;
  const screening = async (requestId, hoursAgo, results = flagged) => {
    const id = nextScreening++;
    await client.query(`INSERT INTO integrity_screenings (id, screening_type, screened_names, results, match_count, created_at, request_id)
      VALUES ($1, 'workbench', '[]', $2, 1, NOW() - ($3 || ' hours')::interval, $4)`, [id, results, String(hoursAgo), requestId]);
    return id;
  };
  const review = (screeningId, requestId, decision, minutesAgo) => client.query(`INSERT INTO integrity_screening_reviews
    (screening_id, request_id, reviewer_profile_id, reviewer_systemuser_id, decision, notes, created_at)
    VALUES ($1, $2, 1, $3, $4, 'n', NOW() - ($5 || ' minutes')::interval)`, [screeningId, requestId, randomUUID(), decision, String(minutesAgo)]);
  const job = (host, requestId, state, { screeningId = null, availableAt = 'NOW()', leaseUntil = null } = {}) => client.query(
    `INSERT INTO j27_integrity_jobs (target_host, request_id, actor_profile_id, expected_version, state, available_at, screening_id, lease_token, lease_until, flagged)
     VALUES ($1, $2, 1, 'v', $3, ${availableAt}, $4, ${leaseUntil ? 'gen_random_uuid()' : 'NULL'}, ${leaseUntil || 'NULL'}, $5)`,
    [host, requestId, state, screeningId, state === 'completed']);

  beforeAll(async () => {
    client = new pg.Client({ connectionString: url });
    await client.connect();
    await client.query('CREATE SCHEMA ' + schema);
    await client.query('SET search_path TO ' + schema);
    mockClient = client;
    await client.query(`CREATE TABLE user_profiles(id integer PRIMARY KEY, display_name text, name text);
      INSERT INTO user_profiles(id) VALUES (1)`);
    await client.query(`CREATE TABLE integrity_screenings (
      id SERIAL PRIMARY KEY, user_profile_id INTEGER REFERENCES user_profiles(id),
      screening_type VARCHAR(50) NOT NULL, screened_names JSONB NOT NULL, results JSONB,
      match_count INTEGER DEFAULT 0, status VARCHAR(50) DEFAULT 'pending', reviewed_at TIMESTAMP,
      notes TEXT, created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP, request_id UUID)`);
    await client.query(fs.readFileSync('lib/db/migrations/057_integrity_screening_reviews.sql', 'utf8'));
    await client.query(fs.readFileSync('lib/db/migrations/096_j27_integrity_jobs.sql', 'utf8'));

    await job(LOCAL, ids.queuedNoScreen, 'queued');
    await job(LOCAL, ids.overdueQueue, 'queued', { availableAt: "NOW() - INTERVAL '20 minutes'" });
    await job(LOCAL, ids.expiredLease, 'running', { leaseUntil: "NOW() - INTERVAL '1 minute'" });
    await job(LOCAL, ids.running, 'running', { leaseUntil: "NOW() + INTERVAL '5 minutes'" });
    await job(LOCAL, ids.failed, 'failed');
    await job(LOCAL, ids.skipped, 'skipped');
    // A job for the same request on another host never counts here.
    await job(OTHER, ids.nothing, 'queued');

    const held = await screening(ids.held, 2);
    await job(LOCAL, ids.held, 'completed', { screeningId: held });
    await review(held, ids.held, 'hold', 30);

    const heldThenApproved = await screening(ids.heldThenApproved, 2);
    await review(heldThenApproved, ids.heldThenApproved, 'hold', 30);
    await review(heldThenApproved, ids.heldThenApproved, 'approved', 10);

    // A hold on an older screening; the newer manual screening has no disposition.
    const older = await screening(ids.supersededHold, 3);
    await review(older, ids.supersededHold, 'hold', 60);
    await screening(ids.supersededHold, 1);

    // The newest screening ran for another host: both reads skip it and agree on the local one.
    const local = await screening(ids.otherHostNewer, 3);
    await review(local, ids.otherHostNewer, 'hold', 60);
    const other = await screening(ids.otherHostNewer, 1);
    await job(OTHER, ids.otherHostNewer, 'completed', { screeningId: other });
  });
  afterAll(async () => {
    try { await client?.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); }
    finally { await client?.end(); }
  });

  const read = async () => readJ27IntegrityDetails(LOCAL, Object.values(ids));

  test('job state follows the run route rule, including a queued job with no screening', async () => {
    const details = await read();
    const state = (key) => details.get(ids[key]).jobState;
    expect(state('queuedNoScreen')).toBe('queued');
    expect(state('overdueQueue')).toBe('failed');
    expect(state('expiredLease')).toBe('failed');
    expect(state('running')).toBe('running');
    expect(state('failed')).toBe('failed');
    expect(state('skipped')).toBe('skipped');
    expect(state('held')).toBe('completed');
    expect(state('nothing')).toBeNull();
    expect(details.get(ids.queuedNoScreen)).toEqual({ status: 'present', jobState: 'queued', latestDecision: null });
  });

  test('the latest disposition is on the latest screening', async () => {
    const details = await read();
    expect(details.get(ids.held).latestDecision).toBe('hold');
    expect(details.get(ids.heldThenApproved).latestDecision).toBe('approved');
    expect(details.get(ids.supersededHold).latestDecision).toBeNull();
    expect(details.get(ids.otherHostNewer).latestDecision).toBe('hold');
  });

  test('the existing reviewed bit keeps its meaning beside it', async () => {
    const states = await readLatestIntegrityStates(LOCAL, Object.values(ids));
    // A hold still reads as reviewed there; latestDecision is what tells them apart.
    expect(states.get(ids.held).latest.reviewed).toBe(true);
    expect(states.get(ids.supersededHold).latest.reviewed).toBe(false);
    expect(states.get(ids.otherHostNewer).latest.reviewed).toBe(true);
    expect(states.has(ids.queuedNoScreen)).toBe(false);
  });

  test('every valid id gets an entry; invalid ids are dropped', async () => {
    const details = await readJ27IntegrityDetails(LOCAL, [...Object.values(ids), 'not-a-guid']);
    expect(details.size).toBe(Object.keys(ids).length);
  });

  test('with no integrity target the job state is not provisioned; the disposition is still read', async () => {
    mockTarget = null;
    try {
      const details = await read();
      expect(details.get(ids.queuedNoScreen).jobState).toBe('not-provisioned');
      expect(details.get(ids.held).latestDecision).toBe('hold');
    } finally {
      mockTarget = LOCAL;
    }
  });
});
