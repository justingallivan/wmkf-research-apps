/**
 * @jest-environment jsdom
 */

import { render, screen, waitFor, within } from '@testing-library/react';
import ProposalTab, { ProposalReadLine } from '../../shared/components/workbench/ProposalTab';

const REQUEST_ID = '54e2b88b-04b9-f011-bbd3-6045bd02b4cc';
const ROOT = '1002379_54E2B88B04B9F011BBD36045BD02B4CC';

const context = {
  requestId: REQUEST_ID,
  proposalInfo: { coPIs: [] },
  aiContent: {},
};

function responseBody(overrides = {}) {
  return {
    success: true,
    reviewerMaterials: [
      {
        library: 'akoya_request',
        folder: `${ROOT}/Reviewer Materials`,
        name: 'Proposal_1002379.pdf',
        mimeType: 'application/pdf',
      },
    ],
    aiMaterials: [
      {
        key: 'proposalNarrative',
        label: 'Proposal Narrative',
        filename: 'ProposalNarrative_1002379.pdf',
        found: true,
        library: 'akoya_request',
        folder: `${ROOT}/AI Materials`,
        name: 'ProposalNarrative_1002379.pdf',
        mimeType: 'application/pdf',
      },
      {
        key: 'proposalBibliography',
        label: 'Proposal Bibliography',
        filename: 'ProposalBibliography_1002379.pdf',
        found: true,
        library: 'akoya_request',
        folder: `${ROOT}/AI Materials`,
        name: 'ProposalBibliography_1002379.pdf',
        mimeType: 'application/pdf',
      },
    ],
    slots: [{ key: 'projectDescription', label: 'Project Description', found: false }],
    phaseIIDocuments: [
      {
        library: 'akoya_request',
        folder: `${ROOT}/Phase II`,
        name: 'Proposal_1002379.pdf',
        mimeType: 'application/pdf',
      },
    ],
    otherDocuments: [],
    errors: [],
    ...overrides,
  };
}

beforeEach(() => {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => responseBody(),
  });
});

test('renders Reviewer Materials first, followed by canonical AI Materials, with scoped view and download links', async () => {
  render(<ProposalTab context={context} />);

  await waitFor(() => expect(screen.getByText('Proposal Narrative')).toBeInTheDocument());
  const reviewerHeading = screen.getByText('Reviewer Materials');
  const aiHeading = screen.getByText('AI Materials');
  expect(reviewerHeading.compareDocumentPosition(aiHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText('AI Materials')).toBeInTheDocument();
  expect(screen.getByText('Phase I documents')).toBeInTheDocument();
  expect(screen.getByText('Phase II documents')).toBeInTheDocument();
  expect(screen.queryByText('Some document folders couldn’t be read.')).not.toBeInTheDocument();

  const narrativeRow = screen.getByText('Proposal Narrative').closest('li');
  const view = within(narrativeRow).getByRole('link', { name: 'View PDF' });
  const download = within(narrativeRow).getByRole('link', { name: 'Download' });
  expect(view).toHaveAttribute('href', expect.stringContaining('ProposalNarrative_1002379.pdf'));
  expect(view).toHaveAttribute('href', expect.stringContaining('disposition=inline'));
  expect(download).toHaveAttribute('href', expect.stringContaining('ProposalNarrative_1002379.pdf'));

  const reviewerSection = reviewerHeading.parentElement;
  const reviewerRow = within(reviewerSection).getByText('Proposal_1002379.pdf').closest('li');
  expect(within(reviewerRow).getByRole('link', { name: 'View PDF' }))
    .toHaveAttribute('href', expect.stringContaining('Reviewer+Materials'));
  expect(within(reviewerRow).getByRole('link', { name: 'Download' }))
    .toHaveAttribute('href', expect.stringContaining('Proposal_1002379.pdf'));

  const phaseIISection = screen.getByText('Phase II documents').parentElement;
  const phaseIIRow = within(phaseIISection).getByText('Proposal_1002379.pdf').closest('li');
  const phaseIIView = within(phaseIIRow).getByRole('link', { name: 'View PDF' });
  const phaseIIViewUrl = new URL(phaseIIView.getAttribute('href'), 'http://localhost');
  expect(phaseIIViewUrl.searchParams.get('folder')).toBe(`${ROOT}/Phase II`);
  expect(within(phaseIIRow).getByRole('link', { name: 'Download' }))
    .toHaveAttribute('href', expect.stringContaining('Proposal_1002379.pdf'));
});

test('shows a clear empty state when no Reviewer Materials document exists', async () => {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => responseBody({ reviewerMaterials: [] }),
  });

  render(<ProposalTab context={context} />);

  const heading = await screen.findByText('Reviewer Materials');
  expect(within(heading.parentElement).getByText('No documents found.')).toBeInTheDocument();
});

test('shows a clear empty state when no Phase II documents exist', async () => {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => responseBody({ phaseIIDocuments: [] }),
  });

  render(<ProposalTab context={context} />);

  await waitFor(() => expect(screen.getByText('Phase II documents')).toBeInTheDocument());
  expect(screen.getByText('No documents found.')).toBeInTheDocument();
});

