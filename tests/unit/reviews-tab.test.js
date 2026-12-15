/**
 * @jest-environment jsdom
 *
 * ReviewsTab — read-back of submitted reviews. Renders against the mocked
 * /api/review-manager/reviewers GET: shows only reviewers with a submitted
 * review (reviewReceivedAt), decodes the ratings, and links the file download.
 */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ReviewsTab, { WriteupParagraphsCard } from '../../shared/components/workbench/ReviewsTab';

jest.mock('../../shared/components/Layout', () => ({
  Button: jest.requireActual('../../shared/components/Layout').Button,
  __esModule: true,
  default: ({ children }) => <div>{children}</div>,
  Card: ({ children }) => <div>{children}</div>,
}));
jest.mock('../../shared/components/external/RichReviewEditor', () => ({
  __esModule: true,
  default: ({ value, onChange, ariaLabel, disabled }) => (
    <textarea
      aria-label={ariaLabel}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));
// Consultant Feedback has its own fetch calls and its own dedicated test file
// (consultant-feedback-section.test.js); stubbed here so this file's blanket
// `fetch.mockResolvedValue`/call-count assertions stay about the Reviews tab
// itself.
jest.mock('../../shared/components/workbench/ConsultantFeedbackSection', () => ({
  __esModule: true,
  default: () => <div data-testid="consultant-feedback-section" />,
}));

const REVIEWERS = [
  {
    suggestionId: 'g1',
    name: 'Dr. Submitted',
    reviewerAffiliation: 'MIT',
    reviewReceivedAt: '2026-06-20T00:00:00Z',
    reviewSharePointFolder: 'akoya_request/123/Reviewer_Uploads/x',
    reviewFilename: 'review.pdf',
    reviewerRiskLevel: 2,
    reviewerOverallAssessment: 5,
  },
  // Pending — no reviewReceivedAt: must be filtered out.
  { suggestionId: 'g2', name: 'Dr. Pending', reviewStatus: 'materials_sent' },
  // Submitted via "mark received (no file)": ratings present, no SharePoint folder.
  {
    suggestionId: 'g3',
    name: 'Dr. NoFile',
    reviewReceivedAt: '2026-06-19T00:00:00Z',
    reviewUploadedByStaff: true,
    reviewerRiskLevel: null,
    reviewerOverallAssessment: 99,
  },
];

afterEach(() => fetch.mockReset());

test('renders submitted reviews with decoded ratings + download link; pending lands in Outstanding', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: REVIEWERS }] }),
  });

  render(<ReviewsTab requestId="req1" />);

  // Count line counts submitted (2) against accepted (3).
  expect(await screen.findByText(/2 of 3 accepted reviewers submitted a review/i)).toBeInTheDocument();

  // Submitted reviewers shown as cards; the pending one is NOT hidden anymore —
  // since Phase 1 (outstanding tracking) it renders in the Outstanding section
  // above the cards, and the two lists are disjoint (keyed on reviewReceivedAt).
  // Names also appear underlined in the Writeup paragraphs card below (Slice 1),
  // so these are getAllByText, not getByText.
  expect(screen.getAllByText('Dr. Submitted').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Dr. NoFile').length).toBeGreaterThan(0);
  expect(screen.getByRole('heading', { name: 'Outstanding reviews (1)' })).toBeInTheDocument();
  expect(screen.getByText('Dr. Pending')).toBeInTheDocument();
  const followUpHeader = screen.getByText('Follow up').parentElement;
  const pendingRow = screen.getByText('Dr. Pending').parentElement.parentElement;
  expect(followUpHeader).toHaveClass('lg:grid-cols-[minmax(0,1fr)_16rem_20rem]');
  expect(pendingRow).toHaveClass('lg:grid-cols-[minmax(0,1fr)_16rem_20rem]');

  // Decoded ratings (not raw numbers).
  expect(screen.getByText('Medium risk (parts may succeed, others may fail)')).toBeInTheDocument();
  expect(screen.getByText('Excellent')).toBeInTheDocument(); // overall 5
  // NoFile has risk = null and an invalid historical overall value; both
  // decode to "Not provided".
  expect(screen.getAllByText('Not provided').length).toBeGreaterThanOrEqual(2);

  // Download link reuses the existing endpoint, keyed by suggestionId.
  const link = screen.getByTitle('Download: review.pdf');
  expect(link.getAttribute('href')).toContain('/api/review-manager/download-review?suggestionId=g1');

  // The no-file submission shows the explicit no-file marker, not a broken link.
  expect(screen.getByText('No file on record')).toBeInTheDocument();
  expect(screen.getByText(/staff entry/i)).toBeInTheDocument();

  // Consultant Feedback mounts below Outstanding on the populated render path too.
  expect(screen.getByTestId('consultant-feedback-section')).toBeInTheDocument();
});

