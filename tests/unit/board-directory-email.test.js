/** @jest-environment node */
// Emailing personal All proposals links (plan step A, "Sending by email").
// The store is an in-memory stand-in with the same one-email-per-link rule as
// migration 131's partial unique index; tests/integration/board-directory-email-sends.pg.test.js
// proves the real store.
jest.mock('@vercel/postgres', () => ({ sql: jest.fn(), db: {} }));
jest.mock('../../lib/services/proposal-lists/advisor-email-service.js', () => ({ ADVISOR_EMAIL_DEPENDENCIES: {} }));
jest.mock('../../lib/services/board-writeups/config.js', () => ({ getRole: jest.fn() }));

const {
  prepareDirectoryEmail, sendDirectoryEmail, markDirectoryEmailSent, markDirectoryLinkSentByHand,
  maySendDirectoryEmail, getDirectoryEmailTemplate, _internal,
} = require('../../lib/services/board-directory/email-service');

const CSO = 'aaaaaaaa-0000-4000-8000-000000000001';
const SUPER = 'aaaaaaaa-0000-4000-8000-000000000002';
const OTHER = 'aaaaaaaa-0000-4000-8000-000000000003';
const LINK = 'bbbbbbbb-0000-4000-8000-000000000001';
const EMAIL_ID = 'cccccccc-0000-4000-8000-000000000001';
const CUTOFF = '2027-06-10T07:00:00.000Z';
const ORIGIN = 'https://apps.example.org';
const RESERVING = ['send_requested', 'sent', 'sent_by_hand'];
const NOW = '2027-01-05T00:00:00.000Z';

function fakeStore() {
  const rows = new Map();
  let lease = 0;
  const conflict = (row, next) => RESERVING.includes(next)
    && [...rows.values()].some((other) => other.operation_id !== row.operation_id && other.link_id === row.link_id && RESERVING.includes(other.state));
  const update = (attempt, guard, patch) => {
    const row = rows.get(attempt.operation_id);
    if (!row || !guard(row)) return null;
    Object.assign(row, patch(row));
    return { ...row };
  };
  const leased = (attempt) => (row) => row.lease_token === attempt.lease_token;
  return {
    rows,
    calls: [],
    async createSend(input) {
      const row = { operation_id: input.operationId, link_id: input.linkId, state: 'prepared', acting_user_system_id: input.actingUserSystemId,
        recipient_name: input.recipientName, recipient_email: input.recipientEmail, from_email: input.fromEmail, subject: input.subject,
        message_text: input.messageText, body_sha256: input.bodySha256, preview_hash: input.previewHash, dynamics_email_id: null,
        send_requested_at: null, dispatch_attempted_at: null, sent_at: null, lease_token: null };
      rows.set(row.operation_id, row);
      return { ...row };
    },
    async getSend(id) { return rows.has(id) ? { ...rows.get(id) } : null; },
    async getReserving(linkId) { const row = [...rows.values()].find((r) => r.link_id === linkId && RESERVING.includes(r.state)); return row ? { ...row } : null; },
    async listReserving(ids) { return [...rows.values()].filter((r) => ids.includes(r.link_id) && RESERVING.includes(r.state)); },
    async claimSend(id) {
      const row = rows.get(id);
      if (!row || ['sent', 'failed', 'sent_by_hand'].includes(row.state) || row.lease_token) return null;
      row.lease_token = `lease-${++lease}`;
      return { ...row };
    },
    async recordEmailActivity(attempt, emailId) {
      return update(attempt, leased(attempt), (row) => ({ dynamics_email_id: row.dynamics_email_id || emailId, state: row.state === 'prepared' ? 'activity_created' : row.state }));
    },
    async recordSendRequested(attempt) {
      const row = rows.get(attempt.operation_id);
      if (conflict(row, 'send_requested')) return { row: null, conflict: 'reserved' };
      return { row: update(attempt, (r) => leased(attempt)(r) && r.dynamics_email_id, (r) => ({ state: 'send_requested', send_requested_at: r.send_requested_at || NOW })), conflict: null };
    },
    async recordDispatchAttempted(attempt) {
      this.calls.push('dispatch_attempted');
      return update(attempt, (r) => leased(attempt)(r) && r.state === 'send_requested', () => ({ dispatch_attempted_at: NOW }));
    },
    async releaseUndispatched(attempt, { refused = false } = {}) {
      this.calls.push(refused ? 'release_refused' : 'release');
      return update(attempt, (r) => leased(attempt)(r) && r.state === 'send_requested' && (!r.dispatch_attempted_at || refused),
        () => ({ state: 'activity_created', send_requested_at: null, dispatch_attempted_at: null }));
    },
    async recordTerminalFailure(attempt) {
      return update(attempt, leased(attempt), () => ({ state: 'failed', lease_token: null }));
    },
    async renewSendLease(attempt) { return update(attempt, leased(attempt), () => ({})); },
    async recordSent(attempt) {
      const row = rows.get(attempt.operation_id);
      if (conflict(row, 'sent')) return null;
      return update(attempt, leased(attempt), () => ({ state: 'sent', sent_at: NOW, lease_token: null }));
    },
    async recordFailure(attempt) { return update(attempt, () => true, () => ({ lease_token: null })); },
    async markSentManually(id, by) {
      const row = rows.get(id);
      if (!row || row.state !== 'send_requested' || row.lease_token) return null;
      Object.assign(row, { state: 'sent', sent_at: NOW, resolved_by: by, resolved_at: NOW });
      return { ...row };
    },
    async recordSentByHand({ operationId, linkId, recipientName }) {
      if ([...rows.values()].some((r) => r.link_id === linkId && RESERVING.includes(r.state))) return null;
      const row = { operation_id: operationId, link_id: linkId, state: 'sent_by_hand', recipient_name: recipientName, sent_at: NOW, resolved_at: NOW };
      rows.set(operationId, row);
      return { ...row };
    },
  };
}

