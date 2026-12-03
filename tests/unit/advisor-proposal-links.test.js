/**
 * Advisor proposal links (docs/plans/J27_PROPOSAL_LIST_EMAILS_PLAN_2026-11-18.md
 * "Advisor links"): one no-login link per advisor and proposal, each opening
 * that one proposal only; untick revokes; resend reuses; test links are keyed
 * to the staff member.
 *
 * @jest-environment node
 */
jest.mock('@vercel/postgres', () => ({ db: { connect: jest.fn() }, sql: jest.fn(async () => ({ rows: [] })) }));
jest.mock('../../lib/external/rate-limit', () => ({
  checkRateLimit: jest.fn(async () => ({ ok: true })),
  recordTokenOutcome: jest.fn(async () => {}),
}));
jest.mock('../../lib/dataverse/core/context', () => ({ withDalContext: jest.fn((_label, fn) => fn()) }));

import { sql } from '@vercel/postgres';
import { mintScopedToken, hashToken } from '../../lib/services/external-token';
import { verifyAdvisorProposalToken } from '../../lib/external/verify-advisor-proposal-token';
import {
  ADVISOR_PROPOSAL_AUDIENCE,
  prepareAdvisorEmail,
  revokeAdvisorLinksFor,
  listAdvisorLinkCounts,
  assertAdvisorLinkWithinBoardDate,
} from '../../lib/services/proposal-lists/advisor-link-service';
import { setPick } from '../../lib/services/proposal-lists/list-store';
import { ServiceHttpError } from '../../lib/services/service-http-error';

const SECRET = 'test-secret-32-chars-min-advisor-links-aaaa';
const ACTOR = { systemUserId: '33333333-3333-4333-8333-333333333333', email: 'Staff@Example.org' };
const REQ_A = '11111111-1111-4111-8111-111111111111';
const REQ_B = '22222222-2222-4222-8222-222222222222';
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const BOARD_DAY = FUTURE.toISOString().slice(0, 10);

let originalSecret;
let originalBase;
beforeAll(() => {
  originalSecret = process.env.EXTERNAL_LINK_SECRET;
  originalBase = process.env.NEXTAUTH_URL;
  process.env.EXTERNAL_LINK_SECRET = SECRET;
  process.env.NEXTAUTH_URL = 'https://apps.example.org';
});
afterAll(() => {
  if (originalSecret === undefined) delete process.env.EXTERNAL_LINK_SECRET;
  else process.env.EXTERNAL_LINK_SECRET = originalSecret;
  if (originalBase === undefined) delete process.env.NEXTAUTH_URL;
  else process.env.NEXTAUTH_URL = originalBase;
});
beforeEach(() => jest.clearAllMocks());

