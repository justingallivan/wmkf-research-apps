/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { FocusRichEditor, FocusTextarea } from '../../shared/components/EditorFocus';
import StaffTextEditor from '../../shared/components/workbench/StaffTextEditor';
import RichReviewEditor from '../../shared/components/external/RichReviewEditor';
import GranteeAbstractEditor from '../../shared/components/external/GranteeAbstractEditor';

function expand(field, name) {
  const dialog = field.closest('dialog');
  dialog.show = dialog.showModal = () => { dialog.open = true; };
  dialog.close = () => { dialog.open = false; };
  fireEvent.click(screen.getByRole('button', { name: 'Expand ' + name }));
  expect(screen.getByRole('dialog', { name: name + ' focus mode' })).toBe(dialog);
}

test.each([
  ['Request narrative', StaffTextEditor],
  ['Consultant feedback', RichReviewEditor],
  ['Abstract', GranteeAbstractEditor],
  ['Formatted abstract', GranteeAbstractEditor],
])('%s preserves rich content and form ownership', async (label, Editor) => {
  const change = jest.fn();
  const submit = jest.fn(event => event.preventDefault());
  const html = '<p>Test <strong>evidence</strong></p>';
  render(<form onSubmit={submit}>
    <FocusRichEditor editor={Editor} ariaLabel={label} onChange={change}
      value={Editor === GranteeAbstractEditor ? 'Test **evidence**' : html} htmlValue={html} />
  </form>);
  const box = await screen.findByRole('textbox', { name: label });
  // RichReviewEditor emits its initial value when applying editability on mount.
  change.mockClear();
  expand(box, label);
  expect(box.querySelector('strong').textContent).toBe('evidence');
  fireEvent.keyDown(box, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: /focus mode$/ })).toBeNull();
  expect(screen.getByRole('textbox', { name: label })).toBe(box);
  expect(change).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

test('recovery keeps the existing summary label and read-only state', () => {
  render(<FocusTextarea id="recover" label="Presentation summary recovery"
    inlineLabel={<label htmlFor="recover">Preserved unsaved edits</label>} value="Keep this" readOnly />);
  const field = screen.getByLabelText('Preserved unsaved edits');
  expand(field, 'Presentation summary recovery');
  expect(field.readOnly).toBe(true);
  expect(field.value).toBe('Keep this');
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Presentation summary recovery' }));
  expect(screen.getByLabelText('Preserved unsaved edits')).toBe(field);
});
