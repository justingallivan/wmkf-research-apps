/**
 * @jest-environment jsdom
 *
 * Stage 3 PR 3, step 17: the decision panel's PD Notes card shows "Saved <date>"
 * for saved notes, plain "Saved" without a date, and the save notice when the
 * saved notes are empty. The triage meeting cards keep the notice.
 */
import { render, screen } from '@testing-library/react';
import { PdNotesEditor } from '../../shared/components/workbench/PdNotesEditor';

jest.mock('../../shared/components/workbench/StaffTextEditor', () => function EditorStub() { return <div />; });
jest.mock('../../shared/components/Layout', () => ({ Button: ({ children, ...props }) => <button {...props}>{children}</button> }));

const store = { setDraft: jest.fn(), save: jest.fn(), reload: jest.fn(), discard: jest.fn() };
const entry = (over) => ({ status: 'ready', loadedNotes: '<p>A</p>', draft: '<p>A</p>', savedAt: '2026-12-09T20:00:00Z',
  saving: false, conflict: false, error: '', notice: '', resetKey: 0, ...over });

test('saved notes show their date on the panel', () => {
  render(<PdNotesEditor showSaveDate entry={entry()} store={store} labelId="x" />);
  expect(screen.getByText('Saved Dec 9')).toBeTruthy();
  expect(screen.queryByText('PD Notes saved.')).toBeNull();
});

test('saved notes without a ledger date show plain Saved', () => {
  render(<PdNotesEditor showSaveDate entry={entry({ savedAt: null })} store={store} labelId="x" />);
  expect(screen.getByText('Saved')).toBeTruthy();
});

test('saving empty notes still confirms the save on the panel', () => {
  render(<PdNotesEditor showSaveDate entry={entry({ notice: 'PD Notes saved.', loadedNotes: '', draft: '', savedAt: null })} store={store} labelId="x" />);
  expect(screen.getByText('PD Notes saved.')).toBeTruthy();
  expect(screen.queryByText('Saved')).toBeNull();
});

test('meeting cards keep the save notice and show no date', () => {
  render(<PdNotesEditor entry={entry({ notice: 'PD Notes saved.' })} store={store} labelId="x" />);
  expect(screen.getByText('PD Notes saved.')).toBeTruthy();
  expect(screen.queryByText('Saved Dec 9')).toBeNull();
});
