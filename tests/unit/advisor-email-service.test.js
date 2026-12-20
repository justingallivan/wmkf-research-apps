/**
 * Advisor emails sent from Share Proposals
 * (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md, decision 22): who may
 * send, prepare, the agenda-style send with recovery, drift refusal, one
 * dispatch per advisor, manual resolution, and the saved wording.
 *
 * @jest-environment node
 */
jest.mock('@vercel/postgres', () => ({ db: { connect: jest.fn() }, sql: jest.fn(async () => ({ rows: [] })) }));

import { verifyFeedbackToken, publicFeedback } from '../../lib/services/proposal-lists/feedback-request';
import { computePreviewHash, renderAdvisorEmailHtml, sha256 } from '../../lib/services/proposal-lists/advisor-email-model';
import { mintScopedToken } from '../../lib/services/external-token';
import {
  prepareAdvisorEmailSend, sendAdvisorEmail, markAdvisorEmailSent, getAdvisorEmailTemplate, saveAdvisorEmailTemplate,
} from '../../lib/services/proposal-lists/advisor-email-service';
import { ADVISOR_EMAIL_SEED } from '../../shared/config/advisorEmail';

const CSO = { systemUserId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', azureEmail: 'CSO@wmkeck.org' };
const STAFF = { systemUserId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', azureEmail: 'pd@wmkeck.org' };
const REQ_A = '11111111-1111-4111-8111-111111111111';
const REQ_B = '22222222-2222-4222-8222-222222222222';
const FUTURE = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const BOARD_DAY = FUTURE.toISOString().slice(0, 10);
const LATER_DAY = new Date(FUTURE.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

let saved = {};
beforeAll(() => {
  saved = { secret: process.env.EXTERNAL_LINK_SECRET, base: process.env.NEXTAUTH_URL };
  process.env.EXTERNAL_LINK_SECRET = 'test-secret-32-chars-min-advisor-email-aaa';
  process.env.NEXTAUTH_URL = 'https://apps.example.org';
});
afterAll(() => {
  for (const [key, env] of [['secret', 'EXTERNAL_LINK_SECRET'], ['base', 'NEXTAUTH_URL']]) {
    if (saved[key] === undefined) delete process.env[env]; else process.env[env] = saved[key];
  }
});

/** In-memory picks + links (the link store issueAdvisorLinks uses). */
function linkWorld() {
  const picks = new Map(); // `${requestId}|${rosterId}` -> pickedAt
  const rows = [];
  let clock = 0;
  const key = (r) => [r.cycle_code ?? r.cycleCode, r.list_kind ?? r.listKind, Number(r.roster_id ?? r.rosterId),
    String(r.request_id ?? r.requestId).toLowerCase(), (r.owner_staff ?? r.ownerStaff) || ''].join('|');
  const pickLive = (r) => picks.get(`${r.request_id}|${r.roster_id}`)?.getTime() === new Date(r.picked_at).getTime();
  const withLive = (r) => (r ? Object.assign(r, { pick_live: pickLive(r) }) : null);
  const live = (k) => withLive(rows.find((r) => !r.revoked_at && key(r) === k) || null);
  return {
    picks,
    rows,
    pick(requestId, rosterId) { picks.set(`${requestId}|${rosterId}`, new Date(Date.UTC(2026, 11, 1, 0, 0, ++clock))); },
    untick(requestId, rosterId) {
      picks.delete(`${requestId}|${rosterId}`);
      for (const r of rows) if (r.request_id === requestId && r.roster_id === rosterId && !r.revoked_at) r.revoked_at = new Date();
    },
    pickLive,
    store: {
      getLiveAdvisorLink: jest.fn(async (args) => live(key(args))),
      insertAdvisorLinkIfAbsent: jest.fn(async (link) => {
        const existing = live(key(link));
        if (existing) return { row: existing, created: false };
        const pickedAt = picks.get(`${link.requestId}|${link.rosterId}`);
        if (!pickedAt) return { row: null, created: false };
        const row = {
          id: link.id, cycle_code: link.cycleCode, list_kind: link.listKind, roster_id: link.rosterId, owner_staff: link.ownerStaff,
          request_id: link.requestId, request_number: link.requestNumber, picked_at: pickedAt, token_digest: link.tokenDigest,
          token_ciphertext: link.tokenCiphertext, expires_at: link.expiresAt, revoked_at: null,
        };
        rows.push(row);
        return { row: withLive(row), created: true };
      }),
      updateAdvisorLinkExpiry: jest.fn(async (id, expiresAt) => {
        const r = rows.find((x) => x.id === id && !x.revoked_at);
        if (!r) return null;
        r.expires_at = expiresAt;
        return withLive(r);
      }),
      revokeAdvisorLinkById: jest.fn(async (id) => { const r = rows.find((x) => x.id === id); if (r) r.revoked_at = new Date(); }),
    },
  };
}

/** In-memory migration 118 ledger with the same state rules as advisor-email-store.js. */
function emailLedger(world) {
  const sends = new Map();
  const items = new Map();
  let tick = 0;
  const stamp = () => new Date(Date.UTC(2026, 11, 2, 0, 0, ++tick));
  const scopeOf = (r) => `${r.cycle_code}|${r.list_kind}|${r.roster_id}|${r.owner_staff || ''}`;
  // A link this send lists as new was already in the other, confirmed send.
  const newAlreadySent = (self, other) => (items.get(self.operation_id) || [])
    .some((mine) => mine.section === 'new' && (items.get(other.operation_id) || []).some((theirs) => theirs.linkId === mine.linkId));
  const update = (attempt, guard, patch) => {
    const row = sends.get(attempt.operation_id);
    if (!row || row.lease_token !== attempt.lease_token || !guard(row)) return null;
    Object.assign(row, patch(row), { updated_at: stamp() });
    return { ...row };
  };
  const ledger = {
    sends,
    failRecordSentOnce: false,
    createSendWithItems: jest.fn(async (input) => {
      const row = {
        feedback_digest: input.feedbackDigest, feedback_ciphertext: input.feedbackCiphertext,
        operation_id: input.operationId, cycle_code: input.cycleCode, list_kind: input.listKind, roster_id: input.rosterId,
        owner_staff: input.ownerStaff, recipient_name: input.recipientName, recipient_email: input.recipientEmail,
        from_email: input.fromEmail, acting_user_system_id: input.actingUserSystemId, subject: input.subject,
        message_text: input.messageText, body_sha256: input.bodySha256, preview_hash: input.previewHash, state: 'prepared',
        dynamics_email_id: null, send_requested_at: null, sent_at: null, resolved_by: null, resolved_at: null,
        lease_token: null, locked_until: null, last_error_code: null, created_at: stamp(),
      };
      sends.set(row.operation_id, row);
      items.set(row.operation_id, input.items.map((item) => ({ ...item })));
      return { ...row, item_count: input.items.length };
    }),
    getSend: jest.fn(async (id) => (sends.has(id) ? { ...sends.get(id) } : null)),
    listSendItems: jest.fn(async (id) => (items.get(id) || []).map((item) => {
      const link = world.rows.find((r) => r.id === item.linkId);
      return {
        feedback_title: item.title, feedback_institution: item.institution,
        list_kind: link.list_kind, owner_staff: link.owner_staff, cycle_code: link.cycle_code,
        link_id: item.linkId, section: item.section, position: item.position, request_id: link.request_id,
        request_number: link.request_number, picked_at: link.picked_at, token_digest: link.token_digest,
        token_ciphertext: link.token_ciphertext, expires_at: link.expires_at, revoked_at: link.revoked_at,
        roster_id: link.roster_id, pick_live: world.pickLive(link),
      };
    })),
    getUnresolvedSend: jest.fn(async ({ cycleCode, listKind, rosterId, ownerStaff }) => {
      const scope = `${cycleCode}|${listKind}|${rosterId}|${ownerStaff || ''}`;
      const row = [...sends.values()].find((r) => scopeOf(r) === scope && r.state === 'send_requested');
      return row ? { ...row } : null;
    }),
    getSentSince: jest.fn(async ({ cycleCode, listKind, rosterId, ownerStaff, operationId }) => {
      const scope = `${cycleCode}|${listKind}|${rosterId}|${ownerStaff || ''}`;
      const self = sends.get(operationId);
      const row = [...sends.values()].find((r) => scopeOf(r) === scope && r.state === 'sent'
        && r.operation_id !== operationId && (r.sent_at > self.created_at || newAlreadySent(self, r)));
      return row ? { operation_id: row.operation_id, sent_at: row.sent_at } : null;
    }),
    listCycleSendState: jest.fn(async ({ cycleCode, ownerStaff }) => ({
      links: world.rows.filter((l) => l.cycle_code === cycleCode && !l.revoked_at && (l.list_kind === 'ordinary' || l.owner_staff === ownerStaff))
        .map((l) => {
          const sentAt = [...sends.values()].filter((s) => s.state === 'sent' && (items.get(s.operation_id) || []).some((i) => i.linkId === l.id))
            .map((s) => s.sent_at).sort((a, b) => b - a)[0] || null;
          return { ...l, pick_live: world.pickLive(l), last_sent_at: sentAt,
            has_items: [...items.values()].some((list) => list.some((i) => i.linkId === l.id)) };
        }),
      unresolved: [],
      lastSent: [],
    })),
    claimSend: jest.fn(async (id) => {
      const row = sends.get(id);
      if (!row || ['sent', 'failed'].includes(row.state) || (row.locked_until && row.locked_until > Date.now())) return null;
      Object.assign(row, { lease_token: `lease-${++tick}`, locked_until: Date.now() + 300000, last_error_code: null });
      return { ...row };
    }),
    recordEmailActivity: jest.fn(async (attempt, emailId) => update(attempt, (r) => !r.dynamics_email_id || r.dynamics_email_id === emailId,
      (r) => ({ dynamics_email_id: emailId, state: r.state === 'prepared' ? 'activity_created' : r.state }))),
    // Mirrors the store: under the scope lock, refuse an unresolved send or one sent since this was prepared.
    recordSendRequested: jest.fn(async (attempt) => {
      const row = sends.get(attempt.operation_id);
      const others = [...sends.values()].filter((r) => r !== row && scopeOf(r) === scopeOf(row));
      const pending = others.find((r) => r.state === 'send_requested');
      if (pending) return { row: null, conflict: 'unresolved', other: { ...pending } };
      const later = others.find((r) => r.state === 'sent' && (r.sent_at > row.created_at || newAlreadySent(row, r)));
      if (later) return { row: null, conflict: 'sent_since', other: { ...later } };
      const updated = update(attempt, (r) => Boolean(r.dynamics_email_id), (r) => ({ state: 'send_requested', send_requested_at: r.send_requested_at || stamp() }));
      return { row: updated, conflict: null, other: null };
    }),
    recordDraftReconciled: jest.fn(async (attempt) => update(attempt, (r) => r.state === 'send_requested', () => ({ state: 'activity_created', send_requested_at: null }))),
    recordTerminalFailure: jest.fn(async (attempt) => update(attempt, (r) => r.state === 'send_requested', () => ({ state: 'failed', lease_token: null, locked_until: null }))),
    renewSendLease: jest.fn(async (attempt) => update(attempt, (r) => r.state === 'send_requested', () => ({ locked_until: Date.now() + 300000 }))),
    recordSent: jest.fn(async (attempt) => {
      if (ledger.failRecordSentOnce) { ledger.failRecordSentOnce = false; return null; }
      return update(attempt, (r) => Boolean(r.dynamics_email_id), (r) => ({ state: 'sent', sent_at: r.sent_at || stamp(), lease_token: null, locked_until: null }));
    }),
    recordFailure: jest.fn(async (attempt, error, code) => update(attempt, () => true, () => ({ lease_token: null, locked_until: null, last_error_code: code }))),
    markSentManually: jest.fn(async (id, who) => {
      const row = sends.get(id);
      if (!row || row.state !== 'send_requested' || (row.locked_until && row.locked_until > Date.now())) return null;
      Object.assign(row, { state: 'sent', sent_at: row.sent_at || stamp(), resolved_by: who, resolved_at: stamp(), lease_token: null, locked_until: null });
      return { ...row };
    }),
  };
  return ledger;
}

/** Fake Dynamics email activities. */
function dynamics() {
  const emails = new Map();
  let n = 0;
  const d = {
    emails,
    sendBehaviour: 'accept', // 'accept' | 'throw-unconfirmed' | 'throw-accepted'
    createEmailActivity: jest.fn(async ({ subject, body, from, to, correlationKey, actingUserSystemId }) => {
      const id = `eeeeeeee-eeee-4eee-8eee-${String(++n).padStart(12, '0')}`;
      emails.set(id, {
        activityid: id, subject, description: body, subcategory: correlationKey, statuscode: 1,
        email_activity_parties: [{ participationtypemask: 1, addressused: from, _partyid_value: actingUserSystemId },
          ...to.map((a) => ({ participationtypemask: 2, addressused: a, _partyid_value: 'ffffffff-ffff-4fff-8fff-ffffffffffff' }))],
      });
      return id;
    }),
    getEmailActivity: jest.fn(async (id) => (emails.has(id) ? { ...emails.get(id) } : null)),
    findEmailByCorrelation: jest.fn(async (key) => [...emails.values()].filter((e) => e.subcategory === key)),
    sendEmail: jest.fn(async (id) => {
      if (d.sendBehaviour === 'throw-unconfirmed') throw new Error('timeout');
      emails.get(id).statuscode = 3;
      if (d.sendBehaviour === 'throw-accepted') throw new Error('timeout after accept');
    }),
  };
  return d;
}

const advisorGroup = (world, rosterId = 7, over = {}) => ({
  key: `roster:${rosterId}`, rosterId, name: 'Ada Board', roleType: 'Board', email: 'ada@example.org', onRoster: true,
  proposals: [...world.picks.keys()].map((k) => k.split('|')).filter(([, r]) => Number(r) === rosterId).map(([requestId]) => ({
    requestId, requestNumber: requestId === REQ_A ? '1001' : '1002', title: `Title ${requestId === REQ_A ? '1001' : '1002'}`, institution: 'Caltech',
  })),
  ...over,
});

function setup({ cso = CSO.systemUserId, isolationOn = true } = {}) {
  const world = linkWorld();
  const ledger = emailLedger(world);
  const dyn = dynamics();
  let n = 0;
  const groupOverrides = {};
  const state = { boardDay: BOARD_DAY, signature: 'Jean CSO\nW. M. Keck Foundation' };
  const deps = {
    schemaReady: () => true,
    previewReadOnly: () => false,
    getBoardDates: async () => ({ wmkf_meetingdate: state.boardDay }),
    collation: jest.fn(async ({ listKind }) => ({
      advisors: listKind === 'ordinary' ? [advisorGroup(world, 7, groupOverrides)].filter((g) => g.proposals.length) : [],
    })),
    getCsoSystemUserId: jest.fn(async () => cso),
    isolationOn: () => isolationOn,
    testRecipientsAllowed: jest.fn(async (list) => ({ allowed: list.every((a) => a.endsWith('@wmkeck.org')) })),
    staffVersionReady: jest.fn(async (requestId) => requestId === REQ_A),
    resolveSignature: jest.fn(async () => state.signature),
    store: world.store,
    emailStore: ledger,
    mint: mintScopedToken,
    seal: (jwt) => `sealed:${jwt}`,
    unseal: (text) => String(text).replace(/^sealed:/, ''),
    createEmailActivity: dyn.createEmailActivity,
    getEmailActivity: dyn.getEmailActivity,
    findEmailByCorrelation: dyn.findEmailByCorrelation,
    sendEmail: dyn.sendEmail,
    impersonationEnabled: () => true,
    getSettingStrict: jest.fn(async () => ({ found: false })),
    prefs: { listByOwnerAndKey: jest.fn(async () => []), create: jest.fn(), update: jest.fn() },
    randomUUID: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    now: () => new Date(),
  };
  return { world, ledger, dyn, deps, state, groupOverrides };
}

const PREPARE = { cycleCode: 'J27', listKind: 'ordinary', rosterId: 7, subject: 'Proposals for {{name}}', message: 'Dear {{name}},\n\nPlease look.' };

describe('who may send', () => {
  test('ordinary emails only by the CSO; refused with no CSO or an unreadable assignment', async () => {
    const { world, deps } = setup();
    world.pick(REQ_A, 7);
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: STAFF }, deps)).rejects.toMatchObject({ httpStatus: 403, code: 'advisor_email_not_cso' });
    deps.getCsoSystemUserId.mockResolvedValueOnce(null);
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_cso_unassigned' });
    deps.getCsoSystemUserId.mockRejectedValueOnce(new Error('corrupt'));
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ httpStatus: 503 });
    expect(world.rows).toHaveLength(0);
  });

  test('the sender is the Azure address only; no fallback', async () => {
    const { world, deps } = setup();
    world.pick(REQ_A, 7);
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: { systemUserId: CSO.systemUserId, email: 'cso@wmkeck.org' } }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_sender_invalid' });
  });

  test('test emails: any staff member, only with isolation on, only to themselves', async () => {
    const { deps } = setup({ isolationOn: false });
    await expect(prepareAdvisorEmailSend({ ...PREPARE, listKind: 'test', actor: STAFF }, deps)).rejects.toMatchObject({ code: 'advisor_email_test_isolation_off' });
  });

  test('a read-only preview refuses', async () => {
    const { world, deps } = setup();
    world.pick(REQ_A, 7);
    deps.previewReadOnly = () => true;
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ httpStatus: 403 });
  });
});

