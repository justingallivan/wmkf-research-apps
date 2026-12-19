/**
 * Proposal list link lifecycle — who may receive a list, expiry from the
 * Board meeting date, frozen items, marks, rebuild, and revoke
 * (docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md).
 *
 * @jest-environment node
 */
const mockFindByIds = jest.fn();
jest.mock('../../lib/dataverse/adapters/grant-request.js', () => ({
  ...jest.requireActual('../../lib/dataverse/adapters/grant-request.js'),
  findByIds: (...args) => mockFindByIds(...args),
}));
// The real expand checks the request-scoped Dynamics restriction context.
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle.js', () => ({
  ...jest.requireActual('../../lib/dataverse/adapters/operations-grant-cycle.js'),
  linkedCycleExpand: () => 'wmkf_GrantCycle($select=wmkf_cyclecode)',
}),
);
import { hashToken } from '../../lib/services/external-token';
import {
  computeProposalListExpiry,
  createProposalList,
  getAdvisorPicks,
  getAdvisorPickCollation,
  getAdvisorEmailOverview,
  getProposalListDetail,
  readPickedRequests,
  getProposalListOverview,
  rebuildProposalList,
  revokeProposalList,
  setAdvisorPick,
  setProposalListMarks,
} from '../../lib/services/proposal-lists/list-link-service';

const ACTOR = { systemUserId: '99999999-9999-4999-8999-999999999999', name: 'Staff Person', email: 'Staff@Example.org' };
const REQ_A = '11111111-1111-4111-8111-111111111111';
const REQ_B = '22222222-2222-4222-8222-222222222222';
const REQ_C = '33333333-3333-4333-8333-333333333333';
const LINK_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOW = new Date('2026-12-08T18:00:00Z');

let originalBase;
beforeAll(() => {
  originalBase = process.env.NEXTAUTH_URL;
  process.env.NEXTAUTH_URL = 'https://apps.example.org';
});
afterAll(() => {
  if (originalBase === undefined) delete process.env.NEXTAUTH_URL;
  else process.env.NEXTAUTH_URL = originalBase;
});

function snapshotItem(requestId, number, institution = 'Caltech') {
  return { requestId, requestNumber: number, title: `Proposal ${number}`, institution, projectLeader: 'P. Leader', section: 'Physics' };
}

function makeDeps(overrides = {}) {
  const rows = new Map();
  const items = new Map();
  const picks = new Set(); // `${requestId}:${rosterId}`
  const store = {
    listLiveLinks: jest.fn(async () => [...rows.values()].filter((row) => !row.revoked_at)),
    getLinkById: jest.fn(async (id) => rows.get(id) || null),
    listItems: jest.fn(async (id) => items.get(id) || []),
    insertLinkWithItems: jest.fn(async (link, linkItems) => {
      const row = {
        id: link.id, cycle_code: link.cycleCode, list_kind: link.listKind, recipient_name: link.recipientName,
        recipient_email: link.recipientEmail, recipient_source: link.recipientSource, token_digest: link.tokenDigest,
        token_ciphertext: link.tokenCiphertext, expires_at: link.expiresAt, created_at: NOW, revoked_at: null,
      };
      rows.set(link.id, row);
      items.set(link.id, linkItems.map((i) => ({
        request_id: i.requestId, request_number: i.requestNumber, title: i.title, institution: i.institution,
        project_leader: i.projectLeader, section: i.section, highlighted: i.highlighted, own_institution: i.ownInstitution,
      })));
      return row;
    }),
    // Like the real store: marks on listed proposals are read at replacement
    // time; only a proposal new to the list takes the caller's highlight.
    replaceItems: jest.fn(async (id, snapshot) => {
      const before = new Map((items.get(id) || []).map((i) => [i.request_id, i]));
      items.set(id, snapshot.map((i) => ({
        request_id: i.requestId, request_number: i.requestNumber, title: i.title, institution: i.institution,
        project_leader: i.projectLeader, section: i.section,
        highlighted: before.has(i.requestId) ? before.get(i.requestId).highlighted === true : i.highlighted === true,
        own_institution: before.get(i.requestId)?.own_institution === true,
      })));
      return true;
    }),
    listAllPicks: jest.fn(async () => [...picks]
      .map((key) => key.split(':'))
      .map(([requestId, roster]) => ({ requestId, rosterId: Number(roster), pickedBy: ACTOR.systemUserId, pickedAt: NOW }))),
    listPicksForRequest: jest.fn(async (requestId) => [...picks]
      .map((key) => key.split(':')).filter(([request]) => request === requestId)
      .map(([, roster]) => ({ rosterId: Number(roster), pickedBy: ACTOR.systemUserId, pickedAt: NOW }))),
    listPicksForRequests: jest.fn(async (requestIds) => [...picks]
      .map((key) => key.split(':'))
      .filter(([request]) => requestIds.includes(request))
      .map(([requestId, roster]) => ({ requestId, rosterId: Number(roster) }))),
    setPick: jest.fn(async (requestId, rosterId, picked) => {
      if (picked) picks.add(`${requestId}:${rosterId}`); else picks.delete(`${requestId}:${rosterId}`);
    }),
    setMarks: jest.fn(async () => true),
    revokeLink: jest.fn(async (id) => {
      const row = rows.get(id);
      if (!row || row.revoked_at) return null;
      row.revoked_at = NOW;
      return row;
    }),
  };
  let n = 0;
  return {
    rows,
    items,
    picks,
    deps: {
      schemaReady: () => true,
      getBoardDates: jest.fn(async () => ({ wmkf_cyclecode: 'J27', wmkf_meetingdate: '2027-06-09T00:00:00Z' })),
      getDirectory: jest.fn(async () => ({
        staff: [{ kind: 'staff', name: 'Staff Person', systemUserId: ACTOR.systemUserId.toUpperCase() }],
        external: [
          { kind: 'roster', rosterId: 7, name: 'Board Member', email: 'board@example.org', roleType: 'Board', affiliation: 'Caltech', advisorPicksHeld: false },
          { kind: 'roster', rosterId: 8, name: 'No Email', email: null, roleType: 'Board', affiliation: null, advisorPicksHeld: false },
          { kind: 'roster', rosterId: 9, name: 'A Consultant', email: 'consultant@example.org', roleType: 'Consultant', affiliation: null, advisorPicksHeld: false },
          { kind: 'roster', rosterId: 10, name: 'Busy Trustee', email: 'trustee@example.org', roleType: 'Board', affiliation: null, advisorPicksHeld: true },
          { kind: 'roster', rosterId: 11, name: 'Staff Expert', email: null, roleType: 'Research Program Staff', affiliation: null, advisorPicksHeld: false },
        ],
      })),
      loadSnapshot: jest.fn(async () => [snapshotItem(REQ_A, '1001'), snapshotItem(REQ_B, '1002', 'MIT')]),
      previewReadOnly: () => false,
      // REQ_A and REQ_B are Scored (J27); REQ_C is a J27 request not yet scored.
      readRequest: jest.fn(async (id) => ({
        [REQ_A]: { akoya_requestid: REQ_A, wmkf_phaseistatus: 100000004, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } },
        [REQ_B]: { akoya_requestid: REQ_B, wmkf_phaseistatus: 707510005, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } },
        [REQ_C]: { akoya_requestid: REQ_C, wmkf_phaseistatus: null, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' } },
      })[id] || null),
      store,
      mint: jest.fn(async () => ({ jwt: `jwt-${++n}`, jti: `jti-${n}`, hash: hashToken(`jwt-${n}`) })),
      seal: (value) => `sealed:${value}`,
      unseal: (value) => value.replace(/^sealed:/, ''),
      now: () => NOW,
      randomUUID: jest.fn().mockReturnValueOnce('subject-1').mockReturnValue(LINK_ID),
      ...overrides,
    },
  };
}

