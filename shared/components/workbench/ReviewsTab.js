/**
 * ReviewsTab — the Reviews tab inside the Request Workbench (tier-3).
 *
 * Read surface for submitted reviews. Structured ratings, categorical answers,
 * and narratives come from the `wmkf_appreviewanswer` snapshot; affiliation and
 * receipt/file metadata come from `wmkf_appreviewersuggestion`. This renders each
 * submitted reviewer, their answers, receipt state, and any SharePoint download.
 *
 * Reuses the existing GET `/api/review-manager/reviewers?proposalId=<guid>`,
 * which projects the snapshot-derived rating fields and `reviewer.answers[]`.
 * Ratings decode through `labelForReviewRating` — the same schema the form wrote;
 * rich-text answers render as sanitized HTML (the route re-sanitizes server-side
 * immediately before this read, so the bytes here are trusted).
 *
 * Phase 2 (docs/WORKBENCH_REVIEWS_TAB_BUILDOUT_PLAN.md) adds a "Compare" view
 * toggle alongside the default "Cards" rendering above — a schema-free ratings
 * grid + per-question narrative browser derived via `deriveReviewMatrix`
 * (shared/utils/review-matrix.js) from the same `reviewer.answers[]` plus the
 * route's `liveQuestions` (the live admin-panel question set, or null on a
 * fetch failure). "Cards" stays byte-identical to the pre-Phase-2 rendering.
 *
 * The panel-prep Word export is regenerated server-side from authoritative
 * Dataverse answer snapshots; the browser only requests and downloads it.
 */

import StaffReviewSummary from './StaffReviewSummary';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { requestEnvelope } from '../../utils/api-request';
import { Card } from '../Layout';
import RespondReminderModal from '../reviewers/RespondReminderModal';
import { labelForReviewRating, reviewRatingShortLabels } from '../../../lib/external/review-form-schema';
import { deriveReviewMatrix } from '../../utils/review-matrix';
import ManualReviewEntryForm from './ManualReviewEntryForm';
import ConsultantFeedbackSection from './ConsultantFeedbackSection';
import { isTerminalReviewStatus } from '../../config/reviewerStatus';
import {
  reviewerAffiliationOf,
  composeWriteupParagraphs,
  compareReviewersByName,
} from '../../utils/review-writeup-paragraphs';

function formatDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

// Reviews tab rating order, and the projection field that holds each value.
const RATING_KEYS = ['riskLevel', 'overallAssessment'];
const PROJECTION_FIELD = {
  riskLevel: 'reviewerRiskLevel',
  overallAssessment: 'reviewerOverallAssessment',
};

function RatingCell({ fieldKey, value }) {
  const label = labelForReviewRating(fieldKey, value);
  return (
    <div className="min-w-0">
      <div className="text-xs uppercase tracking-wide text-gray-400">{reviewRatingShortLabels[fieldKey]}</div>
      <div className={`text-sm ${label ? 'text-gray-900' : 'text-gray-400'}`}>{label || 'Not provided'}</div>
    </div>
  );
}

function ReviewCard({ reviewer }) {
  const received = formatDate(reviewer.reviewReceivedAt);
  const affiliation = reviewerAffiliationOf(reviewer);
  const hasFile = !!reviewer.reviewSharePointFolder;
  const staffReceiptLabel = reviewer.reviewUploadedByStaff
    ? (reviewer.reviewFileProvenance === 'generated' || !hasFile ? 'staff entry' : 'staff upload')
    : null;
  return (
    <Card hover={false}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-semibold text-gray-900">{reviewer.name || 'Unnamed reviewer'}</div>
          {affiliation && <div className="text-sm text-gray-600 truncate">{affiliation}</div>}
          <div className="text-xs text-gray-400 mt-0.5">
            {received ? `Review received ${received}` : 'Review received'}
            {staffReceiptLabel ? ` · ${staffReceiptLabel}` : ''}
          </div>
        </div>
        <div className="shrink-0">
          {hasFile ? (
            <a
              href={`/api/review-manager/download-review?suggestionId=${encodeURIComponent(reviewer.suggestionId)}`}
              className="inline-flex items-center gap-1 text-sm text-gray-700 hover:text-gray-900 border border-gray-300 rounded-lg px-3 py-1.5"
              title={`Download: ${reviewer.reviewFilename || 'review'}`}
            >
              ⬇ Download{reviewer.reviewFilename ? '' : ' review'}
            </a>
          ) : (
            <span className="text-xs text-gray-400">No file on record</span>
          )}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-gray-100 pt-3">
        {RATING_KEYS.map((k) => (
          <RatingCell key={k} fieldKey={k} value={reviewer[PROJECTION_FIELD[k]]} />
        ))}
      </div>
      <AnswerDetails answers={reviewer.answers} />
    </Card>
  );
}

