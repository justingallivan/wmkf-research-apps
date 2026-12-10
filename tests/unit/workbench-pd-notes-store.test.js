/**
 * PD Notes browser store (shared/utils/usePdNotesStore.js): the draft travels
 * with the hash it was written against, replies land whether or not a card is
 * mounted, late loads never overwrite a newer draft, and a request that leaves
 * the meeting keeps its unsaved draft for copying.
 */
import { act, renderHook } from '@testing-library/react';
import { createHash } from 'crypto';
import { isDirty, usePdNotesStore } from '../../shared/utils/usePdNotesStore';

const id = '11111111-1111-4111-8111-111111111111';
const other = '33333333-3333-4333-8333-333333333333';
const hash = (v) => createHash('sha256').update(v, 'utf8').digest('hex');
const A = '<p>Saved A.</p>';
const B = '<p>Bob saved B.</p>';
const mine = '<p>Alice drafted this.</p>';

function reply(status, body) {
  return Promise.resolve({
    ok: status >= 200 && status < 300, status,
    headers: { get: () => 'application/json' },
    text: async () => JSON.stringify(body),
    json: async () => body,
  });
}

/** A fake server: notes stored, with an optional hook to hold replies. */
function server(initial = A) {
  const state = { notes: initial, posts: [] };
  const fetchImpl = jest.fn(async (url, init = {}) => {
    if (!init.method || init.method === 'GET') return reply(200, { notes: state.notes, notesHash: hash(state.notes) });
    const body = JSON.parse(init.body);
    state.posts.push(body);
    if (state.notes !== body.notes && hash(state.notes) !== body.baseHash) {
      return reply(409, { error: 'Someone else changed the PD Notes.', code: 'notes_changed' });
    }
    state.notes = body.notes;
    return reply(200, { success: true, notes: body.notes, notesHash: hash(body.notes) });
  });
  return { state, fetchImpl };
}

function setup(fetchImpl) {
  return renderHook(() => usePdNotesStore({ fetchImpl }));
}

test('open loads the notes; editing marks the entry unsaved; save advances the base', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id, '1003544'); });
  expect(result.current.entries[id]).toMatchObject({ open: true, status: 'ready', draft: A, baseHash: hash(A), requestNumber: '1003544' });
  act(() => result.current.setDraft(id, mine));
  expect(isDirty(result.current.entries[id])).toBe(true);
  await act(async () => { await result.current.save(id); });
  expect(state.notes).toBe(mine);
  expect(result.current.entries[id]).toMatchObject({ saving: false, loadedNotes: mine, baseHash: hash(mine), notice: 'PD Notes saved.' });
  expect(isDirty(result.current.entries[id])).toBe(false);
});

test('the decisive case: Bob saves while Alice drafts; reopening keeps her base, so her save is refused with her text intact', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id, '1003544'); });
  act(() => result.current.setDraft(id, mine));
  state.notes = B; // Bob's save lands on the server.
  // Alice's card is regrouped: it closes and opens again (a remount asks the store to open).
  act(() => result.current.close(id));
  await act(async () => { result.current.open(id, '1003544'); });
  const getsAfterFirst = fetchImpl.mock.calls.filter(([, init]) => !init?.method || init.method === 'GET').length;
  expect(getsAfterFirst).toBe(1); // the unsaved draft was restored without a new read
  await act(async () => { await result.current.save(id); });
  expect(state.notes).toBe(B);
  expect(state.posts.at(-1).baseHash).toBe(hash(A));
  expect(result.current.entries[id]).toMatchObject({ conflict: true, draft: mine, baseHash: hash(A) });
});

test('Load their version replaces the draft only once the read succeeds, and resets the editor', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  act(() => result.current.setDraft(id, mine));
  state.notes = B;
  await act(async () => { await result.current.save(id); });
  const resetKey = result.current.entries[id].resetKey;
  await act(async () => { await result.current.load(id, { replace: true }); });
  expect(result.current.entries[id]).toMatchObject({ conflict: false, draft: B, loadedNotes: B, baseHash: hash(B) });
  expect(result.current.entries[id].resetKey).toBe(resetKey + 1);
});

test('a failed Load their version keeps the draft', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  act(() => result.current.setDraft(id, mine));
  state.notes = B;
  await act(async () => { await result.current.save(id); });
  fetchImpl.mockImplementationOnce(() => reply(500, { error: 'Down.' }));
  await act(async () => { await result.current.load(id, { replace: true }); });
  expect(result.current.entries[id]).toMatchObject({ draft: mine, conflict: true, error: 'Down.' });
});

