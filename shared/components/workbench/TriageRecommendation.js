import { savedLabel } from '../../utils/j27AskView';
import { useEffect, useRef, useState } from 'react';
import DecisionSaveLine from './DecisionSaveLine';
import { requestJson } from '../../utils/api-request';
import { OTHER_TRIAGE_REASON } from '../../config/triageReasons';
import { triageRecommendationReasonLabel } from '../../config/triageRecommendationReasons';
import NotScoredReasonFields from './NotScoredReasonFields';
import JobStepHead from './JobStepHead';

const endpoint = '/api/workbench/initial-assessment-rationale';
const read = requestId => requestJson(`${endpoint}?mode=recommendation&requestId=${encodeURIComponent(requestId)}`);
const EMPTY = { recommendation: '', reason: null, notes: '' };

// The lead PD's recommendation before a triage meeting (D83 (9), (16)). It is
// working state only; a meeting confirms the disposition. Keyed by request.
// `step` (layout v2): step 1 of the "What to do here" card, no card of its own; `required`
// when the viewer is asked to recommend. Once saved it shows a short receipt with Change,
// and before a choice its Save stays in view, disabled.
export default function TriageRecommendation({ requestId, onSaved, reportDraft, previewReadOnly = false, step = false, required = false, number = 1 }) {
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [blocked, setBlocked] = useState(false);
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const generation = useRef(0);
  const changeButton = useRef(null);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (returnFocus.current && changeButton.current) {
      returnFocus.current = false;
      if (document.activeElement === document.body) changeButton.current.focus();
    }
  }, [editing, saved, busy]);

  async function load() {
    const current = ++generation.current;
    setBusy(true); setError('');
    try {
      const result = await read(requestId);
      if (current !== generation.current) return;
      setRecord(result);
      setDraft(result.recommendation ? { ...EMPTY, ...result.recommendation } : EMPTY);
    } catch (failure) {
      if (current === generation.current) setError(failure.message);
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }
  useEffect(() => {
    load();
    return () => { generation.current += 1; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const savedRec = record?.recommendation;
  const change = (key, value) => { setSaved(false); setDraft(previous => ({ ...previous, [key]: value })); };
  const valid = draft.recommendation === 'save' || (draft.recommendation === 'triage'
    && record.reasons.some(option => option.value === draft.reason)
    && (draft.reason !== OTHER_TRIAGE_REASON || (draft.notes.trim() && draft.notes.length <= record.notesMaxLength)));
  const changed = draft.recommendation !== (savedRec?.recommendation ?? '')
    || (draft.recommendation === 'triage' && (draft.reason !== (savedRec?.reason ?? null)
      || (draft.reason === OTHER_TRIAGE_REASON && draft.notes.trim() !== (savedRec?.notes ?? ''))));

  const lostWork = changed || draft.notes !== (savedRec?.notes ?? '') || draft.reason !== (savedRec?.reason ?? null);
  useEffect(() => {
    reportDraft?.('recommendation', lostWork);
    return () => reportDraft?.('recommendation', false);
  }, [reportDraft, lostWork]);
  const canSubmit = !blocked && !previewReadOnly && record?.canRecommend && valid && changed;

  if (!record) {
    return <div className="mb-5">{busy ? <p role="status" className="text-sm">Loading recommendation…</p>
      : error && <p role="alert" className="text-sm text-red-700">{error}{' '}
        <button type="button" className="underline" onClick={load}>Try again</button></p>}</div>;
  }

  async function save(event) {
    event.preventDefault();
    if (busy || !canSubmit) return;
    const focusAfterSave = step && event.currentTarget.contains(document.activeElement);
    const current = generation.current;
    setBusy(true); setError('');
    try {
      const body = { requestId, mode: 'recommendation', recommendation: draft.recommendation };
      if (draft.recommendation === 'triage') {
        body.reason = draft.reason;
        if (draft.reason === OTHER_TRIAGE_REASON) body.notes = draft.notes;
      }
      const result = await requestJson(endpoint, { method: 'POST', body });
      if (current !== generation.current) return;
      const confirmed = result?.recommendation;
      if (result?.success !== true || confirmed?.recommendation !== body.recommendation
        || (confirmed.reason ?? null) !== (body.reason ?? null)
        || (confirmed.notes ?? '') !== (body.notes?.trim() ?? '')) {
        setError('Couldn’t confirm the save. Your edits are still here. Copy any notes before reloading to check.');
        return;
      }
      returnFocus.current = focusAfterSave;
      setSaved(true);
      setEditing(false);
      setRecord(previous => ({ ...previous, recommendation: result.recommendation }));
      // This save replaces the whole recommendation. A different choice
      // deliberately abandons hidden Other text only after confirmation.
      if (lostWork) setDraft({ ...EMPTY, ...result.recommendation });
      try { await onSaved?.(); } catch { /* The page owns the refresh notice. */ }
    } catch (failure) {
      if (current === generation.current) {
        if (failure.status === 409 || failure.status === 403) {
          // A meeting close may be temporary. Recheck eligibility without
          // replacing the draft or automatically retrying a write.
          const fresh = failure.status === 409 ? await read(requestId).catch(() => null) : null;
          if (current !== generation.current) return;
          const retryable = fresh?.canRecommend === true && !fresh.decided
            && (savedRec ? Boolean(savedRec.updatedAt) && fresh.recommendation?.updatedAt === savedRec.updatedAt
              : fresh.recommendation === null);
          setBlocked(!retryable);
          setError(retryable ? 'The proposal was busy. Your edits are still here. Try saving again in a moment.' : failure.message);
        } else {
          setError(failure.status >= 400 && failure.status < 500 ? failure.message : 'Couldn’t confirm the save. Your edits are still here. Copy any notes before reloading to check.');
        }
      }
    } finally {
      if (current === generation.current) setBusy(false);
    }
  }

  const summary = !savedRec ? 'No recommendation yet'
    : savedRec.recommendation === 'save' ? 'Save for now'
      : `Triage · ${triageRecommendationReasonLabel(savedRec.reason) ?? 'Reason unavailable'}`;

  const editable = !previewReadOnly && record.canRecommend;
  // The panel's task, said first (critique 2026-12-11): what the PD does here, and
  // until when. Read-only viewers learn who recommends and that a meeting decides.
  const task = !editable ? (record.decided
    ? `Decision recorded: ${record.decided}. The recommendation can no longer change.`
    : 'Only the lead Program Director can recommend. A triage meeting decides.')
    : savedRec ? 'You can change this until a triage meeting confirms it.'
      : 'Read the proposal, then recommend Save for now or Triage before the next triage meeting.';

  const { viewerIsLead, leadName } = record;
  const leadLabel = viewerIsLead === true ? 'Your' : viewerIsLead === false && leadName ? `${leadName}’s` : 'Lead PD';
  const readOnlyTitle = record.decided && savedRec ? `${leadLabel} recommendation before the meeting` : 'Lead PD recommendation';
  const receipt = !blocked && step && editable && savedRec && !lostWork && !editing;
  return <section aria-label="Triage recommendation" className={step ? 'space-y-3' : 'space-y-3 rounded-xl border border-gray-200 bg-white p-5'}>
    {step ? <div>
      <JobStepHead number={number} done={editable ? receipt : Boolean(savedRec)}
        title={editable ? (receipt ? 'Recommendation saved' : savedRec ? 'Change recommendation' : 'Make a recommendation') : readOnlyTitle}
        tag={editable && !savedRec ? (required ? 'Required' : null) : null} />
      {!receipt && !editable && <p className="mt-1 pl-8 text-sm text-gray-600">{task}</p>}
    </div> : <div>
      <h2 className="text-lg font-semibold">{editable ? 'Your recommendation' : readOnlyTitle}</h2>
      <p className="mt-1 text-sm text-gray-600">{task}</p>
    </div>}
    {receipt ? <div className="pl-8">
      <p id={`receipt-${requestId}`} className="text-sm text-gray-900"><span className="font-semibold">{summary}</span> · {savedLabel(savedRec.updatedAt)}</p>
      {savedRec.recommendation === 'triage' && savedRec.reason === OTHER_TRIAGE_REASON && savedRec.notes
        && <p className="mt-1 whitespace-pre-wrap text-sm text-gray-700">{savedRec.notes}</p>}
      <p className="mt-1 text-sm text-gray-600">You can change this until a triage meeting confirms it.{' '}
        <button type="button" className="font-medium text-blue-800 underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-blue-600"
          ref={changeButton} aria-describedby={`receipt-${requestId}`}
          onClick={() => setEditing(true)}>Change</button></p>
    </div> : !editable ? <>
      <p className="text-sm text-gray-900">{record.hasLeadPd ? summary : 'This proposal has no lead Program Director yet.'}</p>
      {savedRec?.recommendation === 'triage' && savedRec.reason === OTHER_TRIAGE_REASON && savedRec.notes
        && <p className="whitespace-pre-wrap text-sm text-gray-700">{savedRec.notes}</p>}
      {savedRec && <DecisionSaveLine>{savedLabel(savedRec.updatedAt)}</DecisionSaveLine>}
    </> : <form className={step ? 'space-y-3 pl-8' : 'space-y-3'} onSubmit={save}>
      {step && !blocked && <p className="text-sm text-gray-600">You can change your recommendation until a triage meeting confirms it.</p>}
      <fieldset className={step ? 'space-y-3 text-sm' : 'flex flex-wrap gap-4 text-sm'}>
        <legend className="sr-only">Recommendation</legend>
        <label className="flex cursor-pointer items-baseline gap-2"><input type="radio" name={`recommendation-${requestId}`} value="save"
          aria-label="Save for now" aria-describedby={step ? `save-hint-${requestId}` : undefined}
          autoFocus={editing && savedRec?.recommendation === 'save'} checked={draft.recommendation === 'save'} disabled={busy} onChange={() => change('recommendation', 'save')} />
          <span>Save for now{step && <span id={`save-hint-${requestId}`} className="block text-gray-600">Keep the proposal under consideration.</span>}</span>
        </label>
        <label className="flex cursor-pointer items-baseline gap-2"><input type="radio" name={`recommendation-${requestId}`} value="triage"
          aria-label="Triage" aria-describedby={step ? `triage-hint-${requestId}` : undefined}
          autoFocus={editing && savedRec?.recommendation === 'triage'} checked={draft.recommendation === 'triage'} disabled={busy} onChange={() => change('recommendation', 'triage')} />
          <span>Triage{step && <span id={`triage-hint-${requestId}`} className="block text-gray-600">Recommend dropping the proposal and give a reason.</span>}</span>
        </label>
      </fieldset>
      {draft.recommendation === 'triage' && <NotScoredReasonFields reason={draft.reason} otherRationale={draft.notes}
        options={record.reasons.map(option => ({ ...option, available: true }))} maxLength={record.notesMaxLength} disabled={busy}
        onReasonChange={value => change('reason', value)} onOtherRationaleChange={value => change('notes', value)} />}
      <DecisionSaveLine part="recommendation" dirty={lostWork} busy={busy} canSubmit={canSubmit} saved={saved}
        saveLabel="Save recommendation" showSave={step} onDiscard={() => { returnFocus.current = editing; setDraft({ ...EMPTY, ...savedRec }); if (!blocked) setError(''); setEditing(false); }}>
        {savedRec ? savedLabel(savedRec.updatedAt) : summary}
      </DecisionSaveLine>
      {step && !blocked && editing && !lostWork && <button type="button" className="text-sm font-medium text-blue-800 underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-blue-600"
        onClick={() => { returnFocus.current = true; setEditing(false); }}>Cancel</button>}
    </form>}
    {error && <p role="alert" className="text-sm text-red-700">{error}
      {lostWork && blocked && ' Your edits are still here. Copy any notes before reloading.'}
      {blocked && ' Reload to check the latest decision before trying again.'}</p>}
  </section>;
}
