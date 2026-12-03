import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { requestJson } from '../../utils/api-request';

const endpoint = '/api/workbench/proposal-lists';

/**
 * Advisor picks at any stage (owner decisions 2026-11-19; D83 (11), 2026-12-01):
 * any staff member ticks the Board members and consultants they recommend be
 * consulted on this proposal (a recommendation, not a record that anyone was
 * asked), which records who ticked and when. Ticks are collated per advisor
 * on /proposal-lists (Advisors to consult tab, linked from here) for the CSO, who sends the emails; they do not highlight
 * proposal lists (owner, 2026-12-02). Each tick saves on its own.
 * The section is hidden where proposal lists are off (503). A read-only
 * Preview deployment shows the ticks disabled (the server refuses them too).
 * Mounted keyed by request ID, so a request change remounts it.
 */
export default function AdvisorPicks({ requestId }) {
  const [state, setState] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState('');
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    requestJson(`${endpoint}?requestId=${encodeURIComponent(requestId)}`)
      .then(result => { if (mounted.current) setState(result); })
      .catch(failure => {
        if (!mounted.current) return;
        if (failure.status === 503) setHidden(true);
        else setError(failure.message);
      });
    return () => { mounted.current = false; };
  }, [requestId]);

  async function toggle(rosterId, picked) {
    if (saving !== null) return;
    setSaving(rosterId); setError('');
    try {
      const result = await requestJson(endpoint, {
        method: 'POST',
        body: { action: 'pick', requestId, rosterId, picked },
        fallbackMessage: 'Could not save that advisor.',
      });
      if (mounted.current) setState(result);
    } catch (failure) {
      if (mounted.current) setError(failure.message);
    } finally {
      if (mounted.current) setSaving(null);
    }
  }

  if (hidden) return null;
  const advisorList = Array.isArray(state?.advisors) ? state.advisors : [];
  const groups = state ? [
    ['Board members', advisorList.filter(advisor => advisor.roleType === 'Board')],
    ['Consultants', advisorList.filter(advisor => advisor.roleType === 'Consultant')],
  ] : [];
  return <section aria-label="Advisors recommended to consult" className="mt-4 border-t pt-4">
    <h3 className="text-lg font-semibold">Advisors recommended to consult</h3>
    <p className="text-sm text-gray-600">Tick a Board member or consultant you recommend consulting on this proposal. Ticking does not contact them. The CSO sees every tick under Share Proposals and sends the proposals by email.{' '}
      <Link href="/proposal-lists?tab=advisors" className="text-blue-700 underline">See all advisor recommendations</Link></p>
    {!state && !error && <p role="status" className="mt-2 text-sm">Loading advisors…</p>}
    {state && !advisorList.length && <p className="mt-2 text-sm text-gray-600">No Board members or consultants are offered.</p>}
    {groups.filter(([, advisors]) => advisors.length).map(([label, advisors]) => (
      <div key={label} className="mt-3">
        <h4 className="text-sm font-medium text-gray-900">{label}</h4>
        <ul className="mt-1 space-y-1">
          {advisors.map(advisor => (
            <li key={advisor.rosterId} className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={advisor.picked} disabled={saving !== null || state.readOnly}
                  onChange={event => toggle(advisor.rosterId, event.target.checked)} />
                {advisor.name}
              </label>
              {advisor.picked && (advisor.pickedBy || advisor.pickedAt) && <span className="text-xs text-gray-500">
                Asked{advisor.pickedBy ? ` by ${advisor.pickedBy}` : ''}{advisor.pickedAt ? ` on ${formatDate(advisor.pickedAt)}` : ''}
              </span>}
            </li>
          ))}
        </ul>
      </div>
    ))}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
  </section>;
}

function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