/** In-memory store with the live-link key the migration's unique index enforces. */
function memoryStore() {
  const rows = [];
  // Picks unticked since the collation was read: an insert for them finds no pick.
  const unticked = new Set();
  const key = (r) => [r.cycle_code ?? r.cycleCode, r.list_kind ?? r.listKind, Number(r.roster_id ?? r.rosterId),
    String(r.request_id ?? r.requestId).toLowerCase(), (r.owner_staff ?? r.ownerStaff) || ''].join('|');
  const live = (k) => rows.find((r) => !r.revoked_at && key(r) === k) || null;
  return {
    rows,
    unticked,
    getLiveAdvisorLink: jest.fn(async (args) => live(key(args))),
    insertAdvisorLinkIfAbsent: jest.fn(async (link) => {
      const existing = live(key(link));
      if (existing) return { row: existing, created: false };
      if (unticked.has(`${link.requestId}|${link.rosterId}`)) return { row: null, created: false };
      const row = {
        id: link.id, cycle_code: link.cycleCode, list_kind: link.listKind, roster_id: link.rosterId,
        recipient_name: link.recipientName, recipient_email: link.recipientEmail, owner_staff: link.ownerStaff, request_id: link.requestId,
        request_number: link.requestNumber, token_digest: link.tokenDigest, token_ciphertext: link.tokenCiphertext,
        expires_at: link.expiresAt, revoked_at: null, pick_live: true,
      };
      rows.push(row);
      return { row, created: true };
    }),
    updateAdvisorLinkExpiry: jest.fn(async (id, expiresAt) => {
      const r = rows.find((x) => x.id === id && !x.revoked_at);
      if (!r) return null;
      r.expires_at = expiresAt;
      return r;
    }),
    revokeAdvisorLinkById: jest.fn(async (id) => { const r = rows.find((x) => x.id === id); if (r) r.revoked_at = new Date(); }),
    listLiveAdvisorLinks: jest.fn(async ({ cycleCode, listKind, ownerStaff }) => rows.filter((r) => !r.revoked_at
      && r.cycle_code === cycleCode && r.list_kind === listKind && (r.owner_staff || null) === (ownerStaff || null))),
    revokeAdvisorLinks: jest.fn(async ({ cycleCode, listKind, rosterId, ownerStaff }) => {
      let n = 0;
      for (const r of rows) {
        if (!r.revoked_at && r.cycle_code === cycleCode && r.list_kind === listKind && r.roster_id === rosterId
          && (r.owner_staff || null) === (ownerStaff || null)) { r.revoked_at = new Date(); n += 1; }
      }
      return n;
    }),
  };
}

function collationWith(advisors) {
  return jest.fn(async ({ cycleCode, listKind }) => ({ cycleCode, listKind, advisors, picksHidden: 0 }));
}

const board = (proposals, over = {}) => ({
  key: 'roster:7', rosterId: 7, name: 'Board Person', roleType: 'Board', email: 'board@example.org', onRoster: true, proposals, ...over,
});
const proposal = (requestId, requestNumber, title = `Proposal ${requestNumber}`) => ({ requestId, requestNumber, title });

function deps(over = {}) {
  let n = 0;
  return {
    schemaReady: () => true,
    previewReadOnly: () => false,
    getBoardDates: async () => ({ wmkf_meetingdate: BOARD_DAY }),
    collation: collationWith([board([proposal(REQ_A, '1001'), proposal(REQ_B, '1002')])]),
    staffVersionReady: jest.fn(async (requestId) => requestId === REQ_A),
    store: memoryStore(),
    mint: mintScopedToken,
    seal: (jwt) => `sealed:${jwt}`,
    unseal: (text) => String(text).replace(/^sealed:/, ''),
    now: () => new Date(),
    randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    ...over,
  };
}

