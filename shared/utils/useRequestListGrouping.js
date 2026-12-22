/** Browser preference shared by the J27 phase lists and All requests. */
import { useCallback, useEffect, useState } from 'react';

// Existing browsers store "1" for discipline and omit the key for one list.
const STORAGE_KEY = 'wmkf.groupByDiscipline';

export function useRequestListGrouping() {
  const [grouping, setGrouping] = useState('none');
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved === '1') setGrouping('discipline');
      if (['institution', 'program director', 'recommendation'].includes(saved)) setGrouping(saved);
    } catch { /* Storage can be disabled. */ }
  }, []);
  const remember = useCallback((choice) => {
    setGrouping(choice);
    try {
      if (choice === 'none') window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, choice === 'discipline' ? '1' : choice);
    } catch { /* The choice still applies to this page. */ }
  }, []);
  return [grouping, remember];
}
