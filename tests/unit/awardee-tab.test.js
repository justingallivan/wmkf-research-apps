/**
 * @jest-environment jsdom
 *
 * AwardeeTab (chunk 3d) — staff orchestration: load recipients → generate
 * abstract → send invite. Drives the three grantee-deliverables endpoints.
 */
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';
import AwardeeTab from '../../shared/components/workbench/AwardeeTab';
import { put } from '@vercel/blob/client';
import {
  GRANTEE_INVITE_SEED_BODY,
  GRANTEE_INVITE_SEED_SUBJECT,
} from '../../lib/seed/email-defaults/grantee-invite';
import { fillInviteBody, fillInviteSubject } from '../../shared/config/granteeInviteEmail';

// AwardeeTab reads the logged-in PD's saved custom invite body + profile identity
// via useProfile. Mock the context so the component renders in isolation;
// mockPreferences/mockProfileId are mutable per-test (the "mock" prefix lets the
// jest.mock factory reference them) so profile-switch behavior is testable.
let mockPreferences = {};
let mockProfileId = 'p1';
const mockSetPreference = jest.fn();
const mockDeletePreference = jest.fn();
jest.mock('../../shared/context/ProfileContext', () => ({
  useProfile: () => ({
    preferences: mockPreferences,
    currentProfile: { id: mockProfileId },
    setPreference: mockSetPreference,
    deletePreference: mockDeletePreference,
  }),
}));
jest.mock('@vercel/blob/client', () => ({ put: jest.fn() }));
jest.mock('../../shared/components/external/GranteeAbstractEditor', () => ({
  __esModule: true,
  default: ({ value, htmlValue, onChange, disabled, invalid, ariaLabel, toolbarLabel = 'Abstract formatting' }) => (
    <div>
      <div role="toolbar" aria-label={toolbarLabel} />
      <textarea
        aria-label={ariaLabel}
        aria-invalid={invalid ? 'true' : 'false'}
        data-html-value={htmlValue}
        value={value}
        readOnly={disabled}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  ),
}));
beforeEach(() => {
  mockPreferences = {};
  mockProfileId = 'p1';
  mockSetPreference.mockReset();
  mockDeletePreference.mockReset();
  put.mockReset().mockResolvedValue({ pathname: 'portal-staging/staff/x' });
});

const REQ = '11111111-1111-1111-1111-111111111111';

const CYCLE_CTX = { cycleCode: 'J26', cycleLabel: 'June 2026' };

function defaultEmailDefaults(overrides = {}) {
  const subject = overrides.subject ?? GRANTEE_INVITE_SEED_SUBJECT;
  const body = overrides.body ?? GRANTEE_INVITE_SEED_BODY;
  return {
    subject,
    body,
    configured: subject.trim() !== '' && body.trim() !== '',
    unavailable: false,
    ...overrides,
  };
}

function wireFetch({
  generateOk = true,
  sendOk = true,
  websiteOk = true,
  abstract = null,
  saveOk = true,
  staleSave = false,
  staleServerAbstract = null,
  emailDefaults = defaultEmailDefaults(),
  sentInvitedAt = '2026-08-09T16:00:00Z',
  failAbstractReloadAfterSend = false,
  replaceOk = true,
  replaceFailures = 0,
  replaceFailureCode = 'stale',
  replaceNonce = 'bbbbbbbb',
} = {}) {
  // Stateful effective-abstract mock (S278): GET returns the current state, the
  // generate POST seeds the draft, and PUT persists a PD edit so the editor flow
  // round-trips like the real route.
  const state = {
    effective: abstract?.effective ?? '',
    effectiveHtml: abstract?.effectiveHtml ?? (abstract?.effective ? `<p>${abstract.effective}</p>` : ''),
    effectiveField: abstract?.effectiveField ?? null,
    etag: abstract?.etag ?? 'W/"1"',
    status: abstract?.status ?? null,
    editable: abstract?.editable ?? true,
    // Grantee submission fields — absent/false unless a test supplies them.
    caption: abstract?.caption ?? null,
    captionHtml: abstract?.captionHtml ?? '',
    imageRef: abstract?.imageRef ?? null,
    imageUrl: abstract?.imageUrl ?? null,
    hasImage: abstract?.hasImage ?? false,
    submittedAt: abstract?.submittedAt ?? null,
    invitedAt: abstract?.invitedAt ?? null,
    remindedAt: abstract?.remindedAt ?? null,
    invitationSent: false,
    // Server-computed staff-replace capability + the package etag (S412).
    canReplace: abstract?.canReplace ?? false,
    deliverableEtag: abstract?.deliverableEtag ?? 'W/"d1"',
    // PI/Co-PI byline for the pre-send visual check. Resolution succeeds by
    // default; tests override to exercise the empty and unverified branches.
    pi: abstract?.pi ?? null,
    coPIs: abstract?.coPIs ?? [],
    bylineNames: abstract?.bylineNames ?? null,
    bylineUnavailable: abstract?.bylineUnavailable ?? false,
  };
  let staleSavePending = staleSave;
  let replaceFailuresRemaining = replaceFailures;
  global.fetch = jest.fn(async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/api/email-defaults/grantee-invite')) {
      return { ok: true, json: async () => emailDefaults };
    }
    if (u.includes('/grantee-deliverables/recipients')) {
      return { ok: true, json: async () => ({
        pi: { name: 'Monika Raj', email: 'monika.raj@emory.edu', hasEmail: true },
        liaison: { name: 'Lorena McLaren', email: 'lorena.mclaren@emory.edu', hasEmail: true },
      }) };
    }
    if (u.includes('/grantee-deliverables/abstract')) {
      if ((opts.method || 'GET') === 'PUT') {
        if (staleSavePending) {
          staleSavePending = false;
          if (staleServerAbstract) {
            state.effective = staleServerAbstract.effective;
            state.effectiveHtml = staleServerAbstract.effectiveHtml;
            state.effectiveField = staleServerAbstract.effectiveField;
            state.etag = staleServerAbstract.etag;
            state.status = staleServerAbstract.status;
            state.editable = staleServerAbstract.editable;
          }
          // Mirrors the route's 409 stale body, which drives the separate
          // conflict-snapshot load without replacing the working editor value.
          return { ok: false, status: 409, json: async () => ({ error: 'The abstract changed since you loaded it.', code: 'stale' }) };
        }
        if (!saveOk) return { ok: false, status: 500, json: async () => ({ error: 'Could not save the abstract.' }) };
        const b = JSON.parse(opts.body);
        state.effective = b.text;
        state.effectiveHtml = `<p>${b.text}</p>`;
        state.etag = 'W/"saved"';
        return { ok: true, json: async () => ({ ok: true, field: state.effectiveField || 'formatted', etag: state.etag, status: state.status }) };
      }
      if (state.invitationSent && failAbstractReloadAfterSend) {
        throw new Error('reload failed');
      }
      return { ok: true, json: async () => ({
        effective: state.effective, effectiveHtml: state.effectiveHtml, effectiveField: state.effectiveField,
        etag: state.etag, status: state.status, editable: state.editable,
        caption: state.caption, captionHtml: state.captionHtml, imageRef: state.imageRef,
        imageUrl: state.imageUrl, hasImage: state.hasImage,
        submittedAt: state.submittedAt,
        invitedAt: state.invitedAt, remindedAt: state.remindedAt,
        canReplace: state.canReplace, deliverableEtag: state.deliverableEtag,
        pi: state.pi, coPIs: state.coPIs,
        bylineNames: state.bylineNames, bylineUnavailable: state.bylineUnavailable,
      }) };
    }
    if (u.includes('/grantee-deliverables/replacement-upload-token')) {
      return { ok: true, json: async () => ({
        ok: true,
        stagingId: 'stage-1',
        pathname: 'portal-staging/staff/x',
        clientToken: 'client-token',
        contentType: 'image/png',
      }) };
    }
    if (u.includes('/grantee-deliverables/replace-submission')) {
      if (!replaceOk || replaceFailuresRemaining > 0) {
        if (replaceFailuresRemaining > 0) replaceFailuresRemaining -= 1;
        return {
          ok: false,
          status: replaceFailureCode === 'staging_expired' ? 410 : 409,
          json: async () => ({
            error: replaceFailureCode === 'staging_expired'
              ? 'The temporary image upload expired.'
              : 'This package changed since you loaded it.',
            code: replaceFailureCode,
          }),
        };
      }
      // Mirror the service: an absent caption field leaves it alone, and a new
      // image lands as a fresh nonce ref (which is what re-keys the inline img).
      const payload = JSON.parse(opts.body);
      if (Object.prototype.hasOwnProperty.call(payload, 'caption')) {
        state.caption = payload.caption;
        state.captionHtml = String(state.caption).replace(/^\*([^*]+)\*$/, '<em>$1</em>');
      }
      if (payload.stagingId) {
        state.imageRef = `1002365_grantee_image_${replaceNonce}.png`;
        state.hasImage = true;
      }
      state.deliverableEtag = 'W/"d2"';
      return { ok: true, json: async () => ({
        ok: true, caption: state.caption, imageRef: state.imageRef,
        etag: state.deliverableEtag, status: state.status,
      }) };
    }
    if (u.includes('/grantee-deliverables/generate')) {
      if (generateOk) {
        state.effective = 'The team will study the thing in a long enough abstract.';
        state.effectiveHtml = '<p>The team will study the thing in a long enough abstract.</p>';
        state.effectiveField = 'formatted';
        state.status = 100000000;
      }
      return generateOk
        ? { ok: true, json: async () => ({ abstractFormatted: state.effective, status: 100000000 }) }
        : { ok: false, status: 500, json: async () => ({ error: 'no applicant abstract' }) };
    }
    if (u.includes('/grantee-deliverables/send-invite')) {
      if (sendOk) {
        state.status = 100000001;
        state.invitedAt = sentInvitedAt;
        state.invitationSent = true;
      }
      return sendOk
        ? { ok: true, json: async () => ({ ok: true, status: 100000001 }) }
        : { ok: false, status: 500, json: async () => ({ error: 'send failed' }) };
    }
    if (u.includes('/grantee-deliverables/preview-invite')) {
      return { ok: true, json: async () => ({ html: '<p>Dear Professor [Name],</p><a>Open the Grantee Portal</a>' }) };
    }
    if (u.includes('/grantee-deliverables/website-html')) {
      return websiteOk
        ? { ok: true, json: async () => ({ requestId: REQ, html: '<article class="grantee-award"><strong>Emory University</strong></article>' }) }
        : { ok: false, status: 500, json: async () => ({ error: 'no request found' }) };
    }
    throw new Error(`unexpected fetch ${u}`);
  });
}

afterEach(() => { if (global.fetch?.mockRestore) global.fetch.mockRestore(); });

// Sending is now behind a confirm modal: the page button OPENS it, the modal
// button commits. Tests that exercise a real send go through both.
//
// The page button is disabled until the subject and body have been seeded from
// the email defaults, which commits in effects AFTER the abstract that
// readyRender waits for. A synchronous click in that window is a no-op and no
// dialog opens (CI flakes on PRs #398 and #409, ~2x slower test durations), so
// wait for the button to be enabled before clicking it.
async function openSendModal() {
  const pageButton = screen.getByRole('button', { name: /send invitation/i });
  await waitFor(() => expect(pageButton).toBeEnabled());
  fireEvent.click(pageButton);
  return screen.findByRole('dialog', { name: 'Send invitation' });
}

function confirmSendInModal() {
  const dialog = screen.getByRole('dialog', { name: 'Send invitation' });
  fireEvent.click(within(dialog).getByRole('button', { name: /send invitation/i }));
}


test('loads recipients on mount and pre-fills To/Cc', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  expect(screen.getByLabelText('Cc email')).toHaveValue('lorena.mclaren@emory.edu');
  expect(screen.getByText(/Status:/)).toHaveTextContent('Not started');
  // Send disabled until an abstract is generated
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
});

