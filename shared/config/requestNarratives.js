/** Existing Request storage and API names stay stable; Executive Summary is the staff-facing name. */
export const REQUEST_NARRATIVE_MAX_LENGTH = 100000;
export const EXECUTIVE_SUMMARY_FIELD = 'wmkf_layabstract';
export const REQUEST_NARRATIVE_DEFINITIONS = Object.freeze({
  lay_abstract: Object.freeze({ label: 'Executive Summary', column: EXECUTIVE_SUMMARY_FIELD }),
  initial_assessment: Object.freeze({ label: 'Initial Assessment', column: 'wmkf_initialassessment' }),
});

/**
 * Editable Request text, in one-page Program Chairs summary order
 * (docs/plans/ONE_PAGE_SUMMARY_EDITING_PLAN_2026-11-29.md).
 * - maxLength: the Dataverse column maximum (owner-run metadata probe,
 *   2026-11-29); the only hard limit.
 * - wordTarget: the J27 application's one-page target; a warning only.
 * - onePage: shown and writable only for 2027-or-later Research requests.
 *   These columns were hand-made in Production, so they are read separately
 *   and a missing column never breaks the Executive Summary.
 * Initial Assessment stays defined for the original narrative branch but is
 * not selected or writable here.
 */
export const REQUEST_NARRATIVE_FIELDS = Object.freeze({
  lay_abstract: Object.freeze({ ...REQUEST_NARRATIVE_DEFINITIONS.lay_abstract, maxLength: REQUEST_NARRATIVE_MAX_LENGTH, wordTarget: 200, onePage: false }),
  methodology: Object.freeze({ label: 'Methodology', column: 'wmkf_ai_methodologysummary', maxLength: 1000000, wordTarget: 100, onePage: true }),
  personnel: Object.freeze({ label: 'Personnel', column: 'wmkf_ai_teaminfo', maxLength: 1000000, wordTarget: null, onePage: true }),
});

/** The Staff rationale is the one-page "Rationale for Recommendation". */
export const STAFF_RATIONALE_WORD_TARGET = 100;

export function countWords(text) {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  return trimmed ? trimmed.split(/\s+/).length : 0;
}
