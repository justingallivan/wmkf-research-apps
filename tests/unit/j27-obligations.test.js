/**
 * @jest-environment node
 *
 * Ask model PR 1: lib/services/workbench/j27-obligations.js, pure. Every row of
 * ask model 2.1–2.3 inside the PR 1 scope (owner, 2026-12-09: core four plus
 * today's integrity tag), the complement of each condition, a failed read of
 * each fact, the capability negatives from plan section 3, and the band rule's
 * parity with the meeting's own deriveBand.
 */
jest.mock('@vercel/postgres', () => ({ sql: Object.assign(jest.fn(), { query: jest.fn() }) }));
const findByIds = jest.fn();
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({
  ...jest.requireActual('../../lib/dataverse/adapters/grant-request'),
  findByIds: (...a) => findByIds(...a),
}));

import { deriveJ27Stage } from '../../lib/services/workbench/j27-read-model';
import {
  deriveJ27Obligations, deriveJ27Standing, j27Capability, projectJ27Obligation, J27_CLOSED_PHASE_I,
} from '../../lib/services/workbench/j27-obligations';
import { composeJ27Tier1, loadJ27DropReasons } from '../../lib/services/workbench/j27-read-model-inputs';
import { deriveBand } from '../../lib/services/workbench/triage-meeting-service';
import { deriveJ27PageStage } from '../../shared/utils/j27PageStage';

const neutralLater = {
  presentation: { status: 'present', exists: false, id: null, ended: null, legacyException: false },
  roster: { status: 'absent' }, boardDraft: { status: 'present', exists: false }, transition: { status: 'present', phase: null },
};
const at = (s) => `2026-12-${s}T18:00:00Z`;
function input({ phaseI = null, statusClass = 'IN_FLIGHT', lead = true, history, rationale, dropReason, integrity, integrityJob, band, admission, ...rest } = {}) {
  return {
    request: { status: 'present', phaseIStatus: phaseI, phaseIStatusLabel: null, phaseIIStatus: null, statusClass, cycleCode: 'J27', requestStatus: 'Phase I Pending' },
    rationale: rationale || { status: 'absent' },
    reviewSummary: { status: 'absent' }, visitAssessment: { status: 'absent' }, rosterMemo: { status: 'absent' },
    reviewers: { status: 'present', counts: { status: 'not-loaded' } },
    integrity: integrity || { status: 'present', latest: null },
    recommendation: { status: 'present', recorded: false, value: null },
    calendar: { status: 'present', today: '2026-12-14' },
    capabilities: { status: 'present', readOnly: false },
    features: { status: 'present', chairsRecommendationEnabled: false },
    ...neutralLater,
    lead: { status: 'present', assigned: lead },
    recommendationHistory: history || { status: 'present', lead: null, previousLead: null },
    band: band || { status: 'absent' },
    dropReason: dropReason || { status: 'present', value: null },
    integrityJob: integrityJob || { status: 'present', jobState: null, latestDecision: null },
    admission: admission || { status: 'present', value: 'admitted' },
    integrityRehearsal: { status: 'present', value: false },
    ...rest,
  };
}
const ask = (i) => deriveJ27Obligations(i, deriveJ27Stage(i));
const keys = (a) => a.obligations.map((o) => `${o.key}${o.gate ? `/${o.gate}` : ''}${o.cannotTell ? '/?' : ''}`);
const LEAD_REC = { status: 'present', lead: { value: 'save', reason: null, updatedAt: at(12) }, previousLead: null };

