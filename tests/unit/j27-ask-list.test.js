/** @jest-environment jsdom */
/**
 * Ask model PR 2: the Initial Assessment list and the tab badge render the row
 * view (shared/utils/j27AskView.js) from server-shaped rows and the response's viewer.
 */
import { fireEvent, render, screen, within } from '@testing-library/react';
import { deriveJ27Stage } from '../../lib/services/workbench/j27-read-model';
import { deriveJ27Obligations } from '../../lib/services/workbench/j27-obligations';

jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));
jest.mock('../../shared/components/Layout', () => ({ Card: ({ children }) => <div>{children}</div> }));
jest.mock('../../shared/components/workbench/ReviewerStatusIndicator', () => ({ __esModule: true, default: () => null }));

import J27RequestList from '../../shared/components/workbench/J27RequestList';
import { groupByDiscipline } from '../../shared/utils/j27CycleRows';
import WorkbenchViewsNav from '../../shared/components/workbench/WorkbenchViewsNav';
import { needYouLabel } from '../../shared/config/j27Labels';

const at = (d) => `2026-12-${d}T18:00:00Z`;
function input({ phaseI = null, lead = true, history, dropReason } = {}) {
  const NL = { status: 'not-loaded' };
  return {
    request: { status: 'present', phaseIStatus: phaseI, phaseIStatusLabel: null, phaseIIStatus: null, statusClass: 'IN_FLIGHT', cycleCode: 'J27', requestStatus: 'Phase I Pending' },
    rationale: { status: 'absent' }, reviewSummary: { status: 'absent' }, visitAssessment: { status: 'absent' }, rosterMemo: { status: 'absent' },
    reviewers: { status: 'present', counts: NL }, integrity: { status: 'present', latest: null },
    recommendation: { status: 'present', recorded: false, value: null }, calendar: { status: 'present', today: '2026-12-14' },
    capabilities: { status: 'present', readOnly: false }, features: { status: 'present', chairsRecommendationEnabled: false },
    presentation: { status: 'present', exists: false, id: null, ended: null, legacyException: false },
    roster: { status: 'absent' }, boardDraft: { status: 'present', exists: false }, transition: { status: 'present', phase: null },
    lead: { status: 'present', assigned: lead },
    recommendationHistory: history || { status: 'present', lead: null, previousLead: null },
    band: { status: 'absent' }, dropReason: dropReason || { status: 'present', value: null },
    integrityJob: { status: 'present', jobState: null, latestDecision: null },
    admission: { status: 'present', value: 'admitted' }, integrityRehearsal: { status: 'present', value: false },
  };
}
let n = 0;
function row(over, { mine = true, title } = {}) {
  const i = input(over);
  const stage = deriveJ27Stage(i);
  n += 1;
  return {
    requestId: `r${n}`, requestNumber: String(1009000 + n), title: title || `Request ${n}`, institution: 'U',
    programDirector: mine ? 'Me Myself' : 'Pat Lee', projectLeader: 'A PI', isMine: mine, viewerIsLead: mine,
    j27: { phase: stage.phase, outcome: stage.outcome, recorded: stage.recorded, basis: stage.basis, taskKeys: stage.taskKeys,
      blockerKeys: stage.blockerKeys, primaryTask: stage.primaryTask, ask: deriveJ27Obligations(i, stage) },
  };
}
const ME = { superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: true };
const state = (rows, viewer = ME) => ({ rows, viewer, hasSnapshot: true, loading: false, error: null, reload: () => {} });

function List(props) {
  return <J27RequestList tab="initial-assessment" scope="all" onScopeChange={() => {}} {...props} />;
}

