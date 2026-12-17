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
import { STAFF_HTML_FORMAT, readStaffValue, serializeStaffHtml } from './staff-html';

export const PD_NOTES_MAX = 100000;
export const PD_NOTES_ENDPOINT = '/api/workbench/pd-notes';

const blank = (requestId) => ({
  requestId,
  requestNumber: '',
  open: false,
  // idle | loading | ready | unavailable | error
  status: 'idle',
  loadedNotes: '',
  savedAt: null,
  baseHash: null,
  draft: '',
  saving: false,
  // Set from one counter for the store's life by every draft change and every request
  // start, so it is never reused, even by a replacement entry; a GET reply applies only if unchanged.
  seq: 0,
  resetKey: 0,
  conflict: false,
  error: '',
  notice: '',
  departed: false,
  // Which life of the entry this is: a dismissed or evicted entry and its replacement never share one.
  gen: 0,
});

const HASH = /^[0-9a-f]{64}$/;

/** An unsaved draft: loaded, and different from what was loaded or saved. */
export const isDirty = (entry) => Boolean(entry && entry.status === 'ready' && entry.draft !== entry.loadedNotes);

const artifactEnd = /\n(https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]{1,128})$/;
const paragraphHtml = lines => serializeStaffHtml({ paragraphs: [lines] });

// Imports are one staff paragraph with explicit line breaks. Never scan back
// across a paragraph boundary or treat an inline reference as replaceable.
export function discussionChange(entry, text, expectedUrl) {
  const value = text.trim().replaceAll('\r\n', '\n');
  const url = value.match(artifactEnd)?.[1];
  if (expectedUrl && url !== expectedUrl) return { kind: 'invalid' };
  const model = readStaffValue(entry?.draft || '');
  const incoming = value.split('\n').map(line => line ? [{ text: line, marks: [] }] : []);
  const html = paragraphHtml(incoming);
  const matches = [];
  if (url) {
    for (const [index, lines] of model.paragraphs.entries()) {
      const plain = lines.map(line => line.map(run => run.text).join('')).join('\n');
      const occurrences = plain.match(/https:\/\/claude\.ai\/artifact\/[A-Za-z0-9_-]+/g) || [];
      if (!occurrences.includes(url)) continue;
      if (occurrences.length !== 1 || !plain.endsWith('\n\n' + url) || !plain.slice(0, -url.length).trim())
        return { kind: 'ambiguous' };
      matches.push({ index, plain, html: paragraphHtml(lines) });
    }
  }
  if (matches.length === 1 && matches[0].html === html) return { kind: 'same' };
  const review = matches.length > 1 || (matches.length === 1 && matches[0].html !== entry?.analysisHtml);
  if (matches.length) {
    for (const match of matches.slice(1).reverse()) model.paragraphs.splice(match.index, 1);
    model.paragraphs[matches[0].index] = incoming;
  } else {
    model.paragraphs.push(incoming);
  }
  const draft = serializeStaffHtml(model);
  if (draft.length > PD_NOTES_MAX) return { kind: 'limit' };
  return { kind: review ? 'review' : matches.length ? 'update' : 'add',
    draft, html, url, previous: matches.map(match => match.plain) };
}

