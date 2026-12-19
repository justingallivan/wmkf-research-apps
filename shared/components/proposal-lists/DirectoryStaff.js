import { requestJson } from '../../utils/api-request';
import { useEffect, useState } from 'react';
import Directory from './Directory';
import { cycleCodeToLabel } from '../../../lib/utils/cycle-code';

const style = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50';
const primary = 'rounded-lg bg-blue-800 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-900 disabled:opacity-50';
const date = value => value ? new Date(value).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : 'Unavailable';

function Checking({ approving }) {
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <div className="flex flex-wrap items-center gap-3">
    <progress aria-label="Checking proposals and PDFs" className="h-2 w-28 accent-blue-800" />
    <span role="status">{approving ? 'Verifying proposals and PDFs before approval' : 'Checking proposals and staff PDFs in SharePoint'}… Keep this tab open.</span>
    <span className="tabular-nums text-gray-600">{Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2,'0')} elapsed</span>
  </div>;
}

async function request(cycle, kind, action, params = {}) {
  return requestJson('/api/workbench/board-directory', { method: 'POST', body: { action, cycle, kind, ...params } });
}

const folded = name => String(name || '').trim().toLowerCase();

function Preview({ items, name, flags = [], cycleLabel, kind }) {
  // Matches the reader: Scored links hold the roster affiliation as written.
  const own = new Set(flags.map(folded));
  return <details className="rounded-lg border">
    <summary className="cursor-pointer p-3 text-blue-800">{kind === 'scored' ? 'Preview page' : 'Preview directory'} for {name}</summary>
    <Directory name={name} cycleLabel={cycleLabel} kind={kind} items={items.map(item => ({ ...item, own: own.has(folded(item.institution)) || (Boolean(item.formalName) && own.has(folded(item.formalName))), unavailable: Boolean(item.problem) }))} />
  </details>;
}

