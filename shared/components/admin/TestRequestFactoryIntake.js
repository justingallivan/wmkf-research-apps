import { useEffect, useRef, useState } from 'react';
import { requestJson } from '../../utils/api-request';
import { DOCUMENT_KIND_LABELS, LIMITS } from '../../config/testRequestFactory';
import { messageFor } from './test-request-factory-copy';
import {
  ERROR_BAND, INPUT, TABLE_WRAP, TH, buttonProps, focusAndShow, formatBytes,
} from './test-request-factory-ui';

const NUMBER_PATTERN = /^\d{1,10}$/;

// A calendar Board date (`YYYY-MM-DD`) shown as "December 10, 2026", and its fiscal year
// ("December 2026", the rule the server applies), read in UTC so the day never shifts.
function formatBoardDate(value) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}
function fiscalYearOf(value) {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}
const KEY_UNAVAILABLE = "This browser can't create the safe request key a new Request needs, so nothing was started. Use a current browser and try again.";

function mintKey() {
  const crypto = globalThis.crypto;
  return typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : null;
}

const STOPPED_COPY = "Stopped waiting. The lookup may still finish on the server; nothing was created. Look up the source again when you're ready.";

function elapsedText(seconds) {
  if (seconds < 1) return '';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `Started ${minutes ? `${minutes} min ` : ''}${rest} s ago`;
}

function Reason({ id, children }) {
  return <p id={id} className="text-sm leading-6 text-gray-600">{children}</p>;
}

/**
 * Source lookup and Confirm. The idempotency key is minted when a lookup
 * succeeds and kept in a ref for every Confirm of that draft, including after
 * a failed or lost response; only a new lookup or "Create another" replaces
 * it. It is never derived from the label or the number.
 *
 * `writeBlock` is '' when writes are allowed, else the reason they are not.
 * `onLookupStart` lets the section abort whatever run work is in flight;
 * `getSelectionToken()` is read when Confirm starts; `onReserved(run, token)` hands the run
 * back and returns true only if it was selected (false when the selection moved meanwhile).
 */
