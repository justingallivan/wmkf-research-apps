/** @jest-environment jsdom */
import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import ReviewQuestionRowEditor from '../../shared/components/admin/ReviewQuestionRowEditor';

test('question editing keeps the hint and conflict warning in view without moving the row', () => {
  const moveRow = jest.fn();
  function Form() {
    const [row, setRow] = useState({ id: 'q', key: 'q', type: 'richtext', label: 'Original', hint: 'Give examples' });
    return <ul><ReviewQuestionRowEditor row={row} index={1} rowCount={3} moveRow={moveRow}
      conflicts={{ changed: new Set(['q']), removed: new Set() }}
      update={(index, patch) => { expect(index).toBe(1); setRow({ ...row, ...patch }); }} /></ul>;
  }
  render(<Form />);
  const input = screen.getByLabelText('Question text');
  const panel = input.closest('dialog');
  panel.show = () => { panel.open = true; };
  fireEvent.click(screen.getByRole('button', { name: 'Expand Review question 2' }));
  expect(within(panel).getByText(/Someone else edited/)).toBeVisible();
  expect(within(panel).getByText(/Give examples/)).toBeVisible();
  fireEvent.change(input, { target: { value: 'Revised question' } });
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input).toHaveValue('Revised question');
  expect(moveRow).not.toHaveBeenCalled();
});
