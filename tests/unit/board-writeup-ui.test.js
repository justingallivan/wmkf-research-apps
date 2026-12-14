import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import BoardWriteups, { archiveStatus } from '../../shared/components/board-writeups/BoardWriteups';
const ID = '11111111-1111-4111-8111-111111111111';
const row = { requestId: ID, source: { number: '1002988', institution: 'Institute', documentId: ID, eTag: 'one', versionId: '1', earlyDraft: true, stage: 'Drafting' } };
const data = { config: { active: true, rosterConfirmed: true }, dates: { materialsDue: '2026-11-01', boardEnds: '2026-12-10', unavailable: false }, progress: { released: 0, expected: 23 }, rows: [row], events: [], canRelease: true, canArchive: false };
const response = body => ({ ok: true, status: 200, json: async () => body });
afterEach(() => jest.restoreAllMocks());
test('early draft release requires warning and submits the version shown, with queued result', async () => {
  const calls = [];
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === 'POST') { calls.push(JSON.parse(options.body)); return response({ results: [{ requestId: ID, status: 'queued' }] }); }
    return response(url.includes('?') ? data : { canRelease: true, canArchive: false, isSuperuser: false });
  });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<BoardWriteups initialCycle="D26" />);
  fireEvent.click(await screen.findByLabelText('Select 1002988'));
  fireEvent.click(screen.getByText('Release selected to the President'));
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(window.confirm).toHaveBeenCalledWith('This writeup is still in drafting. Release the current version to the President?');
  expect(calls[0].selections[0]).toMatchObject({ requestId: ID, eTag: 'one', versionId: '1', draftConfirmed: true });
  expect(await screen.findByText(/1002988: queued/)).toBeTruthy();
  expect(screen.getByText('0 of 23 released to the President')).toBeTruthy();
});
test('a late response from the previous cycle cannot replace the new cycle', async () => {
  let resolveOld;
  const old = new Promise(resolve => { resolveOld = resolve; });
  global.fetch = jest.fn(async url => {
    if (!url.includes('?')) return response({ canRelease: true, canArchive: false });
    if (url.includes('D26')) return old;
    return response({ ...data, rows: [{ ...row, source: { ...row.source, number: 'NEW123' } }] });
  });
  render(<BoardWriteups initialCycle="D26" />);
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining('cycle=D26'), expect.anything()));
  fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'J27' } });
  fireEvent.click(screen.getByText('Open cycle'));
  expect(await screen.findByText('NEW123')).toBeTruthy();
  await act(async () => { resolveOld(response(data)); });
  expect(screen.queryByText('1002988')).toBeNull();
  expect(screen.getByText('NEW123')).toBeTruthy();
});

test('disabled response shows no release or setup controls and makes no further requests', async () => {
  global.fetch = jest.fn(async () => ({ ok: false, status: 404, json: async () => ({ error: 'Board writeups are disabled.', code: 'board_disabled' }) }));
  render(<BoardWriteups initialCycle="D26" />);
  expect(await screen.findByText('Board writeups are disabled.')).toBeTruthy();
  expect(screen.queryByText('Release selected to the President')).toBeNull();
  expect(screen.queryByText('Admin: cycle setup and roles')).toBeNull();
  expect(global.fetch).toHaveBeenCalledTimes(1);
});

test('admin can mark cleanup complete and sees the saved completion state', async () => {
  let complete = false;
  const posts = [];
  const board = () => ({ ...data, isSuperuser: true, cleanup: { dueDate: '2026-12-08', canComplete: !complete, completedAt: complete ? '2026-12-08T17:00:00Z' : null, completedBy: complete ? 'Admin' : null } });
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === 'POST') { posts.push(JSON.parse(options.body)); complete = true; return response({ completedAt: '2026-12-08T17:00:00Z' }); }
    if (url.startsWith('/api/admin/')) return response({ cycle: { value: null }, roles: { president: { value: null, revision: null }, cso: { value: null }, grantsManager: { value: null } }, staff: [], candidates: [] });
    return response(url.includes('?') ? board() : { canRelease: true, canArchive: true, isSuperuser: true });
  });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  expect(await screen.findByText(/Daily cleanup reminders .* separate from the archive confirmation emails\./)).toBeTruthy();
  fireEvent.click(await screen.findByText('Mark cleanup complete'));
  await waitFor(() => expect(posts).toEqual([{ action: 'completeCleanup', cycle: 'D26' }]));
  expect(await screen.findByText(/Cleanup marked complete by Admin/)).toBeTruthy();
  expect(screen.queryByText('Mark cleanup complete')).toBeNull();
});

