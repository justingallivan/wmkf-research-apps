import { act, fireEvent, render, screen } from '@testing-library/react';
import { useSession } from 'next-auth/react';
import { requestEnvelope } from '../../shared/utils/api-request';
import ProposalDiscussion from '../../shared/components/workbench/ProposalDiscussion';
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
  fireEvent.click(screen.getByText('Discuss with Claude'));
  expect(await screen.findByText('private.pdf')).toBeTruthy();
  expect(screen.queryByRole('link')).toBeNull();
  fireEvent.click(screen.getByText('Allow access'));
  const href = (await screen.findByRole('link')).getAttribute('href');
  expect(href).toContain(reference);
  expect(href).not.toMatch(/private.pdf|request-secret|digest/);
  expect(requestEnvelope.mock.calls[1][1].body.fingerprint).toBe('digest');
});
test('late private content cannot follow a request switch', async () => {
  let resolve;
  requestEnvelope.mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const view = render(<ProposalDiscussion requestId="one" />);
  fireEvent.click(screen.getByText('Check for draft'));
  view.rerender(<ProposalDiscussion requestId="two" />);
  expect(requestEnvelope.mock.calls[0][1].signal.aborted).toBe(true);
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
  fireEvent.click(screen.getByText('Check for draft'));
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Edited' } });
  expect(store.appendDiscussion).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText('Append to unsaved PD Notes'));
  expect(store.appendDiscussion).toHaveBeenCalledWith('one', 'Edited', reference);
});
