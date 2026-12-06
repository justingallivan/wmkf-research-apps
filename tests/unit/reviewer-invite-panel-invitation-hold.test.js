/**
 * @jest-environment jsdom
 */

// J27 invitation hold (owner, 2026-12-05): Send invitation stays disabled
// until the Chairs have invited the request, mirroring the server's
// invitation-chairs-hold check. Finding and selecting candidates stays open.

import { render, screen, fireEvent } from '@testing-library/react';
import ReviewerInvitePanel from '../../shared/components/reviewers/ReviewerInvitePanel';
import { INVITATION_HOLD_MESSAGE } from '../../shared/config/invitationHold';

jest.mock('../../shared/components/Layout', () => ({
  Card: ({ children }) => <div>{children}</div>,
}));
jest.mock('../../shared/components/reviewers/InviteEmailModal', () => function InviteEmailModal() {
  return null;
});
jest.mock('../../shared/components/reviewers/CandidateEditModal', () => function CandidateEditModal() {
  return null;
});
jest.mock('../../shared/components/reviewers/ReleaseEmailModal', () => function ReleaseEmailModal() {
  return null;
});

const fresh = {
  suggestionId: 'S-new', name: 'Fresh Candidate', email: 'fresh@example.edu',
  invited: false, accepted: false, declined: false,
};

function renderPanel(invitationHold, onRefresh = () => {}) {
  render(<ReviewerInvitePanel requestId="REQ-1" candidates={[fresh]} onRefresh={onRefresh} invitationHold={invitationHold} />);
  fireEvent.click(screen.getByRole('checkbox', { name: /select fresh candidate/i }));
  return screen.getByRole('button', { name: /send invitation \(1\)/i });
}

describe('ReviewerInvitePanel — Chairs invitation hold', () => {
  test.each(['held', 'unavailable'])('%s: Send invitation is disabled and the note explains why', (hold) => {
    const btn = renderPanel(hold);
    expect(btn).toBeDisabled();
    expect(btn).toHaveAttribute('aria-describedby', 'invitation-hold-note');
    expect(screen.getByText(INVITATION_HOLD_MESSAGE[hold])).toBeInTheDocument();
  });

  test.each(['held', 'unavailable'])('%s: Check again re-reads the candidates (and so the hold)', (hold) => {
    const onRefresh = jest.fn();
    renderPanel(hold, onRefresh);
    fireEvent.click(screen.getByRole('button', { name: /check again/i }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  test('still loading (null): disabled without a note', () => {
    const btn = renderPanel(null);
    expect(btn).toBeDisabled();
    expect(screen.queryByText(INVITATION_HOLD_MESSAGE.held)).not.toBeInTheDocument();
  });

  test.each([['allowed'], [undefined]])('%s: Send invitation is enabled', (hold) => {
    const btn = renderPanel(hold);
    expect(btn).toBeEnabled();
    expect(screen.queryByText(INVITATION_HOLD_MESSAGE.held)).not.toBeInTheDocument();
  });
});
