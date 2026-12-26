import { panelStage, panelAccess, coverage } from '../../lib/services/workbench/reviewer-panel-policy';
import { REVIEW_STATUS_MAP as status, RESPONSE_TYPE_MAP as response } from '../../shared/config/reviewerLifecycle';

const base = {
  invited: false, accepted: false, declined: false, externaltokenrevoked: false,
  emailsentat: null, responsereceivedat: null, materialssentat: null, reviewreceivedat: null,
  completedat: null, endedat: null, withdrawnsufficientat: null, externaltokenexpires: null,
  responsetype: null, reviewstatus: null,
};
const date = '2025-03-01T00:00:00Z';
test.each([
  [{}, 'Saved'], [{ invited: true }, 'Awaiting'], [{ emailsentat: date }, 'Awaiting'],
  [{ accepted: true, responsetype: response.accepted }, 'Accepted'],
  [{ accepted: true, declined: true }, 'Declined'],
  [{ accepted: true, reviewstatus: status.withdrew }, 'Closed'],
  [{ withdrawnsufficientat: date }, 'Closed'], [{ reviewstatus: status.released }, 'Released'],
  [{ accepted: true, externaltokenrevoked: true }, 'Accepted'],
  [{ accepted: true, externaltokenexpires: date }, 'Accepted'],
  [{ accepted: true, externaltokenexpires: date, declined: true }, 'Declined'],
  [{ invited: true, externaltokenrevoked: true }, 'Revoked'],
  [{ responsetype: response.held }, 'Held'],
  [{ invited: true, externaltokenexpires: date }, 'Expired'],
  [{ reviewreceivedat: date, externaltokenrevoked: true }, 'Completed'],
  [{ reviewreceivedat: date, declined: true }, 'Needs review'],
  [{ reviewreceivedat: date, emailsentat: '2025-04-01' }, 'Needs review'],
  [{ reviewstatus: status.complete }, 'Needs review'], [{ reviewstatus: 999 }, 'Needs review'],
  [{ reviewstatus: undefined }, 'Needs review'], [{ invited: 1 }, 'Needs review'],
  [{ responsetype: response.accepted }, 'Needs review'], [{ reviewreceivedat: 'bad' }, 'Needs review'],
])('lifecycle %j yields %s', (fields, stage) => {
  const row = Object.fromEntries(Object.entries({ ...base, ...fields }).map(([k, v]) => ['wmkf_' + k, v]));
  expect(panelStage(row)).toBe(stage);
});

const areas = [{ role: 1, label: 'Thin films', priority: 'Essential' }, { role: 2, priority: 'Essential' }];
function member(id, fit, decision, rank) {
  return { id, stage: 'Saved', eligible: true, decision, rank,
    cells: fit ? areas.map(a => ({ role: a.role, effective: fit })) : [] };
}
test('740 · Nora backs up Maya without counting as confirmed until acceptance', () => {
  const maya = member('Maya', 'Supporting', 'Invite now');
  const nora = member('Nora', 'Strong', 'Reserve', 1);
  const compare = () => coverage(areas, [maya, nora]);
  expect(compare().areas[0]).toMatchObject({ suggestion: 'Nora', planned: { direct: [], supporting: ['Maya'] } });
  nora.decision = 'Invite now';
  expect(compare().areas[0]).toMatchObject({ planned: { direct: ['Nora'], supporting: ['Maya'] }, confirmed: { direct: [] } });
  expect(compare().dependencies).toEqual(['Nora']);
  nora.eligible = false;
  nora.stage = 'Accepted';
  expect(compare().areas[0].confirmed.direct).toEqual(['Nora']);
  nora.stage = 'Declined';
  expect(compare().areas[0]).toMatchObject({ planned: { direct: [], supporting: ['Maya'] }, confirmed: { direct: [] } });
});

test('rank direct reserves first and never convert support or missing evidence into direct credit', () => {
  const rows = [member('A', 'Supporting', 'Invite now'), member('B', 'Supporting', 'Invite now'),
    member('C', 'Strong', 'Undecided'), member('D', 'Strong', 'Reserve', 3),
    member('E', 'Strong', 'Reserve', 2), { ...member('F', 'Strong', 'Reserve', 1), eligible: false },
    member('G', 'No match', 'Invite now'), member('H', 'Insufficient evidence', 'Invite now'),
    member('I', null, 'Invite now'), member('J', 'Strong', 'Not a fit')];
  expect(coverage(areas, rows).areas[0]).toMatchObject({ suggestion: 'E',
    alternatives: { direct: ['E', 'D', 'C'] }, planned: { direct: [], supporting: ['A', 'B'], pending: ['I'] } });
});

test('link problems remain visible separately from commitment', () => {
  expect(panelAccess({ wmkf_externaltokenrevoked: true })).toBe('Revoked');
  expect(panelAccess({ wmkf_externaltokenexpires: date })).toBe('Expired');
  expect(panelAccess({ wmkf_externaltokenhash: 'present' })).toBe('Needs review');
});

test('a restored manual candidate can be planned only with affirmative evidence of no prior link or contact', () => {
  const restored = Object.fromEntries(Object.entries({ ...base, selected: true, sources: 'staff_manual',
    externaltokenrevoked: true, externaltokenhash: null, externaltokenissued: null }).map(([k, v]) => ['wmkf_' + k, v]));
  expect(panelStage(restored)).toBe('Saved');
  expect(panelStage({ ...restored, wmkf_sources: 'other, staff_manual ' })).toBe('Saved');
  expect(panelAccess(restored)).toBe('Revoked');
  for (const patch of [{ invited: true }, { emailsentat: date }, { externaltokenhash: 'hash' },
    { externaltokenhash: undefined }, { externaltokenissued: date }, { externaltokenexpires: date },
    { sources: 'applicant' }, { sources: ['staff_manual'] }, { selected: false }, { materialssentat: date }, { responsereceivedat: date }]) {
    const row = { ...restored };
    for (const [k, v] of Object.entries(patch)) row['wmkf_' + k] = v;
    expect(panelStage(row)).not.toBe('Saved');
    expect(panelAccess(row)).toBe('Revoked');
  }
});
