/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import TriageMeeting, { bandOfDroppable, breakdown, dropMove, groupRows, planCloseRows, startLabel } from '../../shared/components/workbench/TriageMeeting';
import { requestEnvelope } from '../../shared/utils/api-request';
import { TRIAGE_RECOMMENDATION_REASONS } from '../../shared/config/triageRecommendationReasons';

jest.mock('../../shared/utils/api-request', () => ({ requestEnvelope: jest.fn() }));
let mockDnd;
jest.mock('@hello-pangea/dnd', () => ({
  DragDropContext: ({ children, ...handlers }) => { mockDnd = handlers; return children; },
  Droppable: ({ children, droppableId }) => children({ innerRef: () => {}, droppableProps: { 'data-droppable-id': droppableId }, placeholder: null }, { isDraggingOver: false }),
  Draggable: ({ children, draggableId }) => children({ innerRef: () => {}, draggableProps: { 'data-drag-id': draggableId }, dragHandleProps: { tabIndex: 0 } }, { isDragging: false }),
}));
/** Slide a card into a droppable (`band|group`), or drop it nowhere (null). */
async function slide(draggableId, droppableId) {
  act(() => mockDnd.onDragStart({ draggableId }));
  await act(async () => mockDnd.onDragEnd({ draggableId, destination: droppableId === null ? null : { droppableId, index: 0 } }));
}
const moveTo = (n, band) => act(async () => {
  fireEvent.change(screen.getByRole('combobox', { name: `Move ${n} to` }), { target: { value: band } });
});

/** Open the close panel and choose the ordinary close (nothing is preselected, owner 2026-12-09). */
function openClose(name = 'Close this meeting') {
  fireEvent.click(screen.getByRole('button', { name }));
  fireEvent.click(screen.getByRole('radio', { name: 'Triage' }));
}

const API = '/api/workbench/triage-meeting';
const row = (n, over = {}) => ({
  requestId: `id-${n}`, requestNumber: `100${n}`, title: `Proposal ${n}`, institution: 'Uni', primaryField: 'Chemistry',
  leadPd: 'Lead', band: 'above', reason: null, notes: '', noRecommendation: false, recommendationChanged: false,
  recommendedReason: null, recommendedNotes: '', scored: false, countsAsOrdinary: true, closeScope: 'real', ...over,
});
const state = (over = {}) => ({
  cycleCode: 'J27', version: '1::', driver: { id: 'me', name: 'Driver Person' }, isDriver: true,
  reasons: TRIAGE_RECOMMENDATION_REASONS, notesMaxLength: 2000,
  rows: [row(1, { band: 'bubble' }), row(2, { band: 'below', reason: 682090001, recommendedReason: 682090001, closeKey: 'abababababababab' }), row(3)],
  ...over,
});
const ok = (data) => ({ ok: true, status: 200, data, error: null });
const posts = () => requestEnvelope.mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => init.body);

beforeEach(() => {
  jest.resetAllMocks();
  requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST' ? ok({ success: true }) : ok(state())));
});

test('helpers count ordinary rows only and group by name', () => {
  const rows = [row(1), row(2, { primaryField: 'Physics' }), row(3, { countsAsOrdinary: false })];
  expect(breakdown(rows, 'primaryField')).toEqual([['Chemistry', 1], ['Physics', 1]]);
  expect(groupRows(rows, 'primaryField').map(([name, list]) => [name, list.length])).toEqual([['Chemistry', 2], ['Physics', 1]]);
});

test('request number order is one unnamed list, numerically sorted', () => {
  const rows = [row(3, { requestNumber: '1003100' }), row(1, { requestNumber: '999', primaryField: 'Physics' }), row(2, { requestNumber: '1003020' })];
  expect(groupRows(rows, 'requestNumber')).toEqual([['', [rows[1], rows[2], rows[0]]]]);
  expect(groupRows([], 'requestNumber')).toEqual([]);
});

test('choosing request number order drops the group headings', async () => {
  requestEnvelope.mockImplementation(async () => ok(state({ rows: [row(5, { band: 'bubble' }), row(1, { band: 'bubble', primaryField: 'Physics' })] })));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  expect(screen.getByRole('heading', { name: 'Physics' })).toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Group by' }), { target: { value: 'requestNumber' } });
  expect(screen.queryByRole('heading', { name: 'Physics' })).not.toBeInTheDocument();
  const numbers = screen.getAllByRole('link').map((a) => a.textContent);
  expect(numbers).toEqual(['1001', '1005']);
});

test('bands show counts; Above the line starts collapsed', async () => {
  render(<TriageMeeting cycleCode="J27" />);
  expect(await screen.findByRole('heading', { name: /Bubble \(1\)/ })).toBeInTheDocument();
  expect(screen.getByText(/Not decided yet\./)).toBeInTheDocument();
  expect(screen.getByText('Marked Not Scored, with the triage reason, when the meeting closes.')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: /Above the line \(1\)/ })).toBeInTheDocument();
  expect(screen.queryByText('Proposal 3')).not.toBeInTheDocument();
  expect(screen.getByText('Proposal 1')).toBeInTheDocument();
  expect(requestEnvelope).toHaveBeenCalledWith(`${API}?cycleCode=J27`);
});

