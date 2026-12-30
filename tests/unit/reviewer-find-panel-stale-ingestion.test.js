/**
 * @jest-environment jsdom
 */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('../../shared/components/Layout', () => ({
  Card: ({ children }) => <div>{children}</div>,
}));
jest.mock('../../shared/components/reviewers/ReviewerSearchSection', () => function SearchStub({
  recommended,
  ingestError,
  proposalKey,
  blobUrl,
}) {
  return (
    <div
      data-testid="search"
      data-recommended={JSON.stringify(recommended || [])}
      data-error={ingestError || ''}
      data-proposal-key={proposalKey || ''}
      data-blob-url={blobUrl || ''}
    />
  );
});

import ReviewerFindPanel from '../../shared/components/reviewers/ReviewerFindPanel';

const REQ_A = 'aaaaaaaa-1111-1111-1111-111111111111';
const REQ_B = 'bbbbbbbb-2222-2222-2222-222222222222';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function response(data, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    json: async () => data,
  };
}

function renderedRecommendations() {
  return JSON.parse(screen.getByTestId('search').getAttribute('data-recommended'));
}

function proposalBinding() {
  const search = screen.getByTestId('search');
  return {
    proposalKey: search.getAttribute('data-proposal-key'),
    blobUrl: search.getAttribute('data-blob-url'),
  };
}

afterEach(() => {
  jest.clearAllMocks();
});