// Every answered question from the answer snapshot, in question order —
// including the rating picklists (owner decision 2026-08-09: no question is
// skipped in the numbered flow; the RISK/OVERALL cells above remain as a
// quick-scan summary). HTML is rendered as-is because the API re-sanitizes on
// read (the stored value was sanitized on write, and the route is the trusted
// server boundary immediately before this render).
function AnswerDetails({ answers }) {
  const details = (answers || []).filter(
    (a) => (a.questionType === 'richtext' && a.answerHtml && a.answerHtml.trim().length > 0)
      || a.questionType === 'multiselect'
      || a.questionType === 'picklist',
  );
  if (details.length === 0) return null;
  return (
    <div className="mt-4 border-t border-gray-100 pt-3 space-y-4">
      {details.map((a) => (
        <div key={a.questionKey || a.questionOrder}>
          <div className="text-xs font-semibold text-gray-700">{a.questionText}</div>
          {a.questionType === 'richtext' ? (
            <div
              className="prose prose-sm max-w-none text-gray-800 mt-1"
              dangerouslySetInnerHTML={{ __html: a.answerHtml }}
            />
          ) : a.questionType === 'picklist' ? (
            <div className="text-sm text-gray-800 mt-1">
              {a.answerText || 'Not provided'}
            </div>
          ) : a.answerValuesUnreadable ? (
            <div className="text-sm text-amber-700 mt-1">Unreadable answer</div>
          ) : (
            <div className="flex flex-wrap gap-1.5 mt-1">
              {(a.answerValues || []).map((pair) => (
                <span key={`${pair.value}:${pair.label}`} className="text-xs rounded-full bg-gray-100 text-gray-700 px-2 py-1">
                  {pair.label}
                </span>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

// Phase 2 (schema-free comparison matrix): "Compare" view of the submitted-
// reviews area, alternative to the default "Cards" rendering above. Everything
// here is derived via `deriveReviewMatrix` (shared/utils/review-matrix.js) —
// schema-free per decision 1: no hardcoded question keys, labels come from
// each row's own `answerText`, live question text where the key is live.

// Ratings grid: rows = picklist (rating) questions in live order, columns =
// reviewers + Average + Spread. Wide grids scroll horizontally within their
// own container rather than the page.
function CompareRatingsGrid({ matrix }) {
  const ratingQuestions = matrix.questions.filter((q) => q.type === 'picklist');
  if (ratingQuestions.length === 0) return null;
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm border-separate border-spacing-0">
        <thead>
          <tr>
            <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wide py-2 pr-4 sticky left-0 bg-white">
              Question
            </th>
            {matrix.reviewers.map((r) => (
              <th key={r.suggestionId} className="text-left text-xs font-semibold text-gray-700 py-2 px-3 whitespace-nowrap">
                {r.name || 'Unnamed reviewer'}
              </th>
            ))}
            <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wide py-2 px-3 whitespace-nowrap">
              Average
            </th>
            <th className="text-left text-xs font-semibold text-gray-500 uppercase tracking-wide py-2 px-3 whitespace-nowrap">
              Spread
            </th>
          </tr>
        </thead>
        <tbody>
          {ratingQuestions.map((q) => (
            <tr key={q.key} className="border-t border-gray-100">
              <td className="py-2 pr-4 align-top sticky left-0 bg-white">
                <div className="text-gray-900">{q.text}</div>
                {q.retired && (
                  <span className="inline-block mt-1 text-xs uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                    Prior cycle
                  </span>
                )}
              </td>
              {q.cells.map((c) => (
                <td key={c.suggestionId} className="py-2 px-3 align-top whitespace-nowrap">
                  {c.state === 'not-asked' ? (
                    <span className="text-xs text-gray-400 italic">Not asked</span>
                  ) : c.state === 'empty' ? (
                    <span className="text-xs text-gray-400">—</span>
                  ) : (
                    <span className="text-gray-900">
                      {c.answerText || 'Not provided'}
                      {Number.isFinite(c.answerValue) ? ` (${c.answerValue})` : ''}
                    </span>
                  )}
                </td>
              ))}
              <td className="py-2 px-3 align-top whitespace-nowrap text-gray-900">
                {q.average != null ? q.average : <span className="text-gray-400">—</span>}
              </td>
              <td className="py-2 px-3 align-top whitespace-nowrap text-gray-900">
                {q.min != null && q.max != null ? `${q.min}–${q.max}` : <span className="text-gray-400">—</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompareCategoricalSelections({ matrix }) {
  const questions = matrix.questions.filter((q) => q.type === 'multiselect');
  if (questions.length === 0) return null;
  return (
    <div className="space-y-5">
      {questions.map((question) => (
        <div key={question.key}>
          <div className="text-sm font-semibold text-gray-900">{question.text}</div>
          <div className="mt-2 space-y-2">
            {(question.tallies || []).map((tally) => (
              <div key={`${tally.value}:${tally.label}`} className="rounded-lg border border-gray-100 p-3">
                <div className="text-sm text-gray-900">
                  {tally.label} <span className="text-gray-500">({tally.count})</span>
                </div>
                <div className="text-xs text-gray-500 mt-1">
                  {tally.reviewers.map((reviewer) => reviewer.name || 'Unnamed reviewer').join(', ')}
                </div>
              </div>
            ))}
            {question.cells.filter((cell) => cell.answerValuesUnreadable).map((cell) => {
              const reviewer = matrix.reviewers.find((candidate) => candidate.suggestionId === cell.suggestionId);
              return (
                <div key={cell.suggestionId} className="text-xs text-amber-700">
                  {reviewer?.name || 'Unnamed reviewer'}: Unreadable answer
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// Per-question narrative browser: for each richtext question (live order),
// all reviewers' answerHtml stacked with reviewer attribution. HTML is
// rendered the same way NarrativeAnswers (cards view) does — already
// sanitized server-side, this is the trusted last render step.
function CompareNarrativeBrowser({ matrix }) {
  const narrativeQuestions = matrix.questions.filter((q) => q.type === 'richtext');
  if (narrativeQuestions.length === 0) return null;
  return (
    <div className="space-y-6">
      {narrativeQuestions.map((q) => (
        <div key={q.key}>
          <div className="text-sm font-semibold text-gray-900 flex items-center gap-2">
            {q.text}
            {q.retired && (
              <span className="text-xs uppercase tracking-wide text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5">
                Prior cycle
              </span>
            )}
          </div>
          <div className="mt-2 space-y-3">
            {matrix.reviewers.map((r) => {
              const cell = q.cells.find((c) => c.suggestionId === r.suggestionId);
              return (
                <div key={r.suggestionId} className="border border-gray-100 rounded-lg p-3">
                  <div className="text-xs font-semibold text-gray-500 mb-1">{r.name || 'Unnamed reviewer'}</div>
                  {cell.state === 'not-asked' ? (
                    <div className="text-xs text-gray-400 italic">Not asked</div>
                  ) : cell.state === 'empty' ? (
                    <div className="text-xs text-gray-400">No answer provided</div>
                  ) : (
                    <div
                      className="prose prose-sm max-w-none text-gray-800"
                      dangerouslySetInnerHTML={{ __html: cell.answerHtml }}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// Panel-prep export (Phase 3): composes the same matrix Compare renders into
// a plain report object (`composeReviewReport`), then hands it to the Word
// renderer. Proposal identity fields come from whatever `proposals[0]`
// already carries on the reviewers DTO (proposalTitle/requestNumber/
// proposalAuthors/proposalInstitution) — there is no dedicated `piName`
// field, so `proposalAuthors` (project leader/applicant) is used as the best
// available PI identity.
function ExportMenu({ proposal }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const proposalId = proposal?.proposalId || '';

  const handleWordExport = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      // eslint-disable-next-line no-restricted-syntax -- blob download reads Content-Disposition; allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
      const response = await fetch(`/api/review-manager/export-reviews?proposalId=${encodeURIComponent(proposalId)}`);
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error || `Failed to export reviews (${response.status})`);
      }
      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const filenameMatch = disposition.match(/filename="([^"]+)"/i);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filenameMatch?.[1] || 'reviews.docx';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message || 'Failed to generate Word document.');
    } finally {
      setBusy(false);
    }
  }, [proposalId]);

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs text-gray-500">Export:</span>
      <button
        type="button"
        onClick={handleWordExport}
        disabled={busy}
        className="text-xs text-gray-700 hover:text-gray-900 border border-gray-300 rounded-lg px-2.5 py-1 disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {busy ? 'Generating…' : 'Word (.docx)'}
      </button>
      {error && <span className="text-xs text-amber-600">{error}</span>}
    </div>
  );
}

function CompareView({ submitted, liveQuestions }) {
  const matrix = useMemo(() => deriveReviewMatrix(submitted, liveQuestions), [submitted, liveQuestions]);
  if (matrix.questions.length === 0) {
    return <p className="text-sm text-gray-500">No answers to compare yet.</p>;
  }
  return (
    <div className="space-y-6">
      <CompareRatingsGrid matrix={matrix} />
      <CompareCategoricalSelections matrix={matrix} />
      <CompareNarrativeBrowser matrix={matrix} />
    </div>
  );
}

// AI synthesis of submitted reviews (Phase 4). Rendered ONLY when at least one
// review is submitted (caller gates this). Values are LLM output — rendered
// as plain text nodes (NO dangerouslySetInnerHTML) per the plan's rendering
// contract. `synthesis` is the stored `proposal.reviewSynthesis` (fail-soft
// parsed server-side, or null when never generated / parse failed).
// Human wording for a synthesis blocker (mirrors lib/services/review-synthesis-readiness.js reasons).
function describeSynthesisBlocker(blocker) {
  const invitedOn = blocker.emailSentAt ? ` (invited ${new Date(blocker.emailSentAt).toLocaleDateString()})` : '';
  switch (blocker.reason) {
    case 'active_invitation':
      return blocker.accepted
        ? `accepted, review not yet received${invitedOn}`
        : `invited, no response yet${invitedOn}`;
    case 'missing_current_token':
    case 'missing_token_issued_at':
    case 'missing_token_expires_at':
      return 'invited without a working link — regenerate or remove the invitation';
    default:
      return `record needs attention (${String(blocker.reason || 'unknown').replace(/_/g, ' ')})`;
  }
}

/**
 * "Writeup paragraphs" card (Reviews Tab Phase II Slice 1,
 * docs/plans/REVIEWS_TAB_WRITEUP_PARAGRAPHS_PLAN_2026-09-14.md §4.4, W4).
 * Renders the deterministic score/reviewer/expertise sentences composed by
 * `composeWriteupParagraphs`. Names render as React `<u>` elements built
 * from the composer's runs — never from a raw HTML or model string, and
 * never via `dangerouslySetInnerHTML`. Copy is client-only (clipboard write),
 * so it stays enabled even in read-only Preview.
 *
 * Named export (in addition to being used internally by the default-exported
 * `ReviewsTab`) so a unit test can mount it directly with changing props.
 */
export function WriteupParagraphsCard({ reviewers, synthesis, synthesisCurrent }) {
  const { paragraphs, warnings, text, html, themes } = useMemo(
    () => composeWriteupParagraphs({ reviewers, synthesis }),
    [reviewers, synthesis],
  );
  const [copyState, setCopyState] = useState('idle');

  // Codex adversarial review (wrap-up 2026-09-14): an in-flight
  // navigator.clipboard promise (e.g. stalled on a permission prompt) can
  // resolve or reject AFTER the request/roster switches out from under it —
  // its content is no longer what copy() captured. A monotonically
  // increasing generation counter, bumped both on every copy() invocation
  // and on every html change, lets each async continuation recognize
  // whether it is still the most recent attempt before writing state; a
  // stale continuation (of either outcome) is a no-op.
  const copyGenerationRef = useRef(0);

  // Opus Slice 1 follow-up: a stale "Copied"/"Copy failed" label surviving a
  // content change (e.g. the roster re-fetches after a manual review entry)
  // would misrepresent what's on the clipboard. Reset whenever the composed
  // HTML changes.
  useEffect(() => {
    copyGenerationRef.current += 1;
    setCopyState('idle');
  }, [html]);

  const copy = useCallback(async () => {
    copyGenerationRef.current += 1;
    const generation = copyGenerationRef.current;
    setCopyState('idle');
    try {
      if (typeof window !== 'undefined' && typeof window.ClipboardItem !== 'undefined'
        && navigator.clipboard && typeof navigator.clipboard.write === 'function') {
        const item = new window.ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' }),
        });
        await navigator.clipboard.write([item]);
      } else if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      if (copyGenerationRef.current === generation) setCopyState('copied');
    } catch (e) {
      if (copyGenerationRef.current === generation) setCopyState('failed');
    }
  }, [html, text]);

  if (paragraphs.length === 0) return null;

  return (
    <Card hover={false}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900">Writeup paragraphs</p>
        <button
          type="button"
          onClick={copy}
          className="text-xs text-gray-700 hover:text-gray-900 border border-gray-300 rounded-lg px-2.5 py-1"
        >
          {copyState === 'copied' ? 'Copied' : copyState === 'failed' ? 'Copy failed — try again' : 'Copy'}
        </button>
      </div>
      <div className="mt-3 space-y-2 text-sm text-gray-800">
        {paragraphs.map((runs, i) => (
          <p key={i}>
            {runs.map((run, j) => (run.underline ? <u key={j}>{run.text}</u> : <span key={j}>{run.text}</span>))}
          </p>
        ))}
      </div>
      {/* Slice 2 (plan §4.3): a stored synthesis current for today's roster but
          predating writeupThemes. Not an error, not a
          staleness flag — points at the existing Regenerate control on the
          Synthesis card rather than adding a new action here. */}
      {synthesisCurrent === true && !themes && (
        <p className="mt-2 text-xs text-gray-500">
          Regenerate synthesis to add writeup themes.
        </p>
      )}
      {warnings.length > 0 && (
        <ul className="mt-2 space-y-0.5 text-xs text-gray-500">
          {warnings.map((warning, i) => (
            <li key={i}>{warning}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SynthesisCard({ requestId, trackHref, synthesis, state, reviewers = [], onUpdated, updating = false, previewReadOnly = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const automaticInFlight = state?.status === 'queued' || state?.status === 'running';
  const canGenerate = state?.canRunManually === true && !automaticInFlight && !updating;

  const generate = useCallback(async (overwrite) => {
    if (previewReadOnly) return;
    const confirmEarly = state?.ready !== true;
    if (confirmEarly) {
      const confirmed = window.confirm(
        `Generate before every participating reviewer is resolved? `
        + `${state?.submittedCount || 0} review(s) are submitted and `
        + `${state?.blockingCount || 0} reviewer(s) remain unresolved.`,
      );
      if (!confirmed) return;
    }
    setBusy(true);
    setError(null);
    try {
      const { ok: resOk, data } = await requestEnvelope('/api/review-manager/synthesize-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: {
          requestId,
          overwrite: !!overwrite,
          confirmEarly,
        },
        tolerantBody: true,
      });
      if (!resOk || !data.ok) {
        if (data.writtenToDynamics === true) {
          await onUpdated?.();
        }
        setError(
          data.reason === 'no_submitted_reviews'
            ? 'No submitted reviews to synthesize.'
            : data.reason === 'already_exists'
              ? 'A synthesis already exists — use Regenerate to replace it.'
              : data.reason === 'early_confirmation_required'
                ? 'Confirm early generation before synthesizing unresolved reviews.'
                : data.reason === 'tracking_completion_failed'
                  ? 'The synthesis was saved, but its generation status could not be recorded. Refresh before retrying.'
              : (data.reason || 'Failed to generate synthesis.'),
        );
        return;
      }
      if (onUpdated) onUpdated();
    } catch (e) {
      setError(e.message || 'Failed to generate synthesis.');
    } finally {
      setBusy(false);
    }
  }, [requestId, state, onUpdated, previewReadOnly]);

  const statusText = (() => {
    if (automaticInFlight) {
      return state.status === 'running'
        ? 'Automatic synthesis is generating.'
        : 'Automatic synthesis is queued.';
    }
    if (updating) return 'Refreshing reviews…';
    if (state?.status === 'failed') {
      return state.lastError
        ? `Latest generation failed: ${state.lastError}`
        : 'Latest generation failed.';
    }
    if (synthesis && state?.current) return 'Current for the participating reviews shown below.';
    if (synthesis) return 'Stored synthesis is stale or predates lifecycle tracking.';
    if (state?.ready) return 'All participating reviewers are resolved; synthesis is ready.';
    if (state?.canRunManually) {
      return `${state.blockingCount || 0} participating reviewer(s) remain unresolved. Early generation requires confirmation.`;
    }
    return 'At least one submitted review is required before synthesis.';
  })();

  return (
    <Card hover={false}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900">AI Synthesis</p>
        <div className="flex items-center gap-2">
          {synthesis && (
            <span className={`text-xs uppercase tracking-wide rounded-full px-2 py-1 ${
              state?.current
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-amber-50 text-amber-700'
            }`}>
              {state?.current ? 'Current' : 'Stale'}
            </span>
          )}
          <button
            type="button"
            onClick={() => generate(!!synthesis)}
            disabled={previewReadOnly || busy || !canGenerate}
            title={previewReadOnly
              ? 'Synthesis generation is disabled in read-only Preview'
              : !state?.canRunManually
              ? 'A submitted review is required'
              : automaticInFlight
                ? 'Automatic synthesis is already in progress'
                : undefined}
            className="text-xs text-gray-700 hover:text-gray-900 border border-gray-300 rounded-lg px-2.5 py-1 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy ? 'Generating…' : synthesis ? 'Regenerate' : 'Generate synthesis'}
          </button>
        </div>
      </div>
      <p className={`text-xs mt-2 ${
        state?.status === 'failed' || (synthesis && !state?.current)
          ? 'text-amber-700'
          : 'text-gray-500'
      }`}>
        {statusText}
      </p>
      {Array.isArray(state?.blockers) && state.blockers.length > 0 && !automaticInFlight && (
        <ul className="mt-2 space-y-0.5 text-xs text-gray-700" data-testid="synthesis-blockers">
          {state.blockers.map((blocker) => (
            <li key={blocker.suggestionId}>
              Waiting on <span className="font-medium text-gray-900">{blocker.name || 'an unnamed reviewer'}</span>
              {' — '}
              {describeSynthesisBlocker(blocker)}
              {trackHref && blocker.suggestionId && (
                <Link className="ml-2 font-medium text-blue-800 underline"
                  aria-label={`Open ${blocker.name || 'reviewer'} in Track`}
                  href={{ ...trackHref, query: { ...trackHref.query, focusReviewer: blocker.suggestionId } }}>
                  Open in Track
                </Link>
              )}
            </li>
          ))}
          {!trackHref && <li className="text-gray-500">Resolve on the Reviewers tab: remove an open invitation, or confirm early generation.</li>}
        </ul>
      )}
      {error && <p className="text-xs text-amber-600 mt-2">{error}</p>}
      {!synthesis ? (
        <p className="text-sm text-gray-500 mt-2">No synthesis generated yet.</p>
      ) : (
        <div className="mt-3 space-y-3 text-sm">
          {reviewers.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-gray-700">Reviewers</div>
              <ul className="mt-1 space-y-0.5 text-gray-800">
                {reviewers.map((reviewer) => {
                  const affiliation = reviewerAffiliationOf(reviewer);
                  return (
                    <li key={reviewer.suggestionId}>
                      <span className="font-medium text-gray-900">
                        {reviewer.name || 'Unnamed reviewer'}
                      </span>
                      {affiliation ? ` — ${affiliation}` : ' — Affiliation not reported'}
                    </li>
                  );
                })}
              </ul>
              {state?.current !== true && (
                <p className="text-xs text-amber-700 mt-1">
                  This roster reflects current submitted reviews; the stale synthesis below may reflect an earlier reviewer set.
                </p>
              )}
            </div>
          )}
          {synthesis.consensus?.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-gray-700">Consensus</div>
              <ul className="list-disc list-inside text-gray-800 mt-1 space-y-0.5">
                {synthesis.consensus.map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            </div>
          )}
          {synthesis.disagreements?.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-gray-700">Disagreements</div>
              <ul className="list-disc list-inside text-gray-800 mt-1 space-y-0.5">
                {synthesis.disagreements.map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            </div>
          )}
          {synthesis.keyConcerns?.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-gray-700">Key concerns</div>
              <ul className="list-disc list-inside text-gray-800 mt-1 space-y-0.5">
                {synthesis.keyConcerns.map((item, i) => <li key={i}>{item}</li>)}
              </ul>
            </div>
          )}
          {synthesis.ratingSummaries?.length > 0 && (
            <div>
              <div className="text-xs font-semibold text-gray-700">Rating summaries</div>
              <div className="mt-1 space-y-1">
                {synthesis.ratingSummaries.map((rs, i) => (
                  <div key={rs.questionKey || i}>
                    <span className="font-medium text-gray-900">{rs.questionText || rs.questionKey}: </span>
                    <span className="text-gray-800">{rs.summary}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          {synthesis.overall && (
            <div>
              <div className="text-xs font-semibold text-gray-700">Overall</div>
              <p className="text-gray-800 mt-1">{synthesis.overall}</p>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

// Outstanding = accepted but not yet submitted — including reviewers whose
// materials haven't gone out yet (their nudge button renders disabled with a
// tooltip; the send route re-derives eligibility itself, so this is a display
// filter only). Keyed on reviewReceivedAt — the SAME signal the submitted-list
// filter below uses — so the two lists are structurally disjoint (the DTO's
// `submitted` field is derived from the same column, but sharing one signal
// here removes the dual-source fragility).
function isOutstanding(r) {
  return !r.reviewReceivedAt && !isTerminalReviewStatus(r.reviewStatus);
}

const REMINDER_ELIGIBILITY_INFO = {
  eligible: {
    title: 'Send a review-due reminder now',
    message: null,
  },
  token_revoked: {
    title: 'Access was withdrawn; deliberately restore access before reminding',
    message: "This reviewer's access was withdrawn. Deliberately restore access before sending a reminder.",
  },
  token_not_minted: {
    title: 'No review link is recorded; investigate the Materials history before sending one explicitly',
    message: 'No review link is recorded. Investigate the Materials history before sending a link explicitly.',
  },
  token_invalid_data: {
    title: 'Token metadata needs technical review; do not regenerate automatically',
    message: 'The review-link metadata needs technical review. Do not regenerate the link automatically.',
  },
  token_expired: {
    title: 'The review link expired; send an explicit replacement link before reminding',
    message: 'The review link expired. Send an explicit replacement link before sending a reminder.',
  },
  token_insufficient_window: {
    title: 'The review link does not cover the deadline; send a deliberate replacement first',
    message: 'The review link does not cover the deadline. Send a deliberate replacement link first.',
  },
  due_date_missing: {
    title: 'Set a review due date before sending a reminder',
    message: 'Set a review due date before sending a reminder.',
  },
};

function OutstandingRow({ reviewer, requestId, onSent, onManualEntry, updating = false, previewReadOnly = false }) {
  const [composerOpen, setComposerOpen] = useState(false);
  const lastReminder = formatDate(reviewer.reminderSentAt);
  const reminderEligibility = reviewer.materialsSentAt
    ? reviewer.reviewDueReminderEligibility
    : 'materials_not_sent';
  const eligibilityInfo = reminderEligibility === 'materials_not_sent'
    ? { title: 'Materials have not been sent to this reviewer yet', message: null }
    : REMINDER_ELIGIBILITY_INFO[reminderEligibility]
      || { title: 'Reminder eligibility could not be verified', message: 'Reminder eligibility could not be verified. Refresh before trying again.' };
  const canSend = reminderEligibility === 'eligible';
  const affiliation = reviewerAffiliationOf(reviewer);

  return (
    <div className="grid gap-3 border-b border-gray-100 px-4 py-4 last:border-b-0 lg:grid-cols-[minmax(0,1fr)_16rem_20rem] lg:items-start">
      <div className="min-w-0">
        <p className="line-clamp-2 break-words text-sm font-medium text-gray-900" title={reviewer.name || ''}>
          {reviewer.name || 'Unnamed reviewer'}
        </p>
        {affiliation && (
          <p className="line-clamp-2 break-words text-xs leading-5 text-gray-500" title={affiliation}>
            {affiliation}
          </p>
        )}
        {reviewer.email && (
          <p className="truncate text-xs leading-5 text-gray-400" title={reviewer.email}>
            {reviewer.email}
          </p>
        )}
      </div>
      <div className="min-w-0 text-xs text-gray-500">
        <p className="text-gray-700">
          {Number.isInteger(reviewer.daysSinceMaterialsSent)
            ? `${reviewer.daysSinceMaterialsSent} day${reviewer.daysSinceMaterialsSent === 1 ? '' : 's'} outstanding`
            : 'Materials not yet sent'}
        </p>
        <p className="mt-0.5">
          {reviewer.reminderCount > 0
            ? `${reviewer.reminderCount} reminder${reviewer.reminderCount === 1 ? '' : 's'} sent${lastReminder ? ` (last ${lastReminder})` : ''}`
            : 'No reminders sent yet'}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2 lg:justify-start">
        <button
          type="button"
          onClick={() => setComposerOpen(true)}
          disabled={previewReadOnly || updating || composerOpen || !canSend}
          title={previewReadOnly ? 'Reminders are disabled in read-only Preview' : eligibilityInfo.title}
          className="inline-flex min-h-10 items-center rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:border-gray-400 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Send reminder
        </button>
        <button
          type="button"
          onClick={() => onManualEntry(reviewer)}
          disabled={previewReadOnly}
          title={previewReadOnly ? 'Manual review entry is disabled in read-only Preview' : undefined}
          className="inline-flex min-h-10 items-center rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-semibold text-gray-700 hover:border-gray-400 hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Enter review manually
        </button>
      </div>
      {composerOpen && <RespondReminderModal
        key={`${requestId}:${reviewer.suggestionId}`}
        requestId={requestId}
        candidate={reviewer}
        kind="reviewdue"
        onClose={() => setComposerOpen(false)}
        onSent={onSent}
        onStale={onSent}
      />}
    </div>
  );
}

export default function ReviewsTab({ requestId, trackHref, previewReadOnly = false, showStaffReviewSummary = false }) {
  // Phase 2: the live admin-panel question set (or null on fetch failure —
  // fail-soft per the route; the matrix derivation falls back to
  // snapshot-order-only and marks nothing retired in that case).
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // View toggle for the submitted-reviews area (Phase 2). "cards" is the
  // existing, unchanged default rendering; "compare" is the new schema-free
  // matrix.
  const [view, setView] = useState('cards');
  const viewStorageKey = showStaffReviewSummary ? `workbench:reports-view:${requestId}` : null;
  useEffect(() => {
    if (!viewStorageKey) return;
    try {
      setView(window.sessionStorage.getItem(viewStorageKey) === 'compare' ? 'compare' : 'cards');
    } catch {
      // Reports still works when browser storage is unavailable.
    }
  }, [viewStorageKey]);

  function selectView(nextView) {
    setView(nextView);
    if (!viewStorageKey) return;
    try {
      window.sessionStorage.setItem(viewStorageKey, nextView);
    } catch {
      // The current selection still applies in this view.
    }
  }
  const [manualEntry, setManualEntry] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [updating, setUpdating] = useState(false);

  // The page keys this owner by request. Keep callbacks and in-flight reads
  // fenced as well, including direct callers that reuse this component.
  const fetchIdRef = useRef(0);
  const mountedRef = useRef(false);
  const snapshotRef = useRef(null);
  const currentRequestRef = useRef(requestId);
  currentRequestRef.current = requestId;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; fetchIdRef.current += 1; };
  }, []);

  const load = useCallback(async () => {
    if (!requestId || !mountedRef.current || currentRequestRef.current !== requestId) return;
    const fetchId = ++fetchIdRef.current;
    const retained = snapshotRef.current?.requestId === requestId;
    setLoading(!retained);
    setUpdating(retained);
    setError(null);
    try {
      const { ok: resOk, status: resStatus, data } = await requestEnvelope(`/api/review-manager/reviewers?proposalId=${encodeURIComponent(requestId)}`, { tolerantBody: true });
      if (fetchId !== fetchIdRef.current || !mountedRef.current || currentRequestRef.current !== requestId) return;
      const proposals = data?.proposals;
      const nextProposal = Array.isArray(proposals) && proposals.length === 1 ? proposals[0] : null;
      const malformed = resOk && (!data || data.success !== true || !Array.isArray(proposals)
        || proposals.length > 1
        || proposals.some((item) => !item
          || typeof item !== 'object'
          || Array.isArray(item)
          || typeof item.proposalId !== 'string'
          || item.proposalId.toLowerCase() !== requestId.toLowerCase()
          || !Array.isArray(item.reviewers)
          || item.reviewers.some((reviewer) => !reviewer || typeof reviewer !== 'object' || Array.isArray(reviewer))));
      if (!resOk || malformed) {
        const error = new Error(data?.error || `Failed to load reviews (${resStatus})`);
        error.denial = resStatus === 401 || resStatus === 403;
        error.malformed = malformed;
        throw error;
      }
      const nextSnapshot = { requestId, proposal: nextProposal, liveQuestions: data.liveQuestions ?? null };
      snapshotRef.current = nextSnapshot;
      setSnapshot(nextSnapshot);
    } catch (e) {
      if (fetchId !== fetchIdRef.current || !mountedRef.current || currentRequestRef.current !== requestId) return;
      setError(e.message);
      if (e.denial || e.malformed || !retained) {
        snapshotRef.current = null;
        setSnapshot(null);
      }
    } finally {
      if (fetchId === fetchIdRef.current && mountedRef.current && currentRequestRef.current === requestId) {
        setLoading(false);
        setUpdating(false);
      }
    }
  }, [requestId]);

  useEffect(() => {
    load();
    return () => { fetchIdRef.current += 1; };
  }, [load]);

  const handleManualSubmitted = useCallback(async () => {
    await load();
    if (mountedRef.current && currentRequestRef.current === requestId) setManualEntry(null);
  }, [load, requestId]);

  const activeSnapshot = snapshot?.requestId === requestId ? snapshot : null;
  const activeProposal = activeSnapshot ? activeSnapshot.proposal : null;
  const activeLiveQuestions = activeSnapshot ? activeSnapshot.liveQuestions : null;
  const reviewers = activeProposal?.reviewers || [];
  // A submitted review is signalled by reviewReceivedAt (set on both the
  // file-upload and the staff "mark received (no file)" paths) — same signal
  // Track uses for `hasReview`.
  const submitted = reviewers
    .filter((r) => r.reviewReceivedAt)
    .sort(compareReviewersByName);
  // Outstanding tracking (workbench Reviews tab Phase 1): accepted reviewers
  // who have not submitted, sorted by longest-outstanding first so the
  // staffer sees who most needs a nudge.
  const outstanding = reviewers
    .filter(isOutstanding)
    .sort((a, b) => (b.daysSinceMaterialsSent ?? -1) - (a.daysSinceMaterialsSent ?? -1));
  // Withdrew / Released / Did not submit reviewers without a review are listed
  // on Track but are no longer accepted or pending.
  const acceptedCount = reviewers
    .filter((r) => r.reviewReceivedAt || !isTerminalReviewStatus(r.reviewStatus))
    .length;
  const manualEntryReviewer = manualEntry?.requestId === requestId
    ? manualEntry.reviewer
    : null;

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <div className="w-6 h-6 border-2 border-gray-200 border-t-gray-600 rounded-full animate-spin" />
      </div>
    );
  }

  if (error && !activeSnapshot) {
    return (
      <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
        Couldn’t load reviews: {error}
      </div>
    );
  }

  const refreshNotice = error && activeSnapshot ? (
    <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm" role="status">
      Couldn’t refresh reviews: {error}{' '}
      <button type="button" className="underline" onClick={load}>Retry</button>
    </div>
  ) : null;

  const staffSummary = showStaffReviewSummary && activeProposal && (
    <StaffReviewSummary key={`staff-summary-${requestId}`} requestId={requestId} reviewers={submitted}
      evidenceHash={activeProposal.staffReviewEvidenceHash} refreshReports={load} />
  );
  if (submitted.length === 0 && outstanding.length === 0) {
    return (
      <div className="space-y-4">
        {staffSummary}
        {refreshNotice}
        {updating && <p className="text-sm text-gray-500" role="status">Updating reviews…</p>}
        <Card hover={false}>
          <p className="text-sm text-gray-500">
            No reviews submitted yet
            {acceptedCount > 0
              ? ` — ${acceptedCount} reviewer${acceptedCount === 1 ? '' : 's'} accepted and pending.`
              : '.'}
          </p>
        </Card>
        <SynthesisCard
          trackHref={trackHref}
          requestId={requestId}
          synthesis={activeProposal?.reviewSynthesis ?? null}
          state={activeProposal?.reviewSynthesisState ?? null}
          reviewers={submitted}
          onUpdated={load}
          updating={updating}
          previewReadOnly={previewReadOnly}
        />
        <ConsultantFeedbackSection key={requestId} requestId={requestId} previewReadOnly={previewReadOnly} />
      </div>
    );
  }

  const reportsFirst = showStaffReviewSummary && submitted.length > 0;
  const reports = submitted.length === 0 ? (
    <Card hover={false}>
      <p className="text-sm text-gray-500">
        No reviews submitted yet — {acceptedCount} reviewer{acceptedCount === 1 ? '' : 's'} accepted and pending.
      </p>
    </Card>
  ) : (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-500">
          {submitted.length} of {acceptedCount} accepted reviewer{acceptedCount === 1 ? '' : 's'} submitted a review.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          {staffSummary && (
            <button type="button" onClick={() => document.getElementById('staff-review-summary-heading')?.focus()}
              className="min-h-11 rounded-md text-sm font-semibold text-blue-800 underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-blue-600">
              Staff summary
            </button>
          )}
          <ExportMenu proposal={activeProposal} />
          <div className="inline-flex rounded-lg border border-gray-300 overflow-hidden text-xs">
            <button
              type="button"
              aria-pressed={view === 'cards'}
              onClick={() => selectView('cards')}
              className={`px-3 py-1.5 ${view === 'cards' ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              Cards
            </button>
            <button
              type="button"
              aria-pressed={view === 'compare'}
              onClick={() => selectView('compare')}
              className={`px-3 py-1.5 border-l border-gray-300 ${view === 'compare' ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
            >
              Compare
            </button>
          </div>
        </div>
      </div>
      {view === 'cards' ? (
        <div className="space-y-3">
          {submitted.map((r) => (
            <ReviewCard key={r.suggestionId} reviewer={r} />
          ))}
        </div>
      ) : (
        <Card hover={false}>
          <CompareView submitted={submitted} liveQuestions={activeLiveQuestions} />
        </Card>
      )}
    </>
  );
  const synthesisPanel = (
    <SynthesisCard
      trackHref={trackHref}
      requestId={requestId}
      synthesis={activeProposal?.reviewSynthesis ?? null}
      state={activeProposal?.reviewSynthesisState ?? null}
      reviewers={submitted}
      onUpdated={load}
      updating={updating}
      previewReadOnly={previewReadOnly}
    />
  );

  return (
    <div className="space-y-4">
      {refreshNotice}
      {updating && <p className="text-sm text-gray-500" role="status">Updating reviews…</p>}
      {reportsFirst && reports}
      {staffSummary}
      {reportsFirst && synthesisPanel}
      {outstanding.length > 0 && (
        <section aria-labelledby="outstanding-reviews-heading">
          <h2 id="outstanding-reviews-heading" className="text-sm font-semibold text-gray-900">
            Outstanding reviews ({outstanding.length})
          </h2>
          <p className="mt-1 text-xs text-gray-500">
            Accepted reviewer{outstanding.length === 1 ? '' : 's'} who {outstanding.length === 1 ? 'has' : 'have'} not yet submitted a review.
          </p>
          <div className="mt-3 overflow-hidden rounded-xl border border-gray-200 bg-white">
            <div className="hidden gap-3 border-b border-gray-200 bg-gray-50 px-4 py-3 text-xs font-medium uppercase tracking-wider text-gray-500 lg:grid lg:grid-cols-[minmax(0,1fr)_16rem_20rem]">
              <span>Reviewer</span>
              <span>Follow up</span>
              <span>Actions</span>
            </div>
            {outstanding.map((r) => (
              <OutstandingRow
                key={r.suggestionId}
                reviewer={r}
                requestId={requestId}
                onSent={load}
                updating={updating}
                onManualEntry={(reviewer) => setManualEntry({ requestId, reviewer })}
                previewReadOnly={previewReadOnly}
              />
            ))}
          </div>
        </section>
      )}
      <ConsultantFeedbackSection key={requestId} requestId={requestId} previewReadOnly={previewReadOnly} />
      {manualEntryReviewer && !previewReadOnly && (
        <ManualReviewEntryForm
          key={manualEntryReviewer.suggestionId}
          reviewer={manualEntryReviewer}
          onCancel={() => setManualEntry(null)}
          onSubmitted={handleManualSubmitted}
        />
      )}
      {!reportsFirst && reports}
      {!reportsFirst && synthesisPanel}
      {submitted.length > 0 && !showStaffReviewSummary && (
        <WriteupParagraphsCard
          reviewers={submitted}
          synthesis={activeProposal?.reviewSynthesis ?? null}
          synthesisCurrent={activeProposal?.reviewSynthesisState?.current ?? null}
        />
      )}
    </div>
  );
}