test('distinguishes a generated staff entry from a staff-uploaded file', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [
          {
            suggestionId: 'g1', name: 'Generated', reviewReceivedAt: '2026-09-03T00:00:00Z',
            reviewSharePointFolder: '100_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/Reviews',
            reviewFilename: 'Review-100-Generated Reviewer.docx', reviewUploadedByStaff: true,
            reviewFileProvenance: 'generated',
          },
          {
            suggestionId: 'g2', name: 'Uploaded', reviewReceivedAt: '2026-09-03T00:00:00Z',
            reviewSharePointFolder: '100_A/Reviewer_Uploads/Smith/attempt_11111111111141118111111111111111',
            reviewFilename: 'review.pdf', reviewUploadedByStaff: true,
            reviewFileProvenance: 'attempt_upload',
          },
        ],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  // "Generated" also appears underlined in the Writeup paragraphs card below
  // (Slice 1), so this waits on the ambiguous text via findAllByText.
  expect((await screen.findAllByText('Generated')).length).toBeGreaterThan(0);
  expect(screen.getByText(/staff entry/i)).toBeInTheDocument();
  expect(screen.getByText(/staff upload/i)).toBeInTheDocument();
});

test('renders every answered question in order, including picklist rows inline', async () => {
  const reviewer = {
    suggestionId: 'g1',
    name: 'Dr. Narrative',
    reviewReceivedAt: '2026-06-20T00:00:00Z',
    reviewerRiskLevel: 2,
    reviewerOverallAssessment: 4,
    answers: [
      // Picklist rows render BOTH in the fixed rating cells and inline in the
      // answer details (owner decision 2026-08-09: no question skipped in the flow).
      { questionKey: 'riskLevel', questionOrder: 4, questionType: 'picklist', questionText: 'Q4 — How risky is the project overall?', answerHtml: '', answerText: 'Medium risk (parts may succeed, others may fail)', answerValue: 2 },
      { questionKey: 'impactAreas', questionOrder: 3, questionType: 'multiselect', questionText: 'Q3 — Impact areas', answerHtml: '', answerText: 'Tools; Broad interest', answerValue: null, answerValues: [{ value: 1, label: 'Tools' }, { value: 3, label: 'Broad interest' }] },
      { questionKey: 'foreseenImpacts', questionOrder: 2, questionType: 'richtext', questionText: 'Q2 — What specific significant impacts do you foresee?', answerHtml: '<p>This could <strong>reshape</strong> the field.</p>', answerText: '...', answerValue: null },
      // Empty optional richtext: skipped.
      { questionKey: 'additionalComments', questionOrder: 11, questionType: 'richtext', questionText: 'Q11 — Anything else?', answerHtml: '', answerText: '', answerValue: null },
    ],
  };
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: [reviewer] }] }),
  });

  render(<ReviewsTab requestId="req1" />);

  // The richtext question label + its rendered HTML show.
  expect(await screen.findByText('Q2 — What specific significant impacts do you foresee?')).toBeInTheDocument();
  expect(screen.getByText('reshape')).toBeInTheDocument(); // <strong> rendered
  // The empty optional question is not rendered.
  expect(screen.queryByText('Q11 — Anything else?')).not.toBeInTheDocument();
  // Once in the fixed RISK rating cell, once inline as the Q4 answer.
  expect(screen.getAllByText('Medium risk (parts may succeed, others may fail)')).toHaveLength(2);
  expect(screen.getByText('Q4 — How risky is the project overall?')).toBeInTheDocument();
  expect(screen.getByText('Q3 — Impact areas')).toBeInTheDocument();
  expect(screen.getByText('Tools')).toBeInTheDocument();
  expect(screen.getByText('Broad interest')).toBeInTheDocument();
});

test('shows an empty state when no reviewer has submitted', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{ proposalId: 'req1', reviewers: [{ suggestionId: 'g2', name: 'Dr. Pending', reviewStatus: 'materials_sent' }] }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  expect(await screen.findByText(/No reviews submitted yet/i)).toBeInTheDocument();
  // Phase 3: no submitted reviews → no export affordance at all.
  expect(screen.queryByText('Export:')).not.toBeInTheDocument();
});

test('does not call staff-ended reviewers accepted and pending', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [
          { suggestionId: 'e1', name: 'Dr. Ended', reviewStatus: 'did_not_submit', responseType: 'declined' },
          { suggestionId: 'e2', name: 'Dr. Withdrawn', reviewStatus: 'withdrew', responseType: 'declined' },
        ],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  expect(await screen.findByText(/No reviews submitted yet\./i)).toBeInTheDocument();
  expect(screen.queryByText(/accepted and pending/i)).not.toBeInTheDocument();
});

