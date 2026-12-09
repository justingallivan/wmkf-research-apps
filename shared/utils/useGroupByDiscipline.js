/**
 * Whether the J27 phase lists are grouped by discipline (owner, 2026-12-09). Off by
 * default; the choice is remembered in this browser and shared by every phase tab,
 * in the same way as `useShowTestRequests`.
 */
import { useCallback, useEffect, useState } from 'react';

export const GROUP_BY_DISCIPLINE_KEY = 'wmkf.groupByDiscipline';

function remembered() {
  try {
    return window.localStorage.getItem(GROUP_BY_DISCIPLINE_KEY) === '1';
  } catch {
    return false;
  }
}

/** @returns {[boolean, (next: boolean) => void]} */
export function useGroupByDiscipline() {
  const [grouped, setGroupedState] = useState(false);
  // Read after mount: storage is not available during server rendering.
  useEffect(() => { setGroupedState(remembered()); }, []);
  const setGrouped = useCallback((next) => {
    const value = Boolean(next);
    setGroupedState(value);
    try {
      if (value) window.localStorage.setItem(GROUP_BY_DISCIPLINE_KEY, '1');
      else window.localStorage.removeItem(GROUP_BY_DISCIPLINE_KEY);
    } catch { /* storage off: the choice lasts for this page only */ }
  }, []);
  return [grouped, setGrouped];
}