describe('2.1 standing', () => {
  test.each([
    [null, 'IN_FLIGHT', 'unscored', false],
    [100000000, 'IN_FLIGHT', 'unscored', false],
    [100000004, 'IN_FLIGHT', 'scored', false],
    [100000005, 'IN_FLIGHT', 'not-scored', true],
    [707510005, 'IN_FLIGHT', 'recommended-invite', false],
    [707510006, 'IN_FLIGHT', 'not-recommended', true],
    [100000003, 'IN_FLIGHT', 'invited', false],
    [100000002, 'IN_FLIGHT', 'not-invited', true],
    [null, 'WITHDRAWN', 'withdrawn', true],
    [100000004, 'DECIDED_AWARD', 'decided-award', true],
  ])('Phase I %s, status class %s → %s (closed %s)', (phaseI, statusClass, key, closed) => {
    expect(deriveJ27Standing({ phaseIStatus: phaseI, statusClass })).toMatchObject({ key, closed, recognised: true });
  });
  test.each(J27_CLOSED_PHASE_I)('the owner-approved closed value %s is closed in Dynamics', (phaseI) => {
    expect(deriveJ27Standing({ phaseIStatus: phaseI, phaseIStatusLabel: 'Label', statusClass: 'IN_FLIGHT' }))
      .toEqual({ key: 'closed-in-dynamics', closed: true, recognised: true, phaseIStatus: phaseI, phaseIStatusLabel: 'Label' });
  });
  test('any other Phase I value, or an unclassified request status, is not recognised and stays open', () => {
    expect(deriveJ27Standing({ phaseIStatus: 123, phaseIStatusLabel: 'New', statusClass: 'IN_FLIGHT' }))
      .toMatchObject({ key: 'not-recognised', closed: false, recognised: false, phaseIStatus: 123, phaseIStatusLabel: 'New' });
    expect(deriveJ27Standing({ phaseIStatus: null, statusClass: 'UNCLASSIFIED' })).toMatchObject({ key: 'not-recognised', closed: false });
  });
  test('an outcome outranks a closed status, as the built precedence does', () => {
    expect(deriveJ27Standing({ phaseIStatus: 707510004, statusClass: 'WITHDRAWN' }).key).toBe('withdrawn');
  });
  test('a missing request status (a sparse row) is not recognised, never a confident standing', () => {
    expect(deriveJ27Standing({ phaseIStatus: null, statusClass: null })).toMatchObject({ key: 'not-recognised', closed: false });
    expect(ask(input({ statusClass: null }))).toMatchObject({ group: 'cannot-tell', obligations: [], headline: null });
    // An outcome or an approved closed value still wins over a missing status.
    expect(deriveJ27Standing({ phaseIStatus: 100000005, statusClass: null }).key).toBe('not-scored');
    expect(deriveJ27Standing({ phaseIStatus: 707510004, statusClass: null }).key).toBe('closed-in-dynamics');
  });
  test('a not-recognised row raises nothing and is cannot-tell', () => {
    expect(ask(input({ phaseI: 999 }))).toMatchObject({ group: 'cannot-tell', obligations: [], headline: null });
  });
  test('outside Initial Assessment there is no ask (every other phase keeps today’s display)', () => {
    const invited = input({ phaseI: 100000003 });
    expect(deriveJ27Stage(invited).phase).toBe('peer-review');
    expect(ask(invited)).toBeNull();
    expect(deriveJ27Obligations(input(), null)).toBeNull();
  });
});

