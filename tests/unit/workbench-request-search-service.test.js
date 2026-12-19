/**
 * @jest-environment node
 */

const searchRequests = jest.fn();
const findByIds = jest.fn();
const queryRequests = jest.fn();
const findByRequestNumber = jest.fn();
const aggregateRequests = jest.fn();
const aggregateLinkedCycles = jest.fn();
const aggregateStatusesByGrantProgram = jest.fn();
const searchDirectoryByName = jest.fn();
const mockQueryAccounts = jest.fn(async () => ({ records: [] }));
jest.mock('../../lib/dataverse/adapters/account', () => ({ queryAccounts: (...a) => mockQueryAccounts(...a) }));
jest.mock('../../lib/services/workbench/program-scope-service.js', () => ({
  resolveWorkbenchProgramScope: jest.fn(async () => ({
    programs: [{ programId: '94cab30b-958f-ee11-8179-000d3a341e8f', name: 'Research' }],
    defaultProgramId: '94cab30b-958f-ee11-8179-000d3a341e8f',
    programId: '94cab30b-958f-ee11-8179-000d3a341e8f',
    programName: 'Research',
  })),
  buildProgramScopeFilter: jest.fn(() => '(_akoya_programid_value eq 8dcab30b-958f-ee11-8179-000d3a341e8f or _akoya_programid_value eq 94cab30b-958f-ee11-8179-000d3a341e8f)'),
}));
jest.mock('../../lib/dataverse/adapters/grant-request.js', () => ({
  searchRequests: (...args) => searchRequests(...args),
  findByIds: (...args) => findByIds(...args),
  queryRequests: (...args) => queryRequests(...args),
  findByRequestNumber: (...args) => findByRequestNumber(...args),
  aggregateRequests: (...args) => aggregateRequests(...args),
  aggregateLinkedCycles: (...args) => aggregateLinkedCycles(...args),
  aggregateStatusesByGrantProgram: (...args) => aggregateStatusesByGrantProgram(...args),
}));
jest.mock('../../lib/dataverse/adapters/contact.js', () => ({
  searchDirectoryByName: (...args) => searchDirectoryByName(...args),
}));

import {
  loadRequestSearchOptions,
  searchWorkbenchRequests,
  REQUEST_SEARCH_MAX_RESULTS,
  REQUEST_SEARCH_OPTIONS_AGGREGATES,
  REQUEST_SEARCH_OUTSIDE_SELECT,
  REQUEST_SEARCH_ORDER,
  REQUEST_SEARCH_PROJECT_LEADER_ORDER,
  REQUEST_SEARCH_SELECT,
} from '../../lib/services/workbench/request-search-service';
import { ServiceHttpError } from '../../lib/services/service-http-error';
import { DynamicsService } from '../../lib/services/dynamics-service';

const EXPAND = 'wmkf_GrantCycle($select=wmkf_cyclecode)';

const RESEARCH_FILTER = '(_akoya_programid_value eq 8dcab30b-958f-ee11-8179-000d3a341e8f or _akoya_programid_value eq 94cab30b-958f-ee11-8179-000d3a341e8f)';
const PROGRAM_IDS = ['8dcab30b-958f-ee11-8179-000d3a341e8f', '94cab30b-958f-ee11-8179-000d3a341e8f'];

const requestRow = (id, over = {}) => ({
  akoya_requestid: id,
  akoya_requestnum: `100${id.slice(-4)}`,
  akoya_title: `Title ${id}`,
  akoya_fiscalyear: 'December 2026',
  wmkf_meetingdate: '2026-12-10',
  wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
  akoya_requeststatus: 'Phase II Pending',
  wmkf_organizationname: 'Example University',
  _wmkf_projectleader_value_formatted: 'Dr. Example',
  _akoya_programid_value: PROGRAM_IDS[1],
  _akoya_programid_value_formatted: 'Medical Research',
  _wmkf_grantprogram_value: PROGRAM_IDS[1],
  _wmkf_grantprogram_value_formatted: 'Research',
  ...over,
});

