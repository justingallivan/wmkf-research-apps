import ProposalDiscussion from './ProposalDiscussion';
/**
 * Request Workbench — Proposal tab.
 *
 * Three stacked sections per docs/WORKBENCH_PROPOSAL_TAB_BUILD_PLAN.md:
 *   Top    — Dataverse proposal info (PI, Co-PIs, abstract, amounts)
 *   Middle — Reviewer Materials, canonical AI Materials, and Phase I/II documents
 *            (download via the scoped proxy)
 *   Bottom — AI content (existing fit rationale / summary / extracted data; the
 *            Field Primer generate/persist lands in a later phase)
 *
 * Top + AI render from the `context` the shell already loaded; documents are
 * fetched here from /api/workbench/proposal-documents (request-scoped).
 */

import { useState, useEffect, useRef } from 'react';
import { requestEnvelope } from '../../utils/api-request';
import { Card } from '../Layout';
import { parseFieldPrimerEnvelope, parseFieldPrimerLease } from '../../utils/field-primer-envelope';
import { expertProfileLinks, expertMetrics } from '../../utils/field-primer-display';

const USD = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

function money(n) {
  return typeof n === 'number' && Number.isFinite(n) ? USD.format(n) : '—';
}

function docUrl(requestId, file, { inline = false } = {}) {
  const p = new URLSearchParams({
    requestId,
    library: file.library,
    folder: file.folder,
    filename: file.name,
  });
  if (inline) p.set('disposition', 'inline');
  return `/api/workbench/download-proposal-document?${p.toString()}`;
}

// Only PDFs view usefully (and safely) inline; everything else is download-only.
function isViewable(file) {
  return /\.pdf$/i.test(file?.name || '') || file?.mimeType === 'application/pdf';
}

function DocActions({ requestId, file }) {
  return (
    <span className="flex items-center gap-3 shrink-0">
      {isViewable(file) && (
        <a
          className="text-sm font-medium text-indigo-600 hover:underline"
          href={docUrl(requestId, file, { inline: true })}
          target="_blank"
          rel="noopener noreferrer"
        >
          View PDF
        </a>
      )}
      <a className="text-sm font-medium text-indigo-600 hover:underline" href={docUrl(requestId, file)}>
        Download
      </a>
    </span>
  );
}

function Field({ label, children }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs uppercase tracking-wide text-gray-400">{label}</dt>
      <dd className="text-sm text-gray-900">{children ?? '—'}</dd>
    </div>
  );
}

function Section({ title, children }) {
  return (
    <Card hover={false}>
      <h2 className="text-lg font-semibold text-gray-900 mb-3">{title}</h2>
      {children}
    </Card>
  );
}

// AI Extracted Data is a JSON string — render it readably, falling back to raw
// text if it doesn't parse.
function ExtractedData({ raw }) {
  if (!raw) return <p className="text-sm text-gray-500">Not yet extracted.</p>;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return <p className="text-sm whitespace-pre-wrap text-gray-700">{raw}</p>;
  }
  return (
    <pre className="text-xs bg-gray-50 border border-gray-200 rounded-md p-3 overflow-x-auto text-gray-700">
      {JSON.stringify(parsed, null, 2)}
    </pre>
  );
}