test('rows show the chip colour and no repeated recommend line; no "Next:"', () => {
  const rows = [
    row({}, { title: 'Mine to recommend' }),
    row({}, { mine: false, title: 'Theirs to recommend' }),
    row({ history: { status: 'present', lead: { value: 'save', reason: null, updatedAt: at(12) }, previousLead: null } }, { title: 'Recommended' }),
  ];
  render(<List rowsState={state(rows)} />);
  // Owner, 2026-12-09: the yellow chip says a recommendation is owed; the line is not repeated.
  const owed = screen.getAllByText('No recommendation yet');
  expect(owed).toHaveLength(2);
  for (const chip of owed) expect(chip.className).toContain('bg-yellow-100');
  expect(screen.queryByText('Recommend Save or Triage')).toBeNull();
  expect(screen.queryByText('Pat Lee: recommend')).toBeNull();
  expect(screen.getByText('Save for now').className).toContain('bg-green-100');
  expect(screen.getByText('Waiting for the next meeting')).toBeInTheDocument();
  expect(screen.queryByText(/^Next:/)).toBeNull();
  expect(screen.queryByText('Nothing is waiting on staff right now.')).toBeNull();
});

test('part B: the amber edge marks what the badge counts; tags are not pills; a selected chip is not solid ink', () => {
  const rows = [
    row({}, { title: 'Mine to recommend' }),
    row({}, { mine: false, title: 'Theirs to recommend' }),
    row({ history: { status: 'present', lead: { value: 'save', reason: null, updatedAt: at(12) }, previousLead: null } }, { title: 'Recommended' }),
  ];
  render(<List rowsState={state(rows)} />);
  const edge = (title) => screen.getByText(title).closest('li').className.includes('inset_4px_0_0_theme(colors.amber.400)');
  expect(edge('Mine to recommend')).toBe(true);
  expect(edge('Theirs to recommend')).toBe(false);
  expect(edge('Recommended')).toBe(false);
  for (const chip of screen.getAllByText('No recommendation yet')) {
    expect(chip.className).toContain('rounded-md');
    expect(chip.className).not.toContain('rounded-full');
  }
  const selected = screen.getByRole('button', { name: 'All', pressed: true });
  expect(selected.className).toContain('bg-gray-200');
  expect(selected.className).not.toContain('bg-gray-900');
});

