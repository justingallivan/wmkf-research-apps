import { useId, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

// Render the same nodes in both layouts to retain selection, undo and form ownership.
export default function EditorFocus({ label, children, plain = false, hint, notice, inlineLabel }) {
  const dialog = useRef(null);
  const [expanded, setExpanded] = useState(false);
  function toggle() {
    const panel = dialog.current;
    // A split invitation has editable text on both sides of its protected buttons.
    const active = document.activeElement;
    const editor = panel.contains(active) && active.matches('textarea, [role="textbox"]')
      ? active : panel.querySelector('[role="textbox"], textarea');
    const selection = window.getSelection();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection || {};
    // Switch between inline non-modal and modal without moving the editor DOM.
    panel.close();
    if (expanded) panel.show();
    else panel.showModal();
    setExpanded(!expanded);
    editor?.focus({ preventScroll: true });
    if (anchorNode && editor?.contains(anchorNode) && editor.contains(focusNode)) {
      const restore = () => selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
      restore();
      // The browser and ProseMirror can finish restoring focus after React lays out the toolbar.
      requestAnimationFrame(() => {
        if (document.activeElement === editor && editor.contains(anchorNode) && editor.contains(focusNode)
            && anchorOffset <= anchorNode.length && focusOffset <= focusNode.length) restore();
      });
    }
  }
  const control = (
    <button type="button" aria-label={expanded ? 'Collapse ' + label : 'Expand ' + label}
      title={expanded ? 'Collapse ' + label + ' (Esc)' : 'Expand ' + label}
      className="ml-auto flex shrink-0 items-center gap-2 rounded border border-gray-300 bg-white px-2 py-1 text-sm font-medium text-gray-700 hover:bg-gray-100 focus-visible:ring-2"
      onMouseDown={event => event.preventDefault()} onClick={toggle}>
      {expanded ? <><Minimize2 size={16} aria-hidden />Collapse</> : <Maximize2 size={16} aria-hidden />}
    </button>
  );
  return (
    // Keep one editor and undo stack. Only the modal is promoted to the top layer.
    <dialog open ref={dialog} aria-label={expanded ? label + ' focus mode' : undefined} role={expanded ? undefined : 'group'}
      onCancel={event => { if (expanded && event.target === event.currentTarget) { event.preventDefault(); event.stopPropagation(); toggle(); } }}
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
      <div className={expanded ? 'mx-auto flex h-full max-w-[80ch] flex-col gap-3' : 'contents'}>
        {plain ? (
          <div className="flex items-center gap-2 text-sm font-semibold">
            {inlineLabel ?? label}
            {control}
          </div>
        ) : expanded && <h2 className="text-xl font-semibold">{label}</h2>}
        {children({ expanded, control })}
        {expanded && notice}
        {expanded && hint && <p className="text-sm text-gray-600">{hint}</p>}
      </div>
    </dialog>
  );
}

export function FocusTextarea({ label, hint = 'Collapse to review and save your changes.', notice, className, inlineLabel, monospace = false, ...props }) {
  return (
    <EditorFocus plain label={label} inlineLabel={inlineLabel} hint={hint} notice={notice}>
      {({ expanded }) => (
        <textarea {...props} aria-label={inlineLabel ? undefined : label} className={expanded
          ? `min-h-40 w-full flex-1 resize-none rounded-lg border p-3 text-base leading-relaxed${monospace ? ' font-mono' : ''}`
          : className} />
      )}
    </EditorFocus>
  );
}

// Only callers opting into focus mode supply the toolbar control.
export function FocusRichEditor({ editor: Editor, hint, notice, ...props }) {
  return (
    <EditorFocus label={props.ariaLabel} hint={hint} notice={notice}>
      {({ expanded, control }) => <Editor {...props} expanded={expanded} toolbarEnd={control} />}
    </EditorFocus>
  );
}

// Keep labels associated with the input without nesting the expand button inside a label.
export function WritingField({ label, caption, prompt = false, id, ...props }) {
  const generatedId = useId();
  const fieldId = id || generatedId;
  return (
    <FocusTextarea {...props} id={fieldId} label={label}
      inlineLabel={<label className="min-w-0 break-words" htmlFor={fieldId}>{caption ?? label}</label>}
      monospace={prompt || props.className?.includes('font-mono')}
      notice={prompt && <p className="text-xs text-gray-600">{(props.value || '').length.toLocaleString()} characters</p>}
      hint="Collapse to return to the form. Your edits stay in place." />
  );
}
