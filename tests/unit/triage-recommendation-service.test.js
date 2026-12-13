/** @jest-environment node */
/**
 * lib/services/workbench/triage-recommendation-service — J27 lead PD triage
 * recommendations (D83 slice 1): Postgres working state, lead PD only.
 */
import { sql } from '@vercel/postgres';
import { getById } from '../../lib/dataverse/adapters/grant-request';
import {
  getTriageRecommendation, saveTriageRecommendation, listLeadRecommendations, listRecommendationsByRequest,
} from '../../lib/services/workbench/triage-recommendation-service';
import { OTHER_TRIAGE_REASON } from '../../shared/config/triageReasons';
import { DATAVERSE_RECORD_NOT_FOUND_CODE } from '../../lib/dataverse/core/errors';
import { TRIAGE_RECOMMENDATION_REASONS, offeredTriageRecommendationReasons } from '../../shared/config/triageRecommendationReasons';
import { SOLID_NOT_SPECTACULAR_TRIAGE_REASON } from '../../shared/config/triageReasons';
import { liveTriageReasonValues } from '../../lib/services/workbench/not-scored-reason-service';

let mockActiveClients = 0;
let mockHttpClientCounts = [];

// Keep the checkout assertion around one-off failures and replacement implementations too.
function mockHttp(implementation) {
  return new Proxy(jest.fn(implementation), {
    apply(fn, receiver, args) {
      mockHttpClientCounts.push(mockActiveClients);
      expect(mockActiveClients).toBe(0);
      return Reflect.apply(fn, receiver, args);
    },
  });
}

afterEach(() => {
  expect(mockActiveClients).toBe(0);
  // The service can catch a dependency failure, including an assertion inside its mock.
  expect(mockHttpClientCounts.every((count) => count === 0)).toBe(true);
  mockHttpClientCounts = [];
});

jest.mock('@vercel/postgres', () => {
  const sql = jest.fn();
  sql.query = jest.fn();
  return { sql, db: { connect: async () => {
    mockActiveClients += 1;
    return { query: sql.query, release() { mockActiveClients -= 1; } };
  } } };
});
jest.mock('../../lib/dataverse/adapters/grant-request', () => ({ getById: mockHttp() }));
// Reset to undefined each test: no live-only reason is offered unless a test says so.
jest.mock('../../lib/services/workbench/not-scored-reason-service', () => ({ liveTriageReasonValues: jest.fn() }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  linkedCycleCode: (row) => row?.cycleCode,
  linkedCycleExpand: () => 'cycle',
}));

const requestId = '11111111-1111-4111-8111-111111111111';
const lead = 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE';
const other = '22222222-2222-4222-8222-222222222222';
const row = { _wmkf_programdirector_value_formatted: 'Alex Lee', akoya_requestid: requestId, cycleCode: 'J27', _wmkf_programdirector_value: lead };
const STANDARD_REASON = 682090001;
const HOST = 'orgd9e66399.crm.dynamics.com';
const originalUrl = process.env.DYNAMICS_URL;
let beforeWrite;

/** The values bound into a tagged-template call. */
const bound = (call) => call.slice(1);
const insertCalls = () => sql.query.mock.calls.filter(([text]) => text.includes('INSERT INTO triage_recommendations'));
const checkedAt = '2026-12-07 01:02:03.123456+00';
let guards;

afterAll(() => {
  if (originalUrl === undefined) delete process.env.DYNAMICS_URL;
  else process.env.DYNAMICS_URL = originalUrl;
});

beforeEach(() => {
  jest.resetAllMocks();
  process.env.DYNAMICS_URL = 'https://OrgD9E66399.crm.dynamics.com/';
  beforeWrite = mockHttp(async () => {});
  getById.mockResolvedValue(row);
  guards = { closing: false, closed_not_scored: false };
  sql.query.mockImplementation(async (text) => {
    if (text.includes('AS checked_at')) return { rows: [{ checked_at: checkedAt, closing: guards.closing }] };
    if (text.includes('AS closed_not_scored')) return { rows: [guards] };
    if (text.includes('INSERT INTO triage_recommendations')) {
      return { rows: [{ recommendation: 'save', reason: null, notes: null, updated_at: '2026-12-02T00:00:00Z' }] };
    }
    return { rows: [] };
  });
  sql.mockImplementation(async (strings) => (strings.join('?').includes('SELECT')
    ? { rows: [{ recommendation: 'save', reason: null, notes: null, updated_at: '2026-12-02T00:00:00Z' }] }
    : { rows: [] }));
});