describe('prepareAdvisorEmail', () => {
  test('makes one link per ticked proposal, each its own token, and reports staff-version readiness', async () => {
    const d = deps();
    const result = await prepareAdvisorEmail({ cycleCode: 'j27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, d);
    expect(result.advisor).toEqual({ rosterId: 7, name: 'Board Person', roleType: 'Board', email: 'board@example.org' });
    expect(result.meetingDate).toBe(BOARD_DAY);
    expect(result.proposals.map((p) => [p.requestNumber, p.staffVersionReady])).toEqual([['1001', true], ['1002', false]]);
    const [a, b] = result.proposals.map((p) => p.url);
    expect(a).toMatch(/\/api\/external\/advisor-proposal\//);
    expect(a).not.toBe(b);
    expect(d.store.rows.map((r) => [r.request_number, r.owner_staff, r.recipient_email])).toEqual([['1001', null, 'board@example.org'], ['1002', null, 'board@example.org']]);
  });

  test('a resend reuses the live links, so the same URLs go out', async () => {
    const d = deps();
    const first = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    const second = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(second.proposals.map((p) => p.url)).toEqual(first.proposals.map((p) => p.url));
    expect(d.store.rows).toHaveLength(2);
  });

  test('a live link whose token can no longer be read is revoked and replaced', async () => {
    const d = deps();
    await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    d.store.rows[0].token_ciphertext = 'sealed:garbage';
    const again = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(d.store.revokeAdvisorLinkById).toHaveBeenCalledWith(d.store.rows[0].id, ACTOR.systemUserId);
    expect(d.store.rows.filter((r) => !r.revoked_at)).toHaveLength(2);
    expect(again.proposals[0].url).toMatch(/advisor-proposal/);
  });

  test('a proposal unticked while the email is prepared gets no link and is left out', async () => {
    const d = deps();
    d.store.unticked.add(`${REQ_B}|7`);
    const result = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(result.proposals.map((p) => p.requestNumber)).toEqual(['1001']);
    expect(d.store.rows.map((r) => r.request_number)).toEqual(['1001']);
    d.store.unticked.add(`${REQ_A}|7`);
    d.store.rows.length = 0;
    await expect(prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d)).rejects.toMatchObject({ code: 'advisor_link_nothing_usable' });
  });

  test('a live row whose own pick was replaced (raced an untick, then re-ticked) is revoked, never reused', async () => {
    const d = deps();
    const first = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    const escaped = d.store.rows[0];
    escaped.pick_live = false;
    const second = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(escaped.revoked_at).toBeTruthy();
    expect(second.proposals[0].url).not.toBe(first.proposals[0].url);
    expect(second.proposals[1].url).toBe(first.proposals[1].url);
  });

  test('a concurrent copy’s winning row whose pick is gone is left out, not copied', async () => {
    const d = deps();
    const winner = { id: 'w', request_id: REQ_B, token_digest: 'x', token_ciphertext: 'sealed:x', pick_live: false };
    const insert = d.store.insertAdvisorLinkIfAbsent;
    d.store.insertAdvisorLinkIfAbsent = jest.fn(async (link) => (link.requestId === REQ_B ? { row: winner, created: false } : insert(link)));
    const result = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(result.proposals.map((p) => p.requestNumber)).toEqual(['1001']);
  });

  test('a moved Board meeting moves the end date and keeps the URL while the token reaches it', async () => {
    const d = deps();
    const first = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    const later = new Date(FUTURE.getTime() + 10 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    d.getBoardDates = async () => ({ wmkf_meetingdate: later });
    const second = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(second.proposals.map((p) => p.url)).toEqual(first.proposals.map((p) => p.url));
    expect(d.store.rows).toHaveLength(2);
    expect(d.store.rows.every((r) => new Date(r.expires_at).toISOString() === second.expiresAt)).toBe(true);
  });

  test('a Board meeting moved past the token ceiling replaces the links', async () => {
    const d = deps();
    const first = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    const muchLater = new Date(FUTURE.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    d.getBoardDates = async () => ({ wmkf_meetingdate: muchLater });
    const second = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(second.proposals[0].url).not.toBe(first.proposals[0].url);
    expect(d.store.rows.filter((r) => r.revoked_at)).toHaveLength(2);
    expect(d.store.rows.filter((r) => !r.revoked_at).every((r) => new Date(r.expires_at).toISOString() === second.expiresAt)).toBe(true);
  });

  test('test links go to the staff member and are keyed to them, so two staff never share one', async () => {
    const d = deps();
    const mine = await prepareAdvisorEmail({ cycleCode: 'J27', listKind: 'test', rosterId: 7, actor: ACTOR }, d);
    expect(mine.advisor.email).toBe('staff@example.org');
    const other = { systemUserId: '44444444-4444-4444-8444-444444444444', email: 'other@example.org' };
    const theirs = await prepareAdvisorEmail({ cycleCode: 'J27', listKind: 'test', rosterId: 7, actor: other }, d);
    expect(theirs.proposals[0].url).not.toBe(mine.proposals[0].url);
    expect(new Set(d.store.rows.map((r) => r.owner_staff))).toEqual(new Set([ACTOR.systemUserId, other.systemUserId]));
  });

  test('two advisors rehearsed by one staff member get separate links', async () => {
    const d = deps({ collation: collationWith([
      board([proposal(REQ_A, '1001')]),
      board([proposal(REQ_A, '1001')], { key: 'roster:9', rosterId: 9, name: 'Consultant Person', roleType: 'Consultant' }),
    ]) });
    const seven = await prepareAdvisorEmail({ cycleCode: 'J27', listKind: 'test', rosterId: 7, actor: ACTOR }, d);
    const nine = await prepareAdvisorEmail({ cycleCode: 'J27', listKind: 'test', rosterId: 9, actor: ACTOR }, d);
    expect(seven.proposals[0].url).not.toBe(nine.proposals[0].url);
    expect(d.store.rows.map((r) => r.roster_id)).toEqual([7, 9]);
  });

  test('only the proposals the collation lists for that advisor in that cycle and kind', async () => {
    const d = deps();
    await prepareAdvisorEmail({ cycleCode: 'J27', listKind: 'test', rosterId: 7, actor: ACTOR }, d);
    expect(d.collation).toHaveBeenCalledWith({ cycleCode: 'J27', listKind: 'test' });
  });

  test('refusals: preview, no ticks, no roster email, no Board date, Board date passed, bad advisor', async () => {
    const run = (over, args = {}) => prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR, ...args }, deps(over));
    await expect(run({ previewReadOnly: () => true })).rejects.toMatchObject({ code: 'advisor_link_preview_read_only' });
    await expect(run({ collation: collationWith([]) })).rejects.toMatchObject({ code: 'advisor_link_nothing_ticked' });
    await expect(run({ collation: collationWith([board([proposal(REQ_A, '1001')], { email: null })]) })).rejects.toMatchObject({ code: 'advisor_link_no_email' });
    await expect(run({ getBoardDates: async () => ({}) })).rejects.toMatchObject({ code: 'advisor_link_meeting_date_missing' });
    await expect(run({ getBoardDates: async () => ({ wmkf_meetingdate: '2020-01-01' }) })).rejects.toMatchObject({ code: 'advisor_link_meeting_date_passed' });
    await expect(run({}, { rosterId: 'x' })).rejects.toMatchObject({ code: 'advisor_link_advisor_invalid' });
    await expect(run({ collation: collationWith([board([proposal(REQ_A, '1001')], { onRoster: false })]) })).rejects.toMatchObject({ code: 'advisor_link_nothing_ticked' });
  });

  test('a proposal without a usable number is left out and named', async () => {
    const d = deps({ collation: collationWith([board([proposal(REQ_A, '1001'), proposal(REQ_B, '', 'No number')])]) });
    const result = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(result.proposals.map((p) => p.requestNumber)).toEqual(['1001']);
    expect(result.skipped).toEqual(['No number']);
  });

  test('a missing base-URL setting fails the copy without revoking a live link', async () => {
    const d = deps();
    await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    const saved = process.env.NEXTAUTH_URL;
    delete process.env.NEXTAUTH_URL;
    try {
      await expect(prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d)).rejects.toThrow(/base URL/);
    } finally {
      process.env.NEXTAUTH_URL = saved;
    }
    expect(d.store.revokeAdvisorLinkById).not.toHaveBeenCalled();
    expect(d.store.rows.every((r) => !r.revoked_at)).toBe(true);
  });

  test('a failed staff-version check is reported as unknown, not as ready', async () => {
    const d = deps({ staffVersionReady: jest.fn(async () => { throw new Error('graph down'); }) });
    const result = await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    expect(result.proposals.every((p) => p.staffVersionReady === null)).toBe(true);
  });
});

describe('Board date checked on every open', () => {
  const link = { cycle_code: 'J27' };
  const at = (date, over = {}) => ({ ...deps(), getBoardDates: async () => (date ? { wmkf_meetingdate: date } : {}), ...over });
  test('a meeting moved earlier ends links already sent', async () => {
    await expect(assertAdvisorLinkWithinBoardDate(link, at('2020-01-01'))).rejects.toMatchObject({ httpStatus: 401, body: { ok: false, reason: 'expired' } });
  });
  test('a future meeting, or none set, lets the row expiry decide', async () => {
    await expect(assertAdvisorLinkWithinBoardDate(link, at(BOARD_DAY))).resolves.toBeUndefined();
    await expect(assertAdvisorLinkWithinBoardDate(link, at(null))).resolves.toBeUndefined();
  });
  test('a failed read refuses (throws) rather than opening', async () => {
    await expect(assertAdvisorLinkWithinBoardDate(link, at(BOARD_DAY, { getBoardDates: async () => { throw new Error('down'); } }))).rejects.toThrow('down');
  });
});

describe('counts and switch-off', () => {
  test('switch-off revokes only that advisor’s links in the cycle and kind; counts follow', async () => {
    const d = deps({ collation: collationWith([
      board([proposal(REQ_A, '1001')]),
      board([proposal(REQ_A, '1001')], { key: 'roster:9', rosterId: 9, name: 'Other' }),
    ]) });
    await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, d);
    await prepareAdvisorEmail({ cycleCode: 'J27', rosterId: 9, actor: ACTOR }, d);
    const before = await listAdvisorLinkCounts({ cycleCode: 'J27', listKind: 'ordinary', actor: ACTOR }, d);
    expect(before.counts).toEqual({ 7: 1, 9: 1 });
    expect(Object.keys(before.names).sort()).toEqual(['7', '9']);
    expect(await revokeAdvisorLinksFor({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, actor: ACTOR }, d)).toEqual({ revoked: 1 });
    expect((await listAdvisorLinkCounts({ cycleCode: 'J27', listKind: 'ordinary', actor: ACTOR }, d)).counts).toEqual({ 9: 1 });
  });

  test('switch-off is refused on a read-only preview', async () => {
    await expect(revokeAdvisorLinksFor({ cycleCode: 'J27', rosterId: 7, actor: ACTOR }, deps({ previewReadOnly: () => true })))
      .rejects.toMatchObject({ code: 'advisor_link_preview_read_only' });
  });
});