describe('2.2 obligations', () => {
  test('recommend: unset or Scored with no lead recommendation; cleared by one', () => {
    expect(keys(ask(input()))).toEqual(['recommend']);
    expect(keys(ask(input({ phaseI: 100000004 })))).toEqual(['recommend']);
    expect(keys(ask(input({ history: LEAD_REC })))).toEqual([]);
    expect(keys(ask(input({ phaseI: 100000004, history: LEAD_REC })))).toEqual([]);
  });
  test('recommend is not erased when the field is not provisioned (capability, not need)', () => {
    expect(keys(ask(input({ rationale: { status: 'not-provisioned' } })))).toEqual(['recommend']);
  });
  test('recommend: never on a decided standing', () => {
    for (const phaseI of [707510005, 707510006, 100000005]) expect(keys(ask(input({ phaseI }))).includes('recommend')).toBe(false);
  });
  test('recommend: a previous lead’s row does not satisfy the new lead', () => {
    const history = { status: 'present', lead: null, previousLead: { value: 'triage', reason: 1, updatedAt: at(10) } };
    const a = ask(input({ history }));
    expect(keys(a)).toEqual(['recommend']);
    expect(a.previousLead).toEqual({ value: 'triage', reason: 1, updatedAt: at(10) });
  });
  test('write-rationale: Recommended Invite with an empty rationale; cleared by text', () => {
    expect(keys(ask(input({ phaseI: 707510005 })))).toEqual(['write-rationale']);
    expect(keys(ask(input({ phaseI: 707510005, rationale: { status: 'present' } })))).toEqual([]);
  });
  test('write-rationale: not owed by a Scored request (D86 (3)) nor an unset one', () => {
    expect(keys(ask(input({ phaseI: 100000004, history: LEAD_REC })))).toEqual([]);
    expect(keys(ask(input({ history: LEAD_REC })))).toEqual([]);
  });
  test('write-rationale: a rationale column not read for this row is cannot-tell, never a claim', () => {
    expect(keys(ask(input({ phaseI: 707510005, rationale: { status: 'not-provisioned' } })))).toEqual(['write-rationale/?']);
  });
  test('record-drop-reason: Not Scored or Recommended Do Not Invite with no reason, although closed', () => {
    expect(ask(input({ phaseI: 100000005 }))).toMatchObject({ group: 'owed', headline: 'record-drop-reason' });
    expect(ask(input({ phaseI: 707510006 }))).toMatchObject({ group: 'owed', headline: 'record-drop-reason' });
    expect(ask(input({ phaseI: 100000005, dropReason: { status: 'present', value: 682090001 } }))).toMatchObject({ group: 'closed', obligations: [] });
  });
  test.each(J27_CLOSED_PHASE_I)('nobody owes a drop reason on closed status %s', (phaseI) => {
    expect(ask(input({ phaseI }))).toMatchObject({ group: 'closed', obligations: [] });
  });
  test('nobody owes a drop reason on Not Invited', () => {
    expect(ask(input({ phaseI: 100000002 }))).toMatchObject({ group: 'closed', obligations: [] });
  });
  test('assign-lead: an open request with no lead; the lead’s obligations are gated and never accountable', () => {
    const a = ask(input({ lead: false }));
    expect(keys(a)).toEqual(['assign-lead', 'recommend/needs-lead']);
    expect(a.headline).toBe('assign-lead');
    expect(a.obligations[0]).toMatchObject({ accountable: 'assigner', countable: false });
    expect(a.obligations[1]).toMatchObject({ accountable: null });
  });
  test('assign-lead: not on a closed request; the drop reason is owed with no gate, unassigned (ask model 2.2)', () => {
    const a = ask(input({ lead: false, phaseI: 100000005 }));
    expect(keys(a)).toEqual(['record-drop-reason']);
    expect(a).toMatchObject({ group: 'owed', headline: 'record-drop-reason' });
    expect(a.obligations[0]).toMatchObject({ accountable: null, gate: null });
  });
  test('review-integrity: today’s flagged-and-unreviewed tag, unchanged', () => {
    const flagged = (reviewed) => ({ status: 'present', latest: { flagged: true, reviewed, provenance: 'automated' } });
    expect(keys(ask(input({ phaseI: 707510005, rationale: { status: 'present' }, integrity: flagged(false) })))).toEqual(['review-integrity']);
    expect(keys(ask(input({ phaseI: 707510005, rationale: { status: 'present' }, integrity: flagged(true) })))).toEqual([]);
  });
  test('headline order: recovery, then recommend, rationale, integrity', () => {
    const a = ask(input({ phaseI: 707510005, integrity: { status: 'present', latest: { flagged: true, reviewed: false } } }));
    expect(a.headline).toBe('write-rationale');
    expect(keys(a)).toEqual(['write-rationale', 'review-integrity']);
  });
});