test('generate shows the abstract, sets status Drafted, and flips the button to Regenerate', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));

  fireEvent.click(screen.getByRole('button', { name: /generate abstract/i }));
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toBeInTheDocument());
  expect(screen.getByText(/Status:/)).toHaveTextContent('Drafted');
  expect(screen.getByRole('button', { name: /regenerate abstract/i })).toBeInTheDocument();
});

test('full flow: generate then send → status Invited + confirmation', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));

  fireEvent.click(screen.getByRole('button', { name: /generate abstract/i }));
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toBeInTheDocument());

  const sendBtn = screen.getByRole('button', { name: /send invitation/i });
  await waitFor(() => expect(sendBtn).toBeEnabled());
  fireEvent.click(sendBtn);
  // The page button only opens the confirm step — nothing has been sent yet.
  expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/send-invite'))).toBe(false);
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  expect(screen.getByText(/Status:/)).toHaveTextContent('Invited');

  // verify the send payload carried the confirmed To/Cc + subject
  const sendCall = global.fetch.mock.calls.find(([u]) => String(u).includes('/send-invite'));
  expect(JSON.parse(sendCall[1].body)).toMatchObject({
    requestId: REQ, toEmail: 'monika.raj@emory.edu', ccEmail: 'lorena.mclaren@emory.edu',
  });
});

test('keeps the liaison copied when staff add an assistant for this invitation', async () => {
  wireFetch({ abstract: ready() });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Cc email')).toHaveValue('lorena.mclaren@emory.edu'));

  fireEvent.change(screen.getByLabelText('Cc email'), {
    target: { value: 'lorena.mclaren@emory.edu, assistant@emory.edu' },
  });
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeEnabled();
  await openSendModal();
  confirmSendInModal();

  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  const sendCall = global.fetch.mock.calls.find(([u]) => String(u).includes('/send-invite'));
  expect(JSON.parse(sendCall[1].body).ccEmail).toBe('lorena.mclaren@emory.edu, assistant@emory.edu');
  expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/api/user-preferences'))).toBe(false);
  expect(mockSetPreference).not.toHaveBeenCalled();
  expect(mockDeletePreference).not.toHaveBeenCalled();
});

test('disables sending if an additional Cc address is invalid', async () => {
  wireFetch({ abstract: ready() });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Cc email')).toHaveValue('lorena.mclaren@emory.edu'));
  fireEvent.change(screen.getByLabelText('Cc email'), {
    target: { value: 'lorena.mclaren@emory.edu, not-an-email' },
  });
  expect(screen.getByText(/enter up to 10 distinct Cc addresses/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
});

test('allows ten distinct Cc addresses but blocks eleven or duplicates', async () => {
  wireFetch({ abstract: ready() });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Cc email')).toHaveValue('lorena.mclaren@emory.edu'));
  const ten = ['lorena.mclaren@emory.edu', ...Array.from({ length: 9 }, (_, i) => `assistant${i}@emory.edu`)];
  fireEvent.change(screen.getByLabelText('Cc email'), { target: { value: ten.join(', ') } });
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeEnabled();

  fireEvent.change(screen.getByLabelText('Cc email'), { target: { value: [...ten, 'another@emory.edu'].join(', ') } });
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();

  fireEvent.change(screen.getByLabelText('Cc email'), {
    target: { value: 'lorena.mclaren@emory.edu, LORENA.MCLAREN@emory.edu' },
  });
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();

  fireEvent.change(screen.getByLabelText('Cc email'), { target: { value: 'monika.raj@emory.edu' } });
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
});

test('successful send reloads the recorded invite date into the status header', async () => {
  wireFetch({
    abstract: {
      effective: 'Ready abstract.', effectiveField: 'formatted', status: 100000000, editable: true,
    },
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));

  await openSendModal();
  confirmSendInModal();

  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  expect(screen.getByText(/Status:/)).toHaveTextContent('Invited');
  expect(screen.getByText(/Invited Aug 9, 2026/)).toBeInTheDocument();
  expect(screen.queryByText('Not yet invited')).not.toBeInTheDocument();
});

test('a failed post-send reload does not turn a successful send into an error', async () => {
  wireFetch({
    abstract: {
      effective: 'Ready abstract.', effectiveField: 'formatted', status: 100000000, editable: true,
    },
    failAbstractReloadAfterSend: true,
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));

  await openSendModal();
  confirmSendInModal();

  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  expect(screen.getByText(/Status:/)).toHaveTextContent('Invited');
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

test('resolves grantee invite subject tokens in compose state and send payload', async () => {
  wireFetch({
    emailDefaults: defaultEmailDefaults({ subject: 'Abstract for {{proposalTitle}}' }),
  });
  render(<AwardeeTab requestId={REQ} context={{ ...CYCLE_CTX, title: 'Quantum Widgets' }} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Abstract for Quantum Widgets'));

  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Legacy [title]' } });
  fireEvent.click(screen.getByRole('button', { name: /generate abstract/i }));
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toBeInTheDocument());

  const dialog = await openSendModal();
  // The modal shows the RESOLVED subject before the PD commits, so what they
  // confirm is what actually goes out.
  expect(within(dialog).getByText('Legacy Quantum Widgets')).toBeInTheDocument();
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  const sendCall = global.fetch.mock.calls.find(([u]) => String(u).includes('/send-invite'));
  expect(JSON.parse(sendCall[1].body).subject).toBe('Legacy Quantum Widgets');
});

test('a generation error surfaces and leaves Send disabled', async () => {
  wireFetch({ generateOk: false });
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  fireEvent.click(screen.getByRole('button', { name: /generate abstract/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/no applicant abstract/i));
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
});

// --- Editable abstract (S278) ---

test('after generate the abstract is editable; editing then Save PUTs text + etag + baseField', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));

  fireEvent.click(screen.getByRole('button', { name: /generate abstract/i }));
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toBeInTheDocument());

  const textarea = screen.getByLabelText('Formatted abstract');
  expect(textarea).not.toHaveAttribute('readonly');
  // Save is disabled until there's an actual edit.
  expect(screen.getByRole('button', { name: /save edits/i })).toBeDisabled();

  fireEvent.change(textarea, { target: { value: 'PD-refined abstract text for the website.' } });
  const saveBtn = screen.getByRole('button', { name: /save edits/i });
  expect(saveBtn).toBeEnabled();
  fireEvent.click(saveBtn);

  await waitFor(() => expect(screen.getByText(/abstract saved/i)).toBeInTheDocument());
  const putCall = global.fetch.mock.calls.find(
    ([u, o]) => String(u).includes('/grantee-deliverables/abstract') && o?.method === 'PUT',
  );
  expect(JSON.parse(putCall[1].body)).toMatchObject({
    requestId: REQ, text: 'PD-refined abstract text for the website.', etag: 'W/"1"', baseField: 'formatted',
  });
});

test('loads a grantee-approved abstract on mount, labeled as the published version', async () => {
  wireFetch({ abstract: { effective: 'Grantee-approved abstract.', effectiveField: 'approved', etag: 'W/"9"', status: 100000003, editable: true } });
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Grantee-approved abstract.'));
  expect(screen.getByText(/this is what publishes to the website/i)).toBeInTheDocument();
});

test('an abstract save failure appears beside the save controls', async () => {
  wireFetch({
    saveOk: false,
    abstract: {
      effective: 'Original abstract.', effectiveField: 'formatted', etag: 'W/"1"', status: 100000000, editable: true,
    },
  });
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Original abstract.'));

  fireEvent.change(screen.getByLabelText('Formatted abstract'), { target: { value: 'Edited abstract.' } });
  const saveButton = screen.getByRole('button', { name: /save edits/i });
  fireEvent.click(saveButton);

  await waitFor(() => {
    expect(within(saveButton.parentElement).getByRole('alert')).toHaveTextContent('Could not save the abstract.');
  });
  expect(screen.getAllByRole('alert')).toHaveLength(1);
});

test('a read-only (status-gated) abstract cannot be saved', async () => {
  wireFetch({ abstract: { effective: 'Locked approved abstract.', effectiveField: 'approved', etag: 'W/"9"', status: 100000006, editable: false } });
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Locked approved abstract.'));
  expect(screen.getByLabelText('Formatted abstract')).toHaveAttribute('readonly');
  expect(screen.getByText(/read-only in the current status/i)).toBeInTheDocument();
});

test('a stale save preserves the unsaved version and can retry against the winning server metadata', async () => {
  wireFetch({
    staleSave: true,
    abstract: {
      effective: 'Original draft.', effectiveHtml: '<p>Original draft.</p>',
      effectiveField: 'formatted', etag: 'W/"1"', status: 100000000, editable: true,
    },
    staleServerAbstract: {
      effective: 'Concurrent approved version.',
      effectiveHtml: '<p>Concurrent <em>approved</em> version.</p>',
      effectiveField: 'approved', etag: 'W/"server"', status: 100000003, editable: true,
    },
  });
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Original draft.'));

  fireEvent.change(screen.getByLabelText('Formatted abstract'), { target: { value: 'My unsaved formatted version.' } });
  fireEvent.click(screen.getByRole('button', { name: /save edits/i }));

  await waitFor(() => expect(screen.getByText(/changed after you loaded it/i)).toBeInTheDocument());
  expect(screen.getByLabelText('Formatted abstract')).toHaveValue('My unsaved formatted version.');
  expect(screen.getByRole('alert')).toHaveTextContent('Concurrent approved version.');
  expect(screen.getByRole('button', { name: /save edits/i })).toBeDisabled();

  fireEvent.click(screen.getByRole('button', { name: /keep my version/i }));
  expect(screen.getByLabelText('Formatted abstract')).toHaveValue('My unsaved formatted version.');
  expect(screen.getByRole('tab', { name: /Submission/ })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('button', { name: /save edits/i }));

  await waitFor(() => expect(screen.getByText('Abstract saved.')).toBeInTheDocument());
  const putCalls = global.fetch.mock.calls.filter(
    ([u, o]) => String(u).includes('/grantee-deliverables/abstract') && o?.method === 'PUT',
  );
  expect(putCalls).toHaveLength(2);
  expect(JSON.parse(putCalls[1][1].body)).toMatchObject({
    text: 'My unsaved formatted version.', etag: 'W/"server"', baseField: 'approved',
  });
});

test('a stale save replaces the editor only after the PD chooses the server version', async () => {
  wireFetch({
    staleSave: true,
    abstract: {
      effective: 'Original draft.', effectiveHtml: '<p>Original draft.</p>',
      effectiveField: 'formatted', etag: 'W/"1"', status: 100000000, editable: true,
    },
    staleServerAbstract: {
      effective: 'Concurrent server version.', effectiveHtml: '<p>Concurrent server version.</p>',
      effectiveField: 'formatted', etag: 'W/"server"', status: 100000000, editable: true,
    },
  });
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Original draft.'));

  fireEvent.change(screen.getByLabelText('Formatted abstract'), { target: { value: 'My unsaved version.' } });
  fireEvent.click(screen.getByRole('button', { name: /save edits/i }));
  await waitFor(() => expect(screen.getByRole('button', { name: /replace with server version/i })).toBeInTheDocument());
  expect(screen.getByLabelText('Formatted abstract')).toHaveValue('My unsaved version.');

  fireEvent.click(screen.getByRole('button', { name: /replace with server version/i }));
  expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Concurrent server version.');
  expect(screen.getByRole('button', { name: /save edits/i })).toBeDisabled();
  expect(screen.queryByText(/changed after you loaded it/i)).not.toBeInTheDocument();
});

test('a late stale-save response from a previous request cannot install conflict state', async () => {
  const requestA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const requestB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  let resolveSaveA;
  const saveA = new Promise((resolve) => { resolveSaveA = resolve; });

  global.fetch = jest.fn(async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/api/email-defaults/grantee-invite')) {
      return { ok: true, json: async () => defaultEmailDefaults() };
    }
    if (u.includes('/grantee-deliverables/recipients')) {
      return { ok: true, json: async () => ({ pi: {}, liaison: {} }) };
    }
    if (u.includes('/grantee-deliverables/abstract') && opts.method === 'PUT') {
      return saveA;
    }
    if (u.includes('/grantee-deliverables/abstract')) {
      const isA = u.includes(requestA);
      const text = isA ? 'Request A draft.' : 'Request B draft.';
      return { ok: true, json: async () => ({
        effective: text,
        effectiveHtml: `<p>${text}</p>`,
        effectiveField: 'formatted', etag: isA ? 'W/"a"' : 'W/"b"',
        status: 100000000, editable: true,
      }) };
    }
    throw new Error(`unexpected fetch ${u}`);
  });

  const { rerender } = render(<AwardeeTab requestId={requestA} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Request A draft.'));
  fireEvent.change(screen.getByLabelText('Formatted abstract'), { target: { value: 'Unsaved A edit.' } });
  fireEvent.click(screen.getByRole('button', { name: /save edits/i }));

  rerender(<AwardeeTab requestId={requestB} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Request B draft.'));
  await act(async () => {
    resolveSaveA({ ok: false, status: 409, json: async () => ({ code: 'stale', error: 'stale A' }) });
    await saveA;
  });

  expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Request B draft.');
  expect(screen.queryByText(/changed after you loaded it/i)).not.toBeInTheDocument();
});

test('staff save blocks Markdown over the shared limit without truncating it', async () => {
  wireFetch({ abstract: {
    effective: 'Original draft.', effectiveHtml: '<p>Original draft.</p>',
    effectiveField: 'formatted', etag: 'W/"1"', status: 100000000, editable: true,
  } });
  render(<AwardeeTab requestId={REQ} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Original draft.'));
  const overLimit = 'x'.repeat(20001);
  fireEvent.change(screen.getByLabelText('Formatted abstract'), { target: { value: overLimit } });

  expect(screen.getByLabelText('Formatted abstract')).toHaveValue(overLimit);
  expect(screen.getByLabelText('Formatted abstract')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('button', { name: /save edits/i })).toBeDisabled();
});

test('default invitation copy is the PD-voice template (subject + body)', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());

  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue(GRANTEE_INVITE_SEED_SUBJECT));
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Dear Professor Raj,/));
  const body = screen.getByLabelText('Email body').value;
  expect(body).toMatch(/^Dear Professor Raj,/);
  expect(body).toContain('post an abstract on the Foundation’s website describing your award entitled “{{proposalTitle}}”');
  expect(body).toContain('lightly edited to conform to the style that the Foundation uses in its publications');
  expect(body).toMatch(/no later than COB [A-Z][a-z]+ \d{1,2}, \d{4}/);
  expect(body).toContain('we will assume that we have your concurrence to post the draft as written');
  expect(body).toContain('agreed to acknowledge'); // acknowledgment-of-support paragraph
  expect(body).not.toContain('[Program Director name]'); // server appends the canonical assigned-PD signature
  // Body-only invariant: the body ends with the "Thank you," closing salutation; the
  // server appends the SIGNATURE block after it (no signature lines in the body).
  expect(body.trimEnd()).toMatch(/Thank you,$/);
  expect(body).toContain('additional information.');
});

