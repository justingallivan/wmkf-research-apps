/**
 * @jest-environment node
 *
 * Ask model PR 1 (docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md, section 3):
 * integration parity. The real dashboard and resolve paths run over a fixed set of
 * Initial Assessment rows, and everything a screen shows today is computed from the
 * response with the shared row and strip helpers. The snapshot was recorded against
 * the code before PR 1. Each scenario (every new read succeeding with awkward values,
 * then each new read failing) must reproduce it exactly once the new fields are
 * removed: PR 1 adds fields and changes nothing visible.
 */

const queryAllRequests = jest.fn();
const findByIds = jest.fn();
const getById = jest.fn();
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  queryAllRequests: (...a) => queryAllRequests(...a),
  findByIds: (...a) => findByIds(...a),
  getById: (...a) => getById(...a),
  findByRequestNumber: jest.fn(),
}));
const getCycleDatesById = jest.fn();
// Group by discipline: a fixed keyword table, so the list never reaches Dataverse here.
jest.mock('../../lib/dataverse/adapters/keyword.js', () => ({
  listAll: jest.fn(async () => ({ records: [{ wmkf_programlevel3id: '11111111-1111-4111-8111-111111111111', wmkf_name: 'Neuroscience', wmkf_keywordtype_formatted: 'Discipline', wmkf_keyworddisciplinebranch_formatted: 'Life Sciences', wmkf_keyworddisciplinegroup_formatted: 'Neuroscience and Behavior' }], capped: false })),
}));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  ...jest.requireActual('../../lib/dataverse/adapters/operations-grant-cycle'),
  getCycleDatesById: (...a) => getCycleDatesById(...a),
}));
const readLatestIntegrityStates = jest.fn();
const readJ27IntegrityDetails = jest.fn();
jest.mock('../../lib/services/workbench/j27-integrity-jobs', () => ({
  readLatestIntegrityStates: (...a) => readLatestIntegrityStates(...a),
  readJ27IntegrityDetails: (...a) => readJ27IntegrityDetails(...a),
}));
const listRecommendationsByRequest = jest.fn();
const listTriagePlacementsByRequest = jest.fn();
jest.mock('../../lib/services/workbench/triage-recommendation-service', () => ({
  listRecommendationsByRequest: (...a) => listRecommendationsByRequest(...a),
  listTriagePlacementsByRequest: (...a) => listTriagePlacementsByRequest(...a),
}));
const admits = jest.fn(() => true);
jest.mock('../../lib/services/workbench/phase-admission', () => ({
  loadPhaseAdmission: jest.fn(async () => admits),
}));
jest.mock('../../lib/services/workbench/j27-later-facts', () => ({
  ...jest.requireActual('../../lib/services/workbench/j27-later-facts'),
  loadJ27LaterFacts: jest.fn(async (rows) => new Map(rows.map((r) => [String(r.akoya_requestid).toLowerCase(), {
    presentation: { status: 'present', exists: false, id: null, ended: null, legacyException: false },
    roster: { status: 'absent' },
    boardDraft: { status: 'present', exists: false },
    transition: { status: 'present', phase: null },
  }]))),
}));
const RESEARCH = '94cab30b-958f-ee11-8179-000d3a341e8f';
jest.mock('../../lib/services/workbench/program-scope-service.js', () => ({
  resolveWorkbenchProgramScope: jest.fn(async () => ({
    programs: [{ programId: '94cab30b-958f-ee11-8179-000d3a341e8f', name: 'Research' }],
    discoveryScope: { readinessOnlyProgramIds: ['94cab30b-958f-ee11-8179-000d3a341e8f'] },
    defaultProgramId: '94cab30b-958f-ee11-8179-000d3a341e8f',
    programId: '94cab30b-958f-ee11-8179-000d3a341e8f',
    programName: 'Research',
  })),
  resolveDiscoveryScope: jest.fn(async () => ({ readinessOnlyProgramIds: ['94cab30b-958f-ee11-8179-000d3a341e8f'] })),
  buildProgramScopeFilter: jest.fn(() => '(_akoya_programid_value eq 94cab30b-958f-ee11-8179-000d3a341e8f)'),
}));
jest.mock('../../lib/services/landing-cycle-service.js', () => ({ getLandingCycle: jest.fn(async () => ({ code: null })) }));
jest.mock('../../lib/services/program-director-resolver', () => ({
  resolveByEmail: jest.fn(async () => ({ systemuserid: 'aaaaaaaa-0000-4000-8000-000000000001', fullName: 'Dr. Lead' })),
}));
const getUserRole = jest.fn(async () => 'read_only');
jest.mock('../../lib/utils/auth', () => ({ getUserRole: (...a) => getUserRole(...a) }));
const listAppKeysForUser = jest.fn(async () => ['reviewers']);
jest.mock('../../lib/services/app-access-service', () => ({ listAppKeysForUser: (...a) => listAppKeysForUser(...a) }));
jest.mock('../../lib/services/reviewer-rollup', () => ({
  fetchReviewerRollup: jest.fn(async () => ({})),
  deriveWorkRemaining: jest.fn(() => 'find'),
  emptyCounts: () => ({ candidates: 0, invited: 0, accepted: 0, declined: 0, held: 0, received: 0, completed: 0, progress: {} }),
  REVIEWERS_NEEDED: 3,
}));
jest.mock('../../lib/services/proposal-participants', () => ({ fetchCoPIs: jest.fn(async () => []) }));