describe('a failed read marks only what depends on it', () => {
  test('recommendation history', () => {
    expect(ask(input({ history: { status: 'unavailable' } }))).toMatchObject({ group: 'cannot-tell', headline: null, recommendation: 'unknown' });
    // The drop reason on a closed row does not depend on it.
    expect(ask(input({ phaseI: 100000005, history: { status: 'unavailable' } }))).toMatchObject({ group: 'owed', headline: 'record-drop-reason' });
  });
  test('drop reason', () => {
    expect(keys(ask(input({ phaseI: 100000005, dropReason: { status: 'unavailable' } })))).toEqual(['record-drop-reason/?']);
    expect(keys(ask(input({ dropReason: { status: 'unavailable' } })))).toEqual(['recommend']);
  });
  test('rationale', () => {
    expect(keys(ask(input({ phaseI: 707510005, rationale: { status: 'unavailable' } })))).toEqual(['write-rationale/?']);
    expect(keys(ask(input({ rationale: { status: 'unavailable' } })))).toEqual(['recommend']);
  });
  test('integrity: cannot tell about the tag, and every other obligation stands', () => {
    const a = ask(input({ integrity: { status: 'unavailable' } }));
    expect(keys(a)).toEqual(['recommend', 'review-integrity/?']);
    expect(a).toMatchObject({ group: 'owed', headline: 'recommend' });
  });
  test('band: unknown, never made up, and recommend still stands', () => {
    const a = ask(input({ band: { status: 'unavailable' } }));
    expect(a.band).toBe('unknown');
    expect(a.headline).toBe('recommend');
  });
  test('an older server (keys not loaded) is cannot-tell, not "nothing owed"', () => {
    const i = input();
    delete i.recommendationHistory; delete i.lead;
    expect(ask(i)).toMatchObject({ group: 'cannot-tell', headline: null });
  });
});

describe('2.3 waiting states', () => {
  test('triage meeting: unset or Scored with a recommendation', () => {
    expect(ask(input({ history: LEAD_REC }))).toMatchObject({ group: 'waiting', waiting: 'triage-meeting' });
    expect(ask(input({ phaseI: 100000004, history: LEAD_REC }))).toMatchObject({ group: 'waiting', waiting: 'triage-meeting' });
  });
  test('Chairs: Recommended Invite, rationale present, nothing open on integrity', () => {
    expect(ask(input({ phaseI: 707510005, rationale: { status: 'present' } }))).toMatchObject({ group: 'waiting', waiting: 'chairs' });
  });
  test('integrity screen: a queued or running job outranks the others; a failed job does not', () => {
    for (const jobState of ['queued', 'running']) {
      expect(ask(input({ phaseI: 707510005, rationale: { status: 'present' }, integrityJob: { status: 'present', jobState, latestDecision: null } })).waiting).toBe('integrity-screen');
    }
    for (const jobState of ['failed', 'skipped', 'completed', null]) {
      expect(ask(input({ phaseI: 707510005, rationale: { status: 'present' }, integrityJob: { status: 'present', jobState, latestDecision: null } })).waiting).toBe('chairs');
    }
  });
  test('a failed job read leaves the waiting reason unknown, never the next one in line', () => {
    expect(ask(input({ phaseI: 707510005, rationale: { status: 'present' }, integrityJob: { status: 'unavailable' } })))
      .toMatchObject({ group: 'waiting', waiting: 'cannot-tell' });
    expect(ask(input({ phaseI: 100000004, history: LEAD_REC, integrityJob: { status: 'unavailable' } })).waiting).toBe('cannot-tell');
    // No integrity target on this deployment: no job can exist, so the next state is named.
    expect(ask(input({ history: LEAD_REC, integrityJob: { status: 'present', jobState: 'not-provisioned', latestDecision: null } })).waiting).toBe('triage-meeting');
  });
  test('no waiting state while something is owed or cannot be told', () => {
    expect(ask(input()).waiting).toBeNull();
    expect(ask(input({ history: { status: 'unavailable' } })).waiting).toBeNull();
  });
});