test('Preview email renders into a new tab without sending (no send-invite call)', async () => {
  wireFetch();
  const doc = { write: jest.fn(), close: jest.fn() };
  const openSpy = jest.spyOn(window, 'open').mockReturnValue({ document: doc });

  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());

  fireEvent.click(screen.getByRole('button', { name: /preview email/i }));
  await waitFor(() => expect(openSpy).toHaveBeenCalledWith('', '_blank'));

  // it called the render-only preview endpoint, NOT send-invite
  const calls = global.fetch.mock.calls.map(([u]) => String(u));
  expect(calls.some((u) => u.includes('/preview-invite'))).toBe(true);
  expect(calls.some((u) => u.includes('/send-invite'))).toBe(false);
  const previewCall = global.fetch.mock.calls.find(([u]) => String(u).includes('/preview-invite'));
  expect(JSON.parse(previewCall[1].body)).toMatchObject({ requestId: REQ });

  // the new tab got the rendered email behind a PREVIEW banner
  const written = doc.write.mock.calls[0][0];
  expect(written).toContain('PREVIEW');
  expect(written).toContain('Open the Grantee Portal');
  openSpy.mockRestore();
});

test('a preview for request A cannot open after the component switches to request B', async () => {
  const requestA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const requestB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  let resolveA;
  let resolveB;
  const h = mountReadyFetch();
  h.preview = (_url, opts) => new Promise((resolve) => {
    const request = JSON.parse(opts.body).requestId;
    if (request === requestA) resolveA = resolve;
    else resolveB = resolve;
  });
  const openSpy = jest.spyOn(window, 'open').mockReturnValue({ document: { write: jest.fn(), close: jest.fn() } });
  const { rerender } = render(<AwardeeTab requestId={requestA} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /preview email/i }));
  await waitFor(() => expect(resolveA).toBeDefined());

  rerender(<AwardeeTab requestId={requestB} context={CYCLE_CTX} />);
  fireEvent.click(screen.getByRole('button', { name: /preview email/i }));
  await waitFor(() => expect(resolveB).toBeDefined());
  await act(async () => resolveB({ ok: true, json: async () => ({ html: '<p>B</p>' }) }));
  expect(openSpy).toHaveBeenCalledTimes(1);
  await act(async () => resolveA({ ok: true, json: async () => ({ html: '<p>A</p>' }) }));
  expect(openSpy).toHaveBeenCalledTimes(1);
  openSpy.mockRestore();
});

test('stale preview rejection after unmount does not report a false error', async () => {
  let rejectPreview;
  const h = mountReadyFetch();
  h.preview = () => new Promise((_resolve, reject) => { rejectPreview = reject; });
  const { unmount } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /preview email/i }));
  await waitFor(() => expect(rejectPreview).toBeDefined());
  unmount();
  await act(async () => rejectPreview(new Error('late failure')));
});

test('only the latest preview attempt may open, even for the same request and profile', async () => {
  const pending = [];
  const h = mountReadyFetch();
  h.preview = () => new Promise((resolve) => pending.push(resolve));
  const openSpy = jest.spyOn(window, 'open').mockReturnValue({ document: { write: jest.fn(), close: jest.fn() } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  const preview = screen.getByRole('button', { name: /preview email/i });
  fireEvent.click(preview);
  fireEvent.click(preview);
  await waitFor(() => expect(pending).toHaveLength(2));
  await act(async () => pending[1]({ ok: true, json: async () => ({ html: '<p>latest</p>' }) }));
  await act(async () => pending[0]({ ok: true, json: async () => ({ html: '<p>stale</p>' }) }));
  expect(openSpy).toHaveBeenCalledTimes(1);
  openSpy.mockRestore();
});

test('profile change invalidates a pending preview before it opens', async () => {
  let resolvePreview;
  const h = mountReadyFetch();
  h.preview = () => new Promise((resolve) => { resolvePreview = resolve; });
  const openSpy = jest.spyOn(window, 'open');
  const { rerender } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /preview email/i }));
  await waitFor(() => expect(resolvePreview).toBeDefined());
  mockProfileId = 'p2';
  rerender(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await act(async () => resolvePreview({ ok: true, json: async () => ({ html: '<p>stale</p>' }) }));
  expect(openSpy).not.toHaveBeenCalled();
  openSpy.mockRestore();
});

// --- Deliverable outputs (chunk 8 b/c; Close-out pane since S412) ---

// The outputs moved out of the shared footer into the third pane, so every test
// below must open it first. Waits on the tab rather than assuming a render order.
async function openCloseout() {
  await waitFor(() => expect(screen.getByRole('tab', { name: /Close-out/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('tab', { name: /Close-out/ }));
}

test('Copy website HTML fetches the fragment, shows it, and copies to clipboard', async () => {
  wireFetch();
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  await openCloseout();

  fireEvent.click(screen.getByRole('button', { name: /copy website html/i }));
  await waitFor(() => expect(screen.getByLabelText('Website HTML')).toBeInTheDocument());
  expect(screen.getByLabelText('Website HTML').value).toContain('Emory University');
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('grantee-award'));
  expect(screen.getByText(/copied to the clipboard/i)).toBeInTheDocument();

  const call = global.fetch.mock.calls.find(([u]) => String(u).includes('/website-html'));
  expect(String(call[0])).toContain(`requestId=${REQ}`);
});

test('Copy website HTML still shows the fragment when the clipboard API is unavailable', async () => {
  wireFetch();
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: jest.fn().mockRejectedValue(new Error('blocked')) },
    configurable: true,
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  await openCloseout();
  fireEvent.click(screen.getByRole('button', { name: /copy website html/i }));
  await waitFor(() => expect(screen.getByLabelText('Website HTML')).toBeInTheDocument());
  expect(screen.getByText(/select the text below to copy/i)).toBeInTheDocument();
});

test('a pending clipboard completion after request change cannot show a stale copied message', async () => {
  const requestB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  let resolveClipboard;
  mountReadyFetch();
  const writeText = jest.fn(() => new Promise((resolve) => { resolveClipboard = resolve; }));
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const { rerender } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  await openCloseout();
  fireEvent.click(screen.getByRole('button', { name: /copy website html/i }));
  await waitFor(() => expect(writeText).toHaveBeenCalled());
  rerender(<AwardeeTab requestId={requestB} context={CYCLE_CTX} />);
  await act(async () => resolveClipboard());
  expect(screen.queryByText(/copied to the clipboard/i)).not.toBeInTheDocument();
  expect(screen.queryByText(/select the text below to copy/i)).not.toBeInTheDocument();
});

test('a website-html error surfaces and no fragment is shown', async () => {
  wireFetch({ websiteOk: false });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  await openCloseout();
  fireEvent.click(screen.getByRole('button', { name: /copy website html/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/no request found/i));
  expect(screen.queryByLabelText('Website HTML')).not.toBeInTheDocument();
});

test('Cycle export link targets the cycle-export route for the request cycle', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  await openCloseout();
  const link = screen.getByRole('link', { name: /cycle export/i });
  expect(link).toHaveAttribute('href', '/api/workbench/grantee-deliverables/cycle-export?cycleCode=J26');
  expect(link).toHaveTextContent('June 2026');
  expect(link).toHaveAttribute('target', '_blank');
});

test('Cycle export is unavailable (no link) when the request has no June/December cycle', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={{ cycleCode: null }} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toBeInTheDocument());
  await openCloseout();
  expect(screen.queryByRole('link', { name: /cycle export/i })).not.toBeInTheDocument();
  expect(screen.getByText(/cycle export unavailable/i)).toBeInTheDocument();
});

test('seeds the body from the PD saved custom body (placeholders still filled)', async () => {
  mockPreferences = { grantee_invite_body: 'Hi [Name], your award “[title]” — reply by COB [date]. Custom sign-off.' };
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Hi Raj,/));
  const body = screen.getByLabelText('Email body').value;
  expect(body).toContain('your award “[title]”'); // no awardTitle in CYCLE_CTX → [title] left as-is
  expect(body).toMatch(/COB [A-Z][a-z]+ \d{1,2}, \d{4}/); // COB [date] filled
  expect(body).not.toMatch(/^Dear Professor/); // default NOT used
  expect(screen.getByText(/saved custom body/i)).toBeInTheDocument();
});

test('seeds the subject independently from the PD saved subject, filling the request title', async () => {
  mockPreferences = { grantee_invite_subject: 'Review {{proposalTitle}} soon' };
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={{ ...CYCLE_CTX, title: 'Quantum Study' }} />);

  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Review Quantum Study soon'));
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Dear Professor Raj,/));
  fireEvent.click(screen.getByRole('button', { name: /use shared subject for this email/i }));
  expect(screen.getByLabelText('Subject')).toHaveValue(GRANTEE_INVITE_SEED_SUBJECT);
  expect(mockPreferences.grantee_invite_subject).toBe('Review {{proposalTitle}} soon');
  expect(mockSetPreference).not.toHaveBeenCalled();
  expect(mockDeletePreference).not.toHaveBeenCalled();
});

