/**
 * Wording for corresponding-author evidence about an applicant-listed reviewer
 * address (GET /api/workbench/applicant-address-evidence). Display only.
 */

/** "Corresponding author at this address on N papers, latest YEAR." or null. */
export function correspondingAuthorNote(evidence) {
  const count = Number(evidence?.paperCount);
  const year = Number(evidence?.latestYear);
  if (!Number.isInteger(count) || count < 1 || !Number.isInteger(year)) return null;
  if (count === 1) return `Corresponding author at this address on a ${year} paper.`;
  return `Corresponding author at this address on ${count}${evidence.orMore ? ' or more' : ''} papers, latest ${year}.`;
}

/** The evidence for one row, only when it was found for the row's own address. */
export function addressEvidenceFor(bySuggestion, suggestionId, email) {
  const found = suggestionId ? bySuggestion?.[String(suggestionId).toLowerCase()] : null;
  const address = String(email || '').trim().toLowerCase();
  return found && address && found.email === address ? found : null;
}
