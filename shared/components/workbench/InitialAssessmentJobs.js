/**
 * Layout v2 Initial Assessment: the "What to do here" card (plan
 * docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md, PR 3; owner chose it over a
 * single recommendation panel, 2026-12-11). Three numbered steps:
 *   1. Recommend: `TriageRecommendation` as a step (Required when the viewer is asked to recommend).
 *   2. PD Notes, Optional: one line until opened; the editor stays mounted, drafts live in the store.
 *   3. Suggest advisors, Optional: one line until opened; `AdvisorPicks` stays mounted, ticks save as you click.
 * Save contracts are those of the wrapped components; this card only arranges them.
 */
import { staffVisibleText } from '../../utils/staff-html';
import { isDirty } from '../../utils/usePdNotesStore';
import AdvisorPicks from './AdvisorPicks';
import { usePrivateDraft } from './ProposalDiscussion';
import JobStepHead from './JobStepHead';
import { PdNotesEditor } from './PdNotesEditor';
import TriageRecommendation from './TriageRecommendation';

const SUMMARY = 'flex cursor-pointer list-none items-center gap-2 rounded-md [&::-webkit-details-marker]:hidden focus-visible:ring-2 focus-visible:ring-blue-600';

function notesPreview(entry) {
  if (entry?.status === 'error') return 'Couldn’t load PD Notes';
  if (entry?.status !== 'ready') return 'Loading…';
  return staffVisibleText(entry.draft).trim().split('\n')[0] || 'Add a note for staff';
}

export default function InitialAssessmentJobs({ requestId, notesStore, required = false, readOnly = false,
  showRecommendation = true, withNotes = true, recommendationKey, reportDraft, onSaved }) {
  const draftReady = usePrivateDraft();
  const notes = notesStore.entries[requestId];
  // withNotes false while the page shows Overview, which has its own PD Notes editor: one per page.
  const showNotes = withNotes && notes?.status !== 'unavailable';
  let n = 0;
  return (
    <section aria-labelledby="ia-jobs-heading" className="rounded-xl border border-gray-200 bg-white p-5">
      <h2 id="ia-jobs-heading" className="text-lg font-semibold text-gray-900">What to do here</h2>
      <ol className="mt-4 divide-y divide-gray-200 [&>li]:py-4 [&>li:first-child]:pt-0 [&>li:last-child]:pb-0">
        {showRecommendation && (
          <li><TriageRecommendation key={recommendationKey} step required={required} number={++n}
            requestId={requestId} previewReadOnly={readOnly} reportDraft={reportDraft} onSaved={onSaved} /></li>
        )}
        {showNotes && (
          <li>
            <details className="group">
              <summary className={draftReady ? SUMMARY + ' flex-wrap' : SUMMARY}>
                <JobStepHead number={++n} title="PD Notes" tag={draftReady ? null : 'Optional'} id="pd-notes-heading" as="span" />
                {draftReady ? (
                  <span className="rounded-full bg-teal-100 px-2.5 py-1 text-xs font-semibold text-teal-900">
                    Private draft from Claude ready
                  </span>
                ) : <span className="min-w-0 truncate text-sm text-gray-600 group-open:hidden">{notesPreview(notes)}</span>}
                {isDirty(notes) && <span className="shrink-0 text-xs text-amber-900">Unsaved changes</span>}
              </summary>
              <div role="group" aria-labelledby="pd-notes-heading" className="mt-2 pl-8">
                <p className="mb-2 text-sm text-gray-600">Staff only. Never shown to the Chairs or Board.</p>
                <PdNotesEditor allowDiscussion showSaveDate entry={notes} store={notesStore} readOnly={readOnly} labelId="pd-notes-heading" />
              </div>
            </details>
          </li>
        )}
        <li>
          <details className="group">
            <summary className={SUMMARY}>
              <JobStepHead number={++n} title="Suggest advisors" tag="Optional" as="span" />
              <span className="min-w-0 text-sm text-gray-600 group-open:hidden">Board members or consultants to read this</span>
            </summary>
            <div className="pl-8"><AdvisorPicks requestId={requestId} step /></div>
          </details>
        </li>
      </ol>
    </section>
  );
}
