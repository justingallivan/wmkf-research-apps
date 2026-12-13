/**
 * Scope segment — the "Assigned to me / All in program" request-scope control
 * shared by Request list, Reviewer follow-up, and Awardees (Slice B of the
 * Workbench top-matter reconciliation, 2026-09-08). One small component so the
 * three `scope` consumers present the same label, options, and visual style.
 */

import { TOOLBAR_CONTROL_HEIGHT_CLASS } from '../ToolbarSelect';

/**
 * @param {object} props
 * @param {'my'|'all'} props.scope
 * @param {Function} props.onChange   (scope) => void
 * @param {number} [props.myCount]    optional count appended to "Assigned to me"
 * @param {boolean} [props.compact] Keep the count basis in the tooltip on phase lists.
 * @param {string} [props.countBasis] 'open' or 'total' for J27 counts
 * @param {number} [props.allCount]   optional count appended to the "all" option
 * @param {string} [props.allLabel]   label for the "all" option (default "All in program")
 * @param {boolean} [props.showLabel] the visible "Scope" label (the J27 phase tabs leave it out,
 *   phase-list plan part A; the group keeps its accessible name)
 */
export default function ScopeSegment({ scope, onChange, myCount, allCount, compact = false, countBasis = '', allLabel = 'All in program', showLabel = true }) {
  // A div + span label rather than fieldset + legend: a legend does not take
  // part in the flex column's gap, so "Scope" rendered lower than the sibling
  // ToolbarSelect labels (owner, 2026-09-10).
  const suffix = !compact && countBasis ? ` ${countBasis}` : '';
  return (
    <div role="group" aria-labelledby="scope-segment-label" className={`flex flex-col gap-1.5 ${compact ? 'max-w-full max-sm:w-full' : ''}`}>
      <span id="scope-segment-label" className={showLabel ? 'text-sm font-medium text-gray-700' : 'sr-only'}>Scope</span>
      <div className={`inline-flex ${countBasis ? 'min-h-12' : TOOLBAR_CONTROL_HEIGHT_CLASS} overflow-hidden rounded-xl border border-gray-300 bg-white`}>
        <button
          type="button"
          title={compact && Number.isFinite(myCount) ? `Assigned to me (${myCount} ${countBasis})` : undefined}
          onClick={() => onChange('my')}
          aria-pressed={scope === 'my'}
          className={`${compact ? 'max-sm:flex-1 max-sm:px-1' : ''} px-4 py-2 text-sm font-semibold ${scope === 'my' ? 'bg-gray-200 text-gray-900' : 'text-gray-700 hover:bg-gray-50'}`}
        >
          {Number.isFinite(myCount) ? `Assigned to me (${myCount}${suffix})` : 'Assigned to me'}
        </button>
        <button
          type="button"
          title={compact && Number.isFinite(allCount) ? `${allLabel} (${allCount} ${countBasis})` : undefined}
          onClick={() => onChange('all')}
          aria-pressed={scope === 'all'}
          className={`${compact ? 'max-sm:flex-1 max-sm:px-1' : ''} border-l border-gray-300 px-4 py-2 text-sm font-semibold ${scope === 'all' ? 'bg-gray-200 text-gray-900' : 'text-gray-700 hover:bg-gray-50'}`}
        >
          {Number.isFinite(allCount) ? `${allLabel} (${allCount}${suffix})` : allLabel}
        </button>
      </div>
    </div>
  );
}
