/**
 * @jest-environment jsdom
 *
 * Next → (critique plan Stage 2, docs/plans/WORKBENCH_J27_FLOW_CRITIQUE_PLAN_2026-12-10.md):
 * a J27 list saves the order it drew when a row is about to be opened, and the
 * request page offers the row below. shared/utils/listSnapshots.js.
 */
import { fireEvent, render, screen } from '@testing-library/react';

jest.mock('next/link', () => ({ __esModule: true, default: ({ href, children, ...rest }) => <a href={href} {...rest}>{children}</a> }));
jest.mock('../../shared/components/Layout', () => ({ Card: ({ children }) => <div>{children}</div> }));
jest.mock('../../shared/components/workbench/ReviewerStatusIndicator', () => ({ __esModule: true, default: () => null }));

import {
  LIST_SNAPSHOT_CAP, LIST_SNAPSHOT_MAX_AGE_MS, LIST_SNAPSHOT_PREFIX, newListSnapshotId, nextInListSnapshot, listQueue, awaitingRecommendation, markRecommendationSaved, saveListSnapshot,
} from '../../shared/utils/listSnapshots';
import J27RequestList from '../../shared/components/workbench/J27RequestList';

const guid = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const SNAP = guid(900);
const rows3 = [{ requestId: guid(1), phase: 'initial-assessment', awaiting: true }, { requestId: guid(2), phase: 'peer-review' }, { requestId: guid(3), phase: null }];
const snapshotKeys = () => Object.keys(window.localStorage).filter((k) => k.startsWith(LIST_SNAPSHOT_PREFIX));

beforeEach(() => {
  window.localStorage.clear();
  jest.restoreAllMocks();
  let i = 0;
  if (!globalThis.crypto) globalThis.crypto = {};
  globalThis.crypto.randomUUID = () => { i += 1; return `${String(500 + i).padStart(8, '0')}-1111-4000-8000-000000000000`; };
});