test('non-admin cannot see cleanup completion control even when cleanup is due', async () => {
  global.fetch = jest.fn(async url => response(url.includes('?')
    ? { ...data, cleanup: { dueDate: '2026-12-08', canComplete: false } }
    : { canRelease: true, canArchive: false, isSuperuser: false }));
  render(<BoardWriteups initialCycle="D26" />);
  await screen.findByText('1002988');
  expect(screen.queryByText('Mark cleanup complete')).toBeNull();
});

test('late cleanup completion response does not update a newly selected cycle', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === 'POST') return pending;
    if (url.startsWith('/api/admin/')) return response({ cycle: { value: null }, roles: { president: { value: null, revision: null }, cso: { value: null }, grantsManager: { value: null } }, staff: [], candidates: [] });
    if (!url.includes('?')) return response({ canRelease: true, canArchive: true, isSuperuser: true });
    return response({ ...data, isSuperuser: true, cleanup: { dueDate: url.includes('J27') ? '2027-06-08' : '2026-12-08', canComplete: !url.includes('J27') } });
  });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  fireEvent.click(await screen.findByText('Mark cleanup complete'));
  fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'J27' } });
  fireEvent.click(screen.getByText('Open cycle'));
  await screen.findByText(/June 8, 2027/);
  await act(async () => { finish(response({ completedAt: '2026-12-08T17:00:00Z' })); });
  expect(screen.queryByText(/Cleanup marked complete/)).toBeNull();
  expect(screen.getByText(/June 8, 2027/)).toBeTruthy();
});

test('failed setup save shows an error beside Save setup and preserves entries', async () => {
  let refuse = true;
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === 'POST') return refuse
      ? { ok: false, status: 500, json: async () => ({ error: 'Board operation failed.' }) }
      : response({ value: JSON.parse(options.body).value, revision: 'saved' });
    if (url.startsWith('/api/admin/')) return response({ cycle: { value: null, revision: null }, roles: { president: { value: null, revision: null }, cso: { value: null }, grantsManager: { value: null } }, staff: [], candidates: [] });
    return response(url.includes('?') ? data : { canRelease: true, canArchive: true, isSuperuser: true });
  });
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  const save = await screen.findByText('Save setup');
  expect(screen.getByRole('region', { name: 'Cycle setup' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('Staff has confirmed this expected proposal list'));
  fireEvent.click(save);
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toContain('Setup could not be saved');
  expect(alert.textContent).toContain('Your entries are still here');
  expect(alert.className).toContain('bg-red-50');
  expect(save.nextElementSibling).toBe(alert);
  expect(document.activeElement).toBe(alert);
  expect(screen.getByLabelText('Staff has confirmed this expected proposal list').checked).toBe(true);
  expect(screen.getByText('Unsaved cycle changes')).toBeTruthy();
  refuse = false;
  fireEvent.click(save);
  await screen.findByText('Cycle setup saved.');
  expect(screen.getByText('No unsaved cycle changes')).toBeTruthy();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(save.nextElementSibling.getAttribute('role')).toBe('status');
});


test('cycle setup shows shared assignments and links to the central editor', async () => {
  global.fetch = jest.fn(async url => response(url.startsWith('/api/admin/')
    ? { cycle: { value: null }, roles: { president: { value: { systemUserId: ID } }, cso: {}, grantsManager: {} }, staff: [{ systemUserId: ID, name: 'Example Staff' }], candidates: [] }
    : url.includes('?') ? { ...data, isSuperuser: true, canArchive: true } : { isSuperuser: true, canManageSetup: true, canArchive: true }));
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  expect(await screen.findByText('Example Staff')).toBeTruthy();
  expect(screen.queryByLabelText('President')).toBeNull();
  expect(screen.getByText('Manage shared roles in Staffing').getAttribute('href')).toBe('/admin?workspace=people&view=staffing');
});

