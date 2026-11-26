import { useEffect, useState } from 'react';
import Layout from '../../shared/components/Layout';
import RequireAppAccess from '../../shared/components/RequireAppAccess';
import FindMailboxReview from '../../shared/components/reviewers/FindMailboxReview';

function SupervisedLookup({ requestId }) {
  const [rows, setRows] = useState([]);
  const [results, setResults] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load() {
    const response = await fetch('/api/workbench/reviewer-roster?requestId=' + encodeURIComponent(requestId), {cache:'no-store'});
    const body = await response.json();
    if (!response.ok || !Array.isArray(body.active)) throw Error(body.error || 'Could not load the roster');
    setRows(body.active.filter(row => row.findProfileReview?.reason === 'search_ownership'));
  }
  useEffect(() => { load().catch(err => setError(err.message)); }, [requestId]);
  async function act(row, confirm) {
    setBusy(true);
    setError('');
    const key = row.candidateKey;
    const previous = results[key];
    try {
      const response = await fetch('/api/workbench/reviewer-roster', {method:'PATCH', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({requestId, candidateKey:key, action:confirm ? 'confirm_directory_contact' : 'lookup_directory_contact',
          updates:confirm ? {email:previous.proof.email, sourceUrl:previous.proof.sourceUrl, revision:previous.revision} : undefined})});
      const body = await response.json();
      if (!response.ok) throw Error(body.error || 'Contact verification failed');
      setResults(current => ({...current,[key]:body}));
      if (confirm) await load();
    } catch (err) { setError(err.message); setResults(current => ({...current,[key]:null})); }
    finally { setBusy(false); }
  }
  return <section><h2>Staff-supervised contact verification</h2>
    {error && <p role="alert">{error}</p>}
    {rows.map(row => {
      const result = results[row.candidateKey];
      const proof = result?.proof;
      return <article key={row.candidateKey} className="my-4 rounded border p-3"><h3>{row.name}</h3>
        <p>Saved address: {row.email || 'None'}</p>
        <p>Identity: {row.identityStatus || 'Unknown'} · Eligibility: {row.eligibilityStatus || row.contactEnrichment?.eligibilityStatus || 'Unknown'}</p>
        {row.hasCoauthorCOI && <p>Coauthor relationship hold</p>}
        {row.hasInstitutionCOI && <p>Institution relationship hold</p>}
        {row.addressTrustReceipt?.evidenceUrl && <a href={row.addressTrustReceipt.evidenceUrl} target="_blank" rel="noreferrer">Saved ownership evidence</a>}
        {!row.email && <button disabled={busy} onClick={() => act(row,false)}>Verify institutional email</button>}
        {proof && <p>{[proof.status, proof.failedStage, proof.httpStatus, proof.errorCode].filter(Boolean).join(' · ')} in {(proof.elapsedMs / 1000).toFixed(3)} seconds {proof.email}</p>}
        {proof?.sourceUrl && <a href={proof.sourceUrl} target="_blank" rel="noreferrer">Review institutional evidence</a>}
        {!row.email && proof?.status === 'found' && <button disabled={busy} onClick={() => act(row,true)}>Confirm ownership and save address</button>}
      </article>;
    })}
  </section>;
}

export default function ContactRehearsal({ requestId = null }) {
  const [cases, setCases] = useState([]);
  const [error, setError] = useState('');
  async function loadPacket(event) {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 1000000) throw new Error();
      const packet = JSON.parse(await file.text());
      if (packet.version !== 1 || !Array.isArray(packet.cases) || !packet.cases.every(row =>
        typeof row.name === 'string' && typeof row.institution === 'string' &&
        typeof row.before === 'string' && typeof row.assessment === 'string' && row.review &&
        typeof row.review.reason === 'string' && Array.isArray(row.review.pages) &&
        (!row.review.profile || typeof row.review.profile.email === 'string'))) throw new Error();
      setCases(packet.cases);
      setError('');
    } catch {
      setCases([]);
      setError('Choose a valid contact rehearsal packet.');
    }
  }
  return (
    <RequireAppAccess appKey="reviewers">
      <Layout title="Reviewer contact rehearsal">
        <main className="mx-auto max-w-3xl space-y-5 p-6">
          <h1 className="text-2xl font-semibold">Reviewer contact rehearsal</h1>
          {requestId && <SupervisedLookup requestId={requestId} />}
          <label className="block">Open the rehearsal packet from your computer. Your browser reads it locally.
            <input className="mt-2 block" type="file" accept=".json" onChange={loadPacket} />
          </label>
          {error && <p role="alert">{error}</p>}
          {cases.map(row => (
            <section key={row.name} className="rounded border p-4">
              <h2 className="text-lg font-semibold">{row.name}</h2>
              <p>Previous contact result: {row.before}</p>
              <FindMailboxReview name={row.name} institution={row.institution} review={row.review} />
              <p className="mt-2">Independent check: {row.assessment}</p>
            </section>
          ))}
        </main>
      </Layout>
    </RequireAppAccess>
  );
}

export async function getServerSideProps() {
  if (process.env.VERCEL_ENV !== 'preview' && process.env.NODE_ENV !== 'development') return { notFound: true };
  const { classifyTarget } = await import('../../lib/dataverse/core/interlock');
  return { props: {requestId: process.env.VERCEL_ENV === 'preview' && classifyTarget(process.env.DYNAMICS_URL) === 'sandbox'
    ? process.env.J27_CONTACT_REHEARSAL_REQUEST_ID || null : null} };
}
