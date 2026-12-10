/**
 * PD Notes are staff only (D92, docs/plans/J27_PD_NOTES_PLAN_2026-12-09.md).
 * The Executor is the one unprojected akoya_request read
 * (lib/dataverse/adapters/grant-request.js header; lib/services/execute-prompt.js
 * `getById(requestId)`), so once wmkf_pdnotes exists its row carries the notes.
 * A prompt that does not declare the column must send nothing of them to the
 * model or to the run's audit row.
 */
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('@vercel/postgres', () => ({ sql: jest.fn() }));
jest.mock('../../pages/api/auth/[...nextauth]', () => ({ authOptions: {} }));
jest.mock('../../lib/services/dynamics-context', () => ({ bypassDynamicsRestrictions: jest.fn((_tag, fn) => fn()) }));

const mockGrantRequestGetById = jest.fn();
jest.mock('../../lib/dataverse/adapters/grant-request.js', () => ({ getById: (...args) => mockGrantRequestGetById(...args) }));
jest.mock('../../lib/services/model-resolver', () => ({
  resolveModel: (v) => v || null,
  resolveModelWithCapabilities: (v) => {
    const { requestCapabilitiesForModel } = require('../../lib/services/model-capabilities');
    const model = v || null;
    return { rawModel: model, model, resolvedId: model, isTier: false, capabilities: requestCapabilitiesForModel(model) };
  },
  loadAvailableModels: jest.fn(() => Promise.resolve([])),
}));

const SECRET = 'PDNOTES-CANARY-7f3a9c';
const sent = [];
const originalFetch = global.fetch;
global.fetch = jest.fn(async (url, init) => {
  sent.push(String(init?.body || ''));
  return {
    ok: true, status: 200, text: async () => '',
    json: async () => ({ content: [{ type: 'text', text: 'A summary that is long enough to count.' }], usage: { input_tokens: 1, output_tokens: 1 }, model: 'claude-test', stop_reason: 'end_turn' }),
  };
});

let PROMPT_ROW = null;
const written = [];
jest.mock('../../lib/services/dynamics-service', () => ({
  DynamicsService: {
    queryRecords: jest.fn(async () => ({ records: [PROMPT_ROW] })),
    getRecord: jest.fn(async () => null),
    createRecord: jest.fn(async (_set, payload) => { written.push(JSON.stringify(payload)); return 'audit-row-id'; }),
    updateRecord: jest.fn(async (_set, _id, payload) => { written.push(JSON.stringify(payload)); return {}; }),
  },
}));

import { executePrompt } from '../../lib/services/execute-prompt';

afterAll(() => { global.fetch = originalFetch; });

test('a full request row carrying PD Notes sends none of them to the model or the audit row', async () => {
  process.env.CLAUDE_API_KEY = 'sk-ant-test';
  PROMPT_ROW = {
    wmkf_ai_promptid: 'prompt-1', wmkf_ai_promptname: 'phase-i.summary', wmkf_promptversion: '1.0',
    wmkf_ai_systemprompt: 'SYS', wmkf_ai_promptbody: 'TITLE: {{title}}',
    wmkf_ai_promptvariables: JSON.stringify({ variables: [{ name: 'title', source: { kind: 'dynamics', field: 'akoya_title' }, required: true }] }),
    wmkf_ai_promptoutputschema: JSON.stringify({ outputs: [{ name: 'summary', type: 'string', target: { kind: 'none' } }], parseMode: 'raw', rawOutputRetention: 'full' }),
    wmkf_ai_model: 'claude-sonnet-4-6', wmkf_ai_maxtokens: 1024, wmkf_ai_temperature: 0.1,
  };
  mockGrantRequestGetById.mockResolvedValue({
    akoya_requestid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', akoya_requestnum: '1003544', akoya_title: 'A proposal title',
    wmkf_pdnotes: `<p>${SECRET}</p>`,
  });
  await executePrompt({ promptName: 'phase-i.summary', requestId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', runSource: 'Vercel Test' });
  expect(mockGrantRequestGetById).toHaveBeenCalledWith('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.join('\n')).toContain('A proposal title');
  expect(sent.join('\n')).not.toContain(SECRET);
  expect(written.length).toBeGreaterThan(0);
  expect(written.join('\n')).not.toContain(SECRET);
});