test.each([
  ['removed', /removed from the proposal.*restore them first/i],
  ['revoked', /access was withdrawn.*reissue their link/i],
  ['not_found', /no longer available.*refresh the list/i],
  ['conflict', /another send changed this reminder.*refresh/i],
  ['read_failed', /latest reviewer status could not be verified.*no reminder was sent/i],
  ['prepare_failed', /reminder could not be prepared.*no reminder was sent/i],
])('maps a %s preview refusal to actionable copy without sending', async (reason, copy) => {
  const proposal = {
    proposalId: 'req1',
    reviewers: [{
      suggestionId: 'g2',
      name: 'Dr. Pending',
      reviewStatus: 'materials_sent',
      materialsSentAt: '2026-08-01T00:00:00Z',
      reminderCount: 0,
      reviewDueReminderEligibility: 'eligible',
    }],
  };
  fetch.mockImplementation((url) => {
    if (String(url).includes('send-review-reminder')) return Promise.resolve({ ok: false, status: 409, json: async () => ({ ok: false, reason }) });
    if (String(url).includes('reminder-email-preferences?')) return Promise.resolve({ ok: true, json: async () => ({ ok: true, ownSystemId: 'pd-1' }) });
    return Promise.resolve({ ok: true, json: async () => ({ success: true, proposals: [proposal] }) });
  });

  render(<ReviewsTab requestId="req1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Send reminder' }));

  expect(await screen.findByText(copy)).toBeInTheDocument();
  expect(fetch.mock.calls.filter(([url, opts]) => String(url).includes('send-review-reminder') && JSON.parse(opts.body).action === 'send')).toHaveLength(0);
  expect(screen.getByText('Dr. Pending')).toBeInTheDocument();
  expect(screen.queryByText(reason, { exact: true })).not.toBeInTheDocument();
});

test('separates a trailing reviewer email from the affiliation identity line', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [{
          suggestionId: 'g2',
          name: 'Dr. Pending',
          reviewerAffiliation: 'Department of Biology, Lund University. Electronic address: pending@lund.se.',
          email: 'pending@lund.se',
          reviewStatus: 'materials_sent',
          materialsSentAt: '2026-08-01T00:00:00Z',
          reviewDueReminderEligibility: 'eligible',
        }],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);

  expect(await screen.findByText('Department of Biology, Lund University')).toBeInTheDocument();
  expect(screen.getAllByText('pending@lund.se')).toHaveLength(1);
  expect(screen.queryByText(/Electronic address/i)).not.toBeInTheDocument();
});

test.each([
  ['token_revoked', /deliberately restore access/i],
  ['token_not_minted', /investigate the Materials history/i],
  ['token_invalid_data', /needs technical review/i],
  ['token_expired', /send an explicit replacement link/i],
  ['token_insufficient_window', /does not cover the deadline/i],
  ['due_date_missing', /set a review due date/i],
])('disables review-due reminder for %s and explains the required recovery', async (eligibility, title) => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [{
          suggestionId: 'g2',
          name: 'Dr. Pending',
          reviewStatus: 'materials_sent',
          materialsSentAt: '2026-08-01T00:00:00Z',
          reviewDueReminderEligibility: eligibility,
          reminderCount: 0,
        }],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  const button = await screen.findByRole('button', { name: 'Send reminder' });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('title', expect.stringMatching(title));
});

test('keeps a stored synthesis visible even when there are no accepted reviewer rows', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [],
        reviewSynthesis: {
          consensus: ['Historical consensus'],
          disagreements: [],
          keyConcerns: [],
          ratingSummaries: [],
          overall: 'Historical overall assessment.',
        },
        reviewSynthesisState: {
          current: false,
          status: 'not_started',
          ready: false,
          canRunManually: false,
          blockingCount: 1,
        },
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  expect(await screen.findByText('Historical consensus')).toBeInTheDocument();
  expect(screen.getByText('Historical overall assessment.')).toBeInTheDocument();
  expect(screen.getByText('Stale')).toBeInTheDocument();
  expect(screen.getByText(/stale or predates lifecycle tracking/i)).toBeInTheDocument();
  // Consultant Feedback mounts on the zero-reviews early-return path too.
  expect(screen.getByTestId('consultant-feedback-section')).toBeInTheDocument();
});

test('names who is blocking synthesis instead of reporting a bare count', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [],
        reviewSynthesis: null,
        reviewSynthesisState: {
          current: false,
          status: 'not_started',
          ready: false,
          canRunManually: true,
          submittedCount: 4,
          blockingCount: 1,
          blockers: [{ suggestionId: 'S9', reason: 'active_invitation', name: 'Benjamin Garcia', accepted: false, emailSentAt: '2026-08-20T00:00:00Z' }],
        },
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  const list = await screen.findByTestId('synthesis-blockers');
  expect(list).toHaveTextContent('Waiting on Benjamin Garcia');
  expect(list).toHaveTextContent('invited, no response yet');
  expect(list).toHaveTextContent('Resolve on the Reviewers tab');
  expect(screen.getByText(/1 participating reviewer\(s\) remain unresolved/)).toBeInTheDocument();
});

