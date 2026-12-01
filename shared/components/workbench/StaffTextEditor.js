/**
 * StaffTextEditor — Tiptap editor for staff-text fields
 * (shared/utils/staff-text.js; docs/plans/STAFF_TEXT_FORMATTING_PLAN_2026-11-30.md).
 *
 * The parent holds the stored text. The editor loads from the parsed model as
 * document JSON (never HTML), and every edit emits
 * `onChange(text, { problem })` with the canonical stored text; `problem` is
 * non-null only if the text can't be stored exactly, and the parent must then
 * block Save. Subscript and superscript are lifted off spaces and off words the
 * format can't store as you type, so what the editor shows is what is stored.
 * Bold, italic and underline lose edge spaces only when serialized, which is
 * not visible.
 */

import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor } from '@tiptap/react';
import { Extension } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { EditorState, Plugin } from '@tiptap/pm/state';
import { DOMParser as ProseMirrorDOMParser, Slice } from '@tiptap/pm/model';
import {
  SUB_SUP_PENDING,
  docJsonToStaffModel,
  parseStaffText,
  serializeStaffModel,
  staffModelToDocJson,
  subSupKeepMask,
} from '../../utils/staff-text';

const STARTER_KIT_CONFIG = {
  blockquote: false,
  bulletList: false,
  code: false,
  codeBlock: false,
  heading: false,
  horizontalRule: false,
  listItem: false,
  orderedList: false,
  strike: false,
  link: false,
  listKeymap: false,
  trailingNode: false,
};

/**
 * Ranges where subscript or superscript must be removed: on whitespace, and on
 * any word the format can't store. `pendingAt` is the caret position: a word
 * ending exactly there may still be being typed (`-` before `6`), so it only
 * has to match SUB_SUP_PENDING. Without `pendingAt` every word must be
 * storable (SUB_SUP_WORD). Positions are ProseMirror document positions.
 * Exported for tests.
 */
export function invalidSubSupRanges(doc, pendingAt = null) {
  const ranges = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const chars = [];
    node.forEach((child, offset) => {
      if (!child.isText) {
        chars.push(null);
        return;
      }
      const marks = new Set(child.marks.map((mark) => mark.type.name));
      for (let i = 0; i < child.text.length; i += 1) {
        chars.push({ ch: child.text[i], pos: pos + 1 + offset + i, marks });
      }
    });
    for (const type of ['subscript', 'superscript']) {
      let word = [];
      const finish = () => {
        const text = word.map((c) => c.ch).join('');
        const typing = word.length && word[word.length - 1].pos + 1 === pendingAt;
        if (word.length && !(typing && SUB_SUP_PENDING.test(text))) {
          // Only the characters the format can't store lose the mark: `6.`
          // keeps the 6 (the same rule the serializer applies).
          subSupKeepMask(text).forEach((kept, offset) => {
            if (!kept) ranges.push({ from: word[offset].pos, to: word[offset].pos + 1, type });
          });
        }
        word = [];
      };
      for (const char of chars) {
        if (!char || !char.marks.has(type)) {
          finish();
        } else if (/\s/u.test(char.ch)) {
          finish();
          ranges.push({ from: char.pos, to: char.pos + 1, type });
        } else {
          word.push(char);
        }
      }
      finish();
    }
    return false;
  });
  return ranges;
}

const SubSupGuard = Extension.create({
  name: 'staffSubSupGuard',
  addProseMirrorPlugins() {
    return [new Plugin({
      // Runs on edits and on caret moves, so a sign left unfinished when the
      // caret leaves the word is removed then.
      appendTransaction(transactions, _oldState, state) {
        if (!transactions.some((tr) => tr.docChanged || tr.selectionSet)) return null;
        const { selection } = state;
        const ranges = invalidSubSupRanges(state.doc, selection.empty ? selection.from : null);
        if (!ranges.length) return null;
        const tr = state.tr;
        for (const { from, to, type } of ranges) tr.removeMark(from, to, state.schema.marks[type]);
        return tr;
      },
    })];
  },
});

