/**
 * @jest-environment jsdom
 */

import { APPLICANT_ENRICHMENT_CACHE_VERSION } from '../../shared/components/reviewers/reviewer-search-logic';
import { discoveryExclusions } from '../../shared/components/reviewers/search/useReviewerDiscovery';
import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CandidateEvaluationContext } from '../../shared/components/reviewers/CandidateEvaluationContext';
import ReviewerSearchSection from '../../shared/components/reviewers/ReviewerSearchSection';
import { readSseStream } from '../../shared/components/reviewers/sse';
import { reviewerSaveKey } from '../../lib/utils/reviewer-save-key';

jest.mock('../../shared/components/reviewers/sse', () => ({
  readSseStream: jest.fn(),
}));

const REQ_A = 'aaaaaaaa-1111-1111-1111-111111111111';
const REQ_B = 'bbbbbbbb-2222-2222-2222-222222222222';

const candidate = (name, email) => ({
  name,
  email,
  emailSource: 'pubmed',
  emailPersistAllowed: true,
  addressTrustReceipt: { receiptId: `receipt-${email}`, personConfirmed: true, email },
  identityStatus: 'probable',
  provenance: {
    kind: 'literature_retrieved',
    sources: ['pubmed'],
    seedRole: 'query_seed',
    groundingWorkIds: [],
  },
});

const CANDIDATE_A = candidate('Dr Candidate A', 'a@example.edu');
const CANDIDATE_B = candidate('Dr Candidate B', 'b@example.edu');
const originalAnchorClick = HTMLAnchorElement.prototype.click;
const originalCreateObjectURL = URL.createObjectURL;
const originalRevokeObjectURL = URL.revokeObjectURL;

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function response(body, ok = true, status = ok ? 200 : 500) {
  return {
    ok,
    status,
    json: async () => body,
    blob: async () => new Blob(['xlsx'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    headers: { get: () => 'attachment; filename="reviewers.xlsx"' },
  };
}

function rosterResponse(active) {
  return response({
    success: true,
    active,
    excluded: [],
    ineligible: [],
    blocked: [],
    handled: [],
    savedKeys: [],
    allNames: active.map((row) => row.name),
  });
}

function reactHandler(node, name) {
  const propsKey = Object.keys(node).find((key) => key.startsWith('__reactProps$'));
  if (!propsKey || typeof node[propsKey]?.[name] !== 'function') {
    throw new Error(`React ${name} handler not found on test node`);
  }
  return node[propsKey][name];
}

beforeEach(() => {
  jest.clearAllMocks();
  window.confirm = jest.fn(() => true);
  global.fetch = jest.fn();
});

afterEach(() => {
  delete window.confirm;
  HTMLAnchorElement.prototype.click = originalAnchorClick;
  if (originalCreateObjectURL) URL.createObjectURL = originalCreateObjectURL;
  else delete URL.createObjectURL;
  if (originalRevokeObjectURL) URL.revokeObjectURL = originalRevokeObjectURL;
  else delete URL.revokeObjectURL;
  jest.restoreAllMocks();
});

test('a rejected exclusion from request A cannot restore its candidate into request B', async () => {
  const exclusion = deferred();
  global.fetch = jest.fn((url, options = {}) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) {
      return Promise.resolve(target.includes(REQ_A) ? rosterResponse([CANDIDATE_A]) : rosterResponse([CANDIDATE_B]));
    }
    if (target === '/api/workbench/reviewer-roster' && options.method === 'PATCH') return exclusion.promise;
    throw new Error(`unexpected fetch ${target}`);
  });

  const { rerender } = render(
    <ReviewerSearchSection requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" />,
  );
  fireEvent.click(await screen.findByRole('button', { name: `Not a fit: ${CANDIDATE_A.name}` }));

  await act(async () => {
    rerender(<ReviewerSearchSection requestId={REQ_B} blobUrl="blob-b" proposalKey="proposal-b" />);
  });
  expect(await screen.findByLabelText(`Select ${CANDIDATE_B.name}`)).toBeInTheDocument();

  await act(async () => {
    exclusion.reject(new Error('exclude failed'));
    await exclusion.promise.catch(() => {});
  });
  await waitFor(() => expect(screen.getByLabelText(`Select ${CANDIDATE_B.name}`)).toBeInTheDocument());
  expect(screen.queryByLabelText(`Select ${CANDIDATE_A.name}`)).not.toBeInTheDocument();
  expect(screen.queryByText("Couldn't exclude that reviewer — please try again.")).not.toBeInTheDocument();
});

