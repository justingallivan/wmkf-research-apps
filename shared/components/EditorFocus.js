import { useEffect, useId, useRef, useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

// Render the same nodes in both layouts to retain selection, undo and form ownership.
export default function EditorFocus({ label, children, plain = false, hint, notice, inlineLabel }) {
  const dialog = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const button = useRef(null);
  const lastField = useRef(null);
  const placeholder = useRef(null);
  useEffect(() => {
    if (!expanded) return;
    const viewport = window.visualViewport;
    const panel = dialog.current;
    if (!viewport) return;
    // Soft keyboards can shrink the visible area without changing CSS viewport units.
    const resize = () => {
      panel.style.maxHeight = viewport.height + 'px';
      panel.style.top = viewport.offsetTop + 'px';
      panel.style.bottom = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) + 'px';
    };
    resize();
    viewport.addEventListener('resize', resize);
    viewport.addEventListener('scroll', resize);
    return () => {
      viewport.removeEventListener('resize', resize);
      viewport.removeEventListener('scroll', resize);
      panel.style.maxHeight = panel.style.top = panel.style.bottom = '';
    };
  }, [expanded]);
  function toggle(event) {
    const panel = dialog.current;
    // A split invitation has editable text on both sides of its protected buttons.
    const active = document.activeElement;
    const keyboardButton = event?.type === 'click' && event.detail === 0 && active === button.current;
    const editor = panel.contains(active) && active.matches('textarea, [role="textbox"]')
      ? active : panel.contains(lastField.current) ? lastField.current : panel.querySelector('[role="textbox"], textarea');
    const range = editor?.tagName === 'TEXTAREA'
      ? [editor.selectionStart, editor.selectionEnd, editor.selectionDirection] : null;
    if (!expanded) placeholder.current.style.height = panel.getBoundingClientRect().height + 'px';
    const selection = window.getSelection();
    const { anchorNode, anchorOffset, focusNode, focusOffset } = selection || {};
    // Switch between inline non-modal and modal without moving the editor DOM.
    if (typeof panel.showModal !== 'function' || typeof panel.close !== 'function') {
      editor?.focus();
      return;
    }
    panel.close();
    if (expanded) panel.show();
    else panel.showModal();
    setExpanded(!expanded);
    const target = (expanded && keyboardButton) || !editor || editor.disabled ? button.current : editor;
    target.focus({ preventScroll: true });
    if (range) editor.setSelectionRange(...range);
    if (anchorNode && editor?.contains(anchorNode) && editor.contains(focusNode)) {
      const restore = () => selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset);
      restore();
      // The browser and ProseMirror can finish restoring focus after React lays out the toolbar.
      requestAnimationFrame(() => {
        if (document.activeElement === editor && editor.contains(anchorNode) && editor.contains(focusNode)
            && anchorOffset <= (anchorNode.length ?? anchorNode.childNodes.length)
            && focusOffset <= (focusNode.length ?? focusNode.childNodes.length)) restore();
      });
    }
  }
  const control = (
    <button ref={button} type="button" aria-label={expanded ? 'Collapse ' + label : 'Expand ' + label}
      title={expanded ? 'Collapse ' + label + ' (Esc)' : 'Expand ' + label}
      className="ml-auto flex shrink-0 items-center gap-2 rounded border border-gray-300 bg-white px-2 py-1 text-sm font-medium text-gray-700 hover:bg-gray-100 focus-visible:ring-2"
      onMouseDown={event => event.preventDefault()} onClick={toggle}>
      {expanded ? <><Minimize2 size={16} aria-hidden />Collapse</> : <Maximize2 size={16} aria-hidden />}
    </button>
  );
  return (
    // Keep one editor and undo stack. Only the modal is promoted to the top layer.
    <div ref={placeholder} className={expanded ? 'min-w-0' : 'contents'}>
      <dialog open data-editor-focus ref={dialog} data-inline-editor={expanded ? undefined : ''}
        aria-label={label + (expanded ? ' focus mode' : ' editor')}
        onFocusCapture={event => {
          if (event.target.matches('textarea, [role="textbox"]')) lastField.current = event.target;
        }}
        onClose={event => {
          if (event.target !== event.currentTarget) return;
          event.stopPropagation();
          // close() queues an event even when toggle has already reopened the panel.
          if (!event.currentTarget.open) {
            event.currentTarget.show();
            setExpanded(false);
            button.current.focus({ preventScroll: true });
          }
        }}
        onCancel={event => { if (expanded && event.target === event.currentTarget) { event.preventDefault(); event.stopPropagation(); toggle(); } }}
        onKeyDownCapture={event => {
          // Keep buttons reachable even when WebKit skips buttons in its Tab order.
          if (expanded && event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
            const fields = [...event.currentTarget.querySelectorAll(
              'button:enabled, textarea:enabled, input:enabled, select:enabled, a[href], summary, [contenteditable="true"], [tabindex="0"]'
            )].filter(node => !node.matches('[tabindex="-1"], :disabled') && node.getClientRects().length);
            const index = fields.indexOf(event.target);
            if (fields.length && (index >= 0 || event.target === event.currentTarget)) {
              event.preventDefault();
              const next = index < 0 ? 0 : (index + (event.shiftKey ? -1 : 1) + fields.length) % fields.length;
              fields[next].focus();
            }
            return;
          }
          // Tiptap handles Escape before the browser can cancel the dialog.
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || (!expanded && !event.repeat)) return;
          event.preventDefault();
          event.stopPropagation();
          if (expanded) toggle();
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
          {expanded && notice && <div className="max-h-[22dvh] shrink-0 overflow-auto break-words">{notice}</div>}
          {expanded && hint && <p className="text-sm text-gray-600">{hint}</p>}
        </div>
      </dialog>
    </div>
  );
}

export function FocusTextarea({ label, hint = 'Collapse to review and save your changes.', notice, className, inlineLabel, monospace = false, ...props }) {
  const generatedId = useId();
  const id = props.id || generatedId;
  return (
    <EditorFocus plain label={label} inlineLabel={inlineLabel ?? <label htmlFor={id}>{label}</label>} hint={hint} notice={notice}>
      {({ expanded }) => (
        <textarea {...props} id={id} className={expanded
          ? `min-h-40 w-full flex-1 resize-none rounded-lg border p-3 text-base leading-relaxed border-gray-300 focus:ring-2 focus:ring-gray-700 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed${monospace ? ' font-mono' : ''}`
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
export function WritingField({ label, caption, prompt = false, id, notice, hint = 'Collapse to return to the form. Your edits stay in place.', ...props }) {
  const generatedId = useId();
  const fieldId = id || generatedId;
  return (
    <FocusTextarea {...props} id={fieldId} label={label}
      inlineLabel={<label className="min-w-0 break-words" htmlFor={fieldId}>{caption ?? label}</label>}
      monospace={prompt || props.className?.includes('font-mono')}
      notice={prompt ? <><p className="text-xs text-gray-600">{(props.value || '').length.toLocaleString()} characters</p>{notice}</> : notice}
      hint={hint} />
  );
}
