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
import { inventory } from '../../lib/services/board-directory/inventory';
import { verifyToken, mintScopedToken } from '../../lib/services/external-token';
import { getSiteVisitRecipientDirectory } from '../../lib/services/site-visit/recipient-directory-service';
import { sql } from '@vercel/postgres';
import { SCORING_STATUS } from '../../shared/config/j27Scoring.js';

jest.mock('../../lib/services/board-directory/inventory', () => ({
  ...jest.requireActual('../../lib/services/board-directory/inventory'), inventory: jest.fn(),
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
const row = (n, phase = SCORED) => ({ akoya_requestid: String(n).padStart(8, '0') + id.slice(8), akoya_requestnum: String(n),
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

describe('Scored membership', () => {
  test('lists only Scored rows; ready rows not Scored are counted, not listed', async () => {
    const result = await prepare([row(1), row(2, NOT_SCORED), row(3, null), { ...row(4), wmkf_readyforreview: false }],
      taxonomy, ok, 'J27', new Map(), { scored: true });
    expect(result.items.map((item) => item.number)).toEqual(['1']);
    expect(result.notScored).toEqual(['2', '3']);
    expect(result.pending).toEqual(['4']);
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

  test('test requests never enter a Scored set', async () => {
    const result = await prepare([row(1), { ...row(2), wmkf_istestrequest: true, wmkf_testcreationrunid: id }],
      taxonomy, ok, 'J27', new Map(), { scored: true });
    expect(result.items.map((item) => item.number)).toEqual(['1']);
    expect(result.excluded.map((item) => item.number)).toEqual(['2']);
  });
});

describe('Scored staff actions', () => {
  const approve = { action: 'approve', cycle: 'J27', kind: 'scored', checkInComplete: true, hash: 'h', acknowledged: [] };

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
    inventory.mockResolvedValue({ items: [], pending: [], incomplete: [], excluded: [], notScored: ['1'], hash: 'h' });
    await expect(manageDirectory(actor, approve)).rejects.toThrow(/No proposals in this cycle are Scored yet/);
    expect(sql).toHaveBeenCalledTimes(1);
  });

  test('an empty replacement withdraws every Scored proposal', async () => {
    sql.mockResolvedValueOnce({ rows: [{ items: [row(1)], revision: 'r1' }] }).mockResolvedValueOnce({ rows: [{ scope: 'production:J27:scored' }] });
    inventory.mockResolvedValue({ items: [], pending: [], incomplete: [], excluded: [], notScored: ['1'], hash: 'h' });
    await manageDirectory(actor, { ...approve, action: 'replace', revision: 'r1' });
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
