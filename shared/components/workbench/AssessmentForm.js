import EditorFocus from '../EditorFocus';
import { savedLabel } from '../../utils/j27AskView';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../Layout';
import { requestJson } from '../../utils/api-request';
import { OTHER_TRIAGE_REASON } from '../../config/triageReasons';
import { STAFF_RATIONALE_WORD_TARGET, countWords } from '../../config/requestNarratives';
import { staffValueToHtml, staffVisibleText, STAFF_HTML_FORMAT } from '../../utils/staff-html';
import NotScoredReasonFields from './NotScoredReasonFields';
import StaffText from './StaffText';
import StaffTextEditor from './StaffTextEditor';
import DecisionSaveLine from './DecisionSaveLine';

const endpoint = '/api/workbench/initial-assessment-rationale';
const read = requestId => requestJson(`${endpoint}?mode=assessment&requestId=${encodeURIComponent(requestId)}`);

const fields = ['rationale', 'reason', 'notes'];
const snapshot = ['status', 'rationaleEditable', 'reasonEditable', ...fields];
const validVersion = version => typeof version === 'string' && /^W\/"[0-9]+"$/.test(version);
const uncertain = 'Couldn’t confirm the save. Reload to check.';
const conflictMessage = 'The saved assessment changed. Your unsaved drafts remain here; reload the saved assessment before saving again.';

function saveError({ status, payload }) {
  switch (status) {
    case 400: return 'Nothing was saved. Check the selected reason and text limits before trying again.';
    case 403: return 'You don’t have permission to save this assessment.';
    case 404: return 'This assessment is no longer available. Nothing was saved.';
    case 503: return 'Assessment saves are unavailable right now. Try again later.';
    case 409:
      if (payload?.code === 'status_changed') return 'The proposal’s status changed. Reload the assessment to see what you can edit.';
      if (payload?.code === 'stale_format') return 'The text format changed. Copy your draft before refreshing the page.';
      return conflictMessage;
    default: return uncertain;
  }
}

async function postAssessment(body, record, current) {
  const post = payload => requestJson(endpoint, { method: 'POST', body: payload });
  try {
    return await post(body);
  } catch (error) {
    if (!current() || error.status !== 409 || error.payload?.code !== 'version_changed') throw error;
    const fresh = await read(body.requestId).catch(() => null);
    if (!current() || !validVersion(fresh?.version) || fresh.version === record.version
      || snapshot.some(key => fresh[key] !== record[key])) throw error;
    return post({ ...body, version: fresh.version });
  }
}

function validReadback(value) {
  return validVersion(value?.version) && typeof value.status === 'string'
    && typeof value.rationaleEditable === 'boolean' && typeof value.reasonEditable === 'boolean'
    && typeof value.rationale === 'string' && typeof value.notes === 'string'
    && (value.reason === null || Number.isInteger(value.reason)) && Array.isArray(value.options);
}