describe('saveTriageRecommendation', () => {
  test('the lead PD (any case) saves Save for now with no reason or notes', async () => {
    const saved = await saveTriageRecommendation({ beforeWrite, requestId, actor: lead.toLowerCase(), recommendation: 'save' });
    expect(insertCalls()).toHaveLength(1);
    expect(insertCalls()[0][1]).toEqual([HOST, requestId, lead.toLowerCase(), 'save', null, null]);
    expect(beforeWrite).toHaveBeenCalledTimes(1);
    expect(saved).toEqual({ recommendation: 'save', reason: null, notes: '', updatedAt: '2026-12-02T00:00:00Z' });
  });

  test('the lead PD saves Triage with a standard reason; notes are not stored', async () => {
    await saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'triage', reason: STANDARD_REASON, notes: '' });
    expect(insertCalls()[0][1]).toEqual([HOST, requestId, lead.toLowerCase(), 'triage', STANDARD_REASON, null]);
  });

  test('Triage with Other stores the explanation trimmed', async () => {
    await saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: '  Overlaps a funded grant.\n' });
    expect(insertCalls()[0][1]).toEqual([HOST, requestId, lead.toLowerCase(), 'triage', OTHER_TRIAGE_REASON, 'Overlaps a funded grant.']);
  });

  test('Other at exactly the length limit is accepted', async () => {
    await saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'a'.repeat(2000) });
    expect(insertCalls()).toHaveLength(1);
  });

  test.each([
    ['another PD', other],
    ['a missing actor', null],
  ])('refuses %s with 403 and writes nothing', async (_label, actor) => {
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 403 });
    expect(insertCalls()).toHaveLength(0);
  });

  test('a lead reassignment during admission refuses the formerly authorized writer', async () => {
    beforeWrite.mockImplementation(() => getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: other }));
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 409 });
    expect(insertCalls()).toHaveLength(0);
  });

  test('a request with no lead PD refuses everyone with 403', async () => {
    getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: null });
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 403 });
    expect(insertCalls()).toHaveLength(0);
  });

  test.each([
    ['an earlier cycle', { cycleCode: 'D26' }],
    ['no cycle', { cycleCode: null }],
    ['a missing request', { akoya_requestid: null }],
  ])('returns 404 for %s', async (_label, override) => {
    getById.mockResolvedValue({ ...row, ...override });
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 404 });
    expect(insertCalls()).toHaveLength(0);
  });

  test('a Dataverse not-found reads as 404', async () => {
    getById.mockRejectedValue({ serviceName: 'dataverse', status: 404, dataverseCode: DATAVERSE_RECORD_NOT_FOUND_CODE });
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 404 });
  });

  test.each([
    ['an unknown recommendation', { recommendation: 'maybe' }],
    ['Save with a reason', { recommendation: 'save', reason: STANDARD_REASON }],
    ['Save with notes', { recommendation: 'save', notes: 'why' }],
    ['Triage without a reason', { recommendation: 'triage' }],
    ['Triage with an unknown reason', { recommendation: 'triage', reason: 42 }],
    ['Triage with a reason not offered for recommendations', { recommendation: 'triage', reason: 682090003 }],
    ['notes on a standard reason', { recommendation: 'triage', reason: STANDARD_REASON, notes: 'why' }],
    ['blank Other', { recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: '   ' }],
    ['missing Other notes', { recommendation: 'triage', reason: OTHER_TRIAGE_REASON }],
    ['oversize Other', { recommendation: 'triage', reason: OTHER_TRIAGE_REASON, notes: 'a'.repeat(2001) }],
  ])('rejects %s with 400 before any read or write', async (_label, input) => {
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, ...input })).rejects.toMatchObject({ httpStatus: 400 });
    expect(getById).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
    expect(beforeWrite).not.toHaveBeenCalled();
  });

  test('requires beforeWrite', async () => {
    await expect(saveTriageRecommendation({ requestId, actor: lead, recommendation: 'save' })).rejects.toThrow(TypeError);
    expect(sql).not.toHaveBeenCalled();
  });

  test('phase admission precedes the pre-check, second read, and upsert', async () => {
    await saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' });
    const queryOrder = (text) => sql.query.mock.invocationCallOrder[sql.query.mock.calls.findIndex(([q]) => q.includes(text))];
    expect(beforeWrite.mock.invocationCallOrder[0]).toBeLessThan(queryOrder('AS checked_at'));
    expect(queryOrder('AS checked_at')).toBeLessThan(getById.mock.invocationCallOrder[1]);
    expect(getById.mock.invocationCallOrder[1]).toBeLessThan(queryOrder('INSERT INTO triage_recommendations'));
  });

  test('the pre-check refuses a live manifest attempt or legacy placement claim before the second read', async () => {
    guards.closing = true;
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' }))
      .rejects.toMatchObject({ httpStatus: 409 });
    expect(getById).toHaveBeenCalledTimes(1);
    expect(insertCalls()).toHaveLength(0);
    const [query] = sql.query.mock.calls[0];
    expect(query).toContain('triage_close_items');
    expect(query).toContain('triage_placements');
    expect(query).toMatch(/closing_at >= statement_timestamp\(\) - INTERVAL '5 minutes'/);
  });

  test.each(['closing', 'closed_not_scored'])('the locked recheck catches %s during the second read', async (guard) => {
    getById.mockResolvedValueOnce(row).mockImplementationOnce(async () => {
      guards[guard] = true;
      return row;
    });
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' }))
      .rejects.toMatchObject({ httpStatus: 409 });
    expect(insertCalls()).toHaveLength(0);
    const [text, params] = sql.query.mock.calls.find(([q]) => q.includes('AS closed_not_scored'));
    expect(text).toMatch(/settled_at >= \$3::timestamptz/);
    expect(params).toEqual([HOST, requestId, checkedAt]);
  });

  test('a throwing beforeWrite prevents the write', async () => {
    beforeWrite.mockRejectedValue(Object.assign(new Error('Staff rationale is unavailable.'), { httpStatus: 404 }));
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 404 });
    expect(insertCalls()).toHaveLength(0);
  });

  test('a non-lead is refused before beforeWrite runs', async () => {
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: other, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 403 });
    expect(beforeWrite).not.toHaveBeenCalled();
  });

  test('the upsert keys and conflicts on target_host', async () => {
    await saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' });
    const text = insertCalls()[0][0].replace(/\s+/g, ' ');
    expect(text).toMatch(/INSERT INTO triage_recommendations \(\s*target_host, request_id, pd_systemuser_id/);
    expect(text).toMatch(/ON CONFLICT \(target_host, request_id, pd_systemuser_id\)/);
    expect(text).toContain('statement_timestamp()');
    expect(text).toContain("placed_at + INTERVAL '1 millisecond'");
    expect(text).not.toMatch(/\bnow\(/i);
  });

  test.each([undefined, '', 'not a url'])('DYNAMICS_URL %p makes saves 503 without a write', async (url) => {
    if (url === undefined) delete process.env.DYNAMICS_URL; else process.env.DYNAMICS_URL = url;
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' }))
      .rejects.toMatchObject({ httpStatus: 503, message: 'Recommendations are unavailable.' });
    expect(beforeWrite).not.toHaveBeenCalled();
    expect(sql).not.toHaveBeenCalled();
  });

  test('the reasons offered are the five recommendation reasons, ending with Other, until Solid not spectacular is live', () => {
    expect(offeredTriageRecommendationReasons(new Set())).toHaveLength(5);
    expect(offeredTriageRecommendationReasons(undefined)).toHaveLength(5);
    expect(TRIAGE_RECOMMENDATION_REASONS.at(-1).value).toBe(OTHER_TRIAGE_REASON);
    const live = offeredTriageRecommendationReasons(new Set([SOLID_NOT_SPECTACULAR_TRIAGE_REASON]));
    expect(live.map((option) => option.label)).toEqual([
      'Too applied or translational', 'Limited impact or incremental', 'Unclear basic science question', 'Feasibility', 'Solid not spectacular', 'Other',
    ]);
  });
  test('Solid not spectacular is refused until Dataverse has it, then saved without an explanation', async () => {
    const save = () => saveTriageRecommendation({ requestId, actor: lead.toLowerCase(), recommendation: 'triage', reason: SOLID_NOT_SPECTACULAR_TRIAGE_REASON, beforeWrite });
    await expect(save()).rejects.toMatchObject({ httpStatus: 400 });
    expect(beforeWrite).not.toHaveBeenCalled();
    liveTriageReasonValues.mockResolvedValue(new Set([SOLID_NOT_SPECTACULAR_TRIAGE_REASON]));
    await expect(save()).resolves.toBeTruthy();
    expect(beforeWrite).toHaveBeenCalled();
  });
});