test.each([
  ['system administrator', { isSuperuser: true, canArchive: true, canRelease: false }],
  ['Grants Manager', { isSuperuser: false, canArchive: true, canRelease: false }],
])('%s can view dashboard without setup requests or release/maintenance controls', async (_role, permissions) => {
  const urls = [];
  global.fetch = jest.fn(async url => { urls.push(url); return response(url.includes('?') ? { ...data, ...permissions, cleanup: { canComplete: true } } : permissions); });
  render(<BoardWriteups initialCycle="D26" />);
  await screen.findByText('1002988');
  expect(screen.getByText('Cycle setup & maintenance').getAttribute('href')).toBe('/board-cycle-setup?cycle=D26');
  expect(screen.queryByText('Release selected to the President')).toBeNull();
  expect(screen.queryByText('Save setup')).toBeNull();
  expect(screen.queryByText('Staff-discussion cleanup')).toBeNull();
  expect(screen.queryByText('Check Board writeups')).toBeNull();
  expect(urls.some(url => url.startsWith('/api/admin/'))).toBe(false);
});

test('empty inactive cycle explains setup without zero denominator or empty headers', async () => {
  global.fetch = jest.fn(async url => response(url.includes('?') ? { ...data, config: { active: false }, progress: { expected: 0, released: 0 }, rows: [] } : { canRelease: true }));
  render(<BoardWriteups initialCycle="D26" />);
  await screen.findByText('This cycle isn’t ready for release yet');
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText(/0 of 0/)).toBeNull();
  expect(screen.queryByText('Release selected to the President')).toBeNull();
  expect(screen.getByText(/No proposals have been selected/)).toBeTruthy();
});

test('only missing cycle is treated as setup needed; real read errors remain errors', async () => {
  let code = 'board_cycle_unconfigured';
  global.fetch = jest.fn(async url => url.includes('?') ? { ok: false, status: 404, json: async () => ({ code, error: 'Read failed' }) } : response({ canArchive: true }));
  render(<BoardWriteups initialCycle="D26" />);
  await screen.findByText('Complete cycle setup');
  code = 'board_settings_corrupt';
  fireEvent.click(screen.getByText('Refresh status'));
  await screen.findByRole('alert');
  expect(screen.queryByText('Complete cycle setup')).toBeNull();
  expect(screen.getByText('Try again')).toBeTruthy();
});

test('Grants Manager can open setup before a cycle exists; dashboard remains separate', async () => {
  global.fetch = jest.fn(async url => {
    if (url.startsWith('/api/admin/')) return response({ cycle: { value: null, revision: null }, roles: { president: {}, cso: {}, grantsManager: {} }, staff: [], candidates: [] });
    if (url.includes('?')) return { ok: false, status: 404, json: async () => ({ code: 'board_cycle_unconfigured' }) };
    return response({ canArchive: true, canRelease: false, isSuperuser: false });
  });
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  await screen.findByText('Save setup');
  expect(screen.getByText('Manage shared roles in Staffing').getAttribute('href')).toBe('/staffing');
  expect(screen.queryByRole('table')).toBeNull();
  expect(screen.queryByText('Release selected to the President')).toBeNull();
});

test('CSO without setup authority cannot load settings on setup page', async () => {
  global.fetch = jest.fn(async () => response({ canRelease: true, canArchive: false }));
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  await screen.findByRole('alert');
  expect(global.fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Save setup')).toBeNull();
});

test('cycle input waits for valid submission and retains loaded data while typing', async () => {
  global.fetch = jest.fn(async url => response(url.includes('?') ? data : { canRelease: true }));
  render(<BoardWriteups initialCycle="D26" />);
  await screen.findByText('1002988');
  fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'J' } });
  expect(screen.getByText('1002988')).toBeTruthy();
  fireEvent.click(screen.getByText('Open cycle'));
  await screen.findByText('Enter a cycle such as D26 or J27.');
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test('refresh and cycle switching require confirmation before discarding unsaved setup', async () => {
  global.fetch = jest.fn(async url => url.startsWith('/api/admin/')
    ? response({ cycle: { value: null, revision: null }, roles: { president: {}, cso: {}, grantsManager: {} }, staff: [], candidates: [] })
    : response(url.includes('?') ? data : { canArchive: true, isSuperuser: true }));
  jest.spyOn(window, 'confirm').mockReturnValue(false);
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  fireEvent.click(await screen.findByLabelText('Staff has confirmed this expected proposal list'));
  fireEvent.click(screen.getByText('Refresh status'));
  expect(window.confirm).toHaveBeenCalledWith('Discard your unsaved cycle setup changes?');
  expect(screen.getByLabelText('Staff has confirmed this expected proposal list').checked).toBe(true);
  expect(global.fetch).toHaveBeenCalledTimes(3);
  fireEvent.change(screen.getByLabelText('Cycle'), { target: { value: 'J27' } });
  fireEvent.click(screen.getByText('Open cycle'));
  expect(global.fetch).toHaveBeenCalledTimes(3);
  expect(screen.getByLabelText('Staff has confirmed this expected proposal list').checked).toBe(true);
  window.confirm.mockReturnValue(true);
  fireEvent.click(screen.getByText('Refresh status'));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledTimes(6));
  expect((await screen.findByLabelText('Staff has confirmed this expected proposal list')).checked).toBe(false);
});

