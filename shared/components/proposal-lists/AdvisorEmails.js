/**
 * Feedback requests tab (docs/plans/J27_ADVISOR_EMAILS_PLAN_2026-12-03.md,
 * decision 22). Program directors tick advisors on a proposal; the CSO
 * reviews one advisor at a time here and sends their proposals by email
 * through Dynamics. Test requests are hidden unless staff choose to show
 * them (owner, 2026-12-06; the same remembered choice and link as every staff
 * list). Shown, Factory test requests carry a TEST label and are sent only to
 * the signed-in staff member. A proposal is hidden only when it is a test
 * request outside the ordinary send, so nothing an advisor would receive is
 * ever hidden. Every rule is enforced by the server; this page mirrors it.
 */
import { WritingField } from '../EditorFocus';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Card } from '../Layout';
import { requestJson } from '../../utils/api-request';
import { cycleCodeToLabel } from '../../../lib/utils/cycle-code';

const cycleName = (code) => cycleCodeToLabel(code) || code;
import TestRequestsToggle, { ONLY_HIDDEN_TESTS } from '../workbench/TestRequestsToggle';
import { useShowTestRequests } from '../../utils/useShowTestRequests';

/** A test request that no ordinary email would include (isolation off makes every proposal ordinary). */
const isHideableTest = (proposal) => proposal.isTestRequest === true && proposal.kind !== 'ordinary';
const NO_TEST = { total: 0, newCount: 0, lastSentAt: null };

/**
 * The advisors as listed: hidden test proposals removed, their test counts
 * cleared, and an advisor left with nothing to show dropped. An unconfirmed
 * send always stays, since it blocks the next email.
 */
export function listedAdvisors(advisors, showTests) {
  if (showTests) return advisors;
  return advisors
    .map((advisor) => ({
      ...advisor,
      proposals: advisor.proposals.filter((p) => !isHideableTest(p)),
      test: { ...advisor.test, ...NO_TEST },
    }))
    .filter((advisor) => advisor.proposals.length > 0 || advisor.ordinary.unresolved || advisor.test.unresolved);
}

/** Distinct test requests the switch hides or shows. */
export function hideableTestCount(advisors) {
  return new Set(advisors.flatMap((a) => a.proposals.filter(isHideableTest).map((p) => p.requestId))).size;
}

const API = '/api/workbench/proposal-lists';

function formatDay(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatMeeting(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day || '')) return '';
  return new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function roleLabel(roleType) {
  if (roleType === 'Board') return 'Board member';
  if (roleType === 'Consultant') return 'Consultant';
  return null;
}

function ProposalStatus({ proposal }) {
  if (proposal.status === 'sent') return <span className="text-xs text-gray-600">{proposal.kind === 'test' ? 'Test sent to you' : 'Emailed'} {formatDay(proposal.sentAt)}</span>;
  if (proposal.status === 'no_record') return <span className="text-xs text-gray-600">No recorded send</span>;
  if (proposal.status === 'unclassified') return <span className="text-xs text-amber-800">Cannot tell whether this is a test request, so it cannot be sent</span>;
  if (proposal.status === 'closed') return null;
  return <span className="text-xs font-medium text-gray-900">New</span>;
}

function TestLabel() {
  return <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900">TEST</span>;
}

/** Why an advisor cannot be emailed (ordinary), or null. */
function blockedReason(advisor) {
  if (!advisor.onRoster) return 'No longer on the roster, so they cannot be emailed.';
  if (!advisor.email) return 'No email address on the roster.';
  return null;
}

/** Switch off every live link of one advisor (ordinary, or the actor's own test links). */
function SwitchOff({ cycle, kind, rosterId, name, count, onChanged }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!count) return null;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await requestJson(API, { method: 'POST', body: { action: 'advisor-revoke', cycle, kind, rosterId } });
      setConfirm(false);
      onChanged();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-1 text-sm">
      <span className="text-xs text-gray-600">{count} {kind === 'test' ? 'test ' : ''}proposal{count === 1 ? '' : 's'} with active access</span>{' '}
      <Button variant="link" disabled={busy} onClick={() => setConfirm(true)}>Switch off {kind === 'test' ? 'test ' : ''}links</Button>
      {confirm && (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p>Switch off {name}’s {kind === 'test' ? 'test ' : ''}links? Their {kind === 'test' ? 'test ' : ''}feedback requests and individual {kind === 'test' ? 'test ' : ''}proposal links for this cycle will stop opening.</p>
          <div className="mt-2 flex gap-2">
            <Button variant="danger" size="sm" loading={busy} onClick={run}>Switch off links</Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirm(false)}>Keep links</Button>
          </div>
        </div>
      )}
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}