test('a rejected unverified exclusion from request A cannot restore state into request B', async () => {
  const exclusion = deferred();
  const unverified = {
    name: 'Unverified A',
    affiliation: 'Example U',
    verified: false,
    identityStatus: 'unresolved',
    verificationStatus: 'unresolved',
    reason: 'No matching publications',
  };
  readSseStream
    .mockImplementationOnce(async (_response, handler) => {
      handler({ event: 'result', data: { proposalInfo: { title: 'A' } } });
    })
    .mockImplementationOnce(async (_response, handler) => {
      handler({ event: 'result', data: { ranked: [], unverified: [unverified] } });
    });
  global.fetch = jest.fn((url, options = {}) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) return Promise.resolve(rosterResponse([]));
    if (target === '/api/reviewer-finder/analyze') return Promise.resolve(response({}));
    if (target === '/api/reviewer-finder/discover') return Promise.resolve(response({}));
    if (target === '/api/workbench/reviewer-roster' && options.method === 'PATCH') return exclusion.promise;
    throw new Error(`unexpected fetch ${target}`);
  });

  const { rerender } = render(
    <ReviewerSearchSection requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Run reviewer search' }));
  await screen.findByText(/Unverified suggestions \(1\)/);
  fireEvent.click(screen.getByRole('button', { name: 'Not a fit: Unverified A' }));
  await act(async () => {
    rerender(<ReviewerSearchSection requestId={REQ_B} blobUrl="blob-b" proposalKey="proposal-b" />);
  });
  await act(async () => {
    exclusion.reject(new Error('exclude failed'));
    await exclusion.promise.catch(() => {});
  });
  expect(screen.queryByText('Unverified A')).not.toBeInTheDocument();
  expect(screen.queryByText("Couldn't exclude that reviewer — please try again.")).not.toBeInTheDocument();
});

test('late stream progress from request A cannot paint request B', async () => {
  const streams = [deferred(), deferred()];
  const analysisHandlers = [];
  readSseStream.mockImplementation(async (_response, handler) => {
    const stream = streams[analysisHandlers.length];
    analysisHandlers.push(handler);
    await stream.promise;
  });
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) return Promise.resolve(rosterResponse([]));
    if (target === '/api/reviewer-finder/analyze') return Promise.resolve(response({}));
    if (target === '/api/reviewer-finder/discover') return Promise.resolve(response({}));
    throw new Error(`unexpected fetch ${target}`);
  });

  const { rerender, unmount } = render(
    <ReviewerSearchSection requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Run reviewer search' }));
  await waitFor(() => expect(analysisHandlers).toHaveLength(1));

  await act(async () => {
    rerender(<ReviewerSearchSection requestId={REQ_B} blobUrl="blob-b" proposalKey="proposal-b" />);
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Run reviewer search' }));
  await waitFor(() => expect(analysisHandlers).toHaveLength(2));
  await act(async () => {
    analysisHandlers[0]({ event: 'message', data: { message: 'old request progress' } });
  });
  expect(screen.queryByText('old request progress')).not.toBeInTheDocument();
  unmount();
});

test('late applicant enrichment progress from request A cannot paint request B', async () => {
  const streams = [deferred(), deferred()];
  const handlers = [];
  const recommendation = { suggestionId: 'suggestion-a', name: 'Applicant Reviewer' };
  readSseStream.mockImplementation(async (_response, handler) => {
    handlers.push(handler);
    await streams[handlers.length - 1].promise;
  });
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) return Promise.resolve(rosterResponse([]));
    if (target === '/api/workbench/enrich-recommended') return Promise.resolve(response({}));
    throw new Error(`unexpected fetch ${target}`);
  });

  const { rerender } = render(
    <ReviewerSearchSection
      requestId={REQ_A}
      blobUrl="blob-a"
      proposalKey="proposal-a"
      recommended={[recommendation]}
    />,
  );
  await waitFor(() => expect(handlers).toHaveLength(1));
  await act(async () => {
    rerender(
      <ReviewerSearchSection
        requestId={REQ_B}
        blobUrl="blob-b"
        proposalKey="proposal-b"
        recommended={[{ ...recommendation, suggestionId: 'suggestion-b' }]}
      />,
    );
  });
  await waitFor(() => expect(handlers).toHaveLength(2));
  await act(async () => {
    handlers[0]({ event: 'message', data: { message: 'old applicant progress' } });
  });
  expect(screen.queryByText('old applicant progress')).not.toBeInTheDocument();
  await act(async () => {
    streams[0].resolve();
    streams[1].resolve();
  });
});