beforeEach(() => {
  delete process.env.TEST_REQUEST_ISOLATION;
  jest.clearAllMocks();
  aggregateRequests.mockResolvedValue({ results: [] });
  aggregateLinkedCycles.mockResolvedValue([]);
  // The link helpers check the wmkf_grantcycle restriction (covered in grant-cycle-link.test.js).
  jest.spyOn(DynamicsService, 'checkRestriction').mockImplementation(() => {});
  aggregateStatusesByGrantProgram.mockResolvedValue({ results: [] });
  searchDirectoryByName.mockResolvedValue([]);
  searchRequests.mockResolvedValue({ results: [], totalCount: 0 });
  findByIds.mockResolvedValue({ records: [] });
  queryRequests.mockResolvedValue({ records: [], totalCount: 0, hasMore: false });
  findByRequestNumber.mockResolvedValue({ records: [], totalCount: 0, hasMore: false });
});

afterEach(() => { delete process.env.TEST_REQUEST_ISOLATION; });

test('loads grouped live cycles/statuses and sorts them for the filters', async () => {
  aggregateLinkedCycles.mockResolvedValueOnce([
    { cyclecode: 'J26', count: 4 },
    { cyclecode: 'D25', count: 3 },
    { cyclecode: 'D26', count: 2 },
    { cyclecode: 'R16', count: 9 }, // historical linked code: not offered
  ]);
  aggregateStatusesByGrantProgram.mockResolvedValueOnce({
      results: [
        { akoya_requeststatus: 'Phase II Pending' },
        { akoya_requeststatus: 'Active' },
        { akoya_requeststatus: 'Active' },
      ],
    });

  await expect(loadRequestSearchOptions()).resolves.toEqual({
    success: true,
    programs: [{ programId: PROGRAM_IDS[1], name: 'Research' }],
    programId: PROGRAM_IDS[1],
    defaultProgramId: PROGRAM_IDS[1],
    programName: 'Research',
    cycles: [
      { value: 'December 2026', label: 'December 2026' },
      { value: 'June 2026', label: 'June 2026' },
      { value: 'December 2025', label: 'December 2025' },
    ],
    statuses: ['Active', 'Phase II Pending'],
  });
  expect(aggregateLinkedCycles).toHaveBeenCalledWith({ grantProgramIds: [PROGRAM_IDS[1]] });
  expect(aggregateStatusesByGrantProgram).toHaveBeenCalledWith(PROGRAM_IDS[1]);
});

test('Stage 1d: search options include test requests in both modes', async () => {
  process.env.TEST_REQUEST_ISOLATION = 'on';
  await loadRequestSearchOptions();
  expect(aggregateLinkedCycles).toHaveBeenLastCalledWith({ grantProgramIds: [PROGRAM_IDS[1]] });
  expect(aggregateStatusesByGrantProgram).toHaveBeenLastCalledWith(PROGRAM_IDS[1]);
});

test('propagates a rejected guarded aggregate without returning partial options', async () => {
  aggregateStatusesByGrantProgram.mockRejectedValueOnce(new Error('Access denied'));
  await expect(loadRequestSearchOptions()).rejects.toThrow('Access denied');
});

test('propagates incomplete linked-cycle aggregates instead of returning only statuses', async () => {
  aggregateLinkedCycles.mockRejectedValueOnce(new Error('Incomplete cycle options'));
  await expect(loadRequestSearchOptions()).rejects.toThrow('Incomplete cycle options');
});

