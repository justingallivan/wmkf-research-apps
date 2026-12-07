/**
 * J27 triage meeting screen, slice 2a (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md).
 * Three bands, one driver, and the early-meeting close (Below the line →
 * Not Scored with its reason). The driver moves a proposal by sliding its card
 * into another band (the drag mechanism Proposal Ranking uses) or with the
 * card's "Move to" menu. Polls about every 5 seconds, paused during a drag.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { ChevronDown, ChevronRight, GripVertical } from 'lucide-react';
import TestRequestBadge from '../TestRequestBadge';
import { requestEnvelope } from '../../utils/api-request';
import { isTestRequestRow, useShowTestRequests } from '../../utils/useShowTestRequests';
import TestRequestsToggle from './TestRequestsToggle';

const API = '/api/workbench/triage-meeting';
const POLL_MS = 5000;
const FULL_REFRESH_MS = 60000;
export const BANDS = [
  { key: 'above', label: 'Above the line', hint: 'Staying in. Closing the meeting leaves these as they are.' },
  { key: 'bubble', label: 'Bubble', hint: 'Not decided yet. Discuss each one and move it up or down; any left here stay for the next meeting.' },
  { key: 'below', label: 'Below the line', hint: 'Marked Not Scored, with the triage reason, when the meeting closes.' },
];
const OTHER_REASON = 682090007;

const BUTTON = 'inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY = `${BUTTON} bg-gray-900 text-white hover:bg-gray-800`;
const SECONDARY = `${BUTTON} border border-gray-300 bg-white text-gray-700 hover:bg-gray-50`;

/** Counts of ordinary (non-test) rows by a key, largest first. */
export function breakdown(rows, key) {
  const counts = new Map();
  for (const row of rows) {
    if (row.countsAsOrdinary === false) continue;
    const value = row[key] || 'Not set';
    counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

/**
 * Rows grouped by a key, groups in name order. `requestNumber` gives one
 * unnamed group in request number order.
 */
export function groupRows(rows, key) {
  // An empty band gets no group: its own empty drop target is the only one with that id.
  if (key === 'requestNumber') {
    if (rows.length === 0) return [];
    return [['', [...rows].sort((a, b) => String(a.requestNumber || '').localeCompare(String(b.requestNumber || ''), undefined, { numeric: true }))]];
  }
  const groups = new Map();
  for (const row of rows) {
    const value = row[key] || 'Not set';
    if (!groups.has(value)) groups.set(value, []);
    groups.get(value).push(row);
  }
  return [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function requestHref(row) {
  const params = new URLSearchParams({ tab: 'overview' });
  if (row.requestNumber) params.set('n', row.requestNumber);
  return `/workbench/${row.requestId}?${params}`;
}

function ReasonPicker({ reasons, notesMaxLength, initialReason, initialNotes, onSave, onCancel, busy }) {
  const [reason, setReason] = useState(initialReason ?? '');
  const [notes, setNotes] = useState(initialNotes || '');
  const isOther = Number(reason) === OTHER_REASON;
  const valid = reason !== '' && (!isOther || (notes.trim() && notes.length <= notesMaxLength));
  return (
    <div className="mt-2 flex flex-wrap items-end gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
        Triage reason
        <select autoFocus value={reason} onChange={(e) => setReason(e.target.value === '' ? '' : Number(e.target.value))}
          className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-normal">
          <option value="">Choose a reason</option>
          {reasons.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </label>
      {isOther && (
        <label className="flex min-w-[16rem] flex-1 flex-col gap-1 text-sm font-medium text-gray-700">
          Explain Other
          <input type="text" value={notes} maxLength={notesMaxLength} onChange={(e) => setNotes(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-normal" />
        </label>
      )}
      <button type="button" className={PRIMARY} disabled={!valid || busy}
        onClick={() => onSave(Number(reason), isOther ? notes : undefined)}>Move Below the line</button>
      <button type="button" className={SECONDARY} onClick={onCancel} disabled={busy}>Cancel</button>
    </div>
  );
}

/** Droppable ids are `band|group`; only the band matters to a move. */
export function bandOfDroppable(droppableId) {
  const band = String(droppableId || '').split('|')[0];
  return BANDS.some((b) => b.key === band) ? band : null;
}

/**
 * The move a finished drag asks for, or null. A drop counts only into another
 * band, and only if the card is still in the band it was dragged from (a poll
 * may have moved it meanwhile).
 */
export function dropMove({ draggableId, destination }, startBand, rows) {
  const to = destination ? bandOfDroppable(destination.droppableId) : null;
  const row = rows.find((r) => r.requestId === draggableId);
  if (!to || !row || row.band !== startBand || to === row.band) return null;
  return { row, to };
}

function Row({ row, isDriver, reasonLabel, picking, onMove, onPick, pickerProps, handleProps, busy }) {
  return (
    <>
      <div className="flex items-start gap-3">
        {isDriver && (
          <span {...handleProps} aria-label={`Move ${row.requestNumber}, now ${BANDS.find((b) => b.key === row.band)?.label}`}
            className="-ml-1 inline-flex h-8 w-6 shrink-0 cursor-grab items-center justify-center rounded text-gray-400 hover:text-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-600">
            <GripVertical className="h-4 w-4" aria-hidden />
          </span>
        )}
        <a href={requestHref(row)} target="_blank" rel="noopener noreferrer"
          className="w-20 shrink-0 font-semibold tabular-nums text-gray-900 underline-offset-4 hover:underline">
          {row.requestNumber}
        </a>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-gray-900">
            <span className="font-medium">{row.title || 'Untitled'}</span>
            <TestRequestBadge isTestRequest={row.isTestRequest} />
          </p>
          <p className="text-sm text-gray-600">
            {[row.primaryField, row.institution, row.leadPd && `Lead PD ${row.leadPd}`].filter(Boolean).join(' · ')}
          </p>
          <p className="flex flex-wrap gap-2 text-xs">
            {row.band === 'below' && row.reason && (
              <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-700">
                {reasonLabel(row.reason)}{row.reason === OTHER_REASON && row.notes ? `: ${row.notes}` : ''}
              </span>
            )}
            {row.noRecommendation && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800">No recommendation yet</span>}
            {row.recommendationChanged && <span className="rounded-full bg-blue-100 px-2 py-0.5 font-semibold text-blue-800">Recommendation changed since placed</span>}
            {row.scored && <span className="rounded-full bg-gray-100 px-2 py-0.5 font-semibold text-gray-700">Scored</span>}
          </p>
        </div>
        {isDriver && (
          <select value="" disabled={busy} aria-label={`Move ${row.requestNumber} to`}
            onChange={(e) => { if (e.target.value) (e.target.value === 'below' ? onPick(row) : onMove(row, e.target.value)); }}
            className="shrink-0 rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm text-gray-700">
            <option value="">Move to…</option>
            {BANDS.filter((b) => b.key !== row.band).map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
          </select>
        )}
      </div>
      {picking && <ReasonPicker {...pickerProps}
        initialReason={row.recommendedReason} initialNotes={row.recommendedNotes} />}
    </>
  );
}

const CARD = 'rounded-lg border border-gray-200 bg-white px-3 py-2';

/**
 * One droppable list of cards. Without a driver it is a plain list, so
 * viewers get no drag handles or focus stops.
 */
function CardList({ droppableId, rows, isDriver, busy, dragFrom, reduced, renderRow, empty }) {
  if (!isDriver) {
    return rows.length ? <ul className="space-y-2">{rows.map((row) => <li key={row.requestId} className={CARD}>{renderRow(row, null)}</li>)}</ul> : empty;
  }
  return (
    <Droppable droppableId={droppableId} isDropDisabled={dragFrom === bandOfDroppable(droppableId)}>
      {(drop, dropState) => (
        <ul ref={drop.innerRef} {...drop.droppableProps}
          className={`min-h-[2.5rem] space-y-2 rounded-lg ${dropState.isDraggingOver ? 'bg-gray-100 ring-2 ring-gray-400' : ''}`}>
          {rows.map((row, index) => (
            <Draggable key={row.requestId} draggableId={row.requestId} index={index} isDragDisabled={busy}>
              {(drag, dragState) => (
                <li ref={drag.innerRef} {...drag.draggableProps}
                  style={{
                    ...drag.draggableProps.style,
                    // The drag library completes a drop on transform transitionend;
                    // `none` (or 0s) leaves reduced-motion users stuck dropping.
                    ...(reduced ? dragState.isDropAnimating ? { transitionDuration: '0.001s' } : { transition: 'none' } : {}),
                  }}
                  className={`${CARD} ${dragState.isDragging ? 'shadow-lg' : ''}`}>
                  {renderRow(row, drag.dragHandleProps)}
                </li>
              )}
            </Draggable>
          ))}
          {drop.placeholder}
          {!rows.length && empty && <li>{empty}</li>}
        </ul>
      )}
    </Droppable>
  );
}

function Breakdown({ rows }) {
  const fields = breakdown(rows, 'primaryField');
  const institutions = breakdown(rows, 'institution');
  if (!fields.length) return null;
  const line = (items) => items.slice(0, 8).map(([name, n]) => `${name} ${n}`).join(' · ')
    + (items.length > 8 ? ` · ${items.length - 8} more` : '');
  return (
    <div className="mt-1 space-y-0.5 text-xs text-gray-600">
      <p><span className="font-semibold">By field:</span> {line(fields)}</p>
      <p><span className="font-semibold">By institution:</span> {line(institutions)}</p>
    </div>
  );
}

function CloseFlow({ rows, cycleCode, reasonLabel, onDone, isDriver, rehearsal = false }) {
  const [phase, setPhase] = useState('confirm');
  const [results, setResults] = useState([]);
  const [error, setError] = useState(null);
  // Frozen when the panel opens: the list shown is exactly the list confirmed.
  // A rehearsal lists only test requests and a real close only ordinary proposals;
  // the server enforces the same scope on every write and on the stored bands.
  const [scope] = useState(() => (rehearsal ? 'rehearsal' : 'real'));
  // Eligibility is the server's classification (row.closeScope), not the TEST badge.
  const [below] = useState(() => rows.filter((r) => r.band === 'below' && r.closeScope === scope));
  const [unclassified] = useState(() => rows.filter((r) => r.band === 'below' && !r.closeScope).length);
  const scored = below.filter((r) => r.scored);

  // What the driver confirmed: the server skips any proposal whose disposition changed since.
  const confirmed = below.map((r) => ({ requestId: r.requestId, key: r.closeKey }));
  const run = async () => {
    setPhase('running');
    setError(null);
    setResults([]);
    let runId;
    for (let i = 0; i < 200; i += 1) {
      const envelope = await requestEnvelope(API, { method: 'POST', body: { action: 'close-scoped-batch', cycleCode, confirmed, scope, ...(runId ? { runId } : {}) } })
        .catch(() => ({ ok: false, error: { message: 'The close stopped. Press Close again to resume.' } }));
      if (!envelope.ok) {
        setError(envelope.error?.message || 'The close stopped. Press Close again to resume.');
        setPhase('stopped');
        onDone();
        return;
      }
      runId = envelope.data.runId;
      setResults((prev) => [...prev, ...envelope.data.results]);
      if (envelope.data.stopped) {
        setError(envelope.data.uncertain ? `${envelope.data.stopped} Proposal: ${numberOf(envelope.data.uncertain)}.` : envelope.data.stopped);
        setPhase('stopped');
        onDone();
        return;
      }
      if (envelope.data.remaining === 0) {
        setPhase('done');
        onDone();
        return;
      }
    }
    setError('The close did not finish. Press Close again to resume.');
    setPhase('stopped');
    onDone();
  };

  const numberOf = (id) => below.find((r) => r.requestId === id)?.requestNumber || rows.find((r) => r.requestId === id)?.requestNumber || id;
  const failed = results.filter((r) => r.result === 'failed');
  return (
    <section className="mb-6 rounded-xl border border-gray-300 bg-white p-5" aria-label={scope === 'rehearsal' ? 'Rehearse the close' : 'Close this meeting'}>
      <h2 className="text-lg font-semibold text-gray-900">{scope === 'rehearsal' ? 'Rehearse the close (test requests only)' : 'Close this meeting'}</h2>
      {phase === 'confirm' && (
        <>
          {scope === 'rehearsal' && (
            <p className="mt-2 text-sm font-semibold text-gray-900">
              Only test requests are marked. Real proposals and their bands are left unchanged.
            </p>
          )}
          <p className="mt-2 text-sm text-gray-700">
            {below.length} proposal{below.length === 1 ? '' : 's'} Below the line will be marked Not Scored with the reasons shown.
            Proposals already Not Scored are left unchanged.
          </p>
          {unclassified > 0 && (
            <p className="mt-2 text-sm text-amber-800">
              {unclassified} proposal{unclassified === 1 ? '' : 's'} Below the line {unclassified === 1 ? 'is' : 'are'} left out: whether {unclassified === 1 ? 'it is a test request' : 'they are test requests'} could not be read.
            </p>
          )}
          {scored.length > 0 && (
            <p className="mt-2 text-sm font-semibold text-amber-800">
              Already Scored, will become Not Scored: {scored.map((r) => r.requestNumber).join(', ')}
            </p>
          )}
          <ul className="mt-3 max-h-64 overflow-auto text-sm text-gray-700">
            {below.map((r) => (
              <li key={r.requestId}>
                {r.requestNumber} · {r.title} · {reasonLabel(r.reason)}{r.reason === OTHER_REASON && r.notes ? `: ${r.notes}` : ''}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex gap-3">
            {isDriver
              ? <button type="button" className={PRIMARY} onClick={run}>Close and mark Not Scored</button>
              : <p className="text-sm text-gray-700">You are no longer driving.</p>}
            <button type="button" className={SECONDARY} onClick={() => onDone(true)}>Cancel</button>
          </div>
        </>
      )}
      {phase !== 'confirm' && (
        <div className="mt-2 text-sm text-gray-700" aria-live="polite">
          <p>
            {phase === 'running' ? 'Closing…' : phase === 'done' ? 'Closed.' : 'Stopped.'}{' '}
            {results.filter((r) => r.result === 'confirmed').length} marked Not Scored,
            {' '}{results.filter((r) => r.result === 'skipped').length} skipped, {failed.length} failed.
          </p>
          {error && <p className="mt-1 text-red-700" role="alert">{error}</p>}
          {results.filter((r) => r.result !== 'confirmed').length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {results.filter((r) => r.result !== 'confirmed').map((r) => (
                <li key={r.requestId}>{numberOf(r.requestId)}: {r.message}</li>
              ))}
            </ul>
          )}
          {failed.length > 0 && phase === 'done' && <p className="mt-2">Failed proposals stay Below the line. Close again to retry them.</p>}
          {phase !== 'running' && (
            <div className="mt-3 flex gap-3">
              <button type="button" className={SECONDARY} onClick={() => onDone(true)}>Done</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default function TriageMeeting({ cycleCode }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [groupBy, setGroupBy] = useState('primaryField');
  const [bubbleAndBelow, setBubbleAndBelow] = useState(false);
  const [aboveOpen, setAboveOpen] = useState(false);
  // A card sent Below the line, waiting for its reason: { requestId, from } (from = its band on the server then).
  const [draft, setDraft] = useState(null);
  const picking = draft?.requestId ?? null;
  // State, not a ref: when a save ends the check below must run again on the state that save loaded.
  const [savingDraft, setSavingDraft] = useState(null);
  const [closing, setClosing] = useState(false);
  // Display-only band for a card whose move is saving, so it stays where it was dropped.
  const [pending, setPending] = useState({});
  const [dragFrom, setDragFrom] = useState(null);
  const [reduced, setReduced] = useState(false);
  const dragStart = useRef(null);
  // A load that finishes mid-drag is dropped and redone when the drag ends.
  const reloadAfterDrag = useRef(false);
  const versionRef = useRef(null);
  const loadSeq = useRef(0);
  const loading = useRef(false);

  const load = useCallback(async () => {
    // Only the latest load may write state: a slow poll must not overwrite a newer reload.
    const seq = ++loadSeq.current;
    loading.current = true;
    const envelope = await requestEnvelope(`${API}?cycleCode=${encodeURIComponent(cycleCode)}`)
      .catch(() => ({ ok: false, error: { message: 'The meeting could not be loaded.' } }));
    if (seq !== loadSeq.current) return;
    loading.current = false;
    if (dragStart.current) { reloadAfterDrag.current = true; return; }
    if (!envelope.ok) { setError(envelope.error?.message || 'The meeting could not be loaded.'); return; }
    setError(null);
    versionRef.current = envelope.data.version;
    setState(envelope.data);
  }, [cycleCode]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const media = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    if (!media) return undefined;
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    let last = Date.now();
    let cancelled = false;
    const timer = setInterval(async () => {
      // Polls never start a full load while one is in flight, so a slow read can finish.
      if (document.hidden || loading.current || dragStart.current) return;
      if (Date.now() - last > FULL_REFRESH_MS) { last = Date.now(); load(); return; }
      const envelope = await requestEnvelope(`${API}?cycleCode=${encodeURIComponent(cycleCode)}&versionOnly=1`).catch(() => null);
      if (!cancelled && envelope?.ok && envelope.data.version !== versionRef.current) { last = Date.now(); load(); }
    }, POLL_MS);
    return () => { cancelled = true; clearInterval(timer); };
  }, [cycleCode, load]);

  const post = async (body) => {
    setBusy(true);
    setActionError(null);
    const envelope = await requestEnvelope(API, { method: 'POST', body: { cycleCode, ...body } })
      .catch(() => ({ ok: false, error: { message: 'The change could not be saved.' } }));
    setBusy(false);
    if (!envelope.ok) setActionError(envelope.error?.message || 'The change could not be saved.');
    await load();
    return envelope.ok;
  };

  const reasonLabel = useCallback((value) => state?.reasons.find((r) => r.value === value)?.label || 'Reason not set', [state]);
  const rows = useMemo(() => state?.rows || [], [state]);
  // Test requests are hidden unless shown (owner, 2026-12-06; remembered per browser).
  // Hidden rows are never dragged, moved or listed for Close, so Close cannot touch them.
  const [showTestRequests, setShowTestRequests] = useShowTestRequests();
  const testCount = useMemo(() => rows.filter(isTestRequestRow).length, [rows]);
  // A rehearsal needs at least one request the server classifies as a test request.
  const rehearsable = useMemo(() => rows.some((r) => r.closeScope === 'rehearsal'), [rows]);
  const visibleRows = useMemo(() => (showTestRequests ? rows : rows.filter((r) => !isTestRequestRow(r))), [rows, showTestRequests]);
  const shown = useMemo(() => visibleRows.map((r) => (pending[r.requestId] ? { ...r, band: pending[r.requestId] } : r)), [visibleRows, pending]);
  const byBand = useMemo(() => Object.fromEntries(BANDS.map((b) => [b.key, shown.filter((r) => r.band === b.key)])), [shown]);
  // Each load checks a waiting card against the server: it is dropped if the proposal left the meeting,
  // this screen stopped driving, or someone else moved the proposal (nothing is saved in any case).
  useEffect(() => {
    if (!draft || !state || savingDraft === draft.requestId) return;
    const row = rows.find((r) => r.requestId === draft.requestId);
    const driving = state.isDriver && !state.readOnly;
    if (row && driving && row.band === draft.from) return;
    setDraft(null);
    setPending((p) => { const next = { ...p }; delete next[draft.requestId]; return next; });
    if (row && driving) setActionError(`Someone else moved ${row.requestNumber} while you were choosing a reason. Nothing was saved.`);
  }, [draft, rows, state, savingDraft]);

  if (error && !state) return <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-800" role="alert">{error}</p>;
  if (!state) return <p className="text-sm text-gray-600" role="status">Loading…</p>;

  // A read-only Preview shows the meeting without controls (the route refuses its POSTs).
  const isDriver = state.isDriver && !state.readOnly;
  const clearPending = (requestId) => setPending((p) => { const next = { ...p }; delete next[requestId]; return next; });
  const move = async (row, to, reason, notes) => {
    const isDraft = draft?.requestId === row.requestId;
    // `from` is the band the server had when the move began, never the band shown while a reason is chosen,
    // so the server refuses the move if someone else moved the proposal meanwhile.
    const from = isDraft ? draft.from : rows.find((r) => r.requestId === row.requestId)?.band || row.band;
    if (isDraft) setSavingDraft(row.requestId);
    setPending((p) => ({ ...p, [row.requestId]: to }));
    const ok = await post({ action: 'move', requestId: row.requestId, from, to, reason, notes });
    if (isDraft) setSavingDraft(null);
    // A failed reason save keeps the card waiting Below with its picker, to retry or cancel.
    if (ok || !isDraft) clearPending(row.requestId);
    if (ok && isDraft) setDraft(null);
  };
  // A card headed Below the line waits there, with the reason picker open, until saved or cancelled.
  const pickReason = (row) => {
    const from = rows.find((r) => r.requestId === row.requestId)?.band || row.band;
    setPending((p) => ({ ...p, [row.requestId]: 'below' }));
    setDraft({ requestId: row.requestId, from });
  };
  const cancelPick = () => { if (picking) clearPending(picking); setDraft(null); };
  // No new move while one is saving or a reason is being chosen.
  // Nor while the close panel is open: it confirms the list frozen when it opened.
  const locked = busy || closing || picking !== null || Object.keys(pending).length > 0;
  const onDragStart = ({ draggableId }) => {
    const band = shown.find((r) => r.requestId === draggableId)?.band || null;
    dragStart.current = { band };
    setDragFrom(band);
  };
  const onDragEnd = (result) => {
    const startBand = dragStart.current?.band;
    dragStart.current = null;
    setDragFrom(null);
    // A refresh landed during the drag: the drop was judged on old state, so it is ignored.
    if (reloadAfterDrag.current) {
      reloadAfterDrag.current = false;
      load();
      if (result.destination) setActionError('The meeting changed while you were dragging. Nothing was moved; try again.');
      return;
    }
    const target = isDriver && !locked ? dropMove(result, startBand, shown) : null;
    if (!target) return;
    if (target.to === 'below') pickReason(target.row);
    else move(target.row, target.to);
  };
  const renderRow = (row, handleProps) => (
    <Row row={row} isDriver={isDriver} reasonLabel={reasonLabel} busy={locked} handleProps={handleProps}
      picking={picking === row.requestId}
      onMove={(r, to) => move(r, to)}
      onPick={pickReason}
      pickerProps={{ reasons: state.reasons, notesMaxLength: state.notesMaxLength, busy: busy || savingDraft !== null,
        onCancel: cancelPick,
        onSave: (reason, notes) => move(row, 'below', reason, notes) }} />
  );
  const noProposals = <p className="mt-2 text-sm text-gray-600">No proposals.</p>;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3">
        <p className="text-sm text-gray-800">
          {state.driver ? <>Driving: <span className="font-semibold">{state.driver.name || 'Unknown'}</span>{isDriver ? ' (you)' : ''}</> : 'No one is driving.'}
        </p>
        {!isDriver && !state.readOnly && <button type="button" className={SECONDARY} disabled={busy} onClick={() => post({ action: 'take-over' })}>{state.driver ? 'Take over' : 'Start driving'}</button>}
        {state.readOnly && <p className="text-sm text-gray-600">Read-only preview.</p>}
        <label className="ml-auto flex items-center gap-2 text-sm text-gray-700">
          Group by
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm">
            <option value="primaryField">Primary field</option>
            <option value="leadPd">Lead PD</option>
            <option value="requestNumber">None (request number order)</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" className="rounded border-gray-300" checked={bubbleAndBelow} onChange={(e) => setBubbleAndBelow(e.target.checked)} />
          Bubble and Below only
        </label>
        {testCount > 0 && (
          // Frozen while a move saves, a reason is open or Close is open, so the list Close confirms never changes under it.
          <span className="text-sm text-gray-600">
            <TestRequestsToggle count={testCount} shown={showTestRequests} onChange={setShowTestRequests} disabled={locked} />
          </span>
        )}
        {isDriver && !closing && <button type="button" className={PRIMARY} disabled={locked}
          onClick={() => setClosing(true)}>{showTestRequests && rehearsable ? 'Rehearse the close' : 'Close this meeting'}</button>}
      </div>
      {error && <p className="mb-3 text-sm text-amber-800" role="status">{error} Showing the last loaded state.</p>}
      {actionError && <p className="mb-3 text-sm text-red-700" role="alert">{actionError}</p>}
      {/* Stays mounted for whoever started it, so a take-over cannot hide the results. */}
      {closing && (
        // All rows, not only the visible ones: the scope filter picks the list, and a hidden
        // row neither close may mark is still counted as left out.
        <CloseFlow rows={rows} cycleCode={cycleCode} reasonLabel={reasonLabel} isDriver={isDriver}
          rehearsal={showTestRequests && rehearsable}
          onDone={(dismiss) => { if (dismiss) setClosing(false); load(); }} />
      )}
      <DragDropContext onDragStart={onDragStart} onDragEnd={onDragEnd}>
      {BANDS.filter((b) => !bubbleAndBelow || b.key !== 'above').map((band) => {
        const bandRows = byBand[band.key];
        const ordinary = bandRows.filter((r) => r.countsAsOrdinary !== false).length;
        const collapsed = band.key === 'above' && !aboveOpen;
        return (
          <section key={band.key} className="mb-6 rounded-xl border border-gray-200 bg-white p-4" aria-label={band.label}>
            <header>
              <h2 className="flex items-center gap-2 text-lg font-semibold text-gray-900">
                {band.key === 'above' && (
                  <button type="button" onClick={() => setAboveOpen(!aboveOpen)} aria-expanded={aboveOpen}
                    aria-label={aboveOpen ? 'Collapse Above the line' : 'Expand Above the line'} className="text-gray-600 hover:text-gray-900">
                    {aboveOpen ? <ChevronDown className="h-5 w-5" aria-hidden /> : <ChevronRight className="h-5 w-5" aria-hidden />}
                  </button>
                )}
                {band.label} <span className="tabular-nums text-gray-600">({ordinary})</span>
              </h2>
              <p className="mt-0.5 text-sm text-gray-600">{band.hint}</p>
              <Breakdown rows={bandRows} />
            </header>
            {collapsed && isDriver && (
              <div className="mt-3">
                <CardList droppableId={`${band.key}|`} rows={[]} isDriver busy={locked} dragFrom={dragFrom} reduced={reduced} renderRow={renderRow}
                  empty={<p className="rounded-lg border border-dashed border-gray-300 px-3 py-2 text-sm text-gray-600">Drop a card here to move it Above the line.</p>} />
              </div>
            )}
            {!collapsed && groupRows(bandRows, groupBy).map(([group, groupRowsList]) => (
              <div key={group} className="mt-3">
                {group && <h3 className="mb-2 text-sm font-semibold text-gray-700">{group}</h3>}
                <CardList droppableId={`${band.key}|${group}`} rows={groupRowsList} isDriver={isDriver} busy={locked}
                  dragFrom={dragFrom} reduced={reduced} renderRow={renderRow} empty={null} />
              </div>
            ))}
            {!collapsed && bandRows.length === 0 && (isDriver
              ? <div className="mt-3"><CardList droppableId={`${band.key}|`} rows={[]} isDriver busy={locked} dragFrom={dragFrom} reduced={reduced}
                  renderRow={renderRow} empty={<p className="px-3 py-2 text-sm text-gray-600">No proposals. Drop a card here.</p>} /></div>
              : noProposals)}
          </section>
        );
      })}
      </DragDropContext>
    </div>
  );
}
