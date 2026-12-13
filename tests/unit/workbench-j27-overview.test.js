/** @jest-environment jsdom */

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import OverviewTab from '../../shared/components/workbench/OverviewTab';
import { SCORING_STATUS, CHAIRS_RECOMMENDATION_STATUS } from '../../shared/config/j27Scoring';

const context = {
  requestId: 'request-a', requestStatus: 'Phase I Pending', statusClass: 'IN_FLIGHT',
  phaseIStatus: SCORING_STATUS.yes,
};
const base = {
  'reviewer-rollup': { success: true, counts: { received: 1, completed: 0 }, needed: 3 },
  'initial-assessment-rationale': { rationale: 'Saved rationale' },
  'staff-review-summary': { summary: 'Saved interpretation' },
  'staff-visit-assessment': { assessment: '' },
  'meeting-roster': { presentation: null },
};

function renderOverview({ reads = {}, status = {}, onSelectTab, onJ27Facts, nextStepInStrip } = {}) {
  global.fetch = jest.fn(async (url, options) => {
    const endpoint = String(url).split('?')[0].split('/').at(-1);
    if (options?.method && options.method !== 'GET') throw new Error('Overview must be read-only');
    const body = { ...base, ...reads }[endpoint];
    return { ok: body != null, json: async () => body };
  });
  render(<OverviewTab context={{ ...context, ...status }} requestId={context.requestId}
    j27Handoffs initialRationaleEnabled meetingRosterEnabled onSelectTab={onSelectTab} onJ27Facts={onJ27Facts} nextStepInStrip={nextStepInStrip} />);
}

test('intake shows one instruction and keeps later-stage empty states out of the summary', async () => {
  renderOverview({
    status: { phaseIStatus: null, requestStatus: null },
    reads: {
      'reviewer-rollup': { success: true, counts: { received: 0 } },
      'initial-assessment-rationale': { rationale: '' },
      'staff-review-summary': { summary: '' },
      'staff-visit-assessment': null,
    },
  });
  expect(await screen.findByRole('heading', { name: 'Initial assessment pending' })).toBeVisible();
  expect(screen.getByText('The lead Program Director recommends Save for now or Triage in Initial Assessment; the triage meeting starts from that recommendation.')).toBeVisible();
  expect(screen.queryByRole('button', { name: /^Open / })).toBeNull();
  expect(screen.queryByText('0 reports received')).toBeNull();
  expect(screen.queryByText(/Presentation assessment ·/)).toBeNull();
  expect(screen.getByRole('heading', { name: 'Request snapshot' })).toBeVisible();
});