describe('capability: mirrors the server guards (plan section 2)', () => {
  const viewer = (over = {}) => ({ isLead: true, superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: true, ...over });
  const cap = (key, { phaseI = null, v = {}, i = {}, closing } = {}) => {
    const inp = input({ phaseI, ...i });
    return j27Capability(key, { input: inp, standing: deriveJ27Standing(inp.request), viewer: viewer(v), closing });
  };
  test('the lead may recommend; a superuser who is not the lead may not', () => {
    expect(cap('recommend').can).toBe(true);
    expect(cap('recommend', { v: { isLead: false, superuser: true } })).toMatchObject({ can: false, reason: 'not-lead' });
  });
  test('recommend: unmapped, decided, field not ready, not admitted, admission unknown, a running close', () => {
    expect(cap('recommend', { v: { mapped: false } })).toMatchObject({ can: false, reason: 'not-mapped' });
    expect(cap('recommend', { phaseI: 707510005 })).toMatchObject({ can: false, reason: 'decided' });
    expect(cap('recommend', { v: { rationaleFieldReady: false } })).toMatchObject({ can: false, blockedHere: true, reason: 'field-not-ready' });
    expect(cap('recommend', { i: { admission: { status: 'present', value: 'off' } } })).toMatchObject({ can: false, blockedHere: true, reason: 'not-admitted' });
    expect(cap('recommend', { i: { admission: { status: 'present', value: 'cannot-tell' } } })).toMatchObject({ can: false, cannotTell: true, blockedHere: false });
    expect(cap('recommend', { closing: true })).toMatchObject({ can: false, reason: 'being-closed' });
  });
  test('recommend needs no impersonation (Postgres only)', () => {
    expect(cap('recommend', { v: { impersonation: false } }).can).toBe(true);
  });
  test('rationale: lead or superuser; not another PD; impersonation required; Scored or past it', () => {
    expect(cap('write-rationale', { phaseI: 707510005 }).can).toBe(true);
    expect(cap('write-rationale', { phaseI: 707510005, v: { isLead: false, superuser: true } }).can).toBe(true);
    expect(cap('write-rationale', { phaseI: 707510005, v: { isLead: false } })).toMatchObject({ can: false, reason: 'not-lead' });
    expect(cap('write-rationale', { phaseI: 707510005, v: { impersonation: false } })).toMatchObject({ can: false, blockedHere: true });
    expect(cap('write-rationale', { phaseI: null })).toMatchObject({ can: false, reason: 'status' });
    expect(cap('write-rationale', { phaseI: 100000005 })).toMatchObject({ can: false, reason: 'status' });
  });
  test('drop reason: any mapped staff on Not Scored or Recommended Do Not Invite; never on Incomplete', () => {
    expect(cap('record-drop-reason', { phaseI: 100000005, v: { isLead: false } }).can).toBe(true);
    expect(cap('record-drop-reason', { phaseI: 707510006, v: { isLead: false } }).can).toBe(true);
    expect(cap('record-drop-reason', { phaseI: 707510004 })).toMatchObject({ can: false, reason: 'status' });
    expect(cap('record-drop-reason', { phaseI: 100000005, v: { impersonation: false } })).toMatchObject({ can: false, blockedHere: true });
  });
  test('integrity: lead or superuser holding the integrity-screener grant; unknown grant is cannot-tell', () => {
    expect(cap('review-integrity').can).toBe(true);
    expect(cap('review-integrity', { v: { integrityScreener: false } })).toMatchObject({ can: false, reason: 'no-integrity-access' });
    expect(cap('review-integrity', { v: { integrityScreener: null } })).toMatchObject({ can: false, cannotTell: true });
    expect(cap('review-integrity', { v: { isLead: false } })).toMatchObject({ can: false, reason: 'not-lead' });
  });
  test('integrity: an unmapped superuser may not (the service needs a mapped system user)', () => {
    expect(cap('review-integrity', { v: { isLead: false, superuser: true, mapped: false } })).toMatchObject({ can: false, reason: 'not-mapped' });
  });
  test('integrity: a designated rehearsal request is refused here, as the review route does (409)', () => {
    expect(cap('review-integrity', { i: { integrityRehearsal: { status: 'present', value: true } } })).toMatchObject({ can: false, blockedHere: true, reason: 'rehearsal-request' });
    const missing = input(); delete missing.integrityRehearsal;
    expect(j27Capability('review-integrity', { input: missing, standing: deriveJ27Standing(missing.request), viewer: { isLead: true, mapped: true, integrityScreener: true } }))
      .toMatchObject({ can: false, cannotTell: true });
  });
  test('assign-lead is outside the app', () => {
    expect(cap('assign-lead')).toMatchObject({ can: false, reason: 'outside-app' });
  });
});

