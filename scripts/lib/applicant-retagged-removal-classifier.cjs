/**
 * Pure classifier for the applicant re-tag repair report
 * (scripts/report-applicant-retagged-removals.mjs).
 *
 * Before #698, applicant ingestion could set Recommended on a row staff had
 * removed (unselected, no disposition, not declined), taking it off Removed in
 * Invite Reviewers. A current row in the candidate population (unselected,
 * Recommended, not declined) is `proven` only when its own audit history shows,
 * in order:
 *   R  a removal: wmkf_selected true -> false while the disposition was null;
 *   T  a later re-tag: disposition null -> Recommended while still unselected
 *      and not declined, with no selection in between;
 * and nothing after T selected the row again. Every other shape is
 * `legitimate`, `protected`, or `insufficient_evidence`, with a reason.
 *
 * Input events are normalized audit details: { auditId, createdOn, operation
 * ('Create' | 'Update' | other), actor, oldValue, newValue }, where the value
 * objects hold only attributes the audit recorded.
 */

const RECOMMENDED = 100000000;
const INGESTION_FIELDS = new Set([
  'wmkf_applicantdisposition',
  'wmkf_sources',
  'wmkf_suggestionlabel',
  'wmkf_grantcyclecode',
  'wmkf_programarea',
  'wmkf_matchreason',
]);
const UNKNOWN = Symbol('unknown');

function has(obj, key) {
  return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
}

function summarize(event) {
  return {
    auditId: event.auditId ?? null,
    createdOn: event.createdOn ?? null,
    operation: event.operation ?? null,
    actor: event.actor ?? null,
    oldValue: event.oldValue || {},
    newValue: event.newValue || {},
  };
}

/**
 * @param {Object} args
 * @param {Object} args.row - current suggestion row (raw Dataverse fields)
 * @param {Array} args.events - normalized audit details for this row
 * @param {boolean} args.historyComplete - every history page was read
 * @param {(row: Object) => boolean} args.isCandidateOnlyRow - engagement guard
 */
function classifyRetaggedRemoval({ row, events, historyComplete, isCandidateOnlyRow }) {
  const result = (decision, reason, extra = {}) => ({ decision, reason, ...extra });

  if (!(row?.wmkf_selected === false
    && row?.wmkf_applicantdisposition === RECOMMENDED
    && row?.wmkf_declined !== true)) {
    return result('legitimate', 'not_in_candidate_population');
  }
  if (!isCandidateOnlyRow(row)) return result('protected', 'engagement_recorded');
  if (!historyComplete) return result('insufficient_evidence', 'history_incomplete');
  if (!Array.isArray(events) || events.length === 0) {
    return result('insufficient_evidence', 'no_history');
  }

  const ordered = events
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const t = String(a.event.createdOn || '').localeCompare(String(b.event.createdOn || ''));
      return t !== 0 ? t : a.index - b.index;
    })
    .map(({ event }) => event);

  const state = { selected: UNKNOWN, disposition: UNKNOWN, declined: UNKNOWN };
  const fieldFor = { selected: 'wmkf_selected', disposition: 'wmkf_applicantdisposition', declined: 'wmkf_declined' };
  let sawCreate = false;
  let recommendedBeforeRemoval = false;
  let removal = null;
  let retag = null;
  let selectedSinceRemoval = false;
  let afterRetag = null;
  // A removal or re-tag whose disposition state is unknown can't be placed.
  let ambiguous = false;

  for (const event of ordered) {
    const oldValue = event.oldValue || {};
    const newValue = event.newValue || {};
    const before = { ...state };

    if (event.operation === 'Create') {
      sawCreate = true;
      // On create, an attribute the audit omits took its default.
      state.selected = has(newValue, fieldFor.selected) ? newValue.wmkf_selected === true : false;
      state.disposition = has(newValue, fieldFor.disposition) ? (newValue.wmkf_applicantdisposition ?? null) : null;
      state.declined = has(newValue, fieldFor.declined) ? newValue.wmkf_declined === true : false;
      if (state.disposition === RECOMMENDED) recommendedBeforeRemoval = true;
      continue;
    }

    for (const [key, field] of Object.entries(fieldFor)) {
      if (has(oldValue, field) && before[key] === UNKNOWN) {
        before[key] = key === 'disposition' ? (oldValue[field] ?? null) : oldValue[field] === true;
      }
      if (has(newValue, field) || has(oldValue, field)) {
        const value = has(newValue, field) ? newValue[field] : null;
        state[key] = key === 'disposition' ? (value ?? null) : value === true;
      } else if (state[key] === UNKNOWN && before[key] !== UNKNOWN) {
        state[key] = before[key];
      }
    }

    const selectionChanged = before.selected !== state.selected;
    const dispositionChanged = has(newValue, fieldFor.disposition) || has(oldValue, fieldFor.disposition);

    if (retag) {
      if (state.selected === true || dispositionChanged) afterRetag = afterRetag || summarize(event);
      continue;
    }

    if (removal && state.selected === true) selectedSinceRemoval = true;

    if (selectionChanged && before.selected === true && state.selected === false) {
      if (before.disposition === RECOMMENDED || state.disposition === RECOMMENDED) {
        recommendedBeforeRemoval = true;
      } else if (before.disposition === null) {
        removal = summarize(event);
        selectedSinceRemoval = false;
      } else {
        ambiguous = true;
      }
    }

    if (dispositionChanged && state.disposition === RECOMMENDED) {
      const wasNull = before.disposition === null
        || (has(oldValue, fieldFor.disposition) && oldValue.wmkf_applicantdisposition == null);
      if (removal && !selectedSinceRemoval && wasNull
        && state.selected === false && state.declined !== true) {
        retag = summarize(event);
        continue;
      }
      if (!removal && (wasNull || sawCreate)) recommendedBeforeRemoval = true;
      else ambiguous = true;
    }
  }

  if (retag) {
    if (afterRetag) {
      return result('legitimate', 'changed_after_retag', { removal, retag, afterRetag });
    }
    const fields = Object.keys(retag.newValue);
    const writerShape = fields.length > 0 && fields.every((field) => INGESTION_FIELDS.has(field))
      ? 'applicant_ingestion_fields_only'
      : 'other_fields_changed';
    return result('proven', 'staff_removal_then_retag', { removal, retag, writerShape });
  }
  if (ambiguous) {
    return result('insufficient_evidence', 'state_unknown_at_removal_or_retag');
  }
  if (recommendedBeforeRemoval) {
    return result('legitimate', 'recommended_before_any_staff_removal');
  }
  if (!sawCreate) {
    return result('insufficient_evidence', 'history_starts_after_create');
  }
  return result('insufficient_evidence', 'no_ordered_removal_and_retag');
}

module.exports = { classifyRetaggedRemoval, RECOMMENDED };