describe('untick revokes in the same statement', () => {
  test('setPick(false) deletes the pick and revokes that advisor’s live links to the proposal in one statement', async () => {
    await setPick(REQ_A, 7, false, ACTOR.systemUserId);
    expect(sql).toHaveBeenCalledTimes(1);
    const text = sql.mock.calls[0][0].join('?');
    expect(text).toMatch(/DELETE FROM proposal_list_advisor_picks/);
    expect(text).toMatch(/UPDATE advisor_proposal_links\s+SET revoked_at = NOW\(\)/);
    expect(text).toMatch(/request_id = \? AND roster_id = \? AND revoked_at IS NULL/);
    expect(sql.mock.calls[0].slice(1)).toEqual([REQ_A, 7, ACTOR.systemUserId, REQ_A, 7]);
  });

  test('a link is inserted only while the pick exists, and a token read reports whether it still does', async () => {
    const store = jest.requireActual('../../lib/services/proposal-lists/advisor-link-store');
    sql.mockClear();
    await store.insertAdvisorLinkIfAbsent({
      id: 'x', cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, recipientName: 'n', recipientEmail: 'e', ownerStaff: null,
      requestId: REQ_A, requestNumber: '1001', jti: 'j', tokenDigest: 'd', tokenCiphertext: 'c', expiresAt: FUTURE, createdBy: ACTOR.systemUserId,
    });
    const insert = sql.mock.calls[0][0].join('?');
    expect(insert).toMatch(/p\.picked_at,[\s\S]*FROM proposal_list_advisor_picks p\s+WHERE p\.request_id = \? AND p\.roster_id = \?/);
    sql.mockClear();
    await store.getAdvisorLinkByDigest('d');
    expect(sql.mock.calls[0][0].join('?')).toMatch(/EXISTS \([\s\S]*proposal_list_advisor_picks[\s\S]*AND p\.picked_at = l\.picked_at\s*\) AS pick_live/);
    sql.mockClear();
    await store.getLiveAdvisorLink({ cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, requestId: REQ_A, ownerStaff: null });
    expect(sql.mock.calls[0][0].join('?')).toMatch(/AND p\.picked_at = l\.picked_at\s*\) AS pick_live/);
  });

  test('a tick does not touch advisor links', async () => {
    await setPick(REQ_A, 7, true, ACTOR.systemUserId);
    expect(sql.mock.calls[0][0].join('?')).not.toMatch(/advisor_proposal_links/);
  });
});

