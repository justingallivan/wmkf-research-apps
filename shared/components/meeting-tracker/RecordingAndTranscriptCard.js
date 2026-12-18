import { FocusTextarea } from '../EditorFocus';
import PresentationApprovalPanel from './PresentationApprovalPanel';
import PreparationPanel from './PreparationPanel';
import FragmentReviewWarnings from './FragmentReviewWarnings';
import { resolveDiscussionAttribution } from '../../../lib/services/meeting-tracker-transcription/presentation-boundary';
/** Site Visit "Recording and transcript" card: recording, transcript upload/generation, speaker names, board link. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiRequestError, requestEnvelope, requestJson } from '../../utils/api-request';
import {
  GRAPH_UPLOAD_DEFAULT_CHUNK_BYTES,
  fingerprintGraphBrowserUploadFile,
  nextExpectedStart,
  uploadBrowserDirectGraphFile,
  withGraphBrowserUploadLock,
} from '../../utils/graph-browser-upload';
import { normalizeZoomPaste } from '../../../lib/services/post-presentation-materials/material-model';
import { REQUEST_DOCUMENT_ARTIFACT_TYPE } from '../../config/requestDocument';
import { PAIRED_SUMMARY_ACKNOWLEDGMENT, SUMMARY_TEXT_MAX_CHARS } from '../../config/transcriptSummary';
import { Button } from '../Layout';
import ArtifactRow from './ArtifactRow';
import ManualVideoPairPanel from './ManualVideoPairPanel';
import PresentationVideoPlayer from '../PresentationVideoPlayer';
import OverflowMenu from '../workbench/OverflowMenu';
import { formatTranscriptTurnTime, getTranscriptSpeakers, groupTranscriptByTurn } from '../../../lib/services/transcription-pilot/transcript-format';
import { MAX_TRANSCRIPTION_BYTES as MAX_AUDIO_BYTES, MAX_TRANSCRIPTION_MIB } from '../../../lib/services/transcription-pilot/limits';
import { staffReaderHref } from '../../utils/staff-reader';
import { BLOCKING_STATUSES, PUBLISHED_FOR_JOB, isCancelledRun, isNewerMeetingTranscriptPending } from '../../utils/meeting-transcript-pending';

const MP4_MAX_BYTES = 2_000_000_000;
const TRANSCRIPT_MAX_BYTES = 25 * 1024 * 1024;
const TRANSCRIPT_CONTENT_TYPES = Object.freeze({
  vtt: 'text/vtt',
  txt: 'text/plain',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
});
const PERMANENT_TRANSCRIPT_CODES = new Set([
  'empty_file', 'file_too_large', 'extension_not_allowed', 'content_type_mismatch',
  'vtt_header_invalid', 'transcript_text_invalid', 'signature_mismatch', 'post_presentation_content_mismatch',
  'post_presentation_candidate_mismatch', 'post_presentation_replay_mismatch',
  'post_presentation_generation_ambiguous', 'staged_upload_mismatch',
  'staging_publicly_readable', 'staging_expired', 'staging_not_found',
  'staging_rejected', 'filename_required', 'invalid_size',
  'scan_infected', 'transcript_text_invalid',
]);
const FINALIZE_RETRY_DELAYS_MS = [750, 2_000];
const STATUS_CHECK_TIMEOUT_MS = 75_000;

function formatBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GiB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${bytes.toLocaleString()} bytes`;
}

function formatUploadTimestamp(value) {
  if (!value) return 'Unavailable';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Unavailable';
  return date.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
  });
}

function phaseCopy(state) {
  if (!state) return '';
  if (state.phase === 'pausing') return 'Pausing after the current fragment…';
  if (state.phase === 'paused' && state.reason === 'requested') return 'Paused after the last Microsoft-confirmed fragment.';
  if (state.phase === 'paused' && state.reason === 'offline_timeout') return 'Upload stopped after the connection remained offline.';
  if (state.phase === 'paused' && state.reason === 'throttled') return 'Microsoft asked the uploader to wait longer. Automatic retry stopped.';
  if (state.phase === 'paused') return 'Automatic retry stopped without losing Microsoft-confirmed progress.';
  if (state.phase === 'reconnecting') return 'Reconnecting and checking Microsoft’s confirmed range…';
  if (state.phase === 'complete') return 'Upload complete. Finishing the governed record…';
  return 'Uploading directly to Microsoft SharePoint…';
}

function pausedNotice(reason) {
  if (reason === 'requested') return 'Upload paused. Microsoft-confirmed progress is retained; choose Resume to continue with the selected file.';
  if (reason === 'offline_timeout') return 'Upload stopped after the connection remained offline. Reconnect, then choose Resume.';
  if (reason === 'throttled') return 'Microsoft throttled the upload for too long. Wait, then choose Resume.';
  return 'Automatic retry stopped. Microsoft-confirmed progress is retained; choose Resume to try again.';
}

function uploadFailureMessage(error) {
  const status = error?.status;
  const code = error?.payload?.code || error?.code;
  if (!(error instanceof ApiRequestError)) {
    if (code === 'graph_upload_network_error'
      || code === 'post_presentation_upload_status_timeout'
      || code === 'post_presentation_upload_status_unreachable') {
      return code === 'post_presentation_upload_status_timeout'
        ? 'The upload status check timed out. Check the connection, then choose Resume; confirmed progress is retained.'
        : 'The upload connection failed. Check the connection, then choose Resume; confirmed progress is retained.';
    }
    return error?.message || 'The recording upload could not continue.';
  }
  if ([401, 403].includes(status)) return 'Your sign-in is no longer authorized. Sign in again, then choose Resume.';
  if (status === 410 || ['post_presentation_upload_session_expired', 'post_presentation_upload_expired'].includes(code)) {
    return 'Microsoft confirmed that this upload session expired. Reselect the same recording and choose Retry upload; a new session starts at zero.';
  }
  if (code === 'post_presentation_upload_session_closed') {
    return 'Microsoft closed this upload session, but the file outcome is uncertain. The upload is kept so it can be checked later.';
  }
  if (code === 'post_presentation_upload_reconciliation_pending') {
    return 'The exact file or upload-session outcome is uncertain. This upload is kept so it can be checked later.';
  }
  if (code === 'post_presentation_site_visit_changed') {
    return 'The active research presentation changed after this upload began. Reload the page before resuming.';
  }
  if (code === 'post_presentation_resume_fingerprint_mismatch') {
    return 'The selected file does not match this unfinished upload. Reselect the original recording.';
  }
  if (code === 'post_presentation_finalize_in_progress') {
    return 'This recording is already being saved. Wait briefly, then retry.';
  }
  if (code === 'post_presentation_upload_changed') {
    return 'The unfinished upload changed while its status was checked. Reload, then retry.';
  }
  if (status >= 500) return 'The upload status service is temporarily unavailable. Retry later from Unfinished uploads.';
  return error?.message || 'The recording upload could not continue.';
}

function finalizeFailureMessage(error) {
  const code = error?.payload?.code || error?.code;
  if (!(error instanceof ApiRequestError)) {
    return 'The recording could not be saved because the connection failed. Retry from Unfinished uploads; the Microsoft-confirmed file is retained.';
  }
  if ([401, 403].includes(error.status)) {
    return 'Your sign-in is no longer authorized. Sign in again, then choose Finish saving.';
  }
  if (['post_presentation_mp4_signature_invalid', 'post_presentation_mp4_malware', 'post_presentation_upload_rejected'].includes(code)) {
    return 'The recording was rejected. Choose a different MP4. The rejected file is retained for controlled cleanup.';
  }
  if (error.status === 410
    || ['post_presentation_upload_session_expired', 'post_presentation_upload_expired'].includes(code)) {
    return 'Microsoft confirmed that this upload can no longer be saved. Reload to check whether Retry upload is available.';
  }
  if (code === 'post_presentation_finalize_in_progress') {
    return 'This recording is already being saved. Wait briefly, then retry Finish saving.';
  }
  if (code === 'post_presentation_slot_busy') {
    return 'The recording save slot remained busy after bounded retries. Retry Finish saving; the Microsoft-confirmed file is retained.';
  }
  if (error.status >= 500) {
    return 'The recording save service is temporarily unavailable. Retry Finish saving later; the Microsoft-confirmed file is retained.';
  }
  return error.message || 'The recording could not be saved.';
}

function validateUploadContract(upload, { expectedUploadId, requireIncomplete = false } = {}) {
  const validId = typeof upload?.uploadId === 'string' && upload.uploadId.length > 0;
  const expectedMatches = !expectedUploadId || upload?.uploadId === expectedUploadId;
  const complete = upload?.complete === true;
  const validTransfer = (!requireIncomplete && complete) || (
    !complete
    && typeof upload?.uploadUrl === 'string'
    && upload.uploadUrl.length > 0
    && Array.isArray(upload.nextExpectedRanges)
    && upload.nextExpectedRanges.length > 0
    && upload.chunkBytes === GRAPH_UPLOAD_DEFAULT_CHUNK_BYTES
  );
  if (!validId || !expectedMatches || !validTransfer) {
    throw Object.assign(new Error('The upload service returned an invalid transfer contract. Reload and retry.'), {
      code: 'post_presentation_upload_contract_invalid',
    });
  }
  return upload;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function transcriptContentType(file) {
  const extension = file?.name?.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (!extension || !TRANSCRIPT_CONTENT_TYPES[extension]
    || !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > TRANSCRIPT_MAX_BYTES) {
    throw new Error('Choose one VTT, text, PDF, or DOCX transcript no larger than 25 MiB. Zoom chat.txt is meeting chat, not a transcript.');
  }
  return TRANSCRIPT_CONTENT_TYPES[extension];
}

// Plain-text transcripts and summaries open formatted on the staff reading page; anything else
// (an uploaded PDF/DOCX/VTT transcript, a recording) opens at its SharePoint or Zoom URL.
function materialHref(requestId, material) {
  return staffReaderHref(requestId, material) || safeMaterialUrl(material);
}

function safeMaterialUrl(material) {
  const candidate = material?.externalUrl || material?.webUrl;
  if (typeof candidate !== 'string') return null;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}

function useMaterials(requestId, transcriptInputRef) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [unavailable, setUnavailable] = useState(false);
  // True while the latest materials read failed; cached data stays on screen, but the header chip must not trust it.
  const [readFailed, setReadFailed] = useState(false);
  const [file, setFile] = useState(null);
  const [zoomText, setZoomText] = useState('');
  const [zoomBusy, setZoomBusy] = useState(false);
  const [zoomError, setZoomError] = useState(null);
  const [transcriptFile, setTranscriptFile] = useState(null);
  const [transcriptBusy, setTranscriptBusy] = useState(false);
  const [transcriptProgress, setTranscriptProgress] = useState(null);
  const [transcriptStagedId, setTranscriptStagedId] = useState(null);
  const [transcriptError, setTranscriptError] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busyUploadId, setBusyUploadId] = useState(null);
  const [recoveryBusyId, setRecoveryBusyId] = useState(null);
  const [cancelFailure, setCancelFailure] = useState(null);
  const [confirmCancelId, setConfirmCancelId] = useState(null);
  const [transfer, setTransfer] = useState(null);
  const [pauseRequested, setPauseRequested] = useState(false);
  const [link, setLink] = useState(null);
  const [linkBusy, setLinkBusy] = useState(false);
  const [linkError, setLinkError] = useState(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const [confirmReissue, setConfirmReissue] = useState(false);
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const materialReadRef = useRef(0);
  const controllerRef = useRef(null);
  const zoomOperationRef = useRef(null);
  const transcriptStageRef = useRef(null);
  const transcriptControllerRef = useRef(null);
  const pauseControllerRef = useRef(null);
  const pauseRef = useRef(false);
  const recoveryBusyRef = useRef(null);
  const linkIdRef = useRef(null);
  const linkEpochRef = useRef(0);
  const linkReadRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      controllerRef.current?.abort();
      pauseControllerRef.current?.abort();
      transcriptControllerRef.current?.abort();
      recoveryBusyRef.current = null;
    };
  }, []);

  const current = (generation) => mountedRef.current && generation === generationRef.current;

  const applyLink = useCallback((nextLink) => {
    const nextId = nextLink?.id || null;
    if (linkIdRef.current !== nextId) {
      setLinkCopied(false);
      setManualCopy(false);
      setConfirmReissue(false);
      setLinkError(null);
    }
    linkIdRef.current = nextId;
    setLink(nextLink || null);
  }, []);

  const loadLink = useCallback(async (generation) => {
    const epoch = linkEpochRef.current;
    const readId = ++linkReadRef.current;
    const isCurrentLinkRead = () => current(generation)
      && epoch === linkEpochRef.current
      && readId === linkReadRef.current;
    try {
      const result = await requestEnvelope(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-link`,
        { tolerantBody: true },
      );
      if (!isCurrentLinkRead()) return { ok: false, stale: true };
      if (result.ok) {
        applyLink(result.data.link || null);
        return { ok: true };
      }
      setLinkError(result.data?.error || 'The presentation link could not be loaded.');
      return { ok: false };
    } catch (linkLoadError) {
      if (!isCurrentLinkRead()) return { ok: false, stale: true };
      setLinkError(linkLoadError.message || 'The presentation link could not be loaded.');
      return { ok: false };
    }
  }, [applyLink, requestId]);

  const load = useCallback(async () => {
    if (!requestId) return;
    const generation = generationRef.current;
    const readId = ++materialReadRef.current;
    const isCurrentRead = () => current(generation) && readId === materialReadRef.current;
    setLoading(true);
    try {
      const result = await requestEnvelope(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-materials`,
        { tolerantBody: true },
      );
      if (!isCurrentRead()) return;
      if ([404, 503].includes(result.status)) {
        setUnavailable(true);
        return;
      }
      if (!result.ok) throw result.error;
      setData(result.data);
      setUnavailable(false);
      setReadFailed(false);
      setError(null);
      void loadLink(generation);
    } catch (loadError) {
      if (isCurrentRead()) setReadFailed(true);
      if (isCurrentRead()) setError(loadError.message || 'Presentation materials could not be loaded.');
    } finally {
      if (isCurrentRead()) setLoading(false);
    }
  }, [loadLink, requestId]);

  useEffect(() => {
    generationRef.current += 1;
    controllerRef.current?.abort();
    pauseControllerRef.current?.abort();
    transcriptControllerRef.current?.abort();
    controllerRef.current = null;
    pauseControllerRef.current = null;
    transcriptControllerRef.current = null;
    zoomOperationRef.current = null;
    transcriptStageRef.current = null;
    pauseRef.current = false;
    recoveryBusyRef.current = null;
    const timer = window.setTimeout(() => {
      setData(null);
      setFile(null);
      setZoomText('');
      setZoomBusy(false);
      setZoomError(null);
      setTranscriptFile(null);
      setTranscriptBusy(false);
      setTranscriptProgress(null);
      setTranscriptStagedId(null);
      setTranscriptError(null);
      setError(null);
      setNotice(null);
      setBusyUploadId(null);
      setRecoveryBusyId(null);
      setConfirmCancelId(null);
      setCancelFailure(null);
      setTransfer(null);
      setPauseRequested(false);
      setUnavailable(false);
      linkIdRef.current = null;
      linkEpochRef.current += 1;
      linkReadRef.current += 1;
      setLink(null);
      setLinkBusy(false);
      setLinkError(null);
      setLinkCopied(false);
      setManualCopy(false);
      setConfirmReissue(false);
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load, requestId]);

  const finalize = async (uploadId, generation) => {
    for (let attempt = 0; attempt <= FINALIZE_RETRY_DELAYS_MS.length; attempt += 1) {
      try {
        const result = await requestJson(
          `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-uploads/${encodeURIComponent(uploadId)}/finalize`,
          { method: 'POST', body: {}, tolerantBody: true },
        );
        if (!current(generation)) return null;
        if (!Array.isArray(result?.materials)) throw new Error('The recording save was not confirmed. Retry Finish saving.');
        materialReadRef.current += 1;
        const currentRecording = result.materials.find((material) =>
          Number(material.artifactType) === REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING);
        const superseded = result.requestDocumentId && currentRecording?.artifactId
          && String(result.requestDocumentId).toLowerCase() !== String(currentRecording.artifactId).toLowerCase();
        setNotice(`${superseded
          ? 'Recording save completed, but a newer recording is current.'
          : 'Recording saved.'}${result.reconciliationRequired
          ? ' An earlier recording save did not finish. Check now.' : ''}`);
        setTransfer(null);
        return result;
      } catch (finalizeError) {
        if (!current(generation)) return null;
        const retryable = finalizeError?.payload?.code === 'post_presentation_slot_busy';
        if (!retryable || attempt === FINALIZE_RETRY_DELAYS_MS.length) throw finalizeError;
        await sleep(FINALIZE_RETRY_DELAYS_MS[attempt]);
      }
    }
    return null;
  };

  const requestUploadStatus = async ({ uploadId, fingerprint, signal }) => {
    const statusController = new AbortController();
    let timedOut = false;
    const abortForCaller = () => statusController.abort();
    if (signal?.aborted) abortForCaller();
    else signal?.addEventListener('abort', abortForCaller, { once: true });
    const timeout = window.setTimeout(() => {
      timedOut = true;
      statusController.abort();
    }, STATUS_CHECK_TIMEOUT_MS);
    let body;
    try {
      body = await requestJson(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-uploads/${encodeURIComponent(uploadId)}/resume`,
        {
          method: 'POST',
          body: { resumeFingerprint: fingerprint },
          signal: statusController.signal,
          tolerantBody: true,
        },
      );
    } catch (statusError) {
      if (!timedOut) {
        if (signal?.aborted || statusError instanceof ApiRequestError) throw statusError;
        throw Object.assign(new Error('The authorized upload status could not be reached.'), {
          code: 'post_presentation_upload_status_unreachable',
        });
      }
      throw Object.assign(new Error('The authorized upload status check timed out.'), {
        code: 'post_presentation_upload_status_timeout',
      });
    } finally {
      window.clearTimeout(timeout);
      signal?.removeEventListener('abort', abortForCaller);
    }
    return validateUploadContract(body?.upload, { expectedUploadId: uploadId });
  };

  const runUpload = async ({ selectedFile, fingerprint, upload, startingOver = false }) => {
    const generation = generationRef.current;
    const controller = new AbortController();
    const pauseController = new AbortController();
    controllerRef.current?.abort();
    pauseControllerRef.current?.abort();
    controllerRef.current = controller;
    pauseControllerRef.current = pauseController;
    pauseRef.current = false;
    setPauseRequested(false);
    setBusyUploadId(upload.uploadId);
    setError(null);
    setNotice(startingOver ? 'A fresh Microsoft upload session is starting from zero.' : null);
    const authorizeStatus = async () => requestUploadStatus({
      uploadId: upload.uploadId,
      fingerprint,
      signal: controller.signal,
    });
    let finalizing = false;
    try {
      const result = await withGraphBrowserUploadLock(upload.lockKey || upload.uploadId, () =>
        uploadBrowserDirectGraphFile({
          file: selectedFile,
          uploadUrl: upload.uploadUrl,
          start: nextExpectedStart(upload.nextExpectedRanges),
          chunkBytes: GRAPH_UPLOAD_DEFAULT_CHUNK_BYTES,
          signal: controller.signal,
          pauseSignal: pauseController.signal,
          shouldPause: () => pauseRef.current,
          authorizeStatus,
          onState: (state) => {
            if (current(generation) && recoveryBusyRef.current !== upload.uploadId) {
              setTransfer({ ...state, uploadId: upload.uploadId });
            }
          },
        }));
      if (!current(generation)) return;
      if (result.complete) {
        finalizing = true;
        await finalize(upload.uploadId, generation);
      }
      else setNotice(pausedNotice(result.reason));
      await load();
    } catch (uploadError) {
      if (uploadError?.name !== 'AbortError' && current(generation)) {
        const message = finalizing ? finalizeFailureMessage(uploadError) : uploadFailureMessage(uploadError);
        setTransfer(null);
        await load();
        if (current(generation)) setError(message);
      }
    } finally {
      if (current(generation)) {
        setBusyUploadId(null);
        setPauseRequested(false);
        controllerRef.current = null;
        pauseControllerRef.current = null;
      }
    }
  };

  const saveZoom = async () => {
    const generation = generationRef.current;
    let normalized;
    try {
      normalized = normalizeZoomPaste(zoomText);
    } catch (validationError) {
      setZoomError(validationError.message);
      return;
    }
    const prior = zoomOperationRef.current;
    const operationId = prior?.requestId === requestId && prior?.url === normalized
      ? prior.operationId : globalThis.crypto?.randomUUID?.();
    if (!operationId) {
      setZoomError('This browser cannot create a secure save identity.');
      return;
    }
    zoomOperationRef.current = { requestId, url: normalized, operationId };
    setZoomBusy(true);
    setZoomError(null);
    try {
      const result = await requestJson(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-materials`,
        { method: 'PATCH', body: { action: 'save_zoom', operationId, zoomText }, tolerantBody: true },
      );
      if (!current(generation)) return;
      if (!Array.isArray(result?.materials)) throw new Error('The Zoom recording save was not confirmed. Retry with the same link.');
      zoomOperationRef.current = null;
      setZoomText('');
      await load();
      if (current(generation)) {
        const currentRecording = result.materials.find((material) =>
          Number(material.artifactType) === REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING);
        const currentIsZoom = currentRecording?.backing === 'external' && currentRecording.externalUrl === normalized;
        setNotice(`${currentIsZoom
          ? 'Zoom recording link saved.'
          : 'This Zoom link was saved, but a newer recording is current. Review the current material.'}${result.reconciliationRequired
          ? ' An earlier recording save did not finish. Check now.' : ''}`);
      }
    } catch (saveError) {
      if (current(generation)) setZoomError(saveError.message || 'The Zoom recording link could not be saved. Retry with the same link.');
    } finally {
      if (current(generation)) setZoomBusy(false);
    }
  };

  const uploadTranscript = async () => {
    const selectedFile = transcriptFile;
    let contentType;
    try {
      contentType = transcriptContentType(selectedFile);
    } catch (validationError) {
      setTranscriptError(validationError.message);
      return;
    }
    const generation = generationRef.current;
    const controller = new AbortController();
    transcriptControllerRef.current?.abort();
    transcriptControllerRef.current = controller;
    setTranscriptBusy(true);
    setTranscriptError(null);
    try {
      let stage = transcriptStageRef.current;
      if (!stage || stage.requestId !== requestId || stage.file !== selectedFile) {
        setTranscriptProgress(0);
        const token = await requestJson(
          `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-uploads`,
          {
            method: 'POST',
            body: { artifactType: 'transcript', filename: selectedFile.name, contentType, size: selectedFile.size },
            signal: controller.signal,
            tolerantBody: true,
          },
        );
        if (!current(generation)) return;
        const upload = token?.upload;
        if (typeof upload?.stagingId !== 'string' || !upload.stagingId
          || typeof upload.pathname !== 'string' || !upload.pathname
          || typeof upload.clientToken !== 'string' || !upload.clientToken
          || upload.contentType !== contentType || upload.access !== 'private') {
          throw new Error('The transcript staging service returned an invalid upload contract.');
        }
        const { put } = await import('@vercel/blob/client');
        if (!current(generation)) return;
        await put(upload.pathname, selectedFile, {
          access: 'private', token: upload.clientToken, contentType,
          abortSignal: controller.signal,
          onUploadProgress: ({ percentage }) => {
            if (current(generation)) setTranscriptProgress(Math.round(percentage));
          },
        });
        if (!current(generation)) return;
        stage = { requestId, file: selectedFile, stagingId: upload.stagingId };
        transcriptStageRef.current = stage;
        setTranscriptStagedId(stage.stagingId);
      }
      const result = await requestJson(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-uploads/${encodeURIComponent(stage.stagingId)}/finalize`,
        { method: 'POST', body: {}, signal: controller.signal, tolerantBody: true },
      );
      if (!current(generation)) return;
      if (!Array.isArray(result?.materials)) throw new Error('The transcript save was not confirmed. Choose Finish transcript to retry.');
      transcriptStageRef.current = null;
      setTranscriptStagedId(null);
      setTranscriptFile(null);
      setTranscriptProgress(null);
      if (transcriptInputRef.current) transcriptInputRef.current.value = '';
      await load();
      if (current(generation)) {
        const currentTranscript = result.materials.find((material) =>
          Number(material.artifactType) === REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT);
        const superseded = result.requestDocumentId && currentTranscript?.artifactId
          && String(result.requestDocumentId).toLowerCase() !== String(currentTranscript.artifactId).toLowerCase();
        setNotice(`${superseded
          ? 'Transcript save completed, but a newer transcript is current.'
          : 'Transcript saved.'}${result.reconciliationRequired
          ? ' An earlier transcript save did not finish. Check now.' : ''}`);
      }
    } catch (uploadError) {
      if (uploadError?.name !== 'AbortError' && current(generation)) {
        const code = uploadError?.payload?.code || uploadError?.code;
        const staged = transcriptStageRef.current?.requestId === requestId;
        if (staged) await load();
        if (!current(generation)) return;
        const unusable = uploadError?.status === 422 || PERMANENT_TRANSCRIPT_CODES.has(code);
        if (unusable) {
          transcriptStageRef.current = null;
          setTranscriptStagedId(null);
          setTranscriptFile(null);
          setTranscriptProgress(null);
          if (transcriptInputRef.current) transcriptInputRef.current.value = '';
        }
        const retryHint = transcriptStageRef.current?.requestId === requestId
          ? ' The staged file is retained; choose Finish transcript to retry.' : '';
        const reason = code === 'post_presentation_generation_ambiguous'
            ? 'The transcript save did not finish. Reload the page, then try again or contact support.'
            : unusable && ['transcript_text_invalid', 'scan_infected'].includes(code)
              && typeof uploadError.message === 'string' && uploadError.message.trim() && uploadError.message !== code
              ? uploadError.message
              : unusable
              ? 'The staged transcript cannot be used. Reselect the file and upload it again.'
              : uploadError.message === code
                ? 'The transcript could not be saved.'
                : uploadError.message || 'The transcript could not be saved.';
        setTranscriptError(`${reason}${retryHint}`);
      }
    } finally {
      if (current(generation)) {
        setTranscriptBusy(false);
        if (transcriptControllerRef.current === controller) transcriptControllerRef.current = null;
      }
    }
  };

  const begin = async () => {
    if (!file) return;
    const generation = generationRef.current;
    if (file.type !== 'video/mp4' || !/\.mp4$/i.test(file.name)
      || !Number.isInteger(file.size) || file.size <= 0 || file.size > MP4_MAX_BYTES) {
      setError('Choose one MP4 no larger than 2,000,000,000 bytes.');
      return;
    }
    setBusyUploadId('new');
    setError(null);
    try {
      const fingerprint = await fingerprintGraphBrowserUploadFile(file);
      if (!current(generation)) return;
      const operationId = globalThis.crypto?.randomUUID?.();
      if (!operationId) throw new Error('This browser cannot create a secure upload identity.');
      const body = await requestJson(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-uploads`,
        {
          method: 'POST',
          body: {
            artifactType: 'recording', operationId, filename: file.name,
            contentType: file.type, size: file.size, resumeFingerprint: fingerprint,
          },
          tolerantBody: true,
        },
      );
      if (!current(generation)) return;
      const upload = validateUploadContract(body?.upload, {
        expectedUploadId: operationId,
        requireIncomplete: true,
      });
      await runUpload({ selectedFile: file, fingerprint, upload });
    } catch (beginError) {
      if (current(generation)) setError(beginError.message || 'The recording upload could not start.');
    } finally {
      if (current(generation)) setBusyUploadId(null);
    }
  };

  const resume = async (intent) => {
    if (!file || file.name !== intent.filename || file.size !== intent.size) {
      setError(`Reselect ${intent.filename} (${formatBytes(intent.size)}) to resume this upload.`);
      return;
    }
    const generation = generationRef.current;
    setBusyUploadId(intent.uploadId);
    setError(null);
    const statusController = new AbortController();
    controllerRef.current?.abort();
    controllerRef.current = statusController;
    let finalizing = false;
    try {
      const fingerprint = await fingerprintGraphBrowserUploadFile(file);
      if (!current(generation)) return;
      const upload = await requestUploadStatus({
        uploadId: intent.uploadId,
        fingerprint,
        signal: statusController.signal,
      });
      if (!current(generation)) return;
      if (upload.complete) {
        finalizing = true;
        await finalize(intent.uploadId, generation);
        await load();
        return;
      }
      await runUpload({ selectedFile: file, fingerprint, upload });
    } catch (resumeError) {
      if (resumeError?.name !== 'AbortError' && current(generation)) {
        const message = finalizing ? finalizeFailureMessage(resumeError) : uploadFailureMessage(resumeError);
        setTransfer(null);
        await load();
        if (current(generation)) setError(message);
      }
    } finally {
      if (current(generation)) {
        setBusyUploadId(null);
        if (controllerRef.current === statusController) controllerRef.current = null;
      }
    }
  };

  const finish = async (uploadId) => {
    const generation = generationRef.current;
    setBusyUploadId(uploadId);
    setError(null);
    try {
      await finalize(uploadId, generation);
      await load();
    } catch (finishError) {
      if (current(generation)) {
        await load();
        if (current(generation)) setError(finalizeFailureMessage(finishError));
      }
    } finally {
      if (current(generation)) setBusyUploadId(null);
    }
  };

  const cancel = async (intent, dismissUncertain = false) => {
    setCancelFailure(null);
    const generation = generationRef.current;
    recoveryBusyRef.current = intent.uploadId;
    setRecoveryBusyId(intent.uploadId);
    setConfirmCancelId(null);
    setError(null);
    controllerRef.current?.abort();
    pauseControllerRef.current?.abort();
    setTransfer(null);
    try {
      const result = await requestJson(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-uploads/${encodeURIComponent(intent.uploadId)}/cancel`,
        { method: 'POST', body: dismissUncertain ? { dismissUncertain: true } : {}, tolerantBody: true },
      );
      if (!current(generation)) return;
      await load();
      if (!current(generation)) return;
      setNotice(result.dismissed
        ? 'Upload attempt removed from this list. Background checks will continue; no saved recording was deleted.'
        : result.complete
        ? 'The recording is already complete. Choose Finish saving.'
        : result.finalized ? 'This recording was already saved.' : 'Unfinished upload cancelled.');
    } catch (cancelError) {
      if (!current(generation)) return;
      await load();
      if (current(generation)) {
        const message = uploadFailureMessage(cancelError);
        setError(message);
        setCancelFailure({ uploadId: intent.uploadId, message, canDismiss: cancelError?.payload?.code === 'post_presentation_upload_dismiss_available' });
      }
    } finally {
      if (current(generation)) {
        recoveryBusyRef.current = null;
        setRecoveryBusyId(null);
      }
    }
  };

  const retry = async (intent) => {
    if (!file || file.name !== intent.filename || file.size !== intent.size) {
      setError(`Reselect ${intent.filename} (${formatBytes(intent.size)}) to retry from zero.`);
      return;
    }
    const generation = generationRef.current;
    recoveryBusyRef.current = intent.uploadId;
    setRecoveryBusyId(intent.uploadId);
    setError(null);
    setTransfer(null);
    try {
      const fingerprint = await fingerprintGraphBrowserUploadFile(file);
      if (!current(generation)) return;
      const body = await requestJson(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-uploads/${encodeURIComponent(intent.uploadId)}/retry`,
        { method: 'POST', body: { resumeFingerprint: fingerprint }, tolerantBody: true },
      );
      if (!current(generation)) return;
      if (body?.upload?.finalized) {
        await load();
        if (current(generation)) setNotice('This recording was already saved.');
        return;
      }
      const upload = validateUploadContract(body?.upload, { expectedUploadId: intent.uploadId });
      if (upload.complete) {
        await load();
        if (current(generation)) setNotice('The recording is already complete. Choose Finish saving.');
        return;
      }
      recoveryBusyRef.current = null;
      setRecoveryBusyId(null);
      await runUpload({ selectedFile: file, fingerprint, upload, startingOver: upload.restarted === true });
    } catch (retryError) {
      if (!current(generation)) return;
      await load();
      if (current(generation)) setError(uploadFailureMessage(retryError));
    } finally {
      if (current(generation)) {
        recoveryBusyRef.current = null;
        setRecoveryBusyId(null);
      }
    }
  };

  const mutateLink = async (action) => {
    const generation = generationRef.current;
    const mutationEpoch = ++linkEpochRef.current;
    setLinkBusy(true);
    setLinkError(null);
    try {
      const body = await requestJson(
        `/api/meeting-tracker/visits/${encodeURIComponent(requestId)}/presentation-link`,
        {
          method: 'POST',
          body: {
            action,
            ...(action === 'reissue' ? { expectedLinkId: link?.id } : {}),
          },
          tolerantBody: true,
        },
      );
      if (!current(generation) || mutationEpoch !== linkEpochRef.current) return;
      linkEpochRef.current += 1;
      applyLink(body.link || null);
    } catch (linkMutationError) {
      if (current(generation)
        && mutationEpoch === linkEpochRef.current
        && linkMutationError?.payload?.code === 'presentation_link_superseded') {
        linkEpochRef.current += 1;
        setConfirmReissue(false);
        applyLink(null);
        const refreshed = await loadLink(generation);
        if (current(generation) && refreshed.ok) {
          setLinkError('Another action replaced this link first. The current link has been refreshed.');
        }
      } else if (current(generation) && mutationEpoch === linkEpochRef.current) {
        linkEpochRef.current += 1;
        setLinkError(linkMutationError.message || 'The presentation link could not be updated.');
      }
    } finally {
      if (current(generation)) setLinkBusy(false);
    }
  };

  const copyLink = async () => {
    const generation = generationRef.current;
    try {
      await navigator.clipboard.writeText(link.url);
      if (!current(generation)) return;
      setLinkCopied(true);
      setManualCopy(false);
    } catch {
      if (!current(generation)) return;
      setLinkCopied(false);
      setManualCopy(true);
      setLinkError('Automatic copy was blocked. Select and copy the link below.');
    }
  };
  const changeZoomText = (text) => {
    zoomOperationRef.current = null;
    setZoomText(text);
    setZoomError(null);
  };
  const chooseTranscriptFile = (nextFile) => {
    transcriptStageRef.current = null;
    setTranscriptStagedId(null);
    setTranscriptProgress(null);
    setTranscriptError(null);
    setTranscriptFile(nextFile);
  };
  const requestPause = () => {
    pauseRef.current = true;
    pauseControllerRef.current?.abort();
    setPauseRequested(true);
    setTransfer((value) => (value ? { ...value, phase: 'pausing', etaSeconds: null } : value));
  };
  return {
    changeZoomText, chooseTranscriptFile, requestPause,
    data, loading, unavailable, readFailed, file, setFile, zoomText, setZoomText, zoomBusy, zoomError, setZoomError,
    transcriptFile, setTranscriptFile, transcriptBusy, transcriptProgress, transcriptStagedId, setTranscriptStagedId,
    setTranscriptProgress, transcriptError, setTranscriptError, error, notice, busyUploadId, recoveryBusyId, cancelFailure,
    confirmCancelId, setConfirmCancelId, transfer, setTransfer, pauseRequested, setPauseRequested, link, linkBusy,
    linkError, linkCopied, manualCopy, confirmReissue, setConfirmReissue,
    load, saveZoom, uploadTranscript, begin, resume, finish, cancel, retry, mutateLink, copyLink,
  };
}

// ---------------------------------------------------------------------------
// Transcription (generate from audio, review, publish, edit names)
// ---------------------------------------------------------------------------

const API_PATH = '/api/meeting-tracker/visits';
const MAX_VTT_BYTES = 4_000_000;
const ALIGNMENT_ACTIVE = new Set(['pending', 'running']);
const ACTIVE_STATUSES = new Set(['uploading', 'queued', 'submitting', 'processing', 'saving']);
function isRetiredUploading(job) {
  return job.status === 'uploading' && (job.cleanupPending === true
    || (job.expires_at != null && new Date(job.expires_at).getTime() <= Date.now()));
}
// Mirrors the server guard on DELETE (requestMeetingJobCleanup): a queued run, or one already with the transcription
// service (processing/saving), that is not already being cleaned up. `submitting` is refused by the server, and an
// uncertain submission keeps its own reconcile/abandon flow.
const IN_FLIGHT_STATUSES = new Set(['processing', 'saving']);
const canCancelRun = (job) => (job?.status === 'queued' || IN_FLIGHT_STATUSES.has(job?.status)) && job.cleanupPending !== true;
// A cancelled in-flight run keeps holding the server slot until the worker deletes the provider copy and the run turns
// 'failed' (usually the next wake), so it keeps blocking and shows as Cancelling.
const isCancellingRun = (job) => IN_FLIGHT_STATUSES.has(job?.status) && job.cleanupPending === true;
const CANCEL_CONFIRM = 'Cancel this transcription? The audio file you chose for it is deleted, so you will need to choose it again to start over. A published transcript is not affected.';
const CANCEL_IN_FLIGHT_CONFIRM = 'Cancel this transcription? It is already with the transcription service, which may still finish it, and it may still be billed. The audio file you chose for it is deleted, so you will need to choose it again to start over. A published transcript is not affected.';
const UNRESOLVED_PUBLICATION = new Set(['publishing', 'retryable', 'unknown', 'published_reconcile']);
const ALIGNMENT_REASONS = {
  abstained: 'The Zoom captions did not match the speakers confidently. Name them by hand.',
  no_speakers: 'The Zoom captions have no speaker labels.',
  failed: 'Automatic speaker matching did not finish. Name speakers by hand.',
  superseded: 'Names were edited before matching finished.',
};
const SOURCE_LABELS = {
  zoom_participant: 'Zoom participants', pi: 'PI', co_pi: 'Co-PI', coPIs: 'Co-PI', saved_staff: 'Saved staff', saved_attendee: 'Saved attendee', savedAttendees: 'Saved attendee',
};
const RUN_STATE_LABELS = {
  uploading: 'Uploading', queued: 'Waiting', submitting: 'Transcribing', processing: 'Transcribing', saving: 'Saving',
  ready: 'Ready', failed: 'Failed', submission_uncertain: 'Needs attention', expired: 'Expired',
};
const PROGRESS_VERBS = {
  uploading: 'Uploading', queued: 'Waiting to transcribe', submitting: 'Transcribing', processing: 'Transcribing', saving: 'Saving transcript for',
};
const FOCUS_RING = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600';
const BTN = `inline-flex min-h-9 items-center justify-center rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800 hover:bg-gray-50 ${FOCUS_RING} disabled:cursor-not-allowed disabled:opacity-50`;
const INPUT = `mt-1 block min-h-10 w-full min-w-0 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 focus:border-gray-600 focus:outline-none focus:ring-2 focus:ring-blue-600 disabled:cursor-not-allowed disabled:bg-gray-100`;
const FILE_INPUT = `${INPUT} file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-gray-900`;

function fmtDateTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
function fmtTime(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}
function displayName(job) {
  const name = String(job?.original_filename || '').replace(/\.[a-z0-9]{1,5}$/i, '').trim();
  return name || 'recording';
}
function sameId(a, b) { return Boolean(a) && Boolean(b) && String(a).toLowerCase() === String(b).toLowerCase(); }
function seedNames(names) {
  return Object.fromEntries(Object.entries(names || {}).map(([id, name]) => [id, String(name || '')]));
}
function sameNames(a, b) {
  const left = a || {};
  const right = b || {};
  return [...new Set([...Object.keys(left), ...Object.keys(right)])].every((id) => String(left[id] || '') === String(right[id] || ''));
}
function errorMessage(error, fallback) {
  if (error?.status === 409) return 'This draft changed elsewhere. Reload it before trying again; your current edits are preserved.';
  return error?.message || fallback;
}
const GENERATE_CONFLICT_COPY = {
  presentation_end_not_confirmed: 'Confirm where the presentation ends before generating the presentation transcript.',
  post_presentation_slot_busy: 'Another presentation transcript update is in progress. Try again in a moment.',
  meeting_transcript_current_changed: 'The published transcript changed. Refresh and try again.',
  meeting_transcript_site_visit_changed: 'The research presentation changed. Refresh and try again.',
};
function generateErrorMessage(error, fallback) {
  const code = error?.payload?.code;
  if (error?.status === 409) return GENERATE_CONFLICT_COPY[code] || error?.message || 'The presentation transcript could not be generated. Refresh and try again.';
  return error?.message || fallback;
}
function vttFormat(file) {
  if (!file) return null;
  if (!String(file.name || '').toLowerCase().endsWith('.vtt')) return 'Choose Zoom captions saved as a .vtt file.';
  if (file.size < 1 || file.size > MAX_VTT_BYTES) return 'Choose Zoom captions larger than 0 bytes and no larger than 4 MB.';
  return null;
}
function audioFormat(file) {
  if (!file) return null;
  const extension = String(file?.name || '').toLowerCase().split('.').pop();
  const expected = extension === 'm4a' ? ['audio/mp4', 'audio/x-m4a'] : extension === 'mp3' ? ['audio/mpeg'] : [];
  if (!expected.length) return 'Choose an M4A or MP3 recording.';
  if (file.type && !expected.includes(file.type)) return 'The selected file type does not match its M4A or MP3 extension.';
  return null;
}

// The current line reads revision data from the TRANSCRIPT material row only. A publication
// row's version/createdAt are concurrency and draft-creation values, never revision metadata.
export function describeCurrentTranscript({ material, collection }) {
  if (!material) return { kind: 'none', text: 'No transcript yet.' };
  const artifact = collection?.currentArtifact;
  const generated = Boolean(artifact?.bundleEditable) && sameId(artifact.id, material.artifactId);
  if (!generated) {
    // Stored filenames embed a GUID, so only the extension is ever shown.
    if (artifact?.bundleEditable === false) {
      const extension = String(material.filename || '').match(/\.([a-z0-9]{1,5})$/i)?.[1];
      return {
        kind: 'uploaded',
        text: `Uploaded ${fmtDateTime(material.createdAt)}${extension ? ` · ${extension.toUpperCase()} file` : ''}`.replace(/\s+/g, ' ').trim(),
      };
    }
    return { kind: 'saved', text: `Saved ${fmtDateTime(material.createdAt)}`.trim() };
  }
  const publications = (collection?.publications || []).filter((row) => row.state !== 'draft');
  const jobs = collection?.jobs || [];
  let publication = publications.find((row) => sameId(row.resultingDocumentId, artifact.id));
  // A names-only edit republishes from the previous document; follow that chain to the original run.
  for (let hop = 0; publication && !publication.inputJobId && publication.sourceArtifactId && hop < 5; hop += 1) {
    const sourceId = publication.sourceArtifactId;
    publication = publications.find((row) => sameId(row.resultingDocumentId, sourceId));
  }
  const job = publication?.inputJobId ? jobs.find((item) => sameId(item.id, publication.inputJobId)) : null;
  const parts = [`Published ${fmtDateTime(material.createdAt)}`.trim()];
  if (job) parts.push(`from ${displayName(job)}`);
  if (Number.isInteger(material.slotVersion) && material.slotVersion > 0) parts.push(`version ${material.slotVersion}`);
  return { kind: 'generated', text: parts.join(' · ') };
}

function Notice({ tone = 'error', children }) {
  if (!children) return null;
  const classes = tone === 'error' ? 'border-red-200 bg-red-50 text-red-900'
    : tone === 'success' ? 'border-green-200 bg-green-50 text-green-900'
      : tone === 'warning' ? 'border-amber-200 bg-amber-50 text-amber-950'
        : 'border-gray-200 bg-gray-50 text-gray-800';
  return <div className={`rounded-lg border px-3 py-2 text-sm leading-5 ${classes}`} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>;
}

function Chip({ tone = 'gray', children }) {
  const classes = tone === 'green' ? 'bg-green-50 text-green-800' : tone === 'amber' ? 'bg-amber-50 text-amber-900' : tone === 'blue' ? 'bg-blue-50 text-blue-800' : 'bg-gray-100 text-gray-700';
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${classes}`}>{children}</span>;
}

// Per-kind card wiring for the summary hook. Response bodies use `transcriptSummary` for either kind's published state.
const SUMMARY_KIND_UI = Object.freeze({
  presentation: Object.freeze({
    query: '', postBody: Object.freeze({}), transcriptKey: 'presentationTranscript', publishedKey: 'transcriptSummary',
    acknowledgmentVersion: PAIRED_SUMMARY_ACKNOWLEDGMENT.version,
    busy: Object.freeze({ save: 'summary-save', discard: 'summary-discard', publish: 'summary-publish' }),
    loadFailure: 'The presentation summary could not be loaded.',
    readyNotice: (result) => (result.slidesIncluded
      ? 'Draft ready, made from the presentation transcript and the applicant slides. Review it before publishing.'
      : 'Draft ready, made from the presentation transcript. Slide text was not included. Review it before publishing.'),
    publishedNotice: 'Summary published. Available to staff and eligible for the Board link.',
  }),
  discussion: Object.freeze({
    query: '?kind=discussion', postBody: Object.freeze({ kind: 'discussion' }), transcriptKey: 'staffDiscussionTranscript',
    publishedKey: 'staffDiscussionSummary', acknowledgmentVersion: PAIRED_SUMMARY_ACKNOWLEDGMENT.version,
    busy: Object.freeze({ save: 'discussion-summary-save', discard: 'discussion-summary-discard', publish: 'discussion-summary-publish' }),
    loadFailure: 'The post-presentation discussion summary could not be loaded.',
    readyNotice: () => 'Draft ready, made from the post-presentation discussion transcript. Review it before publishing.',
    publishedNotice: 'Summary published. Staff only; never included on the Board page.',
  }),
});
const SUMMARY_KIND_ORDER = Object.freeze(['presentation', 'discussion']);
// The card Refresh's two phases for the summary hooks: `begin` when it starts, `settle` once its loads have settled.
const REFRESH_IDLE = Object.freeze({ begin: 0, settle: 0 });
// A generating row older than the server's abandon window (360 s) can be retried.
const SUMMARY_RUN_ABANDON_MS = 360 * 1000;
function summaryRunAbandoned(draft) {
  return draft?.state === 'generating' && Date.now() - Date.parse(draft.createdAt) > SUMMARY_RUN_ABANDON_MS;
}
// The paired click summarizes a kind only when its half is bound and it has no draft or current published summary
// (owner decision 2); the server separately refuses to replace a ready draft (plan D2).
function pairedSummaryEligible(h) {
  const draft = h.summary?.draft;
  return h.transcriptBound && h.summaryReadState === 'ready' && h.summaryLoadedKey === h.summaryLoadKey && !h.summaryConflict
    && (!draft || summaryRunAbandoned(draft)) && h.summary?.transcriptSummary?.state !== 'bound' && h.summary?.discussionNotRecorded !== true;
}

// One summary kind's draft, review and publish state (plan §4.3, §16; paired summaries plan D9). The caller owns
// `busy` for generation and the acknowledgment; every write is dropped when the card changed or this kind's load key moved on.
function useSummaryKind(kind, { requestId, basePath, currentArtifact, busy, setBusy, generationRef, isCurrent,
  loadCollection, onMaterialsChangedRef, summaryRefresh = REFRESH_IDLE }) {
  const spec = SUMMARY_KIND_UI[kind];
  const summaryPath = `${basePath}/summary-draft`;
  const summarySequenceRef = useRef(0);
  const [summary, setSummary] = useState(null);
  const [summaryText, setSummaryText] = useState('');
  const [summaryConflict, setSummaryConflict] = useState(null);
  const summaryRef = useRef(summary);
  const summaryTextRef = useRef(summaryText);
  const summaryConflictRef = useRef(summaryConflict);
  summaryRef.current = summary;
  summaryTextRef.current = summaryText;
  summaryConflictRef.current = summaryConflict;
  const summaryDirtyRef = useRef(false);
  const [summaryReadState, setSummaryReadState] = useState('idle');
  const [summaryLoadedKey, setSummaryLoadedKey] = useState(null);
  const summaryReadErrorRef = useRef(false);
  const [summaryError, setSummaryError] = useState(null);
  const [summaryNotice, setSummaryNotice] = useState(null);
  const [summarizing, setSummarizing] = useState(false);
  const currentArtifactRef = useRef(currentArtifact);
  currentArtifactRef.current = currentArtifact;
  const transcriptBound = currentArtifact?.[spec.transcriptKey]?.state === 'bound';
  const publishedInCollection = currentArtifact?.[spec.publishedKey];
  // Each kind's key holds only its own transcript half and published state, so one kind's publish never drops the other's result.
  const summaryLoadKey = `${currentArtifact?.id || ''}|${currentArtifact?.fingerprint || ''}|${currentArtifact?.presentationEnd?.endMs ?? ''}|${transcriptBound}|${publishedInCollection?.state || ''}|${publishedInCollection?.artifactId || ''}`;
  const summaryLoadKeyRef = useRef(summaryLoadKey);
  summaryLoadKeyRef.current = summaryLoadKey;
  const isCurrentSummaryRequest = useCallback((generation, key) => isCurrent(generation) && summaryLoadKeyRef.current === key, [isCurrent]);
  // A 'publishing' draft is one whose publish did not finish: it is read-only and can only be published again.
  const summaryDraft = ['ready', 'publishing'].includes(summary?.draft?.state) ? summary.draft : null;
  const summaryDirty = summaryDraft?.state === 'ready' && summaryText !== (summaryDraft.text || '');
  const summaryLocalTextPending = summaryDraft?.state === 'publishing' && summaryText !== (summaryDraft.text || '');
  summaryDirtyRef.current = summaryDirty || summaryLocalTextPending || Boolean(summaryConflict);
  const changeSummaryText = useCallback((value) => {
    setSummaryText(value);
  }, []);

  const loadSummary = useCallback(async ({ replaceText = false } = {}) => {
    if (!requestId) return;
    const generation = generationRef.current;
    const sequence = ++summarySequenceRef.current;
    setSummaryReadState('loading');
    try {
      const body = await requestJson(`${summaryPath}${spec.query}`, { method: 'GET', fallbackMessage: spec.loadFailure });
      if (!isCurrentSummaryRequest(generation, summaryLoadKey) || summarySequenceRef.current !== sequence) return;
      const keepLocalDraft = !replaceText && summaryDirtyRef.current;
      const previous = summaryRef.current;
      const existingConflict = replaceText ? null : summaryConflictRef.current;
      if (existingConflict) {
        setSummary(body);
      } else if (keepLocalDraft && previous?.draft) {
        const sameDraftVersion = previous.draft.id === body?.draft?.id && previous.draft.version === body?.draft?.version;
        if (!sameDraftVersion) {
          setSummary(body);
          setSummaryConflict({ draftId: previous.draft.id, version: previous.draft.version, text: summaryTextRef.current });
        } else {
          setSummary({
            ...body,
            draft: { ...body.draft, id: previous.draft.id, version: previous.draft.version, text: previous.draft.text },
            draftMatchesTranscript: body.draftMatchesTranscript === true,
          });
        }
      } else {
        setSummary(body);
      }
      if (summaryReadErrorRef.current) {
        summaryReadErrorRef.current = false;
        setSummaryError(null);
      }
      setSummaryReadState('ready');
      setSummaryLoadedKey(summaryLoadKey);
      if (replaceText) setSummaryConflict(null);
      if (replaceText || !keepLocalDraft) {
        const nextText = ['ready', 'publishing'].includes(body?.draft?.state) ? body.draft.text || '' : '';
        setSummaryText(nextText);
      }
    } catch (loadError) {
      if (!isCurrentSummaryRequest(generation, summaryLoadKey) || summarySequenceRef.current !== sequence) return;
      setSummaryReadState('unavailable');
      setSummaryLoadedKey(summaryLoadKey);
      if (![404, 503].includes(loadError?.status)) {
        summaryReadErrorRef.current = true;
        setSummaryError(errorMessage(loadError, spec.loadFailure));
      }
    }
  }, [requestId, summaryPath, spec, generationRef, isCurrentSummaryRequest, summaryLoadKey]);

  const wantsSummary = Boolean(currentArtifact?.id && (transcriptBound || publishedInCollection?.artifactId));
  useEffect(() => {
    let cancelled = false;
    if (!wantsSummary) {
      summarySequenceRef.current += 1;
      if (summaryReadErrorRef.current) {
        summaryReadErrorRef.current = false;
        setSummaryError(null);
      }
      const current = currentArtifactRef.current;
      const previous = summaryRef.current;
      if (!summaryConflictRef.current && summaryDirtyRef.current && previous?.draft) {
        setSummaryConflict({ draftId: previous.draft.id, version: previous.draft.version, text: summaryTextRef.current });
      }
      setSummary(current ? { draft: null, draftMatchesTranscript: false, lastFailure: null,
        transcriptSummary: current[spec.publishedKey] || null } : null);
      setSummaryReadState('not_needed');
      setSummaryLoadedKey(summaryLoadKey);
      return () => { cancelled = true; };
    }
    Promise.resolve().then(() => { if (!cancelled && wantsSummary) void loadSummary(); });
    return () => { cancelled = true; };
  }, [summaryLoadKey, wantsSummary, loadSummary, spec]);

  // The card's Refresh re-reads this kind exactly once, so a draft created, edited or discarded in another session
  // shows up (Codex review rounds 3-4, redesign commit 3). At the Refresh's start this kind notes how many reads it
  // had started; when the Refresh settles it reads only if none started since. A key-change read caused by the
  // collection reload (pending, in flight, or already finished) therefore covers it. The read keeps unsaved local
  // text through loadSummary's own draft-version rules.
  const refreshBaselineRef = useRef(null);
  useEffect(() => {
    if (summaryRefresh.begin) refreshBaselineRef.current = summarySequenceRef.current;
  }, [summaryRefresh.begin]);
  const handledRefreshRef = useRef(summaryRefresh.settle);
  useEffect(() => {
    if (handledRefreshRef.current === summaryRefresh.settle) return undefined;
    handledRefreshRef.current = summaryRefresh.settle;
    const baseline = refreshBaselineRef.current;
    refreshBaselineRef.current = null;
    if (baseline === null || summarySequenceRef.current > baseline) return undefined;
    if (!wantsSummary || summaryLoadedKey !== summaryLoadKey || summaryReadState === 'loading') return undefined;
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) void loadSummary(); });
    return () => { cancelled = true; };
  }, [summaryRefresh.settle]); // eslint-disable-line react-hooks/exhaustive-deps

  // The paired handler holds `busy` and checks the acknowledgment; this kind tracks only its own run.
  const summarize = async () => {
    if (!currentArtifact?.id) return;
    const generation = generationRef.current;
    summarySequenceRef.current += 1;
    setSummarizing(true);
    summaryReadErrorRef.current = false;
    setSummaryError(null);
    setSummaryNotice(null);
    try {
      const result = await requestJson(summaryPath, {
        method: 'POST',
        // Replacing names the shown draft; the server refuses to discard any other ready draft (paired summaries plan D2).
        body: { ...spec.postBody,
          expectedCurrentArtifactId: currentArtifact.id, expectedCurrentFingerprint: currentArtifact.fingerprint,
          ...(summaryDraft ? { replaceDraft: { draftId: summaryDraft.id, expectedVersion: summaryDraft.version } } : {}) },
        fallbackMessage: 'The summary could not be generated.',
      });
      if (!isCurrentSummaryRequest(generation, summaryLoadKey)) return;
      setSummary((previous) => ({ ...(previous || {}), draft: result.draft, draftMatchesTranscript: true, lastFailure: null,
        transcriptSummary: result.transcriptSummary || previous?.transcriptSummary }));
      setSummaryConflict(null);
      setSummaryLoadedKey(summaryLoadKey);
      setSummaryReadState('ready');
      changeSummaryText(result.draft?.text || '');
      setSummaryNotice(spec.readyNotice(result));
    } catch (summaryFailure) {
      if (!isCurrentSummaryRequest(generation, summaryLoadKey)) return;
      const code = summaryFailure?.payload?.code;
      // Not recorded is a durable server marker (plan D4); the reload shows it, so it is not an error.
      if (code !== 'staff_discussion_not_recorded') {
        setSummaryError(code === 'summary_draft_exists'
          ? 'A newer draft was saved elsewhere, so nothing was replaced. The latest draft is loaded; review it before summarizing again.'
          : errorMessage(summaryFailure, 'The summary could not be generated.'));
      }
      await loadSummary();
    } finally {
      if (isCurrent(generation)) setSummarizing(false);
    }
  };

  const saveSummaryDraft = async () => {
    if (summaryConflict || summaryDraft?.state !== 'ready' || busy) return null;
    const generation = generationRef.current;
    summarySequenceRef.current += 1;
    setBusy(spec.busy.save);
    summaryReadErrorRef.current = false;
    setSummaryError(null);
    setSummaryNotice(null);
    try {
      const result = await requestJson(summaryPath, {
        method: 'PATCH', body: { draftId: summaryDraft.id, expectedVersion: summaryDraft.version, text: summaryText },
        fallbackMessage: 'The draft could not be saved.',
      });
      if (!isCurrentSummaryRequest(generation, summaryLoadKey)) return null;
      setSummary((previous) => ({ ...(previous || {}), draft: result.draft }));
      changeSummaryText(result.draft?.text || '');
      setSummaryNotice('Draft saved.');
      await loadSummary({ replaceText: true });
      return result.draft;
    } catch (saveFailure) {
      if (isCurrentSummaryRequest(generation, summaryLoadKey)) setSummaryError(errorMessage(saveFailure, 'The draft could not be saved.'));
      return null;
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const discardSummaryDraft = async () => {
    if (summaryConflict || summaryDraft?.state !== 'ready' || busy) return;
    const generation = generationRef.current;
    summarySequenceRef.current += 1;
    setBusy(spec.busy.discard);
    summaryReadErrorRef.current = false;
    setSummaryError(null);
    setSummaryNotice(null);
    try {
      await requestJson(summaryPath, { method: 'DELETE', body: { draftId: summaryDraft.id, expectedVersion: summaryDraft.version },
        fallbackMessage: 'The draft could not be discarded.' });
      if (!isCurrentSummaryRequest(generation, summaryLoadKey)) return;
      changeSummaryText('');
      setSummary((previous) => ({ ...(previous || {}), draft: null, draftMatchesTranscript: false }));
      setSummaryNotice('Draft discarded.');
      await loadSummary({ replaceText: true });
    } catch (discardFailure) {
      if (isCurrentSummaryRequest(generation, summaryLoadKey)) setSummaryError(errorMessage(discardFailure, 'The draft could not be discarded.'));
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const publishSummaryDraft = async () => {
    if (summaryConflict || !summaryDraft || busy) return;
    const generation = generationRef.current;
    let draft = summaryDraft;
    if (summaryDirty) {
      draft = await saveSummaryDraft();
      if (!draft || !isCurrentSummaryRequest(generation, summaryLoadKey)) return;
    }
    summarySequenceRef.current += 1;
    setBusy(spec.busy.publish);
    summaryReadErrorRef.current = false;
    setSummaryError(null);
    setSummaryNotice(null);
    try {
      await requestJson(`${summaryPath}/publish`, { method: 'POST', body: { draftId: draft.id, expectedVersion: draft.version },
        fallbackMessage: 'The summary could not be published.' });
      if (!isCurrentSummaryRequest(generation, summaryLoadKey)) return;
      changeSummaryText('');
      setSummary((previous) => ({ ...(previous || {}), draft: null }));
      setSummaryNotice(spec.publishedNotice);
      await Promise.allSettled([loadCollection(), loadSummary({ replaceText: true }), onMaterialsChangedRef.current?.()]);
    } catch (publishFailure) {
      if (isCurrentSummaryRequest(generation, summaryLoadKey)) {
        setSummaryError(errorMessage(publishFailure, 'The summary could not be published.'));
        await Promise.allSettled([loadCollection(), loadSummary(), onMaterialsChangedRef.current?.()]);
      }
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  return {
    summary, summaryDraft, summaryText, setSummaryText: changeSummaryText, summaryDirty, summaryLocalTextPending, summaryConflict,
    summaryError, summaryNotice, summaryReadState, wantsSummary, summaryLoadKey, summaryLoadedKey, transcriptBound, summarizing,
    summarize, saveSummaryDraft, discardSummaryDraft, publishSummaryDraft, loadSummary,
  };
}

function useTranscription(requestId, { onMaterialsChanged, summaryRefresh = REFRESH_IDLE }) {
  const basePath = `${API_PATH}/${encodeURIComponent(requestId || '')}/transcriptions`;
  const [collection, setCollection] = useState(null);
  const [collectionCheckedAt, setCollectionCheckedAt] = useState(0);
  // A failed refresh keeps the last collection on screen; this marks it as not current, so a status claim (the Board
  // readiness list) can say it is unknown instead of repeating an old answer (Codex round 3, four-card commit).
  const [collectionReadFailed, setCollectionReadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [focusId, setFocusId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [correctionDetail, setCorrectionDetail] = useState(null);
  const [names, setNames] = useState({});
  const [endEdit, setEndEdit] = useState(null);
  const [attendanceEdit, setAttendanceEdit] = useState(null);
  const attendanceAttemptRef = useRef(null);
  const [suggestionPicks, setSuggestionPicks] = useState({});
  const [audioFile, setAudioFile] = useState(null);
  const [vttFile, setVttFile] = useState(null);
  const [noVttConfirmation, setNoVttConfirmation] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);
  const [busy, setBusyState] = useState(null);
  // Owned busy flags (publish, save, attendance load): each clears only if it still owns the flag, independent of the
  // editor key, so closing the editor cannot strand it and a stale action cannot release a newer one. Every other
  // setBusy disowns, so a stale owned action never releases a flag another action set.
  const busyOwnerRef = useRef(null);
  const setBusy = (value) => { busyOwnerRef.current = null; setBusyState(value); };
  const claimBusy = (value) => { const owner = {}; busyOwnerRef.current = owner; setBusyState(value); return owner; };
  const releaseBusy = (owner) => { if (busyOwnerRef.current === owner) { busyOwnerRef.current = null; setBusyState(null); } };
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [conflict, setConflict] = useState(false);
  const [closeAcknowledgedId, setCloseAcknowledgedId] = useState(null);
  const generationRef = useRef(0);
  const mountedRef = useRef(false);
  const detailSeqRef = useRef(0);
  const collectionSequenceRef = useRef(0);
  const editorKeyRef = useRef(null);
  const controllerRef = useRef(null);
  const attemptRef = useRef(null);
  const baselineRef = useRef({ key: null, names: {} });
  const onMaterialsChangedRef = useRef(onMaterialsChanged);
  useEffect(() => { onMaterialsChangedRef.current = onMaterialsChanged; }, [onMaterialsChanged]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
      detailSeqRef.current += 1;
      controllerRef.current?.abort();
    };
  }, []);
  const isCurrent = useCallback((generation) => mountedRef.current && generationRef.current === generation, []);

  const jobs = useMemo(() => [...(collection?.jobs || [])].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))), [collection?.jobs]);
  const publications = useMemo(() => (collection?.publications || []).filter((row) => row.state !== 'draft'), [collection?.publications]);
  const newestJob = jobs[0] || null;
  const focusJob = (focusId && jobs.find((job) => job.id === focusId)) || newestJob;
  const focusPublished = Boolean(focusJob) && publications.some((row) => row.inputJobId === focusJob.id && PUBLISHED_FOR_JOB.has(row.state));
  const showReview = Boolean(focusJob) && (focusId === focusJob.id || !focusPublished);
  // While a newer transcript is on its way, editing the published transcript would open the older one, so every edit
  // entry point is gated here; createMeetingCorrection refuses on the server with the same rule.
  const newerTranscriptPending = isNewerMeetingTranscriptPending({ jobs, publications });
  const selectedJob = focusJob && detail?.job?.id === focusJob.id ? detail.job : focusJob;
  const correction = correctionDetail?.correction || null;
  const content = correction ? correctionDetail.content : detail?.job?.id === focusJob?.id ? detail?.content : null;
  const speakerIds = useMemo(() => getTranscriptSpeakers(content), [content]);
  const baselineRaw = correction ? correction.speakerNames : selectedJob?.speaker_names;
  const baselineSig = JSON.stringify(Object.entries(baselineRaw || {}).sort());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const baseline = useMemo(() => seedNames(baselineRaw), [baselineSig]);
  const editorKey = correction ? `c:${correction.operationId}` : (detail?.job?.id && detail.job.id === focusJob?.id ? `j:${detail.job.id}` : null);
  const dirtyNames = speakerIds.some((id) => String(names[id] || '') !== String(baseline[id] || ''));
  // The presentation end is only editable on a correction draft. A local pick is keyed to the draft it was made on,
  // so switching drafts or saving drops it and the saved value shows through.
  const baselineEndMs = correction && Number.isSafeInteger(correction.presentationEndMs) ? correction.presentationEndMs : null;
  const presentationEndMs = correction && endEdit?.key === editorKey ? endEdit.value : baselineEndMs;
  const dirtyEnd = presentationEndMs !== baselineEndMs;
  const attendanceReview = correction?.attendanceReview || null;
  const attendanceDecision = attendanceReview?.decision || null;
  const attendanceKept = attendanceReview ? (attendanceEdit?.id === attendanceReview.id ? attendanceEdit.kept
    : (correction.discussionAttribution || attendanceDecision).rows.map(row => row.kept)) : [];
  const dirtyAttendance = Boolean(attendanceReview && attendanceEdit?.id === attendanceReview.id
    && JSON.stringify(attendanceKept) !== JSON.stringify((correction.discussionAttribution || attendanceDecision).rows.map(row => row.kept)));
  const dirty = dirtyNames || dirtyEnd || dirtyAttendance;
  const setAttendanceKept = (index, kept) => setAttendanceEdit({ id: attendanceReview.id,
    kept: attendanceKept.map((value, position) => position === index ? kept : value) });
  const previewDecision = !dirtyNames && !dirtyEnd && attendanceDecision ? { excludedSpeakerIds: attendanceDecision.rows
    .filter((row, index) => !attendanceKept[index]).flatMap(row => row.speakerIds) } : null;
  const setPresentationEndMs = (value) => setEndEdit({ key: editorKey, value: Number.isSafeInteger(value) ? value : null });

  // Seed the editor from the server whenever the edited target changes, and adopt newly arrived
  // server names (for example matching finishing) while the local draft is still untouched.
  // Names are never cleared here: only a target switch or a successful save replaces them.
  useEffect(() => {
    const previous = baselineRef.current;
    baselineRef.current = { key: editorKey, names: baseline };
    if (previous.key !== editorKey) setNames(seedNames(baseline));
    else if (!sameNames(previous.names, baseline)) setNames((current) => (sameNames(current, previous.names) ? seedNames(baseline) : current));
  }, [editorKey, baseline]);

  useEffect(() => { editorKeyRef.current = editorKey; }, [editorKey]);
  // Editing pins the run under edit so a refresh that surfaces a newer run cannot swap the editor and drop unsaved names.
  const editNames = (updater) => {
    setNames(updater);
    if (!focusId && !correction && focusJob) setFocusId(focusJob.id);
  };

  const loadCollection = useCallback(async () => {
    if (!requestId) return;
    const generation = generationRef.current;
    const sequence = ++collectionSequenceRef.current;
    const isLatest = () => isCurrent(generation) && collectionSequenceRef.current === sequence;
    setLoading(true);
    try {
      const body = await requestJson(basePath, { method: 'GET', fallbackMessage: 'Transcription status could not be loaded.' });
      if (!isLatest()) return;
      setCollection(body);
      setCollectionCheckedAt(Date.now());
      setCollectionReadFailed(false);
      setError(null);
      setConflict(false);
      setDetail((currentDetail) => {
        if (!currentDetail?.job) return currentDetail;
        const fresh = (body.jobs || []).find((job) => job.id === currentDetail.job.id);
        if (!fresh) return null;
        const safe = fresh.status === 'ready' && fresh.contentAccessAllowed === true && !fresh.cleanup_requested_at && !fresh.content_purged_at;
        if (!safe) return { job: fresh, content: null, candidates: [] };
        return Number(fresh.version) >= Number(currentDetail.job.version) ? { ...currentDetail, job: fresh } : currentDetail;
      });
    } catch (loadError) {
      if (isLatest() && loadError?.name !== 'AbortError') {
        setCollectionReadFailed(true);
        setError(errorMessage(loadError, 'Transcription status could not be loaded.'));
      }
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [basePath, isCurrent, requestId]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled && requestId) void loadCollection(); });
    return () => { cancelled = true; };
  }, [loadCollection, requestId]);

  // Site Visit C1: after a correction publish the server generates the presentation and post-presentation discussion transcripts
  // (`updating` on the current artifact). Re-read the status until it clears, for a bounded time; past the bound the
  // card gives up on "Updating…" and shows the ordinary Out of date + Regenerate.
  const serverUpdating = Boolean(collection?.currentArtifact?.presentationTranscript?.updating
    || collection?.currentArtifact?.staffDiscussionTranscript?.updating);
  const [updatingGaveUp, setUpdatingGaveUp] = useState(false);
  const transcriptUpdating = serverUpdating && !updatingGaveUp;
  const wasUpdatingRef = useRef(false);
  useEffect(() => {
    if (!serverUpdating) { setUpdatingGaveUp(false); return undefined; }
    let polls = 0;
    const timer = setInterval(() => {
      if (polls >= TRANSCRIPT_UPDATING_MAX_POLLS) { clearInterval(timer); setUpdatingGaveUp(true); return; }
      polls += 1;
      void loadCollection();
    }, TRANSCRIPT_UPDATING_POLL_MS);
    return () => clearInterval(timer);
  }, [serverUpdating, loadCollection]);
  useEffect(() => {
    // The generated rows are Board materials: refresh that list once when the work finishes.
    if (wasUpdatingRef.current && !transcriptUpdating) void onMaterialsChangedRef.current?.();
    wasUpdatingRef.current = transcriptUpdating;
  }, [transcriptUpdating]);

  const loadDetail = useCallback(async (jobId, { preserve = false } = {}) => {
    if (!requestId || !jobId) return;
    const generation = generationRef.current;
    const sequence = ++detailSeqRef.current;
    const current = () => isCurrent(generation) && detailSeqRef.current === sequence;
    if (!preserve) { setDetail(null); setSuggestionPicks({}); setCorrectionDetail(null); }
    setBusy('loading');
    try {
      const body = await requestJson(`${basePath}/${encodeURIComponent(jobId)}`, { method: 'GET', fallbackMessage: 'This run could not be opened.' });
      if (!current()) return;
      setDetail(body);
      setConflict(false);
      setError(null);
    } catch (loadError) {
      if (current() && loadError?.name !== 'AbortError') setError(errorMessage(loadError, 'This run could not be opened.'));
    } finally {
      if (current()) setBusy(null);
    }
  }, [basePath, isCurrent, requestId]);

  const loadCorrection = useCallback(async (operationId) => {
    attendanceAttemptRef.current = null;
    const generation = generationRef.current;
    const sequence = ++detailSeqRef.current;
    const current = () => isCurrent(generation) && detailSeqRef.current === sequence;
    setBusy('loading');
    try {
      const body = await requestJson(`${basePath}/corrections/${encodeURIComponent(operationId)}`, { method: 'GET', fallbackMessage: 'The speaker-name editor could not be refreshed.' });
      if (!current()) return;
      setCorrectionDetail(body);
      setConflict(false);
      setError(null);
    } catch (loadError) {
      if (current() && loadError?.name !== 'AbortError') setError(errorMessage(loadError, 'The speaker-name editor could not be refreshed.'));
    } finally {
      if (current()) setBusy(null);
    }
  }, [basePath, isCurrent]);

  useEffect(() => {
    if (!correction || attendanceReview || dirtyNames || dirtyEnd || busy || !Number.isSafeInteger(baselineEndMs)) return;
    const key = `${requestId}:${correction.operationId}:${correction.version}`;
    if (attendanceAttemptRef.current === key) return;
    attendanceAttemptRef.current = key;
    const generation = generationRef.current;
    const sequence = detailSeqRef.current;
    const target = editorKey;
    const current = () => isCurrent(generation) && sequence === detailSeqRef.current && editorKeyRef.current === target;
    const owner = claimBusy('attendance');
    requestJson(`${basePath}/corrections/${encodeURIComponent(correction.operationId)}/attendance`, {
      method: 'POST', body: { expectedVersion: correction.version }, fallbackMessage: 'Attendance could not be loaded.',
    }).then(result => {
      if (current()) setCorrectionDetail(detail => detail ? { ...detail, correction: result.correction } : detail);
    }).catch(error => {
      if (current()) setError(errorMessage(error, 'Attendance could not be loaded. Refresh to try again.'));
    }).finally(() => { if (isCurrent(generation)) releaseBusy(owner); });
  }, [correction, attendanceReview, dirtyNames, dirtyEnd, busy, baselineEndMs, requestId, editorKey, basePath, isCurrent]);

  // Load the run under review once it is readable; one attempt per run and status so a failure cannot loop.
  useEffect(() => {
    if (!showReview || correctionDetail || !focusJob) return;
    if (focusJob.status !== 'ready' || focusJob.contentAccessAllowed !== true) return;
    if (detail?.job?.id === focusJob.id) return;
    const key = `${focusJob.id}:${focusJob.status}`;
    if (attemptRef.current === key) return;
    attemptRef.current = key;
    void loadDetail(focusJob.id);
  }, [showReview, correctionDetail, focusJob, detail?.job?.id, loadDetail]);

  const reviewRun = (job) => {
    attemptRef.current = `${job.id}:${job.status}`;
    setFocusId(job.id);
    setNotice(null);
    if (job.status === 'ready' && job.contentAccessAllowed === true) void loadDetail(job.id);
    else { setDetail(null); setCorrectionDetail(null); }
  };

  const refreshReview = () => {
    if (correction) void loadCorrection(correction.operationId);
    else if (focusJob) void loadDetail(focusJob.id, { preserve: true });
  };

  const postJobAction = async (action, body, label) => {
    if (!selectedJob || !requestId) return null;
    const generation = generationRef.current;
    const jobId = selectedJob.id;
    setBusy(action);
    setError(null);
    setNotice(null);
    try {
      const result = await requestJson(`${basePath}/${encodeURIComponent(jobId)}/${action}`, { method: action === 'speakers' ? 'PATCH' : 'POST', body, fallbackMessage: `${label} could not be completed.` });
      if (!isCurrent(generation)) return null;
      if (result.job) {
        setDetail((currentDetail) => (currentDetail?.job?.id === jobId ? { ...currentDetail, job: result.job } : currentDetail));
        setCollection((currentCollection) => (currentCollection ? { ...currentCollection, jobs: currentCollection.jobs.map((job) => (job.id === result.job.id ? result.job : job)) } : currentCollection));
      }
      return result;
    } catch (actionError) {
      if (!isCurrent(generation) || actionError?.name === 'AbortError') return null;
      let refreshFailed = false;
      if (action === 'publish') {
        await loadCollection();
        try {
          const latest = await requestJson(`${basePath}/${encodeURIComponent(jobId)}`, { method: 'GET', fallbackMessage: 'Refresh before trying again.' });
          if (isCurrent(generation)) setDetail(latest);
        } catch { refreshFailed = true; }
      }
      if (isCurrent(generation)) {
        setConflict(actionError.status === 409 || refreshFailed);
        setError(errorMessage(actionError, `${label} could not be completed.`));
      }
      return null;
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const saveNames = async () => {
    if (!dirty || busy) return;
    const generation = generationRef.current;
    const targetKey = editorKey;
    if (correction) {
      const owner = claimBusy('speakers');
      setError(null);
      setNotice(null);
      try {
        const result = await requestJson(`${basePath}/corrections/${encodeURIComponent(correction.operationId)}`, {
          method: 'PATCH', body: { expectedVersion: correction.version, speakerNames: names, ...(dirtyEnd ? { presentationEndMs } : {}),
            ...(!dirtyNames && !dirtyEnd && attendanceReview ? { attendanceConfirmation: { reviewId: attendanceReview.id, kept: attendanceKept } } : {}) },
          fallbackMessage: 'Your changes could not be saved.',
        });
        if (!isCurrent(generation)) return;
        if (editorKeyRef.current !== targetKey) return;
        setCorrectionDetail((currentDetail) => (currentDetail ? { ...currentDetail, correction: result.correction } : currentDetail));
        setNames(seedNames(result.correction?.speakerNames));
        setEndEdit(null);
        setNotice('Changes saved.');
        setConflict(false);
      } catch (saveError) {
        if (isCurrent(generation) && editorKeyRef.current === targetKey) {
          setConflict(saveError?.status === 409);
          setError(errorMessage(saveError, 'Your changes could not be saved.'));
        }
      } finally {
        if (isCurrent(generation)) releaseBusy(owner);
      }
      return;
    }
    if (!dirtyNames) return;
    const result = await postJobAction('speakers', { expectedVersion: selectedJob.version, speakerNames: names }, 'Saving names');
    if (!result?.job || editorKeyRef.current !== targetKey) return;
    setNames(seedNames(result.job.speaker_names));
    setNotice('Speaker names saved.');
  };

  const announcePublication = (publication, superseded) => {
    if (publication.state === 'published' && superseded) setNotice('Published, but a newer transcript is current. The newer one is unchanged.');
    else if (publication.state === 'published') setNotice('Transcript published.');
    else if (publication.state === 'published_reconcile') setNotice('Transcript is published, but finishing the downloads did not complete. Check now under Needs attention.');
    else if (publication.state === 'unknown') setNotice('We could not confirm this publish. Check now under Needs attention.');
    else setError(`Publishing failed${publication.errorCode ? ` (reference: ${publication.errorCode})` : ''}. Try again.`);
  };

  const publishJob = async () => {
    if (!selectedJob || !collection || busy) return;
    const expected = collection.currentArtifact || null;
    const result = await postJobAction('publish', {
      expectedVersion: selectedJob.version,
      expectedCurrentArtifactId: expected?.id || null,
      expectedCurrentFingerprint: expected?.fingerprint || null,
    }, 'Publishing');
    if (!result?.publication) return;
    if (result.currentArtifact) setCollection((state) => (state ? { ...state, currentArtifact: result.currentArtifact } : state));
    announcePublication(result.publication, result.superseded);
    if (result.publication.state === 'published') setFocusId(null);
    await loadCollection();
    await onMaterialsChangedRef.current?.();
  };

  // Save the explicit human attendance review, then return its exact persisted
  // version to the durable preparation admission. Publication belongs to its worker.
  const saveReviewForPreparation = async () => {
    const artifact = correctionDetail?.currentArtifact;
    if (!correction || !artifact || dirtyNames || dirtyEnd || !attendanceReview || !speakerIds.length || correction.state !== 'draft' || busy) return null;
    if (artifact.id !== correction.expectedCurrentArtifactId || artifact.fingerprint !== correction.expectedCurrentFingerprint) {
      throw new Error('The published transcript changed. Refresh the review before preparing materials.');
    }
    const generation = generationRef.current, targetKey = editorKey;
    const owner = claimBusy('prepare-review');
    setError(null); setNotice(null);
    try {
      let saved = correction;
      if (!correction.discussionAttribution || dirtyAttendance) {
        const result = await requestJson(`${basePath}/corrections/${encodeURIComponent(correction.operationId)}`, {
          method: 'PATCH', body: { expectedVersion: correction.version, speakerNames: names,
            attendanceConfirmation: { reviewId: attendanceReview.id, kept: attendanceKept } },
          fallbackMessage: 'Attendance could not be saved. Materials preparation has not started.',
        });
        if (!isCurrent(generation) || editorKeyRef.current !== targetKey) return null;
        if (!result.correction?.operationId || !Number.isSafeInteger(result.correction.version)) throw new Error('The saved review could not be confirmed. Refresh before preparing materials.');
        saved = result.correction;
        setCorrectionDetail(detail => detail ? { ...detail, correction: saved } : detail);
      }
      if (!isCurrent(generation) || editorKeyRef.current !== targetKey) return null;
      return { kind: 'correction', operationId: saved.operationId, expectedVersion: saved.version };
    } finally { if (isCurrent(generation)) releaseBusy(owner); }
  };

  const publishCorrection = async () => {
    const artifact = correctionDetail?.currentArtifact;
    if (!correction || !artifact || dirtyNames || dirtyEnd || !attendanceReview || !speakerIds.length || correction.state !== 'draft' || busy) return;
    if (artifact.id !== correction.expectedCurrentArtifactId || artifact.fingerprint !== correction.expectedCurrentFingerprint) {
      setError('The published transcript changed after you started editing. Cancel, then choose Edit speaker names again.');
      return;
    }
    const generation = generationRef.current;
    const targetKey = editorKey;
    const owner = claimBusy('publish');
    setError(null);
    setNotice(null);
    try {
      let version = correction.version;
      if (!correction.discussionAttribution || dirtyAttendance) {
        const saved = await requestJson(`${basePath}/corrections/${encodeURIComponent(correction.operationId)}`, {
          method: 'PATCH', body: { expectedVersion: version, speakerNames: names,
            attendanceConfirmation: { reviewId: attendanceReview.id, kept: attendanceKept } }, fallbackMessage: 'Attendance could not be confirmed.',
        });
        if (!isCurrent(generation) || editorKeyRef.current !== `c:${correction.operationId}`) return;
        version = saved.correction.version;
        setCorrectionDetail(detail => detail ? { ...detail, correction: saved.correction } : detail);
      }
      const result = await requestJson(`${basePath}/corrections/${encodeURIComponent(correction.operationId)}/publish`, { method: 'POST', body: { expectedVersion: version }, fallbackMessage: 'The edited transcript could not be published.' });
      if (!isCurrent(generation) || editorKeyRef.current !== targetKey) return;
      if (result.currentArtifact) setCollection((state) => (state ? { ...state, currentArtifact: result.currentArtifact } : state));
      announcePublication(result.publication || { state: 'unknown' }, false);
      if (result.publication?.state === 'published') setNotice(result.regenerationQueued === true
        ? 'Transcript updated. The presentation and post-presentation discussion transcripts are updating automatically. Summarize again when they finish to restore the summary.'
        : 'Transcript updated. Generate the presentation and post-presentation discussion transcripts, then summarize again to restore Board derivatives.');
      setCorrectionDetail(null);
      await loadCollection();
      await onMaterialsChangedRef.current?.();
    } catch (publishError) {
      if (isCurrent(generation) && editorKeyRef.current === targetKey) {
        await loadCollection();
        if (isCurrent(generation) && editorKeyRef.current === targetKey) {
          setConflict(publishError?.status === 409);
          setError(errorMessage(publishError, 'The edited transcript could not be published.'));
        }
      }
    } finally {
      // A successful publish closes the editor (setCorrectionDetail(null)) before this runs; keying the clear to the
      // editor left every busy-disabled control greyed until a reload (live, 2026-10-10).
      if (isCurrent(generation)) releaseBusy(owner);
    }
  };

  const generatePresentationTranscript = async () => {
    const artifact = collection?.currentArtifact;
    if (!artifact?.id || busy) return;
    const generation = generationRef.current;
    setBusy('presentation-transcript');
    setError(null);
    setNotice(null);
    try {
      const result = await requestJson(`${basePath}/presentation-transcript`, {
        method: 'POST', body: { expectedCurrentArtifactId: artifact.id, expectedCurrentFingerprint: artifact.fingerprint },
        fallbackMessage: 'The presentation transcript could not be generated.',
      });
      if (!isCurrent(generation)) return;
      if (result?.currentArtifact) setCollection((state) => (state ? { ...state, currentArtifact: result.currentArtifact } : state));
      setNotice('Presentation and post-presentation discussion transcripts generated.');
      setConflict(false);
      await loadCollection();
      await onMaterialsChangedRef.current?.();
    } catch (generateError) {
      if (isCurrent(generation)) {
        await loadCollection();
        if (isCurrent(generation)) {
          setConflict(generateError?.status === 409 && generateError?.payload?.code === 'meeting_transcript_current_changed');
          setError(generateErrorMessage(generateError, 'The presentation transcript could not be generated.'));
        }
      }
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const savedDraft = (() => {
    const artifact = collection?.currentArtifact;
    if (!artifact?.bundleEditable) return null;
    return (collection?.correctionDrafts || []).find((row) => row?.state === 'draft' && row.operationId && sameId(row.sourceArtifactId, artifact.id) && new Date(row.expiresAt).getTime() > collectionCheckedAt) || null;
  })();

  const beginEditNames = async () => {
    const artifact = collection?.currentArtifact;
    if (!artifact?.bundleEditable || busy || newerTranscriptPending) return;
    if (savedDraft) {
      setSuggestionPicks({});
      setNotice(null);
      await loadCorrection(savedDraft.operationId);
      return;
    }
    const generation = generationRef.current;
    setBusy('create-draft');
    setError(null);
    try {
      const created = await requestJson(`${basePath}/materials/${encodeURIComponent(artifact.id)}/corrections`, { method: 'POST', body: {}, fallbackMessage: 'The speaker-name editor could not be opened.' });
      if (!isCurrent(generation)) return;
      if (!created.correction?.operationId) throw new Error('The speaker-name editor returned an incomplete draft. Refresh this page before trying again.');
      detailSeqRef.current += 1;
      setSuggestionPicks({});
      setCorrectionDetail(created);
      setNotice(null);
      await loadCollection();
    } catch (createError) {
      if (isCurrent(generation)) setError(errorMessage(createError, 'The speaker-name editor could not be opened.'));
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const cancelEditNames = () => { detailSeqRef.current += 1; setCorrectionDetail(null); setConflict(false); setError(null); setSuggestionPicks({}); };

  const discardRun = async (job) => {
    const cancelling = canCancelRun(job);
    if (!job || busy || !globalThis.confirm?.(cancelling ? (job.status === 'queued' ? CANCEL_CONFIRM : CANCEL_IN_FLIGHT_CONFIRM) : 'Discard this draft?')) return;
    const generation = generationRef.current;
    setBusy(cancelling ? 'cancel' : 'discard');
    setError(null);
    try {
      await requestJson(`${basePath}/${encodeURIComponent(job.id)}`, { method: 'DELETE', body: { expectedVersion: job.version }, fallbackMessage: cancelling ? 'The transcription could not be cancelled.' : 'The draft could not be discarded.' });
      if (!isCurrent(generation)) return;
      if (detail?.job?.id === job.id) setDetail(null);
      if (focusId === job.id) setFocusId(null);
      setNotice(cancelling ? 'Transcription cancelled.' : 'Draft discarded.');
      await loadCollection();
    } catch (discardError) {
      if (isCurrent(generation)) {
        const stale = discardError?.status === 409;
        if (stale && cancelling) {
          // The run had moved on since the card last loaded. Reload, then say so once: no conflict banner, since the
          // card is now current and nothing was lost (owner note 2026-10-10: stacked banners for one action).
          await loadCollection();
          if (!isCurrent(generation)) return;
          setConflict(false);
          setNotice('This transcription could not be cancelled because it had already moved on. The latest status is shown; try again if it is still running.');
          return;
        }
        setConflict(stale);
        setError(errorMessage(discardError, cancelling ? 'The transcription could not be cancelled.' : 'The draft could not be discarded.'));
      }
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const checkPublication = async (publication) => {
    if (!publication?.operationId || busy) return;
    const generation = generationRef.current;
    setBusy(`check-${publication.operationId}`);
    setError(null);
    try {
      const result = await requestJson(`${basePath}/publications/${encodeURIComponent(publication.operationId)}/reconcile`, { method: 'POST', body: {}, fallbackMessage: 'The publish could not be checked.' });
      if (!isCurrent(generation)) return;
      setNotice(result.superseded
        ? 'This publish was confirmed, but a newer transcript is current. The newer one is unchanged.'
        : result.requiresAttention ? 'This publish still needs attention.'
          : result.publication?.state === 'published' ? 'Publish confirmed. Downloads are available.' : 'Checked the saved publish record.');
      await loadCollection();
      await onMaterialsChangedRef.current?.();
    } catch (checkError) {
      if (isCurrent(generation)) setError(errorMessage(checkError, 'The publish could not be checked.'));
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const closePublication = async (publication) => {
    if (!publication?.operationId || closeAcknowledgedId !== publication.operationId || busy) return;
    const generation = generationRef.current;
    setBusy(`close-${publication.operationId}`);
    setError(null);
    try {
      const result = await requestJson(`${basePath}/publications/${encodeURIComponent(publication.operationId)}/close`, {
        method: 'POST', body: { acknowledgeRetainedFiles: true }, fallbackMessage: 'This attempt could not be closed.',
      });
      if (!isCurrent(generation)) return;
      setCloseAcknowledgedId(null);
      setNotice(result.closed ? 'The attempt is closed. Any partly saved files remain in SharePoint.'
        : result.superseded ? 'The publish was confirmed, but a newer transcript is current. The newer one is unchanged.'
          : result.requiresAttention ? 'This publish still needs attention. No files were deleted.' : 'The publish was confirmed.');
      await loadCollection();
    } catch (closeError) {
      if (isCurrent(generation)) {
        setCloseAcknowledgedId(null);
        await loadCollection();
        if (isCurrent(generation)) {
          setConflict(closeError?.status === 409);
          setError(errorMessage(closeError, 'This attempt could not be closed.'));
        }
      }
    } finally {
      if (isCurrent(generation)) setBusy(null);
    }
  };

  const chooseFiles = (files, slot) => {
    const list = Array.from(files || []);
    const isVtt = (file) => String(file?.name || '').toLowerCase().endsWith('.vtt');
    if (list.length > 1) {
      const audio = list.find((file) => !isVtt(file));
      const vtt = list.find(isVtt);
      if (audio) setAudioFile(audio);
      if (vtt) setVttFile(vtt);
    } else if (slot === 'vtt') setVttFile(list[0] || null);
    else setAudioFile(list[0] || null);
    setError(null);
  };

  const confirmNoVtt = noVttConfirmation?.audio === audioFile && noVttConfirmation?.vtt === vttFile;
  const uploadAndStart = async () => {
    if (!audioFile || audioFormat(audioFile) || busy || !requestId) return;
    if (audioFile.size < 1 || audioFile.size > MAX_AUDIO_BYTES) {
      setError(`Choose an audio recording no larger than ${MAX_TRANSCRIPTION_MIB} MiB.`);
      return;
    }
    if (vttFile && vttFormat(vttFile)) return;
    if (!vttFile && !confirmNoVtt) {
      setNoVttConfirmation({ audio: audioFile, vtt: vttFile });
      return;
    }
    setNoVttConfirmation(null);
    const contentType = audioFile.type || (audioFile.name.toLowerCase().endsWith('.m4a') ? 'audio/mp4' : 'audio/mpeg');
    const generation = generationRef.current;
    const controller = new AbortController();
    let startRequested = false;
    controllerRef.current?.abort();
    controllerRef.current = controller;
    setBusy('upload');
    setError(null);
    setNotice(null);
    setUploadProgress(0);
    try {
      const idempotencyKey = globalThis.crypto?.randomUUID?.();
      if (!idempotencyKey) throw new Error('This browser cannot create a secure upload request. Use a current browser and try again.');
      const prepared = await requestJson(basePath, {
        method: 'POST', signal: controller.signal,
        body: {
          filename: audioFile.name, contentType, bytes: audioFile.size, idempotencyKey, providerRegion: 'us',
          ...(vttFile ? { zoomTranscript: { contentType: 'text/vtt', bytes: vttFile.size } } : {}),
        },
        fallbackMessage: 'A private upload could not be prepared.',
      });
      if (!isCurrent(generation)) return;
      const job = prepared.job;
      const upload = prepared.upload;
      if (!job?.id || !Number.isInteger(job.version) || typeof upload?.token !== 'string' || !upload.token || typeof upload?.pathname !== 'string' || !upload.pathname || upload.access !== 'private') {
        throw new Error('The private upload service returned an incomplete response. Refresh this page before trying again.');
      }
      if (audioFile.size > upload.maximumSizeInBytes) throw new Error('The recording exceeds the private upload limit. Choose a smaller file.');
      if (vttFile && (!upload.zoomTranscript?.pathname || !upload.zoomTranscript?.token)) {
        throw new Error('The private upload service did not return an upload for the Zoom captions. Refresh this page before trying again.');
      }
      if (vttFile && !Number.isInteger(upload.zoomTranscript.maximumSizeInBytes)) throw new Error('The private upload service returned an incomplete response for the Zoom captions. Refresh this page before trying again.');
      if (vttFile && vttFile.size > upload.zoomTranscript.maximumSizeInBytes) throw new Error('The Zoom captions exceed the private upload limit. Choose a smaller file.');
      const { put } = await import('@vercel/blob/client');
      if (!isCurrent(generation)) return;
      await put(upload.pathname, audioFile, {
        access: 'private', token: upload.token, multipart: true, contentType,
        abortSignal: controller.signal,
        onUploadProgress: ({ percentage }) => { if (isCurrent(generation)) setUploadProgress(Math.max(0, Math.min(100, Math.round(percentage)))); },
      });
      if (!isCurrent(generation)) return;
      if (vttFile && upload.zoomTranscript) {
        setBusy('upload-captions');
        await put(upload.zoomTranscript.pathname, vttFile, {
          access: 'private', token: upload.zoomTranscript.token, contentType: 'text/vtt',
          abortSignal: controller.signal,
        });
        if (!isCurrent(generation)) return;
      }
      startRequested = true;
      setBusy('starting');
      const started = await requestJson(`${basePath}/${encodeURIComponent(job.id)}/start`, {
        method: 'POST', signal: controller.signal,
        body: { expectedVersion: job.version },
        fallbackMessage: 'The recording uploaded, but the transcription start needs attention.',
      });
      if (!isCurrent(generation)) return;
      if (!started.job?.id || !Number.isInteger(started.job.version)) {
        const uncertainResult = new Error('The recording uploaded, but we could not confirm transcription started.');
        uncertainResult.status = 0;
        throw uncertainResult;
      }
      setAudioFile(null);
      setVttFile(null);
      setAcknowledged(false);
      setUploadProgress(null);
      setFocusId(null);
      setNotice(started.job.status === 'submission_uncertain' || started.job.needsAttention
        ? 'We could not confirm transcription started. Do not upload the same recording again until this run has been checked.'
        : 'Transcription started. Refresh to see its latest status.');
      await loadCollection();
    } catch (uploadFailure) {
      if (!isCurrent(generation) || uploadFailure?.name === 'AbortError') return;
      const uncertain = startRequested && (uploadFailure?.status === 0 || uploadFailure?.status >= 500 || uploadFailure?.payload?.code === 'transcription_dispatch_pending' || uploadFailure?.payload?.code === 'transcription_submission_uncertain');
      await loadCollection();
      setUploadProgress(null);
      setError(uncertain
        ? `${uploadFailure.message || 'We could not confirm transcription started.'} Refresh to check this run before starting another transcription.`
        : errorMessage(uploadFailure, 'The recording could not be uploaded.'));
    } finally {
      if (isCurrent(generation)) setBusy(null);
      if (controllerRef.current === controller) controllerRef.current = null;
    }
  };

  // ---- Summaries: one hook per kind, sharing the generation guard and `busy`. ----
  const summaryHookArgs = { requestId, basePath, currentArtifact: collection?.currentArtifact || null,
    busy, setBusy, generationRef, isCurrent, loadCollection, onMaterialsChangedRef, summaryRefresh };
  const presentationSummary = useSummaryKind('presentation', summaryHookArgs);
  const discussionSummary = useSummaryKind('discussion', summaryHookArgs);
  const summaryHooks = { presentation: presentationSummary, discussion: discussionSummary };
  const pairedSummaryKinds = SUMMARY_KIND_ORDER.filter((kind) => pairedSummaryEligible(summaryHooks[kind]));

  // One lock for the whole run (plan D9): `busy` clears only after every kind's POST settles, and each kind's
  // result lands on its own. A single-kind Try again or Summarize again goes through here with one kind.
  const summarizeKinds = async (kinds) => {
    const runs = kinds.map((kind) => summaryHooks[kind]).filter(Boolean);
    if (!collection?.currentArtifact?.id || busy || !runs.length) return;
    const generation = generationRef.current;
    setBusy('summarize');
    try {
      await Promise.allSettled(runs.map((run) => run.summarize()));
    } finally {
      if (isCurrent(generation)) {
        setBusy(null);
      }
    }
  };

  return {
    presentationSummary, discussionSummary, pairedSummaryKinds, summarizeKinds,
    basePath, collection, collectionCheckedAt, collectionCurrent: Boolean(collection) && !collectionReadFailed, savedDraft, loading, jobs, publications, newestJob, focusJob, showReview, selectedJob,
    attendanceReview, attendanceDecision, attendanceKept, setAttendanceKept, previewDecision,
    correction, correctionDetail, content, speakerIds, names, setNames: editNames, baseline, dirtyNames, dirtyEnd, dirty, presentationEndMs, setPresentationEndMs, suggestionPicks, setSuggestionPicks,
    detail, audioFile, vttFile, setVttFile, acknowledged, setAcknowledged, uploadProgress, busy, error, notice, conflict,
    closeAcknowledgedId, setCloseAcknowledgedId, confirmNoVtt, setNoVttConfirmation,
    newerTranscriptPending, transcriptUpdating, loadCollection, reviewRun, refreshReview, saveNames, saveReviewForPreparation, closePreparedReview: operationId => setCorrectionDetail(detail => detail?.correction?.operationId === operationId ? null : detail), publishJob, publishCorrection, generatePresentationTranscript, beginEditNames, cancelEditNames,
    discardRun, checkPublication, closePublication, chooseFiles, uploadAndStart,
  };
}

// Import from Zoom (Stage 3a, docs/plans/ZOOM_RECORDING_IMPORT_PLAN_2026-10-08.md). The list is fetched only when staff
// open the panel, never on mount. Anything other than `available === true` means unavailable, so existing mocks and
// environments without Zoom keep today's step 1. Every async write is dropped when the card changed or unmounted.
const COPY_ACTIVE_STATES = new Set(['queued', 'copying', 'registering']);
const COPY_POLL_MS = 10_000;
// Status re-reads while the server generates transcripts after a correction publish. The bound covers the worker's
// 1 and 5 minute retry waits (90 x 15 s is about 22 minutes).
const TRANSCRIPT_UPDATING_POLL_MS = 15_000;
const TRANSCRIPT_UPDATING_MAX_POLLS = 90;
const megabytes = (value) => `${Math.round((Number(value) || 0) / 1_000_000).toLocaleString()} MB`;
const copyPercent = (copy) => (copy.declaredSize > 0 ? Math.max(0, Math.min(100, Math.floor((copy.bytesConfirmed / copy.declaredSize) * 100))) : 0);

// Plain-language start errors by code. Server messages never carry ids, but the copy here is owned by the card.
const VIDEO_START_MESSAGES = {
  zoom_video_copy_active: 'Another video is already being copied for this request. Wait for it to finish or cancel it.',
  zoom_video_copy_in_progress: 'Another video is already being copied for this request. Wait for it to finish or cancel it.',
  zoom_video_reconciliation_pending: 'An earlier copy is still being checked. Try again in a few minutes.',
  zoom_video_winner_unversioned: 'The current recording cannot be replaced from here. Upload the video manually.',
  zoom_video_missing: 'That meeting has no video recording yet.',
  zoom_video_segmented: 'That meeting was recorded in several video parts. Upload the video manually.',
  zoom_video_too_large: 'That video is too large to copy. Upload it manually.',
  zoom_video_copy_not_available: 'Video copy is not available.',
};

// Why a copy stopped, by failure-code family. Unknown codes get the generic line.
function videoFailureMessage(code) {
  const value = String(code || '');
  if (value === 'zoom_video_recording_replaced') return 'A newer recording was saved while the video was copying, so the copy was not used.';
  if (value === 'zoom_video_receipt_conflict') return 'This video was already copied for this request, so this copy was not used.';
  if (value === 'request_document_actor_unavailable') return 'The staff account that started this copy could not be used. Ask an administrator to check it.';
  if (value === 'zoom_recording_changed' || value === 'zoom_video_host_not_approved') return 'The recording in Zoom changed or is no longer available, so the copy stopped.';
  if (/^zoom_(download_denied|download_invalid|range_unsupported|not_found|auth_failed|unavailable|rate_limited)$/.test(value)) return 'Zoom would not provide the video. Try again in a few minutes.';
  if (/^zoom_video_(session|upload|cancel|registration|receipt|path)/.test(value)) return 'The video could not be saved to SharePoint. Try again.';
  return 'The video copy did not finish. Try again.';
}

function useZoomImport(requestId, { onImported, jobsSignature, onVideoCopied }) {
  const basePath = `${API_PATH}/${encodeURIComponent(requestId || '')}`;
  const [status, setStatus] = useState('idle'); // idle | loading | available | unavailable | failed
  const [windowDays, setWindowDays] = useState(30);
  const [meetings, setMeetings] = useState([]);
  const [selectedUuid, setSelectedUuid] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const lastSignatureRef = useRef(jobsSignature);
  const generationRef = useRef(0);
  const mountedRef = useRef(false);
  const listSequenceRef = useRef(0);
  const onImportedRef = useRef(onImported);
  useEffect(() => { onImportedRef.current = onImported; }, [onImported]);
  // Stage 3b video copy. Anything other than `available === true` means off. `copies` is newest first.
  const [copyAvailable, setCopyAvailable] = useState(false);
  const [copies, setCopies] = useState([]);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoMessage, setVideoMessage] = useState(null); // { origin, tone, text }
  const [confirm, setConfirm] = useState(null); // { meetingUuid, winner, origin, withAudio }
  const copiesRef = useRef([]);
  const copySequenceRef = useRef(0);
  const onVideoCopiedRef = useRef(onVideoCopied);
  useEffect(() => { onVideoCopiedRef.current = onVideoCopied; }, [onVideoCopied]);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; generationRef.current += 1; listSequenceRef.current += 1; copySequenceRef.current += 1; };
  }, []);
  // The card is keyed by requestId, so a different request remounts this hook with a clean panel.
  const isCurrent = useCallback((generation) => mountedRef.current && generationRef.current === generation, []);

  const loadList = useCallback(async ({ quiet = false } = {}) => {
    if (!requestId) return;
    const generation = generationRef.current;
    const sequence = ++listSequenceRef.current;
    const isLatest = () => isCurrent(generation) && listSequenceRef.current === sequence;
    if (!quiet) setStatus('loading'); else setRefreshing(true);
    try {
      const body = await requestJson(`${basePath}/zoom-recordings`, { method: 'GET', fallbackMessage: 'Zoom recordings could not be loaded.' });
      if (!isLatest()) return;
      if (body?.available === true && Array.isArray(body.meetings)) {
        setMeetings(body.meetings);
        setWindowDays(Number.isInteger(body.windowDays) ? body.windowDays : 30);
        setStatus('available');
      } else if (!quiet) setStatus('unavailable');
    } catch (loadError) {
      if (isLatest() && loadError?.name !== 'AbortError' && !quiet) setStatus('failed');
    } finally {
      if (isLatest()) setRefreshing(false);
    }
  }, [basePath, isCurrent, requestId]);

  // Read-only Postgres snapshot (no Zoom call). Dropped when the card changed or a newer read started.
  const loadCopies = useCallback(async () => {
    if (!requestId) return;
    const generation = generationRef.current;
    const sequence = ++copySequenceRef.current;
    try {
      const body = await requestJson(`${basePath}/zoom-video-copies`, { method: 'GET', fallbackMessage: 'Video copies could not be loaded.' });
      if (!isCurrent(generation) || copySequenceRef.current !== sequence) return;
      const next = body?.available === true && Array.isArray(body.copies)
        ? body.copies.filter((copy) => copy && typeof copy.id === 'string' && typeof copy.state === 'string').map((copy) => ({
          id: copy.id, meetingUuid: typeof copy.meetingUuid === 'string' ? copy.meetingUuid : '', state: copy.state,
          needsVerification: copy.needsVerification === true,
          bytesConfirmed: Number(copy.bytesConfirmed) || 0, declaredSize: Number(copy.declaredSize) || 0,
          failureCode: typeof copy.failureCode === 'string' ? copy.failureCode : null, cancelRequested: copy.cancelRequested === true,
          createdAt: copy.createdAt || null,
        })) : [];
      const finished = copiesRef.current.some((old) => COPY_ACTIVE_STATES.has(old.state) && next.some((copy) => copy.id === old.id && copy.state === 'copied'));
      copiesRef.current = next;
      setCopyAvailable(body?.available === true && Array.isArray(body.copies));
      setCopies(next);
      if (finished) { void onVideoCopiedRef.current?.(); }
    } catch {
      // Keep what is shown; the next poll or action retries.
    }
  }, [basePath, isCurrent, requestId]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadCopies(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCopies]);
  const hasActiveCopy = copies.some((copy) => COPY_ACTIVE_STATES.has(copy.state));
  // Poll only while a copy is running; the interval is cleared on a terminal state and on unmount.
  useEffect(() => {
    if (!hasActiveCopy) return undefined;
    const timer = setInterval(() => { void loadCopies(); }, COPY_POLL_MS);
    return () => clearInterval(timer);
  }, [hasActiveCopy, loadCopies]);
  const currentCopy = [...copies].sort((a, b) => Number(COPY_ACTIVE_STATES.has(b.state)) - Number(COPY_ACTIVE_STATES.has(a.state))
    || String(b.createdAt || '').localeCompare(String(a.createdAt || '')))[0] || null;
  const copyForMeeting = (meeting) => {
    const known = copies.find((copy) => copy.meetingUuid === meeting.meetingUuid);
    if (known) return known;
    const listed = meeting.video?.copy;
    return listed && typeof listed.state === 'string'
      ? { id: listed.id, meetingUuid: meeting.meetingUuid, state: listed.state, needsVerification: listed.needsVerification === true, bytesConfirmed: 0, declaredSize: Number(meeting.video.bytes) || 0, failureCode: listed.failureCode || null, cancelRequested: false }
      : null;
  };
  const videoStartable = (meeting) => {
    if (!copyAvailable || hasActiveCopy || !meeting?.video || meeting.video.tooLarge || meeting.video.segmented) return false;
    const copy = copyForMeeting(meeting);
    return !copy || copy.state === 'failed' || copy.state === 'cancelled' || (copy.state === 'copied' && copy.needsVerification === true);
  };

  // One POST for the video start. Returns { outcome: started | confirm | stale | error | dropped }.
  const startVideo = async (meetingUuid, replaces, generation, origin) => {
    try {
      const body = await requestJson(`${basePath}/zoom-video-copies`, {
        method: 'POST', body: { action: 'start', meetingUuid, replaces }, fallbackMessage: 'The video copy could not be started.',
      });
      if (!isCurrent(generation)) return { outcome: 'dropped' };
      if (body?.copy && typeof body.copy.id === 'string') {
        const placeholder = { id: body.copy.id, meetingUuid, state: String(body.copy.state || 'queued'), bytesConfirmed: 0, declaredSize: 0, failureCode: null, cancelRequested: false, createdAt: new Date().toISOString() };
        copiesRef.current = [placeholder, ...copiesRef.current.filter((copy) => copy.id !== placeholder.id)];
        setCopies(copiesRef.current);
      }
      setVideoMessage({ origin, tone: 'info', text: body?.verified ? 'Video verified. You can now create the presentation video.' : body?.replayed ? 'This video was already copied.' : 'Video copy started. This can take several minutes. You can leave this page.' });
      void loadCopies();
      return { outcome: 'started' };
    } catch (startError) {
      if (!isCurrent(generation) || startError?.name === 'AbortError') return { outcome: 'dropped' };
      const code = startError?.payload?.code;
      const winner = startError?.payload?.winner;
      if (code === 'zoom_video_replace_confirmation_required' && winner && typeof winner.artifactId === 'string' && Number.isSafeInteger(winner.slotVersion)) {
        return { outcome: 'confirm', winner };
      }
      if (code === 'zoom_video_replace_stale') return { outcome: 'stale' };
      setVideoMessage({ origin, tone: 'error', text: VIDEO_START_MESSAGES[code] || startError?.message || 'The video copy could not be started.' });
      void loadCopies();
      return { outcome: 'error' };
    }
  };

  // Copy video on its own (earlier imports, transcription off, no audio) and Try again.
  const copyVideo = async (meetingUuid, origin) => {
    if (busy || videoBusy || !requestId) return;
    const generation = generationRef.current;
    setVideoBusy(true);
    setVideoMessage(null);
    setConfirm(null);
    try {
      const result = await startVideo(meetingUuid, null, generation, origin);
      if (result.outcome === 'confirm' && isCurrent(generation)) setConfirm({ meetingUuid, winner: result.winner, origin, withAudio: false });
    } finally {
      if (isCurrent(generation)) setVideoBusy(false);
    }
  };

  const cancelCopy = async (copyId) => {
    if (videoBusy || !requestId) return;
    const generation = generationRef.current;
    setVideoBusy(true);
    setVideoMessage(null);
    try {
      await requestJson(`${basePath}/zoom-video-copies`, { method: 'POST', body: { action: 'cancel', copyId }, fallbackMessage: 'The video copy could not be cancelled.' });
    } catch (cancelError) {
      if (isCurrent(generation) && cancelError?.name !== 'AbortError') {
        setVideoMessage({ origin: 'block', tone: 'error', text: cancelError?.payload?.code === 'zoom_video_copy_saving'
          ? 'The video is being saved and can no longer be cancelled.' : (cancelError?.message || 'The video copy could not be cancelled.') });
      }
    } finally {
      if (isCurrent(generation)) { setVideoBusy(false); void loadCopies(); }
    }
  };

  const openPanel = useCallback(() => { void loadList(); }, [loadList]);
  // Returns the read so the card Refresh can wait for it (Codex review round 5, redesign commit 3).
  const refresh = useCallback(() => loadList({ quiet: true }), [loadList]);

  // Once the panel has been opened, a real change in the transcription jobs (id and status) quietly reloads the list so
  // meeting states follow the server. Nothing is fetched while the panel has never been opened, and an unchanged
  // signature never refetches.
  useEffect(() => {
    if (status !== 'available') { lastSignatureRef.current = jobsSignature; return; }
    if (lastSignatureRef.current === jobsSignature) return;
    lastSignatureRef.current = jobsSignature;
    void loadList({ quiet: true });
  }, [status, jobsSignature, loadList]);

  // The existing audio import POST, unchanged in behavior. Its result and error are its own.
  const sendAudio = async (meeting, generation) => {
    try {
      const body = await requestJson(`${basePath}/zoom-imports`, {
        method: 'POST', body: { meetingUuid: meeting.meetingUuid },
        fallbackMessage: 'The Zoom import could not be completed.',
      });
      if (!isCurrent(generation)) return;
      const result = body?.import;
      setMeetings((current) => current.map((item) => (item.meetingUuid === meeting.meetingUuid && result
        ? { ...item, import: { state: result.state, jobId: body?.job?.id || null, failureCode: result.failureCode || null } } : item)));
      setSelectedUuid(null);
      setAcknowledged(false);
      await onImportedRef.current?.();
    } catch (importError) {
      if (!isCurrent(generation)) return;
      setError(importError?.message || 'The Zoom import could not be completed.');
      void loadList({ quiet: true });
    }
  };

  // Import starts the audio import and the video copy as two independent POSTs. When the video start needs the replace
  // confirmation, nothing else is sent until staff confirm.
  const importSelected = async () => {
    const meeting = meetings.find((item) => item.meetingUuid === selectedUuid);
    if (!meeting || busy || videoBusy || !requestId) return;
    const generation = generationRef.current;
    setBusy(true);
    setError(null);
    setVideoMessage(null);
    setConfirm(null);
    try {
      if (videoStartable(meeting)) {
        const result = await startVideo(meeting.meetingUuid, null, generation, 'picker');
        if (result.outcome === 'confirm') {
          if (isCurrent(generation)) setConfirm({ meetingUuid: meeting.meetingUuid, winner: result.winner, origin: 'picker', withAudio: true });
          return;
        }
        if (result.outcome === 'dropped') return;
      }
      await sendAudio(meeting, generation);
    } finally {
      if (isCurrent(generation)) setBusy(false);
    }
  };

  // Declining keeps the current file: the video is not copied, but an Import still imports the audio.
  const declineReplace = async () => {
    const pending = confirm;
    setConfirm(null);
    if (!pending?.withAudio || busy || videoBusy || !requestId) return;
    const meeting = meetings.find((item) => item.meetingUuid === pending.meetingUuid);
    if (!meeting) return;
    const generation = generationRef.current;
    setBusy(true);
    setError(null);
    setVideoMessage({ origin: pending.origin, tone: 'info', text: 'The current recording file was kept. The video was not copied.' });
    try {
      await sendAudio(meeting, generation);
    } finally {
      if (isCurrent(generation)) setBusy(false);
    }
  };
  const confirmReplace = async () => {
    const pending = confirm;
    if (!pending || busy || videoBusy || !requestId) return;
    const generation = generationRef.current;
    setConfirm(null);
    setVideoMessage(null);
    setError(null);
    if (pending.withAudio) setBusy(true); else setVideoBusy(true);
    try {
      let result = await startVideo(pending.meetingUuid, { artifactId: pending.winner.artifactId, slotVersion: pending.winner.slotVersion }, generation, pending.origin);
      if (result.outcome === 'stale') {
        // The current recording changed: reload and ask again with the new file.
        void loadList({ quiet: true });
        result = await startVideo(pending.meetingUuid, null, generation, pending.origin);
      }
      if (result.outcome === 'confirm') {
        if (isCurrent(generation)) setConfirm({ ...pending, winner: result.winner });
        return;
      }
      if (result.outcome === 'dropped') return;
      if (pending.withAudio) {
        const meeting = meetings.find((item) => item.meetingUuid === pending.meetingUuid);
        if (meeting) await sendAudio(meeting, generation);
      }
    } finally {
      if (isCurrent(generation)) { setBusy(false); setVideoBusy(false); }
    }
  };

  return {
    status, windowDays, meetings, selectedUuid, setSelectedUuid, acknowledged, setAcknowledged, busy, error,
    openPanel, importSelected, refresh, refreshing,
    copyAvailable, hasActiveCopy, currentCopy, copyForMeeting, videoStartable, videoBusy, videoMessage, confirm,
    copyVideo, cancelCopy, confirmReplace, declineReplace,
  };
}

// ---------------------------------------------------------------------------
// Presentation
// ---------------------------------------------------------------------------

function SpeakerEditor({ t, alignment, readOnly }) {
  const { content, names, setNames, suggestionPicks, setSuggestionPicks, speakerIds, correctionDetail, collection, busy } = t;
  const candidates = useMemo(() => {
    const result = new Map();
    const detail = correctionDetail || t.detail;
    const zoom = detail?.zoomCandidates || [];
    const requestPeople = correctionDetail?.candidates || t.detail?.candidates || collection?.candidates || [];
    for (const candidate of [...zoom, ...requestPeople]) {
      if (candidate?.id && candidate?.displayName) result.set(candidate.id, candidate);
    }
    return [...result.values()];
  }, [correctionDetail, t.detail, collection?.candidates]);
  const grouped = useMemo(() => {
    const sources = new Map();
    for (const candidate of candidates) {
      const source = SOURCE_LABELS[candidate.source] || 'Other suggestions';
      if (!sources.has(source)) sources.set(source, []);
      sources.get(source).push(candidate);
    }
    return [...sources.entries()];
  }, [candidates]);
  const turns = groupTranscriptByTurn(content, names || {});
  const excerpts = new Map(speakerIds.map((id) => {
    const text = turns.find((turn) => turn.speaker === id)?.text || '';
    return [id, text.length > 240 ? `${text.slice(0, 240).trimEnd()}…` : text];
  }));
  const matches = alignment?.speakers || {};
  const suggestions = alignment?.suggestions || {};
  const disabled = Boolean(busy) || readOnly;
  const unavailable = Object.entries(collection?.candidateSources || {}).filter(([, value]) => value?.status === 'unavailable');
  if (!speakerIds.length) return <p className="mt-4 text-sm text-gray-700">No timed speaker turns were detected, so this text cannot be published as a timed transcript.</p>;
  return (
    <div className="mt-4" aria-label="Speakers">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-950">Speakers ({speakerIds.length})</h4>
        <p className="text-xs text-gray-600">Pick a suggestion or type a name. Suggestions only fill the field.</p>
      </div>
      {['partial', 'unavailable'].includes((correctionDetail || t.detail)?.zoomCandidateStatus) && <p className="mt-2 text-xs text-amber-900">Zoom participants are unavailable. Choose a request contact or type a name.</p>}
      {unavailable.length > 0 && <p className="mt-2 text-xs text-amber-900">Some name suggestions are unavailable ({unavailable.map(([source]) => SOURCE_LABELS[source] || source).join(', ')}). You can still type names.</p>}
      <div className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
        {speakerIds.map((speaker, index) => {
          const match = matches[speaker];
          const rowSuggestions = !match?.name && Array.isArray(suggestions[speaker]) ? suggestions[speaker] : [];
          const controlId = `recording-transcript-speaker-${index}`;
          return (
            <div key={speaker} className="grid min-w-0 gap-2 py-3 sm:grid-cols-[minmax(9rem,0.8fr)_minmax(0,1.2fr)] sm:items-start" data-testid={`speaker-row-${speaker}`}>
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
                  Speaker {speaker}
                  {match?.name
                    ? <Chip tone="green">Matched from Zoom captions{typeof match.confidence === 'number' ? ` · ${Math.round(match.confidence * 100)}%` : ''}</Chip>
                    : !String(names[speaker] || '').trim() ? <Chip>Unnamed</Chip> : null}
                </p>
                <p className="mt-1 break-words text-xs leading-5 text-gray-600">{excerpts.get(speaker) || 'No excerpt available.'}</p>
              </div>
              <div className="grid min-w-0 gap-2">
                <label htmlFor={`${controlId}-name`} className="block text-xs font-medium text-gray-700">
                  Name for Speaker {speaker}
                  <input
                    id={`${controlId}-name`}
                    value={names[speaker] || ''}
                    disabled={disabled}
                    maxLength={80}
                    onChange={(event) => { setSuggestionPicks((c) => ({ ...c, [speaker]: '' })); setNames((c) => ({ ...c, [speaker]: event.target.value })); }}
                    className={INPUT}
                  />
                </label>
                {rowSuggestions.length > 0 && <div className="flex flex-wrap items-center gap-2">
                  {rowSuggestions.map((name) => (
                    <Button size="sm" variant="outline" key={name} type="button" disabled={disabled} onClick={() => setNames((c) => ({ ...c, [speaker]: name }))}>Use {name}</Button>
                  ))}
                </div>}
                {candidates.length > 0 && <label htmlFor={`${controlId}-pick`} className="block text-xs font-medium text-gray-700">
                  {candidates.some(candidate => candidate.source === 'zoom_participant') ? 'People on the call or request' : 'People on this request'}
                  <select
                    id={`${controlId}-pick`}
                    disabled={disabled}
                    value={suggestionPicks[speaker] || ''}
                    onChange={(event) => {
                      const match2 = candidates.find((candidate) => candidate.id === event.target.value);
                      setSuggestionPicks((c) => ({ ...c, [speaker]: event.target.value }));
                      if (match2) setNames((c) => ({ ...c, [speaker]: match2.displayName }));
                    }}
                    className={INPUT}
                  >
                    <option value="">Choose a person…</option>
                    {grouped.map(([source, items]) => (
                      <optgroup key={source} label={source}>
                        {items.map((candidate) => {
                          const repeats = candidates.filter((item) => item.displayName === candidate.displayName).length > 1;
                          const position = repeats ? items.filter((item) => item.displayName === candidate.displayName).findIndex((item) => item.id === candidate.id) + 1 : null;
                          return <option key={candidate.id} value={candidate.id}>{candidate.displayName}{repeats ? ` · ${source} ${position}` : ''}</option>;
                        })}
                      </optgroup>
                    ))}
                  </select>
                </label>}
              </div>
            </div>
          );
        })}
      </div>
      {Number.isInteger(alignment?.reassignedCount) && alignment.reassignedCount > 0 && (
        <p className="mt-2 text-xs text-gray-600">{alignment.reassignedCount === 1 ? 'One transcript turn was' : `${alignment.reassignedCount} transcript turns were`} reattributed to the speaker the Zoom captions show at that moment.</p>
      )}
    </div>
  );
}

function clip(text, max) {
  const value = String(text || '');
  return value.length > max ? `${value.slice(0, max).trimEnd()}…` : value;
}

function PresentationEndEditor({ t, readOnly, editionManaged = false }) {
  const { content, names, presentationEndMs, setPresentationEndMs, busy } = t;
  const proposed = t.correctionDetail?.presentationEnd?.proposed || null;
  const turns = useMemo(() => groupTranscriptByTurn(content, names || {}), [content, names]);
  if (!turns.length) return null;
  const turnName = (turn) => String(turn.speakerName || '').trim() || (turn.speaker !== null && turn.speaker !== undefined ? `Speaker ${turn.speaker}` : 'Unlabelled');
  const selected = Number.isSafeInteger(presentationEndMs) ? presentationEndMs : null;
  const exact = selected === null ? -1 : turns.findIndex((turn) => turn.end === selected);
  const index = selected === null ? -1 : exact >= 0 ? exact : turns.findIndex((turn) => turn.end >= selected);
  const chosen = index >= 0 ? turns[index] : null;
  const next = index >= 0 ? turns[index + 1] || null : null;
  const proposedName = proposed ? (String(names?.[proposed.speakerId] || '').trim() || `Speaker ${proposed.speakerId}`) : null;
  const disabled = Boolean(busy) || readOnly;
  return (
    <div className="mt-5" data-testid="presentation-end-editor">
      <h4 className="text-sm font-semibold text-gray-950">Presentation end in recording</h4>
      <p className="mt-1 text-xs text-gray-600">Choose the last turn of the presentation in the recording. This is a recording position, not the scheduled event end. The Board link shows the transcript only up to this point.</p>
      {proposed && Number.isSafeInteger(proposed.endMs) && proposed.endMs !== selected && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-gray-900">
          <span>Proposed: {formatTranscriptTurnTime(proposed.endMs)} — last turn by {proposedName}</span>
          <Button size="sm" variant="outline" type="button" disabled={disabled} onClick={() => setPresentationEndMs(proposed.endMs)}>Use proposed</Button>
        </div>
      )}
      {(proposed?.skipped || []).filter((line) => Number.isSafeInteger(line?.endMs)).map((line) => (
        <div key={`skipped-${line.endMs}`} className="mt-2" data-testid="presentation-end-skipped">
          <Notice tone="info">
            Skipped a short line attributed to {String(names?.[line.speakerId] || '').trim() || `Speaker ${line.speakerId}`} at {formatTranscriptTurnTime(line.startMs)}: “{clip(line.text, 80)}” It came {Math.round(line.gapMs / 60_000)} minutes after the last longer applicant line, so it may belong to someone else.
          </Notice>
          {line.endMs !== selected && <Button size="sm" variant="outline" type="button" disabled={disabled} onClick={() => setPresentationEndMs(line.endMs)} className="mt-2">Use this line instead</Button>}
        </div>
      ))}
      <label className="mt-2 block text-xs font-medium text-gray-700">
        Last presentation turn in recording
        <select
          aria-label="Last presentation turn in recording"
          value={selected === null ? '' : String(selected)}
          disabled={disabled}
          onChange={(event) => setPresentationEndMs(event.target.value === '' ? null : Number(event.target.value))}
          className={INPUT}
        >
          <option value="">Not confirmed</option>
          {chosen && exact < 0 && <option value={String(selected)}>{formatTranscriptTurnTime(selected)} · within a turn</option>}
          {turns.map((turn, turnIndex) => (
            <option key={`${turn.start}-${turn.end}-${turnIndex}`} value={String(turn.end)}>
              {formatTranscriptTurnTime(turn.end)} · {turnName(turn)}: {clip(turn.text, 60)}
            </option>
          ))}
        </select>
      </label>
      {chosen && (
        <div className="mt-2 space-y-2 text-xs leading-5 text-gray-700">
          <p className="break-words"><span className="font-semibold text-gray-900">Last presentation turn in recording:</span> {clip(chosen.text, 240)}</p>
          {next && <p className="break-words"><span className="font-semibold text-gray-900">Post-presentation discussion begins:</span> {clip(next.text, 240)}</p>}
        </div>
      )}
      {selected === null && <p className="mt-2 text-xs text-gray-600">Not confirmed. The Board link shows no transcript.</p>}
      {selected !== null && (t.dirtyNames || t.dirtyEnd) && <p className="mt-3 text-xs text-gray-600">Save changes to review attendance.</p>}
      {t.attendanceReview && !t.dirtyNames && !t.dirtyEnd && <fieldset className="mt-4 space-y-2" disabled={disabled}>
        <legend className="text-sm font-semibold">Discussion attendance</legend>
        <p className="text-xs text-gray-600">Uncheck anyone whose discussion turns should say “Unidentified speaker”. {editionManaged ? 'Save and prepare materials to confirm.' : 'Publish to confirm.'}</p>
        {t.attendanceReview.decision.attendance.status !== 'complete' && <p className="text-xs text-gray-600">Attendance is unavailable or incomplete. Review the voices in the discussion.</p>}
        {['attendee', 'voice'].map(kind => <div key={kind}>
          {kind === 'voice' && t.attendanceDecision.rows.some(row => row.kind === kind) && <p className="mt-3 text-xs font-semibold">Other voices in the discussion</p>}
          {t.attendanceDecision.rows.map((row, index) => row.kind === kind && <label key={index} className="flex items-start gap-2 text-sm">
            <input type="checkbox" checked={t.attendanceKept[index]} onChange={event => t.setAttendanceKept(index, event.target.checked)} />
            <span>{row.displayName}{row.lastLeaveAt && <span className="ml-2 text-xs text-gray-600">Left {new Date(row.lastLeaveAt).toLocaleString('en-US', { timeZone: t.attendanceReview.timeZone || 'UTC', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' })}</span>}
              {t.attendanceReview.identityUncertain?.[index] && <span className="block text-xs text-gray-600">Identity uncertain. Leave unchecked to display “Unidentified speaker”.</span>}
              {t.attendanceReview.spokeAfterDeparture?.[index] && <span className="block text-xs text-gray-600">Discussion speech is assigned to this person after their Zoom departure. Confirm the identity before checking.</span>}
              {t.attendanceReview.leftBeforeEnd[index] && <span className="block text-xs text-gray-600">Left before the presentation ended</span>}</span>
          </label>)}
        </div>)}
        {t.attendanceReview.waitingRoomOnlyCount > 0 && <p className="text-xs text-gray-600">{t.attendanceReview.waitingRoomOnlyCount} stayed in the waiting room.</p>}
      </fieldset>}

    </div>
  );
}

function TranscriptPreview({ content, names }) {
  const turns = groupTranscriptByTurn(content, names || {});
  if (!turns.length) return null;
  return (
    <details className="mt-4" data-testid="transcript-preview">
      <summary className={`cursor-pointer text-sm font-semibold text-gray-900 ${FOCUS_RING}`}>Read the transcript</summary>
      <div className="mt-2 max-h-[32rem] overflow-y-auto rounded-lg border border-gray-200" aria-label="Transcript by speaker turn">
        <div className="space-y-4 px-4 py-3">
          {turns.map((turn, index) => (
            <p key={`${turn.start}-${turn.end}-${index}`} className="whitespace-pre-wrap break-words text-sm leading-6 text-gray-900">
              <span className="mr-2 font-mono text-xs tabular-nums text-gray-500">{formatTranscriptTurnTime(turn.start)}</span>
              {turn.speakerName ? <span className="font-semibold">{turn.speakerName}: </span> : null}<span>{turn.text}</span>
            </p>
          ))}
        </div>
      </div>
    </details>
  );
}

function ReviewBlock({ t, editionManaged = false }) {
  const { selectedJob: job, correction, busy, conflict, dirty, collection, publications } = t;
  const status = job?.status;
  const alignment = correction ? null : job?.speaker_alignment || null;
  const alignmentShown = Boolean(alignment) && job?.zoomTranscriptAttached !== false;
  const alignmentStatus = alignment?.status || null;
  const matchingActive = alignmentShown && ALIGNMENT_ACTIVE.has(alignmentStatus);
  const unresolved = publications.some((row) => UNRESOLVED_PUBLICATION.has(row.state));
  const alreadyPublished = !correction && publications.some((row) => row.inputJobId === job?.id && PUBLISHED_FOR_JOB.has(row.state));
  const hasTurns = t.speakerIds.length > 0;
  const staleCorrection = Boolean(correction) && (t.correctionDetail?.currentArtifact?.id !== correction.expectedCurrentArtifactId
    || t.correctionDetail?.currentArtifact?.fingerprint !== correction.expectedCurrentFingerprint);
  const publishBlockedReason = matchingActive ? 'Matching still running'
    : (t.dirtyNames || t.dirtyEnd) ? (correction ? 'Save changes first' : 'Save names first')
      : correction && !t.attendanceReview ? 'Review attendance first'
      : !hasTurns ? 'Publishing needs timed speaker turns.'
        : staleCorrection ? 'The published transcript changed. Cancel and start again.'
          : correction ? (correction.state !== 'draft' ? 'This edit was already published.' : null)
            : unresolved ? 'Finish the publish that needs attention first.'
              : alreadyPublished ? 'This run is already published.'
                : status !== 'ready' ? 'Only a ready run can be published.' : null;
  const canReview = correction ? Boolean(t.content) : status === 'ready' && job?.contentAccessAllowed === true && Boolean(t.content);
  const title = correction ? 'Edit speaker names and presentation end' : displayName(job);
  const showRefresh = matchingActive || conflict || (correction && Boolean(t.error)) || (status === 'ready' && !t.content && Boolean(t.error));
  const base = t.basePath;

  return (
    <div className="mt-5" data-testid="transcript-review">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="break-words text-base font-semibold text-gray-950">{title}</h3>
          {correction
            ? <p className="mt-1 text-xs text-gray-600">Changes names and where the presentation ends. The wording and timestamps stay the same.</p>
            : <p className="mt-1 text-sm text-gray-700">{RUN_STATE_LABELS[status] || 'Unknown'}{job?.ready_at ? ` ${fmtDateTime(job.ready_at)}` : ''}{job?.needsAttention ? ' · Needs attention' : ''}</p>}
        </div>
        {showRefresh && <Button size="sm" variant="outline" type="button" onClick={t.refreshReview} disabled={Boolean(busy)}>{busy === 'loading' ? 'Refreshing…' : 'Refresh'}</Button>}
      </div>
      {!correction && status === 'submission_uncertain' && <div className="mt-3"><Notice tone="warning">We could not confirm this recording was accepted for transcription. Do not start another transcription for the same recording until this run is resolved.</Notice></div>}
      {!correction && job?.contentDeletionObserved && <div className="mt-3"><Notice tone="info">This draft’s text is no longer available.</Notice></div>}
      {!correction && status === 'failed' && <div className="mt-3"><Notice>This run could not be transcribed. Try Generate from audio again, or contact an administrator if it keeps failing.</Notice></div>}
      {!correction && status === 'expired' && <div className="mt-3"><Notice tone="warning">This run has expired and its text is no longer available.</Notice></div>}
      {!correction && status === 'ready' && job?.contentAccessAllowed === false && <p className="mt-3 text-sm text-gray-700">This draft’s text is no longer available.</p>}
      {!correction && status === 'ready' && job?.contentAccessAllowed !== false && !t.content && busy === 'loading' && <div className="mt-3 h-20 animate-pulse rounded-lg bg-gray-100" aria-label="Loading draft" />}
      {canReview && <>
        {!correction && <p className="mt-2 text-xs text-gray-600">Not published yet.{job.expires_at ? ` Draft kept until ${fmtDateTime(job.expires_at)}.` : ''}
          {' '}<a className="underline" href={`${base}/${encodeURIComponent(job.id)}/download?format=txt`}>Download draft TXT</a>
          {t.content?.utterances?.length > 0 && <>{' · '}<a className="underline" href={`${base}/${encodeURIComponent(job.id)}/download?format=vtt`}>Download draft VTT</a></>}
        </p>}
        {matchingActive && <div className="mt-3" aria-live="polite"><Notice tone="info">Matching names from Zoom captions…</Notice></div>}
        {alignmentShown && ALIGNMENT_REASONS[alignmentStatus] && <p className="mt-3 text-sm leading-5 text-gray-700">{ALIGNMENT_REASONS[alignmentStatus]}</p>}
        <SpeakerEditor t={{ ...t, collection }} alignment={alignment} readOnly={matchingActive || (correction && correction.state !== 'draft')} />
        {correction && <PresentationEndEditor t={t} editionManaged={editionManaged} readOnly={correction.state !== 'draft'} />}
        {alignmentShown && !matchingActive && <FragmentReviewWarnings review={alignment?.fragmentReview} content={t.content} names={t.names} presentationEndMs={t.presentationEndMs} />}
        <TranscriptPreview content={resolveDiscussionAttribution(t.content, t.presentationEndMs, t.previewDecision)} names={t.names} />
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="mr-auto text-xs text-gray-600" aria-live="polite">{correction ? (dirty ? 'Unsaved changes' : 'Saved') : (dirty ? 'Unsaved name changes' : 'Names saved')}</span>
          <Button size="sm" variant="outline" type="button" onClick={t.saveNames} disabled={!dirty || Boolean(busy) || matchingActive}>{busy === 'speakers' ? (correction ? 'Saving…' : 'Saving names…') : (correction ? 'Save changes' : 'Save names')}</Button>
          {!(editionManaged && correction) && <Button size="sm" variant="primary" type="button" onClick={correction ? t.publishCorrection : t.publishJob} disabled={Boolean(publishBlockedReason) || Boolean(busy)}>{busy === 'publish' ? 'Publishing…' : 'Publish transcript'}</Button>}
        </div>
        {correction && <div className="mt-2"><Notice tone="warning">{editionManaged ? 'Save and prepare materials below keeps the approved Board presentation available. Review and approve the replacement separately to update what the Board sees.' : 'Publishing this correction, including a names-only change, withholds the Board presentation transcript and summary while the presentation and post-presentation discussion transcripts update automatically, which takes a few minutes. The summary stays out of date until you summarize again.'}</Notice></div>}
        {publishBlockedReason && <p className="mt-2 text-xs leading-5 text-gray-600">{publishBlockedReason}</p>}
      </>}
      {conflict && <p className="mt-3 text-sm text-amber-950" role="alert">Another session changed this. Refresh to load the latest version; your edits stay in the fields.</p>}
      <div className="mt-3">
        {correction
          ? <Button variant="link" type="button" onClick={t.cancelEditNames} disabled={Boolean(busy)}>Cancel</Button>
          : status === 'ready' && <Button variant="link" type="button" onClick={() => t.discardRun(job)} disabled={Boolean(busy)}>Discard this draft</Button>}
      </div>
    </div>
  );
}

function AttentionBlock({ t }) {
  const rows = t.publications.filter((row) => UNRESOLVED_PUBLICATION.has(row.state));
  if (!rows.length) return null;
  const { busy, collectionCheckedAt } = t;
  return (
    <details className="mt-5" open data-testid="needs-attention">
      <summary className={`cursor-pointer text-sm font-semibold text-amber-950 ${FOCUS_RING}`}>Needs attention ({rows.length})</summary>
      <ul className="mt-2 space-y-3">
        {rows.map((row) => {
          const waited = Boolean(row.quarantineUntil) && new Date(row.quarantineUntil).getTime() <= collectionCheckedAt
            && (!row.leaseExpiresAt || new Date(row.leaseExpiresAt).getTime() <= collectionCheckedAt);
          const started = !row.sourceArtifactId ? fmtTime(row.createdAt) : '';
          const copy = row.state === 'published_reconcile' ? 'Publishing did not finish. Check now.'
            : row.state === 'unknown' ? 'We could not confirm this publish. Check now.'
              : row.state === 'retryable' ? 'Publishing failed. Try again.'
                : `Publishing…${started ? ` started ${started}` : ''}`;
          const action = row.state === 'retryable' ? 'Try again' : 'Check now';
          return (
            <li key={row.operationId} className="text-sm text-amber-950">
              <p className="font-medium">{copy}</p>
              {row.errorCode && <p className="mt-1 break-all text-xs text-amber-900">Reference: {row.errorCode}</p>}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="outline" type="button" onClick={() => void t.checkPublication(row)} disabled={Boolean(busy)}>{busy === `check-${row.operationId}` ? 'Checking…' : action}</Button>
                {waited && <Button size="sm" variant="outline" type="button" onClick={() => void t.closePublication(row)} disabled={Boolean(busy) || t.closeAcknowledgedId !== row.operationId}>{busy === `close-${row.operationId}` ? 'Closing…' : 'Close this attempt'}</Button>}
              </div>
              {waited && <label className="mt-2 flex items-start gap-2 text-xs leading-5"><input type="checkbox" checked={t.closeAcknowledgedId === row.operationId} disabled={Boolean(busy)} onChange={(event) => t.setCloseAcknowledgedId(event.target.checked ? row.operationId : null)} className="mt-0.5 h-4 w-4 rounded border-amber-500" /><span>Closing stops retries. Any partly saved files stay in SharePoint, and the current transcript is not changed.</span></label>}
              {!waited && row.quarantineUntil && <p className="mt-2 text-xs leading-5">You can close this attempt after {fmtDateTime(row.quarantineUntil)}.</p>}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function EarlierRuns({ t }) {
  const shownAbove = t.showReview ? t.focusJob?.id : t.newestJob?.id;
  const runs = t.jobs.filter((job) => job.id !== shownAbove || isCancelledRun(job));
  if (!runs.length) return null;
  return (
    <details className="mt-5" data-testid="earlier-runs">
      <summary className={`cursor-pointer text-sm font-semibold text-gray-900 ${FOCUS_RING}`}>Earlier runs ({runs.length})</summary>
      <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
        {runs.map((job) => (
          <li key={job.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium text-gray-900">{displayName(job)}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600">
                {job.ready_at && <Chip>Ready {fmtDateTime(job.ready_at)}</Chip>}
                <Chip tone={job.status === 'ready' ? 'green' : ACTIVE_STATUSES.has(job.status) && !isCancelledRun(job) && !isCancellingRun(job) ? 'blue' : job.status === 'submission_uncertain' ? 'amber' : 'gray'}>{isCancelledRun(job) ? 'Cancelled' : isCancellingRun(job) ? 'Cancelling…' : RUN_STATE_LABELS[job.status] || 'Unknown'}</Chip>
              </p>
            </div>
            {job.status === 'ready' && <div className="flex items-center gap-3">
              <Button size="sm" variant="outline" type="button" onClick={() => t.reviewRun(job)} disabled={Boolean(t.busy) && t.busy !== 'speakers'}>Review</Button>
              <Button variant="link" type="button" onClick={() => void t.discardRun(job)} disabled={Boolean(t.busy)}>Discard this draft</Button>
            </div>}
            {canCancelRun(job) && <Button variant="link" type="button" onClick={() => void t.discardRun(job)} disabled={Boolean(t.busy)}>{t.busy === 'cancel' ? 'Cancelling…' : 'Cancel this transcription'}</Button>}
          </li>
        ))}
      </ul>
    </details>
  );
}

function GenerateForm({ t }) {
  const { busy, audioFile, vttFile } = t;
  const audioError = audioFormat(audioFile);
  const vttError = vttFormat(vttFile);
  const vttInputRef = useRef(null);
  const sizeError = audioFile && (audioFile.size < 1 || audioFile.size > MAX_AUDIO_BYTES);
  return (
    <div className="mt-4 border-t border-gray-200 pt-4" data-testid="generate-form">
      <label htmlFor="recording-transcript-audio" className="block text-xs font-medium text-gray-700">Audio file (M4A or MP3, up to {MAX_TRANSCRIPTION_MIB} MiB)</label>
      <input id="recording-transcript-audio" type="file" accept=".m4a,.mp3,audio/mp4,audio/x-m4a,audio/mpeg" multiple disabled={Boolean(busy)} onChange={(event) => t.chooseFiles(event.target.files, 'audio')} className={FILE_INPUT} />
      {audioFile && <p className="mt-2 break-all text-xs text-gray-700">{audioFile.name} · {(audioFile.size / (1024 * 1024)).toFixed(1)} MiB</p>}
      {audioError && <p className="mt-2 text-sm text-red-800" role="alert">{audioError}</p>}
      {sizeError && <p className="mt-2 text-sm text-red-800" role="alert">Choose an audio recording larger than 0 bytes and no larger than {MAX_TRANSCRIPTION_MIB} MiB.</p>}
      <label htmlFor="recording-transcript-vtt" className="mt-3 block text-xs font-medium text-gray-700">Zoom captions (.vtt, optional) · names speakers automatically</label>
      <input id="recording-transcript-vtt" ref={vttInputRef} type="file" accept=".vtt,text/vtt" multiple disabled={Boolean(busy)} onChange={(event) => t.chooseFiles(event.target.files, 'vtt')} className={FILE_INPUT} />
      {vttFile && <p className="mt-2 break-all text-xs text-gray-700">{vttFile.name} · {(vttFile.size / 1024).toFixed(0)} KiB</p>}
      {vttError && <p className="mt-2 text-sm text-red-800" role="alert">{vttError}</p>}

      {t.uploadProgress !== null && <div className="mt-3" aria-live="polite"><div className="flex justify-between text-xs text-gray-700"><span>{busy === 'upload-captions' ? 'Uploading Zoom captions' : t.uploadProgress < 100 ? 'Uploading to private storage' : 'Upload complete'}</span><span>{t.uploadProgress}%</span></div><progress className="mt-1 h-2 w-full accent-gray-900" max="100" value={t.uploadProgress} aria-label="Private upload progress" /></div>}
      <Button size="sm" variant="primary" type="button" onClick={t.uploadAndStart} disabled={!audioFile || Boolean(audioError) || Boolean(vttError) || Boolean(sizeError) || Boolean(busy)} className="mt-3">{busy === 'upload' ? 'Uploading…' : busy === 'upload-captions' ? 'Uploading Zoom captions…' : busy === 'starting' ? 'Starting transcription…' : 'Start transcription'}</Button>
      {t.confirmNoVtt && !vttFile && !busy && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-5 text-amber-950" role="alert">
        <p>Add Zoom captions to name speakers automatically?</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" variant="outline" type="button" onClick={() => { t.setNoVttConfirmation(null); vttInputRef.current?.focus(); }}>Add Zoom captions</Button>
          <Button size="sm" variant="outline" type="button" onClick={t.uploadAndStart}>Continue without it</Button>
        </div>
      </div>}
    </div>
  );
}

function UploadForm({ m, inputRef }) {
  return (
    <div className="mt-4 border-t border-gray-200 pt-4" data-testid="upload-form">
      <label htmlFor="recording-transcript-file" className="block text-xs font-medium text-gray-700">Transcript file (VTT, text, PDF, or DOCX, up to 25 MiB)</label>
      <p className="mt-1 text-xs text-gray-600">Zoom’s chat.txt is meeting chat, not a transcript. Uploading replaces the current transcript.</p>
      <input
        id="recording-transcript-file"
        ref={inputRef}
        type="file"
        accept=".vtt,.txt,.pdf,.docx,text/vtt,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        disabled={m.transcriptBusy}
        onChange={(event) => m.chooseTranscriptFile(event.target.files?.[0] || null)}
        className={FILE_INPUT}
      />
      {m.transcriptFile && <p className="mt-2 break-all text-xs text-gray-700">{m.transcriptFile.name}</p>}
      {m.transcriptProgress !== null && <p className="mt-2 text-xs text-gray-600">Uploading: {m.transcriptProgress}%</p>}
      {m.transcriptError && <p role="alert" className="mt-2 text-sm text-red-800">{m.transcriptError}</p>}
      <Button size="sm" variant="primary" type="button" onClick={m.uploadTranscript} disabled={!m.transcriptFile || m.transcriptBusy} className="mt-3">{m.transcriptBusy ? 'Uploading…' : m.transcriptStagedId ? 'Finish transcript' : 'Upload transcript'}</Button>
    </div>
  );
}

const SUMMARY_BLOCK_COPY = Object.freeze({
  presentation: Object.freeze({
    title: 'Presentation summary', testId: 'presentation-summary-block', draftLabel: 'Draft',
    materialType: REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT_SUMMARY, none: 'No summary published yet.',
    published: (at) => `Published ${at}. Available to staff and eligible for the Board link.`,
    stale: 'The published summary is from an earlier transcript version. It remains available to staff; it is withheld from the Board link. Summarize again to replace it.',
    notConfirmed: 'A summary artifact exists. Its eligibility for the Board link is not confirmed for the current presentation.',
  }),
  // Staff only: no Board eligibility copy (plan D9).
  discussion: Object.freeze({
    title: 'Post-presentation discussion summary', testId: 'discussion-summary-block', draftLabel: 'Discussion draft',
    materialType: REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_SUMMARY, none: 'No discussion summary published yet.',
    published: (at) => `Published ${at}. Staff only.`,
    stale: 'The published discussion summary is from an earlier transcript version. It remains available to staff. Summarize again to replace it.',
    notConfirmed: 'A discussion summary exists. It is not confirmed for the current presentation end.',
  }),
});

// One final command for the requested summary kinds. Provider acknowledgement was intentionally retired.
function summarizeLabel(kinds) {
  return kinds.length === 2 ? 'Summarize presentation and discussion'
    : kinds[0] === 'discussion' ? 'Summarize post-presentation discussion' : 'Summarize presentation';
}
// What a Summarize confirmation was opened for: the transcript, each target kind's load state, draft identity and
// conflict. If any of it changes while the confirmation is open, the confirmation closes (Codex review, commit 1),
// so a command never carries over to a target the user did not see.
function summaryTargetKey(h) {
  const draft = h?.summary?.draft || null;
  return [h?.summaryLoadKey, h?.summaryLoadedKey, h?.summaryReadState, draft?.id || '', draft?.version ?? '', draft?.state || '',
    h?.summaryConflict ? 'conflict' : '', h?.summary?.transcriptSummary?.state || ''].join(':');
}
function summarizeSignature(t, mode, kinds) {
  const artifact = t.collection?.currentArtifact;
  const hooks = { presentation: t.presentationSummary, discussion: t.discussionSummary };
  return [mode, kinds.join(','), artifact?.id || '', artifact?.fingerprint || '', artifact?.presentationEnd?.endMs ?? '',
    ...kinds.map((kind) => summaryTargetKey(hooks[kind]))].join('|');
}
function SummarizeConfirm({ t, kinds, valid, onClose }) {
  return (
    <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3" data-testid="paired-summary-form">

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="primary" type="button" onClick={() => { onClose(); if (valid) void t.summarizeKinds(kinds); }} disabled={!valid || Boolean(t.busy) || !kinds.length}>{summarizeLabel(kinds)}</Button>
        <Button size="sm" variant="outline" type="button" onClick={() => { onClose(); }} disabled={Boolean(t.busy)}>Cancel</Button>
      </div>
    </div>
  );
}

// The published summary as the card knows it: the summary read when it is current for this transcript, otherwise the
// transcript collection's copy. Shared by SummaryBlock and the Board materials readiness list.
function publishedSummaryOf(t, s) {
  const summaryStatusCurrent = ['ready', 'not_needed'].includes(s.summaryReadState) && s.summaryLoadedKey === s.summaryLoadKey;
  const published = summaryStatusCurrent
    ? s.summary?.transcriptSummary || null
    : t.collection?.currentArtifact?.transcriptSummary || null;
  return { summaryStatusCurrent, published };
}

function SummaryBlock({ t, s, kind = 'presentation', materials = [], request = null, setRequest = () => {}, requestId = null }) {
  const copy = SUMMARY_BLOCK_COPY[kind];
  const busyKeys = SUMMARY_KIND_UI[kind].busy;
  const artifact = t.collection?.currentArtifact;
  const collectionPublished = artifact?.[SUMMARY_KIND_UI[kind].publishedKey];
  const summaryCurrent = s.summaryReadState === 'ready' && s.summaryLoadedKey === s.summaryLoadKey;
  const { summaryStatusCurrent, published } = publishedSummaryOf(t, s);
  const collectionSaysNoSummary = collectionPublished?.state === 'missing'
    || (collectionPublished && [null, undefined].includes(collectionPublished.artifactId));
  const compactSummaryStatusUnknown = Boolean(artifact?.id && !collectionPublished
    && !summaryCurrent && s.summaryReadState !== 'loading');
  const presentationReady = artifact?.presentationTranscript?.state === 'bound';
  const transcriptMaterial = materials.find((item) => Number(item.artifactType) === REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT) || null;
  const summaryMaterial = materials.find((item) => Number(item.artifactType) === copy.materialType) || null;
  const summaryUrl = summaryMaterial ? materialHref(requestId, summaryMaterial) : null;
  const draft = s.summaryDraft;
  const kindReady = s.transcriptBound;
  const generatingRun = s.summary?.draft?.state === 'generating' ? s.summary.draft : null;
  const runAbandoned = summaryRunAbandoned(generatingRun);
  const notRecorded = kind === 'discussion' && summaryCurrent && s.summary?.discussionNotRecorded === true;
  const failed = summaryCurrent && Boolean(s.summary?.lastFailure) && !draft && !notRecorded;
  const publishedLine = !summaryStatusCurrent && s.summaryReadState === 'loading'
    ? 'Checking summary status for the current transcript…'
    : !summaryStatusCurrent && artifact?.id && (artifact.bundleEditable || collectionPublished?.artifactId)
        ? s.summaryReadState === 'unavailable' ? 'Summary status unavailable.' : 'Summary status for this transcript has not been checked.'
      : published?.state === 'bound'
    ? copy.published(fmtDateTime(published.publishedAt))
    : published?.state === 'stale'
      ? copy.stale
      : published?.state === 'not_confirmed' && published?.artifactId
        ? copy.notConfirmed
      : s.summaryReadState === 'unavailable' ? 'Summary status unavailable.'
        : compactSummaryStatusUnknown ? 'Summary status unavailable.'
        : collectionSaysNoSummary ? copy.none
          : summaryCurrent && s.summary ? copy.none
            : t.error && !artifact ? 'Summary status unavailable.'
              : s.summaryReadState === 'not_needed' && !artifact ? 'Summary status cannot be checked until transcript status is available.'
                : 'Summary status has not been checked.';
  // Per-kind rerun, offered for a stuck 'publishing' draft too: the server retires it only when no publish holds it.
  // It sends one POST through the paired handler, after the consent in SummarizeConfirm.
  const againLabel = draft ? 'Replace draft with a new summary'
    : failed || runAbandoned ? 'Try again'
      : ['bound', 'stale'].includes(published?.state) ? 'Summarize again' : null;
  const againAllowed = kindReady && summaryCurrent && !s.summaryConflict && !notRecorded && againLabel && !(generatingRun && !runAbandoned);
  // The paired request (every eligible kind) is offered once: on the presentation row, or on the discussion row when
  // only the discussion is eligible. A per-kind rerun stays available beside it: inline when the summary failed, was
  // abandoned or is out of date, otherwise in the row menu.
  const paired = t.collection?.currentArtifact?.presentationTranscript?.state === 'bound' ? t.pairedSummaryKinds : [];
  const pairedHere = paired.length > 0 && paired[0] === kind;
  const pairedSingleHere = pairedHere && paired.length === 1;
  const open = (mode, kinds) => { setRequest({ mode, kinds, anchor: kind, signature: summarizeSignature(t, mode, kinds) }); };
  const rerunInline = !pairedHere && againAllowed && !draft && (failed || runAbandoned || published?.state === 'stale');
  const rerunInMenu = againAllowed && !pairedSingleHere && !rerunInline;
  const pairedLabel = paired.length === 2 ? 'Summarize both' : againLabel === 'Try again' ? 'Try again' : ['bound', 'stale'].includes(published?.state) ? 'Summarize again' : 'Summarize';
  const action = pairedHere
    ? <Button size="sm" variant="outline" type="button" onClick={() => open('paired', paired)} disabled={Boolean(t.busy)}>{pairedLabel}</Button>
    : rerunInline
      ? <Button size="sm" variant="outline" type="button" onClick={() => open('single', [kind])} disabled={Boolean(t.busy)}>{againLabel}</Button>
      : null;
  // An open confirmation stays valid only while the action that opened it is still offered for the same targets.
  const mine = request?.anchor === kind ? request : null;
  const stillOffered = mine?.mode === 'paired'
    ? pairedHere && paired.join(',') === mine.kinds.join(',')
    : mine?.mode === 'single' && againAllowed && !pairedSingleHere;
  const requestValid = Boolean(mine && stillOffered && summarizeSignature(t, mine.mode, mine.kinds) === mine.signature);
  const closeStale = Boolean(mine) && !requestValid;
  useEffect(() => {
    if (!closeStale) return;
    setRequest(null);
  }, [closeStale]); // eslint-disable-line react-hooks/exhaustive-deps
  const menuItems = rerunInMenu ? [{ key: 'again', label: againLabel, disabled: Boolean(t.busy), onSelect: () => open('single', [kind]) }] : [];
  const status = notRecorded ? { tone: 'gray', label: 'Not recorded' }
    : s.summarizing || (generatingRun && !runAbandoned && summaryCurrent) ? { tone: 'gray', label: 'Summarizing…' }
      : !summaryStatusCurrent && s.summaryReadState === 'loading' ? { tone: 'gray', label: 'Checking…' }
        : published?.state === 'bound' && summaryStatusCurrent ? { tone: 'green', label: 'Published' }
          : published?.state === 'stale' && summaryStatusCurrent ? { tone: 'amber', label: 'Out of date' }
            : published?.state === 'not_confirmed' && published?.artifactId && summaryStatusCurrent ? { tone: 'amber', label: 'Not confirmed' }
              : draft ? { tone: 'blue', label: 'Draft ready' }
                : failed || runAbandoned ? { tone: 'amber', label: 'Did not finish' }
                  : publishedLine === copy.none ? { tone: 'gray', label: 'Not made yet' }
                    : { tone: 'gray', label: 'Status unknown' };
  const detail = published?.state === 'bound' && summaryStatusCurrent ? fmtDateTime(published.publishedAt) : null;
  // The published state carries its meaning in the chip and the group heading; only the other states keep a sentence.
  const note = notRecorded ? 'Nothing was recorded after the presentation ended.'
    : ['Published', 'Not made yet', 'Summarizing…', 'Draft ready'].includes(status.label) ? null
      : publishedLine;
  return (
    <ArtifactRow name={copy.title} href={summaryUrl} status={status} detail={detail} action={action} menuItems={menuItems} testId={copy.testId}>
      {note && <p className="mt-1 text-sm leading-6 text-gray-700">{note}</p>}
      {s.summarizing && <p className="mt-1 text-sm text-gray-800" aria-live="polite">This can take a few minutes. Keep this page open.</p>}
      {!s.summarizing && generatingRun && summaryCurrent && (runAbandoned
        ? <p className="mt-1 text-sm text-gray-700">The summary started {fmtDateTime(generatingRun.createdAt)} did not finish.</p>
        : <div className="mt-1 text-sm text-gray-800" aria-live="polite"><p>Summarizing… started {fmtDateTime(generatingRun.createdAt)}.</p>
          <Button size="sm" variant="outline" type="button" onClick={() => void s.loadSummary()} disabled={Boolean(t.busy) || s.summaryReadState === 'loading'} className="mt-2">Check again</Button></div>)}
      {s.summaryReadState === 'unavailable' && s.wantsSummary && <Button size="sm" variant="outline" type="button" onClick={() => void s.loadSummary()} disabled={Boolean(t.busy)} className="mt-2">Check again</Button>}
      {s.summaryReadState === 'unavailable' && <p className="mt-1 text-sm text-amber-900">Current summary status is unavailable. Any published file shown above reflects the latest material list.</p>}
      {kind === 'presentation' && (published?.state === 'bound' || published?.state === 'stale') && s.summary?.slidesChangedSinceSummary === true && (
        <p className="mt-1 text-sm leading-6 text-amber-900" data-testid="summary-slides-changed">The applicant slides were updated after this summary was made. Summarize again to include them.</p>
      )}
      {kind === 'discussion' && presentationReady && !kindReady && !t.correction && (
        <p className="mt-1 text-sm text-gray-700">Generate the discussion transcript first.</p>
      )}
      {kind === 'presentation' && !presentationReady && !t.correction && (!transcriptMaterial
        ? <p className="mt-1 text-sm text-gray-700">Add a transcript first. Upload a transcript file or generate one from audio.</p>
        : !artifact
          ? <p className="mt-1 text-sm text-gray-700">Transcript status is unavailable. Use Refresh in Recording setup to check whether this transcript can be summarized.</p>
          : artifact.bundleEditable === false
          ? <p className="mt-1 text-sm text-gray-700">A generated transcript with timed speaker turns is required. Uploaded transcript files cannot be split into presentation and discussion sections here.</p>
          : artifact.bundleEditable !== true
            ? <p className="mt-1 text-sm text-gray-700">Transcript status is unavailable. Use Refresh in Recording setup to check whether this transcript can be summarized.</p>
            : !artifact.presentationEnd
            ? <div className="mt-1 text-sm text-gray-700"><p>Confirm where the presentation ends before generating the presentation transcript and summary.</p><Button size="sm" variant="outline" type="button" onClick={t.beginEditNames} disabled={Boolean(t.busy) || t.newerTranscriptPending} className="mt-2">{t.savedDraft ? 'Continue editing presentation end' : 'Set end to enable summary'}</Button>{t.newerTranscriptPending && <p className="mt-1 text-xs text-gray-600">Wait for the newer transcript before setting the end.</p>}</div>
            : <p className="mt-1 text-sm text-gray-700">Generate the presentation transcript before summarizing it.</p>)}
      {failed && <p className="mt-1 text-sm text-gray-700">The last summary attempt did not produce a draft.</p>}
      {requestValid && <SummarizeConfirm t={t} kinds={mine.kinds} valid={requestValid} onClose={() => setRequest(null)} />}
      {s.summaryConflict && (
        <div className="mt-3" data-testid="summary-draft-conflict">
          <Notice tone="warning">This draft is no longer current. Your edits are preserved below, but they are not a current server draft. Load latest to replace these edits with the current server state.</Notice>
          <FocusTextarea label={`${copy.title} recovery`} id={`${kind}-summary-recovery-text`}
            inlineLabel={<label htmlFor={`${kind}-summary-recovery-text`}>Preserved unsaved edits</label>}
            hint="Read-only copy of your unsaved edits. Collapse to load the latest version."
            rows={14} className={`${INPUT} font-mono`} value={s.summaryConflict.text} readOnly />
          <Button size="sm" variant="outline" type="button" onClick={() => void s.loadSummary({ replaceText: true })}
            disabled={Boolean(t.busy) || s.summaryReadState === 'loading'} className="mt-2">Load latest</Button>
        </div>
      )}
      {draft && !s.summaryConflict && (
        <div className="mt-3">
          {!summaryCurrent ? <Notice tone="info">Checking whether this draft matches the current transcript.</Notice> : !s.summary?.draftMatchesTranscript && (
            <Notice tone="warning">This draft was made from an earlier transcript version or presentation end. Summarize again before publishing.</Notice>
          )}
          {draft.state === 'publishing' && (
            <>
              <Notice tone="warning">Publishing this draft did not finish. Publish it again to complete it, or summarize again to start over. It cannot be edited or discarded.</Notice>
              {s.summaryLocalTextPending && <Notice tone="warning">The text shown includes unsaved edits, but this draft is already publishing and cannot include them. Publishing again uses its saved version; summarize again to replace it.</Notice>}
            </>
          )}
          <FocusTextarea label={copy.title} id={`${kind}-summary-text`}
            inlineLabel={<label htmlFor={`${kind}-summary-text`}>
              {copy.draftLabel}{draft.edited ? ' (edited)' : ''} · expires {fmtDateTime(draft.expiresAt)}
            </label>}
            hint={draft.state !== 'ready' ? 'This draft is locked for publishing.' :
              !summaryCurrent || !s.summary?.draftMatchesTranscript ? 'Check the transcript version before publishing.' :
              'Collapse to save your draft or review it before publishing.'}
            rows={14} className={`${INPUT} font-mono`} value={s.summaryText}
            maxLength={SUMMARY_TEXT_MAX_CHARS} disabled={Boolean(t.busy) || draft.state !== 'ready'}
            onChange={(event) => s.setSummaryText(event.target.value)} />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button size="sm" variant="primary" type="button" onClick={s.publishSummaryDraft}
              disabled={Boolean(t.busy) || !summaryCurrent || !s.summary?.draftMatchesTranscript || !s.summaryText.trim()}>
              {t.busy === busyKeys.publish ? 'Publishing…' : 'Publish summary'}
            </Button>
            {draft.state === 'ready' && <>
              <Button size="sm" variant="outline" type="button" onClick={() => void s.saveSummaryDraft()}  disabled={Boolean(t.busy) || !s.summaryDirty || !s.summaryText.trim()}>
                {t.busy === busyKeys.save ? 'Saving…' : 'Save draft'}
              </Button>
              <Button variant="link" type="button" onClick={s.discardSummaryDraft} disabled={Boolean(t.busy)}>
                {t.busy === busyKeys.discard ? 'Discarding…' : 'Discard draft'}
              </Button>
            </>}
          </div>
        </div>
      )}
      {s.summaryError && <div className="mt-3"><Notice>{s.summaryError}</Notice></div>}
      {s.summaryNotice && <div className="mt-3"><Notice tone="success">{s.summaryNotice}</Notice></div>}
    </ArtifactRow>
  );
}

function fmtPacific(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Unknown time';
  return `${date.toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} PT`;
}

function videoPickerLine(video, copy) {
  if (!video) return 'Video: none yet';
  if (video.tooLarge) return 'Video: too large to copy. Upload it manually.';
  if (video.segmented) return 'Video: recorded in several parts. Upload it manually.';
  if (!copy) return 'Video: not copied';
  if (copy.state === 'queued') return 'Video: waiting to copy';
  if (copy.state === 'copying') return copy.declaredSize > 0 ? `Video: copying ${megabytes(copy.bytesConfirmed)} of ${megabytes(copy.declaredSize)}` : 'Video: copying';
  if (copy.state === 'registering') return 'Video: saving';
  if (copy.state === 'copied') return copy.needsVerification ? 'Video: copied; verification needed before cutting' : 'Video: copied';
  if (copy.state === 'failed') return 'Video: copy failed';
  if (copy.state === 'cancelled') return 'Video: cancelled';
  return 'Video: not copied';
}

// Decision 8: the copy replaces a recording file already saved for this request, so staff confirm first. The file's
// name and size come from the server; its internal identity is only sent back as `replaces`.
function ReplaceConfirm({ z }) {
  const winner = z.confirm?.winner;
  // It opens in the clicked row; focus moves to it so the click visibly did something (queue: off-screen confirmation).
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className="mt-3 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600" role="alertdialog" aria-label="Replace the current recording">
      <p>This will replace the recording file already saved for this request. Continue?</p>
      {winner?.filename && <p className="mt-1 text-xs">Current file: {winner.filename}{Number(winner.size) > 0 ? ` (${formatBytes(winner.size)})` : ''}</p>}
      <div className="mt-2 flex gap-2">
        <Button size="sm" variant="primary" type="button" onClick={() => void z.confirmReplace()} disabled={z.busy || z.videoBusy}>Replace and continue</Button>
        <Button size="sm" variant="outline" type="button" onClick={() => void z.declineReplace()} disabled={z.busy || z.videoBusy}>Keep current file</Button>
      </div>
    </div>
  );
}

// Copy progress for the Recording slot. Staff-only; no internal ids are shown.
function VideoCopyStatus({ z }) {
  const copy = z.currentCopy;
  const message = z.videoMessage?.origin === 'block' ? z.videoMessage : null;
  if (!z.copyAvailable || (!copy && !message && !z.confirm)) return null;
  const active = copy && COPY_ACTIVE_STATES.has(copy.state);
  return (
    <div className="mt-4" data-testid="video-copy-status" aria-live="polite">
      {copy?.state === 'queued' && <p className="text-sm text-gray-800">Waiting to copy the video from Zoom.</p>}
      {copy?.state === 'copying' && <>
        <p className="text-sm text-gray-800">Copying the video from Zoom into SharePoint.</p>
        <progress className="mt-2 w-full" max="100" value={copyPercent(copy)} aria-label="Video copy progress" />
        <p className="mt-1 text-xs text-gray-700">{copyPercent(copy)}%{copy.declaredSize > 0 ? ` · ${megabytes(copy.bytesConfirmed)} of ${megabytes(copy.declaredSize)}` : ''}</p>
      </>}
      {copy?.state === 'registering' && <p className="text-sm text-gray-800">Saving…</p>}
      {copy?.state === 'copied' && <p className="text-sm text-gray-800">The video was copied from Zoom.</p>}
      {copy?.state === 'cancelled' && <p className="text-sm text-gray-800">Video copy cancelled.</p>}
      {copy?.state === 'failed' && <Notice tone="warning">Video copy needs attention. {videoFailureMessage(copy.failureCode)}</Notice>}
      {(copy?.state === 'queued' || copy?.state === 'copying') && (copy.cancelRequested
        ? <p className="mt-1 text-xs text-gray-700">Cancelling…</p>
        : <Button variant="link" type="button" onClick={() => void z.cancelCopy(copy.id)} disabled={z.videoBusy} className="mt-2">Cancel copy</Button>)}
      {copy?.state === 'failed' && copy.meetingUuid && !active
        && <Button size="sm" variant="outline" type="button" onClick={() => void z.copyVideo(copy.meetingUuid, 'block')} disabled={z.busy || z.videoBusy || z.hasActiveCopy} className="mt-2">Try again</Button>}
      {z.confirm?.origin === 'block' && <ReplaceConfirm z={z} />}
      {message && <div className="mt-2"><Notice tone={message.tone === 'error' ? 'error' : 'info'}>{message.text}</Notice></div>}
    </div>
  );
}

function ZoomImportSection({ z, activeJob, transcriptionBusy, hasTranscript }) {
  if (z.status === 'unavailable') return null;
  if (z.status === 'idle') {
    return <div className="mt-4">
      <Button variant="primary" size="sm" type="button" onClick={z.openPanel}>Import from Zoom</Button>
      <p className="mt-2 text-sm text-gray-600">Imports the recording and generates a transcript with AssemblyAI.</p>
    </div>;
  }
  if (z.status === 'loading') return <p className="mt-4 text-sm text-gray-700" aria-live="polite">Loading Zoom recordings…</p>;
  if (z.status === 'failed') {
    return (
      <div className="mt-4 text-sm text-gray-700">
        <p>Zoom recordings could not be loaded.</p>
        <Button variant="link" type="button" onClick={z.openPanel} className="mt-1">Try again</Button>
      </div>
    );
  }
  const selected = z.meetings.find((item) => item.meetingUuid === z.selectedUuid) || null;
  const blocked = Boolean(activeJob) || transcriptionBusy;
  return (
    <div className="mt-4" data-testid="zoom-import">
      <h4 className="text-sm font-semibold text-gray-950">Import from Zoom</h4>
      <p className="mt-1 text-xs text-gray-600">Recordings from the last {z.windowDays} days. Times are Pacific.{z.refreshing ? ' Refreshing…' : ''}</p>
      {z.meetings.length === 0
        ? <p className="mt-2 text-sm text-gray-700">No Zoom recordings were found.</p>
        : <fieldset className="mt-2 space-y-1" disabled={z.busy}>
          <legend className="sr-only">Zoom meeting</legend>
          {z.meetings.map((meeting) => {
            const state = meeting.import?.state || null;
            const chosen = state === 'started' || state === 'importing';
            const audioOffered = meeting.audio !== undefined;
            const hasAudio = Boolean(meeting.audio);
            const copy = z.copyAvailable && meeting.video !== undefined ? z.copyForMeeting(meeting) : null;
            const detail = [
              Number.isFinite(meeting.durationMinutes) ? `${meeting.durationMinutes} min` : null,
              !audioOffered ? null : !hasAudio ? 'No audio yet' : meeting.transcript ? 'Audio + Zoom transcript' : 'Audio only',
              state === 'started' ? (meeting.import?.transcriptReady ? 'Imported, transcript ready' : 'Imported, transcribing…') : state === 'importing' ? 'Importing…'
                : state === 'failed' ? (meeting.import?.failureCode === 'zoom_import_job_ended' ? 'Last transcription did not finish' : 'Last import did not finish') : null,
            ].filter(Boolean).join(' · ');
            const videoLine = !z.copyAvailable || meeting.video === undefined ? null : videoPickerLine(meeting.video, copy);
            const id = `zoom-meeting-${meeting.meetingUuid}`;
            // Import covers the video for a meeting staff can still import, unless the request already has a
            // transcript: then Copy video is offered on its own so staff need not re-import and re-transcribe.
            const ownButton = z.videoStartable(meeting) && (hasTranscript || !(hasAudio && !chosen));
            return (
              // One box per recording: the radio (which recording to import) and that recording's own video action
              // and replace confirmation sit inside it, so nothing reads as belonging to the next row.
              <div key={meeting.meetingUuid} data-testid="zoom-meeting-row" className={`rounded-lg border border-gray-200 px-3 py-2 text-sm ${hasAudio && !chosen ? 'bg-white' : 'bg-gray-50 text-gray-600'}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <label htmlFor={id} className={`flex min-w-0 flex-1 items-start gap-2 ${hasAudio && !chosen ? 'cursor-pointer' : ''}`}>
                    <input id={id} type="radio" name="zoom-meeting" checked={z.selectedUuid === meeting.meetingUuid} disabled={!hasAudio || chosen || z.busy}
                      onChange={() => z.setSelectedUuid(meeting.meetingUuid)} className="mt-1 h-4 w-4 border-gray-300 text-gray-900 focus:ring-2 focus:ring-blue-600" />
                    <span><span className="font-medium text-gray-900">{fmtPacific(meeting.startTime)}</span><span className="block text-xs text-gray-700">{detail}</span>
                      {videoLine && <span className="block text-xs text-gray-700">{videoLine}</span>}</span>
                  </label>
                  {ownButton && (
                    <Button size="sm" variant="outline" type="button" onClick={() => void z.copyVideo(meeting.meetingUuid, 'picker')} disabled={z.busy || z.videoBusy}>
                      {copy?.state === 'copied' && copy.needsVerification ? 'Verify video' : copy?.state === 'failed' ? 'Try again' : 'Copy video'}<span className="sr-only"> from {fmtPacific(meeting.startTime)}</span>
                    </Button>
                  )}
                </div>
                {z.confirm?.origin === 'picker' && z.confirm.meetingUuid === meeting.meetingUuid && <ReplaceConfirm z={z} />}
              </div>
            );
          })}
        </fieldset>}
      {z.confirm?.origin === 'picker' && !z.meetings.some((meeting) => meeting.meetingUuid === z.confirm.meetingUuid) && <ReplaceConfirm z={z} />}
      {z.videoMessage?.origin === 'picker' && <div className="mt-3"><Notice tone={z.videoMessage.tone === 'error' ? 'error' : 'info'}>{z.videoMessage.text}</Notice></div>}
      {selected && <>

        <Button size="sm" variant="primary" type="button" onClick={z.importSelected} disabled={z.busy || z.videoBusy || Boolean(z.confirm) || blocked} className="mt-3">{z.busy ? 'Importing from Zoom…' : z.videoStartable(selected) ? 'Import, transcribe and copy video' : 'Import and transcribe'}</Button>
        {z.videoStartable(selected) && !z.busy && <p className="mt-2 text-xs text-gray-600">The video will also be copied from Zoom into SharePoint. This can take several minutes.</p>}
        {blocked && !z.busy && <p className="mt-2 text-xs text-gray-600">Another transcription is already running. Wait for it to finish.</p>}
      </>}
      {z.busy && <p className="mt-2 text-xs text-gray-700" aria-live="polite">Copying the recording from Zoom. This can take a few minutes. Keep this page open.</p>}
      {z.error && <div className="mt-3"><Notice>{z.error}</Notice></div>}
    </div>
  );
}

// A finished step collapses to one line: title, check, a short summary and a "…" menu (Finished-Work Rule).
function Step({ number, title, state, action, summary = null, menuItems = [], testId, children }) {
  const done = state === 'done';
  const current = state === 'current';
  const marker = done ? 'bg-green-700 text-white' : current ? 'bg-gray-900 text-white' : 'bg-gray-200 text-gray-600';
  return (
    <section className={`mt-4 rounded-lg border p-4 ${current ? 'border-gray-300 bg-white' : 'border-gray-200 bg-gray-50'}`} data-testid={testId} data-step-state={state} aria-labelledby={`${testId}-title`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`${testId}-title`} className={`flex items-center gap-2 text-base font-semibold ${state === 'waiting' ? 'text-gray-600' : 'text-gray-950'}`}>
          <span aria-hidden="true" className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${marker}`}>{done ? '✓' : number}</span>
          {title}
          {done && <span className="sr-only"> (done)</span>}
        </h3>
        {summary && <div className="min-w-0 flex-1 text-sm text-gray-700">{summary}</div>}
        <div className="flex items-center gap-2">
          {action}
          <OverflowMenu label={`More actions for ${String(title).toLowerCase()}`} items={menuItems} />
        </div>
      </div>
      {children}
    </section>
  );
}

// A presentation or post-presentation discussion transcript cut from the published transcript at the confirmed end.
const DERIVATIVE_STATUS = Object.freeze({
  bound: { tone: 'green', label: 'Ready' },
  stale: { tone: 'amber', label: 'Out of date' },
  missing: { tone: 'gray', label: 'Not made yet' },
});
function DerivativeRow({ state, label, material, testId, action = null, needsEnd = false, requestId = null, updating = false }) {
  const url = state === 'bound' && material ? materialHref(requestId, material) : null;
  const pending = state === 'stale' || state === 'missing';
  // The server is generating this row after a correction publish: say so and offer no manual Regenerate.
  const isUpdating = updating && pending;
  const status = isUpdating ? { tone: 'gray', label: 'Updating…' } : DERIVATIVE_STATUS[state] || { tone: 'gray', label: 'Not available' };
  const detail = state === 'bound' ? fmtDateTime(material?.createdAt)
    : isUpdating ? 'Updating automatically'
      : pending && needsEnd ? 'Confirm the presentation end in step 2'
        : state === 'stale' ? 'Made from an earlier transcript' : null;
  return <ArtifactRow name={label} href={url} status={status} detail={detail} action={isUpdating ? null : action} testId={testId} />;
}

// Stage 4 slice 5: the Video line under Presentation. Hidden when the feature is off for this request. Staff only; ids
// and raw codes are never rendered (the id only appears in the Open link target).
const PV_POLL_MS = 15_000;
// The splits GET returns a request's most recent splits up to this many (presentation-video-split-service LIST_LIMIT),
// unfiltered. Fewer than this is the whole history.
const PV_SERVER_LIST_LIMIT = 10;
const PV_PROCESSING = new Set(['queued', 'cutting', 'uploading', 'registering']);
const PV_STALE_TEXT = 'The transcript or video changed. Create it again.';
const PV_FAILURE_TEXT = Object.freeze({
  manual_video_audio_mismatch:'The audio does not exactly match the transcript source and MP4. Choose the original unconverted audio and matching recording, or import from Zoom.',
  manual_video_timeline_mismatch:'The original audio and MP4 do not share a zero-start timeline. Use matching original files or import from Zoom.',
  manual_video_decode_failed:'The original audio could not be compared with this MP4. Check both files before trying another pairing.',
  manual_video_proof_invalid:'The audio/video comparison receipt could not be verified. Check the source before trying another pairing.',
  manual_video_audio_missing:'The original audio upload is missing. Upload the original file again before creating the video.',
  manual_video_audio_unavailable:'The original audio could not be read. Resume the saved pairing to retry this video only.',
  manual_video_audio_deadline:'Audio verification ran out of time before video processing started. Resume the saved pairing to retry.',
  unsupported_timeline: 'This recording’s timing can’t be cut safely (it has gaps or shifted tracks).',
  insufficient_scratch: 'The recording was too large to cut. Ask for help if this keeps happening.',
  source_download_failed: 'The recording could not be downloaded to cut it. Try again.',
  upload_failed: 'The cut video could not be saved. Try again.',
  presentation_video_source_changed: PV_STALE_TEXT,
  presentation_video_transcript_changed: PV_STALE_TEXT,
  presentation_video_approval_stale: PV_STALE_TEXT,
});
// A superseded newest row says what changed; legacy approval_stale, NULL and unknown codes keep PV_STALE_TEXT.
const PV_SUPERSEDED_TEXT = Object.freeze({
  presentation_video_transcript_changed: 'The transcript or presentation end has changed. Create it again.',
  presentation_video_source_changed: 'The recording has changed. Create it again.',
  presentation_video_output_changed: 'The saved video file was changed or removed. Create it again.',
});
const PV_SUPERSEDED_REASON_TEXT = (code) => PV_SUPERSEDED_TEXT[code] || PV_STALE_TEXT;
const PV_IN_PROGRESS_TEXT = 'Approval is still in progress. Try again in a few minutes.';
const PV_GENERIC_FAILURE = 'Something went wrong. Try again.';
const PV_REASON_TEXT = (code) => PV_FAILURE_TEXT[code] || PV_GENERIC_FAILURE;

// The presentation video's state, shared by its row in the Presentation card and the Board materials readiness list,
// so both read one fetch. Loads only once the card shows its products (`enabled`).
function usePresentationVideo(requestId, { enabled = true, revisionKey = '', refreshToken = 0 } = {}) {
  const path = `${API_PATH}/${encodeURIComponent(requestId || '')}/presentation-video-splits`;
  const [available, setAvailable] = useState(false);
  const [splits, setSplits] = useState([]);
  const [manualPairAvailable,setManualPairAvailable]=useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  // { kind: 'approve' | 'recreate', splitId } — bound to the video it was opened for, so a refresh that brings in a
  // different video closes it instead of approving one nobody checked (Codex whole-branch review).
  const [confirming, setConfirming] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  // The transcript revision the last successful read was made for. The Board serves an approved video only for the
  // current revision, so a status read for an earlier one is not evidence about now (Codex review, four-card commit).
  const [loadedKey, setLoadedKey] = useState(null);
  // What the Board serves now ('bound' | 'missing' | 'stale' | 'unknown'), from the server's aggregate check. An older
  // approved video stays on the Board while a newer one is made, so the newest split alone cannot answer this.
  const [boardStatus, setBoardStatus] = useState(null);
  const [historyComplete, setHistoryComplete] = useState(false);
  const mountedRef = useRef(true);
  const sequenceRef = useRef(0);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  const load = useCallback(async () => {
    if (!requestId || !enabled) return;
    const sequence = ++sequenceRef.current;
    try {
      const body = await requestJson(path, { method: 'GET', fallbackMessage: 'The presentation video could not be loaded.' });
      if (!mountedRef.current || sequenceRef.current !== sequence) return;
      const rows = body?.available === true && Array.isArray(body.splits)
        ? body.splits.filter((s) => s && typeof s.id === 'string' && typeof s.state === 'string')
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))) : [];
      setAvailable(body?.available === true && Array.isArray(body.splits));
      setSplits(rows);
      setManualPairAvailable(body?.manualPairAvailable===true);
      setLoaded(true);
      setLoadFailed(false);
      setLoadedKey(revisionKey);
      setBoardStatus(typeof body?.boardVideo?.status === 'string' ? body.boardVideo.status : null);
      setHistoryComplete(Array.isArray(body?.splits) && body.splits.length < PV_SERVER_LIST_LIMIT);
    } catch {
      // Keep what is shown; the interval below keeps retrying.
      if (mountedRef.current && sequenceRef.current === sequence) setLoadFailed(true);
    }
  }, [path, requestId, enabled, revisionKey]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
    // A changed transcript or boundary can make an approved video stale, so look again without a reload; the card's
    // Refresh also bumps refreshToken.
  }, [load, revisionKey, refreshToken]);
  const newest = splits[0] || null;
  const processing = splits.some((s) => PV_PROCESSING.has(s.state));
  useEffect(() => {
    if (!processing && !loadFailed) return undefined;
    const timer = setInterval(() => { void load(); }, PV_POLL_MS);
    return () => clearInterval(timer);
  }, [processing, loadFailed, load]);

  const post = async (body, fallbackMessage) => {
    setBusy(true); setMessage(null); setConfirming(null);
    try {
      const result = await requestJson(path, { method: 'POST', body, fallbackMessage });
      if (!mountedRef.current) return;
      // Show the server's answer now, so a failed refresh cannot hide it (and staff do not start a second cut).
      const row = result?.split;
      if (row && typeof row.id === 'string' && typeof row.state === 'string') {
        setSplits((old) => {
          const known = old.find((item) => item.id === row.id);
          const next = { createdAt: new Date().toISOString(), failureCode: null, ...known, id: row.id, state: row.state };
          return [next, ...old.filter((item) => item.id !== row.id)];
        });
        setLoaded(true); setAvailable(true);
      }
      await load();
    } catch (error) {
      if (!mountedRef.current) return;
      const code = error?.payload?.code;
      const stale = code === 'presentation_video_approval_stale';
      const inProgress = code === 'presentation_video_approval_in_progress';
      setMessage({ tone: stale || inProgress ? 'warning' : 'error', text: stale ? PV_STALE_TEXT : inProgress ? PV_IN_PROGRESS_TEXT : (error?.message || fallbackMessage) });
      await load();
    } finally {
      if (mountedRef.current) setBusy(false);
    }
  };
  const create = (confirmedReviewId) => post({ action: 'start', ...(manualPairAvailable ? {expectedReviewId:newest?.state==='review' ? (confirmedReviewId || newest.id) : null} : {}) }, 'The presentation video could not be started. Try again.');
  const approve = (splitId) => post({ action: 'approve', splitId }, 'The video could not be approved. Try again.');
  const newestState = newest?.state || null;
  const confirmTargetLive = Boolean(confirming) && confirming.splitId === (newest?.id || null)
    && (confirming.kind === 'approve' ? newestState === 'review'
      : newestState === 'review' || (newestState === 'approved' && newest?.boardReady !== false));
  // A stale confirmation is never rendered (it shows only while it matches the newest video in a confirmable state).
  return {
    path, available, manualPairAvailable, newest, processing, busy, message, confirming, setConfirming, loaded, loadFailed,
    load, create, approve, confirmTargetLive,
    // True only while the shown status was read successfully for the current transcript revision.
    statusCurrent: loaded && !loadFailed && loadedKey === revisionKey,
    boardStatus, historyComplete,
  };
}

function PresentationVideoLine({ v }) {
  const {
    path, available, manualPairAvailable, newest, processing, busy, message, confirming, setConfirming, loaded, loadFailed,
    load, create, approve, confirmTargetLive,
  } = v;
  // The player is open only for the video it was opened on, so a new newest video starts collapsed.
  const [watchingId, setWatchingId] = useState(null);
  if (!loaded && loadFailed) {
    return (
      <ArtifactRow name="Presentation video" status={{ tone: 'gray', label: 'Not loaded' }} detail="Couldn’t load the video status." testId="presentation-video-line"
        action={<Button size="sm" variant="outline" type="button" onClick={() => void load()}>Retry</Button>} />
    );
  }
  if (!available) return null;
  const state = newest?.state || null;
  const openHref = newest ? `${path}/${encodeURIComponent(newest.id)}/open` : null;
  // A video waiting for its check can be replaced (the server supersedes it), e.g. after fixing the presentation end.
  const canCreate = !processing;
  // An approved video the Board no longer serves (transcript, end or recording changed since) is out of date.
  const boardStale = state === 'approved' && newest.boardReady === false;
  let status = { tone: 'gray', label: 'Not made yet' };
  if (state === 'queued' || state === 'cutting' || state === 'uploading') status = { tone: 'gray', label: 'Working…' };
  else if (state === 'review') status = { tone: 'blue', label: 'Ready to check' };
  else if (state === 'registering') status = { tone: 'gray', label: 'Approving…' };
  else if (state === 'approved') status = boardStale ? { tone: 'amber', label: 'Out of date' } : { tone: 'green', label: 'Approved' };
  else if (state === 'superseded') status = { tone: 'amber', label: 'Out of date' };
  else if (state === 'failed') status = { tone: 'red', label: 'Failed' };
  const current = state === 'review' || (state === 'approved' && !boardStale);
  // A current video is replaced from the menu (behind a confirmation); anything else offers creation inline.
  const createLabel = state === 'review' ? 'Create it again' : 'Create presentation video';
  const startCreate = () => (current ? setConfirming({ kind: 'recreate', splitId: newest?.id || null }) : void create());
  const watching = current && watchingId === newest.id;
  const watchButton = current
    ? <Button size="sm" variant="outline" type="button" aria-expanded={watching} onClick={() => setWatchingId(watching ? null : newest.id)}>{watching ? 'Hide video' : 'Watch'}</Button>
    : null;
  const action = state === 'review'
    ? <>{watchButton}<Button size="sm" variant="outline" type="button" onClick={() => setConfirming({ kind: 'approve', splitId: newest.id })} disabled={busy}>Check the ending and approve</Button></>
    : current ? watchButton
    : state === 'registering'
      ? <Button size="sm" variant="outline" type="button" onClick={() => void approve(newest.id)} disabled={busy}>{busy ? 'Working…' : 'Finish approving'}</Button>
      : canCreate && !current
        ? <Button size="sm" variant="outline" type="button" onClick={startCreate} disabled={busy}>{busy ? 'Working…' : createLabel}</Button>
        : null;
  const menuItems = current ? [
    { key: 'download', label: 'Download video', href: openHref },
    ...(canCreate ? [{ key: 'recreate', label: createLabel, disabled: busy, onSelect: startCreate }] : []),
  ] : [];
  const detail = state === 'approved' && newest.boardReady == null ? 'Couldn’t check the Board status.' : null;
  return (
    <ArtifactRow name="Presentation video" status={status} detail={detail} action={action} menuItems={menuItems} testId="presentation-video-line">
      {watching && (
        <div className="mt-2 max-w-3xl">
          <PresentationVideoPlayer key={newest.id} size="compact" label="Watch the presentation video" srcFor={(attempt) => `${openHref}?attempt=${attempt}`} />
        </div>
      )}
      {manualPairAvailable && !processing && <ManualVideoPairPanel key={path} path={path} expectedReviewId={state==='review'?newest.id:null} onQueued={load} />}
      <div aria-live="polite">
        {loadFailed && <p className="mt-1 text-xs text-gray-700">Couldn’t refresh the video status. Retrying…</p>}
        {boardStale && <p className="mt-1 text-sm text-gray-700">{PV_STALE_TEXT}</p>}
        {state === 'superseded' && <p className="mt-1 text-sm text-gray-700">{PV_SUPERSEDED_REASON_TEXT(newest.failureCode)}</p>}
        {state === 'failed' && <p className="mt-1 text-sm text-gray-700">{PV_REASON_TEXT(newest.failureCode)}</p>}
      </div>
      {confirmTargetLive && confirming.kind === 'approve' && (
        <div className="mt-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alertdialog" aria-label="Approve the presentation video">
          <p>Approve this video for the Board? Board members will be able to watch it.</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="primary" type="button" onClick={() => void approve(confirming.splitId)} disabled={busy}>Approve video</Button>
            <Button size="sm" variant="outline" type="button" onClick={() => setConfirming(null)} disabled={busy}>Not yet</Button>
          </div>
        </div>
      )}
      {confirmTargetLive && confirming.kind === 'recreate' && (
        <div className="mt-2 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950" role="alertdialog" aria-label="Create the presentation video again">
          <p>{state === 'review' ? 'This discards the video waiting for your check and makes a new one.' : 'This replaces the approved video once the new one is approved.'}</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="primary" type="button" onClick={() => void create(confirming.splitId)} disabled={busy}>Create again</Button>
            <Button size="sm" variant="outline" type="button" onClick={() => setConfirming(null)} disabled={busy}>Keep current video</Button>
          </div>
        </div>
      )}
      {message && <div className="mt-2"><Notice tone={message.tone}>{message.text}</Notice></div>}
    </ArtifactRow>
  );
}

function TranscriptWorkflow({ m, t, z, requestId, transcriptInputRef, refreshToken = 0, shell, setupHeader, onStatusChange, onPreparationUpdated }) {
  const [editionPolicy, setEditionPolicy] = useState(null);
  const handleEditionPolicy = useCallback((enrolled, policy) => {
    setEditionPolicy({ enrolled, activeEditionId: policy?.activeEditionId || null, available: policy?.activeEditionAvailable });
  }, []);
  const [step1Open, setStep1Open] = useState(false);
  const [uploadInstead, setUploadInstead] = useState(false);
  const [summarizeRequest, setSummarizeRequest] = useState(null); // { kinds, anchor } while a Summarize confirmation is open
  const materials = m.data?.materials || [];
  const byType = (type) => materials.find((item) => Number(item.artifactType) === type) || null;
  const material = byType(REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT);
  const recording = byType(REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING);
  const line = describeCurrentTranscript({ material, collection: t.collection });
  const artifact = t.collection?.currentArtifact;
  const generated = line.kind === 'generated';
  const openUrl = material ? materialHref(requestId, material) : null;
  const featureEnabled = t.collection?.featureState === 'enabled';
  const generateReason = !t.collection ? 'Not available right now' : !featureEnabled ? 'Not enabled for this request' : null;
  // Only queued or running work blocks step 1. A stranded 'uploading' job (failed import or abandoned upload) never
  // does; it only shows progress while this browser is uploading and the job is not retired or past its window.
  const active = t.jobs.find((job) => BLOCKING_STATUSES.has(job.status) && !isCancelledRun(job)) || null;
  const uploadingHere = ['upload', 'upload-captions', 'starting'].includes(t.busy)
    ? t.jobs.find((job) => job.status === 'uploading' && !isRetiredUploading(job)) || null : null;
  const progressJob = active || uploadingHere;
  const editing = Boolean(t.correction);
  const presentationEnd = artifact?.presentationEnd && Number.isSafeInteger(artifact.presentationEnd.endMs) ? artifact.presentationEnd : null;
  const boundaryState = artifact?.presentationTranscript?.state;
  const discussionState = artifact?.staffDiscussionTranscript?.state;
  const needsGenerate = ['missing', 'stale'].includes(boundaryState) || ['missing', 'stale'].includes(discussionState);
  const reviewOpen = editing || Boolean(t.showReview && t.focusJob && !ACTIVE_STATUSES.has(t.focusJob.status));
  const readyForReview = !editing && reviewOpen && t.focusJob?.status === 'ready';
  const editable = generated && Boolean(artifact?.bundleEditable);

  // Step 1 stays open while anything in it is in progress, so a chosen file or a running upload never disappears.
  const step1Working = Boolean(active || m.transfer || (m.data?.uploads || []).length || m.file || m.busyUploadId || m.recoveryBusyId
    || m.zoomBusy || m.transcriptFile || m.transcriptStagedId || m.transcriptBusy || t.audioFile || t.vttFile
    || z.busy || z.videoBusy || z.hasActiveCopy || t.uploadProgress !== null || t.confirmNoVtt || ['upload', 'upload-captions', 'starting'].includes(t.busy));
  const step1Done = Boolean(material || readyForReview) && !step1Working;
  const step1Expanded = !step1Done || step1Open;
  // Generating the split transcripts is a Presentation card action, so step 2 is done once the end is confirmed.
  const step2State = reviewOpen || (editable && (!presentationEnd || t.savedDraft)) ? 'current'
    : editable && presentationEnd ? 'done' : 'waiting';
  const step2Collapsed = step2State === 'done' && !reviewOpen && !editing;
  // While a newer transcription is running or waiting to be checked, the published transcript's edit actions would
  // open the older transcript, so they are disabled with the reason (queue: "Old-transcript edit buttons look current").
  const newerPending = t.newerTranscriptPending;
  const editBlocked = Boolean(t.busy) || newerPending;
  const pendingSuffix = newerPending ? ' · wait for the newer transcript' : '';
  const canGenerate = editable && Boolean(presentationEnd) && !editing;
  const generateAnchor = !canGenerate || t.transcriptUpdating ? null : ['missing', 'stale'].includes(boundaryState) ? 'presentation'
    : ['missing', 'stale'].includes(discussionState) ? 'discussion' : null;
  const generateButton = <Button size="sm" variant="outline" type="button" onClick={t.generatePresentationTranscript} disabled={Boolean(t.busy)}>{t.busy === 'presentation-transcript' ? 'Generating…' : 'Generate transcripts'}</Button>;
  const presentationEndText = presentationEnd
    ? `Presentation ends in recording at ${formatTranscriptTurnTime(presentationEnd.endMs)}${presentationEnd.confirmedAt ? ` · confirmed ${fmtDateTime(presentationEnd.confirmedAt)}` : ''}`
    : null;
  const presentationMaterial = byType(REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT);
  const discussionMaterial = byType(REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_TRANSCRIPT);
  // With no transcript yet there is nothing to report per product, unless something was already made.
  const showProducts = Boolean(material || presentationMaterial || discussionMaterial
    || byType(REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT_SUMMARY) || t.presentationSummary.summaryDraft || t.presentationSummary.summaryConflict || artifact?.transcriptSummary?.artifactId
    || byType(REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_SUMMARY) || t.discussionSummary.summaryDraft || t.discussionSummary.summaryConflict
    || artifact?.staffDiscussionSummary?.artifactId);
  // The Board serves the approved cut only for the current transcript, presentation end and recording, so a change to
  // any of them re-reads the video status (the recording part: Codex round 5, four-card commit).
  // The waiting line stands in for rows only when there are none; when rows show, their own chips say what is missing
  // or unknown, so the line would contradict them (owner desktop check, 2026-10-11).
  const resultsWaiting = !(boundaryState === 'bound' || (canGenerate && needsGenerate)) && !showProducts;
  const video = usePresentationVideo(requestId, {
    enabled: showProducts, refreshToken,
    revisionKey: `${artifact?.id || ''}:${artifact?.fingerprint || ''}:${artifact?.presentationEnd?.endMs ?? ''}:${recording?.artifactId || ''}:${recording?.slotVersion ?? ''}`,
  });
  const boardReadiness = resolveBoardReadiness({ t, boundaryState, video, hasVideoMaterial: Boolean(byType(REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_VIDEO)) });
  // Report what the Board materials list shows to the page header's status chip. Until the first video read settles the
  // list may still gain a video line, so the chip waits rather than calling the page ready early.
  // A first read that failed has not shown whether the video feature is on, so it counts as unknown (Codex round 2).
  const videoPending = boardReadiness.videoPending || (showProducts && !video.loaded && !video.loadFailed);
  const videoNeverRead = showProducts && !video.loaded && video.loadFailed;
  const legacyBoardSignature = [boardReadiness.transcript.key, boardReadiness.summary.key,
    ...(boardReadiness.video ? [boardReadiness.video.key] : []), ...(videoPending ? ['pending'] : []),
    ...(videoNeverRead ? ['unknown'] : [])].join(',');
  const boardSignature = !editionPolicy ? 'pending' : editionPolicy.enrolled === null ? 'unknown'
    : editionPolicy.enrolled ? (editionPolicy.activeEditionId ? (editionPolicy.available === false || editionPolicy.available === null ? 'unknown' : 'on') : 'not_yet') : legacyBoardSignature;
  const hasTranscript = Boolean(material || editionPolicy?.activeEditionId);
  // A failed refresh keeps the cached materials on screen, so the chip says unknown until a read succeeds again.
  const readFailed = Boolean(m.readFailed);
  useEffect(() => {
    onStatusChange?.(readFailed ? { available: false, hasTranscript: false, board: [] }
      : { available: true, hasTranscript, board: boardSignature.split(',') });
  }, [onStatusChange, readFailed, hasTranscript, boardSignature]);

  const manualAdd = <>
    {!active && <GenerateForm t={t} />}
    <Button variant="link" type="button" onClick={() => setUploadInstead((value) => !value)} aria-expanded={uploadInstead} className="mt-3">Upload a finished transcript instead</Button>
    {uploadInstead && <UploadForm m={m} inputRef={transcriptInputRef} />}
  </>;
  const recordingBlock = <div className="mt-5 border-t border-gray-200 pt-4"><RecordingBlock m={m} /></div>;
  const recordingSummary = (
    <p className="min-w-0">
      <span data-testid="current-transcript-line">{line.text}</span>
      <span aria-hidden="true" className="text-gray-400"> · </span>
      <span data-testid="current-recording-line">
        {recording
          ? `${recording.backing === 'external' ? 'Zoom recording link' : 'MP4 recording'}${recording.createdAt ? ` · added ${fmtDateTime(recording.createdAt)}` : ''}`
          : 'No recording yet'}
      </span>
    </p>
  );

  return (
    <>
    <section className={shell} data-testid="card-recording-setup" aria-labelledby="recording-transcript-title">
      {setupHeader}
      {m.error && <div className="mt-3"><Notice>{m.error}</Notice></div>}
      {m.notice && <div className="mt-3"><Notice tone="info">{m.notice}</Notice></div>}
      {t.error && <div className="mt-3"><Notice>{t.error}</Notice></div>}
      {t.notice && <div className="mt-3"><Notice tone={/could not|did not|still needs/.test(t.notice) ? 'warning' : 'success'}>{t.notice}</Notice></div>}
      {!reviewOpen && t.conflict && (
        <div className="mt-3" role="alert">
          <Notice tone="warning">Another session changed this. Use Refresh above to load the latest version.</Notice>
        </div>
      )}
      <AttentionBlock t={t} />

      <Step number={1} title="Get the recording" state={step1Done ? 'done' : 'current'} testId="step-recording"
        summary={step1Done && !step1Open && recordingSummary}
        action={step1Done && step1Open && <Button size="sm" variant="outline" type="button" onClick={() => setStep1Open(false)} aria-expanded>Close</Button>}
        menuItems={[
          // The full meeting transcript is the source of the split transcripts, so it lives with setup (owner,
          // 2026-10-11), not with the results. It stays reachable while step 1 is open or a replacement is under way.
          ...(openUrl ? [{ key: 'open-full', label: 'Open full transcript', href: openUrl }] : []),
          ...(generated && artifact ? [
            { key: 'txt', label: 'Download full transcript (TXT)', href: `${t.basePath}/materials/${encodeURIComponent(artifact.id)}/download?format=txt`, download: true },
            { key: 'vtt', label: 'Download full transcript (VTT)', href: `${t.basePath}/materials/${encodeURIComponent(artifact.id)}/download?format=vtt`, download: true },
          ] : []),
          ...(step1Done && !step1Open ? [{ key: 'replace', label: 'Replace recording or transcript', onSelect: () => setStep1Open(true) }] : []),
        ]}>
        {!(step1Done && !step1Open) && <div className="mt-2 text-sm leading-6 text-gray-900">{recordingSummary}</div>}
        {generated && !editing && t.savedDraft && <p className="mt-1 text-xs text-gray-600">Unpublished name edits saved {fmtDateTime(t.savedDraft.createdAt)}</p>}
        {!material && readyForReview && <p className="mt-1 text-sm text-gray-700">A new transcript is ready to check in step 2.</p>}
        {line.kind === 'uploaded' && <p className="mt-1 text-xs text-gray-600">Uploaded file · speaker names cannot be edited here.</p>}
        {progressJob && !editing && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-gray-800" aria-live="polite" data-testid="transcript-progress">
            <p>{isCancellingRun(progressJob) ? 'Cancelling this transcription…' : `${PROGRESS_VERBS[progressJob.status]} ${displayName(progressJob)}${progressJob.created_at ? ` · started ${fmtTime(progressJob.created_at)}` : ''}`}</p>
            <span className="flex items-center gap-3">
              {canCancelRun(progressJob) && <Button variant="link" type="button" onClick={() => void t.discardRun(progressJob)} disabled={Boolean(t.busy)}>{t.busy === 'cancel' ? 'Cancelling…' : 'Cancel this transcription'}</Button>}
            </span>
          </div>
        )}
        {step1Expanded && <>
          {!generateReason && <ZoomImportSection z={z} activeJob={active} transcriptionBusy={Boolean(t.busy)} hasTranscript={Boolean(material)} />}
          <VideoCopyStatus z={z} />
          <details className="mt-5 border-t border-gray-200 pt-3" open={Boolean(m.data?.uploads?.length)}>
            <summary className="cursor-pointer py-2 text-sm font-medium text-gray-700 hover:text-gray-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Import materials manually</summary>
            {generateReason
              ? <>
                <p className="mt-4 text-sm text-gray-700">Transcribing from audio: <span>{generateReason}</span></p>
                <UploadForm m={m} inputRef={transcriptInputRef} />
              </>
              : manualAdd}
            {recordingBlock}
          </details>
        </>}
      </Step>

      <Step number={2} title="Check speaker names and the presentation end in the recording" state={step2State} testId="step-review"
        summary={step2Collapsed && <p data-testid="presentation-end-line">{presentationEndText}</p>}
        menuItems={step2Collapsed ? [
          { key: 'names', label: `${t.savedDraft ? 'Continue editing names' : 'Edit speaker names'}${pendingSuffix}`, disabled: editBlocked, onSelect: t.beginEditNames },
          { key: 'end', label: `${t.savedDraft ? 'Continue editing presentation end' : 'Edit presentation end'}${pendingSuffix}`, disabled: editBlocked, onSelect: t.beginEditNames },
        ] : []}>
        {reviewOpen && <ReviewBlock t={t} editionManaged={editionPolicy?.enrolled === true} />}
        {step2Collapsed ? null : editable && !editing ? <>
            {reviewOpen && <p className="mt-4 border-t border-gray-200 pt-4 text-sm font-semibold text-gray-950">Current published transcript</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" type="button" onClick={t.beginEditNames} disabled={editBlocked}>{t.busy === 'create-draft' ? 'Opening…' : t.savedDraft ? 'Continue editing names' : 'Edit speaker names'}</Button>
            </div>
            {newerPending && <p className="mt-1 text-xs text-gray-600">These edit the published transcript. Wait for the newer transcript before editing.</p>}
            <div className="mt-3" data-testid="presentation-end-line">
              {!presentationEnd ? <>
                <p className="text-sm leading-6 text-gray-900">Presentation end in recording not confirmed. The Board link shows no transcript until a program coordinator confirms the last presentation turn.</p>
                {!t.savedDraft && <Button size="sm" variant="outline" type="button" onClick={t.beginEditNames} disabled={editBlocked} className="mt-2">{t.busy === 'create-draft' ? 'Opening…' : 'Set presentation end'}</Button>}
              </> : <>
                <p className="text-sm leading-6 text-gray-900">{presentationEndText}</p>
                <Button size="sm" variant="outline" type="button" onClick={t.beginEditNames} disabled={editBlocked} className="mt-2">{t.savedDraft ? 'Continue editing presentation end' : 'Edit presentation end'}</Button>
              </>}
            </div>
          </>
            : !reviewOpen && <p className="mt-2 text-sm text-gray-700">
              {!material ? 'Waiting for a transcript from step 1.'
                : line.kind === 'uploaded' ? 'An uploaded transcript file cannot be checked or split here. To name speakers and separate the presentation from the post-presentation discussion, transcribe the meeting audio in step 1.'
                  : 'Waiting for transcript status.'}
            </p>}
      </Step>

      {editionPolicy?.enrolled === true && <PreparationPanel key={requestId} requestId={requestId}
        source={t.correction?.state === 'draft' ? {kind:'correction',operationId:t.correction.operationId,expectedVersion:t.correction.version}
          : artifact?.id && artifact?.fingerprint && presentationEnd ? {kind:'published',artifactId:artifact.id,fingerprint:artifact.fingerprint} : null}
        beforeStart={t.correction?.state === 'draft' ? t.saveReviewForPreparation : null}
        onStarted={t.correction?.state === 'draft' ? () => t.closePreparedReview(t.correction.operationId) : null}
        startLabel={t.correction?.state === 'draft' ? 'Save and prepare materials' : 'Prepare saved materials'}
        blockedReason={t.busy ? 'Wait for the current action to finish.' : t.savedDraft && !t.correction ? 'Continue editing the saved review above before preparing new materials.' : t.dirtyNames || t.dirtyEnd ? 'Save checked names and the presentation ending first.' : t.correction && !t.attendanceReview ? 'Review attendance before preparing the saved review.' : null}
        onUpdated={onPreparationUpdated} />}
      <EarlierRuns t={t} />
    </section>

    <section className={shell} data-testid="card-presentation" aria-labelledby="presentation-card-title">
      <h2 id="presentation-card-title" className="text-lg font-semibold text-gray-950">Presentation</h2>
      {resultsWaiting && <p className="mt-2 text-sm text-gray-700">The presentation transcript and summary appear here once the presentation end is checked.</p>}
      {showProducts && (
        <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-200">
          <PresentationVideoLine v={video} />
          <SummaryBlock t={t} s={t.presentationSummary} materials={materials} request={summarizeRequest} setRequest={setSummarizeRequest} requestId={requestId} />
          <DerivativeRow state={boundaryState} label="Presentation transcript" material={presentationMaterial} requestId={requestId} testId="presentation-transcript-row" updating={t.transcriptUpdating}
            action={generateAnchor === 'presentation' ? generateButton : null} needsEnd={editable && !presentationEnd} />
        </ul>
      )}
    </section>

    <section className={shell} data-testid="card-staff-discussion" aria-labelledby="staff-discussion-card-title">
      <h2 id="staff-discussion-card-title" className="text-lg font-semibold text-gray-950">Post-presentation discussion</h2>
      {resultsWaiting && <p className="mt-2 text-sm text-gray-700">The post-presentation discussion transcript and summary appear here once the presentation end is checked.</p>}
      {showProducts && (
        <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-200">
          <SummaryBlock t={t} s={t.discussionSummary} kind="discussion" materials={materials} request={summarizeRequest} setRequest={setSummarizeRequest} requestId={requestId} />
          <DerivativeRow state={discussionState} label="Post-presentation discussion transcript" material={discussionMaterial} requestId={requestId} testId="discussion-transcript-row" updating={t.transcriptUpdating}
            action={generateAnchor === 'discussion' ? generateButton : null} needsEnd={editable && !presentationEnd} />
        </ul>
      )}
    </section>

    <section className={shell} data-testid="card-board-materials" aria-labelledby="board-card-title">
      <BoardPageHeading m={m} />
      <PresentationApprovalPanel key={requestId} requestId={requestId} refreshToken={refreshToken} onPolicyChange={handleEditionPolicy} />
      {editionPolicy?.enrolled === false && <BoardReadiness readiness={boardReadiness} />}
    </section>
    </>
  );
}

// Board materials readiness (owner decision 2026-10-11): one line per presentation item the Board page can show, with
// whether it is there now. Status only; the actions stay in the Presentation card. Applicant materials are listed by
// the Applicant materials card and are not repeated here.
const BOARD_ON = { key: 'on', tone: 'green', label: 'On the Board page' };
const BOARD_NOT_YET = { key: 'not_yet', tone: 'gray', label: 'Not yet' };
const BOARD_UNKNOWN = { key: 'unknown', tone: 'gray', label: 'Status unknown' };
// The list and the page header's status chip both read this, so the chip summarizes exactly the lines shown. The video
// line is null when it is not shown; videoPending is true while the video feature is on but its state is still loading.
function resolveBoardReadiness({ t, boundaryState, video, hasVideoMaterial }) {
  const { summaryStatusCurrent, published } = publishedSummaryOf(t, t.presentationSummary);
  // Without a current transcript collection (never loaded, or its last refresh failed) both answers are unknown; the
  // summary read also reports 'not_needed' without one, which is not evidence of absence.
  const transcript = !t.collectionCurrent ? BOARD_UNKNOWN : boundaryState === 'bound' ? BOARD_ON : BOARD_NOT_YET;
  const summary = !t.collectionCurrent || !summaryStatusCurrent ? BOARD_UNKNOWN : published?.state === 'bound' ? BOARD_ON : BOARD_NOT_YET;
  // The server adds boardVideo only when an approved split is among its recent ones, so an absent status proves no
  // approved video exists only when that list is the whole history; otherwise an older approval may still be served
  // (Codex rounds 3-4). A Presentation video record among the staff materials also makes absence unproven.
  const absenceProven = video.historyComplete && !hasVideoMaterial;
  const videoStatus = !video.loaded ? null
    : !video.statusCurrent ? BOARD_UNKNOWN
    : video.boardStatus === 'bound' ? BOARD_ON
      : video.boardStatus === 'unknown' || (!video.boardStatus && !absenceProven) ? BOARD_UNKNOWN : BOARD_NOT_YET;
  return { transcript, summary, video: video.available ? videoStatus : null, videoPending: Boolean(video.available && !videoStatus) };
}
function BoardReadiness({ readiness }) {
  return (
    <ul className="mt-3 divide-y divide-gray-100 border-t border-gray-200" data-testid="board-readiness" aria-label="On the Board page">
      <ArtifactRow name="Presentation transcript" status={readiness.transcript} testId="board-readiness-transcript" />
      <ArtifactRow name="Presentation summary" status={readiness.summary} testId="board-readiness-summary" />
      {readiness.video && <ArtifactRow name="Presentation video" status={readiness.video} testId="board-readiness-video" />}
    </ul>
  );
}

function RecordingBlock({ m }) {
  const [replaceOpen, setReplaceOpen] = useState(false);
  const recording = (m.data?.materials || []).find((item) => Number(item.artifactType) === REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING) || null;
  const intents = m.data?.uploads || [];
  const confirmed = m.transfer?.confirmedBytes || 0;
  const inFlight = Math.max(0, (m.transfer?.inFlightBytes || confirmed) - confirmed);
  const lockedByWork = Boolean(m.busyUploadId || m.recoveryBusyId || m.zoomBusy);
  const showInputs = !recording || replaceOpen || lockedByWork || Boolean(m.file) || intents.length > 0;
  return (
    <section aria-labelledby="recording-transcript-recording-title">
      <h4 id="recording-transcript-recording-title" className="text-sm font-semibold text-gray-950">Video recording</h4>
      <p className="mt-1 text-xs text-gray-600">Zoom link or MP4, kept for staff. Saving a new one replaces the current one.</p>
      {recording && !showInputs && <Button size="sm" variant="outline" type="button" onClick={() => setReplaceOpen(true)} className="mt-3">Replace recording</Button>}
      {showInputs && <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="recording-transcript-zoom-link" className="block text-xs font-medium text-gray-700">Zoom link (paste the share message if it has a passcode)</label>
          <textarea
            id="recording-transcript-zoom-link" rows={3} maxLength={12000} value={m.zoomText} disabled={m.zoomBusy}
            onChange={(event) => m.changeZoomText(event.target.value)}
            className={INPUT}
          />
          {m.zoomError && <p role="alert" className="mt-2 text-sm text-red-800">{m.zoomError}</p>}
          <Button type="button" size="sm" className="mt-3" loading={m.zoomBusy} disabled={!m.zoomText.trim() || lockedByWork} onClick={m.saveZoom}>Save Zoom link</Button>
        </div>
        <div>
          <label htmlFor="recording-transcript-mp4" className="block text-xs font-medium text-gray-700">MP4 file</label>
          <input id="recording-transcript-mp4" type="file" accept="video/mp4,.mp4" disabled={lockedByWork} onChange={(event) => m.setFile(event.target.files?.[0] || null)} className={FILE_INPUT} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={!m.file || lockedByWork} loading={m.busyUploadId === 'new'} onClick={m.begin}>Upload MP4</Button>
            {m.busyUploadId && m.transfer?.phase && !['paused', 'complete'].includes(m.transfer.phase) && (
              <Button type="button" size="sm" variant="outline" disabled={m.pauseRequested} onClick={m.requestPause}>Pause after fragment</Button>
            )}
          </div>
        </div>
      </div>}
      {m.transfer && (
        <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-950" aria-live="polite">
          <p className="font-semibold">{phaseCopy(m.transfer)}</p>
          <progress className="mt-3 w-full" max="100" value={m.transfer.percent || 0} aria-label="Confirmed upload progress" />
          <p className="mt-2">Confirmed: {formatBytes(confirmed)} of {formatBytes(m.transfer.totalBytes)}</p>
          <p>In flight, not yet confirmed: {formatBytes(inFlight)}</p>
          <p>Throughput: {m.transfer.mbps == null ? (m.transfer.rateStale ? 'Unknown while waiting' : 'Measuring…') : `${m.transfer.mbps.toFixed(2)} Mbps`}</p>
          <p>ETA: {m.transfer.etaSeconds == null ? 'Unknown while waiting' : `${Math.ceil(m.transfer.etaSeconds)} seconds`}</p>
        </div>
      )}
      {intents.length > 0 && (
        <div className="mt-4">
          <h4 className="text-sm font-semibold text-gray-900">Unfinished uploads</h4>
          <ul className="mt-2 divide-y divide-gray-200 border-y border-gray-200">
            {intents.map((intent) => (
              <li key={intent.uploadId} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <p className="font-medium text-gray-900">{intent.filename}</p>
                  <p className="text-xs text-gray-500">{formatBytes(intent.size)} · {intent.state}</p>
                  <p className="mt-1 text-xs text-gray-600">Upload started: {formatUploadTimestamp(intent.createdAt)}</p>
                  <p className="text-xs text-gray-600">Last status update: {formatUploadTimestamp(intent.updatedAt)}</p>
                  <p className="text-xs text-gray-500">Status updates may include automatic checks, not a new upload attempt.</p>
                </div>
                <div className="flex gap-2">
                  {intent.canResume && <Button type="button" size="sm" variant="outline" disabled={lockedByWork} onClick={() => m.resume(intent)}>Resume</Button>}
                  {intent.canRetry && <Button type="button" size="sm" variant="outline" disabled={lockedByWork} loading={m.recoveryBusyId === intent.uploadId} onClick={() => m.retry(intent)}>Retry upload</Button>}
                  {intent.canFinalize && <Button type="button" size="sm" disabled={lockedByWork} loading={m.busyUploadId === intent.uploadId} onClick={() => m.finish(intent.uploadId)}>Finish saving</Button>}
                  {intent.canCancel && !intent.canFinalize && <Button type="button" size="sm" variant="outline" disabled={Boolean(m.zoomBusy || m.recoveryBusyId || (m.busyUploadId && m.busyUploadId !== intent.uploadId))} onClick={() => m.setConfirmCancelId(intent.uploadId)}>Cancel</Button>}
                </div>
                {m.cancelFailure?.uploadId === intent.uploadId && (
                  <div role="alert" className="w-full text-sm text-red-700">
                    <p>Could not cancel this upload. {m.cancelFailure.message}</p>
                    {m.cancelFailure.canDismiss && <div className="mt-2">
                      <p className="text-gray-700">Remove this attempt from the list? Background checks will continue. Saved recordings will not be deleted.</p>
                      <Button type="button" size="sm" variant="outline" disabled={Boolean(m.recoveryBusyId)} onClick={() => m.cancel(intent, true)}>Dismiss upload attempt</Button>
                    </div>}
                  </div>
                )}
                {m.confirmCancelId === intent.uploadId && (
                  <div className="w-full rounded border border-amber-200 bg-amber-50 p-3 text-amber-950">
                    <p>Cancel this unfinished upload? Unsaved progress will be lost. A completed recording will remain available to finish saving.</p>
                    <div className="mt-2 flex gap-2">
                      <Button type="button" size="sm" disabled={Boolean(m.recoveryBusyId)} onClick={() => m.cancel(intent)}>Cancel upload</Button>
                      <Button type="button" size="sm" variant="outline" disabled={Boolean(m.recoveryBusyId)} onClick={() => m.setConfirmCancelId(null)}>Keep upload</Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

// The Board materials card heading and link actions; what the Board page shows is listed under it (BoardReadiness). The raw URL is
// never printed; it appears only in the manual-copy field when the clipboard is unavailable.
function BoardPageHeading({ m }) {
  const { link, linkBusy, linkError, linkCopied, manualCopy, confirmReissue } = m;
  const expires = link?.expiresAt ? new Date(link.expiresAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : null;
  return (
    <div data-testid="presentation-link-controls">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 id="board-card-title" className="text-lg font-semibold text-gray-950">Board materials</h2>
        {link?.url && expires && <span className="text-xs text-gray-600">Link expires {expires}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!link && <Button type="button" size="sm" variant="outline" loading={linkBusy} disabled={linkBusy} onClick={() => m.mutateLink('ensure')}>Generate link</Button>}
          {link?.url && <Button type="button" size="sm" variant="outline" onClick={m.copyLink}>{linkCopied ? 'Copied' : 'Copy link'}</Button>}
          {link?.url && <a className={BTN} href={link.url} target="_blank" rel="noopener noreferrer">Open Board page</a>}
          {link && !link.url && !confirmReissue && <Button type="button" size="sm" variant="outline" disabled={linkBusy} onClick={() => m.setConfirmReissue(true)}>Issue new link</Button>}
          {link?.url && <OverflowMenu label="More actions for the Board link" items={[
            { key: 'reissue', label: 'Issue new link', disabled: linkBusy || confirmReissue, onSelect: () => m.setConfirmReissue(true) },
          ]} />}
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-600">The Board page shows applicant materials and eligible presentation items. Reviewed presentation approval controls which version is available; the full recording and post-presentation discussion are never included. Making or copying the link sends no email.</p>
      {link && !link.url && <p className="mt-2 text-sm text-amber-800">The current link cannot be read. Issue a new link to replace it.</p>}
      {manualCopy && link?.url && <input aria-label="Presentation link for manual copy" readOnly value={link.url} onFocus={(event) => event.currentTarget.select()} className="mt-2 w-full rounded border border-gray-300 p-2 font-mono text-xs" />}
      {confirmReissue && (
        <div className="mt-3 rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p>The current presentation link will stop working immediately.</p>
          <div className="mt-2 flex gap-2">
            <Button type="button" size="sm" loading={linkBusy} disabled={linkBusy} onClick={() => m.mutateLink('reissue')}>Issue new link</Button>
            <Button type="button" size="sm" variant="outline" disabled={linkBusy} onClick={() => m.setConfirmReissue(false)}>Keep current link</Button>
          </div>
        </div>
      )}
      {linkError && <p role="alert" className="mt-2 text-sm text-red-700">{linkError}</p>}
    </div>
  );
}

function RecordingAndTranscriptCardForRequest({ requestId, onStatusChange, active = true }) {
  const transcriptInputRef = useRef(null);
  const hashScrollDoneRef = useRef(false);
  const m = useMaterials(requestId, transcriptInputRef);
  const [summaryRefresh, setSummaryRefresh] = useState(REFRESH_IDLE);
  const t = useTranscription(requestId, { onMaterialsChanged: m.load, summaryRefresh });
  const jobsSignature = t.jobs.map((job) => `${job.id}:${job.status}:${job.cleanupPending === true ? 'c' : ''}`).join('|');
  const z = useZoomImport(requestId, { onImported: t.loadCollection, jobsSignature, onVideoCopied: m.load });
  useEffect(() => {
    if (!active || hashScrollDoneRef.current || typeof window === 'undefined' || window.location.hash !== '#recording-and-transcript-card') return;
    const card = document.getElementById('recording-and-transcript-card');
    if (!card) return;
    hashScrollDoneRef.current = true;
    card.scrollIntoView?.({ block: 'start' });
  }, [active]);
  const heading = <h2 className="text-lg font-semibold text-gray-950">Recording setup</h2>;
  // One Refresh for all four cards (redesign §6 B): transcription status, materials and Board link, the Zoom list, the
  // presentation video and then both summaries (once each; see useSummaryKind). A failed load keeps its own Retry where
  // it failed (DESIGN.md State Rule), and the speaker editor keeps its Refresh, which preserves unsaved edits.
  const [refreshing, setRefreshing] = useState(false);
  const [refreshToken, setRefreshToken] = useState(0);
  const refreshAll = async () => {
    setRefreshing(true);
    setRefreshToken((value) => value + 1);
    setSummaryRefresh((value) => ({ ...value, begin: value.begin + 1 }));
    try {
      await Promise.allSettled([
        t.loadCollection(),
        m.load(),
        z.status === 'available' ? z.refresh() : null,
      ]);
      setSummaryRefresh((value) => ({ ...value, settle: value.settle + 1 }));
    } finally {
      setRefreshing(false);
    }
  };
  const preparationUpdatesLive = useRef(false);
  useEffect(() => { preparationUpdatesLive.current=true;return () => { preparationUpdatesLive.current=false; }; }, []);
  const onPreparationUpdated = useCallback(async () => {
    if (!preparationUpdatesLive.current) return;
    setSummaryRefresh(value => ({...value,begin:value.begin+1}));
    await Promise.allSettled([m.load(),t.loadCollection()]);
    if (!preparationUpdatesLive.current) return;
    setSummaryRefresh(value => ({...value,settle:value.settle+1}));
    setRefreshToken(value=>value+1);
  }, [m.load,t.loadCollection]);
  const shell = 'mt-8 min-w-0 rounded-xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6';
  // Without the materials data the four cards cannot say where the visit stands, so the header chip shows it as unknown.
  const cardUnavailable = Boolean(m.unavailable || (!m.data && m.readFailed));
  useEffect(() => {
    if (cardUnavailable) onStatusChange?.({ available: false, hasTranscript: false, board: [] });
  }, [onStatusChange, cardUnavailable]);
  if (m.unavailable) return <section id="recording-and-transcript-card" className={shell} data-testid="recording-and-transcript-card">{heading}<p className="mt-2 text-sm text-gray-700">Recording and transcripts are not available for this request.</p></section>;
  // One Refresh on the Recording setup card covers all four cards (they share one data set).
  const setupHeader = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div id="recording-transcript-title">{heading}</div>
      {m.data && <Button size="sm" variant="outline" type="button" data-testid="card-refresh" onClick={() => void refreshAll()} disabled={refreshing || z.refreshing || t.loading || Boolean(t.busy)}>{refreshing ? 'Refreshing…' : 'Refresh'}</Button>}
    </div>
  );
  return (
    <div id="recording-and-transcript-card" className="min-w-0" data-testid="recording-and-transcript-card">
      {m.data
        ? <TranscriptWorkflow m={m} t={t} z={z} requestId={requestId} transcriptInputRef={transcriptInputRef} refreshToken={refreshToken} shell={shell} setupHeader={setupHeader} onStatusChange={onStatusChange} onPreparationUpdated={onPreparationUpdated} />
        : (
          <section className={shell} data-testid="card-recording-setup" aria-labelledby="recording-transcript-title">
            {setupHeader}
            {m.loading && <p className="mt-4 text-sm text-gray-500">Loading…</p>}
            {m.error && <div className="mt-4"><Notice>{m.error}</Notice></div>}
          </section>
        )}
    </div>
  );
}

export default function RecordingAndTranscriptCard({ requestId, onStatusChange, active = true }) {
  if (!requestId) return null;
  return <RecordingAndTranscriptCardForRequest key={requestId} requestId={requestId} active={active} onStatusChange={onStatusChange} />;
}
