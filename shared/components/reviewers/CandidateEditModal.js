/**
 * CandidateEditModal — edit a saved candidate's person/researcher details.
 *
 * Click a candidate's name on the Candidates tab to open this; corrects the
 * name, affiliation, email, and website. The common case is fixing an
 * email that resolved to an assistant/department address rather than the
 * reviewer themselves (so the invitation reaches the right inbox).
 *
 * PATCHes /api/reviewer-finder/my-candidates with { suggestionId, ...changed }.
 * Only changed fields are sent. These edits hit the shared person record
 * (wmkf_potentialreviewer — which since the S213 collapse carries the
 * bibliometric fields directly; the wmkf_appresearcher sidecar was dropped),
 * so they apply to EVERY proposal that references this researcher — not just
 * this request. The footer says so. Ported from the standalone Reviewer Finder.
 *
 * Props:
 *   - candidate : { suggestionId, name, affiliation, email, website, hIndex }
 *   - onClose()
 *   - onSaved()  — called after a successful PATCH so the parent can refresh
 *   - onApply(updates)  — LOCAL mode for the Find/Workbench card. Non-address
 *       edits stay in client state; exact-address verification is handled by
 *       onVerifyAddress, which durably records the verified contact on the
 *       request roster before the modal closes. No suggestionId needed.
 *   - nameEditable (default true) — set false in local mode: the Find card keys
 *       candidates by normalized name, so renaming there would desync selection/
 *       dedup. Name is shown read-only and never included in the emitted updates.
 */

import { normalizeAddress } from '../../../lib/utils/reviewer-address-trust';
import ReviewerEvidence, { suggestedPage } from './ReviewerEvidence';
import { CandidateEvaluationContext } from './CandidateEvaluationContext';
import { useState, useEffect, useRef, useContext } from 'react';
import { buildGoogleSearchUrl } from '../../../lib/utils/google-search-url';
import { requestEnvelope } from '../../utils/api-request';
import {
  priorRequestReference,
  priorRequestRows,
} from '../../utils/reviewer-prior-request-context';

// Local value helpers for the merge picker. Mirror the service's norm/isSet
// (reviewer-merge.js) so the UI's email-default and orphan detection agree with
// what the backend will actually write.
const norm = (v) => (v === null || v === undefined ? '' : String(v).trim().toLowerCase());
const isSet = (v) => {
  if (v === null || v === undefined || v === false) return false;
  if (typeof v === 'string') return v.trim() !== '';
  return true;
};

// Human labels for the picker fields (plan.fields[].field).
const FIELD_LABELS = {
  name: 'Name',
  affiliation: 'Affiliation',
  email: 'Email',
  website: 'Website',
  hIndex: 'h-index',
};
const fieldLabel = (f) => FIELD_LABELS[f] || f;
const showValue = (v) => (isSet(v) ? String(v) : '—');

// Main institution mirrors the reviewer accept-form prefill (context.js
// buildStage2aPrefill): fall back to the enrichment affiliation when the
// dedicated wmkf_maininstitution column is empty, so staff see the same value
// the reviewer will (Affiliation is wmkf_primaryaffiliation ‖ organizationname
// in the DTO). Used as BOTH the prefill and the change-comparison baseline, so
// merely opening + saving never writes the affiliation into the dedicated
// column — only a genuine staff edit persists.
const mainInstitutionFallback = (candidate) =>
  (candidate?.mainInstitution || candidate?.affiliation || '');

// Orientation-aware default for the merge field picker (S289 chunk-4 §Field-picker).
// All fields default to 'keeper'; the EMAIL field defaults to whichever side
// currently OWNS the conflict-target value (the address the staffer was setting),
// recomputed on every (re)plan incl. after Swap — so the merge realizes the
// original edit and never transplants the edited row's old email onto an
// email-owner keeper.
function defaultFieldChoices(plan, conflictValue) {
  const choices = {};
  for (const f of (plan?.fields || [])) {
    if (f.field === 'email' && conflictValue && norm(f.loser) === norm(conflictValue) && f.differs) {
      choices.email = 'loser';
    } else {
      choices[f.field] = 'keeper';
    }
  }
  return choices;
}