test('a non-driver sees no move controls and can take over', async () => {
  requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST' ? ok({ success: true }) : ok(state({ isDriver: false }))));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  expect(screen.queryByLabelText(/Move 1001/)).not.toBeInTheDocument();
  expect(document.querySelector('[data-drag-id]')).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Take over' })); });
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'take-over' }]);
});

test('with no driver the button starts driving', async () => {
  requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST' ? ok({ success: true }) : ok(state({ isDriver: false, driver: null }))));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('No one is driving.');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Start driving' })); });
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'take-over' }]);
});

test('moving to Below the line asks for a reason, prefilled from the recommendation when there is one', async () => {
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  await moveTo('1001', 'below');
  const save = screen.getByRole('button', { name: 'Save reason' });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByRole('combobox', { name: 'Triage reason' }), { target: { value: '682090004' } });
  await act(async () => { fireEvent.click(save); });
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-1', from: 'bubble', to: 'below', reason: 682090004, notes: undefined }]);
});

test('moving up needs no reason', async () => {
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  await moveTo('1002', 'bubble');
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-2', from: 'below', to: 'bubble', reason: undefined, notes: undefined }]);
});

test('helpers read the band from a droppable and refuse drops that are no move', () => {
  const rows = [row(1, { band: 'bubble' })];
  expect(bandOfDroppable('below|Chemistry')).toBe('below');
  expect(bandOfDroppable('nowhere|x')).toBeNull();
  expect(dropMove({ draggableId: 'id-1', destination: { droppableId: 'above|' } }, 'bubble', rows)).toEqual({ row: rows[0], to: 'above' });
  expect(dropMove({ draggableId: 'id-1', destination: { droppableId: 'bubble|Chemistry' } }, 'bubble', rows)).toBeNull();
  expect(dropMove({ draggableId: 'id-1', destination: null }, 'bubble', rows)).toBeNull();
  // A poll moved the card while it was being dragged.
  expect(dropMove({ draggableId: 'id-1', destination: { droppableId: 'above|' } }, 'below', rows)).toBeNull();
});

