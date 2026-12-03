/**
 * @jest-environment jsdom
 */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Editor } from '@tiptap/core';
import StaffTextEditor, { STAFF_TEXT_EDITOR_OPTIONS, STAFF_TEXT_EXTENSIONS } from '../../shared/components/workbench/StaffTextEditor';
import StaffText from '../../shared/components/workbench/StaffText';
import {
  docJsonToStaffModel,
  staffModelToDocJson,
} from '../../shared/utils/staff-text';

import { readStaffValue, serializeStaffHtml } from '../../shared/utils/staff-html';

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
const stored = (editor) => serializeStaffHtml(docJsonToStaffModel(editor.getJSON()));
const headless = (value, options = STAFF_TEXT_EDITOR_OPTIONS) => new Editor({
  ...options,
  extensions: STAFF_TEXT_EXTENSIONS,
  content: staffModelToDocJson(readStaffValue(value)),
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
  test.each([
    ['2 mol', 'toggleSubscript', '<p><sub>2 mol</sub></p>'],
    ['1/2', 'toggleSuperscript', '<p><sup>1/2</sup></p>'],
    ['+', 'toggleSuperscript', '<p><sup>+</sup></p>'],
  ])('retains scientific mark across save and reload for %s', (value, command, expected) => {
    const editor = headless(value);
    editor.commands.selectAll();
    editor.commands[command]();
    expect(stored(editor)).toBe(expected);
    const reloaded = headless(expected);
    expect(reloaded.getHTML()).toBe(expected);
    editor.destroy();
    reloaded.destroy();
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
    expect(text).toBe('<p><strong>alpha </strong><strong><em>beta </em></strong><strong><em><u>gamma</u></em></strong></p>');
    const reloaded = headless(text);
    expect(reloaded.getHTML()).toBe(editor.getHTML());
    editor.destroy();
    reloaded.destroy();
  });

  test('overlapping bold and italic spans survive reload', () => {
    const editor = headless('alpha beta gamma');
    select(editor, 0, 10);
    editor.commands.toggleBold();
    select(editor, 6, 16);
    editor.commands.toggleItalic();
    const reloaded = headless(stored(editor));
    expect(reloaded.getHTML()).toBe(editor.getHTML());
    expect(reloaded.getText()).toBe(editor.getText());
    editor.destroy();
    reloaded.destroy();
  });

  test('a mark across a line break is closed and reopened around it', () => {
    const editor = new Editor({ extensions: STAFF_TEXT_EXTENSIONS, content: '<p>one<br>two</p>' });
    editor.commands.selectAll();
    editor.commands.toggleBold();
    expect(stored(editor)).toBe('<p><strong>one</strong><br><strong>two</strong></p>');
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
    expect(onChange).toHaveBeenLastCalledWith('<p><u>Escherichia coli</u></p>', { problem: null });
    rerender(<StaffTextEditor value="<p><u>Escherichia coli</u></p>" onChange={onChange} ariaLabel="Summary" />);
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
    expect(onChange.mock.calls.at(-1)[0]).toBe('<p>Head</p><p><u>under</u> <em>it</em></p><p>link</p>');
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
    expect(stored(editor)).toBe('<p>10<sup>-6</sup></p>');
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
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('<p><strong>Original</strong></p>', { problem: null }), { timeout: 5000 });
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
    expect(onChange.mock.calls.at(-1)[0].replace('X', '')).toBe('<p>ab</p>');
  });
});

describe('review fixes, second pass (Codex, 2026-11-30)', () => {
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
    expect(onChange.mock.calls.at(-1)[0]).toBe('<p>10<sup>6</sup> <em>E. coli</em> H<sub>2</sub>O <strong>bold</strong> <u>under</u></p>');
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
    expect(text).toBe('<p>Area = 2 * 3 * 4</p>');
    expect(readStaffValue(text).paragraphs[0][0]).toEqual([{ text: 'Area = 2 * 3 * 4', marks: [] }]);
  });

  test('pasted HTML formula with asterisks is literal too', async () => {
    const text = await paste('<p>Area = 2 * 3 * 4 and **not bold**</p>', 'x');
    expect(readStaffValue(text).paragraphs[0][0]).toEqual([{ text: 'Area = 2 * 3 * 4 and **not bold**', marks: [] }]);
  });

  test('preformatted text keeps its lines and paragraphs', async () => {
    expect(await paste('<pre>Regimen A\nDose 2\n\nRegimen B\nDose 3</pre>', 'x')).toBe('<p>Regimen A<br>Dose 2</p><p>Regimen B<br>Dose 3</p>');
  });

  test('white-space: pre-wrap text keeps its line breaks', async () => {
    expect(await paste('<div style="white-space: pre-wrap">One\nTwo</div>', 'x')).toBe('<p>One<br>Two</p>');
  });

  test('an upright span inside italic stays upright', async () => {
    expect(await paste('<p style="font-style:italic">E. coli <span style="font-style:normal">K-12</span></p>', 'x')).toBe('<p><em>E. coli </em>K-12</p>');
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
    expect(stored(editor)).toBe('<p>10<sup>6. Next</sup></p>');
    editor.destroy();
  });

  test('pasted citation superscripts survive', () => {
    const editor = headless('');
    editor.commands.setContent('<p>protein<sup>1,2</sup> and 10<sup>6,</sup></p>');
    expect(stored(editor)).toBe('<p>protein<sup>1,2</sup> and 10<sup>6,</sup></p>');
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
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith('<p><strong>Server text</strong></p>', { problem: null }), { timeout: 5000 });
  });
});