function openFeedback(preview, ledger) {
  const token = preview.html.match(/feedback\/([^"]+)/)[1];
  return verifyFeedbackToken(token, ledger, () => true);
}

test('a pre-migration preview dispatches the exact original individual links', async () => {
  const { world, ledger, dyn, deps, state } = setup();
  world.pick(REQ_A, 7);
  world.pick(REQ_B, 7);
  const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
  const row = ledger.sends.get(preview.operationId);
  const items = world.rows.map(link => ({ linkId: link.id, section: 'new' }));
  const html = renderAdvisorEmailHtml({
    message: row.message_text, signature: state.signature, earlierItems: [],
    newItems: preview.proposals.map((proposal, i) => ({
      ...proposal, url: 'https://apps.example.org/api/external/advisor-proposal/' + deps.unseal(world.rows[i].token_ciphertext),
    })),
  });
  const previewHash = computePreviewHash({
    html, fromEmail: row.from_email, recipientEmail: row.recipient_email, subject: row.subject, items,
  });
  Object.assign(row, { feedback_digest: null, feedback_ciphertext: null, body_sha256: sha256(html), preview_hash: previewHash });
  const stored = await ledger.listSendItems(preview.operationId);
  ledger.listSendItems.mockResolvedValue(stored.map(item => ({ ...item, feedback_title: null, feedback_institution: null })));
  await sendAdvisorEmail({ operationId: preview.operationId, previewHash, actor: CSO }, deps);
  expect(html.match(/advisor-proposal\//g)).toHaveLength(2);
  expect(dyn.createEmailActivity.mock.calls[0][0].body).toBe(html);
});

describe('prepare', () => {
  test('first email: every proposal new, exact preview, attempt recorded with no URL', async () => {
    const { world, ledger, deps } = setup();
    world.pick(REQ_A, 7);
    world.pick(REQ_B, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    expect(deps.collation).toHaveBeenCalledWith({ cycleCode: 'J27', listKind: 'ordinary', strictNames: true, namesForRosterId: 7 });
    expect(preview).toMatchObject({ from: 'cso@wmkeck.org', to: 'ada@example.org', subject: 'Proposals for Ada Board', missingStaffVersion: ['1002'] });
    expect(preview.proposals.map((p) => [p.requestNumber, p.section, p.institution])).toEqual([['1001', 'new', 'Caltech'], ['1002', 'new', 'Caltech']]);
    expect(preview.html.match(/href=/g)).toHaveLength(1);
    expect(preview.html).not.toContain('/advisor-proposal/');
    expect(preview.html).toContain('Dear Ada Board,');
    expect(preview.html).toContain('https://apps.example.org/external/proposal-list/feedback/');
    expect(preview.html).toContain('W. M. Keck Foundation');
    const row = ledger.sends.get(preview.operationId);
    expect(row.message_text).toBe('Dear Ada Board,\n\nPlease look.');
    expect(JSON.stringify(row)).not.toContain('http');
    expect(world.rows).toHaveLength(2);
  });

  test('refuses no ticks, no Board date, an invalid advisor, and someone off the roster', async () => {
    const { world, deps, state, groupOverrides } = setup();
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ httpStatus: 404, code: 'advisor_email_nothing_ticked' });
    world.pick(REQ_A, 7);
    await expect(prepareAdvisorEmailSend({ ...PREPARE, rosterId: 'x', actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_advisor_invalid' });
    state.boardDay = null;
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_meeting_date_missing' });
    state.boardDay = BOARD_DAY;
    groupOverrides.onRoster = false;
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_nothing_ticked' });
    expect(world.rows).toHaveLength(0);
  });

  test('refuses an invalid template, a missing roster email, a passed Board date', async () => {
    const { world, deps, state, groupOverrides } = setup();
    world.pick(REQ_A, 7);
    await expect(prepareAdvisorEmailSend({ ...PREPARE, subject: 'Hi {{date}}', actor: CSO }, deps)).rejects.toMatchObject({ httpStatus: 400 });
    groupOverrides.email = null;
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_no_recipient' });
    delete groupOverrides.email;
    state.boardDay = '2020-01-01';
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_meeting_date_passed' });
  });
});

describe('send', () => {
  test('sends once through Dynamics with a correlation key, one To and no CC; a repeat reports the same send', async () => {
    const { world, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    const result = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
    expect(result).toMatchObject({ reused: false, send: { state: 'sent', recipientEmail: 'ada@example.org' } });
    expect(dyn.createEmailActivity).toHaveBeenCalledTimes(1);
    const call = dyn.createEmailActivity.mock.calls[0][0];
    expect(call).toMatchObject({ to: ['ada@example.org'], from: 'cso@wmkeck.org', correlationKey: `wmkf-advisor-email:${preview.operationId}`, noFallback: true });
    expect(call.body).toBe(preview.html);
    expect(call.cc).toBeUndefined();
    const again = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
    expect(again.reused).toBe(true);
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('a double click dispatches once', async () => {
    const { world, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    const args = { operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO };
    const results = await Promise.allSettled([sendAdvisorEmail(args, deps), sendAdvisorEmail(args, deps)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason).toMatchObject({ code: 'advisor_email_in_progress' });
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('two previews of one advisor: the second is refused after the first goes out', async () => {
    const { world, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const first = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    const second = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    await sendAdvisorEmail({ operationId: first.operationId, previewHash: first.previewHash, actor: CSO }, deps);
    await expect(sendAdvisorEmail({ operationId: second.operationId, previewHash: second.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_stale' });
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
  });

  test('a second preview whose freshness check ran before the first went out is still refused at send intent', async () => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const first = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    const second = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    await sendAdvisorEmail({ operationId: first.operationId, previewHash: first.previewHash, actor: CSO }, deps);
    // The second send's freshness check saw nothing: it ran before the first was recorded as sent.
    ledger.getSentSince.mockResolvedValue(null);
    await expect(sendAdvisorEmail({ operationId: second.operationId, previewHash: second.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_stale' });
    expect(ledger.recordSendRequested).toHaveBeenCalledTimes(2);
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['a second To', (parties) => [...parties, { participationtypemask: 2, addressused: 'someone@else.org' }]],
    ['a CC bound only by its lookup', (parties) => [...parties, { participationtypemask: 3, addressused: null, _partyid_value: 'abababab-abab-4bab-8bab-abababababab' }]],
    ['a BCC with an empty address', (parties) => [...parties, { participationtypemask: 4, addressused: '' }]],
    ['a second sender', (parties) => [...parties, { participationtypemask: 1, addressused: null }]],
  ])('a draft changed in Dynamics after the checks (%s) is never dispatched', async (_label, change) => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    const renew = ledger.renewSendLease.getMockImplementation();
    const read = dyn.getEmailActivity.getMockImplementation();
    ledger.renewSendLease.mockImplementationOnce(async (attempt) => {
      const renewed = await renew(attempt);
      dyn.getEmailActivity.mockImplementationOnce(async (id) => {
        const email = await read(id);
        return { ...email, email_activity_parties: change(email.email_activity_parties) };
      });
      return renewed;
    });
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_mismatch' });
    expect(dyn.sendEmail).not.toHaveBeenCalled();
    expect(ledger.sends.get(preview.operationId).state).toBe('failed');
    expect(await openFeedback(preview, ledger)).toBeNull();
    // The failed row blocks nothing: a fresh preview can be sent.
    const again = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    await sendAdvisorEmail({ operationId: again.operationId, previewHash: again.previewHash, actor: CSO }, deps);
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
  });

  function failFinalRead(ledger, dyn, error) {
    const renew = ledger.renewSendLease.getMockImplementation();
    ledger.renewSendLease.mockImplementationOnce(async (attempt) => {
      const renewed = await renew(attempt);
      dyn.getEmailActivity.mockImplementationOnce(async () => { throw error; });
      return renewed;
    });
  }
  const notFound = () => Object.assign(new Error('Not found'), { serviceName: 'dataverse', status: 404, dataverseCode: '0x80040217' });

  test('a draft deleted before dispatch closes the send, so a new preview can go', async () => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    failFinalRead(ledger, dyn, notFound());
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_draft_missing' });
    expect(ledger.sends.get(preview.operationId).state).toBe('failed');
    expect(await openFeedback(preview, ledger)).toBeNull();
    expect(dyn.sendEmail).not.toHaveBeenCalled();
    const again = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    await sendAdvisorEmail({ operationId: again.operationId, previewHash: again.previewHash, actor: CSO }, deps);
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
  });

  describe('institution AKA (plan 2026-12-19)', () => {
    const unreadable = () => Object.assign(new Error('Institution names could not be read. Try again.'), { httpStatus: 503, code: 'institution_names_unavailable' });
    const renamed = (deps) => {
      const original = deps.collation.getMockImplementation();
      deps.collation.mockImplementation(async (args) => {
        const out = await original(args);
        return { advisors: out.advisors.map((g) => ({ ...g, proposals: g.proposals.map((p) => ({ ...p, institution: 'Caltech U' })) })) };
      });
    };

    test('an AKA edited between preview and send makes the preview stale; nothing is created or sent', async () => {
      const { world, dyn, deps } = setup();
      world.pick(REQ_A, 7);
      const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
      renamed(deps);
      await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
        .rejects.toMatchObject({ code: 'advisor_email_stale' });
      expect(dyn.createEmailActivity).not.toHaveBeenCalled();
      expect(dyn.sendEmail).not.toHaveBeenCalled();
    });

    test('unreadable names before the Dynamics email exists: nothing created, the same preview sends on retry', async () => {
      const { world, dyn, deps } = setup();
      world.pick(REQ_A, 7);
      const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
      deps.collation.mockRejectedValueOnce(unreadable());
      await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
        .rejects.toMatchObject({ code: 'institution_names_unavailable', httpStatus: 503 });
      expect(dyn.createEmailActivity).not.toHaveBeenCalled();
      const retry = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
      expect(retry.send.state).toBe('sent');
      expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
    });

    test('unreadable names after the Dynamics email exists: not sent, the retry reuses that email and sends once', async () => {
      const { world, ledger, dyn, deps } = setup();
      world.pick(REQ_A, 7);
      const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
      const original = deps.collation.getMockImplementation();
      deps.collation
        .mockImplementationOnce(original) // the check before the email is created
        .mockRejectedValueOnce(unreadable()); // the check before it is sent
      await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
        .rejects.toMatchObject({ code: 'institution_names_unavailable', httpStatus: 503 });
      expect(dyn.createEmailActivity).toHaveBeenCalledTimes(1);
      expect(dyn.sendEmail).not.toHaveBeenCalled();
      expect(ledger.sends.get(preview.operationId).state).toBe('activity_created');
      expect(await openFeedback(preview, ledger)).toBeNull();
      const retry = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
      expect(retry.send.state).toBe('sent');
      expect(dyn.createEmailActivity).toHaveBeenCalledTimes(1);
      expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
    });
  });

  test('a Dynamics read error before dispatch sends nothing and leaves the same preview sendable', async () => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    failFinalRead(ledger, dyn, new Error('socket hang up'));
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_dynamics_unavailable', httpStatus: 503 });
    expect(ledger.sends.get(preview.operationId).state).toBe('activity_created');
    expect(await openFeedback(preview, ledger)).toBeNull();
    expect(dyn.sendEmail).not.toHaveBeenCalled();
    const retry = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
    expect(retry.send.state).toBe('sent');
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
    expect(dyn.createEmailActivity).toHaveBeenCalledTimes(1);
  });

  test('a send the transport refused before its POST is reset, not left unconfirmed', async () => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    dyn.sendEmail.mockImplementationOnce(async () => { throw Object.assign(new Error('could not be read'), { dispatched: false }); });
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_not_dispatched', httpStatus: 503 });
    expect(ledger.sends.get(preview.operationId).state).toBe('activity_created');
    expect(await openFeedback(preview, ledger)).toBeNull();
    // Another preview is not blocked, and the same preview can be retried.
    await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    const retry = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
    expect(retry.send.state).toBe('sent');
  });

  test('a close that cannot be recorded is reported, not swallowed', async () => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    failFinalRead(ledger, dyn, notFound());
    ledger.recordTerminalFailure.mockResolvedValueOnce(null);
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_persist_failed' });
    expect(dyn.sendEmail).not.toHaveBeenCalled();
  });

  test('only the preview reviewed, by the staff member who prepared it, may be sent', async () => {
    const { world, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: 'f'.repeat(64), actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_preview_mismatch' });
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: STAFF }, deps)).rejects.toMatchObject({ httpStatus: 404 });
  });

  test.each([
    ['an untick', ({ world }) => world.untick(REQ_A, 7), /removed|left the roster/],
    ['a new tick', ({ world }) => world.pick(REQ_B, 7), /proposals changed/],
    ['a roster email change', ({ groupOverrides }) => { groupOverrides.email = 'ada@new.example.org'; }, /email address changed/],
    ['a Board date change', ({ state }) => { state.boardDay = LATER_DAY; }, /end date changed/],
    ['a signature change', ({ state }) => { state.signature = 'Someone Else'; }, /signature changed/],
    ['a title change', ({ groupOverrides }) => { groupOverrides.proposals = [{ requestId: REQ_A, requestNumber: '1001', title: 'Renamed', institution: 'Caltech' }]; }, /title/],
    ['the CSO role moving', ({ deps }) => { deps.getCsoSystemUserId.mockResolvedValue(STAFF.systemUserId); }, /Only the CSO/],
  ])('%s after the preview is refused and nothing is sent', async (_label, change, message) => {
    const context = setup();
    context.world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, context.deps);
    change(context);
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, context.deps)).rejects.toThrow(message);
    expect(context.dyn.sendEmail).not.toHaveBeenCalled();
  });

  test('accepted by Dynamics but not recorded: the retry reconciles without a second dispatch', async () => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    ledger.failRecordSentOnce = true;
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_persist_failed' });
    expect(await openFeedback(preview, ledger)).toBeTruthy();
    const retry = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
    expect(retry).toMatchObject({ reused: true, send: { state: 'sent' } });
    expect(dyn.sendEmail).toHaveBeenCalledTimes(1);
    expect(dyn.createEmailActivity).toHaveBeenCalledTimes(1);
  });

  test('an unconfirmed send blocks another email to that person until marked as sent', async () => {
    const { world, ledger, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    dyn.sendBehaviour = 'throw-unconfirmed';
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps))
      .rejects.toMatchObject({ httpStatus: 202, code: 'advisor_email_unconfirmed' });
    await expect(prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_unresolved' });
    expect(await openFeedback(preview, ledger)).toBeTruthy();
    await expect(markAdvisorEmailSent({ operationId: preview.operationId, actor: STAFF }, deps)).rejects.toMatchObject({ code: 'advisor_email_not_cso' });
    const marked = await markAdvisorEmailSent({ operationId: preview.operationId, actor: CSO }, deps);
    expect(marked.send).toMatchObject({ state: 'sent', resolvedManually: true });
    expect(await openFeedback(preview, ledger)).toBeTruthy();
    expect(ledger.sends.get(preview.operationId).resolved_by).toBe(CSO.systemUserId);
  });

  test('a send whose transport error hid an acceptance is recorded as sent', async () => {
    const { world, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    dyn.sendBehaviour = 'throw-accepted';
    const result = await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
    expect(result.send.state).toBe('sent');
  });

  test('a follow-up puts the new proposal on top and repeats the earlier one for reference', async () => {
    const { world, deps } = setup();
    world.pick(REQ_A, 7);
    const first = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    await sendAdvisorEmail({ operationId: first.operationId, previewHash: first.previewHash, actor: CSO }, deps);
    world.pick(REQ_B, 7);
    const second = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    expect(second.proposals.map((p) => [p.requestNumber, p.section])).toEqual([['1002', 'new'], ['1001', 'earlier']]);
    expect(second.html.indexOf('New proposals')).toBeLessThan(second.html.indexOf('Proposals sent earlier'));
  });

  test('without sender impersonation nothing is sent', async () => {
    const { world, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
    deps.impersonationEnabled = () => false;
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps)).rejects.toMatchObject({ httpStatus: 503 });
    expect(dyn.createEmailActivity).not.toHaveBeenCalled();
  });
});

describe('test sends', () => {
  test('go only to the signed-in staff member and never use ordinary proposals', async () => {
    const { world, dyn, deps } = setup();
    world.pick(REQ_A, 7);
    deps.collation.mockImplementation(async ({ listKind }) => ({
      advisors: listKind === 'test' ? [{ ...advisorGroup(world, 7), proposals: [{ requestId: REQ_B, requestNumber: '1002', title: 'Test 1002', institution: null }] }] : [],
    }));
    world.pick(REQ_B, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, listKind: 'test', actor: STAFF }, deps);
    expect(preview.to).toBe('pd@wmkeck.org');
    expect(preview.proposals.map((p) => p.requestNumber)).toEqual(['1002']);
    await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: STAFF }, deps);
    expect(dyn.createEmailActivity.mock.calls[0][0].to).toEqual(['pd@wmkeck.org']);
  });

  test('only the staff member who sent a test email may mark it as sent', async () => {
    const { world, dyn, deps } = setup();
    deps.collation.mockImplementation(async ({ listKind }) => ({
      advisors: listKind === 'test' ? [{ ...advisorGroup(world, 7), proposals: [{ requestId: REQ_B, requestNumber: '1002', title: 'Test 1002', institution: null }] }] : [],
    }));
    world.pick(REQ_B, 7);
    const preview = await prepareAdvisorEmailSend({ ...PREPARE, listKind: 'test', actor: STAFF }, deps);
    dyn.sendBehaviour = 'throw-unconfirmed';
    await expect(sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: STAFF }, deps))
      .rejects.toMatchObject({ httpStatus: 202 });
    await expect(markAdvisorEmailSent({ operationId: preview.operationId, actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_not_found' });
    expect(await markAdvisorEmailSent({ operationId: preview.operationId, actor: STAFF }, deps)).toMatchObject({ send: { state: 'sent' } });
  });

  test('refused when the staff address is not allowed for test request email', async () => {
    const { world, deps } = setup();
    deps.collation.mockImplementation(async ({ listKind }) => ({ advisors: listKind === 'test' ? [advisorGroup(world, 7)] : [] }));
    world.pick(REQ_A, 7);
    await expect(prepareAdvisorEmailSend({ ...PREPARE, listKind: 'test', actor: { ...STAFF, azureEmail: 'pd@gmail.com' } }, deps))
      .rejects.toMatchObject({ code: 'advisor_email_test_recipient_refused' });
  });
});

describe('saved wording', () => {
  test('personal over shared over built-in', async () => {
    const { deps } = setup();
    expect(await getAdvisorEmailTemplate({ actor: CSO }, deps)).toMatchObject({ source: 'built_in', subject: ADVISOR_EMAIL_SEED.subject });
    deps.getSettingStrict.mockImplementation(async (key) => ({ found: true, value: key.endsWith('subject') ? 'Shared' : 'Shared body' }));
    expect(await getAdvisorEmailTemplate({ actor: CSO }, deps)).toMatchObject({ source: 'shared', subject: 'Shared' });
    deps.prefs.listByOwnerAndKey.mockResolvedValue([{ wmkf_preferencevalue: JSON.stringify({ subject: 'Mine', body: 'Hi {{name}}' }) }]);
    expect(await getAdvisorEmailTemplate({ actor: CSO }, deps)).toMatchObject({ source: 'personal', subject: 'Mine', message: 'Hi {{name}}' });
  });

  test('save is verified by reading it back', async () => {
    const { deps } = setup();
    const stored = [];
    deps.prefs.listByOwnerAndKey.mockImplementation(async () => stored.map((value) => ({ wmkf_appuserpreferenceid: 'p1', wmkf_preferencevalue: value })));
    deps.prefs.create.mockImplementation(async (row) => { stored.push(row.wmkf_preferencevalue); });
    expect(await saveAdvisorEmailTemplate({ subject: 'S', message: 'Dear {{name}}', actor: CSO }, deps)).toEqual({ saved: true });
    expect(deps.prefs.create).toHaveBeenCalledWith(expect.objectContaining({ wmkf_preferencekey: 'advisor_email_template', 'ownerid@odata.bind': `/systemusers(${CSO.systemUserId})` }));
    deps.prefs.create.mockImplementation(async () => {});
    stored.length = 0;
    await expect(saveAdvisorEmailTemplate({ subject: 'S', message: 'x', actor: CSO }, deps)).rejects.toMatchObject({ code: 'advisor_email_template_unconfirmed' });
    await expect(saveAdvisorEmailTemplate({ subject: 'S', message: '{{bad}}', actor: CSO }, deps)).rejects.toMatchObject({ httpStatus: 400 });
  });
});

test('a confirmed feedback email keeps its own selection through additions, untick, re-tick and expiry', async () => {
  const { world, ledger, deps, state } = setup();
  world.pick(REQ_A, 7);
  const preview = await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
  const token = preview.html.match(/feedback\/([^"]+)/)[1];
  const open = () => verifyFeedbackToken(token, ledger, () => true);
  expect(await open()).toBeNull();
  await sendAdvisorEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: CSO }, deps);
  expect(await verifyFeedbackToken(token, ledger, () => false)).toBeNull();
  expect(await verifyFeedbackToken(deps.unseal(world.rows[0].token_ciphertext), ledger, () => true)).toBeNull();
  world.pick(REQ_B, 7);
  state.boardDay = LATER_DAY;
  await prepareAdvisorEmailSend({ ...PREPARE, actor: CSO }, deps);
  expect(world.rows).toHaveLength(2);
  const exp = JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).exp;
  expect(exp * 1000).toBeGreaterThan(world.rows[0].expires_at.getTime());
  expect(publicFeedback(await open()).items).toEqual([{ number: '1001', title: expect.any(String), institution: 'Caltech' }]);
  const first = world.rows[0];
  const end = first.expires_at;
  first.expires_at = new Date(0);
  expect(await open()).toBeNull();
  first.expires_at = end;
  world.untick(REQ_A, 7);
  expect(await open()).toBeNull();
  world.pick(REQ_A, 7);
  first.revoked_at = null; // An untick race must still fail the generation check.
  expect(await open()).toBeNull();
});