function setup({ scope = 'production:J27', overrides = {} } = {}) {
  const store = fakeStore();
  const link = { id: LINK, scope, roster_id: '7', recipient_name: 'Ada Board', email: 'ada@example.org', expires_at: CUTOFF,
    token_digest: 'digest:token-1', token_ciphertext: 'sealed', revoked_at: null };
  const activity = { activityid: EMAIL_ID, statuscode: 1, subject: null, description: null, subcategory: null, email_activity_parties: [] };
  const deps = {
    enabled: () => true,
    previewReadOnly: () => false,
    getCsoSystemUserId: async () => CSO,
    getUserRole: async (profileId) => (profileId === 99 ? 'superuser' : 'read_write'),
    readLink: async (id) => (id === LINK ? { ...link } : null),
    cutoff: async () => CUTOFF,
    members: async () => [{ rosterId: 7, name: 'Ada Board', email: 'ada@example.org' }],
    unseal: () => 'token-1',
    hashToken: (token) => 'digest:' + token,
    verifyToken: async (token) => (token === 'token-1' ? { id: LINK } : null),
    baseUrl: () => ORIGIN,
    approvedPublicOrigin: () => null,
    resolveSignature: async () => 'Sam Sender',
    emailStore: store,
    createEmailActivity: jest.fn(async (input) => {
      Object.assign(activity, { subject: input.subject, description: input.body, subcategory: input.correlationKey,
        email_activity_parties: [{ participationtypemask: 1, addressused: input.from, _partyid_value: input.actingUserSystemId }, ...input.to.map((to) => ({ participationtypemask: 2, addressused: to }))] });
      return EMAIL_ID;
    }),
    getEmailActivity: jest.fn(async () => ({ ...activity })),
    findEmailByCorrelation: jest.fn(async () => []),
    sendEmail: jest.fn(async () => { activity.statuscode = 3; store.calls.push('send'); }),
    impersonationEnabled: () => true,
    prefs: { listByOwnerAndKey: async () => [] },
    randomUUID: (() => { let n = 0; return () => `dddddddd-0000-4000-8000-${String(++n).padStart(12, '0')}`; })(),
    now: () => new Date('2027-01-05T00:00:00Z'),
    ...overrides,
  };
  return { store, link, activity, deps };
}