test('Select all proposals includes search-hidden candidates, preserves prior selections, and leaves confirmation and activation unchanged', async () => {
  const second = '22222222-2222-4222-8222-222222222222';
  const previous = '33333333-3333-4333-8333-333333333333';
  const posts = [];
  const value = { version: 1, cycle: 'D26', programId: 'c247b11a-a7cb-ee11-9078-000d3a341e8f', requestIds: [ID, previous], rosterConfirmed: false, active: false, adminId: null };
  global.fetch = jest.fn(async (url, options) => {
    if (options.method === 'POST') { const body = JSON.parse(options.body); posts.push(body); return response({ value: body.value, revision: 'saved' }); }
    if (url.startsWith('/api/admin/')) return response({ cycle: { value, revision: 'one' }, roles: { president: {}, cso: {}, grantsManager: {} }, staff: [], candidates: [{ requestId: ID, number: '1002988', institution: 'Institute' }, { requestId: second, number: '1003000', institution: 'Other Institute' }] });
    return response(url.includes('?') ? data : { canArchive: true, isSuperuser: true });
  });
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  const selectAll = await screen.findByRole('button', { name: 'Select all proposals' });
  fireEvent.change(screen.getByLabelText('Find proposal'), { target: { value: '1002988' } });
  expect(screen.queryByLabelText('1003000 — Other Institute')).toBeNull();
  fireEvent.click(selectAll);
  expect(selectAll.disabled).toBe(true);
  expect(screen.getByText('Expected proposals — 3 selected of 23')).toBeTruthy();
  expect(screen.getByLabelText('Staff has confirmed this expected proposal list').checked).toBe(false);
  expect(screen.getByLabelText('Activate this cycle').checked).toBe(false);
  expect(posts).toHaveLength(0);
  fireEvent.change(screen.getByLabelText('Find proposal'), { target: { value: '' } });
  expect(screen.getByLabelText('1003000 — Other Institute').checked).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Save setup' }));
  await waitFor(() => expect(posts).toHaveLength(1));
  expect(posts[0].value.requestIds).toEqual([ID, previous, second]);
});

test('setup shows the Board dates read-only from the cycle calendar', async () => {
  const setupResponse = dates => response({ cycle: { value: null, revision: null }, dates, roles: { president: {}, cso: {}, grantsManager: {} }, staff: [], candidates: [] });
  global.fetch = jest.fn(async url => url.startsWith('/api/admin/')
    ? setupResponse({ materialsDue: '2026-11-30', boardEnds: null, unavailable: false })
    : response(url.includes('?') ? data : { canArchive: true, isSuperuser: true }));
  const { unmount } = render(<BoardWriteups initialCycle="D26" mode="setup" />);
  const dates = await screen.findByRole('region', { name: 'Cycle dates' });
  expect(dates.textContent).toContain('November 30, 2026');
  expect(dates.textContent).toContain('Not set — add the Board Meeting Date on the cycle calendar');
  expect(dates.querySelector('input')).toBeNull();
  unmount();
  global.fetch = jest.fn(async url => url.startsWith('/api/admin/')
    ? setupResponse({ materialsDue: null, boardEnds: null, unavailable: true })
    : response(url.includes('?') ? data : { canArchive: true, isSuperuser: true }));
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  expect((await screen.findByRole('region', { name: 'Cycle dates' })).textContent).toContain('Calendar unavailable');
});

