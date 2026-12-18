import { useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';
import ProposalDiscussion from './ProposalDiscussion';
/**
 * PD Notes editor (docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md). Controlled:
 * it renders one store entry (`usePdNotesStore`) and owns no requests, so a
 * triage meeting card can unmount and remount without losing a draft or a
 * reply. `PdNotesPanel` is the request page's card around it.
 */
import { savedLabel } from '../../utils/j27AskView';
import DecisionSaveLine from './DecisionSaveLine';
import StaffTextEditor from './StaffTextEditor';
import { Button } from '../Layout';
import { isDirty, PD_NOTES_MAX } from '../../utils/usePdNotesStore';

export function PdNotesEditor(props) {
  const { entry, store } = props;
  if (!entry || entry.status === 'idle' || entry.status === 'loading') {
    return <p className="text-sm text-gray-600" role="status">Loading PD Notes…</p>;
  }
  if (entry.status === 'unavailable') {
    return <p className="text-sm text-gray-600">PD Notes are not available for this request.</p>;
  }
  if (entry.status === 'error') {
    return (
      <div className="space-y-2 text-sm">
        <p className="text-red-700" role="alert">{entry.error}</p>
        <Button size="sm" type="button" variant="secondary" onClick={() => store.load(entry.requestId)}>Try again</Button>
      </div>
    );
  }
  return <ReadyNotes key={entry.requestId} {...props} />;
}

function ReadyNotes({ entry, store, readOnly, showSaveDate, allowDiscussion, labelId }) {
  const dialog = useRef(null);
  const [expanded, setExpanded] = useState(false);
  function toggle() {
    const panel = dialog.current;
    const editor = panel.querySelector('[role="textbox"]');
    const selection = window.getSelection();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection || {};
    // Switch between inline non-modal and modal without moving the editor DOM.
    panel.close();
    if (expanded) panel.show();
    else panel.showModal();
    setExpanded(!expanded);
    editor?.focus({ preventScroll: true });
    if (anchorNode && editor?.contains(anchorNode) && editor.contains(focusNode)) {
      selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
    }
  }
  const dirty = isDirty(entry);
  const tooLong = entry.draft.length > PD_NOTES_MAX;
  // Warn from 90% of the limit; over it, the editor itself says by how much.
  const nearLimit = !tooLong && entry.draft.length >= PD_NOTES_MAX * 0.9;
  return (
    // Keep one editor and undo stack. Only the modal is promoted to the top layer.
    <dialog open ref={dialog} aria-label="PD Notes" role={expanded ? undefined : 'group'}
      onCancel={event => { if (expanded) { event.preventDefault(); toggle(); } }}
      onKeyDownCapture={event => {
        // Tiptap handles Escape before the browser can cancel the dialog.
        if (!expanded || event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        event.stopPropagation();
        toggle();
      }}
      className={expanded
        ? 'fixed inset-0 m-auto h-dvh w-screen max-h-none max-w-5xl overflow-auto overscroll-contain border-0 bg-white p-3 sm:h-[88dvh] sm:w-[94vw] sm:rounded-xl text-gray-900 shadow-xl backdrop:bg-slate-950/50 sm:p-6'
        : 'static m-0 block w-full min-w-0 border-0 bg-transparent p-0 text-inherit'}>
      <form className={expanded ? 'mx-auto flex h-full max-w-[80ch] flex-col gap-3' : 'space-y-2'} onSubmit={(event) => { event.preventDefault(); store.save(entry.requestId); }}>
        {expanded && <h2 className="text-xl font-semibold">PD Notes</h2>}
        <p className="text-xs text-gray-600">Staff only. Never shown to the Chairs or Board.</p>
        <StaffTextEditor value={entry.draft} resetKey={entry.resetKey} maxLength={PD_NOTES_MAX}
          expanded={expanded} toolbarEnd={
            <button type="button" aria-label={expanded ? 'Collapse PD Notes' : 'Expand PD Notes'}
              title={expanded ? 'Collapse PD Notes (Esc)' : 'Expand PD Notes'}
              className="ml-auto flex items-center gap-2 rounded border border-gray-300 bg-white px-2 py-1 text-sm font-medium text-gray-700 hover:bg-gray-100 focus-visible:ring-2"
              onMouseDown={event => event.preventDefault()} onClick={toggle}>
              {expanded ? <><Minimize2 size={16} aria-hidden />Collapse</> : <Maximize2 size={16} aria-hidden />}
            </button>}
          readOnly={readOnly || entry.saving} ariaLabelledBy={expanded ? undefined : labelId}
          ariaLabel={expanded ? 'PD Notes' : undefined}
          onChange={(html) => store.setDraft(entry.requestId, html)} />
        {allowDiscussion && !readOnly && <div hidden={expanded}><ProposalDiscussion requestId={entry.requestId} store={store}
          disabled={entry.saving || entry.conflict} /></div>}
        {nearLimit && (
          <p className="text-xs text-amber-800" role="status">
            {entry.draft.length.toLocaleString('en-US')} of {PD_NOTES_MAX.toLocaleString('en-US')} characters used (formatting counts).
          </p>
        )}
        {entry.conflict && (
          <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
            <p className="text-amber-900">
              Someone else changed the PD Notes after you opened them. Copy anything you want to keep from
              your version, then load theirs.
            </p>
            <Button size="sm" type="button" variant="secondary" disabled={entry.saving}
              onClick={() => store.load(entry.requestId, { replace: true })}>
              Load their version
            </Button>
          </div>
        )}
        {showSaveDate ? (
          <DecisionSaveLine part="PD Notes" dirty={dirty && !readOnly} busy={entry.saving}
            canSubmit={!entry.conflict && !tooLong} onDiscard={() => store.discard(entry.requestId)}
            saved={Boolean(entry.notice && entry.loadedNotes.trim())}>
            {/* An empty editor already shows there are no notes (owner 2026-12-12). */}
            {entry.loadedNotes.trim() ? savedLabel(entry.savedAt) : entry.notice || ''}
          </DecisionSaveLine>
        ) : !readOnly && (
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" type="submit" loading={entry.saving}
              disabled={!dirty || entry.conflict || tooLong}>
              Save PD Notes
            </Button>
          </div>
        )}
        {!showSaveDate && entry.notice && <p className="text-sm" role="status">{entry.notice}</p>}
        {entry.error && <p className="text-sm text-red-700" role="alert">{entry.error}</p>}
      </form>
    </dialog>
  );
}

export default function PdNotesPanel({ requestId, store, readOnly = false }) {
  const entry = store.entries[requestId];
  if (entry?.status === 'unavailable') return null;
  return (
    <section aria-labelledby="pd-notes-heading" className="mt-4 rounded-xl border border-gray-200 bg-white p-4 sm:p-5">
      <h2 id="pd-notes-heading" className="mb-2 text-lg font-semibold text-gray-900">PD Notes</h2>
      <PdNotesEditor allowDiscussion showSaveDate entry={entry} store={store} readOnly={readOnly} labelId="pd-notes-heading" />
    </section>
  );
}
