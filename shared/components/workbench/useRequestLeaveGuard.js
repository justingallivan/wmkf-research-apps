import { useEffect, useRef } from 'react';
import { useRouter } from 'next/router';

// One mounted request page, one reporter per part. Presence means lostWork.
const drafts = new Map();
const messages = {
  assessment: 'Discard your unsaved assessment?',
  recommendation: 'Discard your unsaved recommendation?',
  notes: 'Discard your unsaved PD Notes?',
};
const keptAcrossTabs = () => true;

export function reportDraft(part, lostWork, message = messages[part], priority = 0, survives = keptAcrossTabs) {
  if (lostWork) drafts.set(part, { message, priority, survives });
  else drafts.delete(part);
}

export function hasDraft(part) {
  return drafts.has(part);
}

// A null destination leaves the request, including all hidden editors.
export function leaveMessage(destination) {
  const lost = [...drafts.values()].filter(editor => !destination || !editor.survives(destination));
  if (!lost.length) return null;
  const first = lost.reduce((a, b) => a.priority >= b.priority ? a : b);
  return first.priority || lost.length === 1 ? first.message : 'Discard your unsaved changes to this request?';
}

function single(params, name) {
  const values = params.getAll(name);
  return values.length === 1 ? values[0] : null;
}

export default function useRequestLeaveGuard(requestId, resolveTab) {
  const router = useRouter();
  const current = useRef(null);
  current.current = { requestId, resolveTab };

  useEffect(() => {
    const { events } = router;
    if (!events || !router.beforePopState) return undefined;
    let committedUrl, committedState, approvedPop;
    const clear = () => { approvedPop = null; };
    const commit = () => {
      clear();
      committedUrl = window.location.href;
      committedState = window.history.state;
    };
    commit();

    function allow(url) {
      const { pathname, searchParams, origin, hash } = url;
      const id = pathname.match(/^\/workbench\/([^/]+)\/?$/)?.[1];
      const same = origin === window.location.origin && id && id.toLowerCase() === current.current.requestId;
      const destination = same ? current.current.resolveTab({
        tab: single(searchParams, 'tab'), section: single(searchParams, 'section'),
      }, hash) : null;
      const message = leaveMessage(destination);
      return !message || window.confirm(message);
    }

    router.beforePopState(({ as }) => {
      clear();
      const url = new URL(as, committedUrl);
      if (allow(url)) {
        approvedPop = url.href;
        return true;
      }
      // Next has no history index. Restoring the page truncates forward entries.
      window.history.pushState(committedState, '', committedUrl);
      return false;
    });
    function start(as, options) {
      const url = new URL(as, committedUrl);
      const approved = approvedPop === url.href;
      clear(); // only the matching start may consume a pop's approval
      if (approved || allow(url)) return;
      const error = Object.assign(new Error('Unsaved request changes'), { cancelled: true });
      events.emit('routeChangeError', error, as, options);
      throw error;
    }
    function unload(event) {
      if (!drafts.size) return;
      event.preventDefault();
      event.returnValue = '';
    }
    const handlers = { routeChangeStart: start, hashChangeStart: start,
      routeChangeComplete: commit, hashChangeComplete: commit, routeChangeError: clear };
    for (const [name, handler] of Object.entries(handlers)) events.on(name, handler);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('beforeunload', unload);
      for (const [name, handler] of Object.entries(handlers)) events.off(name, handler);
      router.beforePopState(() => true);
    };
  }, [router]);
}
