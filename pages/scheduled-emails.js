import { WritingField } from '../shared/components/EditorFocus';
import ScheduledGranteeReminderDefaults from '../shared/components/ScheduledGranteeReminderDefaults';
import EmailAddressSummary from '../shared/components/EmailAddressSummary';
/** PD inbox for personalized emails awaiting their scheduled send. */

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/router';
import Layout, { PageHeader, Card, Button } from '../shared/components/Layout';
import { useProfile } from '../shared/context/ProfileContext';
import EmailSendFeedback from '../shared/components/EmailSendFeedback';
import {
  SCHEDULED_EMAIL_ATTENTION,
  SCHEDULED_EMAIL_ATTENTION_COPY,
  scheduledEmailActionsAllowed,
  scheduledEmailAttentionReason,
} from '../shared/utils/scheduled-email-attention';
import { requestJson, requestEnvelope } from '../shared/utils/api-request';

function formatWhen(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  });
}

function statusLabel(message) {
  if (message.status === 'sent') return 'Sent';
  if (message.status === 'stopped') return 'Stopped';
  if (message.status === 'sending') return 'Sending';
  // A2/A3: attention rows are decided by the shared helper, never by status.
  const attention = scheduledEmailAttentionReason(message);
  if (attention === SCHEDULED_EMAIL_ATTENTION.CORRELATION_RECOVERY) return 'Held — email history needs recovery';
  if (attention === SCHEDULED_EMAIL_ATTENTION.PD_HANDOFF_HELD) return 'Held — current PD needs verification';
  if (attention === SCHEDULED_EMAIL_ATTENTION.UNCONFIRMED) return 'Send status is uncertain';
  if (attention === SCHEDULED_EMAIL_ATTENTION.ACTIVITY_MISSING) return 'Needs attention — Dynamics email not found';
  if (attention === SCHEDULED_EMAIL_ATTENTION.ACTIVITY_FORBIDDEN) return 'Needs attention — Dynamics email could not be read';
  const waitingApproval = message.approvalRequired && !message.approvedAt;
  if (message.status === 'failed') {
    return waitingApproval
      ? 'Send failed — waiting for your approval'
      : 'Send failed — retry available';
  }
  if (waitingApproval) return 'Waiting for your approval — will not send';
  if (message.editedAt) return 'Edited and scheduled';
  if (message.approvedAt) return 'Approved and scheduled';
  return 'Scheduled — will send automatically';
}

