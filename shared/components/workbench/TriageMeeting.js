/**
 * J27 triage meeting screen, slice 2a (docs/plans/J27_TRIAGE_MEETING_SCREEN_PLAN_2026-12-02.md).
 * Three bands, one driver, ↑/↓ moves, and the early-meeting close
 * (Below the line → Not Scored with its reason). Polls about every 5 seconds.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ArrowUp, ArrowDown } from 'lucide-react';
import TestRequestBadge from '../TestRequestBadge';
import { requestEnvelope } from '../../utils/api-request';

const API = '/api/workbench/triage-meeting';
const POLL_MS = 5000;
const FULL_REFRESH_MS = 60000;
export const BANDS = [
  { key: 'above', label: 'Above the line' },
  { key: 'bubble', label: 'Bubble' },
  { key: 'below', label: 'Below the line' },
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

/** Rows grouped by a key, groups in name order. */
export function groupRows(rows, key) {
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
        <select value={reason} onChange={(e) => setReason(e.target.value === '' ? '' : Number(e.target.value))}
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

function Row({ row, isDriver, reasonLabel, picking, onMove, onPick, pickerProps }) {
  const index = BANDS.findIndex((b) => b.key === row.band);
  const up = index > 0 ? BANDS[index - 1].key : null;
  const down = index < BANDS.length - 1 ? BANDS[index + 1].key : null;
  return (
    <li className="border-b border-gray-100 py-2 last:border-b-0">
      <div className="flex items-start gap-3">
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
          <div className="flex shrink-0 gap-1">
            <button type="button" className={SECONDARY} disabled={!up} aria-label={up ? `Move ${row.requestNumber} up` : undefined}
              onClick={() => onMove(row, up)}><ArrowUp className="h-4 w-4" aria-hidden /></button>
            <button type="button" className={SECONDARY} disabled={!down} aria-label={down ? `Move ${row.requestNumber} down` : undefined}
              onClick={() => (down === 'below' ? onPick(row) : onMove(row, down))}><ArrowDown className="h-4 w-4" aria-hidden /></button>
          </div>
        )}
      </div>
      {picking && row.band === 'bubble' && <ReasonPicker {...pickerProps}
        initialReason={row.recommendedReason} initialNotes={row.recommendedNotes} />}
    </li>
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

function CloseFlow({ rows, cycleCode, reasonLabel, onDone, isDriver }) {
  const [phase, setPhase] = useState('confirm');
  const [results, setResults] = useState([]);
  const [error, setError] = useState(null);
  // Frozen when the panel opens: the list shown is exactly the list confirmed.
  const [below] = useState(() => rows.filter((r) => r.band === 'below'));
  const scored = below.filter((r) => r.scored);

  // What the driver confirmed: the server skips any proposal whose disposition changed since.
  const confirmed = below.map((r) => ({ requestId: r.requestId, key: r.closeKey }));
  const run = async () => {
    setPhase('running');
    setError(null);
    setResults([]);
    let runId;
    for (let i = 0; i < 200; i += 1) {
      const envelope = await requestEnvelope(API, { method: 'POST', body: { action: 'close-batch', cycleCode, confirmed, ...(runId ? { runId } : {}) } })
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
    <section className="mb-6 rounded-xl border border-gray-300 bg-white p-5" aria-label="Close this meeting">
      <h2 className="text-lg font-semibold text-gray-900">Close this meeting</h2>
      {phase === 'confirm' && (
        <>
          <p className="mt-2 text-sm text-gray-700">
            {below.length} proposal{below.length === 1 ? '' : 's'} Below the line will be marked Not Scored with the reasons shown.
            Proposals already Not Scored are left unchanged.
          </p>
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
  const [picking, setPicking] = useState(null);
  const [closing, setClosing] = useState(false);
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
    if (!envelope.ok) { setError(envelope.error?.message || 'The meeting could not be loaded.'); return; }
    setError(null);
    versionRef.current = envelope.data.version;
    setState(envelope.data);
  }, [cycleCode]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let last = Date.now();
    let cancelled = false;
    const timer = setInterval(async () => {
      // Polls never start a full load while one is in flight, so a slow read can finish.
      if (document.hidden || loading.current) return;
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
  const byBand = useMemo(() => Object.fromEntries(BANDS.map((b) => [b.key, rows.filter((r) => r.band === b.key)])), [rows]);

  if (error && !state) return <p className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-800" role="alert">{error}</p>;
  if (!state) return <p className="text-sm text-gray-600" role="status">Loading…</p>;

  // A read-only Preview shows the meeting without controls (the route refuses its POSTs).
  const isDriver = state.isDriver && !state.readOnly;
  const move = (row, to, reason, notes) => post({ action: 'move', requestId: row.requestId, from: row.band, to, reason, notes })
    .then((ok) => { if (ok) setPicking(null); });

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3">
        <p className="text-sm text-gray-800">
          {state.driver ? <>Driving: <span className="font-semibold">{state.driver.name || 'Unknown'}</span>{isDriver ? ' (you)' : ''}</> : 'No one is driving.'}
        </p>
        {!isDriver && !state.readOnly && <button type="button" className={SECONDARY} disabled={busy} onClick={() => post({ action: 'take-over' })}>Take over</button>}
        {state.readOnly && <p className="text-sm text-gray-600">Read-only preview.</p>}
        <label className="ml-auto flex items-center gap-2 text-sm text-gray-700">
          Group by
          <select value={groupBy} onChange={(e) => setGroupBy(e.target.value)} className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm">
            <option value="primaryField">Primary field</option>
            <option value="leadPd">Lead PD</option>
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" className="rounded border-gray-300" checked={bubbleAndBelow} onChange={(e) => setBubbleAndBelow(e.target.checked)} />
          Bubble and Below only
        </label>
        {isDriver && !closing && <button type="button" className={PRIMARY} onClick={() => setClosing(true)}>Close this meeting</button>}
      </div>
      {error && <p className="mb-3 text-sm text-amber-800" role="status">{error} Showing the last loaded state.</p>}
      {actionError && <p className="mb-3 text-sm text-red-700" role="alert">{actionError}</p>}
      {/* Stays mounted for whoever started it, so a take-over cannot hide the results. */}
      {closing && (
        <CloseFlow rows={rows} cycleCode={cycleCode} reasonLabel={reasonLabel} isDriver={isDriver}
          onDone={(dismiss) => { if (dismiss) setClosing(false); load(); }} />
      )}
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
              <Breakdown rows={bandRows} />
            </header>
            {!collapsed && groupRows(bandRows, groupBy).map(([group, groupRowsList]) => (
              <div key={group} className="mt-3">
                <h3 className="text-sm font-semibold text-gray-700">{group}</h3>
                <ul>
                  {groupRowsList.map((row) => (
                    <Row key={row.requestId} row={row} isDriver={isDriver} reasonLabel={reasonLabel}
                      picking={picking === row.requestId}
                      onMove={(r, to) => move(r, to)}
                      onPick={(r) => setPicking(r.requestId)}
                      pickerProps={{ reasons: state.reasons, notesMaxLength: state.notesMaxLength, busy,
                        onCancel: () => setPicking(null),
                        onSave: (reason, notes) => move(row, 'below', reason, notes) }} />
                  ))}
                </ul>
              </div>
            ))}
            {!collapsed && bandRows.length === 0 && <p className="mt-2 text-sm text-gray-600">No proposals.</p>}
          </section>
        );
      })}
    </div>
  );
}