test.each([false, true])('a new request can start while the old search is pending and the old finally cannot clear its lock (evaluation %s)', async evaluation => {
  const name = evaluation ? 'Run search' : 'Run reviewer search';
  const section = props => (
    <CandidateEvaluationContext.Provider value={evaluation}>
      <ReviewerSearchSection {...props} />
    </CandidateEvaluationContext.Provider>
  );
  const firstStream = deferred();
  const secondStream = deferred();
  let streamCount = 0;
  readSseStream.mockImplementation(async (_response, handler) => {
    streamCount += 1;
    if (streamCount === 1) {
      await firstStream.promise;
      handler({ event: 'result', data: { proposalInfo: { title: 'old' } } });
      return;
    }
    if (streamCount === 2) {
      await secondStream.promise;
      handler({ event: 'result', data: { proposalInfo: { title: 'new' } } });
      return;
    }
    handler({ event: 'result', data: { ranked: [] } });
  });
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) return Promise.resolve(rosterResponse([]));
    if (target === '/api/reviewer-finder/analyze') return Promise.resolve(response({}));
    if (target === '/api/reviewer-finder/discover') return Promise.resolve(response({}));
    throw new Error(`unexpected fetch ${target}`);
  });

  const { rerender } = render(
    section({ requestId: REQ_A, blobUrl: 'blob-a', proposalKey: 'proposal-a' }),
  );
  fireEvent.click(await screen.findByRole('button', { name }));
  await waitFor(() => expect(streamCount).toBe(1));

  await act(async () => {
    rerender(section({ requestId: REQ_B, blobUrl: 'blob-b', proposalKey: 'proposal-b' }));
  });
  const bSearchButton = await screen.findByRole('button', { name });
  const bSearchHandler = reactHandler(bSearchButton, 'onClick');
  act(() => { bSearchHandler(); });
  await waitFor(() => expect(global.fetch.mock.calls.filter(([url]) => url === '/api/reviewer-finder/analyze')).toHaveLength(2));

  await act(async () => {
    firstStream.resolve();
    await firstStream.promise;
  });
  // Invoke the actual React handler captured before B started. This bypasses
  // the view's running-state button removal and exercises the imperative lock
  // after A's finally has run; a stale finally must not permit a third request.
  act(() => { bSearchHandler(); });
  expect(global.fetch.mock.calls.filter(([url]) => url === '/api/reviewer-finder/analyze')).toHaveLength(2);

  await act(async () => {
    secondStream.resolve();
    await secondStream.promise;
  });
});

test('stale export response cannot download or leave a new request locked', async () => {
  const exportResponses = [deferred(), deferred()];
  let exportCount = 0;
  const click = jest.fn();
  const createObjectURL = jest.fn(() => 'blob:reviewers');
  const revokeObjectURL = jest.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
  HTMLAnchorElement.prototype.click = click;
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) {
      return Promise.resolve(target.includes(REQ_A) ? rosterResponse([CANDIDATE_A]) : rosterResponse([CANDIDATE_B]));
    }
    if (target === '/api/workbench/export-candidates') return exportResponses[exportCount++].promise;
    throw new Error(`unexpected fetch ${target}`);
  });

  const { rerender } = render(
    <ReviewerSearchSection requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" />,
  );
  fireEvent.click(await screen.findByLabelText(`Select ${CANDIDATE_A.name}`));
  fireEvent.click(screen.getByRole('button', { name: /Export 1 to Excel/i }));
  await act(async () => {
    rerender(<ReviewerSearchSection requestId={REQ_B} blobUrl="blob-b" proposalKey="proposal-b" />);
  });
  fireEvent.click(await screen.findByLabelText(`Select ${CANDIDATE_B.name}`));
  const bExportButton = screen.getByRole('button', { name: /Export 1 to Excel/i });
  const bExportHandler = reactHandler(bExportButton, 'onClick');
  act(() => { bExportHandler(); });
  expect(exportCount).toBe(2);
  await act(async () => {
    exportResponses[0].resolve(response({}));
    await exportResponses[0].promise;
  });
  expect(click).not.toHaveBeenCalled();
  expect(createObjectURL).not.toHaveBeenCalled();
  expect(revokeObjectURL).not.toHaveBeenCalled();
  expect(screen.queryByText(/Export failed:/)).not.toBeInTheDocument();
  // Invoke the same actual React handler after A's finally. The B lock must
  // reject the duplicate export even though the view button is disabled.
  act(() => { bExportHandler(); });
  expect(exportCount).toBe(2);
  await act(async () => {
    exportResponses[1].resolve(response({}));
    await exportResponses[1].promise;
  });
  expect(click).toHaveBeenCalledTimes(1);
});

test('an unmounted export response cannot download or write export state', async () => {
  const exportResponse = deferred();
  const click = jest.fn();
  const createObjectURL = jest.fn(() => 'blob:unmounted');
  const revokeObjectURL = jest.fn();
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
  HTMLAnchorElement.prototype.click = click;
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) return Promise.resolve(rosterResponse([CANDIDATE_A]));
    if (target === '/api/workbench/export-candidates') return exportResponse.promise;
    throw new Error(`unexpected fetch ${target}`);
  });

  const { unmount } = render(
    <ReviewerSearchSection requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" />,
  );
  fireEvent.click(await screen.findByLabelText(`Select ${CANDIDATE_A.name}`));
  fireEvent.click(screen.getByRole('button', { name: /Export 1 to Excel/i }));
  unmount();
  await act(async () => {
    exportResponse.resolve(response({}));
    await exportResponse.promise;
  });
  expect(click).not.toHaveBeenCalled();
  expect(createObjectURL).not.toHaveBeenCalled();
  expect(revokeObjectURL).not.toHaveBeenCalled();
});

test('StrictMode effect cleanup does not invalidate the remounted lifecycle token', async () => {
  readSseStream
    .mockImplementationOnce(async (_response, handler) => {
      handler({ event: 'result', data: { proposalInfo: { title: 'Strict proposal' } } });
    })
    .mockImplementationOnce(async (_response, handler) => {
      handler({ event: 'result', data: { ranked: [], unverified: [] } });
    });
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) return Promise.resolve(rosterResponse([]));
    if (target === '/api/reviewer-finder/analyze') return Promise.resolve(response({}));
    if (target === '/api/reviewer-finder/discover') return Promise.resolve(response({}));
    throw new Error(`unexpected fetch ${target}`);
  });

  render(
    <StrictMode>
      <ReviewerSearchSection requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" />
    </StrictMode>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Run reviewer search' }));
  await waitFor(() => expect(global.fetch.mock.calls.filter(([url]) => url === '/api/reviewer-finder/analyze')).toHaveLength(1));
});