describe('verifyAdvisorProposalToken', () => {
  const mint = (audience = ADVISOR_PROPOSAL_AUDIENCE) => mintScopedToken({ subject: 's', audience, ops: ['view_advisor_proposal'], expiresAt: FUTURE });
  const rowFor = (jwt, over = {}) => ({ id: 'l1', token_digest: hashToken(jwt), expires_at: FUTURE, revoked_at: null, pick_live: true, ...over });
  const vdeps = (rows, over = {}) => ({ schemaReady: () => true, getLinkByDigest: jest.fn(async (d) => rows[d] || null), ...over });

  test('accepts a live link and returns its row', async () => {
    const { jwt } = await mint();
    const result = await verifyAdvisorProposalToken(jwt, vdeps({ [hashToken(jwt)]: rowFor(jwt) }));
    expect(result).toMatchObject({ ok: true, link: { id: 'l1' } });
  });

  test('a proposal list token (other audience) is refused even with a matching row', async () => {
    const { jwt } = await mint('proposal-list');
    expect(await verifyAdvisorProposalToken(jwt, vdeps({ [hashToken(jwt)]: rowFor(jwt) }))).toEqual({ ok: false, reason: 'invalid_claim' });
  });

  test('revoked, expired, unknown and flag-off links are refused', async () => {
    const { jwt } = await mint();
    const digest = hashToken(jwt);
    expect(await verifyAdvisorProposalToken(jwt, vdeps({ [digest]: rowFor(jwt, { revoked_at: new Date() }) }))).toEqual({ ok: false, reason: 'revoked' });
    // Unticked, even if the row escaped revocation by racing the untick; and an unknown pick state fails closed.
    expect(await verifyAdvisorProposalToken(jwt, vdeps({ [digest]: rowFor(jwt, { pick_live: false }) }))).toEqual({ ok: false, reason: 'revoked' });
    expect(await verifyAdvisorProposalToken(jwt, vdeps({ [digest]: rowFor(jwt, { pick_live: undefined }) }))).toEqual({ ok: false, reason: 'revoked' });
    expect(await verifyAdvisorProposalToken(jwt, vdeps({ [digest]: rowFor(jwt, { expires_at: new Date(Date.now() - 1000) }) }))).toEqual({ ok: false, reason: 'expired' });
    expect(await verifyAdvisorProposalToken(jwt, vdeps({}))).toEqual({ ok: false, reason: 'invalid_claim' });
    const off = vdeps({ [digest]: rowFor(jwt) }, { schemaReady: () => false });
    expect(await verifyAdvisorProposalToken(jwt, off)).toEqual({ ok: false, reason: 'not_found' });
    expect(off.getLinkByDigest).not.toHaveBeenCalled();
  });
});