test('the blocker hint names the Reviewers tab in the J27 phase layout', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [],
        reviewSynthesis: null,
        reviewSynthesisState: {
          current: false,
          status: 'not_started',
          ready: false,
          canRunManually: true,
          submittedCount: 4,
          blockingCount: 1,
          blockers: [{ suggestionId: 'S9', reason: 'active_invitation', name: 'Benjamin Garcia', accepted: false, emailSentAt: '2026-08-20T00:00:00Z' }],
        },
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" showStaffReviewSummary />);
  const list = await screen.findByTestId('synthesis-blockers');
  expect(list).toHaveTextContent('Resolve on the Reviewers tab');
});

test('lists submitted reviewer names and accepted affiliations beside the anonymous synthesis', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [{
          suggestionId: 'g1',
          name: 'John Hackett',
          reviewerAffiliation: 'Florida International University',
          affiliation: 'Prior Institution',
          reviewReceivedAt: '2026-08-10T00:00:00Z',
          answers: [],
        }],
        reviewSynthesis: {
          consensus: ['A reviewer found the approach compelling.'],
          disagreements: [],
          keyConcerns: [],
          ratingSummaries: [],
          overall: 'The reviewers were positive overall.',
        },
        reviewSynthesisState: { current: true },
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);

  expect(await screen.findByText((_, element) => (
    element.tagName === 'LI'
      && element.textContent === 'John Hackett — Florida International University'
  ))).toBeInTheDocument();
  expect(screen.getByText('A reviewer found the approach compelling.')).toBeInTheDocument();
  expect(screen.queryByText('Prior Institution')).not.toBeInTheDocument();
});

test('manual early generation requires confirmation and sends confirmEarly:true', async () => {
  const confirmSpy = jest.spyOn(window, 'confirm').mockReturnValue(true);
  const proposal = {
    proposalId: 'req1',
    reviewers: [{
      suggestionId: 'g1',
      name: 'Dr. Submitted',
      reviewReceivedAt: '2026-07-20T00:00:00Z',
      answers: [],
    }],
    reviewSynthesis: null,
    reviewSynthesisState: {
      current: false,
      status: 'not_started',
      ready: false,
      canRunManually: true,
      submittedCount: 1,
      blockingCount: 1,
    },
  };
  fetch
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, proposals: [proposal] }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true, synthesis: { overall: 'Generated' } }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, proposals: [proposal] }),
    });

  render(<ReviewsTab requestId="req1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Generate synthesis' }));

  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(confirmSpy).toHaveBeenCalledWith(expect.stringMatching(/before every participating reviewer is resolved/i));
  const post = fetch.mock.calls.find(([url, options]) =>
    url === '/api/review-manager/synthesize-reviews' && options?.method === 'POST');
  expect(JSON.parse(post[1].body)).toEqual({
    requestId: 'req1',
    overwrite: false,
    confirmEarly: true,
  });
  confirmSpy.mockRestore();
});

test('refreshes stored output and shows an actionable warning after partial tracking failure', async () => {
  const initial = {
    proposalId: 'req1',
    reviewers: [{
      suggestionId: 'g1',
      name: 'Dr. Submitted',
      reviewReceivedAt: '2026-07-20T00:00:00Z',
      answers: [],
    }],
    reviewSynthesis: null,
    reviewSynthesisState: {
      current: false,
      status: 'not_started',
      ready: true,
      canRunManually: true,
      submittedCount: 1,
      blockingCount: 0,
    },
  };
  fetch
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, proposals: [initial] }),
    })
    .mockResolvedValueOnce({
      ok: false,
      status: 502,
      json: async () => ({
        ok: false,
        reason: 'tracking_completion_failed',
        writtenToDynamics: true,
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        proposals: [{
          ...initial,
          reviewSynthesis: {
            consensus: ['Saved despite tracking failure'],
            disagreements: [],
            keyConcerns: [],
            ratingSummaries: [],
            overall: 'Refresh recovered the memo.',
          },
        }],
      }),
    });

  render(<ReviewsTab requestId="req1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Generate synthesis' }));

  expect(await screen.findByText(/saved, but its generation status could not be recorded/i))
    .toBeInTheDocument();
  expect(await screen.findByText('Saved despite tracking failure')).toBeInTheDocument();
  expect(fetch).toHaveBeenCalledTimes(3);
});