test('Overview reads top to bottom: snapshot, abstract, Executive Summary, documents, counts, next step', async () => {
  renderOverview({ status: { phaseIStatus: null, proposalInfo: { abstract: 'Applicant abstract' } } });
  await screen.findByRole('heading', { name: /Initial assessment|Scoring decision|Marked|Reviewer reports|Staff review/ });
  const order = ['Request snapshot', 'Abstract', 'Executive Summary']
    .map((name) => screen.getByRole('heading', { name }));
  const documentsCard = screen.getByText('Documents', { selector: 'summary' });
  const counts = screen.getByText('Reviewer counts');
  const next = screen.getByRole('heading', { level: 2, name: /Initial assessment|Scoring decision|Marked|Reviewer reports|Staff review/ });
  const sequence = [...order, documentsCard, counts, next];
  for (let i = 1; i < sequence.length; i += 1) {
    expect(sequence[i - 1].compareDocumentPosition(sequence[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  expect(screen.getByText('Applicant abstract')).toBeVisible();
});

test('the Overview shows the short title, folded applicant answers and keywords from the intake block', async () => {
  renderOverview({ status: { intake: {
    status: 'present', shortTitle: 'To locate million-year-old ice', scientificQuestion: 'Where does old ice survive?',
    fieldKeywords: JSON.stringify({ schema: 'wmkf-keywords/1', primary: { term: 'Glaciology' }, secondary: [], objects: [], other: [] }),
    methodsKeywords: JSON.stringify({ schema: 'wmkf-methods/1', methods: [{ term: 'Remote sensing' }] }),
  } } });
  expect(await screen.findByText('To locate million-year-old ice')).toBeVisible();
  expect(screen.getByText('Applicant’s summary answers').closest('details')).not.toHaveAttribute('open');
  expect(screen.getByText('Glaciology')).toBeVisible();
  expect(screen.getByText('Remote sensing')).toBeVisible();
});

const documents = (staffVersion) => ({
  success: true, layout: 'single-submission', staffVersion,
  slots: [], phaseIIDocuments: [], aiMaterials: [], otherDocuments: [], errors: [],
  reviewerMaterials: [{ library: 'lib', folder: 'REQ/Reviewer Materials', name: 'Proposal_1.pdf' }],
});

test('the snapshot links the staff version as Proposal, without its file name, and Documents is folded', async () => {
  renderOverview({ reads: { 'proposal-documents': documents({ key: 'staffVersion', label: 'Staff version', found: true, library: 'lib', folder: 'REQ', name: 'Staff_1.pdf', mimeType: 'application/pdf' }) } });
  const label = await screen.findByText('Proposal', { selector: 'dt' });
  const row = label.parentElement;
  await waitFor(() => expect(within(row).getAllByRole('link').length).toBeGreaterThan(0));
  expect(within(row).getAllByRole('link').every((link) => link.getAttribute('href').includes('Staff_1.pdf'))).toBe(true);
  expect(within(row).getByText('Download')).toBeVisible();
  expect(screen.queryByText(/Staff_1\.pdf/)).toBeNull();
  expect(screen.getByRole('heading', { name: 'Request snapshot' }).compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const card = screen.getByText('Documents', { selector: 'summary' }).closest('details');
  expect(card).not.toHaveAttribute('open');
  expect(within(card).getByText('Proposal_1.pdf')).toBeInTheDocument();
  const individual = within(card).getByText('Individual files');
  expect(individual.compareDocumentPosition(within(card).getByText('Reviewer Materials')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(individual.parentElement).getAllByRole('listitem')[0]).toHaveTextContent('Staff version');
});

test('with no staff version and no narrative the snapshot says Not received yet and Documents stays folded', async () => {
  renderOverview({ reads: { 'proposal-documents': documents({ key: 'staffVersion', label: 'Staff version', found: false }) } });
  const row = (await screen.findByText('Proposal', { selector: 'dt' })).parentElement;
  await waitFor(() => expect(within(row).getByText('Not received yet')).toBeVisible());
  expect(within(row).queryByRole('link')).toBeNull();
  expect(screen.getByText('Documents', { selector: 'summary' }).closest('details')).not.toHaveAttribute('open');
});

test('until the staff version is built, the snapshot links the Project Narrative and says so', async () => {
  renderOverview({ reads: { 'proposal-documents': { ...documents({ key: 'staffVersion', label: 'Staff version', found: false }),
    aiMaterials: [{ key: 'proposalNarrative', label: 'Project Narrative', found: true, library: 'lib', folder: 'REQ/Submission-Documents', name: 'Project-Narrative_1.pdf', mimeType: 'application/pdf' }] } } });
  const row = (await screen.findByText('Proposal', { selector: 'dt' })).parentElement;
  await waitFor(() => expect(within(row).getByText('Project Narrative (staff version not built yet)')).toBeVisible());
  expect(within(row).getAllByRole('link').every((link) => link.getAttribute('href').includes('Project-Narrative_1.pdf'))).toBe(true);
  expect(within(row).getByText('Download')).toBeVisible();
});

test('a saved presentation assessment points to the Draft Writeup and preserves handoff evidence', async () => {
  renderOverview({ reads: {
    'staff-visit-assessment': { assessment: 'Saved visit assessment' },
    'meeting-roster': { presentation: { id: 'visit' }, stale: false, roster: {} },
  } });
  expect(await screen.findByRole('heading', { name: 'Presentation assessment saved' })).toBeVisible();
  expect(screen.getByText(/Final Assessment shows the Draft Writeup status/)).toBeVisible();
  expect(screen.getByText('Recorded request status').closest('details')).not.toHaveAttribute('open');
  expect(screen.getByText('Recorded request status').closest('dl')).toHaveTextContent('Phase I Pending');
  expect(screen.getByText('1 report received')).toBeVisible();
  expect(screen.getByText('Attendance · Confirmed')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Open Final Assessment' })).toBeNull();
  expect(global.fetch.mock.calls.filter(([url]) => url.includes('reviewer-rollup'))).toHaveLength(1);
});

test('saved review prose without a presentation opens Reports directly', async () => {
  const onSelectTab = jest.fn();
  renderOverview({ onSelectTab });
  expect(await screen.findByRole('heading', { name: 'Staff review summary saved' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Open Reports' }));
  expect(onSelectTab).toHaveBeenCalledWith('reviews');
  expect(screen.queryByText(/Presentation assessment ·/)).toBeNull();
});

test('Not Scored points to Initial Assessment without treating it as a formal outcome', async () => {
  renderOverview({ status: { phaseIStatus: SCORING_STATUS.no } });
  expect(await screen.findByRole('heading', { name: 'Marked Not Scored' })).toBeVisible();
  expect(screen.getByText('Review the reason for this decision in Initial Assessment.')).toBeVisible();
  expect(screen.queryByText('Request outcome recorded')).toBeNull();
});

test('a recorded outcome takes priority over the suggested handoff', async () => {
  renderOverview({
    status: { requestStatus: 'Phase II Declined', statusClass: 'DECIDED_NO_AWARD' },
    reads: { 'staff-visit-assessment': { assessment: 'Saved visit assessment' } },
  });
  expect(await screen.findByText('Presentation assessment · Saved')).toBeVisible();
  expect(screen.getByRole('heading', { name: 'Phase II Declined' })).toBeVisible();
  expect(screen.queryByText(/prepare the Board recommendation/)).toBeNull();
});

test('a failed read stays unknown once that stage has relevant evidence', async () => {
  renderOverview({ reads: {
    'staff-visit-assessment': null, 'staff-review-summary': null,
    'meeting-roster': { presentation: { id: 'visit' }, stale: false, roster: {} },
  } });
  expect(await screen.findByText('Presentation assessment · Couldn’t check')).toBeVisible();
  expect(screen.getByText('Staff review summary · Couldn’t check')).toBeVisible();
  expect(screen.getByText(/staff assessment in Deliberations/)).toBeVisible();
});


test('a Recommended Do Not Invite request is headed with the Dynamics name', async () => {
  renderOverview({ status: { phaseIStatus: CHAIRS_RECOMMENDATION_STATUS.no } });
  expect(await screen.findByRole('heading', { name: 'Recommended Do Not Invite' })).toBeVisible();
  expect(screen.queryByText(/Not recommended to Chairs/)).not.toBeInTheDocument();
});

test.each([
  [null, 'No decision recorded', '', 'No saved text'],
  [SCORING_STATUS.yes, 'Scored', 'Saved rationale', 'Saved'],
  [CHAIRS_RECOMMENDATION_STATUS.yes, 'Recommended Invite', 'Saved rationale', 'Saved'],
])('keeps the Initial Assessment checkpoint after peer review (%s)', async (phaseIStatus, decision, rationale, rationaleStatus) => {
  renderOverview({ status: { phaseIStatus }, reads: { 'initial-assessment-rationale': { rationale } } });
  expect(await screen.findByRole('heading', { name: 'Staff review summary saved' })).toBeVisible();
  const checkpoint = screen.getByText('Initial Assessment', { exact: true }).closest('div');
  expect(checkpoint).toHaveTextContent(decision);
  if (phaseIStatus === null) expect(checkpoint).not.toHaveTextContent('Staff rationale');
  else expect(checkpoint).toHaveTextContent(`Staff rationale · ${rationaleStatus}`);
  if (phaseIStatus === CHAIRS_RECOMMENDATION_STATUS.yes) expect(checkpoint).not.toHaveTextContent('Scored');
});

test('step E: reports the reviewer rollup and the handoff reads to the page with the meeting-roster projection', async () => {
  const onJ27Facts = jest.fn();
  renderOverview({ onJ27Facts, reads: { 'meeting-roster': { presentation: { id: 'visit' }, stale: true, roster: { wmkf: [] } }, 'staff-visit-assessment': { assessment: null } } });
  await waitFor(() => expect(onJ27Facts.mock.calls.some(([, patch]) => patch.overview)).toBe(true));
  await waitFor(() => expect(onJ27Facts.mock.calls.some(([, patch]) => patch.progress)).toBe(true));
  const calls = onJ27Facts.mock.calls.filter(([id]) => id === context.requestId);
  const progress = calls.find(([, patch]) => patch.progress)?.[1].progress;
  const overview = calls.find(([, patch]) => patch.overview)?.[1].overview;
  expect(progress).toMatchObject({ status: 'ready', data: { counts: { received: 1 } } });
  expect(overview).toEqual({ rationale: true, review: true, visit: null, meeting: { presentation: true, presentationId: 'visit', roster: true, rosterStale: true } });
});

// Critique plan Stage 6: with the strip showing, the next step is said once, at the top.
test('with the strip showing, the card keeps only the saved work', async () => {
  renderOverview({
    nextStepInStrip: true,
    onSelectTab: jest.fn(),
    reads: { 'staff-review-summary': { summary: 'Saved prose' } },
  });
  expect(await screen.findByRole('heading', { level: 2, name: 'Saved staff work' })).toBeVisible();
  expect(await screen.findByText('Staff review summary · Saved')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Staff review summary saved' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open Reports' })).toBeNull();
});

test.each([
  [{ status: 'present', lead: null }, null, 'No decision recorded'],
  [{ status: 'unavailable' }, null, 'No decision recorded'],
  [{ status: 'present', lead: { value: 'save' } }, null, 'Recommended Save for now · waiting for the triage meeting'],
  [{ status: 'present', lead: { value: 'triage', reason: 682090004 } }, null, 'Recommended Triage: Feasibility · waiting for the triage meeting'],
  [{ status: 'present', lead: { value: 'triage', reason: 682090007 } }, null, 'Recommended Triage: Other · waiting for the triage meeting'],
  [{ status: 'present', lead: { value: 'save' } }, SCORING_STATUS.no, 'Not Scored'],
])('decision line uses current lead history %j while status %s is open', async (recommendationHistory, phaseIStatus, expected) => {
  renderOverview({ status: { phaseIStatus, j27: { input: {
    recommendationHistory, band: { status: 'present', band: 'above', placed: true },
  } } } });
  expect(await screen.findByText(expected)).toBeVisible();
});