describe('the snapshot store', () => {
  test('saves only ids, phase keys and recommendation flags, and gives the row below', () => {
    expect(saveListSnapshot(SNAP, 7, rows3, 1000)).toBe(true);
    const stored = JSON.parse(window.localStorage.getItem(LIST_SNAPSHOT_PREFIX + SNAP));
    expect(stored).toEqual({ v: 2, p: '7', t: 1000, r: [[guid(1), 'initial-assessment', true], [guid(2), 'peer-review', null], [guid(3), null, null]] });
    expect(listQueue(SNAP, 7, guid(1), 2000).previous).toBeNull();
    expect(listQueue(SNAP, 7, guid(2), 2000).previous).toEqual({ requestId: guid(1), phase: 'initial-assessment' });
    expect(nextInListSnapshot(SNAP, 7, guid(1), 2000)).toEqual({ requestId: guid(2), phase: 'peer-review' });
    expect(nextInListSnapshot(SNAP, '7', guid(2).toUpperCase(), 2000)).toEqual({ requestId: guid(3), phase: null });
  });

  test('only known, outstanding lead recommendations count', () => {
    const stage = (obligations) => ({ phase: 'initial-assessment', ask: { standing: { recognised: true }, obligations } });
    expect(awaitingRecommendation(stage([{ key: 'recommend' }]))).toBe(true);
    expect(awaitingRecommendation(stage([{ key: 'recommend', cannotTell: true }]))).toBeNull();
    expect(awaitingRecommendation(stage([{ key: 'write-rationale' }]))).toBe(false);
    expect(awaitingRecommendation({ phase: 'peer-review' })).toBe(false);
    saveListSnapshot(SNAP, 7, rows3);
    expect(listQueue(SNAP, 7, guid(3))).toMatchObject({ position: 3, total: 3, awaitingOthers: null, next: null });
  });

  test('confirmed saves preserve expiry, tolerate unavailable storage and leave v1 links intact', () => {
    const key = LIST_SNAPSHOT_PREFIX + SNAP;
    const t = Date.now() - 500;
    markRecommendationSaved(SNAP, 7, guid(1));
    expect(window.localStorage.getItem(key)).toBeNull();
    const old = JSON.stringify({ v: 1, p: '7', t, r: [[guid(1), null], [guid(2), null]] });
    window.localStorage.setItem(key, old);
    markRecommendationSaved(SNAP, 7, guid(1));
    expect(window.localStorage.getItem(key)).toBe(old);
    expect(listQueue(SNAP, 7, guid(1))).toEqual({ next: { requestId: guid(2), phase: null } });
    window.localStorage.removeItem(key);
    saveListSnapshot(SNAP, 7, rows3, t);
    markRecommendationSaved(SNAP, 8, guid(1));
    expect(JSON.parse(window.localStorage.getItem(key)).r[0][2]).toBe(true);
    markRecommendationSaved(SNAP, 7, guid(1));
    const saved = JSON.parse(window.localStorage.getItem(key));
    expect(saved.t).toBe(t);
    expect(saved.r[0][2]).toBe(false);
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    expect(() => markRecommendationSaved(SNAP, 7, guid(2))).not.toThrow();
  });

  test('no Next: last row, not in it, another profile, expired, malformed id, gone', () => {
    saveListSnapshot(SNAP, 7, rows3, 1000);
    expect(nextInListSnapshot(SNAP, 7, guid(3), 2000)).toBeNull();
    expect(nextInListSnapshot(SNAP, 7, guid(4), 2000)).toBeNull();
    expect(nextInListSnapshot(SNAP, 8, guid(1), 2000)).toBeNull();
    expect(nextInListSnapshot(SNAP, null, guid(1), 2000)).toBeNull();
    expect(nextInListSnapshot(SNAP, 7, guid(1), 1000 + LIST_SNAPSHOT_MAX_AGE_MS + 1)).toBeNull();
    expect(nextInListSnapshot('not-a-guid', 7, guid(1), 2000)).toBeNull();
    expect(nextInListSnapshot(guid(901), 7, guid(1), 2000)).toBeNull();
    window.localStorage.setItem(LIST_SNAPSHOT_PREFIX + SNAP, '{bad');
    expect(nextInListSnapshot(SNAP, 7, guid(1), 2000)).toBeNull();
  });

  test('saving the same id again keeps the first order; no profile saves nothing', () => {
    saveListSnapshot(SNAP, 7, rows3, 1000);
    saveListSnapshot(SNAP, 7, [...rows3].reverse(), 1500);
    expect(nextInListSnapshot(SNAP, 7, guid(1), 2000)?.requestId).toBe(guid(2));
    expect(saveListSnapshot(guid(902), null, rows3, 1000)).toBe(false);
    expect(snapshotKeys()).toHaveLength(1);
  });

  test('keeps at most the cap, newest first, and drops snapshots over a day old', () => {
    window.localStorage.setItem(`${LIST_SNAPSHOT_PREFIX}${guid(800)}`, JSON.stringify({ v: 1, p: '7', t: 0, r: [] }));
    const base = LIST_SNAPSHOT_MAX_AGE_MS + 10;
    for (let k = 0; k < LIST_SNAPSHOT_CAP + 2; k += 1) saveListSnapshot(guid(910 + k), 7, rows3, base + k);
    const keys = snapshotKeys();
    expect(keys).toHaveLength(LIST_SNAPSHOT_CAP);
    expect(keys).not.toContain(`${LIST_SNAPSHOT_PREFIX}${guid(800)}`);
    expect(keys).not.toContain(`${LIST_SNAPSHOT_PREFIX}${guid(910)}`);
    expect(keys).not.toContain(`${LIST_SNAPSHOT_PREFIX}${guid(911)}`);
    expect(keys).toContain(`${LIST_SNAPSHOT_PREFIX}${guid(916)}`);
  });

  test('storage that throws gives no snapshot and no Next', () => {
    jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    expect(saveListSnapshot(SNAP, 7, rows3, 1000)).toBe(false);
    expect(nextInListSnapshot(SNAP, 7, guid(1), 2000)).toBeNull();
  });

  test('a new id is a lower-case GUID, or null without randomUUID', () => {
    expect(newListSnapshotId()).toBe('00000501-1111-4000-8000-000000000000');
    globalThis.crypto.randomUUID = undefined;
    expect(newListSnapshotId()).toBeNull();
  });
});