test('a blank personal subject falls back to Admin; a saved subject can supply a blank Admin subject', async () => {
  mockPreferences = { grantee_invite_subject: '  ' };
  wireFetch();
  const first = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue(GRANTEE_INVITE_SEED_SUBJECT));
  first.unmount();

  mockPreferences = { grantee_invite_subject: 'My subject' };
  wireFetch({
    abstract: ready(),
    emailDefaults: defaultEmailDefaults({ subject: '', configured: false }),
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('My subject'));
  await waitFor(() => expect(screen.getByRole('button', { name: /send invitation/i })).toBeEnabled());
});

test('whitespace-only saved body falls back to the Foundation default', async () => {
  mockPreferences = { grantee_invite_body: '   \n  ' };
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Dear Professor Raj,/));
});

test('blank admin defaults block sending with a not-configured message', async () => {
  wireFetch({
    abstract: { effective: 'Ready abstract.', effectiveField: 'formatted', etag: 'W/"2"', status: 100000000, editable: true },
    emailDefaults: defaultEmailDefaults({ subject: '', body: '', configured: false }),
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toBeInTheDocument());

  expect(screen.getByText(/default not configured/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
  expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/send-invite'))).toBe(false);
});

test('settings-read failure blocks sending with an unavailable message', async () => {
  wireFetch({
    abstract: { effective: 'Ready abstract.', effectiveField: 'formatted', etag: 'W/"2"', status: 100000000, editable: true },
    emailDefaults: defaultEmailDefaults({ subject: '', body: '', configured: false, unavailable: true }),
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText(/settings read failed/i)).toBeInTheDocument());

  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
});

test('"Reset to default" restores the Foundation default over a saved custom body', async () => {
  mockPreferences = { grantee_invite_body: 'Custom body for [Name].' };
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Custom body for Raj\./));
  fireEvent.click(screen.getByRole('button', { name: /use shared wording for this email/i }));
  expect(screen.getByLabelText('Email body').value).toMatch(/^Dear Professor Raj,/);
  // Stays reset — does not bounce back to the custom body on a later effect run.
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.getByLabelText('Email body').value).toMatch(/^Dear Professor Raj,/);
});

// --- Lifecycle (compose-state) regression tests: bugs #1 and #2 (S272) ---

test('switching profile reseeds the body to the new PD saved body (not stale)', async () => {
  mockProfileId = 'pA';
  mockPreferences = { grantee_invite_body: 'Body A for [Name].' };
  wireFetch();
  const { rerender } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Body A for Raj\./));

  mockProfileId = 'pB';
  mockPreferences = { grantee_invite_body: 'Body B for [Name].' };
  rerender(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Body B for Raj\./));
});

test('switching profile never carries one PD saved subject into another PD draft', async () => {
  mockProfileId = 'pA';
  mockPreferences = { grantee_invite_subject: 'A private subject', grantee_invite_body: 'A private body' };
  wireFetch();
  const { rerender } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('A private subject'));

  mockProfileId = 'pB';
  mockPreferences = { grantee_invite_body: 'B private body' };
  rerender(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue(GRANTEE_INVITE_SEED_SUBJECT));
  expect(screen.getByLabelText('Email body')).toHaveValue('B private body');
});

test('one-send subject and body edits send once without changing saved defaults', async () => {
  mockPreferences = {
    grantee_invite_subject: 'Saved subject',
    grantee_invite_body: 'Saved body for [Name].',
  };
  wireFetch({ abstract: ready() });
  const { unmount } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Saved subject'));
  await waitFor(() => expect(screen.getByLabelText('Email body')).toHaveValue('Saved body for Raj.'));

  fireEvent.change(screen.getByLabelText('Subject'), { target: { value: 'Only this email' } });
  fireEvent.change(screen.getByLabelText('Email body'), { target: { value: 'One-time message' } });
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  const sendCall = global.fetch.mock.calls.find(([u]) => String(u).includes('/send-invite'));
  expect(JSON.parse(sendCall[1].body)).toMatchObject({ subject: 'Only this email', bodyText: 'One-time message' });
  expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/api/user-preferences'))).toBe(false);
  expect(mockSetPreference).not.toHaveBeenCalled();
  expect(mockDeletePreference).not.toHaveBeenCalled();

  unmount();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue('Saved subject'));
  await waitFor(() => expect(screen.getByLabelText('Email body')).toHaveValue('Saved body for Raj.'));
});

test('switching profile AFTER editing discards the edit and loads the new PD body (#1)', async () => {
  mockProfileId = 'pA';
  mockPreferences = { grantee_invite_body: 'Body A for [Name].' };
  wireFetch();
  const { rerender } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Body A for Raj\./));

  fireEvent.change(screen.getByLabelText('Email body'), { target: { value: 'half-typed draft for pA' } });
  expect(screen.getByLabelText('Email body').value).toBe('half-typed draft for pA');

  mockProfileId = 'pB';
  mockPreferences = { grantee_invite_body: 'Body B for [Name].' };
  rerender(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  // Identity changed → the edit (provenance: pA) is discarded; pB's body derives.
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Body B for Raj\./));
});

test('initial profile id resolution preserves an in-progress body edit (NI-4)', async () => {
  mockProfileId = null;
  wireFetch();
  const { rerender } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));

  fireEvent.change(screen.getByLabelText('Email body'), { target: { value: 'early draft while profile loads' } });
  expect(screen.getByLabelText('Email body')).toHaveValue('early draft while profile loads');

  mockProfileId = 'user-1';
  rerender(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Subject')).toHaveValue(GRANTEE_INVITE_SEED_SUBJECT));
  expect(screen.getByLabelText('Email body')).toHaveValue('early draft while profile loads');
});

test('late recipients response from a previous request cannot overwrite the current request (NI-5)', async () => {
  const requestA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const requestB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  let resolveA;
  let resolveB;

  global.fetch = jest.fn(async (url) => {
    const u = String(url);
    if (u.includes('/api/email-defaults/grantee-invite')) {
      return { ok: true, json: async () => defaultEmailDefaults() };
    }
    if (u.includes('/grantee-deliverables/abstract')) {
      return { ok: true, json: async () => ({
        effective: '', effectiveField: null, etag: 'W/"1"', status: null, editable: true,
      }) };
    }
    if (!u.includes('/grantee-deliverables/recipients')) {
      throw new Error(`unexpected fetch ${u}`);
    }
    if (u.includes(encodeURIComponent(requestA))) {
      await new Promise((res) => { resolveA = res; });
      return { ok: true, json: async () => ({
        pi: { name: 'Request A', email: 'request-a@example.org' },
        liaison: { email: 'liaison-a@example.org' },
      }) };
    }
    if (u.includes(encodeURIComponent(requestB))) {
      await new Promise((res) => { resolveB = res; });
      return { ok: true, json: async () => ({
        pi: { name: 'Request B', email: 'request-b@example.org' },
        liaison: { email: 'liaison-b@example.org' },
      }) };
    }
    throw new Error(`unexpected requestId ${u}`);
  });

  const { rerender } = render(<AwardeeTab requestId={requestA} context={CYCLE_CTX} />);
  await waitFor(() => expect(resolveA).toBeDefined());

  rerender(<AwardeeTab requestId={requestB} context={CYCLE_CTX} />);
  await waitFor(() => expect(resolveB).toBeDefined());
  resolveB();
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('request-b@example.org'));

  resolveA();
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.getByLabelText('To email')).toHaveValue('request-b@example.org');
  expect(screen.getByLabelText('Cc email')).toHaveValue('liaison-b@example.org');
});

test('reset BEFORE recipients load still fills [Name] when they arrive (#2)', async () => {
  let resolveRecipients;
  global.fetch = jest.fn(async (url) => {
    const u = String(url);
    if (u.includes('/api/email-defaults/grantee-invite')) {
      return { ok: true, json: async () => defaultEmailDefaults() };
    }
    if (u.includes('/grantee-deliverables/abstract')) {
      return { ok: true, json: async () => ({
        effective: '', effectiveField: null, etag: 'W/"1"', status: null, editable: true,
      }) };
    }
    if (u.includes('/grantee-deliverables/recipients')) {
      await new Promise((res) => { resolveRecipients = res; });
      return { ok: true, json: async () => ({ pi: { name: 'Monika Raj', email: 'monika.raj@emory.edu' }, liaison: {} }) };
    }
    throw new Error(`unexpected fetch ${u}`);
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  // Recipients not resolved yet → {{granteeName}} placeholder still present.
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/Dear Professor {{granteeName}},/));

  fireEvent.click(screen.getByRole('button', { name: /use shared wording for this email/i }));
  expect(screen.getByLabelText('Email body').value).toMatch(/Dear Professor {{granteeName}},/);

  resolveRecipients();
  // After recipients land, the reset (foundation, not "edited") refills {{granteeName}}.
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^Dear Professor Raj,/));
});

test('preserves a custom body verbatim incl. leading/trailing whitespace (no trim)', async () => {
  mockPreferences = { grantee_invite_body: '  Hello [Name], spaced body.  ' };
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Email body').value).toMatch(/^ {2}Hello Raj, spaced body\. {2}$/));
});

// ── Grantee submission section (caption + image visibility) ──

const SP_URL = 'https://wmkf.sharepoint.com/sites/grants/Grantee_Uploads/fig.png';

const submitted = (over = {}) => ({
  effective: 'The grantee-approved abstract text.',
  effectiveField: 'approved',
  status: 100000003, // Submitted
  editable: true,
  submittedAt: '2026-07-12T15:04:05Z',
  ...over,
});

test('submission section is hidden entirely pre-submit', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  expect(screen.queryByText('Grantee submission')).not.toBeInTheDocument();
});

test('shows caption and a SharePoint link once submitted', async () => {
  wireFetch({ abstract: submitted({ caption: 'Cryo-EM structure.', imageRef: SP_URL, imageUrl: SP_URL, hasImage: true }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.getByText('Cryo-EM structure.')).toBeInTheDocument();
  const link = screen.getByRole('link', { name: /open image in sharepoint/i });
  expect(link).toHaveAttribute('href', SP_URL);
  expect(link).toHaveAttribute('target', '_blank');
  expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  // Labeled as the waiver acknowledgment, not as a submitted date.
  expect(screen.getByText(/Waiver acknowledged/)).toBeInTheDocument();
});

test('relative image ref renders as text, never as a link', async () => {
  wireFetch({ abstract: submitted({
    imageRef: '1002794_ABCDEF/Grantee_Uploads/fig.png', imageUrl: null, hasImage: true,
  }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.getByText('1002794_ABCDEF/Grantee_Uploads/fig.png')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /open image in sharepoint/i })).not.toBeInTheDocument();
  expect(screen.getByText(/path in the grantee SharePoint library/)).toBeInTheDocument();
});

test('submitted with no image says so', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption without an image.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.getByText('No image uploaded.')).toBeInTheDocument();
});

