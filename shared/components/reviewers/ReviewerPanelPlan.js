import { useEffect, useRef, useState } from 'react';
import { requestJson } from '../../utils/api-request';

const endpoint = '/api/reviewer-finder/scientific-evidence';
const button = 'rounded border border-blue-300 bg-white px-3 py-2 text-blue-900 disabled:opacity-50';
const decisions = ['Undecided', 'Invite now', 'Reserve', 'Not a fit'];

function Counts({ label, counts, names }) {
  const { direct, supporting, pending } = counts;
  return <details>
    <summary className="cursor-pointer py-1">{label} · {direct.length} direct / {supporting.length} supporting
      {!direct.length && (supporting.length ? ' · Supporting only' : ' · Uncovered')}
      {!!pending.length && ' · ' + pending.length + ' pending'}</summary>
    {Object.entries(counts).map(([kind, ids]) => ids.length > 0 && <p key={kind}>{kind} · {names(ids)}</p>)}
  </details>;
}

export default function ReviewerPanelPlan({ target, disabled }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState(0);
  const running = useRef(null);
  useEffect(() => () => running.current?.abort(), []);
  async function load(change) {
    if (running.current || (change && disabled)) return;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError('');
    const query = { ...target, view: 'panel' };
    try {
      if (change) await requestJson(endpoint, { method: 'POST', signal, body: {
        ...query, ...change, expectedRevision: data.revision, inputHash: data.inputHash,
      } });
      const next = await requestJson(endpoint + '?' + new URLSearchParams(query), { signal });
      if (!signal.aborted) setData(next);
    } catch (err) {
      if (signal.aborted) return;
      setData(null);
      setError(err.status === 409 ? 'The plan or reviewer details changed. Reload and compare before editing.'
        : 'Cannot verify the panel. Reload to check the latest saved decisions.');
    } finally {
      running.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  const members = data?.members || [];
  const names = ids => ids.map(id => members.find(m => m.id === id).name).join(', ');
  const areas = data?.areas.filter(a => !role || a.role === role) || [];
  const reserves = members.filter(m => m.rank).length;
  const locked = busy || disabled || !data?.canEdit;
  const order = m => m.rank || (m.decision === 'Invite now' ? 0 : Infinity);
  return <section aria-label="Panel plan" className="w-full min-w-0 space-y-3 [overflow-wrap:anywhere]">
    <button type="button" className={button} disabled={busy} onClick={() => load()}>
      {data || error ? 'Reload panel' : 'Plan panel and reserves'}</button>
    <span role="status" className="ml-2">{busy ? 'Checking panel…' : error || (data && 'Plan revision ' + data.revision)}</span>
    {data && <>
      <p>Planning only. Nothing here sends mail or selects an invitation batch. Reload after responses or evidence changes.</p>
      {data.editedBy && <p>Last edited by {data.editedBy} · {new Date(data.recordedAt).toLocaleString()}</p>}
      {!data.confirmed && <p>Confirm specialties in Scientific evidence to see fit.</p>}
      {members.some(m => m.stage === 'Needs review') && <p role="alert">Incomplete coverage. Check flagged reviewers before relying on totals.</p>}
      {data.dependencies.length > 0 && <p className="text-amber-900">Sole direct coverage across multiple essential areas · {names(data.dependencies)}</p>}
      <label>Compare by specialty <select className={button + ' max-w-full'} value={role} onChange={e => setRole(Number(e.target.value))}>
        <option value={0}>All specialties</option>
        {data.areas.map(a => <option key={a.role} value={a.role}>{a.label}</option>)}
      </select></label>
      <div className="grid gap-2 lg:grid-cols-2">
        {areas.map(a => <article key={a.role} className="min-w-0 rounded-lg bg-slate-100 p-3">
          <strong>{a.label} · {a.priority}</strong><p>{a.question}</p>
          <Counts label="Planned" counts={a.planned} names={names} />
          <Counts label="Confirmed" counts={a.confirmed} names={names} />
          {a.suggestion && <p className="font-semibold text-emerald-800">First direct reserve · {names([a.suggestion])}</p>}
          {!a.planned.direct.length && ['direct', 'supporting'].map(kind => <p key={kind}>
            {kind === 'direct' ? 'Direct' : 'Supporting'} options · {a.alternatives[kind].map(id => {
              const m = members.find(row => row.id === id);
              return m.name + (m.rank ? ' (#' + m.rank + ')' : ' (undecided)');
            }).join(', ') || 'None'}</p>)}
        </article>)}
      </div>
      <p>Planned includes Invite now and Awaiting, plus confirmed reviewers. Confirmed includes Accepted and Completed.</p>
      {[...members].sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name)).map(m =>
        <article key={m.id} className="border-t py-3">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{m.name}</strong><span>{m.stage} · {m.contact}{m.blocker && ' · ' + m.blocker}</span>
            {m.accessIssue && <span className="text-amber-900">Review link · {m.accessIssue}. Acceptance still counts.</span>}
            {m.stage === 'Held' && <span>On hold · excluded from coverage</span>}
            {m.stale && <span>Decision paused · choose again when eligible</span>}
            {m.eligible && <select className={button} aria-label={'Plan for ' + m.name} value={m.stale ? '' : m.decision}
              disabled={locked} aria-busy={busy} onChange={e => load({ id: m.id, decision: e.target.value })}>
              {m.stale && <option disabled value="">Choose again</option>}
              {decisions.map(d => <option key={d}>{d}</option>)}
            </select>}
            {m.rank && <><span>Reserve #{m.rank}</span>{[-1, 1].map(move => {
              const label = move < 0 ? 'Move up' : 'Move down';
              return <button type="button" key={move} className={button} aria-label={label + ' ' + m.name}
                disabled={locked || m.rank + move < 1 || m.rank + move > reserves}
                onClick={() => load({ id: m.id, move })}>{label}</button>;
            })}</>}
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {areas.map(a => {
              const c = m.cells.find(cell => cell.role === a.role);
              return <details key={a.role}><summary className="cursor-pointer">{a.label} · <strong>{c?.effective || 'Pending'}</strong>
                {c?.override && ' · PD override'}</summary>{c?.reason || 'No current assessment.'}</details>;
            })}
          </div>
        </article>)}
    </>}
  </section>;
}
