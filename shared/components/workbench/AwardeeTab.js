import { WritingField } from '../EditorFocus';
import EmailDialog from '../EmailDialog';
import { Button } from '../Layout';
import EmailAddressSummary from '../EmailAddressSummary';
/**
 * Workbench Awardee tab (chunk 3d) — staff orchestration of the Grantee
 * Deliverables Portal. Drives the existing endpoints:
 *   - generate abstract:  POST /api/workbench/grantee-deliverables/generate
 *   - resolve recipients: GET  /api/workbench/grantee-deliverables/recipients
 *   - send invite:        POST /api/workbench/grantee-deliverables/send-invite
 *   - website HTML (b):   GET  /api/workbench/grantee-deliverables/website-html?requestId=
 *   - cycle export (c):   GET  /api/workbench/grantee-deliverables/cycle-export?cycleCode=
 *
 * Flow: Generate (or load) the style-guide abstract → confirm recipients
 * (PI in To, liaison in Cc; both pre-filled, editable, with additional Cc addresses
 * allowed) → preview/edit the email →
 * Send. Research-only scope (the workflow is only run on research grants).
 * Action-driven: no dedicated state-read endpoint — "Generate abstract" reuses an
 * existing one without a paid call, so it doubles as a load.
 *
 * Three panes (S412): Invitation (what goes out), Submission (what came back),
 * Close-out (what staff do with it).
 *
 * Deliverable outputs (chunk 8 b/c, wired S271; moved into the Close-out pane in
 * S412): "Copy website HTML" fetches the single-award fragment and copies it to
 * the clipboard; "Cycle export" opens the combined printable HTML page for this
 * request's whole board cycle — a wider scope than the per-award copy beside it.
 * The cycle code comes from the resolve-request `context` (the request's
 * Grant Cycle link); the link is hidden when the request has no June/December cycle.
 *
 * The post-Submitted lifecycle transitions (Staff Review / Revision Requested /
 * Complete / Closed No Response) still have NO writer and are not offered here.
 */

import { useEffect, useState, useCallback, useRef } from 'react';
import { ApiRequestError, requestJson, requestEnvelope } from '../../utils/api-request';
import EmailSendFeedback from '../EmailSendFeedback';
import { GRANTEE_DELIVERABLE_LABEL, GRANTEE_DELIVERABLE_STATUS } from '../../config/granteeDeliverableStatus';
import { useProfile } from '../../context/ProfileContext';
import { PREFERENCE_KEYS } from '../../config/reviewerFinderPreferences';
import { fillInviteBody, fillInviteSubject, formatCobDate } from '../../config/granteeInviteEmail';
import {
  MAX_GRANTEE_ABSTRACT_MARKDOWN_LENGTH,
  MAX_GRANTEE_CAPTION_MARKDOWN_LENGTH,
} from '../../config/granteeAbstract';
import { FocusRichEditor } from '../EditorFocus';
import GranteeAbstractEditor from '../external/GranteeAbstractEditor';

const isEmail = (s) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(s || '').trim());

function replacementContentType(file) {
  if (['image/png', 'image/jpeg', 'image/webp'].includes(file?.type)) return file.type;
  const name = file?.name || '';
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.webp$/i.test(name)) return 'image/webp';
  if (/\.jpe?g$/i.test(name)) return 'image/jpeg';
  return '';
}

/**
 * Whole days past the derived response-date estimate, or 0 when not applicable.
 *
 * The estimate is the recorded invite date + 14d, matching formatCobDate. It can
 * differ from the staff-editable date expanded into the email at compose time;
 * re-sends keep the first recorded invite date. Called from the load path rather
 * than render: reading the clock during render is impure (react-hooks/purity) and
 * would let an incidental re-render change the number.
 */
function computeDaysOverdue(invitedAt, responded) {
  if (!invitedAt || responded) return 0;
  const due = new Date(invitedAt);
  if (Number.isNaN(due.getTime())) return 0;
  due.setDate(due.getDate() + 14);
  return Math.max(0, Math.floor((Date.now() - due.getTime()) / 86400000));
}

/**
 * A short token that changes whenever the stored image ref changes.
 *
 * The inline image's proxy URL is keyed on requestId alone, so after a staff
 * replacement the src is byte-identical and neither React nor the browser cache
 * re-fetches — staff would see the OLD image and reasonably conclude the replace
 * failed. The stored ref ends in a fresh random nonce per upload, so its last
 * path segment is a natural version tag.
 */
function imageVersionTag(ref) {
  if (!ref) return '';
  const seg = String(ref).split(/[/\\]/).pop() || '';
  return seg.slice(-24);
}