test.each([
  [{ wmkf_cyclecode: 'J26' }, '2026-06-04', 'June 2026', "wmkf_GrantCycle/wmkf_cyclecode eq 'J26'"],
  // An off-month meeting date is irrelevant: the link decides.
  [{ wmkf_cyclecode: 'D25' }, '2025-03-01', 'December 2025', "wmkf_GrantCycle/wmkf_cyclecode eq 'D25'"],
  // A June meeting date with no link has no cycle.
  [null, '2026-06-04', 'No cycle', "(_wmkf_grantcycle_value eq null or not (startswith(wmkf_GrantCycle/wmkf_cyclecode,'J') or startswith(wmkf_GrantCycle/wmkf_cyclecode,'D')))"],
  // A link to a historical (non-J/D) row is also no cycle, and the No cycle filter finds it.
  [{ wmkf_cyclecode: 'R16' }, '2016-06-02', 'No cycle', "(_wmkf_grantcycle_value eq null or not (startswith(wmkf_GrantCycle/wmkf_cyclecode,'J') or startswith(wmkf_GrantCycle/wmkf_cyclecode,'D')))"],
])('filters and labels by the Grant Cycle link %j even when meeting date and fiscal year disagree', async (link, meetingDate, cycle, filter) => {
  queryRequests.mockResolvedValueOnce({ records: [requestRow('11111111-1111-1111-1111-111111111111', {
    wmkf_GrantCycle: link,
    wmkf_meetingdate: meetingDate,
    akoya_fiscalyear: 'December 2017',
  })], totalCount: 1 });
  const result = await searchWorkbenchRequests({ cycle });
  expect(queryRequests).toHaveBeenCalledWith(expect.objectContaining({ filter: `${RESEARCH_FILTER} and ${filter}`, expand: EXPAND }));
  expect(result.results[0].cycleLabel).toBe(cycle);
});

test.each(['March 2025 (off-cycle)', 'Unclassified (no meeting date)', 'june 2026'])('a retired or non-listed cycle label %p is a 400', async (cycle) => {
  await expect(searchWorkbenchRequests({ cycle })).rejects.toMatchObject({ httpStatus: 400 });
  expect(queryRequests).not.toHaveBeenCalled();
});

test('a cycle label outside the offered list is a 400, never a fiscal-year string match', async () => {
  await expect(searchWorkbenchRequests({ cycle: 'FY2017' })).rejects.toMatchObject({
    name: 'ServiceHttpError', httpStatus: 400, message: 'Select a cycle from the list.',
  });
  expect(queryRequests).not.toHaveBeenCalled();
});

