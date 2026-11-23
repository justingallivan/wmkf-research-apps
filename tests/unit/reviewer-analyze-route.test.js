/**
 * @jest-environment node
 */

jest.mock('../../lib/utils/auth', () => ({
  requireAppAccess: jest.fn(async () => ({ profileId: 'P1' })),
}));
jest.mock('../../shared/api/middleware/rateLimiter', () => ({
  nextRateLimiter: () => async () => true,
}));
jest.mock('../../lib/services/model-override-loader', () => ({
  loadModelOverrides: jest.fn(async () => ({})),
}));
jest.mock('../../lib/services/reviewer-time-budget', () => ({
  getReviewerTimeBudgetSeconds: jest.fn(async () => 120),
}));
jest.mock('../../lib/services/claude-reviewer-service', () => ({
  ClaudeReviewerService: {
    analyzeProposal: jest.fn(),
  },
}));
jest.mock('../../lib/services/reviewer-request-context', () => ({
  loadReviewerRequestContext: jest.fn(async () => ({
    title: 'Dataverse Title',
    programArea: 'Science and Engineering Research',
    principalInvestigator: 'Dr. PI',
    proposalAuthors: 'Dr. PI',
    coInvestigators: 'None',
    coInvestigatorCount: '0',
    authorInstitution: 'Applicant University',
    abstract: 'Dataverse abstract',
  })),
}));
jest.mock('@vercel/blob', () => ({
  put: jest.fn(),
}));

jest.mock('../../lib/utils/public-blob-fetch', () => ({ fetchPublicBlob: jest.fn() }));
const { fetchPublicBlob } = require('../../lib/utils/public-blob-fetch');
const { PDFDocument } = require('pdf-lib');
const { buildNarrativeBibliographyPdf } = require('../../lib/services/test-requests/narrative-bibliography');
const { ClaudeReviewerService } = require('../../lib/services/claude-reviewer-service');
const { loadReviewerRequestContext } = require('../../lib/services/reviewer-request-context');

function mockRes() {
  const res = {};
  res.statusCode = 200;
  res.headers = {};
  res.status = jest.fn((code) => { res.statusCode = code; return res; });
  res.json = jest.fn((body) => { res.body = body; return res; });
  res.setHeader = jest.fn((key, value) => { res.headers[key] = value; });
  res.write = jest.fn();
  res.end = jest.fn();
  return res;
}

describe('/api/reviewer-finder/analyze', () => {
  let handler;
  const oldApiKey = process.env.CLAUDE_API_KEY;
  const REQUEST_ID = '11111111-1111-1111-1111-111111111111';

  beforeAll(() => {
    handler = require('../../pages/api/reviewer-finder/analyze').default;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.CLAUDE_API_KEY = 'sk-ant-test';
  });

  afterAll(() => {
    process.env.CLAUDE_API_KEY = oldApiKey;
  });

  test('reads the body and last reference from a Factory-built J27 PDF before initial Find analysis', async () => {
    async function textPdf(lines) {
      const pdf = await PDFDocument.create();
      for (const line of lines) pdf.addPage().drawText(line);
      return Buffer.from(await pdf.save());
    }
    const body = 'Synthetic research proposal: detect faint signals using interferometry and independently calibrate the reference channel.';
    const lastReference = 'Final synthetic citation: Reference Channel Calibration, 2025.';
    const { buffer } = await buildNarrativeBibliographyPdf(await textPdf([body]), await textPdf(['References', lastReference]));
    fetchPublicBlob.mockResolvedValue(new Response(buffer, { headers: { 'Content-Type': 'application/pdf' } }));
    ClaudeReviewerService.analyzeProposal.mockResolvedValue({ success: true, reviewerSuggestions: [] });
    const res = mockRes();
    await handler({ method: 'POST', body: { requestId: REQUEST_ID, blobUrl: 'https://example.test/combined.pdf' } }, res);
    expect(ClaudeReviewerService.analyzeProposal).toHaveBeenCalledTimes(1);
    const [text] = ClaudeReviewerService.analyzeProposal.mock.calls[0];
    expect(text).toContain(body);
    expect(text.indexOf(lastReference)).toBeGreaterThan(text.indexOf(body));
    expect(res.write.mock.calls.flat().join('')).toContain('event: result');
  });

  test('analysis_invalid emits retryable error SSE and no result frame', async () => {
    ClaudeReviewerService.analyzeProposal.mockResolvedValue({
      success: false,
      status: 'analysis_invalid',
      validation: {
        valid: false,
        issues: [{ code: 'below_suggestion_floor', message: 'Too few suggestions', severity: 'error' }],
      },
      attempt: 2,
      maxTokens: 4096,
      stopReason: 'end_turn',
      usedFallback: false,
      model: 'claude-test',
    });

    const req = {
      method: 'POST',
      body: {
        requestId: REQUEST_ID,
        proposalText: 'This proposal has enough text for analysis. '.repeat(10),
        reviewerCount: 6,
      },
    };
    const res = mockRes();

    await handler(req, res);

    const stream = res.write.mock.calls.map(call => call[0]).join('');
    expect(stream).toContain('event: error\n');
    expect(stream).toContain('"status":"analysis_invalid"');
    expect(stream).toContain('"retryable":true');
    expect(stream).not.toContain('event: result\n');
    expect(stream).not.toContain('event: complete\n');
    expect(loadReviewerRequestContext).toHaveBeenCalledWith(REQUEST_ID);
  });

  test('analysis_refused emits a non-retryable typed error SSE', async () => {
    ClaudeReviewerService.analyzeProposal.mockResolvedValue({
      success: false,
      status: 'analysis_refused',
      attempt: 1,
      stopReason: 'refusal',
      usedFallback: false,
      model: 'claude-test',
    });

    const req = {
      method: 'POST',
      body: {
        requestId: REQUEST_ID,
        proposalText: 'This proposal has enough text for analysis. '.repeat(10),
        reviewerCount: 6,
      },
    };
    const res = mockRes();

    await handler(req, res);

    const stream = res.write.mock.calls.map(call => call[0]).join('');
    expect(stream).toContain('event: error\n');
    expect(stream).toContain('"status":"analysis_refused"');
    expect(stream).toContain('"retryable":false');
    expect(stream).not.toContain('event: result\n');
    expect(stream).not.toContain('event: complete\n');
  });

  test('missing requestId emits an SSE error without calling Claude', async () => {
    const req = {
      method: 'POST',
      body: {
        proposalText: 'This proposal has enough text for analysis. '.repeat(10),
        reviewerCount: 6,
      },
    };
    const res = mockRes();

    await handler(req, res);

    const stream = res.write.mock.calls.map(call => call[0]).join('');
    expect(stream).toContain('event: error\n');
    expect(stream).toContain('requestId is required for reviewer analysis');
    expect(ClaudeReviewerService.analyzeProposal).not.toHaveBeenCalled();
    expect(loadReviewerRequestContext).not.toHaveBeenCalled();
  });
});