export function usePdNotesStore({ fetchImpl } = {}) {
  const ref = useRef({});
  const counter = useRef(0);
  const [version, setVersion] = useState(0);
  const next = () => { counter.current += 1; return counter.current; };

  const get = useCallback((requestId) => ref.current[requestId] || blank(requestId), []);
  const update = useCallback((requestId, change) => {
    const previous = ref.current[requestId] || { ...blank(requestId), gen: next() };
    ref.current = { ...ref.current, [requestId]: { ...previous, ...change(previous) } };
    setVersion((v) => v + 1);
  }, []);
  /** Apply a reply only to the entry's same life: never to a dismissed or replaced entry. */
  const updateLive = useCallback((requestId, gen, change) => {
    if (ref.current[requestId]?.gen !== gen) return;
    update(requestId, change);
  }, [update]);

  /**
   * Read the saved notes. Skipped over an unsaved draft or a save in flight,
   * unless `replace` ("Load their version"), which replaces the draft only
   * once the read succeeds.
   */
  const load = useCallback(async (requestId, { replace = false } = {}) => {
    const entry = get(requestId);
    if (entry.saving || (!replace && isDirty(entry))) return;
    const seq = next();
    update(requestId, (e) => ({ seq, status: e.status === 'ready' ? 'ready' : 'loading', error: '' }));
    try {
      const data = await requestJson(`${PD_NOTES_ENDPOINT}?requestId=${encodeURIComponent(requestId)}`, { fetchImpl });
      if (get(requestId).seq !== seq) return;
      if (typeof data?.notes !== 'string' || !HASH.test(data?.notesHash ?? '')) throw new Error('PD Notes could not be loaded.');
      update(requestId, (e) => ({
        status: 'ready', loadedNotes: data.notes, savedAt: data.savedAt ?? null, baseHash: data.notesHash, draft: data.notes,
        conflict: false, error: '', notice: '', resetKey: e.resetKey + 1,
      }));
    } catch (failure) {
      if (get(requestId).seq !== seq) return;
      // A refusal hides the notes unless there is an unsaved draft, which stays for copying.
      update(requestId, (e) => (failure?.status === 404 && !isDirty(e)
        ? { status: 'unavailable', error: '' }
        : { status: e.status === 'ready' ? 'ready' : 'error', error: failure?.message || 'PD Notes could not be loaded.' }));
    }
    // fetchImpl is fixed for the store's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update]);

  const discard = useCallback((requestId) => {
    const entry = get(requestId);
    if (entry.saving || entry.status === 'idle') return;
    update(requestId, e => ({
      seq: next(), draft: e.loadedNotes, discussionReference: null, resetKey: e.resetKey + 1,
      status: e.status === 'loading' ? 'idle' : e.status, error: '', notice: '',
    }));
  }, [get, update]);

  const setDraft = useCallback((requestId, html) => {
    update(requestId, () => ({ draft: html, seq: next(), notice: '' }));
  }, [update]);

  const appendDiscussion = useCallback((requestId, text, reference, options = {}) => {
    const entry = get(requestId);
    if (entry.status !== 'ready' || entry.saving || entry.conflict || !text.trim()
      || (options.seq !== undefined && options.seq !== entry.seq)) return false;
    const change = discussionChange(entry, text, options.url);
    if (!change.draft || (!change.url && entry.discussionReference === reference)
      || (change.kind === 'review' && !(options.confirmed && options.seq === entry.seq))) return false;
    update(requestId, e => ({ draft: change.draft, seq: next(), resetKey: e.resetKey + 1,
      notice: '', discussionReference: reference, analysisHtml: change.url ? change.html : e.analysisHtml }));
    return true;
  }, [get, update]);

  const save = useCallback(async (requestId) => {
    const entry = get(requestId);
    if (entry.saving || entry.status !== 'ready' || entry.conflict || !isDirty(entry)
      || entry.draft.length > PD_NOTES_MAX) return;
    const notes = entry.draft;
    const { gen } = entry;
    update(requestId, () => ({ saving: true, seq: next(), error: '', notice: '' }));
    try {
      const saved = await requestJson(PD_NOTES_ENDPOINT, {
        method: 'POST', fetchImpl,
        body: { requestId, notes, format: STAFF_HTML_FORMAT, baseHash: entry.baseHash },
      });
      // Only a reply that echoes what was sent, with a well-formed hash, becomes the new base.
      if (saved?.notes !== notes || !HASH.test(saved?.notesHash ?? '')) throw new Error('Reload the page to confirm the PD Notes were saved.');
      if (ref.current[requestId]?.gen === gen && ref.current[requestId].departed) {
        // Saved after its request left the meeting: nothing is left to copy.
        const { [requestId]: _saved, ...rest } = ref.current;
        ref.current = rest;
        setVersion((v) => v + 1);
        return;
      }
      updateLive(requestId, gen, () => ({ loadedNotes: saved.notes, savedAt: saved.savedAt ?? null, baseHash: saved.notesHash, notice: 'PD Notes saved.' }));
    } catch (failure) {
      const code = failure?.payload?.code;
      updateLive(requestId, gen, () => ({
        conflict: code === 'notes_changed',
        // The conflict box explains a conflict, so the error line stays free for a failed reload.
        error: code === 'notes_changed' ? '' : (failure?.message || 'PD Notes could not be saved.'),
      }));
    } finally {
      updateLive(requestId, gen, () => ({ saving: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [update, updateLive]);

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
  return useMemo(() => ({ entries, get, load, setDraft, appendDiscussion, save, open, close, reconcile, dismiss, discard }), [version]);
}