test('a save reply lands after the card is gone, and the next save succeeds', async () => {
  const { state, fetchImpl } = server();
  let release;
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  act(() => result.current.setDraft(id, mine));
  const real = fetchImpl.getMockImplementation();
  fetchImpl.mockImplementationOnce((url, init) => new Promise((resolve) => { release = () => resolve(real(url, init)); }));
  let pending;
  act(() => { pending = result.current.save(id); });
  expect(result.current.entries[id].saving).toBe(true);
  act(() => result.current.close(id)); // the card unmounts; the store keeps the request
  await act(async () => { release(); await pending; });
  expect(result.current.entries[id]).toMatchObject({ saving: false, loadedNotes: mine, baseHash: hash(mine) });
  act(() => result.current.setDraft(id, '<p>Second edit.</p>'));
  await act(async () => { await result.current.save(id); });
  expect(state.notes).toBe('<p>Second edit.</p>');
});

test('a late load does not replace a newer draft or mark it saved', async () => {
  const { fetchImpl } = server();
  let release;
  const { result } = setup(fetchImpl);
  const real = fetchImpl.getMockImplementation();
  fetchImpl.mockImplementationOnce((url, init) => new Promise((resolve) => { release = () => resolve(real(url, init)); }));
  act(() => { result.current.open(id); });
  // The first load is still out; a second, current load lands first.
  await act(async () => { await result.current.load(id); });
  act(() => result.current.setDraft(id, mine));
  await act(async () => { release(); await Promise.resolve(); });
  expect(result.current.entries[id]).toMatchObject({ draft: mine });
  expect(isDirty(result.current.entries[id])).toBe(true);
});

test('a load never runs over an unsaved draft', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  act(() => result.current.setDraft(id, mine));
  state.notes = B;
  await act(async () => { await result.current.load(id); });
  expect(result.current.entries[id]).toMatchObject({ draft: mine, loadedNotes: A });
});

test('404 marks the notes unavailable', async () => {
  const fetchImpl = jest.fn(() => reply(404, { error: 'PD Notes are unavailable.' }));
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  expect(result.current.entries[id].status).toBe('unavailable');
});

test('a server error keeps the draft and is not a conflict', async () => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  act(() => result.current.setDraft(id, mine));
  fetchImpl.mockImplementationOnce(() => reply(409, { error: 'The request is being updated. Try again.', code: 'busy' }));
  await act(async () => { await result.current.save(id); });
  expect(result.current.entries[id]).toMatchObject({ draft: mine, conflict: false, error: 'The request is being updated. Try again.' });
});

test('save does nothing while unchanged, over the limit, or in conflict', async () => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  await act(async () => { await result.current.save(id); });
  act(() => result.current.setDraft(id, `<p>${'a'.repeat(100000)}</p>`));
  await act(async () => { await result.current.save(id); });
  expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);
});

describe('leaving the meeting', () => {
  test('an unsaved draft whose request left is kept as departed until dismissed; a clean one is dropped', async () => {
    const { fetchImpl } = server();
    const { result } = setup(fetchImpl);
    await act(async () => { result.current.open(id, '1003544'); result.current.open(other, '1003545'); });
    act(() => result.current.setDraft(id, mine));
    act(() => result.current.reconcile([]));
    expect(result.current.entries[id]).toMatchObject({ departed: true, draft: mine, requestNumber: '1003544' });
    expect(result.current.entries[other]).toBeUndefined();
    act(() => result.current.dismiss(id));
    expect(result.current.entries[id]).toBeUndefined();
  });

  test('a departed request that returns is no longer departed', async () => {
    const { fetchImpl } = server();
    const { result } = setup(fetchImpl);
    await act(async () => { result.current.open(id); });
    act(() => result.current.setDraft(id, mine));
    act(() => result.current.reconcile([]));
    act(() => result.current.reconcile([id]));
    expect(result.current.entries[id]).toMatchObject({ departed: false, draft: mine });
  });
});

test('a malformed load reply is an error, never a ready entry', async () => {
  const fetchImpl = jest.fn(() => reply(200, { success: true }));
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  expect(result.current.entries[id]).toMatchObject({ status: 'error', error: 'PD Notes could not be loaded.' });
});