test('post-Board email anchor opens the After the Board meeting section', async () => {
  window.history.replaceState(null, '', '/board-cycle-setup?cycle=D26#after-board');
  global.fetch = jest.fn(async url => response(url.startsWith('/api/admin/')
    ? { cycle: { value: null }, roles: { president: {}, cso: {}, grantsManager: {} }, staff: [], candidates: [] }
    : url.includes('?') ? { ...data, isSuperuser: true, canArchive: true } : { isSuperuser: true, canManageSetup: true, canArchive: true }));
  try {
    render(<BoardWriteups initialCycle="D26" mode="setup" />);
    await screen.findByText('After the Board meeting');
    await waitFor(() => expect(document.getElementById('after-board').open).toBe(true));
    expect(screen.getByText(/Daily confirmation emails to the cycle's admin recipient .* stop once archival starts\./)).toBeTruthy();
  } finally {
    window.history.replaceState(null, '', '/');
  }
});

describe('archive status', () => {
  const archiveData = rows => ({ ...data, archiveStartedAt: '2026-12-14T18:15:42Z', archiveCompletedAt: null, rows });
  const r = (n, archive) => ({ ...row, requestId: `${ID.slice(0, -2)}${String(n).padStart(2, '0')}`, archive });

  test('counts waiting, archived and attention rows with the next hourly run in Pacific time', () => {
    const status = archiveStatus(archiveData([r(1, { state: 'queued' }), r(2, { state: 'archived', archivedAt: '2026-12-14T19:01:00Z' }), r(3, { state: 'held', error: 'x' }), r(4, null)]), new Date('2026-12-14T18:34:00Z'));
    expect(status.text).toBe('Archival started Dec 14 at 10:15 AM — 1 of 3 archived · 1 waiting for the next hourly run (about 11:00 AM Pacific) · 1 needs attention.');
  });

  test('reports completion with archived and excluded totals', () => {
    const status = archiveStatus({ ...archiveData([r(1, { state: 'archived', archivedAt: 'x' }), r(2, { excluded: { reason: 'withdrawn' } })]), archiveCompletedAt: '2026-12-14T19:03:00Z' });
    expect(status.text).toBe('Archival complete Dec 14 at 11:03 AM — 1 archived, 1 excluded.');
  });

  test('returns null before archival starts', () => {
    expect(archiveStatus({ ...data, archiveStartedAt: null })).toBeNull();
  });

  test('setup page shows archive status and no confirm button once archival has started', async () => {
    global.fetch = jest.fn(async url => response(url.startsWith('/api/admin/')
      ? { cycle: { value: null }, roles: { president: {}, cso: {}, grantsManager: {} }, staff: [], candidates: [] }
      : url.includes('?') ? { ...archiveData([r(1, { state: 'queued' })]), isSuperuser: true, canArchive: true } : { isSuperuser: true, canManageSetup: true, canArchive: true }));
    render(<BoardWriteups initialCycle="D26" mode="setup" />);
    const region = await screen.findByRole('region', { name: 'Archive status' });
    expect(region.textContent).toContain('0 of 1 archived · 1 waiting for the next hourly run');
    expect(region.textContent).toContain('Use Refresh status at the top of the page');
    expect(screen.queryByText('Confirm and start archival')).toBeNull();
  });

  test('dashboard shows per-writeup archive state and the summary line', async () => {
    global.fetch = jest.fn(async url => response(url.includes('?') ? { ...archiveData([r(1, { state: 'queued' })]), canRelease: false, canArchive: true } : { canRelease: false, canArchive: true }));
    render(<BoardWriteups initialCycle="D26" />);
    expect(await screen.findByText('Waiting for the hourly archive run')).toBeTruthy();
    expect(screen.getByText(/Archival started Dec 14 at 10:15 AM — 0 of 1 archived.*Releases are closed\./)).toBeTruthy();
  });
});

test('bulk confirm sends one refreezeUnchanged request and reports skipped writeups', async () => {
  const heldRow = { ...row, number: '1002833', institution: 'University', archive: { state: 'held', error: 'board_source_changed' } };
  const posts = [];
  global.fetch = jest.fn(async (url, options = {}) => {
    if (options.method === 'POST') { posts.push(JSON.parse(options.body)); return response({ queued: 1, skipped: 1, results: [{ status: 'queued', number: '1002833' }, { status: 'skipped', number: '1002835', code: 'board_source_version_changed' }] }); }
    if (url.startsWith('/api/admin/')) return response({ cycle: { value: null }, roles: { president: {}, cso: {}, grantsManager: {} }, staff: [], candidates: [] });
    return response(url.includes('?') ? { ...data, archiveStartedAt: '2026-12-14T18:15:42Z', rows: [heldRow], isSuperuser: true, canArchive: true } : { isSuperuser: true, canManageSetup: true, canArchive: true });
  });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
  render(<BoardWriteups initialCycle="D26" mode="setup" />);
  fireEvent.click(await screen.findByText('Confirm current versions for unchanged writeups'));
  await waitFor(() => expect(posts).toEqual([{ action: 'refreezeUnchanged', cycle: 'D26' }]));
  expect(await screen.findByText(/1 writeup\(s\) queued for the next hourly archive run.*1002835 \(board_source_version_changed\)/)).toBeTruthy();
});
