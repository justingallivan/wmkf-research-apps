/** @jest-environment jsdom */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import PromptTemplatesSection from '../../shared/components/admin/PromptTemplatesSection';
import { ADMIN_PROMPT_CATALOG } from '../../shared/config/adminPromptCatalog';

jest.mock('../../shared/components/admin/DataverseFieldInfoButton', () => function FieldInfo() {
  return <span data-testid="field-info" />;
});
let mockDndHandlers;
jest.mock('@hello-pangea/dnd', () => ({
  DragDropContext: ({ children, ...handlers }) => { mockDndHandlers = handlers; return children; },
  Droppable: ({ children }) => children({ innerRef: () => {}, droppableProps: {}, placeholder: null }),
  Draggable: ({ children, draggableId }) => children({ innerRef: () => {}, draggableProps: { 'data-drag-id': draggableId }, dragHandleProps: { tabIndex: 0, role: 'button' } }, { isDragging: false, isDropAnimating: false }),
}));

const response = data => ({ ok: true, status: 200, json: async () => data });
const prompt = (name, hasCurrent = true) => ({
  id: name, name, hasCurrent, version: 1, body: 'Original prompt body.',
  systemPrompt: '', outputSchema: '', model: 'claude-sonnet-4-5', maxTokens: 1024,
});

function serve(prompts) {
  global.fetch = jest.fn(async url => {
    if (url === '/api/admin/prompts') return response({ prompts });
    if (url === '/api/admin/models') return response({
      tiers: [], availableModels: [{ id: 'claude-sonnet-4-5', display_name: 'Sonnet' }],
      modelStatuses: { 'claude-sonnet-4-5': { ok: true, capability: { maxOutputTokens: 64000 } } },
    });
    if (url === '/api/admin/executor-budgets') return response({ budgets: {} });
    if (url.startsWith('/api/admin/prompts/')) return response({ status: 'completed', targetVersion: 2 });
    throw new Error(`Unexpected URL: ${url}`);
  });
}

async function renderOpenWorkflows() {
  render(<PromptTemplatesSection />);
  await screen.findByLabelText('Search prompts');
  for (const summary of document.querySelectorAll('details > summary')) {
    if (!summary.textContent.startsWith('Legacy app prompts')) fireEvent.click(summary);
  }
}

test('shows an audited title, explanation, Used by label and technical key together', async () => {
  serve([prompt('executor.echo-parity')]);
  await renderOpenWorkflows();
  const card = await screen.findByRole('article', { name: 'Executor echo and cache diagnostic' });
  expect(within(card).getByRole('heading', { level: 3 })).toHaveTextContent('Executor echo and cache diagnostic');
  expect(within(card).getByText(/Copies a request number and supplied test text/)).toBeInTheDocument();
  expect(within(card).getByText('Used by:').parentElement).toHaveTextContent('Developer smoke tests.');
  expect(within(card).getByText('Developer diagnostic')).toBeInTheDocument();
  expect(within(card).getByText('executor.echo-parity').tagName).toBe('CODE');
});