describe('computeProposalListExpiry', () => {
  test('ends after the Board meeting day in Pacific time, never during it', () => {
    const expiry = computeProposalListExpiry('2027-06-09T00:00:00Z');
    // 11:59 pm Pacific daylight time on the meeting day is 06:59 UTC the next day.
    expect(expiry.getTime()).toBeGreaterThan(Date.parse('2027-06-10T06:59:00Z'));
    expect(expiry.toISOString()).toBe('2027-06-10T08:00:00.000Z');
  });
  test('no date gives no expiry', () => {
    expect(computeProposalListExpiry(null)).toBeNull();
    expect(computeProposalListExpiry('June 9')).toBeNull();
  });
});

describe('createProposalList', () => {
  test('creates a Board member’s link with every proposal frozen onto it', async () => {
    const { deps, items } = makeDeps();
    const { link } = await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    expect(link.recipientEmail).toBe('board@example.org');
    expect(link.url).toBe('https://apps.example.org/external/proposal-list/jwt-1');
    expect(link.expiresAt).toBe('2027-06-10T08:00:00.000Z');
    expect(items.get(LINK_ID).map((i) => i.request_number)).toEqual(['1001', '1002']);
    const stored = deps.store.insertLinkWithItems.mock.calls[0][0];
    expect(stored.tokenCiphertext).not.toBe('jwt-1');
    expect(stored.recipientSource).toBe('expertise_roster:7');
    expect(stored.createdBy).toBe(ACTOR.systemUserId);
  });

  test('suggests the own-institution mark only for the recipient’s institution', async () => {
    const { deps, items } = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    expect(items.get(LINK_ID).map((i) => [i.request_number, i.own_institution])).toEqual([['1001', true], ['1002', false]]);
  });

  test('the token outlives the row, so the row’s expiry is the one enforced', async () => {
    const { deps } = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    const minted = deps.mint.mock.calls[0][0];
    expect(minted.audience).toBe('proposal-list');
    expect(minted.expiresAt.getTime()).toBeGreaterThan(Date.parse('2027-06-10T08:00:00Z'));
  });

  test.each([
    [9, 'a consultant on the roster'],
    [8, 'a Board member with no email address'],
    [404, 'someone not on the roster'],
  ])('refuses roster id %p (%s)', async (rosterId) => {
    const { deps } = makeDeps();
    await expect(createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId, actor: ACTOR }, deps))
      .rejects.toMatchObject({ httpStatus: 409 });
    expect(deps.store.insertLinkWithItems).not.toHaveBeenCalled();
  });

  test('a test list goes to the signed-in staff member even when a Board member is named', async () => {
    const { deps } = makeDeps();
    const { link } = await createProposalList({ cycleCode: 'J27', listKind: 'test', rosterId: 7, actor: ACTOR }, deps);
    expect(link.recipientEmail).toBe('staff@example.org');
    expect(deps.getDirectory).not.toHaveBeenCalled();
    expect(deps.loadSnapshot).toHaveBeenCalledWith({ cycleCode: 'J27', listKind: 'test' });
  });

  test('refuses when the cycle has no Board meeting date', async () => {
    const { deps } = makeDeps({ getBoardDates: jest.fn(async () => ({ wmkf_cyclecode: 'J27', wmkf_meetingdate: null })) });
    await expect(createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps))
      .rejects.toMatchObject({ code: 'proposal_list_meeting_date_missing' });
    expect(deps.mint).not.toHaveBeenCalled();
  });

  test('refuses when the Board meeting has passed', async () => {
    const { deps } = makeDeps({ getBoardDates: jest.fn(async () => ({ wmkf_meetingdate: '2026-06-10T00:00:00Z' })) });
    await expect(createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps))
      .rejects.toMatchObject({ code: 'proposal_list_meeting_date_passed' });
  });

  test('refuses an empty cycle, a second list for the same person, a staff account with no Dynamics identity, and the flag off', async () => {
    const empty = makeDeps({ loadSnapshot: jest.fn(async () => []) });
    await expect(createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, empty.deps))
      .rejects.toMatchObject({ code: 'proposal_list_empty' });

    const duplicate = makeDeps();
    duplicate.deps.store.insertLinkWithItems.mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, duplicate.deps))
      .rejects.toMatchObject({ code: 'proposal_list_already_exists' });

    await expect(createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: { ...ACTOR, systemUserId: null } }, makeDeps().deps))
      .rejects.toMatchObject({ httpStatus: 403 });

    const off = makeDeps({ schemaReady: () => false });
    await expect(createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, off.deps))
      .rejects.toMatchObject({ httpStatus: 503 });
    expect(off.deps.getDirectory).not.toHaveBeenCalled();
  });
});

