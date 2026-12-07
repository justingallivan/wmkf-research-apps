/**
 * @jest-environment jsdom
 *
 * MeetingTrackerList — T5 gap-fill (Stage 5a). tests/unit/meeting-tracker-
 * pages.test.js already pins 2xx success for the three parallel GET sites
 * (dashboard, sessions, optional picker dashboard), migrated to
 * requestEnvelope with tolerantBody: true. This file adds non-2xx,
 * network-rejection, and axis-(e) coverage for the two required sites (the
 * optional picker site silently no-ops on failure both before and after
 * migration, per `pickerEnvelope?.ok ? ... : null`).
 */
import { fireEvent, render, screen } from '@testing-library/react';
import MeetingTrackerList from '../../shared/components/meeting-tracker/MeetingTrackerList';

let routerQuery = {};
jest.mock('next/router', () => ({
  useRouter: () => ({ isReady: true, query: routerQuery, replace: jest.fn(async () => true), pathname: '/meeting-tracker' }),
}));
jest.mock('../../shared/components/Layout', () => ({
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
  PageHeader: ({ title }) => <h1>{title}</h1>,
  Button: ({ children, ...props }) => <button {...props}>{children}</button>,
}));
jest.mock('next/link', () => function MockLink({ children, href }) {
  return <a href={typeof href === 'string' ? href : href.pathname}>{children}</a>;
});

const unparseable = () => Promise.reject(new SyntaxError('Unexpected token <'));

afterEach(() => jest.restoreAllMocks());

beforeEach(() => { routerQuery = { cycleCode: 'D26', programId: 'p1' }; });

test('dashboard non-2xx {error} surfaces its own fallback text verbatim', async () => {
  global.fetch = jest.fn((url) => (
    String(url).includes('cycleCode=')
      ? Promise.resolve({ ok: false, status: 500, json: async () => ({ error: 'boom' }) })
      : Promise.resolve({ ok: true, status: 200, json: async () => ({ sessions: [] }) })
  ));
  render(<MeetingTrackerList />);
  expect(await screen.findByRole('alert')).toHaveTextContent('boom');
});

test('sessions non-2xx is visible in the separate sessions view', async () => {
  routerQuery = { ...routerQuery, view: 'sessions' };
  global.fetch = jest.fn((url) => (
    String(url).includes('/sessions')
      ? Promise.resolve({ ok: false, status: 500, json: async () => ({}) })
      : Promise.resolve({
        ok: true, status: 200,
        json: async () => ({ programs: [{ id: 'p1', name: 'Research' }], programId: 'p1', cycleCode: 'D26', proposals: [], notices: [] }),
      })
  ));
  render(<MeetingTrackerList />);
  expect(await screen.findByRole('alert')).toHaveTextContent('Sessions could not be loaded.');
});

test('network rejection is never silent', async () => {
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
  render(<MeetingTrackerList />);
  expect(await screen.findByRole('alert')).toHaveTextContent('offline');
});

test('dashboard axis (e): non-2xx unparseable body falls to the fixed fallback text, never silent', async () => {
  global.fetch = jest.fn((url) => (
    String(url).includes('cycleCode=')
      ? Promise.resolve({ ok: false, status: 502, json: unparseable })
      : Promise.resolve({ ok: true, status: 200, json: async () => ({ sessions: [] }) })
  ));
  render(<MeetingTrackerList />);
  expect(await screen.findByRole('alert')).toHaveTextContent('The meeting schedule could not be loaded. Please try again.');
});


test('a failed global session read does not hide the cycle schedule', async () => {
  global.fetch = jest.fn((url) => String(url).includes('/sessions')
    ? Promise.reject(new Error('session endpoint offline'))
    : Promise.resolve({ ok: true, json: async () => ({ proposals: [{ requestId: 'request-1', requestNumber: '123456', title: 'Visible request' }], programs: [], cycles: [{code:'D26'}] }) }));
  render(<MeetingTrackerList />);
  expect(await screen.findByRole('heading', {name:'#123456'})).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('tracker navigation uses the approved discussion names while preserving route paths', async () => {
  global.fetch = jest.fn((url) => String(url).includes('/sessions')
    ? Promise.resolve({ ok: true, json: async () => ({ sessions: [] }) })
    : Promise.resolve({ ok: true, json: async () => ({ proposals: [], programs: [], cycles: [{ code: 'D26' }] }) }));
  render(<MeetingTrackerList />);
  const summaries = await screen.findByRole('link', { name: 'Discussion summaries' });
  const sentiment = screen.getByRole('link', { name: 'Post-presentation discussion sentiment' });
  expect(summaries).toHaveAttribute('href', '/meeting-tracker/program-briefing');
  expect(sentiment).toHaveAttribute('href', '/meeting-tracker/discussion-sentiment');
});

describe('test requests', () => {
  const tracker = (proposals) => jest.fn((url) => String(url).includes('/sessions')
    ? Promise.resolve({ ok: true, json: async () => ({ sessions: [] }) })
    : Promise.resolve({ ok: true, json: async () => ({ proposals, programs: [], cycles: [{ code: 'D26' }] }) }));
  const REAL = { requestId: 'request-1', requestNumber: '123456', title: 'Real request' };
  const TEST = { requestId: 'request-2', requestNumber: '999999', title: 'Test request', isTestRequest: true };
  beforeEach(() => window.localStorage.clear());

  test('are hidden by default and Show lists them, remembered', async () => {
    global.fetch = tracker([REAL, TEST]);
    const { unmount } = render(<MeetingTrackerList />);
    expect(await screen.findByRole('heading', { name: '#123456' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '#999999' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 request');
    fireEvent.click(screen.getByRole('button', { name: '1 test request hidden' }));
    expect(screen.getByRole('heading', { name: '#999999' })).toBeInTheDocument();
    expect(window.localStorage.getItem('wmkf.showTestRequests')).toBe('1');
    unmount();
    render(<MeetingTrackerList />);
    expect(await screen.findByRole('heading', { name: '#999999' })).toBeInTheDocument();
  });

  test('a chosen materials status stays in the menu after hiding tests empties it', async () => {
    window.localStorage.setItem('wmkf.showTestRequests', '1');
    global.fetch = tracker([{ ...REAL, materialsAvailability: 'available', materials: null }, { ...TEST, materialsAvailability: 'unavailable' }]);
    render(<MeetingTrackerList />);
    await screen.findByRole('heading', { name: '#999999' });
    const menu = screen.getByRole('combobox', { name: 'Materials status' });
    const unavailable = [...menu.querySelectorAll('option')].find((o) => /Status unavailable/.test(o.textContent));
    expect(unavailable).toBeTruthy();
    fireEvent.change(menu, { target: { value: unavailable.value } });
    fireEvent.click(screen.getByRole('button', { name: 'Hide test requests' }));
    expect(screen.getByRole('combobox', { name: 'Materials status' })).toHaveValue(unavailable.value);
    expect(screen.getByRole('heading', { name: 'No requests match these filters' })).toBeInTheDocument();
  });

  test('a cycle with only hidden test requests says so', async () => {
    global.fetch = tracker([TEST]);
    render(<MeetingTrackerList />);
    expect(await screen.findByRole('heading', { name: 'Only test requests are here, and they are hidden.' })).toBeInTheDocument();
  });
});