test('sliding a card into another band moves it, and it shows there while saving', async () => {
  let release;
  requestEnvelope.mockImplementation((url, init) => (init?.method === 'POST'
    ? new Promise((resolve) => { release = () => resolve(ok({ success: true })); })
    : Promise.resolve(ok(state()))));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  await slide('id-2', 'bubble|Chemistry');
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-2', from: 'below', to: 'bubble', reason: undefined, notes: undefined }]);
  expect(screen.getByRole('heading', { name: /Bubble \(2\)/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close this meeting' })).toBeDisabled();
  await act(async () => { release(); });
});

test('sliding a card into the collapsed Above the line moves it there', async () => {
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  expect(screen.getByText('Drop a card here to move it Above the line.')).toBeInTheDocument();
  await slide('id-1', 'above|');
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-1', from: 'bubble', to: 'above', reason: undefined, notes: undefined }]);
});

test('sliding a card Below the line asks for a reason first; Cancel leaves it where it was', async () => {
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  await slide('id-1', 'below|Chemistry');
  expect(posts()).toEqual([]);
  expect(screen.getByRole('button', { name: 'Close this meeting' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByRole('button', { name: 'Save reason' })).not.toBeInTheDocument();
  expect(posts()).toEqual([]);
  await slide('id-1', 'below|Chemistry');
  fireEvent.change(screen.getByRole('combobox', { name: 'Triage reason' }), { target: { value: '682090004' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save reason' })); });
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-1', from: 'bubble', to: 'below', reason: 682090004, notes: undefined }]);
});

test('a card dropped Below the line waits there for its reason; Cancel sends it back', async () => {
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  await slide('id-1', 'below|Chemistry');
  expect(screen.getByRole('heading', { name: /Below the line \(2\)/ })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: /Bubble \(0\)/ })).toBeInTheDocument();
  expect(screen.getByRole('combobox', { name: 'Triage reason' })).toHaveFocus();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('heading', { name: /Bubble \(1\)/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close this meeting' })).toBeEnabled();
});

test('a refresh that finishes mid-drag is held until the drag ends', async () => {
  jest.useFakeTimers();
  try {
    let release;
    let gets = 0;
    requestEnvelope.mockImplementation((url) => {
      if (url.includes('versionOnly')) return Promise.resolve(ok({ version: '2::' }));
      gets += 1;
      if (gets === 2) return new Promise((resolve) => { release = () => resolve(ok(state({ version: '2::', rows: [...state().rows, row(4, { band: 'bubble' })] }))); });
      return Promise.resolve(ok(gets === 1 ? state() : state({ version: '2::', rows: [...state().rows, row(4, { band: 'bubble' })] })));
    });
    render(<TriageMeeting cycleCode="J27" />);
    await act(async () => {});
    expect(screen.getByText('Proposal 1')).toBeInTheDocument();
    await act(async () => { jest.advanceTimersByTime(5000); });
    act(() => mockDnd.onDragStart({ draggableId: 'id-1' }));
    await act(async () => { release(); });
    expect(screen.queryByText('Proposal 4')).not.toBeInTheDocument();
    await act(async () => mockDnd.onDragEnd({ draggableId: 'id-1', destination: { droppableId: 'above|', index: 0 } }));
    expect(screen.getByText('Proposal 4')).toBeInTheDocument();
    expect(gets).toBe(3);
    // The drop was judged on the state from before the refresh, so it is ignored.
    expect(posts()).toEqual([]);
    expect(screen.getByRole('alert')).toHaveTextContent('The meeting changed while you were dragging');
  } finally {
    jest.useRealTimers();
  }
});

/** Render, wait for the first load, then let one poll find a new version and load `next`. */
async function pollTo(next) {
  let gets = 0;
  requestEnvelope.mockImplementation(async (url, init) => {
    if (init?.method === 'POST') return ok({ success: true });
    if (url.includes('versionOnly')) return ok({ version: '2::' });
    gets += 1;
    return ok(gets === 1 ? state() : next);
  });
  render(<TriageMeeting cycleCode="J27" />);
  await act(async () => {});
  await slide('id-1', 'below|Chemistry');
  expect(screen.getByRole('button', { name: 'Save reason' })).toBeInTheDocument();
  await act(async () => { jest.advanceTimersByTime(5000); });
}

test('a waiting card is dropped, with a message, when someone else moves the proposal', async () => {
  jest.useFakeTimers();
  try {
    await pollTo(state({ version: '2::', rows: [row(1, { band: 'above' }), state().rows[1], row(3)] }));
    expect(screen.queryByRole('button', { name: 'Save reason' })).not.toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Someone else moved 1001 while you were choosing a reason. Nothing was saved.');
    expect(screen.getByRole('heading', { name: /Below the line \(1\)/ })).toBeInTheDocument();
    expect(posts()).toEqual([]);
  } finally {
    jest.useRealTimers();
  }
});

test('a waiting card is dropped when this screen stops driving', async () => {
  jest.useFakeTimers();
  try {
    await pollTo(state({ version: '2::', isDriver: false, driver: { id: 'other', name: 'Other Person' } }));
    expect(screen.queryByRole('button', { name: 'Save reason' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Bubble \(1\)/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Below the line \(1\)/ })).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});

test('a failed reason save keeps the card waiting Below to retry or cancel', async () => {
  requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST'
    ? { ok: false, status: 500, data: null, error: { message: 'The change could not be saved.' } }
    : ok(state())));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  await slide('id-1', 'below|Chemistry');
  fireEvent.change(screen.getByRole('combobox', { name: 'Triage reason' }), { target: { value: '682090007' } });
  fireEvent.change(screen.getByRole('textbox', { name: 'Explain Other' }), { target: { value: 'keep me' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save reason' })); });
  expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-1', from: 'bubble', to: 'below', reason: 682090007, notes: 'keep me' }]);
  expect(screen.getByRole('alert')).toHaveTextContent('could not be saved');
  expect(screen.getByRole('textbox', { name: 'Explain Other' })).toHaveValue('keep me');
  expect(screen.getByRole('heading', { name: /Below the line \(2\)/ })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('heading', { name: /Bubble \(1\)/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Close this meeting' })).toBeEnabled();
});

test('the reason picker stays disabled until its save has finished refreshing', async () => {
  let releaseGet;
  let gets = 0;
  requestEnvelope.mockImplementation((url, init) => {
    if (init?.method === 'POST') return Promise.resolve(ok({ success: true }));
    gets += 1;
    if (gets === 2) return new Promise((resolve) => { releaseGet = () => resolve(ok(state({ rows: [row(1, { band: 'below', reason: 682090004 }), state().rows[1], row(3)] }))); });
    return Promise.resolve(ok(state()));
  });
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  await slide('id-1', 'below|Chemistry');
  fireEvent.change(screen.getByRole('combobox', { name: 'Triage reason' }), { target: { value: '682090004' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save reason' })); });
  expect(screen.getByRole('button', { name: 'Save reason' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await act(async () => { releaseGet(); });
  expect(screen.queryByRole('button', { name: 'Save reason' })).not.toBeInTheDocument();
  expect(posts().filter((b) => b.action === 'move')).toHaveLength(1);
});

test('a drop in the same band or outside any band changes nothing', async () => {
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  await slide('id-1', 'bubble|Chemistry');
  await slide('id-1', null);
  expect(posts()).toEqual([]);
});

test('the close confirms, then resumes its run by id alone until it finishes', async () => {
  let batches = 0;
  const first = { requestId: 'id-2', requestNumber: '1002', target: 'not-scored', result: 'confirmed', message: null };
  requestEnvelope.mockImplementation(async (url, init) => {
    if (init?.method !== 'POST') return ok(state());
    batches += 1;
    return ok(batches === 1
      ? { success: true, runId: 'run-1', remaining: 1, finished: false, outcomes: [first] }
      : { success: true, runId: 'run-1', remaining: 0, finished: true,
        outcomes: [first, { requestId: 'id-9', requestNumber: '1009', target: 'not-scored', result: 'failed', message: 'Nope.' }] });
  });
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  openClose();
  expect(screen.getByText(/^1 Below the line will be marked Not Scored/)).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
  expect(batches).toBe(2);
  const [start, resume] = posts();
  expect(start).toEqual({ action: 'close-run', cycleCode: 'J27', kind: 'ordinary', scope: 'real', replacesRunId: null, confirmed: [{ requestId: 'id-2', key: 'abababababababab' }] });
  expect(resume).toEqual({ action: 'close-run', cycleCode: 'J27', runId: 'run-1' });
  // A failure means the close is not called simply "Closed."
  expect(screen.getByText(/^Closed with failures\. 1 marked Not Scored, 0 skipped, 1 failed/)).toBeInTheDocument();
  expect(screen.getByText(/1009: Nope\./)).toBeInTheDocument();
});

test('two close clicks before render send one POST, and unmount stops the next batch', async () => {
  let finishBatch;
  requestEnvelope.mockImplementation(async (url, init) => init?.method === 'POST'
    ? new Promise(resolve => { finishBatch = resolve; })
    : ok(state()));
  const panel = render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  openClose();
  const confirm = screen.getByRole('button', { name: /^Close: / });
  act(() => {
    confirm.click();
    confirm.click();
  });
  expect(posts()).toHaveLength(1);
  panel.unmount();
  await act(async () => { finishBatch(ok({ runId: 'run-1', remaining: 1, finished: false, outcomes: [] })); });
  expect(posts()).toHaveLength(1);
});

test('the about-50 close lists Scored and Not Scored groups and sends both', async () => {
  const rows = [row(1, { band: 'bubble' }), row(2, { band: 'below', reason: 682090001, closeKey: 'abababababababab' }),
    row(3, { closeKey: 'cdcdcdcdcdcdcdcd' }), row(4, { scored: true, closeKey: 'efefefefefefefef' }),
    row(5, { band: 'below', reason: 682090001, scored: true, closeKey: 'dededededededede' })];
  requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST'
    ? ok({ success: true, runId: 'r', remaining: 0, finished: true, outcomes: [] }) : ok(state({ rows }))));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  openClose();
  fireEvent.click(screen.getByRole('radio', { name: 'Semifinal' }));
  expect(screen.getByText(/^1 Above the line will be marked Scored/)).toBeInTheDocument();
  expect(screen.getByText(/Already Scored, left unchanged: 1004, 1005/)).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
  expect(posts()[0]).toEqual({ action: 'close-run', cycleCode: 'J27', kind: 'about-50', scope: 'real', replacesRunId: null,
    confirmed: [{ requestId: 'id-2', key: 'abababababababab' }, { requestId: 'id-3', key: 'cdcdcdcdcdcdcdcd' }] });
  expect(screen.getByText(/^Closed\./)).toBeInTheDocument();
});

test('the about-50 close is disabled while a proposal Above the line has no recommendation', async () => {
  requestEnvelope.mockImplementation(async () => ok(state({ rows: [...state().rows, row(6, { noRecommendation: true }), row(7, { noRecommendation: true, scored: true }), row(8, { scored: true })] })));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  openClose();
  expect(screen.getByRole('button', { name: /^Close: / })).toBeEnabled();
  fireEvent.click(screen.getByRole('radio', { name: 'Semifinal' }));
  expect(screen.getByRole('alert')).toHaveTextContent('1006');
  expect(screen.getByRole('alert')).toHaveTextContent('1007');
  expect(screen.getByText(/Already Scored, left unchanged:/)).toHaveTextContent('Already Scored, left unchanged: 1008');
  expect(screen.getByText(/Already Scored, left unchanged:/)).not.toHaveTextContent('1007');
  expect(screen.getByRole('button', { name: /^Close: / })).toBeDisabled();
});

test('an unfinished close is offered for Resume, which sends only its run id', async () => {
  const openRuns = [{ runId: 'run-7', kind: 'about-50', scope: 'real', remaining: 3, total: 5 }];
  requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST'
    ? ok({ success: true, runId: 'run-7', remaining: 0, finished: true, outcomes: [] }) : ok(state({ openRuns }))));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  fireEvent.click(screen.getByRole('button', { name: 'Resume the close' }));
  expect(screen.getByText(/3 of 5 proposals left/)).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resume the close' })); });
  expect(posts()).toEqual([{ action: 'close-run', cycleCode: 'J27', runId: 'run-7' }]);
  expect(screen.getByText(/^Closed\./)).toBeInTheDocument();
});

test.each([[{ undecided: null }, true], [{}, false], [{ undecided: [] }, false]])(
  'a finished final close warns only for an explicit failed undecided check (%j)', async (result, warned) => {
    const openRuns = [{ runId: 'run-7', kind: 'final', scope: 'real', remaining: 1, total: 1 }];
    requestEnvelope.mockImplementation(async (_url, init) => (init?.method === 'POST'
      ? ok({ runId: 'run-7', remaining: 0, finished: true, outcomes: [], ...result }) : ok(state({ openRuns }))));
    render(<TriageMeeting cycleCode="J27" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Resume the close' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resume the close' })); });
    expect(screen.getByText(/^Closed\./)).toBeInTheDocument();
    const warning = screen.queryByText('The close finished, but the remaining proposals could not be checked. Refresh the meeting to see what is still undecided.');
    expect(Boolean(warning)).toBe(warned);
  },
);

test('Resume identifies an uncertain proposal absent from the reloaded meeting by its manifest number', async () => {
  const uncertain = '11111111-1111-4111-8111-111111111111';
  const openRuns = [{ runId: 'run-7', kind: 'ordinary', scope: 'real', remaining: 1, total: 1 }];
  requestEnvelope.mockImplementation(async (_url, init) => (init?.method === 'POST'
    ? ok({ runId: 'run-7', remaining: 1, finished: false, outcomes: [], stopped: 'Check the proposal.',
      uncertain, uncertainNumber: '1009' })
    : ok(state({ openRuns }))));
  render(<TriageMeeting cycleCode="J27" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Resume the close' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Resume the close' })); });
  expect(screen.getByRole('alert')).toHaveTextContent('Proposal: 1009.');
  expect(screen.getByRole('alert')).not.toHaveTextContent(uncertain);
});

test('a fresh close says it replaces an unfinished close only in its own scope', async () => {
  const rehearsalRun = { runId: 'run-8', kind: 'ordinary', scope: 'rehearsal', remaining: 1, total: 2 };
  requestEnvelope.mockImplementation(async () => ok(state({ openRuns: [rehearsalRun] })));
  const { unmount } = render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  expect(screen.getByRole('button', { name: 'Resume the test close' })).toBeInTheDocument();
  openClose();
  expect(screen.queryByText(/replaces the unfinished close/)).not.toBeInTheDocument();
  unmount();
  requestEnvelope.mockImplementation(async () => ok(state({ openRuns: [{ ...rehearsalRun, runId: 'run-7', scope: 'real' }] })));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  openClose();
  expect(screen.getByText(/replaces the unfinished close/)).toBeInTheDocument();
  requestEnvelope.mockResolvedValue(ok({ success: true, finished: true, outcomes: [], remaining: 0 }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
  expect(posts()[0].replacesRunId).toBe('run-7');
});

test('a take-over or the batch cap ends in a stopped state, never "Closed."', async () => {
  requestEnvelope.mockImplementation(async (url, init) => (init?.method !== 'POST' ? ok(state())
    : ok({ success: true, runId: 'r', remaining: 3, finished: false, outcomes: [], stopped: 'Someone else took over the meeting. The close stopped.' })));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  openClose();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
  expect(screen.getByText(/^Stopped\./)).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('took over');
});

test('a read-only preview shows no controls', async () => {
  requestEnvelope.mockImplementation(async () => ok(state({ readOnly: true })));
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 1');
  expect(screen.queryByLabelText(/Move 1001/)).not.toBeInTheDocument();
  expect(document.querySelector('[data-drag-id]')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Take over' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Close this meeting' })).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: '1001' })).toHaveAttribute('href', '/workbench/id-1?tab=overview&n=1001');
});

test('the confirmation shows and submits the list frozen when it opened; no card moves meanwhile', async () => {
  jest.useFakeTimers();
  let call = 0;
  requestEnvelope.mockImplementation(async (url, init) => {
    if (init?.method === 'POST') return ok({ success: true, runId: 'r', remaining: 0, finished: true, outcomes: [] });
    call += 1;
    // A later refresh adds a second Below proposal; the open confirmation must not change.
    if (url.includes('versionOnly')) return ok({ version: '2::' });
    return ok(call === 1 ? state() : state({ version: '2::', rows: [...state().rows, row(4, { band: 'below', reason: 682090004, closeKey: 'ffffffffffffffff' })] }));
  });
  render(<TriageMeeting cycleCode="J27" />);
  await act(async () => {});
  openClose();
  expect(screen.getByRole('combobox', { name: 'Move 1001 to' })).toBeDisabled();
  await slide('id-1', 'above|');
  expect(posts()).toEqual([]);
  // A refresh while the confirmation is open brings proposal 4 Below the line.
  await act(async () => { jest.advanceTimersByTime(5000); });
  jest.useRealTimers();
  expect(screen.getByText('Proposal 4')).toBeInTheDocument();
  expect(screen.getByText(/^1 Below the line will be marked Not Scored/)).toBeInTheDocument();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
  expect(posts().find((body) => body.action === 'close-run').confirmed).toEqual([{ requestId: 'id-2', key: 'abababababababab' }]);
});

test('a take-over during the close keeps its results on the former driver\'s screen', async () => {
  let gets = 0;
  requestEnvelope.mockImplementation(async (url, init) => {
    if (init?.method === 'POST') {
      return ok({ success: true, runId: 'r', remaining: 1, finished: false, stopped: 'Someone else took over the meeting. The close stopped.',
        outcomes: [{ requestId: 'id-2', requestNumber: '1002', target: 'not-scored', result: 'confirmed', message: null }] });
    }
    gets += 1;
    return ok(gets === 1 ? state() : state({ isDriver: false, driver: { id: 'other', name: 'Other Person' } }));
  });
  render(<TriageMeeting cycleCode="J27" />);
  await screen.findByText('Proposal 2');
  openClose();
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
  expect(await screen.findByText(/Other Person/)).toBeInTheDocument();
  expect(screen.getByText(/1 marked Not Scored/)).toBeInTheDocument();
  expect(screen.getByRole('alert')).toHaveTextContent('took over');
});

describe('test requests', () => {
  const TEST = row(7, { band: 'below', reason: 682090001, isTestRequest: true, countsAsOrdinary: false, closeScope: 'rehearsal', closeKey: 'test-close-key' });
  // An anomalous row carries the TEST badge but neither close may mark it.
  const ANOMALY = row(8, { band: 'below', reason: 682090001, isTestRequest: true, countsAsOrdinary: false, closeScope: null, closeKey: 'anomaly-close-key' });
  const withTest = () => state({ rows: [...state().rows, TEST] });
  beforeEach(() => {
    window.localStorage.clear();
    requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST'
      ? ok({ success: true, runId: 'r', remaining: 0, finished: true, outcomes: [] }) : ok(withTest())));
  });

  test('are hidden by default and left out of the close', async () => {
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    expect(screen.queryByText('Proposal 7')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Below the line \(1\)/ })).toBeInTheDocument();
    openClose();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
    expect(posts()[0].confirmed).toEqual([{ requestId: 'id-2', key: state().rows[1].closeKey }]);
  });

  test('Show puts them back, is remembered, and is frozen while closing', async () => {
    const { unmount } = render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    expect(screen.getByRole('heading', { name: /Below the line \(1\)/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '1 test request hidden' }));
    expect(screen.getByText('Proposal 7')).toBeInTheDocument();
    // The real tally stays the count; the shown test card is named beside it.
    expect(screen.getByRole('heading', { name: /Below the line \(1 \+ 1 test\)/ })).toBeInTheDocument();
    expect(screen.getByText(/Test mode: test requests are shown, so Close marks only test requests/)).toBeInTheDocument();
    openClose('Close test requests');
    expect(screen.getByRole('button', { name: 'Hide test requests' })).toBeDisabled();
    unmount();
    render(<TriageMeeting cycleCode="J27" />);
    expect(await screen.findByText('Proposal 7')).toBeInTheDocument();
  });

  test('a row of unknown test status is in neither tally, shown or hidden', async () => {
    // Unknown status: not ordinary, but no TEST badge and not counted by the toggle.
    const UNKNOWN = row(9, { band: 'below', reason: 682090001, isTestRequest: false, countsAsOrdinary: false, closeScope: null });
    requestEnvelope.mockImplementation(async () => ok(state({ rows: [...state().rows, UNKNOWN] })));
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 9');
    expect(screen.getByRole('heading', { name: /Below the line \(1\)/ })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /test\)/ })).not.toBeInTheDocument();
  });

  test('a band emptied by hiding has one drop target, in request number order too', async () => {
    requestEnvelope.mockImplementation(async () => ok(state({ rows: [row(1, { band: 'bubble' }), TEST] })));
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 1');
    fireEvent.change(screen.getByRole('combobox', { name: 'Group by' }), { target: { value: 'requestNumber' } });
    expect(document.querySelectorAll('[data-droppable-id="below|"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: '1 test request hidden' }));
    expect(document.querySelectorAll('[data-droppable-id="below|"]')).toHaveLength(1);
    expect(screen.getByText('Proposal 7')).toBeInTheDocument();
  });

  test('with test requests shown, Close is a rehearsal: it lists and sends only test requests', async () => {
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    fireEvent.click(screen.getByRole('button', { name: '1 test request hidden' }));
    openClose('Close test requests');
    expect(screen.getByRole('heading', { name: 'Close test requests' })).toBeInTheDocument();
    expect(screen.getByText(/Real proposals and their bands are left unchanged/)).toBeInTheDocument();
    expect(screen.getByText(/^1 Below the line will be marked Not Scored/)).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
    expect(posts()[0]).toEqual({ action: 'close-run', cycleCode: 'J27', kind: 'ordinary', scope: 'rehearsal', replacesRunId: null, confirmed: [{ requestId: 'id-7', key: 'test-close-key' }] });
  });

  test('with test requests hidden, Close is real and never lists a test request', async () => {
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    openClose();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
    expect(posts()[0]).toMatchObject({ scope: 'real', confirmed: [{ requestId: 'id-2', key: 'abababababababab' }] });
  });

  test('rows the server cannot place in either close are left out of the list and named as a count', async () => {
    requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST'
      ? ok({ success: true, runId: 'r', remaining: 0, finished: true, outcomes: [] }) : ok(state({ rows: [...state().rows, TEST, ANOMALY] }))));
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    fireEvent.click(screen.getByRole('button', { name: '2 test requests hidden' }));
    openClose('Close test requests');
    expect(screen.getByText(/1 test request is left out: neither close marks a test request without a matching Test Request Factory run/)).toBeInTheDocument();
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
    expect(posts()[0].confirmed).toEqual([{ requestId: 'id-7', key: 'test-close-key' }]);
  });

  test('a real close counts a hidden row it cannot classify as left out, without listing or sending it', async () => {
    requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST'
      ? ok({ success: true, runId: 'r', remaining: 0, finished: true, outcomes: [] }) : ok(state({ rows: [...state().rows, ANOMALY] }))));
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    expect(screen.queryByText('Proposal 8')).not.toBeInTheDocument();
    openClose();
    expect(screen.getByText(/1 test request is left out: neither close marks a test request without a matching Test Request Factory run/)).toBeInTheDocument();
    expect(screen.queryByText(/could not be read/)).not.toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Close: / })); });
    expect(posts()[0]).toMatchObject({ scope: 'real', confirmed: [{ requestId: 'id-2', key: 'abababababababab' }] });
  });

  test('a cycle whose only test rows are anomalous offers no test close, and says Close is real', async () => {
    requestEnvelope.mockImplementation(async () => ok(state({ rows: [...state().rows, ANOMALY] })));
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    fireEvent.click(screen.getByRole('button', { name: '1 test request hidden' }));
    expect(screen.queryByRole('button', { name: 'Close test requests' })).not.toBeInTheDocument();
    expect(screen.getByText('Test requests are shown, but none can be closed: Close marks real proposals only.')).toBeInTheDocument();
    openClose();
    expect(screen.getByRole('heading', { name: 'Close this meeting' })).toBeInTheDocument();
  });

  test('no switch when the cycle has no test requests', async () => {
    requestEnvelope.mockImplementation(async () => ok(state()));
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    expect(screen.queryByRole('button', { name: /test request/ })).not.toBeInTheDocument();
  });
});

