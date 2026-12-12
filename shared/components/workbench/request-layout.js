/**
 * The viewer's request page layout under WORKBENCH_REQUEST_LAYOUT
 * (lib/utils/workbench-request-layout.js; plan
 * docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md).
 *
 * In `testers` mode a superuser's choice is kept per browser under REQUEST_LAYOUT_KEY
 * (`v1` or `v2`; anything else, or storage that cannot be read, is v1). Until both the
 * stored choice and the viewer's access are known the answer is `pending`, so the page
 * can hold the status area instead of flashing one layout and then the other.
 */
import { useCallback, useEffect, useState } from 'react';

export const REQUEST_LAYOUT_KEY = 'wmkf.requestLayout';

function readChoice() {
  try {
    return window.localStorage.getItem(REQUEST_LAYOUT_KEY) === 'v2' ? 'v2' : 'v1';
  } catch {
    return 'v1';
  }
}

/** Pure: the layout for a mode, a stored choice (null = not read yet) and the viewer's access. */
export function resolveRequestLayout(mode, choice, { isSuperuser = false, accessLoading = false } = {}) {
  if (mode === 'on') return { v2: true, pending: false, canToggle: false };
  if (mode !== 'testers') return { v2: false, pending: false, canToggle: false };
  const pending = accessLoading || choice === null;
  const canToggle = !pending && isSuperuser === true;
  return { v2: canToggle && choice === 'v2', pending, canToggle };
}

export function useRequestLayout(mode, { isSuperuser = false, accessLoading = false } = {}) {
  const [choice, setChoiceState] = useState(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is read after mount so server and first client render agree
    if (mode === 'testers') setChoiceState(readChoice());
  }, [mode]);
  const setChoice = useCallback((next) => {
    const value = next === 'v2' ? 'v2' : 'v1';
    try { window.localStorage.setItem(REQUEST_LAYOUT_KEY, value); } catch { /* the choice lasts this page only */ }
    setChoiceState(value);
  }, []);
  return { ...resolveRequestLayout(mode, choice, { isSuperuser, accessLoading }), choice, setChoice };
}