test('stale refresh stops issuing roster writes after the first row', async () => {
  const expiredRows = [
    {
      ...CANDIDATE_A,
      automatedIdentityAttestation: 'expired-a',
      contactEnrichment: { email: CANDIDATE_A.email, emailSource: 'pubmed' },
      candidateKey: 'candidate:a',
    },
    {
      ...CANDIDATE_B,
      automatedIdentityAttestation: 'expired-b',
      contactEnrichment: { email: CANDIDATE_B.email, emailSource: 'pubmed' },
      candidateKey: 'candidate:b',
    },
  ];
  const firstRosterWrite = deferred();
  let rosterWrites = 0;
  const refreshed = expiredRows.map((row, index) => ({
    ...row,
    email: `${index === 0 ? 'fresh-a' : 'fresh-b'}@example.edu`,
    automatedIdentityAttestation: `fresh-${index}`,
  }));
  global.fetch = jest.fn((url, options = {}) => {
    const target = String(url);
    if (target.includes('/api/workbench/reviewer-roster?')) {
      return Promise.resolve(rosterResponse(expiredRows));
    }
    if (target === '/api/reviewer-finder/save-candidates') {
      return Promise.resolve(response({
        success: false,
        savedCount: 0,
        savedKeys: [],
        errors: expiredRows.map((row, index) => ({
          name: row.name,
          candidateKey: reviewerSaveKey(row),
          index,
          code: 'identity_attestation_required',
          error: 'Candidate verification has expired or is incomplete.',
        })),
        results: expiredRows.map((row, index) => ({
          name: row.name,
          candidateKey: reviewerSaveKey(row),
          index,
          outcome: 'failed',
          code: 'identity_attestation_required',
        })),
      }, false, 422));
    }
    if (target === '/api/reviewer-finder/enrich-contacts') return Promise.resolve(response({}));
    if (target === '/api/workbench/reviewer-roster' && options.method === 'POST') {
      rosterWrites += 1;
      if (rosterWrites === 1) return firstRosterWrite.promise;
      return Promise.resolve(response({ success: true, recorded: 1 }));
    }
    throw new Error(`unexpected fetch ${target} ${options.method || 'GET'}`);
  });
  readSseStream.mockImplementation(async (_response, handler) => {
    handler({ event: 'complete', data: { type: 'complete', results: refreshed } });
  });

  const { rerender } = render(
    <ReviewerSearchSection requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" />,
  );
  fireEvent.click(await screen.findByLabelText(`Select ${CANDIDATE_A.name}`));
  fireEvent.click(screen.getByLabelText(`Select ${CANDIDATE_B.name}`));
  fireEvent.click(screen.getByRole('button', { name: /Add 2 selected to Invite/i }));
  await waitFor(() => expect(rosterWrites).toBe(1));
  await act(async () => {
    rerender(<ReviewerSearchSection requestId={REQ_B} blobUrl="blob-b" proposalKey="proposal-b" />);
    firstRosterWrite.resolve(response({ success: true, recorded: 1 }));
    await firstRosterWrite.promise;
  });
  expect(rosterWrites).toBe(1);
});

test('pilot review warnings stay at search level and clear for alternate files', async () => {
  const warning = 'I am unsure of the name given for this entry. Please check it.';
  global.fetch = jest.fn(async url => url.includes('view=run') ? response({ run: {
    id: 'previous', revision: 'first', brief: 'Pollination ecology', state: 'complete', warnings: [warning], leads: [],
  } }) : rosterResponse([]));
  const props = { pilot: true, requestId: REQ_A, blobUrl: 'blob-a', proposalKey: 'proposal-a' };
  const { rerender } = render(<ReviewerSearchSection {...props} />);
  expect(await screen.findByText(warning)).toBeVisible();
  expect(screen.getByText(/These notes apply to the latest search/)).toBeVisible();
  expect(global.fetch.mock.calls.every(([, opts]) => opts?.method !== 'POST')).toBe(true);
  await act(async () => { rerender(<ReviewerSearchSection {...props} alternateFile blobUrl="other" />); });
  expect(screen.queryByText(warning)).toBeNull();
});

