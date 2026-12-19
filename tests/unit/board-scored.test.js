/**
 * Scored proposals on the Board directory workflow
 * (docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md, step B):
 * kind isolation, Scored membership, empty-set withdrawal, issue.
 *
 * @jest-environment node
 */
import { prepare } from '../../lib/services/board-directory/inventory';
import {
  directoryScope, cycleOfScope, linkOfScope, kindOf, readerPathOfScope, publicDirectory,
  verifyBoardDirectoryToken, verifyBoardScoredToken,
} from '../../lib/services/board-directory/access';
import { manageDirectory, urlFor } from '../../lib/services/board-directory/staff';
import { inventory, confirmScoredStatuses, scoredOutcome, scoredStatuses } from '../../lib/services/board-directory/inventory';
import { verifyToken, mintScopedToken } from '../../lib/services/external-token';
import { getSiteVisitRecipientDirectory } from '../../lib/services/site-visit/recipient-directory-service';
import { sql } from '@vercel/postgres';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring.js';

jest.mock('../../lib/services/board-directory/inventory', () => ({
  ...jest.requireActual('../../lib/services/board-directory/inventory'), inventory: jest.fn(), confirmScoredStatuses: jest.fn(),
}));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../lib/services/external-token', () => ({
  verifyToken: jest.fn(), hashToken: (token) => 'digest:' + token,
  mintScopedToken: jest.fn(async () => ({ jwt: 'jwt-1', hash: 'digest:jwt-1' })),
}));
jest.mock('../../lib/utils/encryption', () => ({ encrypt: (v) => 'sealed:' + v, decrypt: (v) => String(v).replace('sealed:', '') }));
jest.mock('../../lib/services/deliberation-briefing/briefing-link-service', () => ({ getBriefingBaseUrl: () => 'https://apps.example.org' }));
jest.mock('../../lib/services/site-visit/recipient-directory-service', () => ({ getSiteVisitRecipientDirectory: jest.fn() }));
jest.mock('../../lib/services/proposal-lists/list-link-service', () => ({ computeProposalListExpiry: () => new Date('2027-06-10T07:00:00.000Z') }));
jest.mock('../../lib/dataverse/adapters/operations-grant-cycle', () => ({
  ...jest.requireActual('../../lib/dataverse/adapters/operations-grant-cycle'),
  getBoardSetupDatesByCode: jest.fn(async () => ({})),
}));

const id = '11111111-2222-4333-8444-555555555555';
const actor = 'aaaaaaaa-0000-4000-8000-000000000001';
const CUTOFF = '2027-06-10T07:00:00.000Z';
const taxonomy = [{ wmkf_programlevel3id: id, wmkf_keywordtype_formatted: 'Discipline', wmkf_name: 'Optics',
  wmkf_keyworddisciplinebranch_formatted: 'Physical Sciences', wmkf_keyworddisciplinegroup_formatted: 'Physics' }];
const SCORED = SCORING_STATUS.yes;
const NOT_SCORED = SCORING_STATUS.no;
const INVITE = CHAIRS_RECOMMENDATION_STATUS.yes;
const DO_NOT_INVITE = CHAIRS_RECOMMENDATION_STATUS.no;
const INVITED = 100000003;
const NOT_INVITED = 100000002;
const PENDING = 100000000;
const row = (n, phase = INVITE) => ({ akoya_requestid: String(n).padStart(8, '0') + id.slice(8), akoya_requestnum: String(n),
  akoya_title: 'Study', _akoya_applicantid_value_formatted: 'School', _wmkf_projectleader_value_formatted: 'Leader',
  _wmkf_programareaserved_value: id, wmkf_GrantCycle: { wmkf_cyclecode: 'J27' }, wmkf_readyforreview: true,
  wmkf_istestrequest: false, wmkf_testcreationrunid: null, wmkf_phaseistatus: phase });
const ok = async () => ({ staffVersion: { found: true } });
const env = { BOARD_DIRECTORY_READY: 'on', BOARD_SCORED_READY: 'on', DYNAMICS_URL: 'https://wmkf.crm.dynamics.com', VERCEL_ENV: 'production' };
const original = process.env;
beforeEach(() => { process.env = { ...original, ...env }; jest.clearAllMocks(); sql.mockReset(); });
afterEach(() => { process.env = original; });

