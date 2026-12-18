import { WritingField } from '../EditorFocus';
import { Button } from '../Layout';
import EmailAddressSummary from '../EmailAddressSummary';
import EmailDialog from '../EmailDialog';
/**
 * ReleaseEmailModal — choose why pending reviewers are being released, then
 * optionally review the courtesy emails before releasing them. No reason is
 * preselected; previews render only once a choice calls for an email.
 *
 * Staff asked for a tune-up step: the release previously sent a fixed
 * server-rendered template straight from a confirm dialog, unlike the invitation
 * flow, which has always been editable per recipient (InviteEmailModal).
 *
 * Flow, mirroring render-emails → send-emails:
 *   1. POST /api/review-manager/render-withdraw-emails  → per-reviewer drafts
 *   2. staff edits subject/body per reviewer
 *   3. POST /api/review-manager/withdraw-sufficient with `overrides`
 *
 * The withdrawal and the email are one server-side operation, so this modal
 * cannot "draft without releasing" — sending IS the release. The button says so.
 *
 * Rows the server will not email (already responded, no address, no PD) come
 * back with a status instead of a draft and are listed as excluded rather than
 * hidden, so the count staff confirm matches what actually goes out.
 *
 * Props:
 *   - requestId    : GUID
 *   - suggestionIds: GUID[] — the pending rows staff selected
 *   - onClose()
 *   - onReleased() — called after a successful release so the parent can refresh
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { RELEASE_REASONS } from '../../config/reviewerLifecycle';
import EmailSendFeedback from '../EmailSendFeedback';
import ReleaseWordingDefault from './ReleaseWordingDefault';
import { requestEnvelope } from '../../utils/api-request';

const EXCLUDED_REASON = {
  not_found: 'No longer in this request',
  wrong_request: 'Belongs to a different request',
  not_pending: 'Already responded or already closed',
  no_email: 'No email address on the reviewer record',
  no_pd: 'No active Program Director on this request — nothing can be sent',
  defaults_unavailable: 'The courtesy note template is unavailable. Check the withdrawal template in Admin or turn off the courtesy note to release without email.',
};

const TEMPLATE_NOTICE = {
  preference_unavailable: 'The sender’s saved wording could not be read, so these emails start from the shared Admin wording.',
  preference_invalid: 'The sender’s saved wording needs correction, so these emails start from the shared Admin wording.',
};

const SEND_RESULT_REASON = {
  withdrawn_email_failed: 'The reviewer was released, but the email failed',
  withdrawn_email_unconfirmed: 'The reviewer was released, but the email result could not be confirmed',
  withdrawn_email_skipped: 'The reviewer was released, but the email template was unavailable',
  withdrawn_no_email: 'The reviewer was released, but no email address was available',
  withdrawn_no_email_by_reason: 'The reviewer was released without an email by choice',
  withdrawn_no_pd: 'The reviewer was released, but no active Program Director could send the email',
  invalid_override: 'The reviewed email was incomplete; reopen and review it again',
  recipient_changed: 'The reviewer’s email address changed after preview; reopen and review the updated recipient',
  sender_changed: 'The Program Director sender changed after preview; reopen and review the updated sender',
  not_pending: 'The reviewer already responded or was already closed',
  changed_skipped: 'The reviewer changed status while the release was being sent',
  not_found: 'The reviewer is no longer available',
  wrong_request: 'The reviewer no longer belongs to this request',
  missing_result: 'The server did not return a result for this reviewer',
};

// write_failed carries a `failure` code the server derives from the discarded
// write error (never the raw upstream message — see
// lib/services/review-manager/withdraw-sufficient-service.js
// classifyWriteFailure). Each sentence names the cause in plain language and
// ends with an action ladder (retry, then contact an administrator), per
// .claude-memory/feedback-user-facing-error-copy-voice.md. It replaces the
// generic "<Name> — <reason>" line, since the sentence already names the
// reviewer once.
const WRITE_FAILED_MESSAGE = {
  write_interlocked: (name) => `${name} is still invited. The system blocked the release in this environment (Dataverse write interlock). Retry from the production site, or contact an administrator.`,
  dataverse_forbidden: (name) => `${name} is still invited. Dataverse refused to save the release for this account. Retry, and if it fails again contact an administrator.`,
  not_found: (name) => `${name} is still invited. The reviewer record could not be found when saving. Reload and retry.`,
  dataverse_unavailable: (name) => `${name} is still invited. The database did not respond when saving the release. This is usually a temporary blip. Retry, and if it keeps failing contact an administrator.`,
  unknown: (name) => `${name} is still invited. The release could not be saved. Retry, and if it keeps failing contact an administrator.`,
};

function writeFailedMessage(name, failure) {
  const build = WRITE_FAILED_MESSAGE[failure] || WRITE_FAILED_MESSAGE.unknown;
  return build(name);
}

const REASON_OPTIONS = [
  {
    value: RELEASE_REASONS.no_longer_needed,
    title: 'No longer needed',
    description: 'We have enough reviewers. A courtesy note goes to each released reviewer.',
  },
  {
    value: RELEASE_REASONS.no_response,
    title: 'No response',
    description: 'The reviewer never answered the invitation. This is recorded on their reviewer history.',
  },
];

export default function ReleaseEmailModal({ requestId, suggestionIds, reviewers = [], onClose, onReleased }) {
  const [drafts, setDrafts] = useState(null);
  const [edits, setEdits] = useState({}); // suggestionId -> { subject?, bodyText? }
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);
  const [sendFeedback, setSendFeedback] = useState(null);
  const [completed, setCompleted] = useState(false);
  // No preselected reason (owner, 2026-09-09): the modal used to open on the
  // email editor before staff had said why they were releasing. Nothing loads
  // and nothing can be released until a reason is chosen.
  const [reason, setReason] = useState(null);
  // Courtesy email is a choice for either reason. Picking a reason resets the
  // checkbox to that reason's default: on for "no longer needed", off for
  // "no response" (owner, 2026-09-12: a reviewer invited only to share the
  // abstract and suggest names should be releasable without an odd email).
  const [sendCourtesyEmail, setSendCourtesyEmail] = useState(false);
  const chooseReason = (value) => {
    setReason(value);
    setSendCourtesyEmail(value === RELEASE_REASONS.no_longer_needed);
  };
  const [refreshing, setRefreshing] = useState(false);
  const [wordingBusy, setWordingBusy] = useState(false);
  const mountedRef = useRef(true);
  const refreshGenerationRef = useRef(0);
  const sendGenerationRef = useRef(0);
  const sendingRef = useRef(false);
  const previewsRequestedRef = useRef(false);

  const selectedNames = new Map(reviewers.map(r => [r.suggestionId, r.name]));
  const reviewerName = draft => draft.name || selectedNames.get(draft.suggestionId) || 'Unnamed reviewer';
  const showPreviews = Boolean(reason) && sendCourtesyEmail;
  const releaseWithoutEmail = Boolean(reason) && !sendCourtesyEmail;

  useEffect(() => {
    // Previews render lazily, the first time a choice calls for an email, and
    // exactly once: `requestId`/`suggestionIds` are fixed for the modal's
    // lifetime (the parent stores the selection when opening it), so switching
    // reasons afterwards reuses the drafts already loaded.
    if (!showPreviews || previewsRequestedRef.current) return undefined;
    previewsRequestedRef.current = true;
    let cancelled = false;
    setLoading(true);
    requestEnvelope('/api/review-manager/render-withdraw-emails', {
      method: 'POST',
      body: { requestId, suggestionIds },
      tolerantBody: true,
    })
      .then((envelope) => {
        if (cancelled) return;
        const data = envelope.data;
        if (!envelope.ok) setLoadError(data.error || `Could not render the emails (${envelope.status})`);
        else setDrafts(data.drafts || []);
      })
      .catch((err) => { if (!cancelled) setLoadError(`Network error: ${err.message}`); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [showPreviews, requestId, suggestionIds]);

  useEffect(() => {
    // StrictMode (dev) runs this cleanup once at mount, so re-arm the guard here.
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      sendGenerationRef.current += 1;
      refreshGenerationRef.current += 1;
    };
  }, []);

  const sendable = useMemo(() => (drafts || []).filter((d) => d.status === 'ok'), [drafts]);
  const excluded = useMemo(() => (drafts || []).filter((d) => d.status !== 'ok'), [drafts]);
  const releaseableIds = !reason
    ? []
    : releaseWithoutEmail
      ? suggestionIds
      : sendable.map((d) => d.suggestionId);
  // The count staff see on the button: the selection until a reason narrows it.
  const releaseCount = reason ? releaseableIds.length : suggestionIds.length;

  const valueFor = (draft, field) => edits[draft.suggestionId]?.[field] ?? draft[field] ?? '';

  const setField = (suggestionId, field, value) => {
    setEdits((prev) => ({ ...prev, [suggestionId]: { ...prev[suggestionId], [field]: value } }));
  };

  // An edit that is blank/whitespace would fall back to the template server-side,
  // which is not what someone who just cleared the box expects. Block instead.
  const blankEdit = showPreviews
    && sendable.some((d) => !String(valueFor(d, 'subject')).trim() || !String(valueFor(d, 'bodyText')).trim());

  const requestClose = () => {
    if (sendingRef.current || refreshing || wordingBusy) return;
    onClose();
  };

  // After the sender saves or clears their default wording, re-render every
  // draft from the server. Per-recipient edits are replaced only after staff
  // confirm; on failure the current drafts stay as they are.
  const refreshWording = async () => {
    if (sendingRef.current || drafts === null || refreshing) return;
    const hasEdits = Object.keys(edits).length > 0;
    if (hasEdits && !window.confirm('Replace your edits to these emails with your saved wording?')) return;
    const generation = ++refreshGenerationRef.current;
    setRefreshing(true);
    setLoadError(null);
    try {
      const envelope = await requestEnvelope('/api/review-manager/render-withdraw-emails', {
        method: 'POST',
        body: { requestId, suggestionIds },
        tolerantBody: true,
      });
      if (!mountedRef.current || generation !== refreshGenerationRef.current) return;
      if (!envelope.ok) {
        setLoadError('The emails could not be refreshed with your saved wording. The current emails are unchanged.');
        return;
      }
      setDrafts(envelope.data.drafts || []);
      setEdits({});
    } catch {
      if (mountedRef.current && generation === refreshGenerationRef.current) {
        setLoadError('The emails could not be refreshed with your saved wording. The current emails are unchanged.');
      }
    } finally {
      if (mountedRef.current && generation === refreshGenerationRef.current) setRefreshing(false);
    }
  };
  const fallbackDraft = sendable.find((d) => d.templateSource === 'shared_fallback');

  const handleSend = async () => {
    if (releaseableIds.length === 0 || sendingRef.current || blankEdit || refreshing || wordingBusy) return;
    const n = releaseableIds.length;
    const ok = window.confirm(
      releaseWithoutEmail
        ? `Release ${n} reviewer${n === 1 ? '' : 's'}? The invitation will be recorded as unanswered and the link will be disabled.`
        : `Release ${n} reviewer${n === 1 ? '' : 's'}? Each receives the email shown and their invitation is closed — they can no longer respond.`,
    );
    if (!ok) return;

    const sendGeneration = sendGenerationRef.current + 1;
    sendGenerationRef.current = sendGeneration;
    sendingRef.current = true;
    setSending(true);
    setSendError(null);
    setSendFeedback(null);
    try {
      // Bind the send to the complete copy and recipient staff reviewed. The
      // server still re-derives recipient and sender and treats these values
      // only as expected-value guards; they can never redirect the email.
      const overrides = {};
      if (showPreviews) {
        for (const draft of sendable) {
          overrides[draft.suggestionId] = {
            subject: valueFor(draft, 'subject'),
            bodyText: valueFor(draft, 'bodyText'),
            to: draft.to,
            from: draft.from,
            senderId: draft.senderId,
          };
        }
      }

      const envelope = await requestEnvelope('/api/review-manager/withdraw-sufficient', {
        method: 'POST',
        body: {
          requestId,
          suggestionIds: releaseableIds,
          reason,
          sendEmail: sendCourtesyEmail,
          ...(Object.keys(overrides).length > 0 ? { overrides } : {}),
        },
        tolerantBody: true,
      });
      const data = envelope.data;
      if (!mountedRef.current || sendGeneration !== sendGenerationRef.current) return;
      if (!envelope.ok) {
        setSendError(data.error || `Release failed (${envelope.status})`);
        return;
      }

      // Only an explicitly emailed row is a clean success. Every other status,
      // including all "withdrawn_*" email failures, remains named and visible.
      const resultById = new Map((Array.isArray(data.results) ? data.results : [])
        .map((result) => [String(result.suggestionId).toLowerCase(), result]));
      const outcomes = releaseableIds.map((suggestionId) => ({
        draft: sendable.find((candidate) => candidate.suggestionId === suggestionId) || { suggestionId },
        result: resultById.get(String(suggestionId).toLowerCase())
          || { suggestionId, status: 'missing_result' },
      }));
      const successStatus = releaseWithoutEmail ? 'withdrawn_no_email_by_reason' : 'withdrawn_emailed';
      const failed = outcomes.filter(({ result }) => result.status !== successStatus);
      if (failed.length > 0) {
        const detail = `${releaseWithoutEmail ? `${outcomes.length - failed.length} recorded. ` : `${outcomes.length - failed.length} sent. `}`
          + `${failed.length} issue${failed.length === 1 ? '' : 's'}: `
          + failed.map(({ draft, result }) => {
            const name = reviewerName(draft);
            if (result.status === 'write_failed') return writeFailedMessage(name, result.failure);
            return `${name} — ${SEND_RESULT_REASON[result.status] || result.status}`;
          }).join('; ');
        const hasUnconfirmed = failed.some(({ result }) => result.status === 'withdrawn_email_unconfirmed');
        setSendFeedback({ outcome: hasUnconfirmed ? 'uncertain' : 'partial', detail });
        if ((data.withdrawn || 0) > 0 && onReleased) onReleased(data.results || []);
        setCompleted(true);
        return;
      }
      if (onReleased) onReleased(data.results || []);
      if (releaseWithoutEmail) {
        sendingRef.current = false;
        onClose();
        return;
      }
      setSendFeedback({ outcome: 'sent' });
      setCompleted(true);
    } catch (err) {
      if (mountedRef.current && sendGeneration === sendGenerationRef.current) {
        setSendFeedback({ outcome: 'uncertain', detail: `The connection ended before the result could be confirmed. Check the recipients before sending again. (${err.message})` });
        setCompleted(true);
      }
    } finally {
      if (mountedRef.current && sendGeneration === sendGenerationRef.current) {
        sendingRef.current = false;
        setSending(false);
      }
    }
  };

  return (
    <EmailDialog label="Release invitations" busy={sending || wordingBusy || refreshing} onClose={requestClose}>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50" onClick={requestClose}>
      <div className="bg-white rounded-lg shadow-xl max-w-3xl w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200 bg-gray-50">
          <h3 className="font-semibold text-gray-900">Release invitations</h3>
          <Button variant="outline" size="sm"
            type="button"
            onClick={requestClose}
            disabled={sending}
            className="text-gray-600 hover:text-gray-900 disabled:opacity-40 disabled:cursor-not-allowed"
            aria-label="Close"
          >
            ✕
          </Button>
        </div>

        <div className="p-4 space-y-4">
          {suggestionIds.some(id => selectedNames.get(id)) && (
            <p className="text-sm font-medium text-gray-900">
              {suggestionIds.map(suggestionId => reviewerName({ suggestionId })).join(', ')}
            </p>
          )}
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-900">Why are these invitations being released?</legend>
            {REASON_OPTIONS.map((option) => {
              const selected = reason === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-lg border-2 px-3 py-2.5 transition-colors focus-within:ring-2 focus-within:ring-blue-600 focus-within:ring-offset-2 ${selected ? 'border-blue-600 bg-blue-50' : 'border-gray-300 bg-white hover:border-gray-500 hover:bg-gray-50'}`}
                >
                  <input
                    type="radio"
                    name="release-reason"
                    value={option.value}
                    checked={selected}
                    onChange={() => chooseReason(option.value)}
                    aria-describedby={`release-reason-${option.value}-description`}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gray-900">{option.title}</span>
                    <span id={`release-reason-${option.value}-description`} className="mt-0.5 block text-sm text-gray-600">
                      {option.description}
                    </span>
                  </span>
                </label>
              );
            })}
            {reason && (
              <label className="ml-[2.625rem] flex cursor-pointer items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={sendCourtesyEmail}
                  onChange={(e) => setSendCourtesyEmail(e.target.checked)}
                  className="h-4 w-4 accent-blue-600"
                />
                {reason === RELEASE_REASONS.no_longer_needed ? 'Send a courtesy note' : 'Also send a courtesy note'}
              </label>
            )}
          </fieldset>

          {showPreviews && loading && <p className="text-sm text-gray-400">Rendering emails…</p>}
          {showPreviews && loadError && <p className="text-sm text-red-600">{loadError}</p>}

          {releaseWithoutEmail && (
            <p className="text-sm text-gray-600">
              {reason === RELEASE_REASONS.no_response
                ? 'No email will be sent. The link is disabled and the invitation is recorded as unanswered.'
                : 'No email will be sent. The invitation is recorded as released by the Foundation.'}
            </p>
          )}

          {showPreviews && excluded.length > 0 && (
            <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-medium">
                {excluded.length} selected reviewer{excluded.length === 1 ? '' : 's'} will not be emailed:
              </p>
              <ul className="list-disc list-inside space-y-0.5 mt-1">
                {excluded.map((d) => (
                  <li key={d.suggestionId}>
                    {reviewerName(d)} — {EXCLUDED_REASON[d.status] || d.status}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {showPreviews && fallbackDraft && (
            <p className="text-sm text-amber-700">{TEMPLATE_NOTICE[fallbackDraft.templateNotice] || TEMPLATE_NOTICE.preference_unavailable}</p>
          )}

          {showPreviews && sendable.map((draft) => (
            <div key={draft.suggestionId} className="rounded-md border border-gray-200 p-3 space-y-2">
              <EmailAddressSummary from={draft.from} to={draft.to} />
              <div className="text-sm">
                <span className="font-medium text-gray-900">{reviewerName(draft)}</span>{' '}
                <span className="text-gray-500">&lt;{draft.to}&gt;</span>
              </div>
              <label className="block">
                <span className="text-xs font-medium text-gray-600">Subject</span>
                <input
                  type="text"
                  value={valueFor(draft, 'subject')}
                  onChange={(e) => setField(draft.suggestionId, 'subject', e.target.value)}
                  disabled={refreshing || wordingBusy}
                  className="mt-1 w-full rounded border border-gray-300 px-2 py-1 text-sm"
                />
              </label>
              <div className="block">
                <WritingField label="Message" caption={<span className="text-xs font-medium text-gray-600">Message</span>}
                  rows={12}
                  value={valueFor(draft, 'bodyText')}
                  onChange={(e) => setField(draft.suggestionId, 'bodyText', e.target.value)}
                  disabled={refreshing || wordingBusy}
                  className="mt-1 w-full rounded border border-gray-300 px-2 py-1 text-sm font-mono"
                />
              </div>
            </div>
          ))}

          {showPreviews && !completed && sendable.length > 0 && (
            <ReleaseWordingDefault
              kind="withdraw"
              senderId={sendable[0].senderId}
              disabled={sending || refreshing}
              onChanged={refreshWording}
              onBusyChange={setWordingBusy}
            />
          )}

          {showPreviews && !loading && !loadError && sendable.length === 0 && (
            <p className="text-sm text-gray-600">There is nothing to send.</p>
          )}

          {blankEdit && (
            <p className="text-sm text-red-600">Subject and message cannot be empty.</p>
          )}
          {sendError && <p className="text-sm text-red-600">{sendError}</p>}
          {sendFeedback && <EmailSendFeedback status={sendFeedback.outcome} title={sendFeedback.title} message={sendFeedback.detail} />}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" size="sm"
              type="button"
              onClick={requestClose}
              disabled={sending}
              className="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {completed ? 'Done' : 'Cancel'}
            </Button>
            {!completed && <Button variant="primary" size="sm"
              type="button"
              onClick={handleSend}
              disabled={!reason || (showPreviews && (loading || drafts === null)) || sending || refreshing || wordingBusy || releaseableIds.length === 0 || blankEdit}
              className="px-3 py-1.5 text-sm font-medium disabled:opacity-50 rounded-md"
            >
              {sending ? 'Releasing…' : `Release (${releaseCount})`}
            </Button>}
          </div>
        </div>
      </div>
    </div>
    </EmailDialog>
  );
}