test('still warns when the API reports a real folder-read failure', async () => {
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => responseBody({
      errors: [{ library: 'akoya_request', folder: ROOT }],
    }),
  });

  render(<ProposalTab context={context} />);

  await waitFor(() => {
    expect(screen.getByText('Some document folders couldn’t be read.')).toBeInTheDocument();
  });
});

test('fetches and renders documents from an explicit requestId while context is pending', async () => {
  render(<ProposalTab requestId={REQUEST_ID} context={null} />);

  await waitFor(() => expect(screen.getByText('Proposal Narrative')).toBeInTheDocument());
  expect(global.fetch).toHaveBeenCalledWith(expect.stringContaining(`/api/workbench/proposal-documents?requestId=${REQUEST_ID}`), expect.objectContaining({ method: 'GET' }));
  expect(screen.getByText('Loading proposal…')).toBeInTheDocument();
});


test.each([false, undefined])('does not expose documents from malformed success=%s', async (success) => {
  global.fetch.mockResolvedValue({ ok: true, status: 200, json: async () => responseBody({ success }) });
  render(<ProposalTab requestId={REQUEST_ID} context={null} />);
  await screen.findByText(/Failed to load documents/);
  expect(screen.queryByText('Proposal_1002379.pdf')).not.toBeInTheDocument();
  expect(screen.queryByRole('link')).not.toBeInTheDocument();
});

