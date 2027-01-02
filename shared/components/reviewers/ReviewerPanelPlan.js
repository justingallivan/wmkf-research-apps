import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { splitReferredByReason } from '../../../lib/utils/reviewer-provenance';
import ScientificEvidence, { FindLinkStatus } from './ScientificEvidence';
import { requestJson } from '../../utils/api-request';

const endpoint = '/api/reviewer-finder/scientific-evidence';
const button = 'rounded border border-blue-300 bg-white px-3 py-2 text-blue-900 disabled:opacity-50';
const decisions = ['Undecided', 'Invite now', 'Reserve', 'Not a fit'];
const labelFor = decision => decision === 'Invite now' ? 'Invite' : decision;

export function PanelNote({ candidate }) {
  const { referredBy, rest } = splitReferredByReason(candidate.reasoning);
  const marker = rest.search(/\[(?:Identity confirmed by PD;|Possible coauthor overlap:|Coauthor COI:)/);
  const text = marker < 0 ? rest : rest.slice(0, marker).trim();
  const note = ['Manually added by staff.', 'Recommended by applicant.'].includes(text) ? '' : text;
  const expertise = Array.isArray(candidate.keywords) ? candidate.keywords.join(', ') : candidate.keywords?.trim();
  const lead = note.match(/^.{15,159}?[.!?](?=\s|$)/)?.[0];
  const preview = lead || (note.length > 160 ? note.slice(0, 157) + '…' : note);
  return <div className="mt-1 text-sm">
    {referredBy && <p>Referred by {referredBy}</p>}
    {marker >= 0 && <p className="text-amber-900">{rest.slice(marker)}</p>}
    {preview && preview !== note
      ? <details><summary className="cursor-pointer">{preview}</summary><p>{note}</p></details>
      : <p>{preview || expertise || 'Not assessed'}</p>}
  </div>;
}

function Counts({ label, counts, names }) {
  const { direct, supporting, pending } = counts;
  return <details>
    <summary className="cursor-pointer py-1">{label} · {direct.length} direct / {supporting.length} supporting
      {!direct.length && (supporting.length ? ' · Supporting only' : ' · Uncovered')}
      {!!pending.length && ' · ' + pending.length + ' pending'}</summary>
    {Object.entries(counts).map(([kind, ids]) => ids.length > 0 && <p key={kind}>{kind} · {names(ids)}</p>)}
  </details>;
}

const fitOrder = ['Strong', 'Supporting', 'Insufficient evidence', 'No match', 'Pending'];
const colors = ['bg-emerald-100 text-emerald-950', 'bg-sky-100 text-sky-950', 'bg-amber-50 text-amber-950', 'bg-slate-100', 'text-slate-500'];
const stageOf = m => m.stale ? 'Paused' : m.eligible ? m.decision
  : m.stage === 'Saved' ? (m.blocker || m.contact) : m.stage;
const matches = (c, m) => m.stage !== 'Needs review' && m.reviewerId && c.suggestionId === m.id
  && c.potentialReviewerId === m.reviewerId && c.name === m.name;
const fit = (m, role) => m.cells?.find(c => c.role === role);

export function ReadOnlyEvidence({ roster, requestId }) {
  const rows = roster.filter(c => (c.isSyntheticReviewer || c.pilotReviewer) && c.showScientificEvidence && c.potentialReviewerId && c.suggestionId);
  if (!requestId || !rows.length) return null;
  return <details className="w-full rounded border p-3">
    <summary className="cursor-pointer">View saved evidence (read only)</summary>
    {rows.map(c => <div key={[requestId, c.suggestionId, c.potentialReviewerId].join(':')}>
      <strong>{c.name}</strong>
      <ScientificEvidence disabled target={{ requestId, suggestionId: c.suggestionId, reviewerId: c.potentialReviewerId }} />
    </div>)}
  </details>;
}

function ReserveOrder({ rows, locked, onMove, heading, onCancel, dragging }) {
  const ranked = rows.filter(m => m.rank).sort((a, b) => a.rank - b.rank);
  const movable = !locked && ranked.length > 1;
  function move(from, to) {
    if (!movable || from === to || !ranked[to]) return;
    const ids = ranked.map(m => m.id);
    ids.splice(to, 0, ...ids.splice(from, 1));
    onMove(ranked[from], ids);
  }
  return <section aria-label="Reserve order" className="space-y-2">
    <h4 tabIndex={-1} ref={heading} className="font-semibold">Reserve order</h4>
    <DragDropContext onDragStart={() => { dragging.current = rows; }}
      onDragEnd={({ source, destination }) => {
      const unchanged = dragging.current === rows;
      dragging.current = null;
      if (unchanged && destination) move(source.index, destination.index);
      else onCancel();
    }}>
      <Droppable droppableId="reserves">{drop =>
        <ol ref={drop.innerRef} {...drop.droppableProps} className="max-w-2xl">
          {ranked.map((m, i) => <Draggable key={m.id} draggableId={m.id} index={i} isDragDisabled={!movable}>
            {(drag, state) => <li ref={drag.innerRef} {...drag.draggableProps}
              style={{ ...drag.draggableProps.style, ...(state.isDropAnimating && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                ? { transitionDuration: '0.001s' } : {}) }}
              className="mb-2 flex items-center gap-3 rounded-lg border bg-white px-3 py-2 text-sm shadow-sm">
              {movable && <span {...drag.dragHandleProps} data-reserve={m.id}
                aria-label={'Move ' + m.name} className="cursor-grab p-2 text-xl text-blue-800 focus-visible:ring-2">⠿</span>}
              <span className="text-slate-500">{i + 1}</span><strong className="min-w-0 flex-1">{m.name}</strong>
              {ranked.length > 1 && <select aria-label={'Position for ' + m.name} disabled={!movable || state.isDragging}
                className={button} value={i} onChange={event => move(i, Number(event.target.value))}>
                {ranked.map((item, index) => <option key={item.id} value={index}>#{index + 1}</option>)}
              </select>}
            </li>}
          </Draggable>)}
          {drop.placeholder}
        </ol>}
      </Droppable>
    </DragDropContext>
  </section>;
}

export default function ReviewerPanelPlan({ target, disabled, roster = [], saved = [], reviewDrafts, rosterKey, onPin, suspended, focusReserves = false, pilot = false, editContact, onDragInterrupted }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [role, setRole] = useState(0);
  const [notice, setNotice] = useState('');
  const [needsReload, setNeedsReload] = useState(false);
  const restore = useRef(null);
  const dragging = useRef(null);
  useLayoutEffect(() => () => {
    if (dragging.current) onDragInterrupted?.();
  }, [onDragInterrupted]);
  const running = useRef(null);
  const [sort, setSort] = useState(0);
  const [drawer, setDrawer] = useState(null);
  const [editing, setEditing] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const handoff = useRef();
  const auto = reviewDrafts !== undefined;
  useLayoutEffect(() => {
    handoff.current = disabled ? null : reviewDrafts;
    return () => { handoff.current = null; };
  }, [disabled, reviewDrafts]);
  const members = data?.members || [];
  const editor = editing && members.find(m => m.id === drawer);
  useLayoutEffect(() => {
    if (!editor || !onPin) return;
    onPin({ key: rosterKey, requestId: target.requestId, id: editor.id, reviewerId: editor.reviewerId, name: editor.name });
    return () => onPin(null);
  }, [editor, onPin, rosterKey, target.requestId]);
  const provisional = data?.provisional === true;
  const now = members.filter(m => stageOf(m) === 'Invite now');
  const batch = now.map(m => {
    const row = (m.addressVersion ? roster : saved).find(c => matches(c, m));
    const email = m.invitationEmail ?? row?.email;
    return row && email ? { ...row, email } : null;
  }).filter(Boolean);
  async function load(change, fromEditor = false) {
    if (running.current || suspended || (change && disabled)) return;
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;
    setBusy(true);
    setError('');
    setNotice('');
    const reorder = change?.action === 'reorder';
    if (reorder) restore.current = change.suggestionId;
    const query = { ...target, view: 'panel' };
    try {
      const body = change && { ...query, ...change, expectedRevision: data.revision, inputHash: data.inputHash };
      const result = change && await requestJson(endpoint, { method: 'POST', signal, body });
      if (signal.aborted) return;
      if (change?.action === 'drafts') {
        if (result.revision !== data.revision || result.draftIds?.length !== batch.length
          || !Array.isArray(result.draftIds) || !batch.every(c => result.draftIds.includes(c.suggestionId)) || !handoff.current) {
          setError('Batch changed. Refresh Invite and check recipients.');
        } else if (!handoff.current(batch, body)) {
          setError('Delivery is pending. Verify delivery before preparing drafts.');
        }
        return;
      }
      const next = result?.panel ?? await requestJson(endpoint + '?' + new URLSearchParams(query), { signal });
      if (!signal.aborted) {
        // Child editors reload themselves after their own save. Only external
        // changes to this reviewer should replace an open evidence view.
        if (drawer && !fromEditor && next.members.find(m => m.id === drawer)?.evidenceKey
          !== members.find(m => m.id === drawer)?.evidenceKey) setRefresh(n => n + 1);
        setData(next);
        setNeedsReload(false);
        if (reorder) setNotice('Reserve order saved.');
        else if (needsReload) setNotice('Latest order loaded. Check the positions before editing.');
      }
    } catch (err) {
      if (signal.aborted) return;
      if (reorder && ![401, 403].includes(err.status)) {
        setNeedsReload(true);
        setError('Could not confirm the order. Reload the panel to compare positions.');
        try {
          const latest = await requestJson(endpoint + '?' + new URLSearchParams(query), { signal });
          if (signal.aborted) return;
          setData(latest);
          setNeedsReload(false);
          const order = latest.members.filter(m => m.rank).sort((a, b) => a.rank - b.rank);
          const matchesOrder = reorder && order.length === change.reserveIds.length &&
            order.every((m, i) => m.id === change.reserveIds[i]);
          setError('');
          setNotice(matchesOrder ? 'Latest order matches your change.' : 'Panel refreshed. Check the latest order before moving again.');
        } catch (readError) {
          if (!signal.aborted && [401, 403].includes(readError.status)) setData(null);
        }
        return;
      }
      setData(null);
      setError(change?.action === 'drafts' && err.status === 403
        ? 'Drafts are locked. Refresh Invite and check the Chairs decision, Phase II status and your access.'
        : err.status === 409 ? 'The plan or reviewer details changed. Reload and compare before editing.'
        : 'Cannot verify the panel. Reload to check the latest saved decisions.');
    } finally {
      if (running.current === controller) running.current = null;
      if (!signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    // The parent keys the panel by request and roster. Start only after mount.
    const timer = auto ? setTimeout(() => load(), 0) : null;
    return () => {
      clearTimeout(timer);
      running.current?.abort();
      running.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto]);
  const names = ids => ids.map(id => {
    const m = members.find(row => row.id === id);
    return m.name + ' (' + labelFor(stageOf(m)) + ')';
  }).join(', ');
  const areas = data?.areas.filter(a => !data.areas.some(x => x.role === role) || a.role === role) || [];
  const reserves = members.filter(m => m.rank).length;
  const firstReserve = useRef(null);
  const focused = useRef(false);
  useEffect(() => {
    if (restore.current && !busy && firstReserve.current) {
      const handles = firstReserve.current.parentElement.querySelectorAll('[data-reserve]');
      const handle = Array.from(handles).find(el => el.dataset.reserve === restore.current);
      (handle || firstReserve.current).focus();
      restore.current = null;
      focused.current = true;
    }
    if (!focusReserves) focused.current = false;
    if (focusReserves && !focused.current && !busy && (!disabled || pilot) && !suspended && firstReserve.current) {
      const grip = pilot && firstReserve.current.parentElement.querySelector('[data-reserve]');
      (grip || firstReserve.current).focus();
      focused.current = true;
    }
  }, [focusReserves, data, busy, disabled, suspended, pilot]);
  const locked = needsReload || suspended || editing || busy || disabled || !data?.canEdit;
  const confirmed = members.filter(m => ['Accepted', 'Completed'].includes(m.stage)).length;
  const planned = confirmed + now.length + members.filter(m => m.stage === 'Awaiting').length;
  const stages = new Set(['Invite now', 'Awaiting', 'Accepted', 'Completed', 'Reserve', 'Undecided', ...members.map(stageOf)]);
  const order = m => m.rank || (m.decision === 'Invite now' ? 0 : Infinity);
  const draftReady = !provisional && reviewDrafts && now.every(m => m.contact !== 'Missing email') && batch.length === now.length;
  const ordered = [...members].sort((a, b) => {
    const score = m => fitOrder.indexOf(fit(m, sort)?.effective || 'Pending');
    return (sort && score(a) - score(b)) || order(a) - order(b) || a.name.localeCompare(b.name);
  });
  return <section aria-label="Panel plan" className="w-full min-w-0 space-y-3 [overflow-wrap:anywhere]">
    <h3 className="text-xl font-semibold text-slate-950">Panel and reserves</h3>
    <button type="button" className={button} disabled={busy || editing} onClick={() => load()}>
      {data || error ? 'Reload panel' : 'Plan panel and reserves'}</button>
    <span role="status" className="ml-2 text-sm text-slate-600">{busy ? 'Checking panel…' : error || notice || (data && !pilot && 'Plan revision ' + data.revision)}</span>
    {editing && <p role="status">Finish or cancel the evidence edit before changing the panel.</p>}
    {error && !data && <ReadOnlyEvidence roster={roster} requestId={target.requestId} />}
    {suspended && <p role="alert">The roster changed. Finish or cancel this edit to refresh the panel.</p>}
    {data && <>
      {!suspended && <>
      {provisional && <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950">
        <strong>Provisional panel</strong>
        <p>Choose Invite to plan whom to contact and rank your reserves. Drafts and invitations stay locked until the Chairs invite the proposal and it reaches Phase II Pending. Your choices carry forward. Nothing sends automatically.</p>
      </div>}
      {pilot && <div className="flex flex-wrap gap-x-6 gap-y-1 text-base">
        <strong>{planned} planned</strong><span>{confirmed} confirmed</span><span>{reserves} in reserve</span>
      </div>}
      {pilot && reserves > 0 && <ReserveOrder rows={members} heading={firstReserve} dragging={dragging} locked={locked ||
        members.some(m => m.rank && auto && !roster.some(c => matches(c, m) && (c.isSyntheticReviewer || c.pilotReviewer) && c.showScientificEvidence))}
        onCancel={() => setNotice('Move canceled. Reserve order unchanged.')}
        onMove={(m, reserveIds) => load({ action: 'reorder', suggestionId: m.id, reviewerId: m.reviewerId, reserveIds })} />}
      {pilot && data.unavailableReserves?.map(({ rank, name, reason }) => (
        <p key={rank} className="text-amber-900">Former reserve #{rank}{name && ` · ${name}`} · {reason}</p>
      ))}
      {(focusReserves || (pilot && notice)) && !reserves && <p tabIndex={-1} ref={firstReserve}>
        No ranked reserves available. Review the shortlist or return to Find.
      </p>}
      {(!pilot || data.confirmed) && members.some(m => m.stage === 'Needs review') && <p role="alert">Incomplete coverage. Check flagged reviewers before relying on totals.</p>}
      {pilot && !data.confirmed ? null : <details open={pilot ? undefined : true}>
      <summary className={pilot ? 'cursor-pointer font-medium text-blue-800' : 'hidden'}>Specialty coverage and panel history</summary>
      <div className="my-2 flex flex-wrap gap-4 rounded-lg bg-slate-100 p-3">
        {[...stages].map(stage => {
          const rows = members.filter(m => stageOf(m) === stage);
          return <details key={stage}><summary className="cursor-pointer">{labelFor(stage)} · {rows.length}</summary>
            {rows.map(m => <p key={m.id}>{m.rank && '#' + m.rank + ' '}{m.name}</p>)}</details>;
        })}
      </div>
      <p>Decisions are shared. They never send mail. Reload after responses. Strong counts as direct. Supporting adds breadth and never counts as direct.</p>
      {data.editedBy && <p>Last edited by {data.editedByMe ? 'you' : data.editorName || 'another staff member'} · {new Date(data.recordedAt).toLocaleString()}</p>}
      {!data.confirmed && <p>Confirm specialties in Find to see fit.</p>}
      {data.dependencies.length > 0 && <p className="text-amber-900">Sole direct coverage across multiple essential areas · {names(data.dependencies)}</p>}
      <label>Compare by specialty <select className={button + ' max-w-full'} value={role} onChange={e => { setRole(Number(e.target.value)); setSort(Number(e.target.value)); }}>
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
      <p>Planned includes {labelFor('Invite now')} and Awaiting, plus confirmed reviewers. Confirmed includes Accepted and Completed.</p>
      </details>}
      </>}
      <div className="overflow-x-auto">
        <table className="block w-full text-left lg:table" aria-label={pilot ? 'Panel decisions' : 'Compare reviewer fit'}>
          <thead className="hidden bg-slate-100 lg:table-header-group"><tr>
            <th className="p-3"><button type="button" onClick={() => setSort(0)}>Reviewer · plan order</button></th>
            {pilot && <th className="p-3">What they bring to the panel</th>}
            <th className="p-3">Decision</th>
            {!pilot && areas.map(a => <th className="min-w-36 p-3" key={a.role} aria-sort={sort === a.role ? 'descending' : 'none'}>
              <button type="button" className="text-left text-blue-900 underline" onClick={() => setSort(a.role)}>
                {a.label}{sort === a.role ? ' ↓' : ' ↕'}</button><small className="block">{a.priority}</small></th>)}
          </tr></thead>
          <tbody className="block lg:table-row-group">{ordered.filter(m => !suspended || m.id === drawer).map(m => {
            const c = roster.find(r => matches(r, m) && (r.isSyntheticReviewer || r.pilotReviewer) && r.showScientificEvidence);
            return <tr key={m.id} ref={!pilot && focusReserves && m.rank === 1 ? firstReserve : null}
              tabIndex={focusReserves && m.rank === 1 ? -1 : undefined} className="block border-t align-top lg:table-row">
              <th scope="row" className="block p-3 font-normal lg:table-cell lg:min-w-52">
                <strong className="text-slate-950">{m.name}</strong>
                <p>{c?.affiliation}</p>
                {pilot && c && m.invitationEmail !== undefined && <details key={m.addressVersion}>
                  <summary className="cursor-pointer text-blue-800 underline">{m.invitationEmail || 'Add email'}</summary>
                  <form onSubmit={event => {
                    event.preventDefault();
                    load({ action: 'address', id: m.id, reviewerId: m.reviewerId, email: event.currentTarget.elements.address.value });
                  }}>
                    <label>Email for this proposal only
                      <input type="email" required name="address" defaultValue={m.invitationEmail} disabled={locked} />
                    </label>
                    <button type="submit" disabled={locked} className={button}>Save email</button>
                  </form>
                </details>}
                {pilot && m.invitationEmail === undefined && c && saved.every(row => !matches(row, m)) && m.stage === 'Saved' && editContact &&
                  <button type="button" className="text-blue-800 underline" disabled={locked} onClick={() => editContact(c)}>Verify contact</button>}
                {(!pilot || m.stage !== 'Saved' || m.contact !== 'Ready' || m.blocker) &&
                  <p>{m.stage} · {m.contact}{m.blocker && ' · ' + m.blocker}</p>}
                {!pilot && m.listedAddress && <p>Listed by the applicant. Not independently checked.</p>}
                {m.accessIssue && <p className="text-amber-900">Review link · {m.accessIssue}. Acceptance still counts.</p>}
                {m.stage === 'Held' && <p>On hold · excluded from coverage</p>}
                {m.stale && <p>Decision paused · choose again when eligible</p>}
                {auto && m.eligible && !c && <p role="alert">Reviewer changed. Refresh Invite.</p>}
                {c?.potentialReviewerId && m.stage !== 'Needs review' && <button type="button" className="text-blue-800 underline"
                  disabled={editing || busy} aria-expanded={drawer === m.id} onClick={() => setDrawer(drawer === m.id ? null : m.id)}>Evidence and profile</button>}
                {drawer === m.id && c && m.stage !== 'Needs review' && <div className="mt-2 rounded border bg-slate-50 p-3">
                  <p>{c.academicRank || 'Rank unknown'} · {c.primaryDepartment || 'Department unknown'}</p>
                  <p>{m.invitationEmail ?? c.email}</p>
                  <p>{typeof c.keywords === 'string' && c.keywords}</p>
                  {c.applicantRecommended && <FindLinkStatus requestId={target.requestId} suggestionId={m.id} reviewerId={m.reviewerId}/>}
                  <ScientificEvidence key={refresh} onEditing={setEditing} target={{ requestId: target.requestId, suggestionId: m.id, reviewerId: c.potentialReviewerId }}
                    disabled={needsReload || busy || disabled || !data.canEdit} onChange={() => load(null, true)} />
                </div>}
              </th>
              {pilot && <td className="block px-3 pb-3 lg:table-cell lg:w-2/5 lg:pt-3">
                {c ? <PanelNote candidate={c} /> : 'Not assessed'}
                {data.confirmed && areas.some(a => fit(m, a.role)?.effective) && <details className="mt-1">
                  <summary className="cursor-pointer text-blue-800">Specialty fit</summary>
                  {areas.map(a => <p key={a.role}>{a.label} · {fit(m, a.role)?.effective || 'Pending'} {fit(m, a.role)?.reason}</p>)}
                </details>}
              </td>}
              <td className="block p-3 lg:table-cell lg:min-w-48">
                {m.eligible && <select className={button} aria-label={'Plan for ' + m.name.trim()} value={m.stale ? '' : m.decision}
                  disabled={locked || (auto && !c)} aria-busy={busy} onChange={e => load({ id: m.id, decision: e.target.value })}>
                  {m.stale && <option disabled value="">Choose again</option>}
                  {decisions.map(d => <option key={d} value={d}>{labelFor(d)}</option>)}
                </select>}
                {pilot && m.rank && <p className="text-sm text-slate-600">Reserve #{m.rank}</p>}
                {!pilot && m.rank && <div className="mt-2 flex flex-wrap items-center gap-1"><span className="w-full text-xs font-medium">Reserve #{m.rank}</span>{[-1, 1].map(move => {
                  const label = move < 0 ? 'Move up' : 'Move down';
                  return <button type="button" key={move} className="rounded border px-2 py-1 text-xs text-blue-900 disabled:opacity-40" aria-label={label + ' ' + m.name}
                    disabled={locked || (auto && !c) || m.rank + move < 1 || m.rank + move > reserves}
                    onClick={() => load({ id: m.id, move })}>{label}</button>;
                })}</div>}
              </td>
              {!pilot && areas.map(a => {
                const cell = fit(m, a.role);
                const value = cell?.effective || 'Pending';
                return <td className="block p-3 lg:table-cell lg:min-w-44" key={a.role}>
                  <details><summary className={'cursor-pointer rounded px-2 py-1 ' + colors[fitOrder.indexOf(value)]}>
                    <span className="lg:hidden">{a.label} · </span>{value}
                    {cell?.override ? ' · PD override' : cell?.manual ? ' · PD rating' : ''}</summary>
                    <p className="mt-2">{cell?.reason || 'No current assessment.'}</p>
                  </details>
                </td>;
              })}
            </tr>;
          })}</tbody>
        </table>
      </div>
      {!suspended && !provisional && <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
        <strong>{labelFor('Invite now')} · {now.length}</strong>
        {batch.map(c => <p key={c.suggestionId}>{c.name} · {c.email}</p>)}
        {now.length > 0 && !draftReady && <p>Check contacts, holds and any separate batch before preparing drafts. Refresh Invite if details changed.</p>}
        <button type="button" className="mt-2 rounded bg-blue-800 px-4 py-2 text-white disabled:opacity-50"
          disabled={locked || !now.length || !draftReady}
          onClick={() => load({ action: 'drafts', recipients: batch.map(({ suggestionId, potentialReviewerId, name, email }) =>
            ({ suggestionId, potentialReviewerId, name, email })) })}>Review invitation drafts</button>
        <p>Only these recipients will appear in the drafts.</p>
      </div>}
    </>}
  </section>;
}
