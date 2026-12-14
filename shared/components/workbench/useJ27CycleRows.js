/**
 * Loads the request list feed once for the J27 Research cycle page. The shell
 * owns one copy of the rows for the current program, cycle and scope; All
 * requests, the phase lists and the tab counts are filters over it
 * (docs/plans/J27_CYCLE_PAGE_BUILD_PLAN_2026-11-09.md, section 2).
 *
 * Same guards as the Request list panel: a newer request supersedes an older
 * one, a response for another program/cycle/scope is refused, and a failed
 * refresh keeps the rows already shown unless access was denied.
 *
 * Data: GET /api/workbench/dashboard?cycleCode=…&scope=…&programId=…
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { requestEnvelope } from '../../utils/api-request';

const BOOLEAN_FIELDS = ['mapped', 'rationaleFieldReady', 'impersonation'];
const NULLABLE_BOOLEAN_FIELDS = ['superuser', 'integrityScreener'];
/** The ask model's viewer facts (PR 1) when every field has its type; anything else is null. */
export function validJ27Viewer(viewer) {
  if (!viewer || typeof viewer !== 'object' || Array.isArray(viewer)) return null;
  if (!BOOLEAN_FIELDS.every((field) => typeof viewer[field] === 'boolean')) return null;
  if (!NULLABLE_BOOLEAN_FIELDS.every((field) => viewer[field] === null || typeof viewer[field] === 'boolean')) return null;
  return viewer;
}

const keyOf = (programId, cycleCode, scope) => JSON.stringify([String(programId || '').toLowerCase(), cycleCode || '', scope || '']);

export function useJ27CycleRows({ enabled, programId, cycleCode, scope }) {
  const [state, setState] = useState({ key: null, rows: [], viewer: null, error: null, errorKey: null });
  const [loading, setLoading] = useState(false);
  const requestRef = useRef(0);
  const currentKey = enabled && programId && cycleCode ? keyOf(programId, cycleCode, scope) : null;

  // Set synchronously at load entry, so two focus events before a render start one read.
  const inFlightRef = useRef(false);
  const load = useCallback(async (program, cycle, sc) => {
    const request = ++requestRef.current;
    const loadKey = keyOf(program, cycle, sc);
    inFlightRef.current = true;
    setLoading(true);
    try {
      const { ok, status, data: body } = await requestEnvelope(
        `/api/workbench/dashboard?cycleCode=${encodeURIComponent(cycle)}&scope=${sc}&programId=${encodeURIComponent(program)}`,
        { tolerantBody: true },
      );
      if (requestRef.current !== request) return;
      if (!ok) {
        const error = new Error((body && typeof body === 'object' && body.error) || `Failed to load requests (${status})`);
        error.status = status;
        throw error;
      }
      const matches = body && typeof body === 'object' && Array.isArray(body.proposals)
        && String(body.programId || '').toLowerCase() === String(program).toLowerCase()
        && String(body.cycleCode || '') === String(cycle)
        && String(body.scope || '') === String(sc);
      if (!matches) {
        const error = new Error('The request list response did not match the selected program and cycle.');
        error.clearSnapshot = true;
        throw error;
      }
      // The ask model's viewer facts (PR 1) ride the same snapshot as the rows. A
      // missing or malformed viewer (an older server during a deploy) is null and
      // never fails the match above.
      const viewer = validJ27Viewer(body.viewer);
      setState({ key: loadKey, rows: body.proposals, viewer, error: null, errorKey: null });
    } catch (error) {
      if (requestRef.current !== request) return;
      const clear = error.status === 401 || error.status === 403 || error.clearSnapshot === true;
      setState((previous) => ({
        key: clear ? loadKey : previous.key,
        rows: clear ? [] : previous.rows,
        viewer: clear ? null : previous.viewer,
        error: error.message,
        errorKey: loadKey,
      }));
    } finally {
      if (requestRef.current === request) { inFlightRef.current = false; setLoading(false); }
    }
  }, []);

  useEffect(() => {
    if (!currentKey) {
      requestRef.current += 1;
      inFlightRef.current = false;
      setLoading(false);
      return undefined;
    }
    void load(programId, cycleCode, scope);
    return () => { requestRef.current += 1; };
  }, [currentKey, load, programId, cycleCode, scope]);

  const hasSnapshot = currentKey !== null && state.key === currentKey;
  const reload = useCallback(() => {
    if (enabled && programId && cycleCode) void load(programId, cycleCode, scope);
  }, [enabled, load, programId, cycleCode, scope]);

  // Ask model PR 2 (B12): reload when the window regains focus, so the badge follows
  // work done in a request opened in another tab. Not while a load is in flight (the
  // list takes seconds), and not before the first snapshot.
  useEffect(() => {
    if (!currentKey || typeof window === 'undefined') return undefined;
    const onFocus = () => {
      if (inFlightRef.current || state.key !== currentKey) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void load(programId, cycleCode, scope);
    };
    function refreshPeer(event) {
      if ((event.type === 'j27-review-refresh' || event.key === 'j27:review-refresh') && cycleCode === 'J27') reload();
    }
    window.addEventListener('focus', onFocus);
    if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test') {
      window.addEventListener('storage', refreshPeer);
      window.addEventListener('j27-review-refresh', refreshPeer);
    }
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', refreshPeer);
      window.removeEventListener('j27-review-refresh', refreshPeer);
    };
  }, [currentKey, state.key, load, programId, cycleCode, scope, reload]);

  return {
    rows: hasSnapshot ? state.rows : [],
    viewer: hasSnapshot ? state.viewer : null,
    hasSnapshot,
    loading: currentKey !== null && loading,
    error: currentKey !== null && state.errorKey === currentKey ? state.error : null,
    reload,
  };
}

export default useJ27CycleRows;
