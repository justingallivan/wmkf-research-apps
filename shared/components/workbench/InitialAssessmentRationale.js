import EditorFocus from '../EditorFocus';
import StaffTextEditor from './StaffTextEditor';
import StaffText from './StaffText';
import { staffValueToHtml, STAFF_HTML_FORMAT } from '../../utils/staff-html';
import { useEffect, useRef, useState } from 'react';
import { Button } from '../Layout';
import { requestJson } from '../../utils/api-request';

const endpoint = '/api/workbench/initial-assessment-rationale';
const read = requestId => requestJson(endpoint + '?requestId=' + encodeURIComponent(requestId));

// The Workbench keys this editor by request ID.
export default function InitialAssessmentRationale({ requestId, proposalHref = null, active = true, onSaved }) {
  const [record, setRecord] = useState(null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const generation = useRef(0);

  async function load() {
    const current = ++generation.current;
    setBusy(true);
    setError('');
    try {
      const result = await read(requestId);
      if (generation.current !== current) return;
      if (!record) setDraft(result.rationale);
      else setConflict(previous => previous || (result.rationale !== record.rationale && result.rationale !== draft));
      setRecord(result);
    } catch (failure) {
      if (generation.current === current) setError(failure.message);
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  useEffect(() => {
    if (active) load();
    return () => { generation.current += 1; };
    // Refresh the ETag on activation after a scoring change; keep any draft.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  async function save(event) {
    event.preventDefault();
    if (busy || conflict || !record?.version || draft === record.rationale) return;
    const current = generation.current;
    const rationale = draft;
    setBusy(true);
    setError('');
    setSaved(false);
    try {
      await requestJson(endpoint, {
        method: 'POST',
        body: { requestId, rationale, format: STAFF_HTML_FORMAT, version: record.version },
      });
      if (generation.current !== current) return;
      setSaved(true);
      setRecord({ rationale, version: null });
      setDraft(rationale);
      const updated = await read(requestId);
      if (generation.current !== current) return;
      setRecord(updated);
      if (onSaved) await onSaved();
      if (generation.current !== current) return;
      if (updated.rationale !== rationale) {
        setSaved(false);
        setConflict(true);
      }
    } catch (failure) {
      if (generation.current !== current) return;
      setError(failure.message);
      if (failure.status === 409) setRecord({ ...record, version: null });
    } finally {
      if (generation.current === current) setBusy(false);
    }
  }

  return (
    <section className="mb-4 rounded-xl border bg-white p-5" aria-labelledby="initial-rationale-heading">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 id="initial-rationale-heading" className="text-lg font-semibold">Staff rationale</h2>
        {proposalHref && (
          <a href={proposalHref} target="_blank" rel="noopener noreferrer"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm font-medium text-gray-900 hover:bg-gray-50">
            View proposal
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        )}
      </div>
      <p id="initial-rationale-guidance" className="mt-1 text-sm text-gray-600">
        Describe the strengths of this proposal and any questions staff should carry forward.
      </p>
      {record && (
        <form className="mt-3 space-y-3" onSubmit={save}>
          <EditorFocus label="Staff rationale" hint="Collapse to review and save your changes.">
            {({ expanded, control }) => (
              <StaffTextEditor expanded={expanded} toolbarEnd={control} ariaLabel="Staff rationale" describedBy="initial-rationale-guidance"
                value={draft} disabled={busy} maxLength={10000}
                onChange={value => { setDraft(value); setSaved(false); }} />
            )}
          </EditorFocus>
          {conflict && (
            <div className="space-y-2 text-sm">
              <p className="font-medium">Current saved rationale</p>
              <StaffText value={record.rationale} empty="The saved rationale was cleared." />
              <Button size="sm" type="button" onClick={() => { setDraft(staffValueToHtml(draft)); setConflict(false); }}>Keep my draft</Button>
              {' '}
              <Button size="sm" type="button" onClick={() => {
                setDraft(record.rationale);
                setConflict(false);
              }}>Use saved rationale</Button>
            </div>
          )}
          <Button size="sm" type="submit" loading={busy}
            disabled={!record.version || conflict || draft.length > 10000 || draft === record.rationale}>
            Save rationale
          </Button>
        </form>
      )}
      {saved && <p className="mt-2 text-sm" role="status">Rationale saved.</p>}
      {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
      {!record && busy && <p className="mt-2 text-sm" role="status">Loading rationale…</p>}
      {!busy && (!record || !record.version) && (
        <Button size="sm" type="button" onClick={load}>Reload saved rationale</Button>
      )}
    </section>
  );
}