test('image with no caption says so', async () => {
  wireFetch({ abstract: submitted({ imageRef: SP_URL, imageUrl: SP_URL, hasImage: true }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.getByText('No caption provided.')).toBeInTheDocument();
});

test('a caption containing markup renders as literal text', async () => {
  const hostile = '<script>alert(1)</script> and <b>bold</b>';
  wireFetch({ abstract: submitted({ caption: hostile, imageRef: SP_URL, imageUrl: SP_URL, hasImage: true }) });
  const { container } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.getByText(hostile)).toBeInTheDocument();
  expect(container.querySelector('script')).toBeNull();
  expect(container.querySelector('b')).toBeNull();
});

// ── Status header + Invitation/Submission panes (S411) ──
//
// The page previously rendered outbound work and inbound results in one scroll,
// and the inbound half disappeared entirely when empty — so "the grantee has not
// responded" and "this surface does not exist" looked identical. These pin the
// split, the badge that answers "did they respond?" without a click, and the
// empty state that replaced the silence.

test('a stale mount load cannot overwrite a newer post-generate load for the same request', async () => {
  let resolveMountAbstract;
  const mountAbstract = new Promise((resolve) => { resolveMountAbstract = resolve; });
  let abstractGetCount = 0;

  global.fetch = jest.fn((url) => {
    const u = String(url);
    if (u.includes('/api/email-defaults/grantee-invite')) {
      return Promise.resolve({ ok: true, json: async () => defaultEmailDefaults() });
    }
    if (u.includes('/grantee-deliverables/recipients')) {
      return Promise.resolve({ ok: true, json: async () => ({
        pi: { name: 'Monika Raj', email: 'monika.raj@emory.edu', hasEmail: true },
        liaison: { name: 'Lorena McLaren', email: 'lorena.mclaren@emory.edu', hasEmail: true },
      }) });
    }
    if (u.includes('/grantee-deliverables/generate')) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ abstractFormatted: 'Generated draft.', status: 100000000 }),
      });
    }
    if (u.includes('/grantee-deliverables/abstract')) {
      abstractGetCount += 1;
      if (abstractGetCount === 1) return mountAbstract;
      return Promise.resolve({ ok: true, json: async () => ({
        effective: 'Newer approved abstract.',
        effectiveField: 'approved',
        etag: 'W/"newer"',
        status: 100000003,
        editable: true,
        caption: 'Newer caption.',
        hasImage: false,
        submittedAt: '2026-08-09T16:00:00Z',
        invitedAt: '2026-07-20T16:00:00Z',
        remindedAt: '2026-08-01T16:00:00Z',
      }) });
    }
    throw new Error(`unexpected fetch ${u}`);
  });

  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(abstractGetCount).toBe(1));

  fireEvent.click(screen.getByRole('button', { name: /generate abstract/i }));
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Newer approved abstract.'));
  expect(screen.getByRole('tab', { name: /Submission/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('✓ received')).toBeInTheDocument();

  await act(async () => {
    resolveMountAbstract({ ok: true, json: async () => ({
      effective: 'Older mount abstract.',
      effectiveField: 'formatted',
      etag: 'W/"older"',
      status: 100000000,
      editable: true,
      caption: null,
      hasImage: false,
      submittedAt: null,
      invitedAt: null,
      remindedAt: null,
    }) });
    await mountAbstract;
  });

  expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Newer approved abstract.');
  expect(screen.getByRole('tab', { name: /Submission/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('✓ received')).toBeInTheDocument();
});

test('status header shows the invite date and the derived response deadline', async () => {
  wireFetch({ abstract: { invitedAt: '2026-07-12T15:04:05Z' } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  // +14d from the recorded invite date; this is an estimate, not the editable email date.
  await waitFor(() => expect(screen.getByText(/Invited Jul 12, 2026/)).toBeInTheDocument());
  expect(screen.getByText(/estimated response due July 26, 2026/)).toBeInTheDocument();
});

test('status header shows the reminder date once the day-12 cron has sent one', async () => {
  wireFetch({ abstract: { invitedAt: '2026-07-12T15:04:05Z', remindedAt: '2026-07-24T09:00:00Z' } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText(/reminded Jul 24, 2026/)).toBeInTheDocument());
});

test('an unanswered invitation past the estimated date is called out; a fresh one is not', async () => {
  // 20 days plus a six-hour margin: the component adds 14 calendar days, so a
  // daylight-saving change inside the window would otherwise floor 6 days to 5.
  const longAgo = new Date(Date.now() - 20 * 86400000 - 6 * 3600000).toISOString();
  wireFetch({ abstract: { invitedAt: longAgo } });
  const { unmount } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText(/past the estimated response date/i)).toBeInTheDocument());
  expect(screen.getByText(/No response 6 days past/i)).toBeInTheDocument();
  unmount();

  wireFetch({ abstract: { invitedAt: new Date(Date.now() - 2 * 86400000).toISOString() } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  expect(screen.queryByText(/past the estimated response date/i)).not.toBeInTheDocument();
});

test('a submitted package never shows an overdue warning, however old the invite', async () => {
  const longAgo = new Date(Date.now() - 90 * 86400000).toISOString();
  wireFetch({ abstract: submitted({ invitedAt: longAgo, caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.queryByText(/past the estimated response date/i)).not.toBeInTheDocument();
  expect(screen.getByText(/response received/)).toBeInTheDocument();
});

test('the Submission tab badge answers "did they respond?" without a click', async () => {
  wireFetch({ abstract: { invitedAt: '2026-07-12T15:04:05Z' } });
  const { unmount } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('pending')).toBeInTheDocument());
  // Still on the outbound pane — the answer came from the badge, not a click.
  expect(screen.getByRole('tab', { name: /Invitation/ })).toHaveAttribute('aria-selected', 'true');
  unmount();

  wireFetch({ abstract: submitted({ caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('✓ received')).toBeInTheDocument());
});

test('pre-submit the Submission pane explains the silence instead of rendering nothing', async () => {
  wireFetch({ abstract: { invitedAt: '2026-07-12T15:04:05Z' } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  fireEvent.click(screen.getByRole('tab', { name: /Submission/ }));
  expect(screen.getByText('No submission received yet.')).toBeInTheDocument();
  expect(screen.getByText(/recorded invite date gives an estimated response date of July 26, 2026/i)).toBeInTheDocument();
  expect(screen.queryByText('Grantee submission')).not.toBeInTheDocument();
});

test('with no invitation sent, the empty state points at the Invitation tab', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  fireEvent.click(screen.getByRole('tab', { name: /Submission/ }));
  expect(screen.getByText(/Send the invitation from the Invitation tab/i)).toBeInTheDocument();
});

test('the panes actually separate outbound from inbound', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  // Auto-advanced to the response, since there is one.
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.queryByLabelText('To email')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: /Invitation/ }));
  expect(screen.getByLabelText('To email')).toBeInTheDocument();
  expect(screen.queryByText('Grantee submission')).not.toBeInTheDocument();
});

test('the approved-abstract editor follows its mode into the Submission pane', async () => {
  // effectiveField 'approved' with NO caption/image: the editor must still be
  // reachable and the pane must not claim nothing was received. This is the
  // regression test for the first cut, where the editor rendered into a pane
  // whose empty state simultaneously said "No submission received yet."
  wireFetch({ abstract: { effective: 'Approved text.', effectiveField: 'approved', status: 100000006, editable: false } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Approved text.'));
  expect(screen.getByRole('tab', { name: /Submission/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByText('✓ received')).toBeInTheDocument();
  expect(screen.queryByText('No submission received yet.')).not.toBeInTheDocument();
});

test('the draft abstract editor lives with the invitation', async () => {
  wireFetch({ abstract: { effective: 'Draft text.', effectiveField: 'formatted', editable: true } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Draft text.'));
  expect(screen.getByRole('tab', { name: /Invitation/ })).toHaveAttribute('aria-selected', 'true');
  fireEvent.click(screen.getByRole('tab', { name: /Submission/ }));
  // The editor remains mounted so switching panes cannot discard its Tiptap
  // document/caret state, but the non-owning pane hides it from the UI.
  expect(screen.getByLabelText('Formatted abstract').closest('section')).toHaveClass('hidden');
});

test('a manual pane choice survives a later refetch', async () => {
  // A submitted package whose grantee left the abstract alone: approved is empty,
  // so the effective field is still the draft. That puts the editor (and its
  // Generate button) on Invitation while the caption sits on Submission — the one
  // realistic shape where a refetch can be triggered from the pane the PD chose.
  wireFetch({ staleSave: true, abstract: {
    effective: 'Draft the grantee did not touch.',
    effectiveField: 'formatted',
    editable: true,
    caption: 'A caption.',
    submittedAt: '2026-07-12T15:04:05Z',
  } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  // Auto-advanced to the response.
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());

  fireEvent.click(screen.getByRole('tab', { name: /Invitation/ }));
  expect(screen.getByLabelText('To email')).toBeInTheDocument();
  // A stale-conflict save reloads the abstract (saveAbstract's `code: 'stale'`
  // branch). Regenerate is no longer available on a returned package, so this is
  // the reload path that still exists here. The pane must not jump back.
  fireEvent.change(screen.getByLabelText('Formatted abstract'), { target: { value: 'An edit long enough to save.' } });
  fireEvent.click(screen.getByRole('button', { name: /save edits/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  expect(screen.getByRole('tab', { name: /Invitation/ })).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByLabelText('To email')).toBeInTheDocument();
});

// S412 supersedes the S411 shared-footer placement: the outputs now live in a
// third `Close-out` pane rather than below both panes. The behavior that changed
// is exactly this — they are no longer visible from Invitation/Submission.

test('Deliverable outputs live in the Close-out pane, not the shared footer', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  // Lands on Submission (a response exists) — the outputs must NOT be there.
  await waitFor(() => expect(screen.getByRole('tab', { name: /Submission/ })).toHaveAttribute('aria-selected', 'true'));
  expect(screen.queryByText('Deliverable outputs')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: /Invitation/ }));
  expect(screen.queryByText('Deliverable outputs')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('tab', { name: /Close-out/ }));
  expect(screen.getByText('Deliverable outputs')).toBeInTheDocument();
});

test('the Close-out pane says the two outputs have different scopes', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByRole('tab', { name: /Close-out/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('tab', { name: /Close-out/ }));
  expect(screen.getByText(/covers this award only/i)).toBeInTheDocument();
  expect(screen.getByText(/covers the whole/i)).toBeInTheDocument();
  expect(screen.getByText(/not just this one/i)).toBeInTheDocument();
});

test('the wider-scope warning is dropped when there is no cycle export to warn about', async () => {
  wireFetch();
  render(<AwardeeTab requestId={REQ} context={{ cycleCode: null }} />);
  await openCloseout();
  expect(screen.getByText(/cycle export unavailable/i)).toBeInTheDocument();
  expect(screen.getByText(/covers this award only/i)).toBeInTheDocument();
  expect(screen.queryByText(/not just this one/i)).not.toBeInTheDocument();
});

// The lifecycle half is Tier 2 and blocked on two owner questions. Pin that the
// layout move did not smuggle in a status writer.
test('the Close-out pane offers no lifecycle transition actions yet', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByRole('tab', { name: /Close-out/ })).toBeInTheDocument());
  fireEvent.click(screen.getByRole('tab', { name: /Close-out/ }));
  for (const label of [/staff review/i, /revision requested/i, /mark complete/i, /closed no response/i]) {
    expect(screen.queryByRole('button', { name: label })).not.toBeInTheDocument();
  }
});

// ── Staff replacement of the grantee submission (S412) ──
//
// Revisions are agreed over email, so this is how the agreed change reaches
// SharePoint/Dataverse. The gating pin matters most: `canReplace` is computed
// server-side, and the client must not re-derive it from status.

const REPLACEABLE = {
  caption: 'Original caption.',
  captionHtml: 'Original caption.',
  hasImage: true,
  imageRef: 'a/1002365_grantee_image_aaaaaaaa.png',
  canReplace: true,
};

async function openReplace() {
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: /replace image or caption/i }));
}

test('the replace control is hidden when the server says the package is not replaceable', async () => {
  // Same submitted package, canReplace false — e.g. a Complete row. If the client
  // re-derived the rule from status this would wrongly appear.
  wireFetch({ abstract: submitted({ ...REPLACEABLE, canReplace: false }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.queryByRole('button', { name: /replace image or caption/i })).not.toBeInTheDocument();
});

test('the replace control appears when the server says it may', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  expect(screen.getByLabelText('Replacement caption')).toHaveValue('Original caption.');
  expect(screen.getByRole('toolbar', { name: 'Caption formatting' })).toBeInTheDocument();
  expect(screen.getByLabelText('Replacement caption')).toHaveAttribute('data-html-value', 'Original caption.');
});

test('the submitted caption renders the server-sanitized formatting', async () => {
  wireFetch({
    abstract: submitted({
      ...REPLACEABLE,
      caption: '*Escherichia coli* image',
      captionHtml: '<em>Escherichia coli</em> image',
    }),
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());

  expect(screen.getByText('Escherichia coli', { selector: 'em' })).toBeInTheDocument();
  expect(screen.getByText('Escherichia coli', { selector: 'em' }).closest('p')).toHaveTextContent('Escherichia coli image');
});

test('Save is disabled until something actually changes', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  const save = screen.getByRole('button', { name: /save replacement/i });
  expect(save).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Replacement caption'), { target: { value: 'Revised caption.' } });
  expect(save).toBeEnabled();
});

test('a blank caption cannot be submitted (never clear the record)', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  fireEvent.change(screen.getByLabelText('Replacement caption'), { target: { value: '   ' } });
  expect(screen.getByRole('button', { name: /save replacement/i })).toBeDisabled();
});

test('an overlong formatted caption cannot be submitted', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  fireEvent.change(screen.getByLabelText('Replacement caption'), { target: { value: 'x'.repeat(2001) } });
  expect(screen.getByLabelText('Replacement caption')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('button', { name: /save replacement/i })).toBeDisabled();
});

test('a caption replacement posts JSON with the package etag and reloads', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  fireEvent.change(screen.getByLabelText('Replacement caption'), { target: { value: 'Revised caption.' } });
  fireEvent.click(screen.getByRole('button', { name: /save replacement/i }));

  await waitFor(() => expect(screen.getByText(/replacement saved/i)).toBeInTheDocument());
  const call = global.fetch.mock.calls.find(([u]) => String(u).includes('/replace-submission'));
  expect(call[1].method).toBe('POST');
  const payload = JSON.parse(call[1].body);
  expect(payload.requestId).toBe(REQ);
  expect(payload.etag).toBe('W/"d1"');
  expect(payload.caption).toBe('Revised caption.');
  // The reload re-read the committed value into the read-only display (scoped to
  // the <p>, since the edit textarea holds the same text).
  await waitFor(() => expect(screen.getByText('Revised caption.', { selector: 'p' })).toBeInTheDocument());
});

test('an image replacement re-keys the inline image so the browser refetches', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE), replaceNonce: 'cccccccc' });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByRole('img')).toBeInTheDocument());
  const srcBefore = screen.getByRole('img').getAttribute('src');
  expect(srcBefore).toContain('aaaaaaaa');

  await openReplace();
  fireEvent.change(screen.getByLabelText('Replacement image'), {
    target: { files: [new File(['x'], 'new.png', { type: 'image/png' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: /save replacement/i }));

  await waitFor(() => expect(screen.getByText(/replacement saved/i)).toBeInTheDocument());
  expect(put).toHaveBeenCalledWith(
    'portal-staging/staff/x',
    expect.any(File),
    expect.objectContaining({ access: 'private', token: 'client-token' }),
  );
  await waitFor(() => expect(screen.getByRole('img').getAttribute('src')).not.toBe(srcBefore));
  expect(screen.getByRole('img').getAttribute('src')).toContain('cccccccc');
});

test('a rejected replacement surfaces the server message and does not claim success', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE), replaceOk: false });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  fireEvent.change(screen.getByLabelText('Replacement caption'), { target: { value: 'Revised caption.' } });
  fireEvent.click(screen.getByRole('button', { name: /save replacement/i }));

  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/changed since you loaded it/i));
  expect(screen.queryByText(/replacement saved/i)).not.toBeInTheDocument();
});