test('pilot keeps a failed save beside its exact reviewer and only retries that row', async () => {
  const saved = [];
  let active = [CANDIDATE_A, CANDIDATE_B];
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.includes('/api/workbench/reviewer-roster?')) return rosterResponse(active);
    if (url !== '/api/reviewer-finder/save-candidates') throw Error('Unexpected request ' + url);
    const { candidates } = JSON.parse(options.body);
    saved.push(candidates.map(c => c.name));
    const results = candidates.map((c, index) => ({
      index, candidateKey: reviewerSaveKey(c), name: c.name,
      ...(saved.length === 1 && c.name === CANDIDATE_B.name
        ? { outcome: 'failed', error: 'Check this address' } : { outcome: 'saved' }),
    }));
    active = saved.length === 1 ? [CANDIDATE_B] : [];
    return response({ success: true, savedCount: 1, results, errors: results.filter(r => r.outcome === 'failed'),
      savedKeys: results.filter(r => r.outcome === 'saved').map(r => r.candidateKey) });
  });
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"/>
  </CandidateEvaluationContext.Provider>);
  fireEvent.click(await screen.findByText('Select all eligible'));
  fireEvent.click(await screen.findByText('Save 2 to shortlist'));
  const row = (await screen.findByText('Check this address')).closest('tr');
  expect(row).toHaveTextContent(CANDIDATE_B.name);
  expect(row).not.toHaveTextContent(CANDIDATE_A.name);
  fireEvent.click(screen.getByText('Save', { selector: 'td button' }));
  await waitFor(() => expect(saved).toEqual([[CANDIDATE_A.name, CANDIDATE_B.name], [CANDIDATE_B.name]]));
});

test('pilot table lets a reviewer with an unchecked address be saved without a review queue', async () => {
  const unchecked = { ...CANDIDATE_A, emailSource: 'serp_search', addressTrustReceipt: null };
  const saved = [];
  global.fetch = jest.fn(async (url, options = {}) => {
    if (url.includes('/api/workbench/reviewer-roster?')) return rosterResponse(saved.length ? [] : [unchecked]);
    if (url !== '/api/reviewer-finder/save-candidates') throw Error('Unexpected request ' + url);
    const { candidates } = JSON.parse(options.body);
    saved.push(candidates.map(c => c.name));
    const results = candidates.map((c, index) => ({ index, candidateKey: reviewerSaveKey(c), name: c.name, outcome: 'saved' }));
    return response({ success: true, savedCount: 1, results, errors: [], savedKeys: results.map(r => r.candidateKey) });
  });
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"/>
  </CandidateEvaluationContext.Provider>);
  await screen.findByLabelText('Select ' + unchecked.name);
  expect(screen.queryByText(/Needs review/)).toBeNull();
  expect(screen.getByLabelText('Select ' + unchecked.name)).toBeInTheDocument();
  fireEvent.click(screen.getByText('Save', { selector: 'td button' }));
  await waitFor(() => expect(saved).toEqual([[unchecked.name]]));
});

test('pilot table shows the listed institution, not a namesake\'s, for an unresolved applicant reviewer', async () => {
  const unresolved = {
    ...CANDIDATE_A, addressTrustReceipt: null, emailSource: null,
    suggestionId: '88888888-8888-8888-8888-888888888888', candidateKey: 'suggestion:88888888-8888-8888-8888-888888888888',
    enrichedProposalKey: 'proposal-a',
    isApplicantRecommended: true, needsIdentification: true, identityStatus: 'unresolved',
    affiliation: 'Namesake Hospital, Elsewhere', suggestedInstitution: 'Listed University',
    source: 'claude_suggestion', reasoning: 'Evaluates the design of field experiments. Published a paper attributed to a namesake.',
    provenance: { kind: 'applicant_suggested', sources: ['applicant'], seedRole: 'applicant_suggested', groundingWorkIds: [] },
  };
  global.fetch = jest.fn(async (url) => {
    if (url.includes('/api/workbench/reviewer-roster?')) return rosterResponse([unresolved]);
    throw Error('Unexpected request ' + url);
  });
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"
      recommended={[{ suggestionId: unresolved.suggestionId }]}/>
  </CandidateEvaluationContext.Provider>);
  const row = (await screen.findByRole('button', { name: new RegExp(unresolved.name) })).closest('tr');
  expect(row).toHaveTextContent('Listed University');
  expect(row).not.toHaveTextContent('Namesake Hospital');
  expect(row).not.toHaveTextContent(CANDIDATE_A.email);
  expect(row.cells[1].textContent).toBe('Could evaluate the design of field experiments.');
  expect(row.cells[1]).not.toHaveTextContent(/confirm|identity|check/i);
  expect(row.cells[2]).toHaveTextContent('Check identity');
  expect(row.cells[3].textContent).toBe('Save');
  expect(row.textContent.match(/check|confirm/gi)).toHaveLength(1);
  fireEvent.click(screen.getByText(/Check identity/));
  expect(screen.getByText('Identity and contact')).toBeVisible();
  expect(screen.getByText('Hide details')).toBeVisible();
});

