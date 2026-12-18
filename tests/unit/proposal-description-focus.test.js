/** @jest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import ReviewerMatcher from '../../modules/expertise_matching/src/reviewer_matcher';

test('matcher keeps the description and selection through focus mode without requesting matches', () => {
  const fetch = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('Unexpected request'));
  try {
    render(<ReviewerMatcher />);
    const field = screen.getByRole('textbox', { name: 'Proposal Description' });
    const panel = field.closest('dialog');
    panel.show = () => { panel.open = true; };
    fireEvent.change(field, { target: { value: 'Synthetic proposal' } });
    field.setSelectionRange(2, 7);
    fireEvent.click(screen.getByRole('button', { name: 'Expand proposal description' }));
    expect(field).toHaveFocus();
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 7]);
    fireEvent.change(field, { target: { value: 'Revised proposal' } });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse proposal description' }));
    expect(screen.getByDisplayValue('Revised proposal')).toBe(field);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
