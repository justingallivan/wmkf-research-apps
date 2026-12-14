/** @jest-environment jsdom */
import { render, screen, fireEvent } from '@testing-library/react';
import { J27ReviewProgress } from '../../shared/components/workbench/J27ReviewProgress';

const base = {
  needed: 3, candidates: 5, received: 0, completed: 0, outstanding: 0,
  progress: { pending: 0, declined: 0, released: 0, uninvited: 0 },
};

test.each([
  [0, 0, 3, ''],
  [0, 2, 1, '●●'],
  [2, 1, 0, '✓✓●'],
  [3, 1, 0, '✓✓✓'],
  [4, 0, 0, '✓✓✓'],
])('shows %i received and %i outstanding without adding a fourth slot', (received, outstanding, open, marks) => {
  render(<J27ReviewProgress requestNumber="demo" reviewers={{ ...base, received, outstanding }} />);
  const label = `${received} received, ${outstanding} awaiting report, ${open} open`;
  const summary = screen.getByLabelText(`Review progress for #demo: ${label}`);
  expect(summary.textContent).toBe(marks + '▾');
  expect(summary.children).toHaveLength(4); // Three slots plus the disclosure arrow.
  fireEvent.click(summary);
  expect(screen.getByText(label)).toBeVisible();
  expect(screen.queryByText(/overdue|ready for synthesis/i)).toBeNull();
});

test.each([
  { needed: 4 }, { received: -1 }, { received: 1.5 }, { outstanding: undefined },
  { received: 3, outstanding: 3 }, { completed: 1 }, { progress: null },
])('unknown or conflicting counts do not imply a vacant slot: %j', override => {
  render(<J27ReviewProgress reviewers={{ ...base, ...override }} />);
  expect(screen.getByText('Review progress unavailable')).toBeVisible();
});

test('shows issue details on demand and retries without opening the proposal', () => {
  const retry = jest.fn();
  render(<J27ReviewProgress requestNumber="demo" reviewers={base} signals={['blocking', 'unavailable']} retry={retry} />);
  const button = screen.getByRole('button', { name: 'Follow-up for #demo' });
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.mouseEnter(button);
  expect(screen.getByRole('status').textContent).toContain('Check open invitation');
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.focus(button);
  fireEvent.click(screen.getByText('Retry'));
  expect(retry).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(document.body);
  expect(screen.queryByRole('status')).toBeNull();
  fireEvent.click(button);
  expect(screen.getByRole('status')).toBeTruthy();
});
