import { useEffect, useRef, useState } from 'react';
import { Button } from '../Layout';
import { requestJson } from '../../utils/api-request';
import { OTHER_TRIAGE_REASON } from '../../config/triageReasons';
import { STAFF_RATIONALE_WORD_TARGET, countWords } from '../../config/requestNarratives';
import { canonicalStaffText, staffTextToPlain } from '../../utils/staff-text';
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
export default function AssessmentForm({ requestId, canManage, claudeRationale, onSaved }) {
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
    // The editor remounts from the draft text when the decision changes back.
    if (key === 'decision') setRationaleProblem(null);
  }
  // Both sides trimmed: the server trims on save, so stored edge whitespace
  // alone must not make an untouched rationale look changed.
  const dirty = record && draft && (draft.decision !== record.decision || (draft.decision === 'yes'
    ? draft.rationale.trim() !== (record.rationale ?? '').trim()
    : draft.reason !== record.reason || (draft.reason === OTHER_TRIAGE_REASON && draft.notes !== record.notes)));
  const valid = draft?.decision === 'yes' ? draft.rationale.length <= 10000 && !rationaleProblem : draft?.decision === 'no'
    && record.options.some(option => option.value === draft.reason && option.available)
    && (draft.reason !== OTHER_TRIAGE_REASON || (draft.notes.trim() && draft.notes.length <= record.maxLength));
  async function save(event) {
    event.preventDefault();
    if (inFlight.current || busy || !record?.version || !dirty || !valid) return;
    inFlight.current = true;
    const current = generation.current;
    setBusy(true); setError(''); setSaved(false);
    try {
      await requestJson(endpoint, { method: 'POST', body: {
        requestId, mode: 'assessment', version: record.version, decision: draft.decision,
        ...(draft.decision === 'yes' ? { rationale: draft.rationale } : {
          reason: draft.reason, ...(draft.reason === OTHER_TRIAGE_REASON && { notes: draft.notes }),
        }),
      } });
      if (current !== generation.current) return;
      setRecord(previous => ({ ...previous, version: null }));
      const updated = await read(requestId);
      if (current !== generation.current) return;
      // Retain hidden drafts, but never pair them silently with a newer conflicting ETag.
      const keys = ['rationale', 'reason', 'notes'];
      const submitted = draft.decision === 'yes' ? ['rationale'] : draft.reason === OTHER_TRIAGE_REASON ? ['reason', 'notes'] : ['reason'];
      const conflict = updated.decision !== draft.decision || keys.some(key => {
        const expected = key === 'rationale' ? draft.rationale.trim() : draft[key];
        return submitted.includes(key) ? updated[key] !== expected : draft[key] !== record[key] && updated[key] !== record[key];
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
      <label className="flex w-fit flex-col gap-1 text-sm font-medium">Scoring decision
        <select className="min-h-10 rounded-lg border border-gray-300 bg-white px-3" value={draft.decision}
          disabled={busy || !record.canDecide || !record.decisionEditable} onChange={event => change('decision', event.target.value)}>
          <option value="" disabled>Select a decision</option><option value="yes">Scored</option><option value="no">Not Scored</option>
        </select>
      </label>
      {!record.decisionEditable && <p className="text-sm text-gray-600">Scoring is closed.</p>}
      {record.decisionEditable && !record.canDecide && <p className="text-sm text-gray-600">Scored / Not Scored is set when a triage meeting confirms it. Lead Program Directors recommend above.</p>}
      {draft.decision === 'yes' && <section aria-label="Staff rationale" className="space-y-3">
        <h3 className="text-lg font-semibold">Staff rationale</h3>
        <p id="assessment-guidance" className="text-sm text-gray-600">Describe the strengths of this proposal and any questions staff should carry forward.</p>
        {canManage ? <>
          <StaffTextEditor value={draft.rationale} resetKey={loadCount} disabled={busy} maxLength={10000}
            ariaLabel="Staff rationale" describedBy="assessment-guidance" toolbarLabel="Staff rationale formatting"
            onChange={(text, { problem } = {}) => { change('rationale', text); setRationaleProblem(problem || null); }} />
          <RationaleWordCount text={draft.rationale} />
          {/* Claude's draft is written in the same format; copy it as it will be stored. */}
          {!draft.rationale.trim() && claudeRationale?.trim() && <Button type="button" size="sm" variant="secondary" disabled={busy}
            onClick={() => change('rationale', canonicalStaffText(claudeRationale))}>Start from Claude’s draft</Button>}
        </> : <>
          <StaffText id="assessment-rationale" value={draft.rationale} empty={<p id="assessment-rationale" className="text-sm text-gray-700">Not yet written.</p>} />
          <p className="text-sm text-gray-600">Only the lead Program Director or a superuser can edit the staff rationale.</p>
        </>}
      </section>}
      {draft.decision === 'no' && <>
        <NotScoredReasonFields reason={draft.reason} otherRationale={draft.notes} options={record.options} maxLength={record.maxLength}
          disabled={busy} onReasonChange={value => change('reason', value)} onOtherRationaleChange={value => change('notes', value)} />
        {draft.reason !== OTHER_TRIAGE_REASON && record.notes && <div className="text-sm"><h3 className="font-medium">Existing Invite/Decline Notes</h3><p className="whitespace-pre-wrap text-gray-700">{record.notes}</p></div>}
      </>}
      <Button type="submit" size="sm" loading={busy} disabled={!record.version || !dirty || !valid}>Save assessment</Button>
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

function RationaleWordCount({ text }) {
  const words = countWords(staffTextToPlain(text));
  const over = words > STAFF_RATIONALE_WORD_TARGET;
  return <p className={`text-xs ${over ? 'text-amber-700' : 'text-gray-500'}`}>
    {words} of {STAFF_RATIONALE_WORD_TARGET} words{over && ' (over the one-page target; you can still save)'}
  </p>;
}