test('terminal reviewers are excluded from Outstanding even without reviewReceivedAt', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [
          { suggestionId: 'pending', name: 'Dr. Pending', reviewStatus: 'materials_sent' },
          { suggestionId: 'withdrew', name: 'Dr. Withdrew', reviewStatus: 'withdrew' },
          { suggestionId: 'released', name: 'Dr. Released', reviewStatus: 'released' },
        ],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);

  expect(await screen.findByRole('heading', { name: 'Outstanding reviews (1)' })).toBeInTheDocument();
  expect(screen.getByText('Dr. Pending')).toBeInTheDocument();
  expect(screen.queryByText('Dr. Withdrew')).not.toBeInTheDocument();
  expect(screen.queryByText('Dr. Released')).not.toBeInTheDocument();
});

test('Phase 3: only the Word export affordance appears once a review is submitted', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: REVIEWERS }] }),
  });

  render(<ReviewsTab requestId="req1" />);

  expect(await screen.findByText('Export:')).toBeInTheDocument();
  expect(screen.getByText('Word (.docx)')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'PDF' })).not.toBeInTheDocument();
});

test('opens the dedicated full manual-entry rescue from Outstanding and refreshes after success', async () => {
  const pending = {
    suggestionId: '11111111-1111-4111-8111-111111111111',
    name: 'Dr. Portal Trouble',
    affiliation: 'Original University',
    reviewStatus: 'materials_sent',
  };
  fetch
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: [pending] }] }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ok: true,
        setVersion: 'v1',
        affiliation: 'Authoritative University',
        questions: [
          { key: 'affiliation', order: 0, label: 'Affiliation', type: 'string', required: true },
          { key: 'comments', order: 1, label: 'Comments', type: 'richtext', required: true },
        ],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ ok: true, receivedAt: '2026-07-22T12:00:00Z' }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        proposals: [{
          proposalId: 'req1',
          reviewers: [{ ...pending, reviewReceivedAt: '2026-07-22T12:00:00Z', answers: [] }],
        }],
      }),
    });

  render(<ReviewsTab requestId="req1" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Enter review manually' }));

  expect(await screen.findByText(/Recording a complete review for Dr. Portal Trouble/i)).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: /Affiliation/i })).toHaveValue('Authoritative University');
  fireEvent.change(screen.getByRole('textbox', { name: /Comments/i }), { target: { value: '<p>Review received by email.</p>' } });

  fireEvent.click(screen.getByRole('button', { name: 'Record review as received' }));
  expect(await screen.findByText(/1 of 1 accepted reviewer submitted a review/i)).toBeInTheDocument();

  const post = fetch.mock.calls.find(([url, options]) =>
    url === '/api/review-manager/manual-review-entry' && options?.method === 'POST');
  expect(JSON.parse(post[1].body)).toEqual({
    suggestionId: pending.suggestionId,
    answers: {
      affiliation: 'Authoritative University',
      comments: '<p>Review received by email.</p>',
    },
    setVersion: 'v1',
  });
});

test('read-only Preview disables every Reviews mutation while preserving read and export controls', async () => {
  const proposal = {
    proposalId: 'req1',
    reviewers: [
      {
        suggestionId: 'pending',
        name: 'Dr. Pending',
        reviewStatus: 'materials_sent',
        materialsSentAt: '2026-08-01T00:00:00Z',
        reviewDueReminderEligibility: 'eligible',
      },
      {
        suggestionId: 'submitted',
        name: 'Dr. Submitted',
        reviewReceivedAt: '2026-08-20T00:00:00Z',
        answers: [],
      },
    ],
    reviewSynthesis: null,
    reviewSynthesisState: {
      current: false,
      status: 'not_started',
      ready: true,
      canRunManually: true,
      submittedCount: 1,
      blockingCount: 0,
    },
  };
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [proposal] }),
  });

  render(<ReviewsTab requestId="req1" previewReadOnly />);

  const reminder = await screen.findByRole('button', { name: 'Send reminder' });
  const manualEntry = screen.getByRole('button', { name: 'Enter review manually' });
  const synthesis = screen.getByRole('button', { name: 'Generate synthesis' });
  expect(reminder).toBeDisabled();
  expect(reminder).toHaveAttribute('title', 'Reminders are disabled in read-only Preview');
  expect(manualEntry).toBeDisabled();
  expect(manualEntry).toHaveAttribute('title', 'Manual review entry is disabled in read-only Preview');
  expect(synthesis).toBeDisabled();
  expect(synthesis).toHaveAttribute('title', 'Synthesis generation is disabled in read-only Preview');
  expect(screen.getByRole('button', { name: 'Word (.docx)' })).toBeEnabled();

  fireEvent.click(reminder);
  fireEvent.click(manualEntry);
  fireEvent.click(synthesis);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/Recording a complete review/i)).not.toBeInTheDocument();
});