export default function CandidateEditModal({ candidate, onClose, onSaved, onApply, onConfirm, onVerifyAddress, onResolveAddressConflict, requireAddressVerification = false, inviteVerification = false, verificationRequestId, confirmMode = false, nameEditable = true }) {
  const evaluation = useContext(CandidateEvaluationContext);
  const [repair, setRepair] = useState(null);
  const [editDetails, setEditDetails] = useState(false);
  const [formData, setFormData] = useState({ name: '', affiliation: '', email: '', website: '', academicRank: '', primaryDepartment: '', mainInstitution: '' });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(null);
  const [errorRemediation, setErrorRemediation] = useState([]);
  // confirmMode only: the PD must tick "I've verified this is the correct person"
  // before the candidate can be added (the deliberate identity-gate override).
  const [identityConfirmed, setIdentityConfirmed] = useState(false);
  const [addressConfirmed, setAddressConfirmed] = useState(false);
  const [addressChoice, setAddressChoice] = useState(null);
  const [evidenceType, setEvidenceType] = useState('publication_corresponding_author');
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceNote, setEvidenceNote] = useState('');

  // Merge mode (S289 chunk-4). Set when a saved-candidate email edit hits a 409
  // duplicate-key conflict and we have the data to offer a record merge. Shape:
  //   { keeperId, loserId, conflictValue, plan, fieldChoices, loading, error,
  //     bothBlocked, recovery }
  // recovery: null | { kind:'orphan', address } | { kind:'empty' }
  const [merge, setMerge] = useState(null);

  // Stale-async guard: every async merge handler captures this token at dispatch
  // and bails before any setState if it changed (modal closed / candidate swapped).
  const reqToken = useRef(0);
  const guard = (token) => token === reqToken.current;

  useEffect(() => {
    // Invalidate any in-flight merge async from a previous candidate (R8).
    reqToken.current += 1;
    if (candidate) {
      setFormData({
        name: candidate.name || '',
        affiliation: candidate.affiliation || '',
        email: candidate.verificationChoices ? '' : candidate.email || '',
        website: candidate.website || '',
        academicRank: candidate.academicRank || '',
        primaryDepartment: candidate.primaryDepartment || '',
        mainInstitution: mainInstitutionFallback(candidate),
      });
      setError(null);
      setErrorRemediation([]);
      setRepair(null);
      setEditDetails(!inviteVerification && !normalizeAddress(candidate.email));
      setIdentityConfirmed(false);
      setAddressConfirmed(false);
      setAddressChoice(null);
      setEvidenceType('publication_corresponding_author');
      setEvidenceUrl('');
      setEvidenceNote('');
      setMerge(null);
    }
    // On unmount / candidate change, invalidate again so a late response can't
    // write state into a closed or repurposed modal.
    return () => { reqToken.current += 1; };
  }, [candidate, inviteVerification]);

  if (!candidate) return null;

  const addressConflict = candidate.addressConflict || (
    candidate.applicantContactMismatch === true
      && candidate.applicantKnownReviewer?.email
      && candidate.contactEnrichment?.email
      && candidate.applicantKnownReviewer.email.toLowerCase() !== candidate.contactEnrichment.email.toLowerCase()
      ? {
          storedEmail: candidate.applicantKnownReviewer.email,
          foundEmail: candidate.contactEnrichment.email,
        }
      : null
  );
  const simple = (inviteVerification || (evaluation && !!onVerifyAddress)) && !addressConflict && !nameEditable
    && (confirmMode || requireAddressVerification || formData.email.trim().toLowerCase() !== String(candidate.email || '').trim().toLowerCase());
  const page = simple ? suggestedPage(candidate) : '';
  const confirming = simple && isSaving;
  const priorRequests = priorRequestRows(
    candidate.contactEnrichment?.dataverseContactEvidence?.priorRequestContext,
  );

  const handleSubmit = async (e, attestation = null) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    setErrorRemediation([]);
    // Capture the token BEFORE the PATCH so a 409 that lands after the candidate
    // changed doesn't open merge mode for the stale candidate (Codex S290 post-impl).
    const submitToken = reqToken.current;

    try {
      if (simple && formData.website.trim() && formData.website !== candidate.website
        && (!URL.canParse(formData.website.trim()) || !/^https?:\/\//i.test(formData.website.trim()))) {
        setError('Enter a full http or https profile website or leave it blank.');
        setEditDetails(true);
        return;
      }
      const normalizedEmail = formData.email.trim();
      const emailChanged = normalizedEmail.toLowerCase() !== String(candidate.email || '').trim().toLowerCase();
      const needsAddressVerification = !!onVerifyAddress && (requireAddressVerification || emailChanged || confirmMode);
      if (simple && !attestation) {
        setError('Confirm the reviewer and email against an independent source.');
        return;
      }
      const selectedEvidence = simple ? attestation : addressConflict
        ? { evidenceType: 'staff_address_choice', evidenceUrl: null, note: null }
        : {
            evidenceType,
            evidenceUrl: evidenceUrl.trim() || null,
            note: evidenceNote.trim() || null,
          };
      if (needsAddressVerification) {
        if (!normalizedEmail) {
          setError('An email address is required before it can be verified.');
          return;
        }
        if (addressConflict && !addressChoice) {
          setError('Choose whether to keep the stored address or replace it with the newly found address.');
          return;
        }
        if (!simple && !addressConflict && !addressConfirmed) {
          setError('Confirm that this is the correct person and exact address.');
          return;
        }
        if (
          !simple && !addressConflict
          && (evidenceType === 'publication_corresponding_author' || evidenceType === 'institution_page')
          && !evidenceUrl.trim()
        ) {
          setError('Paste the publication or institution page you used to verify the address.');
          return;
        }
        if (!simple && !addressConflict && evidenceType === 'other' && !evidenceNote.trim()) {
          setError('Briefly describe the evidence used to verify the address.');
          return;
        }
      }
      // CONFIRM mode: always send email/website/affiliation as the PD-confirmed
      // contact — even an unchanged field is an explicit "use this". The parent
      // must await the authenticated server attestation before stamping local UI.
      if (confirmMode) {
        if (!simple && !identityConfirmed) {
          setError('Tick the confirmation box to add this reviewer.');
          return;
        }
        if (!formData.email.trim()) {
          setError('An email is required to add and invite this reviewer.');
          return;
        }
        const confirmed = await onConfirm({
          email: normalizedEmail,
          website: formData.website.trim(),
          affiliation: formData.affiliation.trim(),
        }, selectedEvidence);
        if (confirmed === false) {
          setError('This request reloaded while you were reviewing it. Re-check the current reviewer card before saving.');
          return;
        }
        onClose();
        return;
      }

      // Send only changed fields. Name is omitted entirely when not editable
      // (local mode): the Find card is keyed by normalized name, so a rename
      // there would desync selection/dedup.
      const updates = {};
      if (nameEditable && formData.name !== (candidate.name || '')) updates.name = formData.name;
      if (formData.affiliation !== (candidate.affiliation || '')) updates.affiliation = formData.affiliation;
      if (formData.email !== (candidate.email || '')) updates.email = formData.email;
      if (
        updates.email !== undefined
        && !String(updates.email).trim()
        && candidate.email
      ) {
        updates.emailClear = {
          expectedEmail: candidate.email,
          expectedEmailSource: candidate.emailSource || null,
          expectedEtag: candidate.personEtag || null,
          reason: 'staff_removed_incorrect_address',
        };
      }
      if (formData.website !== (candidate.website || '')) updates.website = formData.website;
      // S308 board-writeup identity (saved-candidate edit only — hidden in local/confirm
      // modes, so these never differ there). Only changed fields are sent.
      if (formData.academicRank !== (candidate.academicRank || '')) updates.academicRank = formData.academicRank;
      if (formData.primaryDepartment !== (candidate.primaryDepartment || '')) updates.primaryDepartment = formData.primaryDepartment;
      if (formData.mainInstitution !== mainInstitutionFallback(candidate)) updates.mainInstitution = formData.mainInstitution;

      if (Object.keys(updates).length === 0 && !needsAddressVerification) {
        onClose();
        return;
      }

      // FIND mode: the parent owns persistence to the request roster. Address
      // verification uses the stronger authenticated evidence endpoint; ordinary
      // website/affiliation edits still await a durable roster acknowledgement
      // before the modal closes.
      if (onApply) {
        if (needsAddressVerification) {
          const verified = await onVerifyAddress(
            { ...updates, email: normalizedEmail },
            selectedEvidence,
          );
          if (verified === false) {
            setError('This request reloaded while you were reviewing it. Re-check the current reviewer card before saving.');
            return;
          }
        } else {
          await onApply(updates);
        }
        onClose();
        return;
      }

      const { ok, status, data } = await requestEnvelope('/api/reviewer-finder/my-candidates', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ suggestionId: candidate.suggestionId, ...updates }),
        tolerantBody: true,
      });

      if (!ok) {
        setErrorRemediation(Array.isArray(data.remediation) ? data.remediation : []);
        // Duplicate-key 409 on a saved-candidate email edit → offer a record merge
        // (S289 chunk-4). Only in the saved-Candidates path: we need the edited
        // record's person id, and the local Find-card (onApply) / confirm paths
        // return before this PATCH so can never reach here — the guard is belt-and-
        // suspenders. `conflictingRecordId` is the OTHER person row owning the email.
        if (
          status === 409 &&
          data.conflictingRecordId &&
          candidate.potentialReviewerId &&
          !onApply &&
          !confirmMode
        ) {
          await enterMergeMode(data, submitToken);
          return;
        }
        // Prefer the human-readable `message` (set for translated errors like
        // duplicate-key 409s); fall back to the machine code or a generic line.
        throw new Error(`${data.partialSuccess ? 'Other changes were saved. ' : ''}${data.message || data.error || 'Failed to update candidate'}`);
      }

      if (onSaved) await onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSaving(false);
    }
  };

  // ───────── Merge mode (S289 chunk-4) ─────────

  // POST {keeperId, loserId} → read-only plan. Used for the initial plan, Swap
  // re-plans, and the post-confirm recovery re-read. Stale-guarded.
  const fetchPlan = async (keeperId, loserId, token) => {
    const { ok, status, data } = await requestEnvelope('/api/reviewer-finder/merge-candidates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keeperId, loserId }),
      tolerantBody: true,
    });
    return { ok, status, data, token };
  };

  // Load (or re-load, e.g. after Swap) the plan into merge state.
  const loadPlan = async (keeperId, loserId, conflictValue) => {
    const token = reqToken.current;
    setMerge((m) => ({ ...(m || {}), keeperId, loserId, conflictValue, loading: true, error: null, recovery: null, bothBlocked: m?.bothBlocked }));
    try {
      const { ok, data } = await fetchPlan(keeperId, loserId, token);
      if (!guard(token)) return;
      if (!ok || !data.plan) {
        setMerge((m) => ({ ...m, loading: false, error: data.error || 'Could not load the merge plan.' }));
        return;
      }
      setMerge((m) => ({
        ...m,
        keeperId,
        loserId,
        conflictValue,
        plan: data.plan,
        fieldChoices: defaultFieldChoices(data.plan, conflictValue),
        loading: false,
        error: null,
      }));
    } catch (err) {
      if (!guard(token)) return;
      setMerge((m) => ({ ...m, loading: false, error: err.message }));
    }
  };

  // Entry point from the 409 handler. keeper defaults to the EDITED record (the row
  // the staffer just curated), loser = the email owner (conflictingRecordId).
  const enterMergeMode = async (data, token) => {
    // Bail if the PATCH 409 landed after the candidate changed (stale-async).
    if (token !== undefined && !guard(token)) return;
    const keeperId = candidate.potentialReviewerId;
    const loserId = data.conflictingRecordId;
    const conflictValue = data.value || null;
    // Carry the route's partial-save report (the conflict-safe fields the server
    // already committed) into merge state so MergeMode can reassure the staffer and
    // so a cancel refreshes the list to show them (R: don't leave a stale card).
    setMerge({
      keeperId, loserId, conflictValue, plan: null, fieldChoices: {}, loading: true,
      error: null, recovery: null, bothBlocked: false,
      partialSuccess: !!data.partialSuccess,
      savedFields: Array.isArray(data.savedFields) ? data.savedFields : [],
    });
    await loadPlan(keeperId, loserId, conflictValue);
  };

  // Swap which record is kept and re-plan (re-derives the orientation-aware email
  // default). Tracks whether BOTH orientations are blocked so the UI can stop
  // implying Swap will help.
  const swapKeeper = async () => {
    const token = reqToken.current;
    const wasBlocked = !!merge?.plan?.blocked;
    await loadPlan(merge.loserId, merge.keeperId, merge.conflictValue);
    if (!guard(token)) return;
    setMerge((m) => (m ? { ...m, bothBlocked: wasBlocked ? !!m.plan?.blocked : false } : m));
  };

  const setFieldChoice = (field, pick) => {
    setMerge((m) => (m ? { ...m, fieldChoices: { ...m.fieldChoices, [field]: pick } } : m));
  };

  // After a confirm, re-plan to detect the FINAL-2 email tear by its true signature.
  // after500=true  → the conflict-target address is owned by NEITHER side ⇒ the
  //                  clear-loser/set-keeper move tore: {kind:'orphan', address}.
  //                  Still owned ⇒ null (transient, safe to retry). If the re-plan
  //                  ITSELF failed we can't confirm the email is safe, so return
  //                  {kind:'unknown'} — NOT null — to block a silent retry that
  //                  could deactivate the loser and orphan the address
  //                  (Codex S290 post-impl Q1).
  // after500=false → benign post-success check: surviving keeper has no email ⇒
  //                  {kind:'empty'}. A re-plan failure here is harmless (the merge
  //                  already succeeded) ⇒ null.
  const detectRecovery = async (keeperId, loserId, conflictValue, token, after500) => {
    let plan = null;
    try {
      const { ok, data } = await fetchPlan(keeperId, loserId, token);
      if (!guard(token)) return null;
      if (ok && data.plan) plan = data.plan;
    } catch {
      plan = null;
    }
    if (!guard(token)) return null;
    if (after500) {
      if (!conflictValue) return plan ? null : { kind: 'unknown' };
      if (!plan) return { kind: 'unknown' };
      const stillOwned = norm(plan.keeper.email) === norm(conflictValue) || norm(plan.loser.email) === norm(conflictValue);
      return stillOwned ? null : { kind: 'orphan', address: conflictValue };
    }
    if (!plan) return null;
    return isSet(plan.keeper.email) ? null : { kind: 'empty' };
  };

  const confirmMerge = async () => {
    const token = reqToken.current;
    const { keeperId, loserId, conflictValue, fieldChoices } = merge;
    setMerge((m) => ({ ...m, loading: true, error: null }));
    try {
      const { ok, status, data } = await requestEnvelope('/api/reviewer-finder/merge-candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keeperId, loserId, fieldChoices, confirm: true }),
        tolerantBody: true,
      });
      if (!guard(token)) return;

      if (ok) {
        const recovery = await detectRecovery(keeperId, loserId, conflictValue, token, false);
        if (!guard(token)) return;
        if (recovery) {
          setMerge((m) => ({ ...m, loading: false, recovery }));
          return;
        }
        if (onSaved) await onSaved();
        onClose();
        return;
      }

      if (status === 409) {
        if (data.code === 'merge_retryable_replan') {
          await loadPlan(keeperId, loserId, conflictValue);
          if (!guard(token)) return;
          setMerge((m) => ({
            ...m,
            loading: false,
            error: 'The records changed while merging. Review the updated plan and try again.',
            recovery: null,
          }));
          return;
        }
        // Became blocked between plan and confirm — re-plan to show accurate reasons.
        await loadPlan(keeperId, loserId, conflictValue);
        return;
      }
      if (status === 400) {
        // Validation (e.g. loser already inactive / already merged): not retryable.
        setMerge((m) => ({ ...m, loading: false, error: data.error || 'This merge is no longer valid. Refresh the list and try again.', staleValidation: true }));
        return;
      }
      // 500 — may be the email tear. Detect the orphan signature.
      const recovery = await detectRecovery(keeperId, loserId, conflictValue, token, true);
      if (!guard(token)) return;
      if (recovery) {
        setMerge((m) => ({ ...m, loading: false, recovery }));
        return;
      }
      setMerge((m) => ({ ...m, loading: false, error: `${data.error ? `${data.error}. ` : ''}The merge didn’t complete — you can try again.` }));
    } catch (err) {
      if (!guard(token)) return;
      setMerge((m) => ({ ...m, loading: false, error: err.message }));
    }
  };

  // Always refresh the list before closing out of a recovery/stale state so a
  // partial tear can't leave a stale candidate row visible (Codex S290 post-impl Q4).
  const refreshAndClose = async () => {
    if (onSaved) await onSaved();
    onClose();
  };

  if (merge) {
    return (
      <MergeMode
        merge={merge}
        onSwap={swapKeeper}
        onSetField={setFieldChoice}
        onConfirm={confirmMerge}
        // After a partial-success 409 the server already saved the non-email fields,
        // so any cancel/close must refresh the list (not just clear edit state) or
        // the card shows stale values (Codex review: cancel-from-partial-merge).
        onCancel={merge.partialSuccess ? refreshAndClose : onClose}
        onRefreshClose={refreshAndClose}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50" onClick={confirming ? undefined : onClose}>
      <div className="bg-white rounded-lg shadow-xl max-w-md w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <h3 className={simple ? "text-lg font-semibold text-gray-900" : "font-semibold text-gray-900"}>
            {simple ? 'Confirm reviewer and email' : addressConflict
              ? (confirmMode ? 'Confirm reviewer & choose email' : 'Review email choice')
              : (confirmMode ? 'Confirm reviewer & correct contact' : 'Edit candidate')}
          </h3>
          <button type="button" disabled={confirming} onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close">✕</button>
        </div>

        {simple ? (
          <div className="space-y-4 p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 break-words">
                <p className="font-semibold">{candidate.name}</p>
                {!editDetails && (
                  <div className="text-sm text-gray-700">
                    <p>{formData.affiliation}</p>
                    {!candidate.verificationChoices && <p className="break-all">{formData.email}</p>}
                  </div>
                )}
              </div>
              <button type="button" className="shrink-0 text-sm text-blue-800 underline" disabled={confirming}
                aria-expanded={editDetails} onClick={() => setEditDetails(!editDetails)}>
                {editDetails ? 'Hide details' : 'Edit details'}
              </button>
            </div>
            {inviteVerification && candidate.verificationChoices ? (
              <fieldset disabled={confirming} className="space-y-2 text-sm">
                <legend className="font-medium">Which email did you verify?</legend>
                {candidate.verificationChoices.map((email, index) => (
                  <label key={email} className="flex items-start gap-2 break-all">
                    <input type="radio" name="verified-email" checked={formData.email === email}
                      onChange={() => setFormData({ ...formData, email })} />
                    <span>{index ? 'Found' : 'Stored'} · {email}</span>
                  </label>
                ))}
              </fieldset>
            ) : inviteVerification && (!candidate.email || editDetails) && (
              <label className="block text-sm">Email
                <input type="email" disabled={confirming} className="mt-1 w-full rounded border p-2" value={formData.email}
                  onChange={e => setFormData({ ...formData, email: e.target.value })} />
              </label>
            )}
            {editDetails && (
              <fieldset disabled={confirming} className="space-y-2 text-sm">
                <label className="block">Affiliation
                  <input className="mt-1 w-full rounded border p-2" value={formData.affiliation}
                    onChange={e => setFormData({ ...formData, affiliation: e.target.value })} />
                </label>
                {!inviteVerification && <label className="block">Email
                  <input type="email" className="mt-1 w-full rounded border p-2" value={formData.email}
                    onChange={e => setFormData({ ...formData, email: e.target.value })} />
                </label>}
                {!inviteVerification && <label className="block">Profile website (optional)
                  <input type="url" className="mt-1 w-full rounded border p-2" value={formData.website}
                    onChange={e => setFormData({ ...formData, website: e.target.value })} />
                </label>}
                {!inviteVerification && <p>Changing the profile does not change the evidence link.</p>}
                <a className="text-blue-800 underline" target="_blank" rel="noopener noreferrer"
                  href={buildGoogleSearchUrl(candidate.name, formData.affiliation)}>Search Google ↗</a>
              </fieldset>
            )}
            {inviteVerification && candidate.verificationChoices && verificationRequestId && (
              <div className="text-sm">
                {repair?.message ? <p role="status">{repair.message}</p> : (
                  <button type="button" className="text-blue-800 underline" disabled={confirming || repair?.busy}
                    onClick={async () => {
                      setRepair({ busy: true });
                      try {
                        const { ok, data } = await requestEnvelope('/api/workbench/reviewer-address-trust', {
                          method: 'POST', tolerantBody: true,
                          body: { requestId: verificationRequestId, suggestionId: candidate.suggestionId,
                            action: 'create_repair_request', code: 'address_conflict_pending' },
                        });
                        if (!ok || !data?.success) throw new Error(data?.message || 'Could not create a repair request.');
                        setRepair({ message: data.message || 'Repair requested.' });
                      } catch (err) {
                        setRepair(null);
                        setError(err.message);
                      }
                    }}>Neither address is correct — request repair</button>
                )}
              </div>
            )}
            <ReviewerEvidence key={JSON.stringify([candidate.candidateKey, candidate.name, candidate.email, page])}
              name={candidate.name} email={formData.email.trim()} page={page}
              paper={candidate.contactEnrichment?.emailEvidence?.publications?.[0]?.url}
              disabled={confirming || !!repair} busy={confirming} onVerify={handleSubmit} onClose={onClose} />
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          </div>
        ) : (
        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {(() => {
            const googleSearchUrl = buildGoogleSearchUrl(candidate.name, formData.affiliation);
            return googleSearchUrl ? (
              <a
                href={googleSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-blue-600 hover:text-blue-800 inline-flex items-center gap-1"
                title="Search Google for this name and institution"
              >
                Search Google ↗
              </a>
            ) : null;
          })()}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Name</label>
            <input
              type="text"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              className={`w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500 ${nameEditable ? '' : 'bg-gray-100 text-gray-500 cursor-not-allowed'}`}
              required
              readOnly={!nameEditable}
              title={nameEditable ? undefined : 'Name is locked here — rename from the saved Candidates tab if needed'}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Affiliation</label>
            <input
              type="text"
              value={formData.affiliation}
              onChange={(e) => setFormData({ ...formData, affiliation: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Email</label>
            <input
              type="email"
              value={formData.email}
              onChange={(e) => {
                if (evaluation && onVerifyAddress && !nameEditable) setEditDetails(true);
                setFormData({ ...formData, email: e.target.value });
              }}
              className={`w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500 ${addressConflict ? 'bg-gray-100 text-gray-700' : ''}`}
              placeholder="researcher@university.edu"
              readOnly={!!addressConflict}
            />
            <p className="text-xs text-gray-400 mt-1">Correct this if the listed address belongs to an assistant or department.</p>
          </div>

          {addressConflict && priorRequests.length > 0 && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">
              <p className="font-medium">Already in AkoyaGO</p>
              {priorRequests.length === 1 ? (
                <p className="mt-1">
                  AkoyaGO previously listed this person on {priorRequestReference(priorRequests[0], { includeTitle: false })}.
                </p>
              ) : (
                <>
                  <p className="mt-1">AkoyaGO previously listed this person on these requests:</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {priorRequests.map((request) => (
                      <li key={request.requestId}>{priorRequestReference(request)}</li>
                    ))}
                  </ul>
                </>
              )}
              <p className="mt-1.5">
                That may help you recognize the person, but it does not establish which email is current.
              </p>
            </div>
          )}

          {addressConflict && (
            <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-900">
              <p className="font-medium">
                {candidate.name || 'This person'} is already in AkoyaGO with a different email address. Which address should be used?
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAddressChoice('keep_stored');
                    setFormData((data) => ({ ...data, email: addressConflict.storedEmail }));
                  }}
                  aria-pressed={addressChoice === 'keep_stored'}
                  className={`rounded border px-2 py-1 font-mono ${addressChoice === 'keep_stored' ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-red-300 bg-white'}`}
                >
                  Keep {addressConflict.storedEmail}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddressChoice('use_found');
                    setFormData((data) => ({ ...data, email: addressConflict.foundEmail }));
                  }}
                  aria-pressed={addressChoice === 'use_found'}
                  className={`rounded border px-2 py-1 font-mono ${addressChoice === 'use_found' ? 'border-blue-600 bg-blue-50 text-blue-900' : 'border-red-300 bg-white'}`}
                >
                  Replace with {addressConflict.foundEmail}
                </button>
              </div>
              <p className="mt-2">
                This updates the shared person record, so the selected address will also be used for this reviewer on future requests.
              </p>
              <p className="mt-1">If neither address is right, cancel and investigate the person record in AkoyaGO.</p>
            </div>
          )}

          {!addressConflict && !!onVerifyAddress && (requireAddressVerification || confirmMode || formData.email.trim().toLowerCase() !== String(candidate.email || '').trim().toLowerCase()) && (
            <div className="space-y-3 rounded-md bg-blue-50 border border-blue-200 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-blue-900">Email address</p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={addressConfirmed}
                  onChange={(e) => setAddressConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600"
                />
                <span className="text-xs text-blue-900">
                  {formData.email.trim() || 'The address above'} belongs to this person — I checked the evidence below.
                </span>
              </label>
              <div>
                <label className="block text-xs font-medium text-blue-900 mb-1">Evidence checked</label>
                <select
                  value={evidenceType}
                  onChange={(e) => setEvidenceType(e.target.value)}
                  className="w-full px-2 py-1.5 text-sm border border-blue-200 rounded-md bg-white"
                >
                  <option value="publication_corresponding_author">Corresponding-author publication</option>
                  <option value="institution_page">Institution or lab page</option>
                  <option value="direct_correspondence">Direct correspondence</option>
                  <option value="other">Other evidence</option>
                </select>
              </div>
              {(evidenceType === 'publication_corresponding_author' || evidenceType === 'institution_page') && (
                <div>
                  <label className="block text-xs font-medium text-blue-900 mb-1">Evidence link</label>
                  <input
                    type="url"
                    value={evidenceUrl}
                    onChange={(e) => setEvidenceUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full px-2 py-1.5 text-sm border border-blue-200 rounded-md"
                  />
                  <p className="mt-1 text-[11px] text-blue-700">The page you checked — kept as a record of this verification.</p>
                  {!evidenceUrl.trim() && !!formData.website.trim() && (
                    <button
                      type="button"
                      onClick={() => setEvidenceUrl(formData.website.trim())}
                      className="mt-1 text-[11px] font-medium text-blue-700 underline hover:text-blue-900"
                    >
                      Use the Website URL below
                    </button>
                  )}
                </div>
              )}
              {(evidenceType === 'direct_correspondence' || evidenceType === 'other') && (
                <div>
                  <label className="block text-xs font-medium text-blue-900 mb-1">Note {evidenceType === 'other' ? '(required)' : '(optional)'}</label>
                  <textarea
                    value={evidenceNote}
                    onChange={(e) => setEvidenceNote(e.target.value)}
                    rows={2}
                    className="w-full px-2 py-1.5 text-sm border border-blue-200 rounded-md"
                    placeholder="What did you check?"
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Website</label>
            <input
              type="url"
              value={formData.website}
              onChange={(e) => setFormData({ ...formData, website: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
              placeholder="https://..."
            />
            <p className="mt-1 text-xs text-gray-500">Shown on the reviewer’s card.</p>
            {!formData.website.trim() && !!evidenceUrl.trim() && (
              <button
                type="button"
                onClick={() => setFormData({ ...formData, website: evidenceUrl.trim() })}
                className="mt-1 text-xs font-medium text-blue-600 underline hover:text-blue-800"
              >
                Same as the evidence link above
              </button>
            )}
          </div>

          {/* Board-writeup identity (S308) — only on the saved-candidate edit (not
              the pre-save Find card / confirm flow). These are the reviewer-confirmed
              values captured at accept; staff can correct them here. */}
          {!confirmMode && !onApply && (
            <div className="space-y-4 rounded-md bg-gray-50 border border-gray-200 p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-gray-500">Board-writeup identity</p>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Academic rank</label>
                <input
                  type="text"
                  value={formData.academicRank}
                  onChange={(e) => setFormData({ ...formData, academicRank: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
                  placeholder="e.g., Professor, Investigator, Group Leader"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Primary department</label>
                <input
                  type="text"
                  value={formData.primaryDepartment}
                  onChange={(e) => setFormData({ ...formData, primaryDepartment: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
                  placeholder="e.g., Department of Chemistry"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Main institution</label>
                <input
                  type="text"
                  value={formData.mainInstitution}
                  onChange={(e) => setFormData({ ...formData, mainInstitution: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
                  placeholder="e.g., Stanford University"
                />
              </div>
            </div>
          )}

          {confirmMode && (
            <div className="space-y-2 rounded-md bg-amber-50 border border-amber-200 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-amber-900">Right person?</p>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={identityConfirmed}
                  onChange={(e) => setIdentityConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-gray-300 text-blue-600"
                />
                <span className="text-xs text-amber-800">
                  This is the person I intend to add.
                </span>
              </label>
              <p className="text-[11px] text-amber-700">
                The profile data found automatically under this name — ORCID, citation counts —
                wasn’t verified as theirs, so it won’t be saved with them.
              </p>
            </div>
          )}

          {!confirmMode && (
            <p className="text-xs text-gray-500">
              {onApply
                ? 'A manually entered email/website is marked unverified — a quick check is required before any invitation is sent. Once verified, contact is recorded with this request.'
                : 'Changes apply to this researcher across all proposals that reference them.'}
            </p>
          )}

          {error && <p className="text-sm text-red-600">{error}</p>}
          {error && onResolveAddressConflict && errorRemediation.some((item) => item?.action === 'resolve_address_conflict') && (
            <button
              type="button"
              onClick={onResolveAddressConflict}
              className="rounded border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-100"
            >
              Open invitation preview to resolve address
            </button>
          )}
          {error && onSaved && errorRemediation.some((item) => item?.action === 'reload_candidate') && (
            <button
              type="button"
              onClick={async () => { await onSaved(); onClose(); }}
              className="rounded border border-red-300 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-800 hover:bg-red-100"
            >
              Reload reviewer
            </button>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200">
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving || (confirmMode && !identityConfirmed)}
              className="px-4 py-2 text-sm font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-800 disabled:opacity-50"
            >
              {confirmMode ? 'Add to candidates' : (isSaving ? 'Saving…' : 'Save changes')}
            </button>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}

// ───────── Merge mode view (S289 chunk-4) ─────────
// Presentational: all state + handlers live in CandidateEditModal. Renders the
// merge plan (keeper/loser + field picker), the blocked explainer, and the
// half-done-email recovery prompt.

// Module-level (not redefined per render) so React keeps a stable identity.
function MergeShell({ onCancel, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50" onClick={onCancel}>
      <div className="bg-white rounded-lg shadow-xl max-w-lg w-full mx-4 max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 py-3 border-b">
          <h3 className="font-semibold text-gray-900">Merge duplicate reviewer records</h3>
          <button type="button" onClick={onCancel} className="text-gray-400 hover:text-gray-600" aria-label="Close">✕</button>
        </div>
        <div className="p-4 space-y-4">{children}</div>
      </div>
    </div>
  );
}

function MergeRecordLine({ label, rec, tone }) {
  return (
    <div className={`rounded-md border p-2 ${tone}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="text-sm font-medium text-gray-900 truncate">{showValue(rec.name)}</p>
      <p className="text-xs text-gray-600 truncate">{showValue(rec.email)}</p>
      {norm(rec.identityStatus) === 'confirmed' && (
        <span className="inline-flex items-center mt-1 px-1.5 py-0.5 rounded text-[11px] font-medium bg-emerald-100 text-emerald-700">verified identity</span>
      )}
    </div>
  );
}

function MergeMode({ merge, onSwap, onSetField, onConfirm, onCancel, onRefreshClose }) {
  const { plan, fieldChoices, loading, error, recovery, bothBlocked, staleValidation, partialSuccess, savedFields = [] } = merge;

  // ── Half-done email recovery (FINAL-2 / Option B) ──
  // Dismissing via the overlay/X routes through onRefreshClose (not onCancel) so a
  // partial tear always refreshes the list on the way out (Codex S290 post-impl Q4).
  if (recovery) {
    return (
      <MergeShell onCancel={onRefreshClose}>
        <div className="rounded-md bg-amber-50 border border-amber-200 p-3 text-sm text-amber-900 space-y-2">
          {recovery.kind === 'orphan' ? (
            <>
              <p className="font-medium">This email address needs to be re-entered:</p>
              <p className="font-mono text-amber-800">{recovery.address}</p>
              <p>
                It was removed during a failed merge and is no longer saved on either record. Open this
                reviewer from the Candidates list and re-enter their email. The other duplicate record was
                not removed.
              </p>
            </>
          ) : recovery.kind === 'unknown' ? (
            <p>
              The merge didn’t complete and the record state couldn’t be verified. Don’t retry from here —
              reopen this reviewer from the Candidates list and check their email is still set before trying
              again.
            </p>
          ) : (
            <p>
              The merge completed, but the surviving record has no email. Open it from the Candidates list to
              add one before inviting.
            </p>
          )}
        </div>
        <div className="flex justify-end">
          <button type="button" onClick={onRefreshClose} className="px-4 py-2 text-sm font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-800">
            Refresh and close
          </button>
        </div>
      </MergeShell>
    );
  }

  // ── Loading the initial plan ──
  if (!plan) {
    return (
      <MergeShell onCancel={onCancel}>
        {error ? (
          <>
            <p className="text-sm text-red-600">{error}</p>
            <div className="flex justify-end">
              <button type="button" onClick={onCancel} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200">Close</button>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-3 text-sm text-gray-600">
            <div className="w-5 h-5 border-2 border-gray-200 border-t-gray-600 rounded-full animate-spin" />
            Loading merge plan…
          </div>
        )}
      </MergeShell>
    );
  }

  const { keeper, loser } = plan;

  return (
    <MergeShell onCancel={onCancel}>
      <p className="text-sm text-gray-600">
        Two reviewer records appear to be the same person. Choose which one to keep; the other is removed and
        its proposals are re-linked to the kept record.
      </p>

      {partialSuccess && savedFields.length > 0 && (
        <div className="rounded-md bg-emerald-50 border border-emerald-200 p-2 text-xs text-emerald-800">
          Saved: {savedFields.map(fieldLabel).join(', ')}. Only the email still needs resolving — your other
          edits are already on this record.
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <MergeRecordLine label="Kept" rec={keeper} tone="border-blue-200 bg-blue-50" />
        <MergeRecordLine label="Removed" rec={loser} tone="border-gray-200 bg-gray-50" />
      </div>
      <div>
        <button
          type="button"
          onClick={onSwap}
          disabled={loading}
          className="text-sm text-blue-600 underline hover:text-blue-800 disabled:opacity-50"
        >
          Swap — keep {showValue(loser.name)} instead
        </button>
      </div>

      {plan.blocked ? (
        <div className="rounded-md bg-red-50 border border-red-200 p-3 space-y-2">
          <p className="text-sm font-medium text-red-800">This merge can’t proceed as set up:</p>
          <ul className="list-disc list-inside text-sm text-red-700 space-y-1">
            {(plan.reasons || []).map((r, i) => <li key={r.code || i}>{r.detail}</li>)}
          </ul>
          {bothBlocked && (
            <p className="text-xs text-red-700">
              Neither record can be discarded automatically. These duplicates need to be resolved in CRM
              (e.g. by Connor) rather than here.
            </p>
          )}
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-700">For each detail, choose the value the kept record should have:</p>
            {plan.fields.map((f) => (
              <div key={f.field} className="text-sm">
                <p className="text-xs font-medium text-gray-600">{fieldLabel(f.field)}</p>
                {f.differs ? (
                  <div className="flex flex-col gap-1 mt-0.5">
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`merge-${f.field}`}
                        checked={(fieldChoices[f.field] || 'keeper') === 'keeper'}
                        onChange={() => onSetField(f.field, 'keeper')}
                      />
                      <span className="text-gray-900">{showValue(f.keeper)} <span className="text-xs text-gray-400">(kept record)</span></span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name={`merge-${f.field}`}
                        checked={fieldChoices[f.field] === 'loser'}
                        onChange={() => onSetField(f.field, 'loser')}
                      />
                      <span className="text-gray-900">{showValue(f.loser)} <span className="text-xs text-gray-400">(removed record)</span></span>
                    </label>
                  </div>
                ) : (
                  <p className="text-gray-700">{showValue(f.keeper)} <span className="text-xs text-gray-400">(same on both)</span></p>
                )}
              </div>
            ))}
          </div>

          <p className="text-xs text-gray-500">
            {plan.repointCount} proposal{plan.repointCount === 1 ? '' : 's'} re-linked
            {plan.collisionCount > 0 && `, ${plan.collisionCount} duplicate entr${plan.collisionCount === 1 ? 'y' : 'ies'} removed`}
            . The removed record is deactivated.
          </p>
        </>
      )}

      {error && <p className="text-sm text-red-600">{error}</p>}

      <div className="flex justify-end gap-2 pt-1">
        {staleValidation ? (
          <button type="button" onClick={onRefreshClose} className="px-4 py-2 text-sm font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-800">
            Refresh and close
          </button>
        ) : (
          <>
            <button type="button" onClick={onCancel} className="px-4 py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-lg hover:bg-gray-200">
              Cancel
            </button>
            {!plan.blocked && (
              <button
                type="button"
                onClick={onConfirm}
                disabled={loading}
                className="px-4 py-2 text-sm font-medium text-white bg-gray-900 rounded-lg hover:bg-gray-800 disabled:opacity-50"
              >
                {loading ? 'Merging…' : 'Merge records'}
              </button>
            )}
          </>
        )}
      </div>
    </MergeShell>
  );
}