function GroundingBadge({ grounding }) {
  if (!grounding?.status || typeof grounding.status !== 'string') return null;
  const map = {
    confirmed: ['confirmed', 'bg-green-100 text-green-700'],
    corrected: ['suggested correction', 'bg-amber-100 text-amber-800'],
    unverified: ['unverified', 'bg-gray-100 text-gray-600'],
  };
  const [label, cls] = map[grounding.status] || [grounding.status, 'bg-gray-100 text-gray-600'];
  return <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full font-semibold ${cls}`}>{label}</span>;
}

// Public profile links + bibliometrics for a grounded expert (orientation only —
// never contact). Renders nothing for unverified/ungrounded experts.
function ExpertProfile({ grounding }) {
  const metrics = expertMetrics(grounding);
  const links = expertProfileLinks(grounding);
  if (!metrics && links.length === 0) return null;
  const chips = [];
  if (metrics) chips.push(...metrics.map((m) => <span key={`m-${m}`} className="text-gray-500">{m}</span>));
  links.forEach((l) => chips.push(
    <a
      key={`l-${l.label}`}
      href={l.href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-indigo-600 hover:underline"
    >
      {l.label}
    </a>
  ));
  return (
    <span className="block text-xs mt-0.5">
      {chips.map((c, i) => (
        <span key={i}>
          {i > 0 ? <span className="text-gray-300"> · </span> : null}
          {c}
        </span>
      ))}
    </span>
  );
}

// Trigger a download for a generated Blob. `downloadPdf` in
// shared/utils/pdf-export.js does this for PDF bytes; DOCX renderers return a
// Blob directly, and the repo's convention is that the caller downloads it.
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Revoke on the next task, not synchronously: some browsers start the
  // download navigation after the click handler returns, and revoking first can
  // yield an empty file. (`downloadPdf` in shared/utils/pdf-export.js still
  // revokes synchronously; it is shared by four other pages and proven in
  // production, so it is left alone rather than changed from here.)
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function PrimerList({ title, items, render }) {
  // The LLM output is parseable JSON but not schema-validated per-item, so guard
  // against null/non-object array entries before rendering.
  const safe = Array.isArray(items) ? items.filter((it) => it && typeof it === 'object') : [];
  if (safe.length === 0) return null;
  return (
    <div>
      <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">{title}</p>
      <ul className="space-y-1.5">
        {safe.map((it, i) => (
          <li key={i} className="text-sm text-gray-700">{render(it)}</li>
        ))}
      </ul>
    </div>
  );
}

// Coerce a primer field to a renderable string — the LLM output is parseable but
// not per-field schema-validated, so an object/array value must never reach React
// as a child (it would throw). Non-string/number → ''.
const str = (v) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');

function PrimerView({ envelope }) {
  const p = envelope?.primer || {};
  const venues = Array.isArray(p.venues) ? p.venues.filter((v) => typeof v === 'string' && v.trim()) : [];
  const overview = str(p.field_overview);
  const placement = str(p.proposal_placement);
  const caveats = str(p.caveats);
  return (
    <div className="space-y-4">
      {overview && <p className="text-sm text-gray-700 whitespace-pre-wrap">{overview}</p>}
      <PrimerList title="Subareas" items={p.subareas} render={(s) => <span><span className="font-medium text-gray-900">{str(s.name)}</span>{str(s.description) ? ` — ${str(s.description)}` : ''}</span>} />
      <PrimerList title="Key methods" items={p.key_methods} render={(m) => <span><span className="font-medium text-gray-900">{str(m.name)}</span>{str(m.description) ? ` — ${str(m.description)}` : ''}</span>} />
      <PrimerList title="Frontiers" items={p.frontiers} render={(f) => <span><span className="font-medium text-gray-900">{str(f.frontier)}</span>{str(f.why_now) ? ` — ${str(f.why_now)}` : ''}</span>} />
      <PrimerList title="Communities" items={p.communities} render={(c) => <span><span className="font-medium text-gray-900">{str(c.name)}</span>{str(c.description) ? ` — ${str(c.description)}` : ''}</span>} />
      {venues.length > 0 && (
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Venues</p>
          <p className="text-sm text-gray-700">{venues.join(' · ')}</p>
        </div>
      )}
      <PrimerList title="Experts (orienting only — verify before use)" items={p.experts} render={(e) => (
        <span>
          <span className="font-medium text-gray-900">{str(e.name)}</span>
          {str(e.affiliation) ? ` (${str(e.affiliation)})` : ''}
          <GroundingBadge grounding={e.grounding} />
          {e.grounding?.status === 'corrected' && str(e.grounding?.resolvedName) ? (
            <span className="text-amber-700"> → did you mean {str(e.grounding.resolvedName)}?</span>
          ) : null}
          {str(e.why_relevant) ? <span className="block text-gray-600">{str(e.why_relevant)}</span> : null}
          <ExpertProfile grounding={e.grounding} />
        </span>
      )} />
      {placement && (
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Where this proposal sits</p>
          <p className="text-sm text-gray-700 whitespace-pre-wrap">{placement}</p>
        </div>
      )}
      {caveats && (
        <div className="bg-amber-50 border border-amber-100 rounded-md p-3">
          <p className="text-xs uppercase tracking-wide text-amber-700 mb-1">Caveats</p>
          <p className="text-sm text-amber-900 whitespace-pre-wrap">{caveats}</p>
        </div>
      )}
    </div>
  );
}

export function FieldPrimer({ requestId, initialRaw, exportMeta }) {
  const [envelope, setEnvelope] = useState(() => parseFieldPrimerEnvelope(initialRaw));
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(false);
  // null | 'pdf' | 'docx' — which export is in flight, if any.
  const [exporting, setExporting] = useState(null);
  const [exportError, setExportError] = useState(null);
  const reqRef = useRef(0);

  // Reset state (and invalidate any in-flight generate) when the request — or its
  // persisted primer — changes, so a stale response can't apply to another request.
  useEffect(() => {
    reqRef.current += 1;
    setEnvelope(parseFieldPrimerEnvelope(initialRaw));
    setGenerating(false);
    setError(null);
    setPending(false);
    // A superseded export's `finally` is token-guarded, so it will not clear
    // these for the request now on screen — reset them here or the new
    // request's button stays stuck on "Preparing PDF…".
    setExporting(null);
    setExportError(null);
    return () => { reqRef.current += 1; };
  }, [requestId, initialRaw]);

  const generate = async (regenerate) => {
    if (!requestId) return;
    const token = reqRef.current;
    setGenerating(true);
    setError(null);
    setPending(false);
    try {
      const { ok: resOk, status: resStatus, data: body } = await requestEnvelope('/api/field-primer/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: { requestId, ...(regenerate ? { regenerate: true } : {}) },
        tolerantBody: true,
      });
      if (token !== reqRef.current) return;
      if (!resOk) {
        setError(body?.error || `Generation failed (${resStatus})`);
        return;
      }
      if (body?.envelope) setEnvelope(body.envelope);
      else if (body?.status === 'generating') setPending(true);
      else throw new Error('Could not read the field primer response.');
    } catch (e) {
      if (token !== reqRef.current) return;
      // A lost response can outlive a successful write. Read once without
      // retrying the paid POST or replacing the page's other draft state.
      const result = await requestEnvelope(
        `/api/workbench/resolve-request?requestId=${encodeURIComponent(requestId)}`,
        { headers: { 'Cache-Control': 'no-cache' } },
      ).catch(() => null);
      if (token !== reqRef.current) return;
      const data = result?.data;
      if (result?.ok && data?.success === true && typeof data.requestId === 'string'
        && data.requestId.toLowerCase() === requestId.toLowerCase()) {
        const raw = data.aiContent?.fieldPrimer;
        const saved = parseFieldPrimerEnvelope(raw);
        // A failed regeneration can restore the prior envelope.
        if (saved && (!envelope || Date.parse(saved.generatedAt) > Date.parse(envelope.generatedAt))) {
          setEnvelope(saved);
          return;
        }
        if (parseFieldPrimerLease(raw, Date.now())?.fresh) {
          setPending(true);
          return;
        }
      }
      setError(e.message);
    } finally {
      if (token === reqRef.current) setGenerating(false);
    }
  };

  // Word carries real inline runs and full Unicode, so it keeps bold names and
  // Greek letters that the PDF's base-14 Helvetica cannot; the PDF stays as the
  // convenient flattened copy. Both go through one handler so the
  // stale-generation guard below can never be applied to only one of them.
  //
  // Export and generation are mutually exclusive: the export buttons are
  // disabled while `generating`, and Generate/Regenerate is disabled while
  // `exporting`. That makes the same-request race structural — a regenerate
  // cannot replace the envelope underneath an export render, so an export can
  // never write out a superseded primer. The reqRef token below still covers
  // the remaining case, a change of request.
  const EXPORTS = {
    pdf: {
      label: 'PDF',
      run: async (env, meta) => {
        const [{ generateFieldPrimerPdf, fieldPrimerPdfFilename }, { downloadPdf }] = await Promise.all([
          import('../../utils/field-primer-pdf'),
          import('../../utils/pdf-export'),
        ]);
        const bytes = await generateFieldPrimerPdf(env, meta);
        return () => downloadPdf(bytes, fieldPrimerPdfFilename(meta));
      },
    },
    docx: {
      label: 'Word document',
      run: async (env, meta) => {
        const { generateFieldPrimerDocx, fieldPrimerDocxFilename } = await import('../../utils/field-primer-docx');
        const blob = await generateFieldPrimerDocx(env, meta);
        return () => downloadBlob(blob, fieldPrimerDocxFilename(meta));
      },
    },
  };

  const runExport = async (kind) => {
    if (!envelope) return;
    // Same stale-generation guard as `generate`: the dynamic import and the
    // render are awaits, and the request (or its stored primer) can change
    // underneath them. A superseded export must neither download the previous
    // request's file nor write its error into the new request's view. The
    // render is done BEFORE the download so a superseded run never touches the
    // filesystem.
    const token = reqRef.current;
    const meta = exportMeta || {};
    const { label, run } = EXPORTS[kind];
    setExporting(kind);
    setExportError(null);
    try {
      const download = await run(envelope, meta);
      if (token !== reqRef.current) return;
      download();
    } catch (e) {
      if (token === reqRef.current) setExportError(`Could not build the ${label}: ${e.message}`);
    } finally {
      if (token === reqRef.current) setExporting(null);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-1">
        <dt className="text-sm font-semibold text-gray-900">Field Primer</dt>
        <div className="flex items-center gap-3">
          {envelope && (
            <>
              <button
                type="button"
                onClick={() => runExport('docx')}
                disabled={!!exporting || generating}
                className="text-sm font-medium text-indigo-600 hover:underline disabled:text-gray-400"
              >
                {exporting === 'docx' ? 'Preparing Word…' : 'Export Word'}
              </button>
              <button
                type="button"
                onClick={() => runExport('pdf')}
                disabled={!!exporting || generating}
                className="text-sm font-medium text-indigo-600 hover:underline disabled:text-gray-400"
              >
                {exporting === 'pdf' ? 'Preparing PDF…' : 'Export PDF'}
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => generate(!!envelope)}
            disabled={generating || !!exporting}
            className="text-sm font-medium text-indigo-600 hover:underline disabled:text-gray-400"
          >
            {generating
              ? (envelope ? 'Regenerating…' : 'Generating…')
              : (envelope ? 'Regenerate' : 'Generate field primer')}
          </button>
        </div>
      </div>
      {error && <p className="text-sm text-amber-600 mb-2">{error}</p>}
      {exportError && <p className="text-sm text-amber-600 mb-2">{exportError}</p>}
      {pending && (
        <p className="text-sm text-gray-500">Field primer generation is still in progress. Refresh in a moment.</p>
      )}
      {generating && !envelope && (
        <p className="text-sm text-gray-500">Generating the field primer — this can take several minutes…</p>
      )}
      {envelope ? (
        <PrimerView envelope={envelope} />
      ) : (
        !generating && !pending && <p className="text-sm text-gray-500">Not yet generated.</p>
      )}
    </div>
  );
}

function DocumentsSection({ requestId, docs, error }) {
  if (error) {
    return <p className="text-sm text-amber-600">Couldn’t load documents: {error}</p>;
  }
  if (!docs) {
    return <p className="text-sm text-gray-500">Loading documents…</p>;
  }
  const reviewerMaterials = Array.isArray(docs.reviewerMaterials) ? docs.reviewerMaterials : [];
  const aiMaterials = Array.isArray(docs.aiMaterials) ? docs.aiMaterials : [];
  const slots = Array.isArray(docs.slots) ? docs.slots : [];
  const phaseIIDocuments = Array.isArray(docs.phaseIIDocuments) ? docs.phaseIIDocuments : [];
  const others = Array.isArray(docs.otherDocuments) ? docs.otherDocuments : [];
  const singleSubmission = docs.layout === 'single-submission';
  return (
    <div className="space-y-4">
      {docs.boardWriteups?.length > 0 && <div><p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Final Board writeups</p><ul>{docs.boardWriteups.map(document => <li key={document.documentId} className="py-2"><a className="text-blue-700 underline" href={document.webUrl} target="_blank" rel="noreferrer">{document.cycle} — {document.filename}</a>{document.archivedAt && <span className="ml-2 text-xs text-gray-500">Archived {new Date(document.archivedAt).toLocaleDateString()}</span>}</li>)}</ul></div>}
      {singleSubmission && (
        // J27 onward: the staff version heads the individual files, above
        // Reviewer Materials (owner, 2026-11-29). On the Overview the whole
        // Documents card is folded, so this group is not folded again.
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Individual files</p>
          <ul className="divide-y divide-gray-100">
            {docs.staffVersion && (
              <li className="flex items-center justify-between gap-3 py-2">
                <span className="text-sm text-gray-700">Staff version</span>
                {docs.staffVersion.found ? (
                  <DocActions requestId={requestId} file={docs.staffVersion} />
                ) : docs.staffVersion.duplicate ? (
                  <span className="text-xs text-amber-600">more than one found; keep one in SharePoint</span>
                ) : (
                  <span className="text-xs text-gray-400">not built yet</span>
                )}
              </li>
            )}
            {aiMaterials.map((material) => (
              <li key={material.key} className="flex items-center justify-between gap-3 py-2">
                <span className="text-sm text-gray-700">{material.label}</span>
                {material.found ? (
                  <DocActions requestId={requestId} file={material} />
                ) : material.duplicate ? (
                  <span className="text-xs text-amber-600">more than one found; keep one in SharePoint</span>
                ) : (
                  <span className="text-xs text-gray-400">not received yet</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Reviewer Materials</p>
        {reviewerMaterials.length > 0 ? (
          <ul className="divide-y divide-gray-100">
            {reviewerMaterials.map((document) => (
              <li
                key={`${document.library}/${document.folder}/${document.name}`}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span className="text-sm text-gray-700 truncate">{document.name}</span>
                <DocActions requestId={requestId} file={document} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-400 py-2">No documents found.</p>
        )}
      </div>

      {!singleSubmission && (
        <>
        {aiMaterials.length > 0 && (
          <div>
            <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">AI Materials</p>
            <ul className="divide-y divide-gray-100">
              {aiMaterials.map((material) => (
                <li key={material.key} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-sm text-gray-700">{material.label}</span>
                  {material.found ? (
                    <DocActions requestId={requestId} file={material} />
                  ) : (
                    <span className="text-xs text-gray-400">not found</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Phase I documents</p>
          <ul className="divide-y divide-gray-100">
            {slots.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-3 py-2">
                <span className="text-sm text-gray-700">{s.label}</span>
                {s.found ? (
                  <DocActions requestId={requestId} file={s} />
                ) : (
                  <span className="text-xs text-gray-400">not found</span>
                )}
              </li>
            ))}
          </ul>
        </div>
        </>
      )}

      {(!singleSubmission || phaseIIDocuments.length > 0) && (
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Phase II documents</p>
          {phaseIIDocuments.length > 0 ? (
            <ul className="divide-y divide-gray-100">
              {phaseIIDocuments.map((document) => (
                <li
                  key={`${document.library}/${document.folder}/${document.name}`}
                  className="flex items-center justify-between gap-3 py-2"
                >
                  <span className="text-sm text-gray-700 truncate">{document.name}</span>
                  <DocActions requestId={requestId} file={document} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-gray-400 py-2">No documents found.</p>
          )}
        </div>
      )}

      {others.length > 0 && (
        <div>
          <p className="text-xs uppercase tracking-wide text-gray-400 mb-1">Other documents</p>
          <ul className="space-y-1">
            {others.map((d) => (
              <li key={`${d.folder}/${d.name}`} className="flex items-center justify-between gap-3 py-1">
                <span className="text-sm text-gray-700 truncate">{d.name}</span>
                <DocActions requestId={requestId} file={d} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {Array.isArray(docs.errors) && docs.errors.length > 0 && (
        <p className="text-xs text-amber-600">Some document folders couldn’t be read.</p>
      )}
    </div>
  );
}

/**
 * One documents read for the phase-layout Overview, shared by the snapshot's
 * Proposal links and the folded Documents card. A null requestId reads nothing.
 */
export function useProposalDocuments(requestId) {
  const [state, setState] = useState({ requestId: null, docs: null, error: null });
  useEffect(() => {
    if (!requestId) return undefined;
    let cancelled = false;
    requestEnvelope(`/api/workbench/proposal-documents?requestId=${encodeURIComponent(requestId)}`, { tolerantBody: true })
      .then(({ ok: resOk, status: resStatus, data: body }) => {
        if (!resOk || body?.success !== true) throw new Error(body?.error || `Failed to load documents (${resStatus})`);
        if (!cancelled) setState({ requestId, docs: body, error: null });
      })
      .catch((e) => {
        if (!cancelled) setState({ requestId, docs: null, error: e.message });
      });
    return () => { cancelled = true; };
  }, [requestId]);
  // A late response for an earlier request never shows on this one.
  return state.requestId === requestId ? { docs: state.docs, error: state.error } : { docs: null, error: null };
}

/** The snapshot's "Proposal" row: the staff version's links, without the file name. */
// Until Connor's intake builds the staff version, the Project Narrative stands in
// (owner, 2026-11-29: the application files arrive before any staff version).
// The active request folders the documents read found (listProposalDocuments
// matches the proposal only when there is exactly one).
function activeRequestFolders(docs) {
  const libraries = Array.isArray(docs?.libraries) ? docs.libraries : [];
  return libraries.filter((b) => b?.source === 'dynamics' && String(b.library || '').trim().toLowerCase() === 'akoya_request');
}
function activeRequestFolderCount(docs) {
  return activeRequestFolders(docs).length;
}
// Only a failed read of the active request folder leaves the proposal unchecked;
// archive folders never hold it (Codex review, 2026-12-06).
function activeFolderReadFailed(docs) {
  const errors = Array.isArray(docs?.errors) ? docs.errors : [];
  const active = activeRequestFolders(docs);
  return errors.some((e) => active.some((b) => b.library === e?.library && b.folder === e?.folder));
}

function proposalLinksBody({ requestId, docs, error }) {
  const singleSubmission = docs?.layout === 'single-submission';
  const staff = singleSubmission ? docs.staffVersion : null;
  const narrative = singleSubmission && Array.isArray(docs.aiMaterials)
    ? docs.aiMaterials.find((file) => file?.key === 'proposalNarrative' && file.found) : null;
  let body;
  if (error) body = <span className="text-amber-600">Couldn’t load the proposal</span>;
  else if (!docs) body = <span className="text-gray-500">Loading…</span>;
  else if (staff?.found) body = <DocActions requestId={requestId} file={staff} />;
  else if (narrative) {
    body = (
      <span className="flex flex-wrap items-center justify-between gap-3">
        <span className={staff?.duplicate ? 'text-amber-600' : 'text-gray-600'}>
          {staff?.duplicate
            ? 'Project Narrative (more than one staff version found; keep one in SharePoint)'
            : 'Project Narrative (staff version not built yet)'}
        </span>
        <DocActions requestId={requestId} file={narrative} />
      </span>
    );
  } else if (staff?.duplicate || (!narrative && singleSubmission && Array.isArray(docs.aiMaterials)
    && docs.aiMaterials.some((file) => file?.key === 'proposalNarrative' && file.duplicate))) {
    // Two matching files: the service links neither (Codex review, 2026-12-06).
    body = <span className="text-amber-600">More than one proposal file found; keep one in SharePoint</span>;
  } else if (activeRequestFolderCount(docs) > 1) {
    // Two active request folders: the service matches in neither (Codex review, 2026-12-06).
    body = <span className="text-amber-600">Couldn’t tell which request folder holds the proposal</span>;
  } else if (activeFolderReadFailed(docs)) {
    // A folder that could not be read is not proof the proposal is missing (Codex review, 2026-12-06).
    body = <span className="text-amber-600">Couldn’t check for the proposal; reload to try again</span>;
  } else body = <span className="text-gray-500">{singleSubmission ? 'Not received yet' : 'Not available for this request'}</span>;
  return body;
}

export function ProposalLinks({ requestId, docs, error, inHeading = false }) {
  if (inHeading) return <div className="min-w-0 text-sm">{proposalLinksBody({ requestId, docs, error })}</div>;
  return (
    <div className="mt-4 flex flex-col gap-0.5">
      <dt className="text-xs uppercase tracking-wide text-gray-400">Proposal</dt>
      <dd className="text-sm text-gray-900">{proposalLinksBody({ requestId, docs, error })}<ProposalDiscussion requestId={requestId} /></dd>
    </div>
  );
}

/**
 * The proposal's View / Download line at the top of the phase-layout Initial
 * Assessment, so staff read where they recommend (owner, 2026-12-06 review).
 */
export function ProposalReadLine({ requestId, inCard = false }) {
  const { docs, error } = useProposalDocuments(requestId || null);
  // inCard: the first row of the Intake findings card on Initial Assessment, so the
  // evidence column opens on one card level with the decision panel.
  return inCard ? (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 pb-4">
      <h2 className="text-lg font-semibold text-gray-900">The proposal</h2>
      <span className="text-sm">{proposalLinksBody({ requestId, docs, error })}</span>
      <ProposalDiscussion requestId={requestId} />
    </div>
  ) : (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-5 py-3">
      <span className="text-sm font-semibold text-gray-900">Proposal</span>
      <span className="text-sm">{proposalLinksBody({ requestId, docs, error })}</span>
      <ProposalDiscussion requestId={requestId} />
    </div>
  );
}

/** Overview Documents card (phase layout): folded by default (owner, 2026-11-29). */
export function OverviewDocuments({ requestId, docs, error }) {
  return (
    <details className="rounded-xl border border-gray-200 bg-white p-4">
      <summary className="cursor-pointer text-sm font-semibold">Documents</summary>
      <div className="mt-4">
        <DocumentsSection requestId={requestId} docs={docs} error={error} />
      </div>
    </details>
  );
}

export default function ProposalTab({ context, requestId: requestIdProp, onProposalHref }) {
  const requestId = requestIdProp || context?.requestId || null;
  const [docs, setDocs] = useState(null);
  const [docsError, setDocsError] = useState(null);

  useEffect(() => {
    if (!requestId) return undefined;
    let cancelled = false;
    setDocs(null);
    setDocsError(null);
    requestEnvelope(`/api/workbench/proposal-documents?requestId=${encodeURIComponent(requestId)}`, { tolerantBody: true })
      .then(({ ok: resOk, status: resStatus, data: body }) => {
        if (!resOk || body?.success !== true) throw new Error(body?.error || `Failed to load documents (${resStatus})`);
        if (cancelled) return;
        setDocs(body);
        if (onProposalHref) {
          const materials = Array.isArray(body.aiMaterials) ? body.aiMaterials : [];
          const narrative = materials.find(file => file?.key === 'proposalNarrative' && file.found);
          onProposalHref(narrative?.library && narrative.folder && narrative.name && isViewable(narrative)
            ? docUrl(requestId, narrative, { inline: true })
            : null);
        }
      })
      .catch((e) => {
        if (!cancelled) setDocsError(e.message);
      });
    return () => {
      cancelled = true;
      onProposalHref?.(null);
    };
  }, [requestId, onProposalHref]);

  const info = context?.proposalInfo || {};
  const ai = context?.aiContent || {};
  const coPIs = Array.isArray(info.coPIs) ? info.coPIs : [];

  return (
    <div className="space-y-4">
      {!context && (
        <Card hover={false}>
          <p className="text-sm text-gray-500">Loading proposal…</p>
        </Card>
      )}
      {/* Top — proposal info */}
      {context && <Section title="Proposal">
        <dl className="grid sm:grid-cols-2 gap-4">
          <Field label="Principal Investigator">{info.pi}</Field>
          <Field label="Co-Investigators">{coPIs.length ? coPIs.join(', ') : '—'}</Field>
          <Field label="Requested Amount">{money(info.requestedAmount)}</Field>
          <Field label="Total Project Budget">{money(info.totalProjectBudget)}</Field>
        </dl>
        <div className="mt-4">
          <dt className="text-xs uppercase tracking-wide text-gray-400 mb-1">Abstract</dt>
          <dd className="text-sm text-gray-700 whitespace-pre-wrap">
            {info.abstract || <span className="text-gray-500">No abstract on the request.</span>}
          </dd>
        </div>
      </Section>}

      {/* Middle — proposal documents */}
      <Section title="Documents">
        <DocumentsSection requestId={requestId} docs={docs} error={docsError} />
      </Section>

      {/* Bottom — AI content */}
      {context && <Section title="AI Content">
        <div className="space-y-4">
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-400 mb-1">AI Fit Rationale</dt>
            <dd className="text-sm text-gray-700 whitespace-pre-wrap">
              {ai.fitRationale || <span className="text-gray-500">Not yet generated.</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-400 mb-1">AI Summary</dt>
            <dd className="text-sm text-gray-700 whitespace-pre-wrap">
              {ai.summary || <span className="text-gray-500">Not yet generated.</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wide text-gray-400 mb-1">AI Extracted Data</dt>
            <dd><ExtractedData raw={ai.dataExtract} /></dd>
          </div>
          <FieldPrimer
            requestId={requestId}
            initialRaw={ai.fieldPrimer}
            exportMeta={{
              // Shapes differ: resolveWorkbenchRequest puts institution at the
              // context top level and only `pi` inside proposalInfo
              // (lib/services/workbench/resolve-request-service.js).
              requestNumber: context?.requestNumber || '',
              title: context?.title || '',
              institution: context?.institution || '',
              pi: info.pi || '',
            }}
          />
        </div>
      </Section>}
    </div>
  );
}
