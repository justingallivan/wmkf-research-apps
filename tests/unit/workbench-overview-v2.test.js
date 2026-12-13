/**
 * @jest-environment jsdom
 *
 * Layout v2 PR 2 (docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md): the Overview is
 * the same in every stage. Left: abstract, applicant's answers (open), intake findings, the
 * Summary for the Program Chairs, where this request has been. Right: proposal, keywords,
 * PD Notes, documents (folded). Reviewer counts and the recorded request status leave.
 */
import { render, screen, within } from '@testing-library/react';
import OverviewTab from '../../shared/components/workbench/OverviewTab';
import { SCORING_STATUS } from '../../shared/config/j27Scoring';

const context = {
  requestId: 'request-a', requestStatus: 'Phase I Pending', statusClass: 'IN_FLIGHT', phaseIStatus: SCORING_STATUS.yes,
  institution: 'Example State University',
  proposalInfo: { abstract: 'Applicant abstract', pi: 'A. Rivera', coPIs: ['B. Chen'], requestedAmount: 1200000, totalProjectBudget: 1500000 },
  intake: { status: 'present', shortTitle: 'Vent nitrogen', scientificQuestion: 'Do vent mats fix nitrogen?', rationale: 'Radar on rovers.', fitAssessment: 'Fit' },
};
const reads = {
  'reviewer-rollup': { success: true, counts: { received: 1, completed: 0 }, needed: 3 },
  'initial-assessment-rationale': { rationale: 'Saved rationale' },
  'staff-review-summary': { summary: '' },
  'staff-visit-assessment': { assessment: '' },
  'meeting-roster': { presentation: null },
};

function renderOverview(props) {
  global.fetch = jest.fn(async (url, options) => {
    if (options?.method && options.method !== 'GET') throw new Error('Overview must be read-only');
    const body = reads[String(url).split('?')[0].split('/').at(-1)];
    return { ok: body != null, json: async () => body };
  });
  return render(<OverviewTab context={context} requestId={context.requestId} j27Handoffs initialRationaleEnabled meetingRosterEnabled nextStepInStrip
    railNotes={<section><h2>PD Notes</h2></section>} {...props} />);
}

const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

test('v2: the left column reads abstract, answers (open), intake findings, summary, history; the right column proposal, keywords, PD Notes, documents', async () => {
  renderOverview({ layoutV2: true });
  const history = await screen.findByRole('heading', { name: 'Where this request has been' });
  const left = [screen.getByRole('heading', { name: 'Abstract' }), screen.getByRole('heading', { name: 'Applicant’s answers' }),
    screen.getByRole('heading', { name: 'Intake findings' }), screen.getByRole('heading', { name: 'Executive Summary' }), history];
  for (let i = 1; i < left.length; i += 1) expect(follows(left[i - 1], left[i])).toBe(true);
  // The answers are open by default and can still be folded.
  expect(screen.getByText('Do vent mats fix nitrogen?').closest('details')).toHaveAttribute('open');

  const rail = screen.getByRole('complementary', { name: 'About this proposal' });
  const right = [within(rail).getByRole('heading', { name: 'Proposal' }), within(rail).getByRole('heading', { name: 'Keywords' }),
    within(rail).getByRole('heading', { name: 'PD Notes' }), within(rail).getByText('Documents', { selector: 'summary' })];
  for (let i = 1; i < right.length; i += 1) expect(follows(right[i - 1], right[i])).toBe(true);
  expect(within(rail).getByText('A. Rivera')).toBeInTheDocument();
  expect(within(rail).getByText('Vent nitrogen')).toBeInTheDocument();
  expect(within(rail).getByText('$1,200,000 · $1,500,000')).toBeInTheDocument();

  expect(screen.queryByRole('heading', { name: 'Request snapshot' })).toBeNull();
  expect(screen.queryByText('Reviewer counts')).toBeNull();
  expect(screen.queryByText(/Recorded request status/)).toBeNull();
  expect(screen.queryByText('Record details')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Saved staff work' })).toBeNull();
});

test('without v2 the Overview keeps its current order and ignores the notes slot', async () => {
  renderOverview({});
  expect(await screen.findByRole('heading', { name: 'Saved staff work' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Request snapshot' })).toBeInTheDocument();
  expect(screen.getByText('Reviewer counts')).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'PD Notes' })).toBeNull();
  expect(screen.queryByRole('heading', { name: 'Intake findings' })).toBeNull();
  expect(screen.getByText('Applicant’s summary answers').closest('details')).not.toHaveAttribute('open');
});

test('v2: where this request has been shows the four phases as steps, done, current and not reached', async () => {
  renderOverview({ layoutV2: true, currentPhase: 'peer-review' });
  const steps = await screen.findByRole('list', { name: 'Phases' });
  const items = within(steps).getAllByRole('listitem');
  expect(items.map((li) => li.textContent)).toEqual([
    'Initial Assessment (done)Scored',
    'Peer Review (current)1 report in',
    'Deliberations (not reached)',
    'Final Assessment (not reached)',
  ]);
  expect(items[1]).toHaveAttribute('aria-current', 'step');
});

test('v2: the Initial Assessment step gives the recommendation in a few words', async () => {
  renderOverview({ layoutV2: true, currentPhase: 'initial-assessment',
    context: { ...context, phaseIStatus: null, j27: { input: { recommendationHistory: { status: 'present', lead: { value: 'triage', reason: null } } } } } });
  const steps = await screen.findByRole('list', { name: 'Phases' });
  expect(within(steps).getAllByRole('listitem')[0]).toHaveTextContent('Initial Assessment (current)Triage');
});

test('the Proposal heading offers the staff PDF before investigator metadata with one document read', async () => {
  reads['proposal-documents'] = { success: true, layout: 'single-submission',
    staffVersion: { found: true, name: 'staff.pdf', library: 'Requests', folder: 'A' } };
  try {
    renderOverview({ layoutV2: true });
    const heading = screen.getByRole('heading', { name: 'Proposal' });
    const link = await within(heading.parentElement).findByRole('link', { name: 'View PDF' });
    expect(link.href).toContain('filename=staff.pdf');
    expect(link.target).toBe('_blank');
    const abstract = screen.getByRole('heading', { name: 'Abstract' });
    expect(within(abstract.parentElement).getByRole('link', { name: 'View PDF' }).href).toBe(link.href);
    expect(global.fetch.mock.calls.filter(([url]) => String(url).includes('proposal-documents'))).toHaveLength(1);
  } finally {
    delete reads['proposal-documents'];
  }
});
