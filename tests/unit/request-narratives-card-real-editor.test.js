/** @jest-environment jsdom */
// The card with the real staff text editor (the other card tests stub it):
// a save conflict, a reload, then Undo must not resurrect the discarded draft.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import RequestNarrativesCard from '../../shared/components/workbench/RequestNarrativesCard';
import { useRouter } from 'next/router';
import { requestJson } from '../../shared/utils/api-request';
jest.mock('next/router', () => ({ useRouter: jest.fn() }));
jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
jest.mock('../../shared/components/Layout', () => ({
  Card: ({ children }) => <div>{children}</div>,
  Button: ({ children, loading, variant, size, ...props }) => <button {...props}>{children}</button>,
}));

const first = { success: true, requestId: 'a', canEdit: true, version: 'W/"1"', lay_abstract: 'Original text' };
const newer = { ...first, version: 'W/"2"', lay_abstract: 'Colleague text' };

// jsdom has no layout; Tiptap's deferred focus asks a Range for rectangles.
beforeAll(() => {
  const rect = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
  if (!Range.prototype.getClientRects) Range.prototype.getClientRects = () => [];
  if (!Range.prototype.getBoundingClientRect) Range.prototype.getBoundingClientRect = () => rect;
});

beforeEach(() => {
  jest.resetAllMocks();
  useRouter.mockReturnValue({ events: { on: jest.fn(), off: jest.fn(), emit: jest.fn() }, beforePopState: jest.fn() });
  jest.spyOn(window, 'confirm').mockReturnValue(true);
});

test('conflict, reload, Undo: the discarded draft cannot come back to be saved', async () => {
  requestJson.mockResolvedValueOnce(first);
  render(<RequestNarrativesCard requestId="a" />);
  const box = await screen.findByRole('textbox', { name: 'Executive Summary' });
  await waitFor(() => expect(box).toHaveTextContent('Original text'));
  fireEvent.focus(box);
  fireEvent.keyDown(box, { key: 'a', code: 'KeyA', ctrlKey: true });
  fireEvent.mouseDown(screen.getByRole('button', { name: 'Italic' }));
  fireEvent.click(screen.getByRole('button', { name: 'Italic' }));
  await waitFor(() => expect(screen.getByText('Save request text')).not.toBeDisabled());

  requestJson.mockRejectedValueOnce(new Error('Someone else saved this text. Reload to see it.'));
  fireEvent.click(screen.getByText('Save request text'));
  await screen.findByText(/Someone else saved/);

  requestJson.mockResolvedValueOnce(newer);
  fireEvent.click(screen.getByText('Reload saved text'));
  await waitFor(() => expect(box).toHaveTextContent('Colleague text'));
  expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
  expect(screen.getByText('Save request text')).toBeDisabled();
  expect(box.querySelector('em')).toBeNull();
});