describe('single-submission layout (J27 onward)', () => {
  const material = (key, label, name) => (name
    ? { key, label, filename: name, found: true, library: 'akoya_request', folder: `${ROOT}/Submission-Documents`, name, mimeType: 'application/pdf' }
    : { key, label, filename: null, found: false });

  function j27Body(overrides = {}) {
    return responseBody({
      layout: 'single-submission',
      reviewerMaterials: [],
      slots: [],
      phaseIIDocuments: [],
      aiMaterials: [
        material('proposalNarrative', 'Project Narrative', 'Project-Narrative_1002379.pdf'),
        material('proposalBibliography', 'Bibliography', 'Bibliography_1002379.pdf'),
        material('biosketches', 'Biosketches', 'Biosketches_1002379.pdf'),
        material('otherSupport', 'Other Support', null),
        material('collaborationLetters', 'Collaboration Letters', null),
        material('graphicalAbstract', 'Graphical Abstract', null),
      ],
      ...overrides,
    });
  }

  test('lists the individual files above Reviewer Materials and drops the Phase I and Phase II groups', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true, json: async () => j27Body() });

    render(<ProposalTab context={context} />);

    const heading = await screen.findByText('Individual files');
    expect(heading.closest('details')).toBeNull();
    const section = heading.parentElement;
    expect(within(section).getAllByRole('listitem').map((item) => item.firstChild.textContent)).toEqual([
      'Project Narrative', 'Bibliography', 'Biosketches', 'Other Support', 'Collaboration Letters', 'Graphical Abstract',
    ]);
    expect(within(section).getAllByText('not received yet')).toHaveLength(3);
    expect(heading.compareDocumentPosition(screen.getByText('Reviewer Materials')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText('not found')).not.toBeInTheDocument();
    expect(screen.queryByText('AI Materials')).not.toBeInTheDocument();
    expect(screen.queryByText('Phase I documents')).not.toBeInTheDocument();
    expect(screen.queryByText('Phase II documents')).not.toBeInTheDocument();
    const download = within(section).getAllByRole('link').find((link) => link.getAttribute('href').includes('Biosketches_1002379.pdf'));
    expect(download).toBeTruthy();
  });

  test('still shows files found in a Phase II folder', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => j27Body({
        phaseIIDocuments: [{ library: 'akoya_request', folder: `${ROOT}/Phase II`, name: 'Budget.pdf', mimeType: 'application/pdf' }],
      }),
    });

    render(<ProposalTab context={context} />);

    expect(await screen.findByText('Phase II documents')).toBeInTheDocument();
    expect(screen.getByText('Budget.pdf')).toBeInTheDocument();
  });
  test('the staff version heads the individual files, by label, with its links', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => j27Body({
        staffVersion: { key: 'staffVersion', label: 'Staff version', found: true, library: 'akoya_request', folder: ROOT, name: 'Caltech_Staff-Version_1002379.pdf', mimeType: 'application/pdf' },
      }),
    });

    render(<ProposalTab context={context} />);

    const row = (await screen.findByText('Staff version')).parentElement;
    expect(within(row).queryByText('Caltech_Staff-Version_1002379.pdf')).toBeNull();
    expect(within(row).getAllByRole('link').some((link) => link.getAttribute('href').includes('Caltech_Staff-Version_1002379.pdf'))).toBe(true);
    const items = within(screen.getByText('Individual files').parentElement).getAllByRole('listitem');
    expect(items[0]).toBe(row);
    expect(screen.getByText('Individual files').compareDocumentPosition(screen.getByText('Reviewer Materials')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test('says the staff version is not built yet when it is missing', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => j27Body({ staffVersion: { key: 'staffVersion', label: 'Staff version', found: false } }),
    });

    render(<ProposalTab context={context} />);

    const row = (await screen.findByText('Staff version')).parentElement;
    expect(within(row).getByText('not built yet')).toBeInTheDocument();
    expect(within(row).queryByRole('link')).toBeNull();
  });

  describe('Initial Assessment proposal line', () => {
    const missingNarrative = (overrides = {}) => j27Body({
      aiMaterials: [material('proposalNarrative', 'Project Narrative', null)],
      ...overrides,
    });

    test('links the staff version when it is found', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => j27Body({
          staffVersion: { key: 'staffVersion', label: 'Staff version', found: true, library: 'akoya_request', folder: ROOT, name: 'Caltech_Staff-Version_1002379.pdf', mimeType: 'application/pdf' },
        }),
      });
      render(<ProposalReadLine requestId={REQUEST_ID} />);
      expect(await screen.findByRole('link', { name: 'View PDF' })).toHaveAttribute('href', expect.stringContaining('Caltech_Staff-Version_1002379.pdf'));
      expect(screen.getByText('Proposal')).toBeInTheDocument();
    });

    test('says it could not check, not "Not received yet", when a folder read failed', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => missingNarrative({
          libraries: [{ library: 'akoya_request', folder: ROOT, source: 'dynamics' }],
          errors: [{ library: 'akoya_request', folder: ROOT }],
        }),
      });
      render(<ProposalReadLine requestId={REQUEST_ID} />);
      expect(await screen.findByText('Couldn’t check for the proposal; reload to try again')).toBeInTheDocument();
      expect(screen.queryByText('Not received yet')).toBeNull();
    });

    test('an archive folder failure does not stop "Not received yet" when the active folder was read', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => missingNarrative({
          libraries: [
            { library: 'akoya_request', folder: ROOT, source: 'dynamics' },
            { library: 'Archive', folder: 'old/1002379', source: 'archive' },
          ],
          errors: [{ library: 'Archive', folder: 'old/1002379' }],
        }),
      });
      render(<ProposalReadLine requestId={REQUEST_ID} />);
      expect(await screen.findByText('Not received yet')).toBeInTheDocument();
    });

    test('a duplicated individual file is named, not "not received yet"', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => j27Body({ aiMaterials: [
          material('proposalNarrative', 'Project Narrative', 'Project-Narrative_1002379.pdf'),
          { key: 'graphicalAbstract', label: 'Graphical Abstract', filename: null, found: false, duplicate: true },
        ] }),
      });
      render(<ProposalTab context={context} />);
      const row = (await screen.findByText('Graphical Abstract')).parentElement;
      expect(within(row).getByText('more than one found; keep one in SharePoint')).toBeInTheDocument();
    });

    test('says there is more than one proposal file when the staff version is duplicated', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => missingNarrative({ staffVersion: { key: 'staffVersion', label: 'Staff version', found: false, duplicate: true } }),
      });
      render(<ProposalReadLine requestId={REQUEST_ID} />);
      expect(await screen.findByText('More than one proposal file found; keep one in SharePoint')).toBeInTheDocument();
      expect(screen.queryByText('Not received yet')).toBeNull();
    });

    test('a duplicated staff version is named even when the narrative stands in', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => j27Body({ staffVersion: { key: 'staffVersion', label: 'Staff version', found: false, duplicate: true } }),
      });
      render(<ProposalReadLine requestId={REQUEST_ID} />);
      expect(await screen.findByText('Project Narrative (more than one staff version found; keep one in SharePoint)')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'View PDF' })).toHaveAttribute('href', expect.stringContaining('Project-Narrative_1002379.pdf'));
    });

    test('the Individual files row names a duplicated staff version', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => j27Body({ staffVersion: { key: 'staffVersion', label: 'Staff version', found: false, duplicate: true } }),
      });
      render(<ProposalTab context={context} />);
      const row = (await screen.findByText('Staff version')).parentElement;
      expect(within(row).getByText('more than one found; keep one in SharePoint')).toBeInTheDocument();
    });

    test('says it cannot tell which folder when two active request folders exist', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => missingNarrative({ libraries: [
          { library: 'akoya_request', folder: ROOT, source: 'dynamics' },
          { library: 'akoya_request', folder: `${ROOT}-2`, source: 'dynamics' },
        ] }),
      });
      render(<ProposalReadLine requestId={REQUEST_ID} />);
      expect(await screen.findByText('Couldn’t tell which request folder holds the proposal')).toBeInTheDocument();
      expect(screen.queryByText('Not received yet')).toBeNull();
    });

    test('says "Not received yet" when every folder was read and nothing was found', async () => {
      global.fetch.mockResolvedValueOnce({ ok: true, json: async () => missingNarrative() });
      render(<ProposalReadLine requestId={REQUEST_ID} />);
      expect(await screen.findByText('Not received yet')).toBeInTheDocument();
    });
  });
});
