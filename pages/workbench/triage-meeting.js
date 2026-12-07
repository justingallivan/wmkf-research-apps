/**
 * J27 triage meeting screen (slice 2a), opened from the Initial Assessment tab with
 * `?cycleCode=`. The server validates the cycle; there is no cycle literal here.
 */
import { useRouter } from 'next/router';
import Layout from '../../shared/components/Layout';
import RequireAppAccess from '../../shared/components/RequireAppAccess';
import TriageMeeting from '../../shared/components/workbench/TriageMeeting';
import { cycleCodeToLabel } from '../../lib/utils/cycle-code';

function MeetingPage() {
  const router = useRouter();
  const cycleCode = typeof router.query.cycleCode === 'string' ? router.query.cycleCode : '';
  const cycleName = cycleCode ? cycleCodeToLabel(cycleCode) || cycleCode : '';
  return (
    <Layout title={cycleName ? `Triage meeting · ${cycleName}` : 'Triage meeting'} maxWidth="6xl">
      <h1 className="mb-4 text-2xl font-semibold text-gray-900">Triage meeting{cycleName ? ` · ${cycleName}` : ''}</h1>
      {!router.isReady ? null : cycleCode
        ? <TriageMeeting key={cycleCode} cycleCode={cycleCode} />
        : <p className="text-sm text-gray-700">Open the triage meeting from the Initial Assessment tab of a 2027 or later cycle.</p>}
    </Layout>
  );
}

export default function TriageMeetingPage() {
  return (
    <RequireAppAccess appKey="reviewers">
      <MeetingPage />
    </RequireAppAccess>
  );
}