describe('marks, rebuild, revoke, overview', () => {
  async function withList() {
    const made = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, made.deps);
    return made;
  }

  test('marks are refused for a proposal that is not on this list', async () => {
    const { deps } = await withList();
    // REQ_C is a well-formed id that exists nowhere on this link.
    await expect(setProposalListMarks({ linkId: LINK_ID, highlightedRequestIds: [REQ_A, REQ_C], ownInstitutionRequestIds: [], actor: ACTOR }, deps))
      .rejects.toMatchObject({ code: 'proposal_list_marks_not_on_list' });
    expect(deps.store.setMarks).not.toHaveBeenCalled();
  });

  test('marks for listed proposals are saved', async () => {
    const { deps } = await withList();
    await setProposalListMarks({ linkId: LINK_ID, highlightedRequestIds: [REQ_A.toUpperCase()], ownInstitutionRequestIds: [REQ_B], actor: ACTOR }, deps);
    expect(deps.store.setMarks).toHaveBeenCalledWith(LINK_ID, { highlightedRequestIds: [REQ_A], ownInstitutionRequestIds: [REQ_B] });
  });

  test('marks reject input that is not a list of ids', async () => {
    const { deps } = await withList();
    await expect(setProposalListMarks({ linkId: LINK_ID, highlightedRequestIds: 'all', ownInstitutionRequestIds: [], actor: ACTOR }, deps))
      .rejects.toMatchObject({ httpStatus: 400 });
  });

  test('rebuild keeps the link and the marks on proposals still listed, and adds new ones unmarked', async () => {
    const { deps, items } = await withList();
    items.get(LINK_ID)[1].highlighted = true; // REQ_B highlighted by staff
    deps.loadSnapshot.mockResolvedValue([snapshotItem(REQ_B, '1002', 'MIT'), snapshotItem(REQ_C, '1003', 'UCLA')]);
    const { link, items: after } = await rebuildProposalList({ linkId: LINK_ID, actor: ACTOR }, deps);
    expect(link.url).toBe('https://apps.example.org/external/proposal-list/jwt-1');
    expect(after.map((i) => [i.requestNumber, i.highlighted])).toEqual([['1002', true], ['1003', false]]);
    expect(deps.mint).toHaveBeenCalledTimes(1);
  });

  test('marks saved while the cycle is being re-read survive the rebuild', async () => {
    const { deps, items } = await withList();
    // Another staff member highlights REQ_A during the slow snapshot read.
    deps.loadSnapshot.mockImplementation(async () => {
      items.get(LINK_ID)[0].highlighted = true;
      return [snapshotItem(REQ_A, '1001'), snapshotItem(REQ_B, '1002', 'MIT')];
    });
    const { items: after } = await rebuildProposalList({ linkId: LINK_ID, actor: ACTOR }, deps);
    expect(after.find((i) => i.requestNumber === '1001').highlighted).toBe(true);
    // The service supplies only pick highlights; the store keeps listed proposals' marks.
    expect(deps.store.replaceItems.mock.calls[0][1].every((i) => !('ownInstitution' in i))).toBe(true);
  });

  test('revoke switches the link off once; a second revoke is a 404', async () => {
    const { deps } = await withList();
    expect(await revokeProposalList({ linkId: LINK_ID, actor: ACTOR }, deps)).toEqual({ revoked: true, id: LINK_ID });
    expect(deps.store.revokeLink).toHaveBeenCalledWith(LINK_ID, ACTOR.systemUserId);
    await expect(revokeProposalList({ linkId: LINK_ID, actor: ACTOR }, deps)).rejects.toMatchObject({ httpStatus: 404 });
  });

  test('overview offers only Board members and never returns the digest or sealed token', async () => {
    const { deps } = await withList();
    const overview = await getProposalListOverview({ cycleCode: 'J27', listKind: 'ordinary', actor: ACTOR }, deps);
    expect(overview.recipients.map((r) => r.name)).toEqual(['Board Member', 'No Email', 'Busy Trustee']);
    expect(overview.sectionSource.placeholder).toBe(false);
    expect(overview.links).toHaveLength(1);
    expect(JSON.stringify(overview)).not.toMatch(/sealed:|token_digest|token_ciphertext/);
  });
});

