/**
 * PD Notes in the browser (docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md): one
 * entry per request, owned here rather than by a card, because a triage
 * meeting card unmounts on every move and regroup. The store owns every GET and
 * POST, so a reply lands whether or not a card is mounted.
 *
 * An entry keeps the draft together with the hash of the notes it was written
 * against (`baseHash`). Only a load applies a new base, and a load never runs
 * over an unsaved draft except through "Load their version". The editor is
 * read-only while a save is in flight, so a save reply always matches the
 * current draft and its hash becomes the new base.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { requestJson } from './api-request';
import { STAFF_HTML_FORMAT } from './staff-html';

export const PD_NOTES_MAX = 100000;
export const PD_NOTES_ENDPOINT = '/api/workbench/pd-notes';

const blank = (requestId) => ({
  requestId,
  requestNumber: '',
  open: false,
  // idle | loading | ready | unavailable | error
  status: 'idle',
  loadedNotes: '',
  baseHash: null,
  draft: '',
  saving: false,
  // Bumped by every draft change and every request start; a GET reply applies only if unchanged.
  seq: 0,
  resetKey: 0,
  conflict: false,
  error: '',
  notice: '',
  departed: false,
});

/** An unsaved draft: loaded, and different from what was loaded or saved. */
export const isDirty = (entry) => Boolean(entry && entry.status === 'ready' && entry.draft !== entry.loadedNotes);

export function usePdNotesStore({ fetchImpl } = {}) {
  const ref = useRef({});
  const [version, setVersion] = useState(0);

  const get = (requestId) => ref.current[requestId] || blank(requestId);
  const update = useCallback((requestId, change) => {
    const previous = ref.current[requestId] || blank(requestId);
    ref.current = { ...ref.current, [requestId]: { ...previous, ...change(previous) } };
    setVersion((v) => v + 1);
  }, []);

  /**
   * Read the saved notes. Skipped over an unsaved draft or a save in flight,
   * unless `replace` ("Load their version"), which replaces the draft only
   * once the read succeeds.
   */
  const load = useCallback(async (requestId, { replace = false } = {}) => {
    const entry = get(requestId);
    if (entry.saving || (!replace && isDirty(entry))) return;
    const seq = entry.seq + 1;
    update(requestId, (e) => ({ seq, status: e.status === 'ready' ? 'ready' : 'loading', error: '' }));
    try {
      const data = await requestJson(`${PD_NOTES_ENDPOINT}?requestId=${encodeURIComponent(requestId)}`, { fetchImpl });
      if (get(requestId).seq !== seq) return;
      if (typeof data?.notes !== 'string' || typeof data?.notesHash !== 'string') throw new Error('PD Notes could not be loaded.');
      update(requestId, (e) => ({
        status: 'ready', loadedNotes: data.notes, baseHash: data.notesHash, draft: data.notes,
        conflict: false, error: '', notice: '', resetKey: e.resetKey + 1,
      }));
    } catch (failure) {
      if (get(requestId).seq !== seq) return;
      update(requestId, (e) => (failure?.status === 404 && e.status !== 'ready'
        ? { status: 'unavailable', error: '' }
        : { status: e.status === 'ready' ? 'ready' : 'error', error: failure?.message || 'PD Notes could not be loaded.' }));
    }
    // fetchImpl is fixed for the store's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update]);

  const setDraft = useCallback((requestId, html) => {
    update(requestId, (e) => ({ draft: html, seq: e.seq + 1, notice: '' }));
  }, [update]);

  const save = useCallback(async (requestId) => {
    const entry = get(requestId);
    if (entry.saving || entry.status !== 'ready' || entry.conflict || !isDirty(entry)
      || entry.draft.length > PD_NOTES_MAX) return;
    const notes = entry.draft;
    update(requestId, (e) => ({ saving: true, seq: e.seq + 1, error: '', notice: '' }));
    try {
      const saved = await requestJson(PD_NOTES_ENDPOINT, {
        method: 'POST', fetchImpl,
        body: { requestId, notes, format: STAFF_HTML_FORMAT, baseHash: entry.baseHash },
      });
      // A reply without the saved value and its hash cannot become the new base.
      if (typeof saved?.notes !== 'string' || typeof saved?.notesHash !== 'string') throw new Error('Reload the page to confirm the PD Notes were saved.');
      update(requestId, () => ({ loadedNotes: saved.notes, baseHash: saved.notesHash, notice: 'PD Notes saved.' }));
    } catch (failure) {
      const code = failure?.payload?.code;
      update(requestId, () => ({
        conflict: code === 'notes_changed',
        error: failure?.message || 'PD Notes could not be saved.',
      }));
    } finally {
      update(requestId, () => ({ saving: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update]);

  /** Open a card's notes; a clean entry is read again, an unsaved draft is kept as it is. */
  const open = useCallback((requestId, requestNumber = '') => {
    update(requestId, () => ({ open: true, ...(requestNumber ? { requestNumber } : {}) }));
    load(requestId);
  }, [load, update]);

  const close = useCallback((requestId) => update(requestId, () => ({ open: false })), [update]);

  /**
   * After a full meeting load: an unsaved draft whose request left the meeting is
   * marked departed (kept for copying); a clean entry for a departed request is dropped.
   */
  const reconcile = useCallback((presentIds) => {
    const present = new Set(presentIds);
    let changed = false;
    const next = {};
    for (const [id, entry] of Object.entries(ref.current)) {
      const here = present.has(id);
      if (!here && !isDirty(entry) && !entry.saving) { changed = true; continue; }
      const departed = !here && isDirty(entry);
      if (departed !== entry.departed) changed = true;
      next[id] = departed === entry.departed ? entry : { ...entry, departed };
    }
    if (!changed) return;
    ref.current = next;
    setVersion((v) => v + 1);
  }, []);

  const dismiss = useCallback((requestId) => {
    const { [requestId]: _gone, ...rest } = ref.current;
    ref.current = rest;
    setVersion((v) => v + 1);
  }, []);

  const entries = ref.current;
  // `version` makes the returned object change whenever an entry does.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({ entries, get, load, setDraft, save, open, close, reconcile, dismiss }), [version]);
}