export default function TestRequestFactoryIntake({
  writeBlock, onLookupStart, onReserved, getSelectionToken, hasSelection = false,
}) {
  const [sourceNumber, setSourceNumber] = useState('');
  const [looking, setLooking] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [draft, setDraft] = useState(null);
  const [form, setForm] = useState({ label: '', cycleCode: '', typed: '', programDirectorId: '' });
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [reserved, setReserved] = useState(null);
  const [keyMissing, setKeyMissing] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [stoppedNotice, setStoppedNotice] = useState('');
  const summaryHeadingRef = useRef(null);
  const reservedRef = useRef(null);
  const sourceInputRef = useRef(null);
  const labelInputRef = useRef(null);
  // Focus for actions whose own button unmounts: 'label' or 'source', applied after the next render.
  const pendingFocusRef = useRef(null);
  const keyRef = useRef(null);
  const lookupControllerRef = useRef(null);
  const lookupSeqRef = useRef(0);
  const confirmingRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      lookupControllerRef.current?.abort();
    };
  }, []);

  // Elapsed time while a lookup runs; the interval ends with the lookup and on unmount.
  useEffect(() => {
    if (!looking) return undefined;
    const started = Date.now();
    const timer = setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => { clearInterval(timer); };
  }, [looking]);

  // Focus follows the step the operator just completed: the draft's summary, then the reserved line.
  const hasDraft = Boolean(draft);
  useEffect(() => { if (hasDraft) focusAndShow(summaryHeadingRef.current); }, [hasDraft, draft]);
  useEffect(() => { if (reserved) focusAndShow(reservedRef.current); }, [reserved]);

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    const element = target === 'label' ? labelInputRef.current : sourceInputRef.current;
    if (element) {
      pendingFocusRef.current = null;
      element.focus();
    }
  });

  const trimmedNumber = sourceNumber.trim();
  const lookupReason = (() => {
    if (writeBlock) return writeBlock;
    if (confirming) return 'Waiting for the run to finish reserving.';
    if (!NUMBER_PATTERN.test(trimmedNumber)) return `Enter a Request number of 1 to ${LIMITS.requestNumberMax} digits.`;
    return '';
  })();

  async function lookup(event) {
    event.preventDefault();
    if (lookupReason || looking) return;
    onLookupStart?.();
    lookupSeqRef.current += 1;
    const seq = lookupSeqRef.current;
    lookupControllerRef.current?.abort();
    const controller = new AbortController();
    lookupControllerRef.current = controller;
    // A new lookup discards the previous draft and its key.
    keyRef.current = null;
    setDraft(null);
    setReserved(null);
    setKeyMissing(false);
    setConfirmError('');
    setLookupError('');
    setForm({ label: '', cycleCode: '', typed: '', programDirectorId: '' });
    setElapsed(0);
    setStoppedNotice('');
    setLooking(true);
    try {
      const body = await requestJson('/api/admin/test-requests/runs/source', {
        method: 'POST',
        body: { sourceRequestNumber: trimmedNumber },
        signal: controller.signal,
        fallbackMessage: 'The source Request could not be read.',
      });
      if (controller.signal.aborted || seq !== lookupSeqRef.current || !mountedRef.current) return;
      const key = mintKey();
      if (!key) {
        setLookupError(KEY_UNAVAILABLE);
        return;
      }
      keyRef.current = key;
      setDraft(body);
      setForm({
        label: `Test clone of Request ${body.summary?.requestNumber ?? trimmedNumber}`,
        cycleCode: body.defaults?.cycleCode ?? '',
        typed: '',
        programDirectorId: '',
      });
    } catch (error) {
      if (controller.signal.aborted || seq !== lookupSeqRef.current || !mountedRef.current || error?.name === 'AbortError') return;
      setLookupError(messageFor(error));
    } finally {
      if (seq === lookupSeqRef.current && mountedRef.current) setLooking(false);
    }
  }

  function stopWaiting() {
    lookupSeqRef.current += 1;
    lookupControllerRef.current?.abort();
    setLooking(false);
    setStoppedNotice(STOPPED_COPY);
    pendingFocusRef.current = 'source';
  }

  // A different source: forget the draft and reservation (and its key); the typed number stays for editing.
  function lookupDifferent() {
    pendingFocusRef.current = 'source';
    lookupSeqRef.current += 1;
    lookupControllerRef.current?.abort();
    keyRef.current = null;
    setDraft(null);
    setReserved(null);
    setKeyMissing(false);
    setConfirmError('');
    setLookupError('');
    setStoppedNotice('');
    setForm({ label: '', cycleCode: '', typed: '', programDirectorId: '' });
  }

  const summary = draft?.summary || null;
  // Cycles the server can resolve: a row with no Board date is refused at Confirm, so it is not offered.
  const cycleOptions = Array.isArray(draft?.cycles) ? draft.cycles.filter((cycle) => cycle.boardDate) : [];
  const chosenCycle = cycleOptions.find((cycle) => cycle.cycleCode === form.cycleCode) || null;
  // Production only (owner, 2026-12-04): the Program Directors on real
  // Research requests, one list for every cycle; '' is the signed-in user.
  const offersDirector = Boolean(draft) && Object.hasOwn(draft, 'programDirectors');
  const directorOptions = offersDirector && Array.isArray(draft.programDirectors)
    ? draft.programDirectors.filter((d) => typeof d?.id === 'string' && typeof d?.name === 'string')
    : [];
  const chosenDirectorId = directorOptions.some((d) => d.id === form.programDirectorId) ? form.programDirectorId : '';
  const lookupPrimary = !draft && !hasSelection;
  const label = form.label.trim();
  const confirmReason = (() => {
    if (writeBlock) return writeBlock;
    if (keyMissing) return KEY_UNAVAILABLE;
    if (confirming) return 'Reserving the run…';
    if (!label) return 'Enter a test label.';
    if (label.length > LIMITS.labelMax) return `Keep the test label to ${LIMITS.labelMax} characters or fewer.`;
    if (!cycleOptions.length) return 'No Grant Cycle with a Board date is available. Add one in the cycle calendar first.';
    if (!chosenCycle) return 'Choose a Grant Cycle.';
    if (/^[JD]\d{2}$/.test(chosenCycle.cycleCode) && Number(chosenCycle.cycleCode.slice(1)) >= 27 && draft?.preparedFixtureBlocker) return `${draft.preparedFixtureBlocker} Choose a completed source or an earlier cycle.`;
    if (summary && form.typed !== summary.requestNumber) return `Type Request number ${summary.requestNumber} exactly to confirm.`;
    return '';
  })();

  async function confirm(event) {
    event.preventDefault();
    if (confirmReason || confirmingRef.current || !draft || !keyRef.current) return;
    confirmingRef.current = true;
    const token = getSelectionToken?.();
    setConfirming(true);
    setConfirmError('');
    try {
      const reply = await requestJson('/api/admin/test-requests/runs', {
        method: 'POST',
        body: {
          draftId: draft.draftId,
          idempotencyKey: keyRef.current, // the same key on every retry of this draft
          confirmSourceRequestNumber: form.typed,
          testLabel: label,
          cycleCode: chosenCycle.cycleCode,
          ...(chosenDirectorId ? { programDirectorId: chosenDirectorId } : {}),
        },
        fallbackMessage: 'The run could not be reserved.',
      });
      if (!mountedRef.current) return;
      // The run stores the cycle's Board date as its meeting date, so a different date means a different cycle.
      const day = (value) => String(value ?? '').slice(0, 10);
      const differs = reply.created === false
        && (reply.run.testLabel !== label || day(reply.run.meetingDate) !== chosenCycle.boardDate);
      const selected = onReserved ? onReserved(reply.run, token) : true;
      const leftOut = Array.isArray(reply.intakeFieldsLeftOut) ? reply.intakeFieldsLeftOut.filter((name) => typeof name === 'string') : [];
      const reviewersMissing = Number.isInteger(reply.castReviewersMissing) && reply.castReviewersMissing > 0 ? reply.castReviewersMissing : 0;
      const directorDiffers = reply.created === false && reply.directorDiffers === true;
      const directorUnverified = reply.created === false && !directorDiffers && reply.directorUnverified === true;
      setReserved({ run: reply.run, differs, directorDiffers, directorUnverified, selected: selected !== false, leftOut, reviewersMissing });
    } catch (error) {
      if (mountedRef.current && error?.name !== 'AbortError') setConfirmError(messageFor(error));
    } finally {
      confirmingRef.current = false;
      if (mountedRef.current) setConfirming(false);
    }
  }

  function createAnother() {
    pendingFocusRef.current = 'label';
    keyRef.current = mintKey();
    setKeyMissing(!keyRef.current);
    setReserved(null);
    setConfirmError(keyRef.current ? '' : KEY_UNAVAILABLE);
    setForm((current) => ({ ...current, label: `Test clone of Request ${summary?.requestNumber ?? ''}`, typed: '' }));
  }

  const update = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setConfirmError('');
  };

  const mismatch = reserved?.differs;
  const documentCount = Array.isArray(summary?.documents) ? summary.documents.length : null;
  const reservedRun = reserved?.run;

  return (
    <div className="space-y-6">
      {reserved ? (
        <div role="status" className="rounded-xl border border-green-200 bg-green-50 px-4 py-4 text-sm leading-6 text-green-900">
          <p ref={reservedRef} tabIndex={-1} className="font-semibold focus:outline-none">
            {`Source Request ${summary?.requestNumber ?? reservedRun.sourceRequestNumber} · reserved as "${reservedRun.testLabel}" (fiscal year ${reservedRun.fiscalYear || 'not set'}, meeting ${String(reservedRun.meetingDate ?? '').slice(0, 10) || 'not set'}${documentCount === null ? '' : `, ${documentCount} ${documentCount === 1 ? 'document' : 'documents'}`})`}
          </p>
          <p className="mt-1">Nothing has been created in Dataverse yet. Start it from the run panel below.</p>
          {!reserved.selected ? <p className="mt-1">Select it in the run list to start it.</p> : null}
          {mismatch ? (
            <p className="mt-1 font-semibold">This run was already reserved by an earlier attempt, with the values shown here, not the ones you just entered. To use different values, choose Create another.</p>
          ) : null}
          {reserved.directorDiffers ? (
            <p className="mt-1 font-semibold">This run was already reserved by an earlier attempt with a different Program Director, and it keeps that one. To use the Program Director you chose, choose Create another.</p>
          ) : null}
          {reserved.directorUnverified ? (
            <p className="mt-1">This run was already reserved by an earlier attempt. Its Program Director could not be checked just now. Once the test Request is created, open it in the Workbench to see which Program Director it names.</p>
          ) : null}
          {reserved.leftOut?.length ? (
            <p className="mt-1">{`The clone will not carry these fields from the source, because this environment cannot take them: ${reserved.leftOut.join(', ')}.`}</p>
          ) : null}
          {reserved.reviewersMissing ? (
            <p className="mt-1">{`The clone will suggest ${5 - reserved.reviewersMissing} of the 5 test reviewers. The other ${reserved.reviewersMissing === 1 ? 'one has' : `${reserved.reviewersMissing} have`} not been set up yet.`}</p>
          ) : null}
          <div className="mt-3 flex flex-wrap gap-3">
            <button type="button" {...buttonProps(false)} onClick={createAnother}>Create another</button>
            <button type="button" {...buttonProps(false)} onClick={lookupDifferent}>Look up a different source</button>
          </div>
        </div>
      ) : (
        <form onSubmit={lookup} className="max-w-2xl">
          <label htmlFor="factory-source-number" className="block text-sm font-semibold text-gray-950">Source Request number</label>
          <p id="factory-source-help" className="mt-1 text-sm leading-6 text-gray-600">
            The source Request is read and left unchanged. Its documents are checked before anything is reserved.
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              id="factory-source-number"
              ref={sourceInputRef}
              aria-describedby="factory-source-help factory-lookup-reason"
              value={sourceNumber}
              onChange={(event) => { setSourceNumber(event.target.value); setLookupError(''); }}
              inputMode="numeric"
              autoComplete="off"
              maxLength={LIMITS.requestNumberMax}
              className={`${INPUT} mt-0 flex-1`}
            />
            <button type="submit" disabled={Boolean(lookupReason) || looking} {...buttonProps(lookupPrimary)}>
              {looking ? 'Looking up…' : 'Look up source'}
            </button>
          </div>
          {writeBlock || (lookupReason && trimmedNumber) ? <div className="mt-2"><Reason id="factory-lookup-reason">{lookupReason}</Reason></div> : <span id="factory-lookup-reason" />}
        </form>
      )}

      {looking ? (
        <div className="space-y-2">
          <p role="status" className="text-sm text-gray-700">Reading the source Request and checking its documents. This can take a few minutes.</p>
          {elapsedText(elapsed) ? <p className="text-sm text-gray-600">{elapsedText(elapsed)}</p> : null}
          <button type="button" {...buttonProps(false)} onClick={stopWaiting}>Stop waiting</button>
        </div>
      ) : null}
      {stoppedNotice && !looking ? <p role="status" className="text-sm text-gray-700">{stoppedNotice}</p> : null}
      {lookupError ? <div role="alert" className={ERROR_BAND}>{lookupError}</div> : null}

      {summary && !reserved ? (
        <section aria-labelledby="factory-summary-heading" className="space-y-5 border-t border-gray-200 pt-6">
          <div>
            <h3 id="factory-summary-heading" ref={summaryHeadingRef} tabIndex={-1} className="text-base font-semibold text-gray-950 focus:outline-none">Source Request {summary.requestNumber}</h3>
            <p className="mt-1 max-w-3xl text-sm leading-6 text-gray-600">
              {draft.source?.title || 'Title unavailable'} · {draft.source?.applicant || 'Applicant unavailable'}
            </p>
            <dl className="mt-2 grid gap-x-8 gap-y-1 text-sm sm:grid-cols-2">
              <div className="flex gap-2"><dt className="text-gray-600">Grant Cycle</dt><dd className="font-semibold text-gray-950">{draft.source?.cycleCode || 'No cycle'}</dd></div>
            </dl>
          </div>
          <div className={TABLE_WRAP}>
            <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
              <caption className="sr-only">Documents that would be copied</caption>
              <thead className="bg-gray-50 text-xs font-semibold uppercase tracking-wide text-gray-600">
                <tr>
                  <th scope="col" className={TH}>Kind</th>
                  <th scope="col" className={TH}>Name</th>
                  <th scope="col" className={TH}>Size</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200 bg-white">
                {summary.documents?.length ? summary.documents.map((document) => (
                  <tr key={`${document.kind}-${document.name}-${document.sha256Prefix}`}>
                    <td className="px-4 py-3">{DOCUMENT_KIND_LABELS[document.kind] || document.kind}</td>
                    <td className="px-4 py-3 font-semibold text-gray-950">{document.name}</td>
                    <td className="px-4 py-3 tabular-nums text-gray-600">{formatBytes(document.size)}</td>
                  </tr>
                )) : (
                  <tr><td colSpan={3} className="px-4 py-6 text-center text-gray-600">This Request has no documents to copy.</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <form onSubmit={confirm} className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-3">
              <label className="block text-sm font-semibold text-gray-800">
                Test label
                <input ref={labelInputRef} value={form.label} onChange={(event) => update('label', event.target.value)} maxLength={LIMITS.labelMax} required className={INPUT} />
              </label>
              <div className="lg:col-span-2">
                <label className="block text-sm font-semibold text-gray-800">
                  Grant Cycle
                  <select value={form.cycleCode} onChange={(event) => update('cycleCode', event.target.value)} required aria-describedby="factory-cycle-hint" className={INPUT}>
                    <option value="">Choose a cycle</option>
                    {cycleOptions.map((cycle) => (
                      <option key={cycle.cycleCode} value={cycle.cycleCode}>{`${cycle.cycleCode} · Board meeting ${formatBoardDate(cycle.boardDate)}`}</option>
                    ))}
                  </select>
                </label>
                <p id="factory-cycle-hint" className="mt-1 text-sm text-gray-600">
                  {chosenCycle
                    ? `The test Request joins ${chosenCycle.cycleCode}, with meeting date ${formatBoardDate(chosenCycle.boardDate)} and fiscal year ${fiscalYearOf(chosenCycle.boardDate)}.`
                    : "The test Request joins the cycle you choose and takes that cycle's Board meeting date and fiscal year."}
                </p>
              </div>
              {offersDirector ? (
                <div className="lg:col-span-2">
                  <label className="block text-sm font-semibold text-gray-800">
                    Program Director
                    <select value={chosenDirectorId} onChange={(event) => update('programDirectorId', event.target.value)} disabled={confirming} aria-describedby="factory-director-hint" className={INPUT}>
                      <option value="">You</option>
                      {directorOptions.map((director) => (
                        <option key={director.id} value={director.id}>{director.name}</option>
                      ))}
                    </select>
                  </label>
                  <p id="factory-director-hint" className="mt-1 text-sm text-gray-600">
                    {draft.programDirectors === null
                      ? 'The Program Director list could not be read, so the test Request names you. Look up the source again to retry.'
                      : 'Program Directors on Research requests. The test Request names the one you choose.'}
                  </p>
                </div>
              ) : null}
            </div>
            <label className="block max-w-md text-sm font-semibold text-gray-800">
              {`Type Request number ${summary.requestNumber} to confirm`}
              <input value={form.typed} onChange={(event) => update('typed', event.target.value)} autoComplete="off" className={INPUT} />
            </label>
            {confirmError ? <div role="alert" className={ERROR_BAND}>{confirmError}</div> : null}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <button type="submit" disabled={Boolean(confirmReason)} aria-describedby="factory-confirm-reason" {...buttonProps(!hasSelection)}>
                {confirming ? 'Reserving…' : 'Confirm and reserve run'}
              </button>
              {confirmReason ? <Reason id="factory-confirm-reason">{confirmReason}</Reason> : <span id="factory-confirm-reason" />}
            </div>
            <p className="max-w-2xl text-sm leading-6 text-gray-600">
              Confirm reserves the run; nothing is created in Dataverse yet. Next, start the run to create the test Request. For a J27 or later cycle on Production, the form then marks the test Request ready for review, so it appears in the Workbench; Prepare for review advances it to Phase II. Intake automation is not rerun.
            </p>
          </form>
        </section>
      ) : null}
    </div>
  );
}
