import EditorFocus, { FocusTextarea, WritingField } from '../EditorFocus';
import { reserveInvitations, settleInvitations } from './invitation-delivery';
import { Button } from '../Layout';
import EmailAddressSummary from '../EmailAddressSummary';
import LegacyWordingDefault from './LegacyWordingDefault';
import EmailDialog from '../EmailDialog';
/**
 * InviteEmailModal — a lean preview→send modal for INVITING saved candidates to
 * review (Workbench Candidates tab). Deliberately NOT the Review Manager
 * EmailModal (which is coupled to localStorage templates and materials
 * attachments). This one is invitation-only:
 *   render-emails (templateType:'invitation', previews the accept/decline link
 *   position via {{externalLink}}) → editable preview → send-emails (mints and
 *   substitutes the live recipient token immediately before dispatch)
 *   (templateType:'invitation' → sets invited+emailSentAt, no status bump;
 *   skips already-invited unless allowResend).
 *
 * Review-process timeline: the respond-by value appears in the invitation body.
 * The proposal now goes out when a reviewer accepts, so the retired
 * {{proposalDelivery}} token resolves to blank and its line is dropped from
 * live or per-PD wording that still carries it. They are interpolated CLIENT-SIDE here (not via
 * render-emails) so a blank date drops its line instead of leaking a literal
 * {{token}} into a real email, and so editing a draft doesn't require re-fetching
 * the preview. Load order is built-in defaults → per-user sticky values →
 * admin cycle defaults → request campaign config; more specific values win.
 * The review due date is NOT client-side (D48): render-emails fills
 * {{reviewDue}} from the request date or the cycle calendar and returns it; the
 * modal shows it read-only and send-emails stores it before dispatch.
 *
 * Props:
 *   - requestId   : current akoya_request GUID; used to load request campaign settings
 *   - candidates : [{ suggestionId, name, email }] to invite (already filtered)
 *   - settings   : { signature }
 *   - allowResend: when true, the server re-sends to already-invited candidates
 *   - onClose, onSent — onSent receives { invitedSuggestionIds, sentAt }: the
 *     rows the server confirmed BOTH dispatched and lifecycle-stamped
 *     (inviteRecorded !== false), so the parent can paint them invited on top
 *     of its refetch rather than trusting the read to already reflect the send.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import EmailSendFeedback from '../EmailSendFeedback';
import { readSseStream } from './sse';
import { PREFERENCE_KEYS } from '../../config/reviewerFinderPreferences';
import { loadEmailTemplateState, EMPTY_TEMPLATES } from './email-template-store';
import {
  classifyInvitationLinks,
  INVALID_SECURE_LINK_SKIP_REASON,
} from '../../../lib/utils/invitation-link-validator';
import { renderPreviewFailureMessage, RENDER_PREVIEW_NETWORK_MESSAGE } from './render-preview-failure';
import { SEND_SKIP_REASON_LABEL } from '../../utils/reviewer-send-skip-reasons';
import { requestEnvelope } from '../../utils/api-request';

// Parse a YYYY-MM-DD as LOCAL time (not UTC) and format as "January 15, 2026".
function formatDate(ymd) {
  if (!ymd) return '';
  const [y, m, d] = String(ymd).split('-').map(Number);
  if (!y || !m || !d) return '';
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
}

// Reviewer-engagement Phase 1: respond-by is now a "days to respond" OFFSET, not a
// fixed date (a fixed day-0 date shortchanges later invite waves). The email still
// shows a concrete respond-by DATE — computed here as today + offset, which closely
// tracks the per-reviewer deadline the Phase-3 cron derives server-side from each
// suggestion's real emailSentAt + respondOffsetDays. Returns YYYY-MM-DD (local).
function addDaysToTodayYmd(days, today = new Date()) {
  const n = Number(days);
  if (days === '' || days == null || !Number.isFinite(n) || n < 0) return '';
  const dt = new Date(today);
  dt.setDate(dt.getDate() + Math.round(n));
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Friendly text for the skip reasons the server emits; falls back to the raw
// reason string for anything not called out here.
function skipReasonLabel(reason) {
  if (reason === 'missing_secure_link') return 'missing secure link';
  if (reason === INVALID_SECURE_LINK_SKIP_REASON) return 'invalid secure invitation link; restore {{externalLink}} in the invitation template';
  if (reason === 'unresolved_placeholder') return 'unfilled {{field}}';
  if (reason === 'email_research_only') return 'address is research-only, not invite-ready';
  if (reason === 'address_conflict_pending') return 'stored and newly found addresses conflict';
  if (reason === 'program_director_sender_unavailable') return 'assigned Program Director cannot send email';
  return reason;
}

function normalizeOffsetInput(value) {
  if (value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : '';
}

// Resolve each client-side timing token to its display string. respond-by comes
// from the offset (today + N days). {{proposalDelivery}} is retired (the proposal
// is emailed on acceptance) and stays blank so its line is dropped instead of
// leaking a literal token, which send-emails would refuse. These are
// NOT server placeholders — render-emails leaves them literal and we substitute
// here. {{reviewDue}} is server-filled (D48); its entry only covers a body the
// server left unfilled, using the same server-returned date.
function timingTokenValues(timing) {
  return {
    '{{respondBy}}': formatDate(addDaysToTodayYmd(timing.respondOffsetDays)),
    '{{proposalDelivery}}': '',
    '{{reviewDue}}': formatDate(timing.reviewDueDate),
  };
}

function timingSummary(timing) {
  const items = [];
  const respondBy = formatDate(addDaysToTodayYmd(timing.respondOffsetDays));
  if (respondBy) items.push(`Respond by ${respondBy}`);
  const reviewDue = formatDate(timing.reviewDueDate);
  if (reviewDue) items.push(`Reviews due ${reviewDue}`);
  return items.join(' · ') || 'No timeline dates set';
}

// Substitute the timing tokens with formatted dates. A line whose token has no
// value is dropped entirely (so the bullet doesn't appear with a blank/leftover
// token). The "Review timeline:" header is dropped when nothing is set at all.
// The retired token is removed automatically only on a recognized standalone
// release line (the old seed's "We send the full proposal — around …", the
// live default's "We expect to send the full proposal to you on …", or
// "Proposal(s) delivered/sent/released … on …"). Any other line carrying it is
// kept with the literal token visible, and Send stays blocked until the PD
// edits it, so custom wording never silently loses a link or deadline.
const RETIRED_RELEASE_LINE = /^(?:we (?:will |expect to )?send (?:you )?the full proposal(?: to you)?|proposals?(?: (?:will be )?(?:delivered|sent|released)(?: to (?:you|reviewers))?)?)\s*(?:[—–-]\s*)?(?:around|on|by)?\s*[.:]?\s*$/i;

export function isMixedLegacyReleaseLine(line) {
  if (!String(line || '').includes('{{proposalDelivery}}')) return false;
  const rest = line.split('{{proposalDelivery}}').join('').replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim();
  return !RETIRED_RELEASE_LINE.test(rest);
}

export function applyTiming(body, timing) {
  const values = timingTokenValues(timing);
  const anySet = Object.values(values).some(Boolean);
  const lines = body.split('\n');
  const out = [];
  for (const line of lines) {
    if (!anySet && /^\s*Review timeline:\s*$/.test(line)) continue;
    let drop = false;
    let next = line;
    const keepLegacyToken = isMixedLegacyReleaseLine(line);
    for (const [token, value] of Object.entries(values)) {
      if (line.includes(token)) {
        // A kept mixed line is never dropped: blank tokens stay literal so
        // Send remains blocked until the PD fixes it.
        if (keepLegacyToken && !value) continue;
        if (!value) { drop = true; break; }
        next = next.split(token).join(value);
      }
    }
    if (!drop) out.push(next);
  }
  return out.join('\n');
}

// Advisory timeline check. Reviews falling due on or before the response
// deadline is untidy rather than impossible: reviewers usually accept well
// inside the window, and a late acceptance is handled operationally by granting
// an extension (`wmkf_reviewduedateoverride`, per-reviewer, S417). It also
// arrives on its own as `respondBy` drifts, so it must not disable Send —
// that was the original bug in a narrower window (owner decision 2026-08-12).
//
// Deliberately advisory-only. It names the EXTENSION as the remedy, and must not
// tell the PD to fix this by editing the due date in the panel above: on any wave
// after the first that silently fails. `send-emails-service.js` seeds request
// campaign config "set only if unset"
// (`if (dueDate != null && reqRec.wmkf_reviewduedate == null)`), and skips seeding
// entirely for `allowResend` — so a late-cycle edit changes THIS email's copy while
// the request, portal, reminder sweep, and token math keep the original date. The
// per-reviewer override is the only authoritative remedy; it is what
// `resolveEffectiveReviewDueDate` reads everywhere. (Codex adversarial review,
// 2026-08-12, against an earlier version of this string that did exactly that.)
//
// A bespoke per-invitation due date was considered and declined as not worth the
// effort for a condition that disappears next cycle, when materials are in hand at
// invitation time.
export function invitationTimelineWarning(timing, today = new Date()) {
  const respondBy = addDaysToTodayYmd(timing.respondOffsetDays, today);
  const reviewDue = timing.reviewDueDate || '';

  if (respondBy && reviewDue && reviewDue <= respondBy) {
    return 'Reviews are due on or before the response deadline. If this reviewer accepts late, grant them an extension from Track Reviewers.';
  }
  return null;
}

// Invitation subjects may use {{respondBy}}. When a campaign intentionally has
// no response offset, drop the "Action needed by …" prefix rather than leaking a
// literal token or producing an awkward empty date.
export function applySubjectTiming(subject, timing) {
  const respondBy = timingTokenValues(timing)['{{respondBy}}'];
  if (respondBy) return String(subject || '').split('{{respondBy}}').join(respondBy);
  return String(subject || '')
    .replace(/Action needed by\s*\{\{respondBy\}\}\s*:\s*/i, '')
    .replace(/\{\{respondBy\}\}/g, '')
    .trim();
}

// Bounded per-render network timeout for /api/review-manager/render-emails.
// This modal unmounts on close (unlike ReviewerManagePanel's EmailModal), so a
// hung render can't wedge a later session — but within one open session, Retry
// must still recover, so a stuck fetch needs a ceiling. Since d040a7a3 preview
// renders are read-only server-side (no token minting), aborting here can
// never strand a durable write.
export const PREVIEW_RENDER_TIMEOUT_MS = 45000;