import { loadDashboard } from '../../lib/services/workbench/dashboard-service';
import { resolveWorkbenchRequest } from '../../lib/services/workbench/resolve-request-service';
import { DynamicsService } from '../../lib/services/dynamics-service';
import {
  rowChip, rowLine, rowNotes, isClosedRow, standingKey, needsRationale, earlierTaskKeys,
  matchesShowing, tabCounts, standingCounts, degradedEverywhere,
} from '../../shared/utils/j27CycleRows';
import { deriveJ27PageStage } from '../../shared/utils/j27PageStage';
import { j27AskRowView } from '../../shared/utils/j27AskView';
import { validJ27Viewer } from '../../shared/components/workbench/useJ27CycleRows';

const LEAD = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'aaaaaaaa-0000-4000-8000-000000000002';
const id = (n) => `bbbbbbbb-0000-4000-8000-0000000000${n}`;
const row = (n, over = {}) => ({
  akoya_requestid: id(n), akoya_requestnum: `10003${n}`, akoya_title: `Request ${n}`,
  _wmkf_grantcycle_value: 'cccccccc-0000-4000-8000-000000000027', wmkf_GrantCycle: { wmkf_cyclecode: 'J27' },
  akoya_requeststatus: 'Phase I Pending', wmkf_readyforreview: true,
  _wmkf_programdirector_value: LEAD, _wmkf_programdirector_value_formatted: 'Dr. Lead',
  _wmkf_grantprogram_value: RESEARCH, wmkf_initialassessmentrationale: null, ...over,
});
// Initial Assessment rows covering ask model 2.1: every standing, a reassigned lead,
// no lead, a closed-in-Dynamics status and a value the model does not know.
const ROWS = [
  row(80),
  row(81),
  row(82, { wmkf_phaseistatus: 100000004 }),
  row(83, { wmkf_phaseistatus: 100000005 }),
  row(84, { wmkf_phaseistatus: 707510005 }),
  row(85, { wmkf_phaseistatus: 707510005, wmkf_initialassessmentrationale: '<p>Strong.</p>' }),
  row(86, { wmkf_phaseistatus: 707510006 }),
  row(87, { wmkf_phaseistatus: 707510004, wmkf_phaseistatus_formatted: 'Incomplete' }),
  row(88, { wmkf_phaseistatus: 999, wmkf_phaseistatus_formatted: 'Something new' }),
  row(89, { _wmkf_programdirector_value: null, _wmkf_programdirector_value_formatted: null }),
  row(90, { _wmkf_programdirector_value: OTHER, _wmkf_programdirector_value_formatted: 'Dr. Other' }),
  row(91, { wmkf_phaseistatus: 100000003, akoya_requeststatus: 'Phase II Pending' }),
  row(92, { akoya_requeststatus: 'Withdrawn' }),
];
const rec = (recommendation, updatedAt, reason = null) => ({ recommendation, reason, notes: '', updatedAt });
const RECOMMENDATIONS = () => new Map([
  [id(81), new Map([[LEAD, rec('triage', '2026-12-12T18:00:00Z', 682090001)]])],
  [id(82), new Map([[LEAD, rec('save', '2026-12-12T18:00:00Z')]])],
  [id(90), new Map([[LEAD, rec('triage', '2026-12-10T18:00:00Z', 682090001)]])],
]);
const INTEGRITY = () => new Map([
  [id(84), { status: 'present', latest: { flagged: true, reviewed: false, provenance: 'automated' } }],
  [id(85), { status: 'present', latest: { flagged: true, reviewed: true, provenance: 'automated' } }],
]);

