import { triageRecommendationReasonLabel } from '../../config/triageRecommendationReasons';
import { staffVisibleText } from '../../utils/staff-html';
import { deriveRecorded } from '../../../lib/services/workbench/j27-read-model';
import { useEffect, useState } from 'react';
import { SCORING_STATUS, isScoringEditable, CHAIRS_RECOMMENDATION_STATUS } from '../../config/j27Scoring';
import { requestEnvelope } from '../../utils/api-request';
import { J27_PHASE_LABEL } from '../../config/j27Labels';
import { J27_PHASE_TABS } from '../../utils/j27CycleRows';

const terminalClasses = new Set(['DECIDED_AWARD', 'DECIDED_NO_AWARD', 'WITHDRAWN']);
function memoPresent(record, field) {
  return typeof record[field] === 'string' ? Boolean((field === 'rationale' ? staffVisibleText(record[field]) : record[field]).trim()) : null;
}

function nextAction(context, handoff, progress, chairsRecommendationEnabled) {
  if (terminalClasses.has(context.statusClass)) {
    return { heading: context.requestStatus || 'Request outcome recorded' };
  }
  if (context.phaseIStatus === SCORING_STATUS.no) {
    return { heading: 'Marked Not Scored',
      detail: 'Review the reason for this decision in Initial Assessment.' };
  }
  if (context.phaseIStatus === CHAIRS_RECOMMENDATION_STATUS.no) {
    return { heading: 'Recommended Do Not Invite',
      detail: 'The recommendation is in Initial Assessment.' };
  }
  if (handoff.visit) {
    return { heading: 'Presentation assessment saved',
      detail: 'Final Assessment shows the Draft Writeup status and whether group review can start.' };
  }
  if (handoff.presentation) {
    return { heading: 'Presentation record available',
      detail: 'Check the presentation, attendance, and staff assessment in Deliberations.' };
  }
  if (handoff.review) {
    return { heading: 'Staff review summary saved',
      detail: 'Use the reports and saved interpretation to decide what follows.', reports: true };
  }
  if (progress?.counts?.received > 0) {
    return { heading: 'Reviewer reports received',
      detail: 'Read the reports and record the staff interpretation.', reports: true };
  }
  if (context.phaseIStatus === CHAIRS_RECOMMENDATION_STATUS.yes) {
    return { heading: 'Recommended Invite',
      detail: 'Check Initial Assessment for the recommendation and integrity findings.' };
  }
  if (context.phaseIStatus !== SCORING_STATUS.yes) {
    if (handoff.rationale === false && isScoringEditable(context.phaseIStatus)) {
      return { heading: 'Initial assessment pending',
        detail: 'The lead Program Director recommends Save for now or Triage in Initial Assessment; the triage meeting starts from that recommendation.' };
    }
    return { heading: 'Scoring decision to review',
      detail: 'Check the decision and supporting evidence in Initial Assessment.' };
  }
  return { heading: 'Marked Scored',
    detail: chairsRecommendationEnabled ? 'Record the recommendation to Chairs in Initial Assessment.'
      : 'Check the reviewer roster and progress in Peer Review.' };
}

function initialAssessmentDecision(context) {
  switch (context.phaseIStatus) {
    case SCORING_STATUS.yes: return 'Scored';
    case SCORING_STATUS.no: return 'Not Scored';
    case CHAIRS_RECOMMENDATION_STATUS.yes: return 'Recommended Invite';
    case CHAIRS_RECOMMENDATION_STATUS.no: return 'Recommended Do Not Invite';
    default:
      if (isScoringEditable(context.phaseIStatus)) {
        // Meeting placement can override the band, and Above also includes unreviewed requests.
        const history = context.j27?.input?.recommendationHistory;
        const lead = history?.status === 'present' ? history.lead : null;
        if (lead?.value === 'save') return 'Recommended Save for now · waiting for the triage meeting';
        if (lead?.value === 'triage') {
          const reason = triageRecommendationReasonLabel(lead.reason);
          return `Recommended Triage${reason ? ': ' + reason : ''} · waiting for the triage meeting`;
        }
        return 'No decision recorded';
      }
      return context.phaseIStatusLabel ? `Status · ${context.phaseIStatusLabel}` : 'Couldn’t check the decision';
  }
}