export const STAFF_TEXT_EXTENSIONS = [
  StarterKit.configure(STARTER_KIT_CONFIG),
  Subscript.extend({ excludes: 'superscript' }),
  Superscript.extend({ excludes: 'subscript' }),
  SubSupGuard,
];

// No Markdown shortcuts while typing or pasting: "2 * 3 * 4" stays as typed.
// Formatting comes from the toolbar and keyboard shortcuts only.
export const STAFF_TEXT_EDITOR_OPTIONS = Object.freeze({ enableInputRules: false, enablePasteRules: false });

const HTML_ESCAPE = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (ch) => HTML_ESCAPE[ch]);
const BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'div', 'dl', 'dt', 'dd',
  'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3',
  'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre',
  'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
]);

function wrapMarks(text, marks) {
  const tags = [];
  if (marks.bold) tags.push('strong');
  if (marks.italic) tags.push('em');
  if (marks.underline) tags.push('u');
  if (marks.subscript) tags.push('sub');
  else if (marks.superscript) tags.push('sup');
  return tags.reduceRight((inner, tag) => `<${tag}>${inner}</${tag}>`, text);
}

/**
 * Reduce pasted HTML to paragraphs, line breaks and the five marks, with no
 * attributes. Other structure becomes paragraph boundaries; links become text.
 */
export function sanitizeStaffPasteHtml(rawHtml) {
  if (typeof DOMParser === 'undefined') {
    const text = String(rawHtml || '').replace(/<[^>]*>/g, ' ');
    return text.trim() ? `<p>${escapeHtml(text)}</p>` : '';
  }
  const parsed = new DOMParser().parseFromString(String(rawHtml || ''), 'text/html');
  const paragraphs = [];
  let current = [];
  const flush = () => {
    const content = current.join('');
    if (content) paragraphs.push(content);
    current = [];
  };
  const visit = (node, marks = {}, pre = false) => {
    if (node.nodeType === 3) {
      if (!pre) {
        current.push(wrapMarks(escapeHtml(node.nodeValue || ''), marks));
        return;
      }
      // Preformatted text: a blank line is a paragraph, a newline a line break.
      String(node.nodeValue || '').split(/\n[ \t]*\n/).forEach((block, index) => {
        if (index > 0) flush();
        block.split('\n').forEach((line, lineIndex) => {
          if (lineIndex > 0) current.push('<br>');
          if (line) current.push(wrapMarks(escapeHtml(line), marks));
        });
      });
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'br') {
      current.push('<br>');
      return;
    }
    if (tag === 'script' || tag === 'style') return;
    const block = BLOCK_TAGS.has(tag);
    if (block) flush();
    const next = { ...marks };
    if (tag === 'strong' || tag === 'b') next.bold = true;
    if (tag === 'em' || tag === 'i') next.italic = true;
    if (tag === 'u' || tag === 'ins') next.underline = true;
    if (tag === 'sub' && !next.superscript) next.subscript = true;
    if (tag === 'sup' && !next.subscript) next.superscript = true;
    // Word and Google Docs carry formatting in inline styles. Translate the
    // five supported ones, including explicit resets on a child (an upright
    // strain name inside an italic species name). Google Docs wraps everything
    // in <b style="font-weight:normal">.
    const style = String(node.getAttribute('style') || '').toLowerCase();
    if (/font-weight\s*:\s*(bold|bolder|[6-9]00)\b/.test(style)) next.bold = true;
    else if (/font-weight\s*:\s*(normal|lighter|[1-5]00)\b/.test(style)) next.bold = false;
    if (/font-style\s*:\s*(italic|oblique)/.test(style)) next.italic = true;
    else if (/font-style\s*:\s*normal/.test(style)) next.italic = false;
    if (/text-decoration(-line)?\s*:[^;]*underline/.test(style)) next.underline = true;
    else if (/text-decoration(-line)?\s*:\s*none/.test(style)) next.underline = false;
    if (/vertical-align\s*:\s*super/.test(style)) { next.superscript = true; next.subscript = false; }
    else if (/vertical-align\s*:\s*sub\b/.test(style)) { next.subscript = true; next.superscript = false; }
    else if (/vertical-align\s*:\s*baseline/.test(style)) { next.subscript = false; next.superscript = false; }
    const preserves = pre || tag === 'pre' || tag === 'textarea'
      || /white-space\s*:\s*(pre|pre-wrap|pre-line|break-spaces)\b/.test(style);
    Array.from(node.childNodes).forEach((child) => visit(child, next, preserves));
    if (block) flush();
  };
  Array.from(parsed.body.childNodes).forEach((node) => visit(node));
  flush();
  return paragraphs.map((content) => `<p>${content}</p>`).join('');
}