test('an expired staff staging row is cleared so Save re-mints without reselecting the file', async () => {
  wireFetch({
    abstract: submitted(REPLACEABLE),
    replaceFailures: 1,
    replaceFailureCode: 'staging_expired',
  });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  fireEvent.change(screen.getByLabelText('Replacement image'), {
    target: { files: [new File(['x'], 'new.png', { type: 'image/png' })] },
  });

  fireEvent.click(screen.getByRole('button', { name: /save replacement/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/temporary image upload expired/i));
  fireEvent.click(screen.getByRole('button', { name: /save replacement/i }));

  await waitFor(() => expect(screen.getByText(/replacement saved/i)).toBeInTheDocument());
  expect(put).toHaveBeenCalledTimes(2);
  expect(global.fetch.mock.calls.filter(([url]) => String(url).includes('replacement-upload-token'))).toHaveLength(2);
});

test('the panel warns that replacing removes the grantee original', async () => {
  wireFetch({ abstract: submitted(REPLACEABLE) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await openReplace();
  expect(screen.getByText(/removes the grantee’s previous file/i)).toBeInTheDocument();
});

// ── Inline image (S411 increment 2) ──
//
// The image renders through the staff-guarded proxy route. The SharePoint
// affordance is retained, not replaced, because the proxy can 404 on a ref shape
// it does not recognize or 502 when Graph is down.

test('a submitted image renders inline through the proxy route', async () => {
  wireFetch({ abstract: submitted({ caption: 'Cryo-EM structure.', imageRef: SP_URL, imageUrl: SP_URL, hasImage: true }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());

  const img = screen.getByRole('img');
  // The `v` tag is derived from the stored ref and changes on every upload, so a
  // staff replacement re-fetches instead of showing the cached previous image.
  expect(img).toHaveAttribute('src', expect.stringContaining(
    `/api/workbench/grantee-deliverables/image?requestId=${REQ}&v=`,
  ));
  // The caption doubles as alt text; screen readers get the grantee's own words.
  expect(img).toHaveAttribute('alt', 'Cryo-EM structure.');
  // The SharePoint link is kept alongside it, not replaced.
  expect(screen.getByRole('link', { name: /open image in sharepoint/i })).toBeInTheDocument();
});

test('with no caption the inline image still carries descriptive alt text', async () => {
  wireFetch({ abstract: submitted({ imageRef: SP_URL, imageUrl: SP_URL, hasImage: true }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.getByRole('img')).toHaveAttribute('alt', 'Grantee-submitted award image');
});

test('a failed image load falls back to the SharePoint affordance', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.', imageRef: SP_URL, imageUrl: SP_URL, hasImage: true }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());

  fireEvent.error(screen.getByRole('img'));

  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  expect(screen.getByText(/could not be loaded in the app/i)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /open image in sharepoint/i })).toBeInTheDocument();
});

test('no image on the package renders neither an img nor a broken-image note', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
  expect(screen.getByText('No image uploaded.')).toBeInTheDocument();
  expect(screen.queryByText(/could not be loaded in the app/i)).not.toBeInTheDocument();
});

test('a relative-path ref still renders inline; the proxy resolves it server-side', async () => {
  // imageUrl is null (not linkifiable) but the proxy re-derives the path itself,
  // so the in-app image is exactly the case this increment fixes.
  wireFetch({ abstract: submitted({ caption: 'A caption.', imageRef: 'folder/Grantee_Uploads/x.png', hasImage: true }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  expect(screen.getByRole('img')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: /open image in sharepoint/i })).not.toBeInTheDocument();
  expect(screen.getByText(/path in the grantee SharePoint library/i)).toBeInTheDocument();
});

// ── Send-invitation confirm modal (S411) ──
//
// The page button used to send immediately and drop a receipt at the TOP of the
// pane while the button sits at the bottom — so the only feedback for a real
// outbound email was off-screen, and a stray second click re-sent it.

const ready = (over = {}) => ({
  effective: 'Ready abstract.', effectiveField: 'formatted', status: 100000000, editable: true, ...over,
});

test('the page button opens a confirm step and sends nothing on its own', async () => {
  wireFetch({ abstract: ready() });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));

  fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

  const dialog = screen.getByRole('dialog', { name: 'Send invitation' });
  expect(dialog).toHaveAttribute('aria-modal', 'true');
  expect(within(dialog).getByText('Send invitation?')).toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/send-invite'))).toBe(false);
});

test('the confirm step shows who the invitation goes to', async () => {
  wireFetch({ abstract: ready() });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

  const dialog = screen.getByRole('dialog', { name: 'Send invitation' });
  expect(within(dialog).getByText('monika.raj@emory.edu')).toBeInTheDocument();
  expect(within(dialog).getByText('lorena.mclaren@emory.edu')).toBeInTheDocument();
  expect(within(dialog).getByText('Monika Raj')).toBeInTheDocument();
});

test('Cancel closes the confirm step without sending', async () => {
  wireFetch({ abstract: ready() });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));

  fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Send invitation' })).getByRole('button', { name: /cancel/i }));

  expect(screen.queryByRole('dialog', { name: 'Send invitation' })).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/send-invite'))).toBe(false);
});

test('the sent receipt names the recipient and the estimated response date', async () => {
  wireFetch({ abstract: ready(), sentInvitedAt: '2026-08-09T16:00:00Z' });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));

  await openSendModal();
  confirmSendInModal();

  await waitFor(() => expect(screen.getByText(/Sent for delivery/)).toBeInTheDocument());
  const dialog = screen.getByRole('dialog', { name: 'Invitation status' });
  expect(within(dialog).getByText(/Sent to Monika Raj/)).toBeInTheDocument();
  // +14d from the recorded invite date, and the day-12 reminder is stated.
  expect(within(dialog).getByText(/Estimated response due August 23, 2026/)).toBeInTheDocument();
  expect(within(dialog).getByText(/reminder sends automatically at day 12/i)).toBeInTheDocument();

  fireEvent.click(within(dialog).getByRole('button', { name: /done/i }));
  expect(screen.queryByRole('dialog', { name: 'Invitation status' })).not.toBeInTheDocument();
  // The durable confirmation is the status header, which now carries the date.
  expect(screen.getByText(/Invited Aug 9, 2026/)).toBeInTheDocument();
});

test('a send failure remains visible in the modal with the recipient', async () => {
  wireFetch({ abstract: ready(), sendOk: false });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));

  await openSendModal();
  confirmSendInModal();

  await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  expect(screen.getByRole('dialog', { name: 'Invitation status' })).toBeInTheDocument();
  expect(within(screen.getByRole('dialog', { name: 'Invitation status' })).getByRole('alert')).toHaveTextContent(/send failed/i);
});

test('an already-invited award relabels the button and warns before re-sending', async () => {
  wireFetch({ abstract: ready({ status: 100000001, invitedAt: '2026-07-12T15:04:05Z' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText(/Status:/)).toHaveTextContent('Invited'));

  // Not "Send invitation" — a re-send must not look like a first send.
  const btn = screen.getByRole('button', { name: /re-send invitation/i });
  fireEvent.click(btn);

  const dialog = screen.getByRole('dialog', { name: 'Send invitation' });
  expect(within(dialog).getByText('Re-send this invitation?')).toBeInTheDocument();
  // The service keeps the original invite date, so the deadline will not move.
  expect(within(dialog).getByText(/keeps the original invitation date/i)).toBeInTheDocument();
});

test('a reminder-sent award also offers a re-send, not a first send', async () => {
  wireFetch({ abstract: ready({ status: 100000002, invitedAt: '2026-07-12T15:04:05Z' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText(/Status:/)).toHaveTextContent('Reminder Sent'));
  expect(screen.getByRole('button', { name: /re-send invitation/i })).toBeInTheDocument();
});

test('the old top-of-pane sent banner is gone', async () => {
  wireFetch({ abstract: ready() });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));

  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/Sent for delivery/)).toBeInTheDocument());
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Invitation status' })).getByRole('button', { name: /done/i }));

  // Dismissing the receipt leaves no stray inline banner behind.
  expect(screen.queryByText('Invitation sent to the grantee.')).not.toBeInTheDocument();
});

// ── Send gate mirrors the server (S411 fix) ──
//
// send-invite-service.js:82-88 refuses status < DRAFTED ("generate first") and
// status >= SUBMITTED ("already submitted; a new invite cannot be sent"). The
// button previously ignored status entirely, so on a submitted package it stayed
// enabled and walked the PD through the whole confirm modal to a guaranteed 409
// — reported from the 1002788 production run.

test('a submitted package disables the send button and says why', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.', invitedAt: '2026-08-09T16:00:00Z' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText(/Status:/)).toHaveTextContent('Submitted'));

  fireEvent.click(screen.getByRole('tab', { name: /Invitation/ }));
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
  expect(screen.getByText(/already returned this package/i)).toBeInTheDocument();
});