// Today's visible output, from the response alone.
function listView(body) {
  const rows = body.proposals;
  // PR 2: what an Initial Assessment row shows for this response's viewer.
  const viewer = validJ27Viewer(body.viewer);
  return {
    rows: rows.map((p) => ({
      number: p.requestNumber,
      chip: rowChip(p), line: rowLine(p), notes: rowNotes(p), closed: isClosedRow(p),
      standing: standingKey(p), rationale: needsRationale(p), earlier: earlierTaskKeys(p),
      open: matchesShowing(p, 'open'), canManage: p.canManage, isMine: p.isMine,
      ...(p.j27?.ask ? { askView: j27AskRowView(p, viewer) } : {}),
    })),
    tabCounts: tabCounts(rows, viewer), standingCounts: standingCounts(rows, viewer), degraded: degradedEverywhere(rows),
  };
}

// The response minus the fields PR 1 adds, so the rest must equal today's.
const NEW_BODY_KEYS = ['viewer'];
const NEW_ROW_KEYS = ['viewerIsLead'];
const NEW_DTO_KEYS = ['ask'];
const NEW_INPUT_KEYS = ['band', 'dropReason', 'integrityJob', 'recommendationHistory', 'lead', 'admission', 'integrityRehearsal'];
const NEW_STAGE_KEYS = ['ask'];
const without = (obj, keys) => Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));
function oldBody(body) {
  return {
    ...without(body, NEW_BODY_KEYS),
    proposals: body.proposals.map((p) => {
      const out = without(p, NEW_ROW_KEYS);
      if (p.j27) out.j27 = without(p.j27, NEW_DTO_KEYS);
      return out;
    }),
  };
}
function oldResolve(body) {
  const out = without(body, [...NEW_BODY_KEYS, ...NEW_ROW_KEYS]);
  if (body.j27) {
    out.j27 = without(body.j27, NEW_STAGE_KEYS);
    out.j27.input = without(body.j27.input, NEW_INPUT_KEYS);
  }
  return out;
}
// The display consumers get the full response, new fields included, as the page will;
// only their own new output (`ask`) is set aside before comparing with the baseline.
const pageView = (body, facts = {}) => without(deriveJ27PageStage(body.j27.input, facts), NEW_STAGE_KEYS);
// The page's own reads landing on top of the server input (j27PageStage.js merge).
const PAGE_FACTS = {
  overview: { rationale: true, review: false, visit: false, meeting: { presentation: false } },
  progress: { status: 'ready', data: { counts: { candidates: 2, invited: 1, accepted: 1, received: 1, completed: 0 } } },
  order: { overview: 1 },
};

const SCENARIOS = {
  'every new read succeeds': () => {},
  'the placement read fails': () => listTriagePlacementsByRequest.mockRejectedValue(new Error('placements down')),
  'the drop reason read fails': () => findByIds.mockRejectedValue(new Error('dataverse down')),
  'the integrity detail read fails': () => readJ27IntegrityDetails.mockRejectedValue(new Error('pg down')),
  'the app access read fails': () => listAppKeysForUser.mockRejectedValue(new Error('grants down')),
};

