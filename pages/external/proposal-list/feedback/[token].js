import { requestEnvelope } from '../../../../shared/utils/api-request';
import { useRouter } from 'next/router';
import Head from 'next/head';
import { useEffect, useState } from 'react';
import Directory from '../../../../shared/components/proposal-lists/Directory';

function Reader({ endpoint }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    requestEnvelope(endpoint, { signal: controller.signal }).then(response => {
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setError(response.status === 401 ? 'This link is inactive. Please contact the Foundation.' : 'Could not load the proposals. Please try again in a minute.');
        return;
      }
      setData(response.data);
    }).catch(() => { if (!controller.signal.aborted) setError('Please refresh to try again.'); });
    return () => controller.abort();
  }, [endpoint]);
  if (data) return <Directory {...data} endpoint={endpoint} />;
  return <p role="status" className="p-10">{error || 'Loading proposals…'}</p>;
}

export default function FeedbackPage() {
  const { token } = useRouter().query;
  return <main>
    <Head><title>Feedback request · W. M. Keck Foundation</title><meta name="robots" content="noindex,nofollow" /><meta name="referrer" content="no-referrer" /></Head>
    {typeof token === 'string' && <Reader key={token} endpoint={'/api/external/proposal-list/feedback/' + encodeURIComponent(token)} />}
  </main>;
}