describe('getTriageRecommendation', () => {
  test('the lead PD can recommend and reads the lead row', async () => {
    const result = await getTriageRecommendation({ requestId, actor: lead.toLowerCase() });
    expect(result).toMatchObject({ hasLeadPd: true, viewerIsLead: true, leadName: 'Alex Lee', canRecommend: true, notesMaxLength: 2000, reasons: offeredTriageRecommendationReasons(new Set()) });
    expect(result.recommendation).toMatchObject({ recommendation: 'save' });
    expect(bound(sql.mock.calls[0])).toEqual([HOST, requestId, lead.toLowerCase()]);
  });

  test('another PD or a null actor reads the lead recommendation but cannot recommend', async () => {
    expect(await getTriageRecommendation({ requestId, actor: other })).toMatchObject({ canRecommend: false, viewerIsLead: false, leadName: 'Alex Lee', recommendation: { recommendation: 'save' } });
    expect(await getTriageRecommendation({ requestId, actor: null })).toMatchObject({ canRecommend: false });
  });

  test('no lead PD: nothing to read', async () => {
    getById.mockResolvedValue({ ...row, _wmkf_programdirector_value: null });
    expect(await getTriageRecommendation({ requestId, actor: lead })).toMatchObject({ hasLeadPd: false, viewerIsLead: false, leadName: null, canRecommend: false, recommendation: null });
    expect(sql).not.toHaveBeenCalled();
  });

  test('reads and batch reads 503 without DYNAMICS_URL', async () => {
    delete process.env.DYNAMICS_URL;
    await expect(getTriageRecommendation({ requestId, actor: lead })).rejects.toMatchObject({ httpStatus: 503 });
    await expect(listRecommendationsByRequest([requestId])).rejects.toMatchObject({ httpStatus: 503 });
    await expect(listLeadRecommendations([{ requestId, leadPdId: lead }])).rejects.toMatchObject({ httpStatus: 503 });
    expect(sql).not.toHaveBeenCalled();
    expect(sql.query).not.toHaveBeenCalled();
  });

  test('a non-J27 request is 404', async () => {
    getById.mockResolvedValue({ ...row, cycleCode: 'D26' });
    await expect(getTriageRecommendation({ requestId, actor: lead })).rejects.toMatchObject({ httpStatus: 404 });
  });
});

