/** @jest-environment node */
// Request-scoped integrity reads must ignore an automatic screening whose job
// ran against another Dataverse host under the same request GUID (Preview can
// share Postgres with Production). The panel, its history, the disposition
// guard and the J27 read model must all pick the same local latest run.
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

let mockClient;
const query = (strings, ...values) => mockClient.query(
  strings.reduce((text, part, i) => text + (i ? '$' + i : '') + part, ''), values);
jest.mock('@vercel/postgres', () => ({ sql: (...args) => query(...args) }));
jest.mock('../../lib/services/workbench/j27-integrity-simulation', () => ({ getJ27IntegritySimulationSql: () => null }));
const mockFindByIds = jest.fn(async () => ({ records: [] }));
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ findByIds: (...args) => mockFindByIds(...args) }));
jest.mock('../../lib/utils/j27-integrity-readiness', () => ({
  ...jest.requireActual('../../lib/utils/j27-integrity-readiness'),
  j27IntegrityTarget: () => 'local.invalid',
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({ linkedCycleCode: () => null, linkedCycleExpand: () => '' }));
jest.mock('../../lib/dataverse/adapters/app-request-person', () => ({}));
jest.mock('../../lib/dataverse/adapters/contact', () => ({}));

import {
  getLatestRequestIntegrityRun, getWorkbenchIntegrityContext, recordWorkbenchIntegrityReview,
} from '../../lib/services/workbench/integrity-service';
import { listJ27IntegrityAlerts, readLatestIntegrityStates } from '../../lib/services/workbench/j27-integrity-jobs';

const url = process.env.TEST_REQUEST_LEDGER_TEST_URL;
if (url) {
  const parsed = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || parsed.search ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) || url === process.env.POSTGRES_URL) {
    throw new Error('Isolated loopback database required');
  }
}
if (!url && process.env.TEST_REQUEST_LEDGER_REQUIRE === '1') throw new Error('Missing loopback ledger URL');

(url ? describe : describe.skip)('integrity reads exclude other-host automatic screenings', () => {
  const schema = 'integrity_host_' + randomUUID().replaceAll('-', '');
  const requestId = randomUUID();
  const LOCAL = 'local.invalid', OTHER = 'other.invalid';
  const MANUAL_OLD = 1, LOCAL_AUTO = 2, OTHER_AUTO = 3;
  let client;
  const deps = (host = LOCAL) => ({
    sql: query,
    dataverseHost: host,
    getUserRole: async () => 'superuser',
    grantRequestAdapter: { getById: async () => ({ akoya_requestid: requestId }) },
    appRequestPersonAdapter: { queryAllPersons: async () => ({ records: [] }) },
    contactAdapter: {},
  });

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
    const flagged = JSON.stringify([{ hasConcerns: true, matchCount: 1 }]);
    await client.query(`INSERT INTO integrity_screenings (id, screening_type, screened_names, results, match_count, created_at, request_id)
      VALUES ($1, 'workbench', '[]', '[]', 0, NOW() - INTERVAL '3 hours', $4),
             ($2, 'workbench', '[]', $5, 1, NOW() - INTERVAL '2 hours', $4),
             ($3, 'workbench', '[]', '[]', 0, NOW() - INTERVAL '1 hour', $4)`,
    [MANUAL_OLD, LOCAL_AUTO, OTHER_AUTO, requestId, flagged]);
    await client.query(`INSERT INTO j27_integrity_jobs
      (target_host, request_id, actor_profile_id, expected_version, state, available_at, screening_id, flagged)
      VALUES ($1, $3, 1, 'v', 'completed', NOW(), $4, true), ($2, $3, 1, 'v', 'completed', NOW(), $5, false)`,
    [LOCAL, OTHER, requestId, LOCAL_AUTO, OTHER_AUTO]);
  });
  afterAll(async () => {
    try { await client?.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); }
    finally { await client?.end(); }
  });

  test('latest run, panel head and history skip the newer other-host screening', async () => {
    expect((await getLatestRequestIntegrityRun(requestId, deps())).id).toBe(LOCAL_AUTO);
    const context = await getWorkbenchIntegrityContext({ requestId }, deps());
    expect(context.latestRun.id).toBe(LOCAL_AUTO);
    expect(context.history.map(run => run.id)).toEqual([LOCAL_AUTO, MANUAL_OLD]);
  });

  test('cursored pages skip it, and its id is not a valid cursor', async () => {
    const page = await getWorkbenchIntegrityContext({ requestId, beforeRunId: LOCAL_AUTO }, deps());
    expect(page.latestRun.id).toBe(LOCAL_AUTO);
    expect(page.history.map(run => run.id)).toEqual([MANUAL_OLD]);
    await expect(getWorkbenchIntegrityContext({ requestId, beforeRunId: OTHER_AUTO }, deps()))
      .rejects.toMatchObject({ body: { code: 'invalid_history_cursor' } });
  });

  test('a newer other-host screening does not supersede the local flagged alert', async () => {
    await listJ27IntegrityAlerts(randomUUID());
    expect(mockFindByIds).toHaveBeenCalledTimes(1);
    expect(mockFindByIds.mock.calls[0][0]).toEqual([requestId]);
  });

  test('the disposition guard accepts the local latest and refuses the other-host one', async () => {
    const review = { requestId, decision: 'hold', notes: 'check', profileId: 1, actingUserSystemId: randomUUID() };
    await expect(recordWorkbenchIntegrityReview({ ...review, screeningId: OTHER_AUTO }, deps()))
      .rejects.toMatchObject({ body: { code: 'screening_not_found' } });
    const saved = await recordWorkbenchIntegrityReview({ ...review, screeningId: LOCAL_AUTO }, deps());
    expect(saved.latestRun.id).toBe(LOCAL_AUTO);
  });

  test('the J27 read model picks the same run as the panel', async () => {
    await client.query(`INSERT INTO integrity_screening_reviews
      (screening_id, request_id, reviewer_profile_id, reviewer_systemuser_id, decision, notes)
      SELECT $1, $2, 1, $3, 'hold', 'check'
      WHERE NOT EXISTS (SELECT 1 FROM integrity_screening_reviews WHERE screening_id = $1)`,
    [LOCAL_AUTO, requestId, randomUUID()]);
    const states = await readLatestIntegrityStates(LOCAL, [requestId]);
    expect(states.get(requestId.toLowerCase())).toEqual({
      status: 'present', latest: { flagged: true, reviewed: true, provenance: 'automated' },
    });
  });

  test('a null host filters nothing', async () => {
    expect((await getLatestRequestIntegrityRun(requestId, deps(null))).id).toBe(OTHER_AUTO);
  });
});