// Writeup paragraphs card (Reviews Tab Phase II Slice 1,
// docs/plans/REVIEWS_TAB_WRITEUP_PARAGRAPHS_PLAN_2026-09-14.md §4.4).
const WRITEUP_REVIEWERS = [
  {
    suggestionId: 'w1',
    name: 'Carey Nadell',
    reviewReceivedAt: '2026-06-20T00:00:00Z',
    reviewerOverallAssessment: 5,
    academicRank: 'Associate Professor',
    mainInstitution: 'Dartmouth',
    keywords: 'microbial ecology; evolutionary dynamics',
  },
];

test('renders the Writeup paragraphs card below Synthesis with underlined names from runs, not model strings', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: WRITEUP_REVIEWERS }] }),
  });

  render(<ReviewsTab requestId="req1" />);

  expect(await screen.findByText('Writeup paragraphs')).toBeInTheDocument();
  expect(screen.getByText('We received one review with a score of Excellent.')).toBeInTheDocument();
  const underlinedName = screen.getByText('Carey Nadell', { selector: 'u' });
  expect(underlinedName.tagName).toBe('U');
  expect(screen.getByText(/Nadell has expertise in microbial ecology and evolutionary dynamics\./)).toBeInTheDocument();

  // Card placement: directly below the (second) Synthesis card.
  const synthesisHeading = screen.getByText('AI Synthesis');
  const writeupHeading = screen.getByText('Writeup paragraphs');
  // synthesisHeading precedes writeupHeading in document order.
  expect(
    synthesisHeading.compareDocumentPosition(writeupHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test('renders padded source names without spaces before reviewer-clause punctuation', () => {
  render(
    <WriteupParagraphsCard
      reviewers={[{
        ...WRITEUP_REVIEWERS[0],
        name: ' Jeroen Roelofs ',
        academicRank: 'Professor',
        mainInstitution: 'University of Kansas Medical Center',
      }]}
      synthesis={null}
      synthesisCurrent={false}
    />,
  );

  const underlinedName = screen.getByText('Jeroen Roelofs', { selector: 'u' });
  expect(underlinedName.textContent).toBe('Jeroen Roelofs');
  expect(underlinedName.parentElement.textContent).toBe(
    'The reviewer was Jeroen Roelofs, a professor at University of Kansas Medical Center.',
  );
});

test('renders a no-recorded-expertise warning for a submitted reviewer with neither keywords nor areaOfExpertise', () => {
  render(
    <WriteupParagraphsCard
      reviewers={[{
        ...WRITEUP_REVIEWERS[0],
        name: 'Applicant Pick',
        keywords: undefined,
      }]}
      synthesis={null}
      synthesisCurrent={false}
    />,
  );

  expect(screen.getByText(
    'Applicant Pick has no recorded expertise, so the expertise sentence omits them. '
    + 'Add keywords or an area of expertise to their reviewer record.',
  )).toBeInTheDocument();
});

test('does not render the Writeup paragraphs card when no review is submitted', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{ proposalId: 'req1', reviewers: [{ suggestionId: 'p1', name: 'Dr. Pending', reviewStatus: 'materials_sent' }] }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  await screen.findByText(/No reviews submitted yet/i);
  expect(screen.queryByText('Writeup paragraphs')).not.toBeInTheDocument();
});

test('Copy writes text/html and text/plain via ClipboardItem when available', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: WRITEUP_REVIEWERS }] }),
  });

  const writeMock = jest.fn().mockResolvedValue(undefined);
  const originalClipboard = navigator.clipboard;
  const originalClipboardItem = window.ClipboardItem;
  Object.defineProperty(navigator, 'clipboard', {
    value: { write: writeMock, writeText: jest.fn() },
    configurable: true,
  });
  window.ClipboardItem = function ClipboardItem(items) { this.items = items; };

  render(<ReviewsTab requestId="req1" />);
  const copyButton = await screen.findByRole('button', { name: 'Copy' });
  fireEvent.click(copyButton);
  await waitFor(() => expect(writeMock).toHaveBeenCalledTimes(1));
  const [[items]] = writeMock.mock.calls;
  expect(items[0].items['text/html']).toBeInstanceOf(Blob);
  expect(items[0].items['text/plain']).toBeInstanceOf(Blob);
  await screen.findByRole('button', { name: 'Copied' });

  Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true });
  window.ClipboardItem = originalClipboardItem;
});

test('Copy falls back to writeText when ClipboardItem is unavailable', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: WRITEUP_REVIEWERS }] }),
  });

  const writeTextMock = jest.fn().mockResolvedValue(undefined);
  const originalClipboard = navigator.clipboard;
  const originalClipboardItem = window.ClipboardItem;
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: writeTextMock },
    configurable: true,
  });
  delete window.ClipboardItem;

  render(<ReviewsTab requestId="req1" />);
  const copyButton = await screen.findByRole('button', { name: 'Copy' });
  fireEvent.click(copyButton);
  await waitFor(() => expect(writeTextMock).toHaveBeenCalledTimes(1));
  expect(writeTextMock).toHaveBeenCalledWith(expect.stringContaining('We received one review with a score of Excellent.'));
  await screen.findByRole('button', { name: 'Copied' });

  Object.defineProperty(navigator, 'clipboard', { value: originalClipboard, configurable: true });
  window.ClipboardItem = originalClipboardItem;
});

