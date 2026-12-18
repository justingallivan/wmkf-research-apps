/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { WritingField } from '../../shared/components/EditorFocus';
import EmailDialog from '../../shared/components/EmailDialog';

function expand(label) {
  const panel = screen.getByRole('textbox', { name: label }).closest('dialog');
  panel.show = () => { panel.open = true; };
  fireEvent.click(screen.getByRole('button', { name: 'Expand ' + label }));
  return panel;
}

test('Escape and native cancellation close only the expanded message', () => {
  const close = jest.fn();
  const submit = jest.fn(e => e.preventDefault());
  render(<EmailDialog label="Compose" onClose={close}>
    <form onSubmit={submit}>
      <WritingField label="Message" defaultValue="Hello {{name}}" maxLength={20000} />
      <button type="submit">Send</button>
    </form>
  </EmailDialog>);
  const field = screen.getByLabelText('Message');
  expand('Message');
  fireEvent.change(field, { target: { value: 'Hello {{name}}!' } });
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(screen.getByLabelText('Message')).toBe(field);
  expect(field.value).toBe('Hello {{name}}!');
  const panel = expand('Message');
  fireEvent(panel, new Event('cancel', { bubbles: true, cancelable: true }));
  expect(screen.getByRole('dialog', { name: 'Compose' })).toBeVisible();
  expect(screen.queryByRole('dialog', { name: 'Message focus mode' })).toBeNull();
  expect(close).not.toHaveBeenCalled();
  expect(submit).not.toHaveBeenCalled();
});

test('prompt expansion retains raw text, field constraints and the live character count', () => {
  const text = '{"key":"{{input}}"}';
  const change = jest.fn();
  render(<WritingField label="Output schema" prompt value={text} onChange={change} maxLength={4000} />);
  const field = screen.getByLabelText('Output schema');
  expand('Output schema');
  expect(screen.getByText(text.length + ' characters')).toBeVisible();
  expect(field).toHaveClass('font-mono');
  expect(field.maxLength).toBe(4000);
  fireEvent.click(screen.getByRole('button', { name: 'Collapse Output schema' }));
  expect(field).toHaveValue(text);
  expect(change).not.toHaveBeenCalled();
});

test('expanded fields retain guidance, selection, disabled state and native close recovery', () => {
  const message = disabled => (
    <WritingField label="Reminder" defaultValue="Hello again" disabled={disabled}
      hint="Check the date." notice={<p>Keep {'{{reviewDueDate}}'}</p>} />
  );
  const { rerender } = render(message(false));
  const field = screen.getByLabelText('Reminder');
  field.setSelectionRange(1, 5, 'backward');
  const panel = expand('Reminder');
  expect(screen.getByText('Keep {{reviewDueDate}}')).toBeVisible();
  expect(screen.getByText('Check the date.')).toBeVisible();
  expect([field.selectionStart, field.selectionEnd, field.selectionDirection]).toEqual([1, 5, 'backward']);
  rerender(message(true));
  expect(field).toBeDisabled();
  expect(field).toHaveClass('disabled:bg-gray-100');
  // A queued close from toggling must not collapse a newly opened modal.
  fireEvent(panel, new Event('close'));
  expect(screen.getByRole('button', { name: 'Collapse Reminder' })).toBeVisible();
  panel.open = false;
  fireEvent(panel, new Event('close'));
  expect(panel.open).toBe(true);
  expect(screen.getByRole('button', { name: 'Expand Reminder' })).toHaveFocus();
  expect(screen.getByLabelText('Reminder')).toBe(field);
  expect(field).toHaveValue('Hello again');
});
