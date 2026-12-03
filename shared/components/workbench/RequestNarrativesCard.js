import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import { requestJson } from '../../utils/api-request';
import { REQUEST_NARRATIVE_FIELDS, countWords } from '../../config/requestNarratives';
import { staffVisibleText, STAFF_HTML_FORMAT } from '../../utils/staff-html';
import { Button, Card } from '../Layout';
import StaffText from './StaffText';
import StaffTextEditor from './StaffTextEditor';

// The one-page fields appear only when the server says the request is in scope
// and they could be read (`onePage: 'available'`).
const fieldKeys = data => Object.keys(REQUEST_NARRATIVE_FIELDS)
  .filter(key => !REQUEST_NARRATIVE_FIELDS[key].onePage || data?.onePage === 'available');
const textValues = data => Object.fromEntries(fieldKeys(data).map(key => [key, data[key] ?? '']));
const isOnePage = data => data?.onePage === 'available' || data?.onePage === 'unavailable';

// Words are counted on the text staff see, without formatting markers.
function WordCount({ text, target }) {
  const words = countWords(staffVisibleText(text));
  if (!target) return <p className="mt-1 text-xs text-gray-500">{words} {words === 1 ? 'word' : 'words'}</p>;
  const over = words > target;
  return (
    <p className={`mt-1 text-xs ${over ? 'text-amber-700' : 'text-gray-500'}`}>
      {words} of {target} words{over && ' (over the one-page target; you can still save)'}
    </p>
  );
}

// The Scoring pointer only makes sense in the phase layout (readFirst), which has that section.
function OnePageNotes({ data, readFirst }) {
  if (!isOnePage(data)) return null;
  return (
    <>
      {data.onePage === 'unavailable' && <p className="mt-3 text-sm text-amber-700">Methodology and Personnel couldn’t be read. Reload to try again.</p>}
      {readFirst && <p className="mt-3 text-sm text-gray-600">The rationale for the Program Chairs is the Staff rationale, under Scoring on Initial Assessment.</p>}
    </>
  );
}

// The keyed editor also fences state before effects run on request navigation.
// readFirst (phase-layout Overview) shows the saved text with an Edit button;
// without it the editor is always open, as in the legacy layout.
export default function RequestNarrativesCard({ requestId, readFirst = false }) {
  return requestId ? <NarrativeEditor key={requestId} requestId={requestId} readFirst={readFirst} /> : null;
}