test('Writeup paragraphs card shows an unlabelled-rating warning as a muted line', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewers: [{
          suggestionId: 'legacy',
          name: 'Dr. Legacy',
          reviewReceivedAt: '2026-06-20T00:00:00Z',
          reviewerOverallAssessment: 99,
        }],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  expect(await screen.findByText('Writeup paragraphs')).toBeInTheDocument();
  expect(screen.getByText(/Dr\. Legacy's overall rating has no label and was left out of the score tally\./)).toBeInTheDocument();
});

// Slice 2 (plan §4.3): model-authored themes/quotations rendered from the
// stored synthesis, verified at the read boundary.
test('renders verified themes and quotations from a current synthesis', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewSynthesisState: { current: true },
        reviewSynthesis: {
          writeupThemes: 'Reviewers were broadly positive about the approach.',
          writeupQuotations: [
            { questionKey: 'q1', quote: 'This is outstanding and rigorous work.' },
          ],
        },
        reviewers: [{
          ...WRITEUP_REVIEWERS[0],
          answers: [{ questionKey: 'q1', questionType: 'richtext', answerText: 'This is outstanding and rigorous work.' }],
        }],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  expect(await screen.findByText('Reviewers were broadly positive about the approach.')).toBeInTheDocument();
  expect(screen.getByText('The most positive reviewer said: "This is outstanding and rigorous work."')).toBeInTheDocument();
  expect(screen.queryByText(/Regenerate synthesis to add writeup themes/i)).not.toBeInTheDocument();
});

test('shows the Regenerate hint when synthesis is current but predates writeupThemes', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewSynthesisState: { current: true },
        reviewSynthesis: { writeupThemes: '', writeupQuotations: [] },
        reviewers: WRITEUP_REVIEWERS,
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  expect(await screen.findByText(/Regenerate synthesis to add writeup themes/i)).toBeInTheDocument();
});

test('does not show the Regenerate hint when the synthesis is stale (current === false), even with empty themes', async () => {
  // Discriminating: the hint is gated on `synthesisCurrent === true` (strict
  // equality, not truthiness), so a stale-but-empty synthesis must NOT show
  // the hint — the Synthesis card's own stale banner already covers that
  // case, and duplicating it here would be misleading (regenerating won't
  // "add" the fields, it'll refresh a stale run).
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewSynthesisState: { current: false },
        reviewSynthesis: { writeupThemes: '', writeupQuotations: [] },
        reviewers: WRITEUP_REVIEWERS,
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  await screen.findByText('Writeup paragraphs');
  expect(screen.queryByText(/Regenerate synthesis to add writeup themes/i)).not.toBeInTheDocument();
});

test('does not show the Regenerate hint when there is no stored synthesis at all', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{ proposalId: 'req1', reviewSynthesis: null, reviewSynthesisState: null, reviewers: WRITEUP_REVIEWERS }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  await screen.findByText('Writeup paragraphs');
  expect(screen.queryByText(/Regenerate synthesis to add writeup themes/i)).not.toBeInTheDocument();
});

test('shows the dropped-quotation count when a quote fails provenance verification', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({
      success: true,
      proposals: [{
        proposalId: 'req1',
        reviewSynthesisState: { current: true },
        reviewSynthesis: {
          writeupThemes: 'Fine work overall.',
          writeupQuotations: [{ questionKey: 'q1', quote: 'This quote does not appear anywhere.' }],
        },
        reviewers: [{ ...WRITEUP_REVIEWERS[0], answers: [{ questionKey: 'q1', answerText: 'Something else entirely.' }] }],
      }],
    }),
  });

  render(<ReviewsTab requestId="req1" />);
  await screen.findByText('Writeup paragraphs');
  expect(screen.getByText(/1 quotation\(s\) could not be matched to a review and were omitted\./)).toBeInTheDocument();
});

test('Copy label resets to "Copy" when the composed content changes', async () => {
  fetch.mockImplementation((url) => {
    const isReq2 = String(url).includes('proposalId=req2');
    const reviewers = isReq2
      ? [{ ...WRITEUP_REVIEWERS[0], name: 'Different Reviewer' }]
      : WRITEUP_REVIEWERS;
    return Promise.resolve({
      ok: true,
      json: async () => ({ success: true, proposals: [{ proposalId: isReq2 ? 'req2' : 'req1', reviewers }] }),
    });
  });

  const writeMock = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { write: writeMock, writeText: jest.fn() },
    configurable: true,
  });
  window.ClipboardItem = function ClipboardItem(items) { this.items = items; };

  const { rerender } = render(<ReviewsTab requestId="req1" />);
  const copyButton = await screen.findByRole('button', { name: 'Copy' });
  fireEvent.click(copyButton);
  await screen.findByRole('button', { name: 'Copied' });

  // A different requestId re-fetches and composes different HTML — the stale
  // "Copied" label must not survive that content change.
  rerender(<ReviewsTab requestId="req2" />);
  await screen.findByText('Different Reviewer', { selector: 'u' });
  await screen.findByRole('button', { name: 'Copy' });
});

