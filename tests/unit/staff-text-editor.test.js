/**
 * @jest-environment jsdom
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import StaffTextEditor, { STAFF_TEXT_EDITOR_OPTIONS, STAFF_TEXT_EXTENSIONS, invalidSubSupRanges } from '../../shared/components/workbench/StaffTextEditor';
import StaffText from '../../shared/components/workbench/StaffText';
import {
  docJsonToStaffModel,
  parseStaffText,
  serializeStaffModel,
  staffModelToDocJson,
} from '../../shared/utils/staff-text';

// jsdom has no layout. Tiptap's deferred focus scrolls the selection into
// view, which asks a Range for its rectangles; give it empty ones.
beforeAll(() => {
  const rect = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [];
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => rect;
});

// Rendered HTML of a React element, through Testing Library (jsdom).
const renderToStaticMarkup = (element) => {
  const { container, unmount } = render(element);
  const html = container.innerHTML.replace(/ class="[^"]*"/g, '');
  unmount();
  return html;
};
const stored = (editor) => serializeStaffModel(docJsonToStaffModel(editor.getJSON())).text;
const headless = (value, options = STAFF_TEXT_EDITOR_OPTIONS) => new Editor({
  ...options,
  extensions: STAFF_TEXT_EXTENSIONS,
  content: staffModelToDocJson(parseStaffText(value)),
});
// Select [from, to) in the first paragraph by text offset (position = offset + 1).
const select = (editor, from, to) => editor.commands.setTextSelection({ from: from + 1, to: to + 1 });

describe('StaffText display', () => {
  test('renders only text nodes and the five mark elements', () => {
    const html = renderToStaticMarkup(<StaffText value={'**B** *i* ++u++ H~2~O ^3^He\nnext\n\n<script>alert(1)</script>'} />);
    expect(html).toContain('<strong>B</strong> <em>i</em> <u>u</u> H<sub>2</sub>O <sup>3</sup>He<br>next');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toMatch(/<script|on\w+=|href=/);
  });

  test('plain prose shows as written, lists and all', () => {
    const html = renderToStaticMarkup(<StaffText value={'- one\n1. two\nabout ~50,000 and x^2+y^2'} />);
    expect(html).toContain('- one<br>1. two<br>about ~50,000 and x^2+y^2');
  });

  test('empty value shows the empty fallback', () => {
    expect(renderToStaticMarkup(<StaffText value="" empty={<span>none</span>} />)).toBe('<span>none</span>');
  });
});

describe('editor rules (headless Tiptap)', () => {
  test('subscript on a selection with a space covers only the words', () => {
    const editor = headless('x2 mol');
    select(editor, 1, 6);
    editor.commands.toggleSubscript();
    expect(stored(editor)).toBe('x~2~ ~mol~');
    expect(editor.getHTML()).toBe('<p>x<sub>2</sub> <sub>mol</sub></p>');
    editor.destroy();
  });

  test('superscript is lifted off a word the format cannot store, as soon as it is applied', () => {
    const editor = headless('1/2 and 10-6');
    select(editor, 0, 3);
    editor.commands.toggleSuperscript();
    // Only the slash can't be superscript; the digits keep it.
    expect(editor.getHTML()).toBe('<p><sup>1</sup>/<sup>2</sup> and 10-6</p>');
    select(editor, 10, 12);
    editor.commands.toggleSuperscript();
    expect(stored(editor)).toBe('^1^/^2^ and 10^-6^');
    editor.destroy();
  });

  test('typing a space inside subscript ends it', () => {
    const editor = headless('H');
    editor.commands.setTextSelection(2);
    editor.commands.toggleSubscript();
    for (const ch of '2 x') editor.commands.insertContent(ch);
    expect(stored(editor)).toBe('H~2~ x');
    editor.destroy();
  });

  test('italic over a trailing space stores without it, and reload matches', () => {
    const editor = headless('alpha beta');
    select(editor, 0, 6);
    editor.commands.toggleItalic();
    const text = stored(editor);
    expect(text).toBe('*alpha* beta');
    expect(renderToStaticMarkup(<StaffText value={text} />)).toContain('<em>alpha</em> beta');
    editor.destroy();
  });

  test('nested marks with underline store and reload exactly', () => {
    const editor = headless('alpha beta gamma');
    select(editor, 0, 16);
    editor.commands.toggleBold();
    select(editor, 6, 16);
    editor.commands.toggleItalic();
    select(editor, 11, 16);
    editor.commands.toggleUnderline();
    const text = stored(editor);
    expect(text).toBe('**alpha *beta ++gamma++***');
    const reloaded = headless(text);
    expect(reloaded.getHTML()).toBe(editor.getHTML());
    editor.destroy();
    reloaded.destroy();
  });

  test('crossing bold and italic that meet at a space: marks lift off the spaces (looks the same)', () => {
    const editor = headless('alpha beta gamma');
    select(editor, 0, 10);
    editor.commands.toggleBold();
    select(editor, 6, 16);
    editor.commands.toggleItalic();
    const reloaded = headless(stored(editor));
    expect(reloaded.getHTML()).toBe('<p><strong>alpha</strong> <strong><em>beta</em></strong> <em>gamma</em></p>');
    expect(reloaded.getText()).toBe(editor.getText());
    editor.destroy();
    reloaded.destroy();
  });

  test('a mark across a line break is closed and reopened around it', () => {
    const editor = new Editor({ extensions: STAFF_TEXT_EXTENSIONS, content: '<p>one<br>two</p>' });
    editor.commands.selectAll();
    editor.commands.toggleBold();
    expect(stored(editor)).toBe('**one**\n**two**');
    editor.destroy();
  });

});

describe('StaffTextEditor component', () => {
  test('loads formatted text, shows the toolbar, and emits nothing on load', async () => {
    const onChange = jest.fn();
    render(<StaffTextEditor value={'*Drosophila* in H~2~O'} onChange={onChange} ariaLabel="Methodology" />);
    const editor = await screen.findByRole('textbox', { name: 'Methodology' });
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Bold', 'Italic', 'Underline', 'Subscript', 'Superscript', 'Undo', 'Redo',
    ]);
    expect(editor.querySelector('em')).toHaveTextContent('Drosophila');
    expect(editor.querySelector('sub')).toHaveTextContent('2');
    expect(onChange).not.toHaveBeenCalled();
  });

  test('a toolbar edit emits canonical stored text, and the parent echo does not reseed', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<StaffTextEditor value="Escherichia coli" onChange={onChange} ariaLabel="Summary" />);
    const editor = await screen.findByRole('textbox', { name: 'Summary' });
    fireEvent.focus(editor);
    fireEvent.keyDown(editor, { key: 'a', code: 'KeyA', ctrlKey: true });
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Underline' }));
    fireEvent.click(screen.getByRole('button', { name: 'Underline' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange).toHaveBeenLastCalledWith('++Escherichia coli++', { problem: null });
    rerender(<StaffTextEditor value="++Escherichia coli++" onChange={onChange} ariaLabel="Summary" />);
    expect(editor.querySelector('u')).toHaveTextContent('Escherichia coli');
  });

  test('a new value from outside reseeds without emitting', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<StaffTextEditor value="" onChange={onChange} ariaLabel="Staff rationale" />);
    const editor = await screen.findByRole('textbox', { name: 'Staff rationale' });
    rerender(<StaffTextEditor value={'Claude draft with *E. coli*'} onChange={onChange} ariaLabel="Staff rationale" />);
    await waitFor(() => expect(editor.querySelector('em')).toHaveTextContent('E. coli'));
    expect(onChange).not.toHaveBeenCalled();
  });

  test('read-only and disabled lock the editor and every button', async () => {
    const { rerender } = render(<StaffTextEditor value="text" onChange={jest.fn()} ariaLabel="Personnel" readOnly />);
    const editor = await screen.findByRole('textbox', { name: 'Personnel' });
    expect(editor).toHaveAttribute('contenteditable', 'false');
    screen.getAllByRole('button').forEach((button) => expect(button).toBeDisabled());
    rerender(<StaffTextEditor value="text" onChange={jest.fn()} ariaLabel="Personnel" />);
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'true'));
    rerender(<StaffTextEditor value="text" onChange={jest.fn()} ariaLabel="Personnel" disabled />);
    await waitFor(() => expect(editor).toHaveAttribute('contenteditable', 'false'));
  });

  test('pasted HTML keeps text and the five marks only', async () => {
    const onChange = jest.fn();
    render(<StaffTextEditor value="" onChange={onChange} ariaLabel="Summary" />);
    const editor = await screen.findByRole('textbox', { name: 'Summary' });
    fireEvent.focus(editor);
    fireEvent.paste(editor, {
      clipboardData: {
        getData: (type) => (type === 'text/html'
          ? '<h2>Head</h2><ul><li><u>under</u> <i>it</i></li></ul><a href="x">link</a><script>bad()</script>'
          : 'Head under it link'),
        types: ['text/html', 'text/plain'],
        files: [],
      },
    });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)[0]).toBe('Head\n\n++under++ *it*\n\nlink');
  });

  test('over the limit (formatting counts) shows an alert', async () => {
    render(<StaffTextEditor value="**abcd**" onChange={jest.fn()} ariaLabel="Summary" maxLength={6} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('2 characters over the 6 character limit (formatting counts)');
  });
});

describe('review fixes (Codex, 2026-11-30)', () => {
  test('typing a negative exponent key by key keeps it superscript', () => {
    const editor = headless('10');
    editor.commands.setTextSelection(3);
    editor.commands.toggleSuperscript();
    for (const ch of '-6') editor.commands.insertContent(ch);
    expect(stored(editor)).toBe('10^-6^');
    editor.destroy();
  });

  test('a server reload clears undo, so Undo cannot bring back the discarded draft', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<StaffTextEditor value="Original" resetKey={1} onChange={onChange} ariaLabel="Summary" />);
    const box = await screen.findByRole('textbox', { name: 'Summary' });
    fireEvent.focus(box);
    fireEvent.keyDown(box, { key: 'a', code: 'KeyA', ctrlKey: true });
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Bold' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('**Original**', { problem: null }), { timeout: 5000 });
    // A conflict: the parent reloads newer server text.
    rerender(<StaffTextEditor value="Server text" resetKey={2} onChange={onChange} ariaLabel="Summary" />);
    await waitFor(() => expect(box).toHaveTextContent('Server text'), { timeout: 5000 });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled(), { timeout: 5000 });
    // Even a reload equal to the last emitted text clears history.
    rerender(<StaffTextEditor value="Server text" resetKey={3} onChange={onChange} ariaLabel="Summary" />);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  });

  test('dropping plain text mid-word stays in the paragraph', async () => {
    const onChange = jest.fn();
    render(<StaffTextEditor value="ab" onChange={onChange} ariaLabel="Summary" />);
    const box = await screen.findByRole('textbox', { name: 'Summary' });
    // jsdom has no layout; ProseMirror's drop handling asks for the element.
    const originalElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = () => box;
    fireEvent.drop(box, {
      clientX: 0, clientY: 0,
      dataTransfer: { getData: (type) => (type === 'text/plain' ? 'X' : ''), types: ['text/plain'], files: [] },
    });
    document.elementFromPoint = originalElementFromPoint;
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)[0]).not.toContain('\n');
    expect(onChange.mock.calls.at(-1)[0].replace('X', '')).toBe('ab');
  });
});

describe('review fixes, second pass (Codex, 2026-11-30)', () => {
  test('a lone sign is removed once the word is finished, so display matches what is stored', () => {
    const editor = headless('Na');
    editor.commands.setTextSelection(3);
    editor.commands.toggleSuperscript();
    editor.commands.insertContent('+');
    expect(editor.getHTML()).toBe('<p>Na<sup>+</sup></p>');
    editor.commands.insertContent(' ');
    expect(editor.getHTML()).toBe('<p>Na+ </p>');
    expect(stored(editor)).toBe('Na+');
    editor.destroy();
  });

  test('an unfinished sign at the caret is the condition that blocks Save', () => {
    // onUpdate reports a problem whenever the strict check finds a range.
    const editor = headless('Na');
    editor.commands.setTextSelection(3);
    editor.commands.toggleSuperscript();
    editor.commands.insertContent('+');
    expect(invalidSubSupRanges(editor.state.doc)).toHaveLength(1);
    expect(invalidSubSupRanges(editor.state.doc, editor.state.selection.from)).toHaveLength(0);
    editor.commands.insertContent('1');
    expect(invalidSubSupRanges(editor.state.doc)).toHaveLength(0);
    expect(stored(editor)).toBe('Na^+1^');
    editor.destroy();
  });

  test('bolding just the sign of an exponent emits a problem, never stale text', () => {
    const editor = headless('10-6');
    select(editor, 2, 4);
    editor.commands.toggleSuperscript();
    select(editor, 2, 3);
    editor.commands.toggleBold();
    const result = serializeStaffModel(docJsonToStaffModel(editor.getJSON()));
    expect(result.problem).not.toBeNull();
    editor.destroy();
  });

  test('pasted inline styles become marks; Google Docs’ normal-weight wrapper is not bold', async () => {
    const onChange = jest.fn();
    render(<StaffTextEditor value="" onChange={onChange} ariaLabel="Summary" />);
    const box = await screen.findByRole('textbox', { name: 'Summary' });
    fireEvent.focus(box);
    fireEvent.paste(box, {
      clipboardData: {
        getData: (type) => (type === 'text/html'
          ? '<b style="font-weight:normal" id="docs-internal-guid-x"><span>10</span><span style="vertical-align:super">6</span> '
            + '<span style="font-style:italic">E. coli</span> H<span style="vertical-align:sub">2</span>O '
            + '<span style="font-weight:700">bold</span> <span style="text-decoration:underline">under</span></b>'
          : '106 E. coli H2O bold under'),
        types: ['text/html', 'text/plain'],
        files: [],
      },
    });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange.mock.calls.at(-1)[0]).toBe('10^6^ *E. coli* H~2~O **bold** ++under++');
  });
});

describe('review fixes, third pass (Codex, 2026-11-30)', () => {
  const paste = async (html, plain) => {
    const onChange = jest.fn();
    render(<StaffTextEditor value="" onChange={onChange} ariaLabel="Summary" />);
    const box = await screen.findByRole('textbox', { name: 'Summary' });
    fireEvent.focus(box);
    fireEvent.paste(box, { clipboardData: { getData: (type) => (type === 'text/html' ? html : plain), types: html ? ['text/html', 'text/plain'] : ['text/plain'], files: [] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    return onChange.mock.calls.at(-1)[0];
  };

  test('a pasted formula keeps its multiplication signs', async () => {
    const text = await paste('', 'Area = 2 * 3 * 4');
    expect(text).toBe('Area = 2 * 3 * 4');
    expect(parseStaffText(text).paragraphs[0][0]).toEqual([{ text: 'Area = 2 * 3 * 4', marks: [] }]);
  });

  test('pasted HTML formula with asterisks is literal too', async () => {
    const text = await paste('<p>Area = 2 * 3 * 4 and **not bold**</p>', 'x');
    expect(parseStaffText(text).paragraphs[0][0]).toEqual([{ text: 'Area = 2 * 3 * 4 and **not bold**', marks: [] }]);
  });

  test('preformatted text keeps its lines and paragraphs', async () => {
    expect(await paste('<pre>Regimen A\nDose 2\n\nRegimen B\nDose 3</pre>', 'x')).toBe('Regimen A\nDose 2\n\nRegimen B\nDose 3');
  });

  test('white-space: pre-wrap text keeps its line breaks', async () => {
    expect(await paste('<div style="white-space: pre-wrap">One\nTwo</div>', 'x')).toBe('One\nTwo');
  });

  test('an upright span inside italic stays upright', async () => {
    expect(await paste('<p style="font-style:italic">E. coli <span style="font-style:normal">K-12</span></p>', 'x')).toBe('*E. coli* K-12');
  });

  // Type through handleTextInput, the path keyboard input takes (and the one
  // Markdown input rules hook into).
  const typeKeys = (editor, keys) => {
    for (const ch of keys) {
      const { from, to } = editor.state.selection;
      const handled = editor.view.someProp('handleTextInput', (handler) => handler(editor.view, from, to, ch));
      if (!handled) editor.view.dispatch(editor.state.tr.insertText(ch, from, to));
    }
  };

  test('typing Markdown-like text does not format it', () => {
    const editor = headless('');
    typeKeys(editor, '2 *3* and **b**');
    expect(editor.getHTML()).toBe('<p>2 *3* and **b**</p>');
    editor.destroy();
  });

  test('(control) with Markdown shortcuts on, the same typing would format', () => {
    const editor = headless('', {});
    typeKeys(editor, '2 *3* and **b**');
    expect(editor.getHTML()).not.toBe('<p>2 *3* and **b**</p>');
    editor.destroy();
  });
});

describe('punctuation after an exponent (advisor check, 2026-11-30)', () => {
  test('typing 6 then a period with superscript on keeps the 6 superscript', () => {
    const editor = headless('10');
    editor.commands.setTextSelection(3);
    editor.commands.toggleSuperscript();
    for (const ch of '6. Next') editor.commands.insertContent(ch);
    expect(stored(editor)).toBe('10^6^. Next');
    editor.destroy();
  });

  test('pasted citation superscripts survive', () => {
    const editor = headless('');
    editor.commands.setContent('<p>protein<sup>1,2</sup> and 10<sup>6,</sup></p>');
    expect(stored(editor)).toBe('protein^1,2^ and 10^6^,');
    editor.destroy();
  });

  test('Bold still works after a reload reseeds the editor', async () => {
    const onChange = jest.fn();
    const { rerender } = render(<StaffTextEditor value="Old" resetKey={1} onChange={onChange} ariaLabel="Summary" />);
    const box = await screen.findByRole('textbox', { name: 'Summary' });
    rerender(<StaffTextEditor value="Server text" resetKey={2} onChange={onChange} ariaLabel="Summary" />);
    await waitFor(() => expect(box).toHaveTextContent('Server text'), { timeout: 5000 });
    fireEvent.focus(box);
    fireEvent.keyDown(box, { key: 'a', code: 'KeyA', ctrlKey: true });
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Bold' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('**Server text**', { problem: null }), { timeout: 5000 });
  });
});

