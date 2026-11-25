import { useState } from 'react';
import Layout from '../../shared/components/Layout';
import RequireAppAccess from '../../shared/components/RequireAppAccess';
import FindMailboxReview from '../../shared/components/reviewers/FindMailboxReview';

export default function ContactRehearsal() {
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
  return { props: {} };
}