/**
 * An email Dynamics has not confirmed: check again (re-runs the same send,
 * which reconciles), or mark it sent after finding it in Sent Items.
 */
function PendingSend({ pending, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [confirmMark, setConfirmMark] = useState(false);
  const act = async (body) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await requestJson(API, { method: 'POST', body });
      if (result.code === 'advisor_email_unconfirmed') setMessage(result.error);
      else onChanged();
    } catch (e) {
      setMessage(e.message);
    } finally {
      setBusy(false);
      setConfirmMark(false);
    }
  };
  return (
    <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
      <p>An email to this person{pending.sendRequestedAt ? ` (${formatDay(pending.sendRequestedAt)})` : ''} is not confirmed by Dynamics yet. No other email can go to them until it is.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        {pending.previewHash && (
          <Button size="sm" loading={busy} onClick={() => act({ action: 'advisor-email-send', operationId: pending.operationId, previewHash: pending.previewHash })}>Check again</Button>
        )}
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirmMark(true)}>Mark as sent</Button>
      </div>
      {confirmMark && (
        <div className="mt-2">
          <p>Only mark it as sent if you found it in your Sent Items.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" loading={busy} onClick={() => act({ action: 'advisor-email-mark-sent', operationId: pending.operationId })}>It is in Sent Items</Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirmMark(false)}>Cancel</Button>
          </div>
        </div>
      )}
      {message && <p className="mt-2">{message}</p>}
    </div>
  );
}

/**
 * Review and send, for one advisor and kind. Mounted keyed by advisor and
 * kind, so a different advisor never sees this one's preview. Any change to
 * the wording or the proposals drops the preview; a response is applied only
 * if it answers the newest request.
 */
