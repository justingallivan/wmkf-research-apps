/**
 * The order a J27 list showed, so a request opened from it can offer "Next →" to
 * the row that was below it (critique plan Stage 2,
 * docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md).
 *
 * Client-only contract: one localStorage key per snapshot, `wmkf.listSnapshot.<id>`
 * (`<id>` a random lower-case GUID minted per list mount and displayed order). The
 * value is JSON `{ v: 2, p, t, r }`: `p` the signed-in profile id as a string, `t`
 * the save time in ms, `r` the rows in the order shown as `[requestGuid, phaseKey, awaiting]`
 * (awaiting is true for an outstanding recommendation, false if none is owed, null if unknown). No search text, names,
 * titles or request numbers. The phase key lets Next land on the tab a list click
 * would (owner, 2026-12-11).
 *
 * A list saves its snapshot only when a row is about to be opened (pointer down,
 * key down, context menu, click), not on every render, so typing in the search box cannot
 * push out a snapshot another tab is following. A confirmed save updates only the current row’s flag in that snapshot. At most LIST_SNAPSHOT_CAP are kept, none older
 * than a day; a snapshot saved by another profile is ignored. Storage that cannot be
 * used gives no snapshot, and so no Next link.
 */
import { isGuid } from '../../lib/utils/guid';

export const LIST_SNAPSHOT_PREFIX = 'wmkf.listSnapshot.';
export const LIST_SNAPSHOT_CAP = 5;
export const LIST_SNAPSHOT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// Display hint for same-tab transitions only. Keep just the last opened
// list in memory. Never add numbers to localStorage or use them for lookups.
let activeNumbers = null;

const PHASE_RE = /^[a-z][a-z-]{0,39}$/;

const cleanGuid = (value) => (isGuid(value) ? String(value).trim().toLowerCase() : null);
const cleanProfile = (value) => (value === null || value === undefined || value === '' ? null : String(value));

/** A new snapshot id, or null where the browser cannot make one. */
export function newListSnapshotId() {
  try {
    const id = globalThis.crypto?.randomUUID?.();
    return cleanGuid(id);
  } catch {
    return null;
  }
}

function readEntry(key) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key));
    return parsed && typeof parsed === 'object' && [1, 2].includes(parsed.v) ? parsed : null;
  } catch {
    return null;
  }
}

/** Drop snapshots that are malformed or over a day old, then the oldest beyond the cap. */
function prune(now, keepKey) {
  const keys = [];
  for (let i = 0; i < window.localStorage.length; i += 1) {
    const key = window.localStorage.key(i);
    if (typeof key === 'string' && key.startsWith(LIST_SNAPSHOT_PREFIX)) keys.push(key);
  }
  const live = [];
  for (const key of keys) {
    const entry = readEntry(key);
    if (!entry || typeof entry.t !== 'number' || now - entry.t > LIST_SNAPSHOT_MAX_AGE_MS) {
      window.localStorage.removeItem(key);
    } else {
      live.push({ key, t: key === keepKey ? Infinity : entry.t });
    }
  }
  live.sort((a, b) => b.t - a.t);
  for (const { key } of live.slice(LIST_SNAPSHOT_CAP)) window.localStorage.removeItem(key);
}

/**
 * Save the rows shown under `id` for `profileId`. Saving an id already saved does
 * nothing. `rows` is `[{ requestId, phase, awaiting }]` in the order shown.
 * @returns {boolean} whether the snapshot is stored.
 */
export function saveListSnapshot(id, profileId, rows, now = Date.now()) {
  const snapshotId = cleanGuid(id);
  const profile = cleanProfile(profileId);
  if (!snapshotId || !profile || !Array.isArray(rows) || typeof window === 'undefined') return false;
  const key = LIST_SNAPSHOT_PREFIX + snapshotId;
  try {
    if (activeNumbers?.key !== key || activeNumbers.profile !== profile) {
      activeNumbers = { key, profile, numbers: new Map(rows.map(row => [cleanGuid(row?.requestId), row?.requestNumber])) };
    }
    if (window.localStorage.getItem(key) !== null) return true;
    const r = rows
      .map((row) => [cleanGuid(row?.requestId), typeof row?.phase === 'string' && PHASE_RE.test(row.phase) ? row.phase : null,
        typeof row?.awaiting === 'boolean' ? row.awaiting : null])
      .filter(([requestId]) => requestId);
    window.localStorage.setItem(key, JSON.stringify({ v: 2, p: profile, t: now, r }));
    prune(now, key);
    return true;
  } catch {
    return false;
  }
}

// Use the same obligation as the list. Closed and later-phase requests owe no recommendation.
export function awaitingRecommendation(stage) {
  if (!stage?.phase) return null;
  if (stage.phase !== 'initial-assessment') return false;
  const ask = stage.ask;
  if (!ask?.standing?.recognised || !Array.isArray(ask.obligations)) return null;
  const task = ask.obligations.find((item) => item.key === 'recommend');
  return task?.cannotTell ? null : Boolean(task);
}

function locate(id, profileId, requestId, now) {
  const snapshotId = cleanGuid(id);
  const profile = cleanProfile(profileId);
  const current = cleanGuid(requestId);
  if (!snapshotId || !profile || !current || typeof window === 'undefined') return null;
  let entry;
  try {
    entry = readEntry(LIST_SNAPSHOT_PREFIX + snapshotId);
  } catch {
    return null;
  }
  if (!entry || entry.p !== profile || typeof entry.t !== 'number' || now - entry.t > LIST_SNAPSHOT_MAX_AGE_MS) return null;
  if (!Array.isArray(entry.r)) return null;
  const index = entry.r.findIndex((pair) => Array.isArray(pair) && cleanGuid(pair[0]) === current);
  if (index < 0) return null;
  return { entry, index, key: LIST_SNAPSHOT_PREFIX + snapshotId };
}

// The current row comes from the live page. A v1 link still navigates without a count.
export function listQueue(id, profileId, requestId, now = Date.now()) {
  const found = locate(id, profileId, requestId, now);
  if (!found) return null;
  const { entry, index } = found;
  const rows = entry.r;
  function neighbour(pair) {
    const id = Array.isArray(pair) ? cleanGuid(pair[0]) : null;
    return id ? { requestId: id, phase: typeof pair[1] === 'string' && PHASE_RE.test(pair[1]) ? pair[1] : null } : null;
  }
  const next = neighbour(rows[index + 1]);
  if (entry.v === 1 || !rows.every(row => Array.isArray(row) && cleanGuid(row[0]))) return { next };
  const others = rows.filter((_, i) => i !== index);
  const awaitingOthers = others.every(row => typeof row[2] === 'boolean')
    ? others.filter(row => row[2]).length : null;
  const number = activeNumbers?.key === found.key && activeNumbers.profile === entry.p
    ? activeNumbers.numbers.get(cleanGuid(requestId)) : null;
  return { ...(number ? { requestNumber: number } : {}), next, previous: neighbour(rows[index - 1]), position: index + 1, total: rows.length, awaitingOthers };
}

export function nextInListSnapshot(id, profileId, requestId, now = Date.now()) {
  return listQueue(id, profileId, requestId, now)?.next ?? null;
}

// Carry a confirmed save into Next, preserving the original order and expiry.
export function markRecommendationSaved(id, profileId, requestId) {
  const found = locate(id, profileId, requestId, Date.now());
  if (found?.entry.v !== 2) return;
  const { entry, index, key } = found;
  entry.r[index][2] = false;
  try {
    window.localStorage.setItem(key, JSON.stringify(entry));
  } catch { /* Storage is optional. The page still has the confirmed save. */ }
}