const cso = { systemUserId: CSO, azureEmail: 'cso@example.org', profileId: 1 };
const template = { subject: 'Proposals', message: 'Dear {{name}},\n\nHere they are.' };

const ORIGINAL_ENV = process.env;
beforeEach(() => { process.env = { ...ORIGINAL_ENV, BOARD_DIRECTORY_READY: 'on', VERCEL_ENV: 'production', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com' }; });
afterEach(() => { process.env = ORIGINAL_ENV; });

async function prepared(env, actor = cso) {
  return prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', ...template, actor, requestOrigin: ORIGIN }, env.deps);
}

describe('who may send', () => {
  test('the CSO and a superuser may send; other staff and a profile-less session may not', async () => {
    const { deps } = setup();
    expect(await maySendDirectoryEmail(cso, deps)).toBe(true);
    expect(await maySendDirectoryEmail({ systemUserId: SUPER, profileId: 99 }, deps)).toBe(true);
    expect(await maySendDirectoryEmail({ systemUserId: OTHER, profileId: 2 }, deps)).toBe(false);
    expect(await maySendDirectoryEmail({ systemUserId: OTHER, profileId: null }, deps)).toBe(false);
    expect(await maySendDirectoryEmail({ systemUserId: OTHER, profileId: 2 }, { ...deps, getCsoSystemUserId: async () => { throw new Error('down'); } })).toBe(false);
  });

  test('other staff cannot prepare, mark sent, or mark sent by hand', async () => {
    const env = setup();
    const other = { systemUserId: OTHER, azureEmail: 'other@example.org', profileId: 2 };
    await expect(prepared(env, other)).rejects.toMatchObject({ code: 'directory_email_not_allowed' });
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', actor: other }, env.deps)).rejects.toMatchObject({ code: 'directory_email_not_allowed' });
    expect(env.store.rows.size).toBe(0);
  });
});

describe('prepare', () => {
  test('production: the email goes to the Board member and holds the link once', async () => {
    const env = setup();
    const preview = await prepared(env);
    expect(preview).toMatchObject({ to: 'ada@example.org', from: 'cso@example.org', subject: 'Proposals', toSender: false });
    expect(preview.html).toContain(`${ORIGIN}/external/proposal-list/directory/token-1`);
    expect(preview.html).toContain('Dear Ada Board,');
    const row = env.store.rows.get(preview.operationId);
    expect(row).toMatchObject({ state: 'prepared', recipient_email: 'ada@example.org', link_id: LINK });
    expect(JSON.stringify(row)).not.toContain('token-1');
  });

  test('outside Production the email goes only to the sender', async () => {
    const env = setup({ scope: 'sandbox:J27' });
    // cycleOfScope reads this environment as sandbox.
    process.env = { ...process.env, VERCEL_ENV: 'preview', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };
    const preview = await prepared(env);
    expect(preview).toMatchObject({ to: 'cso@example.org', toSender: true });
    const sent = await sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps);
    expect(sent.send.state).toBe('sent');
    expect(env.deps.createEmailActivity).toHaveBeenCalledWith(expect.objectContaining({ to: ['cso@example.org'] }));
  });

  test.each([
    ['a revoked link', { readLink: async () => ({ id: LINK, scope: 'production:J27', revoked_at: 'yesterday' }) }, 'directory_email_stale'],
    ['a moved Board meeting', { cutoff: async () => '2027-06-11T07:00:00.000Z' }, 'directory_email_stale'],
    ['a changed roster address', { members: async () => [{ rosterId: 7, email: 'new@example.org' }] }, 'directory_email_stale'],
    ['a person no longer on the roster', { members: async () => [] }, 'directory_email_stale'],
    ['a token the reader rejects (retired key, reader off)', { verifyToken: async () => null }, 'directory_email_stale'],
    ['a token that does not match its digest', { unseal: () => 'other' }, 'directory_email_stale'],
    ['a link built for another site', { baseUrl: () => 'https://elsewhere.example.org' }, 'directory_email_origin_mismatch'],
    ['another cycle', { readLink: async () => ({ id: LINK, scope: 'production:D27' }) }, 'directory_email_link_missing'],
  ])('refuses %s', async (_, overrides, code) => {
    const env = setup({ overrides });
    await expect(prepared(env)).rejects.toMatchObject({ code });
    expect(env.store.rows.size).toBe(0);
  });

  test('a Production link may use the approved public origin; a sandbox link may not', async () => {
    const env = setup({ overrides: { baseUrl: () => 'https://public.example.org', approvedPublicOrigin: () => 'https://public.example.org' } });
    await expect(prepared(env)).resolves.toMatchObject({ to: 'ada@example.org' });
    const sandbox = setup({ scope: 'sandbox:J27', overrides: { baseUrl: () => 'https://public.example.org', approvedPublicOrigin: () => 'https://public.example.org' } });
    process.env = { ...process.env, VERCEL_ENV: 'preview', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };
    await expect(prepared(sandbox)).rejects.toMatchObject({ code: 'directory_email_origin_mismatch' });
  });

  test('the approved public origin is trusted only on the Production deployment', () => {
    const { DIRECTORY_EMAIL_DEPENDENCIES } = require('../../lib/services/board-directory/email-service');
    process.env = { ...process.env, VERCEL_ENV: 'production', DELIBERATION_BRIEFING_PUBLIC_BASE_URL: 'https://public.example.org' };
    expect(DIRECTORY_EMAIL_DEPENDENCIES.approvedPublicOrigin()).toBe('https://public.example.org');
    process.env = { ...process.env, VERCEL_ENV: 'preview' };
    expect(DIRECTORY_EMAIL_DEPENDENCIES.approvedPublicOrigin()).toBeNull();
  });

  test('refuses when the request origin is unknown', async () => {
    const env = setup();
    await expect(prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', ...template, actor: cso, requestOrigin: null }, env.deps))
      .rejects.toMatchObject({ code: 'directory_email_origin_mismatch' });
  });
});

describe('send', () => {
  test('records the dispatch attempt before sending, then the send', async () => {
    const env = setup();
    const preview = await prepared(env);
    const result = await sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps);
    expect(result).toMatchObject({ send: { state: 'sent', linkId: LINK }, reused: false });
    expect(env.store.calls).toEqual(['dispatch_attempted', 'send']);
    expect(env.deps.createEmailActivity).toHaveBeenCalledWith(expect.objectContaining({ to: ['ada@example.org'], correlationKey: _internal.correlationKey({ operation_id: preview.operationId }) }));
    // Repeating is safe, and a second preview for the same link is refused.
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps))
      .resolves.toMatchObject({ reused: true });
    await expect(prepared(env)).rejects.toMatchObject({ code: 'directory_email_reserved' });
  });

  test('a stale preview is refused before any Dynamics write', async () => {
    const env = setup();
    const preview = await prepared(env);
    env.deps.resolveSignature = async () => 'Changed signature';
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps))
      .rejects.toMatchObject({ code: 'directory_email_stale' });
    expect(env.deps.createEmailActivity).not.toHaveBeenCalled();
  });

  test('two previews for one link: the second cannot send once the first is sent, nor once marked sent by hand', async () => {
    const env = setup();
    const first = await prepared(env);
    const second = await prepared(env);
    await sendDirectoryEmail({ operationId: first.operationId, previewHash: first.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps);
    await expect(sendDirectoryEmail({ operationId: second.operationId, previewHash: second.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps))
      .rejects.toMatchObject({ code: 'directory_email_reserved' });

    const hand = setup();
    const pending = await prepared(hand);
    await markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', actor: cso }, hand.deps);
    await expect(sendDirectoryEmail({ operationId: pending.operationId, previewHash: pending.previewHash, actor: cso, requestOrigin: ORIGIN }, hand.deps))
      .rejects.toMatchObject({ code: 'directory_email_reserved' });
    expect(hand.deps.sendEmail).not.toHaveBeenCalled();
  });

  test('an unclear dispatch keeps the link reserved, including after a Draft readback', async () => {
    const env = setup();
    env.deps.sendEmail = jest.fn(async () => { throw new Error('timeout'); });
    const preview = await prepared(env);
    const args = { operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN };
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ httpStatus: 202, code: 'directory_email_unconfirmed' });
    expect(env.store.rows.get(preview.operationId)).toMatchObject({ state: 'send_requested', dispatch_attempted_at: NOW });
    // Dynamics still shows a Draft: no reset, no resend.
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_unconfirmed' });
    expect(env.store.calls).not.toContain('release');
    expect(env.deps.sendEmail).toHaveBeenCalledTimes(1);
    // Neither a new preview nor "Sent by hand" can claim the link.
    await expect(prepared(env)).rejects.toMatchObject({ code: 'directory_email_reserved' });
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_reserved' });
    // Delayed acceptance is recorded as sent.
    env.activity.statuscode = 3;
    await expect(sendDirectoryEmail(args, env.deps)).resolves.toMatchObject({ send: { state: 'sent' }, reused: true });
  });

  test('after an unclear dispatch, staff can mark the email sent', async () => {
    const env = setup();
    env.deps.sendEmail = jest.fn(async () => { throw new Error('timeout'); });
    const preview = await prepared(env);
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps)).rejects.toBeTruthy();
    await expect(markDirectoryEmailSent({ operationId: preview.operationId, actor: cso }, env.deps)).resolves.toMatchObject({ send: { state: 'sent', resolvedManually: true } });
  });

  test('a send refused before it went out releases the link for another try', async () => {
    const env = setup();
    env.deps.sendEmail = jest.fn(async () => { throw Object.assign(new Error('refused'), { dispatched: false }); });
    const preview = await prepared(env);
    const args = { operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN };
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_not_dispatched' });
    expect(env.store.calls).toContain('release_refused');
    expect(env.store.rows.get(preview.operationId)).toMatchObject({ state: 'activity_created', dispatch_attempted_at: null });
    env.deps.sendEmail = jest.fn(async () => { env.activity.statuscode = 3; });
    await expect(sendDirectoryEmail(args, env.deps)).resolves.toMatchObject({ send: { state: 'sent' } });
  });

  test('a Draft after intent but before any dispatch attempt is retried', async () => {
    const env = setup();
    const renew = env.store.renewSendLease;
    env.store.renewSendLease = async () => null; // stop after intent, before dispatch
    const preview = await prepared(env);
    const args = { operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN };
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_lease_lost' });
    expect(env.store.rows.get(preview.operationId)).toMatchObject({ state: 'send_requested', dispatch_attempted_at: null });
    env.store.renewSendLease = renew;
    await expect(sendDirectoryEmail(args, env.deps)).resolves.toMatchObject({ send: { state: 'sent' } });
    expect(env.store.calls).toEqual(['release', 'dispatch_attempted', 'send']);
  });

  test('only the person who prepared it can send it', async () => {
    const env = setup();
    const preview = await prepared(env);
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: { systemUserId: SUPER, azureEmail: 's@example.org', profileId: 99 }, requestOrigin: ORIGIN }, env.deps))
      .rejects.toMatchObject({ code: 'directory_email_not_found' });
  });
});