describe('kinds and scopes', () => {
  test('a Scored scope needs both switches and names its own grammar', () => {
    expect(directoryScope('J27', env, 'scored')).toBe('production:J27:scored');
    expect(directoryScope('J27', { ...env, BOARD_SCORED_READY: '' }, 'scored')).toBeNull();
    expect(directoryScope('J27', { ...env, BOARD_DIRECTORY_READY: '' }, 'scored')).toBeNull();
    // The courtesy switch alone still serves All proposals.
    expect(directoryScope('J27', { ...env, BOARD_SCORED_READY: '' })).toBe('production:J27');
    expect(directoryScope('J26', env, 'scored')).toBeNull();
    expect(cycleOfScope('production:D27:scored', env, 'scored')).toBe('D27');
    expect(cycleOfScope('production:D27', env, 'scored')).toBeNull();
    expect(cycleOfScope('sandbox:D27:scored', env, 'scored')).toBeNull();
    expect(cycleOfScope('production:D27:scoredx', env, 'scored')).toBeNull();
    expect(linkOfScope('production:J27', env)).toEqual({ kind: 'courtesy', cycle: 'J27' });
    expect(linkOfScope('production:J27:scored', env)).toEqual({ kind: 'scored', cycle: 'J27' });
    expect(linkOfScope('production:J27:scored', { ...env, BOARD_SCORED_READY: 'off' })).toBeNull();
    expect(readerPathOfScope('production:J27:scored')).toBe('/external/proposal-list/scored/');
    expect(readerPathOfScope('production:J27')).toBe('/external/proposal-list/directory/');
  });

  test('a staff kind is courtesy, scored or refused', () => {
    expect(kindOf(undefined)).toBe('courtesy');
    expect(kindOf('scored')).toBe('scored');
    expect(kindOf('Scored')).toBeNull();
    expect(kindOf('advisor')).toBeNull();
  });
});

describe('each reader opens only its own kind', () => {
  const scoredRow = { id, scope: 'production:J27:scored', recipient_name: 'Ada', institutions: [], items: [] };
  const courtesyRow = { id, scope: 'production:J27', recipient_name: 'Ada', institutions: [], items: [] };

  test('a Scored token with a Scored row opens the Scored reader', async () => {
    verifyToken.mockResolvedValue({ valid: true, payload: { aud: 'board-scored', subject: id } });
    sql.mockResolvedValueOnce({ rows: [scoredRow] });
    const link = await verifyBoardScoredToken('t');
    expect(link).toMatchObject({ kind: 'scored', cycle: 'J27' });
    expect(publicDirectory(link).kind).toBe('scored');
  });

  test.each([
    ['a courtesy token at the Scored reader', 'board-directory', scoredRow, verifyBoardScoredToken],
    ['a Scored token at the courtesy reader', 'board-scored', courtesyRow, verifyBoardDirectoryToken],
    ['a Scored token whose row is a courtesy scope', 'board-scored', courtesyRow, verifyBoardScoredToken],
    ['a courtesy token whose row is a Scored scope', 'board-directory', scoredRow, verifyBoardDirectoryToken],
  ])('refuses %s', async (_, aud, found, verify) => {
    verifyToken.mockResolvedValue({ valid: true, payload: { aud, subject: id } });
    sql.mockResolvedValue({ rows: [found] });
    expect(await verify('t')).toBeNull();
  });

  test.each([
    ['missing', { number: '1' }], ['null', { number: '1', recommendation: null }], ['unknown', { number: '1', recommendation: 'yes' }],
  ])('a Scored edition with an item whose recommendation is %s opens neither the page nor the PDF', async (_, bad) => {
    verifyToken.mockResolvedValue({ valid: true, payload: { aud: 'board-scored', subject: id } });
    sql.mockResolvedValue({ rows: [{ ...scoredRow, items: [{ number: '2', recommendation: 'invite' }, bad] }] });
    jest.spyOn(console, 'error').mockImplementation(() => {});
    // The page data and the PDF route both start from this verifier.
    expect(await verifyBoardScoredToken('t')).toBeNull();
  });

  test('a valid Scored edition passes each section to the reader; courtesy items need none', async () => {
    verifyToken.mockResolvedValue({ valid: true, payload: { aud: 'board-scored', subject: id } });
    sql.mockResolvedValueOnce({ rows: [{ ...scoredRow, items: [{ number: '1', recommendation: 'invite' }, { number: '2', recommendation: 'do-not-invite' }] }] });
    const link = await verifyBoardScoredToken('t');
    expect(publicDirectory(link).items.map((item) => item.recommendation)).toEqual(['invite', 'do-not-invite']);
    verifyToken.mockResolvedValue({ valid: true, payload: { aud: 'board-directory', subject: id } });
    sql.mockResolvedValueOnce({ rows: [{ ...courtesyRow, items: [{ number: '1', recommendation: 'invite' }] }] });
    const courtesy = await verifyBoardDirectoryToken('t');
    expect(publicDirectory(courtesy).items[0]).not.toHaveProperty('recommendation');
  });

  test('the Scored reader is closed when its switch is off, before any lookup', async () => {
    process.env.BOARD_SCORED_READY = '';
    verifyToken.mockResolvedValue({ valid: true, payload: { aud: 'board-scored', subject: id } });
    expect(await verifyBoardScoredToken('t')).toBeNull();
    expect(sql).not.toHaveBeenCalled();
  });

  test('the badge follows the roster affiliation without case, including proposals added later', () => {
    const link = { kind: 'scored', cycle: 'J27', recipient_name: 'Ada', institutions: ['school '], items: [
      { number: '1', institution: 'School' }, { number: '2', institution: 'Other', formalName: 'SCHOOL' }, { number: '3', institution: 'Elsewhere' }] };
    expect(publicDirectory(link).items.map((item) => item.own)).toEqual([true, true, false]);
  });
});

