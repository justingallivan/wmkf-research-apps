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
 * proposal lists (owner, 2026-12-02). Each tick saves on its own. Beside a
 * ticked name, its email status comes from the same server projection as
 * that tab (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md); unticking a
 * name whose link has gone out asks first, since the link stops working.
 * The section is hidden where proposal lists are off (503). A read-only
 * Preview deployment shows the ticks disabled (the server refuses them too).
 * Mounted keyed by request ID, so a request change remounts it.
 */
// `step` (layout v2): inside the "What to do here" card's Suggest advisors step, which carries
// the heading; no card or heading of its own.
export default function AdvisorPicks({ requestId, step = false }) {
  const [state, setState] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [saving, setSaving] = useState(null);
  const [error, setError] = useState('');
  const [confirmUntick, setConfirmUntick] = useState(null);
  const mounted = useRef(true);
  const listRef = useRef(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    requestJson(`${endpoint}?requestId=${encodeURIComponent(requestId)}`)
      .then(result => { if (active) setState(result); })
      .catch(failure => {
        if (!active) return;
        if (failure.status === 503) setHidden(true);
        else setError('We couldn’t load the advisor list.');
      });
    return () => { active = false; mounted.current = false; };
  }, [requestId, reload]);

  async function toggle(rosterId, picked) {
    if (saving !== null) return;
    setSaving(rosterId); setError(''); setConfirmUntick(null);
    try {
      const result = await requestJson(endpoint, {
        method: 'POST',
        body: { action: 'pick', requestId, rosterId, picked },
        fallbackMessage: 'Could not save that advisor.',
      });
      if (mounted.current) setState(result);
    } catch (failure) {
      if (mounted.current) setError(failure.status === 409
        ? 'The advisor list may have changed. Reload it to check your selection.'
        : 'We couldn’t confirm that change. Reload the advisor list to check your selection.');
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
  return <section ref={listRef} tabIndex={-1} aria-label="Advisors recommended to consult" className={step ? '' : 'rounded-xl border border-gray-200 bg-white p-5'}>
    {!step && <h2 className="text-lg font-semibold">Advisors recommended to consult</h2>}
    <p className="mt-1 text-sm text-gray-600">Tick who should read this proposal. Each tick saves as you click; the CSO emails them from Share Proposals, so ticking contacts no one.{' '}
      <Link href="/proposal-lists?tab=advisors" className="text-blue-700 underline">Open in Share Proposals</Link></p>
    {!state && !error && <p role="status" className="mt-2 text-sm">Loading advisors…</p>}
    {state && !advisorList.length && <p className="mt-2 text-sm text-gray-600">No Board members or consultants are offered.</p>}
    {groups.filter(([, advisors]) => advisors.length).map(([label, advisors]) => (
      <div key={label} className="mt-3">
        <h4 className="text-sm font-medium text-gray-900">{label}</h4>
        <ul className="mt-1 space-y-1">
          {advisors.map(advisor => (
            <li key={advisor.rosterId} className="flex flex-wrap items-center gap-2 text-sm">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={advisor.picked} disabled={saving !== null || state.readOnly || Boolean(error)}
                  onChange={event => {
                    if (!event.target.checked && linkWentOut(advisor.email)) setConfirmUntick(advisor.rosterId);
                    else toggle(advisor.rosterId, event.target.checked);
                  }} />
                {advisor.name}
              </label>
              {advisor.picked && (advisor.pickedBy || advisor.pickedAt) && <span className="text-xs text-gray-500">
                Asked{advisor.pickedBy ? ` by ${advisor.pickedBy}` : ''}{advisor.pickedAt ? ` on ${formatDate(advisor.pickedAt)}` : ''}
              </span>}
              {advisor.picked && <EmailStatus email={advisor.email} />}
              {confirmUntick === advisor.rosterId && (
                <span className="flex w-full flex-wrap items-center gap-2 rounded border border-amber-200 bg-amber-50 px-2 py-1 text-amber-900">
                  Their link to this proposal stops working.
                  <button type="button" className="font-medium underline" disabled={saving !== null} onClick={() => toggle(advisor.rosterId, false)}>Untick</button>
                  <button type="button" className="underline" onClick={() => setConfirmUntick(null)}>Keep</button>
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>
    ))}
    {state?.emailStatusUnavailable && <p className="mt-2 text-xs text-gray-600">Email statuses could not be loaded.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}{' '}
      <button type="button" className="font-medium underline" disabled={saving !== null} onClick={() => {
        listRef.current?.focus();
        setConfirmUntick(null); setState(null); setError(''); setReload(n => n + 1);
      }}>{state ? 'Reload list' : 'Try again'}</button>
    </p>}
  </section>;
}

/** A link for this tick has gone out (sent, or copied by the old Copy email). */
function linkWentOut(email) {
  return email?.status === 'sent' || email?.status === 'no_record';
}

/** One status per ticked name, from the server's email projection. */
function EmailStatus({ email }) {
  if (!email) return null;
  let text = null;
  if (email.noEmail) text = 'No email on the roster';
  else if (email.status === 'sent') text = `${email.kind === 'test' ? 'Test sent to you' : 'Emailed'} ${formatDate(email.sentAt)}`.trim();
  else if (email.status === 'no_record') text = 'No recorded send';
  else if (email.status === 'unclassified') text = 'Cannot tell whether this is a test request, so it cannot be sent';
  else if (email.status === 'new') text = 'Waiting for the CSO';
  return text ? <span className="text-xs text-gray-700">· {text}</span> : null;
}

function formatDate(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