export default function ScheduledEmailsPage() {
  const router = useRouter();
  const { status: profileStatus, currentProfile } = useProfile();
  const [messages, setMessages] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [subject, setSubject] = useState('');
  const [bodyText, setBodyText] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [actionFeedback, setActionFeedback] = useState(null);
  // Review posture: the coarse review-all override plus this PD's VIP flags.
  const [reviewAll, setReviewAll] = useState(null);
  const [savingReviewAll, setSavingReviewAll] = useState(false);
  const [vipContactIds, setVipContactIds] = useState(null);
  const [postureErrors, setPostureErrors] = useState({ preference: null, vip: null });
  const [savingVip, setSavingVip] = useState(false);

  useEffect(() => {
    if (profileStatus !== 'ready' || !currentProfile?.id) return;
    const controller = new AbortController();
    setReviewAll(null);
    setVipContactIds(null);
    setPostureErrors({ preference: null, vip: null });
    const loadPosture = (kind, url, onSuccess) => {
      requestEnvelope(url, { signal: controller.signal, tolerantBody: true })
        .then((envelope) => {
          if (controller.signal.aborted) return;
          if (!envelope.ok) {
            setPostureErrors((current) => ({
              ...current,
              [kind]: envelope.error?.message || `Request failed (${envelope.status})`,
            }));
            return;
          }
          setPostureErrors((current) => ({ ...current, [kind]: null }));
          onSuccess(envelope.data);
        })
        .catch((err) => {
          if (!controller.signal.aborted && err.name !== 'AbortError') {
            setPostureErrors((current) => ({ ...current, [kind]: err.message }));
          }
        });
    };
    loadPosture('preference', '/api/email-automation-preferences', (data) => {
      setReviewAll(data?.preference?.reviewAll === true);
    });
    loadPosture('vip', '/api/scheduled-emails/vip-flags', (data) => {
      setVipContactIds(new Set((data?.flags || []).map((flag) => flag.contactId)));
    });
    return () => controller.abort();
  }, [profileStatus, currentProfile?.id]);

  const saveReviewAll = async (next) => {
    setSavingReviewAll(true);
    setError(null);
    try {
      const data = await requestJson('/api/email-automation-preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: { reviewAll: next },
        tolerantBody: true,
        fallbackMessage: 'Could not save your review preference.',
      });
      setReviewAll(data.preference.reviewAll);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingReviewAll(false);
    }
  };

  const saveVipFlag = async (contactId, flagged) => {
    setSavingVip(true);
    setError(null);
    try {
      const data = await requestJson('/api/scheduled-emails/vip-flags', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: { contactId, flagged },
        tolerantBody: true,
        fallbackMessage: 'Could not update the review flag.',
      });
      setVipContactIds((current) => {
        const next = new Set(current);
        if (data.flagged) next.add(data.contactId);
        else next.delete(data.contactId);
        return next;
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingVip(false);
    }
  };

  useEffect(() => {
    if (!router.isReady || profileStatus !== 'ready' || !currentProfile?.id) return;
    const controller = new AbortController();
    setLoading(true);
    requestJson('/api/scheduled-emails', {
      signal: controller.signal,
      tolerantBody: true,
      fallbackMessage: 'Could not load scheduled emails.',
    })
      .then((data) => data.messages || [])
      .then((rows) => {
        setMessages(rows);
        const requested = new URLSearchParams(window.location.search).get('message');
        setSelectedId(rows.some((row) => row.id === requested) ? requested : rows[0]?.id || null);
        setError(null);
      })
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [router.isReady, profileStatus, currentProfile?.id]);

  const selected = useMemo(
    () => messages.find((message) => message.id === selectedId) || null,
    [messages, selectedId],
  );

  useEffect(() => {
    setSubject(selected?.subject || '');
    setBodyText(selected?.bodyText || '');
  }, [selected?.id, selected?.version]);

  // Feedback clears on a different message (and at the start of each action),
  // not on a version change: a refused send-now returns the re-addressed row
  // with a new version, and its "Recipients changed" warning must stay visible.
  useEffect(() => {
    setActionFeedback(null);
  }, [selected?.id]);

  const chooseMessage = (id) => {
    setSelectedId(id);
    router.replace({ pathname: '/scheduled-emails', query: { message: id } }, undefined, { shallow: true }).catch(err => { if (!err.cancelled) setError(err.message); });
  };

  const runAction = async (action, extra = {}) => {
    if (!selected) return;
    setSaving(true);
    setError(null);
    setActionFeedback(null);
    try {
      const { ok, data } = await requestEnvelope(`/api/scheduled-emails/${selected.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: { action, version: selected.version, ...extra },
        tolerantBody: true,
      });
      if (data.outcome === 'uncertain') {
        setActionFeedback({ status: 'uncertain', message: `${data.error} Check the recipient before trying again.` });
        return;
      }
      if (!ok) {
        // Part B: a refused send-now can still return the re-addressed row.
        if (data.message?.id) {
          setMessages((current) => current.map((message) => (
            message.id === data.message.id ? data.message : message
          )));
        }
        if (data.held) { setError(data.error); return; }
        const actionError = new Error(data.error || 'The scheduled email could not be updated.');
        actionError.outcome = data.outcome || 'failed';
        throw actionError;
      }
      setMessages((current) => current.map((message) => (
        message.id === data.message.id ? data.message : message
      )));
      if (action === 'send_now') {
        setActionFeedback({ status: 'sent' });
      }
    } catch (err) {
      if (action === 'send_now') {
        const status = err.outcome === 'failed' ? 'failed' : 'uncertain';
        setActionFeedback({
          status,
          message: status === 'uncertain'
            ? `The connection ended before the result could be confirmed. Check the recipient before trying again. (${err.message})`
            : err.message,
        });
      } else {
        setError(err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  // A2/A3/A4: one predicate for every action, shared with the route guard.
  const actions = selected ? scheduledEmailActionsAllowed(selected) : null;
  const editable = Boolean(actions?.edit);
  const lockedReason = selected && !editable && ['scheduled', 'failed'].includes(selected.status)
    ? (actions.reason
      ? SCHEDULED_EMAIL_ATTENTION_COPY[actions.reason]
      : 'This message already has a Dynamics email, so it can no longer be edited or approved. Stop it and send by hand if needed.')
    : null;
  const draftDirty = Boolean(
    selected && (subject !== selected.subject || bodyText !== selected.bodyText),
  );

  return (
    <Layout title="Scheduled Emails" maxWidth="6xl">
      <PageHeader
        title="Scheduled Emails"
        subtitle="Review personalized messages that will be sent automatically on your behalf."
      />
      <div className="py-8">
        <ScheduledGranteeReminderDefaults profileId={currentProfile?.id} profileStatus={profileStatus} disabled={saving} />
        {(postureErrors.preference || postureErrors.vip) && (
          <div role="alert" className="mb-4 space-y-1 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            {postureErrors.preference && <p>Review preference: {postureErrors.preference}</p>}
            {postureErrors.vip && <p>VIP flags: {postureErrors.vip}</p>}
          </div>
        )}
        {error && (
          <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>
        )}
        {actionFeedback && (
          <EmailSendFeedback className="mb-4" status={actionFeedback.status} message={actionFeedback.message} />
        )}
        {reviewAll !== null && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white p-4">
            <label className="flex items-center gap-3 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={reviewAll}
                disabled={savingReviewAll}
                onChange={(event) => saveReviewAll(event.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>
                <span className="block font-medium text-gray-900">Review every automated email before it sends</span>
                <span className="block text-gray-600">
                  Off: only mail to recipients you flag waits for approval. Applies to future messages only.
                </span>
              </span>
            </label>
          </div>
        )}
        {loading ? (
          <div className="py-12 text-center text-gray-500">Loading scheduled emails…</div>
        ) : messages.length === 0 ? (
          <Card>
            <div className="py-10 text-center">
              <h2 className="text-lg font-medium text-gray-900">No scheduled emails</h2>
              <p className="mt-2 text-sm text-gray-600">Messages appear here as soon as an automated reminder is scheduled for one of your grants.</p>
            </div>
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[320px,minmax(0,1fr)]">
            <Card>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-gray-500">Messages</h2>
              <div className="space-y-2">
                {messages.map((message) => (
                  <button
                    key={message.id}
                    type="button"
                    onClick={() => chooseMessage(message.id)}
                    className={`w-full rounded-lg border p-3 text-left ${
                      selectedId === message.id
                        ? 'border-indigo-300 bg-indigo-50'
                        : 'border-gray-200 bg-white hover:bg-gray-50'
                    }`}
                  >
                    <span className="block truncate text-sm font-medium text-gray-900">{message.recipientName}</span>
                    <span className="mt-1 block truncate text-xs text-gray-600">{message.subject}</span>
                    <span className="mt-2 block text-xs text-gray-500">{statusLabel(message)}</span>
                  </button>
                ))}
              </div>
            </Card>

            {selected && (
              <div className="space-y-6">
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900">{statusLabel(selected)}</h2>
                      <p className="mt-1 text-sm text-gray-600">
                        Scheduled to send {formatWhen(selected.scheduledSendAt)}
                      </p>
                    </div>
                    <span className="rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-700">
                      Version {selected.version}
                    </span>
                  </div>
                  <div className="mt-5"><EmailAddressSummary from={selected.from} to={selected.toRecipients} cc={selected.ccRecipients} /></div>
                  <div className="mt-5 rounded-lg border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                    {selected.automationNotice}
                  </div>
                  {selected.recipientContactIds?.length > 0 && (
                    <label className="mt-4 flex items-center gap-3 text-sm text-gray-700">
                      <input
                        type="checkbox"
                        checked={vipContactIds?.has(selected.recipientContactIds[0]) || false}
                        disabled={savingVip || vipContactIds === null}
                        onChange={(event) => saveVipFlag(selected.recipientContactIds[0], event.target.checked)}
                        className="h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>
                        Always review emails to {selected.recipientName} before sending.
                        <span className="text-gray-500"> Applies to future messages only.</span>
                      </span>
                    </label>
                  )}
                </Card>

                <Card>
                  <div className="space-y-4">
                    <label className="block text-sm font-medium text-gray-700">
                      Subject
                      <input
                        type="text"
                        value={subject}
                        onChange={(event) => setSubject(event.target.value)}
                        disabled={!editable || saving}
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 disabled:bg-gray-100"
                      />
                    </label>
                    <div className="block text-sm font-medium text-gray-700">
                      <WritingField label="Message"
                        value={bodyText}
                        onChange={(event) => setBodyText(event.target.value)}
                        disabled={!editable || saving}
                        rows={14}
                        className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 font-mono text-sm disabled:bg-gray-100"
                      />
                    </div>
                    <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-600">
                      Your saved signature is appended automatically and cannot be edited for only this message.
                    </div>
                    {actions?.stop && (
                      <div>
                        {lockedReason && (
                          <p role="status" className="mb-3 text-right text-sm text-amber-700">
                            {lockedReason}
                          </p>
                        )}
                        {draftDirty && (
                          <p className="mb-3 text-right text-sm text-amber-700">
                            Save your changes before approving or sending this message.
                          </p>
                        )}
                        <div className="flex flex-wrap justify-end gap-2">
                          <Button
                            variant="secondary"
                            size="sm"
                            type="button"
                            disabled={saving}
                            onClick={() => {
                              if (window.confirm('Stop this scheduled message? It will not be sent automatically.')) {
                                runAction('stop');
                              }
                            }}
                          >
                            Stop this message
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            type="button"
                            disabled={saving || draftDirty || !actions?.approve}
                            onClick={() => runAction('approve')}
                          >
                            Looks good
                          </Button>
                          <Button
                            variant="secondary"
                            size="sm"
                            type="button"
                            disabled={saving || draftDirty || !actions?.sendNow}
                            onClick={() => {
                              if (window.confirm(actions.reason === SCHEDULED_EMAIL_ATTENTION.PD_HANDOFF_HELD
                                ? 'Retry sending this exact message now? Ownership is checked again. If verified, this sends immediately and approves this send.'
                                : 'Send this message now?')) runAction('send_now');
                            }}
                          >
                            {actions.reason === SCHEDULED_EMAIL_ATTENTION.PD_HANDOFF_HELD ? 'Retry send' : 'Send now'}
                          </Button>
                          <Button
                            variant="primary"
                            size="sm"
                            type="button"
                            disabled={saving || !editable || !draftDirty || !subject.trim() || bodyText.trim().length < 10}
                            loading={saving}
                            onClick={() => runAction('edit', { subject, bodyText })}
                          >
                            Save changes
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                </Card>

                <Card>
                  <h2 className="mb-3 text-lg font-semibold text-gray-900">Recipient preview</h2>
                  <iframe
                    title="Scheduled email recipient preview"
                    sandbox=""
                    srcDoc={selected.previewHtml}
                    className="h-[520px] w-full rounded-lg border border-gray-200 bg-white"
                  />
                </Card>
              </div>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