test('keep my place: a row opened right after typing carries the search on screen', () => {
  const rows = [row({}, { title: 'Brain work' }), row({}, { title: 'Ocean work' })];
  render(<J27RequestList tab="requests" scope="all" onScopeChange={() => {}} rowsState={state(rows)}
    backQuery="cycleCode=J27&q=old" search="old" onSearchChange={() => {}} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Brain' } });
  const href = screen.getByText('Brain work').closest('li').querySelector('a').getAttribute('href');
  expect(new URL(href, 'https://x.test').searchParams.get('back')).toBe('cycleCode=J27&q=Brain');
});

test('keep my place: the search box stops at the length an address keeps', () => {
  render(<J27RequestList tab="requests" scope="all" onScopeChange={() => {}} rowsState={state([row({})])} />);
  expect(screen.getByRole('searchbox')).toHaveAttribute('maxLength', '200');
});

test('"Needs work" lists what the badge counts; "Needs attention" the recovery rows; zero shows an empty message', () => {
  const rows = [row({}, { title: 'Mine' }), row({}, { mine: false, title: 'Theirs' }), row({ lead: false }, { title: 'No lead' })];
  const onStandingChange = jest.fn();
  const { rerender } = render(<List rowsState={state(rows)} standing="needs-step" onStandingChange={onStandingChange} />);
  expect(screen.getByText('Mine')).toBeInTheDocument();
  expect(screen.queryByText('Theirs')).toBeNull();
  expect(screen.getByRole('button', { name: 'Needs work' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Needs attention (1)' }));
  expect(onStandingChange).toHaveBeenCalledWith('needs-attention');
  rerender(<List rowsState={state(rows)} standing="needs-attention" />);
  expect(screen.getByText('No lead')).toBeInTheDocument();
  expect(screen.queryByText('Mine')).toBeNull();
  rerender(<List rowsState={state([row({}, { mine: false })])} standing="needs-step" />);
  expect(screen.getByText('Nothing in Initial Assessment needs work from you.')).toBeInTheDocument();
});

test('a Not Scored request owing its drop reason stays listed; closed hidden counts only the rest', () => {
  const rows = [
    row({ phaseI: 100000005 }, { title: 'Owes a reason' }),
    row({ phaseI: 100000005, dropReason: { status: 'present', value: 682090004 } }, { title: 'Has its reason' }),
  ];
  render(<List rowsState={state(rows)} />);
  expect(screen.getByText('Owes a reason')).toBeInTheDocument();
  expect(screen.queryByText('Has its reason')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  expect(screen.getByRole('checkbox', { name: 'Include closed requests (1)' })).not.toBeChecked();
});

test('a site-level block is said once above the list, not on every row', () => {
  render(<List rowsState={state([row({}), row({})], { ...ME, rationaleFieldReady: false })} />);
  expect(screen.getByText('The steps below cannot be recorded on this site.')).toBeInTheDocument();
  expect(screen.getAllByText('Recommend Save or Triage')).toHaveLength(2);
  expect(screen.queryByText(/\(cannot be recorded on this site\)/)).toBeNull();
});

test('the Initial Assessment badge says "need you", and is muted and "not current" on a kept snapshot', () => {
  const { rerender } = render(<WorkbenchViewsNav activeKey="requests" cycleCode="J27" layout="j27" counts={{ 'initial-assessment': 3, 'peer-review': 2 }} countLabels={{ 'initial-assessment': needYouLabel }} />);
  const nav = screen.getByRole('navigation', { name: 'Workbench views' });
  expect(within(nav).getByTitle('3 need you')).toBeInTheDocument();
  expect(within(nav).getByTitle('2 need a staff step')).toBeInTheDocument();
  rerender(<WorkbenchViewsNav activeKey="requests" cycleCode="J27" layout="j27" counts={{ 'initial-assessment': 3 }} countLabels={{ 'initial-assessment': needYouLabel }} stale />);
  const badge = within(nav).getByTitle('3 need you (not current)');
  expect(badge.className).toContain('text-gray-500');
});

test('a known zero shows on the personal badge (muted) and can be marked not current; no count shows nothing', () => {
  const { rerender } = render(<WorkbenchViewsNav activeKey="requests" cycleCode="J27" layout="j27" counts={{ 'initial-assessment': 0, 'peer-review': 0 }} countLabels={{ 'initial-assessment': needYouLabel }} />);
  const nav = screen.getByRole('navigation', { name: 'Workbench views' });
  expect(within(nav).getByTitle('0 need you').className).toContain('text-gray-500');
  expect(within(nav).queryByTitle(/need a staff step/)).toBeNull();
  rerender(<WorkbenchViewsNav activeKey="requests" cycleCode="J27" layout="j27" counts={{ 'initial-assessment': 0 }} countLabels={{ 'initial-assessment': needYouLabel }} stale />);
  expect(within(nav).getByTitle('0 need you (not current)')).toBeInTheDocument();
  rerender(<WorkbenchViewsNav activeKey="requests" cycleCode="J27" layout="j27" counts={{ 'initial-assessment': null }} countLabels={{ 'initial-assessment': needYouLabel }} />);
  expect(within(nav).queryByTitle(/need you/)).toBeNull();
});

test('a saved "Needs work" view with no viewer says the steps cannot be worked out, not zero', () => {
  render(<List rowsState={state([row({})], null)} standing="needs-step" />);
  const standing = within(screen.getByRole('group', { name: 'Standing' }));
  expect(standing.getByRole('button', { name: 'Needs work' })).toHaveAttribute('aria-pressed', 'true');
  expect(standing.queryByRole('button', { name: /Needs work \(/ })).toBeNull();
  expect(screen.getByText('Your steps cannot be worked out right now. Reload to try again.')).toBeInTheDocument();
});

// Group by discipline (owner, 2026-12-09).
describe('group by discipline', () => {
  const life = (group) => ({ branch: 'Life Sciences', group });
  const withDiscipline = (r, discipline) => ({ ...r, discipline });
  beforeEach(() => window.localStorage.clear());

  test('the helper: branches then groups A to Z, unplaced last, rows in their given order', () => {
    const rows = [
      withDiscipline(row({}, { title: 'P1' }), { branch: 'Physical Sciences', group: 'Chemistry' }),
      withDiscipline(row({}, { title: 'L2' }), life('Neuroscience')),
      withDiscipline(row({}, { title: 'L1' }), life('Cell Biology')),
      withDiscipline(row({}, { title: 'L3' }), life(null)),
      withDiscipline(row({}, { title: 'L4' }), life('Neuroscience')),
      withDiscipline(row({}, { title: 'N1' }), null),
    ];
    const { available, sections } = groupByDiscipline(rows);
    expect(available).toBe(true);
    expect(sections.map((s) => [s.label, s.count])).toEqual([['Life Sciences', 4], ['Physical Sciences', 1], ['No discipline keyword', 1]]);
    expect(sections[0].groups.map((g) => [g.label, g.rows.map((r) => r.title)])).toEqual([
      ['Cell Biology', ['L1']], ['Neuroscience', ['L2', 'L4']], ['No discipline group', ['L3']],
    ]);
  });

  test('the helper: an unreadable keyword table or an older response is unavailable', () => {
    expect(groupByDiscipline([withDiscipline(row({}), 'unknown')]).available).toBe(false);
    expect(groupByDiscipline([row({})]).available).toBe(false);
    expect(groupByDiscipline([]).available).toBe(true);
  });

  test('the toggle groups the list, shows counts, and is remembered', () => {
    const rows = [
      withDiscipline(row({}, { title: 'Brain work' }), life('Neuroscience')),
      withDiscipline(row({}, { title: 'Unplaced work' }), null),
    ];
    const { unmount } = render(<List rowsState={state(rows)} />);
    expect(screen.queryByRole('heading', { name: /Life Sciences/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'View options' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Group by discipline' }));
    expect(screen.getByRole('heading', { name: 'Life Sciences (1)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Neuroscience (1)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No discipline keyword (1)' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Life Sciences' })).getByText('Brain work')).toBeInTheDocument();
    expect(window.localStorage.getItem('wmkf.groupByDiscipline')).toBe('1');
    unmount();
    render(<List rowsState={state(rows)} />);
    expect(screen.getByRole('heading', { name: 'Life Sciences (1)' })).toBeInTheDocument();
    const options = screen.getByRole('button', { name: 'View options' });
    expect(options).toHaveAccessibleDescription('By discipline');
    expect(options).not.toHaveAttribute('aria-pressed');
    fireEvent.click(options);
    fireEvent.click(screen.getByRole('radio', { name: 'One list' }));
    expect(screen.queryByRole('heading', { name: 'Life Sciences (1)' })).toBeNull();
    expect(window.localStorage.getItem('wmkf.groupByDiscipline')).toBeNull();
  });

  test('when the keyword table could not be read, the list stays whole and says so', () => {
    window.localStorage.setItem('wmkf.groupByDiscipline', '1');
    render(<List rowsState={state([withDiscipline(row({}, { title: 'Some work' }), 'unknown')])} />);
    expect(screen.getByText('Grouping by discipline is unavailable right now')).toBeInTheDocument();
    expect(screen.getByText('Some work')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /No discipline keyword/ })).toBeNull();
  });

  test('the All requests tab groups too, sharing the remembered choice', () => {
    render(<J27RequestList tab="requests" scope="all" onScopeChange={() => {}} rowsState={state([withDiscipline(row({}, { title: 'Brain work' }), life('Neuroscience'))])} />);
    fireEvent.click(screen.getByRole('button', { name: 'View options' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Group by discipline' }));
    expect(screen.getByRole('heading', { name: 'Life Sciences (1)' })).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Life Sciences' })).getByText('Brain work')).toBeInTheDocument();
    expect(window.localStorage.getItem('wmkf.groupByDiscipline')).toBe('1');
  });
});

test('More includes Scored at zero on a saved link and selects another standing', () => {
  const change = jest.fn();
  const rows = [row({ phaseI: 707510005 }), row({ phaseI: 100000005, dropReason: { status: 'present', value: 682090004 } })];
  render(<List rowsState={state(rows)} standing="scored" onStandingChange={change} />);
  const more = screen.getByRole('combobox', { name: 'More standings' });
  expect(more).toHaveDisplayValue('Scored (0)');
  expect(screen.queryByText(/closed request hidden/)).toBeNull();
  expect(within(more).getByRole('option', { name: 'Recommended Invite (1)' })).toBeEnabled();
  fireEvent.change(more, { target: { value: 'recommended' } });
  expect(change).toHaveBeenCalledWith('recommended');
});

test('personal breakdown counts the first actionable step once and excludes other leads', () => {
  const mine = row({});
  mine.j27.ask.obligations.push({ ...mine.j27.ask.obligations[0], key: 'review-integrity' });
  render(<List rowsState={state([mine, row({ phaseI: 707510005 }), row({}, { mine: false })])} />);
  expect(screen.getByRole('button', { name: 'Needs work' })).toHaveAccessibleDescription('1 to recommend · 1 rationale');
});

test.each(['initial-assessment', 'peer-review', 'deliberations', 'final-assessment'])('%s search filters immediately and Back keeps the query', tab => {
  const rows = [row({}, { title: 'Brain work' }), row({}, { title: 'Ocean work' })];
  for (const r of rows) r.j27 = { ...r.j27, phase: tab, ask: tab === 'initial-assessment' ? r.j27.ask : null };
  render(<List tab={tab} rowsState={state(rows)} backQuery={`view=${tab}&cycleCode=J27`} />);
  const box = screen.getByRole('searchbox', { name: 'Search' });
  fireEvent.change(box, { target: { value: 'brain' } });
  expect(screen.queryByText('Ocean work')).toBeNull();
  const href = screen.getByText('Brain work').closest('li').querySelector('a').getAttribute('href');
  const back = new URLSearchParams(new URL(href, 'https://x.test').searchParams.get('back'));
  expect(back.get('q')).toBe('brain');
  expect(back.get('view')).toBe(tab);
  fireEvent.change(box, { target: { value: 'nothing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(screen.getByText('Ocean work')).toBeInTheDocument();
});

test('the meeting band explanation appears once and follows the filtered rows', () => {
  const rows = [row({}, { title: 'First' }), row({}, { title: 'Second' }), row({}, { title: 'Third' })];
  rows[0].j27.ask.band = { band: 'above', placed: true };
  rows[1].j27.ask.band = { band: 'bubble', placed: true };
  render(<List rowsState={state(rows)} />);
  fireEvent.click(screen.getByText('What do the triage bands mean?'));
  expect(screen.getByText(/Bubble means undecided/)).toBeVisible();
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Third' } });
  expect(screen.queryByText(/Bubble means undecided/)).toBeNull();
});

test('personal task links isolate my first outstanding task and preserve the selected empty group', () => {
  const rows = [row({}, { title: 'Mine' }), row({}, { mine: false, title: 'Theirs' }), row({ phaseI: 707510005 }, { title: 'Write up' })];
  const onStandingChange = jest.fn();
  const { rerender } = render(<List rowsState={state(rows)} onStandingChange={onStandingChange} />);
  const menu = screen.getByRole('button', { name: 'Needs work' });
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(menu);
  expect(screen.getByRole('button', { name: 'All my outstanding work (2)' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: '1 to recommend' }));
  expect(menu).toHaveFocus();
  expect(menu).toHaveAttribute('aria-expanded', 'false');
  expect(onStandingChange).toHaveBeenCalledWith('my-recommend');
  rerender(<List rowsState={state(rows)} standing="my-recommend" />);
  expect(screen.getByRole('button', { name: 'To recommend' })).toHaveAttribute('aria-current', 'true');
  expect(screen.getAllByRole('link')).toHaveLength(1);
  expect(screen.getByText('Mine')).toBeVisible();
  rerender(<List rowsState={state(rows.slice(1))} standing="my-recommend" />);
  expect(screen.getByRole('button', { name: 'To recommend' })).toHaveAttribute('aria-current', 'true');
  expect(screen.getByText(/No work left in this group/)).toBeVisible();
});

test('Back after completing two requests focuses the first remaining successor', () => {
  const successor = '00000502-1111-4000-8000-000000000000';
  window.location.hash = '#request-00000501-1111-4000-8000-000000000000-' + successor;
  try {
    render(<List rowsState={state([{ ...row({}), requestId: successor }, row({}), row({})])} />);
    expect(screen.getAllByRole('link')[0]).toHaveFocus();
  } finally {
    window.location.hash = '';
  }
});

test('the meeting link remains available while the queue loads and if the read fails', () => {
  const pending = { ...state([]), hasSnapshot: false, loading: true };
  const { rerender } = render(<List rowsState={pending} meetingHref="/meeting" />);
  expect(screen.getByRole('link', { name: 'Open triage meeting' })).toHaveAttribute('href', '/meeting');
  rerender(<List rowsState={{ ...pending, loading: false, error: 'Unavailable' }} meetingHref="/meeting" />);
  expect(screen.getByRole('link', { name: 'Open triage meeting' })).toHaveAttribute('href', '/meeting');
});

test('the compact menu can clear a saved personal filter without a viewer', () => {
  const onStandingChange = jest.fn();
  render(<List rowsState={state([row({})], null)} standing="my-recommend" onStandingChange={onStandingChange} />);
  const menu = screen.getByRole('combobox', { name: 'Filter requests' });
  expect(menu).toHaveValue('my-recommend');
  expect(menu).toHaveDisplayValue('Personal task unavailable');
  fireEvent.change(menu, { target: { value: '' } });
  expect(onStandingChange).toHaveBeenCalledWith('');
});

test('personal results explain the subset and keep visible test requests identifiable', () => {
  const rows = [{ ...row({}), isTestRequest: true }, row({ phaseI: 707510005 })];
  render(<List scope="my" showTestRequests rowsState={state(rows)} standing="my-recommend" />);
  expect(screen.getByRole('button', { name: 'Clear filters' }).parentElement)
    .toHaveTextContent('1 of 2 requests');
  expect(screen.getByRole('link', { name: /^Test request: #/ })).toBeVisible();
  expect(screen.getByText('TEST')).toBeVisible();
  expect(screen.getByRole('button', { name: 'To recommend' })).toHaveAttribute('aria-current', 'true');
});

test('one task type is a direct filter, and Escape dismisses display options without changing the filter', () => {
  const change = jest.fn();
  render(<List rowsState={state([row({})])} onStandingChange={change} />);
  const work = screen.getByRole('button', { name: 'Needs work' });
  expect(work).not.toHaveAttribute('aria-expanded');
  fireEvent.click(work);
  expect(change).toHaveBeenCalledWith('needs-step');
  const display = screen.getByRole('button', { name: 'View options' });
  fireEvent.click(display);
  expect(screen.getByRole('radio', { name: 'One list' })).toBeVisible();
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(display).toHaveFocus();
  expect(display).toHaveAttribute('aria-expanded', 'false');
  expect(change).toHaveBeenCalledTimes(1);
});

test('personal recommendation totals survive search while grouping covers the visible program', () => {
  const recorded = (value, mine = true) => row({
    history: { status: 'present', lead: { value, updatedAt: at(12) }, previousLead: null },
  }, { mine, title: value });
  const rows = [row({}), recorded('save'), recorded('triage'), recorded('save', false), row({ phaseI: 707510005 })];
  render(<List tab="requests" rowsState={state(rows)} onOpenTask={jest.fn()} />);
  expect(screen.getByText('1 to recommend')).toBeVisible();
  expect(screen.getByText('1 triaged')).toBeVisible();
  expect(screen.getByText('1 saved for now')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'View options' }));
  fireEvent.click(screen.getByLabelText('Group by recommendation'));
  for (const name of ['To recommend', 'Triaged', 'Saved for now', 'Other requests']) {
    expect(within(screen.getByRole('region', { name })).getAllByRole('link')).toHaveLength(name === 'Saved for now' ? 2 : 1);
  }
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'save' } });
  expect(screen.queryByRole('region', { name: 'Triaged' })).toBeNull();
  expect(screen.getByText('1 triaged')).toBeVisible();
  window.localStorage.removeItem('wmkf.groupByDiscipline');
});

test('a failed recommendation read does not report zero completed recommendations', () => {
  const unavailable = row({ history: { status: 'unknown' } });
  render(<List tab="requests" rowsState={state([unavailable])} onOpenTask={jest.fn()} />);
  expect(screen.getByText('Recommendation totals unavailable')).toBeVisible();
  expect(screen.queryByText('0 triaged')).toBeNull();
});

test('groups visible requests by director and remembers the selection across lists', () => {
  const rows = ['Pat Lee', null, 'Alex Reed', ' pat lee '].map((programDirector, index) => ({
    ...row({}, { title: 'Proposal ' + index }), programDirector,
  }));
  try {
    const view = render(<List tab="requests" rowsState={state(rows)} />);
    fireEvent.click(screen.getByRole('button', { name: 'View options' }));
    fireEvent.click(screen.getByLabelText('Group by program director'));
    const sections = within(screen.getByRole('region', { name: 'All requests' })).getAllByRole('region');
    expect(sections.map(section => section.getAttribute('aria-label'))).toEqual([
      'Alex Reed', 'Pat Lee', 'Program director unavailable',
    ]);
    const links = within(sections[1]).getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveTextContent(rows[0].requestNumber);
    expect(links[1]).toHaveTextContent(rows[3].requestNumber);
    view.unmount();
    render(<List rowsState={state(rows)} />);
    expect(screen.getByRole('button', { name: 'View options' })).toHaveTextContent('By program director');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Proposal 2' } });
    expect(screen.getByRole('region', { name: 'Alex Reed' })).toBeVisible();    expect(screen.queryByRole('region', { name: 'Pat Lee' })).toBeNull();
  } finally {
    window.localStorage.removeItem('wmkf.groupByDiscipline');
  }
});

test('personal pills show their own East/West split independent of search and exclude other leads', () => {
  const proposal = (institutionGeography, value, mine = true) => ({
    ...row(value ? { history: { status: 'present', lead: { value, updatedAt: at(12) }, previousLead: null } } : {}, { mine }),
    institutionGeography,
  });
  const rows = [
    proposal('East'), proposal('West'), proposal('East', null, false),
    proposal('West', 'triage'), proposal('East', 'triage', false),
    proposal(null, 'save'), proposal('East', 'save'),
  ];
  const open = jest.fn();
  render(<List tab="requests" rowsState={state(rows)} onOpenTask={open} />);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'no match' } });
  const click = name => fireEvent.click(screen.getByRole('button', { name }));
  click('2 to recommend');
  expect(open).not.toHaveBeenCalled();
  expect(screen.getAllByText('1 (50%)')).toHaveLength(2);
  click('Open tasks');
  expect(open).toHaveBeenCalledWith('my-recommend');
  click('1 triaged');
  expect(screen.getByText('West').parentElement).toHaveTextContent('1 (100%)');
  fireEvent.keyDown(document.body, { key: 'Escape' });
  expect(screen.queryByText('East / West')).toBeNull();
  expect(screen.getByText('1 triaged')).toHaveFocus();
  click('2 saved for now');
  expect(screen.getByText('Unknown').parentElement).toHaveTextContent('1 (50%)');
  expect(screen.getByText('East').parentElement).toHaveTextContent('1 (50%)');
  fireEvent.pointerDown(document.body);
  expect(screen.queryByText('East / West')).toBeNull();
});
