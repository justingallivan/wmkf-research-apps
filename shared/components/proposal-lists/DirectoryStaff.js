import { requestJson } from '../../utils/api-request';
import { useEffect, useState } from 'react';
import Directory from './Directory';

const style = 'rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-50 disabled:opacity-50';
const date = value => value ? new Date(value).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', timeZoneName: 'short' }) : 'Unavailable';

async function request(action, params = {}) {
  return requestJson('/api/workbench/board-directory', { method: 'POST', body: { action, ...params } });
}

function Preview({ items, name, flags = [] }) {
  return <details className="rounded-lg border">
    <summary className="cursor-pointer p-3 text-blue-800">Preview directory for {name}</summary>
    <Directory name={name} items={items.map(item => ({ ...item, own: flags.includes(item.institution), unavailable: Boolean(item.problem) }))} />
  </details>;
}

function Publication({ snapshot, run }) {
  const [ack, setAck] = useState([]);
  const { items, pending, incomplete, excluded, hash } = snapshot;
  const problems = items.filter(item => item.problem);
  const marked = [], uncertain = [];
  for (const row of excluded) {
    if (['marker_and_run_valid', 'synthetic_run_missing_or_invalid'].includes(row.reason)) marked.push('#' + row.number);
    else uncertain.push(row);
  }
  return <div className="space-y-3">
    <h3 className="text-lg font-semibold">{items.length} ready · {pending.length} pending</h3>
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
    <Preview items={items} name="Board member" />
    <p>Approval fixes membership and metadata for both members. Staff PDF corrections will appear automatically.</p>
    <button className={style} disabled={!!incomplete.length || ack.length !== problems.length}
      onClick={() => { if (window.confirm('Check-in complete? Recheck and permanently approve this edition?')) run('approve', { checkInComplete: true, hash, acknowledged: ack }); }}>
      Recheck and approve
    </button>
  </div>;
}

function Recipient({ member, items, cutoff, run }) {
  const institutions = [...new Set(items.map(r => r.institution))].sort();
  const [flags,setFlags] = useState(() => institutions.filter(i => i.trim().toLowerCase() === member.affiliation?.trim().toLowerCase()));
  const [search,setSearch] = useState('');
  return <div className="space-y-3">
    <p>{member.email} · {member.affiliation || 'No affiliation on file'}</p>
    <p>Review “Your institution” flags. These proposals remain accessible.</p>
    <p className="font-medium">{flags.join(', ') || 'No institutions flagged'}</p>
    <input className="rounded-lg border p-2" aria-label="Filter institutions" placeholder="Filter institutions" value={search} onChange={e => setSearch(e.target.value)} />
    <div className="max-h-48 overflow-auto rounded-lg border p-3">
      {institutions.filter(i => i.toLowerCase().includes(search.toLowerCase())).map(i =>
        <label key={i} className="block py-1"><input type="checkbox" checked={flags.includes(i)}
          onChange={e => setFlags(e.target.checked ? [...flags,i] : flags.filter(name => name !== i))} /> {i}</label>)}
    </div>
    <Preview key={JSON.stringify(flags)} name={member.name} items={items} flags={flags} />
    <button className={style} disabled={!cutoff}
      onClick={() => run('issue', { rosterId: member.rosterId, email: member.email, institutions: flags, cutoff })}>
      Create personal link for {member.name}
    </button>
  </div>;
}

export default function DirectoryStaff() {
  const [state,setState] = useState(null);
  const [snapshot,setSnapshot] = useState(null);
  const [busy,setBusy] = useState('overview');
  const [notice,setNotice] = useState('');
  const [chosen,setChosen] = useState('');
  useEffect(() => {
    let live = true;
    request('overview').then(data => { if (live) setState(data); })
      .catch(e => { if (live) setNotice(e.message); })
      .finally(() => { if (live) setBusy(''); });
    return () => { live = false; };
  }, []);

  async function run(action, params) {
    setBusy(action);
    setNotice('');
    setSnapshot(null);
    try {
      const response = await request(action,params);
      if (action === 'check') setSnapshot(response.snapshot);
      else {
        setChosen('');
        setState(null);
        setState(action === 'overview' ? response : await request('overview'));
      }
    } catch (e) {
      setNotice(e.message);
    } finally { setBusy(''); }
  }
  const { edition, links = [], members, cutoff } = state || {};
  const available = (members || []).filter(m => !links.some(l => l.rosterId === m.rosterId || l.email === m.email));
  const member = available.find(m => String(m.rosterId) === chosen);
  return <section className="space-y-4">
    <h2 className="text-xl font-semibold">June 2027 Board directory</h2>
    <p>All ready Research proposals, regardless of scoring. Each link gives access without sign-in. Copy it into your own email.</p>
    {notice && <p role="status">{notice}</p>}
    {busy && <p role="status">{['check','approve'].includes(busy) ? 'Checking SharePoint files. Keep this tab open for a few minutes…' : 'Working…'}</p>}
    <fieldset disabled={!!busy} className="min-w-0 space-y-4">
      <button className={style} onClick={() => run('overview')}>Refresh status</button>
      {state && <p>Calendar cutoff · {date(cutoff)}</p>}
      {state && !edition && <div><button className={style} onClick={() => run('check')}>Check proposals and PDFs</button></div>}
      {snapshot && <Publication snapshot={snapshot} run={run} />}
      {edition && <>
        <p>{edition.items.length} proposals approved {date(edition.approved_at)}</p>
        {links.map(link => <div key={link.id} className="space-y-3 rounded-lg border p-4">
          <h3 className="font-semibold">{link.name} · {link.email}</h3>
          <p>Expires {date(link.expiresAt)} · {link.institutions.join(', ') || 'No institutions flagged'}</p>
          <Preview name={link.name} items={edition.items} flags={link.institutions} />
          {cutoff && Date.parse(cutoff) !== Date.parse(link.expiresAt) && <p>Meeting date changed. <button className={style}
            onClick={() => run('adjust',{linkId: link.id, cutoff})}>Apply calendar cutoff</button></p>}
          <div className="flex gap-3">
            {link.url ? <button className={style} onClick={async () => {
              try { await navigator.clipboard.writeText(link.url); setNotice('Copied link for ' + link.name); }
              catch { setNotice('Clipboard unavailable. Allow clipboard access and retry.'); }
            }}>Copy link</button> : <span>Expired or unavailable. Revoke before reissuing.</span>}
            <button className={style} onClick={() => { if (window.confirm('Revoke access for ' + link.name + '?')) run('revoke',{linkId:link.id}); }}>Revoke</button>
          </div>
        </div>)}
        {!members && <p>Recipient roster unavailable. Refresh to retry.</p>}
        <label className="block">Board member
          <select value={chosen} className="ml-2 max-w-full rounded-lg border p-2" onChange={e => setChosen(e.target.value)}>
            <option value="">Select a recipient</option>
            {available.map(m => <option key={m.rosterId} value={m.rosterId}>{m.name}</option>)}
          </select>
        </label>
        {member && <Recipient key={chosen} member={member} items={edition.items} cutoff={cutoff} run={run} />}
      </>}
    </fieldset>
  </section>;
}