describe('the list', () => {
  const ME = { superuser: false, mapped: true, integrityScreener: true, rationaleFieldReady: true, impersonation: true };
  const listRow = (n, title, discipline) => ({
    requestId: guid(n), requestNumber: String(1009000 + n), title, institution: 'U', programDirector: 'Me', projectLeader: 'PI',
    isMine: true, viewerIsLead: true, discipline, j27: { phase: 'initial-assessment', taskKeys: [], blockerKeys: [] },
  });
  const state = (rows) => ({ rows, viewer: ME, hasSnapshot: true, loading: false, error: null, reload: () => {} });
  const hrefOf = (title) => new URL(screen.getByText(title).closest('li').querySelector('a').getAttribute('href'), 'https://x.test');
  const renderList = (rows, props = {}) => render(
    <J27RequestList tab="requests" scope="all" onScopeChange={() => {}} search="" onSearchChange={() => {}}
      rowsState={state(rows)} backQuery="cycleCode=J27" viewerProfileId={7} {...props} />,
  );

  test('v2 snapshots the displayed recommendation obligations, including a one-row queue', () => {
    const row = listRow(1, 'Alpha');
    row.j27.ask = { standing: { recognised: true, key: 'unscored' }, recommendation: null,
      obligations: [{ key: 'recommend', open: true, accountable: 'lead', countable: true }] };
    renderList([row], { layoutV2: true });
    const id = hrefOf('Alpha').searchParams.get('list');
    fireEvent.pointerDown(screen.getByText('Alpha').closest('li').querySelector('a'));
    expect(JSON.parse(window.localStorage.getItem(LIST_SNAPSHOT_PREFIX + id)).r).toEqual([[guid(1), 'initial-assessment', true]]);
  });

  test('row links carry the list id; nothing is saved until a row is about to open', () => {
    renderList([listRow(1, 'Alpha'), listRow(2, 'Beta')]);
    const id = hrefOf('Alpha').searchParams.get('list');
    expect(id).toBe('00000501-1111-4000-8000-000000000000');
    expect(hrefOf('Beta').searchParams.get('list')).toBe(id);
    expect(snapshotKeys()).toHaveLength(0);
    fireEvent.pointerDown(screen.getByText('Alpha').closest('li').querySelector('a'));
    expect(nextInListSnapshot(id, 7, guid(1))).toEqual({ requestId: guid(2), phase: 'initial-assessment' });
  });

  test('layout v2: phase and All requests links let the destination resume', () => {
    const view = renderList([listRow(1, 'Alpha')], { tab: 'initial-assessment', layoutV2: true });
    expect(hrefOf('Alpha').searchParams.get('tab')).toBeNull();
    view.unmount();
    renderList([listRow(1, 'Alpha')], { layoutV2: true });
    expect(hrefOf('Alpha').searchParams.get('tab')).toBeNull();
  });

  test('without v2 an unopened request still opens on Overview from a phase tab', () => {
    renderList([listRow(1, 'Alpha')], { tab: 'initial-assessment' });
    expect(hrefOf('Alpha').searchParams.get('tab')).toBe('overview');
  });

  test('a click alone (screen reader, voice control) saves too', () => {
    renderList([listRow(1, 'Alpha'), listRow(2, 'Beta')]);
    fireEvent.click(screen.getByText('Alpha').closest('li').querySelector('a'));
    expect(snapshotKeys()).toHaveLength(1);
  });

  test('a context menu (open in new tab, copy address) saves too', () => {
    renderList([listRow(1, 'Alpha'), listRow(2, 'Beta')]);
    fireEvent.contextMenu(screen.getByText('Beta').closest('li').querySelector('a'));
    expect(snapshotKeys()).toHaveLength(1);
  });

  test('typing a search makes a new id but saves nothing', () => {
    renderList([listRow(1, 'Alpha'), listRow(2, 'Beta'), listRow(3, 'Alpine')]);
    const before = hrefOf('Alpha').searchParams.get('list');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Alp' } });
    const after = hrefOf('Alpha').searchParams.get('list');
    expect(after).not.toBe(before);
    expect(snapshotKeys()).toHaveLength(0);
    fireEvent.keyDown(screen.getByText('Alpha').closest('li').querySelector('a'), { key: 'Enter' });
    expect(nextInListSnapshot(after, 7, guid(1))?.requestId).toBe(guid(3));
  });

  test('grouped by discipline, Next follows the order drawn', () => {
    window.localStorage.setItem('wmkf.groupByDiscipline', '1');
    const life = (group) => ({ branch: 'Life Sciences', group });
    renderList([
      listRow(1, 'Physics', { branch: 'Physical Sciences', group: 'Chemistry' }),
      listRow(2, 'Neuro', life('Neuroscience')),
      listRow(3, 'Cells', life('Cell Biology')),
    ]);
    const drawn = [...document.querySelectorAll('a[data-request-row]')].map((a) => a.textContent.replace('#', ''));
    expect(drawn).toEqual(['1009003', '1009002', '1009001']);
    fireEvent.pointerDown(screen.getByText('Cells').closest('li').querySelector('a'));
    const id = hrefOf('Cells').searchParams.get('list');
    expect(nextInListSnapshot(id, 7, guid(3))?.requestId).toBe(guid(2));
    expect(nextInListSnapshot(id, 7, guid(2))?.requestId).toBe(guid(1));
  });

  test('institution headings and Next share the filtered order across list tabs', () => {
    const rows = [
      { ...listRow(1, 'Study Z'), institution: 'Zeta' },
      { ...listRow(2, 'Study without institution'), institution: '   ' },
      { ...listRow(3, 'Study A1'), institution: ' Alpha ' },
      { ...listRow(4, 'Hidden project'), institution: 'Beta' },
      { ...listRow(5, 'Study A2'), institution: 'alpha' },
    ];
    const view = renderList(rows, { tab: 'initial-assessment' });
    fireEvent.click(screen.getByRole('button', { name: 'View options' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Group by institution' }));
    expect(screen.getByRole('heading', { name: 'Alpha (2)' })).toBeInTheDocument();
    view.unmount();

    renderList(rows, { tab: 'requests' });
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Study' } });
    expect(screen.getAllByRole('heading', { level: 3 }).map(h => h.textContent)).toEqual([
      'Alpha (2)', 'Zeta (1)', 'Institution unavailable (1)',
    ]);
    const links = [...document.querySelectorAll('a[data-request-row]')];
    expect(links.map(link => link.textContent)).toEqual(['#1009003', '#1009005', '#1009001', '#1009002']);
    fireEvent.pointerDown(links[0]);
    const id = hrefOf('Study A1').searchParams.get('list');
    for (const [current, next] of [[3, 5], [5, 1], [1, 2]]) {
      expect(nextInListSnapshot(id, 7, guid(current))?.requestId).toBe(guid(next));
    }
  });

  test('no signed-in profile, or one row: no list id', () => {
    const { unmount } = renderList([listRow(1, 'Alpha'), listRow(2, 'Beta')], { viewerProfileId: null });
    expect(hrefOf('Alpha').searchParams.get('list')).toBeNull();
    unmount();
    renderList([listRow(1, 'Alpha')]);
    expect(hrefOf('Alpha').searchParams.get('list')).toBeNull();
  });
});