test('shows and searches caller-saved table/field destinations without running the prompt', async () => {
  serve([prompt('grantee-title.generate'), prompt('expense-reporter.extract-image')]);
  await renderOpenWorkflows();
  const card = screen.getByRole('article', { name: 'Board Summary project objective' });
  expect(within(card).getByText('Writes to:').parentElement).toHaveTextContent('Power Automate intake review');
  expect(within(card).getByText('akoya_request.wmkf_wmkfprojectdescription')).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Search prompts'), { target: { value: 'wmkf_wmkfprojectdescription' } });
  expect(card).toBeVisible();
  expect(screen.getByText('expense-reporter.extract-image').closest('article')).not.toBeVisible();
  expect(global.fetch.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
});

test('shows declared writeback for an uncataloged prompt while leaving its external caller unknown', async () => {
  serve([{ ...prompt('external.new-flow'), outputSchema: JSON.stringify({ outputs: [{ target: { kind: 'akoya_request', field: 'wmkf_newfield' } }] }) }]);
  await renderOpenWorkflows();
  const card = screen.getByText('external.new-flow').closest('article');
  expect(within(card).getByText('akoya_request.wmkf_newfield')).toBeInTheDocument();
  expect(within(card).getByText(/Caller-managed destination is not documented/)).toBeInTheDocument();
});

test('keeps application use, stored reference and live publication state separate', async () => {
  serve([prompt('review-synthesis.generate'), prompt('phase-ii.qa'), prompt('phase-i.checkin', false)]);
  await renderOpenWorkflows();
  const active = await screen.findByRole('article', { name: 'Synthesize submitted human peer reviews' });
  expect(within(active).getByText('Application caller')).toBeInTheDocument();
  expect(within(active).getByText(/submitted reviewers’ ratings/)).toBeInTheDocument();
  const reference = screen.getByRole('article', { name: 'Legacy Phase II proposal Q&A' });
  expect(within(reference).getByText('Stored reference')).toBeInTheDocument();
  expect(within(reference).getByText(/current version/)).toHaveTextContent('v1');
  expect(within(reference).getByRole('button', { name: 'Edit & publish' })).toBeEnabled();
  const draft = screen.getByRole('article', { name: 'Phase I application and budget checks' });
  expect(within(draft).getByText('No application caller')).toBeInTheDocument();
  expect(within(draft).getByText('draft — no published version')).toBeInTheDocument();
  expect(within(draft).getByRole('button', { name: 'Review & publish' })).toBeEnabled();
});

test('a draft with no version number offers Publish v1', async () => {
  serve([{ ...prompt('connor.budget-check', false), version: null, model: null, maxTokens: null }]);
  await renderOpenWorkflows();
  const card = await screen.findByRole('article', { name: 'Description not cataloged' });
  fireEvent.click(within(card).getByRole('button', { name: 'Review & publish' }));
  expect(within(card).getByRole('button', { name: 'Publish v1' })).toBeEnabled();
  expect(within(card).getByRole('button', { name: 'Reset' })).toBeDisabled();
});

test('a draft-only prompt can be published unchanged as its first version', async () => {
  serve([prompt('phase-i.checkin', false)]);
  await renderOpenWorkflows();
  const draft = await screen.findByRole('article', { name: 'Phase I application and budget checks' });
  fireEvent.click(within(draft).getByRole('button', { name: 'Review & publish' }));
  expect(within(draft).getByText(/no published version yet/)).toBeInTheDocument();
  const publish = within(draft).getByRole('button', { name: 'Publish v2' });
  expect(publish).toBeEnabled();
  fireEvent.click(publish);
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith(
    '/api/admin/prompts/phase-i.checkin',
    expect.objectContaining({ method: 'PUT' }),
  ));
});

test.each(['new.prompt', 'constructor', '__proto__'])('keeps an uncataloged name %s visible', async name => {
  serve([prompt(name)]);
  await renderOpenWorkflows();
  const card = await screen.findByRole('article', { name: 'Description not cataloged' });
  expect(within(card).getByText(name)).toBeInTheDocument();
  expect(within(card).getByText('Not cataloged')).toBeInTheDocument();
  expect(within(card).getByRole('button', { name: 'Edit & publish' })).toBeEnabled();
  if (name === 'new.prompt') {
    fireEvent.click(within(card).getByRole('button', { name: 'Edit & publish' }));
    expect(within(card).getByRole('button', { name: 'Publish v2' })).toBeDisabled();
  }
});

test('publishing a descriptively titled prompt still addresses its original technical key', async () => {
  serve([prompt('executor.echo-parity')]);
  await renderOpenWorkflows();
  fireEvent.click(await screen.findByRole('button', { name: 'Edit & publish' }));
  fireEvent.change(screen.getByRole('textbox', { name: /^Prompt body/ }), { target: { value: 'Updated prompt body.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Publish v2' }));
  await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/admin/prompts/executor.echo-parity', expect.objectContaining({ method: 'PUT' })));
  const [, options] = global.fetch.mock.calls.find(([, opts]) => opts?.method === 'PUT');
  expect(JSON.parse(options.body)).toMatchObject({ body: 'Updated prompt body.', expectedVersion: 1 });
  expect(JSON.parse(options.body)).not.toHaveProperty('title');
});