let env;
beforeEach(() => {
  jest.clearAllMocks();
  env = jest.replaceProperty(process, 'env', {
    ...process.env, INITIAL_RATIONALE_SCHEMA_READY: 'on', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com',
  });
  jest.spyOn(DynamicsService, 'checkRestriction').mockImplementation(() => {});
  queryAllRequests.mockResolvedValue({ capped: false, records: ROWS });
  getCycleDatesById.mockResolvedValue({ wmkf_grantcycleid: 'c', wmkf_cyclecode: 'J27', wmkf_researchofframpmeetingdate: '2027-03-15' });
  readLatestIntegrityStates.mockResolvedValue(INTEGRITY());
  listRecommendationsByRequest.mockResolvedValue(RECOMMENDATIONS());
  // Awkward values for the new reads: a placement older than the recommendation, a held
  // screen, a queued job with no screening, and drop reasons on one closed row only.
  listTriagePlacementsByRequest.mockResolvedValue(new Map([
    [id(81), { band: 'bubble', reason: null, notes: '', placedAt: '2026-12-11T18:00:00Z' }],
    [id(82), { band: 'below', reason: 682090001, notes: '', placedAt: '2026-12-13T18:00:00Z' }],
  ]));
  // As the real read: an entry for every valid id.
  const details = new Map([
    [id(84), { status: 'present', jobState: 'completed', latestDecision: null }],
    [id(85), { status: 'present', jobState: 'completed', latestDecision: 'hold' }],
    [id(91), { status: 'present', jobState: 'queued', latestDecision: null }],
  ]);
  readJ27IntegrityDetails.mockImplementation(async (_host, ids) => new Map(ids.map((i) => [i.toLowerCase(),
    details.get(i.toLowerCase()) || { status: 'present', jobState: null, latestDecision: null }])));
  findByIds.mockImplementation(async (ids) => ({
    records: ids.map((i) => ({ akoya_requestid: i, wmkf_declinereason: i === id(86) ? 682090001 : null })),
  }));
  listAppKeysForUser.mockResolvedValue(['reviewers', 'integrity-screener']);
  getById.mockImplementation(async (requestId) => {
    const found = ROWS.find((r) => r.akoya_requestid === requestId);
    return found ? { ...found } : null;
  });
});
afterEach(() => env.restore());

const dashboardArgs = { azureEmail: 'lead@example.org', profileId: 1, callerSystemId: LEAD, cycleCode: 'J27', scope: 'all', includeSetAside: false, today: new Date('2026-12-14T12:00:00Z') };

describe.each(Object.entries(SCENARIOS))('%s', (_name, arrange) => {
  test('the list looks exactly as before', async () => {
    arrange();
    const body = await loadDashboard(dashboardArgs);
    expect(listView(body)).toMatchSnapshot('list view');
    expect(oldBody(body)).toMatchSnapshot('list body');
  });
  test.each([80, 82, 84, 85, 86, 88, 89, 91])('the request page for %s looks exactly as before', async (n) => {
    arrange();
    const body = await resolveWorkbenchRequest({ requestId: id(n), requestNumber: '', caller: { profileId: 1, callerSystemId: LEAD }, today: new Date('2026-12-14T12:00:00Z') });
    expect(body.viewer).toEqual(expect.objectContaining({ mapped: true }));
    expect(oldResolve(body)).toMatchSnapshot('resolve body');
    expect(pageView(body)).toMatchSnapshot('page stage');
    expect(pageView(body, PAGE_FACTS)).toMatchSnapshot('page stage after the page merge');
  });
});

