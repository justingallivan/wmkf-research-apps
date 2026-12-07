/**
 * @jest-environment jsdom
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import {
  deriveLaunchState,
  formatReservationBound,
  formatRunningElapsed,
  isRunUnsettled,
  launchSelectionSignature,
  runPillLabel,
  default as ReviewPanelPage,
  ReviewPanelWorkspace,
} from '../../pages/review-panel';

jest.mock('../../shared/components/Layout', () => ({
  __esModule: true,
  default: ({ children }) => <main>{children}</main>,
  Button: ({ children, loading, ...props }) => <button {...props}>{loading ? 'Loading…' : children}</button>,
  Card: ({ children }) => <section>{children}</section>,
  PageHeader: ({ title, subtitle }) => <header><h1>{title}</h1><p>{subtitle}</p></header>,
}));
jest.mock('../../shared/components/RequireAuth', () => ({ __esModule: true, default: ({ children }) => children }));

const candidates = [
  { requestId: 'a', requestNumber: '101', title: 'Alpha' },
  { requestId: 'b', requestNumber: '102', title: 'Beta' },
];

function pageResponse(extra = {}) {
  return {
    panel: { id: 'p1', selection: null },
    candidates,
    runs: [],
    configuration: { ready: true, seats: [{ seatKey: 'seat.claude', provider: 'anthropic', model: 'claude-fable-5-1' }], chair: { provider: 'anthropic', model: 'claude-opus-5' }, reservationPerEntry: { lowUsd: 0.5, highUsd: 1.5 } },
    control: { stopRequested: false, reason: null },
    ...extra,
  };
}

function response(body) { return { ok: true, status: 200, json: async () => body }; }

describe('deriveLaunchState — mirrors the server own launch preconditions', () => {
  test('disabled while configuration is loading', () => {
    expect(deriveLaunchState({ configuration: null, selectedCount: 1, launching: false })).toMatchObject({ disabled: true });
  });
  test('disabled with the server error when configuration is not ready — Launch must never render enabled here', () => {
    const state = deriveLaunchState({ configuration: { ready: false, error: 'Published review panel prompts are not ready.' }, selectedCount: 2, launching: false });
    expect(state).toEqual({ disabled: true, reason: 'Published review panel prompts are not ready.' });
  });
  test('disabled when nothing is selected, even with ready configuration', () => {
    expect(deriveLaunchState({ configuration: { ready: true }, selectedCount: 0, launching: false })).toMatchObject({ disabled: true });
  });
  test('enabled once ready and at least one request is selected', () => {
    expect(deriveLaunchState({ configuration: { ready: true }, selectedCount: 1, launching: false })).toEqual({ disabled: false, reason: null });
  });
  test('disabled (no reason) while a launch is already in flight', () => {
    expect(deriveLaunchState({ configuration: { ready: true }, selectedCount: 1, launching: true })).toEqual({ disabled: true, reason: null });
  });
  test('smoke mode with more than one selection is disabled with inline copy, mirroring the server\'s own rejection', () => {
    const state = deriveLaunchState({ configuration: { ready: true, mode: 'smoke' }, selectedCount: 2, launching: false });
    expect(state).toEqual({ disabled: true, reason: 'Smoke mode requires exactly one selected request.' });
  });
  test('smoke mode with exactly one selection is enabled', () => {
    expect(deriveLaunchState({ configuration: { ready: true, mode: 'smoke' }, selectedCount: 1, launching: false })).toEqual({ disabled: false, reason: null });
  });
  test('pilot mode (or mode absent) never applies the one-selection rule', () => {
    expect(deriveLaunchState({ configuration: { ready: true, mode: 'pilot' }, selectedCount: 3, launching: false })).toEqual({ disabled: false, reason: null });
  });
});

describe('formatReservationBound — D6: a bound only, never a "typical cost" figure', () => {
  test('renders the bound label', () => {
    expect(formatReservationBound({ highUsd: 12.5 })).toBe('up to $12.50 (reservation bound)');
  });
  test('never fabricates a figure when pricing is unavailable', () => {
    expect(formatReservationBound({ highUsd: null })).toBe('Unavailable');
    expect(formatReservationBound(null)).toBe('Unavailable');
  });
});

describe('isRunUnsettled', () => {
  test('queued and running are unsettled; everything else is not', () => {
    expect(isRunUnsettled('queued')).toBe(true);
    expect(isRunUnsettled('running')).toBe(true);
    expect(isRunUnsettled('completed')).toBe(false);
    expect(isRunUnsettled('failed')).toBe(false);
    expect(isRunUnsettled(undefined)).toBe(false);
  });
});

describe('ReviewPanelWorkspace', () => {
  afterEach(() => jest.restoreAllMocks());

  test('Launch is disabled with the server error surfaced beside it when the rollout configuration is not ready', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({ configuration: { ready: false, error: 'The review panel is awaiting activation.' } })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText(/The review panel is awaiting activation\./)).toBeInTheDocument());
    expect(screen.getByRole('button', { name: /Launch/i })).toBeDisabled();
  });

  test('a specific configuration.reason renders as a muted line under the generic not-ready sentence', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      configuration: {
        ready: false,
        error: 'Published review panel prompts are not ready. Check Admin configuration.',
        reason: 'Prompt review-panel.chair must pin a concrete Claude model id at seed time (D8) — got "opus"',
        code: 'review_panel_prompt_invalid',
      },
    })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText(/Published review panel prompts are not ready\./)).toBeInTheDocument());
    expect(screen.getByText(/must pin a concrete Claude model id at seed time \(D8\) — got "opus"/)).toBeInTheDocument();
  });

  test('no reason line renders when configuration.reason is absent', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({ configuration: { ready: false, error: 'The review panel is awaiting activation.', reason: null } })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText(/The review panel is awaiting activation\./)).toBeInTheDocument());
    expect(screen.queryByText(/D8/)).not.toBeInTheDocument();
  });

  test('Launch is enabled once the roster loads with ready configuration and a default selection', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse()));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Launch/i })).not.toBeDisabled());
  });

  test('the Progress tab is shown by default when the latest run is unsettled', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({ runs: [{ id: 'run-1', status: 'running', entries: [] }] })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText(/running/i)).toBeInTheDocument());
  });

  test('Include all / Exclude all toggle every candidate checkbox', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse()));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBe(2));
    fireEvent.click(screen.getByText('Exclude all'));
    screen.getAllByRole('checkbox').forEach((box) => expect(box).not.toBeChecked());
    fireEvent.click(screen.getByText('Include all'));
    screen.getAllByRole('checkbox').forEach((box) => expect(box).toBeChecked());
  });

  test('per-row Word/PDF links only appear for an entry with a saved report', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'completed', entries: [
        { id: 'entry-1', requestNumber: '101', status: 'completed', hasReport: true },
        { id: 'entry-2', requestNumber: '102', status: 'failed', hasReport: false, error: 'boom' },
      ] }],
    })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Progress' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());
    expect(screen.getAllByTestId('review-panel-entry-links')).toHaveLength(1);
    expect(screen.getByText('boom')).toBeInTheDocument();
  });

  test('a retry-requested entry hides the stale error and the failed pill, showing the waiting line instead', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'queued', entries: [
        { id: 'entry-1', requestNumber: '101', status: 'failed', hasReport: false, retryRequested: true, error: 'The panel completed, but its report could not be saved …', seats: [] },
      ] }],
    })));
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());
    expect(screen.queryByText(/could not be saved/)).not.toBeInTheDocument();
    expect(screen.getByText('Retry requested — waiting for the worker (runs every minute).')).toBeInTheDocument();
    expect(screen.queryByText('failed', { selector: 'span' })).not.toBeInTheDocument();
    expect(screen.getByText('Retry queued')).toBeInTheDocument();
  });

  test('a running entry whose retry was cleared but has no report yet, with every seat/chair completed, shows the re-rendering line ALONGSIDE the still-visible failed pill/error (the state is only an inference — it can also be a fresh, unrelated failure, so nothing about the failed status is hidden here)', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'running', entries: [
        {
          id: 'entry-1', requestNumber: '101', status: 'failed', hasReport: false, retryRequested: false,
          error: 'stale', seats: [{ seatKey: 'seat.claude', label: 'Claude reviewer', state: 'completed' }, { seatKey: 'chair', label: 'Chair', state: 'completed' }],
        },
      ] }],
    })));
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());
    expect(screen.getByText('Retrying: rendering and saving the report…')).toBeInTheDocument();
    expect(screen.getByText('stale')).toBeInTheDocument();
    expect(screen.getByText('failed')).toBeInTheDocument();
  });

  test('a plain failed entry (no retry pending) still shows its failed pill and error text', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'running', entries: [
        { id: 'entry-1', requestNumber: '101', status: 'failed', hasReport: false, retryRequested: false, error: 'boom', seats: [] },
      ] }],
    })));
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());
    expect(screen.getByText('boom')).toBeInTheDocument();
    expect(screen.getByText('failed')).toBeInTheDocument();
  });

  test('runPillLabel shows "retry queued" for a queued run with a pending retry entry, and plain status otherwise', () => {
    expect(runPillLabel(null)).toBe('no run yet');
    expect(runPillLabel({ status: 'queued', entries: [{ retryRequested: true }] })).toBe('retry queued');
    expect(runPillLabel({ status: 'queued', entries: [{ retryRequested: false }] })).toBe('queued');
    expect(runPillLabel({ status: 'running', entries: [{ retryRequested: true }] })).toBe('running');
  });

  test('the run pill reads "retry queued" when the queued run has a pending retry', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'queued', entries: [{ id: 'entry-1', requestNumber: '101', status: 'failed', hasReport: false, retryRequested: true, seats: [] }] }],
    })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText('retry queued')).toBeInTheDocument());
  });

  test('a second click with an IDENTICAL selection after a failed first response sends the SAME idempotencyKey (mirrors cycle-dossier.js launchKeyRef) — a changed selection then sends a new one', async () => {
    const postBodies = [];
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') {
        postBodies.push(JSON.parse(options.body));
        if (postBodies.length === 1) return Promise.reject(new Error('network error'));
        return Promise.resolve(response({ run: { id: 'run-1', status: 'queued' } }));
      }
      return Promise.resolve(response(pageResponse()));
    });
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Launch/i })).not.toBeDisabled());

    // First click: the POST rejects (lost response / network error).
    fireEvent.click(screen.getByRole('button', { name: /Launch/i }));
    await waitFor(() => expect(postBodies.length).toBe(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /Launch/i })).not.toBeDisabled());

    // Second click, SAME selection: must reuse the same idempotencyKey.
    fireEvent.click(screen.getByRole('button', { name: /Launch/i }));
    await waitFor(() => expect(postBodies.length).toBe(2));
    expect(postBodies[1].idempotencyKey).toBe(postBodies[0].idempotencyKey);

    // The confirmed success switched to the Progress tab; go back to Requests
    // to change the selection and launch again.
    fireEvent.click(screen.getByRole('button', { name: 'Requests' }));
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    fireEvent.click(screen.getByRole('button', { name: /Launch/i }));
    await waitFor(() => expect(postBodies.length).toBe(3));
    expect(postBodies[2].idempotencyKey).not.toBe(postBodies[1].idempotencyKey);
  });

  test('launch fails on selection S1; changing to S2 with NO intervening success still mints a new idempotencyKey (retrying S1 unchanged still reuses it)', async () => {
    const postBodies = [];
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') {
        postBodies.push(JSON.parse(options.body));
        return Promise.reject(new Error('network error')); // every launch in this test fails — no success ever occurs
      }
      return Promise.resolve(response(pageResponse()));
    });
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByRole('button', { name: /Launch/i })).not.toBeDisabled());

    // First click on selection S1 (the default: both candidates included) — fails.
    fireEvent.click(screen.getByRole('button', { name: /Launch/i }));
    await waitFor(() => expect(postBodies.length).toBe(1));
    await waitFor(() => expect(screen.getByRole('button', { name: /Launch/i })).not.toBeDisabled());

    // Retry with the SAME selection S1 (no intervening success) — must reuse the same key.
    fireEvent.click(screen.getByRole('button', { name: /Launch/i }));
    await waitFor(() => expect(postBodies.length).toBe(2));
    expect(postBodies[1].idempotencyKey).toBe(postBodies[0].idempotencyKey);

    // Change the selection to S2 — still no launch has ever succeeded. A
    // failed launch must not pin the idempotency key to the old selection
    // forever: the changed selection must mint a NEW key.
    fireEvent.click(screen.getAllByRole('checkbox')[1]);
    fireEvent.click(screen.getByRole('button', { name: /Launch/i }));
    await waitFor(() => expect(postBodies.length).toBe(3));
    expect(postBodies[2].idempotencyKey).not.toBe(postBodies[1].idempotencyKey);
  });
});

describe('Progress tab polling — mirrors pages/cycle-dossier.js\'s runActive effect', () => {
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  test('polls every 4s while the latest run is unsettled, and stops once it settles', async () => {
    jest.useFakeTimers();
    let call = 0;
    global.fetch = jest.fn(() => {
      call += 1;
      // First load, then two polls while queued, then the run settles.
      const status = call <= 3 ? 'queued' : 'completed';
      return Promise.resolve(response(pageResponse({ runs: [{ id: 'run-1', status, entries: [] }] })));
    });
    render(<ReviewPanelWorkspace />);
    await act(async () => { await Promise.resolve(); }); // flush the initial load()
    expect(call).toBe(1);

    await act(async () => { await jest.advanceTimersByTimeAsync(4000); });
    expect(call).toBe(2); // first poll while queued

    await act(async () => { await jest.advanceTimersByTimeAsync(4000); });
    expect(call).toBe(3); // second poll — still queued

    await act(async () => { await jest.advanceTimersByTimeAsync(4000); });
    expect(call).toBe(4); // poll observes the run settled to completed

    const callsAtSettle = call;
    await act(async () => { await jest.advanceTimersByTimeAsync(8000); });
    expect(call).toBe(callsAtSettle); // no further polling once settled
  });

  test('a poll response cannot clobber state after a user action (stale-generation guard)', async () => {
    jest.useFakeTimers();
    let getCall = 0;
    let resolveStalePoll;
    const stalePollPromise = new Promise((resolve) => { resolveStalePoll = resolve; });
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') return Promise.resolve(response({ control: { stopRequested: true, reason: null } }));
      getCall += 1;
      if (getCall === 1) return Promise.resolve(response(pageResponse({ runs: [{ id: 'run-1', status: 'running', entries: [] }] })));
      if (getCall === 2) return stalePollPromise; // the poll fired by the interval — held pending until resolved below, AFTER the action's own load() below
      // load() triggered by the user's operator-stop action: arrives after the poll started, but resolves first.
      return Promise.resolve(response(pageResponse({
        runs: [{ id: 'run-1', status: 'completed', entries: [{ id: 'entry-done', requestNumber: '999', status: 'completed', seats: [] }] }],
        control: { stopRequested: true, reason: null },
      })));
    });
    render(<ReviewPanelWorkspace />);
    await act(async () => { await Promise.resolve(); }); // flush the initial load (getCall === 1)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Progress' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Progress' }));

    // Advance to fire the poll — it's held pending by stalePollPromise (getCall === 2).
    await act(async () => { await jest.advanceTimersByTimeAsync(4000); });

    // While that poll is still in flight, the user takes an action: operator-stop
    // POSTs, then calls load() — which bumps requestSeq and resolves (getCall === 3)
    // BEFORE the stale poll below is ever resolved.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Operator stop|Resume/i }));
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    });
    await waitFor(() => expect(screen.getByText(/#999/)).toBeInTheDocument());

    // NOW resolve the stale poll with OLDER data — it must be dropped, not applied on top.
    await act(async () => {
      resolveStalePoll(response(pageResponse({ runs: [{ id: 'run-1', status: 'running', entries: [{ id: 'stale-entry', requestNumber: '111', status: 'running', seats: [] }] }] })));
      await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
    });
    expect(screen.getByText(/#999/)).toBeInTheDocument();
    expect(screen.queryByText(/#111/)).not.toBeInTheDocument();
  });
});

describe('Progress tab waiting copy — the worker materializes entries on claim, so a fresh run has none yet', () => {
  test('queued with no entries: waiting-for-worker copy', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({ runs: [{ id: 'run-1', status: 'queued', entries: [] }] })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText(/Waiting for the worker to pick up the run \(runs every minute\)\./)).toBeInTheDocument());
  });

  test('running with no entries yet: preparing-requests copy', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({ runs: [{ id: 'run-1', status: 'running', entries: [] }] })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText('Preparing requests…')).toBeInTheDocument());
  });

  test('once entries exist, the waiting copy is gone', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'running', entries: [{ id: 'entry-1', requestNumber: '101', status: 'running', seats: [] }] }],
    })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());
    expect(screen.queryByText(/Preparing requests/)).not.toBeInTheDocument();
  });
});

describe('per-seat pills in the Progress tab', () => {
  test('renders label · model · state, cost as $0.16 when known, "cost unknown" when unknown, "pending" for a seat with no attempt, and the failed seat\'s error text', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{
        id: 'run-1',
        status: 'failed',
        entries: [{
          id: 'entry-1',
          requestNumber: '101',
          status: 'failed',
          seats: [
            { seatKey: 'seat.claude', label: 'Claude reviewer', provider: 'anthropic', model: 'claude-fable-5-1', state: 'completed', costCents: 16, costState: 'known', error: null },
            { seatKey: 'seat.openai', label: 'OpenAI reviewer', provider: 'openai', model: 'gpt-5.6-sol', state: 'failed', costCents: null, costState: 'unknown', error: 'The OpenAI reviewer declined to review this proposal (the model returned a refusal); no review was produced.' },
            { seatKey: 'chair', label: 'Chair', provider: null, model: null, state: 'pending', costCents: null, costState: null, error: null },
          ],
        }],
      }],
    })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Progress' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());

    expect(screen.getByText('Claude reviewer · claude-fable-5-1 · completed · $0.16')).toBeInTheDocument();
    expect(screen.getByText('OpenAI reviewer · gpt-5.6-sol · failed · cost unknown')).toBeInTheDocument();
    expect(screen.getByText('Chair · pending')).toBeInTheDocument();
    expect(screen.getByText(/declined to review this proposal/)).toBeInTheDocument();
  });
});

describe('formatRunningElapsed', () => {
  test('returns null for a missing/invalid start time', () => {
    expect(formatRunningElapsed(undefined, Date.now())).toBeNull();
    expect(formatRunningElapsed('not-a-date', Date.now())).toBeNull();
  });

  test('computes whole seconds since createdAt, floored, never negative', () => {
    const start = new Date('2026-09-13T10:00:00.000Z').getTime();
    expect(formatRunningElapsed('2026-09-13T10:00:00.000Z', start + 4500)).toBe('Running for 4s');
    expect(formatRunningElapsed('2026-09-13T10:00:00.000Z', start - 1000)).toBe('Running for 0s');
  });
});

describe('Progress tab run timeline', () => {
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  test('renders the run timeline as a small list, oldest first / newest last', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{
        id: 'run-1',
        status: 'completed',
        createdAt: '2026-09-13T10:00:00.000Z',
        entries: [],
        timeline: [
          { at: '2026-09-13T10:00:00.000Z', label: 'Launched' },
          { at: '2026-09-13T10:02:00.000Z', label: 'Claude reviewer completed' },
        ],
      }],
    })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Progress' })).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Progress' }));
    const list = await screen.findByTestId('review-panel-timeline');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Launched');
    expect(items[1]).toHaveTextContent('Claude reviewer completed');
  });

  test('a running run shows "Running for Xs", elapsed since the run\'s created time, refreshed by the existing poll', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-09-13T10:00:00.000Z'));
    global.fetch = jest.fn(() => Promise.resolve(response(pageResponse({
      runs: [{
        id: 'run-1', status: 'running', createdAt: '2026-09-13T10:00:00.000Z',
        entries: [{ id: 'e1', requestNumber: '101', status: 'running', seats: [] }], timeline: [],
      }],
    }))));
    render(<ReviewPanelWorkspace />);
    await act(async () => { await Promise.resolve(); });
    expect(screen.getByRole('button', { name: 'Progress' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Progress' }));
    expect(screen.getByText('Running for 0s')).toBeInTheDocument();

    await act(async () => {
      await jest.advanceTimersByTimeAsync(4000);
    });
    expect(screen.getByText('Running for 4s')).toBeInTheDocument();
  });
});

describe('Re-render report action', () => {
  afterEach(() => jest.restoreAllMocks());

  test('a completed entry with a saved report shows the "Re-render report" button; confirming posts action:"rerender" for that entry', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    const postBodies = [];
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') { postBodies.push(JSON.parse(options.body)); return Promise.resolve(response({ run: { id: 'run-1', status: 'queued', entries: [] } })); }
      return Promise.resolve(response(pageResponse({
        runs: [{ id: 'run-1', status: 'completed', entries: [{ id: 'entry-1', requestNumber: '101', status: 'completed', hasReport: true, retryRequested: false, seats: [] }] }],
      })));
    });
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    const rerenderButton = await screen.findByRole('button', { name: 'Re-render report' });
    fireEvent.click(rerenderButton);
    expect(window.confirm).toHaveBeenCalledWith('Re-render the Word and PDF editions from the saved reviews? No model calls are made.');
    // No runId in the request body — the server resolves the owning run from
    // entryIds itself (production defect 2026-09-13: the client's own idea of
    // "the latest run" is not necessarily the run the selected entry belongs to).
    await waitFor(() => expect(postBodies).toEqual([{ action: 'rerender', entryIds: ['entry-1'] }]));
  });

  test('checking a failed entry and clicking "Retry failed entries" posts action:"retry" with entryIds only — no runId', async () => {
    const postBodies = [];
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') { postBodies.push(JSON.parse(options.body)); return Promise.resolve(response({ run: { id: 'run-1', status: 'queued', entries: [] } })); }
      return Promise.resolve(response(pageResponse({
        runs: [{ id: 'run-1', status: 'failed', entries: [{ id: 'entry-1', requestNumber: '101', status: 'failed', hasReport: false, retryRequested: false, seats: [] }] }],
      })));
    });
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select entry 101 for retry' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry failed entries' }));
    await waitFor(() => expect(postBodies).toEqual([{ action: 'retry', entryIds: ['entry-1'] }]));
  });

  test('declining the confirm dialog sends no request', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(false);
    const postBodies = [];
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') { postBodies.push(JSON.parse(options.body)); return Promise.resolve(response({ run: {} })); }
      return Promise.resolve(response(pageResponse({
        runs: [{ id: 'run-1', status: 'completed', entries: [{ id: 'entry-1', requestNumber: '101', status: 'completed', hasReport: true, retryRequested: false, seats: [] }] }],
      })));
    });
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-render report' }));
    expect(window.confirm).toHaveBeenCalled();
    expect(postBodies).toEqual([]);
  });

  test('a rejected re-render request (e.g. server 409 because the run is not settled) shows beside THAT entry row, never in the shared launch-error slot', async () => {
    jest.spyOn(window, 'confirm').mockReturnValue(true);
    global.fetch = jest.fn((url, options) => {
      if (options?.method === 'POST') return Promise.resolve({ ok: false, status: 409, json: async () => ({ error: 'Wait for this run to settle before re-rendering.' }) });
      return Promise.resolve(response(pageResponse({
        runs: [{ id: 'run-1', status: 'completed', entries: [{ id: 'entry-1', requestNumber: '101', status: 'completed', hasReport: true, retryRequested: false, seats: [] }] }],
      })));
    });
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-render report' }));
    await waitFor(() => expect(screen.getByText('Wait for this run to settle before re-rendering.')).toBeInTheDocument());
    // Never in the launch-error slot: that slot only renders on the Requests tab, so switching there must show nothing stale.
    fireEvent.click(screen.getByRole('button', { name: 'Requests' }));
    expect(screen.queryByText('Wait for this run to settle before re-rendering.')).not.toBeInTheDocument();
  });

  test('no "Re-render report" button for an entry with no saved report, or one already mid-retry', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'running', entries: [
        { id: 'entry-1', requestNumber: '101', status: 'failed', hasReport: false, retryRequested: false, seats: [] },
        { id: 'entry-2', requestNumber: '102', status: 'completed', hasReport: true, retryRequested: true, rerender: { requestedAt: '2026-09-13T10:06:00.000Z' }, seats: [] },
      ] }],
    })));
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#102/)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Re-render report' })).not.toBeInTheDocument();
  });

  test('no "Re-render report" button while the run itself is unsettled — mirrors the server\'s own settle fence even for an otherwise-eligible entry', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'running', entries: [
        { id: 'entry-1', requestNumber: '101', status: 'completed', hasReport: true, retryRequested: false, seats: [] },
      ] }],
    })));
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Re-render report' })).not.toBeInTheDocument();
  });

  test('a completed entry with an outstanding re-render request shows the re-render waiting copy and "Re-render queued" pill', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({
      runs: [{ id: 'run-1', status: 'queued', entries: [
        {
          id: 'entry-1', requestNumber: '101', status: 'completed', hasReport: true, retryRequested: true,
          rerender: { requestedAt: '2026-09-13T10:06:00.000Z' }, seats: [],
        },
      ] }],
    })));
    render(<ReviewPanelWorkspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Progress' }));
    await waitFor(() => expect(screen.getByText(/#101/)).toBeInTheDocument());
    expect(screen.getByText('Re-render requested — waiting for the worker (runs every minute).')).toBeInTheDocument();
    expect(screen.getByText('Re-render queued')).toBeInTheDocument();
  });
});

test('the default export wraps the workspace in RequireAuth without crashing', async () => {
  global.fetch = jest.fn().mockResolvedValue(response(pageResponse()));
  render(<ReviewPanelPage />);
  await waitFor(() => expect(screen.getByText('Review Panel')).toBeInTheDocument());
});

describe('test requests', () => {
  const withTest = [...candidates, { requestId: 't', requestNumber: '199', title: 'Test one', isTestRequest: true }];
  beforeEach(() => window.localStorage.clear());

  test('a hidden test request is neither listed, counted, nor launched', async () => {
    global.fetch = jest.fn(async (url, init = {}) => response(init.method === 'POST' ? { success: true } : pageResponse({ candidates: withTest })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBe(2));
    expect(screen.queryByText(/Test one/)).not.toBeInTheDocument();
    expect(screen.getByText(/^2 selected/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Launch' })); });
    const post = global.fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body).selectedRequestIds.sort()).toEqual(['a', 'b']);
  });

  test('a saved selection counts and launches only requests still listed', async () => {
    global.fetch = jest.fn(async (url, init = {}) => response(init.method === 'POST' ? { success: true }
      : pageResponse({ panel: { id: 'p1', selection: ['a', 'gone'] } })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBe(2));
    expect(screen.getByText(/^1 selected/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Launch' })); });
    const post = global.fetch.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(post[1].body).selectedRequestIds).toEqual(['a']);
  });

  test('shown, it is listed, selected and counted', async () => {
    global.fetch = jest.fn().mockResolvedValue(response(pageResponse({ candidates: withTest })));
    render(<ReviewPanelWorkspace />);
    await waitFor(() => expect(screen.getAllByRole('checkbox').length).toBe(2));
    fireEvent.click(screen.getByRole('button', { name: '1 test request hidden' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(3);
    expect(screen.getByText(/^3 selected/)).toBeInTheDocument();
  });
});
