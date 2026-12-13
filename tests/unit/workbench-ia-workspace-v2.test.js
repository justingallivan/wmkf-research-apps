/**
 * @jest-environment jsdom
 *
 * Layout v2 PR 3 (docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md): the Initial
 * Assessment "What to do here" card. Step 1 Recommend (its Save always in view, a receipt once
 * saved), step 2 PD Notes and step 3 Suggest advisors folded to one line each.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import TriageRecommendation from '../../shared/components/workbench/TriageRecommendation';
import InitialAssessmentJobs from '../../shared/components/workbench/InitialAssessmentJobs';
import { requestJson } from '../../shared/utils/api-request';
import { TRIAGE_RECOMMENDATION_REASONS } from '../../shared/config/triageRecommendationReasons';

jest.mock('../../shared/utils/api-request', () => ({ requestJson: jest.fn() }));
jest.mock('../../shared/components/Layout', () => ({ Button: ({ children, loading, size, variant, ...props }) => <button {...props} disabled={props.disabled || loading}>{children}</button> }));
jest.mock('../../shared/components/workbench/AdvisorPicks', () => function AdvisorStub({ step }) { return <div data-testid="advisors" data-step={String(step)} />; });
jest.mock('../../shared/components/workbench/PdNotesEditor', () => ({ PdNotesEditor: () => <div contentEditable data-testid="notes-editor" /> }));

const record = (over = {}) => ({ hasLeadPd: true, canRecommend: true, recommendation: null, reasons: TRIAGE_RECOMMENDATION_REASONS, notesMaxLength: 2000, ...over });
const SAVED = { recommendation: 'save', reason: null, notes: '', updatedAt: '2026-12-10T01:30:00Z' };
beforeEach(() => { jest.resetAllMocks(); });

describe('step 1, Recommend', () => {
  test('Save is in view before a choice, disabled, and enabled once one is made', async () => {
    requestJson.mockResolvedValueOnce(record());
    render(<TriageRecommendation step required requestId="request" />);
    const save = await screen.findByRole('button', { name: 'Save recommendation' });
    expect(save).toBeDisabled();
    expect(screen.getByText('Required')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Discard' })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Save for now' }));
    expect(save).toBeEnabled();
    // Triage still needs a reason before Save enables.
    fireEvent.click(screen.getByRole('radio', { name: 'Triage' }));
    expect(screen.getByRole('button', { name: 'Save recommendation' })).toBeDisabled();
  });

  test('after saving the step is a receipt with a check, and Change reopens the choice', async () => {
    requestJson.mockResolvedValueOnce(record());
    render(<TriageRecommendation step required requestId="request" />);
    fireEvent.click(await screen.findByRole('radio', { name: 'Save for now' }));
    requestJson.mockResolvedValueOnce({ success: true, recommendation: SAVED });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save recommendation' })); });
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Recommendation saved (done)' })).toBeInTheDocument();
    expect(screen.getByText('Save for now')).toBeInTheDocument();
    expect(screen.queryByText('Required')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    expect(screen.getByRole('radio', { name: 'Save for now' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Save for now' })).toHaveFocus();
    expect(screen.getByRole('heading', { name: 'Change recommendation' })).toBeVisible();
    // Nothing changed: Cancel goes back to the receipt.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByRole('button', { name: 'Change' })).toHaveFocus();
  });

  test('without step the card is as today: no Save until there is a change', async () => {
    requestJson.mockResolvedValueOnce(record());
    render(<TriageRecommendation requestId="request" />);
    await screen.findByRole('radio', { name: 'Save for now' });
    expect(screen.queryByRole('button', { name: 'Save recommendation' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Your recommendation' })).toBeInTheDocument();
  });

  test('a viewer who cannot recommend sees the lead PD recommendation, not a required step', async () => {
    requestJson.mockResolvedValueOnce(record({ canRecommend: false, recommendation: SAVED }));
    render(<TriageRecommendation step required requestId="request" />);
    expect(await screen.findByRole('heading', { name: /Lead PD recommendation/ })).toBeInTheDocument();
    expect(screen.queryByText('Required')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save recommendation' })).toBeNull();
  });
});

describe('the What to do here card', () => {
  const store = (entry) => ({ entries: { request: entry } });
  test('three numbered steps; PD Notes and advisors folded to one line, both still mounted', async () => {
    requestJson.mockResolvedValueOnce(record());
    render(<InitialAssessmentJobs requestId="request" required recommendationKey="k"
      notesStore={store({ status: 'ready', draft: 'First line\nSecond', loadedNotes: 'First line\nSecond' })} />);
    const card = screen.getByRole('region', { name: 'What to do here' });
    expect(await within(card).findByText('Make a recommendation')).toBeVisible();
    expect(within(card).getByRole('radio', { name: 'Save for now' })).toHaveAccessibleDescription('Keep the proposal under consideration.');
    await screen.findByRole('radio', { name: 'Save for now' });
    const steps = within(card).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveTextContent('PD Notes');
    expect(steps[1]).toHaveTextContent('Optional');
    expect(steps[1]).toHaveTextContent('First line');
    expect(steps[1].querySelector('details')).not.toHaveAttribute('open');
    expect(screen.getByTestId('notes-editor')).toBeInTheDocument();
    expect(steps[2]).toHaveTextContent('Suggest advisors');
    expect(screen.getByTestId('advisors')).toHaveAttribute('data-step', 'true');
  });

  test('the lede goes once a recommendation is recorded', async () => {
    requestJson.mockResolvedValueOnce(record({ recommendation: SAVED }));
    render(<InitialAssessmentJobs requestId="request" required recommendationKey="k" notesStore={store({ status: 'ready', draft: '', loadedNotes: '' })} />);
    await screen.findByRole('button', { name: 'Change' });
    expect(screen.queryByText('Recommend this proposal. The rest is optional.')).toBeNull();
  });

  test('without notes (Overview showing) the card has two steps and no PD Notes editor', async () => {
    requestJson.mockResolvedValueOnce(record());
    render(<InitialAssessmentJobs requestId="request" withNotes={false} recommendationKey="k" notesStore={store({ status: 'ready', draft: '', loadedNotes: '' })} />);
    await screen.findByRole('radio', { name: 'Save for now' });
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByTestId('notes-editor')).toBeNull();
  });

  test('unsaved PD Notes say so on the folded line; not asked to recommend, no Required line', async () => {
    requestJson.mockResolvedValueOnce(record());
    render(<InitialAssessmentJobs requestId="request" recommendationKey="k"
      notesStore={store({ status: 'ready', draft: 'Edited', loadedNotes: 'Saved' })} />);
    await screen.findByRole('radio', { name: 'Save for now' });
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
    expect(screen.queryByText('Recommend this proposal. The rest is optional.')).toBeNull();
    expect(screen.queryByText('Required')).toBeNull();
  });
});