function insertExternalDrop(view, event) {
  const transfer = event.dataTransfer;
  if (!transfer) return false;
  const html = transfer.getData('text/html');
  const plain = transfer.getData('text/plain');
  if (!html && !plain) return false;
  const container = document.createElement('div');
  container.innerHTML = html ? sanitizeStaffPasteHtml(html) : `<p>${escapeHtml(plain)}</p>`;
  const slice = ProseMirrorDOMParser.fromSchema(view.state.schema).parseSlice(container, { preserveWhitespace: true });
  let coordinates = null;
  try {
    coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
  } catch {
    // Non-layout environments can't resolve coordinates; use the selection.
  }
  // A drop point between blocks (or unresolvable) falls back to the selection,
  // so dropped text always lands inside a paragraph.
  let position = coordinates?.pos ?? view.state.selection.from;
  if (!view.state.doc.resolve(position).parent.isTextblock) position = view.state.selection.from;
  // Open the parsed paragraphs (maxOpen) so dropped words join the surrounding
  // paragraph instead of becoming paragraphs of their own.
  view.dispatch(view.state.tr.replaceRange(position, position, Slice.maxOpen(slice.content)).scrollIntoView());
  event.preventDefault();
  return true;
}

const docFor = (value) => staffModelToDocJson(parseStaffText(value));

// Replace the content and start a fresh undo history, so Undo can't bring back
// a draft the staff member discarded by reloading.
function reseed(editor, value) {
  editor.commands.setContent(docFor(value), { emitUpdate: false });
  const { state } = editor;
  editor.view.updateState(EditorState.create({ doc: state.doc, plugins: state.plugins }));
}

function ToolbarButton({ onClick, active, disabled, label, children }) {
  const pressed = typeof active === 'boolean' ? { 'aria-pressed': active } : {};
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={`px-2 py-1 text-sm rounded border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 ${
        active ? 'bg-gray-900 text-white border-gray-900' : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
      } disabled:opacity-40`}
      {...pressed}
    >
      {children}
    </button>
  );
}