describe('batch reads', () => {
  test('listRecommendationsByRequest groups by request then PD, lower-casing ids, in one query', async () => {
    const reqUpper = requestId.toUpperCase();
    const second = '33333333-3333-4333-8333-333333333333';
    sql.query.mockResolvedValue({ rows: [
      { request_id: reqUpper, pd_systemuser_id: lead, recommendation: 'triage', reason: String(STANDARD_REASON), notes: null, updated_at: 't1' },
      { request_id: requestId, pd_systemuser_id: other, recommendation: 'save', reason: null, notes: null, updated_at: 't2' },
      { request_id: second, pd_systemuser_id: lead, recommendation: 'save', reason: null, notes: null, updated_at: 't3' },
    ] });
    const result = await listRecommendationsByRequest([reqUpper, requestId, second, null]);
    expect(sql.query).toHaveBeenCalledTimes(1);
    expect(sql.query.mock.calls[0][1]).toEqual([[requestId, second], HOST]);
    expect(sql.query.mock.calls[0][0]).toMatch(/target_host = \$2/);
    expect([...result.keys()]).toEqual([requestId, second]);
    expect(result.get(requestId).get(lead.toLowerCase())).toEqual({ recommendation: 'triage', reason: STANDARD_REASON, notes: '', updatedAt: 't1' });
    expect(result.get(requestId).get(other).recommendation).toBe('save');
    expect(result.get(second).size).toBe(1);
  });

  test('listRecommendationsByRequest with no ids skips the query', async () => {
    expect((await listRecommendationsByRequest([])).size).toBe(0);
    expect(sql.query).not.toHaveBeenCalled();
  });

  test('listLeadRecommendations pairs request and lead ids, lower-cased, skipping rows without a lead', async () => {
    sql.query.mockResolvedValue({ rows: [{ request_id: requestId.toUpperCase(), recommendation: 'save', reason: null, notes: null, updated_at: 't' }] });
    const result = await listLeadRecommendations([
      { requestId: requestId.toUpperCase(), leadPdId: lead }, { requestId: other, leadPdId: null },
    ]);
    expect(sql.query.mock.calls[0][1]).toEqual([[requestId], [lead.toLowerCase()], HOST]);
    expect(sql.query.mock.calls[0][0]).toMatch(/r\.target_host = \$3/);
    expect(result.get(requestId)).toMatchObject({ recommendation: 'save' });
  });
});

describe('after a recorded decision', () => {
  test('Scored and unset stay open; Not Scored, a Chairs recommendation or an unmapped status close the block', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: 100000004 });
    expect(await getTriageRecommendation({ requestId, actor: lead })).toMatchObject({ canRecommend: true, decided: null });
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: 100000005 });
    expect(await getTriageRecommendation({ requestId, actor: lead })).toMatchObject({ canRecommend: false, viewerIsLead: true, decided: 'Not Scored' });
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: 707510005 });
    expect((await getTriageRecommendation({ requestId, actor: lead })).canRecommend).toBe(false);
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: 123 });
    expect(await getTriageRecommendation({ requestId, actor: lead })).toMatchObject({ canRecommend: false, decided: 'Decision recorded' });
  });

  test('a save after Not Scored is refused (409) without a write', async () => {
    getById.mockResolvedValue({ ...row, wmkf_phaseistatus: 100000005 });
    await expect(saveTriageRecommendation({ beforeWrite, requestId, actor: lead, recommendation: 'save' })).rejects.toMatchObject({ httpStatus: 409 });
    expect(insertCalls()).toHaveLength(0);
    expect(beforeWrite).not.toHaveBeenCalled();
  });
});