function Publication({ snapshot, run, edition, back, cycleLabel, kind }) {
  const scored = kind === 'scored';
  const [ack, setAck] = useState([]);
  const { items, pending, incomplete, excluded, hash, notScored = [], unscored = [], awaitingRecommendation = [], unrecognised = [] } = snapshot;
  const invite = items.filter(item => item.recommendation === 'invite').length;
  // Decisions 43 and 46: every ready proposal is Not Scored or recommended.
  const held = scored && (unscored.length + awaitingRecommendation.length + unrecognised.length) > 0;
  const problems = items.filter(item => item.problem);
  const marked = [], uncertain = [];
  for (const row of excluded) {
    if (['marker_and_run_valid', 'synthetic_run_missing_or_invalid'].includes(row.reason)) marked.push('#' + row.number);
    else uncertain.push(row);
  }
  return <div className="space-y-3">
    <h3 className="text-lg font-semibold">{scored
      ? invite + ' recommended to invite · ' + (items.length - invite) + ' recommended not to invite · ' + notScored.length + ' Not Scored · ' + pending.length + ' not marked ready'
      : items.length + ' ready · ' + pending.length + ' pending'}</h3>
    {marked.length > 0 && <details>
      <summary className="cursor-pointer">{marked.length} test {marked.length === 1 ? 'request' : 'requests'} automatically excluded</summary>
      <p>{marked.join(', ')}</p>
    </details>}
    {uncertain.length > 0 && <details><summary>Review excluded requests with uncertain test status ({uncertain.length})</summary>
      {uncertain.map(({number, reason}, i) => <p key={i}>#{number} · {reason.replaceAll('_',' ')}</p>)}
    </details>}
    {pending.length > 0 && <p>Excluded until marked ready: {pending.join(', ')}</p>}
    <p>{items.filter(r => r.branch === 'Unassigned' || r.group === 'Unassigned').length} unassigned · {problems.length} PDF exceptions</p>
    {incomplete.length > 0 && <p role="alert">Resolve missing metadata or failed reads and recheck: {incomplete.join(', ')}</p>}
    {problems.filter(item => item.problem !== 'Read failed').map(item =>
      <label key={item.number} className="block"><input type="checkbox" checked={ack.includes(item.number)}
        onChange={e => setAck(e.target.checked ? [...ack,item.number] : ack.filter(n => n !== item.number))} />
        {' '}Include #{item.number} · {item.title} with PDF unavailable ({item.problem})</label>)}
    {held && <div role="alert" className="space-y-1">
      <p>Approval waits until every ready proposal is Not Scored or has a recommendation to Chairs. Record them in Dynamics (Phase I status), then check again.</p>
      {unscored.length > 0 && <p>No scoring decision yet (Pending Committee Review or blank): {unscored.join(', ')}</p>}
      {awaitingRecommendation.length > 0 && <p>Scored, no recommendation to Chairs yet: {awaitingRecommendation.join(', ')}</p>}
      {unrecognised.length > 0 && <p>Phase I status not recognised: {unrecognised.join(', ')}</p>}
    </div>}
    {scored && !items.length && !edition && !held && <p role="status">No {cycleLabel} proposals have a recommendation to Chairs yet. Scored proposals can be shared once staff have recorded them. To send the full set as a courtesy, use All proposals.</p>}
    {scored && !items.length && edition && !held && <p role="alert">No proposals have a recommendation to Chairs now. Approving this replacement withdraws every Scored proposal from all active links. The links stay valid and show that nothing is shared.</p>}
    {(items.length > 0 || !scored) && <Preview items={items} name="Board member" cycleLabel={cycleLabel} kind={kind} />}
    <p>{edition
      ? (scored ? 'Approval replaces the Scored proposals for everyone with an active link. Their links and expiration dates stay the same.'
        : 'Approval replaces the current directory for everyone with an active link. Their links, expiration dates and institution flags stay the same.')
      : 'Approve after check-in is complete. You’ll choose who receives access in the next step.'}</p>
    <div className="flex flex-wrap gap-3">
      <button className={primary} disabled={!!incomplete.length || ack.length !== problems.length || held || (scored && !items.length && !edition)}
        onClick={() => {
          const noun = scored ? 'Scored proposals' : 'directory';
          const message = edition
            ? 'Replace the approved ' + noun + ' for all active links now?'
            : 'Is check-in complete? Approve this ' + noun + ' for sharing?';
          if (window.confirm(message)) run(edition ? 'replace' : 'approve', {
            checkInComplete: true, hash, acknowledged: ack, revision: edition?.revision,
          });
        }}>
        {edition ? 'Approve replacement' : scored ? 'Approve Scored proposals' : 'Approve directory'}
      </button>
      <button className={style} onClick={back}>{edition ? 'Discard replacement' : 'Back to prepare'}</button>
    </div>
  </div>;
}

/** Scored links take the badge from the roster affiliation, with no flag step (decision 29). */
function ScoredRecipient({ member, items, cutoff, run, cycleLabel }) {
  const flags = member.affiliation?.trim() ? [member.affiliation.trim()] : [];
  return <div className="space-y-3">
    <p>{member.email} · {member.affiliation || 'No affiliation on file'}</p>
    <p>“Your institution” appears on proposals whose institution matches this affiliation exactly. Every proposal stays visible.</p>
    <Preview name={member.name} items={items} flags={flags} cycleLabel={cycleLabel} kind="scored" />
    <p>Creating a link gives anyone who has it access without signing in. No email is sent automatically.</p>
    <button className={primary} disabled={!cutoff}
      onClick={() => run('issue', { rosterId: member.rosterId, email: member.email, institutions: [], cutoff })}>
      Create personal link for {member.name}
    </button>
  </div>;
}

function Recipient({ member, items, cutoff, run, cycleLabel }) {
  const institutions = [...new Set(items.map(r => r.institution))].sort();
  // Each common name also answers to its formal name ("Trustees of Boston University").
  const aliases = new Map(institutions.map(i => [i, [i]]));
  for (const r of items) if (r.formalName && !aliases.get(r.institution).includes(r.formalName)) aliases.get(r.institution).push(r.formalName);
  const affiliation = member.affiliation?.trim().toLowerCase();
  const [flags,setFlags] = useState(() => institutions.filter(i => aliases.get(i).some(name => name.trim().toLowerCase() === affiliation)));
  const [search,setSearch] = useState('');
  return <div className="space-y-3">
    <p>{member.email} · {member.affiliation || 'No affiliation on file'}</p>
    <p>Review “Your institution” flags. These proposals remain accessible.</p>
    <p className="font-medium">{flags.join(', ') || 'No institutions flagged'}</p>
    <input className="rounded-lg border p-2" aria-label="Filter institutions" placeholder="Filter institutions" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="max-h-48 overflow-auto rounded-lg border p-3">
      {institutions.filter(i => aliases.get(i).some(name => name.toLowerCase().includes(search.toLowerCase()))).map(i =>
        <label key={i} className="block py-1"><input type="checkbox" checked={flags.includes(i)}
          onChange={e => setFlags(e.target.checked ? [...flags,i] : flags.filter(name => name !== i))} /> {i}</label>)}
    </div>
    <Preview key={JSON.stringify(flags)} name={member.name} items={items} flags={flags} cycleLabel={cycleLabel} />
    <p>Creating a link gives anyone who has it access without signing in. No email is sent automatically.</p>
    <button className={primary} disabled={!cutoff}
      onClick={() => run('issue', { rosterId: member.rosterId, email: member.email, institutions: flags, cutoff })}>
      Create personal link for {member.name}
    </button>
  </div>;
}

/**
 * Email one personal link from the sender's own mailbox (CSO or superuser),
 * or record that it went out by hand. Each link is emailed at most once;
 * to send again, revoke it and issue a new link.
 */
function LinkEmail({ call, link, status, refresh, setNotice }) {
  const [draft, setDraft] = useState(null);
  const [preview, setPreview] = useState(null);
  const [working, setWorking] = useState('');
  async function act(name, fn) {
    setWorking(name);
    setNotice('');
    try { await fn(); } catch (e) { setNotice(e.message); } finally { setWorking(''); }
  }
  // Refresh first: the overview clears the panel notice, so set it afterwards.
  const finish = async (response) => {
    setDraft(null);
    setPreview(null);
    await refresh();
    setNotice(response?.code === 'directory_email_unconfirmed' ? response.error : 'Email sent to ' + link.name + '.');
  };
  if (status?.state === 'sent') {
    return <p>Emailed {date(status.sentAt)}{status.resolvedManually ? ' (marked as sent)' : ''}. To send again, revoke this link and issue a new one.</p>;
  }
  if (status?.state === 'sent_by_hand') return <p>Sent by hand (recorded {date(status.sentAt)}). To send again, revoke this link and issue a new one.</p>;
  if (status?.state === 'send_requested') {
    return <div className="space-y-2">
      <p role="status">Email waiting for confirmation from Dynamics. If it is in your Sent Items, mark it as sent. If it is not, revoke this link and issue a new one.</p>
      <div className="flex gap-3">
        {status.previewHash && <button className={style} disabled={!!working} onClick={() => act('check', async () => {
          // Check only: this never sends. A send Dynamics shows as never sent frees the link.
          const result = await call('send-email', { operationId: status.operationId, previewHash: status.previewHash, reconcileOnly: true });
          await refresh();
          setNotice(result?.code === 'directory_email_unconfirmed' ? result.error
            : result?.notSent ? 'Dynamics shows this email was never sent. You can email the link again.'
            : 'Email confirmed as sent.');
        })}>Check again</button>}
        <button className={style} disabled={!!working} onClick={() => act('mark', async () => {
          if (!window.confirm('Did you find this email in your Sent Items?')) return;
          await call('mark-email-sent', { operationId: status.operationId });
          await refresh();
        })}>Mark as sent</button>
      </div>
    </div>;
  }
  if (!link.url) return null;
  if (preview) {
    return <div className="space-y-3 rounded-lg border border-blue-200 p-3">
      <p><strong>To:</strong> {preview.to} · <strong>From:</strong> {preview.from}</p>
      {preview.toSender && <p role="note">Outside Production, this email goes to you only.</p>}
      <p><strong>Subject:</strong> {preview.subject}</p>
      <iframe title={'Email preview for ' + link.name} sandbox="" srcDoc={preview.html} className="h-64 w-full rounded border" />
      <div className="flex gap-3">
        <button className={primary} disabled={!!working} onClick={() => act('send', async () =>
          finish(await call('send-email', { operationId: preview.operationId, previewHash: preview.previewHash })))}>
          {working === 'send' ? 'Sending…' : 'Send email'}
        </button>
        <button className={style} disabled={!!working} onClick={() => setPreview(null)}>Back to editing</button>
      </div>
    </div>;
  }
  if (draft) {
    return <div className="space-y-3 rounded-lg border border-blue-200 p-3">
      <label className="block">Subject
        <input className="mt-1 block w-full rounded-lg border p-2" value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} />
      </label>
      <label className="block">Message
        <textarea className="mt-1 block h-40 w-full rounded-lg border p-2" value={draft.message} onChange={e => setDraft({ ...draft, message: e.target.value })} />
      </label>
      <p className="text-sm text-gray-600">{'{{name}}'} becomes the recipient’s name. The link and your signature are added below the message.</p>
      <div className="flex flex-wrap gap-3">
        <button className={primary} disabled={!!working} onClick={() => act('prepare', async () =>
          setPreview(await call('prepare-email', { linkId: link.id, subject: draft.subject, message: draft.message })))}>Preview email</button>
        <button className={style} disabled={!!working} onClick={() => act('save', async () => {
          await call('save-email-template', { subject: draft.subject, message: draft.message });
          setNotice('Saved as your default wording.');
        })}>Save as my default</button>
        <button className={style} disabled={!!working} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </div>;
  }
  return <div className="flex flex-wrap gap-3">
    <button className={primary} disabled={!!working} onClick={() => act('template', async () => {
      const wording = await call('email-template');
      setDraft({ subject: wording.subject, message: wording.message });
    })}>Email this link</button>
    <button className={style} disabled={!!working} onClick={() => act('hand', async () => {
      if (!window.confirm('Record that the link for ' + link.name + ' was already sent outside the app? It cannot then be emailed from here.')) return;
      await call('sent-by-hand', { linkId: link.id });
      await refresh();
    })}>Mark as sent by hand</button>
  </div>;
}

/**
 * One cycle's panel for one kind: All proposals (courtesy) or Scored
 * proposals. The parent keys it by cycle and kind, so a change starts a fresh
 * panel and a late response never lands in another cycle's or kind's panel.
 */
export default function DirectoryStaff({ cycle, kind = 'courtesy' }) {
  const scored = kind === 'scored';
  const cycleLabel = cycleCodeToLabel(cycle) || cycle;
  const call = (action, params) => request(cycle, kind, action, params);
  const [state,setState] = useState(null);
  const [snapshot,setSnapshot] = useState(null);
  const [busy,setBusy] = useState('overview');
  const [notice,setNotice] = useState('');
  const [chosen,setChosen] = useState('');
  useEffect(() => {
    let live = true;
    call('overview').then(data => { if (live) setState(data); })
      .catch(e => { if (live) setNotice(e.message); })
      .finally(() => { if (live) setBusy(''); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by cycle and kind
  }, [cycle, kind]);

  async function run(action, params) {
    setBusy(action);
    setNotice('');
    try {
      const response = await call(action, params);
      if (action === 'check') setSnapshot(response.snapshot);
      else {
        setChosen('');
        if (action !== 'overview') {
          setSnapshot(null);
          setState(null);
        }
        const overview = action === 'overview' ? response : await call('overview');
        if (overview.edition) setSnapshot(null);
        setState(overview);
      }
    } catch (e) {
      setNotice(e.message);
    } finally { setBusy(''); }
  }
  const { edition, links = [], members, cutoff, emailStatus, canSend } = state || {};
  const available = (members || []).filter(m => !links.some(l => l.rosterId === m.rosterId || l.email === m.email));
  const member = available.find(m => String(m.rosterId) === chosen);
  const step = snapshot ? 1 : edition ? 2 : 0;
  const checking = busy === 'check' || busy === 'approve' || busy === 'replace';
  return <section className="space-y-5">
    <h2 className="text-xl font-semibold">{cycleLabel} {scored ? 'Scored proposals' : 'Board directory'}</h2>
    {state && <ol aria-label="Directory preparation" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
      {['Prepare','Review and approve','Share'].map((title,index) =>
        <li key={title} aria-current={step === index ? 'step' : undefined}
          className={'flex items-center gap-2 ' + (step === index ? 'font-semibold text-blue-800' : 'text-gray-600')}>
          <span className={'grid h-6 w-6 place-items-center rounded-full ' + (step === index ? 'bg-blue-800 text-white' : 'border border-gray-300')}>{index+1}</span>
          {title}
        </li>)}
    </ol>}
    {notice && <p role="status">{notice}</p>}
    {checking ? <Checking approving={busy !== 'check'} /> : busy && <p role="status">{busy === 'overview' ? 'Loading directory status…' : 'Updating directory…'}</p>}
    <fieldset disabled={!!busy} className="min-w-0 space-y-4">
      {state && !edition && !snapshot && !checking && <>
        <p className="max-w-2xl">{scored
          ? 'Check the Scored Research proposals and their recommendations to Chairs (Recommended Invite or Recommended Do Not Invite), and verify that their staff PDFs are available. Every ready proposal needs a decision first. You can preview the page before approving it.'
          : 'Check all Research proposals marked ready, regardless of score, and verify that their staff PDFs are available. You can preview the directory before approving it.'}</p>
        <button className={primary} onClick={() => run('check')}>Check proposals and PDFs</button>
        <p className="text-sm text-gray-600">This takes a few minutes. Keep this tab open. Nothing will be shared.</p>
      </>}
      {snapshot && <>
        <p>{edition ? 'Review the replacement. The approved directory stays available until you approve this version.' :
          checking || notice ? 'Showing the last completed check.' : 'Review the results and preview the directory. Nothing has been shared.'}</p>
        <Publication key={snapshot.hash} snapshot={snapshot} run={run} edition={edition} cycleLabel={cycleLabel} kind={kind} back={() => { setSnapshot(null); setNotice(''); }} />
      </>}
      {edition && !snapshot && <>
        <h3 className="font-semibold">{edition.items.length} {edition.items.length === 1 ? 'proposal' : 'proposals'} approved on {date(edition.approved_at)}</h3>
        {available.length > 0 && <p>Select a board member, review their institution flags and create a personal link.</p>}
        {cutoff ? <p>Access expires {date(cutoff)} for new links</p> : <p>Access expiration unavailable. Refresh to retry before creating a link.</p>}
        {links.some(link => link.url) && <p>{canSend ? 'Email each personal link from here, or copy it into your own email to the named recipient.' : 'Copy each personal link into your own email to the named recipient. The CSO or a superuser can also email it from here.'} Anyone with the link can open {scored ? 'the page' : 'the directory'} without signing in.</p>}
        {canSend && links.length > 0 && !emailStatus && <p role="alert">Email status unavailable. Refresh before sending.</p>}
        {links.map(link => <div key={link.id} className="space-y-3 rounded-lg border p-4">
          <h3 className="font-semibold">{link.name} · {link.email}</h3>
          <p>Expires {date(link.expiresAt)} · {link.institutions.join(', ') || 'No institutions flagged'}</p>
          <Preview name={link.name} items={edition.items} flags={link.institutions} cycleLabel={cycleLabel} kind={kind} />
          {cutoff && Date.parse(cutoff) !== Date.parse(link.expiresAt) && <p>Meeting date changed. <button className={style}
            onClick={() => run('adjust',{linkId: link.id, cutoff})}>Update expiration</button></p>}
          <div className="flex gap-3">
            {link.url ? <button className={primary} onClick={async () => {
              try { await navigator.clipboard.writeText(link.url); setNotice('Copied link for ' + link.name); }
              catch { setNotice('Clipboard unavailable. Allow clipboard access and retry.'); }
            }}>Copy link</button> : <span>Expired or unavailable. Revoke before reissuing.</span>}
            <button className={style} onClick={() => { if (window.confirm('Revoke access for ' + link.name + '?')) run('revoke',{linkId:link.id}); }}>Revoke</button>
          </div>
          {canSend && emailStatus && <LinkEmail call={call} link={link} status={emailStatus[link.id]} refresh={() => run('overview')} setNotice={setNotice} />}
          {!canSend && emailStatus?.[link.id] && <p>{emailStatus[link.id].byHand ? 'Sent by hand.' : emailStatus[link.id].state === 'sent' ? 'Emailed ' + date(emailStatus[link.id].sentAt) + '.' : 'Email waiting for confirmation.'}</p>}
        </div>)}
        {members?.length === 0 && !links.length && <p>No board members are available.</p>}
        {!members && <p>Recipient roster unavailable. Refresh to retry.</p>}
        {available.length > 0 && <label className="block">Board member
          <select value={chosen} className="ml-2 max-w-full rounded-lg border p-2" onChange={e => setChosen(e.target.value)}>
            <option value="">Select a recipient</option>
            {available.map(m => <option key={m.rosterId} value={m.rosterId}>{m.name}</option>)}
          </select>
        </label>}
        {member && (scored
          ? <ScoredRecipient key={chosen} member={member} items={edition.items} cutoff={cutoff} run={run} cycleLabel={cycleLabel} />
          : <Recipient key={chosen} member={member} items={edition.items} cutoff={cutoff} run={run} cycleLabel={cycleLabel} />)}
        <div className="border-t pt-4 space-y-2">
          <p>Prepare a replacement for review. Existing links will keep showing the approved {scored ? 'Scored proposals' : 'directory'}.</p>
          <button className={style} onClick={() => run('check', {revision:edition.revision})}>Check again</button>
        </div>
      </>}
      {!busy && ((edition && !snapshot) || notice || !state) && <button className={style} onClick={() => run('overview')}>Refresh status</button>}
    </fieldset>
  </section>;
}
