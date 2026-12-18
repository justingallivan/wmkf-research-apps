/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { FocusTextarea } from '../../shared/components/EditorFocus';
import { PdNotesEditor } from '../../shared/components/workbench/PdNotesEditor';

test('focus mode retains the live editor, closes on Escape and only saves explicitly', async () => {
  const store = { save: jest.fn(), setDraft: jest.fn() };
  const entry = { requestId: 'a', status: 'ready', loadedNotes: '', draft: '<p>Unsaved</p>' };
  render(<PdNotesEditor store={store} entry={entry} showSaveDate />);
  const editor = await screen.findByRole('textbox');
  const panel = editor.closest('dialog');
  panel.show = panel.showModal = () => { panel.open = true; };
  panel.close = () => { panel.open = false; };
  const click = name => fireEvent.click(screen.getByRole('button', { name }));
  click('Expand PD Notes');
  expect(screen.getByRole('dialog', { name: 'PD Notes focus mode' })).toBe(panel);
  expect(screen.getByRole('textbox')).toBe(editor);
  fireEvent.keyDown(editor, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: /focus mode$/ })).toBeNull();
  click('Expand PD Notes');
  click('Collapse PD Notes');
  expect(screen.getByRole('textbox')).toBe(editor);
  expect(editor.textContent).toBe('Unsaved');
  expect(store.save).not.toHaveBeenCalled();
  expect(store.setDraft).not.toHaveBeenCalled();
  click('Expand PD Notes');
  click('Save PD Notes');
  expect(store.save).toHaveBeenCalledWith('a');
});

test('a nested private field keeps edits and never submits the surrounding form', () => {
  const submit = jest.fn(event => event.preventDefault());
  const label = 'Private Claude draft';
  render(
    <form onSubmit={submit}>
      <FocusTextarea label={label} defaultValue="Private" maxLength={32000} />
    </form>
  );
  const field = screen.getByLabelText(label);
  const panel = field.closest('dialog');
  panel.show = panel.showModal = () => { panel.open = true; };
  panel.close = () => { panel.open = false; };
  fireEvent.click(screen.getByRole('button', { name: 'Expand ' + label }));
  expect(screen.getByLabelText(label)).toBe(field);
  expect(document.activeElement).toBe(field);
  fireEvent.change(field, { target: { value: 'Private edits' } });
  fireEvent.click(screen.getByRole('button', { name: 'Collapse ' + label }));
  expect(screen.getByLabelText(label).value).toBe('Private edits');
  expect(submit).not.toHaveBeenCalled();
});