describe('planCloseRows: the final close', () => {
  const row = (n, extra) => ({ requestId: `r${n}`, requestNumber: `100${n}`, closeKey: `k${n}`, closeScope: 'real',
    band: 'above', scored: true, noRecommendation: false, reason: null, ...extra });
  test('groups Recommended Invite, Recommended Do Not Invite and Not Scored, and confirms all three', () => {
    const plan = planCloseRows([row(1), row(2, { band: 'below', reason: 5 }), row(3, { band: 'below', scored: false, reason: 5 }),
      row(4, { closeScope: 'rehearsal' })], 'final', 'real');
    expect(plan.chairsYes.map((r) => r.requestId)).toEqual(['r1']);
    expect(plan.chairsNo.map((r) => r.requestId)).toEqual(['r2']);
    expect(plan.notScored.map((r) => r.requestId)).toEqual(['r3']);
    expect(plan.blockers).toEqual([]);
    expect(plan.confirmed).toEqual([{ requestId: 'r1', key: 'k1' }, { requestId: 'r2', key: 'k2' }, { requestId: 'r3', key: 'k3' }]);
  });
  test('names each undecided proposal and why, as the server refuses them', () => {
    const plan = planCloseRows([row(1, { band: 'bubble' }), row(2, { noRecommendation: true }), row(3, { scored: false }),
      row(4, { band: 'below' })], 'final', 'real');
    expect(plan.blockers.map((r) => [r.requestNumber, r.why])).toEqual([
      ['1001', 'in the Bubble'], ['1002', 'no recommendation'], ['1003', 'Above the line but not Scored'], ['1004', 'no triage reason'],
    ]);
    expect(plan.confirmed).toEqual([]);
  });
  test('screening off blocks only when a Recommended Invite is planned', () => {
    expect(planCloseRows([row(1)], 'final', 'real', { screeningOn: false }).screeningOff).toBe(true);
    expect(planCloseRows([row(3, { band: 'below', scored: false, reason: 5 })], 'final', 'real', { screeningOn: false }).screeningOff).toBe(false);
  });
});