describe('Scored membership (decisions 42 to 46)', () => {
  test('every Phase I status maps to exactly one outcome; unknown values block', () => {
    expect([INVITE, DO_NOT_INVITE, SCORED, NOT_SCORED, INVITED, NOT_INVITED, null, undefined, PENDING, 123, '707510005']
      .map(scoredOutcome)).toEqual(['invite', 'do-not-invite', 'awaiting', 'not-scored', 'voted', 'voted',
      'unscored', 'unscored', 'unscored', 'unrecognised', 'unrecognised']);
  });

  test('lists both recommendations with their section; every other ready row is counted in its bucket', async () => {
    const result = await prepare([row(1), row(2, DO_NOT_INVITE), row(3, NOT_SCORED), row(4, null), row(5, PENDING),
      row(6, SCORED), row(7, 999), { ...row(8), wmkf_readyforreview: false }],
    taxonomy, ok, 'J27', new Map(), { scored: true });
    expect(result.items.map((item) => [item.number, item.recommendation])).toEqual([['1', 'invite'], ['2', 'do-not-invite']]);
    expect(result).toMatchObject({ notScored: ['3'], unscored: ['4', '5'], awaitingRecommendation: ['6'], unrecognised: ['7'], pending: ['8'] });
    expect(result.statuses).toEqual(['1:invite', '2:do-not-invite', '3:not-scored', '4:unscored', '5:unscored', '6:awaiting', '7:unrecognised']);
  });

  test.each([['Invited', INVITED], ['Not Invited', NOT_INVITED]])('one ready %s row refuses the whole check (decision 44)', async (_, vote) => {
    await expect(prepare([row(1), row(2, vote)], taxonomy, ok, 'J27', new Map(), { scored: true }))
      .rejects.toThrow(/chairs' decisions are recorded for 1 proposal/);
  });

  test('a vote on a request that is not ready, or a test request, does not freeze the cycle', async () => {
    const result = await prepare([row(1), { ...row(2, INVITED), wmkf_readyforreview: false },
      { ...row(3, INVITED), wmkf_istestrequest: true, wmkf_testcreationrunid: id }], taxonomy, ok, 'J27', new Map(), { scored: true });
    expect(result.items.map((item) => item.number)).toEqual(['1']);
  });

  test('a response missing the scoring field refuses the whole check', async () => {
    const missing = row(2);
    delete missing.wmkf_phaseistatus;
    await expect(prepare([row(1), missing], taxonomy, ok, 'J27', new Map(), { scored: true })).rejects.toThrow(/Scoring status is missing/);
  });

  test('a Scored set may be empty; the courtesy set may not', async () => {
    const empty = await prepare([row(1, NOT_SCORED)], taxonomy, ok, 'J27', new Map(), { scored: true });
    expect(empty.items).toEqual([]);
    expect(empty.notScored).toEqual(['1']);
    await expect(prepare([{ ...row(1), wmkf_readyforreview: false }], taxonomy, ok, 'J27')).rejects.toThrow(/No eligible/);
  });

  test('courtesy items carry no recommendation', async () => {
    const result = await prepare([row(1)], taxonomy, ok, 'J27');
    expect(result.items[0]).not.toHaveProperty('recommendation');
    expect(result).not.toHaveProperty('statuses');
  });

  test('test requests never enter a Scored set', async () => {
    const result = await prepare([row(1), { ...row(2), wmkf_istestrequest: true, wmkf_testcreationrunid: id }],
      taxonomy, ok, 'J27', new Map(), { scored: true });
    expect(result.items.map((item) => item.number)).toEqual(['1']);
    expect(result.excluded.map((item) => item.number)).toEqual(['2']);
  });

  test.each([['missing', undefined], ['malformed', 'yes']])('%s readiness refuses, even on a voted or undecided row', async (_, value) => {
    for (const phase of [INVITED, SCORED]) {
      const bad = row(2, phase);
      if (value === undefined) delete bad.wmkf_readyforreview; else bad.wmkf_readyforreview = value;
      await expect(prepare([row(1), bad], taxonomy, ok, 'J27', new Map(), { scored: true })).rejects.toThrow(/Readiness is missing/);
      expect(() => scoredStatuses([bad])).toThrow(/Readiness is missing/);
    }
  });

  test('null readiness means not ready', () => {
    expect(scoredStatuses([row(1), { ...row(2, SCORED), wmkf_readyforreview: null }])).toEqual(['1:invite']);
  });

  test('statuses ignore rows that are not ready', () => {
    expect(scoredStatuses([row(1), { ...row(2, SCORED), wmkf_readyforreview: false }])).toEqual(['1:invite']);
  });
});

describe('Scored staff actions', () => {
  const approve = { action: 'approve', cycle: 'J27', kind: 'scored', checkInComplete: true, hash: 'h', acknowledged: [] };
  const snap = (over = {}) => ({ items: [{ number: '1', recommendation: 'invite' }], pending: [], incomplete: [], excluded: [],
    notScored: [], unscored: [], awaitingRecommendation: [], unrecognised: [], hash: 'h', statuses: ['1:invite'], ...over });

  test('an unknown kind and a switched-off Scored workflow are refused before any read', async () => {
    await expect(manageDirectory(actor, { action: 'overview', cycle: 'J27', kind: 'advisor' })).rejects.toMatchObject({ httpStatus: 400 });
    process.env.BOARD_SCORED_READY = '';
    await expect(manageDirectory(actor, { action: 'overview', cycle: 'J27', kind: 'scored' })).rejects.toMatchObject({ httpStatus: 403 });
    expect(sql).not.toHaveBeenCalled();
  });

  test('the Scored check reads the Scored inventory for the Scored scope', async () => {
    sql.mockResolvedValueOnce({ rows: [] });
    inventory.mockResolvedValue({ items: [], pending: [], incomplete: [], excluded: [], notScored: ['1'], hash: 'h' });
    await manageDirectory(actor, { action: 'check', cycle: 'J27', kind: 'scored' });
    expect(inventory).toHaveBeenCalledWith('J27', 'scored');
    expect(sql.mock.calls[0].slice(1)).toEqual(['production:J27:scored']);
  });

  test('an empty first approval is refused', async () => {
    sql.mockResolvedValueOnce({ rows: [] });
    inventory.mockResolvedValue(snap({ items: [], notScored: ['1'], statuses: ['1:not-scored'] }));
    await expect(manageDirectory(actor, approve)).rejects.toThrow(/have a recommendation to Chairs yet/);
    expect(sql).toHaveBeenCalledTimes(1);
  });

  test.each([['unscored', ['2']], ['awaitingRecommendation', ['2']], ['unrecognised', ['2']], ['unscored', undefined]])(
    'approval is refused while %s is %p (decisions 43 and 46)', async (key, value) => {
      sql.mockResolvedValueOnce({ rows: [] });
      inventory.mockResolvedValue(snap({ [key]: value }));
      await expect(manageDirectory(actor, approve)).rejects.toThrow(/needs a scoring decision and a recommendation/);
      expect(confirmScoredStatuses).not.toHaveBeenCalled();
      expect(sql).toHaveBeenCalledTimes(1);
    });

  test('approval reads the statuses again after the PDF scan and writes the recommendation', async () => {
    sql.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    inventory.mockResolvedValue(snap());
    await manageDirectory(actor, approve);
    expect(confirmScoredStatuses).toHaveBeenCalledWith('J27', ['1:invite']);
    expect(JSON.parse(sql.mock.calls[1][2])).toEqual([{ number: '1', recommendation: 'invite' }]);
  });

  test.each(['approve', 'replace'])('a status change during the scan stops %s before any write', async (action) => {
    sql.mockResolvedValueOnce({ rows: action === 'replace' ? [{ items: [row(1)], revision: 'r1' }] : [] });
    inventory.mockResolvedValue(snap());
    confirmScoredStatuses.mockRejectedValueOnce(Object.assign(new Error('Scoring statuses changed during the check.'), { httpStatus: 409 }));
    await expect(manageDirectory(actor, { ...approve, action, revision: action === 'replace' ? 'r1' : undefined }))
      .rejects.toThrow(/changed during the check/);
    expect(sql).toHaveBeenCalledTimes(1);
  });

  test('courtesy approval does not read Scored statuses', async () => {
    sql.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({ rows: [] });
    inventory.mockResolvedValue({ items: [{ number: '1' }], pending: [], incomplete: [], excluded: [], hash: 'h' });
    await manageDirectory(actor, { ...approve, kind: 'courtesy' });
    expect(confirmScoredStatuses).not.toHaveBeenCalled();
  });

  test('an empty replacement withdraws every Scored proposal', async () => {
    sql.mockResolvedValueOnce({ rows: [{ items: [row(1)], revision: 'r1' }] }).mockResolvedValueOnce({ rows: [{ scope: 'production:J27:scored' }] });
    inventory.mockResolvedValue(snap({ items: [], notScored: ['1'], statuses: ['1:not-scored'] }));
    await manageDirectory(actor, { ...approve, action: 'replace', revision: 'r1' });
    expect(confirmScoredStatuses).toHaveBeenCalledWith('J27', ['1:not-scored']);
    const [query, ...values] = sql.mock.calls[1];
    expect(query.join('')).toMatch(/UPDATE board_directory_editions/);
    expect(values).toEqual(['[]', actor, 'production:J27:scored', 'r1']);
  });

  test('issue mints a Scored token and keeps the roster affiliation as the badge, ignoring body flags', async () => {
    sql.mockResolvedValueOnce({ rows: [{ items: [{ number: '1', institution: 'School' }], revision: 'r1' }] }).mockResolvedValueOnce({ rows: [] });
    getSiteVisitRecipientDirectory.mockResolvedValue({ external: [
      { roleType: 'Board', rosterId: 7, name: 'Ada', email: 'Ada@Example.org', affiliation: ' Somewhere University ' }] });
    await manageDirectory(actor, { action: 'issue', cycle: 'J27', kind: 'scored', rosterId: 7, email: 'ada@example.org',
      cutoff: CUTOFF, institutions: ['Not In Edition'] });
    expect(mintScopedToken).toHaveBeenCalledWith(expect.objectContaining({ audience: 'board-scored', ops: ['view_scored'] }));
    const values = sql.mock.calls[1].slice(1);
    expect(values[1]).toBe('production:J27:scored');
    expect(values[5]).toBe(JSON.stringify(['Somewhere University']));
  });

  test('a Scored link URL uses the Scored reader path', () => {
    expect(urlFor({ scope: 'production:J27:scored', token_ciphertext: 'sealed:tok', token_digest: 'digest:tok' }))
      .toBe('https://apps.example.org/external/proposal-list/scored/tok');
    expect(urlFor({ scope: 'production:J27', token_ciphertext: 'sealed:tok', token_digest: 'digest:tok' }))
      .toBe('https://apps.example.org/external/proposal-list/directory/tok');
  });
});
