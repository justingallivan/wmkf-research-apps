/**
 * J27 triage meeting screen (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md;
 * slice 2b close: docs/plans/J27_TRIAGE_SLICE_2B_BUILD_PLAN_2026-12-07.md).
 * Three bands, one driver, and the close: ordinary (Below the line → Not Scored
 * with its reason), about-50 (also Above the line → Scored) or final (Scored Above →
 * Recommended Invite with an integrity screen, Scored Below → Recommended Do Not
 * Invite with its reason, never-Scored Below → Not Scored), resumable. The driver moves a proposal by sliding its card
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
import StaffText from './StaffText';
import { PdNotesEditor } from './PdNotesEditor';
import { isDirty, usePdNotesStore } from '../../utils/usePdNotesStore';

const API = '/api/workbench/triage-meeting';
const POLL_MS = 5000;
const FULL_REFRESH_MS = 60000;
export const BANDS = [
  { key: 'above', label: 'Above the line', hint: 'Staying in. The Semifinal close marks these Scored; a Triage close leaves them as they are.' },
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
        onClick={() => onSave(Number(reason), isOther ? notes : undefined)}>Save reason</button>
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

/**
 * A card's PD Notes (owner, 2026-12-09): closed by default behind a caret, and
 * editable by anyone on the screen. The entry lives in the meeting's store, so a
 * move, a regroup or a poll that remounts the card keeps the draft and its base.
 */