export const LEGACY_RELEASE_BLOCK_MESSAGE = 'Your saved wording mentions the proposal release date in a way that can’t be removed automatically. Edit your default wording, or this email’s subject or message, to take out {{proposalDelivery}} before sending.';

// Keep the exact server link outside editable text. The send payload still
// carries the original placeholder, never the display label.
function InvitationMessage({ draft, disabled, onChange }) {
  const parts = (draft.body || '').split(/(\r?\n?https?:\/\/[^\s/]+\/external\/review\/send_time_token\.pending_authority\.not_live(?=\s|$)(?:\r?\n)?)/g);
  const name = draft.candidateName || draft.candidateEmail || draft.suggestionId;
  return (
    <EditorFocus plain label={`Message for ${name}`} hint="Collapse to review the invitation before sending.">
      {({ expanded }) => (
        <div className={expanded ? 'flex min-h-0 flex-1 flex-col overflow-auto' : 'contents'}>
          {parts.map((part, i) => i % 2 ? (
            <div key={i} className="border-y border-gray-200 py-2 text-center text-sm font-medium text-gray-600">
              Accept / Decline buttons
            </div>
          ) : (
            <textarea aria-label={i ? 'Message after buttons for ' + name + ' (' + i / 2 + ')' : 'Message for ' + name} key={i} disabled={disabled}
              className={`block w-full rounded border border-gray-300 px-3 py-2 disabled:bg-gray-100 disabled:text-gray-500 disabled:cursor-not-allowed ${expanded
                ? 'min-h-32 flex-1 resize-none text-base leading-relaxed' : 'resize-y text-sm leading-6'}`}
              rows={Math.min(10, Math.max(i ? 2 : 4, part.split('\n').length + 1))}
              value={part}
              onChange={event => {
                const next = [...parts];
                const value = event.target.value;
                next[i] = value;
                if (i && value && !next[i - 1].endsWith('\n')) next[i - 1] += '\n';
                if (i < parts.length - 1 && value && !next[i + 1].startsWith('\n')) next[i + 1] = '\n' + next[i + 1];
                onChange(next.join(''));
              }}
            />
          ))}
        </div>
      )}
    </EditorFocus>
  );
}