export default function StaffTextEditor({
  value = '',
  onChange,
  disabled = false,
  readOnly = false,
  ariaLabel,
  ariaLabelledBy,
  describedBy,
  maxLength,
  toolbarLabel = 'Text formatting',
  // Change on every load from the server (even one equal to the draft) to
  // reseed the editor and clear its undo history.
  resetKey,
}) {
  const lastExternalValue = useRef(value);
  const lastResetKey = useRef(resetKey);
  // Parsed once for the first render; later values arrive through reseed().
  const initialContent = useRef(null);
  if (initialContent.current === null) initialContent.current = docFor(value);
  const lastEmittedValue = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [problem, setProblem] = useState(null);
  const locked = disabled || readOnly;

  const editor = useEditor({
    extensions: STAFF_TEXT_EXTENSIONS,
    content: initialContent.current,
    editable: !locked,
    immediatelyRender: false,
    ...STAFF_TEXT_EDITOR_OPTIONS,
    // The toolbar reads isActive()/can() during render.
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        class: 'prose prose-sm max-w-none min-h-[8rem] px-3 py-2 focus:outline-none',
        role: 'textbox',
        'aria-multiline': 'true',
        ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
        ...(ariaLabelledBy ? { 'aria-labelledby': ariaLabelledBy } : {}),
        ...(describedBy ? { 'aria-describedby': describedBy } : {}),
        'aria-readonly': String(locked),
      },
      transformPastedHTML: sanitizeStaffPasteHtml,
      handleDrop: (view, event, _slice, moved) => (moved ? false : insertExternalDrop(view, event)),
    },
    onUpdate: ({ editor: current }) => {
      const result = serializeStaffModel(docJsonToStaffModel(current.getJSON()));
      // A sign still being typed shows as superscript or subscript but would be
      // stored plain: block Save until the word is finished or the caret leaves.
      const unfinished = invalidSubSupRanges(current.state.doc).length > 0;
      const problem = result.problem
        || (unfinished ? 'Finish the superscript or subscript (a sign needs a letter or digit next to it).' : null);
      lastEmittedValue.current = result.text;
      setProblem(problem);
      if (onChangeRef.current) onChangeRef.current(result.text, { problem });
    },
    // The guard removes an unfinished sign when the caret leaves the word; that
    // is a document change, so onUpdate runs and clears the problem.
  });

  // An echo of our own emit must not reset the caret. A server load (resetKey)
  // or a genuinely new value ("Start from Claude's draft") reseeds without
  // emitting an update and clears the undo history.
  useEffect(() => {
    if (!editor) return;
    if (resetKey !== lastResetKey.current) {
      lastResetKey.current = resetKey;
      lastExternalValue.current = value;
      lastEmittedValue.current = null;
      setProblem(null);
      reseed(editor, value);
      return;
    }
    if (value === lastEmittedValue.current) {
      lastExternalValue.current = value;
      return;
    }
    if (value === lastExternalValue.current) return;
    lastExternalValue.current = value;
    lastEmittedValue.current = null;
    setProblem(null);
    reseed(editor, value);
  }, [editor, value, resetKey]);

  useEffect(() => {
    if (editor) editor.setEditable(!locked, false);
  }, [editor, locked]);

  if (!editor) {
    return (
      <div className="border border-gray-300 rounded-lg">
        <div className="min-h-[8rem] px-3 py-2 text-sm text-gray-400">Loading editor…</div>
      </div>
    );
  }

  const length = typeof value === 'string' ? value.length : 0;
  const overLimit = Number.isFinite(maxLength) && length > maxLength;
  const toggleSubscript = () => editor.chain().focus().unsetSuperscript().toggleSubscript().run();
  const toggleSuperscript = () => editor.chain().focus().unsetSubscript().toggleSuperscript().run();

  return (
    <div>
      <div className="border border-gray-300 rounded-lg bg-white focus-within:ring-2 focus-within:ring-gray-900">
        <div role="toolbar" aria-label={toolbarLabel} className="flex flex-wrap gap-1 border-b border-gray-200 p-2 bg-gray-50 rounded-t-lg">
          <ToolbarButton label="Bold" active={editor.isActive('bold')} disabled={locked} onClick={() => editor.chain().focus().toggleBold().run()}><strong>B</strong></ToolbarButton>
          <ToolbarButton label="Italic" active={editor.isActive('italic')} disabled={locked} onClick={() => editor.chain().focus().toggleItalic().run()}><em>I</em></ToolbarButton>
          <ToolbarButton label="Underline" active={editor.isActive('underline')} disabled={locked} onClick={() => editor.chain().focus().toggleUnderline().run()}><u>U</u></ToolbarButton>
          <ToolbarButton label="Subscript" active={editor.isActive('subscript')} disabled={locked} onClick={toggleSubscript}>X₂</ToolbarButton>
          <ToolbarButton label="Superscript" active={editor.isActive('superscript')} disabled={locked} onClick={toggleSuperscript}>X²</ToolbarButton>
          <ToolbarButton label="Undo" disabled={locked || !editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>Undo</ToolbarButton>
          <ToolbarButton label="Redo" disabled={locked || !editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>Redo</ToolbarButton>
        </div>
        <EditorContent editor={editor} />
      </div>
      {overLimit && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {(length - maxLength).toLocaleString('en-US')} characters over the {maxLength.toLocaleString('en-US')} character limit (formatting counts). Shorten the text or remove formatting to save.
        </p>
      )}
      {problem && <p role="alert" className="mt-1 text-xs text-red-700">{problem}</p>}
    </div>
  );
}