// Layout v2 Overview (owner 2026-12-12, option A): the four phases as steps across, done /
// current / not reached, with a few words under each. No dates yet.
function shortDecision(context) {
  const text = initialAssessmentDecision(context);
  return text.replace(/^Status · /, '').replace(/^Recommended (Save for now|Triage)/, '$1').replace(/ · waiting for the triage meeting$/, '');
}

function PhaseSteps({ context, currentPhase, handoff, received }) {
  const finished = terminalClasses.has(context.statusClass);
  const at = finished ? J27_PHASE_TABS.length : J27_PHASE_TABS.indexOf(currentPhase);
  const notes = {
    'initial-assessment': shortDecision(context),
    'peer-review': Number.isFinite(received) && received > 0 ? `${received} ${received === 1 ? 'report' : 'reports'} in` : '',
    deliberations: handoff?.visit ? 'Assessment saved' : '',
    'final-assessment': finished ? (context.requestStatus || '') : '',
  };
  return (
    <ol className="mt-3 flex" aria-label="Phases">
      {J27_PHASE_TABS.map((tab, i) => {
        const state = at < 0 ? 'unknown' : i < at ? 'done' : i === at ? 'current' : 'ahead';
        const reached = state === 'done' || state === 'current';
        return (
          <li key={tab} className="relative flex-1 text-center" aria-current={state === 'current' ? 'step' : undefined}>
            {i < J27_PHASE_TABS.length - 1 && (
              <span aria-hidden="true" className={`absolute top-[10px] h-0.5 left-[calc(50%+15px)] right-[calc(-50%+15px)] ${state === 'done' ? 'bg-green-800' : 'bg-gray-300'}`} />
            )}
            {state === 'done' ? (
              <span aria-hidden="true" className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-full bg-green-800">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12l5 5L20 7" /></svg>
              </span>
            ) : (
              <span aria-hidden="true" className={`inline-block h-[22px] w-[22px] rounded-full bg-white ${state === 'current' ? 'border-[3px] border-gray-900' : 'border-2 border-gray-300'}`} />
            )}
            <p className={`mt-2 text-sm font-semibold ${reached ? 'text-gray-900' : 'text-gray-500'}`}>
              {J27_PHASE_LABEL[tab]}
              <span className="sr-only">{state === 'done' ? ' (done)' : state === 'current' ? ' (current)' : state === 'ahead' ? ' (not reached)' : ''}</span>
            </p>
            {reached && notes[tab] && <p className="text-xs text-gray-600">{notes[tab]}</p>}
          </li>
        );
      })}
    </ol>
  );
}

function savedLabel(value) {
  if (value === undefined) return 'Unavailable in this setup';
  if (value === null) return 'Couldn’t check';
  return value ? 'Saved' : 'No saved text';
}

