/**
 * Requests this browser has opened, so a J27 cycle-list link can open an unseen
 * request on its Overview and a seen one on its current phase (owner, 2026-12-09;
 * docs/plans/J27_REQUEST_FIRST_VISIT_OVERVIEW_PLAN_2026-12-09.md).
 *
 * Client-only contract: localStorage key `wmkf.openedRequests` holds a JSON array
 * of lower-case request GUIDs in the order first opened, at most 2,000; past that
 * the earliest drop. No titles, names or numbers. Not per user: a shared browser
 * profile shares it.
 *
 * Storage that cannot be used (unreadable, malformed, or a write that failed in
 * this running page) gives `null`, and the list keeps today's phase links rather
 * than sending every click through Overview. Two tabs writing at once can lose one
 * id (one more Overview landing); accepted.
 */
import { useEffect, useState } from 'react';
import { isGuid } from '../../lib/utils/guid';

export const OPENED_REQUESTS_KEY = 'wmkf.openedRequests';
export const OPENED_REQUESTS_CAP = 2000;

// A write that failed (quota, privacy mode) holds for the rest of this running page.
let writeFailed = false;

/** Test hook: forget a failed write. */
export function resetOpenedRequestsForTest() {
  writeFailed = false;
}

/**
 * @returns {{ ok: true, ids: string[] } | { ok: false }} the stored ids, or not
 *   usable (storage unreadable, or a value that is not a JSON array). Entries that
 *   are not GUIDs are skipped; a missing key is an empty list.
 */
export function readOpened() {
  let raw;
  try {
    raw = window.localStorage.getItem(OPENED_REQUESTS_KEY);
  } catch {
    return { ok: false };
  }
  if (raw === null) return { ok: true, ids: [] };
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false };
  }
  if (!Array.isArray(parsed)) return { ok: false };
  return { ok: true, ids: parsed.filter((id) => isGuid(id)).map((id) => id.trim().toLowerCase()) };
}

/** The opened set for links, or `null` when it cannot be trusted. */
export function openedSet() {
  if (writeFailed || typeof window === 'undefined') return null;
  const read = readOpened();
  return read.ok ? new Set(read.ids) : null;
}

function storageReadable() {
  try {
    window.localStorage.getItem(OPENED_REQUESTS_KEY);
    return true;
  } catch {
    return false;
  }
}

/** Record one opened request. A malformed value is replaced; an unreadable store is left alone. */
export function recordOpened(requestId) {
  if (!isGuid(requestId) || writeFailed || typeof window === 'undefined') return;
  const id = requestId.trim().toLowerCase();
  // Read fresh just before writing, so another tab's additions are kept.
  const read = readOpened();
  if (!read.ok && !storageReadable()) return;
  // A malformed value starts again.
  const ids = read.ok ? read.ids : [];
  if (ids.includes(id)) return;
  const next = [...ids, id].slice(-OPENED_REQUESTS_CAP);
  try {
    window.localStorage.setItem(OPENED_REQUESTS_KEY, JSON.stringify(next));
  } catch {
    writeFailed = true;
  }
}

/**
 * The opened set, read synchronously on first render (rows are fetched on the
 * client, so a list never renders a link before this read), and kept current when
 * another tab opens a request (`storage`, including removal and `clear()`).
 *
 * @returns {Set<string> | null}
 */
export function useOpenedRequests() {
  const [opened, setOpened] = useState(() => openedSet());
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === OPENED_REQUESTS_KEY || event.key === null) setOpened(openedSet());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
  return opened;
}

// Layout v2 remembers only top-level tabs, per browser profile and signed-in viewer.
// Keep the v1 seen set intact for the fallback layout.
const requestTabs = new Set(['overview', 'initial-assessment', 'peer-review', 'deliberations', 'final-assessment', 'awardee']);

function storedTabs(viewer) {
  const key = 'wmkf.requestTabs.' + viewer;
  let entries;
  try {
    entries = JSON.parse(window.localStorage.getItem(key));
  } catch {
    entries = null;
  }
  const valid = Array.isArray(entries) ? entries.filter(pair =>
    Array.isArray(pair) && pair.length === 2 && isGuid(pair[0]) && requestTabs.has(pair[1])) : [];
  return { key, tabs: new Map(valid.slice(-OPENED_REQUESTS_CAP)) };
}

export function lastRequestTab(viewer, id) {
  if (!viewer || !isGuid(id)) return 'overview';
  return storedTabs(viewer).tabs.get(id.toLowerCase()) || 'overview';
}

export function rememberRequestTab(viewer, id, tab) {
  if (!viewer || !isGuid(id) || !requestTabs.has(tab)) return;
  const { key, tabs } = storedTabs(viewer);
  const request = id.toLowerCase();
  tabs.delete(request);
  tabs.set(request, tab);
  try {
    window.localStorage.setItem(key, JSON.stringify([...tabs].slice(-OPENED_REQUESTS_CAP)));
  } catch {
    // Browser storage is optional.
  }
}