describe('external route', () => {
  function mockRes() {
    const res = { statusCode: 200, headers: {}, body: null };
    res.status = jest.fn((code) => { res.statusCode = code; return res; });
    res.json = jest.fn((body) => { res.body = body; return res; });
    res.send = jest.fn((body) => { res.body = body; return res; });
    res.setHeader = jest.fn((key, value) => { res.headers[key] = value; });
    return res;
  }
  let handler;
  let verify;
  let resolve;
  let IsolatedError;
  let boardCheck;
  beforeAll(() => {
    jest.doMock('../../lib/services/proposal-lists/advisor-link-service', () => ({ assertAdvisorLinkWithinBoardDate: jest.fn(async () => {}) }));
    jest.doMock('../../lib/external/verify-advisor-proposal-token', () => ({ verifyAdvisorProposalToken: jest.fn() }));
    jest.doMock('../../lib/services/proposal-lists/list-page-service', () => ({ resolveStaffVersionPdf: jest.fn() }));
    jest.isolateModules(() => {
      handler = require('../../pages/api/external/advisor-proposal/[token]').default;
      verify = require('../../lib/external/verify-advisor-proposal-token').verifyAdvisorProposalToken;
      resolve = require('../../lib/services/proposal-lists/list-page-service').resolveStaffVersionPdf;
      IsolatedError = require('../../lib/services/service-http-error').ServiceHttpError;
      boardCheck = require('../../lib/services/proposal-lists/advisor-link-service').assertAdvisorLinkWithinBoardDate;
    });
  });

  test('streams the row’s own request and ignores anything the caller adds', async () => {
    verify.mockResolvedValueOnce({ ok: true, link: { request_id: REQ_A, request_number: '1001', cycle_code: 'J27' } });
    resolve.mockResolvedValueOnce({ buffer: Buffer.from('%PDF-1'), filename: 'x.pdf', size: 6 });
    const res = mockRes();
    await handler({ method: 'GET', query: { token: 't', request: '9999', requestId: REQ_B } }, res);
    expect(resolve).toHaveBeenCalledWith({ requestId: REQ_A, requestNumber: '1001', cycleCode: 'J27' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['Content-Type']).toBe('application/pdf');
    expect(res.headers['Cache-Control']).toBe('private, no-store');
  });

  test('a Board meeting moved earlier refuses before SharePoint is read', async () => {
    verify.mockResolvedValueOnce({ ok: true, link: { request_id: REQ_A, request_number: '1001', cycle_code: 'J27' } });
    boardCheck.mockRejectedValueOnce(new IsolatedError('ended', { httpStatus: 401, code: 'expired', body: { ok: false, reason: 'expired' } }));
    const res = mockRes();
    await handler({ method: 'GET', headers: { accept: 'text/html' }, query: { token: 't' } }, res);
    expect(boardCheck).toHaveBeenCalledWith({ request_id: REQ_A, request_number: '1001', cycle_code: 'J27' });
    expect(resolve).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.body).toContain('This link is no longer active');
  });

  test('a refused token never reaches SharePoint and a browser gets a readable page', async () => {
    verify.mockResolvedValueOnce({ ok: false, reason: 'revoked' });
    const res = mockRes();
    await handler({ method: 'GET', headers: { accept: 'text/html' }, query: { token: 't' } }, res);
    expect(resolve).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(401);
    expect(res.body).toContain('This link is no longer active');
  });

  test('a missing staff version is a 404 with the not-available text', async () => {
    verify.mockResolvedValueOnce({ ok: true, link: { request_id: REQ_A, request_number: '1001', cycle_code: 'J27' } });
    resolve.mockRejectedValueOnce(new IsolatedError('not ready', { httpStatus: 404, body: { ok: false, reason: 'document_not_ready' } }));
    const res = mockRes();
    await handler({ method: 'GET', headers: { accept: 'text/html' }, query: { token: 't' } }, res);
    expect(res.statusCode).toBe(404);
    expect(res.body).toContain('not available yet');
  });

  test('only GET', async () => {
    const res = mockRes();
    await handler({ method: 'POST', query: { token: 't' } }, res);
    expect(res.statusCode).toBe(405);
    expect(verify).not.toHaveBeenCalled();
  });
});