export default function InviteEmailModal({ requestId = null, candidates = [], settings = {}, allowResend = false, vipUnknown = false, reviewEveryDraft = false, draftOnly = false, panelCheck, recovery, onReturnToVerify, previewStale = false, onClose, onSent }) {
  const [step, setStep] = useState('preview'); // preview | sending | sent | error
  const [rawDrafts, setRawDrafts] = useState([]); // from render-emails, timing tokens still literal
  const [edits, setEdits] = useState({}); // suggestionId -> { subject?, body? } user overrides
  const [timing, setTiming] = useState({ respondOffsetDays: 7, reviewDueDate: '' });
  const pendingRecovery = useRef(recovery);
  const [recoveryNotice, setRecoveryNotice] = useState('');
  // undefined means the request setting hasn't been confirmed. Only null
  // permits a first-wave choice. Zero is an established same-day deadline.
  const [savedOffset, setSavedOffset] = useState(undefined);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [template, setTemplate] = useState(EMPTY_TEMPLATES.invitation); // resolved invitation template (admin default + per-PD override), loaded on open
  const [defaultWordingBusy, setDefaultWordingBusy] = useState(false);
  const [templateNotice, setTemplateNotice] = useState(null);
  const [templateLoaded, setTemplateLoaded] = useState(false); // gate the first render until the template load settles (see renderPreviews) — the initial `template` is the EMPTY skeleton
  const [error, setError] = useState(null);
  // True only when the last preview render failed — gates the banner's Retry
  // button so it never offers to re-render on a send-path error.
  const [previewFailed, setPreviewFailed] = useState(false);
  // True whenever a render is queued or in flight (single-flight serialization
  // below) — disables Preview/Retry so a click can't start a second overlapping
  // durable render call while one is already outstanding.
  const [rendering, setRendering] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0, message: 'Rendering previews…' });
  const [results, setResults] = useState({ sent: [], failed: [], skipped: [], unconfirmed: [] });
  // VIP routing (owner decision 2026-08-26): drafts for VIP-flagged people
  // render as full editable cards; the rest collapse to a batch summary with
  // on-demand expansion. Expansion is view state only — the send payload is
  // identical either way.
  const [expandedIds, setExpandedIds] = useState(() => new Set());
  const [confirmedLowConfidenceIds, setConfirmedLowConfidenceIds] = useState({});
  const [abstractEditorOpen, setAbstractEditorOpen] = useState(false);
  const [abstractDraft, setAbstractDraft] = useState('');
  const [abstractSaving, setAbstractSaving] = useState(false);
  const [abstractError, setAbstractError] = useState(null);
  // Per-recipient clipboard feedback retained for backwards-compatible drafts.
  // New previews do not mint live links; research-only rows point staff to
  // address verification or the explicit token-regeneration workflow instead.
  const [manualLinkCopyState, setManualLinkCopyState] = useState({});
  // Per-recipient state for the S387 staff address attestation offered on the same
  // research-only rows: suggestionId -> { verifying, error }.
  const [verifyState, setVerifyState] = useState({});
  const [verifyEvidence, setVerifyEvidence] = useState({});
  const [repairState, setRepairState] = useState({});
  const mountedRef = useRef(true);
  const sending = useRef(false);
  const stalePreview = useRef(false);
  const [invalidated, setInvalidated] = useState(false);
  if (previewStale && !invalidated) setInvalidated(true);
  useEffect(() => {
    if (previewStale) stalePreview.current = true;
  }, [previewStale]);
  // Advisory only — deliberately NOT part of the `disabled` condition below.
  const timelineWarning = invitationTimelineWarning(timing);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // This modal unmounts on close, so a still-outstanding render's fetch
      // would otherwise dangle past PREVIEW_RENDER_TIMEOUT_MS for no reason —
      // abort it immediately.
      if (activeRenderAbortRef.current) {
        activeRenderAbortRef.current.abort();
        activeRenderAbortRef.current = null;
      }
    };
  }, []);

  // Stable across renders (candidates is a fresh array each parent render, so a
  // raw .map() would give renderPreviews a new identity every render and the
  // render-previews effect below would re-fetch in a loop). Key on the id list.
  const idsKey = candidates.map((c) => c.suggestionId).filter(Boolean).join(',');
  const suggestionIds = useMemo(() => (idsKey ? idsKey.split(',') : []), [idsKey]);

  // On open: load the user's invitation template + sticky timing defaults, then
  // overlay admin cycle defaults, then request-level campaign config for the
  // fields that are shared with Campaign settings. This keeps stale per-user
  // defaults from showing a different review due date than the admin/request
  // source of truth.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const nextTiming = {};
      try {
        const envelope = await requestEnvelope(
          `/api/user-preferences?key=${encodeURIComponent(PREFERENCE_KEYS.INVITE_TIMING)}`,
          { tolerantBody: true },
        );
        const data = envelope.data;
        if (envelope.ok && data?.value) {
          const parsed = typeof data.value === 'string' ? JSON.parse(data.value) : data.value;
          // Pick only the known keys (a pre-Phase-1 sticky value carries the retired
          // `respondByDate` date — ignore it; respondOffsetDays falls back to default 7).
          if (parsed.respondOffsetDays != null && parsed.respondOffsetDays !== '') nextTiming.respondOffsetDays = parsed.respondOffsetDays;
        }
      } catch { /* sticky defaults are best-effort */ }
      try {
        const envelope = await requestEnvelope('/api/review-manager/campaign-timeline-defaults', { tolerantBody: true });
        const data = envelope.data;
        if (envelope.ok && data?.timeline && data.isDefault !== true) {
          const d = data.timeline;
          nextTiming.respondOffsetDays = d.respondOffsetDays == null ? '' : d.respondOffsetDays;
        }
      } catch { /* admin cycle defaults are best-effort for preview hydration */ }
      if (requestId) {
        try {
          const envelope = await requestEnvelope(`/api/review-manager/campaign-config?requestId=${encodeURIComponent(requestId)}`, { tolerantBody: true });
          const data = envelope.data;
          if (envelope.ok && data?.config) {
            const c = data.config;
            if (c.respondOffsetDays != null) nextTiming.respondOffsetDays = c.respondOffsetDays;
            if (!cancelled && data.requestId === requestId && (c.respondOffsetDays === null ||
              (Number.isInteger(c.respondOffsetDays) && c.respondOffsetDays >= 0))) setSavedOffset(c.respondOffsetDays);
          }
        } catch { /* request campaign config is best-effort for preview hydration */ }
      }
      if (!cancelled && Object.keys(nextTiming).length > 0) {
        setTiming((t) => ({ ...t, ...nextTiming }));
      }
      try {
        const loaded = await loadEmailTemplateState();
        if (cancelled) return;
        const invitation = loaded.templates?.invitation;
        const notice = !['configured', 'absent'].includes(loaded.ownStatus)
          ? 'Your saved wording could not be loaded.'
          : !loaded.sharedAvailable ? 'Shared wording could not be loaded.' : '';
        setTemplateNotice(notice || null);
        setTemplate(invitation || EMPTY_TEMPLATES.invitation);
      } catch {
        if (!cancelled) setTemplateNotice('Invitation wording could not be loaded.');
      }
      finally {
        // Mark the load settled (success or failure) so renderPreviews can fire.
        // Until this flips, the first render is suppressed — otherwise it POSTs the
        // EMPTY skeleton template and render-emails 400s ("template with subject and
        // body is required"), flashing that error until the real template lands.
        if (!cancelled) setTemplateLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [requestId]);

  // Generation guard: the effect below re-runs renderPreviews when `template`
  // lands from loadEmailTemplates, so two fetches can be in flight at once. Only
  // the latest invocation may apply its result — a slower older response must not
  // overwrite a newer one's drafts.
  const renderGenRef = useRef(0);
  // Single-flight serialization (v3): renderGenRef alone stops a stale response
  // from being APPLIED, but a superseding call could still start a second,
  // overlapping render call while an older one is still in flight.
  // renderTailRef chains every call so only one fetch is ever
  // outstanding — a superseding call's run is appended after the current tail and
  // skips its own fetch entirely if a still-newer generation has queued behind it
  // by the time its turn comes up.
  const renderTailRef = useRef(Promise.resolve());
  // The AbortController for whatever render-emails fetch is currently
  // outstanding, if any — the unmount cleanup below aborts it so a hung
  // request can't outlive the component, and PREVIEW_RENDER_TIMEOUT_MS aborts
  // it if it's still running in-session so Retry can recover.
  const activeRenderAbortRef = useRef(null);
  const renderPreviews = useCallback(() => {
    // Wait for the template load to settle before the first render — rendering with
    // the initial EMPTY skeleton trips the render-emails 400 guard and flashes it
    // until the real template lands. Once loaded, the effect re-fires (templateLoaded
    // is in the deps below) with the resolved template.
    if (!templateLoaded) return renderTailRef.current;
    const gen = ++renderGenRef.current;
    // Snapshot the inputs at call time — by the time this run's turn comes up in
    // the tail, `suggestionIds`/`template`/settings may have moved on for a newer
    // call, but this run must use what was current when IT was queued.
    const snapshotIds = suggestionIds;
    // Sample wording exists only in the preview-only request. Never store it
    // in the editable defaults or hand it to the delivery renderer.
    const snapshotTemplate = draftOnly ? {
      subject: template.subject?.trim() || 'Review invitation for {{proposalTitle}}',
      body: template.body?.trim() || '{{greeting}}\n\nWould you review "{{proposalTitle}}"? Please respond by {{respondBy}}.\n\n{{externalLink}}\n\n{{signature}}',
    } : template;
    const snapshotSignature = settings.signature || '';
    setRendering(true);
    const run = renderTailRef.current.then(async () => {
      if (gen !== renderGenRef.current) return; // superseded before its turn — skip the fetch
      setError(null); setPreviewFailed(false); setRawDrafts([]); setManualLinkCopyState({});
      setProgress({ current: 0, total: snapshotIds.length, message: 'Rendering previews…' });

      // Bound this fetch so a hung request can't leave Retry permanently
      // disabled within this open session. Also aborted on unmount below.
      // Preview renders are read-only server-side since d040a7a3, so aborting
      // here never strands a durable write.
      const controller = new AbortController();
      activeRenderAbortRef.current = controller;
      const timeoutId = setTimeout(() => controller.abort(), PREVIEW_RENDER_TIMEOUT_MS);

      try {
        const envelope = await requestEnvelope('/api/review-manager/render-emails', {
          method: 'POST',
          body: {
            suggestionIds: snapshotIds,
            ...(draftOnly ? { previewOnly: true } : {}),
            templateType: 'invitation',
            template: snapshotTemplate,
            settings: { signature: snapshotSignature },
          },
          signal: controller.signal,
          tolerantBody: true,
        });
        const data = envelope.data;
        if (gen !== renderGenRef.current) return; // superseded by a newer render
        if (!envelope.ok) {
          // Carry the composed message through the shared catch; the flag
          // distinguishes a server reply from a network/transport failure.
          const missingWording = envelope.status === 400 && (!snapshotTemplate.subject?.trim() || !snapshotTemplate.body?.trim());
          const failure = new Error(missingWording
            ? templateNotice ? 'Invitation wording could not be loaded. Reopen Invite to try again.'
              : 'Invitation wording is incomplete. Add a subject and message in Your default wording, then reopen Invite.'
            : renderPreviewFailureMessage({ status: envelope.status, serverMessage: data.error }));
          failure.isPreviewFailure = true;
          throw failure;
        }
        setRawDrafts(data.drafts || []);
        // The review due date is the server's (request date, else the cycle
        // calendar's Reviews Due Date; D48). Shown read-only; the body already
        // carries it.
        const serverDueDate = (data.drafts || []).find((d) => d.reviewDueDate)?.reviewDueDate || '';
        setTiming((t) => ({ ...t, reviewDueDate: serverDueDate }));
      } catch (e) {
        if (gen !== renderGenRef.current || !mountedRef.current) return;
        // A timeout or unmount abort surfaces as AbortError, which — like any
        // other non-server failure — falls through to the network message.
        setError(e.isPreviewFailure ? e.message : RENDER_PREVIEW_NETWORK_MESSAGE);
        setPreviewFailed(true);
      } finally {
        clearTimeout(timeoutId);
        if (activeRenderAbortRef.current === controller) activeRenderAbortRef.current = null;
      }
    });
    renderTailRef.current = run;
    run.finally(() => {
      // Only clear `rendering` when this run is still the tail (no newer call has
      // queued behind it), the component is still mounted, and no newer
      // generation exists — otherwise a superseded run's settle would flip
      // `rendering` off while the real latest run is still pending its turn.
      if (run === renderTailRef.current && mountedRef.current && gen === renderGenRef.current) {
        setRendering(false);
      }
    });
    return run;
  }, [suggestionIds, settings.signature, template, templateLoaded, draftOnly, templateNotice]);

  // Render previews on open and again if the loaded template differs from the
  // default (renderPreviews identity changes when `template` updates).
  useEffect(() => {
    renderPreviews();
    // On unmount (or before a re-render) invalidate any in-flight render so its
    // post-await setRawDrafts/setError can't fire on an unmounted component — reuses
    // the existing generation guard (a bumped ref makes `gen !== current` true).
    return () => { renderGenRef.current++; };
  }, [renderPreviews]);

  // Displayed draft = server-rendered draft with timing applied, unless the user
  // has manually edited that field (edits win; changing dates won't clobber them).
  const draftView = (d) => ({
    ...d,
    subject: edits[d.suggestionId]?.subject ?? applySubjectTiming(d.subject, timing),
    body: edits[d.suggestionId]?.body ?? (d.skipped ? d.body : applyTiming(d.body, timing)),
  });
  const drafts = rawDrafts.map(draftView);
  // Checks the subject and body that would be sent, edited or not.
  const legacyReleaseBlocked = drafts.some((d) => !d.skipped
    && `${d.subject || ''}\n${d.body || ''}`.includes('{{proposalDelivery}}'));

  // A draft renders as a FULL card when anything requires human eyes on it:
  // the person is VIP-flagged, the server skipped it (remediation UI), it
  // needs a quick-check confirmation, the staffer already edited or expanded
  // it, or this is a single-candidate open (repair / address-conflict paths).
  const vipBySuggestionId = new Map(
    (candidates || []).map((c) => [c.suggestionId, c.vip === true]),
  );
  // Shared mirror of the server-authoritative invitation-link contract. Any
  // invalid classification renders FULL with the defect visible, never as a
  // collapsed "ready" draft. The extra zero-occurrence check mirrors the send
  // gate's stricter invitation rule: an invitation with NO reviewer link is
  // withheld at send time even when the template never asked for one
  // (externalLinkExpected false), so it must not collapse as "ready" here.
  const failsBodyIntegrity = (d) => {
    const linkState = classifyInvitationLinks({
      subject: d.subject,
      body: d.body,
      externalLinkExpected: d.externalLinkExpected,
    });
    return !linkState.valid || linkState.occurrenceCount === 0;
  };
  const requiresFullCard = (d) =>
    reviewEveryDraft
    || vipUnknown // fail closed: flags never loaded → treat everyone as needing eyes
    || candidates.length <= 1
    || Boolean(d.skipped)
    || d.emailConfidence?.action === 'quick_check'
    || vipBySuggestionId.get(d.suggestionId) === true
    || edits[d.suggestionId] !== undefined
    || expandedIds.has(d.suggestionId)
    || failsBodyIntegrity(d);
  const fullDrafts = drafts.filter(requiresFullCard);
  const draftCards = useRef(new Map());
  const commonSender = reviewEveryDraft && fullDrafts.every(d => d.from === fullDrafts[0].from) && fullDrafts[0]?.from;
  const collapsedDrafts = drafts.filter((d) => !requiresFullCard(d));

  // Single-proposal modal — abstract fields agree across all drafts, so the first
  // flagged draft (if any) speaks for the whole batch. flagged.reflowedAbstract
  // seeds the editor; flagged.requestId is the write target for the save.
  const flaggedAbstract = rawDrafts.find((d) => d.abstractFlagged === true) || null;

  const replyDate = timingTokenValues(timing)['{{respondBy}}'];
  const missingWindow = reviewEveryDraft && savedOffset === undefined;
  const outdated = reviewEveryDraft ? drafts.filter(d => {
    const edit = edits[d.suggestionId];
    return !d.skipped && ['subject', 'body'].some(field => {
      const old = edit?.[field + 'Date'];
      return old && old !== replyDate && edit[field]?.includes(old);
    });
  }) : [];
  const dateBlocked = missingWindow || outdated.length > 0;

  const updateEdit = (suggestionId, field, value) => {
    const raw = rawDrafts.find(d => d.suggestionId === suggestionId);
    const original = reviewEveryDraft ? baseline(raw) : null;
    setEdits(prev => {
      const prior = prev[suggestionId];
      const old = prior?.[field + 'Date'];
      const date = old && value.includes(old) ? old : replyDate;
      const edit = { original, ...prior, [field]: value };
      if (reviewEveryDraft && raw[field]?.includes('{{respondBy}}')) edit[field + 'Date'] = date;
      return { ...prev, [suggestionId]: edit };
    });
  };

  const copyManualLink = async (draft) => {
    if (draftOnly) return;
    if (!draft?.suggestionId || !draft?.manualLink) return;
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard access is unavailable in this browser.');
      await navigator.clipboard.writeText(draft.manualLink);
      if (!mountedRef.current) return;
      setManualLinkCopyState((prev) => ({
        ...prev,
        [draft.suggestionId]: { copied: true, error: null },
      }));
    } catch (e) {
      if (!mountedRef.current) return;
      setManualLinkCopyState((prev) => ({
        ...prev,
        [draft.suggestionId]: { copied: false, error: e.message },
      }));
    }
  };

  const markManualInviteSent = async (draft) => {
    if (draftOnly) return;
    if (!draft?.suggestionId || !draft?.manualLink) return;
    const ok = window.confirm(
      `Only continue after you have sent the invitation to ${draft.candidateName || 'this reviewer'} yourself. `
      + 'This records the reviewer as invited and starts the normal reminder timeline.'
    );
    if (!ok) return;
    setManualLinkCopyState((prev) => ({
      ...prev,
      [draft.suggestionId]: { ...prev[draft.suggestionId], marking: true, markError: null },
    }));
    try {
      const envelope = await requestEnvelope('/api/reviewer-finder/my-candidates', {
        method: 'PATCH',
        body: {
          suggestionId: draft.suggestionId,
          markManualInviteSent: true,
          manualLink: draft.manualLink,
        },
        tolerantBody: true,
      });
      if (!envelope.ok) throw new Error(envelope.data.error || 'Could not record the manual invitation.');
      if (!mountedRef.current) return;
      // The PATCH above just stamped this row invited — same confirmed-fact
      // overlay contract as the batch send path.
      if (onSent) onSent({ invitedSuggestionIds: [draft.suggestionId], sentAt: new Date().toISOString() });
      onClose();
    } catch (e) {
      if (!mountedRef.current) return;
      setManualLinkCopyState((prev) => ({
        ...prev,
        [draft.suggestionId]: { ...prev[draft.suggestionId], marking: false, markError: e.message },
      }));
    }
  };

  // Record a staff attestation plus independent evidence for an already-promoted
  // research-only address or one side of a pending conflict. The server re-reads
  // the exact suggestion/person and permits only the current stored address or
  // current conflict alternative before atomically writing staff_verified + bundle.
  const verifyDraftAddress = async (draft) => {
    if (draftOnly) return;
    if (!draft?.suggestionId || !draft?.candidateEmail) return;
    const evidence = verifyEvidence[draft.suggestionId] || {};
    const selectedEmail = evidence.email
      || draft.addressConflict?.storedEmail
      || draft.candidateEmail;
    if (!evidence.url?.trim()) {
      setVerifyState((prev) => ({
        ...prev,
        [draft.suggestionId]: { verifying: false, error: 'Paste the publication or institution page used to verify this address.' },
      }));
      return;
    }
    // Surface the SERVER's reason in the prompt. It matters whether this is an
    // unproven search lead, a contested search address, or a durable A/B conflict.
    const ok = window.confirm(
      `Confirm that ${selectedEmail} is the correct address for `
      + `${draft.candidateName || 'this reviewer'}.\n\n`
      + `Why the app withheld it: ${draft.emailConfidence?.reason || 'address provenance is unproven'}.\n\n`
      + 'Only continue if you have checked it against an independent source — the '
      + 'institution directory, their lab page, or previous correspondence. This is '
      + 'recorded as your verification and makes the address sendable.'
    );
    if (!ok) return;
    setVerifyState((prev) => ({ ...prev, [draft.suggestionId]: { verifying: true, error: null } }));
    try {
      const envelope = await requestEnvelope('/api/workbench/reviewer-address-trust', {
        method: 'POST',
        body: {
          requestId,
          suggestionId: draft.suggestionId,
          action: 'verify_person_and_address',
          email: selectedEmail,
          evidenceType: evidence.type || 'publication_corresponding_author',
          evidenceUrl: evidence.url.trim(),
        },
        tolerantBody: true,
      });
      if (!envelope.ok) throw new Error(envelope.data?.error || 'Could not record the verification.');
      if (!mountedRef.current) return;
      setVerifyState((prev) => ({ ...prev, [draft.suggestionId]: { verifying: false, error: null } }));
      // Re-classify this row: the render service re-reads the person's email source,
      // so the row returns as sendable with a fresh preview link. Not
      // onSent — nothing was sent.
      await renderPreviews();
    } catch (e) {
      if (!mountedRef.current) return;
      setVerifyState((prev) => ({ ...prev, [draft.suggestionId]: { verifying: false, error: e.message } }));
    }
  };

  const requestAddressRepair = async (draft) => {
    if (draftOnly) return;
    if (!requestId || !draft?.suggestionId) return;
    setRepairState((prev) => ({ ...prev, [draft.suggestionId]: { requesting: true, error: null } }));
    try {
      const envelope = await requestEnvelope('/api/workbench/reviewer-address-trust', {
        method: 'POST',
        body: {
          requestId,
          suggestionId: draft.suggestionId,
          action: 'create_repair_request',
          code: draft.skipped || 'address_conflict_pending',
        },
        tolerantBody: true,
      });
      const data = envelope.data;
      if (!envelope.ok || !data.success) throw new Error(data.message || data.error || 'Could not create a repair request.');
      if (!mountedRef.current) return;
      setRepairState((prev) => ({
        ...prev,
        [draft.suggestionId]: { requesting: false, error: null, message: data.message, adminUrl: data.adminUrl },
      }));
    } catch (e) {
      if (!mountedRef.current) return;
      setRepairState((prev) => ({ ...prev, [draft.suggestionId]: { requesting: false, error: e.message } }));
    }
  };

  const handleSaveAbstract = async () => {
    if (draftOnly) return;
    if (!flaggedAbstract || !abstractDraft.trim()) return;
    // Overwriting the canonical abstract of record is durable and cannot be
    // undone; confirm it (mirrors the send path's confirm). Warn that it also
    // resets manual email edits, since we drop per-recipient body overrides
    // below so the corrected abstract reaches every draft.
    const ok = window.confirm(
      'Update this proposal’s source abstract? This overwrites the applicant '
      + 'abstract of record used for these reviewer invites, cannot be undone, and '
      + 'resets any manual edits you have made to these emails. It does not rewrite '
      + 'a grantee/board version that was already generated from the old text.'
    );
    if (!ok) return;
    setAbstractSaving(true);
    setAbstractError(null);
    try {
      const envelope = await requestEnvelope('/api/review-manager/update-abstract', {
        method: 'POST',
        // expectedCurrent = the abstract this editor was seeded from; the service
        // rejects (409) if someone else rewrote it since, so we never silently
        // clobber a newer edit.
        body: {
          requestId: flaggedAbstract.requestId,
          abstract: abstractDraft,
          expectedCurrent: flaggedAbstract.currentAbstract,
        },
        tolerantBody: true,
      });
      if (!envelope.ok) {
        // On a concurrent-edit conflict, reload so the editor reseeds from the
        // now-current abstract before the PD re-applies their fix.
        if (envelope.status === 409) renderPreviews();
        throw new Error(envelope.data.error || 'Failed to save abstract');
      }
      setAbstractEditorOpen(false);
      // Drop per-recipient subject/body overrides: a manual body edit would else
      // keep the pre-fix abstract on that recipient's email, contradicting "fixed
      // everywhere". The re-render below reseeds every draft from the new abstract.
      setEdits({});
      renderPreviews(); // re-fetch so drafts/abstractFlagged reflect the fixed abstract
    } catch (e) {
      setAbstractError(e.message);
    } finally {
      setAbstractSaving(false);
    }
  };

  const sendable = drafts.filter((d) => !d.skipped && d.candidateEmail);
  const capturedSent = results.sent.filter((r) => r.capturedEmail);
  // Sent, but the "invited" bookkeeping write failed (inviteRecorded === false) — the
  // email went out, so this is neither a clean success nor a failure. Route it into the
  // same "verify before retry" bucket as email_unconfirmed rather than the plain sent list,
  // since re-inviting without checking Dynamics risks a double-send.
  const confirmedSent = results.sent.filter((r) => !r.capturedEmail && r.inviteRecorded !== false);
  const unconfirmedSent = results.sent.filter((r) => !r.capturedEmail && r.inviteRecorded === false);
  const verifyBeforeRetry = [...results.unconfirmed, ...unconfirmedSent];
  const confirmedResultCount = confirmedSent.length;
  const issueCount = verifyBeforeRetry.length + results.failed.length + results.skipped.length;
  const resultStatus = verifyBeforeRetry.length > 0
    ? (confirmedResultCount > 0 ? 'partial' : 'uncertain')
    : results.failed.length > 0
      ? (confirmedResultCount > 0 ? 'partial' : 'failed')
      : results.skipped.length > 0
        ? 'partial'
        : 'sent';
  // Quick-check recipients are sendable only after a deliberate staff check.
  // Research-only leads are removed from sendable by the render service and
  // cannot be promoted by this checkbox.
  // The J27 shortlist verifies addresses before selection. Never acknowledge
  // a changed address on behalf of staff. Other cycles retain their own gate.
  const verificationNeeded = reviewEveryDraft ? drafts.filter(d =>
    d.emailConfidence?.action === 'quick_check' || d.emailConfidence?.action === 'blocked'
    || d.emailConfidence?.action === 'research_only' || d.emailConfidence?.action === 'missing'
    || ['no_email', 'email_research_only', 'address_conflict_pending'].includes(d.skipped)) : [];
  // Compare the unedited server render, never the personalized copy. Keep
  // the new render's fingerprint and link checks for the actual send.
  function baseline(d) {
    const c = candidates.find(item => item.suggestionId === d.suggestionId);
    if (!requestId || !c?.potentialReviewerId || !d.from || !d.candidateEmail || d.skipped
      || c.email !== d.candidateEmail || verificationNeeded.some(v => v.suggestionId === d.suggestionId)) return null;
    return JSON.stringify([requestId, c.potentialReviewerId, c.name, d.candidateName, d.candidateEmail,
      d.from, d.subject, d.body, d.externalLinkExpected, d.draftFingerprint, timingTokenValues(timing)]);
  }

  function returnToVerify() {
    if (!onReturnToVerify) return onClose();
    const saved = new Map();
    for (const d of rawDrafts) {
      const original = baseline(d);
      if (original && original === edits[d.suggestionId]?.original) saved.set(d.suggestionId, edits[d.suggestionId]);
    }
    onReturnToVerify({ requestId, target: verificationNeeded[0].suggestionId, saved });
  }

  useEffect(() => {
    const previous = pendingRecovery.current;
    if (!reviewEveryDraft || !previous || previous.requestId !== requestId || !rawDrafts.length || rendering || previewFailed) return;
    pendingRecovery.current = null;
    const restored = {};
    for (const d of rawDrafts) {
      const saved = previous.saved.get(d.suggestionId);
      if (saved && saved.original === baseline(d)) restored[d.suggestionId] = saved;
    }
    setEdits(restored);
    setRecoveryNotice(Object.keys(restored).length
      ? 'Edits restored for unchanged reviewers. Review the refreshed drafts before sending.'
      : 'Drafts refreshed. Review the new wording before sending.');
  }, [rawDrafts, rendering, previewFailed, requestId, reviewEveryDraft]);

  const quickCheckSendable = reviewEveryDraft ? [] : sendable.filter((d) => d.emailConfidence?.action === 'quick_check');
  const remainingChecks = quickCheckSendable.filter((d) => confirmedLowConfidenceIds[d.suggestionId] !== true).length;
  const checkHint = remainingChecks === 1
    ? '1 address needs a quick check before sending'
    : remainingChecks > 1 ? `${remainingChecks} addresses need a quick check before sending` : undefined;

  const persistTiming = useCallback(async () => {
    try {
      await requestEnvelope('/api/user-preferences', {
        method: 'POST',
        body: {
          key: PREFERENCE_KEYS.INVITE_TIMING,
          value: JSON.stringify({ respondOffsetDays: timing.respondOffsetDays }),
        },
        tolerantBody: true,
      });
    } catch { /* sticky save is best-effort */ }
  }, [timing]);

  const missingSender = reviewEveryDraft && sendable.some(d => typeof d.from !== 'string' || !d.from.trim());
  const invalidPreview = reviewEveryDraft && (verificationNeeded.length > 0 || missingSender || invalidated || previewStale || rendering || previewFailed
    || allowResend || drafts.length !== candidates.length
    || new Set(drafts.map(d => d.suggestionId)).size !== drafts.length
    || drafts.some(d => !candidates.some(c => c.suggestionId === d.suggestionId
      && (d.skipped || c.email?.trim().toLowerCase() === d.candidateEmail?.trim().toLowerCase()))));

  const handleSend = async () => {
    if (draftOnly) return;
    if (reviewEveryDraft && (sending.current || invalidPreview || dateBlocked || stalePreview.current || step !== 'preview')) return;
    if (defaultWordingBusy) return;
    if (sendable.length === 0) { setError('No recipients with an email to send to.'); return; }
    if (legacyReleaseBlocked) { setError(LEGACY_RELEASE_BLOCK_MESSAGE); return; }
    if (remainingChecks > 0) {
      setError('Confirm each quick-check address before sending.');
      return;
    }
    // Irreversible-action confirm for EVERY send. Low-confidence acknowledgement
    // is the per-recipient checkbox list above (not this dialog) — this guards the
    // batch itself, since a real email cannot be unsent.
    const ok = window.confirm(
      `Send ${sendable.length} invitation${sendable.length === 1 ? '' : 's'} now via Dynamics? `
      + 'This sends a real email with an accept/decline link and cannot be undone.'
    );
    if (!ok) return;
    if (reviewEveryDraft) sending.current = true;
    setStep('sending');
    setProgress({ current: 0, total: sendable.length, message: 'Sending…' });
    setError(null);
    setResults({ sent: [], failed: [], skipped: [], unconfirmed: [] });
    const events = { sent: [], failed: [], unconfirmed: [] };
    let final = null;
    let claimed = false;
    let sawTerminalError = false;
    try {
      if (reviewEveryDraft) {
        const current = () => mountedRef.current && !stalePreview.current;
        await reserveInvitations(requestId, candidates, sendable, current, panelCheck);
        claimed = true;
        if (!current()) {
          events.failed = sendable.map(d => ({ suggestionId: d.suggestionId, candidateName: d.candidateName, error: 'Preview closed before sending.' }));
          return;
        }
      }
      persistTiming();
      // eslint-disable-next-line no-restricted-syntax -- raw fetch: SSE stream via reviewers/sse.js; allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
      const res = await fetch('/api/review-manager/send-emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          drafts: sendable.map((d) => ({
            suggestionId: d.suggestionId,
            subject: d.subject,
            body: d.body,
            externalLinkExpected: d.externalLinkExpected,
            draftFingerprint: d.draftFingerprint,
          })),
          templateType: 'invitation',
          attachmentUrls: [],
          markAsSent: true,
          allowResend,
          // Reviewer-engagement Phase 1: persist the per-request campaign config on the
          // FIRST invite-batch send. Discrete values the Phase-3 cron / Phase-4 sweep
          // need; the server writes them to the request only if it has none yet (never
          // clobbers a later edit). The review due date is not sent: the server
          // stores the cycle calendar's date before dispatch (D48).
          campaignConfig: {
            respondOffsetDays: timing.respondOffsetDays === '' ? null : Number(timing.respondOffsetDays),
          },
          // Staff acknowledged THESE specific quick-check addresses in the preview
          // above (which named them). Recipient-specific, not a batch boolean: the server only
          // honors the override for these exact suggestionIds, so a row that became LOW after
          // preview (and was never shown/acknowledged) is still refused (`email_unconfirmed`).
          // Only the rows the staffer actually ticked — never the whole LOW list —
          // so a regression in the send-button disable logic cannot smuggle an
          // unconfirmed address through as confirmed.
          ...(!reviewEveryDraft && { confirmedLowConfidenceIds: quickCheckSendable
            .filter((d) => confirmedLowConfidenceIds[d.suggestionId] === true)
            .map((d) => d.suggestionId) }),
        }),
      });

      // Local accumulator mirroring the email_sent events — the fallback source
      // for the onSent payload if the stream ends without a `result` frame
      // (React state can't be read back synchronously after the loop).
      const sentEvents = events.sent;
      await readSseStream(res, ({ event, data }) => {
        if (reviewEveryDraft && event === 'email_failed') events.failed.push(data);
        if (reviewEveryDraft && event === 'email_unconfirmed') events.unconfirmed.push(data);
        if (event === 'error') { sawTerminalError = true; setError(data?.message || 'Send failed'); return; }
        if (event === 'progress') setProgress((p) => ({ ...p, ...data }));
        else if (event === 'email_sent') { sentEvents.push(data); setResults((r) => ({ ...r, sent: [...r.sent, data] })); }
        else if (event === 'email_failed') setResults((r) => ({ ...r, failed: [...r.failed, data] }));
        else if (event === 'email_unconfirmed') setResults((r) => ({ ...r, unconfirmed: [...r.unconfirmed, data] }));
        else if (event === 'result') final = data;
      });
      if (reviewEveryDraft) return;
      if (final) {
        setResults({
          sent: final.sent || [],
          failed: final.failed || [],
          skipped: final.skipped || [],
          unconfirmed: final.unconfirmed || [],
        });
      }
      if (sawTerminalError) {
        setStep('error');
      } else {
        setStep('sent');
        if (onSent) {
          // Server-confirmed facts only: rows whose invitation dispatched AND had
          // its wmkf_invited stamp recorded. A row with inviteRecorded === false
          // ("sent but not recorded — verify before retry") must keep showing its
          // true, unstamped state, so it is excluded from the overlay.
          const confirmed = (final?.sent || sentEvents).filter((r) => r.inviteRecorded !== false);
          onSent({
            invitedSuggestionIds: confirmed.map((r) => r.suggestionId).filter(Boolean),
            sentAt: new Date().toISOString(),
          });
        }
      }
    } catch (e) {
      sawTerminalError = true;
      setError(e.message);
      setStep('error');
    } finally {
      if (reviewEveryDraft) {
        const settled = claimed ? settleInvitations(requestId, sendable, events, final) : null;
        if (settled && !mountedRef.current) {
          // Navigation during dispatch must not paint another request. Ask any
          // currently mounted rehearsal view to re-read its own scoped data.
          window.dispatchEvent(new Event('j27-review-refresh'));
          try { localStorage.setItem('j27:review-refresh', String(Date.now())); } catch { /* active tab refreshed above */ }
        }
        if (mountedRef.current) {
          if (settled) {
            setResults(settled);
            setStep('sent');
            if (!final || sawTerminalError) setError('Delivery confirmation was interrupted. Check the results below before taking further action.');
          }
          onSent?.({
            invitedSuggestionIds: (settled?.sent || []).filter(r => r.inviteRecorded).map(r => r.suggestionId),
            sentAt: new Date().toISOString(),
          });
        }
      }
    }
  };

  return (
    <EmailDialog label="Invite reviewers" busy={step === 'sending' || defaultWordingBusy} onClose={onClose}>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-5 py-3 border-b border-gray-200">
          <p className="font-medium text-gray-900">
            {allowResend ? 'Re-invite reviewers' : 'Invite reviewers'} ({candidates.length})
          </p>
          <Button aria-label="Close" variant="outline" size="sm" type="button" onClick={() => { if (!defaultWordingBusy && step !== 'sending') onClose(); }} disabled={defaultWordingBusy || step === 'sending'} className="text-gray-600 hover:text-gray-900 text-xl leading-none">×</Button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {step === 'preview' && missingSender && !rendering && !previewFailed && templateLoaded && (
            <div role="alert" className="mb-3 text-sm text-amber-900">
              The program director’s sender address is unavailable. Your edits are kept while you recheck.
              <button type="button" className="ml-2 underline" disabled={defaultWordingBusy} onClick={renderPreviews}>Recheck sender</button>
            </div>
          )}
          {step === 'preview' && recoveryNotice && <p role="status" className="mb-3 text-sm text-gray-700">{recoveryNotice}</p>}
          {step === 'preview' && verificationNeeded.length > 0 && !rendering && !previewFailed && (
            <div role="alert" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
              Verify the email for {verificationNeeded.map(d => d.candidateName || d.candidateEmail || 'this reviewer').join(', ')}.
              <button type="button" disabled={defaultWordingBusy} className="ml-2 font-medium underline"
                onClick={returnToVerify}>Return to Verify</button>
            </div>
          )}
          {step === 'preview' && !verificationNeeded.length && !missingSender && invalidPreview && !rendering && !previewFailed && templateLoaded && (
            <p role="alert" className="mb-3 text-sm text-amber-900">Check the current recipients and permissions. Close this preview and review the batch again before sending.</p>
          )}
          {draftOnly && templateLoaded && (!template.subject?.trim() || !template.body?.trim()) && (
            <p role="status" className="mb-3 text-sm text-amber-800">Sample wording fills missing fields for this preview only. Your defaults are unchanged.</p>
          )}
          {!draftOnly && templateNotice && <p role="status" className="mb-3 text-sm text-amber-800">{templateNotice} Retry loading in Your default wording; the current email will stay unchanged.</p>}
          {!draftOnly && <div className="mb-4"><LegacyWordingDefault type="invitation" scopeKey={requestId || ''} disabled={step === 'sending'} onBusyChange={setDefaultWordingBusy} /></div>}
          {error && (
            <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm mb-3 flex items-start justify-between gap-3">
              <span>{error}</span>
              {previewFailed && (draftOnly || (template.subject?.trim() && template.body?.trim())) && (
                <Button variant="outline" size="sm"
                  type="button"
                  onClick={renderPreviews}
                  disabled={defaultWordingBusy || (rendering)}
                  className="shrink-0 px-2.5 py-1 rounded-md border border-amber-300 text-amber-800 text-xs font-medium disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-white"
                >
                  ↻ Retry
                </Button>
              )}
            </div>
          )}

          {step === 'preview' && (
            <>
              <div className="mb-4 border border-gray-200 rounded-lg p-3 bg-gray-50">
                <Button disabled={defaultWordingBusy} variant="outline" size="sm"
                  type="button"
                  onClick={() => setTimelineOpen((open) => !open)}
                  aria-expanded={timelineOpen}
                  className="w-full text-left"
                >
                  {/* Button is a centered inline-flex row; one full-width block
                      child keeps the title row and the summary stacked. */}
                  <span className="block w-full">
                    <span className="flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-gray-700">Reviewer campaign timeline</span>
                      <span className="text-xs text-gray-500">{timelineOpen ? 'Collapse' : reviewEveryDraft && savedOffset !== null ? 'Details' : 'Edit'}</span>
                    </span>
                    <span className="mt-1 block text-xs text-gray-500">{timingSummary(timing)}</span>
                  </span>
                </Button>
                {timelineOpen && (
                  <div className="mt-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="text-xs text-gray-600">
                        Days to respond
                        {reviewEveryDraft && savedOffset !== null ? (
                          <span className="block py-1 text-sm text-gray-900">{savedOffset ?? 'Unavailable'}</span>
                        ) : <input disabled={defaultWordingBusy} type="number" min="0" step="1" value={timing.respondOffsetDays}
                          onChange={(e) => setTiming((t) => ({ ...t, respondOffsetDays: normalizeOffsetInput(e.target.value) }))}
                          className="mt-1 w-full text-sm border border-gray-300 rounded px-2 py-1" />}
                      </label>
                      <div className="text-xs text-gray-600">
                        Reviews due
                        <p className="mt-1 text-sm text-gray-900 py-1">{formatDate(timing.reviewDueDate) || 'Not set'}</p>
                        <p className="text-gray-500">From the cycle calendar</p>
                      </div>
                    </div>
                    <p className="text-xs text-gray-600 mt-2">
                      {reviewEveryDraft ? savedOffset === null
                        ? 'The first invitation sets the reply window for this proposal.'
                        : 'To change the reply window for this proposal, close the preview and open Campaign settings.'
                        : 'Days to respond is a request-level campaign setting when saved. The review due date comes from the cycle calendar and is saved on the proposal with its first invitation. The proposal is emailed to each reviewer when they accept.'}
                    </p>
                  </div>
                )}
                {missingWindow && templateLoaded && (
                  <p role="alert" className="mt-2 text-sm text-amber-900">Couldn’t confirm the reply window. Close this preview and reopen Review drafts before sending.</p>
                )}
                {outdated.length > 0 && (
                  <div role="alert" className="mt-2 text-sm text-amber-900">
                    Check the previous reply date in {outdated.map(d => d.candidateName || d.candidateEmail).join(', ')}.
                    {replyDate ? ' Update the date below or edit the message before sending.' : ' Remove the old date or restore the reply window.'}
                  </div>
                )}
                {/* Outside the collapsible body so it shows while the panel
                    is collapsed (the default). */}
                {timelineWarning ? (
                  <p role="status" className="text-xs text-amber-800 mt-2">{timelineWarning}</p>
                ) : null}
                {legacyReleaseBlocked ? (
                  <p role="alert" className="text-xs text-red-700 mt-2">{LEGACY_RELEASE_BLOCK_MESSAGE}</p>
                ) : rawDrafts.some((d) => String(d?.body || '').includes('{{proposalDelivery}}')) ? (
                  <p role="status" className="text-xs text-amber-800 mt-2">
                    Your saved wording still mentions a proposal release date. That line is left out, because
                    the proposal is now emailed when a reviewer accepts. Update your default wording to remove it.
                  </p>
                ) : null}
              </div>

              {!draftOnly && flaggedAbstract && !abstractEditorOpen && (
                <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
                  <p className="text-sm font-medium text-amber-900">Abstract has hard line breaks</p>
                  <p className="mt-1 text-xs text-amber-800">
                    This proposal&rsquo;s abstract has hard line breaks (it was pasted with fixed-width wrapping).
                    It&rsquo;s been auto-cleaned for these emails, but you can fix the source abstract so future
                    reads start from clean text.
                  </p>
                  <Button disabled={defaultWordingBusy} variant="outline" size="sm"
                    type="button"
                    onClick={() => {
                      setAbstractDraft(flaggedAbstract.reflowedAbstract || '');
                      setAbstractError(null);
                      setAbstractEditorOpen(true);
                    }}
                    className="mt-2 px-3 py-1.5 text-xs font-medium text-amber-900 border border-amber-300 rounded-lg"
                  >
                    Edit abstract
                  </Button>
                </div>
              )}

              {!draftOnly && abstractEditorOpen && (
                <div className="mb-4 rounded-lg border border-gray-200 bg-gray-50 p-3">
                  <p className="text-sm font-medium text-gray-900">Edit abstract</p>
                  <p className="mt-1 text-xs text-gray-500">
                    We reflowed the wrapped text — add a blank line between paragraphs if needed. This updates the
                    proposal&rsquo;s abstract of record (used everywhere it appears, not just this email).
                  </p>
                  <FocusTextarea label="Proposal abstract" monospace
                    hint="Collapse to review edits. Saving updates the abstract everywhere it appears."
                    disabled={defaultWordingBusy}
                    className="mt-2 w-full text-xs border border-gray-300 rounded px-2 py-1 font-mono resize-y min-h-[12rem]"
                    rows={12}
                    value={abstractDraft}
                    onChange={(e) => setAbstractDraft(e.target.value)}
                  />
                  {abstractError && <p className="mt-1 text-xs text-red-700">{abstractError}</p>}
                  <div className="mt-2 flex items-center gap-2">
                    <Button variant="primary" size="sm"
                      type="button"
                      onClick={handleSaveAbstract}
                      disabled={defaultWordingBusy || (abstractSaving || !abstractDraft.trim())}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {abstractSaving ? 'Saving…' : 'Save abstract'}
                    </Button>
                    <Button disabled={defaultWordingBusy} variant="outline" size="sm"
                      type="button"
                      onClick={() => { setAbstractEditorOpen(false); setAbstractError(null); }}
                      className="px-3 py-1.5 text-xs text-gray-600 hover:text-gray-800"
                    >
                      Cancel
                    </Button>
                    <Button disabled={defaultWordingBusy} variant="outline" size="sm"
                      type="button"
                      onClick={() => setAbstractDraft(flaggedAbstract?.currentAbstract || '')}
                      className="px-3 py-1.5 text-xs text-gray-500 hover:text-gray-700"
                    >
                      Revert to original
                    </Button>
                  </div>
                </div>
              )}

              {rawDrafts.length === 0 && !error ? (
                <p className="text-sm text-gray-500">{progress.message}</p>
              ) : (
                <div className="space-y-3">
                  {reviewEveryDraft ? (
                    <div className="space-y-2 text-sm text-gray-700">
                      {commonSender && <p className="break-all">From {commonSender}</p>}
                      {fullDrafts.length > 1 && (
                        <nav aria-label="Jump to draft" className="flex flex-wrap gap-x-4 gap-y-1">
                          {fullDrafts.map(d => (
                            <button key={d.suggestionId} type="button" className="py-1 text-blue-800 underline"
                              onClick={() => {
                                const card = draftCards.current.get(d.suggestionId);
                                card?.focus({ preventScroll: true });
                                card?.scrollIntoView?.({ block: 'start' });
                              }}>
                              {d.candidateName || d.candidateEmail}
                            </button>
                          ))}
                        </nav>
                      )}
                    </div>
                  ) : <p className="text-xs text-gray-500">
                    {collapsedDrafts.length > 0
                      ? 'VIP and flagged recipients are shown in full below; standard invitations are summarized. The secure-link position renders as one pair of accept/decline buttons in the sent email.'
                      : 'Review each recipient below. The secure-link position renders as one pair of accept/decline buttons in the sent email.'}
                  </p>}
                  {fullDrafts.map((d) => (
                    <div key={d.suggestionId} tabIndex={reviewEveryDraft ? -1 : undefined}
                      aria-label={reviewEveryDraft ? 'Draft for ' + (d.candidateName || d.candidateEmail) : undefined}
                      ref={node => { if (node) draftCards.current.set(d.suggestionId, node); else draftCards.current.delete(d.suggestionId); }}
                      className={`border rounded-lg p-3 ${d.skipped ? 'border-amber-200 bg-amber-50' : 'border-gray-200'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-x-3">
                        <span className="text-sm font-medium text-gray-900">
                          {d.candidateName || '(unnamed)'}
                          {/* Why this card is full: VIP flag only — quick-check,
                              skipped, and edited cards carry their own markers.
                              Suppressed under vipUnknown: the snapshot may hold an
                              optimistic value whose PUT later rolled back, so the
                              flag isn't trustworthy enough to assert as a label
                              (every card is already full in that state). */}
                          {!vipUnknown && vipBySuggestionId.get(d.suggestionId) === true && (
                            <span className="ml-2 inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 align-middle">
                              ★ VIP
                            </span>
                          )}
                        </span>
                        <span className="break-all text-xs text-gray-500">{d.candidateEmail || 'no email'}</span>
                      </div>
                      {!reviewEveryDraft && !d.skipped && d.emailConfidence?.action === 'quick_check' && (
                        <p className="text-xs text-amber-700 mt-1 flex items-start gap-1">
                          <span aria-hidden="true">⚠</span>
                          <span>
                            Quick check recommended
                            {d.emailConfidence?.reason ? ` (${d.emailConfidence.reason})` : ''}.
                          </span>
                        </p>
                      )}
                      {verificationNeeded.includes(d) ? (
                        <p className="mt-1 text-sm text-amber-900">Verification required</p>
                      ) : d.skipped ? (
                        <div className="mt-1 text-xs text-amber-800">
                          <p>{d.skipped === 'no_email' ? 'Skipped — no email address.' : `Skipped — ${skipReasonLabel(d.skipped)}.`}</p>
                          {!draftOnly && d.skipped === 'email_research_only' && (
                            <div className="mt-2 rounded border border-amber-200 bg-white/70 p-2">
                                <>
                                  <p>
                                    The app will not send to an address found only through web search. If you check it
                                    against an independent source — the institution directory, their lab page, previous
                                    correspondence — record that below and it becomes sendable. To use a different
                                    address, use Edit contact after closing this window.
                                  </p>
                                  {/* S387: the in-app recovery. Edit contact cannot fix the common case
                                      (the verified address is the one already stored — CandidateEditModal
                                      omits an unchanged email), so a staff attestation is its own action. */}
                                  <div className="mt-2">
                                    <div className="mb-2 grid gap-2 sm:grid-cols-[11rem_1fr]">
                                      <select disabled={defaultWordingBusy}
                                        aria-label={`Evidence type for ${d.candidateName || 'reviewer'}`}
                                        value={verifyEvidence[d.suggestionId]?.type || 'publication_corresponding_author'}
                                        onChange={(e) => setVerifyEvidence((prev) => ({
                                          ...prev,
                                          [d.suggestionId]: { ...(prev[d.suggestionId] || {}), type: e.target.value },
                                        }))}
                                        className="rounded border border-amber-300 bg-white px-2 py-1"
                                      >
                                        <option value="publication_corresponding_author">Corresponding-author paper</option>
                                        <option value="institution_page">Institution or lab page</option>
                                      </select>
                                      <input disabled={defaultWordingBusy}
                                        type="url"
                                        aria-label={`Evidence link for ${d.candidateName || 'reviewer'}`}
                                        value={verifyEvidence[d.suggestionId]?.url || ''}
                                        onChange={(e) => setVerifyEvidence((prev) => ({
                                          ...prev,
                                          [d.suggestionId]: { ...(prev[d.suggestionId] || {}), url: e.target.value },
                                        }))}
                                        placeholder="Paste the evidence link"
                                        className="rounded border border-amber-300 bg-white px-2 py-1"
                                      />
                                    </div>
                                    <Button variant="outline" size="sm"
                                      type="button"
                                      onClick={() => verifyDraftAddress(d)}
                                      disabled={
                                        defaultWordingBusy || (verifyState[d.suggestionId]?.verifying === true
                                        // `requestId` defaults to null on this component; the
                                        // server requires it for scoping, so don't offer a
                                        // button that can only 400.
                                        || !requestId
                                        || !d.candidateEmail)
                                      }
                                      className="rounded border border-amber-400 px-2.5 py-1 font-medium text-amber-900 disabled:cursor-not-allowed disabled:opacity-50"
                                      title={`Record that you verified ${d.candidateEmail} against an independent source`}
                                    >
                                      {verifyState[d.suggestionId]?.verifying
                                        ? 'Recording…'
                                        : `✓ I verified ${d.candidateEmail} is correct`}
                                    </Button>
                                    {verifyState[d.suggestionId]?.error && (
                                      <p role="alert" className="mt-1 text-xs text-red-700">
                                        {verifyState[d.suggestionId].error}
                                      </p>
                                    )}
                                    <p className="mt-1 text-xs text-amber-700">
                                      The app records the exact address, evidence link, staff actor, and request before making it sendable.
                                    </p>
                                  </div>
                                </>
                              {(!reviewEveryDraft || d.manualLink) && (
                                <p className="mt-1 text-xs text-amber-700">
                                  Copying sends nothing. After you send the message yourself, record it below so the
                                  app does not invite the reviewer again and can follow the normal reminder timeline.
                                </p>
                              )}
                              {d.manualLink ? (
                                <div className="mt-2">
                                  <label className="block font-medium text-amber-900">
                                    Secure invitation link
                                    <input disabled={defaultWordingBusy}
                                      readOnly
                                      aria-label={`Secure invitation link for ${d.candidateName || 'reviewer'}`}
                                      value={d.manualLink}
                                      onFocus={(e) => e.target.select()}
                                      className="mt-1 w-full rounded border border-amber-300 bg-white px-2 py-1 font-mono text-xs text-gray-700"
                                    />
                                  </label>
                                  <Button disabled={defaultWordingBusy} variant="outline" size="sm"
                                    type="button"
                                    onClick={() => copyManualLink(d)}
                                    className="mt-2 rounded border border-amber-300 px-2.5 py-1 font-medium text-amber-900"
                                  >
                                    Copy secure invitation link
                                  </Button>
                                  {manualLinkCopyState[d.suggestionId]?.copied && (
                                    <p role="status" aria-live="polite" className="mt-1 text-xs text-amber-700">Copied to the clipboard.</p>
                                  )}
                                  {manualLinkCopyState[d.suggestionId]?.error && (
                                    <p role="alert" className="mt-1 text-xs text-amber-700">
                                      {manualLinkCopyState[d.suggestionId].error} Select and copy the link from the field above.
                                    </p>
                                  )}
                                  <p className="mt-2 text-xs text-amber-700">
                                    If you reload or regenerate this preview before recording the send, copy the newest link.
                                  </p>
                                  <Button variant="primary" size="sm"
                                    type="button"
                                    onClick={() => markManualInviteSent(d)}
                                    disabled={defaultWordingBusy || (manualLinkCopyState[d.suggestionId]?.marking === true)}
                                    className="mt-2 rounded px-2.5 py-1 font-medium disabled:cursor-not-allowed disabled:opacity-50"
                                  >
                                    {manualLinkCopyState[d.suggestionId]?.marking ? 'Recording…' : 'I sent it — mark manually sent'}
                                  </Button>
                                  {manualLinkCopyState[d.suggestionId]?.markError && (
                                    <p role="alert" className="mt-1 text-xs text-red-700">
                                      {manualLinkCopyState[d.suggestionId].markError}
                                    </p>
                                  )}
                                </div>
                              ) : reviewEveryDraft ? (
                                <details className="mt-2 text-gray-700">
                                  <summary className="cursor-pointer">Manual delivery</summary>
                                  Secure links are created at send time. For manual delivery, use reviewer token regeneration.
                                </details>
                              ) : (
                                <p className="mt-2 text-red-700">
                                  Secure links are now minted only at send time, so a live manual link is not available in this preview.
                                  Verify the address above to enable in-app sending, or use the separate reviewer token regeneration workflow
                                  when manual delivery is required.
                                </p>
                              )}
                            </div>
                          )}
                          {!draftOnly && d.skipped === 'address_conflict_pending' && (
                            <div className="mt-2 rounded border border-red-200 bg-white/70 p-2 text-red-800">
                              <p>
                                Resolve the stored-versus-found address before sending. Inspect the papers or
                                institutional source, choose the correct address, and record the exact
                                person-and-address verification below. If neither choice is safe, create a repair request.
                              </p>
                              {d.addressConflict?.storedEmail && d.addressConflict?.foundEmail ? (
                                <div className="mt-2 space-y-2">
                                  <fieldset>
                                    <legend className="font-medium">Which address did you verify?</legend>
                                    {[d.addressConflict.storedEmail, d.addressConflict.foundEmail].map((address) => (
                                      <label key={address} className="mt-1 flex items-center gap-2">
                                        <input disabled={defaultWordingBusy}
                                          type="radio"
                                          name={`conflict-address-${d.suggestionId}`}
                                          value={address}
                                          checked={(verifyEvidence[d.suggestionId]?.email
                                            || d.addressConflict.storedEmail) === address}
                                          onChange={() => setVerifyEvidence((prev) => ({
                                            ...prev,
                                            [d.suggestionId]: { ...(prev[d.suggestionId] || {}), email: address },
                                          }))}
                                        />
                                        <span>{address}</span>
                                      </label>
                                    ))}
                                  </fieldset>
                                  <div className="grid gap-2 sm:grid-cols-[11rem_1fr]">
                                    <select disabled={defaultWordingBusy}
                                      aria-label={`Evidence type for ${d.candidateName || 'reviewer'}`}
                                      value={verifyEvidence[d.suggestionId]?.type || 'publication_corresponding_author'}
                                      onChange={(e) => setVerifyEvidence((prev) => ({
                                        ...prev,
                                        [d.suggestionId]: { ...(prev[d.suggestionId] || {}), type: e.target.value },
                                      }))}
                                      className="rounded border border-red-300 bg-white px-2 py-1"
                                    >
                                      <option value="publication_corresponding_author">Corresponding-author paper</option>
                                      <option value="institution_page">Institution or lab page</option>
                                    </select>
                                    <input disabled={defaultWordingBusy}
                                      type="url"
                                      aria-label={`Evidence link for ${d.candidateName || 'reviewer'}`}
                                      value={verifyEvidence[d.suggestionId]?.url || ''}
                                      onChange={(e) => setVerifyEvidence((prev) => ({
                                        ...prev,
                                        [d.suggestionId]: { ...(prev[d.suggestionId] || {}), url: e.target.value },
                                      }))}
                                      placeholder="Paste the evidence link"
                                      className="rounded border border-red-300 bg-white px-2 py-1"
                                    />
                                  </div>
                                  <Button variant="outline" size="sm"
                                    type="button"
                                    onClick={() => verifyDraftAddress(d)}
                                    disabled={defaultWordingBusy || (verifyState[d.suggestionId]?.verifying === true || !requestId)}
                                    className="rounded border border-red-300 px-2.5 py-1 font-medium hover:bg-red-50 disabled:opacity-50"
                                  >
                                    {verifyState[d.suggestionId]?.verifying ? 'Recording…' : 'Record verified address'}
                                  </Button>
                                  {verifyState[d.suggestionId]?.error && (
                                    <p role="alert" className="text-xs text-red-700">
                                      {verifyState[d.suggestionId].error}
                                    </p>
                                  )}
                                </div>
                              ) : (
                                <p className="mt-2 text-red-700">
                                  The current address pair could not be loaded. Create a repair request.
                                </p>
                              )}
                              <Button variant="outline" size="sm"
                                type="button"
                                onClick={() => requestAddressRepair(d)}
                                disabled={defaultWordingBusy || (!requestId || repairState[d.suggestionId]?.requesting)}
                                className="ml-2 mt-2 rounded border border-red-300 px-2.5 py-1 font-medium hover:bg-red-50 disabled:opacity-50"
                              >
                                {repairState[d.suggestionId]?.requesting ? 'Creating…' : 'Create repair request'}
                              </Button>
                              {repairState[d.suggestionId]?.message && (
                                <p className="mt-1 text-xs">
                                  {repairState[d.suggestionId].message}{' '}
                                  {repairState[d.suggestionId].adminUrl && <a className="underline" href={repairState[d.suggestionId].adminUrl}>View repair queue</a>}
                                </p>
                              )}
                              {repairState[d.suggestionId]?.error && (
                                <p role="alert" className="mt-1 text-xs text-red-700">{repairState[d.suggestionId].error}</p>
                              )}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="mt-2 space-y-2">
                          {reviewEveryDraft
                            ? !commonSender && <p className="break-all text-sm text-gray-700">From {d.from || 'Unavailable'}</p>
                            : <EmailAddressSummary from={d.from} to={d.candidateEmail} />}
                          {outdated.includes(d) && replyDate && (
                            <button type="button" className="text-sm font-medium text-blue-800 underline" disabled={defaultWordingBusy}
                              onClick={() => {
                                const edit = edits[d.suggestionId];
                                for (const field of ['subject', 'body']) {
                                  const old = edit[field + 'Date'];
                                  if (old && old !== replyDate && edit[field]?.includes(old)) {
                                    updateEdit(d.suggestionId, field, edit[field].replace(old, replyDate));
                                  }
                                }
                              }}>
                              Update reply date to {replyDate}
                            </button>
                          )}
                          <label className="block text-sm font-medium">Subject</label>
                          <input disabled={defaultWordingBusy}
                            className="w-full text-sm border border-gray-300 rounded px-2 py-1"
                            aria-label={`Subject for ${d.candidateName || d.candidateEmail || d.suggestionId}`}
                            value={d.subject}
                            onChange={(e) => updateEdit(d.suggestionId, 'subject', e.target.value)}
                          />
                          {reviewEveryDraft ? (
                            <InvitationMessage draft={d} disabled={defaultWordingBusy}
                              onChange={body => updateEdit(d.suggestionId, 'body', body)} />
                          ) : <WritingField label={`Message for ${d.candidateName || d.candidateEmail || d.suggestionId}`} disabled={defaultWordingBusy}
                            className="w-full text-xs border border-gray-300 rounded px-2 py-1 font-mono resize-y min-h-[16rem]"
                            rows={16}
                            value={d.body}
                            onChange={(e) => updateEdit(d.suggestionId, 'body', e.target.value)}
                          />}
                        </div>
                      )}
                    </div>
                  ))}
                  {collapsedDrafts.length > 0 && (
                    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                      <p className="text-sm font-medium text-gray-900">
                        {collapsedDrafts.length} standard invitation{collapsedDrafts.length === 1 ? '' : 's'} ready
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        These send with the template as rendered. Open one to read or edit it.
                      </p>
                      <ul className="mt-2 space-y-1">
                        {collapsedDrafts.map((d) => (
                          <li key={d.suggestionId} className="flex items-center justify-between gap-2 text-xs text-gray-700">
                            <span className="truncate">
                              <span className="font-medium">{d.candidateName || '(unnamed)'}</span>
                              {' '}<span className="text-gray-500">{d.candidateEmail}</span>
                            </span>
                            <Button disabled={defaultWordingBusy} variant="link" size="sm"
                              type="button"
                              onClick={() => setExpandedIds((prev) => new Set(prev).add(d.suggestionId))}
                              className="text-blue-700 hover:text-blue-900 hover:underline flex-shrink-0"
                            >
                              Review
                            </Button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {!draftOnly && quickCheckSendable.length > 0 && (
                    <div className="rounded-lg border border-gray-200 bg-gray-50 p-3">
                      <p role="status" className={`text-sm font-semibold ${remainingChecks ? 'text-amber-900' : 'text-gray-900'}`}>
                        {checkHint || 'All addresses checked'}
                      </p>
                      <div className="mt-2 space-y-2">
                        {quickCheckSendable.map((d) => (
                          <label key={d.suggestionId} className="flex cursor-pointer items-start gap-2 text-sm text-gray-900 [overflow-wrap:anywhere]">
                            <input disabled={defaultWordingBusy}
                              type="checkbox"
                              checked={confirmedLowConfidenceIds[d.suggestionId] === true}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setConfirmedLowConfidenceIds((prev) => ({ ...prev, [d.suggestionId]: checked }));
                              }}
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 accent-gray-900"
                            />
                            <span>
                              <span className="font-medium">{d.candidateName || '(unnamed)'}</span>
                              {' '}<span>{d.candidateEmail}</span>
                              {d.emailConfidence?.reason ? <span className="block text-xs text-gray-600">{d.emailConfidence.reason}</span> : null}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {step === 'sending' && (
            <div className="space-y-2">
              <p className="text-sm text-gray-600">Sending {progress.current || 0}/{progress.total || sendable.length}… {progress.message}</p>
            </div>
          )}

          {(step === 'sent' || step === 'error') && (
            <div className="space-y-2 text-sm">
              {capturedSent.length > 0 ? (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-blue-900">
                  <p className="font-medium">Captured {capturedSent.length} invitation email{capturedSent.length === 1 ? '' : 's'} for rehearsal.</p>
                  <p className="mt-1 text-xs text-blue-800">
                    No Dynamics email was sent. Review the generated artifact below, then use its accept/decline link for the reviewer-side test.
                  </p>
                </div>
              ) : (
                (confirmedResultCount > 0 || issueCount > 0) && (
                  <EmailSendFeedback
                    status={step === 'error' && confirmedResultCount === 0 ? 'failed' : resultStatus}
                    message={resultStatus === 'sent'
                      ? undefined
                      : `${confirmedResultCount} sent; ${issueCount} need${issueCount === 1 ? 's' : ''} attention.`}
                  />
                )
              )}
              {verifyBeforeRetry.length > 0 && (
                <EmailSendFeedback
                  status="uncertain"
                  title="Verify these invitations before retrying."
                  message="They may already have been sent. Check Dynamics before re-inviting to avoid a duplicate."
                  details={verifyBeforeRetry.map((r) => `${r.candidateName || '?'}${r.error ? ` — ${r.error}` : ''}`)}
                />
              )}
              {capturedSent.length > 0 && (
                <div className="space-y-2">
                  {capturedSent.map((r) => (
                    <details key={r.suggestionId || r.emailId} className="rounded-lg border border-gray-200 bg-white p-3">
                      <summary className="cursor-pointer text-sm font-medium text-gray-900">
                        {r.candidateName || r.capturedEmail.candidateName || 'Captured invitation'} &lt;{r.capturedEmail.to || 'unknown recipient'}&gt;
                      </summary>
                      <div className="mt-2 space-y-2">
                        <p className="text-xs text-gray-600">
                          <span className="font-medium">Subject:</span> {r.capturedEmail.subject || r.subject || '(no subject)'}
                        </p>
                        <textarea disabled={defaultWordingBusy}
                          readOnly
                          rows={8}
                          className="w-full rounded border border-gray-300 bg-gray-50 px-2 py-1 font-mono text-xs text-gray-700"
                          value={r.capturedEmail.htmlBody || ''}
                        />
                      </div>
                    </details>
                  ))}
                </div>
              )}
              {results.skipped.length > 0 && (
                <p className="text-amber-700">
                  Skipped {results.skipped.length}: {results.skipped.map((s) => `${s.candidateName || '?'} (${SEND_SKIP_REASON_LABEL[s.reason] || s.reason})`).join(', ')}
                </p>
              )}
              {reviewEveryDraft && results.failed.length > 0 && (
                <p>Close this window and select only confirmed failures for a new preview. Check each address and draft again.</p>
              )}
              {results.failed.length > 0 && (
                <p className="text-red-700">Failed {results.failed.length}: {results.failed.map((f) => `${f.candidateName || '?'} (${f.error})`).join(', ')}</p>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-gray-200 px-3 py-3 min-[375px]:flex-row min-[375px]:items-center min-[375px]:justify-end sm:gap-3 sm:px-5">
          {step === 'preview' && (
            <>
              <Button disabled={defaultWordingBusy} variant="outline" size="sm" type="button" onClick={() => { if (!defaultWordingBusy && step !== 'sending') onClose(); }} className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800">Cancel</Button>
              {draftOnly ? <p role="status" className="text-sm font-medium">Draft review only. Close and use standard Invite to prepare a new message for delivery.</p>
                : <Button variant="primary" size="sm"
                type="button"
                onClick={handleSend}
                disabled={invalidPreview || dateBlocked || defaultWordingBusy || legacyReleaseBlocked || sendable.length === 0 || remainingChecks > 0}
                className="min-w-0 text-center disabled:cursor-not-allowed"
                title={legacyReleaseBlocked ? LEGACY_RELEASE_BLOCK_MESSAGE : checkHint}
              >
                {quickCheckSendable.length > 0
                  ? `Confirm & send ${sendable.length} invitation${sendable.length === 1 ? '' : 's'}`
                  : `Send ${sendable.length > 0 ? sendable.length : ''} invitation${sendable.length === 1 ? '' : 's'}`}
              </Button>}
            </>
          )}
          {(step === 'sent' || step === 'error') && (
            <Button disabled={defaultWordingBusy} variant="primary" size="sm" type="button" onClick={() => { if (!defaultWordingBusy && step !== 'sending') onClose(); }} className="px-4 py-2 text-sm font-medium rounded-lg">Done</Button>
          )}
        </div>
      </div>
    </div>
    </EmailDialog>
  );
}