// Parity alone would pass with empty new fields; these pin that the new fields carry
// the facts, and that a failed read marks only what depends on it.
describe('the new fields carry the facts', () => {
  const ask = async () => Object.fromEntries((await loadDashboard(dashboardArgs)).proposals.map((p) => [p.requestNumber, p]));
  test('every read succeeds', async () => {
    const byNumber = await ask();
    const summary = (n) => {
      const a = byNumber[n].j27.ask;
      return a && { standing: a.standing.key, group: a.group, waiting: a.waiting, headline: a.headline,
        keys: a.obligations.map((o) => `${o.key}${o.gate ? `/${o.gate}` : ''}${o.cannotTell ? '/?' : ''}`) };
    };
    expect(summary('1000380')).toEqual({ standing: 'unscored', group: 'owed', waiting: null, headline: 'recommend', keys: ['recommend'] });
    expect(summary('1000381')).toEqual({ standing: 'unscored', group: 'waiting', waiting: 'triage-meeting', headline: null, keys: [] });
    expect(byNumber['1000381'].j27.ask.band).toEqual({ band: 'bubble', reason: null, placed: true, recommendationChanged: true });
    expect(byNumber['1000382'].j27.ask.band).toEqual({ band: 'below', reason: 682090001, placed: true, recommendationChanged: false });
    expect(summary('1000383')).toEqual({ standing: 'not-scored', group: 'owed', waiting: null, headline: 'record-drop-reason', keys: ['record-drop-reason'] });
    expect(summary('1000384')).toEqual({ standing: 'recommended-invite', group: 'owed', waiting: null, headline: 'write-rationale', keys: ['write-rationale', 'review-integrity'] });
    expect(summary('1000385')).toMatchObject({ group: 'waiting', waiting: 'chairs' });
    expect(summary('1000386')).toMatchObject({ standing: 'not-recommended', group: 'closed', keys: [] });
    expect(summary('1000387')).toMatchObject({ standing: 'closed-in-dynamics', group: 'closed' });
    expect(byNumber['1000387'].j27.ask.standing).toMatchObject({ phaseIStatus: 707510004, phaseIStatusLabel: 'Incomplete' });
    expect(summary('1000388')).toMatchObject({ standing: 'not-recognised', group: 'cannot-tell', keys: [] });
    expect(summary('1000389')).toEqual({ standing: 'unscored', group: 'owed', waiting: null, headline: 'assign-lead', keys: ['assign-lead', 'recommend/needs-lead'] });
    // Reassigned: the new lead owes the recommendation; the previous lead's is shown without a name or id.
    expect(summary('1000390')).toMatchObject({ headline: 'recommend' });
    expect(byNumber['1000390'].j27.ask.previousLead).toEqual({ value: 'triage', reason: 682090001, updatedAt: '2026-12-10T18:00:00Z' });
    expect(byNumber['1000390'].viewerIsLead).toBe(false);
    expect(byNumber['1000380'].viewerIsLead).toBe(true);
    expect(byNumber['1000391'].j27.ask).toBeNull();
  });
  test('the response-wide viewer carries no id', async () => {
    const body = await loadDashboard(dashboardArgs);
    expect(body.viewer).toEqual({ superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: false });
    expect(JSON.stringify(body.viewer)).not.toMatch(/[0-9a-f]{8}-/i);
  });
  test('a failed placement read leaves the band unknown and makes nothing up', async () => {
    listTriagePlacementsByRequest.mockRejectedValue(new Error('down'));
    const byNumber = await ask();
    expect(byNumber['1000380'].j27.ask.band).toBe('unknown');
    expect(byNumber['1000380'].j27.ask.headline).toBe('recommend');
    expect(byNumber['1000386'].j27.ask.band).toBeNull();
  });
  test('no placement and a failed recommendation read: band unknown, recommend cannot tell, drop reason still owed', async () => {
    listRecommendationsByRequest.mockRejectedValue(new Error('down'));
    const byNumber = await ask();
    expect(byNumber['1000380'].j27.ask.band).toBe('unknown');
    expect(byNumber['1000380'].j27.ask).toMatchObject({ group: 'cannot-tell', recommendation: 'unknown' });
    expect(byNumber['1000383'].j27.ask).toMatchObject({ group: 'owed', headline: 'record-drop-reason' });
  });
  test('a failed drop reason read marks only the drop reason', async () => {
    findByIds.mockRejectedValue(new Error('down'));
    const byNumber = await ask();
    expect(byNumber['1000383'].j27.ask).toMatchObject({ group: 'cannot-tell', headline: null });
    expect(byNumber['1000383'].j27.ask.obligations).toEqual([expect.objectContaining({ key: 'record-drop-reason', cannotTell: true })]);
    expect(byNumber['1000380'].j27.ask).toMatchObject({ group: 'owed', headline: 'recommend' });
  });
  test('a failed integrity detail read hides no obligation', async () => {
    readJ27IntegrityDetails.mockRejectedValue(new Error('down'));
    const byNumber = await ask();
    expect(byNumber['1000384'].j27.ask.headline).toBe('write-rationale');
    expect(byNumber['1000380'].j27.ask.headline).toBe('recommend');
  });
  test('a failed grant read leaves integrity access unknown, not false', async () => {
    listAppKeysForUser.mockRejectedValue(new Error('down'));
    const body = await loadDashboard(dashboardArgs);
    expect(body.viewer.integrityScreener).toBeNull();
  });
});