export default function J27Overview({ context, requestId, reviewerProgress,
  initialRationaleEnabled, chairsRecommendationEnabled, meetingRosterEnabled, onOpenReports, onJ27Facts = null,
  nextStepInStrip = false, title = null, currentPhase = null }) {
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    async function read(endpoint, project) {
      const { ok, data } = await requestEnvelope(
        `/api/workbench/${endpoint}?requestId=${encodeURIComponent(requestId)}`,
        { signal: controller.signal, tolerantBody: true },
      );
      if (!ok || !data || typeof data !== 'object') throw new Error('Handoff unavailable');
      return project(data);
    }
    const reads = [
      initialRationaleEnabled ? read('initial-assessment-rationale', r => memoPresent(r, 'rationale')) : undefined,
      read('staff-review-summary', r => memoPresent(r, 'summary')),
      read('staff-visit-assessment', r => memoPresent(r, 'assessment')),
      meetingRosterEnabled ? read('meeting-roster', r => (
        r.presentation === null ? { presentation: false, roster: false, stageFacts: r.stageFacts }
          : r.presentation?.id && typeof r.stale === 'boolean'
            ? { presentation: true, roster: Boolean(r.roster) && !r.stale, presentationId: r.presentation.id, rosterPresent: Boolean(r.roster), rosterStale: r.stale, stageFacts: r.stageFacts }
            : null
      )) : undefined,
    ];
    Promise.allSettled(reads).then(results => {
      if (controller.signal.aborted) return;
      const [rationale, review, visit, meeting] = results.map(r => r.status === 'fulfilled' ? r.value : null);
      setLoaded({ requestId, rationale, review, visit,
        presentation: meeting?.presentation ?? meeting, roster: meeting?.roster ?? meeting });
      // Step E: the page recomputes the J27 stage from the same reads (plan C7).
      onJ27Facts?.(requestId, { overview: { rationale, review, visit,
        meeting: meeting ? { presentation: meeting.presentation, presentationId: meeting.presentationId || null, roster: meeting.rosterPresent === true, rosterStale: meeting.rosterStale === true, stageFacts: meeting.stageFacts } : meeting } });
    });
    return () => controller.abort();
  }, [requestId, initialRationaleEnabled, meetingRosterEnabled]);

  const handoff = loaded?.requestId === requestId ? loaded : null;
  const terminal = terminalClasses.has(context.statusClass);
  const action = terminal || (handoff && reviewerProgress.status !== 'loading')
    ? nextAction(context, handoff, reviewerProgress.data, chairsRecommendationEnabled) : null;
  const received = reviewerProgress.data?.counts?.received;
  const showPeerReview = Boolean(handoff && (
    handoff.review || received > 0 || (!chairsRecommendationEnabled && context.phaseIStatus === SCORING_STATUS.yes)
  ));
  const showDeliberations = Boolean(handoff && (handoff.presentation || handoff.visit));

  return (
    <section aria-labelledby="j27-overview-heading" className="rounded-xl border border-gray-200 bg-white p-5 sm:p-6">
      {/* Critique plan Stage 6: when the strip shows, it says the next step, so this card
          keeps only the saved work. Without a strip (an out-of-scope cycle) it still leads. */}
      <h2 id="j27-overview-heading" className={nextStepInStrip || title ? 'text-base font-semibold text-gray-900' : 'text-xl font-semibold text-gray-900'}>
        {title || (nextStepInStrip ? 'Saved staff work' : (action?.heading || 'Checking what’s saved…'))}
      </h2>
      {(nextStepInStrip || title) && !handoff && <p className="mt-2 text-sm text-gray-600" role="status">Checking what’s saved…</p>}
      {!nextStepInStrip && !title && action?.detail && <p className="mt-2 max-w-prose text-sm text-gray-700">{action.detail}</p>}
      {!nextStepInStrip && !title && action?.reports && onOpenReports && (
        <button type="button" onClick={onOpenReports}
          className="mt-2 min-h-11 rounded-md text-sm font-semibold text-blue-800 underline underline-offset-2 focus-visible:ring-2 focus-visible:ring-blue-600">
          Open Reports
        </button>
      )}
      {title && handoff && <PhaseSteps context={context} currentPhase={currentPhase} handoff={handoff} received={received} />}
      {!title && handoff && (
        <dl aria-label="Saved staff work"
          className={`grid gap-4 text-sm ${nextStepInStrip ? 'mt-3' : 'mt-4 border-t border-gray-200 pt-4'} sm:grid-cols-2 ${showPeerReview && showDeliberations ? 'lg:grid-cols-3' : ''}`}>
          <div>
            <dt className="font-semibold">Initial Assessment</dt>
            <dd className="text-gray-600">{initialAssessmentDecision(context)}</dd>
            {initialRationaleEnabled && ['scored', 'inferred-scored'].includes(deriveRecorded(context.phaseIStatus).scoring) && <dd className="text-gray-600">Staff rationale · {savedLabel(handoff.rationale)}</dd>}
          </div>
          {showPeerReview && (
            <div>
              <dt className="font-semibold">Peer Review</dt>
              <dd className="text-gray-600">{Number.isFinite(received)
                ? `${received} ${received === 1 ? 'report' : 'reports'} received`
                : 'Couldn’t check reports'}</dd>
              <dd className="text-gray-600">Staff review summary · {savedLabel(handoff.review)}</dd>
            </div>
          )}
          {showDeliberations && (
            <div>
              <dt className="font-semibold">Deliberations</dt>
              <dd className="text-gray-600">Presentation assessment · {savedLabel(handoff.visit)}</dd>
              {meetingRosterEnabled && <dd className="text-gray-600">Attendance · {handoff.roster === true ? 'Confirmed'
                : handoff.roster === false ? 'No current confirmation' : 'Couldn’t check'}</dd>}
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
