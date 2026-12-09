/**
 * Ask model PR 1: the server-computed viewer facts (lib/services/workbench/j27-viewer.js)
 * and the list hook keeping them in the same snapshot as the rows
 * (shared/components/workbench/useJ27CycleRows.js).
 */
const getUserRole = jest.fn();
jest.mock('../../lib/utils/auth', () => ({ getUserRole: (...a) => getUserRole(...a) }));
const listAppKeysForUser = jest.fn();
jest.mock('../../lib/services/app-access-service', () => ({ listAppKeysForUser: (...a) => listAppKeysForUser(...a) }));
const rationaleFieldReady = jest.fn(() => true);
jest.mock('../../lib/utils/workbench-field-readiness', () => ({ rationaleFieldReady: () => rationaleFieldReady() }));

import { act, renderHook, waitFor } from '@testing-library/react';
import { isLeadPd, loadJ27Viewer } from '../../lib/services/workbench/j27-viewer';
import { useJ27CycleRows } from '../../shared/components/workbench/useJ27CycleRows';

const GUID = 'aaaaaaaa-0000-4000-8000-000000000001';

describe('loadJ27Viewer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getUserRole.mockResolvedValue('read_only');
    listAppKeysForUser.mockResolvedValue(['reviewers', 'integrity-screener']);
  });
  test('reads the role and grants once; returns no id', async () => {
    const viewer = await loadJ27Viewer({ profileId: 7, callerSystemId: GUID, env: { DYNAMICS_IMPERSONATION_ENABLED: 'true' } });
    expect(viewer).toEqual({ superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: true });
    expect(listAppKeysForUser).toHaveBeenCalledWith(7, { throwOnError: true });
  });
  test('the dashboard’s role read is reused; a superuser passes every app gate without a grant read', async () => {
    const viewer = await loadJ27Viewer({ profileId: 7, callerSystemId: GUID, isSuperuser: true, env: {} });
    expect(viewer).toMatchObject({ superuser: true, integrityScreener: true, impersonation: false });
    expect(getUserRole).not.toHaveBeenCalled();
    expect(listAppKeysForUser).not.toHaveBeenCalled();
  });
  test('no grant is false; a failed grant read is null, never false', async () => {
    listAppKeysForUser.mockResolvedValueOnce(['reviewers']);
    expect((await loadJ27Viewer({ profileId: 7, callerSystemId: GUID, env: {} })).integrityScreener).toBe(false);
    listAppKeysForUser.mockRejectedValueOnce(new Error('down'));
    expect((await loadJ27Viewer({ profileId: 7, callerSystemId: GUID, env: {} })).integrityScreener).toBeNull();
  });
  test('auth bypass (no profile, non-GUID actor): nothing is read, nothing is claimed', async () => {
    const viewer = await loadJ27Viewer({ profileId: null, callerSystemId: 'not-a-guid', env: {} });
    expect(viewer).toMatchObject({ superuser: null, mapped: false, integrityScreener: null });
    expect(getUserRole).not.toHaveBeenCalled();
    expect(listAppKeysForUser).not.toHaveBeenCalled();
  });
  test('isLeadPd compares mapped ids case-insensitively and refuses anything else', () => {
    expect(isLeadPd(GUID.toUpperCase(), GUID)).toBe(true);
    expect(isLeadPd(GUID, 'aaaaaaaa-0000-4000-8000-000000000002')).toBe(false);
    expect(isLeadPd(null, GUID)).toBe(false);
    expect(isLeadPd('pd-1', 'pd-1')).toBe(false);
  });
});

describe('useJ27CycleRows keeps the viewer in the row snapshot', () => {
  const PROGRAM = 'p1';
  const body = (over = {}) => ({ programId: PROGRAM, cycleCode: 'J27', scope: 'my', proposals: [{ requestId: 'r1' }], ...over });
  const respond = (data, status = 200) => ({ ok: status < 300, status, headers: { get: () => 'application/json' }, json: async () => data, text: async () => JSON.stringify(data) });
  const props = { enabled: true, programId: PROGRAM, cycleCode: 'J27', scope: 'my' };

  test('a viewer arrives with its rows', async () => {
    const viewer = { superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: true };
    global.fetch = jest.fn(async () => respond(body({ viewer })));
    const { result } = renderHook(() => useJ27CycleRows(props));
    await waitFor(() => expect(result.current.hasSnapshot).toBe(true));
    expect(result.current.viewer).toEqual(viewer);
    expect(result.current.rows).toHaveLength(1);
  });
  test('a missing or malformed viewer (an older server) is null and the rows still show', async () => {
    for (const viewer of [undefined, 'yes', [1], {}, { superuser: 'false', mapped: true, integrityScreener: null, rationaleFieldReady: true, impersonation: true }]) {
      global.fetch = jest.fn(async () => respond(body(viewer === undefined ? {} : { viewer })));
      const { result, unmount } = renderHook(() => useJ27CycleRows(props));
      await waitFor(() => expect(result.current.hasSnapshot).toBe(true));
      expect(result.current.viewer).toBeNull();
      expect(result.current.rows).toHaveLength(1);
      unmount();
    }
  });
  test('a failed refresh keeps the previous rows and their viewer together', async () => {
    const viewer = { superuser: true, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: false };
    global.fetch = jest.fn(async () => respond(body({ viewer })));
    const { result } = renderHook(() => useJ27CycleRows(props));
    await waitFor(() => expect(result.current.viewer).toEqual(viewer));
    global.fetch = jest.fn(async () => respond({ error: 'down' }, 500));
    await act(async () => { result.current.reload(); });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.viewer).toEqual(viewer);
    expect(result.current.rows).toHaveLength(1);
  });
  test('denied access clears rows and viewer together', async () => {
    global.fetch = jest.fn(async () => respond(body({ viewer: { superuser: true, mapped: true, integrityScreener: null, rationaleFieldReady: false, impersonation: false } })));
    const { result } = renderHook(() => useJ27CycleRows(props));
    await waitFor(() => expect(result.current.viewer).toBeTruthy());
    global.fetch = jest.fn(async () => respond({ error: 'no' }, 403));
    await act(async () => { result.current.reload(); });
    await waitFor(() => expect(result.current.error).toBeTruthy());
    expect(result.current.viewer).toBeNull();
    expect(result.current.rows).toEqual([]);
  });
});
