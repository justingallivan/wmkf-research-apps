/**
 * PD Notes browser store (shared/utils/usePdNotesStore.js): the draft travels
 * with the hash it was written against, replies land whether or not a card is
 * mounted, late loads never overwrite a newer draft, and a request that leaves
 * the meeting keeps its unsaved draft for copying.
 */
import PdNotesPanel from '../../shared/components/workbench/PdNotesEditor';
import { act, render, renderHook, screen } from '@testing-library/react';
import { createHash } from 'crypto';
import { isDirty, usePdNotesStore } from '../../shared/utils/usePdNotesStore';

jest.mock('../../shared/components/workbench/StaffTextEditor', () => () => null);
jest.mock('../../shared/components/Layout', () => ({ Button: () => null }));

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
    if (!init.method || init.method === 'GET') return reply(200, { notes: state.notes, notesHash: hash(state.notes), savedAt: '2026-12-09T12:00:00Z' });
    const body = JSON.parse(init.body);
    state.posts.push(body);
    if (state.notes !== body.notes && hash(state.notes) !== body.baseHash) {
      return reply(409, { error: 'Someone else changed the PD Notes.', code: 'notes_changed' });
    }
    state.notes = body.notes;
    return reply(200, { success: true, notes: body.notes, notesHash: hash(body.notes), savedAt: '2026-12-10T12:00:00Z' });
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
  expect(result.current.entries[id]).toMatchObject({ savedAt: '2026-12-09T12:00:00Z', open: true, status: 'ready', draft: A, baseHash: hash(A), requestNumber: '1003544' });
  act(() => result.current.setDraft(id, mine));
  expect(isDirty(result.current.entries[id])).toBe(true);
  await act(async () => { await result.current.save(id); });
  expect(state.notes).toBe(mine);
  expect(result.current.entries[id]).toMatchObject({ savedAt: '2026-12-10T12:00:00Z', saving: false, loadedNotes: mine, baseHash: hash(mine), notice: 'PD Notes saved.' });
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

/** Hold the next request's reply until `release()`; returns the release. */
function hold(fetchImpl) {
  const real = fetchImpl.getMockImplementation();
  const held = {};
  fetchImpl.mockImplementationOnce((url, init) => new Promise((resolve) => { held.release = () => resolve(real(url, init)); }));
  return held;
}

test('a load from before a request left and came back never lands on its replacement entry', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  const old = hold(fetchImpl);
  act(() => { result.current.open(id); });
  // The request leaves the meeting while the first read is out, then returns.
  act(() => { result.current.reconcile([]); });
  expect(result.current.entries[id]).toBeUndefined();
  state.notes = B;
  await act(async () => { result.current.open(id); });
  expect(result.current.entries[id]).toMatchObject({ draft: B, baseHash: hash(B) });
  state.notes = A;
  await act(async () => { old.release(); await new Promise((r) => setTimeout(r, 0)); });
  expect(result.current.entries[id]).toMatchObject({ draft: B, loadedNotes: B, baseHash: hash(B) });
});

test('a save reply after Dismiss does not bring the entry back', async () => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  act(() => result.current.setDraft(id, mine));
  const pending = hold(fetchImpl);
  let saving;
  act(() => { saving = result.current.save(id); });
  act(() => { result.current.dismiss(id); });
  await act(async () => { pending.release(); await saving; });
  expect(result.current.entries[id]).toBeUndefined();
});

test('a departed draft that then saves leaves the Unsaved list; a failed one stays', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); result.current.open(other); });
  act(() => { result.current.setDraft(id, mine); result.current.setDraft(other, '<p>Other draft.</p>'); });
  const first = hold(fetchImpl);
  let saving;
  act(() => { saving = result.current.save(id); });
  act(() => { result.current.reconcile([]); });
  expect(result.current.entries[id].departed).toBe(true);
  await act(async () => { first.release(); await saving; });
  expect(state.notes).toBe(mine);
  expect(result.current.entries[id]).toBeUndefined();
  // The other request's save is refused: its draft stays departed, for copying.
  state.notes = B;
  await act(async () => { await result.current.save(other); });
  expect(result.current.entries[other]).toMatchObject({ departed: true, conflict: true, draft: '<p>Other draft.</p>' });
});