describe('advisor picks', () => {
  test('a tick never highlights the ticked Board member’s new list', async () => {
    const { deps, items } = makeDeps();
    await setAdvisorPick({ requestId: REQ_B, rosterId: 7, picked: true, actor: ACTOR }, deps);
    const { link } = await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    expect(items.get(LINK_ID).map((i) => [i.request_number, i.highlighted])).toEqual([['1001', false], ['1002', false]]);
    expect(link.highlightedCount).toBe(0);
  });

  test('a tick never highlights a test list', async () => {
    const { deps, items } = makeDeps();
    await setAdvisorPick({ requestId: REQ_A, rosterId: 8, picked: true, actor: ACTOR }, deps);
    await createProposalList({ cycleCode: 'J27', listKind: 'test', actor: ACTOR }, deps);
    expect(items.get(LINK_ID).map((i) => [i.request_number, i.highlighted])).toEqual([['1001', false], ['1002', false]]);
  });

  test('rebuild adds a ticked proposal unhighlighted and keeps marks on listed ones', async () => {
    const { deps, items } = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    items.get(LINK_ID).find((i) => i.request_id === REQ_B).highlighted = true;
    // Ticked after the list was made: REQ_C is new to the list.
    await deps.store.setPick(REQ_C, 7, true);
    deps.loadSnapshot.mockResolvedValue([snapshotItem(REQ_B, '1002', 'MIT'), snapshotItem(REQ_C, '1003', 'UCLA')]);
    const { items: after } = await rebuildProposalList({ linkId: LINK_ID, actor: ACTOR }, deps);
    expect(after.map((i) => [i.requestNumber, i.highlighted])).toEqual([['1002', true], ['1003', false]]);
    expect(items.get(LINK_ID)).toHaveLength(2);
  });

  test('reads the offered Board members and consultants with who ticked them and when', async () => {
    const { deps } = makeDeps();
    await setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: true, actor: ACTOR }, deps);
    const asked = { pickedBy: 'Staff Person', pickedAt: NOW.toISOString(), email: null };
    const none = { pickedBy: null, pickedAt: null, email: null };
    expect(await getAdvisorPicks({ requestId: REQ_A.toUpperCase() }, deps)).toEqual({
      scored: true,
      readOnly: false,
      emailStatusUnavailable: false,
      advisors: [
        { rosterId: 7, name: 'Board Member', roleType: 'Board', picked: true, ...asked },
        { rosterId: 8, name: 'No Email', roleType: 'Board', picked: false, ...none },
        { rosterId: 9, name: 'A Consultant', roleType: 'Consultant', picked: false, ...none },
      ],
    });
  });

  test('with a staff identity each ticked name carries its email status, read for this request only', async () => {
    const sentLink = { id: 'l1', list_kind: 'ordinary', roster_id: 7, request_id: REQ_A, picked_at: NOW, expires_at: computeProposalListExpiry('2027-06-09'),
      pick_live: true, last_sent_at: new Date('2026-12-07T00:00:00Z'), has_items: true };
    const { deps } = makeDeps({
      isolationOn: () => false,
      getCsoSystemUserId: jest.fn(async () => null),
      emailState: jest.fn(),
      readRequests: jest.fn(),
      requestLinkState: jest.fn(async () => [sentLink]),
      now: () => NOW,
    });
    await setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: true, actor: ACTOR }, deps);
    await setAdvisorPick({ requestId: REQ_A, rosterId: 8, picked: true, actor: ACTOR }, deps);
    const result = await getAdvisorPicks({ requestId: REQ_A, actor: ACTOR }, deps);
    const byName = Object.fromEntries(result.advisors.map((a) => [a.name, a.email]));
    expect(byName['Board Member']).toEqual({ kind: 'ordinary', status: 'sent', sentAt: '2026-12-07T00:00:00.000Z', noEmail: false });
    expect(byName['No Email']).toEqual({ kind: 'ordinary', status: 'new', sentAt: null, noEmail: true });
    expect(byName['A Consultant']).toBeNull();
    expect(result.emailStatusUnavailable).toBe(false);
    // No whole-cycle read: not every tick, not every ticked request, not the CSO setting.
    expect(deps.requestLinkState).toHaveBeenLastCalledWith({ cycleCode: 'J27', ownerStaff: ACTOR.systemUserId.toLowerCase(), requestId: REQ_A });
    expect(deps.emailState).not.toHaveBeenCalled();
    expect(deps.readRequests).not.toHaveBeenCalled();
    expect(deps.getCsoSystemUserId).not.toHaveBeenCalled();
  });

  test('a request with no ticks reads no email state at all', async () => {
    const { deps } = makeDeps({ requestLinkState: jest.fn(), now: () => NOW });
    const result = await getAdvisorPicks({ requestId: REQ_A, actor: ACTOR }, deps);
    expect(result.emailStatusUnavailable).toBe(false);
    expect(deps.requestLinkState).not.toHaveBeenCalled();
  });

  test('when the email status cannot be read the ticks still show, and say so', async () => {
    const { deps } = makeDeps({ isolationOn: () => false, now: () => NOW, requestLinkState: async () => { throw new Error('pg down'); } });
    await setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: true, actor: ACTOR }, deps);
    const result = await getAdvisorPicks({ requestId: REQ_A, actor: ACTOR }, deps);
    expect(result.advisors.find((a) => a.rosterId === 7)).toMatchObject({ picked: true, email: null });
    expect(result.emailStatusUnavailable).toBe(true);
  });

  test('picks are open at any stage, including a request not yet scored', async () => {
    const { deps, picks } = makeDeps();
    expect((await getAdvisorPicks({ requestId: REQ_C }, deps)).scored).toBe(false);
    await setAdvisorPick({ requestId: REQ_C, rosterId: 7, picked: true, actor: ACTOR }, deps);
    expect(picks.has(`${REQ_C}:7`)).toBe(true);
  });

  test('a consultant can be ticked, and their tick never highlights a Board member’s list', async () => {
    const { deps, items } = makeDeps();
    await setAdvisorPick({ requestId: REQ_B, rosterId: 9, picked: true, actor: ACTOR }, deps);
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    expect(items.get(LINK_ID).every((i) => i.highlighted === false)).toBe(true);
  });

  test('a held-back Board member is not offered and cannot be ticked, but an existing tick can be removed', async () => {
    const { deps, picks } = makeDeps();
    expect((await getAdvisorPicks({ requestId: REQ_A }, deps)).advisors.map((a) => a.rosterId)).not.toContain(10);
    await expect(setAdvisorPick({ requestId: REQ_A, rosterId: 10, picked: true, actor: ACTOR }, deps))
      .rejects.toMatchObject({ code: 'proposal_list_recipient_unresolved' });
    expect(deps.store.setPick).not.toHaveBeenCalled();
    picks.add(`${REQ_A}:10`); // ticked before the hold-back
    const before = await getAdvisorPicks({ requestId: REQ_A }, deps);
    expect(before.advisors.find((a) => a.rosterId === 10)).toMatchObject({ name: 'Busy Trustee', picked: true });
    const after = await setAdvisorPick({ requestId: REQ_A, rosterId: 10, picked: false, actor: ACTOR }, deps);
    expect(picks.has(`${REQ_A}:10`)).toBe(false);
    expect(after.advisors.map((a) => a.rosterId)).not.toContain(10);
  });

  test('a held-back Board member still gets a proposal list', async () => {
    const { deps } = makeDeps();
    const overview = await getProposalListOverview({ cycleCode: 'J27', listKind: 'ordinary', actor: ACTOR }, deps);
    expect(overview.recipients.map((r) => r.rosterId)).toContain(10);
  });

  test('an untick removes the pick', async () => {
    const { deps, picks } = makeDeps();
    await setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: true, actor: ACTOR }, deps);
    const result = await setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: false, actor: ACTOR }, deps);
    expect(picks.size).toBe(0);
    expect(result.advisors.find((a) => a.rosterId === 7).picked).toBe(false);
  });

  test('an untick of someone not ticked writes nothing', async () => {
    const { deps } = makeDeps();
    await setAdvisorPick({ requestId: REQ_A, rosterId: 8, picked: false, actor: ACTOR }, deps);
    expect(deps.store.setPick).not.toHaveBeenCalled();
  });

  test.each([
    [{ requestId: REQ_A, rosterId: 11, picked: true }, 'proposal_list_recipient_unresolved'],
    [{ requestId: REQ_A, rosterId: 99, picked: true }, 'proposal_list_recipient_unresolved'],
    [{ requestId: REQ_A, rosterId: 7, picked: 'yes' }, 'proposal_list_pick_invalid'],
    [{ requestId: 'not-a-guid', rosterId: 7, picked: true }, 'proposal_list_request_invalid'],
    [{ requestId: LINK_ID, rosterId: 7, picked: true }, 'proposal_list_request_not_found'],
  ])('refuses %p', async (args, code) => {
    const { deps } = makeDeps();
    await expect(setAdvisorPick({ ...args, actor: ACTOR }, deps)).rejects.toMatchObject({ code });
    expect(deps.store.setPick).not.toHaveBeenCalled();
  });

  test('refuses a request outside a J27-or-later cycle, a staff account with no Dynamics identity, the flag off, and a read-only preview', async () => {
    const legacy = makeDeps({ readRequest: jest.fn(async () => ({ akoya_requestid: REQ_A, wmkf_phaseistatus: 100000004, wmkf_GrantCycle: { wmkf_cyclecode: 'J26' } })) });
    await expect(setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: true, actor: ACTOR }, legacy.deps))
      .rejects.toMatchObject({ httpStatus: 404 });
    const noActor = makeDeps();
    await expect(setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: true, actor: { ...ACTOR, systemUserId: null } }, noActor.deps))
      .rejects.toMatchObject({ httpStatus: 403 });
    const off = makeDeps({ schemaReady: () => false });
    await expect(getAdvisorPicks({ requestId: REQ_A }, off.deps)).rejects.toMatchObject({ httpStatus: 503 });
    const preview = makeDeps({ previewReadOnly: () => true });
    expect((await getAdvisorPicks({ requestId: REQ_A }, preview.deps)).readOnly).toBe(true);
    await expect(setAdvisorPick({ requestId: REQ_A, rosterId: 7, picked: true, actor: ACTOR }, preview.deps))
      .rejects.toMatchObject({ code: 'proposal_list_preview_read_only' });
    for (const made of [legacy, noActor, off, preview]) expect(made.deps.store.setPick).not.toHaveBeenCalled();
  });
});