test('pilot keeps bulk selection, export and save inside the visible search group', async () => {
  const applicant = { ...CANDIDATE_A, isApplicantRecommended: true, enrichedProposalKey: 'proposal-a',
    suggestionId: REQ_A, candidateKey: 'suggestion:' + REQ_A,
    provenance: { kind: 'applicant_suggested', sources: ['applicant'], groundingWorkIds: [] } };
  const sent = [];
  global.fetch = jest.fn(async (url, options) => {
    if (url.includes('reviewer-roster?')) return rosterResponse([applicant, CANDIDATE_B]);
    sent.push([url, JSON.parse(options.body).candidates.map(row => row.name)]);
    return response({});
  });
  HTMLAnchorElement.prototype.click = jest.fn();
  URL.createObjectURL = jest.fn(() => 'blob:test');
  URL.revokeObjectURL = jest.fn();
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"
      recommended={[{ suggestionId: REQ_A, factoryTestReviewer: true }]} />
  </CandidateEvaluationContext.Provider>);
  fireEvent.click(await screen.findByText('Select all eligible'));
  expect(screen.getByLabelText('Select ' + applicant.name)).not.toBeChecked();
  fireEvent.click(screen.getByText('Applicant 1'));
  expect(screen.queryByText('Save 1 to shortlist')).toBeNull();
  expect(screen.queryByText('Select all eligible')).toBeNull();
  fireEvent.click(screen.getByLabelText('Select ' + applicant.name));
  fireEvent.click(screen.getByText('Search 1'));
  expect(screen.getByLabelText('Select ' + CANDIDATE_B.name)).not.toBeChecked();
  fireEvent.click(screen.getByText('Select all eligible'));
  fireEvent.click(screen.getByText('Export 1 to Excel'));
  await waitFor(() => expect(URL.revokeObjectURL).toHaveBeenCalled());
  fireEvent.click(screen.getByText('Save 1 to shortlist'));
  await waitFor(() => expect(sent).toEqual([
    ['/api/workbench/export-candidates', [CANDIDATE_B.name]],
    ['/api/reviewer-finder/save-candidates', [CANDIDATE_B.name]],
  ]));
});

test('five cached suggestions with three missing person IDs remain five rows and warn independently of email status', async () => {
  const recommended = Array.from({ length: 5 }, (_, i) => ({
    suggestionId: REQ_A.slice(0, -1) + i, potentialReviewerId: REQ_B.slice(0, -1) + i,
    name: 'Person ' + i, applicantListed: { email: i + '@example.edu' },
  }));
  const active = recommended.map(({ suggestionId, potentialReviewerId, name, applicantListed }, i) => ({
    name, suggestionId, potentialReviewerId: i < 2 ? potentialReviewerId : null,
    candidateKey: 'suggestion:' + suggestionId, isApplicantRecommended: true,
    identityStatus: i < 2 ? 'confirmed' : 'unresolved', needsIdentification: i >= 2,
    enrichedProposalKey: 'proposal-a', applicantEnrichmentCacheVersion: APPLICANT_ENRICHMENT_CACHE_VERSION,
    applicantKnownReviewer: { name, email: applicantListed.email, status: 'known', emailSource: null,
      emailReadiness: { action: 'quick_check', level: 'low' } },
    provenance: { kind: 'applicant_suggested', sources: ['applicant'], groundingWorkIds: [] },
    ...(i === 0 && { coauthorCOIStrength: 'possible', coauthorships: [{ proposalAuthor: 'Pat', paperCount: 1,
      recentPapers: [{ title: 'Test paper', url: 'https://pubmed.ncbi.nlm.nih.gov/123/' }] }] }),
  }));
  global.fetch = jest.fn(async url => url.includes('reviewer-roster?') ? rosterResponse(active)
    : response({ code: 'roster_review_required' }, false, 409));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a" recommended={recommended}/>
  </CandidateEvaluationContext.Provider>);
  await screen.findByLabelText('Select Person 4');
  expect(screen.getByText('All 5')).toBeVisible();
  expect(screen.getByText('Applicant 5')).toBeVisible();
  expect(screen.queryByText(/Needs review/)).toBeNull();
  expect(screen.queryByText('Applicant-suggested')).toBeNull();
  expect(screen.queryByText('Check eligibility')).toBeNull();
  expect(screen.getByText(/Possible coauthor overlap/)).toBeVisible();
  const dialog = screen.getByLabelText('Shared publications');
  dialog.showModal = jest.fn();
  fireEvent.click(screen.getByText(/Possible coauthor overlap/));
  expect(dialog.showModal).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText('Person 4', { selector: 'button' }));
  expect(screen.getAllByLabelText('Select Person 4')).toHaveLength(1);
  expect(screen.queryByText('Identity, conflicts and contact')).toBeNull();
  expect(screen.getByLabelText('Open paper Test paper')).toHaveAttribute('href', 'https://pubmed.ncbi.nlm.nih.gov/123/');
});

test('a reassigned suggestion never inherits cached identity, selection or ratings', async () => {
  const old = { ...CANDIDATE_A, candidateKey: 'suggestion:' + REQ_A, suggestionId: REQ_A,
    potentialReviewerId: REQ_A, isApplicantRecommended: true, enrichedProposalKey: 'proposal-a',
    applicantEnrichmentCacheVersion: APPLICANT_ENRICHMENT_CACHE_VERSION,
    applicantKnownReviewer: { status: 'known', name: 'Old reviewer' } };
  const current = { suggestionId: REQ_A, potentialReviewerId: REQ_B, name: 'New reviewer' };
  global.fetch = jest.fn(async url => url.includes('reviewer-roster?') ? rosterResponse([old])
    : response({ code: 'roster_review_required' }, false, 409));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"
      recommended={[current]} savedPool={[{ ...old, showScientificEvidence: true, pilotReviewer: true }]}/>
  </CandidateEvaluationContext.Provider>);
  const row = (await screen.findByText(/Reviewer changed\./)).closest('tr');
  expect(row).toHaveTextContent('New reviewer');
  expect(row).not.toHaveTextContent(CANDIDATE_A.name);
  expect(row.querySelector('input')).toBeNull();
  expect(screen.getByText('All 1')).toBeVisible();
  expect(screen.getByText('Saved 0')).toBeVisible();
});


