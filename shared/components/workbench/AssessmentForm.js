import { useEffect, useRef, useState } from 'react';
import { Button } from '../Layout';
import { requestJson } from '../../utils/api-request';
import { OTHER_TRIAGE_REASON } from '../../config/triageReasons';
import { STAFF_RATIONALE_WORD_TARGET, countWords } from '../../config/requestNarratives';
import { staffValueToHtml, staffVisibleText, STAFF_HTML_FORMAT } from '../../utils/staff-html';
import NotScoredReasonFields from './NotScoredReasonFields';
import StaffText from './StaffText';
import StaffTextEditor from './StaffTextEditor';
import AdvisorPicks from './AdvisorPicks';
import TriageRecommendation from './TriageRecommendation';

const endpoint = '/api/workbench/initial-assessment-rationale';
const read = requestId => requestJson(`${endpoint}?mode=assessment&requestId=${encodeURIComponent(requestId)}`);

// Keyed by request and kept mounted across tabs. Choices only change local drafts.
// The Staff rationale is the one-page Chairs rationale: the lead PD or a superuser
// (canManage) edits it; others read it. claudeRationale is the intake draft.
export default function AssessmentForm({ requestId, canManage, claudeRationale, phaseIStatus, onSaved }) {
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  // Formatting the editor reports it can't store; blocks Save.
  const [rationaleProblem, setRationaleProblem] = useState(null);
  // Bumped on every load from the server; the editor reseeds and clears undo.
  const [loadCount, setLoadCount] = useState(0);
  const generation = useRef(0);
  const inFlight = useRef(false);
  async function load() {
    const current = ++generation.current;
    setBusy(true); setError(''); setSaved(false);
    try {
      const result = await read(requestId);
      if (current !== generation.current) return;
      setRecord(result); setDraft(result); setRationaleProblem(null); setLoadCount(count => count + 1);
    } catch (failure) {
      if (current === generation.current) setError(failure.message);
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    load();
    return () => { generation.current += 1; };
    // The parent keys this component by request ID.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function change(key, value) {
    setDraft(previous => ({ ...previous, [key]: value })); setSaved(false);
  }
  // Which editors show follows the recorded status, never a draft: Scored / Not
  // Scored is written only by the triage meeting close (slice 2b, decision 2).
  const rationaleChanged = Boolean(record?.rationaleEditable && draft && draft.rationale !== record.rationale);
  const reasonChanged = Boolean(record?.reasonEditable && draft && (draft.reason !== record.reason
    || (draft.reason === OTHER_TRIAGE_REASON && draft.notes !== record.notes)));
  const dirty = rationaleChanged || reasonChanged;
  // The page's Phase I status changed (the Recommendation to Chairs saved on this
  // page): a clean form reloads; a dirty one keeps its drafts and must be reloaded
  // explicitly, as after a conflicting save.
  const seenStatus = useRef(phaseIStatus);
  useEffect(() => {
    if (seenStatus.current === phaseIStatus) return;
    seenStatus.current = phaseIStatus;
    if (!dirty) {
      // Retire the old version first, so a failed reload offers Reload rather than an obsolete form.
      setRecord(previous => previous ? { ...previous, version: null } : previous);
      load();
      return;
    }
    setRecord(previous => previous ? { ...previous, version: null } : previous);
    setSaved(false);
    setError('This proposal’s status changed. Your unsaved drafts remain here; reload the saved assessment before saving again.');
    // Only a status change triggers this; `dirty` is read as of that render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseIStatus]);
  const valid = (!rationaleChanged || (draft.rationale.length <= 10000 && !rationaleProblem))
    && (!reasonChanged || (record.options.some(option => option.value === draft.reason && option.available)
      && (draft.reason !== OTHER_TRIAGE_REASON || (draft.notes.trim() && draft.notes.length <= record.maxLength))));
  async function save(event) {
    event.preventDefault();
    if (inFlight.current || busy || !record?.version || !dirty || !valid) return;
    inFlight.current = true;
    const current = generation.current;
    setBusy(true); setError(''); setSaved(false);
    try {
      await requestJson(endpoint, { method: 'POST', body: {
        requestId, mode: 'assessment', version: record.version,
        ...(rationaleChanged && { rationale: draft.rationale, format: STAFF_HTML_FORMAT }),
        ...(reasonChanged && {
          reason: draft.reason, ...(draft.reason === OTHER_TRIAGE_REASON && { notes: draft.notes }),
        }),
      } });
      if (current !== generation.current) return;
      setRecord(previous => ({ ...previous, version: null }));
      const updated = await read(requestId);
      if (current !== generation.current) return;
      // Retain hidden drafts, but never pair them silently with a newer conflicting ETag.
      const keys = ['rationale', 'reason', 'notes'];
      const submitted = [...(rationaleChanged ? ['rationale'] : []),
        ...(reasonChanged ? (draft.reason === OTHER_TRIAGE_REASON ? ['reason', 'notes'] : ['reason']) : [])];
      const conflict = updated.status !== record.status || keys.some(key => {
        return submitted.includes(key) ? updated[key] !== draft[key] : draft[key] !== record[key] && updated[key] !== record[key];
      });
      setRecord({ ...updated, version: conflict ? null : updated.version });
      if (!conflict) setLoadCount(count => count + 1);
      if (!conflict) setDraft(previous => ({ ...previous, ...Object.fromEntries(keys.filter(key => submitted.includes(key) || draft[key] === record[key]).map(key => [key, updated[key]])) }));
      setSaved(!conflict);
      if (conflict) setError('The saved assessment changed. Your unsaved drafts remain here; reload the saved assessment before saving again.');
      await onSaved();
    } catch (failure) {
      if (current !== generation.current) return;
      setError(failure.message);
      setRecord(previous => previous ? { ...previous, version: null } : previous);
    } finally {
      if (current === generation.current) { setBusy(false); inFlight.current = false; }
    }
  }
  return <section className="mb-4 rounded-xl border bg-white p-5" aria-label="Initial assessment">
    <TriageRecommendation key={`recommendation:${requestId}`} requestId={requestId} onSaved={onSaved} />
    <h2 className="text-base font-semibold">Scoring</h2>
    {record && draft && <form className="mt-3 space-y-4" onSubmit={save}>
      <p className="text-sm text-gray-700">{statusLine(record)}</p>
      {record.rationaleEditable && <section aria-label="Staff rationale" className="space-y-3">
        <h3 className="text-lg font-semibold">Staff rationale</h3>
        <p id="assessment-guidance" className="text-sm text-gray-600">Describe the strengths of this proposal and any questions staff should carry forward.</p>
        {canManage ? <>
          <StaffTextEditor value={draft.rationale} resetKey={loadCount} disabled={busy} maxLength={10000}
            ariaLabel="Staff rationale" describedBy="assessment-guidance" toolbarLabel="Staff rationale formatting"
            onChange={(text, { problem } = {}) => { change('rationale', text); setRationaleProblem(problem || null); }} />
          <RationaleWordCount text={draft.rationale} />
          {/* Claude's draft is written in the same format; copy it as it will be stored. */}
          {!staffVisibleText(draft.rationale).trim() && staffVisibleText(claudeRationale).trim() && <Button type="button" size="sm" variant="secondary" disabled={busy}
            onClick={() => change('rationale', staffValueToHtml(claudeRationale))}>Start from Claude’s draft</Button>}
        </> : <>
          <StaffText id="assessment-rationale" value={draft.rationale} empty={<p id="assessment-rationale" className="text-sm text-gray-700">Not yet written.</p>} />
          <p className="text-sm text-gray-600">Only the lead Program Director or a superuser can edit the staff rationale.</p>
        </>}
      </section>}
      {record.reasonEditable && <>
        <NotScoredReasonFields reason={draft.reason} otherRationale={draft.notes} options={record.options} maxLength={record.maxLength}
          disabled={busy} onReasonChange={value => change('reason', value)} onOtherRationaleChange={value => change('notes', value)} />
        {draft.reason !== OTHER_TRIAGE_REASON && record.notes && <div className="text-sm"><h3 className="font-medium">Existing Invite/Decline Notes</h3><p className="whitespace-pre-wrap text-gray-700">{record.notes}</p></div>}
      </>}
      {(record.rationaleEditable || record.reasonEditable) && <Button type="submit" size="sm" loading={busy} disabled={!record.version || !dirty || !valid}>Save assessment</Button>}
    </form>}
    {record && <AdvisorPicks key={requestId} requestId={requestId} />}
    {!record && busy && <p role="status">Loading assessment…</p>}
    {saved && <p role="status" className="mt-2 text-sm">Assessment saved.</p>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {!busy && (!record || !record.version) && <div className="mt-2 space-y-2">
      {draft && <p className="text-sm">Reloading replaces your drafts with the saved assessment.</p>}
      <Button type="button" size="sm" onClick={load}>Reload saved assessment</Button>
    </div>}
  </section>;
}

const pacificDate = iso => new Date(iso).toLocaleDateString('en-US', {
  timeZone: 'America/Los_Angeles', year: 'numeric', month: 'long', day: 'numeric',
});
// The saved reason, by its label; Other shows its own text.
function reasonText(record) {
  if (record.reason === OTHER_TRIAGE_REASON) return record.notes.trim() || null;
  return record.options.find(option => option.value === record.reason)?.label ?? null;
}
/** The read-only Phase I line (slice 2b plan, section 5c), in Dynamics labels. */
export function statusLine(record) {
  const dated = (label) => record.closedAt ? `${label} at the triage meeting, ${pacificDate(record.closedAt)}` : label;
  const withReason = (label) => { const reason = reasonText(record); return reason ? `${label}: ${reason}` : label; };
  switch (record.status) {
    case 'unset': return 'Scored / Not Scored is set when a triage meeting confirms it. Lead Program Directors recommend above.';
    case 'scored': return dated('Scored');
    case 'not-scored': return withReason('Not Scored');
    case 'chairs-yes': return dated('Recommended Invite');
    case 'chairs-no': return withReason('Recommended Do Not Invite');
    case 'invited': return 'Invited';
    case 'not-invited': return 'Not Invited';
    default: return 'This Phase I status is not shown here.';
  }
}

function RationaleWordCount({ text }) {
  const words = countWords(staffVisibleText(text));
  const over = words > STAFF_RATIONALE_WORD_TARGET;
  return <p className={`text-xs ${over ? 'text-amber-700' : 'text-gray-500'}`}>
    {words} of {STAFF_RATIONALE_WORD_TARGET} words{over && ' (over the one-page target; you can still save)'}
  </p>;
}