describe('ticked-for note in the staff highlight editor', () => {
  test('each listed proposal carries the names ticked for it; a name off the Board roster is left out', async () => {
    const { deps, picks } = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    picks.add(`${REQ_A}:8`);
    picks.add(`${REQ_A}:7`);
    picks.add(`${REQ_B}:404`); // no longer on the roster
    picks.add(`${REQ_C}:7`); // not on this list
    const { items } = await getProposalListDetail({ linkId: LINK_ID }, deps);
    expect(items.map((i) => [i.requestNumber, i.tickedFor])).toEqual([
      ['1001', ['Board Member', 'No Email']],
      ['1002', []],
    ]);
    expect(deps.store.listPicksForRequests).toHaveBeenCalledWith([REQ_A, REQ_B]);
  });

  test('no picks means no roster read', async () => {
    const { deps } = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    deps.getDirectory.mockClear();
    const { items } = await getProposalListDetail({ linkId: LINK_ID }, deps);
    expect(items.every((i) => Array.isArray(i.tickedFor) && i.tickedFor.length === 0)).toBe(true);
    expect(deps.getDirectory).not.toHaveBeenCalled();
  });
});

describe('ticked-for names never turn a committed change into an error', () => {
  async function withTickedList() {
    const made = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, made.deps);
    made.picks.add(`${REQ_A}:7`);
    made.deps.getDirectory.mockRejectedValue(new Error('roster down'));
    return made;
  }
  beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => {}));
  afterEach(() => console.warn.mockRestore());

  test('the editor still opens, with the names reported unavailable', async () => {
    const { deps } = await withTickedList();
    const detail = await getProposalListDetail({ linkId: LINK_ID }, deps);
    expect(detail.tickedForUnavailable).toBe(true);
    expect(detail.items.map((i) => i.tickedFor)).toEqual([[], []]);
  });

  test('a marks save that committed reports success', async () => {
    const { deps } = await withTickedList();
    const result = await setProposalListMarks({ linkId: LINK_ID, highlightedRequestIds: [REQ_A], ownInstitutionRequestIds: [], actor: ACTOR }, deps);
    expect(deps.store.setMarks).toHaveBeenCalled();
    expect(result.tickedForUnavailable).toBe(true);
  });

  test('a rebuild that committed reports success', async () => {
    const { deps } = await withTickedList();
    deps.store.listPicksForRequests.mockRejectedValue(new Error('picks read failed'));
    const result = await rebuildProposalList({ linkId: LINK_ID, actor: ACTOR }, deps);
    expect(deps.store.replaceItems).toHaveBeenCalled();
    expect(result.tickedForUnavailable).toBe(true);
  });

  test('names that load report available', async () => {
    const { deps } = makeDeps();
    await createProposalList({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, deps);
    expect((await getProposalListDetail({ linkId: LINK_ID }, deps)).tickedForUnavailable).toBe(false);
  });
});