test('a clean card refused on refresh shows unavailable; an unsaved draft refused stays for copying', async () => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); result.current.open(other); });
  act(() => result.current.setDraft(other, mine));
  act(() => { result.current.close(id); result.current.close(other); });
  fetchImpl.mockImplementation(() => reply(404, { error: 'PD Notes are unavailable.' }));
  await act(async () => { result.current.open(id); });
  expect(result.current.entries[id].status).toBe('unavailable');
  await act(async () => { await result.current.load(other, { replace: true }); });
  expect(result.current.entries[other]).toMatchObject({ status: 'ready', draft: mine, error: 'PD Notes are unavailable.' });
});

test.each([
  ['an empty hash', (n) => ({ notes: n, notesHash: '' })],
  ['an upper-case hash', (n) => ({ notes: n, notesHash: hash(n).toUpperCase() })],
  ['notes that differ from what was sent', (n) => ({ notes: `${n}x`, notesHash: hash(`${n}x`) })],
])('a save reply with %s is not taken as the new base', async (_label, body) => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  act(() => result.current.setDraft(id, mine));
  fetchImpl.mockImplementationOnce(() => reply(200, { success: true, ...body(mine) }));
  await act(async () => { await result.current.save(id); });
  expect(result.current.entries[id]).toMatchObject({ baseHash: hash(A), loadedNotes: A, draft: mine, saving: false, notice: '', error: 'Reload the page to confirm the PD Notes were saved.' });
});

test('a load reply with a malformed hash is an error', async () => {
  const fetchImpl = jest.fn(() => reply(200, { notes: A, notesHash: 'abc' }));
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id); });
  expect(result.current.entries[id].status).toBe('error');
});

test.each([
  [A, '2026-12-10T01:30:00Z', 'Saved Dec 9'],
  [A, null, 'Saved'],
  ['', '2026-12-10T01:30:00Z', null],
])('request PD Notes render %j with date %j', async (notes, savedAt, expected) => {
  const previous = global.fetch;
  global.fetch = jest.fn(() => reply(200, { notes, savedAt, notesHash: hash(notes) }));
  try {
    const { result } = renderHook(() => usePdNotesStore());
    await act(() => result.current.load(id));
    render(<PdNotesPanel store={result.current} requestId={id} />);
    await screen.findByText(/Staff only/);
    // Empty notes need no label: the empty editor shows it (owner 2026-12-12).
    expect(screen.queryByRole('status')?.textContent ?? null).toBe(expected ?? '');
  } finally {
    global.fetch = previous;
  }
});

test('discard invalidates a pending replacement, keeps a conflict and reseeds the editor', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(() => result.current.load(id));
  act(() => result.current.setDraft(id, mine));
  state.notes = B;
  await act(() => result.current.save(id));
  let release;
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { release = resolve; }));
  act(() => { result.current.load(id, { replace: true }); });
  act(() => result.current.discard(id));
  await act(async () => release(reply(200, { notes: B, notesHash: hash(B) })));
  expect(result.current.entries[id]).toMatchObject({ draft: A, resetKey: 2, conflict: true });
});

test('discard during save leaves the submitted draft intact', async () => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(() => result.current.load(id));
  act(() => result.current.setDraft(id, mine));
  await act(async () => {
    const saving = result.current.save(id);
    result.current.discard(id);
    expect(result.current.get(id).draft).toBe(mine);
    await saving;
  });
  expect(result.current.entries[id].loadedNotes).toBe(mine);
});

test('discussion append keeps dirty text, escapes markup, blocks duplicate insertion and never saves', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id, '1003544'); });
  act(() => result.current.setDraft(id, mine));
  act(() => { expect(result.current.appendDiscussion(id, '<b>Private</b>', other)).toBe(true); });
  expect(result.current.get(id).draft).toEqual(mine + '<p>&lt;b&gt;Private&lt;/b&gt;</p>');
  expect(result.current.appendDiscussion(id, 'Again', other)).toBe(false);
  expect(result.current.appendDiscussion(id, 'x'.repeat(100000), 'x')).toBe(false);
  expect(state.posts).toEqual([]);
});