function CardPdNotes({ row, store, readOnly }) {
  const entry = store.entries[row.requestId];
  const open = Boolean(entry?.open);
  const labelId = `pd-notes-${row.requestId}`;
  return (
    <div className="mt-1">
      <button type="button" id={labelId} aria-expanded={open}
        onClick={() => (open ? store.close(row.requestId) : store.open(row.requestId, row.requestNumber))}
        className="inline-flex items-center gap-1 rounded text-xs font-semibold text-gray-700 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500">
        {open ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
        PD Notes
        {!open && isDirty(entry) && <span className="ml-1 rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">Unsaved notes</span>}
      </button>
      {open && (
        <div className="mt-2">
          <PdNotesEditor entry={entry} store={store} readOnly={readOnly} labelId={labelId} />
        </div>
      )}
    </div>
  );
}

function Row({ row, isDriver, reasonLabel, picking, onMove, onPick, pickerProps, handleProps, busy, pdNotes = null }) {
  return (
    <>
      <div className="flex items-start gap-3">
        {isDriver && (
          <span {...handleProps} aria-label={`Move ${row.requestNumber}, now ${BANDS.find((b) => b.key === row.band)?.label}`}
            className={`-ml-1 inline-flex h-8 w-6 shrink-0 ${busy ? 'cursor-not-allowed opacity-50' : 'cursor-grab'} items-center justify-center rounded text-gray-400 hover:text-gray-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-gray-600`}>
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
      {pdNotes && <CardPdNotes row={row} store={pdNotes.store} readOnly={pdNotes.readOnly} />}
    </>
  );
}

const CARD = 'rounded-lg border border-gray-200 bg-white px-3 py-2';

/**
 * One droppable list of cards. Without a driver it is a plain list, so
 * viewers get no drag handles or focus stops.
 */
function CardList({ droppableId, rows, isDriver, busy, waiting = {}, dragFrom, reduced, renderRow, empty }) {
  if (!isDriver) {
    return rows.length ? <ul className="space-y-2">{rows.map((row) => <li key={row.requestId} className={CARD}>{renderRow(row, null)}</li>)}</ul> : empty;
  }
  return (
    <Droppable droppableId={droppableId} isDropDisabled={dragFrom === bandOfDroppable(droppableId)}>
      {(drop, dropState) => (
        <ul ref={drop.innerRef} {...drop.droppableProps}
          className={`min-h-[2.5rem] space-y-2 rounded-lg ${dropState.isDraggingOver ? 'bg-gray-100 ring-2 ring-gray-400' : ''}`}>
          {rows.map((row, index) => (
            <Draggable key={row.requestId} draggableId={row.requestId} index={index} isDragDisabled={busy || Object.hasOwn(waiting, row.requestId)}>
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

/**
 * What a close will do with the rows shown, mirroring the server's plan
 * (triage-meeting-service planClose): the server starts only if its own plan
 * matches the list confirmed here.
 */
/** Whether a close of this kind would act on a row in its band, if the row were in scope. */
function wouldClose(r, kind) {
  return r.band === 'below' || (kind === 'about-50' && r.band === 'above');
}

export function planCloseRows(rows, kind, scope, { screeningOn = true } = {}) {
  const inScope = rows.filter((r) => r.closeScope === scope);
  if (kind === 'final') return planFinalRows(rows, inScope, screeningOn);
  const notScored = inScope.filter((r) => r.band === 'below' && !r.scored);
  const scoredNow = kind === 'about-50' ? inScope.filter((r) => r.band === 'above' && !r.scored && !r.noRecommendation) : [];
  const blockers = [
    ...(kind === 'about-50' ? inScope.filter((r) => r.band === 'above' && r.noRecommendation) : []),
    ...notScored.filter((r) => r.reason === null || r.reason === undefined),
  ];
  const blockerIds = new Set(blockers.map((r) => r.requestId));
  const writes = [...notScored, ...scoredNow].filter((r) => !blockerIds.has(r.requestId));
  return {
    notScored: notScored.filter((r) => !blockerIds.has(r.requestId)),
    scoredNow,
    blockers,
    // Scored Below the line is decided at the final meeting (Q1); Scored Above needs nothing.
    leftScored: inScope.filter((r) => !blockerIds.has(r.requestId) && r.scored && (r.band === 'below' || (kind === 'about-50' && r.band === 'above'))),
    // Rows neither close may mark: rows carrying a test badge whose test markers are
    // inconsistent (the server's anomalies, e.g. a test request made by hand with no
    // Factory run) are named as such; the rest could not be classified.
    handMadeTests: rows.filter((r) => !r.closeScope && r.isTestRequest === true && wouldClose(r, kind)).length,
    unclassified: rows.filter((r) => !r.closeScope && r.isTestRequest !== true && wouldClose(r, kind)).length,
    confirmed: writes.map((r) => ({ requestId: r.requestId, key: r.closeKey })),
  };
}

/**
 * The final close (server: planClose with kind 'final' and finalScreenBlockers).
 * Every proposal in scope must be decided: an empty Bubble, a lead PD
 * recommendation on each, and everything Above the line Scored. Whether each
 * Recommended Invite can be screened is checked by the server when it starts.
 */
function planFinalRows(rows, inScope, screeningOn) {
  const why = new Map();
  for (const r of inScope) {
    if (r.band === 'bubble') why.set(r.requestId, 'in the Bubble');
    else if (r.noRecommendation) why.set(r.requestId, 'no recommendation');
    else if (r.band === 'above' && !r.scored) why.set(r.requestId, 'Above the line but not Scored');
    else if (r.band === 'below' && (r.reason === null || r.reason === undefined)) why.set(r.requestId, 'no triage reason');
  }
  const open = inScope.filter((r) => !why.has(r.requestId));
  const chairsYes = open.filter((r) => r.band === 'above');
  const chairsNo = open.filter((r) => r.band === 'below' && r.scored);
  const notScored = open.filter((r) => r.band === 'below' && !r.scored);
  return {
    notScored,
    scoredNow: [],
    chairsYes,
    chairsNo,
    blockers: inScope.filter((r) => why.has(r.requestId)).map((r) => ({ ...r, why: why.get(r.requestId) })),
    screeningOff: chairsYes.length > 0 && !screeningOn,
    leftScored: [],
    unclassified: rows.filter((r) => !r.closeScope).length,
    confirmed: [...chairsYes, ...chairsNo, ...notScored].map((r) => ({ requestId: r.requestId, key: r.closeKey })),
  };
}

// Meeting names (owner, 2026-12-09); the keys stay the server's close kinds.
/**
 * The start button says what one click writes, with counts (owner, 2026-12-09):
 * "Close: mark 12 Scored and 4 Not Scored". Groups with nothing to mark are left out.
 */
export function startLabel(kind, plan) {
  const groups = kind === 'final'
    ? [[plan.chairsYes, 'Recommended Invite'], [plan.chairsNo, 'Recommended Do Not Invite'], [plan.notScored, 'Not Scored']]
    : kind === 'about-50' ? [[plan.scoredNow, 'Scored'], [plan.notScored, 'Not Scored']] : [[plan.notScored, 'Not Scored']];
  const parts = groups.filter(([rows]) => rows?.length > 0).map(([rows, label]) => `${rows.length} ${label}`);
  if (!parts.length) return 'Close: nothing to mark';
  return `Close: mark ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}`;
}

const KIND_LABEL = { ordinary: 'Triage', 'about-50': 'Semifinal', final: 'Final' };
const SCREEN_PROBLEM = new Set(['unconfirmed', 'not-started']);

function CloseFlow({ rows, cycleCode, reasonLabel, onDone, isDriver, rehearsal = false, resumeRun = null, openRuns = [], screeningOn = false }) {
  const [phase, setPhase] = useState(resumeRun ? 'resume' : 'confirm');
  const [outcomes, setOutcomes] = useState([]);
  const [remaining, setRemaining] = useState(resumeRun ? resumeRun.remaining : null);
  const [finished, setFinished] = useState(false);
  const [undecided, setUndecided] = useState();
  const [error, setError] = useState(null);
  // No kind is preselected: an about-50 or final close by mistake marks proposals (owner, 2026-12-09).
  const [kind, setKind] = useState(resumeRun ? resumeRun.kind : null);
  // Frozen when the panel opens: the list shown is exactly the list confirmed.
  // A rehearsal lists only test requests and a real close only ordinary proposals;
  // the server enforces the same scope on every write and on the stored bands.
  const [scope] = useState(() => (resumeRun ? resumeRun.scope : rehearsal ? 'rehearsal' : 'real'));
  const [snapshot] = useState(() => rows);
  // Eligibility is the server's classification (row.closeScope), not the TEST badge.
  const plan = useMemo(() => planCloseRows(snapshot, kind, scope, { screeningOn }), [snapshot, kind, scope, screeningOn]);
  // A new close replaces only an unfinished close in its own scope.
  const [replacesRunId] = useState(() => openRuns.find((r) => r.scope === scope)?.runId ?? null);

  const runningRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const run = async () => {
    if (runningRef.current || !mountedRef.current) return;
    runningRef.current = true;
    const fallbackMessage = 'The close stopped. Resume it from the meeting screen.';
    try {
      setPhase('running');
      setError(null);
      let runId = resumeRun?.runId;
      for (let i = 0; i < 200; i += 1) {
        const body = runId
          ? { action: 'close-run', cycleCode, runId }
          : { action: 'close-run', cycleCode, kind, scope, replacesRunId, confirmed: plan.confirmed };
        const envelope = await requestEnvelope(API, { method: 'POST', body, fallbackMessage })
          .catch(() => ({ ok: false, error: { message: fallbackMessage } }));
        if (!mountedRef.current) return;
        if (!envelope.ok) {
          setError(envelope.error?.message || fallbackMessage);
          setPhase('stopped');
          onDone();
          return;
        }
        const data = envelope.data;
        runId = data.runId;
        setOutcomes(data.outcomes || []);
        setRemaining(data.remaining);
        if (data.stopped) {
          const number = data.uncertainNumber || (data.uncertain && (snapshot.find((r) => r.requestId === data.uncertain)?.requestNumber || data.uncertain));
          setError(number ? `${data.stopped} Proposal: ${number}.` : data.stopped);
          setPhase('stopped');
          onDone();
          return;
        }
        if (data.finished) {
          setFinished(true);
          setUndecided(data.undecided);
          setPhase('done');
          onDone();
          return;
        }
      }
      setError('The close did not finish. Resume it from the meeting screen.');
      setPhase('stopped');
      onDone();
    } finally {
      runningRef.current = false;
    }
  };

  const failed = outcomes.filter((o) => o.result === 'failed');
  // A Recommended Invite whose screen did not start or confirm is a problem, not a clean close.
  const screenProblems = outcomes.filter((o) => o.result === 'confirmed' && SCREEN_PROBLEM.has(o.screen));
  const blocked = !kind || plan.blockers.length > 0 || Boolean(plan.screeningOff);
  const confirmedBy = (target) => outcomes.filter((o) => o.result === 'confirmed' && o.target === target).length;
  const list = (items, render) => (
    <ul className="mt-1 max-h-48 overflow-auto text-sm text-gray-700">
      {items.map((r) => <li key={r.requestId}>{render(r)}</li>)}
    </ul>
  );
  // A close of test requests only is called a test close (owner, 2026-12-09; the scope key stays 'rehearsal').
  const heading = scope === 'rehearsal' ? 'Close test requests' : 'Close this meeting';
  return (
    <section className="mb-6 rounded-xl border border-gray-300 bg-white p-5" aria-label={heading}>
      <h2 className="text-lg font-semibold text-gray-900">{heading}</h2>
      {phase === 'resume' && (
        <>
          <p className="mt-2 text-sm text-gray-700">
            An unfinished {KIND_LABEL[resumeRun.kind] ? `${KIND_LABEL[resumeRun.kind]} meeting close` : 'close'}{resumeRun.scope === 'rehearsal' ? ' (test requests only)' : ''}:
            {' '}{resumeRun.remaining} of {resumeRun.total} proposal{resumeRun.total === 1 ? '' : 's'} left. Resuming continues exactly the list that was confirmed.
          </p>
          <div className="mt-4 flex gap-3">
            {isDriver
              ? <button type="button" className={PRIMARY} onClick={run}>Resume the close</button>
              : <p className="text-sm text-gray-700">You are no longer driving.</p>}
            <button type="button" className={SECONDARY} onClick={() => onDone(true)}>Cancel</button>
          </div>
        </>
      )}
      {phase === 'confirm' && (
        <>
          {scope === 'rehearsal' && (
            <p className="mt-2 text-sm font-semibold text-gray-900">
              Only test requests are marked. Real proposals and their bands are left unchanged.
            </p>
          )}
          <fieldset className="mt-3">
            <legend className="text-sm font-semibold text-gray-900">Which meeting is this?</legend>
            {Object.entries(KIND_LABEL).map(([value, label]) => (
              <label key={value} className="mr-4 inline-flex items-center gap-2 text-sm text-gray-700">
                <input type="radio" name="close-kind" value={value} checked={kind === value} onChange={() => setKind(value)} />
                {label}
              </label>
            ))}
          </fieldset>
          {!kind && <p className="mt-2 text-sm text-gray-700">Choose Triage, Semifinal or Final. Nothing is selected for you.</p>}
          {replacesRunId && (
            <p className="mt-2 text-sm text-amber-800">Starting this close replaces the unfinished close and skips its pending proposals. If a proposal is being closed, wait and resume the unfinished close first.</p>
          )}
          {kind === 'final' && (
            <>
              <p className="mt-3 text-sm font-semibold text-gray-900">
                {plan.chairsYes.length} Above the line will be marked Recommended Invite. The integrity screen starts for each.
              </p>
              {list(plan.chairsYes, (r) => `${r.requestNumber} · ${r.title}`)}
              <p className="mt-3 text-sm font-semibold text-gray-900">
                {plan.chairsNo.length} Scored Below the line will be marked Recommended Do Not Invite with the reasons shown.
              </p>
              {list(plan.chairsNo, (r) => `${r.requestNumber} · ${r.title} · ${reasonLabel(r.reason)}${r.reason === OTHER_REASON && r.notes ? `: ${r.notes}` : ''}`)}
            </>
          )}
          {kind && <p className="mt-3 text-sm font-semibold text-gray-900">
            {plan.notScored.length} Below the line {kind === 'final' ? 'that were never Scored ' : ''}will be marked Not Scored with the reasons shown.
          </p>}
          {kind && list(plan.notScored, (r) => `${r.requestNumber} · ${r.title} · ${reasonLabel(r.reason)}${r.reason === OTHER_REASON && r.notes ? `: ${r.notes}` : ''}`)}
          {kind === 'about-50' && (
            <>
              <p className="mt-3 text-sm font-semibold text-gray-900">{plan.scoredNow.length} Above the line will be marked Scored.</p>
              {list(plan.scoredNow, (r) => `${r.requestNumber} · ${r.title}`)}
            </>
          )}
          {kind && plan.leftScored.length > 0 && (
            <p className="mt-3 text-sm text-gray-700">
              Already Scored, left unchanged{kind === 'about-50' ? '' : ' (decided at the final meeting)'}: {plan.leftScored.map((r) => r.requestNumber).join(', ')}
            </p>
          )}
          {kind && kind !== 'final' && <p className="mt-2 text-sm text-gray-700">The Bubble carries over to the next meeting.</p>}
          {kind && plan.handMadeTests > 0 && (
            <p className="mt-2 text-sm text-gray-700">
              {plan.handMadeTests} test request{plan.handMadeTests === 1 ? '' : 's'} {plan.handMadeTests === 1 ? 'is' : 'are'} left out: neither close marks a test request without a matching Test Request Factory run (for example, one made by hand).
            </p>
          )}
          {kind && plan.unclassified > 0 && (
            <p className="mt-2 text-sm text-amber-800">
              {plan.unclassified} proposal{plan.unclassified === 1 ? '' : 's'} {plan.unclassified === 1 ? 'is' : 'are'} left out: whether {plan.unclassified === 1 ? 'it is a test request' : 'they are test requests'} could not be read.
            </p>
          )}
          {kind && plan.screeningOff && (
            <p className="mt-3 text-sm font-semibold text-red-700" role="alert">
              The Final close cannot start: automatic integrity screening is off here, so Recommended Invite cannot be written. Ask an admin to turn it on.
            </p>
          )}
          {kind && plan.blockers.length > 0 && (kind === 'final' ? (
            <p className="mt-3 text-sm font-semibold text-red-700" role="alert">
              The Final close cannot start until every proposal is decided: {plan.blockers.map((r) => `${r.requestNumber} (${r.why})`).join(', ')}.
              {plan.blockers.some((r) => r.why === 'Above the line but not Scored') ? ' Close the Semifinal meeting first to mark those Scored.' : ''}
            </p>
          ) : (
            <p className="mt-3 text-sm font-semibold text-red-700" role="alert">
              The close cannot start. Record a recommendation and reason, or move these proposals: {plan.blockers.map((r) => r.requestNumber).join(', ')}
            </p>
          ))}
          <div className="mt-4 flex gap-3">
            {isDriver
              ? <button type="button" className={PRIMARY} onClick={run} disabled={blocked}>
                {!kind ? 'Choose the meeting first' : startLabel(kind, plan)}
              </button>
              : <p className="text-sm text-gray-700">You are no longer driving.</p>}
            <button type="button" className={SECONDARY} onClick={() => onDone(true)}>Cancel</button>
          </div>
        </>
      )}
      {phase !== 'confirm' && phase !== 'resume' && (
        <div className="mt-2 text-sm text-gray-700" aria-live="polite">
          <p>
            {phase === 'running' ? 'Closing…' : finished ? (failed.length ? 'Closed with failures.' : screenProblems.length ? 'Closed, but some integrity screens need an admin.' : 'Closed.') : 'Stopped.'}{' '}
            {kind === 'final' ? `${confirmedBy('chairs-yes')} marked Recommended Invite, ${confirmedBy('chairs-no')} marked Recommended Do Not Invite, ` : ''}
            {confirmedBy('not-scored')} marked Not Scored,
            {kind === 'about-50' ? ` ${confirmedBy('scored')} marked Scored,` : ''}
            {' '}{outcomes.filter((o) => o.result === 'skipped').length} skipped, {failed.length} failed
            {!finished && remaining ? `, ${remaining} not yet processed` : ''}.
          </p>
          {error && <p className="mt-1 text-red-700" role="alert">{error}</p>}
          {outcomes.filter((o) => o.result !== 'confirmed' || o.message).length > 0 && (
            <ul className="mt-2 list-disc pl-5">
              {outcomes.filter((o) => o.result !== 'confirmed' || o.message).map((o) => (
                <li key={o.requestId}>{o.requestNumber || o.requestId}: {o.message}</li>
              ))}
            </ul>
          )}
          {failed.length > 0 && finished && <p className="mt-2">Failed proposals stay where they are. Close again to retry them.</p>}
          {kind === 'final' && finished && undecided === null && (
            <p className="mt-2 text-amber-800">The close finished, but the remaining proposals could not be checked. Refresh the meeting to see what is still undecided.</p>
          )}
          {kind === 'final' && finished && Array.isArray(undecided) && undecided.length > 0 && (
            <p className="mt-2 text-amber-800">
              Still undecided (joined or changed after this close started): {undecided.map((r) => r.requestNumber || r.requestId).join(', ')}. Run the Final close again for these.
            </p>
          )}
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
  // Cards sent Below the line, waiting for their reasons: requestId → its band on the server then.
  // Several may wait at once and the rest of the board stays movable (owner, 2026-12-09).
  const [drafts, setDrafts] = useState({});
  const waitingCount = Object.keys(drafts).length;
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
  const pdNotes = usePdNotesStore();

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
    if (!state) return;
    const driving = state.isDriver && !state.readOnly;
    const dropped = Object.entries(drafts).filter(([requestId, from]) => {
      if (savingDraft === requestId) return false;
      const row = rows.find((r) => r.requestId === requestId);
      return !(row && driving && row.band === from);
    }).map(([requestId]) => requestId);
    if (!dropped.length) return;
    setDrafts((d) => { const next = { ...d }; for (const id of dropped) delete next[id]; return next; });
    setPending((p) => { const next = { ...p }; for (const id of dropped) delete next[id]; return next; });
    const moved = dropped.map((id) => rows.find((r) => r.requestId === id)).filter(Boolean);
    if (driving && moved.length) setActionError(`Someone else moved ${moved.map((r) => r.requestNumber).join(', ')} while you were choosing a reason. Nothing was saved.`);
  }, [drafts, rows, state, savingDraft]);

  // After each full load: an unsaved PD Notes draft whose request left the meeting is kept for
  // copying; a card only hidden (collapsed, test requests hidden, regrouped) keeps its entry.
  useEffect(() => {
    if (state) pdNotes.reconcile(rows.map((r) => r.requestId));
    // pdNotes changes on every keystroke; only a new full load is a reason to reconcile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, rows]);

  if (error && !state) return <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-800" role="alert">{error}</p>;
  if (!state) return <p className="text-sm text-gray-600" role="status">Loading…</p>;

  // A read-only Preview shows the meeting without controls (the route refuses its POSTs).
  const isDriver = state.isDriver && !state.readOnly;
  const clearPending = (requestId) => setPending((p) => { const next = { ...p }; delete next[requestId]; return next; });
  const move = async (row, to, reason, notes) => {
    const isDraft = Object.hasOwn(drafts, row.requestId);
    // `from` is the band the server had when the move began, never the band shown while a reason is chosen,
    // so the server refuses the move if someone else moved the proposal meanwhile.
    const from = isDraft ? drafts[row.requestId] : rows.find((r) => r.requestId === row.requestId)?.band || row.band;
    if (isDraft) setSavingDraft(row.requestId);
    setPending((p) => ({ ...p, [row.requestId]: to }));
    const ok = await post({ action: 'move', requestId: row.requestId, from, to, reason, notes });
    if (isDraft) setSavingDraft(null);
    // A failed reason save keeps the card waiting Below with its picker, to retry or cancel.
    if (ok || !isDraft) clearPending(row.requestId);
    if (ok && isDraft) setDrafts((d) => { const next = { ...d }; delete next[row.requestId]; return next; });
  };
  // A card headed Below the line waits there, with the reason picker open, until saved or cancelled.
  const pickReason = (row) => {
    const from = rows.find((r) => r.requestId === row.requestId)?.band || row.band;
    setPending((p) => ({ ...p, [row.requestId]: 'below' }));
    setDrafts((d) => ({ ...d, [row.requestId]: from }));
  };
  const cancelPick = (requestId) => {
    clearPending(requestId);
    setDrafts((d) => { const next = { ...d }; delete next[requestId]; return next; });
  };
  // No new move while one is saving, nor while the close panel is open: it confirms the
  // list frozen when it opened. A card waiting for its reason does not lock the board.
  const saving = Object.keys(pending).some((id) => !Object.hasOwn(drafts, id) || savingDraft === id);
  const locked = busy || closing || saving;
  // Close, Resume and the test switch also wait for every open reason to be saved or cancelled.
  const closeLocked = locked || waitingCount > 0;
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
    <Row row={row} isDriver={isDriver} reasonLabel={reasonLabel} busy={locked || Object.hasOwn(drafts, row.requestId)} handleProps={handleProps}
      picking={Object.hasOwn(drafts, row.requestId)}
      onMove={(r, to) => move(r, to)}
      onPick={pickReason}
      pickerProps={{ reasons: state.reasons, notesMaxLength: state.notesMaxLength, busy: busy || savingDraft !== null,
        onCancel: () => cancelPick(row.requestId),
        onSave: (reason, notes) => move(row, 'below', reason, notes) }}
      pdNotes={state.pdNotesReady ? { store: pdNotes, readOnly: Boolean(state.readOnly) } : null} />
  );
  const noProposals = <p className="mt-2 text-sm text-gray-600">No proposals.</p>;
  const departedNotes = Object.values(pdNotes.entries).filter((entry) => entry.departed);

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
            <TestRequestsToggle count={testCount} shown={showTestRequests} onChange={setShowTestRequests} disabled={closeLocked} />
          </span>
        )}
        {isDriver && !closing && (state.openRuns || []).map((open) => (
          <button key={open.runId} type="button" className={SECONDARY} disabled={closeLocked}
            onClick={() => setClosing({ resume: open })}>{open.scope === 'rehearsal' ? 'Resume the test close' : 'Resume the close'}</button>
        ))}
        {isDriver && !closing && <button type="button" className={PRIMARY} disabled={closeLocked}
          onClick={() => setClosing({ resume: null })}>{showTestRequests && rehearsable ? 'Close test requests' : 'Close this meeting'}</button>}
      </div>
      {error && <p className="mb-3 text-sm text-amber-800" role="status">{error} Showing the last loaded state.</p>}
      {actionError && <p className="mb-3 text-sm text-red-700" role="alert">{actionError}</p>}
      {departedNotes.length > 0 && (
        <section aria-labelledby="unsaved-pd-notes" className="mb-3 space-y-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm">
          <h2 id="unsaved-pd-notes" className="font-semibold text-amber-900">Unsaved PD Notes</h2>
          <p className="text-amber-900">These requests left the meeting before their PD Notes were saved. Copy anything you want to keep.</p>
          {departedNotes.map((entry) => (
            <div key={entry.requestId} className="rounded-lg border border-amber-200 bg-white p-2">
              <p className="font-semibold text-gray-900">{entry.requestNumber || entry.requestId}</p>
              <StaffText value={entry.draft} empty="(empty)" />
              <button type="button" className={`${SECONDARY} mt-2`} onClick={() => pdNotes.dismiss(entry.requestId)}>Dismiss</button>
            </div>
          ))}
        </section>
      )}
      {showTestRequests && testCount > 0 && (
        // Showing test requests decides which close the button runs; say so on the board (owner, 2026-12-09).
        <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900" role="status">
          {rehearsable
            ? 'Test mode: test requests are shown, so Close marks only test requests. Real proposals are not changed.'
            : 'Test requests are shown, but none can be closed: Close marks real proposals only.'}
        </p>
      )}
      {isDriver && (locked || waitingCount > 0) && (
        // The board freezes on purpose; say why, so a drag that will not start is not a mystery.
        <p className="mb-3 text-sm text-gray-700" role="status">
          {closing ? 'Moves are paused while the close panel is open. Press Cancel or Done in the panel to move proposals again.'
            : locked ? 'Saving the move…'
              : `${waitingCount} ${waitingCount === 1 ? 'card is' : 'cards are'} waiting Below the line for a reason. Close waits until each is saved or cancelled.`}
        </p>
      )}
      {/* Stays mounted for whoever started it, so a take-over cannot hide the results. */}
      {closing && (
        // All rows, not only the visible ones: the scope filter picks the list, and a hidden
        // row neither close may mark is still counted as left out.
        <CloseFlow rows={rows} cycleCode={cycleCode} reasonLabel={reasonLabel} isDriver={isDriver}
          rehearsal={showTestRequests && rehearsable} resumeRun={closing.resume} openRuns={state.openRuns || []}
          screeningOn={Boolean(state.screeningOn)}
          onDone={(dismiss) => { if (dismiss) setClosing(false); load(); }} />
      )}
      <DragDropContext onDragStart={onDragStart} onDragEnd={onDragEnd}>
      {BANDS.filter((b) => !bubbleAndBelow || b.key !== 'above').map((band) => {
        const bandRows = byBand[band.key];
        const ordinary = bandRows.filter((r) => r.countsAsOrdinary !== false).length;
        // The count is the meeting's real tally; shown test cards are named beside it (owner, 2026-12-08),
        // by the toggle's own predicate. A row of unknown test status is in neither tally.
        const tests = bandRows.filter(isTestRequestRow).length;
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
                {band.label} <span className="tabular-nums text-gray-600">({ordinary}{tests > 0 ? ` + ${tests} test` : ''})</span>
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
                <CardList droppableId={`${band.key}|${group}`} rows={groupRowsList} isDriver={isDriver} busy={locked} waiting={drafts}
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