describe('advisor pick collation', () => {
  const REQ_OTHER_CYCLE = '44444444-4444-4444-8444-444444444444';
  const REQ_TEST = '55555555-5555-4555-8555-555555555555';
  const RUN = '66666666-6666-4666-8666-666666666666';
  const request = (id, number, extra = {}) => ({
    akoya_requestid: id.toUpperCase(), akoya_requestnum: number, akoya_title: `Title ${number}`,
    wmkf_phaseistatus_formatted: 'Scored', wmkf_GrantCycle: { wmkf_cyclecode: 'J27' },
    wmkf_istestrequest: false, wmkf_testcreationrunid: null, ...extra,
  });
  const ENV = process.env.TEST_REQUEST_ISOLATION;
  beforeEach(() => { process.env.TEST_REQUEST_ISOLATION = 'on'; });
  afterEach(() => { if (ENV === undefined) delete process.env.TEST_REQUEST_ISOLATION; else process.env.TEST_REQUEST_ISOLATION = ENV; });

  function collationDeps() {
    const made = makeDeps({
      readRequests: jest.fn(async () => [
        request(REQ_A, 1001),
        request(REQ_B, 1002, { wmkf_phaseistatus_formatted: 'Not Scored' }),
        request(REQ_OTHER_CYCLE, 900, { wmkf_GrantCycle: { wmkf_cyclecode: 'D26' } }),
        request(REQ_TEST, 1099, { wmkf_istestrequest: true, wmkf_testcreationrunid: RUN }),
      ]),
    });
    return made;
  }

  test('institutions show the AKA; the advisor email asks for a strict read (AKA plan, 2026-12-19)', async () => {
    const APPLICANT = '77777777-7777-4777-8777-777777777777';
    const made = makeDeps({
      readRequests: jest.fn(async () => [request(REQ_A, 1001, { _akoya_applicantid_value: APPLICANT, _akoya_applicantid_value_formatted: 'Regents of the University of California, Los Angeles' })]),
      applicantAkas: jest.fn(async () => new Map([[APPLICANT, 'UCLA']])),
    });
    await made.deps.store.setPick(REQ_A, 7, true);
    const loose = await getAdvisorPickCollation({ cycleCode: 'J27' }, made.deps);
    expect(loose.advisors[0].proposals[0].institution).toBe('UCLA');
    expect(made.deps.applicantAkas).toHaveBeenLastCalledWith([expect.objectContaining({ akoya_requestnum: 1001 })], { strict: false });
    await getAdvisorPickCollation({ cycleCode: 'J27', strictNames: true }, made.deps);
    expect(made.deps.applicantAkas).toHaveBeenLastCalledWith(expect.any(Array), { strict: true });
    // Scoped to one advisor: only that advisor's proposals are read (Codex review).
    const OTHER = '88888888-8888-4888-8888-888888888888';
    made.deps.readRequests.mockResolvedValueOnce([
      request(REQ_A, 1001, { _akoya_applicantid_value: APPLICANT }),
      request(REQ_B, 1002, { _akoya_applicantid_value: OTHER }),
    ]);
    await made.deps.store.setPick(REQ_B, 9, true);
    await getAdvisorPickCollation({ cycleCode: 'J27', strictNames: true, namesForRosterId: 7 }, made.deps);
    expect(made.deps.applicantAkas).toHaveBeenLastCalledWith([expect.objectContaining({ akoya_requestnum: 1001 })], { strict: true });
    made.deps.applicantAkas.mockRejectedValueOnce(new Error('unreadable'));
    await expect(getAdvisorPickCollation({ cycleCode: 'J27', strictNames: true }, made.deps)).rejects.toThrow('unreadable');
  });

  test('groups the cycle’s picks by advisor, Board first, with email, who ticked and the current status', async () => {
    const { deps } = collationDeps();
    for (const [id, roster] of [[REQ_B, 7], [REQ_A, 7], [REQ_A, 9], [REQ_A, 8], [REQ_A, 10], [REQ_A, 99], [REQ_A, 98],
      [REQ_OTHER_CYCLE, 7], [REQ_TEST, 7]]) {
      await deps.store.setPick(id, roster, true);
    }
    const result = await getAdvisorPickCollation({ cycleCode: 'j27' }, deps);
    const ticked = { pickedBy: 'Staff Person', pickedAt: NOW.toISOString() };
    const a = { requestId: REQ_A, requestNumber: '1001', title: 'Title 1001', institution: null, phaseIStatus: 'Scored', ...ticked };
    expect(result.cycleCode).toBe('J27');
    expect(result.picksHidden).toBe(1);
    expect(result.advisors.map((g) => [g.name, g.roleType, g.email, g.proposals.map((p) => p.requestNumber)])).toEqual([
      ['Board Member', 'Board', 'board@example.org', ['1001', '1002']],
      ['Busy Trustee', 'Board', 'trustee@example.org', ['1001']],
      ['No Email', 'Board', null, ['1001']],
      ['A Consultant', 'Consultant', 'consultant@example.org', ['1001']],
      ['No longer on the roster', null, null, ['1001']],
      ['No longer on the roster', null, null, ['1001']],
    ]);
    expect(new Set(result.advisors.map((g) => g.key)).size).toBe(result.advisors.length);
    expect(result.advisors[0].proposals).toEqual([a, { ...a, requestId: REQ_B, requestNumber: '1002', title: 'Title 1002', phaseIStatus: 'Not Scored' }]);
    expect(JSON.stringify(result)).not.toContain('900');
    expect(JSON.stringify(result)).not.toContain('1099');
    expect(JSON.stringify(result)).not.toContain(ACTOR.systemUserId);
  });

  test('no picks means no request read', async () => {
    const { deps } = collationDeps();
    expect(await getAdvisorPickCollation({ cycleCode: 'J27' }, deps)).toEqual({ cycleCode: 'J27', listKind: 'ordinary', advisors: [], picksHidden: 0 });
    expect(deps.readRequests).not.toHaveBeenCalled();
  });

  test('an invalid cycle or list type is refused', async () => {
    const { deps } = collationDeps();
    await expect(getAdvisorPickCollation({ cycleCode: 'nope' }, deps)).rejects.toMatchObject({ httpStatus: 400 });
    await expect(getAdvisorPickCollation({ cycleCode: 'J27', listKind: 'other' }, deps)).rejects.toMatchObject({ httpStatus: 400 });
  });

  test('the test list type shows only Factory test requests and counts the rest', async () => {
    const { deps } = collationDeps();
    for (const [id, roster] of [[REQ_A, 7], [REQ_TEST, 7], [REQ_TEST, 9]]) await deps.store.setPick(id, roster, true);
    const result = await getAdvisorPickCollation({ cycleCode: 'J27', listKind: 'test' }, deps);
    expect(result.advisors.map((g) => [g.name, g.proposals.map((p) => p.requestNumber)])).toEqual([
      ['Board Member', ['1099']], ['A Consultant', ['1099']],
    ]);
    expect(result.picksHidden).toBe(1);
  });

  test('a request that cannot be classified is hidden from the ordinary collation, not shown', async () => {
    const { deps } = collationDeps();
    deps.readRequests.mockResolvedValue([{ ...request(REQ_A, 1001), wmkf_istestrequest: undefined }].map((row) => {
      const { wmkf_istestrequest, ...rest } = row; return rest;
    }));
    await deps.store.setPick(REQ_A, 7, true);
    const result = await getAdvisorPickCollation({ cycleCode: 'J27' }, deps);
    expect(result.advisors).toEqual([]);
    expect(result.picksHidden).toBe(1);
  });

  test('an unresolved staff member shows no name, never an id', async () => {
    const { deps } = collationDeps();
    deps.store.listAllPicks.mockResolvedValue([{ requestId: REQ_A, rosterId: 7, pickedBy: '12345678-1234-4234-8234-123456789abc', pickedAt: NOW }]);
    const result = await getAdvisorPickCollation({ cycleCode: 'J27' }, deps);
    expect(result.advisors[0].proposals[0].pickedBy).toBeNull();
    expect(JSON.stringify(result)).not.toContain('12345678-1234');
  });
});