// Driver fixes after the 2026-12-08 rehearsal (owner, 2026-12-09).
describe('driver fixes after the rehearsal', () => {
  const withRows = (rows) => requestEnvelope.mockImplementation(async (url, init) => (init?.method === 'POST' ? ok({ success: true }) : ok(state({ rows }))));

  test('the close panel preselects no kind: nothing is planned and Close is disabled until one is chosen', async () => {
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    fireEvent.click(screen.getByRole('button', { name: 'Close this meeting' }));
    expect(screen.getAllByRole('radio').map((r) => r.closest('label').textContent)).toEqual(['Triage', 'Semifinal', 'Final']);
    expect(screen.getAllByRole('radio').some((r) => r.checked)).toBe(false);
    expect(screen.getByRole('button', { name: 'Choose the meeting first' })).toBeDisabled();
    expect(screen.queryByText(/will be marked Not Scored/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Triage' }));
    expect(screen.getByRole('button', { name: 'Close: mark 1 Not Scored' })).toBeEnabled();
  });

  test('the board says why moves are paused while the close panel is open', async () => {
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 1');
    expect(screen.queryByText(/Moves are paused/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close this meeting' }));
    expect(screen.getByText(/Moves are paused while the close panel is open/)).toBeInTheDocument();
  });

  test('a card waiting for its reason does not lock the board: another card moves meanwhile', async () => {
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 1');
    fireEvent.click(screen.getByRole('button', { name: 'Expand Above the line' }));
    await slide('id-1', 'below|Chemistry');
    expect(screen.getByText(/1 card is waiting Below the line for a reason/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close this meeting' })).toBeDisabled();
    // The waiting card itself cannot be moved again; the others can.
    expect(screen.getByRole('combobox', { name: 'Move 1001 to' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Move 1003 to' })).toBeEnabled();
    await moveTo('1002', 'bubble');
    expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-2', from: 'below', to: 'bubble', reason: undefined, notes: undefined }]);
    expect(screen.getByRole('combobox', { name: 'Triage reason' })).toBeInTheDocument();
  });

  test('two cards can wait at once; each saves or cancels on its own, then Close is enabled', async () => {
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 1');
    fireEvent.click(screen.getByRole('button', { name: 'Expand Above the line' }));
    await slide('id-1', 'below|Chemistry');
    await moveTo('1003', 'below');
    expect(screen.getAllByRole('combobox', { name: 'Triage reason' })).toHaveLength(2);
    expect(screen.getByText(/2 cards are waiting Below the line for a reason/)).toBeInTheDocument();
    const [first, second] = screen.getAllByRole('combobox', { name: 'Triage reason' });
    fireEvent.change(second, { target: { value: '682090004' } });
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Save reason' })[1]); });
    expect(posts()).toEqual([{ cycleCode: 'J27', action: 'move', requestId: 'id-3', from: 'above', to: 'below', reason: 682090004, notes: undefined }]);
    expect(first).toBeInTheDocument();
    expect(screen.getAllByRole('combobox', { name: 'Triage reason' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('combobox', { name: 'Triage reason' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close this meeting' })).toBeEnabled();
    expect(posts()).toHaveLength(1);
  });

  test('a row whose test status cannot be read is still named as unreadable, apart from hand-made tests', async () => {
    withRows([...state().rows, row(9, { band: 'below', reason: 682090001, countsAsOrdinary: false, closeScope: null })]);
    render(<TriageMeeting cycleCode="J27" />);
    await screen.findByText('Proposal 2');
    openClose();
    expect(screen.getByText(/1 proposal is left out: whether it is a test request could not be read/)).toBeInTheDocument();
    expect(screen.queryByText(/Test Request Factory run/)).not.toBeInTheDocument();
  });
});

describe('startLabel: the start button names what one click writes', () => {
  const r = (n) => Array.from({ length: n }, (_, i) => ({ requestId: `x${i}` }));
  test('each meeting counts its own writes and leaves out empty groups', () => {
    expect(startLabel('ordinary', { notScored: r(4) })).toBe('Close: mark 4 Not Scored');
    expect(startLabel('about-50', { scoredNow: r(12), notScored: r(4) })).toBe('Close: mark 12 Scored and 4 Not Scored');
    expect(startLabel('about-50', { scoredNow: r(12), notScored: [] })).toBe('Close: mark 12 Scored');
    expect(startLabel('final', { chairsYes: r(25), chairsNo: r(9), notScored: r(2) }))
      .toBe('Close: mark 25 Recommended Invite, 9 Recommended Do Not Invite and 2 Not Scored');
    expect(startLabel('final', { chairsYes: r(25), chairsNo: r(9), notScored: [] })).toBe('Close: mark 25 Recommended Invite and 9 Recommended Do Not Invite');
    expect(startLabel('ordinary', { notScored: [] })).toBe('Close: nothing to mark');
  });
});