describe('code review regressions', () => {
  test('a preparer who lost the CSO role cannot reconcile, release or send a waiting email', async () => {
    const env = setup();
    env.deps.sendEmail = jest.fn(async () => { throw new Error('timeout'); });
    const preview = await prepared(env);
    const args = { operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN };
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_unconfirmed' });
    env.deps.getCsoSystemUserId = async () => OTHER;
    const reads = env.deps.getEmailActivity.mock.calls.length;
    env.activity.statuscode = 3;
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_not_allowed' });
    await expect(sendDirectoryEmail({ ...args, reconcileOnly: true }, env.deps)).rejects.toMatchObject({ code: 'directory_email_not_allowed' });
    expect(env.deps.getEmailActivity.mock.calls.length).toBe(reads);
    expect(env.store.rows.get(preview.operationId).state).toBe('send_requested');
  });

  test('a waiting send for a link in another environment is not reconciled here', async () => {
    const env = setup();
    env.deps.sendEmail = jest.fn(async () => { throw new Error('timeout'); });
    const preview = await prepared(env);
    const args = { operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN };
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_unconfirmed' });
    env.activity.statuscode = 3;
    const reads = env.deps.getEmailActivity.mock.calls.length;
    process.env = { ...process.env, VERCEL_ENV: 'preview', DYNAMICS_URL: 'https://orgd9e66399.crm.dynamics.com' };
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_link_missing' });
    expect(env.deps.getEmailActivity.mock.calls.length).toBe(reads);
    expect(env.store.rows.get(preview.operationId).state).toBe('send_requested');
  });

  test('a Dynamics sender with the right address but another identity is refused before dispatch', async () => {
    const env = setup();
    const create = env.deps.createEmailActivity;
    env.deps.createEmailActivity = jest.fn(async (input) => {
      const id = await create(input);
      env.activity.email_activity_parties[0]._partyid_value = OTHER;
      return id;
    });
    const preview = await prepared(env);
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps))
      .rejects.toMatchObject({ code: 'directory_email_mismatch' });
    expect(env.deps.sendEmail).not.toHaveBeenCalled();
  });

  test.each([
    ['a pasted personal link in the message', { message: 'See https://apps.example.org/external/proposal-list/directory/abc' }],
    ['a pasted token in the subject', { subject: 'Link eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2lnbmF0dXJlLXZhbHVl' }],
  ])('wording with %s is refused for preview and for saving', async (_, change) => {
    const { saveDirectoryEmailTemplate } = require('../../lib/services/board-directory/email-service');
    const env = setup();
    env.deps.prefs = { listByOwnerAndKey: jest.fn(async () => []), create: jest.fn(), update: jest.fn() };
    await expect(prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', ...template, ...change, actor: cso, requestOrigin: ORIGIN }, env.deps))
      .rejects.toMatchObject({ code: 'directory_email_wording_link' });
    await expect(saveDirectoryEmailTemplate({ ...template, ...change, actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_wording_link' });
    expect(env.store.rows.size).toBe(0);
    expect(env.deps.prefs.create).not.toHaveBeenCalled();
  });

  test('a saved default that already holds a personal link is not used', async () => {
    const { deps } = setup();
    deps.prefs = { listByOwnerAndKey: async () => [{ wmkf_isencrypted: false, wmkf_preferencevalue: JSON.stringify({ subject: 'S', body: 'Old https://a/external/proposal-list/directory/x' }) }] };
    await expect(getDirectoryEmailTemplate({ actor: cso }, deps)).resolves.toMatchObject({ source: 'built_in' });
  });

  test('Check again never dispatches; a never-sent email frees the link for a fresh preview', async () => {
    const env = setup();
    const renew = env.store.renewSendLease;
    env.store.renewSendLease = async () => null; // stop after intent, before dispatch
    const preview = await prepared(env);
    const args = { operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN };
    await expect(sendDirectoryEmail(args, env.deps)).rejects.toMatchObject({ code: 'directory_email_lease_lost' });
    env.store.renewSendLease = renew;
    await expect(sendDirectoryEmail({ ...args, reconcileOnly: true }, env.deps)).resolves.toMatchObject({ notSent: true });
    expect(env.deps.sendEmail).not.toHaveBeenCalled();
    expect(await env.store.getReserving(LINK)).toBeNull();
    await expect(prepared(env)).resolves.toMatchObject({ to: 'ada@example.org' });
  });
});

describe('status for the overview', () => {
  test('only the person who prepared a waiting send is offered Check again', async () => {
    const { directoryEmailStatus } = require('../../lib/services/board-directory/email-service');
    const env = setup();
    env.deps.sendEmail = jest.fn(async () => { throw new Error('timeout'); });
    const preview = await prepared(env);
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps)).rejects.toBeTruthy();
    const mine = await directoryEmailStatus([LINK], cso, env.deps);
    expect(mine[LINK]).toMatchObject({ state: 'send_requested', previewHash: preview.previewHash });
    const theirs = await directoryEmailStatus([LINK], { systemUserId: SUPER }, env.deps);
    expect(theirs[LINK]).toMatchObject({ state: 'send_requested', previewHash: null });
  });
});