export function AdvisorReview({ cycle, kind, advisor, meetingDate, onChanged, onClose }) {
  const proposals = advisor.proposals.filter((p) => p.kind === kind);
  const fresh = proposals.filter((p) => p.status !== 'sent');
  const earlier = proposals.filter((p) => p.status === 'sent');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [templateNote, setTemplateNote] = useState(null);
  const [templateReady, setTemplateReady] = useState(false);
  const [preview, setPreview] = useState(null);
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [confirmRemove, setConfirmRemove] = useState(null);
  const [candidates, setCandidates] = useState(null);
  const [addId, setAddId] = useState('');
  const seq = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    requestJson(`${API}?advisorEmailTemplate=1`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted) return;
        setSubject(data.template.subject);
        setMessage(data.template.message);
        setTemplateReady(true);
      })
      .catch((e) => { if (e?.name !== 'AbortError' && !controller.signal.aborted) setError(e.message); });
    requestJson(`${API}?advisorEmailProposals=1&cycle=${encodeURIComponent(cycle)}&kind=${encodeURIComponent(kind)}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setCandidates(data.proposals || []); })
      .catch(() => { if (!controller.signal.aborted) setCandidates([]); });
    return () => controller.abort();
  }, [cycle, kind]);

  const dropPreview = () => {
    seq.current += 1;
    setPreview(null);
    setConfirmSend(false);
  };

  const prepare = async () => {
    const mine = ++seq.current;
    setBusy('preview');
    setError(null);
    setNotice(null);
    try {
      const result = await requestJson(API, {
        method: 'POST',
        body: { action: 'advisor-email-prepare', cycle, kind, rosterId: advisor.rosterId, subject, message },
      });
      if (mounted.current && mine === seq.current) setPreview(result);
    } catch (e) {
      if (mounted.current && mine === seq.current) setError(e.message);
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const send = async () => {
    if (!preview) return;
    const mine = seq.current;
    setBusy('send');
    setError(null);
    try {
      const result = await requestJson(API, {
        method: 'POST',
        body: { action: 'advisor-email-send', operationId: preview.operationId, previewHash: preview.previewHash },
      });
      if (!mounted.current || mine !== seq.current) return;
      if (result.code === 'advisor_email_unconfirmed') {
        setNotice(result.error);
      } else {
        setNotice(kind === 'test' ? `Test email sent to you (${preview.to}).` : `Email sent to ${preview.recipientName}.`);
      }
      dropPreview();
      onChanged();
    } catch (e) {
      if (mounted.current && mine === seq.current) {
        setError(e.message);
        setConfirmSend(false);
      }
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const saveDefault = async () => {
    setBusy('save');
    setTemplateNote(null);
    try {
      await requestJson(API, { method: 'POST', body: { action: 'advisor-email-template-save', subject, message } });
      if (mounted.current) setTemplateNote('Saved as your default.');
    } catch (e) {
      if (mounted.current) setTemplateNote(e.message);
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const setPick = async (requestId, picked) => {
    setBusy(picked ? 'add' : 'remove');
    setError(null);
    dropPreview();
    try {
      await requestJson(API, { method: 'POST', body: { action: 'pick', requestId, rosterId: advisor.rosterId, picked } });
      if (!mounted.current) return;
      setConfirmRemove(null);
      setAddId('');
      onChanged();
    } catch (e) {
      if (mounted.current) setError(e.message);
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const ticked = new Set(advisor.proposals.map((p) => p.requestId));
  const addable = (candidates || []).filter((p) => !ticked.has(p.requestId));
  const pending = advisor[kind]?.unresolved;

  const proposalRow = (p) => (
    <li key={p.requestId} className="py-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          <span className="font-medium text-gray-900">{p.requestNumber}</span> {p.title}
          {p.kind === 'test' && <TestLabel />}
          <span className="block text-xs text-gray-600">
            {p.institution || 'Institution not recorded'}
            {p.pickedBy ? ` · recommended by ${p.pickedBy}` : ''}
            {p.status === 'sent' ? ` · sent ${formatDay(p.sentAt)}` : ''}
          </span>
        </span>
        <Button variant="link" disabled={Boolean(busy)} onClick={() => setConfirmRemove(p)}>Remove</Button>
      </div>
      {confirmRemove?.requestId === p.requestId && (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
          <p>This also removes {p.pickedBy ? `${p.pickedBy}’s` : 'the'} recommendation, and the proposal disappears from their feedback requests.</p>
          <div className="mt-2 flex gap-2">
            <Button variant="danger" size="sm" loading={busy === 'remove'} onClick={() => setPick(p.requestId, false)}>Remove</Button>
            <Button variant="secondary" size="sm" onClick={() => setConfirmRemove(null)}>Keep</Button>
          </div>
        </div>
      )}
    </li>
  );

  const messageGuidance = (
    <p className="text-xs text-gray-600">
      {'{{name}}'} becomes {advisor.name}. The proposals{meetingDate ? `, with one link that works until the Board meeting on ${formatMeeting(meetingDate)},` : ''} and your signature are added below your message.
    </p>
  );

  return (
    <section aria-label={`Email to ${advisor.name}`} className="mt-3 rounded-lg border border-gray-200 p-4">
      <div className="flex items-start justify-between gap-2">
        <h3 className="font-semibold text-gray-900">
          {kind === 'test' ? `Test email for ${advisor.name}, sent to you` : `Email to ${advisor.name}`}
        </h3>
        <Button variant="link" onClick={onClose}>Close</Button>
      </div>
      {pending && <PendingSend pending={pending} onChanged={onChanged} />}

      <h4 className="mt-3 text-sm font-semibold text-gray-900">New</h4>
      {fresh.length ? <ul className="divide-y divide-gray-100">{fresh.map(proposalRow)}</ul> : <p className="text-sm text-gray-600">No new proposals.</p>}
      {earlier.length > 0 && (
        <>
          <h4 className="mt-3 text-sm font-semibold text-gray-900">Already sent</h4>
          <p className="text-xs text-gray-600">Repeated in the email, for reference.</p>
          <ul className="divide-y divide-gray-100">{earlier.map(proposalRow)}</ul>
        </>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="text-sm text-gray-800">
          Add a proposal
          <select className="mt-1 block max-w-md rounded-lg border border-gray-300 px-3 py-1.5 text-sm" value={addId}
            onChange={(e) => setAddId(e.target.value)} disabled={!candidates || Boolean(busy)}>
            <option value="">{candidates ? 'Choose a proposal' : 'Loading…'}</option>
            {addable.map((p) => <option key={p.requestId} value={p.requestId}>{p.requestNumber} {p.title}</option>)}
          </select>
        </label>
        <Button size="sm" variant="secondary" disabled={!addId || Boolean(busy)} loading={busy === 'add'} onClick={() => setPick(addId, true)}>Add</Button>
      </div>

      <div className="mt-4 space-y-2">
        <label className="block text-sm font-medium text-gray-800">
          Subject
          <input className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-1.5 text-sm" value={subject}
            disabled={!templateReady} onChange={(e) => { setSubject(e.target.value); dropPreview(); }} />
        </label>
        <div className="block text-sm font-medium text-gray-800">
          <WritingField notice={messageGuidance} label="Message" className="mt-1 block w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" rows={6} value={message}
            disabled={!templateReady} onChange={(e) => { setMessage(e.target.value); dropPreview(); }} />
        </div>
        {messageGuidance}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={!templateReady || Boolean(busy) || !proposals.length} loading={busy === 'preview'} onClick={prepare}>Preview email</Button>
          <Button size="sm" variant="secondary" disabled={!templateReady || Boolean(busy)} loading={busy === 'save'} onClick={saveDefault}>Save as my default</Button>
          {templateNote && <span className="text-xs text-gray-600" role="status">{templateNote}</span>}
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
      {notice && <p className="mt-3 text-sm text-gray-800" role="status">{notice}</p>}

      {preview && (
        <div className="mt-4 rounded-lg border border-gray-200 bg-gray-50 p-3">
          <dl className="grid grid-cols-[5rem_1fr] gap-x-2 gap-y-1 text-sm">
            <dt className="text-gray-600">From</dt><dd>{preview.from}</dd>
            <dt className="text-gray-600">To</dt><dd>{preview.recipientName} &lt;{preview.to}&gt;</dd>
            <dt className="text-gray-600">Subject</dt><dd>{preview.subject}</dd>
          </dl>
          {preview.missingStaffVersion.length > 0 && (
            <p className="mt-2 text-sm text-amber-800">No staff version yet: {preview.missingStaffVersion.join(', ')}. The PDF opens once the staff version is saved.</p>
          )}
          {preview.skipped.length > 0 && <p className="mt-2 text-sm text-amber-800">Left out, no usable request number: {preview.skipped.join(', ')}.</p>}
          <iframe title="Email preview" sandbox="" srcDoc={preview.html} className="mt-3 h-80 w-full rounded border border-gray-200 bg-white" />
          {!confirmSend && (
            <Button className="mt-3" size="sm" disabled={Boolean(busy)} onClick={() => setConfirmSend(true)}>
              {kind === 'test' ? 'Send test email to me' : 'Send'}
            </Button>
          )}
          {confirmSend && (
            <div className="mt-3 rounded-lg border border-gray-300 bg-white p-3 text-sm">
              <p>Send this email to {preview.to}?</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" loading={busy === 'send'} onClick={send}>{kind === 'test' ? 'Send test email to me' : `Send to ${preview.recipientName}`}</Button>
                <Button variant="secondary" size="sm" disabled={busy === 'send'} onClick={() => setConfirmSend(false)}>Not yet</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function AdvisorRow({ advisor, overview, open, onOpen, onClose, onChanged, cycle, counts }) {
  const blocked = blockedReason(advisor);
  const canReview = !overview.boardPassed && !overview.boardDateMissing;
  const ordinary = advisor.ordinary;
  const test = advisor.test;
  let action = null;
  if (canReview && ordinary.total > 0) {
    if (blocked) action = <p className="text-sm text-gray-600">{blocked}</p>;
    else if (overview.actorIsCso) action = <Button size="sm" onClick={() => onOpen('ordinary')}>Review and send</Button>;
    else action = <p className="text-sm text-gray-600">{overview.csoAssigned ? 'Only the CSO sends these emails.' : 'Assign the CSO in Admin → People → Staffing.'}</p>;
  }
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-gray-900">
            {advisor.name}
            {roleLabel(advisor.roleType) && <span className="ml-2 text-sm font-normal text-gray-600">{roleLabel(advisor.roleType)}</span>}
          </p>
          <p className="text-sm text-gray-600">
            {[
              ordinary.total > 0 && `${ordinary.newCount} new`,
              ordinary.lastSentAt && `last emailed ${formatDay(ordinary.lastSentAt)}`,
              test.total > 0 && `${test.newCount} new test`,
              test.lastSentAt && `last test sent ${formatDay(test.lastSentAt)}`,
            ].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {action}
          {canReview && test.total > 0 && overview.isolationOn && advisor.onRoster && (
            <Button size="sm" variant="secondary" onClick={() => onOpen('test')}>Send test email to me</Button>
          )}
        </div>
      </div>
      {ordinary.unresolved && open !== 'ordinary' && overview.actorIsCso && <PendingSend pending={ordinary.unresolved} onChanged={onChanged} />}
      {test.unresolved && open !== 'test' && <PendingSend pending={test.unresolved} onChanged={onChanged} />}
      <ul className="mt-2 space-y-1">
        {advisor.proposals.map((p) => (
          <li key={p.requestId} className="text-sm text-gray-800">
            <a className="font-medium text-blue-700 underline" href={`/workbench/${p.requestId}?tab=overview&n=${p.requestNumber}`} target="_blank" rel="noopener noreferrer">{p.requestNumber}</a>
            {' '}{p.title}{p.kind === 'test' && <TestLabel />}
            {' · '}<ProposalStatus proposal={p} />
          </li>
        ))}
      </ul>
      <SwitchOff cycle={cycle} kind="ordinary" rosterId={advisor.rosterId} name={advisor.name} count={counts.ordinary[advisor.rosterId] || 0} onChanged={onChanged} />
      <SwitchOff cycle={cycle} kind="test" rosterId={advisor.rosterId} name={advisor.name} count={counts.test[advisor.rosterId] || 0} onChanged={onChanged} />
      {open && (
        <AdvisorReview key={`${advisor.rosterId}:${open}`} cycle={cycle} kind={open} advisor={advisor}
          meetingDate={overview.meetingDate} onChanged={onChanged} onClose={onClose} />
      )}
    </li>
  );
}

/** The Feedback requests tab for one cycle. Mounted keyed by cycle. */
export default function AdvisorEmails({ cycle }) {
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);
  const [counts, setCounts] = useState({ ordinary: {}, test: {}, names: {} });
  const [countsError, setCountsError] = useState(false);
  const [open, setOpen] = useState(null); // { rosterId, kind }
  const [showTestRequests, setShowTestRequests] = useShowTestRequests();
  const seq = useRef(0);

  const load = useCallback(async (signal) => {
    const mine = ++seq.current;
    try {
      const data = await requestJson(`${API}?advisorEmails=1&cycle=${encodeURIComponent(cycle)}`, { signal });
      if (mine !== seq.current) return;
      setOverview(data.overview);
      setError(null);
      const kinds = data.overview.isolationOn ? ['ordinary', 'test'] : ['ordinary'];
      try {
        const reads = await Promise.all(kinds.map((kind) => requestJson(`${API}?advisorLinks=1&cycle=${encodeURIComponent(cycle)}&kind=${kind}`, { signal })));
        if (mine !== seq.current) return;
        setCounts({ ordinary: reads[0].counts || {}, test: reads[1]?.counts || {}, names: { ...(reads[1]?.names || {}), ...(reads[0].names || {}) } });
        setCountsError(false);
      } catch (e) {
        if (e?.name !== 'AbortError' && mine === seq.current) setCountsError(true);
      }
    } catch (e) {
      if (e?.name !== 'AbortError' && mine === seq.current) setError(e.message);
    }
  }, [cycle]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);
  const reload = useCallback(() => load(), [load]);

  const allAdvisors = overview?.advisors || [];
  const testCount = hideableTestCount(allAdvisors);
  const advisors = listedAdvisors(allAdvisors, showTestRequests);
  // Needs an email: something new can go, or a send needs checking. Can't send yet: new proposals
  // that cannot go (no roster email, off the roster, or not known to be real). Up to date: the rest.
  // A test send goes to the signed-in staff member, so it needs only a roster entry, not an email.
  const needsEmail = (a) => (a.ordinary.newCount > 0 && !blockedReason(a)) || (a.test.newCount > 0 && a.onRoster)
    || a.ordinary.unresolved || a.test.unresolved;
  const cantSend = (a) => !needsEmail(a)
    && ((a.ordinary.newCount > 0 && blockedReason(a)) || (a.test.newCount > 0 && !a.onRoster)
      || a.proposals.some((p) => p.status === 'unclassified'));
  const groups = [
    ['Needs an email', advisors.filter(needsEmail)],
    ['Can’t send yet', advisors.filter(cantSend)],
    ['Up to date', advisors.filter((a) => !needsEmail(a) && !cantSend(a))],
  ];
  // Only the people shown count as listed: anyone hidden with open links keeps Switch off in the section below.
  const listed = new Set(advisors.map((a) => a.rosterId));
  const unlisted = [...new Set([...Object.keys(counts.ordinary), ...Object.keys(counts.test)].map(Number))]
    .filter((id) => !listed.has(id) && ((counts.ordinary[id] || 0) + (counts.test[id] || 0)) > 0);

  return (
    <Card hover={false}>
      <ol className="grid gap-2 text-sm text-gray-800 sm:grid-cols-3">
        <li><span className="font-semibold">1.</span> Program directors tick who should read each proposal.</li>
        <li><span className="font-semibold">2.</span> You review each person’s proposals and send them an email from here.</li>
        <li><span className="font-semibold">3.</span> One personal link opens the selected proposals until the Board meeting. Removing a selection withdraws that proposal. Later additions need a separate PDF.</li>
      </ol>
      {error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
      {!error && !overview && <p className="mt-3 text-sm text-gray-500">Loading…</p>}
      {overview && (
        <>
          {overview.boardDateMissing && <p className="mt-3 text-sm text-amber-800">This cycle has no Board meeting date, so no email can be sent. Set the date first.</p>}
          {overview.boardPassed && <p className="mt-3 text-sm text-gray-600">This cycle’s Board meeting has passed; the links have ended.</p>}
          {overview.csoUnavailable && <p className="mt-3 text-sm text-amber-800">The CSO assignment could not be read, so no email can be sent now.</p>}
          {!overview.csoAssigned && !overview.csoUnavailable && <p className="mt-3 text-sm text-amber-800">No CSO is assigned. Assign the CSO in Admin → People → Staffing.</p>}
          {countsError && (
            <p className="mt-3 text-sm text-red-700" role="alert">
              Could not load which links are open, so Switch off is not shown.{' '}
              <Button variant="link" onClick={reload}>Try again</Button>
            </p>
          )}
          {testCount > 0 && (
            <p className="mt-3 text-sm text-gray-600">
              {/* Frozen while a review is open, so a prepared or in-flight send is never hidden from under it. */}
              <TestRequestsToggle count={testCount} shown={showTestRequests} onChange={setShowTestRequests} disabled={open !== null} />
            </p>
          )}
          {advisors.length === 0 && (
            <p className="mt-3 text-sm text-gray-600">
              {allAdvisors.length > 0 ? ONLY_HIDDEN_TESTS : `No proposals in ${cycleName(cycle)} have an advisor ticked.`}
            </p>
          )}
          {/* One list, so an advisor moving between groups after a send keeps its open review and notice. */}
          <ul className="mt-2 divide-y divide-gray-100">
            {groups.filter(([, rows]) => rows.length).flatMap(([label, rows]) => [
              <li key={`group:${label}`} className="pt-4"><h3 className="text-sm font-semibold text-gray-900">{label}</h3></li>,
              ...rows.map((advisor) => (
                <AdvisorRow key={advisor.key} advisor={advisor} overview={overview} cycle={cycle} counts={counts}
                  open={open?.rosterId === advisor.rosterId ? open.kind : null}
                  onOpen={(kind) => setOpen({ rosterId: advisor.rosterId, kind })}
                  onClose={() => setOpen(null)} onChanged={reload} />
              )),
            ])}
          </ul>
          {unlisted.length > 0 && (
            <div className="mt-4 border-t border-gray-100 pt-3">
              <h3 className="text-sm font-semibold text-gray-900">Links still open for people not listed above</h3>
              <ul className="mt-1 divide-y divide-gray-100">
                {unlisted.map((id) => (
                  <li key={id} className="py-2">
                    <p className="text-sm text-gray-800">{counts.names[id] || 'Unknown advisor'}</p>
                    <SwitchOff cycle={cycle} kind="ordinary" rosterId={id} name={counts.names[id] || 'this person'} count={counts.ordinary[id] || 0} onChanged={reload} />
                    <SwitchOff cycle={cycle} kind="test" rosterId={id} name={counts.names[id] || 'this person'} count={counts.test[id] || 0} onChanged={reload} />
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