describe('advisor email overview (all kinds, display only)', () => {
  const REQ_TEST = '55555555-5555-4555-8555-555555555555';
  const REQ_ODD = '77777777-7777-4777-8777-777777777777';
  const RUN = '66666666-6666-4666-8666-666666666666';
  const CSO = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const request = (id, number, extra = {}) => ({
    akoya_requestid: id, akoya_requestnum: number, akoya_title: `Title ${number}`,
    _akoya_applicantid_value_formatted: `Inst ${number}`, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' },
    wmkf_istestrequest: false, wmkf_testcreationrunid: null, ...extra,
  });
  const link = (kind, rosterId, requestId, extra = {}) => ({
    id: `${kind}-${rosterId}-${requestId}`, list_kind: kind, roster_id: rosterId, request_id: requestId, picked_at: NOW,
    expires_at: computeProposalListExpiry('2027-06-09'), pick_live: true, last_sent_at: null, has_items: true, ...extra,
  });
  const ENV = process.env.TEST_REQUEST_ISOLATION;
  beforeEach(() => { process.env.TEST_REQUEST_ISOLATION = 'on'; });
  afterEach(() => { if (ENV === undefined) delete process.env.TEST_REQUEST_ISOLATION; else process.env.TEST_REQUEST_ISOLATION = ENV; });

  function overviewDeps({ isolationOn = true, cso = CSO, sendState } = {}) {
    const made = makeDeps({
      readRequests: jest.fn(async () => [
        request(REQ_A, 1001),
        request(REQ_TEST, 1099, { wmkf_istestrequest: true, wmkf_testcreationrunid: RUN }),
        (() => { const { wmkf_istestrequest, ...rest } = request(REQ_ODD, 1050); return rest; })(),
      ]),
      isolationOn: () => isolationOn,
      getCsoSystemUserId: jest.fn(async () => cso),
      emailState: jest.fn(async () => sendState || { links: [], unresolved: [], lastSent: [] }),
      now: () => NOW,
    });
    return made;
  }

  test('one list with every kind labelled, institution shown, and per-kind counts', async () => {
    const sendState = {
      links: [link('ordinary', 7, REQ_A, { last_sent_at: new Date('2026-12-05T00:00:00Z') })],
      unresolved: [],
      lastSent: [{ roster_id: 7, list_kind: 'ordinary', sent_at: new Date('2026-12-05T00:00:00Z') }],
    };
    const { deps } = overviewDeps({ sendState });
    for (const id of [REQ_A, REQ_TEST, REQ_ODD]) await deps.store.setPick(id, 7, true);
    const result = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    const [advisor] = result.advisors;
    expect(advisor.proposals.map((p) => [p.requestNumber, p.kind, p.institution, p.status])).toEqual([
      ['1001', 'ordinary', 'Inst 1001', 'sent'],
      ['1050', 'unclassified', 'Inst 1050', 'unclassified'],
      ['1099', 'test', 'Inst 1099', 'new'],
    ]);
    expect(advisor.ordinary).toMatchObject({ total: 1, newCount: 0, lastSentAt: '2026-12-05T00:00:00.000Z' });
    expect(advisor.test).toMatchObject({ total: 1, newCount: 1, lastSentAt: null });
    expect(deps.emailState).toHaveBeenCalledWith({ cycleCode: 'J27', ownerStaff: ACTOR.systemUserId });
    expect(result).toMatchObject({ csoAssigned: true, actorIsCso: false, isolationOn: true, boardPassed: false });
  });

  test('institutions show the AKA from a non-strict read, and the formal name for an account without one', async () => {
    const APPLICANT = '88888888-8888-4888-8888-888888888888';
    const { deps } = overviewDeps();
    deps.readRequests = jest.fn(async () => [
      request(REQ_A, 1001, { _akoya_applicantid_value: APPLICANT, _akoya_applicantid_value_formatted: 'Regents of the University of California, Los Angeles' }),
      request(REQ_ODD, 1050, { _akoya_applicantid_value: '99999999-9999-4999-8999-999999999999', _akoya_applicantid_value_formatted: 'Trustees of Boston University' }),
    ]);
    deps.applicantAkas = jest.fn(async () => new Map([[APPLICANT, 'UCLA']]));
    for (const id of [REQ_A, REQ_ODD]) await deps.store.setPick(id, 7, true);
    const result = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    expect(result.advisors[0].proposals.map((p) => [p.requestNumber, p.institution])).toEqual([
      ['1001', 'UCLA'],
      ['1050', 'Trustees of Boston University'],
    ]);
    expect(deps.applicantAkas).toHaveBeenCalledTimes(1);
    expect(deps.applicantAkas).toHaveBeenCalledWith(expect.arrayContaining([expect.objectContaining({ akoya_requestnum: 1001 })]), { strict: false });
  });

  test('with isolation off nothing is labelled test', async () => {
    const { deps } = overviewDeps({ isolationOn: false });
    for (const id of [REQ_A, REQ_TEST, REQ_ODD]) await deps.store.setPick(id, 7, true);
    const result = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    expect(result.advisors[0].proposals.every((p) => p.kind === 'ordinary')).toBe(true);
    expect(result.advisors[0].proposals.every((p) => p.isTestRequest === false)).toBe(true);
  });

  test('after the Board meeting nothing counts as new, even proposals never emailed', async () => {
    const { deps } = overviewDeps();
    deps.now = () => new Date('2027-06-11T00:00:00Z');
    await deps.store.setPick(REQ_A, 7, true);
    const [advisor] = (await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps)).advisors;
    expect(advisor.proposals[0].status).toBe('closed');
    expect(advisor.ordinary).toMatchObject({ total: 1, newCount: 0 });
  });

  test('isTestRequest marks Factory and intake test requests for display; kind is unchanged', async () => {
    const REQ_INTAKE = '66666666-6666-4666-8666-666666666666';
    const { deps } = overviewDeps();
    deps.readRequests = jest.fn(async () => [
      request(REQ_A, 1001),
      request(REQ_TEST, 1099, { wmkf_istestrequest: true, wmkf_testcreationrunid: RUN }),
      request(REQ_INTAKE, 1077, { wmkf_istestrequest: true }),
      (() => { const { wmkf_istestrequest, ...rest } = request(REQ_ODD, 1050); return rest; })(),
    ]);
    for (const id of [REQ_A, REQ_TEST, REQ_INTAKE, REQ_ODD]) await deps.store.setPick(id, 7, true);
    const result = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    expect(result.advisors[0].proposals.map((p) => [p.requestNumber, p.kind, p.isTestRequest])).toEqual([
      ['1001', 'ordinary', false],
      ['1050', 'unclassified', false],
      ['1077', 'unclassified', true],
      ['1099', 'test', true],
    ]);
  });

  test('the CSO is recognised case-insensitively; an unreadable setting means nobody may send', async () => {
    const { deps } = overviewDeps({ cso: ACTOR.systemUserId.toUpperCase() });
    expect((await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps)).actorIsCso).toBe(true);
    deps.getCsoSystemUserId.mockRejectedValue(new Error('board_settings_corrupt'));
    const failed = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    expect(failed).toMatchObject({ actorIsCso: false, csoAssigned: false, csoUnavailable: true });
  });

  test('a passed Board meeting closes every proposal', async () => {
    const { deps } = overviewDeps();
    deps.now = () => new Date('2027-07-01T00:00:00Z');
    await deps.store.setPick(REQ_A, 7, true);
    const result = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    expect(result.boardPassed).toBe(true);
    expect(result.advisors[0].proposals[0].status).toBe('closed');
  });

  test.each([
    ['before the Board meeting', NOW],
    ['after the Board meeting', new Date('2027-07-01T00:00:00Z')],
  ])('the tick panel and the tab give the same status for every kind (%s)', async (_label, now) => {
    const links = [
      link('ordinary', 7, REQ_A, { last_sent_at: new Date('2026-12-05T00:00:00Z') }),
      link('test', 7, REQ_TEST, { has_items: false }),
    ];
    const { deps } = overviewDeps({ sendState: { links, unresolved: [], lastSent: [] } });
    deps.now = () => now;
    const rows = await deps.readRequests();
    deps.readRequest = async (id) => rows.find((row) => row.akoya_requestid === id) || null;
    deps.requestLinkState = async ({ requestId }) => links.filter((l) => l.request_id === requestId);
    for (const id of [REQ_A, REQ_TEST, REQ_ODD]) await deps.store.setPick(id, 7, true);
    const tab = (await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps)).advisors[0].proposals;
    for (const proposal of tab) {
      const panel = (await getAdvisorPicks({ requestId: proposal.requestId, actor: ACTOR }, deps)).advisors.find((a) => a.rosterId === 7).email;
      expect([proposal.requestId, panel.kind, panel.status, panel.sentAt]).toEqual([proposal.requestId, proposal.kind, proposal.status, proposal.sentAt]);
    }
    expect(new Set(tab.map((p) => p.status)).size).toBeGreaterThan(1);
  });

  test('an advisor whose last tick was removed stays listed while a send is unconfirmed', async () => {
    const op = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const { deps } = overviewDeps({ sendState: { links: [], lastSent: [], unresolved: [{ operation_id: op, list_kind: 'ordinary', roster_id: 7, send_requested_at: NOW, preview_hash: 'a'.repeat(64) }] } });
    const result = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    expect(result.advisors).toHaveLength(1);
    expect(result.advisors[0]).toMatchObject({ rosterId: 7, proposals: [], ordinary: { total: 0, unresolved: { operationId: op } } });
    expect(deps.readRequests).not.toHaveBeenCalled();
    // With nothing ticked and nothing unconfirmed, nobody is listed.
    deps.emailState.mockResolvedValue({ links: [], unresolved: [], lastSent: [] });
    expect((await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps)).advisors).toEqual([]);
  });

  test('an unresolved send is reported per advisor and kind', async () => {
    const op = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
    const { deps } = overviewDeps({ sendState: { links: [], lastSent: [], unresolved: [{ operation_id: op, list_kind: 'ordinary', roster_id: 7, send_requested_at: NOW, preview_hash: 'a'.repeat(64) }] } });
    await deps.store.setPick(REQ_A, 7, true);
    const result = await getAdvisorEmailOverview({ cycleCode: 'J27', actor: ACTOR }, deps);
    expect(result.advisors[0].ordinary.unresolved).toEqual({ operationId: op, previewHash: 'a'.repeat(64), sendRequestedAt: NOW.toISOString() });
    expect(result.advisors[0].test.unresolved).toBeNull();
  });

  test('needs a staff identity', async () => {
    const { deps } = overviewDeps();
    await expect(getAdvisorEmailOverview({ cycleCode: 'J27', actor: {} }, deps)).rejects.toMatchObject({ httpStatus: 403 });
  });
});

describe('readPickedRequests', () => {
  test('reads in chunks of 50 with the cycle expanded, and refuses a short read', async () => {
    const ids = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    mockFindByIds.mockImplementation(async (chunk) => ({ records: chunk.map((id) => ({ akoya_requestid: id })), hasMore: false }));
    expect(await readPickedRequests(ids)).toHaveLength(51);
    expect(mockFindByIds.mock.calls.map(([chunk]) => chunk.length)).toEqual([50, 1]);
    const [, options] = mockFindByIds.mock.calls[0];
    expect(options.select).toContain('akoya_requestnum');
    expect(options.select).toContain('wmkf_phaseistatus');
    expect(options.select).toContain('_akoya_applicantid_value');
    expect(options.expand).toBeTruthy();
    mockFindByIds.mockResolvedValueOnce({ records: [], hasMore: true });
    await expect(readPickedRequests(ids.slice(0, 1))).rejects.toMatchObject({ httpStatus: 502 });
  });
});

