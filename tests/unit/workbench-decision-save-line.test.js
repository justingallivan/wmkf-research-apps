/** @jest-environment jsdom */
import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import postcss from 'postcss';
import tailwind from 'tailwindcss';
import DecisionSaveLine from '../../shared/components/workbench/DecisionSaveLine';
import StaffTextEditor from '../../shared/components/workbench/StaffTextEditor';

test('compiled save slot keeps one height and no wrapping through every state', async () => {
  const style = document.createElement('style');
  const css = await postcss([tailwind({ content: ['./shared/components/workbench/DecisionSaveLine.js'] })])
    .process('@tailwind utilities;', { from: undefined });
  style.textContent = css.css;
  document.head.appendChild(style);
  try {
    const view = render(<DecisionSaveLine />);
    for (const state of [{}, { dirty: true }, { dirty: true, busy: true }, { dirty: true, canSubmit: false }, { saved: true }]) {
      view.rerender(<DecisionSaveLine part="assessment" {...state}>Saved Dec 9</DecisionSaveLine>);
      const slot = getComputedStyle(screen.getByRole('status').parentElement);
      expect(slot.height).toBe('2.5rem');
      expect(slot.flexWrap).toBe('nowrap');
    }
  } finally {
    style.remove();
  }
});

function Editor({ hidden, part }) {
  const [value, setValue] = useState('Original');
  return <div hidden={hidden}>
    <StaffTextEditor value={value} ariaLabel={part} onChange={setValue} />
    <DecisionSaveLine part={part} dirty={value !== 'Original'} canSubmit />
  </div>;
}

test.each(['assessment', 'PD Notes'])('%s keeps undo while hidden and tabs to Save then Discard', async part => {
  // ProseMirror asks for selection rectangles, which jsdom does not implement.
  Range.prototype.getClientRects ??= () => [];
  Range.prototype.getBoundingClientRect ??= () => new DOMRect();
  const user = userEvent.setup();
  const view = render(<Editor part={part} />);
  const box = await screen.findByRole('textbox');
  fireEvent.focus(box);
  fireEvent.keyDown(box, { key: 'a', code: 'KeyA', ctrlKey: true });
  fireEvent.keyDown(box, { key: 'b', code: 'KeyB', ctrlKey: true });
  await screen.findByText('Unsaved changes');
  view.rerender(<Editor part={part} hidden />);
  view.rerender(<Editor part={part} />);
  expect(screen.getByRole('textbox')).toBe(box);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled());
  act(() => box.focus());
  await user.tab();
  expect(screen.getByRole('button', { name: 'Save ' + part })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Discard' })).toHaveFocus();
});

test('the temporary save confirmation gives way to the original dated label', () => {
  jest.useFakeTimers();
  try {
    render(<DecisionSaveLine saved>Saved Dec 9</DecisionSaveLine>);
    expect(screen.getByRole('status')).toHaveTextContent('Saved just now');
    act(() => jest.advanceTimersByTime(10000));
    expect(screen.getByRole('status')).toHaveTextContent('Saved Dec 9');
  } finally {
    jest.useRealTimers();
  }
});
