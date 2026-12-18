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
