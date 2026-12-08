/**
 * @jest-environment jsdom
 */
/**
 * "Prepare for review" for prepared J27 test Requests (owner, 2026-11-15): one ordered action
 * (Phase I Invited → Phase II Pending Committee Review → ready), the general menus under More options,
 * a plain stop for a Request set in the wrong order, and Continue that resumes the same open change.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import TestRequestStatusControl from '../../shared/components/admin/TestRequestStatusControl';
import TestRequestPrepareForReview, { preparationState } from '../../shared/components/admin/TestRequestPrepareForReview';

const RUN_ID = '11111111-1111-4111-8111-111111111111';
const CHANGE_ID = '9a9a9a9a-9a9a-4a9a-8a9a-9a9a9a9a9a9a';
const STATUS = `/api/admin/test-requests/runs/${RUN_ID}/status`;
const READINESS = `/api/admin/test-requests/runs/${RUN_ID}/readiness`;
const run = { runId: RUN_ID, destinationRequestNumber: '1003517', destinationEnvironment: 'production', status: 'ready' };
const INVITED = 100000003;
const PCR1 = 100000000;
const PCR2 = 100000002;
const PAIR = { phase1: INVITED, phase2: PCR2 };
const OPTIONS = (blockInvited = null) => ({
  phase1: [{ value: PCR1, label: 'Pending Committee Review', blocked: null }, { value: INVITED, label: 'Invited', blocked: blockInvited }],
  phase2: [{ value: PCR2, label: 'Phase II Pending Committee Review', blocked: null }],
});
const readiness = (over = {}) => ({ applies: true, manifestStored: true, ready: false, attemptStatus: null, requiredPair: PAIR, ...over });
const body = ({ current = { phase1: null, phase2: null }, r = readiness(), changes = [], blockInvited = null } = {}) => ({
  status: 200, body: { runId: RUN_ID, runStatus: 'ready', options: OPTIONS(blockInvited), current, changes, readiness: r },
});
const json = (status, b) => ({ ok: status >= 200 && status < 300, status, json: async () => b });
const scope = () => ({ signal: new AbortController().signal, isCurrent: () => true });

function serve({ status, posts = {} }) {
  const calls = [];
  global.fetch.mockImplementation(async (url, init = {}) => {
    const method = init.method || 'GET';
    calls.push({ method, url, body: init.body ? JSON.parse(init.body) : undefined });
    const list = method === 'GET' ? status : posts[url];
    const next = list.length > 1 ? list.shift() : list[0];
    return json(next.status, next.body);
  });
  return calls;
}
const posts = (calls) => calls.filter((c) => c.method === 'POST').map((c) => (c.url === READINESS ? 'readiness' : `${c.body.field}:${c.body.optionLabel}${c.body.changeId ? ':resume' : ''}`));
const complete = { status: 200, body: { outcome: 'complete', emails: 0, tracking: 0, payments: 0, jobs: 1 } };

async function renderControl() {
  render(<TestRequestStatusControl run={run} writeBlock="" getScope={scope} />);
  await screen.findByLabelText('Status field');
}
const prepareButton = () => screen.queryByRole('button', { name: /^(Prepare for review|Continue)$/ });

beforeEach(() => { global.fetch.mockReset(); });

test('a non-J27 run keeps the status menus as they were, with no Prepare for review', async () => {
  serve({ status: [body({ r: readiness({ applies: false }) })] });
  await renderControl();
  expect(screen.queryByRole('heading', { name: 'Prepare for review' })).toBeNull();
  expect(screen.queryByText(/More options/)).toBeNull();
});

test('asks once, then runs Phase I, Phase II and readiness in order and reports the Workbench', async () => {
  const calls = serve({
    status: [
      body(),
      body({ current: { phase1: INVITED, phase2: null } }),
      body({ current: PAIR }),
      body({ current: PAIR, r: readiness({ ready: true, attemptStatus: 'complete' }) }),
    ],
    posts: { [STATUS]: [complete], [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: true } }] },
  });
  await renderControl();
  expect(screen.getByText(/More options: set any Phase I or Phase II status/)).toBeTruthy();
  fireEvent.click(prepareButton());
  expect(screen.getByText(/can't be undone/)).toBeTruthy();
  expect(posts(calls)).toEqual([]);
  fireEvent.click(screen.getByRole('button', { name: 'Yes, prepare it' }));
  expect(await screen.findByText('Request 1003517 is ready for review. It now appears in the Workbench.')).toBeTruthy();
  expect(posts(calls)).toEqual(['phase1:Invited', 'phase2:Phase II Pending Committee Review', 'readiness']);
});

test('a check-again answer stops; Continue resumes the same open change without asking again', async () => {
  const open = { changeId: CHANGE_ID, sequence: 1, field: 'wmkf_phaseistatus', optionBefore: null, optionAfter: INVITED, status: 'applied', dispatchedAt: '2026-11-15T22:00:00Z' };
  const calls = serve({
    status: [
      body(),
      body({ changes: [open] }),
      body({ current: { phase1: INVITED, phase2: null }, changes: [{ ...open, status: 'complete' }] }),
      body({ current: PAIR }),
      body({ current: PAIR, r: readiness({ ready: true, attemptStatus: 'complete' }) }),
    ],
    posts: {
      [STATUS]: [{ status: 202, body: { outcome: 'jobs_open', code: 'status_change_jobs_open', message: 'The change was written. Background jobs on the Request are still finishing; check again.', changeId: CHANGE_ID } }, complete],
      [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: true } }],
    },
  });
  await renderControl();
  fireEvent.click(prepareButton());
  fireEvent.click(screen.getByRole('button', { name: 'Yes, prepare it' }));
  expect(await screen.findByText(/still finishing; check again\. Press Continue to pick up from here\./)).toBeTruthy();
  await waitFor(() => expect(prepareButton().textContent).toBe('Continue'));
  fireEvent.click(prepareButton());
  expect(screen.queryByRole('button', { name: 'Yes, prepare it' })).toBeNull();
  expect(await screen.findByText(/It now appears in the Workbench/)).toBeTruthy();
  expect(posts(calls)).toEqual(['phase1:Invited', 'phase1:Invited:resume', 'phase2:Phase II Pending Committee Review', 'readiness']);
});

test('a Request set in the wrong order says it cannot be prepared and offers no button', async () => {
  const calls = serve({ status: [body({ current: { phase1: PCR1, phase2: PCR2 }, blockInvited: 'status_change_edge' })] });
  await renderControl();
  expect(screen.getByText(/Phase II was set before Phase I was Invited/)).toBeTruthy();
  expect(prepareButton()).toBeNull();
  expect(posts(calls)).toEqual([]);
});

test('readiness needing attention, or stored files gone, stops with the reason', () => {
  const data = (r, current = PAIR) => ({ options: OPTIONS(), current, changes: [], readiness: r });
  expect(preparationState(data(readiness({ attemptStatus: 'needs_attention' }))).blocked).toMatch(/needs the owner to inspect it/);
  expect(preparationState(data(readiness({ manifestStored: false }))).blocked).toMatch(/stored files are gone/);
  expect(preparationState(data(readiness({ attemptStatus: 'applied', ready: true }))).readinessResumable).toBe(true);
  expect(preparationState(data(readiness({ attemptStatus: 'applied', ready: true }))).blocked).toBe('');
});

test('readiness unavailable keeps the menus and says why Prepare for review is missing', async () => {
  serve({ status: [{ status: 200, body: { runId: RUN_ID, runStatus: 'ready', options: OPTIONS(), current: { phase1: null, phase2: null }, changes: [], readiness: { unavailable: true } } }] });
  await renderControl();
  expect(screen.getByText(/Prepare for review isn't shown/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Set status' })).toBeTruthy();
});

test('an already prepared Request shows it is in the Workbench and offers no action', async () => {
  serve({ status: [body({ current: PAIR, r: readiness({ ready: true, attemptStatus: 'complete' }) })] });
  await renderControl();
  expect(screen.getByText('Request 1003517 is ready for review and appears in the Workbench.')).toBeTruthy();
  expect(prepareButton()).toBeNull();
});

test('a status change needing attention stops everything (Codex); a no-write 412 does not', () => {
  const failed = (error) => ({ options: OPTIONS(), current: { phase1: INVITED, phase2: null }, readiness: readiness(), changes: [{ changeId: CHANGE_ID, sequence: 1, field: 'wmkf_phaseistatus', status: 'needs_attention', error }] });
  expect(preparationState(failed('status_change_effects')).blocked).toMatch(/status change on this Request needs the owner/);
  expect(preparationState(failed("The Request changed since it was read (412); nothing was written.")).blocked).toBe('');
});

test('an unrelated open change, then all three steps: four calls end in success, not "stopped" (Codex)', async () => {
  const other = { changeId: CHANGE_ID, sequence: 1, field: 'wmkf_phaseistatus', optionBefore: null, optionAfter: PCR1, status: 'applied', dispatchedAt: '2026-11-15T22:00:00Z' };
  const done = { ...other, status: 'complete' };
  const calls = serve({
    status: [
      body({ changes: [other] }),
      body({ current: { phase1: PCR1, phase2: null }, changes: [done] }),
      body({ current: { phase1: INVITED, phase2: null }, changes: [done] }),
      body({ current: PAIR, changes: [done] }),
      body({ current: PAIR, changes: [done], r: readiness({ ready: true, attemptStatus: 'complete' }) }),
    ],
    posts: { [STATUS]: [complete], [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: true } }] },
  });
  await renderControl();
  fireEvent.click(prepareButton());
  fireEvent.click(screen.getByRole('button', { name: 'Yes, prepare it' }));
  expect(await screen.findByText('Request 1003517 is ready for review. It now appears in the Workbench.')).toBeTruthy();
  expect(screen.queryByText(/Stopped after the expected steps/)).toBeNull();
  expect(posts(calls)).toEqual(['phase1:Pending Committee Review:resume', 'phase1:Invited', 'phase2:Phase II Pending Committee Review', 'readiness']);
});

test('a ready Request with a later open or failed status change is not shown as finished (Codex round 2)', async () => {
  const later = (status, error = null) => ({ changeId: CHANGE_ID, sequence: 3, field: 'wmkf_phaseiistatus', optionBefore: PCR2, optionAfter: PCR2 + 2, status, error, dispatchedAt: '2026-11-15T23:00:00Z' });
  const ready = readiness({ ready: true, attemptStatus: 'complete' });
  const state = (change) => preparationState({ options: OPTIONS(), current: PAIR, readiness: ready, changes: [change] });
  expect(state(later('needs_attention', 'status_change_effects'))).toMatchObject({ allDone: false, blocked: expect.stringMatching(/needs the owner/) });
  expect(state(later('applied'))).toMatchObject({ allDone: false, finished: true, laterChange: expect.stringMatching(/still open/) });
  serve({ status: [body({ current: PAIR, r: ready, changes: [later('applied')] })] });
  await renderControl();
  expect(screen.getByText(/A later status change on this Request is still open/)).toBeTruthy();
  expect(screen.queryByText(/is ready for review and appears in the Workbench/)).toBeNull();
  expect(prepareButton()).toBeNull();
});

test('a completed success disappears when a later change under More options reloads the state (Codex round 3)', async () => {
  const ready = readiness({ ready: true, attemptStatus: 'complete' });
  const laterOpen = { changeId: CHANGE_ID, sequence: 3, field: 'wmkf_phaseistatus', optionBefore: INVITED, optionAfter: PCR1, status: 'applied', dispatchedAt: '2026-11-15T23:00:00Z' };
  serve({
    status: [
      body({ current: PAIR }),
      body({ current: PAIR, r: ready }),
      body({ current: PAIR, r: ready, changes: [laterOpen] }),
    ],
    posts: {
      [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: true } }],
      [STATUS]: [{ status: 202, body: { outcome: 'jobs_open', code: 'status_change_jobs_open', message: 'check again', changeId: CHANGE_ID } }],
    },
  });
  await renderControl();
  fireEvent.click(prepareButton());
  fireEvent.click(screen.getByRole('button', { name: 'Yes, prepare it' }));
  expect(await screen.findByText('Request 1003517 is ready for review. It now appears in the Workbench.')).toBeTruthy();
  // A later change through More options, in the same mounted control.
  fireEvent.click(screen.getByText(/More options/));
  fireEvent.change(screen.getByLabelText('Status field'), { target: { value: 'phase1' } });
  fireEvent.change(screen.getByLabelText('New status'), { target: { value: String(PCR1) } });
  fireEvent.click(screen.getByRole('button', { name: 'Set status' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Yes, set this status' }));
  expect(await screen.findByText(/A later status change on this Request is still open/)).toBeTruthy();
  expect(screen.queryByText('Request 1003517 is ready for review. It now appears in the Workbench.')).toBeNull();
});

describe('a paused run reads from the server after a reload (1003518, 2026-11-15)', () => {
  const chipOf = (label) => screen.getByText(new RegExp(`^\\d\\. ${label}$`)).closest('li').textContent;

  test('readiness written and applied: step 3 is sent, not "Not started", and the note says it is in the Workbench', async () => {
    const calls = serve({ status: [body({ current: PAIR, r: readiness({ ready: true, attemptStatus: 'applied' }) })] });
    await renderControl();
    expect(chipOf('Mark ready for review')).toContain('Sent, not confirmed');
    expect(chipOf('Mark ready for review')).not.toContain('Not started');
    expect(screen.getByText(/Ready for review is set, so Request 1003517 already appears in the Workbench/)).toBeTruthy();
    expect(prepareButton().textContent).toBe('Continue');
    expect(posts(calls)).toEqual([]);
  });

  test('readiness sent but not read back: the note does not claim the Workbench', async () => {
    serve({ status: [body({ current: PAIR, r: readiness({ ready: false, attemptStatus: 'dispatched' }) })] });
    await renderControl();
    expect(chipOf('Mark ready for review')).toContain('Sent, not confirmed');
    expect(screen.getByText(/Ready for review was sent, but its result isn't confirmed yet/)).toBeTruthy();
    expect(screen.queryByText(/appears in the Workbench/)).toBeNull();
  });

  test('an open Phase II change marks step 2, not step 3', async () => {
    const open = { changeId: CHANGE_ID, sequence: 2, field: 'wmkf_phaseiistatus', optionBefore: null, optionAfter: PCR2, status: 'dispatched' };
    serve({ status: [body({ current: { phase1: INVITED, phase2: null }, changes: [open] })] });
    await renderControl();
    expect(chipOf('Set Phase II to Phase II Pending Committee Review')).toContain('Sent, not confirmed');
    expect(chipOf('Mark ready for review')).toContain('Not started');
    expect(screen.getByText(/A status change was sent and is still being confirmed/)).toBeTruthy();
  });

  test('a planned (journaled, unsent) change says it is not sent yet and that Continue sends it (Codex)', async () => {
    const planned = { changeId: CHANGE_ID, sequence: 1, field: 'wmkf_phaseistatus', optionBefore: null, optionAfter: INVITED, status: 'planned' };
    serve({ status: [body({ changes: [planned] })] });
    await renderControl();
    expect(chipOf('Set Phase I to Invited')).toContain('Planned, not sent');
    expect(chipOf('Set Phase I to Invited')).not.toContain('Sent, not confirmed');
    expect(screen.getByText('A status change was saved but not sent yet. Press Continue to send it and carry on.')).toBeTruthy();
    expect(screen.queryByText(/it is not sent again/)).toBeNull();
  });

  test('a fresh run shows no paused note', async () => {
    serve({ status: [body()] });
    await renderControl();
    expect(screen.queryByText(/Press Continue/)).toBeNull();
    expect(chipOf('Mark ready for review')).toContain('Not started');
  });
});

describe('starts on its own when this page just created the test Request (owner, 2026-11-18; readiness only since 2026-12-07)', () => {
  // Branch claude/factory-ready-default: the clone is marked ready at its landing phase; phases wait for Prepare for review.
  test('marks it ready at its landing phase without the question, and touches no phase', async () => {
    const calls = serve({
      status: [body(), body({ r: readiness({ ready: true, attemptStatus: 'complete' }) })],
      posts: { [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: true } }] },
    });
    render(<TestRequestStatusControl run={run} writeBlock="" getScope={scope} autoPrepare />);
    expect(await screen.findByText('Request 1003517 is ready for review at its current phase. It now appears in the Workbench.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Yes, / })).toBeNull();
    expect(posts(calls)).toEqual(['readiness']);
    // Prepare for review is still offered, to advance the phases.
    expect(prepareButton().textContent).toBe('Prepare for review');
  });

  test('then Prepare for review asks, advances both phases and does not send readiness again', async () => {
    const ready = readiness({ ready: true, attemptStatus: 'complete' });
    const calls = serve({
      status: [body({ r: ready }), body({ current: { phase1: INVITED, phase2: null }, r: ready }), body({ current: PAIR, r: ready })],
      posts: { [STATUS]: [complete] },
    });
    await renderControl();
    expect(screen.getByText(/is ready for review at its current phase and appears in the Workbench/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mark ready at this phase' })).toBeNull();
    fireEvent.click(prepareButton());
    expect(screen.getByText(/Setting Phase I to Invited may create a draft email/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, prepare it' }));
    expect(await screen.findByText('Request 1003517 is ready for review. It now appears in the Workbench.')).toBeTruthy();
    expect(posts(calls)).toEqual(['phase1:Invited', 'phase2:Phase II Pending Committee Review']);
  });

  test('a readiness refusal stops with the reason and sends nothing else', async () => {
    const calls = serve({
      status: [body()],
      posts: { [READINESS]: [{ status: 409, body: { error: 'Copied package is incomplete.', code: 'readiness_refused' } }] },
    });
    render(<TestRequestStatusControl run={run} writeBlock="" getScope={scope} autoPrepare />);
    expect(await screen.findByText(/Copied package is incomplete/)).toBeTruthy();
    expect(posts(calls)).toEqual(['readiness']);
    expect(screen.queryByText(/is ready for review/)).toBeNull();
  });

  test('stored files gone: nothing is sent on its own', async () => {
    const calls = serve({ status: [body({ r: readiness({ manifestStored: false }) })] });
    render(<TestRequestStatusControl run={run} writeBlock="" getScope={scope} autoPrepare />);
    await screen.findByLabelText('Status field');
    expect(posts(calls)).toEqual([]);
  });

  test('a run already begun sends nothing on its own and waits for Continue', async () => {
    const calls = serve({ status: [body({ current: { phase1: INVITED, phase2: null } })] });
    render(<TestRequestStatusControl run={run} writeBlock="" getScope={scope} autoPrepare />);
    await screen.findByLabelText('Status field');
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeTruthy();
    expect(posts(calls)).toEqual([]);
  });

  test('a write block keeps it from starting', async () => {
    const calls = serve({ status: [body()] });
    render(<TestRequestStatusControl run={run} writeBlock="The form is off." getScope={scope} autoPrepare />);
    await screen.findByLabelText('Status field');
    expect(posts(calls)).toEqual([]);
  });
});

describe('Mark ready at this phase (owner, 2026-12-07; branch claude/factory-ready-default)', () => {
  test('asks once, sends readiness only, and leaves the phases alone', async () => {
    const calls = serve({
      status: [body(), body({ r: readiness({ ready: true, attemptStatus: 'complete' }) })],
      posts: { [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: true } }] },
    });
    await renderControl();
    fireEvent.click(screen.getByRole('button', { name: 'Mark ready at this phase' }));
    expect(screen.getByText(/Its Phase I and Phase II statuses are not changed/)).toBeTruthy();
    expect(posts(calls)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark it ready' }));
    expect(await screen.findByText('Request 1003517 is ready for review at its current phase. It now appears in the Workbench.')).toBeTruthy();
    expect(posts(calls)).toEqual(['readiness']);
  });

  test('an open status change hides it; readiness waits for the change to finish', () => {
    const open = { changeId: CHANGE_ID, sequence: 1, field: 'wmkf_phaseistatus', optionBefore: null, optionAfter: INVITED, status: 'dispatched' };
    expect(preparationState({ options: OPTIONS(), current: { phase1: null, phase2: null }, readiness: readiness(), changes: [open] }).readyBlocked).toMatch(/still open/);
  });

  test('a readiness attempt sent at Phase I resumes as readiness alone on Continue; no phase is set', async () => {
    const calls = serve({
      status: [body({ r: readiness({ attemptStatus: 'dispatched' }) }), body({ r: readiness({ ready: true, attemptStatus: 'complete' }) })],
      posts: { [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: false } }] },
    });
    await renderControl();
    expect(prepareButton().textContent).toBe('Continue');
    fireEvent.click(prepareButton());
    expect(await screen.findByText('Request 1003517 is ready for review at its current phase. It now appears in the Workbench.')).toBeTruthy();
    expect(posts(calls)).toEqual(['readiness']);
  });

  test('a 202 from the automatic readiness, then Continue: still readiness only', async () => {
    const calls = serve({
      status: [body(), body({ r: readiness({ attemptStatus: 'applied', ready: true }) }), body({ r: readiness({ ready: true, attemptStatus: 'complete' }) })],
      posts: { [READINESS]: [{ status: 202, body: { outcome: 'jobs_open', message: 'Background jobs are still running.' } }, { status: 200, body: { outcome: 'complete', ready: true, written: false } }] },
    });
    render(<TestRequestStatusControl run={run} writeBlock="" getScope={scope} autoPrepare />);
    expect(await screen.findByText(/Background jobs are still running\. Press Continue/)).toBeTruthy();
    fireEvent.click(prepareButton());
    expect(await screen.findByText('Request 1003517 is ready for review at its current phase. It now appears in the Workbench.')).toBeTruthy();
    expect(posts(calls)).toEqual(['readiness', 'readiness']);
  });

  test.each([false, true])('jobs open at Invited resumes readiness alone after reload (Phase II blocked: %s)', async blocked => {
    const current = { phase1: INVITED, phase2: null };
    const state = (attemptStatus, ready) => {
      const response = body({ current, r: readiness({ attemptStatus, ready }) });
      if (blocked) response.body.options.phase2[0].blocked = 'Unavailable';
      return response;
    };
    const calls = serve({
      status: [state(null, false), state('applied', true), state('applied', true), state('complete', true)],
      posts: { [READINESS]: [{ status: 202, body: { outcome: 'jobs_open', message: 'Jobs still open.' } }, complete] },
    });
    await renderControl();
    fireEvent.click(screen.getByRole('button', { name: 'Mark ready at this phase' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark it ready' }));
    await screen.findByText(/Jobs still open\. Press Continue/);
    cleanup();
    await renderControl();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    if (blocked) {
      await waitFor(() => expect(screen.getByText('3. Mark ready for review').closest('li').textContent).toContain('Done'));
      expect(screen.getByText(/Phase II can't be set/)).toBeTruthy();
    } else {
      await screen.findByText(/is ready for review at its current phase\. It now appears/);
    }
    expect(posts(calls)).toEqual(['readiness', 'readiness']);
  });

  test('a clone at Phase I Invited only is still offered readiness at that phase', () => {
    const view = preparationState({ options: OPTIONS(), current: { phase1: INVITED, phase2: null }, readiness: readiness(), changes: [] });
    expect(view.readyBlocked).toBe('');
    expect(view.done).toEqual([true, false, false]);
  });
});

// Codex review F6 (branch claude/factory-ready-default): a Prepare-for-review block does not hide readiness at this phase.
test('Phase II set before Phase I: Prepare is blocked, but Mark ready at this phase still works and sends no status change', async () => {
  const phase2First = { changeId: CHANGE_ID, sequence: 1, field: 'wmkf_phaseiistatus', optionBefore: null, optionAfter: PCR2, status: 'complete', dispatchedAt: '2026-11-15T23:00:00Z' };
  const current = { phase1: null, phase2: PCR2 };
  const calls = serve({
    status: [body({ current, changes: [phase2First] }), body({ current, changes: [phase2First], r: readiness({ ready: true, attemptStatus: 'complete' }) })],
    posts: { [READINESS]: [{ status: 200, body: { outcome: 'complete', ready: true, written: true } }] },
  });
  await renderControl();
  expect(screen.getByText(/Phase II was set before Phase I was Invited/)).toBeTruthy();
  expect(prepareButton()).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Mark ready at this phase' }));
  fireEvent.click(screen.getByRole('button', { name: 'Yes, mark it ready' }));
  await waitFor(() => expect(screen.getByText('3. Mark ready for review').closest('li').textContent).toContain('Done'));
  expect(screen.getByText(/Phase II was set before Phase I was Invited/)).toBeTruthy();
  expect(posts(calls)).toEqual(['readiness']);
  expect(calls.some((c) => c.method === 'POST' && c.url === STATUS)).toBe(false);
});

test('an unsupported phase pair hides Mark ready and explains why', async () => {
  // Scored (100000004) with Phase II unset has no proved Request Status.
  serve({ status: [body({ current: { phase1: 100000004, phase2: null } })] });
  await renderControl();
  expect(screen.queryByRole('button', { name: 'Mark ready at this phase' })).toBeNull();
  expect(screen.getByText(/Readiness is unavailable for this combination/)).toBeTruthy();
});

test('an unsent plan superseded by a completed change shows owner recovery and offers no send action', async () => {
  serve({ status: [body({ r: readiness({ attemptStatus: 'planned', planSuperseded: true }) })] });
  await renderControl();
  expect(screen.getByText('3. Mark ready for review').closest('li').textContent).toContain('Planned, not sent');
  expect(screen.getByText(/superseded the unsent readiness plan/)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Mark ready at this phase' })).toBeNull();
  expect(prepareButton()).toBeNull();
});

test('a phase advancement block leaves the readiness resume explanation visible', async () => {
  serve({ status: [body({ current: { phase1: null, phase2: PCR2 }, r: readiness({ ready: true, attemptStatus: 'applied' }) })] });
  await renderControl();
  expect(screen.getByText(/last check was still waiting/)).toBeTruthy();
  expect(prepareButton().textContent).toBe('Continue');
});

test('a completed reply with lagging readback sends readiness only once', async () => {
  const calls = serve({ status: [body()], posts: { [READINESS]: [complete] } });
  await renderControl();
  fireEvent.click(screen.getByRole('button', { name: 'Mark ready at this phase' }));
  fireEvent.click(screen.getByRole('button', { name: 'Yes, mark it ready' }));
  await screen.findByText(/Stopped without finishing/);
  expect(posts(calls)).toEqual(['readiness']);
});

test.each(['allDone', 'readyEarly'])('a retained %s success follows its own state across a status reload', async (initial) => {
  const advanced = initial === 'allDone';
  const current = advanced ? PAIR : { phase1: null, phase2: null };
  const ready = readiness({ ready: true, attemptStatus: 'complete' });
  const completed = body({ current, r: ready }).body;
  serve({ posts: { [READINESS]: [complete] } });
  const props = { run, liveScope: () => ({ alive: () => true }), reload: async () => completed, setBusy: jest.fn() };
  const component = data => <TestRequestPrepareForReview {...props} data={data} autoStart={!advanced} />;
  const { rerender } = render(component(body({ current }).body));
  if (advanced) {
    fireEvent.click(screen.getByRole('button', { name: 'Mark ready at this phase' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, mark it ready' }));
  }
  await waitFor(() => expect(props.setBusy).toHaveBeenCalledWith(false));
  rerender(component(completed));
  const success = advanced ? 'Request 1003517 is ready for review. It now appears in the Workbench.' : 'Request 1003517 is ready for review at its current phase. It now appears in the Workbench.';
  expect(screen.getByText(success)).toBeTruthy();
  const changes = advanced ? [] : [{ status: 'applied', field: 'wmkf_phaseistatus' }];
  rerender(component(body({ current: { phase1: INVITED, phase2: null }, changes, r: ready }).body));
  expect(screen.queryByText(success)).toBeNull();
  expect(screen.getByText(advanced ? /Prepare for review advances it/ : /still being confirmed/)).toBeTruthy();
});