function NarrativeEditor({ requestId, readFirst }) {
  const router = useRouter();
  const [editing, setEditing] = useState(!readFirst);
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [needsReload, setNeedsReload] = useState(false);
  // Per-field formatting the editor reports it can't store; blocks Save.
  const [problems, setProblems] = useState({});
  // Bumped on every load from the server; the editors reseed and clear undo.
  const [loadCount, setLoadCount] = useState(0);
  const generation = useRef(0);
  const pending = useRef(false);
  const url = `/api/workbench/request-narratives?requestId=${encodeURIComponent(requestId)}`;

  useEffect(() => {
    const token = ++generation.current;
    requestJson(url).then(data => {
      if (token !== generation.current) return;
      setSaved(data); setDraft(textValues(data)); setLoadCount(count => count + 1);
    }).catch(failure => {
      if (token === generation.current) setError(failure.message);
    });
    return () => { generation.current += 1; };
  }, [url]);

  const dirty = saved && draft && fieldKeys(saved).some(key => draft[key] !== (saved[key] ?? ''));
  // Formatting adds stored characters, so the limit is checked here, not typed.
  const overLimit = saved && draft && fieldKeys(saved).some(key => (draft[key] ?? '').length > REQUEST_NARRATIVE_FIELDS[key].maxLength);
  const blocked = overLimit || Object.values(problems).some(Boolean);
  useEffect(() => {
    if (!dirty) return undefined;
    let approvedDestination = null;
    const clearApproval = () => { approvedDestination = null; };
    const allow = url => {
      const destination = new URL(url, window.location.href).href;
      if (approvedDestination === destination) return true;
      if (!window.confirm('Discard your unsaved request text?')) return false;
      approvedDestination = destination;
      return true;
    };
    const warn = event => { event.preventDefault(); event.returnValue = ''; };
    const beforeRoute = (url, options) => {
      if (allow(url)) return;
      const failure = Object.assign(new Error('Unsaved request text'), { cancelled: true });
      router.events.emit('routeChangeError', failure, url, options);
      throw failure;
    };
    const previousState = window.history.state;
    const previousUrl = window.location.href;
    router.beforePopState(({ as }) => {
      clearApproval();
      if (allow(as)) return true;
      window.history.pushState(previousState, '', previousUrl);
      return false;
    });
    window.addEventListener('beforeunload', warn);
    router.events.on('routeChangeStart', beforeRoute);
    router.events.on('routeChangeComplete', clearApproval);
    router.events.on('routeChangeError', clearApproval);
    return () => {
      window.removeEventListener('beforeunload', warn);
      router.events.off('routeChangeStart', beforeRoute);
      router.events.off('routeChangeComplete', clearApproval);
      router.events.off('routeChangeError', clearApproval);
      router.beforePopState(() => true);
    };
  }, [dirty, router]);

  async function reload({ closeEditor = false } = {}) {
    if (pending.current) return;
    const prompt = closeEditor ? 'Discard your unsaved request text?' : 'Discard your unsaved draft and reload the saved text?';
    if (dirty && !window.confirm(prompt)) return;
    pending.current = true; setBusy(true);
    const token = ++generation.current;
    try {
      const data = await requestJson(url);
      if (token !== generation.current) return;
      setSaved(data); setDraft(textValues(data)); setProblems({}); setLoadCount(count => count + 1); setError(''); setNotice(''); setNeedsReload(false);
      if (closeEditor) setEditing(false);
    } catch (failure) {
      if (token === generation.current) setError(failure.message);
    } finally {
      if (token === generation.current) { pending.current = false; setBusy(false); }
    }
  }

  async function save(event) {
    event.preventDefault();
    if (pending.current || !dirty || blocked || !saved?.canEdit || !saved.version || needsReload) return;
    pending.current = true; setBusy(true); setError(''); setNotice('');
    const token = ++generation.current;
    const changes = Object.fromEntries(fieldKeys(saved)
      .filter(key => draft[key] !== (saved[key] ?? '')).map(key => [key, draft[key]]));
    try {
      await requestJson('/api/workbench/request-narratives', {
        method: 'PATCH', body: { requestId, version: saved.version, format: STAFF_HTML_FORMAT, changes },
      });
      if (token !== generation.current) return;
      setNotice('Saved.'); setNeedsReload(true);
      // Explicit reload after successful save, never polling over an active draft.
      try {
        const data = await requestJson(url);
        if (token !== generation.current) return;
        setSaved(data); setDraft(textValues(data)); setProblems({}); setLoadCount(count => count + 1); setNeedsReload(false);
        if (readFirst) setEditing(false);
      } catch {
        if (token === generation.current) setError('Saved, but the latest text could not be reloaded. Reload before editing again.');
      }
    } catch (failure) {
      if (token !== generation.current) return;
      setError(failure.message); setNeedsReload(true);
    } finally {
      if (token === generation.current) { pending.current = false; setBusy(false); }
    }
  }

  // Earlier cycles never had request text (owner, 2026-11-29): no card at all.
  if (saved?.cycleScope === false) return null;
  const title = isOnePage(saved) ? 'Summary for the Program Chairs' : 'Executive Summary';
  if (readFirst && !editing) {
    return (
      <Card hover={false}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-gray-900">{title}</h2>
          {saved?.canEdit && <Button type="button" variant="secondary" size="sm"
            aria-label={`Edit ${title}`} onClick={() => { setNotice(''); setEditing(true); }}>Edit</Button>}
        </div>
        {!saved && !error && <p role="status" className="mt-3 text-sm text-gray-500">Loading request text…</p>}
        {saved && fieldKeys(saved).map(key => (
          <div key={key} className="mt-3">
            {isOnePage(saved) && <h3 className="text-sm font-medium text-gray-900">{REQUEST_NARRATIVE_FIELDS[key].label}</h3>}
            <StaffText value={saved[key]} empty={<p className="text-sm text-gray-700">Not yet provided.</p>} />
          </div>
        ))}
        <OnePageNotes data={saved} readFirst={readFirst} />
        {notice && <p role="status" className="mt-2 text-sm text-gray-700">{notice}</p>}
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        {error && <div className="mt-3"><Button type="button" variant="secondary" disabled={busy} onClick={() => reload()}>Reload saved text</Button></div>}
      </Card>
    );
  }

  return (
    <Card hover={false}>
      <h2 className="text-base font-semibold text-gray-900">{title}</h2>
      <p className="mt-1 text-sm text-gray-600">Staff changes are saved only when you choose Save.</p>
      {!draft && !error && <p role="status">Loading request text…</p>}
      {draft && <form onSubmit={save} className="mt-4 space-y-4">
        {fieldKeys(saved).map(key => { const field = REQUEST_NARRATIVE_FIELDS[key]; return <div key={key}>
          <p className="block text-sm font-medium text-gray-900">{field.label}</p>
          <div className="mt-1">{saved.canEdit ? <StaffTextEditor
            value={draft[key]} resetKey={loadCount} disabled={busy} readOnly={needsReload} maxLength={field.maxLength}
            ariaLabel={field.label} toolbarLabel={`${field.label} formatting`}
            onChange={(text, { problem } = {}) => {
              setDraft(current => ({ ...current, [key]: text }));
              setProblems(current => ({ ...current, [key]: problem || null }));
              setNotice('');
            }}
          /> : <StaffText id={`request-${key}`} value={draft[key]} empty={<p id={`request-${key}`} className="text-sm text-gray-700">Not yet provided.</p>} />}</div>
          {saved.canEdit && isOnePage(saved) && <WordCount text={draft[key]} target={field.wordTarget} />}
        </div>; })}
        {saved.canEdit && <Button type="submit" loading={busy} disabled={!dirty || blocked || !saved.version || needsReload || busy}>Save request text</Button>}
        {dirty && <p className="text-sm text-gray-600">Unsaved changes</p>}
      </form>}
      {draft && <OnePageNotes data={saved} readFirst={readFirst} />}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => reload()}>Reload saved text</Button>
        {readFirst && <Button type="button" variant="secondary" disabled={busy} onClick={() => reload({ closeEditor: true })}>Cancel</Button>}
      </div>
      {notice && <p role="status" className="mt-2 text-sm text-gray-700">{notice}</p>}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </Card>
  );
}