test('a disabled send button cannot open the confirm modal', async () => {
  wireFetch({ abstract: submitted({ caption: 'A caption.' }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText(/Status:/)).toHaveTextContent('Submitted'));

  fireEvent.click(screen.getByRole('tab', { name: /Invitation/ }));
  fireEvent.click(screen.getByRole('button', { name: /send invitation/i }));

  expect(screen.queryByRole('dialog', { name: 'Send invitation' })).not.toBeInTheDocument();
  expect(global.fetch.mock.calls.some(([u]) => String(u).includes('/send-invite'))).toBe(false);
});

test.each([
  ['Complete', 100000006],
  ['Closed No Response', 100000007],
])('%s is past the send gate too', async (_label, status) => {
  wireFetch({ abstract: { effective: 'Text.', effectiveField: 'approved', status, editable: false } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Text.'));
  fireEvent.click(screen.getByRole('tab', { name: /Invitation/ }));
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
});

test.each([
  ['Drafted', 100000000],
  ['Invited', 100000001],
  ['Reminder Sent', 100000002],
])('%s can still be invited', async (_label, status) => {
  wireFetch({ abstract: { effective: 'Ready abstract.', effectiveField: 'formatted', status, editable: true } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));
  expect(screen.getByRole('button', { name: /send invitation|re-send invitation/i })).toBeEnabled();
  expect(screen.queryByText(/already returned this package/i)).not.toBeInTheDocument();
});

// ── Regenerate is an outbound-phase action (S411 fix) ──
//
// Reported from the 1002788 production run: "Regenerate abstract" still showed
// on the Submission pane. It is worse than nonsensical there — it burns a paid
// LLM call and overwrites wmkf_abstractformatted (the historical draft, i.e.
// what was actually sent) while the published text is wmkf_abstractapproved,
// which it does not touch. Nothing visible changes, so the loss is silent.

test('the regenerate button is gone once the grantee has returned the package', async () => {
  wireFetch({ abstract: submitted({ caption: 'Homer in a blimp', imageRef: SP_URL, imageUrl: SP_URL, hasImage: true }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());

  // The approved-abstract editor is still here and still editable…
  expect(screen.getByLabelText('Formatted abstract')).toBeInTheDocument();
  // …but the outbound-phase action is not offered.
  expect(screen.queryByRole('button', { name: /regenerate abstract/i })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /generate abstract/i })).not.toBeInTheDocument();
});

test('a submitted package with no approved abstract also hides regenerate', async () => {
  // hasSubmission via caption alone: the grantee returned something, so the
  // outbound phase is over even though the abstract is still the draft.
  wireFetch({ abstract: {
    effective: 'Draft the grantee did not touch.',
    effectiveField: 'formatted',
    status: 100000003,
    editable: false,
    caption: 'A caption.',
    submittedAt: '2026-08-09T16:00:00Z',
  } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Grantee submission')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('tab', { name: /Invitation/ }));
  expect(screen.queryByRole('button', { name: /regenerate abstract/i })).not.toBeInTheDocument();
});

test.each([
  ['Drafted', 100000000],
  ['Invited', 100000001],
  ['Reminder Sent', 100000002],
])('regenerate is still offered at %s, through the whole outbound phase', async (_label, status) => {
  wireFetch({ abstract: { effective: 'Draft text.', effectiveField: 'formatted', status, editable: true } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Draft text.'));
  expect(screen.getByRole('button', { name: /regenerate abstract/i })).toBeInTheDocument();
});

// ── PI/Co-PI byline (pre-send visual check) ──
// Origin: a draft abstract reached a grantee carrying a Co-PI who was wrong in
// Dataverse. Nothing in this tab displayed the names, so there was no point at
// which a PD could have caught it.

test('shows the PI and Co-PI names the grantee will see', async () => {
  wireFetch({ abstract: {
    effective: 'Draft text.', effectiveField: 'formatted', status: 100000000, editable: true,
    pi: 'Kristen Buck',
    coPIs: ['Mya Breitbart', 'Ada Lovelace'],
    bylineNames: 'Kristen Buck, Mya Breitbart, and Ada Lovelace',
  } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText('Kristen Buck')).toBeInTheDocument());
  expect(screen.getByText('Mya Breitbart, Ada Lovelace')).toBeInTheDocument();
});

test('an empty Co-PI list is stated, not hidden', async () => {
  // A MISSING Co-PI is the same class of defect as a wrong one, so the row has
  // to assert emptiness rather than silently collapse.
  wireFetch({ abstract: {
    effective: 'Draft text.', effectiveField: 'formatted', status: 100000000, editable: true,
    pi: 'Kristen Buck', coPIs: [], bylineNames: 'Kristen Buck',
  } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText('Kristen Buck')).toBeInTheDocument());
  expect(screen.getByText('none listed')).toBeInTheDocument();
});

test('switching requests never leaves the previous award\'s names on screen', async () => {
  // The load only writes state on success, so a failed load after a switch
  // would otherwise strand request A's byline under request B's abstract.
  wireFetch({ abstract: {
    effective: 'Draft text.', effectiveField: 'formatted', status: 100000000, editable: true,
    pi: 'Kristen Buck', coPIs: ['Mya Breitbart'], bylineNames: 'Kristen Buck and Mya Breitbart',
  } });
  const { rerender } = render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByText('Kristen Buck')).toBeInTheDocument());

  const OTHER = '99999999-9999-9999-9999-999999999999';
  global.fetch = jest.fn(async () => { throw new Error('load failed'); });
  await act(async () => { rerender(<AwardeeTab requestId={OTHER} context={CYCLE_CTX} />); });

  expect(screen.queryByText('Kristen Buck')).not.toBeInTheDocument();
  expect(screen.queryByText('Mya Breitbart')).not.toBeInTheDocument();
});

test('a failed byline lookup reads as unverified, never as an empty roster', async () => {
  wireFetch({ abstract: {
    effective: 'Draft text.', effectiveField: 'formatted', status: 100000000, editable: true,
    pi: null, coPIs: [], bylineNames: null, bylineUnavailable: true,
  } });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);

  await waitFor(() => expect(screen.getByText(/Could not load the PI and Co-PI names/i)).toBeInTheDocument());
  // The false-clear this guards against: an unavailable lookup must not render
  // the same "none listed" wording a genuinely empty roster does.
  expect(screen.queryByText('none listed')).not.toBeInTheDocument();
  // Display-only data must not disable the editor.
  expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Draft text.');
});

// --- Stage 2 T2 contract matrix (client-request-layer migration pins) ---
//
// These tests pin the visible outcome of each AwardeeTab fetch site under
// non-2xx, network-rejection, and (where relevant) malformed-body responses,
// plus the exact request bytes for non-GET sites, so the Stage 2 migration
// onto shared/utils/api-request.js cannot change any of them. Run green
// against the UNMIGRATED component (T2 baseline) and again, unchanged, after
// migration (T2 confirmation). See docs/plans/CLIENT_REQUEST_LAYER_PLAN_2026-09-19.md §5/§6.

function mountReadyFetch(overrides = {}) {
  const h = {
    emailDefaults: async () => ({ ok: true, status: 200, json: async () => defaultEmailDefaults() }),
    recipients: async () => ({
      ok: true, status: 200,
      json: async () => ({
        pi: { name: 'Monika Raj', email: 'monika.raj@emory.edu', contactId: 'c-pi' },
        liaison: { name: 'Lorena McLaren', email: 'lorena.mclaren@emory.edu', contactId: 'c-liaison' },
      }),
    }),
    vipFlagsGet: async () => ({ ok: true, status: 200, json: async () => ({ flags: [] }) }),
    vipFlagsPut: async (url, opts) => {
      const b = JSON.parse(opts.body);
      return { ok: true, status: 200, json: async () => ({ contactId: b.contactId, flagged: b.flagged }) };
    },
    abstract: async () => ({ ok: true, status: 200, json: async () => ({ effective: 'Ready abstract.', effectiveField: 'formatted', etag: 'W/"1"', status: 100000000, editable: true }) }),
    saveAbstract: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, field: 'formatted', etag: 'W/"2"' }) }),
    generate: async () => ({ ok: true, status: 200, json: async () => ({ status: 100000000 }) }),
    send: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, status: 100000001 }) }),
    preview: async () => ({ ok: true, status: 200, json: async () => ({ html: '<p>x</p>' }) }),
    website: async () => ({ ok: true, status: 200, json: async () => ({ html: '<p>x</p>' }) }),
    token: async () => ({ ok: true, status: 200, json: async () => ({ ok: true, stagingId: 's1', pathname: 'p', clientToken: 't', contentType: 'image/png' }) }),
    replace: async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }),
    ...overrides,
  };
  global.fetch = jest.fn(async (url, opts = {}) => {
    const u = String(url);
    const method = opts.method || 'GET';
    if (u.includes('/api/email-defaults/grantee-invite')) return h.emailDefaults(url, opts);
    if (u.includes('/grantee-deliverables/recipients')) return h.recipients(url, opts);
    if (u.includes('/scheduled-emails/vip-flags')) return method === 'PUT' ? h.vipFlagsPut(url, opts) : h.vipFlagsGet(url, opts);
    if (u.includes('/grantee-deliverables/abstract')) return method === 'PUT' ? h.saveAbstract(url, opts) : h.abstract(url, opts);
    if (u.includes('/grantee-deliverables/generate')) return h.generate(url, opts);
    if (u.includes('/grantee-deliverables/send-invite')) return h.send(url, opts);
    if (u.includes('/grantee-deliverables/preview-invite')) return h.preview(url, opts);
    if (u.includes('/grantee-deliverables/website-html')) return h.website(url, opts);
    if (u.includes('/grantee-deliverables/replacement-upload-token')) return h.token(url, opts);
    if (u.includes('/grantee-deliverables/replace-submission')) return h.replace(url, opts);
    throw new Error(`unexpected fetch ${u}`);
  });
  return h;
}

async function readyRender(overrides = {}) {
  mountReadyFetch(overrides);
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('Formatted abstract')).toHaveValue('Ready abstract.'));
  return screen;
}

test('T2 loadEmailDefaults: non-2xx falls back to the unavailable message', async () => {
  await readyRender({ emailDefaults: async () => ({ ok: false, status: 500, json: async () => ({ error: 'boom' }) }) });
  await waitFor(() => expect(screen.getByText(/settings read failed/i)).toBeInTheDocument());
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();
});

test('T2 loadEmailDefaults: network rejection falls back to the unavailable message', async () => {
  await readyRender({ emailDefaults: async () => { throw new Error('network down'); } });
  await waitFor(() => expect(screen.getByText(/settings read failed/i)).toBeInTheDocument());
});

test('T2 loadRecipients: non-2xx leaves To/Cc blank (no throw surfaced)', async () => {
  await readyRender({ recipients: async () => ({ ok: false, status: 500, json: async () => ({ error: 'boom' }) }) });
  expect(screen.getByLabelText('To email')).toHaveValue('');
  expect(screen.getByLabelText('Cc email')).toHaveValue('');
});

test('T2 loadRecipients: network rejection leaves To/Cc blank', async () => {
  await readyRender({ recipients: async () => { throw new Error('network down'); } });
  expect(screen.getByLabelText('To email')).toHaveValue('');
});

// Liaison plan reader 1: the server compares the Liaison staff saw with the
// Liaison of record at send, so a failed recipients load blocks Send.
test('recipients load failure: alert with Retry, Send disabled until a retry loads', async () => {
  let fail = true;
  await readyRender({
    recipients: async () => (fail
      ? { ok: false, status: 503, json: async () => ({ error: 'Recipients are temporarily unavailable.' }) }
      : { ok: true, json: async () => ({
        pi: { contactId: 'c-pi', name: 'Monika Raj', email: 'monika.raj@emory.edu', hasEmail: true },
        liaison: { contactId: null, name: null, email: null, hasEmail: false },
      }) }),
  });
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/recipients could not be loaded/i));
  fireEvent.change(screen.getByLabelText('To email'), { target: { value: 'typed@emory.edu' } });
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeDisabled();

  fail = false;
  fireEvent.click(screen.getByRole('button', { name: /retry/i }));
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  expect(screen.queryByText(/recipients could not be loaded/i)).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /send invitation/i })).toBeEnabled();

  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  const call = global.fetch.mock.calls.find(([u, o]) => String(u).includes('/send-invite') && o?.method === 'POST');
  expect(JSON.parse(call[1].body)).toMatchObject({ ccEmail: '', liaisonSeen: { contactId: null, email: null } });
});