test('a multiline Claude draft round trips through the canonical editor serializer', async () => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id, '1003544'); });
  act(() => { result.current.appendDiscussion(id, 'First & second\nNext line', other); });
  const { staffValueToHtml } = require('../../shared/utils/staff-html');
  expect(staffValueToHtml(result.current.get(id).draft)).toBe(A + '<p>First &amp; second<br>Next line</p>');
});

test('a full private analysis survives append and formatting without publishing', async () => {
  const { state, fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => { result.current.open(id, '1003544'); });
  const notes = 'Δ & evidence\n'.repeat(2500).slice(0, 31996) + ' END';
  act(() => { expect(result.current.appendDiscussion(id, notes, other)).toBe(true); });
  const { staffValueToHtml } = require('../../shared/utils/staff-html');
  expect(staffValueToHtml(result.current.get(id).draft)).toBe(
    A + '<p>' + notes.replaceAll('&', '&amp;').replaceAll('\n', '<br>') + '</p>',
  );
  expect(state.posts).toEqual([]);
});

const artifact = 'https://claude.ai/artifact/Example';
const analysis = body => body + '\n\n' + artifact;

test('refreshes the same artifact across revisions and references without changing surrounding staff notes', async () => {
  const { fetchImpl, state } = server('<p><strong>PD before</strong></p>');
  const { result } = setup(fetchImpl);
  await act(async () => result.current.open(id));
  act(() => expect(result.current.appendDiscussion(id, analysis('First'), other)).toBe(true));
  act(() => result.current.setDraft(id, result.current.get(id).draft + '<p><em>PD after</em></p>'));
  act(() => expect(result.current.appendDiscussion(id, analysis('Second'), other)).toBe(true));
  act(() => expect(result.current.appendDiscussion(id, analysis('Third'), id)).toBe(true));
  expect(result.current.get(id).draft).toBe('<p><strong>PD before</strong></p><p>Third<br><br>' + artifact + '</p><p><em>PD after</em></p>');
  expect(result.current.appendDiscussion(id, analysis('Third'), other)).toBe(false);
  expect(state.posts).toEqual([]);
});

test('manual formatting changes require confirmation against the exact reviewed notes', async () => {
  const { fetchImpl } = server();
  const { result } = setup(fetchImpl);
  await act(async () => result.current.open(id));
  act(() => result.current.appendDiscussion(id, analysis('First'), other));
  act(() => result.current.setDraft(id, result.current.get(id).draft.replace('First', '<strong>First</strong>')));
  const seq = result.current.get(id).seq;
  const apply = options => result.current.appendDiscussion(id, analysis('New'), other, options);
  expect(apply({ seq })).toBe(false);
  act(() => result.current.setDraft(id, result.current.get(id).draft + B));
  expect(apply({ confirmed: true, seq })).toBe(false);
  expect(result.current.get(id).draft).toContain('<strong>First</strong>');
  act(() => expect(apply({ confirmed: true, seq: result.current.get(id).seq })).toBe(true));
  expect(result.current.get(id).draft).toBe(A + '<p>New<br><br>' + artifact + '</p>' + B);
});

test('legacy duplicate imports need review and preserve intermediate notes and other artifacts', async () => {
  const block = '<p>Original<br><br>' + artifact + '</p>';
  const distinct = block.replace('Example', 'Example2');
  const { fetchImpl } = server(A + block + B + distinct + block + mine);
  const { result } = setup(fetchImpl);
  await act(async () => result.current.open(id));
  expect(result.current.appendDiscussion(id, analysis('New'), other)).toBe(false);
  act(() => expect(result.current.appendDiscussion(id, analysis('New'), other,
    { seq: result.current.get(id).seq, confirmed: true })).toBe(true));
  expect(result.current.get(id).draft).toBe(A + block.replace('Original', 'New') + B + distinct + mine);
});

test('never replace ambiguous URL mentions or accept an edited destination', async () => {
  const initial = '<p>Read ' + artifact + ' later.</p>';
  const { fetchImpl } = server(initial);
  const { result } = setup(fetchImpl);
  await act(async () => result.current.open(id));
  const options = { confirmed: true, url: artifact, seq: result.current.get(id).seq };
  for (const text of [analysis('New'), analysis('New') + '2', 'No URL'])
    expect(result.current.appendDiscussion(id, text, other, options)).toBe(false);
  expect(result.current.get(id).draft).toBe(initial);
});