test.each(['nested', 'absent', 'disagree'])('pilot saved pair with %s cached identity', async kind => {
  const current = { suggestionId: REQ_A, potentialReviewerId: REQ_B, name: 'Current reviewer' };
  const active = { ...CANDIDATE_A, candidateKey: 'suggestion:' + REQ_A, suggestionId: REQ_A,
    potentialReviewerId: kind === 'disagree' ? REQ_B : null, isApplicantRecommended: true,
    enrichedProposalKey: 'proposal-a', applicantEnrichmentCacheVersion: APPLICANT_ENRICHMENT_CACHE_VERSION,
    applicantKnownReviewer: { status: 'known', name: 'Cached reviewer',
      potentialReviewerId: kind === 'nested' ? REQ_B : kind === 'disagree' ? REQ_A : null } };
  global.fetch = jest.fn(async url => url.includes('reviewer-roster?') ? rosterResponse([active])
    : response({ code: 'roster_review_required' }, false, 409));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"
      recommended={[current]} savedPool={[{ ...current, showScientificEvidence: true, pilotReviewer: true }]}/>
  </CandidateEvaluationContext.Provider>);
  if (kind === 'disagree') await screen.findByText(/Reviewer changed\./);
  else await screen.findByText(CANDIDATE_A.name, { selector: 'button' });
  expect(screen.getByText(kind === 'disagree' ? /Reviewer changed\./ : 'Saved')).toBeVisible();
  expect(screen.getByText('All 1')).toBeVisible();
  expect(screen.queryByText('Save', { selector: 'td button' })).toBeNull();
});

test('pilot keeps confirmed namesakes distinct while respecting all explicit and opaque exclusions', () => {
  const old = { name: 'Lee Jones', openAlexId: 'A1' };
  const other = { ...old, openAlexId: 'A2' };
  const policy = discoveryExclusions([], [old.name], [], [old], []);
  expect(policy.excluded).toEqual([]);
  expect(policy.filter([old, other, { name: old.name }])).toEqual({
    kept: [other], removed: [old, { name: old.name }],
  });
  expect(discoveryExclusions([old.name], [old.name], [], [old], []).filter([other]).kept).toEqual([]);
  expect(discoveryExclusions([], [old.name, old.name], [], [old], []).filter([other]).kept).toEqual([]);
});

test('pilot renders reasons, complete contact and a single expansion without a rating grid', async () => {
  const reason = 'Studies protein evolution and the molecular mechanisms of degradation.';
  const rows = [{ ...CANDIDATE_A, source: 'claude_suggestion', reasoning: reason },
    { ...CANDIDATE_B, reasoning: 'Lookup returned status 422', emailSource: 'manual', addressTrustReceipt: null }];
  global.fetch = jest.fn(async () => rosterResponse(rows));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"/>
  </CandidateEvaluationContext.Provider>);
  const row = (await screen.findByText(reason)).closest('tr');
  expect(row.cells).toHaveLength(4);
  expect(row).not.toHaveTextContent('Suggested by Claude');
  expect(row).not.toHaveTextContent('claude_suggestion');
  expect(row).toHaveTextContent(CANDIDATE_A.email);
  expect(screen.queryByLabelText('Verified')).toBeNull();
  expect(screen.getByText(CANDIDATE_B.email).closest('tr')).not.toHaveTextContent('Verify address');
  expect(screen.queryByText(/422|Review specialties|Pending/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Dr Candidate A/ }));
  expect(screen.getByText(/Suggested by Claude/)).toBeVisible();
  expect(screen.getByText('Identity and contact')).toBeVisible();
  expect(screen.getAllByText(reason)).toHaveLength(1);
  expect(screen.queryByText('Identity and evidence')).toBeNull();
});

test('ordinary saved contact remains visible without any science record', async () => {
  global.fetch = jest.fn(async () => rosterResponse([]));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"
      savedPool={[{ name: 'Saved Example', email: 'saved@example.edu', suggestionId: REQ_A, potentialReviewerId: REQ_B }]}/>
  </CandidateEvaluationContext.Provider>);
  const row = (await screen.findByText('saved@example.edu')).closest('tr');
  expect(row).toHaveTextContent('Saved Example');
  expect(row).toHaveTextContent('Saved');
  expect(row).not.toHaveTextContent('Verified');
  expect(global.fetch.mock.calls.some(([url]) => url.includes('scientific-evidence'))).toBe(false);
});