// Direct card mounts isolate its content-generation guard. Parent refresh
// continuity is covered in reviews-tab-refresh-lifecycle.test.js; these cases
// specifically change the composed text before the clipboard promise settles.
const DIFFERENT_WRITEUP_REVIEWERS = [
  { ...WRITEUP_REVIEWERS[0], name: 'Different Reviewer' },
];

test('a stale in-flight copy resolving AFTER the html changes leaves the label at "Copy", not "Copied" (Codex adversarial review)', async () => {
  // Discriminating: the clipboard write never settles until AFTER the
  // composed html changes (simulating a permission-prompt stall while the
  // roster re-fetches). Without a generation guard, the stale resolution
  // would set copyState to 'copied' for content no longer on the clipboard.
  let resolveWrite;
  const writeMock = jest.fn(() => new Promise((resolve) => { resolveWrite = resolve; }));
  Object.defineProperty(navigator, 'clipboard', {
    value: { write: writeMock, writeText: jest.fn() },
    configurable: true,
  });
  window.ClipboardItem = function ClipboardItem(items) { this.items = items; };

  const { rerender } = render(<WriteupParagraphsCard reviewers={WRITEUP_REVIEWERS} synthesis={{}} />);
  const copyButton = await screen.findByRole('button', { name: 'Copy' });
  fireEvent.click(copyButton);
  await waitFor(() => expect(writeMock).toHaveBeenCalledTimes(1));

  // Change the composed html BEFORE the in-flight clipboard promise settles
  // — this bumps the generation counter via the html-change effect.
  rerender(<WriteupParagraphsCard reviewers={DIFFERENT_WRITEUP_REVIEWERS} synthesis={{}} />);
  await screen.findByText('Different Reviewer', { selector: 'u' });
  await screen.findByRole('button', { name: 'Copy' });

  // Now resolve the STALE write promise.
  await act(async () => {
    resolveWrite(undefined);
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copied' })).not.toBeInTheDocument();
});

test('a stale in-flight copy REJECTING after the html changes also leaves the label at "Copy", not "Copy failed" (Codex adversarial review)', async () => {
  let rejectWrite;
  const writeMock = jest.fn(() => new Promise((_resolve, reject) => { rejectWrite = reject; }));
  Object.defineProperty(navigator, 'clipboard', {
    value: { write: writeMock, writeText: jest.fn() },
    configurable: true,
  });
  window.ClipboardItem = function ClipboardItem(items) { this.items = items; };

  const { rerender } = render(<WriteupParagraphsCard reviewers={WRITEUP_REVIEWERS} synthesis={{}} />);
  const copyButton = await screen.findByRole('button', { name: 'Copy' });
  fireEvent.click(copyButton);
  await waitFor(() => expect(writeMock).toHaveBeenCalledTimes(1));

  rerender(<WriteupParagraphsCard reviewers={DIFFERENT_WRITEUP_REVIEWERS} synthesis={{}} />);
  await screen.findByText('Different Reviewer', { selector: 'u' });
  await screen.findByRole('button', { name: 'Copy' });

  await act(async () => {
    rejectWrite(new Error('permission prompt dismissed'));
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Copy failed — try again' })).not.toBeInTheDocument();
});

test('Copy stays enabled in read-only Preview (client-only clipboard write, no server mutation)', async () => {
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ success: true, proposals: [{ proposalId: 'req1', reviewers: WRITEUP_REVIEWERS }] }),
  });

  render(<ReviewsTab requestId="req1" previewReadOnly />);
  const copyButton = await screen.findByRole('button', { name: 'Copy' });
  expect(copyButton).toBeEnabled();
});

test('a synthesis blocker links to its individual Track row', async () => {
  fetch.mockResolvedValue({ ok: true, json: async () => ({ success: true, proposals: [{
    proposalId: 'req1', reviewers: [], reviewSynthesisState: { ready: false, blockingCount: 1,
      blockers: [{ suggestionId: 'S9', name: 'Theo', reason: 'active_invitation' }] },
  }] }) });
  render(<ReviewsTab requestId="req1" trackHref={{ pathname: '/workbench/req1', query: { sub: 'track' } }} />);
  expect(await screen.findByRole('link', { name: 'Open Theo in Track' }))
    .toHaveAttribute('href', '/workbench/req1?sub=track&focusReviewer=S9');
});