// Mirrors formatMeetingDate in OverviewTab.
function formatSubmissionDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function AwardeeTab({ requestId, context }) {
  const [status, setStatus] = useState(null);
  // Editable abstract (S278). `abstractText` is the working copy; `savedAbstractText`
  // is the last persisted value (drives the dirty/disabled state). `abstractField`
  // is which stored field a save lands in ('approved' once the grantee has
  // submitted, else 'formatted'); `abstractEtag` is the row etag loaded with the
  // text (sent back as If-Match so a concurrent change 409s); `abstractEditable`
  // reflects the server's status gate.
  const [abstractText, setAbstractText] = useState('');
  const [abstractHtml, setAbstractHtml] = useState('');
  const [savedAbstractText, setSavedAbstractText] = useState('');
  const [abstractField, setAbstractField] = useState(null);
  const [abstractEtag, setAbstractEtag] = useState('');
  const [abstractEditable, setAbstractEditable] = useState(false);
  const [savingAbstract, setSavingAbstract] = useState(false);
  const [abstractMsg, setAbstractMsg] = useState(null);
  const [abstractError, setAbstractError] = useState(null);
  // PI + Co-PI byline as the published document will render it. Loaded with the
  // abstract (same request, same stale-response guard) so the PD can eyeball the
  // names before sending — these come from Dataverse and nothing else in this
  // flow shows them.
  const [byline, setByline] = useState(null);
  // A stale save never replaces the working copy. The current server snapshot is
  // held separately until the PD explicitly keeps their text or adopts the
  // server version.
  const [abstractConflict, setAbstractConflict] = useState(null);
  // What the grantee returned, read-only. `imageUrl` is server-derived and is
  // non-null ONLY for an absolute http(s) ref, so it is the sole value allowed
  // into an href; `imageRef` may be a relative SharePoint library path.
  const [submission, setSubmission] = useState({
    caption: null, captionHtml: '', imageRef: null, imageUrl: null, hasImage: false, submittedAt: null,
    invitedAt: null, remindedAt: null, daysOverdue: 0,
    // Server-computed (S412). `canReplace` is the status rule for the staff
    // replace path — never re-derived here, because a client copy of a server
    // guard is exactly the S411 defect class. `deliverableEtag` is the package
    // row's etag, sent back as If-Match so a concurrent change 409s.
    canReplace: false, deliverableEtag: null,
  });
  // Staff replacement of what the grantee returned, after a revision agreed over
  // email (S412). Collapsed by default: it is the exception, not the routine.
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceCaption, setReplaceCaption] = useState('');
  const [replaceFile, setReplaceFile] = useState(null);
  const [replaceStagedUpload, setReplaceStagedUpload] = useState(null);
  const [replacing, setReplacing] = useState(false);
  const [replaceUploadProgress, setReplaceUploadProgress] = useState(null);
  const [replaceMsg, setReplaceMsg] = useState(null);
  const [replaceError, setReplaceError] = useState(null);
  const replaceFileInputRef = useRef(null);
  // Which half of the tab is showing: 'invitation' (what goes out) or
  // 'submission' (what came back). Auto-advanced ONCE to 'submission' when the
  // first load finds a returned package — a PD arriving from the submit
  // notification lands on the thing they were told about. `subTabPinnedRef`
  // latches on the first load or the first manual click, so neither a later
  // refetch nor the auto-advance can yank the pane out from under a click.
  const [subTab, setSubTab] = useState('invitation');
  const subTabPinnedRef = useRef(false);
  // Set by the inline image's own onError so a proxy 404/502 falls back to the
  // SharePoint affordance. Reset per load (an event, not an effect) so switching
  // requests or refetching re-tries the image rather than staying broken.
  const [imageBroken, setImageBroken] = useState(false);
  // Send-invitation modal step: null (closed) | 'confirm' | 'sending' | 'sent'.
  // The send is deliberately BEHIND the confirm step — the button no longer
  // sends, it opens this. Failures close the modal and surface on the existing
  // inline error so the PD sees the message next to the compose fields they may
  // need to fix. Mirrors the reviewer InviteEmailModal's preview→sending→sent
  // shape without pulling in its batch/per-candidate machinery.
  const [sendStep, setSendStep] = useState(null);
  const [sendReceipt, setSendReceipt] = useState(null);
  const [recipients, setRecipients] = useState(null);
  // 'loading' | 'loaded' | 'failed'. Send needs loaded recipients: the server
  // compares the Liaison staff saw with the Liaison of record at send.
  const [recipientsState, setRecipientsState] = useState('loading');
  // The signed-in PD's own per-contact VIP review flags ("flag them where you
  // see them"): flagged recipients make future automated mail wait for that
  // PD's approval. Null until loaded so the toggles don't flash unchecked.
  const [vipContactIds, setVipContactIds] = useState(null);
  const [savingVipContactId, setSavingVipContactId] = useState(null);
  const [toEmail, setToEmail] = useState('');
  const [ccEmail, setCcEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [emailDefaults, setEmailDefaults] = useState({
    subject: '',
    body: '',
    configured: false,
    unavailable: false,
    loaded: false,
  });
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const [websiteHtml, setWebsiteHtml] = useState(null);
  const [fetchingHtml, setFetchingHtml] = useState(false);
  const [copyMsg, setCopyMsg] = useState(null);
  // Compose-state model (S272): the body is DERIVED from (identity, template choice,
  // recipients) unless the PD has taken ownership by typing. `dirty` = real manual
  // edit; `templateMode` = which template feeds the derive ('auto' = saved-or-default,
  // 'foundation' = the shared default forced by "Use shared wording for this email"). This replaces a
  // one-way userEditedBodyRef latch that went stale across identity changes and froze
  // placeholder refills after a reset — both fixed by tracking these explicitly plus
  // an identity-reset effect below.
  const [dirty, setDirty] = useState(false);
  const [templateMode, setTemplateMode] = useState('auto');
  const currentRequestIdRef = useRef(requestId);
  const currentProfileIdRef = useRef(null);
  const mountedRef = useRef(false);
  const previewAttemptRef = useRef(0);
  const copyAttemptRef = useRef(0);
  const prevProfileIdRef = useRef(undefined);
  const subjectDirtyRef = useRef(false);
  const defaultLoadSeqRef = useRef(0);
  const recipientsLoadSeqRef = useRef(0);
  const abstractLoadSeqRef = useRef(0);
  const abstractSaveSeqRef = useRef(0);

  const { preferences, currentProfile } = useProfile();
  // The logged-in PD's independent subject/body preferences. Trim only to
  // decide ABSENCE; keep the raw templates so intentional whitespace survives.
  const savedSubjectRaw = preferences?.[PREFERENCE_KEYS.GRANTEE_INVITE_SUBJECT] || '';
  const hasSavedSubject = savedSubjectRaw.trim().length > 0;
  const adminDefaultSubject = emailDefaults.subject || '';
  const baseSubjectTemplate = hasSavedSubject ? savedSubjectRaw : adminDefaultSubject;
  const savedBodyRaw = preferences?.[PREFERENCE_KEYS.GRANTEE_INVITE_BODY] || '';
  const hasSavedBody = savedBodyRaw.trim().length > 0;
  const adminDefaultBody = emailDefaults.body || '';
  const baseTemplate = hasSavedBody ? savedBodyRaw : adminDefaultBody;

  const cycleCode = context?.cycleCode || null;
  const cycleLabel = context?.cycleLabel || null;
  const awardTitle = context?.title || null;

  const handleBodyChange = (e) => {
    setDirty(true);
    setBody(e.target.value);
  };

  const handleSubjectChange = (e) => {
    subjectDirtyRef.current = true;
    setSubject(e.target.value);
  };

  const resetSubjectToFoundationDefault = () => {
    if (subjectDirtyRef.current && !window.confirm('Replace your subject edits with shared wording?')) return;
    // This choice applies to the current draft only; it never deletes the saved
    // personal subject in Profile Settings.
    subjectDirtyRef.current = true;
    setSubject(fillInviteSubject(adminDefaultSubject, { title: awardTitle }));
  };

  // Restore the Foundation default for THIS send (local only — does not change the
  // PD's saved body). Marks the compose as foundation-template, NOT manually edited,
  // so a later recipient load still fills [Name] (it does not bounce back to the
  // saved custom body because templateMode pins the default).
  const resetToFoundationDefault = () => {
    if (dirty && !window.confirm('Replace your edits to this email with shared wording?')) return;
    setTemplateMode('foundation');
    setDirty(false);
  };

  const loadEmailDefaults = useCallback(async () => {
    const seq = defaultLoadSeqRef.current + 1;
    defaultLoadSeqRef.current = seq;
    try {
      const data = await requestJson('/api/email-defaults/grantee-invite', { tolerantBody: true });
      if (defaultLoadSeqRef.current !== seq) return;
      const next = {
        subject: String(data.subject || ''),
        body: String(data.body || ''),
        configured: Boolean(data.configured),
        unavailable: Boolean(data.unavailable),
        loaded: true,
      };
      setEmailDefaults(next);
    } catch {
      if (defaultLoadSeqRef.current !== seq) return;
      setEmailDefaults({ subject: '', body: '', configured: false, unavailable: true, loaded: true });
    }
  }, []);

  // Every write checks that this load is still the latest for the current
  // request, so a slow response (or an older Retry) cannot land last.
  const loadRecipients = useCallback(async () => {
    if (!requestId) return;
    const loadRequestId = requestId;
    const seq = recipientsLoadSeqRef.current + 1;
    recipientsLoadSeqRef.current = seq;
    const isLatest = () => recipientsLoadSeqRef.current === seq && currentRequestIdRef.current === loadRequestId;
    setRecipients(null);
    setRecipientsState('loading');
    try {
      const data = await requestJson(`/api/workbench/grantee-deliverables/recipients?requestId=${encodeURIComponent(loadRequestId)}`);
      if (!isLatest()) return;
      setRecipients(data);
      setToEmail(data.pi?.email || '');
      setCcEmail(data.liaison?.email || '');
      setRecipientsState('loaded');
    } catch {
      if (!isLatest()) return;
      setRecipientsState('failed');
    }
  }, [requestId]);

  const loadVipFlags = useCallback(async () => {
    try {
      const data = await requestJson('/api/scheduled-emails/vip-flags', { tolerantBody: true });
      setVipContactIds(new Set((data.flags || []).map((flag) => flag.contactId)));
    } catch { /* flags are an optional affordance; the tab still works */ }
  }, []);

  const toggleVipFlag = useCallback(async (contactId, flagged) => {
    setSavingVipContactId(contactId);
    try {
      const { ok, data } = await requestEnvelope('/api/scheduled-emails/vip-flags', {
        method: 'PUT',
        body: { contactId, flagged },
        tolerantBody: true,
      });
      if (ok) {
        setVipContactIds((current) => {
          const next = new Set(current || []);
          if (data.flagged) next.add(data.contactId);
          else next.delete(data.contactId);
          return next;
        });
      }
    } finally {
      setSavingVipContactId(null);
    }
  }, []);

  // Load the EFFECTIVE abstract (approved once the grantee has submitted, else the
  // draft) so the PD can review/edit whatever will publish — including a
  // grantee-returned version, which "Generate abstract" never surfaces. Guarded by
  // currentRequestIdRef so a slow load for a previous request can't clobber state
  // after the PD switches requests, and by a generation so overlapping loads for
  // the same request cannot land out of order.
  const loadAbstract = useCallback(async () => {
    if (!requestId) return;
    const loadRequestId = requestId;
    const seq = abstractLoadSeqRef.current + 1;
    abstractLoadSeqRef.current = seq;
    // Drop the previous byline BEFORE the fetch. The load only writes state on
    // success, so without this a failed load after a request switch would leave
    // the prior grant's PI/Co-PIs on screen — and this panel exists to be read
    // as "these are the names for THIS award". Showing nothing is recoverable;
    // showing another grant's names is the false clear the panel must not make.
    setByline(null);
    try {
      const data = await requestJson(`/api/workbench/grantee-deliverables/abstract?requestId=${encodeURIComponent(loadRequestId)}`);
      if (abstractLoadSeqRef.current !== seq || currentRequestIdRef.current !== loadRequestId) return;
      {
        setAbstractText(data.effective || '');
        setAbstractHtml(data.effectiveHtml || '');
        setSavedAbstractText(data.effective || '');
        setAbstractField(data.effectiveField || null);
        setAbstractEtag(data.etag || '');
        setAbstractEditable(Boolean(data.editable));
        setByline({
          pi: data.pi || null,
          coPIs: Array.isArray(data.coPIs) ? data.coPIs : [],
          names: data.bylineNames || null,
          // Default to "unverified" when the field is absent: an older/partial
          // response must not render as a confirmed empty roster.
          unavailable: data.bylineUnavailable !== false,
        });
        setAbstractConflict(null);
        // Mirrors `granteeResponded` in the render — an approved abstract counts
        // as a response, and it is where the editor for that abstract lives, so
        // landing on the other pane would hide it behind a click.
        const responded = Boolean(
          data.hasImage || data.caption || data.submittedAt || data.effectiveField === 'approved',
        );
        setImageBroken(false);
        setSubmission({
          caption: data.caption || null,
          captionHtml: data.captionHtml || '',
          imageRef: data.imageRef || null,
          imageUrl: data.imageUrl || null,
          hasImage: Boolean(data.hasImage),
          submittedAt: data.submittedAt || null,
          invitedAt: data.invitedAt || null,
          remindedAt: data.remindedAt || null,
          daysOverdue: computeDaysOverdue(data.invitedAt, responded),
          canReplace: Boolean(data.canReplace),
          deliverableEtag: data.deliverableEtag || null,
        });
        // Open on what came back, but only if the PD has not already chosen a
        // pane. Latches either way so a refetch never re-steers the view.
        if (!subTabPinnedRef.current) {
          subTabPinnedRef.current = true;
          if (responded) setSubTab('submission');
        }
        if (data.status !== undefined) setStatus(data.status);
      }
    } catch { /* abstract load is best-effort; "Generate abstract" still works */ }
  }, [requestId]);

  // Fetch the winning server value after a stale PUT without touching the PD's
  // working text. This uses the same request/generation guards as the normal load
  // so a late conflict response cannot cross request boundaries.
  const loadAbstractConflict = useCallback(async () => {
    if (!requestId) return;
    const loadRequestId = requestId;
    const seq = abstractLoadSeqRef.current + 1;
    abstractLoadSeqRef.current = seq;
    try {
      const data = await requestJson(`/api/workbench/grantee-deliverables/abstract?requestId=${encodeURIComponent(loadRequestId)}`, {
        tolerantBody: true,
        fallbackMessage: 'The abstract changed, but the current server version could not be loaded. Your unsaved text remains in the editor.',
      });
      if (abstractLoadSeqRef.current !== seq || currentRequestIdRef.current !== loadRequestId) return;
      setAbstractConflict({
        requestId: loadRequestId,
        text: data.effective || '',
        html: data.effectiveHtml || '',
        field: data.effectiveField || null,
        etag: data.etag || '',
        editable: Boolean(data.editable),
        status: data.status,
      });
      setAbstractError(null);
    } catch {
      if (abstractLoadSeqRef.current !== seq || currentRequestIdRef.current !== loadRequestId) return;
      setAbstractError('The abstract changed, but the current server version could not be loaded. Your unsaved text remains in the editor.');
    }
  }, [requestId]);

  useEffect(() => {
    currentRequestIdRef.current = requestId;
    previewAttemptRef.current += 1;
    copyAttemptRef.current += 1;
    setFetchingHtml(false);
    setWebsiteHtml(null);
    setCopyMsg(null);
    abstractSaveSeqRef.current += 1;
    setSavingAbstract(false);
    setAbstractConflict(null);
    setAbstractMsg(null);
    setAbstractError(null);
    setReplaceStagedUpload(null);
    setReplaceFile(null);
    setReplacing(false);
  }, [requestId]);

  useEffect(() => {
    currentProfileIdRef.current = currentProfile?.id;
    previewAttemptRef.current += 1;
    copyAttemptRef.current += 1;
    setFetchingHtml(false);
    setWebsiteHtml(null);
    setCopyMsg(null);
  }, [currentProfile?.id]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      previewAttemptRef.current += 1;
      copyAttemptRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!currentProfile?.id) return;
    loadEmailDefaults();
  }, [loadEmailDefaults, currentProfile?.id]);
  useEffect(() => { loadRecipients(); }, [loadRecipients]);
  useEffect(() => { loadVipFlags(); }, [loadVipFlags]);
  useEffect(() => { loadAbstract(); }, [loadAbstract]);

  // Identity reset (the un-latch): when the producing identity changes — the request
  // being composed, or the logged-in PD whose saved body feeds it — discard prior
  // compose state so the body re-derives for the new identity. Without this, a typed
  // or reset body from one identity would persist (stale) into the next.
  useEffect(() => {
    const id = currentProfile?.id;
    const prev = prevProfileIdRef.current;
    prevProfileIdRef.current = id;
    if (prev === undefined || prev === null) return;
    if (prev === id) return;
    setDirty(false);
    setTemplateMode('auto');
    subjectDirtyRef.current = false;
    setSubject(fillInviteSubject(baseSubjectTemplate, { title: awardTitle }));
  }, [currentProfile?.id, baseSubjectTemplate, awardTitle]);

  // Derive the body from the chosen template + recipients UNLESS the PD has taken
  // ownership by typing. `dirty` is in the deps so the render after an identity reset
  // (which clears dirty) re-fires this and reseeds; baseTemplate is in the deps so a
  // saved body loading after mount reseeds too.
  useEffect(() => {
    if (dirty) return;
    const base = templateMode === 'foundation' ? adminDefaultBody : baseTemplate;
    setBody(fillInviteBody(base, { piName: recipients?.pi?.name, title: awardTitle }));
  }, [dirty, templateMode, adminDefaultBody, baseTemplate, recipients?.pi?.name, awardTitle]);

  useEffect(() => {
    if (subjectDirtyRef.current) return;
    setSubject(fillInviteSubject(baseSubjectTemplate, { title: awardTitle }));
  }, [baseSubjectTemplate, awardTitle]);

  async function generate(regenerate = false) {
    setGenerating(true); setError(null); setAbstractMsg(null);
    try {
      const data = await requestJson('/api/workbench/grantee-deliverables/generate', {
        method: 'POST', body: { requestId, regenerate }, fallbackMessage: 'Abstract generation failed.',
      });
      // Reload the effective abstract so the editor + etag reflect the persisted
      // state (the write target may be the grantee-approved field, which generate
      // does not return).
      setStatus(data.status); await loadAbstract();
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Abstract generation failed.');
    }
    setGenerating(false);
  }

  async function saveAbstract() {
    const saveRequestId = requestId;
    const saveSeq = abstractSaveSeqRef.current + 1;
    const saveText = abstractText;
    const saveEtag = abstractEtag;
    const saveField = abstractField;
    abstractSaveSeqRef.current = saveSeq;
    setSavingAbstract(true); setError(null); setAbstractError(null); setAbstractMsg(null);
    try {
      const data = await requestJson('/api/workbench/grantee-deliverables/abstract', {
        method: 'PUT',
        body: { requestId: saveRequestId, text: saveText, etag: saveEtag, baseField: saveField },
        tolerantBody: true,
        fallbackMessage: 'Could not save the abstract.',
      });
      if (abstractSaveSeqRef.current !== saveSeq || currentRequestIdRef.current !== saveRequestId) return;
      setSavedAbstractText(saveText);
      if (data.field) setAbstractField(data.field);
      if (data.etag) setAbstractEtag(data.etag);
      if (data.status !== undefined) setStatus(data.status);
      setAbstractConflict(null);
      setAbstractError(null);
      setAbstractMsg('Abstract saved.');
    } catch (err) {
      if (abstractSaveSeqRef.current === saveSeq && currentRequestIdRef.current === saveRequestId) {
        const isApi = err instanceof ApiRequestError;
        setAbstractError(isApi ? err.message : 'Could not save the abstract.');
        if (isApi && err.payload?.code === 'stale') await loadAbstractConflict();
      }
    } finally {
      if (abstractSaveSeqRef.current === saveSeq && currentRequestIdRef.current === saveRequestId) {
        setSavingAbstract(false);
      }
    }
  }

  function keepUnsavedAbstract() {
    if (!abstractConflict || abstractConflict.requestId !== requestId) return;
    setSavedAbstractText(abstractConflict.text);
    setAbstractField(abstractConflict.field);
    setAbstractEtag(abstractConflict.etag);
    setAbstractEditable(abstractConflict.editable);
    if (abstractConflict.status !== undefined) setStatus(abstractConflict.status);
    if (abstractConflict.field) setSubTab(abstractConflict.field === 'approved' ? 'submission' : 'invitation');
    setAbstractConflict(null);
    setAbstractError(null);
    setAbstractMsg('Your unsaved version is still in the editor. Review it, then save again.');
  }

  function replaceWithServerAbstract() {
    if (!abstractConflict || abstractConflict.requestId !== requestId) return;
    setAbstractText(abstractConflict.text);
    setAbstractHtml(abstractConflict.html);
    setSavedAbstractText(abstractConflict.text);
    setAbstractField(abstractConflict.field);
    setAbstractEtag(abstractConflict.etag);
    setAbstractEditable(abstractConflict.editable);
    if (abstractConflict.status !== undefined) setStatus(abstractConflict.status);
    if (abstractConflict.field) setSubTab(abstractConflict.field === 'approved' ? 'submission' : 'invitation');
    setAbstractConflict(null);
    setAbstractError(null);
    setAbstractMsg('Loaded the current server version.');
  }

  async function send() {
    setSendStep('sending');
    setSendReceipt(null);
    setSending(true); setError(null);
    try {
      const { ok: sendOk, data, error: sendError } = await requestEnvelope('/api/workbench/grantee-deliverables/send-invite', {
        method: 'POST',
        body: {
          requestId,
          toEmail,
          ccEmail,
          subject: fillInviteSubject(subject, { title: awardTitle }),
          bodyText: body,
          liaisonSeen: { contactId: recipients?.liaison?.contactId ?? null, email: recipients?.liaison?.email ?? null },
        },
        fallbackMessage: 'The invitation was not sent.',
      });
      if (!sendOk && sendError?.parseError) {
        // Non-2xx with an unparseable body (e.g. a 502/504 HTML gateway page):
        // the response carries no honest outcome, so treat it the same as the
        // catch-block network-rejection path below — "may have sent".
        setSendReceipt({
          status: 'uncertain',
          message: 'The app could not confirm the result. Check the email activity before trying again.',
        });
        setSendStep('uncertain');
      } else if (!sendOk) {
        setSendReceipt({
          status: data.outcome === 'uncertain' ? 'uncertain' : 'failed',
          message: data.error || 'The invitation was not sent.',
        });
        setSendStep(data.outcome === 'uncertain' ? 'uncertain' : 'failed');
      } else {
        setStatus(data.status);
        setSendReceipt({
          status: data.statusPersisted === false ? 'partial' : 'sent',
          message: data.statusPersisted === false
            ? 'The invitation was sent, but its status could not be recorded. Check the request before sending again.'
            : undefined,
        });
        setSendStep('sent');
        // Best-effort: the server records invitedAt on the first status flip.
        // loadAbstract handles its own failures, so a sent email stays successful.
        await loadAbstract();
      }
    } catch {
      setSendReceipt({
        status: 'uncertain',
        message: 'The app could not confirm the result. Check the email activity before trying again.',
      });
      setSendStep('uncertain');
    }
    setSending(false);
  }

  // Render-only preview of the invitation email — NEVER sends or changes status.
  // Opens the exact send HTML (with a placeholder link) in a new tab, behind a
  // PREVIEW banner so it can't be confused with a real send.
  async function previewEmail() {
    const attempt = ++previewAttemptRef.current;
    const previewRequestId = requestId;
    const previewProfileId = currentProfile?.id;
    const isCurrent = () => mountedRef.current
      && previewAttemptRef.current === attempt
      && currentRequestIdRef.current === previewRequestId
      && currentProfileIdRef.current === previewProfileId;
    setError(null);
    try {
      const data = await requestJson('/api/workbench/grantee-deliverables/preview-invite', {
        method: 'POST', body: { requestId: previewRequestId, bodyText: body }, tolerantBody: true,
        fallbackMessage: 'Could not render the preview.',
      });
      if (!isCurrent()) return;
      const w = window.open('', '_blank');
      if (!w) { setError('Allow pop-ups to preview the email in a new tab.'); return; }
      const safeSubject = fillInviteSubject(subject, { title: awardTitle }).replace(/[&<>"']/g, (c) =>
        ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
      w.document.write(
        '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Invitation preview</title></head>' +
        '<body style="margin:0;font-family:Arial,sans-serif;color:#111">' +
        '<div style="background:#fef3c7;border-bottom:1px solid #f59e0b;padding:10px 16px;font-size:13px;color:#92400e">' +
        'PREVIEW — this email has NOT been sent. The secure portal link is generated only when you click “Send invitation”.' +
        '</div>' +
        `<div style="padding:14px 20px;border-bottom:1px solid #eee;font-size:14px"><strong>Subject:</strong> ${safeSubject}</div>` +
        `<div style="padding:20px;max-width:680px">${data.html}</div>` +
        '</body></html>');
      w.document.close();
    } catch (err) {
      if (!isCurrent()) return;
      setError(err instanceof ApiRequestError ? err.message : 'Could not render the preview.');
    }
  }

  // Output (b): fetch the single-award website HTML and copy it to the clipboard.
  // The fragment is always shown in a textarea so staff can copy manually when
  // the clipboard API is unavailable (e.g. a non-secure context).
  async function copyWebsiteHtml() {
    if (!requestId) return;
    const attempt = ++copyAttemptRef.current;
    const copyRequestId = requestId;
    const copyProfileId = currentProfile?.id;
    const isCurrent = () => mountedRef.current
      && copyAttemptRef.current === attempt
      && currentRequestIdRef.current === copyRequestId
      && currentProfileIdRef.current === copyProfileId;
    setFetchingHtml(true); setError(null); setCopyMsg(null);
    try {
      const data = await requestJson(`/api/workbench/grantee-deliverables/website-html?requestId=${encodeURIComponent(copyRequestId)}`, {
        tolerantBody: true,
        fallbackMessage: 'Could not build the website HTML.',
      });
      if (!isCurrent()) return;
      setWebsiteHtml(data.html || '');
      try {
        await navigator.clipboard.writeText(data.html || '');
        if (!isCurrent()) return;
        setCopyMsg('Website HTML copied to the clipboard.');
      } catch {
        if (!isCurrent()) return;
        setCopyMsg('Website HTML ready — select the text below to copy.');
      }
    } catch (err) {
      if (!isCurrent()) return;
      setError(err instanceof ApiRequestError ? err.message : 'Could not build the website HTML.');
    } finally {
      if (isCurrent()) setFetchingHtml(false);
    }
  }

  function closeReplace() {
    setReplaceOpen(false);
    setReplaceFile(null);
    setReplaceStagedUpload(null);
    setReplaceCaption('');
    setReplaceError(null);
    setReplaceMsg(null);
    setReplaceUploadProgress(null);
    // The file input keeps its selection across an unmount/remount of the panel,
    // so clear the DOM value too — otherwise reopening shows a filename that is
    // no longer in state and the Save button reads as wrongly disabled.
    if (replaceFileInputRef.current) replaceFileInputRef.current.value = '';
  }

  /**
   * Push a staff replacement of the grantee's image/caption.
   *
   * Sends the caption only when it actually changed: the service treats an absent
   * caption as "leave it alone" and refuses a blank one, so posting the unchanged
   * value on an image-only replace would be a pointless write.
   */
  async function replaceSubmission() {
    if (!requestId || replacing) return;
    const saveRequestId = requestId;
    setReplacing(true); setReplaceError(null); setReplaceMsg(null); setReplaceUploadProgress(null);
    let activeStage = 'token_request';
    const reportUploadFailure = (category, httpStatus = null) => {
      const status = Number.isInteger(httpStatus) && httpStatus >= 100 && httpStatus <= 599
        ? httpStatus
        : null;
      // eslint-disable-next-line no-restricted-syntax -- raw fetch: fire-and-forget beacon; allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
      void fetch('/api/workbench/grantee-deliverables/replacement-upload-failure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: saveRequestId,
          stage: activeStage,
          category,
          httpStatus: status,
          declaredBytes: replaceFile?.size ?? null,
          contentType: replaceFile ? replacementContentType(replaceFile) : null,
        }),
        keepalive: true,
      }).catch(() => {});
    };
    try {
      let staged = replaceStagedUpload;
      if (replaceFile && !staged) {
        const { ok: tokenOk, status: tokenStatus, data: tokenData } = await requestEnvelope(
          '/api/workbench/grantee-deliverables/replacement-upload-token',
          {
            method: 'POST',
            body: {
              requestId: saveRequestId,
              etag: submission.deliverableEtag || '',
              filename: replaceFile.name,
              contentType: replacementContentType(replaceFile),
              size: replaceFile.size,
            },
            tolerantBody: true,
          },
        );
        if (currentRequestIdRef.current !== saveRequestId) return;
        if (!tokenOk || !tokenData.ok) {
          if (tokenStatus === 413) reportUploadFailure('http_rejected', tokenStatus);
          setReplaceError(tokenData.error || 'Could not prepare the image upload.');
          setReplacing(false);
          return;
        }
        activeStage = 'blob_put';
        const { put } = await import('@vercel/blob/client');
        await put(tokenData.pathname, replaceFile, {
          access: 'private',
          token: tokenData.clientToken,
          contentType: tokenData.contentType,
          onUploadProgress: ({ percentage }) => setReplaceUploadProgress(Math.round(percentage)),
        });
        if (currentRequestIdRef.current !== saveRequestId) return;
        staged = { stagingId: tokenData.stagingId };
        setReplaceStagedUpload(staged);
      }

      const payload = {
        requestId: saveRequestId,
        etag: submission.deliverableEtag || '',
        stagingId: staged?.stagingId || null,
      };
      if (replaceCaptionChanged) payload.caption = replaceCaption;

      activeStage = 'finalize';
      const { ok: replaceOk, status: replaceStatus, data } = await requestEnvelope(
        '/api/workbench/grantee-deliverables/replace-submission',
        { method: 'POST', body: payload, tolerantBody: true },
      );
      if (currentRequestIdRef.current !== saveRequestId) return;
      if (!replaceOk) {
        if (replaceStatus === 413) reportUploadFailure('http_rejected', replaceStatus);
        const terminalStaging = new Set([
          'staging_expired', 'staging_not_found', 'staged_upload_missing',
          'staging_publicly_readable', 'image_invalid', 'image_too_large',
          'empty_image', 'stale', 'not_replaceable',
        ]);
        if (terminalStaging.has(data.code)) setReplaceStagedUpload(null);
        if (['staging_publicly_readable', 'image_invalid', 'image_too_large', 'empty_image'].includes(data.code)) {
          setReplaceFile(null);
          if (replaceFileInputRef.current) replaceFileInputRef.current.value = '';
        }
        setReplaceError(data.error || 'Could not save the replacement.');
      } else {
        setReplaceMsg('Replacement saved.');
        setReplaceFile(null);
        setReplaceStagedUpload(null);
        setReplaceUploadProgress(null);
        if (replaceFileInputRef.current) replaceFileInputRef.current.value = '';
        // Re-read so the pane shows the committed values and a fresh etag — the
        // same best-effort reload the send path uses. loadAbstract swallows its
        // own failures, so a reload error cannot turn a saved replacement into a
        // reported one.
        await loadAbstract();
      }
    } catch (caught) {
      const status = Number(caught?.status || caught?.statusCode);
      reportUploadFailure(
        Number.isInteger(status) ? 'http_rejected' : (activeStage === 'blob_put' ? 'sdk_failure' : 'network'),
        status,
      );
      setReplaceError(activeStage === 'blob_put'
        ? 'The image could not be uploaded. Nothing was replaced; try again.'
        : activeStage === 'finalize'
          ? 'The save confirmation was interrupted. Try Save replacement again; the staged image will be reused.'
          : 'Could not prepare the image upload. Try again.');
      setReplaceUploadProgress(null);
    }
    if (currentRequestIdRef.current === saveRequestId) setReplacing(false);
  }

  const statusLabel = status != null ? (GRANTEE_DELIVERABLE_LABEL[status] || String(status)) : 'Not started';
  // Hidden entirely pre-submit: nothing to show until the grantee returns something.
  const hasSubmission = Boolean(submission.hasImage || submission.caption || submission.submittedAt);
  // Did the grantee come back at all? Broader than hasSubmission on purpose: an
  // approved abstract is only ever written by the portal's submit path, so it is
  // itself proof of a response even when the package carried no caption or image
  // (or when those were later cleared). Everything that answers "did they
  // respond?" — the badge, the auto-advance, the empty state — keys off THIS, so
  // the pane can never simultaneously host the approved-abstract editor and claim
  // nothing was received.
  const granteeResponded = hasSubmission || abstractField === 'approved';
  // Which pane the abstract editor belongs in. It is dual-mode: pre-submit it is
  // the draft being prepared for sending (outbound); once the grantee has
  // approved a version it is what publishes (inbound result). It follows its own
  // mode rather than sitting in a fixed pane, so the editor is always next to the
  // work it belongs to. Keyed off abstractField, the same signal the copy uses.
  const abstractPane = abstractField === 'approved' ? 'submission' : 'invitation';
  // Response-date estimate, derived from the first recorded invite date + 14d. It
  // can differ from the staff-editable date expanded into the email at compose time.
  // Re-sends retain the original invite timestamp; the reminder cron fires at day
  // 12 from that same timestamp (reminders service).
  const invitedLabel = formatSubmissionDate(submission.invitedAt);
  const remindedLabel = formatSubmissionDate(submission.remindedAt);
  const dueLabel = submission.invitedAt ? formatCobDate(new Date(submission.invitedAt)) : null;
  // Read from state, not computed here: the clock is measured once at load
  // (see computeDaysOverdue) because reading Date.now() during render is impure
  // and would give an unstable result on any incidental re-render.
  const daysOverdue = submission.daysOverdue;
  const waiverAckedLabel = formatSubmissionDate(submission.submittedAt);
  const hasAbstract = abstractText.trim().length > 0;
  const abstractDirty = abstractText !== savedAbstractText;
  const abstractOverLimit = abstractText.length > MAX_GRANTEE_ABSTRACT_MARKDOWN_LENGTH;
  // A replacement needs something to replace. Trimmed compare so re-saving the
  // same caption with stray whitespace is not treated as a change (the server
  // trims too, so it would be a no-op write).
  const replaceCaptionChanged = replaceCaption.trim() !== (submission.caption || '').trim();
  const replaceCaptionOverLimit = replaceCaption.length > MAX_GRANTEE_CAPTION_MARKDOWN_LENGTH;
  const replaceHasChange = Boolean(replaceFile) || (replaceCaptionChanged && replaceCaption.trim() !== '');
  const effectiveBaseBody = hasSavedBody ? savedBodyRaw : adminDefaultBody;
  const effectiveBaseSubject = hasSavedSubject ? savedSubjectRaw : adminDefaultSubject;
  const emailDefaultsUnavailable = emailDefaults.loaded && emailDefaults.unavailable;
  const emailDefaultsNotConfigured = emailDefaults.loaded
    && !emailDefaults.unavailable
    && (effectiveBaseSubject.trim() === '' || effectiveBaseBody.trim() === '');
  const emailTextReady = subject.trim() !== '' && body.trim() !== '';
  // Re-sends are allowed by the service (non-downgrade, and the original invite
  // date is deliberately kept), so the button stays enabled once Invited — but it
  // must not look like a first send, or a stray click silently emails the grantee
  // a second time.
  const alreadyInvited = status === GRANTEE_DELIVERABLE_STATUS.INVITED
    || status === GRANTEE_DELIVERABLE_STATUS.REMINDER_SENT;
  const sendButtonLabel = alreadyInvited ? 'Re-send invitation' : 'Send invitation';
  // MIRRORS the server guard in send-invite-service.js:82-88, which refuses
  // `status === null || status < DRAFTED` ("generate first") and
  // `status >= SUBMITTED` ("already submitted; a new invite cannot be sent").
  // Expressed as the same range rather than a list of values so the two cannot
  // disagree if another option value is inserted. Without this the button stayed
  // enabled on a submitted package and walked the PD through the whole confirm
  // modal to a guaranteed 409 — reported from the 1002788 production run.
  const invitableStatus = status !== null
    && !Number.isNaN(status)
    && status >= GRANTEE_DELIVERABLE_STATUS.DRAFTED
    && status < GRANTEE_DELIVERABLE_STATUS.SUBMITTED;
  // Distinguish "too early" from "too late" so the disabled state can say which.
  const sendClosed = status !== null
    && !Number.isNaN(status)
    && status >= GRANTEE_DELIVERABLE_STATUS.SUBMITTED;
  const ccAddresses = ccEmail.trim() ? ccEmail.split(',').map((email) => email.trim()) : [];
  const ccAddressKeys = ccAddresses.map((email) => email.toLowerCase());
  const ccAddressesValid = ccAddresses.length <= 10
    && ccAddresses.every(isEmail)
    && new Set(ccAddressKeys).size === ccAddresses.length
    && !ccAddressKeys.includes(toEmail.trim().toLowerCase());
  const canSend = invitableStatus
    && hasAbstract
    && isEmail(toEmail)
    && ccAddressesValid
    && !sending
    && recipientsState === 'loaded'
    && emailDefaults.loaded
    && !emailDefaultsUnavailable
    && !emailDefaultsNotConfigured
    && emailTextReady;

  return (
    <div className="space-y-6">
      {/* Status header — always visible, above the panes. The whole point is that
          "where does this award stand" must never be something you have to click a
          pane to discover; that ambiguity is what sent staff looking for a
          submission surface that was simply empty. */}
      <section>
        <h3 className="text-sm font-semibold text-gray-900">Grantee deliverables</h3>
        <p className="text-sm text-gray-600">Status: <strong>{statusLabel}</strong></p>
        <p className="text-xs text-gray-500">
          {invitedLabel ? `Invited ${invitedLabel}` : 'Not yet invited'}
          {remindedLabel && ` · reminded ${remindedLabel}`}
          {dueLabel && !granteeResponded && ` · estimated response due ${dueLabel}`}
          {granteeResponded && ' · response received'}
        </p>
        {daysOverdue > 0 && (
          <p className="text-xs text-amber-700">
            No response {daysOverdue} {daysOverdue === 1 ? 'day' : 'days'} past the estimated response date.
          </p>
        )}
      </section>

      {/* Three panes following the deliverable's own arc: what goes out, what
          came back, and what we do with it. The Submission badge carries the
          answer to "did they respond?" on the tab itself, so splitting the page
          never costs a click to find that out. */}
      <div className="flex gap-1 border-b border-gray-200" role="tablist">
        {[
          { key: 'invitation', label: 'Invitation' },
          {
            key: 'submission',
            label: 'Submission',
            badge: granteeResponded ? '✓ received' : 'pending',
            badgeClass: granteeResponded ? 'text-green-700' : 'text-gray-500',
          },
          { key: 'closeout', label: 'Close-out' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={subTab === t.key}
            onClick={() => { subTabPinnedRef.current = true; setSubTab(t.key); }}
            className={`px-3 py-2 text-sm border-b-2 -mb-px ${
              subTab === t.key
                ? 'border-blue-700 text-gray-900 font-medium'
                : 'border-transparent text-gray-600 hover:text-gray-900'
            }`}
          >
            {t.label}
            {t.badge && <span className={`ml-2 text-xs ${t.badgeClass}`}>{t.badge}</span>}
          </button>
        ))}
      </div>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      {/* Abstract editor — visible in whichever pane matches its current mode
          (see abstractPane), but deliberately kept mounted while another pane is
          open. Tiptap owns the live document/caret; unmounting would reseed it
          from the last server HTML and could visually discard an unsaved edit. */}
      <section className={`${subTab === abstractPane ? '' : 'hidden'} space-y-2`} aria-hidden={subTab !== abstractPane}>
        {/* Generating is an OUTBOUND-phase action: it drafts the text that gets
            sent to the grantee. Once they have returned the package it is both
            pointless and destructive — it would burn a paid LLM call and
            overwrite the historical draft (what we sent) while the published
            text is the approved version it does not touch, so nothing visible
            would change. The server refuses it too (generate-service); this just
            stops offering it. */}
        {!granteeResponded && (
          <button
            type="button"
            onClick={() => generate(hasAbstract)}
            disabled={generating}
            className="px-3 py-2 text-sm rounded bg-blue-700 text-white disabled:opacity-50"
          >
            {generating ? 'Working…' : hasAbstract ? 'Regenerate abstract' : 'Generate abstract'}
          </button>
        )}
        {/* Names the grantee will see. Rendered whenever we have them — not
            gated on hasAbstract — because a wrong name is worth catching before
            the invitation goes out, and the empty case is shown explicitly: an
            absent Co-PI is the same defect as a wrong one, and a hidden row
            reads as "nothing to check". Display only; Send is never gated on
            it, and the fix is in CRM, not here. */}
        {byline && (byline.unavailable ? (
          <p className="text-xs bg-amber-50 border border-amber-200 rounded p-3 text-amber-800">
            Could not load the PI and Co-PI names. This is not a sign that none are
            listed — check them in CRM before sending.
          </p>
        ) : (
          <dl className="text-xs bg-gray-50 border border-gray-200 rounded p-3 space-y-1">
            <div className="flex gap-2">
              <dt className="text-gray-500 shrink-0">PI:</dt>
              <dd className="text-gray-900">{byline.pi || <span className="text-amber-700">none listed</span>}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-gray-500 shrink-0">Co-PIs:</dt>
              <dd className="text-gray-900">
                {byline.coPIs.length > 0
                  ? byline.coPIs.join(', ')
                  : <span className="text-gray-500">none listed</span>}
              </dd>
            </div>
            <p className="text-gray-500 pt-1">
              From Dataverse — the grantee sees these names. Correct them in CRM before sending.
            </p>
          </dl>
        ))}
        {hasAbstract && (
          <div className="space-y-1">
            <p className="text-xs text-gray-600">
              {abstractField === 'approved'
                ? 'Editing the grantee-approved version — this is what publishes to the website.'
                : 'Editing the draft — review and refine before sending it to the grantee.'}
            </p>
            <FocusRichEditor editor={GranteeAbstractEditor}
              hint={abstractField === 'approved'
                ? 'This is the grantee-approved version used on the website. Collapse to review the form.'
                : 'This is the draft for grantee review. Collapse to return to the form.'}
              ariaLabel="Formatted abstract"
              value={abstractText}
              htmlValue={abstractHtml}
              onChange={setAbstractText}
              disabled={!abstractEditable}
              invalid={abstractOverLimit}
              maxLength={MAX_GRANTEE_ABSTRACT_MARKDOWN_LENGTH}
            />
            {abstractConflict && (
              <div role="alert" className="space-y-3 rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                <p><strong>The abstract changed after you loaded it.</strong> Your unsaved version remains in the editor.</p>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide">Current server version</p>
                  {/* `html` is response-only output from the server's shared
                      renderGranteeBody sanitizer; raw Markdown/HTML is never
                      installed at this sink. The text fallback remains escaped
                      by React if an older server omits the additive HTML field. */}
                  {abstractConflict.html ? (
                    <div
                      className="prose prose-sm mt-1 max-w-none rounded border border-amber-200 bg-white p-3"
                      dangerouslySetInnerHTML={{ __html: abstractConflict.html }}
                    />
                  ) : (
                    <p className="mt-1 whitespace-pre-wrap rounded border border-amber-200 bg-white p-3">{abstractConflict.text}</p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={keepUnsavedAbstract} className="rounded bg-amber-900 px-3 py-2 text-white">
                    Keep my version
                  </button>
                  <button type="button" onClick={replaceWithServerAbstract} className="rounded border border-amber-700 bg-white px-3 py-2">
                    Replace with server version
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={saveAbstract}
                disabled={savingAbstract || !abstractEditable || !hasAbstract || !abstractDirty || abstractOverLimit || Boolean(abstractConflict)}
                className="px-3 py-2 text-sm rounded bg-green-700 text-white disabled:opacity-50"
              >
                {savingAbstract ? 'Saving…' : 'Save edits'}
              </button>
              {abstractDirty && <span className="text-xs text-amber-700">Unsaved changes</span>}
              {abstractMsg && <span className="text-xs text-green-700">{abstractMsg}</span>}
              {abstractError && <span role="alert" className="text-xs text-red-700">{abstractError}</span>}
              {!abstractEditable && (
                <span className="text-xs text-gray-500">Read-only in the current status.</span>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Empty state. Pre-submit this pane used to render nothing at all, which
          made "the grantee has not responded" and "this feature does not exist"
          look identical. Say which one it is. */}
      {subTab === 'submission' && !granteeResponded && (
        <section className="space-y-1 rounded border border-dashed border-gray-300 p-4">
          <p className="text-sm text-gray-700">No submission received yet.</p>
          <p className="text-xs text-gray-500">
            {invitedLabel
              ? `The grantee was invited ${invitedLabel}${dueLabel ? `; the recorded invite date gives an estimated response date of ${dueLabel}` : ''}.`
              : 'Send the invitation from the Invitation tab to start the process.'}
          </p>
          <p className="text-xs text-gray-500">
            Their caption and image will appear here, and you will be emailed when they submit.
          </p>
        </section>
      )}

      {subTab === 'submission' && hasSubmission && (
        <section className="space-y-2">
          <h4 className="text-sm font-medium text-gray-800">Grantee submission</h4>
          {waiverAckedLabel && (
            // Labeled as the waiver acknowledgment, not "submitted": the deliverable
            // row has no submitted-date field. wmkf_waiverackedat is stamped in the
            // same submit changeset, so it is an accurate proxy — but a future
            // resubmit path could separate the two, and this label stays true if so.
            <p className="text-xs text-gray-500">Waiver acknowledged {waiverAckedLabel}</p>
          )}

          <div>
            <p className="text-xs font-medium text-gray-700">Caption</p>
            {submission.caption
              ? (submission.captionHtml ? (
                // Response-only output from the shared caption sanitizer. Raw
                // Markdown/HTML is never installed at this sink.
                <p
                  className="text-sm text-gray-900 whitespace-pre-wrap"
                  dangerouslySetInnerHTML={{ __html: submission.captionHtml }}
                />
              ) : <p className="text-sm text-gray-900 whitespace-pre-wrap">{submission.caption}</p>)
              : <p className="text-sm text-gray-500">No caption provided.</p>}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-gray-700">Image</p>
            {/* The image renders in-app through the staff-guarded proxy route.
                The SharePoint affordance below is kept, not replaced: the proxy
                can 404 on a ref shape it does not recognize or 502 when Graph is
                unavailable, and in those cases the link is the only way to see
                the file. `imageBroken` is set by the img's own onError (an event,
                never an effect) and is reset per load in loadAbstract. */}
            {submission.hasImage && !imageBroken && (
              // next/image would route private, auth-guarded bytes through the
              // optimizer and needs fixed dimensions; grantee images are
              // arbitrary-sized and must stay behind requireAppAccess, so a
              // plain <img> is the correct element here.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/workbench/grantee-deliverables/image?requestId=${encodeURIComponent(requestId)}&v=${encodeURIComponent(imageVersionTag(submission.imageRef))}`}
                alt={submission.caption || 'Grantee-submitted award image'}
                onError={() => setImageBroken(true)}
                className="max-h-64 max-w-full rounded border border-gray-200"
              />
            )}
            {submission.imageUrl ? (
              <a
                href={submission.imageUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="block text-sm text-blue-700 hover:underline"
              >
                Open image in SharePoint ↗
              </a>
            ) : submission.hasImage ? (
              <p className="text-sm text-gray-900">
                <span className="font-mono text-xs break-all">{submission.imageRef}</span>
                <span className="text-gray-500"> (path in the grantee SharePoint library)</span>
              </p>
            ) : (
              <p className="text-sm text-gray-500">No image uploaded.</p>
            )}
            {submission.hasImage && imageBroken && (
              <p className="text-xs text-gray-500">
                The image could not be loaded in the app — open it in SharePoint instead.
              </p>
            )}
          </div>

          {/* Staff replacement (S412). Revisions are agreed with the grantee over
              email rather than through a built portal transition, so this is how
              the agreed change actually reaches SharePoint and Dataverse.
              `canReplace` is computed SERVER-side from the same status rule the
              service enforces — do not re-derive it from `status` here. */}
          {submission.canReplace && (
            <div className="border-t border-gray-200 pt-3 space-y-2">
              {!replaceOpen ? (
                <button
                  type="button"
                  onClick={() => { setReplaceOpen(true); setReplaceCaption(submission.caption || ''); }}
                  className="text-sm text-blue-700 underline"
                >
                  Replace image or caption on the grantee’s behalf
                </button>
              ) : (
                <div className="space-y-2">
                  <p className="text-xs text-gray-600">
                    For a revision agreed with the grantee by email. This updates what
                    publishes; it does not change the package status or notify them.
                  </p>
                  <div className="space-y-1 text-sm">
                    <span>Caption</span>
                    <GranteeAbstractEditor
                      ariaLabel="Replacement caption"
                      value={replaceCaption}
                      htmlValue={submission.captionHtml || ''}
                      onChange={setReplaceCaption}
                      invalid={replaceCaptionOverLimit}
                      maxLength={MAX_GRANTEE_CAPTION_MARKDOWN_LENGTH}
                      toolbarLabel="Caption formatting"
                      compact
                    />
                  </div>
                  <label className="block text-sm">New image (optional)
                    <input
                      ref={replaceFileInputRef}
                      aria-label="Replacement image"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={replacing}
                      onChange={(e) => {
                        setReplaceFile(e.target.files?.[0] || null);
                        setReplaceStagedUpload(null);
                      }}
                      className="block w-full text-sm"
                    />
                  </label>
                  <p className="text-xs text-gray-500">
                    Replacing the image removes the grantee’s previous file from the
                    SharePoint folder.
                  </p>
                  {replaceUploadProgress !== null && replacing && (
                    <p role="status" className="text-sm text-gray-600">
                      Uploading image: {replaceUploadProgress}%
                    </p>
                  )}
                  {replaceError && <p role="alert" className="text-sm text-red-700">{replaceError}</p>}
                  {replaceMsg && <p className="text-sm text-green-700">{replaceMsg}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={replaceSubmission}
                      disabled={replacing || !replaceHasChange || replaceCaptionOverLimit}
                      className="px-3 py-2 text-sm rounded bg-green-700 text-white disabled:opacity-50"
                    >
                      {replacing ? 'Saving…' : 'Save replacement'}
                    </button>
                    <button
                      type="button"
                      onClick={closeReplace}
                      disabled={replacing}
                      className="px-3 py-2 text-sm rounded border border-gray-400 text-gray-800 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {subTab === 'invitation' && (
      <section className="space-y-2">
        <h4 className="text-sm font-medium text-gray-800">Invitation</h4>
        {recipientsState === 'failed' && (
          <div role="alert" className="flex items-center gap-2 text-sm text-red-700">
            Recipients could not be loaded, so the invitation cannot be sent yet.
            <button type="button" onClick={loadRecipients} className="text-xs text-blue-700 underline">Retry</button>
          </div>
        )}
        <label className="block text-sm">To (PI)
          <input aria-label="To email" value={toEmail} onChange={(e) => setToEmail(e.target.value)} className="w-full border rounded p-1" />
          {recipients?.pi?.name && <span className="text-xs text-gray-500"> {recipients.pi.name}</span>}
        </label>
        {vipContactIds !== null && recipients?.pi?.contactId && (
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              checked={vipContactIds.has(recipients.pi.contactId)}
              disabled={savingVipContactId === recipients.pi.contactId}
              onChange={(e) => toggleVipFlag(recipients.pi.contactId, e.target.checked)}
              className="h-3.5 w-3.5 rounded border-gray-300"
            />
            Always review automated emails to {recipients.pi.name || 'this PI'} before sending (future messages only)
          </label>
        )}
        <label className="block text-sm">Cc (liaison and others)
          <input aria-label="Cc email" value={ccEmail} onChange={(e) => setCcEmail(e.target.value)} className="w-full border rounded p-1" />
          {recipients?.liaison?.name && <span className="text-xs text-gray-500"> {recipients.liaison.name}</span>}
        </label>
        <p className="text-xs text-gray-500">To copy an assistant as well as the liaison, add their email after a comma (up to 10 Cc addresses).</p>
        {!ccAddressesValid && <p className="text-xs text-red-700">Enter up to 10 distinct Cc addresses, different from To, separated by commas.</p>}
        {vipContactIds !== null && recipients?.liaison?.contactId && (
          <label className="flex items-center gap-2 text-xs text-gray-600">
            <input
              type="checkbox"
              checked={vipContactIds.has(recipients.liaison.contactId)}
              disabled={savingVipContactId === recipients.liaison.contactId}
              onChange={(e) => toggleVipFlag(recipients.liaison.contactId, e.target.checked)}
              className="h-3.5 w-3.5 rounded border-gray-300"
            />
            Always review automated emails to {recipients.liaison.name || 'this liaison'} before sending (future messages only)
          </label>
        )}
        <EmailAddressSummary from={recipients?.from} to={toEmail} cc={ccEmail ? ccEmail.split(',').map((x) => x.trim()) : []} />
        <div className="space-y-1">
          <div className="flex items-center justify-between text-sm">
            <label htmlFor="grantee-invite-subject">Subject</label>
            {hasSavedSubject && (
              <Button variant="link" size="sm" type="button" onClick={resetSubjectToFoundationDefault} className="text-xs text-blue-700 underline">
                Use shared subject for this email
              </Button>
            )}
          </div>
          <input id="grantee-invite-subject" aria-label="Subject" value={subject} onChange={handleSubjectChange} className="w-full border rounded p-1" />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-gray-800">Edit before sending</span>
            <Button variant="link" size="sm"
              type="button"
              onClick={resetToFoundationDefault}
              className="text-xs text-blue-700 underline"
            >
              Use shared wording for this email
            </Button>
          </div>
          <WritingField label="Email body" value={body} onChange={handleBodyChange} rows={8} className="w-full border rounded p-2" />
        </div>
        <p className="text-xs text-gray-500">
          A secure magic-link and your saved email signature are added automatically — don’t include a signature here.
          {hasSavedBody && templateMode === 'auto' && !dirty ? ' Starting from your saved custom body (edit it in Profile Settings).' : ''}
          {hasSavedSubject ? ' Your saved subject is managed in Profile Settings; edits here apply only to this email.' : ''}
        </p>
        {emailDefaultsUnavailable && (
          <p className="text-sm text-red-700">
            Invitation email defaults are unavailable — settings read failed. Reload this page and try again before sending.
          </p>
        )}
        {emailDefaultsNotConfigured && (
          <p className="text-sm text-amber-700">
            Invitation email default not configured. Ask an admin to set the grantee invite subject and body before sending.
          </p>
        )}
        {emailDefaults.loaded && !emailDefaultsUnavailable && !emailDefaultsNotConfigured && !emailTextReady && !sendClosed && (
          <p className="text-sm text-amber-700">
            Enter a subject and body before sending.
          </p>
        )}
        {sendClosed && (
          // Say why the button is dead rather than leaving a greyed control with
          // no explanation. The invitation half of the flow is genuinely over.
          <p className="text-sm text-gray-600">
            The grantee has already returned this package, so no further invitation can be
            sent. See the Submission tab for what they sent.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm"
            type="button"
            onClick={previewEmail}
            className="px-3 py-2 text-sm rounded border border-gray-400 text-gray-800"
          >
            Preview email
          </Button>
          <Button variant="primary" size="sm"
            type="button"
            onClick={() => { setSendReceipt(null); setSendStep('confirm'); }}
            disabled={!canSend}
            className="px-3 py-2 text-sm rounded disabled:opacity-50"
          >
            {sending ? 'Sending…' : sendButtonLabel}
          </Button>
        </div>
        <p className="text-xs text-gray-500">
          {!hasAbstract
            ? 'Generate the abstract before sending. (Preview works any time.)'
            : sendClosed
              ? 'Preview opens the email in a new tab without sending.'
              : 'Preview opens the email in a new tab without sending. The first recorded invitation date starts the 14-day estimate; re-sends keep that date.'}
        </p>
      </section>
      )}

      {/* Close-out: what staff do with the package once it is back. S411 kept
          these in a shared footer on the reasoning that they apply at any stage;
          that placement is superseded by the owner's 2026-08-09 close-out design,
          which groups them as the third step of the deliverable's arc. They still
          work at any stage — the website fragment renders whichever abstract is
          current — the pane is where they belong, not a gate on when they run.
          The lifecycle ACTIONS (Staff Review / Revision Requested / Complete /
          Closed No Response) are deliberately NOT here: those are Dataverse
          writes with no writer yet, blocked on two open owner questions. */}
      {subTab === 'closeout' && (
      <section className="space-y-2">
        <h4 className="text-sm font-medium text-gray-800">Deliverable outputs</h4>
        <p className="text-xs text-gray-500">
          Website-ready HTML for this award, and the combined printable page for the whole board cycle.
        </p>
        {copyMsg && <p className="text-sm text-green-700">{copyMsg}</p>}
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" size="sm"
            type="button"
            onClick={copyWebsiteHtml}
            disabled={fetchingHtml || !requestId}
            className="px-3 py-2 text-sm rounded disabled:opacity-50"
          >
            {fetchingHtml ? 'Working…' : 'Copy website HTML'}
          </Button>
          {cycleCode ? (
            <a
              href={`/api/workbench/grantee-deliverables/cycle-export?cycleCode=${encodeURIComponent(cycleCode)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 text-sm rounded bg-gray-700 text-white no-underline"
            >
              Cycle export{cycleLabel ? ` (${cycleLabel})` : ''}
            </a>
          ) : (
            <span className="px-3 py-2 text-sm text-gray-500">
              Cycle export unavailable — no June/December board cycle on this request.
            </span>
          )}
        </div>
        {/* The two buttons above sit side by side but do NOT have the same blast
            radius, and nothing in their labels says so. Cycle export opens the
            whole cycle, including other PDs' awards — say that before it is
            clicked, not after. Deliberately not "every award in the cycle": the
            query also requires Awarded status, a project leader, and a research
            program, and a row that fails to assemble is skipped
            `[VERIFIED via cycle-export-service.js:57-61,42-44]`. */}
        <p className="text-xs text-gray-500">
          <strong>Copy website HTML</strong> covers this award only.
          {cycleCode && (
            // Only when the export is actually offered — describing the blast
            // radius of a control that is not on the page is noise.
            <>
              {' '}
              <strong>Cycle export</strong> covers the whole
              {cycleLabel ? ` ${cycleLabel}` : ''} board cycle — the awarded
              research grants in it, not just this one.
            </>
          )}
        </p>
        {websiteHtml != null && (
          <textarea
            aria-label="Website HTML"
            readOnly
            value={websiteHtml}
            rows={10}
            onFocus={(e) => e.target.select()}
            className="w-full text-xs font-mono border rounded p-2"
          />
        )}
      </section>
      )}

      {/* Send-invitation modal. The confirm step is what the button now opens —
          sending an invitation is an irreversible outbound email, and the old
          inline receipt rendered at the TOP of the pane while the button sits at
          the bottom, so the only feedback for a real send was off-screen.
          Rendered last so it overlays; the backdrop and Cancel both close the
          confirm step, but the sent step has only an explicit Done, because a
          stray backdrop click should not dismiss the record of a real send. */}
      {sendStep && (
        <EmailDialog label={sendStep === 'confirm' || sendStep === 'sending' ? 'Send invitation' : 'Invitation status'} busy={sendStep === 'sending'} onClose={() => { if (sendStep === 'confirm') setSendStep(null); }}>
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={sendStep === 'confirm' ? () => setSendStep(null) : undefined}
        >
          <div
            className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-lg bg-white p-8 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            {['sent', 'failed', 'uncertain'].includes(sendStep) ? (
              <>
                <h4 id="grantee-send-modal-title" className="text-lg font-semibold text-gray-900">Invitation status</h4>
                <EmailSendFeedback
                  status={sendReceipt?.status || (sendStep === 'sent' ? 'sent' : sendStep)}
                  message={sendReceipt?.message}
                />
                <div className="text-sm text-gray-900">
                  <p>{sendStep === 'sent' ? 'Sent to' : 'Recipient'} {recipients?.pi?.name || 'the grantee'}</p>
                  <p className="font-mono text-sm break-all text-gray-600">{toEmail}</p>
                  {ccEmail && <p className="font-mono text-sm break-all text-gray-600">cc {ccEmail}</p>}
                </div>
                {dueLabel && (
                  <p className="text-sm text-gray-600">
                    Estimated response due {dueLabel}. A reminder sends automatically at day 12
                    if they have not responded.
                  </p>
                )}
                <div className="flex justify-end">
                  <Button variant="primary" size="sm"
                    type="button"
                    onClick={() => setSendStep(null)}
                    className="px-3 py-2 text-sm rounded"
                  >
                    Done
                  </Button>
                </div>
              </>
            ) : (
              <>
                <h4 id="grantee-send-modal-title" className="text-lg font-semibold text-gray-900">
                  {alreadyInvited ? 'Re-send this invitation?' : 'Send invitation?'}
                </h4>
                {alreadyInvited && (
                  // The service keeps the ORIGINAL invite date on a re-send, so the
                  // deadline the PD sees will not move. Say so before they commit.
                  <p className="text-sm text-amber-700">
                    This grantee has already been invited. Re-sending emails them again and keeps
                    the original invitation date, so the estimated response date does not change.
                  </p>
                )}
                {recipients?.pi?.name && <p className="text-sm text-gray-700">{recipients.pi.name}</p>}
                <EmailAddressSummary from={recipients?.from} to={toEmail} cc={ccEmail ? ccEmail.split(',').map((x) => x.trim()) : []} />
                <dl className="text-sm text-gray-900 space-y-3">
                  <div>
                    <dt className="text-xs font-medium uppercase tracking-wide text-gray-500">Subject</dt>
                    <dd className="text-sm">{fillInviteSubject(subject, { title: awardTitle })}</dd>
                  </div>
                </dl>
                <p className="text-sm text-gray-500">
                  Sends a secure magic link and starts the 14-day response estimate.
                </p>
                <div className="flex justify-end gap-2">
                  <Button variant="outline" size="sm"
                    type="button"
                    onClick={() => setSendStep(null)}
                    disabled={sendStep === 'sending'}
                    className="px-3 py-2 text-sm rounded border border-gray-400 text-gray-800 disabled:opacity-50"
                  >
                    Cancel
                  </Button>
                  <Button variant="primary" size="sm"
                    type="button"
                    onClick={send}
                    disabled={sendStep === 'sending'}
                    className="px-3 py-2 text-sm rounded disabled:opacity-50"
                  >
                    {sendStep === 'sending' ? 'Sending…' : sendButtonLabel}
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
        </EmailDialog>
      )}
    </div>
  );
}
