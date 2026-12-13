/**
 * @jest-environment jsdom
 *
 * First visit opens Overview: shared/utils/useOpenedRequests.js
 * (docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md).
 */
import { act, renderHook } from '@testing-library/react';
import {
  lastRequestTab, rememberRequestTab, OPENED_REQUESTS_CAP, OPENED_REQUESTS_KEY, openedSet, readOpened, recordOpened, resetOpenedRequestsForTest, useOpenedRequests,
} from '../../shared/utils/useOpenedRequests';
import { j27RequestHref } from '../../shared/components/workbench/J27RequestList';

const guid = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const stored = () => JSON.parse(window.localStorage.getItem(OPENED_REQUESTS_KEY));

beforeEach(() => {
  window.localStorage.clear();
  resetOpenedRequestsForTest();
  jest.restoreAllMocks();
});

test('records a GUID once, lower-cased; ignores anything else', () => {
  recordOpened('AAAAAAAA-0000-4000-8000-000000000000');
  recordOpened('aaaaaaaa-0000-4000-8000-000000000000');
  recordOpened('1003544');
  recordOpened(null);
  expect(stored()).toEqual(['aaaaaaaa-0000-4000-8000-000000000000']);
});

test('keeps at most the cap, dropping the earliest opened', () => {
  window.localStorage.setItem(OPENED_REQUESTS_KEY, JSON.stringify(Array.from({ length: OPENED_REQUESTS_CAP }, (_, i) => guid(i))));
  recordOpened(guid(OPENED_REQUESTS_CAP));
  const ids = stored();
  expect(ids).toHaveLength(OPENED_REQUESTS_CAP);
  expect(ids[0]).toBe(guid(1));
  expect(ids.at(-1)).toBe(guid(OPENED_REQUESTS_CAP));
});

test('missing is empty; wrong-shape JSON and unreadable storage are not usable', () => {
  expect(readOpened()).toEqual({ ok: true, ids: [] });
  window.localStorage.setItem(OPENED_REQUESTS_KEY, '{}');
  expect(readOpened()).toEqual({ ok: false });
  expect(openedSet()).toBeNull();
  // A malformed value is replaced by the next open.
  recordOpened(guid(1));
  expect(stored()).toEqual([guid(1)]);
  jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(openedSet()).toBeNull();
});

test('readable but unwritable storage: links fall back for the rest of the page', () => {
  jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  expect(openedSet()).toEqual(new Set());
  recordOpened(guid(1));
  expect(openedSet()).toBeNull();
});

test('the link: Overview when unseen, the phase when seen or when the set is unusable', () => {
  const row = { requestId: 'AAAAAAAA-0000-4000-8000-000000000000', requestNumber: '1009001', j27: { phase: 'peer-review' } };
  expect(j27RequestHref(row, new Set())).toBe('/workbench/AAAAAAAA-0000-4000-8000-000000000000?tab=overview&n=1009001');
  expect(j27RequestHref(row, new Set(['aaaaaaaa-0000-4000-8000-000000000000']))).toBe('/workbench/AAAAAAAA-0000-4000-8000-000000000000?tab=peer-review&n=1009001');
  expect(j27RequestHref(row, null)).toBe('/workbench/AAAAAAAA-0000-4000-8000-000000000000?tab=peer-review&n=1009001');
  expect(j27RequestHref({ ...row, requestNumber: null }, new Set())).toBe('/workbench/AAAAAAAA-0000-4000-8000-000000000000?tab=overview');
});

test('v2 leaves tab selection to the destination even for previously seen requests', () => {
  const row = { requestId: guid(1), j27: { phase: 'initial-assessment' } };
  for (const seen of [null, new Set(), new Set([guid(1)])]) {
    expect(j27RequestHref(row, seen, '', '', 'resume')).toBe(`/workbench/${guid(1)}`);
  }
});

test('the link carries the list it came from, so Back returns there', () => {
  const row = { requestId: 'AAAAAAAA-0000-4000-8000-000000000000', requestNumber: '1009001', j27: { phase: 'initial-assessment' } };
  const href = j27RequestHref(row, null, 'view=initial-assessment&cycleCode=J27&standing=needs-step');
  expect(new URL(href, 'https://x.test').searchParams.get('back')).toBe('view=initial-assessment&cycleCode=J27&standing=needs-step');
  expect(j27RequestHref(row, null, '')).not.toContain('back=');
});

test('the hook reads on first render and follows other tabs, including clear()', () => {
  window.localStorage.setItem(OPENED_REQUESTS_KEY, JSON.stringify([guid(1)]));
  const { result } = renderHook(() => useOpenedRequests());
  expect(result.current).toEqual(new Set([guid(1)]));
  window.localStorage.setItem(OPENED_REQUESTS_KEY, JSON.stringify([guid(1), guid(2)]));
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: OPENED_REQUESTS_KEY })); });
  expect(result.current).toEqual(new Set([guid(1), guid(2)]));
  window.localStorage.clear();
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: null })); });
  expect(result.current).toEqual(new Set());
});

test('v2 isolates viewers and requests, validates stored tabs and recovers from malformed data', () => {
  window.localStorage.setItem('wmkf.requestTabs.7', '{');
  expect(lastRequestTab(7, guid(1))).toBe('overview');
  rememberRequestTab(7, guid(1), 'deliberations');
  rememberRequestTab(7, guid(2), 'initial-assessment');
  expect(lastRequestTab(7, guid(1))).toBe('deliberations');
  expect(lastRequestTab(8, guid(1))).toBe('overview');
  expect(lastRequestTab(7, guid(2))).toBe('initial-assessment');
  window.localStorage.setItem('wmkf.requestTabs.7', JSON.stringify([[guid(1), 'invalid']]));
  expect(lastRequestTab(7, guid(1))).toBe('overview');
});
