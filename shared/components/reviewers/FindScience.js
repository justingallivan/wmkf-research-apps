import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { requestJson } from '../../utils/api-request';
import { reviewerEngagementProjection } from '../../utils/reviewer-engagement';
import ScientificEvidence from './ScientificEvidence';
import { reviewerSuggestionCandidateKey } from '../../../lib/utils/reviewer-candidate-key';

const endpoint = '/api/reviewer-finder/scientific-evidence';
const link = 'rounded px-1 py-1 font-medium text-blue-800 underline disabled:opacity-50';
const primary = 'rounded-md bg-blue-800 px-4 py-2 font-medium text-white disabled:opacity-50';
const field = 'w-full min-w-0 rounded-md border border-slate-300 bg-white p-2';
const tones = { Strong: 'bg-emerald-100 text-emerald-900', Supporting: 'bg-blue-100 text-blue-900',
  'No match': 'bg-slate-100 text-slate-700', 'Insufficient evidence': 'bg-amber-100 text-amber-900' };
export const FindComparisonContext = createContext(null);
const Context = createContext(null);
const empty = () => ({ label: '', question: '', priority: 'Essential' });

function SpecialtyEditor({ state, save, busy, suggested, pilot }) {
  const [draft, setDraft] = useState(null);
  const { title, excerpt } = state.proposal;
  const areas = suggested || state.proposal.areas;
  function update(index, values) {
    setDraft(draft.map((a, i) => i === index ? { ...a, ...values } : a));
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="text-lg font-semibold text-slate-900">Expertise needed</h3>
      <span className="text-sm">{state.confirmed ? 'Confirmed' : 'Awaiting PD confirmation'}</span>
    </div>
    {!pilot && <p className="font-medium">{title}</p>}
    {suggested ? <p>Suggested by Find{state.canEdit && ' · Review before confirming.'}</p> : excerpt ? <blockquote className="border-l-4 border-blue-300 pl-3 text-slate-600">Proposal excerpt · {excerpt}</blockquote>
      : state.canEdit && <p>Use the proposal to enter the questions a reviewer should be able to answer.</p>}
    {state.canEdit && !save && <p>Save a linked reviewer to enable confirmation. You can edit this draft now.</p>}
    {!draft ? <>
      <div className="grid gap-2 md:grid-cols-2">{areas.map(a =>
        <div className="rounded-lg border p-3" key={a.role ?? a.label}>
          <strong>{a.label}</strong> · {a.priority}<p>{a.question}</p>
          {a.source && <p className="mt-2 text-sm text-slate-600"><q>{a.source.quote}</q> · {a.source.rationale}</p>}
          {a.version > 0 && <small>PD definition</small>}
        </div>)}</div>
      {state.canEdit && <div className="flex flex-wrap gap-3">
        {!state.confirmed && areas.length > 0 && <button type="button" className={primary} disabled={busy || !save}
          onClick={() => save(suggested ? { action: 'specialties', areas } : { action: 'confirm' })}>Confirm specialties</button>}
        <button type="button" className={link} disabled={busy}
          onClick={() => setDraft(areas.length ? areas : [empty()])}>{areas.length ? 'Edit specialties' : 'Add specialty'}</button>
      </div>}
    </> : <form className="space-y-3" onSubmit={async e => {
      e.preventDefault();
      if (save && !busy && await save({ action: 'specialties', areas: draft })) setDraft(null);
    }}>
      <p>Changing the name or question clears current ratings for that specialty. Priority changes keep them.</p>
      {draft.map((a, i) => <fieldset key={a.role || 'new-' + i} className="grid min-w-0 gap-2 rounded-lg border p-3 sm:grid-cols-2">
        <legend>Specialty {i + 1}</legend>
        <label>Name<input required maxLength={100} className={field} value={a.label} onChange={e => update(i, { label: e.target.value })}/></label>
        <label>Priority<select className={field} value={a.priority} onChange={e => update(i, { priority: e.target.value })}>
          <option>Essential</option><option>Important</option><option>Complementary</option></select></label>
        <label className="sm:col-span-2">Review question<textarea required maxLength={800} className={field} value={a.question}
          onChange={e => update(i, { question: e.target.value })}/></label>
        <button type="button" className={link + ' justify-self-start'} disabled={busy || draft.length === 1}
          onClick={() => setDraft(draft.filter((_, j) => i !== j))}>Remove specialty {i + 1}</button>
      </fieldset>)}
      <div className="flex flex-wrap gap-3">
        <button type="button" className={link} disabled={busy || draft.length >= 40} onClick={() => setDraft([...draft, empty()])}>Add specialty</button>
        <button className={primary} disabled={busy || !save}>Save and confirm</button>
        <button type="button" className={link} disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form>}
  </div>;
}

function FitSummary({ state, role }) {
  if (!state?.confirmed) return <p>Waiting for confirmed specialties</p>;
  return <div className="grid gap-2 sm:grid-cols-2">
    {state.proposal.areas.filter(a => !role || a.role === role).map(a => {
      const cell = state.cells.find(c => c.role === a.role);
      return <div key={a.role} className="rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">{a.label} · {a.priority}</span>
          <span className={'rounded px-2 py-1 text-xs font-semibold ' + (tones[cell?.effective] || 'bg-slate-100')}>
            {cell?.effective || 'Not assessed'}{cell?.effective === 'Strong' && ' · Direct'}{(cell?.manual || cell?.override) && ' · PD'}
          </span>
        </div>
        {cell && <p className="mt-1">{cell.override?.reason || cell.reason}</p>}
      </div>;
    })}
  </div>;
}

export function FindCardFit({ candidate }) {
  const context = useContext(Context);
  if (!context) return null;
  const row = context.rows.find(r => r.target.suggestionId === candidate.suggestionId
    && r.target.reviewerId === candidate.potentialReviewerId);
  return <div className="my-3 space-y-2 text-sm">
    <strong>Specialty fit</strong>
    {row?.state ? <FitSummary state={row.state} role={context.role} />
      : <p>Not assessed · verify the reviewer and their publications before assigning coverage.</p>}
  </div>;
}

// Resolve separately from the save operation. A failed read never repeats a save.
export async function checkFindReviewer(target, signal) {
  const read = view => requestJson(endpoint + '?' + new URLSearchParams({ ...target, view }), { signal });
  const evidence = await read('find');
  if (signal.aborted) return null;
  if (evidence.previewReason) return { target, evidence };
  const state = await read('find-fit');
  if (evidence.evidenceVersion !== state.evidenceVersion) throw new Error('Evidence changed');
  return { target, state, evidence };
}

export default function FindScience({ analysis, requestId, recommended, savedPool, unavailable, terminal, promotion,
  promote, disabled, canManage, children, displayCandidates = [], retryChecks, onConfirmIdentity, pilot = false, alternateFile = false }) {
  const [allAreas, setAllAreas] = useState(false);
  const [rows, setRows] = useState([]);
  const [role, setRole] = useState(0);
  const [epoch, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const writing = useRef(null);
  // A saved selection is still editable. Later engagement supersedes both
  // the saved copy and any older applicant recommendation for that suggestion.
  const engaged = new Set(pilot ? [...recommended, ...savedPool].filter(row => {
    const { stage } = reviewerEngagementProjection(row);
    return (stage && stage !== 'selected') || row.responseType != null;
  }).map(row => row.suggestionId) : []);
  const candidates = recommended.filter(c => !engaged.has(c.suggestionId) && c.suggestionId && c.potentialReviewerId
    && (pilot ? !c.factoryTestReviewer : c.showScientificEvidence && c.factoryTestReviewer));
  // A saved synthetic reviewer may no longer be present in the applicant list.
  for (const row of savedPool) {
    if (!engaged.has(row.suggestionId) && row.showScientificEvidence && (row.isSyntheticReviewer || row.pilotReviewer) && row.suggestionId && row.potentialReviewerId
      && !candidates.some(c => c.suggestionId === row.suggestionId)) {
      candidates.push({ ...row, savedOnly: true, applicantKnownReviewer: row });
    }
  }
  if (pilot && alternateFile) candidates.length = 0;
  const excluded = new Set(unavailable.map(item => item.candidateKey));
  const targets = JSON.stringify(candidates.filter(c => !excluded.has(reviewerSuggestionCandidateKey(c.suggestionId))).map(c => ({ requestId, suggestionId: c.suggestionId, reviewerId: c.potentialReviewerId })));
  const revision = JSON.stringify([displayCandidates.filter(c => c.suggestionId && candidates.some(row => row.suggestionId === c.suggestionId))
    .map(c => [c.suggestionId, c.pdIdentityConfirmationId, c.identityStatus, c.coauthorCheckStatus]), promotion?.pending ? null : promotion?.suggestionId, promotion?.saved, promotion?.error, savedPool.map(c => [c.suggestionId, c.potentialReviewerId]), [...(terminal || [])], candidates.map(c => [c.rosterUpdatedAt, c.selected, c.invited, c.accepted, c.declined])]);
  const scope = JSON.stringify([requestId, canManage]);
  const stamp = JSON.stringify([scope, targets, revision, epoch]);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const queue = JSON.parse(targets);
    async function worker() {
      while (!signal.aborted && queue.length) {
        const target = queue.shift();
        const result = await checkFindReviewer(target, signal)
          .catch(err => ({ target, failed: true, status: err.status, code: err.payload?.code }));
        if (signal.aborted) return;
        if (!result) continue;
        setRows(old => [...old.filter(r => r.scope === scope && r.target.suggestionId !== target.suggestionId),
          { ...result, scope, stamp }]);
      }
    }
    const workers = Math.min(3, queue.length);
    for (let i = 0; i < workers; i++) void worker();
    return () => controller.abort();
  }, [stamp, targets, scope]);

  useEffect(() => () => writing.current?.abort(), [scope, targets]);

  // Keep editor components mounted while the same identities refresh. Never
  // let a previous request, reviewer or permission scope supply a draft.
  const resolved = rows.filter(r => r.scope === scope && candidates.some(c =>
    c.suggestionId === r.target.suggestionId && c.potentialReviewerId === r.target.reviewerId
      && !excluded.has(reviewerSuggestionCandidateKey(c.suggestionId))));
  const refreshing = resolved.some(r => r.stamp !== stamp);
  const mixed = !refreshing && new Set(resolved.filter(r => r.state).map(r => JSON.stringify([
    r.state.documentRevision, r.state.specialtyRevision, r.state.confirmed, r.state.proposal,
  ]))).size > 1;
  const current = mixed ? [] : resolved;
  const first = candidates.map(c => current.find(r => r.target.suggestionId === c.suggestionId)).find(r => r?.state);
  const reload = () => refresh(n => n + 1);
  async function save(change) {
    if (writing.current || refreshing || disabled || !canManage || !first?.state.canEdit) return false;
    const controller = new AbortController();
    writing.current = controller;
    setBusy(true);
    setError('');
    try {
      await requestJson(endpoint, { method: 'POST', signal: controller.signal, body: { ...first.target,
        view: 'find-fit', ...change, inputHash: first.state.inputHash, expectedRevision: first.state.revision } });
      if (!controller.signal.aborted) { setRole(0); reload(); return true; }
    } catch (err) {
      if (!controller.signal.aborted) setError(err.status === 400 ? 'Check the names and questions. Each specialty needs a unique name.'
        : 'The save could not be confirmed. Reload specialties before editing again.');
    } finally {
      writing.current = null;
      setBusy(false);
    }
    return false;
  }
  if (pilot && alternateFile) return <><p role="status">Return to the current proposal to compare scientific fit.</p>{children}</>;
  const compact = pilot && !!children;
  function renderScience(c, embedded = false) {
        const id = c.suggestionId;
        const row = current.find(r => r.target.suggestionId === id && r.target.reviewerId === c.potentialReviewerId);
        const contact = displayCandidates.find(item => item.suggestionId?.toLowerCase() === id.toLowerCase()
          && item.potentialReviewerId?.toLowerCase() === c.potentialReviewerId.toLowerCase());
        const known = c.applicantKnownReviewer;
        const key = reviewerSuggestionCandidateKey(id);
        const blocked = terminal?.has(key) || unavailable.some(item => item.candidateKey === key);
        const handled = reviewerEngagementProjection(c).handled;
        const saved = row?.evidence?.selected || savedPool.some(m => m.suggestionId === id && m.potentialReviewerId && m.potentialReviewerId === c.potentialReviewerId) || promotion?.saved && promotion.suggestionId === id && promotion.potentialReviewerId === c.potentialReviewerId;
        return <article key={JSON.stringify([id, c.potentialReviewerId])} className="space-y-3 rounded-xl bg-slate-50 p-4">
          {!compact && <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="text-base font-semibold">{known?.name || c.name}</h3><p>{known?.affiliation} · {c.savedOnly ? 'Saved reviewer' : 'Applicant suggestion'}</p></div>
            {saved ? <strong className="text-emerald-800">Saved to Invite</strong> : !pilot && !handled && !blocked && canManage &&
              <button type="button" className={primary} disabled={disabled || busy || refreshing || !row || row?.state?.canEdit === false || !known?.email || known.status !== 'known'}
                onClick={() => promote(id)}>Save to shortlist</button>}
          </div>}
          {excluded.has(key) ? <p>Unavailable for assessment</p> : mixed ? null : !row ? <p role="status">Checking evidence…</p> : row.failed ? <p role="alert">{row.code === 'roster_review_required'
            ? pilot ? 'Publication evidence could not be linked to this reviewer.'
              : 'Verify identity and eligibility. For a missing or changed publication record, verify the person separately. If eligible, save and review publications in Invite.'
            : row.code === 'proposal_history_conflict' ? 'Multiple proposal histories need review. No ratings were combined.'
              : row.status === 503 ? 'Reviewer checks are temporarily unavailable. Reload specialties and evidence to try again.'
                : 'Evidence unresolved. Reload to check the saved reviewer.'}</p> : row.evidence.previewReason ? (
            !refreshing && <div className="space-y-2">
              <strong>Probable match{row.evidence.suggestions.length > 0 && ' · Unverified publications'}</strong>
              {row.evidence.suggestions.length > 0 && <p>These papers may belong to a namesake. They do not count toward panel coverage.</p>}
              {row.evidence.previewReason === 'identity' ? <>
                <p>Check the person against an independent source before attributing any papers.</p>
                {!contact && <p>Use Update applicant suggestions to load contact details.</p>}
                {contact && onConfirmIdentity && canManage && !blocked && !handled &&
                  <button type="button" className={link} disabled={busy || disabled}
                    onClick={() => onConfirmIdentity(contact)}>Review identity and contact</button>}
              </> : <>
                <p>Coauthor checks are incomplete. These papers cannot be attributed in Find yet.
                  {!retryChecks && ' Run Find to load proposal details before retrying.'} You can review publications in Invite after saving an eligible reviewer.</p>
                {retryChecks && canManage && !blocked && !handled && <button type="button" className={link}
                  disabled={busy || disabled} onClick={() => retryChecks()}>Update applicant suggestions and retry checks</button>}
              </>}
              {row.evidence.historyIncomplete && <p role="alert">Some publications could not be loaded. Reload to retry.</p>}
              {!row.evidence.historyIncomplete && !row.evidence.suggestions.length && <p>No publications available for review.</p>}
              <ol className="space-y-2">
                {row.evidence.suggestions.map((p, i) => <li key={i}>
                  <p>{p.title}</p>
                  <small>{[p.authors.join(', '), p.year, p.workId].filter(Boolean).join(' · ')}</small>
                </li>)}
              </ol>
            </div>
          ) : <>
            {!refreshing && <FitSummary state={row.state} role={role}/>}
            <p>Publications · {row.evidence.works.filter(w => w.status === 'confirmed').length} confirmed · {row.evidence.link === 'linked'
              ? 'Find history linked' : row.evidence.link === 'captured' ? 'Find history saved'
                : row.evidence.link === 'pending' ? 'Find history unavailable' : 'Find history not linked'}</p>
            <fieldset className="min-w-0" hidden={refreshing} disabled={disabled || busy || refreshing}>
              <ScientificEvidence snapshot={row} target={{ ...row.target, view: 'find' }} disabled={!canManage || !row.state.canEdit}
                onChange={reload}/>
            </fieldset>
          </>}
          {promotion?.suggestionId === id && promotion.warning && <p role="status">{promotion.warning}</p>}
          {promotion?.suggestionId === id && promotion.error && !saved && <p role="alert">{promotion.error}</p>}
          {!embedded && <details><summary className="cursor-pointer text-blue-800">Identity, conflicts and contact</summary>
            <p>{c.factoryTestReviewer || c.isSyntheticReviewer ? 'Factory test identity' : 'Reviewer'} · {known?.email || 'No email'} · Verify contact separately in Invite.</p>
            <p>{blocked && !saved ? 'Check eligibility in the applicant list.' : 'Review conflict checks in the search results before outreach.'}</p>
          </details>}
        </article>;
  }

  if (compact) {
    const state = first?.state;
    const mismatch = analysis && state && analysis.pilotDocumentRevision !== state.documentRevision;
    const suggested = !mixed && !mismatch && !state?.confirmed && !state?.proposal.areas.length
      && analysis?.proposalInfo?.expertiseNeeded?.length ? analysis.proposalInfo.expertiseNeeded : null;
    const areas = suggested || state?.proposal.areas || [];
    const essential = areas.filter(a => a.priority === 'Essential');
    const visible = allAreas || !essential.length ? areas : essential;
    return <FindComparisonContext.Provider value={{ candidates, savedPool, renderScience,
      rows: refreshing ? [] : current, areas: visible, confirmed: state?.confirmed && !refreshing }}>
      <section className="space-y-2 text-sm" aria-label="Find reviewer expertise">
        {!!areas.length && <div className="flex flex-wrap items-center gap-2">
          <strong>Expertise needed</strong>
          {visible.map(a => <span className="rounded bg-slate-100 px-2 py-1" title={a.question} key={a.label}>{a.label}</span>)}
          {!!essential.length && essential.length < areas.length &&
            <button className={link} type="button" onClick={() => setAllAreas(!allAreas)}>{allAreas ? 'Essential only' : 'Show all specialties'}</button>}
        </div>}
        {mixed && <p role="alert">Specialties changed during comparison. Reload to compare one version.</p>}
        {mismatch && <p role="alert">The proposal changed. Run Find again for new suggestions.</p>}
        {error && <p role="alert">{error}</p>}
        {(suggested || state) && <details>
          <summary className="cursor-pointer font-medium text-blue-800">Review specialties{suggested && ' · unsaved draft'}</summary>
          <SpecialtyEditor key={JSON.stringify([suggested ? analysis.pilotDocumentRevision : state.documentRevision, state?.specialtyRevision || 0, !!suggested])}
            pilot suggested={suggested} state={{ ...state, proposal: state?.proposal || { areas: [] },
              canEdit: canManage && (!state || state.canEdit) }}
            busy={busy || disabled || refreshing} save={state?.canEdit && canManage ? save : null}/>
        </details>}
        {(mixed || error || current.some(r => r.failed)) &&
          <button type="button" className={link} disabled={busy || refreshing} onClick={() => { setError(''); reload(); }}>Reload specialties and evidence</button>}
      </section>
      {children}
    </FindComparisonContext.Provider>;
  }
  if (!candidates.length) return children;
  return <Context.Provider value={{ rows: refreshing ? [] : current, role }}>
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-800 shadow-sm [overflow-wrap:anywhere]" aria-label="Find reviewer expertise">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-semibold">Compare reviewers</h2>
        <button type="button" className={link} disabled={busy} onClick={() => { setError(''); reload(); }}>Reload specialties and evidence</button>
      </div>
      <p>{pilot ? 'Current proposal · Staff ratings. Use the candidate cards to save reviewers to Invite.'
        : 'Test request · Frozen evidence and staff ratings. Saving adds a reviewer to Invite without sending mail.'}</p>
      <p className="text-xs text-slate-600">Strong gives direct coverage. Supporting adds related expertise. No match and Insufficient evidence give no credit.</p>
      {refreshing && <p role="status">Refreshing assessment…</p>}
      {mixed && <p role="alert">Specialties changed during comparison. Reload to compare one version.</p>}
      {error && <p role="alert">{error}</p>}
      {first && <SpecialtyEditor key={first.state.specialtyRevision} state={{ ...first.state, canEdit: canManage && first.state.canEdit }}
        busy={busy || disabled || refreshing} save={save}/>}
      {first?.state.confirmed && <label className="block">Compare one specialty
        <select className={field} value={role} onChange={e => setRole(Number(e.target.value))}>
          <option value={0}>All specialties</option>
          {first.state.proposal.areas.map(a => <option key={a.role} value={a.role}>{a.label}</option>)}
        </select>
      </label>}
      {candidates.map(renderScience)}
    </section>
    {children}
  </Context.Provider>;
}
