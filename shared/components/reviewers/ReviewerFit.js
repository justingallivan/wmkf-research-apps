import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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

export default function ReviewerFit({ target, disabled, archive, onBusy, onEditing, onChange, snapshot }) {
  const [loaded, setState] = useState(null);
  const state = loaded && (snapshot || loaded);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, storeEdit] = useState(null);
  const setEdit = value => storeEdit(value && { ...value, inputHash: state.inputHash, expectedRevision: state.revision });
  const staleEdit = edit && (edit.inputHash !== state?.inputHash || edit.expectedRevision !== state?.revision);
  const editing = !!edit;
  useLayoutEffect(() => {
    onEditing?.(editing);
    return () => onEditing?.(false);
  }, [editing, onEditing]);
  const running = useRef(null);
  useEffect(() => () => running.current?.abort(), []);

  async function load(change) {
    if (running.current || (change && disabled)) return;
    const controller = new AbortController();
    const { signal } = controller;
    running.current = controller;
    setBusy(true);
    onBusy?.(true);
    setError('');
    const query = { ...target, view: target.view === 'find' ? 'find-fit' : 'fit' };
    try {
      if (change) {
        await requestJson(endpoint, { method: 'POST', signal, body: {
          ...query, ...change, expectedRevision: state.revision, inputHash: state.inputHash,
        } });
      }
      if (change && !signal.aborted) onChange?.();
      if (snapshot) {
        if (!change && (state || error)) onChange?.();
        setState(snapshot);
        setEdit(null);
        return;
      }
      const next = await requestJson(endpoint + '?' + new URLSearchParams(query), { signal });
      if (!signal.aborted) {
        setState(next);
        setEdit(null);
      }
    } catch (err) {
      if (signal.aborted) return;
      if (edit && change && err.status !== 403 && err.status !== 401) {
        setError(err.status === 409 ? 'The assessment changed. Copy your edits before cancelling and reloading.'
          : 'Save unconfirmed. Your input is still here. Check the assessment before retrying.');
        return;
      }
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
        onBusy?.(false);
      }
    }
  }

  function saveEdit(event) {
    event.preventDefault();
    if (staleEdit) return;
    const form = new FormData(event.currentTarget);
    const reason = form.get('reason').trim();
    const fit = form.get('fit');
    const citations = form.getAll('citation');
    if (!reason) return setError('Give a reason for the change.');
    if (fit && fit !== 'Insufficient evidence' && !citations.length) {
      return setError('Select at least one evidence record for this rating.');
    }
    load({ ...edit, reason, fit, citations });
  }

  const readOnly = disabled || !state?.canEdit;
  const locked = busy || readOnly || !!staleEdit;
  return <section className="space-y-2 border-t pt-3" aria-label="Specialty fit" aria-busy={busy}>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>Specialty fit</strong>
      <button type="button" className={link} disabled={busy || editing} onClick={() => load()}>
        {state || error ? 'Reload fit' : archive ? 'Review D26 assessment' : disabled ? 'View specialty fit' : 'Assess and edit fit'}
      </button>
    </div>
    {busy && <p role="status">Checking saved evidence…</p>}
    {error && <p role="alert">{error}</p>}
    {state && <>
      <p className="rounded bg-slate-100 p-2">{
        archive ? `Historical replay · ${state.receipt.providerReportedModel} · No new model call`
          : state.receipt?.kind === 'manual' ? 'Staff assessment · Confirm authorship before rating. No model ran.'
          : 'Offline rehearsal · Fictional proposal, authored summaries and hand-rated examples. No model ran.'
      }</p>
      <h5 className="font-semibold">{state.proposal.title}</h5>
      <p>{state.proposal.excerpt}</p>
      {archive && <details className="break-all">
        <summary>Archived model receipt</summary>
        <p>Requested · {state.receipt.requestedModel}</p>
        <p>Reported · {state.receipt.providerReportedModel}</p>
        <p>Input · {state.receipt.inputHash}</p>
        <p>Prompt · {state.receipt.promptHash}</p>
        <p>Response · {state.receipt.responseHash}</p>
      </details>}
      {staleEdit && <p role="alert">Assessment changed. <button type="button" className={link} onClick={() => setEdit(null)}>Discard stale edit</button></p>}
      {state.stale && <p role="alert">Scientific inputs changed. Previous ratings are archived. Reassess before using them.</p>}
      {!state.packet && <p role="alert">No eligible evidence packet. Check the publications and author attribution.</p>}
      {state.proposal.areas.map(area => {
        const cell = state.cells.find(c => c.role === area.role);
        const fit = cell?.effective ?? cell?.override?.fit ?? cell?.fit;
        return <article key={area.role} className="space-y-1 rounded border p-2">
          <div className="flex flex-wrap items-center justify-between gap-1">
            <strong>{area.label}</strong>
            {fit && <span className={'rounded px-2 py-1 font-medium ' + tone[fit]}>
              {fit}{fit === 'Strong' && ' · Direct'}{cell.override ? ' · PD edit' : cell.manual && ' · PD rating'}
            </span>}
          </div>
          <p className="text-gray-600">{area.priority} · {area.question}</p>
          {cell ? <>
            {cell.override && <>
              <p>PD rationale · {cell.override.reason}</p>
              {cell.override.citations.map(id => <p key={id}>PD evidence · {state.packet.find(w => w.id === id).title || id}</p>)}
            </>}
            <p>{cell.override && <strong>Original · {cell.fit} · </strong>}{cell.reason}</p>
            {[...new Set([...cell.citations, ...(cell.override?.citations || []),
              ...(archive ? cell.reason.match(/\bE[0-9]+\b/g) || [] : [])])].map(id => {
              const work = state.packet.find(p => p.id === id);
              return <details key={id}>
                <summary className="cursor-pointer text-blue-800">{archive ? work.id + ' · ' + work.summary.slice(0, 72) : work.title + ' (' + work.year + ')'}</summary>
                <p>{cell.citations.includes(id) ? 'Original citation'
                  : cell.override?.citations.includes(id) ? 'PD citation' : 'Mentioned in explanation'}</p>
                <p>{work.summary}</p>
                {archive ? <p className="break-words">{work.source} · {work.date} · {work.sourceId}</p>
                  : <p>{work.authors.join(', ')} · {id} · revision {work.revision}</p>}
              </details>;
            })}
          </> : state.confirmed && state.packet && <p>Not assessed</p>}
          {!readOnly && state.confirmed && state.packet && !edit && <div className="flex flex-wrap gap-3">
            {state.automatic?.includes(area.role) ? <button type="button" className={link} disabled={busy} onClick={() => load({ action: 'assess', roles: [area.role] })}>
              {cell ? 'Reassess' : 'Assess'} {area.label}
            </button> : !cell && <button type="button" className={link} disabled={busy}
              onClick={() => setEdit({ action: 'rate', role: area.role })}>Rate {area.label}</button>}
            {cell && <button type="button" className={link} disabled={busy}
              onClick={() => setEdit({ action: 'override', role: area.role })}>Edit fit</button>}
            {cell?.override && <button type="button" className={link} disabled={busy}
              onClick={() => setEdit({ action: 'reset', role: area.role })}>Reset to original</button>}
          </div>}
          {edit?.role === area.role && <form onSubmit={saveEdit}>
            <fieldset className="space-y-2" disabled={readOnly}>
              {edit.action !== 'reset' && <label>PD rating
                <select name="fit" className="ml-2 rounded border p-1" defaultValue={fit || 'Insufficient evidence'}>
                  {state.labels.map(label => <option key={label}>{label}</option>)}
                </select>
              </label>}
              {edit.action !== 'reset' && <fieldset>
                <legend>Select supporting records unless evidence is insufficient</legend>
                {state.packet.map(work => <label className="block" key={work.id}>
                  <input type="checkbox" name="citation" value={work.id}
                    defaultChecked={(cell?.override?.citations || cell?.citations || []).includes(work.id)} /> {work.title || work.id + ' · ' + work.summary}
                </label>)}
              </fieldset>}
              <label className="block">Reason for {edit.action === 'reset' ? 'reset' : 'change'}
                <textarea name="reason" required maxLength={500} className="block w-full rounded border p-2" />
              </label>
              <button className={primary} disabled={locked}>{edit.action === 'reset' ? 'Confirm reset' : 'Save PD rating'}</button>
            </fieldset>
            <button type="button" className={link + ' ml-3'} disabled={busy} onClick={() => { setEdit(null); setError(''); }}>Cancel</button>
          </form>}
        </article>;
      })}
      {!readOnly && !edit && state.proposal.areas.length > 0 && (!state.confirmed
        ? <button type="button" className={primary} disabled={locked} onClick={() => load({ action: 'confirm' })}>Confirm specialties</button>
        : state.packet && state.automatic?.length > 0 && <button type="button" className={primary} disabled={locked}
          onClick={() => load({ action: 'assess', roles: state.automatic })}>{state.automatic.length === state.proposal.areas.length ? 'Assess all specialties' : 'Assess unchanged specialties'}</button>)}
      {!!state.history?.length && <details>
        <summary>Assessment history ({state.history.length})</summary>
        {state.history.map(item => <div className="border-t py-2" key={item.revision}>
          <strong>Revision {item.revision} · {item.action}</strong>
          <p>{new Date(item.recordedAt).toLocaleString()} · Staff {item.actor}</p>
          {!item.currentEvidence && <p>Archived evidence · excluded from current ratings</p>}
          {item.edit && <p>Specialty {item.edit.role} · {item.edit.reason}</p>}
          {item.cells.map(c => <p key={c.role}>{c.role}. {c.original} → {c.effective} · {c.reason} {c.citations.join(', ')}</p>)}
        </div>)}
      </details>}
      {state.recordedAt && <p className="text-xs text-gray-600">Revision {state.revision} · {new Date(state.recordedAt).toLocaleString()} · {state.receipt.version}</p>}
    </>}
  </section>;
}