// Keyed by request and kept mounted across tabs. Choices only change local drafts.
// The Staff rationale is the one-page Chairs rationale: the lead PD or a superuser
// (canManage) edits it; others read it. claudeRationale is the intake draft.
export default function AssessmentForm({ requestId, canManage, claudeRationale, phaseIStatus, onSaved, reportDraft, previewReadOnly = false }) {
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [conflictFields, setConflictFields] = useState(null);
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
      setConflictFields(null);
      setRecord(result); setDraft(result); setRationaleProblem(null); setLoadCount(count => count + 1);
    } catch (failure) {
      if (current === generation.current) setError('The assessment could not be read. Try loading it again.');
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
  const lostWork = Boolean(record && draft && fields.some(key => draft[key] !== record[key]));
  useEffect(() => {
    reportDraft?.('assessment', lostWork);
    return () => reportDraft?.('assessment', false);
  }, [reportDraft, lostWork]);
  // The page's Phase I status changed (the Recommendation to Chairs saved on this
  // page): a clean form reloads; a dirty one keeps its drafts and must be reloaded
  // explicitly, as after a conflicting save.
  const seenStatus = useRef(phaseIStatus);
  useEffect(() => {
    if (seenStatus.current === phaseIStatus) return;
    seenStatus.current = phaseIStatus;
    generation.current += 1;
    inFlight.current = false;
    setBusy(false);
    if (saved && !record?.version) return;
    if (!lostWork && !conflictFields) {
      // Retire the old version first, so a failed reload offers Reload rather than an obsolete form.
      setRecord(previous => previous ? { ...previous, version: null } : previous);
      load();
      return;
    }
    setRecord(previous => previous ? { ...previous, version: null } : previous);
    setSaved(false);
    setError(previous => previous || 'This proposal’s status changed. Your unsaved drafts remain here; reload the saved assessment before saving again.');
    // Only a status change triggers this check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phaseIStatus]);
  const valid = (!rationaleChanged || (draft.rationale.length <= 10000 && !rationaleProblem))
    && (!reasonChanged || (record.options.some(option => option.value === draft.reason && option.available)
      && (draft.reason !== OTHER_TRIAGE_REASON || (draft.notes.trim() && draft.notes.length <= record.maxLength))));
  const canSubmit = !previewReadOnly && validVersion(record?.version) && valid && (rationaleChanged || reasonChanged)
    && (!rationaleChanged || canManage);
  async function save(event) {
    event.preventDefault();
    if (inFlight.current || busy || !canSubmit) return;
    inFlight.current = true;
    const start = generation.current;
    const current = () => start === generation.current;
    const submitted = {
      ...(rationaleChanged && { rationale: draft.rationale }),
      ...(reasonChanged && { reason: draft.reason, ...(draft.reason === OTHER_TRIAGE_REASON && { notes: draft.notes }) }),
    };
    const body = { requestId, mode: 'assessment', version: record.version, ...submitted,
      ...(rationaleChanged && { format: STAFF_HTML_FORMAT }) };
    setBusy(true); setError(''); setSaved(false);
    try {
      let receipt;
      try {
        receipt = await postAssessment(body, record, current);
      } catch (failure) {
        if (!current()) return;
        setError(saveError(failure));
        setRecord({ ...record, version: null });
        return;
      }
      if (!current()) return;
      if (receipt?.success !== true) {
        setError(uncertain);
        setRecord({ ...record, version: null });
        return;
      }
      const updated = await read(requestId).catch(() => null);
      if (!current()) return;
      // Saving another reason abandons the local Other draft, never the stored notes.
      const keepNotes = !reasonChanged && draft.notes !== record.notes;
      if (!validReadback(updated)) {
        setRecord({ ...record, ...submitted, version: null });
        if (reasonChanged && !('notes' in submitted)) setDraft({ ...draft, notes: record.notes });
        setSaved(true);
      } else {
        const conflict = updated.status !== record.status
          || Object.keys(submitted).some(key => updated[key] !== submitted[key])
          || (keepNotes && updated.notes !== record.notes);
        setRecord({ ...updated, version: conflict ? null : updated.version });
        if (conflict) {
          // Keep only local edits. Unedited fields follow the latest read.
          setDraft({ ...updated, ...submitted, ...(keepNotes && { notes: draft.notes }) });
          setConflictFields(submitted);
          setError(conflictMessage);
        } else {
          setDraft(keepNotes ? { ...updated, notes: draft.notes } : updated);
          setLoadCount(count => count + 1);
          setSaved(true);
        }
      }
      // Page refresh has its own error surface and cannot change the write outcome.
      try { await onSaved?.(); } catch { /* The page owns the refresh notice. */ }
    } finally {
      if (current()) { setBusy(false); inFlight.current = false; }
    }
  }
  const hiddenText = record && draft ? [
    !record.rationaleEditable && (conflictFields?.rationale !== undefined || draft.rationale !== record.rationale) && draft.rationale,
    !record.reasonEditable && conflictFields?.reason !== undefined && record.options.find(o => o.value === draft.reason)?.label,
    (!record.reasonEditable || draft.reason !== OTHER_TRIAGE_REASON)
      && (draft.notes !== record.notes || conflictFields?.notes !== undefined) && draft.notes,
  ].filter(Boolean).join('\n') : '';
  // Before a triage meeting (status unset) nothing here can be edited and the card would
  // only explain that; it stays mounted (draft reporting) but renders nothing until there
  // is a status, an error or unsaved text to show (critique 2026-12-11). The first load
  // is quiet too, so a card that will vanish never flashes "Loading assessment…".
  if (!record && !error) return null;
  if (record?.version && record.status === 'unset' && !record.rationaleEditable && !record.reasonEditable
    && !error && !hiddenText && !lostWork) return null;
  return <section className="mb-4 rounded-xl border bg-white p-5" aria-label="Initial assessment">
    <h2 className="text-lg font-semibold">Scoring</h2>
    {record && draft && <form className="mt-3 space-y-4" onSubmit={save}>
      <p className="text-sm text-gray-700">{statusLine(record)}</p>
      {record.rationaleEditable && <section aria-label="Staff rationale" className="space-y-3">
        <h3 className="text-sm font-semibold">Staff rationale</h3>
        <p id="assessment-guidance" className="text-sm text-gray-600">Describe the strengths of this proposal and any questions staff should carry forward.</p>
        {canManage ? <>
          <EditorFocus label="Staff rationale" hint="Collapse to review and save your changes.">
            {({ expanded, control }) => (
              <>
                <StaffTextEditor expanded={expanded} toolbarEnd={control} value={draft.rationale} resetKey={loadCount} disabled={busy} maxLength={10000}
                  ariaLabel="Staff rationale" describedBy="assessment-guidance" toolbarLabel="Staff rationale formatting"
                  onChange={(text, { problem } = {}) => { change('rationale', text); setRationaleProblem(problem || null); }} />
                <RationaleWordCount text={draft.rationale} />
              </>
            )}
          </EditorFocus>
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
          disabled={busy || previewReadOnly} onReasonChange={value => change('reason', value)} onOtherRationaleChange={value => change('notes', value)} />
        {draft.reason !== OTHER_TRIAGE_REASON && record.notes && <div className="text-sm"><h3 className="font-medium">Existing Invite/Decline Notes</h3><p className="whitespace-pre-wrap text-gray-700">{record.notes}</p></div>}
      </>}
      <DecisionSaveLine part="assessment" dirty={lostWork} busy={busy} canSubmit={canSubmit}
        saved={saved && record.version} onDiscard={() => {
          setDraft(record); setRationaleProblem(null); setConflictFields(null);
          setLoadCount(count => count + 1); setSaved(false);
          if (record.version) setError('');
        }}>
        {record.version && ((record.rationaleEditable && record.rationale.trim()) || (record.reasonEditable && (record.reason != null || record.notes.trim())))
          ? savedLabel(record.savedAt) : record.version && record.rationaleEditable && canManage ? 'Not yet written' : null}
      </DecisionSaveLine>
    </form>}
    {!record && busy && <p role="status">Loading assessment…</p>}
    {saved && !record.version && <p role="status" className="mt-2 text-sm">Saved. Reload to keep editing.</p>}
    {hiddenText && !record.version && <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
      <label className="block font-medium text-amber-900">Your unsaved text
        <textarea readOnly value={hiddenText} rows={4} className="mt-1 block w-full rounded-md border border-gray-300 bg-white p-2 font-normal text-gray-900" />
      </label>
      <Button type="button" size="sm" variant="secondary" onClick={() => navigator.clipboard?.writeText(hiddenText)}>Copy</Button>
    </div>}
    {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    {!busy && (!record || !record.version) && <div className="mt-2 space-y-2">
      {lostWork && <p className="text-sm">Reloading replaces your drafts with the saved assessment.</p>}
      <Button type="button" size="sm" onClick={load}>{!record ? 'Try again' : 'Reload saved assessment'}</Button>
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
    case 'unset': return 'The triage meeting sets whether this is scored.';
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