describe('Codex review fixes', () => {
  const resolve = (n) => resolveWorkbenchRequest({ requestId: id(n), requestNumber: '', caller: { profileId: 1, callerSystemId: LEAD }, today: new Date('2026-12-14T12:00:00Z') });
  test('the integrity disposition reaches only a caller who holds the integrity-screener grant', async () => {
    expect((await resolve(85)).j27.input.integrityJob).toEqual({ status: 'present', jobState: 'completed', latestDecision: 'hold' });
    listAppKeysForUser.mockResolvedValue(['reviewers']);
    expect((await resolve(85)).j27.input.integrityJob).toEqual({ status: 'present', jobState: 'completed', latestDecision: 'withheld' });
    listAppKeysForUser.mockRejectedValue(new Error('down'));
    expect((await resolve(85)).j27.input.integrityJob.latestDecision).toBe('withheld');
    const noCaller = await resolveWorkbenchRequest({ requestId: id(85), requestNumber: '', today: new Date('2026-12-14T12:00:00Z') });
    expect(noCaller.j27.input.integrityJob.latestDecision).toBe('withheld');
    expect(JSON.stringify(noCaller)).not.toContain('"hold"');
  });
  test('a read that never answers is unavailable after the deadline; the list still returns', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    try {
      listTriagePlacementsByRequest.mockReturnValue(new Promise(() => {}));
      readJ27IntegrityDetails.mockReturnValue(new Promise(() => {}));
      findByIds.mockReturnValue(new Promise(() => {}));
      listAppKeysForUser.mockReturnValue(new Promise(() => {}));
      let body = null;
      const pending = loadDashboard(dashboardArgs).then((b) => { body = b; });
      await jest.advanceTimersByTimeAsync(2999);
      expect(body).toBeNull();
      await jest.advanceTimersByTimeAsync(1);
      await pending;
      const byNumber = Object.fromEntries(body.proposals.map((p) => [p.requestNumber, p]));
      expect(byNumber['1000380'].j27.ask.band).toBe('unknown');
      expect(byNumber['1000383'].j27.ask.group).toBe('cannot-tell');
      expect(body.viewer.integrityScreener).toBeNull();
      // Today's screens are unchanged (the snapshot recorded before PR 1).
      expect(listView(body)).toEqual(listView((await (async () => {
        jest.useRealTimers();
        listTriagePlacementsByRequest.mockRejectedValue(new Error('x'));
        readJ27IntegrityDetails.mockRejectedValue(new Error('x'));
        findByIds.mockRejectedValue(new Error('x'));
        listAppKeysForUser.mockRejectedValue(new Error('x'));
        return loadDashboard(dashboardArgs);
      })())));
    } finally {
      jest.useRealTimers();
    }
  });
});