test('collapses only audited stored references and preserves their drafts when toggled', async () => {
  serve([
    prompt('phase-ii.qa'), prompt('phase-ii.summarize'), prompt('phase-ii.refine'), prompt('phase-ii.extract-structured'),
    prompt('review-synthesis.generate'), prompt('executor.echo-parity'), prompt('phase-i.checkin', false), prompt('phase-ii.new-prompt'),
  ]);
  await renderOpenWorkflows();
  const summary = await screen.findByText('Preserved capabilities (5)');
  const disclosure = summary.closest('details');
  fireEvent.click(summary);
  expect(disclosure).not.toHaveAttribute('open');
  expect(screen.getByRole('article', { name: 'Legacy Phase II proposal Q&A' })).not.toBeVisible();
  expect(screen.getByRole('article', { name: 'Synthesize submitted human peer reviews' })).toBeVisible();
  expect(screen.getByRole('article', { name: 'Executor echo and cache diagnostic' })).toBeVisible();
  expect(screen.getByRole('article', { name: 'Phase I application and budget checks' })).not.toBeVisible();
  expect(screen.getByText('phase-ii.new-prompt')).toBeVisible();

  fireEvent.click(summary);
  expect(disclosure).toHaveAttribute('open');
  expect(within(disclosure).getAllByRole('article')).toHaveLength(5);
  const reference = screen.getByRole('article', { name: 'Legacy Phase II proposal Q&A' });
  expect(reference).toBeVisible();
  expect(within(reference).getByText('phase-ii.qa')).toBeVisible();
  fireEvent.click(within(reference).getByRole('button', { name: 'Edit & publish' }));
  fireEvent.change(within(reference).getByRole('textbox', { name: /^Prompt body/ }), { target: { value: 'Unsaved reference draft.' } });
  fireEvent.click(summary);
  expect(reference).not.toBeVisible();
  fireEvent.click(summary);
  expect(within(reference).getByRole('textbox', { name: /^Prompt body/ })).toHaveValue('Unsaved reference draft.');
});

test('omits an empty legacy-reference group', async () => {
  serve([prompt('executor.echo-parity')]);
  await renderOpenWorkflows();
  await screen.findByText('executor.echo-parity');
  expect(screen.queryByText(/Legacy app prompts — stored reference/)).not.toBeInTheDocument();
});

test.each([
  ['ECHO-PAR', 'Executor echo and cache diagnostic'],
  ['receipt text', 'Extract expenses from receipt text'],
  ['cache use', 'Executor echo and cache diagnostic'],
  ['Awardee', 'Rewrite the grantee abstract in Foundation style'],
])('searches technical keys, titles, explanations and Used by without case sensitivity: %s', async (query, title) => {
  serve([prompt('executor.echo-parity'), prompt('expense-reporter.extract-document'), prompt('grantee-abstract.generate')]);
  await renderOpenWorkflows();
  fireEvent.change(await screen.findByLabelText('Search prompts'), { target: { value: query } });
  expect(screen.getByRole('article', { name: title })).toBeVisible();
  expect(screen.getByText('1 of 3 prompts')).toBeInTheDocument();
  const visibleCards = screen.getAllByRole('article').filter(card => !card.closest('[hidden]'));
  expect(visibleCards).toHaveLength(1);
});