describe('viewer projection (ask model 1.3; D88)', () => {
  const project = (i, v) => {
    const a = ask(i);
    return a.obligations.map((o) => projectJ27Obligation(o, { input: i, standing: a.standing, viewer: v }));
  };
  const lead = { isLead: true, superuser: false, mapped: true, integrityScreener: false, rationaleFieldReady: true, impersonation: true };
  test('owed by me, counted', () => {
    expect(project(input(), lead)).toEqual([expect.objectContaining({ projection: 'owedByMe', counted: true })]);
  });
  test('a superuser who is not the lead: rationale is canActForOther; recommend is owedByOther; neither counted', () => {
    const su = { ...lead, isLead: false, superuser: true };
    expect(project(input(), su)).toEqual([expect.objectContaining({ projection: 'owedByOther', counted: false })]);
    expect(project(input({ phaseI: 707510005 }), su)).toEqual([expect.objectContaining({ projection: 'canActForOther', counted: false })]);
  });
  test('the lead without integrity access: owedByMeNeedsHelp, not counted', () => {
    const p = project(input({ phaseI: 707510005, rationale: { status: 'present' }, integrity: { status: 'present', latest: { flagged: true, reviewed: false } } }), lead);
    expect(p).toEqual([expect.objectContaining({ key: 'review-integrity', projection: 'owedByMeNeedsHelp', counted: false })]);
  });
  test('a site block outranks a personal limit and is never counted', () => {
    expect(project(input(), { ...lead, rationaleFieldReady: false })).toEqual([expect.objectContaining({ projection: 'blockedHere', counted: false })]);
    expect(project(input(), { ...lead, isLead: false, rationaleFieldReady: false })).toEqual([expect.objectContaining({ projection: 'blockedHere' })]);
  });
  test('no lead: unassigned for everyone, and assign-lead counts in no badge (D88)', () => {
    for (const v of [lead, { ...lead, isLead: false, superuser: true }]) {
      expect(project(input({ lead: false }), v).every((p) => p.projection === 'unassigned' && !p.counted)).toBe(true);
    }
  });
  test('cannot tell is never counted', () => {
    expect(project(input({ history: { status: 'unavailable' } }), lead)).toEqual([expect.objectContaining({ projection: 'owedByMe', counted: false })]);
    expect(project(input({ admission: { status: 'present', value: 'cannot-tell' } }), lead))
      .toEqual([expect.objectContaining({ projection: 'owedByMeNeedsHelp', counted: false })]);
  });
});

