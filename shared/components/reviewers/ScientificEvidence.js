import ReviewerFit from './ReviewerFit';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { requestJson } from '../../utils/api-request';

const endpoint = '/api/reviewer-finder/scientific-evidence';
const field = 'block w-full rounded border border-gray-300 p-1 text-sm';
const action = 'text-left text-blue-800 underline disabled:opacity-50';

export default function ScientificEvidence({ target, disabled, onChange, snapshot, onEditing }) {
  const [open, setOpen] = useState(false);
  const [loaded, setData] = useState(null);
  // In Find the comparison owns the current evidence. Only cycle imports
  // need an additional read, and those expire on a binding change.
  const data = snapshot && !(loaded?.checkedHistory && loaded.evidenceVersion === snapshot.evidence.evidenceVersion)
    ? snapshot.evidence : loaded;
  const [draft, storeDraft] = useState(null);
  const setDraft = value => storeDraft(value && { ...value, openedAtVersion: data.evidenceVersion });
  const staleDraft = draft && draft.openedAtVersion !== data?.evidenceVersion;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [fitBusy, setFitBusy] = useState(false);
  const [fitEditing, setFitEditing] = useState(false);
  const editing = !!draft || fitEditing || busy || fitBusy;
  useLayoutEffect(() => {
    onEditing?.(editing);
    return () => onEditing?.(false);
  }, [editing, onEditing]);
  const running = useRef(null);
  useEffect(() => () => running.current?.abort(), []);

  async function load(change, history = false) {
    if (fitBusy || running.current || (change && disabled)) return;
    const controller = new AbortController();
    running.current = controller;
    setOpen(true);
    setBusy(true);
    setError('');
    const { signal } = controller;
    try {
      if (change) {
        await requestJson(endpoint, { method: 'POST', signal,
          body: { ...target, ...change, bindingHash: data.bindingHash } });
        if (!signal.aborted) onChange?.();
      }
      if (snapshot && !history) {
        if (!change && error) onChange?.();
        setDraft(null);
        setData(null);
        return;
      }
      const query = new URLSearchParams(target);
      if (history) query.set('includeHistory', 'yes');
      const next = await requestJson(endpoint + '?' + query, { signal });
      if (!signal.aborted) {
        setData({ ...next, checkedHistory: history });
        setDraft(null);
      }
    } catch (err) {
      if (signal.aborted) return;
      if (draft && change && err.status !== 403 && err.status !== 401) {
        setError(err.status === 409 ? 'The record changed. Copy your edits before cancelling and reloading.'
          : 'Save unconfirmed. Your input is still here. Check the record before retrying.');
        return;
      }
      setData(null);
      setDraft(null);
      setError(err.status === 409 ? 'The record changed. Reload before editing.'
        : change ? 'Save could not be confirmed. Reload to check the latest revision.'
          : 'Evidence unavailable. Reload to try again.');
    } finally {
      if (!signal.aborted) {
        running.current = null;
        setBusy(false);
      }
    }
  }

  function confirm(e) {
    e.preventDefault();
    if (staleDraft) return;
    const form = new FormData(e.currentTarget);
    const workId = form.get('id').trim().toLowerCase();
    if (!/^(?:doi:10\.\d{4,9}\/\S+|pmid:[1-9]\d{0,11})$/.test(workId)) {
      setError('Enter a DOI or PMID with its prefix.');
      return;
    }
    if (form.get('abstract').trim() && !form.has('permitted')) {
      setError('Confirm permission to store the abstract or remove it.');
      return;
    }
    const prior = data.works.find(w => w.workId === workId);
    if (prior && !draft.revision) {
      setError('This identifier already has a record. Edit that entry instead.');
      return;
    }
    load({ workId, decision: 'confirmed', sourceReceipt: draft.sourceReceipt, expectedRevision: draft.revision || 0,
      publication: { title: form.get('title'), year: Number(form.get('year')),
        authors: draft.sourceReceipt ? draft.authors : form.get('authors').split(';').map(a => a.trim()).filter(Boolean),
        attribution: form.get('basis'), abstract: form.get('abstract').trim(), abstractPermitted: form.has('permitted') } });
  }

  return (
    <section className="my-2 space-y-2 border-y py-2 text-sm">
      <button className={action} type="button" aria-expanded={open} disabled={busy || fitBusy || fitEditing || !!draft}
        onClick={() => open ? setOpen(false) : load()}>Scientific evidence {open ? '−' : '+'}</button>
      {open && <>
        {busy && <p role="status">Updating evidence…</p>}
        {error && <p role="alert">{error} {!draft && <button className={action} type="button" onClick={() => load()}>Reload</button>}</p>}
        {data && <>
          {data.link === 'pending' && <p role="alert">Find history unavailable. Confirmed works are shown. Reopen to retry.</p>}
          {data.selected && data.link !== 'pending' && !data.archiveReplay && <p>{data.link === 'linked' ? 'Unverified Find leads linked to this reviewer.'
            : 'No archived Find leads. Staff-confirmed publications are tracked separately.'}</p>}
          {!data.archiveReplay && !data.works.length && <p>No confirmed work for this request.</p>}
          {data.works.map(w => <div key={w.workId}>
            <strong>{w.publication?.title || w.workId}</strong>
            <p>{w.status} · revision {w.revision}</p>
            {w.publication?.reconfirmedFrom && <small>Reconfirmed from {w.publication.reconfirmedFrom.cycle}{w.publication.reconfirmedFrom.edited && ' · edited locally'}</small>}
            {w.publication && <p>{w.publication.authors.join('; ')} ({w.publication.year}) · {w.workId}<br />{w.publication.attribution}</p>}
            {!disabled && !draft && <div className="flex gap-3">
              <button type="button" className={action} disabled={busy || fitBusy || fitEditing}
                onClick={() => setDraft({ ...w.reconfirm, ...w.publication, workId: w.workId, revision: w.revision })}>
                {w.publication ? 'Correct' : 'Reconfirm'}</button>
              {w.publication && <button type="button" className={action} disabled={busy || fitBusy || fitEditing}
                onClick={() => load({ workId: w.workId, expectedRevision: w.revision, decision: 'withdrawn' })}>Withdraw attribution</button>}
            </div>}
          </div>)}
          {!data.archiveReplay && !disabled && !draft && <>
            <div className="flex flex-wrap gap-3">
              <button type="button" className={action} disabled={busy || fitBusy || fitEditing} onClick={() => setDraft({})}>Add work</button>
              <button type="button" className={action} disabled={busy || fitBusy || fitEditing} onClick={() => load(null, true)}>Check other requests</button>
            </div>
            {data.historyIncomplete && <p role="alert">Earlier publications could only be checked in part. Try again.</p>}
            {data.checkedHistory && !data.historyIncomplete && !data.suggestions.some(p => p.source !== 'Find') &&
              <p>No additional publications available for review.</p>}
            {data.suggestions.map((p, i) => <p key={i}>{p.source === 'Find' ? 'Find · Unverified' : p.source} · {p.title} {!p.workId && <strong>Needs DOI or PMID · No fit credit</strong>} <button type="button" disabled={busy || fitBusy || fitEditing}
              className={action} onClick={() => setDraft(p)}>Review attribution</button></p>)}
          </>}
          {data.fitAvailable && !draft && <ReviewerFit onEditing={setFitEditing} snapshot={snapshot?.state} onChange={onChange} key={data.works.map(w => w.workId + w.revision).join()} target={target} disabled={disabled || busy} archive={data.archiveReplay} onBusy={setFitBusy} />}
          {draft && <form onSubmit={confirm}>
            <fieldset className="space-y-2" disabled={disabled}>
              {staleDraft && <p role="alert">Evidence changed. Cancel and reopen before confirming this work.</p>}
              <p>Verify this reviewer authored the work. Only publication details are reusable.</p>
              {draft.sourceReceipt && <p>Confirm the original citation first. You can correct it after saving.</p>}
              <label>DOI or PMID with prefix<input required readOnly={!!draft.revision || !!draft.sourceReceipt} className={field} name="id"
                placeholder="doi:10.1234/example or pmid:1234" defaultValue={draft.workId} /></label>
              <label>Title<input required className={field} readOnly={!!draft.sourceReceipt} name="title" defaultValue={draft.title} /></label>
              <label>Year<input required type="number" min="1000" max="9999" className={field} readOnly={!!draft.sourceReceipt} name="year" defaultValue={draft.year} /></label>
              <label>Authors separated by semicolons<textarea required className={field} readOnly={!!draft.sourceReceipt} name="authors" defaultValue={draft.authors?.join('; ')} /></label>
              <label>How did you verify authorship?<textarea required className={field} name="basis" defaultValue={draft.attribution} /></label>
              <label>Abstract (optional)<textarea maxLength={12000} className={field} name="abstract" defaultValue={draft.abstract} /></label>
              <label className="block"><input type="checkbox" name="permitted" defaultChecked={draft.abstractPermitted} /> Source permits storing this abstract</label>
              <button className="mr-3 rounded bg-blue-800 px-2 py-1 text-white" disabled={busy || fitBusy || staleDraft}>Confirm work</button>
            </fieldset>
            <button type="button" disabled={busy || fitBusy || fitEditing} onClick={() => { setDraft(null); setError(''); }}>Cancel</button>
          </form>}
        </>}
      </>}
    </section>
  );
}


// Independent of the transient invitation batch. A retry only re-reads
// authoritative bindings and reconciles the corresponding evidence packet.
export function FindLinkStatus({ requestId, suggestionId, reviewerId }) {
  const [status, setStatus] = useState('pending');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ requestId, suggestionId, reviewerId, view: 'link' });
    requestJson(endpoint + '?' + query, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setStatus(result.link === 'linked' ? 'linked' : 'unresolved');
    }).catch(() => { if (!controller.signal.aborted) setStatus('failed'); });
    return () => controller.abort();
  }, [requestId, suggestionId, reviewerId, retry]);
  return <div role="status" className="text-xs text-slate-700">
    {status === 'linked' ? 'Unverified Find leads linked' : status === 'pending' ? 'Checking Find evidence…'
      : status === 'failed' ? 'Saved · Evidence check pending' : 'Saved · No archived Find leads. Check confirmed works below.'}
    {['failed', 'unresolved'].includes(status) && <button type="button" className={action + ' ml-2'}
      onClick={() => { setStatus('pending'); setRetry(n => n + 1); }}>Retry evidence check</button>}
  </div>;
}
