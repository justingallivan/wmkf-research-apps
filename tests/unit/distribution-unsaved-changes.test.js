import useRequestLeaveGuard, { leaveMessage, reportDraft } from '../../shared/components/workbench/useRequestLeaveGuard';
import React from 'react';
import Link from 'next/link';
import { render } from '@testing-library/react';
import useDistributionUnsavedChanges from '../../shared/components/workbench/useDistributionUnsavedChanges';
import { useRouter } from 'next/router';
jest.mock('next/router', () => ({ useRouter: jest.fn() }));
let router, handlers, pop;
function Guard() {
  useRequestLeaveGuard('a', ({ tab }) => ({ activeTab: tab }));
  return null;
}
function Editor({ dirty }) { useDistributionUnsavedChanges(dirty); return <><Link href="/workbench">Workbench</Link><a href="/document" target="_blank">Document</a></>; }
beforeEach(() => {
  handlers = {};
  router = { events: { on: jest.fn((name, handler) => { handlers[name] = handler; }), off: jest.fn(), emit: jest.fn() }, beforePopState: jest.fn(handler => { pop = handler; }) };
  useRouter.mockReturnValue(router);
  render(<Guard />);
  jest.spyOn(window, 'confirm').mockReturnValue(false);
});
afterEach(() => jest.restoreAllMocks());
test('dirty edits block reload, shell links, programmatic routes and cancelled back navigation', () => {
  render(<Editor dirty />);
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  expect(() => handlers.routeChangeStart('/workbench', {})).toThrow('Unsaved request changes');
  const restore = jest.spyOn(window.history, 'pushState');
  expect(pop({ as: '/previous' })).toBe(false);
  expect(restore).toHaveBeenCalled();
  expect(window.confirm).toHaveBeenCalledTimes(2);
});
test('accepted navigation prompts once across delayed router events; clean state removes all guards', async () => {
  window.confirm.mockReturnValue(true);
  const view = render(<Editor dirty />);
  expect(pop({ as: '/workbench' })).toBe(true);
  await new Promise(resolve => setTimeout(resolve, 5));
  handlers.routeChangeStart('/workbench', {});
  expect(window.confirm).toHaveBeenCalledTimes(1);
  // An approved or cancelled SPA attempt never disables native reload protection.
  const blockedReload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(blockedReload);
  expect(blockedReload.defaultPrevented).toBe(true);
  handlers.routeChangeError();
  window.confirm.mockReturnValue(false);
  expect(() => handlers.routeChangeStart('/workbench', {})).toThrow();
  view.rerender(<Editor dirty={false} />);
  const unload = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(false);
  expect(pop({ as: '/workbench' })).toBe(true);
  view.unmount();
  expect(leaveMessage(null)).toBeNull();
});

test('recovery departure names loss of exact retry state', () => {
  function Recovery() { useDistributionUnsavedChanges(true, true); return null; }
  render(<Recovery />);
  expect(() => handlers.routeChangeStart('/elsewhere', {})).toThrow();
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('Reconcile the original email'));
});
test('pending or unconfirmed default mutation warns that the change may already be saved', () => {
  function Pending() { useDistributionUnsavedChanges(true, false, true); return null; }
  render(<Pending />);
  expect(() => handlers.routeChangeStart('/elsewhere', {})).toThrow();
  expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('may already be saved'));
});

test('history restores the last committed route and hash on successive cancelled pops', () => {
  render(<Editor dirty />);
  const tab = '/workbench/a?tab=staff-deliberations';
  handlers.routeChangeStart(tab);
  window.history.replaceState({ key: 'tab' }, '', tab);
  handlers.routeChangeComplete(tab);
  const hash = tab + '#deliberations-writeup';
  handlers.hashChangeStart(hash);
  window.history.replaceState({ key: 'hash' }, '', hash);
  handlers.hashChangeComplete(hash);
  expect(window.confirm).not.toHaveBeenCalled();
  for (const as of ['/previous', '/next', '/previous']) {
    window.history.replaceState({}, '', as);
    expect(pop({ as })).toBe(false);
    expect(window.history.state).toEqual({ key: 'hash' });
    expect(window.location.pathname + window.location.search + window.location.hash).toBe(hash);
  }
  expect(window.confirm).toHaveBeenCalledTimes(3);
});

test('a pop approves only its own hash start, never another attempt or a different route', () => {
  render(<Editor dirty />);
  const hash = '/workbench/a?tab=overview#other';
  window.confirm.mockReturnValueOnce(true);
  expect(pop({ as: hash })).toBe(true);
  handlers.hashChangeStart(hash);
  handlers.hashChangeComplete(hash);
  expect(window.confirm).toHaveBeenCalledTimes(1);
  expect(() => handlers.hashChangeStart(hash)).toThrow();
  window.confirm.mockReturnValueOnce(true);
  expect(pop({ as: hash })).toBe(true);
  expect(() => handlers.routeChangeStart('/elsewhere')).toThrow();
  expect(() => handlers.hashChangeStart(hash)).toThrow();
  expect(window.confirm).toHaveBeenCalledTimes(5);
});

test('registry ranks recovery and uncertain defaults ahead of ordinary warnings in either order', () => {
  function Distribution({ recovery, pending }) {
    useDistributionUnsavedChanges(true, recovery, pending);
    return null;
  }
  const view = render(<Distribution />);
  expect(leaveMessage(null)).toBe('Discard your unsaved email changes?');
  reportDraft('assessment', true);
  try {
    expect(leaveMessage(null)).toBe('Discard your unsaved changes to this request?');
    expect(leaveMessage({ activeTab: 'overview' })).toBe('Discard your unsaved email changes?');
    view.rerender(<Distribution pending />);
    expect(leaveMessage(null)).toContain('may already be saved');
    view.rerender(<Distribution pending recovery />);
    expect(leaveMessage(null)).toContain('Reconcile the original email');
  } finally {
    reportDraft('assessment', false);
  }
});