describe('band: the meeting’s own rule (deriveBand), never made up', () => {
  const REQ = 'dddddddd-0000-4000-8000-000000000001';
  const LEAD = 'aaaaaaaa-0000-4000-8000-000000000001';
  const row = (over = {}) => ({ akoya_requestid: REQ, _wmkf_programdirector_value: LEAD, akoya_requeststatus: 'Phase I Pending', wmkf_GrantCycle: { wmkf_cyclecode: 'J27' }, ...over });
  const placement = (band, placedAt, reason = band === 'below' ? 682090001 : null) => ({ band, reason, notes: '', placedAt });
  const rec = (recommendation, updatedAt, reason = null) => ({ recommendation, reason, notes: '', updatedAt });
  const compose = (p, r, over) => composeJ27Tier1(row(over), {
    integrity: new Map(), recommendations: r === undefined ? new Map() : r,
    placements: p === undefined ? new Map() : p, dropReasons: new Map(), integrityDetails: new Map(),
  }, { calendar: { status: 'present' } });
  test.each([
    ['no placement, no recommendation', null, null],
    ['no placement, Save for now', null, rec('save', at(12))],
    ['no placement, Triage', null, rec('triage', at(12), 682090003)],
    ['placed Bubble, recommendation after', placement('bubble', at(11)), rec('save', at(12))],
    ['placed Below, recommendation before', placement('below', at(13)), rec('save', at(12))],
    ['placed Above, no recommendation', placement('above', at(11)), null],
  ])('%s', (_label, p, r) => {
    const placements = new Map(p ? [[REQ, p]] : []);
    const recommendations = new Map(r ? [[REQ, new Map([[LEAD, r]])]] : []);
    const ours = compose(placements, recommendations).band;
    const theirs = deriveBand(p && { band: p.band, reason: p.reason, notes: p.notes, placed_at: p.placedAt }, r);
    expect(ours).toEqual({ status: 'present', band: theirs.band, reason: theirs.reason, placed: theirs.placed, recommendationChanged: theirs.recommendationChanged });
  });
  test('a failed placement read is unavailable; so is no placement with a failed recommendation read', () => {
    expect(compose(null).band).toEqual({ status: 'unavailable' });
    expect(compose(new Map(), null).band).toEqual({ status: 'unavailable' });
  });
  test('a placement with a failed recommendation read keeps the band, marker unknown', () => {
    expect(compose(new Map([[REQ, placement('bubble', at(11))]]), null).band).toEqual({ status: 'present', band: 'bubble', reason: null, placed: true, recommendationChanged: null });
  });
  test('only for a request a meeting still places', () => {
    for (const wmkf_phaseistatus of [707510005, 100000005, 707510004, 999]) {
      expect(compose(undefined, undefined, { wmkf_phaseistatus }).band).toEqual({ status: 'absent' });
    }
    expect(compose(undefined, undefined, { wmkf_phaseistatus: 100000004 }).band.status).toBe('present');
  });
  test('the new input keys carry no ids', () => {
    const other = 'aaaaaaaa-0000-4000-8000-000000000009';
    const i = compose(undefined, new Map([[REQ, new Map([[other, rec('triage', at(10), 1)]])]]));
    const json = JSON.stringify({ lead: i.lead, recommendationHistory: i.recommendationHistory, band: i.band, dropReason: i.dropReason, integrityJob: i.integrityJob, admission: i.admission });
    expect(json).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);
    expect(i.recommendationHistory.previousLead).toEqual({ value: 'triage', reason: 1, updatedAt: at(10) });
  });
});

describe('the request page derives the same ask after its merge', () => {
  test('deriveJ27PageStage carries ask, from the merged input', () => {
    const server = input({ phaseI: 707510005, rationale: { status: 'absent' } });
    expect(deriveJ27PageStage(server, {}).ask.headline).toBe('write-rationale');
    // The Overview's rationale read lands: the page's merge clears the obligation.
    expect(deriveJ27PageStage(server, { overview: { rationale: true } }).ask).toMatchObject({ group: 'waiting', waiting: 'chairs' });
  });
});

describe('loadJ27DropReasons: chunks of 25, at most four in flight, a failed chunk marks only its own', () => {
  test('110 requests: five chunks, one failing', async () => {
    const ids = Array.from({ length: 110 }, (_, i) => `eeeeeeee-0000-4000-8000-${String(i).padStart(12, '0')}`);
    let inFlight = 0; let peak = 0;
    findByIds.mockImplementation(async (chunk, { select }) => {
      expect(select).toBe('akoya_requestid,wmkf_declinereason');
      inFlight += 1; peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight -= 1;
      if (chunk.includes(ids[30])) throw new Error('down');
      return { records: chunk.map((id) => ({ akoya_requestid: id.toUpperCase(), wmkf_declinereason: id === ids[0] ? 682090001 : null })) };
    });
    const out = await loadJ27DropReasons([...ids, 'not-a-guid']);
    expect(findByIds).toHaveBeenCalledTimes(5);
    expect(findByIds.mock.calls.every(([chunk]) => chunk.length <= 25)).toBe(true);
    expect(peak).toBeLessThanOrEqual(4);
    expect(out.size).toBe(110);
    expect(out.get(ids[0])).toEqual({ status: 'present', value: 682090001 });
    expect(out.get(ids[1])).toEqual({ status: 'present', value: null });
    expect(out.get(ids[30])).toEqual({ status: 'unavailable' });
    expect(out.get(ids[49])).toEqual({ status: 'unavailable' });
    expect(out.get(ids[50])).toEqual({ status: 'present', value: null });
  });
});
