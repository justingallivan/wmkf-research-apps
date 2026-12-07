/**
 * Whether staff lists show Factory and intake test requests. Hidden by
 * default; the choice is remembered in this browser and shared by every list
 * that uses this hook (owner, 2026-12-06).
 *
 * A row is a test request only when the server marked it so
 * (`isTestRequest === true`, the TEST badge's own flag). Rows whose marker
 * could not be read stay visible, so a real proposal is never hidden.
 */
import { useCallback, useEffect, useState } from 'react';

export const SHOW_TEST_REQUESTS_KEY = 'wmkf.showTestRequests';

export function isTestRequestRow(row) {
  return row?.isTestRequest === true;
}

function remembered() {
  try {
    return window.localStorage.getItem(SHOW_TEST_REQUESTS_KEY) === '1';
  } catch {
    return false;
  }
}

/** @returns {[boolean, (next: boolean) => void]} */
export function useShowTestRequests() {
  const [show, setShowState] = useState(false);
  // Read after mount: storage is not available during server rendering.
  useEffect(() => { setShowState(remembered()); }, []);
  const setShow = useCallback((next) => {
    const value = Boolean(next);
    setShowState(value);
    try {
      if (value) window.localStorage.setItem(SHOW_TEST_REQUESTS_KEY, '1');
      else window.localStorage.removeItem(SHOW_TEST_REQUESTS_KEY);
    } catch { /* storage off: the choice lasts for this page only */ }
  }, []);
  return [show, setShow];
}