test('late successful ingestion for request A cannot overwrite request B', async () => {
  const ingestA = deferred();
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      if (target.includes(REQ_A)) return ingestA.promise;
      return Promise.resolve(response({
        success: true,
        recommended: [{ suggestionId: 's-b', name: 'Reviewer B' }],
        slotsPopulated: 1,
      }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      return Promise.resolve(response({ success: true, blobUrl: null, allFiles: [] }));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  const { rerender } = render(<ReviewerFindPanel requestId={REQ_A} />);
  await act(async () => {
    rerender(<ReviewerFindPanel requestId={REQ_B} />);
  });
  await waitFor(() => expect(renderedRecommendations()).toEqual([
    { suggestionId: 's-b', name: 'Reviewer B' },
  ]));

  await act(async () => {
    ingestA.resolve(response({
      success: true,
      recommended: [{ suggestionId: 's-a', name: 'Reviewer A' }],
      slotsPopulated: 1,
    }));
    await ingestA.promise;
  });

  expect(renderedRecommendations()).toEqual([
    { suggestionId: 's-b', name: 'Reviewer B' },
  ]);
});

test('late failed ingestion for request A cannot paint an error onto request B', async () => {
  const ingestA = deferred();
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      if (target.includes(REQ_A)) return ingestA.promise;
      return Promise.resolve(response({
        success: true,
        recommended: [{ suggestionId: 's-b', name: 'Reviewer B' }],
        slotsPopulated: 1,
      }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      return Promise.resolve(response({ success: true, blobUrl: null, allFiles: [] }));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  const { rerender } = render(<ReviewerFindPanel requestId={REQ_A} />);
  await act(async () => {
    rerender(<ReviewerFindPanel requestId={REQ_B} />);
  });
  await waitFor(() => expect(renderedRecommendations()).toHaveLength(1));

  await act(async () => {
    ingestA.reject(new Error('request A failed'));
    await ingestA.promise.catch(() => {});
  });

  expect(screen.getByTestId('search')).toHaveAttribute('data-error', '');
  expect(renderedRecommendations()[0].suggestionId).toBe('s-b');
});

test('a validated proposal override from navigation state is replayed on initial load', async () => {
  const fileKey = 'akoya_request::REQ/Phase I::ProjectDescription.pdf';
  global.fetch = jest.fn((url, options = {}) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      return Promise.resolve(response({ success: true, recommended: [], slotsPopulated: 0 }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      return Promise.resolve(response({
        success: true,
        blobUrl: 'https://blob.example/project-description.pdf',
        filename: 'ProjectDescription.pdf',
        picked: fileKey,
        allFiles: [],
      }));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  render(<ReviewerFindPanel requestId={REQ_A} proposalFileKey={fileKey} />);

  await waitFor(() => expect(proposalBinding()).toEqual({
    proposalKey: fileKey,
    blobUrl: 'https://blob.example/project-description.pdf',
  }));
  const loadCall = global.fetch.mock.calls.find(([url]) => url === '/api/reviewer-finder/load-proposal');
  expect(JSON.parse(loadCall[1].body)).toEqual({ requestId: REQ_A, fileKey });
  expect(screen.getByText(/Selected proposal:/i)).toHaveTextContent('ProjectDescription.pdf');
});

test('an automatically loaded proposal takes no line on the page', async () => {
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      return Promise.resolve(response({ success: true, recommended: [], slotsPopulated: 0 }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      return Promise.resolve(response({
        success: true, blobUrl: 'https://blob.example/auto.pdf', filename: 'AutoLoaded.pdf', picked: 'k', allFiles: [],
      }));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  render(<ReviewerFindPanel requestId={REQ_A} />);

  await waitFor(() => expect(proposalBinding()).toEqual({ proposalKey: 'k', blobUrl: 'https://blob.example/auto.pdf' }));
  expect(screen.queryByText(/AutoLoaded\.pdf/)).toBeNull();
  expect(screen.queryByText(/Loading the request/)).toBeNull();
});

test('a failed automatic load explains itself and offers no file picker', async () => {
  let proposalLoads = 0;
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      return Promise.resolve(response({ success: true, recommended: [], slotsPopulated: 0 }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      proposalLoads += 1;
      return Promise.resolve(response(
        { error: 'Multiple active Narrative-Bibliography documents were found for request 1.', allFiles: [{ library: 'l', folder: 'f', name: 'Other.pdf' }] },
        { ok: false, status: 409 },
      ));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  render(<ReviewerFindPanel requestId={REQ_A} />);

  const warning = await screen.findByTestId('proposal-load-failed');
  expect(warning).toHaveTextContent('Multiple active Narrative-Bibliography documents were found for request 1. Correct the file in SharePoint, then retry.');
  expect(screen.queryByRole('combobox')).toBeNull();
  expect(screen.queryByText(/Other\.pdf/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(proposalLoads).toBe(2));
});

test('a server failure on the proposal load does not send staff to SharePoint', async () => {
  global.fetch = jest.fn((url) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      return Promise.resolve(response({ success: true, recommended: [], slotsPopulated: 0 }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      return Promise.resolve(response({ error: 'SharePoint did not answer.' }, { ok: false, status: 502 }));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  render(<ReviewerFindPanel requestId={REQ_A} />);

  const warning = await screen.findByTestId('proposal-load-failed');
  expect(warning).toHaveTextContent('SharePoint did not answer.');
  expect(warning).not.toHaveTextContent('Correct the file');
});

test('late proposal success for request A cannot overwrite request B', async () => {
  const proposalA = deferred();
  global.fetch = jest.fn((url, options = {}) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      return Promise.resolve(response({ success: true, recommended: [], slotsPopulated: 0 }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      const body = JSON.parse(options.body);
      if (body.requestId === REQ_A) return proposalA.promise;
      return Promise.resolve(response({
        success: true,
        blobUrl: 'blob-b',
        picked: 'key-b',
        filename: 'Proposal B.pdf',
        allFiles: [],
      }));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  const { rerender } = render(<ReviewerFindPanel requestId={REQ_A} />);
  rerender(<ReviewerFindPanel requestId={REQ_B} />);
  await waitFor(() => expect(proposalBinding()).toEqual({ proposalKey: 'key-b', blobUrl: 'blob-b' }));

  await act(async () => {
    proposalA.resolve(response({
      success: true,
      blobUrl: 'blob-a',
      picked: 'key-a',
      filename: 'Proposal A.pdf',
      allFiles: [],
    }));
    await proposalA.promise;
  });

  expect(proposalBinding()).toEqual({ proposalKey: 'key-b', blobUrl: 'blob-b' });
});

test('late proposal failure for request A cannot replace request B with an error', async () => {
  const proposalA = deferred();
  global.fetch = jest.fn((url, options = {}) => {
    const target = String(url);
    if (target.includes('/api/workbench/applicant-reviewers')) {
      return Promise.resolve(response({ success: true, recommended: [], slotsPopulated: 0 }));
    }
    if (target === '/api/reviewer-finder/load-proposal') {
      const body = JSON.parse(options.body);
      if (body.requestId === REQ_A) return proposalA.promise;
      return Promise.resolve(response({
        success: true,
        blobUrl: 'blob-b',
        picked: 'key-b',
        filename: 'Proposal B.pdf',
        allFiles: [],
      }));
    }
    throw new Error(`Unexpected fetch ${target}`);
  });

  const { rerender } = render(<ReviewerFindPanel requestId={REQ_A} />);
  rerender(<ReviewerFindPanel requestId={REQ_B} />);
  await waitFor(() => expect(proposalBinding()).toEqual({ proposalKey: 'key-b', blobUrl: 'blob-b' }));

  await act(async () => {
    proposalA.reject(new Error('request A proposal failed'));
    await proposalA.promise.catch(() => {});
  });

  expect(proposalBinding()).toEqual({ proposalKey: 'key-b', blobUrl: 'blob-b' });
  expect(screen.queryByText('request A proposal failed')).not.toBeInTheDocument();
});
