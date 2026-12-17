import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSession } from 'next-auth/react';
import { requestEnvelope } from '../../shared/utils/api-request';
import ProposalDiscussion, { desktopLink } from '../../shared/components/workbench/ProposalDiscussion';
jest.mock('next-auth/react', () => ({ useSession: jest.fn() }));
jest.mock('../../shared/utils/api-request', () => ({ requestEnvelope: jest.fn() }));
const reference = '99999999-1111-4111-8111-000000000001';
const expires_at = new Date(Date.now() + 100000).toISOString();
const flag = process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION;
afterEach(() => {
  if (flag === undefined) delete process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION;
  else process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION = flag;
});
beforeEach(() => {
  jest.resetAllMocks();
  requestEnvelope.mockResolvedValueOnce({ ok: true, data: { eligible: true } });
  process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION = 'on';
  useSession.mockReturnValue({
    status: 'authenticated',
    data: { user: { userType: 'staff', profileId: 7 } },
  });
});
test('the disabled pilot adds no controls or requests', () => {
  delete process.env.NEXT_PUBLIC_PROPOSAL_DISCUSSION;
  const { container } = render(<ProposalDiscussion requestId="one" />);
  expect(container.innerHTML).toBe('');
  expect(requestEnvelope).not.toHaveBeenCalled();
});
test('explicit consent precedes a link containing only the reference and directions', async () => {
  requestEnvelope
    .mockResolvedValueOnce({ ok: true, data: { filename: 'private.pdf', fingerprint: 'digest' } })
    .mockResolvedValueOnce({ ok: true, data: { reference, expires_at } });
  render(<ProposalDiscussion requestId="request-secret" />);
  fireEvent.click(await screen.findByText('Discuss with Claude'));
  expect(await screen.findByText('private.pdf')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByText('Allow access'));
  const href = (await screen.findByRole('link')).getAttribute('href');
  expect(href).toContain(reference);
  expect(href).not.toMatch(/private.pdf|request-secret|digest/);
  expect(requestEnvelope.mock.calls[2][1].body.fingerprint).toBe('digest');
});
test('late private content cannot follow a request switch', async () => {
  let resolve;
  requestEnvelope.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const view = render(<ProposalDiscussion requestId="one" />);
  fireEvent.click(await screen.findByText('Check for draft'));
  view.rerender(<ProposalDiscussion requestId="two" />);
  expect(requestEnvelope.mock.calls[1][1].signal.aborted).toBe(true);
  await act(async () =>
    resolve({ ok: true, data: { discussion: { reference, expires_at, draft: 'old content' } } }),
  );
  expect(screen.queryByText('old content')).toBeNull();
});
test('only edited text enters the currently open store after an explicit click', async () => {
  const store = { appendDiscussion: jest.fn(() => true) };
  requestEnvelope.mockResolvedValue({
    ok: true,
    data: { discussion: { reference, expires_at, draft: 'Private text' } },
  });
  render(<ProposalDiscussion requestId="one" store={store} />);
  fireEvent.click(await screen.findByText('Check for draft'));
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Edited' } });
  expect(store.appendDiscussion).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Append to unsaved PD Notes'));
  await screen.findByText(/Added to unsaved/);
  expect(store.appendDiscussion).toHaveBeenCalledWith('one', 'Edited', reference);
});

test('only the current account and request can reveal controls', async () => {
  requestEnvelope
    .mockReset()
    .mockResolvedValueOnce({ ok: true, data: { eligible: false } })
    .mockResolvedValueOnce({ ok: true, data: { eligible: true } })
    .mockRejectedValueOnce(Error('offline'));
  const view = render(<ProposalDiscussion requestId="one" />);
  await act(async () => {});
  expect(screen.queryByText('Discuss with Claude')).toBeNull();
  view.rerender(<ProposalDiscussion requestId="two" />);
  expect(await screen.findByText('Discuss with Claude')).toBeTruthy();
  useSession.mockReturnValue({
    status: 'authenticated',
    data: { user: { userType: 'staff', profileId: 8 } },
  });
  view.rerender(<ProposalDiscussion requestId="two" />);
  await act(async () => {});
  expect(screen.queryByText('Discuss with Claude')).toBeNull();
});

test('the narrative launch invites free discussion and reserves returns for explicit requests', () => {
  const prompt = new URL(desktopLink(reference, true)).searchParams.get('q');
  expect(prompt).toContain('wmkf_read_narrative exactly once with reference ' + reference);
  expect(prompt).not.toContain('wmkf_read_proposal_page');
  expect(prompt).toContain('Ask what I want to discuss');
  expect(prompt).toContain('Only on my explicit request');
  expect(prompt).not.toContain('first and last');
  expect(desktopLink(reference)).toContain('wmkf_read_proposal_page');
});