describe('sent by hand and wording', () => {
  test('sent by hand records once per link', async () => {
    const env = setup();
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', actor: cso }, env.deps)).resolves.toMatchObject({ send: { byHand: true } });
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_reserved' });
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'D27', actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_link_missing' });
  });

  test('the built-in wording describes one link to all proposals', async () => {
    const { deps } = setup();
    const wording = await getDirectoryEmailTemplate({ actor: cso }, deps);
    expect(wording).toMatchObject({ source: 'built_in' });
    expect(wording.message).toMatch(/link below opens all of this cycle’s proposals/);
    expect(wording.message).not.toMatch(/Each link opens one proposal/);
  });
});

describe('Scored proposals links (plan step B)', () => {
  beforeEach(() => { process.env.BOARD_SCORED_READY = 'on'; });
  const scored = () => {
    const env = setup({ scope: 'production:J27:scored' });
    env.deps.verifyToken = jest.fn(async (token, kind) => (token === 'token-1' && kind === 'scored' ? { id: LINK } : null));
    return env;
  };

  test('a Scored link is checked by the Scored reader and emailed with the Scored reader path', async () => {
    const env = scored();
    const preview = await prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', kind: 'scored', ...template, actor: cso, requestOrigin: ORIGIN }, env.deps);
    expect(env.deps.verifyToken).toHaveBeenCalledWith('token-1', 'scored');
    expect(preview.html).toContain(`${ORIGIN}/external/proposal-list/scored/token-1`);
    expect(preview.html).not.toContain('/directory/');
    const sent = await sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps);
    expect(sent).toMatchObject({ send: { state: 'sent' } });
  });

  test('the kinds never cross: a Scored link through the All proposals actions is not found, and the reverse', async () => {
    const env = scored();
    await expect(prepared(env)).rejects.toMatchObject({ code: 'directory_email_link_missing' });
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_link_missing' });
    const courtesy = setup();
    await expect(prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', kind: 'scored', ...template, actor: cso, requestOrigin: ORIGIN }, courtesy.deps))
      .rejects.toMatchObject({ code: 'directory_email_link_missing' });
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', kind: 'scored', actor: cso }, courtesy.deps)).rejects.toMatchObject({ code: 'directory_email_link_missing' });
    await expect(prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', kind: 'other', ...template, actor: cso, requestOrigin: ORIGIN }, courtesy.deps))
      .rejects.toMatchObject({ code: 'directory_email_link_invalid' });
    expect(env.store.rows.size + courtesy.store.rows.size).toBe(0);
  });

  test('with the Scored switch off, a Scored link cannot be emailed or sent', async () => {
    const env = scored();
    const preview = await prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', kind: 'scored', ...template, actor: cso, requestOrigin: ORIGIN }, env.deps);
    process.env.BOARD_SCORED_READY = '';
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps))
      .rejects.toMatchObject({ code: 'directory_email_link_missing' });
    expect(env.deps.createEmailActivity).not.toHaveBeenCalled();
  });

  test('Scored sent by hand records once per link', async () => {
    const env = scored();
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', kind: 'scored', actor: cso }, env.deps)).resolves.toMatchObject({ send: { byHand: true } });
    await expect(markDirectoryLinkSentByHand({ linkId: LINK, cycleCode: 'J27', kind: 'scored', actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_reserved' });
  });

  test('Scored wording has its own built-in default and its own saved key', async () => {
    const keys = [];
    const { deps } = setup({ overrides: { prefs: { listByOwnerAndKey: async (_, key) => { keys.push(key); return []; } } } });
    const wording = await getDirectoryEmailTemplate({ actor: cso, kind: 'scored' }, deps);
    expect(wording.message).toMatch(/recommend inviting and those staff recommend not inviting/);
    expect(wording.subject).toMatch(/^Scored proposals/);
    await getDirectoryEmailTemplate({ actor: cso }, deps);
    expect(keys).toEqual(['scored_email_template', 'directory_email_template']);
    await expect(getDirectoryEmailTemplate({ actor: cso, kind: 'other' }, deps)).rejects.toMatchObject({ code: 'directory_email_kind_invalid' });
  });
});

describe('Mark as sent re-checks the link (Codex review, step B)', () => {
  beforeEach(() => { process.env.BOARD_SCORED_READY = 'on'; });
  async function waiting(scope) {
    const env = setup({ scope });
    env.deps.verifyToken = jest.fn(async (token) => (token === 'token-1' ? { id: LINK } : null));
    env.deps.sendEmail = jest.fn(async () => { throw new Error('timeout'); });
    const kind = scope.endsWith(':scored') ? 'scored' : 'courtesy';
    const preview = await prepareDirectoryEmail({ linkId: LINK, cycleCode: 'J27', kind, ...template, actor: cso, requestOrigin: ORIGIN }, env.deps);
    await expect(sendDirectoryEmail({ operationId: preview.operationId, previewHash: preview.previewHash, actor: cso, requestOrigin: ORIGIN }, env.deps)).rejects.toBeTruthy();
    expect(env.store.rows.get(preview.operationId).state).toBe('send_requested');
    return { env, preview };
  }

  test('a waiting Scored email cannot be marked sent once the Scored switch is off, and the record is unchanged', async () => {
    const { env, preview } = await waiting('production:J27:scored');
    process.env.BOARD_SCORED_READY = '';
    await expect(markDirectoryEmailSent({ operationId: preview.operationId, actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_link_missing' });
    expect(env.store.rows.get(preview.operationId).state).toBe('send_requested');
  });

  test('a waiting email whose link belongs to another environment cannot be marked sent', async () => {
    const { env, preview } = await waiting('production:J27');
    env.deps.readLink = async () => ({ id: LINK, scope: 'sandbox:J27' });
    await expect(markDirectoryEmailSent({ operationId: preview.operationId, actor: cso }, env.deps)).rejects.toMatchObject({ code: 'directory_email_link_missing' });
    expect(env.store.rows.get(preview.operationId).state).toBe('send_requested');
  });

  test('a waiting Scored email can be marked sent, even after its link was revoked', async () => {
    const { env, preview } = await waiting('production:J27:scored');
    const revoked = await env.deps.readLink(LINK);
    env.deps.readLink = async () => ({ ...revoked, revoked_at: new Date().toISOString() });
    await expect(markDirectoryEmailSent({ operationId: preview.operationId, actor: cso }, env.deps)).resolves.toMatchObject({ send: { state: 'sent', resolvedManually: true } });
  });
});