test('twenty rows survive evidence failure and a saved rediscovery counts only once', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    ...candidate('Researcher ' + i, 'researcher' + i + '@example.edu'),
    potentialReviewerId: REQ_B.slice(0, -2) + String(i).padStart(2, '0'),
  }));
  const saved = { ...rows[0], suggestionId: REQ_A, selected: true };
  global.fetch = jest.fn(async url => url.includes('reviewer-roster?') ? rosterResponse(rows)
    : url.includes('find-fit') ? response({}, false, 503)
    : response({ evidenceVersion: 'v', works: [], suggestions: [], selected: false }));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"
      recommended={[{ name: rows[1].name, suggestionId: REQ_B, potentialReviewerId: rows[1].potentialReviewerId }]}
      savedPool={[saved]}/>
  </CandidateEvaluationContext.Provider>);
  expect(await screen.findByText(/Some evidence checks need refreshing/)).toBeVisible();
  expect(await screen.findByText('All 20')).toBeVisible();
  expect(screen.getAllByRole('row')).toHaveLength(21);
  fireEvent.click(screen.getByText('Saved 1'));
  expect(screen.getByText('researcher0@example.edu')).toBeVisible();
  expect(screen.queryByText('researcher1@example.edu')).toBeNull();
});

test.each([
  ['Add email', { email: null, emailSource: null }],
  ['Resolve conflict', { addressConflictPending: true }],

])('pilot shows one actionable %s and no duplicate status beside Save', async (action, fields) => {
  const item = { ...CANDIDATE_A, ...fields, addressTrustReceipt: null };
  global.fetch = jest.fn(async () => rosterResponse([item]));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"/>
  </CandidateEvaluationContext.Provider>);
  const row = (await screen.findByText(item.name, { selector: 'button' })).closest('tr');
  expect(row.cells[2].querySelectorAll('button')).toHaveLength(1);
  expect(row.cells[2]).toHaveTextContent(action);
  expect(row.cells[3].textContent).toMatch(/^(Save|Saved)?$/);
  if (fields.addressConflictPending) expect(row).not.toHaveTextContent(item.email);
  fireEvent.click(row.cells[2].querySelector('button'));
  expect(screen.getByText('Identity and contact')).toBeVisible();
});

test('Claude opens a discussion and only the latest brief is approved', async () => {
  for (const draft of ['Seek ecologists.', 'Include evolution.']) {
    readSseStream.mockImplementationOnce(async (_res, onEvent) => {
      onEvent({ event: 'result', data: { draft, message: 'What about mechanism?', revision: 'current' } });
    });
  }
  global.fetch = jest.fn(async url => url.includes('view=run') ? response({ run: null })
    : url.includes('reviewer-roster?') ? rosterResponse([CANDIDATE_A]) : response({}));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"/>
  </CandidateEvaluationContext.Provider>);
  await screen.findByText('Seek ecologists.');
  expect(screen.queryByText('Use draft')).toBeNull();
  const approve = screen.getByRole('button', { name: 'Approve and search' });
  expect(approve).toBeEnabled();
  const input = screen.getByLabelText('Reply to Claude');
  fireEvent.change(input, { target: { value: 'Favor mechanism' } });
  expect(approve).toBeDisabled();
  fireEvent.keyDown(input, { key: 'Enter' });
  await screen.findByText('Include evolution.');
  const calls = global.fetch.mock.calls.filter(([url]) => url.endsWith('/analyze')).map(([, opts]) => JSON.parse(opts.body));
  expect(calls).toHaveLength(2);
  expect(calls[1]).toMatchObject({ feedback: 'Favor mechanism', additionalNotes: 'Seek ecologists.', briefRevision: 'current' });
  const approvals = () => global.fetch.mock.calls.filter(([url, opts]) => url.endsWith('reviewer-roster') && opts.method === 'POST');
  expect(approvals()).toHaveLength(0);
  await waitFor(() => expect(approve).toBeEnabled());
  fireEvent.click(approve);
  expect(JSON.parse(approvals()[0][1].body)).toMatchObject({ action: 'approveSearch', brief: 'Include evolution.', briefRevision: 'current' });
  expect(approvals()[0][1].body).not.toContain('Favor mechanism');
});

test('a failed chat reply keeps the previous brief and unsent guidance for retry', async () => {
  readSseStream.mockImplementationOnce(async (_, emit) => {
    emit({ event: 'result', data: { draft: 'Seek ecologists.', message: 'What else?', revision: 'current' } });
  }).mockImplementationOnce(async (_, emit) => {
    emit({ event: 'error', data: { message: 'Please try again.' } });
  });
  global.fetch = jest.fn(async url => url.includes('view=run') ? response({ run: null }) : rosterResponse([]));
  render(<CandidateEvaluationContext.Provider value={true}>
    <ReviewerSearchSection pilot requestId={REQ_A} blobUrl="blob-a" proposalKey="proposal-a"/>
  </CandidateEvaluationContext.Provider>);
  const input = await screen.findByLabelText('Reply to Claude');
  fireEvent.change(input, { target: { value: 'Include physiology.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send reply' }));
  expect(await screen.findByText('Please try again.')).toBeVisible();
  expect(screen.getByText('Seek ecologists.')).toBeVisible();
  expect(input).toHaveValue('Include physiology.');
  expect(screen.getByRole('button', { name: 'Approve and search' })).toBeDisabled();
});