test('recipients load ordering: an old request\'s slower response landing last is ignored', async () => {
  const requestA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const requestB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  let resolveA;
  const slowA = new Promise((resolve) => { resolveA = resolve; });
  const recipientsFor = (tag) => ({ ok: true, json: async () => ({
    pi: { contactId: `c-pi-${tag}`, name: `PI ${tag}`, email: `pi-${tag}@x.edu`, hasEmail: true },
    liaison: { contactId: `c-li-${tag}`, name: `Liaison ${tag}`, email: `li-${tag}@x.edu`, hasEmail: true },
  }) });
  global.fetch = jest.fn(async (url) => {
    const u = String(url);
    if (u.includes('/api/email-defaults/grantee-invite')) return { ok: true, json: async () => defaultEmailDefaults() };
    if (u.includes('/grantee-deliverables/recipients')) return u.includes(requestA) ? slowA : recipientsFor('b');
    if (u.includes('/grantee-deliverables/abstract')) {
      return { ok: true, json: async () => ({ effective: null, effectiveHtml: '', effectiveField: null, etag: null, status: null, editable: true }) };
    }
    if (u.includes('/api/scheduled-emails/vip-flags')) return { ok: true, json: async () => ({ flags: [] }) };
    throw new Error(`unexpected fetch ${u}`);
  });

  const { rerender } = render(<AwardeeTab requestId={requestA} />);
  rerender(<AwardeeTab requestId={requestB} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('pi-b@x.edu'));
  await act(async () => {
    resolveA(recipientsFor('a'));
    await slowA;
  });
  expect(screen.getByLabelText('To email')).toHaveValue('pi-b@x.edu');
  expect(screen.getByLabelText('Cc email')).toHaveValue('li-b@x.edu');
});

test('T2 loadRecipients: malformed 2xx body leaves To/Cc blank (bare .json(), strict)', async () => {
  await readyRender({ recipients: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } }) });
  expect(screen.getByLabelText('To email')).toHaveValue('');
});

test('T2 loadVipFlags: non-2xx renders no VIP checkbox', async () => {
  await readyRender({ vipFlagsGet: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
  expect(screen.queryByLabelText(/Always review automated emails/i)).not.toBeInTheDocument();
});

test('T2 loadVipFlags: network rejection renders no VIP checkbox', async () => {
  await readyRender({ vipFlagsGet: async () => { throw new Error('network down'); } });
  expect(screen.queryByLabelText(/Always review automated emails/i)).not.toBeInTheDocument();
});

test('T2 toggleVipFlag: 2xx flips the checkbox and sends exact bytes', async () => {
  await readyRender();
  const box = await screen.findByLabelText(/Always review automated emails to Monika Raj/i);
  expect(box).not.toBeChecked();
  fireEvent.click(box);
  await waitFor(() => expect(box).toBeChecked());
  const putCall = global.fetch.mock.calls.find(([u, o]) => String(u).includes('/scheduled-emails/vip-flags') && o?.method === 'PUT');
  expect(putCall[0]).toBe('/api/scheduled-emails/vip-flags');
  expect(putCall[1].method).toBe('PUT');
  expect(putCall[1].headers).toMatchObject({ 'Content-Type': 'application/json' });
  expect(JSON.parse(putCall[1].body)).toEqual({ contactId: 'c-pi', flagged: true });
});

test('T2 toggleVipFlag: non-2xx leaves the checkbox unchanged (no throw)', async () => {
  await readyRender({ vipFlagsPut: async () => ({ ok: false, status: 500, json: async () => ({ error: 'nope' }) }) });
  const box = await screen.findByLabelText(/Always review automated emails to Monika Raj/i);
  fireEvent.click(box);
  await waitFor(() => expect(box).not.toBeDisabled());
  expect(box).not.toBeChecked();
});

test('T2 loadAbstract: non-2xx leaves prior state (no crash)', async () => {
  mountReadyFetch({ abstract: async () => ({ ok: false, status: 500, json: async () => ({ error: 'boom' }) }) });
  render(<AwardeeTab requestId={REQ} context={CYCLE_CTX} />);
  await waitFor(() => expect(screen.getByLabelText('To email')).toHaveValue('monika.raj@emory.edu'));
  expect(screen.queryByLabelText('Formatted abstract')).not.toBeInTheDocument();
});

test('T2 generate: network rejection shows the fixed fallback message, and request bytes are exact', async () => {
  await readyRender({ generate: async () => { throw new Error('network down'); } });
  fireEvent.click(screen.getByRole('button', { name: /regenerate abstract/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/abstract generation failed/i));
  const call = global.fetch.mock.calls.find(([u, o]) => String(u).includes('/grantee-deliverables/generate') && o?.method === 'POST');
  expect(call[1].headers).toMatchObject({ 'Content-Type': 'application/json' });
  expect(JSON.parse(call[1].body)).toEqual({ requestId: REQ, regenerate: true });
});

test('T2 saveAbstract: request bytes are exact (PUT, headers, body)', async () => {
  await readyRender();
  fireEvent.change(screen.getByLabelText('Formatted abstract'), { target: { value: 'Edited abstract text.' } });
  fireEvent.click(screen.getByRole('button', { name: /save edits/i }));
  await waitFor(() => expect(screen.getByText(/abstract saved/i)).toBeInTheDocument());
  const call = global.fetch.mock.calls.find(([u, o]) => String(u).includes('/grantee-deliverables/abstract') && o?.method === 'PUT');
  expect(call[1].headers).toMatchObject({ 'Content-Type': 'application/json' });
  expect(JSON.parse(call[1].body)).toEqual({ requestId: REQ, text: 'Edited abstract text.', etag: 'W/"1"', baseField: 'formatted' });
});

test('T2 send: malformed 2xx body produces the uncertain receipt (bare .json(), strict)', async () => {
  await readyRender({ send: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad json'); } }) });
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/could not confirm the result/i)).toBeInTheDocument());
});

test('T2 send: statusPersisted:false surfaces the partial-record message', async () => {
  await readyRender({ send: async () => ({ ok: true, status: 200, json: async () => ({ status: 100000001, statusPersisted: false }) }) });
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/status could not be recorded/i)).toBeInTheDocument());
});

test('T2 send: non-2xx with outcome:"uncertain" keeps the uncertain step (body-flag branch)', async () => {
  await readyRender({ send: async () => ({ ok: false, status: 502, json: async () => ({ error: 'gateway hiccup', outcome: 'uncertain' }) }) });
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Invitation status' })).getByText(/gateway hiccup/i)).toBeInTheDocument());
});

// T2 axis (e) (Stage 2 review, correction round 1): a non-2xx response whose
// body is unparseable (e.g. a 502 HTML gateway page) must keep the same
// "may have sent" meaning as the catch-block network-rejection path, not
// silently become a plain `failed` receipt.
test('T2 send: non-2xx with an unparseable body (502 gateway page) keeps the uncertain receipt', async () => {
  await readyRender({ send: async () => ({ ok: false, status: 502, json: async () => { throw new SyntaxError('Unexpected token <'); } }) });
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Invitation status' })).getByText(/could not confirm the result/i)).toBeInTheDocument());
});

test('T2 send: plain non-2xx {error} without outcome is a failed receipt with the body message', async () => {
  await readyRender({ send: async () => ({ ok: false, status: 400, json: async () => ({ error: 'X' }) }) });
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Invitation status' })).getByText('X')).toBeInTheDocument());
});

test('T2 send: plain non-2xx {} (parseable, no error field) is a failed receipt with the default message', async () => {
  await readyRender({ send: async () => ({ ok: false, status: 400, json: async () => ({}) }) });
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(within(screen.getByRole('dialog', { name: 'Invitation status' })).getByText('The invitation was not sent.')).toBeInTheDocument());
});

test('T2 send: request bytes are exact (POST, headers, body)', async () => {
  await readyRender();
  await openSendModal();
  confirmSendInModal();
  await waitFor(() => expect(screen.getByText(/Sent for delivery/i)).toBeInTheDocument());
  const call = global.fetch.mock.calls.find(([u, o]) => String(u).includes('/send-invite') && o?.method === 'POST');
  expect(call[1].headers).toMatchObject({ 'Content-Type': 'application/json' });
  const expectedSubject = fillInviteSubject(GRANTEE_INVITE_SEED_SUBJECT, { title: undefined });
  const expectedBody = fillInviteBody(GRANTEE_INVITE_SEED_BODY, { piName: 'Monika Raj', title: undefined });
  expect(call[1].body).toBe(JSON.stringify({
    requestId: REQ,
    toEmail: 'monika.raj@emory.edu',
    ccEmail: 'lorena.mclaren@emory.edu',
    subject: expectedSubject,
    bodyText: expectedBody,
    liaisonSeen: { contactId: 'c-liaison', email: 'lorena.mclaren@emory.edu' },
  }));
});

test('T2 previewEmail: non-2xx sets the error from the body', async () => {
  const openSpy = jest.spyOn(window, 'open').mockReturnValue({ document: { write: jest.fn(), close: jest.fn() } });
  await readyRender({ preview: async () => ({ ok: false, status: 500, json: async () => ({ error: 'preview blew up' }) }) });
  fireEvent.click(screen.getByRole('button', { name: /preview email/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/preview blew up/i));
  expect(openSpy).not.toHaveBeenCalled();
  openSpy.mockRestore();
});

test('T2 previewEmail: network rejection shows the fixed fallback message', async () => {
  const openSpy = jest.spyOn(window, 'open').mockReturnValue({ document: { write: jest.fn(), close: jest.fn() } });
  await readyRender({ preview: async () => { throw new Error('network down'); } });
  fireEvent.click(screen.getByRole('button', { name: /preview email/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/could not render the preview/i));
  openSpy.mockRestore();
});

test('T2 copyWebsiteHtml: network rejection shows the fixed fallback message', async () => {
  await readyRender({ website: async () => { throw new Error('network down'); } });
  await openCloseout();
  fireEvent.click(screen.getByRole('button', { name: /copy website html/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/could not build the website html/i));
});

test('T2 replacement-upload-token: non-2xx/{ok:false} blocks the upload with the server message', async () => {
  await readyRender({
    abstract: async () => ({
      ok: true, status: 200,
      json: async () => ({
        effective: 'Ready abstract.', effectiveField: 'formatted', etag: 'W/"1"', status: 100000000, editable: true,
        hasImage: true, submittedAt: '2026-08-01T00:00:00Z', canReplace: true, deliverableEtag: 'W/"d1"',
      }),
    }),
    token: async () => ({ ok: false, status: 500, json: async () => ({ error: 'could not mint token' }) }),
  });
  fireEvent.click(screen.getByRole('tab', { name: /Submission/ }));
  fireEvent.click(screen.getByRole('button', { name: /replace image or caption/i }));
  fireEvent.change(screen.getByLabelText('Replacement image'), {
    target: { files: [new File(['x'], 'new.png', { type: 'image/png' })] },
  });
  fireEvent.click(screen.getByRole('button', { name: /save replacement/i }));
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/could not mint token/i));
  const call = global.fetch.mock.calls.find(([u, o]) => String(u).includes('/replacement-upload-token') && o?.method === 'POST');
  expect(call[1].headers).toMatchObject({ 'Content-Type': 'application/json' });
  const payload = JSON.parse(call[1].body);
  expect(payload).toMatchObject({ requestId: REQ, filename: 'new.png', contentType: 'image/png' });
});