test('search reveals matching legacy references and clearing restores the collapsed group', async () => {
  serve([prompt('executor.echo-parity'), prompt('phase-ii.qa'), prompt('phase-ii.refine')]);
  await renderOpenWorkflows();
  const input = await screen.findByLabelText('Search prompts');
  fireEvent.change(input, { target: { value: '  LEGACY   Q&A ' } });
  const summary = screen.getByText('Preserved capabilities (1)');
  expect(summary.closest('details')).toHaveAttribute('open');
  expect(screen.getByRole('article', { name: 'Legacy Phase II proposal Q&A' })).toBeVisible();
  expect(screen.getByText('phase-ii.refine')).not.toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  expect(input).toHaveValue('');
  expect(screen.getByText('3 of 3 prompts')).toBeInTheDocument();
  expect(summary.closest('details')).not.toHaveAttribute('open');
});

test('search preserves an unsaved editor and shows an actionable empty result', async () => {
  serve([prompt('executor.echo-parity'), prompt('new.prompt')]);
  await renderOpenWorkflows();
  const input = await screen.findByLabelText('Search prompts');
  const card = screen.getByRole('article', { name: 'Executor echo and cache diagnostic' });
  fireEvent.click(within(card).getByRole('button', { name: 'Edit & publish' }));
  fireEvent.change(within(card).getByRole('textbox', { name: /^Prompt body/ }), { target: { value: 'Keep this unsaved draft.' } });
  fireEvent.change(input, { target: { value: 'no-such-prompt' } });
  expect(screen.getByText('No prompts match your search.')).toBeVisible();
  expect(card).not.toBeVisible();
  expect(screen.getByText('0 of 2 prompts')).toBeInTheDocument();
  fireEvent.change(input, { target: { value: 'new.prompt' } });
  expect(screen.getByText('new.prompt')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
  fireEvent.click(screen.getByText('Diagnostics and drafts (1)'));
  expect(within(card).getByRole('textbox', { name: /^Prompt body/ })).toHaveValue('Keep this unsaved draft.');
  expect(global.fetch.mock.calls.every(([, options]) => options?.method !== 'PUT')).toBe(true);
});


test('shows workflow counts in collapsed sections, including Pre-flight, with distinct review subgroups', async () => {
  serve([
    prompt('phase-i.summary'), prompt('initial-assessment.generate'), prompt('pre-site-visit.proposal-core.generate'), prompt('field-primer.generate'),
    prompt('review-synthesis.generate'), prompt('review-panel.chair'), prompt('multi-perspective.optimist'),
  ]);
  render(<PromptTemplatesSection />);
  const preflight = await screen.findByText('Pre-flight (3)', { selector: 'summary' });
  const reviews = screen.getByText('Reviews and evaluations (2)', { selector: 'summary' });
  expect(preflight.closest('details')).not.toHaveAttribute('open');
  expect(reviews.closest('details')).not.toHaveAttribute('open');
  expect(screen.queryByText(/Proposal preparation/)).not.toBeInTheDocument();
  expect(screen.queryByText(/Reviewer selection/)).not.toBeInTheDocument();
  fireEvent.click(preflight);
  expect(within(preflight.closest('details')).getAllByRole('article')).toHaveLength(3);
  fireEvent.click(reviews);
  expect(screen.getByRole('region', { name: 'Human peer reviews' })).toBeVisible();
  expect(screen.getByRole('region', { name: 'AI Review Panel' })).toBeVisible();
  expect(screen.queryByRole('region', { name: 'Multi-Perspective Evaluator' })).not.toBeInTheDocument();
});

test('searches workflow and subgroup labels, expands matching groups, and hides empty groups', async () => {
  serve([prompt('phase-i.summary'), prompt('initial-assessment.generate'), prompt('review-panel.seat'), prompt('review-synthesis.generate')]);
  render(<PromptTemplatesSection />);
  const input = await screen.findByLabelText('Search prompts');
  fireEvent.change(input, { target: { value: 'Pre-flight' } });
  expect(screen.getByText('Pre-flight (1)', { selector: 'summary' }).closest('details')).toHaveAttribute('open');
  expect(screen.getByText('2 of 4 prompts')).toBeInTheDocument();
  expect(screen.getByText('Reviews and evaluations (0)', { selector: 'summary' })).not.toBeVisible();
  fireEvent.change(input, { target: { value: 'Human peer reviews' } });
  expect(screen.getByRole('article', { name: 'Synthesize submitted human peer reviews' })).toBeVisible();
  expect(screen.getByText('AI Review Panel (0)').closest('section')).not.toBeVisible();
  expect(screen.getByText('Reviews and evaluations (1)', { selector: 'summary' }).closest('details')).toHaveAttribute('open');
  expect(screen.getByText('1 of 4 prompts')).toBeInTheDocument();
});


test('all audited prompts appear once across the proposed workflow groups and their subgroups', async () => {
  serve(Object.keys(ADMIN_PROMPT_CATALOG).map(name => prompt(name, name !== 'phase-i.checkin')));
  render(<PromptTemplatesSection />);
  await screen.findByLabelText('Search prompts');
  for (const label of [
    'Pre-flight (3)', 'Reviewer selection (2)', 'Reviews and evaluations (3)',
    'Meetings and briefings (7)', 'Awardee content (2)', 'Research and office tools (2)',
    'Diagnostics and drafts (1)', 'Legacy app prompts — stored reference (1)', 'Preserved capabilities (19)',
  ]) expect(screen.getByText(label, { selector: 'summary' })).toBeInTheDocument();
  expect(screen.getAllByRole('article', { hidden: true })).toHaveLength(40);
  fireEvent.click(screen.getByText('Reviews and evaluations (3)', { selector: 'summary' }));
  expect(within(screen.getByRole('region', { name: 'Human peer reviews' })).getAllByRole('article')).toHaveLength(1);
  expect(within(screen.getByRole('region', { name: 'AI Review Panel' })).getAllByRole('article')).toHaveLength(2);
  expect(screen.queryByRole('region', { name: 'Multi-Perspective Evaluator' })).not.toBeInTheDocument();
});

test('workflow disclosures expand independently and preserve an unsaved draft when collapsed', async () => {
  serve([prompt('phase-i.summary'), prompt('reviewer-finder.analyze')]);
  render(<PromptTemplatesSection />);
  const preflight = await screen.findByText('Preserved capabilities (1)', { selector: 'summary' });
  const reviewers = screen.getByText('Reviewer selection (1)');
  fireEvent.click(preflight);
  expect(reviewers.closest('details')).not.toHaveAttribute('open');
  const card = screen.getByRole('article', { name: 'Phase I proposal summary' });
  fireEvent.click(within(card).getByRole('button', { name: 'Edit & publish' }));
  fireEvent.change(within(card).getByRole('textbox', { name: /^Prompt body/ }), { target: { value: 'Retain this workflow draft.' } });
  fireEvent.click(preflight);
  expect(card).not.toBeVisible();
  fireEvent.click(reviewers);
  expect(preflight.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(preflight);
  expect(within(card).getByRole('textbox', { name: /^Prompt body/ })).toHaveValue('Retain this workflow draft.');
});


test('a new search reopens matching workflow sections after a manual collapse', async () => {
  serve([prompt('phase-i.summary'), prompt('initial-assessment.generate')]);
  render(<PromptTemplatesSection />);
  const input = await screen.findByLabelText('Search prompts');
  fireEvent.change(input, { target: { value: 'Pre-flight' } });
  const summary = screen.getByText('Pre-flight (1)', { selector: 'summary' });
  fireEvent.click(summary);
  expect(summary.closest('details')).not.toHaveAttribute('open');
  fireEvent.change(input, { target: { value: 'Initial Assessment' } });
  expect(screen.getByText('Pre-flight (1)', { selector: 'summary' }).closest('details')).toHaveAttribute('open');
  expect(screen.getByRole('article', { name: 'Initial Assessment narrative draft' })).toBeVisible();
});

test('Add prompt: lists placeholders, blocks an existing name, and posts a new prompt', async () => {
  serve([prompt('phase-i.summary')]);
  const listFetch = global.fetch;
  global.fetch = jest.fn(async (url, init = {}) => {
    if (url === '/api/admin/prompts' && init.method === 'POST') {
      return response({ status: 'completed', kind: 'create', targetVersion: 1, newPromptId: 'n' });
    }
    return listFetch(url, init);
  });
  await renderOpenWorkflows();
  fireEvent.click(screen.getByRole('button', { name: 'Add prompt' }));
  const form = screen.getByRole('region', { name: 'Add prompt' });
  const create = within(form).getByRole('button', { name: 'Create and publish v1' });
  expect(create).toBeDisabled();

  fireEvent.change(within(form).getByLabelText(/^Name/), { target: { value: 'phase-i.summary' } });
  fireEvent.change(within(form).getByLabelText(/^Title/), { target: { value: 'Budget check' } });
  fireEvent.change(within(form).getByRole('textbox', { name: /^Prompt body/ }), { target: { value: 'Check {{budget_text}} for {{program}}.' } });
  expect(within(form).getByText(/already exists/)).toBeInTheDocument();
  expect(create).toBeDisabled();
  expect(within(form).getByText('budget_text')).toBeInTheDocument();
  expect(within(form).getByText('program')).toBeInTheDocument();

  fireEvent.change(within(form).getByLabelText(/^Name/), { target: { value: 'grants.budget-check' } });
  expect(create).toBeEnabled();
  fireEvent.click(create);
  await screen.findByText('Prompt created and published as v1.');
  const post = global.fetch.mock.calls.find(([url, init]) => url === '/api/admin/prompts' && init?.method === 'POST');
  const sent = JSON.parse(post[1].body);
  expect(sent).toMatchObject({ name: 'grants.budget-check', catalog: { title: 'Budget check', usage: 'unconnected' }, body: 'Check {{budget_text}} for {{program}}.' });
  expect(sent).not.toHaveProperty('variables');
  expect(sent.requestId).toEqual(expect.any(String));
});

test('Add prompt: a Variables declaration is validated and posted as written', async () => {
  serve([prompt('phase-i.summary')]);
  const listFetch = global.fetch;
  global.fetch = jest.fn(async (url, init = {}) => {
    if (url === '/api/admin/prompts' && init.method === 'POST') {
      return response({ status: 'completed', kind: 'create', targetVersion: 1, newPromptId: 'n' });
    }
    return listFetch(url, init);
  });
  await renderOpenWorkflows();
  fireEvent.click(screen.getByRole('button', { name: 'Add prompt' }));
  const form = screen.getByRole('region', { name: 'Add prompt' });
  const create = within(form).getByRole('button', { name: 'Create and publish v1' });
  fireEvent.change(within(form).getByLabelText(/^Name/), { target: { value: 'grants.budget-check' } });
  fireEvent.change(within(form).getByLabelText(/^Title/), { target: { value: 'Budget check' } });
  fireEvent.change(within(form).getByRole('textbox', { name: /^Prompt body/ }), { target: { value: 'Check {{budget_text}}.' } });
  expect(create).toBeEnabled();

  fireEvent.change(within(form).getByRole('textbox', { name: /^Variables/ }), { target: { value: '{"execution":{}}' } });
  expect(within(form).getByText('Variables must be blank or a JSON object with a "variables" array.')).toBeInTheDocument();
  expect(create).toBeDisabled();

  const declared = '{"variables":[{"name":"budget_text","source":{"kind":"override","default":"None"},"required":false}]}';
  fireEvent.change(within(form).getByRole('textbox', { name: /^Variables/ }), { target: { value: declared } });
  expect(create).toBeEnabled();
  fireEvent.click(create);
  await screen.findByText('Prompt created and published as v1.');
  const post = global.fetch.mock.calls.find(([url, init]) => url === '/api/admin/prompts' && init?.method === 'POST');
  expect(JSON.parse(post[1].body).variables).toBe(declared);
});

test('Add prompt: a native structured-output schema requires a compatible concrete model', async () => {
  serve([prompt('phase-i.summary')]);
  await renderOpenWorkflows();
  fireEvent.click(screen.getByRole('button', { name: 'Add prompt' }));
  const form = screen.getByRole('region', { name: 'Add prompt' });
  fireEvent.change(within(form).getByLabelText(/^Name/), { target: { value: 'grants.structured' } });
  fireEvent.change(within(form).getByLabelText(/^Title/), { target: { value: 'Structured' } });
  fireEvent.change(within(form).getByRole('textbox', { name: /^Prompt body/ }), { target: { value: 'Summarize.' } });
  fireEvent.change(within(form).getByRole('textbox', { name: /^Output schema/ }), { target: { value: '{"generationMode":"native-json-schema","parseMode":"json","outputs":[{"name":"x"}],"jsonSchema":{"type":"object"}}' } });
  expect(within(form).getByText(/choose a compatible concrete model/)).toBeInTheDocument();
  expect(within(form).getByRole('button', { name: 'Create and publish v1' })).toBeDisabled();
});

describe('Manage groups', () => {
  const { defaultEditablePromptGroups, buildEffectivePromptGroups } = jest.requireActual('../../shared/config/adminPromptCatalog');
  const editable = defaultEditablePromptGroups();
  function serveWithGroups(putResponse) {
    serve([prompt('phase-i.summary')]);
    const base = global.fetch;
    global.fetch = jest.fn(async (url, init = {}) => {
      if (url === '/api/admin/prompts' && (init.method || 'GET') === 'GET') {
        return response({ prompts: [prompt('phase-i.summary')], groups: buildEffectivePromptGroups(editable), groupsEditable: editable, groupsRevision: 'W/"3"', groupsWarning: null });
      }
      if (url === '/api/admin/prompt-groups') return putResponse;
      return base(url, init);
    });
  }

  test('adds a group at the end, drags it into place, and saves the whole list', async () => {
    serveWithGroups(response({ status: 'groups_saved' }));
    await renderOpenWorkflows();
    fireEvent.click(screen.getByRole('button', { name: 'Manage groups' }));
    const panel = screen.getByRole('region', { name: 'Manage groups' });
    expect(within(panel).queryByLabelText('Place after')).toBeNull();
    expect(within(panel).getByRole('list', { name: 'Fixed groups' })).toHaveTextContent('Uncataloged prompts');
    const save = within(panel).getByRole('button', { name: 'Save groups' });
    expect(save).toBeDisabled();
    fireEvent.change(within(panel).getByLabelText('New group'), { target: { value: 'Grant reporting' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Add' }));
    const rows = within(panel).getByRole('list', { name: 'Prompt groups' }).querySelectorAll('[data-drag-id]');
    expect(rows[rows.length - 1].getAttribute('data-drag-id')).toBe('grant-reporting');
    expect(within(panel).getByRole('button', { name: 'Drag Grant reporting to reorder' })).toBeInTheDocument();
    act(() => mockDndHandlers.onDragEnd({ source: { index: rows.length - 1 }, destination: { index: 2 } }));
    expect(save).toBeEnabled();
    fireEvent.click(save);
    await screen.findByText('Groups saved.');
    const put = global.fetch.mock.calls.find(([url]) => url === '/api/admin/prompt-groups');
    const sent = JSON.parse(put[1].body);
    expect(put[1].method).toBe('PUT');
    expect(sent.expectedRevision).toBe('W/"3"');
    expect(sent.groups.map((g) => g.id).slice(0, 3)).toEqual(['preflight', 'reviewers', 'grant-reporting']);
    expect(sent.groups).toHaveLength(editable.length + 1);
  });

  test('blocks a duplicate name and shows a conflict from the server', async () => {
    serveWithGroups({ ok: false, status: 409, json: async () => ({ status: 'groups_conflict', error: 'Groups changed since you opened them. Reload and re-apply your changes.' }) });
    await renderOpenWorkflows();
    fireEvent.click(screen.getByRole('button', { name: 'Manage groups' }));
    const panel = screen.getByRole('region', { name: 'Manage groups' });
    fireEvent.change(within(panel).getByLabelText('New group'), { target: { value: 'pre-flight' } });
    expect(within(panel).getByText('A group with that name already exists.')).toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Add' })).toBeDisabled();
    fireEvent.change(within(panel).getByLabelText('Name of group 1'), { target: { value: 'Pre-flight checks' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save groups' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('Groups changed since you opened them');
  });
});

describe('Retire', () => {
  test('a published unconnected prompt can be retired after confirming', async () => {
    serve([{ ...prompt('phase-i.checkin'), hasCurrent: true }]);
    await renderOpenWorkflows();
    const card = await screen.findByRole('article', { name: 'Phase I application and budget checks' });
    fireEvent.click(within(card).getByRole('button', { name: 'Retire' }));
    const confirm = within(card).getByRole('group', { name: 'Confirm retire' });
    expect(confirm).toHaveTextContent('Nothing is deleted');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Retire prompt' }));
    await waitFor(() => expect(global.fetch).toHaveBeenCalledWith('/api/admin/prompts/phase-i.checkin', expect.objectContaining({ method: 'POST' })));
    const post = global.fetch.mock.calls.find(([url, init]) => url === '/api/admin/prompts/phase-i.checkin' && init?.method === 'POST');
    expect(JSON.parse(post[1].body)).toMatchObject({ action: 'retire', expectedVersion: 1, requestId: expect.any(String) });
  });

  test('Retire is disabled for an Application caller prompt', async () => {
    serve([prompt('review-synthesis.generate')]);
    await renderOpenWorkflows();
    const card = await screen.findByRole('article', { name: 'Synthesize submitted human peer reviews' });
    expect(within(card).getByRole('button', { name: 'Retire' })).toBeDisabled();
  });

  test('retired prompts are listed in their own collapsed section', async () => {
    serve([prompt('phase-i.summary'), { ...prompt('phase-i.checkin', false), isRetired: true }]);
    await renderOpenWorkflows();
    const retired = screen.getByText(/^Retired prompts \(1\)/).closest('details');
    expect(within(retired).getByRole('article', { name: 'Phase I application and budget checks' })).toBeInTheDocument();
    expect(within(retired).getByText('retired')).toBeInTheDocument();
    expect(within(retired).getByRole('button', { name: 'Review & publish' })).toBeInTheDocument();
  });
});

test('preserved prompts retain publication and retirement guards while active tools and unknown keys stay outside', async () => {
  serve([prompt('funding-gap.analyze'), prompt('expense-reporter.extract-image'), prompt('meeting-transcript.speaker-alignment'), prompt('new.backend'), { ...prompt('phase-ii.qa'), isRetired: true }]);
  render(<PromptTemplatesSection />);
  const summary = await screen.findByText('Preserved capabilities (1)');
  const preserved = summary.closest('details');
  expect(preserved.open).toBe(false);
  fireEvent.click(summary);
  const card = within(preserved).getByRole('article');
  expect(card).toHaveTextContent('current version v1');
  expect(within(card).getByRole('button', { name: 'Retire' })).toBeDisabled();
  for (const key of ['expense-reporter.extract-image', 'meeting-transcript.speaker-alignment', 'new.backend', 'phase-ii.qa']) {
    expect(preserved).not.toContainElement(screen.getByText(key));
  }
  expect(screen.getByText('Retired prompts (1)')).toBeInTheDocument();
  expect(global.fetch.mock.calls.every(([, init]) => !init?.method || init.method === 'GET')).toBe(true);
});

test('searching the preserved section label reveals only its inventory', async () => {
  serve([prompt('phase-i.summary'), prompt('expense-reporter.extract-image')]);
  render(<PromptTemplatesSection />);
  fireEvent.change(await screen.findByLabelText('Search prompts'), { target: { value: 'Preserved capabilities' } });
  expect(screen.getByText('Preserved capabilities (1)').closest('details')).toHaveAttribute('open');
  expect(screen.getByText('phase-i.summary')).toBeVisible();
  expect(screen.getByText('expense-reporter.extract-image')).not.toBeVisible();
  expect(screen.getByText('1 of 2 prompts')).toBeInTheDocument();
});