test('results show the applicant AKA, and the formal name when accounts cannot be read (AKA plan, 2026-12-19)', async () => {
  const APPLICANT = '44444444-4444-4444-8444-444444444444';
  const row = requestRow('11111111-1111-1111-1111-111111111111', {
    _akoya_applicantid_value: APPLICANT,
    _akoya_applicantid_value_formatted: 'Regents of the University of California, Los Angeles',
  });
  queryRequests.mockResolvedValue({ records: [row], totalCount: 1 });
  mockQueryAccounts.mockResolvedValueOnce({ records: [{ accountid: APPLICANT, akoya_aka: 'UCLA' }] });
  expect((await searchWorkbenchRequests({ cycle: 'December 2026' })).results[0].institution).toBe('UCLA');

  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockQueryAccounts.mockRejectedValueOnce(new Error('unreadable'));
  expect((await searchWorkbenchRequests({ cycle: 'December 2026' })).results[0].institution)
    .toBe('Regents of the University of California, Los Angeles');
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

test('text search applies escaped server filters, hydrates rows, and preserves relevance order', async () => {
  const first = '11111111-1111-1111-1111-111111111111';
  const second = '22222222-2222-2222-2222-222222222222';
  searchRequests.mockResolvedValue({
    results: [{ objectId: second }, { objectId: first }],
    totalCount: 2,
  });
  findByIds.mockResolvedValue({
    records: [
      requestRow(first, {
        wmkf_organizationname: null,
        _akoya_applicantid_value_formatted: 'Applicant fallback',
        _wmkf_projectleader_value_formatted: null,
        _wmkf_researchleader_value_formatted: 'Research leader fallback',
      }),
      requestRow(second),
    ],
  });

  const body = await searchWorkbenchRequests({
    query: 'regeneration',
    cycle: 'December 2026',
    status: "Director's Review",
    offset: 0,
  });

  expect(searchRequests).toHaveBeenCalledWith('regeneration', {
    top: 100,
    orderby: REQUEST_SEARCH_ORDER,
  });
  expect(findByIds).toHaveBeenCalledWith([second, first], {
    select: REQUEST_SEARCH_SELECT,
    expand: EXPAND,
    top: 2,
    filter: `${RESEARCH_FILTER} and wmkf_GrantCycle/wmkf_cyclecode eq 'D26' and akoya_requeststatus eq 'Director''s Review'`,
  });
  expect(body.results.map((row) => row.requestId)).toEqual([second, first]);
  expect(body.results[1]).toMatchObject({
    institution: 'Applicant fallback',
    projectLeader: 'Research leader fallback',
    cycleCode: 'D26',
  });
  expect(body.unavailableCount).toBe(0);
  expect(body.nextOffset).toBeNull();
});

test('escapes Dataverse Search operators in user text before querying', async () => {
  await searchWorkbenchRequests({ query: 'Smith-Jones / UCLA + C\\C: lab?' });

  expect(searchRequests).toHaveBeenCalledWith('Smith\\-Jones \\/ UCLA \\+ C\\\\C\\: lab\\?', {
    top: 100,
    orderby: REQUEST_SEARCH_ORDER,
  });
});

test('fails before Dataverse when escaping would exceed the legacy 100-character limit', async () => {
  await expect(searchWorkbenchRequests({ query: '-'.repeat(60) })).rejects.toMatchObject({
    httpStatus: 400,
    message: 'Search term has too much punctuation. Shorten it and try again.',
  });
  expect(searchRequests).not.toHaveBeenCalled();
});

test('deduplicates search hits and reports indexed requests that cannot be hydrated', async () => {
  const available = '11111111-1111-1111-1111-111111111111';
  const stale = '22222222-2222-2222-2222-222222222222';
  searchRequests.mockResolvedValue({
    results: [{ objectId: available }, { objectId: available }, { objectId: stale }],
    totalCount: 3,
  });
  findByIds.mockResolvedValue({ records: [requestRow(available)] });

  const body = await searchWorkbenchRequests({ query: 'university' });

  expect(findByIds).toHaveBeenCalledWith([available, stale], {
    select: REQUEST_SEARCH_SELECT,
    expand: EXPAND,
    top: 2,
    filter: RESEARCH_FILTER,
  });
  expect(body.results).toHaveLength(1);
  expect(body.unavailableCount).toBe(1);
  expect(body.hasMore).toBe(false);
});

test('text search hydrates bounded chunks and pages the stable ranked hit set', async () => {
  const ids = Array.from({ length: 84 }, (_, index) => `id-${String(index).padStart(4, '0')}`);
  searchRequests.mockResolvedValue({
    results: ids.map((objectId) => ({ objectId })),
    totalCount: 84,
  });
  findByIds.mockImplementation(async (idChunk) => ({
    records: idChunk.map((id) => requestRow(id)),
  }));

  const body = await searchWorkbenchRequests({ query: 'university', offset: 25 });

  expect(searchRequests).toHaveBeenCalledWith('university', {
    top: 100,
    orderby: REQUEST_SEARCH_ORDER,
  });
  expect(findByIds).toHaveBeenNthCalledWith(1, ids.slice(0, 50), {
    select: REQUEST_SEARCH_SELECT,
    expand: EXPAND,
    top: 50,
    filter: RESEARCH_FILTER,
  });
  expect(findByIds).toHaveBeenNthCalledWith(2, ids.slice(50), {
    select: REQUEST_SEARCH_SELECT,
    expand: EXPAND,
    top: 34,
    filter: RESEARCH_FILTER,
  });
  expect(body).toMatchObject({
    offset: 25,
    returnedCount: 25,
    hasMore: true,
    nextOffset: 50,
    capped: false,
  });
});

test('unions true project-leader name matches ahead of indexed request-text matches', async () => {
  const piRequest = '11111111-1111-1111-1111-111111111111';
  const indexedRequest = '22222222-2222-2222-2222-222222222222';
  const contactId = '33333333-3333-3333-3333-333333333333';
  searchDirectoryByName.mockResolvedValue([{ contactid: contactId, fullname: 'Cynthia Reinhart-King' }]);
  searchRequests.mockResolvedValue({
    results: [{ objectId: indexedRequest }],
    totalCount: 1,
  });
  queryRequests.mockResolvedValue({
    records: [requestRow(piRequest, { _wmkf_projectleader_value_formatted: 'Cynthia Reinhart-King' })],
    totalCount: 1,
    hasMore: false,
  });
  findByIds.mockResolvedValue({ records: [requestRow(indexedRequest)] });

  const body = await searchWorkbenchRequests({
    query: 'Cynthia Reinhart-King',
    cycle: 'June 2020',
    status: 'Closed',
  });

  expect(searchDirectoryByName).toHaveBeenCalledWith('Cynthia Reinhart-King', { top: 26 });
  expect(queryRequests).toHaveBeenCalledWith({
    select: REQUEST_SEARCH_SELECT,
    expand: EXPAND,
    filter: "(_wmkf_projectleader_value eq 33333333-3333-3333-3333-333333333333) and (_akoya_programid_value eq 8dcab30b-958f-ee11-8179-000d3a341e8f or _akoya_programid_value eq 94cab30b-958f-ee11-8179-000d3a341e8f) and wmkf_GrantCycle/wmkf_cyclecode eq 'J20' and akoya_requeststatus eq 'Closed'",
    orderby: REQUEST_SEARCH_PROJECT_LEADER_ORDER,
    top: 100,
  });
  expect(body).toMatchObject({
    totalCount: 2,
    returnedCount: 2,
    hasMore: false,
  });
  expect(body.results.map((row) => row.requestId)).toEqual([piRequest, indexedRequest]);
});

test('deduplicates a project-leader match already present in indexed search results', async () => {
  const requestId = '11111111-1111-1111-1111-111111111111';
  const contactId = '33333333-3333-3333-3333-333333333333';
  searchDirectoryByName.mockResolvedValue([{ contactid: contactId }]);
  searchRequests.mockResolvedValue({ results: [{ objectId: requestId }], totalCount: 1 });
  queryRequests.mockResolvedValue({
    records: [requestRow(requestId)],
    totalCount: 1,
    hasMore: false,
  });
  findByIds.mockResolvedValue({ records: [requestRow(requestId)] });

  const body = await searchWorkbenchRequests({ query: 'Ada Lovelace' });

  expect(body).toMatchObject({ totalCount: 1, returnedCount: 1, hasMore: false });
});

test('paginates the merged PI and indexed result set without duplicates', async () => {
  const contactId = '33333333-3333-3333-3333-333333333333';
  const piRows = Array.from({ length: 3 }, (_, index) => requestRow(
    `10000000-0000-0000-0000-${String(index).padStart(12, '0')}`,
  ));
  const indexedIds = Array.from({ length: 30 }, (_, index) => (
    `20000000-0000-0000-0000-${String(index).padStart(12, '0')}`
  ));
  searchDirectoryByName.mockResolvedValue([{ contactid: contactId }]);
  searchRequests.mockResolvedValue({
    results: indexedIds.map((objectId) => ({ objectId })),
    totalCount: indexedIds.length,
  });
  queryRequests.mockResolvedValue({ records: piRows, totalCount: piRows.length, hasMore: false });
  findByIds.mockImplementation(async (ids) => ({ records: ids.map((id) => requestRow(id)) }));

  const first = await searchWorkbenchRequests({ query: 'Ada', offset: 0 });
  const second = await searchWorkbenchRequests({ query: 'Ada', offset: 25 });

  expect(first.results).toHaveLength(25);
  expect(first.nextOffset).toBe(25);
  expect(second.results).toHaveLength(8);
  expect(second.nextOffset).toBeNull();
  expect(new Set([...first.results, ...second.results].map((row) => row.requestId))).toHaveProperty('size', 33);
});

test('reports a capped result set when the disjoint PI and indexed union exceeds 100', async () => {
  const contactId = '33333333-3333-3333-3333-333333333333';
  const piRows = Array.from({ length: 75 }, (_, index) => requestRow(
    `10000000-0000-0000-0000-${String(index).padStart(12, '0')}`,
  ));
  const indexedIds = Array.from({ length: 50 }, (_, index) => (
    `20000000-0000-0000-0000-${String(index).padStart(12, '0')}`
  ));
  searchDirectoryByName.mockResolvedValue([{ contactid: contactId }]);
  searchRequests.mockResolvedValue({
    results: indexedIds.map((objectId) => ({ objectId })),
    totalCount: indexedIds.length,
  });
  queryRequests.mockResolvedValue({ records: piRows, totalCount: piRows.length, hasMore: false });
  findByIds.mockImplementation(async (ids) => ({ records: ids.map((id) => requestRow(id)) }));

  const fourthPage = await searchWorkbenchRequests({ query: 'Ada', offset: 75 });

  expect(fourthPage).toMatchObject({
    totalCount: 125,
    returnedCount: 25,
    hasMore: false,
    nextOffset: null,
    capped: true,
  });
});

test('deduplicates overlap before deciding whether the merged result set is capped', async () => {
  const contactId = '33333333-3333-3333-3333-333333333333';
  const indexedIds = Array.from({ length: 100 }, (_, index) => (
    `20000000-0000-0000-0000-${String(index).padStart(12, '0')}`
  ));
  const piRows = [
    requestRow(indexedIds[0]),
    requestRow('10000000-0000-0000-0000-000000000001'),
  ];
  searchDirectoryByName.mockResolvedValue([{ contactid: contactId }]);
  searchRequests.mockResolvedValue({
    results: indexedIds.map((objectId) => ({ objectId })),
    totalCount: indexedIds.length,
  });
  queryRequests.mockResolvedValue({ records: piRows, totalCount: piRows.length, hasMore: false });
  findByIds.mockImplementation(async (ids) => ({ records: ids.map((id) => requestRow(id)) }));

  const body = await searchWorkbenchRequests({ query: 'Ada' });

  expect(body).toMatchObject({ totalCount: 101, returnedCount: 25, capped: true });
  expect(body.results[0].requestId).toBe(indexedIds[0]);
  expect(body.results[1].requestId).toBe(piRows[1].akoya_requestid);
});

test('does not report a cap when a PI row overlaps an exact 100-result indexed set', async () => {
  const contactId = '33333333-3333-3333-3333-333333333333';
  const indexedIds = Array.from({ length: 100 }, (_, index) => (
    `20000000-0000-0000-0000-${String(index).padStart(12, '0')}`
  ));
  searchDirectoryByName.mockResolvedValue([{ contactid: contactId }]);
  searchRequests.mockResolvedValue({
    results: indexedIds.map((objectId) => ({ objectId })),
    totalCount: indexedIds.length,
  });
  queryRequests.mockResolvedValue({
    records: [requestRow(indexedIds[0])],
    totalCount: 1,
    hasMore: false,
  });
  findByIds.mockImplementation(async (ids) => ({ records: ids.map((id) => requestRow(id)) }));

  const body = await searchWorkbenchRequests({ query: 'Ada' });

  expect(body).toMatchObject({ totalCount: 100, returnedCount: 25, capped: false });
});

test('discloses when project-leader contact candidates exceed the bounded 25-contact join', async () => {
  const contacts = Array.from({ length: 26 }, (_, index) => ({
    contactid: `30000000-0000-0000-0000-${String(index).padStart(12, '0')}`,
  }));
  searchDirectoryByName.mockResolvedValue(contacts);
  queryRequests.mockResolvedValue({ records: [], totalCount: 0, hasMore: false });

  const body = await searchWorkbenchRequests({ query: 'Smith' });

  expect(searchDirectoryByName).toHaveBeenCalledWith('Smith', { top: 26 });
  const query = queryRequests.mock.calls[0][0];
  expect(query.filter).toContain(contacts[24].contactid);
  expect(query.filter).not.toContain(contacts[25].contactid);
  expect(body).toMatchObject({ totalCount: 0, returnedCount: 0, capped: true });
});

test('uses the hydrated page size when Search returns a negative total count sentinel', async () => {
  const id = '11111111-1111-1111-1111-111111111111';
  searchRequests.mockResolvedValue({ results: [{ objectId: id }], totalCount: -1 });
  findByIds.mockResolvedValue({ records: [requestRow(id)] });

  const body = await searchWorkbenchRequests({ query: 'university' });

  expect(body).toMatchObject({ totalCount: 1, returnedCount: 1, hasMore: false });
});

test('filter-only search stays bounded and reports the 100-result ceiling honestly', async () => {
  const rows = Array.from({ length: 100 }, (_, index) => requestRow(`id-${String(index).padStart(4, '0')}`));
  queryRequests.mockResolvedValue({ records: rows, totalCount: 137, hasMore: true });

  const body = await searchWorkbenchRequests({
    query: '',
    cycle: 'June 2026',
    status: '',
    offset: 25,
  });

  expect(queryRequests).toHaveBeenCalledWith({
    select: REQUEST_SEARCH_SELECT,
    expand: EXPAND,
    filter: "(_akoya_programid_value eq 8dcab30b-958f-ee11-8179-000d3a341e8f or _akoya_programid_value eq 94cab30b-958f-ee11-8179-000d3a341e8f) and wmkf_GrantCycle/wmkf_cyclecode eq 'J26'",
    orderby: 'akoya_requestnum desc',
    top: 100,
  });
  expect(body.results).toHaveLength(25);
  expect(body).toMatchObject({
    totalCount: 137,
    returnedCount: 25,
    hasMore: true,
    nextOffset: 50,
    capped: true,
  });
});

test('refuses the unfiltered complement before any Dataverse read', async () => {
  const error = await searchWorkbenchRequests({ query: '', cycle: '', status: '' }).catch((e) => e);
  expect(error).toBeInstanceOf(ServiceHttpError);
  expect(error.httpStatus).toBe(400);
  expect(searchRequests).not.toHaveBeenCalled();
  expect(queryRequests).not.toHaveBeenCalled();
});


test('excludes stale indexed hits reassigned to another program or missing a program ID', async () => {
  const rows = [
    requestRow('science', { _akoya_programid_value: PROGRAM_IDS[0].toUpperCase() }),
    requestRow('medical'),
    requestRow('directors', { _akoya_programid_value: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', _akoya_programid_value_formatted: "Directors' Directed Grant Program", _wmkf_grantprogram_value: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' }),
    requestRow('missing', { _akoya_programid_value: null, _wmkf_grantprogram_value: null }),
  ];
  searchRequests.mockResolvedValue({ results: rows.map((row) => ({ objectId: row.akoya_requestid })), totalCount: 4 });
  findByIds.mockResolvedValue({ records: rows });
  const body = await searchWorkbenchRequests({ query: 'University' });
  expect(body.results.map((row) => row.requestId)).toEqual(['science', 'medical']);
  expect(body.unavailableCount).toBe(2);
  expect(body.totalCount).toBe(2); // excluded programs never inflate Research totals
});

test('exact request numbers use canonical Research filtering without the text index or contact join', async () => {
  queryRequests.mockResolvedValue({ records: [requestRow('research', { akoya_requestnum: '1002379' })], totalCount: 1 });
  const body = await searchWorkbenchRequests({ query: '1002379', status: 'Closed' });
  expect(queryRequests).toHaveBeenCalledWith(expect.objectContaining({
    filter: `${RESEARCH_FILTER} and akoya_requeststatus eq 'Closed' and akoya_requestnum eq '1002379'`,
  }));
  expect(body.results).toHaveLength(1);
  expect(searchRequests).not.toHaveBeenCalled();
  expect(searchDirectoryByName).not.toHaveBeenCalled();
  expect(findByRequestNumber).not.toHaveBeenCalled();
});

test('exact numeric misses disclose only the outside program and use one bounded fallback read', async () => {
  const requestNumber = '1009999';
  queryRequests.mockResolvedValue({ records: [], totalCount: 0 });
  findByRequestNumber.mockResolvedValue({ records: [{
    akoya_requestid: 'outside-id',
    akoya_requestnum: requestNumber,
    akoya_title: 'Sensitive title',
    _akoya_programid_value: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    _akoya_programid_value_formatted: 'Community Grants',
    _wmkf_grantprogram_value_formatted: 'Legacy label',
  }] });

  const body = await searchWorkbenchRequests({ query: requestNumber });

  expect(queryRequests).toHaveBeenCalledWith(expect.objectContaining({
    filter: `${RESEARCH_FILTER} and akoya_requestnum eq '${requestNumber}'`,
    top: REQUEST_SEARCH_MAX_RESULTS,
  }));
  expect(findByRequestNumber).toHaveBeenCalledWith(requestNumber, {
    select: REQUEST_SEARCH_OUTSIDE_SELECT,
    top: 1,
  });
  expect(body).toMatchObject({
    results: [],
    totalCount: 0,
    outsideProgramRequest: { requestNumber, program: 'Legacy label' },
  });
  expect(JSON.stringify(body)).not.toContain('outside-id');
  expect(JSON.stringify(body)).not.toContain('Sensitive title');
});

test('acknowledges an outside exact request even when Research cycle and status filters are selected', async () => {
  const requestNumber = '1009996';
  queryRequests.mockResolvedValue({ records: [], totalCount: 0 });
  findByRequestNumber.mockResolvedValue({ records: [{
    akoya_requestnum: requestNumber,
    _akoya_programid_value: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    _akoya_programid_value_formatted: 'Community Grants',
  }] });

  const body = await searchWorkbenchRequests({
    query: requestNumber,
    cycle: 'December 2026',
    status: 'Closed',
  });

  expect(queryRequests).toHaveBeenCalledWith(expect.objectContaining({
    filter: `${RESEARCH_FILTER} and wmkf_GrantCycle/wmkf_cyclecode eq 'D26' and akoya_requeststatus eq 'Closed' and akoya_requestnum eq '${requestNumber}'`,
  }));
  expect(body.outsideProgramRequest).toEqual({ requestNumber, program: 'Community Grants' });
  expect(findByRequestNumber).toHaveBeenCalledTimes(1);
});

test.each([
  [{ _akoya_programid_value: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', _wmkf_grantprogram_value_formatted: 'Legacy Program' }, 'Legacy Program'],
  [{ _akoya_programid_value: 'cccccccc-cccc-cccc-cccc-cccccccccccc' }, 'another program'],
])('outside exact lookup uses the legacy or safe fallback program label', async (row, program) => {
  queryRequests.mockResolvedValue({ records: [], totalCount: 0 });
  findByRequestNumber.mockResolvedValue({ records: [{ akoya_requestnum: '1009998', ...row }] });

  await expect(searchWorkbenchRequests({ query: '1009998' })).resolves.toMatchObject({
    outsideProgramRequest: { requestNumber: '1009998', program },
  });
});

test('does not disclose an exact Research request found by the fallback read', async () => {
  queryRequests.mockResolvedValue({ records: [], totalCount: 0 });
  findByRequestNumber.mockResolvedValue({ records: [requestRow('research', { akoya_requestnum: '1009997' })] });

  const body = await searchWorkbenchRequests({ query: '1009997' });

  expect(body.outsideProgramRequest).toBeUndefined();
});


test('reports the broad index ceiling without counting excluded candidates as Research results', async () => {
  const ids = ['research', 'directors'];
  searchRequests.mockResolvedValue({ results: ids.map((objectId) => ({ objectId })), totalCount: 500 });
  findByIds.mockResolvedValue({ records: [requestRow('research')] });
  const result = await searchWorkbenchRequests({ query: 'University' });
  expect(result).toMatchObject({ totalCount: 1, returnedCount: 1, capped: true, hasMore: false });
  expect(searchRequests.mock.calls[0][1]).not.toHaveProperty('filter');
  expect(findByIds.mock.calls[0][1].filter).toBe(RESEARCH_FILTER);
});
