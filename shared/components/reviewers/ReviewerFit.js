import { useEffect, useRef, useState } from 'react';
import { requestJson } from '../../utils/api-request';

const endpoint = '/api/reviewer-finder/scientific-evidence';
const link = 'text-blue-800 underline disabled:opacity-50';
const primary = 'rounded bg-blue-800 px-3 py-1.5 text-white disabled:opacity-50';
const tone = {
  Strong: 'bg-emerald-100 text-emerald-900',
  Supporting: 'bg-blue-100 text-blue-900',
  'Insufficient evidence': 'bg-amber-100 text-amber-900',
  'No match': 'bg-gray-100 text-gray-800',
};

export default function ReviewerFit({ target, disabled }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null);
  const running = useRef(null);
  useEffect(() => () => running.current?.abort(), []);

  async function load(change) {
    if (running.current || (change && disabled)) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setBusy(true);
    setError('');
    const query = { ...target, view: 'fit' };
    try {
      if (change) {
        await requestJson(endpoint, { method: 'POST', signal, body: {
          ...query, ...change, expectedRevision: state.revision, inputHash: state.inputHash,
        } });
      }
      const next = await requestJson(endpoint + '?' + new URLSearchParams(query), { signal });
      if (!signal.aborted) {
        setState(next);
        setEdit(null);
      }
    } catch (err) {
      if (signal.aborted) return;
      setState(null);
      setEdit(null);
      setError(err.status === 422 ? 'Assessment failed validation. No ratings were saved.'
        : err.status === 409 ? 'The reviewer, evidence or assessment changed. Reload to compare.'
        : err.status === 403 ? 'Fit assessment unavailable for this reviewer or account.'
          : 'Assessment unavailable. Reload to check the saved result.');
    } finally {
      if (!signal.aborted) {
        running.current = null;
        setBusy(false);
      }
    }
  }

  function saveEdit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const reason = form.get('reason').trim();
    const fit = form.get('fit');
    const citations = form.getAll('citation');
    if (!reason) return setError('Give a reason for the change.');
    if (fit && fit !== 'Insufficient evidence' && !citations.length) {
      return setError('Select at least one confirmed paper for this rating.');
    }
    load({ ...edit, reason, fit, citations });
  }

  const readOnly = disabled || !state?.canEdit;
  const locked = busy || readOnly;
  const reviewing = !!state?.priorCells?.length;
  return <section className="space-y-2 border-t pt-3" aria-label="Specialty fit" aria-busy={busy}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>Specialty fit</strong>
      <button type="button" className={link} disabled={busy} onClick={() => load()}>
        {state || error ? 'Reload fit' : 'Review frozen example'}
      </button>
    </div>
    {busy && <p role="status">Checking saved evidence…</p>}
    {error && <p role="alert">{error}</p>}
    {state && <>
      <p className="rounded bg-slate-100 p-2">Offline rehearsal · Fictional proposal and hand-rated examples. No model ran.</p>
      <h5 className="font-semibold">{state.proposal.title}</h5>
      <p>{state.proposal.excerpt}</p>
      {state.stale && <p role="alert"> {reviewing ? 'Reviewer record changed. Review the previous ratings below before reusing PD edits.'
        : 'Inputs changed. Previous ratings and PD edits are archived. Reassess before using them.'}</p>}
      {!state.packet && <p role="alert">The confirmed papers do not match this frozen example. No rating is available.</p>}
      {state.proposal.areas.map(area => {
        const cell = (reviewing ? state.priorCells : state.cells).find(c => c.role === area.role);
        const fit = cell?.override?.fit || cell?.fit;
        return <article key={area.role} className="space-y-1 rounded border p-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <strong>{area.label}</strong>
            {fit && <span className={'rounded px-2 py-1 font-medium ' + tone[fit]}>
              {reviewing && 'Previous · '}{fit}{fit === 'Strong' && ' · Direct'}{cell.override && ' · PD edit'}
            </span>}
          </div>
          <p className="text-gray-600">{area.priority} · {area.question}</p>
          {cell ? <>
            {cell.override && <>
              <p>PD rationale · {cell.override.reason}</p>
              {cell.override.citations.map(id => <p key={id}>PD evidence · {state.packet.find(w => w.id === id).title}</p>)}
            </>}
            <p>{cell.override && <strong>Original · {cell.fit} · </strong>}{cell.reason}</p>
            {cell.citations.map(id => {
              const work = state.packet.find(p => p.id === id);
              return <details key={id}>
                <summary className="cursor-pointer text-blue-800">{work.title} ({work.year})</summary>
                <p>{work.authors.join(', ')} · {id} · revision {work.revision}</p>
                <p>{work.summary}</p>
              </details>;
            })}
          </> : state.confirmed && state.packet && <p>Not assessed</p>}
          {!readOnly && !reviewing && state.confirmed && state.packet && !edit && <div className="flex flex-wrap gap-3">
            <button type="button" className={link} disabled={busy} onClick={() => load({ action: 'assess', roles: [area.role] })}>
              {cell ? 'Reassess' : 'Assess'} {area.label}
            </button>
            {cell && <button type="button" className={link} disabled={busy}
              onClick={() => setEdit({ action: 'override', role: area.role })}>Edit fit</button>}
            {cell?.override && <button type="button" className={link} disabled={busy}
              onClick={() => setEdit({ action: 'reset', role: area.role })}>Reset to original</button>}
          </div>}
          {!readOnly && edit?.role === area.role && <form className="space-y-2" onSubmit={saveEdit}>
            {edit.action === 'override' && <label>PD rating
              <select name="fit" className="ml-2 rounded border p-1" defaultValue={fit}>
                {state.labels.map(label => <option key={label}>{label}</option>)}
              </select>
            </label>}
            {edit.action === 'override' && <fieldset>
              <legend>Select supporting papers unless evidence is insufficient</legend>
              {state.packet.map(work => <label className="block" key={work.id}>
                <input type="checkbox" name="citation" value={work.id}
                  defaultChecked={(cell.override?.citations || cell.citations).includes(work.id)} /> {work.title}
              </label>)}
            </fieldset>}
            <label className="block">Reason for {edit.action === 'reset' ? 'reset' : 'change'}
              <textarea name="reason" required maxLength={500} className="block w-full rounded border p-2" />
            </label>
            <button className={primary} disabled={locked}>{edit.action === 'reset' ? 'Confirm reset' : 'Save PD rating'}</button>
            <button type="button" className={link + ' ml-3'} disabled={busy} onClick={() => { setEdit(null); setError(''); }}>Cancel</button>
          </form>}
        </article>;
      })}
      {!readOnly && !edit && (!state.confirmed
        ? <button type="button" className={primary} disabled={locked} onClick={() => load({ action: 'confirm' })}>Confirm specialties</button>
        : state.packet && <button type="button" className={primary} disabled={locked}
          onClick={() => load({ action: 'assess', reviewPrior: reviewing, roles: state.proposal.areas.map(a => a.role) })}>{reviewing ? 'Reassess all and retain reviewed PD edits' : 'Assess all specialties'}</button>)}
      {state.recordedAt && <p className="text-xs text-gray-600">Revision {state.revision} · {new Date(state.recordedAt).toLocaleString()} · {state.receipt.version}</p>}
    </>}
  </section>;
}
