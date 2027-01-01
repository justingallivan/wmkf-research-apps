/**
 * Ownership: view module: renders search results; controller owns state and operation hooks own commands.
 */
import { useContext, useState, useRef } from 'react';
import { FindComparisonContext } from '../FindScience';
import { provenanceLabelForCandidate, splitReferredByReason } from '../../../../lib/utils/reviewer-provenance';
import { CandidateEvaluationContext } from '../CandidateEvaluationContext';
import { IdentityComparisonPanel } from './IdentityComparisonPanel';
import { CandidateCard } from './CandidateCard';
import { candKey, isApplicantOriginCandidate } from './candidateKeys';
import {
  canConfirmCandidateForPromotion,
  getCandidatePromotionDecision,
  getCandidateEmailReadiness,
  getCandidateReasonPresentation,
  emailHoldMessage,
  getCandidateCardStatus,
  isCandidateSavable,
  isCandidateSelectable,
} from '../reviewer-search-logic';
import { activeInstitutionStage2Presentation } from '../../../utils/institution-stage2-presentation';
import { emailSourceDisplayLabel } from './presentation';
import { addressEvidenceFor } from '../address-evidence';

const BLOCKED_REFERRAL_REASON = {
  already_surfaced_or_excluded: 'already surfaced or excluded',
  proposal_author: 'proposal author',
  institution_coi: 'PI institution conflict',
};

// The durable roster and this-run results are a markup-only view. Selection,
// save, remediation and roster commands remain owned by useReviewerSearchController and the operation hooks.
export default function SearchResults({
  applicantRecommendations = [],
  addressEvidenceBySuggestion = null,
  rosterNote,
  displayCandidates,
  rosterExcluded,
  rosterIneligible,
  rosterBlocked,
  phase,
  identityComparison,
  enrichNote,
  incompleteCoiCandidates,
  incompleteCoiLabel,
  promotionNotice,
  previousSearchKeys,
  canManage,
  removePreviousResults,
  removingPrevious,
  previousSearchRefs,
  excludedRemoved,
  blockedReferredSeeds,
  unverifiedToShow,
  selected,
  sortMode,
  onSortModeChange,
  allSelected: allReadySelected,
  selectedCount: totalSelected = 0,
  setSelection,
  toggleAll,
  readinessSections,
  toggle,
  saveSelected,
  savingCount,
  exportSelected,
  exporting,
  blobUrl,
  busy,
  rosterLoaded,
  exportError,
  excludedOpen,
  onExcludedToggle,
  promoteCandidate,
  excludeCandidate,
  excludeUnverifiedCandidate,
  openIdentityConfirmation,
  enrichRecommended,
  repairCandidateKey,
  repairRequestsByCandidateKey,
  repairRequestsUnavailable,
  retryRosterLoad,
  rosterLoadFailed,
  requestAddressRepair,
  reviewAddressConflict,
  retryAddressCheck,
  useLead,
  saveFindContact,
  reviewFindContact,
  setEditingContact,
  runSearch,
  progress,
}) {
  const evaluation = useContext(CandidateEvaluationContext);
  // The applicant's own listed details, joined to cards by suggestion id only
  // (never by name). Display only; absent for rows without them.
  const applicantListedBySuggestion = new Map(
    (Array.isArray(applicantRecommendations) ? applicantRecommendations : [])
      .filter((entry) => entry?.suggestionId && entry.applicantListed)
      .map((entry) => [entry.suggestionId, entry.applicantListed]),
  );
  const applicantListedFor = (candidate) => {
    const listed = candidate?.suggestionId ? applicantListedBySuggestion.get(candidate.suggestionId) || null : null;
    // Corresponding-author evidence, only for the address it was found for.
    const addressEvidence = listed
      ? addressEvidenceFor(addressEvidenceBySuggestion, candidate.suggestionId, listed.email)
      : null;
    return addressEvidence ? { ...listed, addressEvidence } : listed;
  };

  const comparison = useContext(FindComparisonContext);
  const extra = !!comparison?.candidates.length;
  const [filter, setFilter] = useState('All');
  const groups = comparison && comparisonGroups(comparison, readinessSections.flatMap(group => group.items));
  const visible = groups?.[filter] || [];
  const chosen = new Set(visible.filter(r => r.savable && selected.has(candKey(r.candidate)))
    .map(r => candKey(r.candidate)));
  const bulkKeys = visible.filter(r => r.savable && !r.applicant && isCandidateSelectable(r.candidate))
    .map(r => candKey(r.candidate));
  const selectedCount = comparison ? chosen.size : totalSelected;
  const selectable = comparison ? bulkKeys.length > 0 : displayCandidates.some(isCandidateSelectable);
  const allSelected = comparison ? selectable && bulkKeys.every(key => chosen.has(key)) : allReadySelected;
  function changeFilter(next) {
    if (next === filter) return;
    setSelection(new Set());
    setFilter(next);
  }
  function selectGroup() {
    if (!comparison) return toggleAll();
    setSelection(allSelected ? new Set() : new Set([...chosen, ...bulkKeys]));
  }
  function renderCard(c) {
    const selectableNow = isCandidateSelectable(c);
    const savableNow = isCandidateSavable(c);
    const promotionDecision = getCandidatePromotionDecision(c);
    const canConfirmForPromotion = canConfirmCandidateForPromotion(c);
    if (selectableNow) {
      return <CandidateCard
        key={candKey(c)}
        compact={!!comparison}
        candidate={c}
        onSaveFindContact={canManage ? saveFindContact : undefined}
        onReviewFindContact={reviewFindContact}
        applicantListed={applicantListedFor(c)}
        previousResult={previousSearchKeys.has(candKey(c))}
        checked={selected.has(candKey(c))}
        onToggle={() => toggle(candKey(c))}
        onAddToInvite={canManage ? () => saveSelected(new Set([candKey(c)])) : undefined}
        addingToInvite={phase === 'saving'}
        onExclude={excludeCandidate}
        onUseLead={useLead}
        onEdit={setEditingContact}
        onRetryInstitution={isApplicantOriginCandidate(c) ? enrichRecommended : undefined}
        canManage={canManage}
        repairAttention={repairCandidateKey === candKey(c)}
        repairRequest={repairRequestsByCandidateKey[candKey(c)] || null}
        repairRequestsUnavailable={repairRequestsUnavailable}
        onRetryRepairStatus={retryRosterLoad}
      />;
    }
    return <CandidateCard
      compact={!!comparison}
      key={candKey(c)}
      candidate={c}
      onSaveFindContact={canManage ? saveFindContact : undefined}
      onReviewFindContact={reviewFindContact}
      applicantListed={applicantListedFor(c)}
      previousResult={previousSearchKeys.has(candKey(c))}
      readOnly={!savableNow}
      checked={savableNow ? selected.has(candKey(c)) : undefined}
      onToggle={savableNow ? () => toggle(candKey(c)) : undefined}
      onAddToInvite={savableNow && canManage ? () => saveSelected(new Set([candKey(c)])) : undefined}
      addingToInvite={phase === 'saving'}
      onExclude={excludeCandidate}
      onEdit={(
        promotionDecision?.decision === 'ready'
        || promotionDecision?.reason === 'contact_claim_mismatch'
        || c.applicantContactMismatch === true
        || activeInstitutionStage2Presentation(c)?.kind === 'current_conflict'
      ) ? setEditingContact : undefined}
      onRequestRepair={requestAddressRepair}
      onReviewAddressConflict={reviewAddressConflict}
      onRetryAddressCheck={retryAddressCheck}
      onRetryInstitution={isApplicantOriginCandidate(c) ? enrichRecommended : undefined}
      onConfirmIdentity={canConfirmForPromotion ? openIdentityConfirmation : undefined}
      canManage={canManage}
      repairAttention={repairCandidateKey === candKey(c)}
      repairRequest={repairRequestsByCandidateKey[candKey(c)] || null}
      repairRequestsUnavailable={repairRequestsUnavailable}
      onRetryRepairStatus={retryRosterLoad}
    />;
  }

  return (
    <>
      {(extra || rosterNote || displayCandidates.length > 0 || rosterExcluded.length > 0 || rosterIneligible.length > 0 || rosterBlocked.length > 0 || phase === 'results' || phase === 'done') && (
        <div className="space-y-3 mt-3">
          {enrichNote && <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">{enrichNote}</div>}
          {incompleteCoiCandidates.length > 0 && (
            <div className="p-3 bg-amber-50 text-amber-800 rounded-lg text-sm">
              PubMed coauthor checks were incomplete after automatic retries for {incompleteCoiLabel}.
              {' '}A missing coauthor warning is not conclusive for {incompleteCoiCandidates.length === 1 ? 'that reviewer' : 'those reviewers'}.
            </div>
          )}
          {rosterNote && rosterNote !== promotionNotice?.message && (
            <div className="flex items-center justify-between gap-3 p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
              <span>{rosterNote}</span>
              {/* A failed roster load must be recoverable in every phase, even
                  with no cards left to carry the list's own Retry control. */}
              {rosterLoadFailed && (
                <button
                  type="button"
                  onClick={retryRosterLoad}
                  disabled={busy || removingPrevious}
                  className="text-amber-900 underline whitespace-nowrap disabled:opacity-40"
                >
                  Retry loading reviewers
                </button>
              )}
            </div>
          )}
          {previousSearchKeys.size > 0 && (
            <div className="flex items-center justify-between gap-3 p-3 bg-blue-50 text-blue-800 rounded-lg text-sm">
              <span>
                {previousSearchKeys.size} candidate{previousSearchKeys.size === 1 ? '' : 's'} below {previousSearchKeys.size === 1 ? 'was' : 'were'} restored from an earlier search.
              </span>
              {canManage && (
                <button
                  type="button"
                  onClick={removePreviousResults}
                  disabled={removingPrevious || busy || previousSearchRefs.length !== previousSearchKeys.size}
                  title={previousSearchRefs.length !== previousSearchKeys.size ? 'Reload this request before removing prior results.' : undefined}
                  className="shrink-0 text-xs font-medium underline disabled:opacity-50"
                >
                  {removingPrevious ? 'Removing…' : 'Remove previous results'}
                </button>
              )}
            </div>
          )}
          {excludedRemoved > 0 && (
            <p className="text-xs text-gray-500">
              {excludedRemoved} already-surfaced or excluded {excludedRemoved === 1 ? 'reviewer was' : 'reviewers were'} filtered out of the results.
            </p>
          )}
          {blockedReferredSeeds.length > 0 && (
            <div className="p-3 bg-amber-50 text-amber-800 rounded-lg text-sm">
              <p className="font-medium">Externally-referred reviewer{blockedReferredSeeds.length === 1 ? '' : 's'} blocked</p>
              <ul className="mt-1 text-xs space-y-0.5">
                {blockedReferredSeeds.map((seed, idx) => (
                  <li key={`${seed.name || 'seed'}-${idx}`}>
                    {seed.name || 'Unnamed referral'}: {BLOCKED_REFERRAL_REASON[seed.reason] || seed.reason || 'not selectable'}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {!extra && displayCandidates.length === 0 && rosterExcluded.length === 0 && rosterIneligible.length === 0 && rosterBlocked.length === 0 && unverifiedToShow.length === 0 ? (
            <p className="text-sm text-gray-600">{rosterNote ? 'No candidates are available to display.' : 'No candidates were found for this proposal.'}</p>
          ) : (
            <>
              {(extra || displayCandidates.length > 0) && (
                <>
                  {displayCandidates.length > 0 && (!comparison || selectable || displayCandidates.length > 1) && <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-gray-600">
                      {comparison ? groups.All.filter(row => !row.saved).length + ' unsaved' : displayCandidates.length + ' candidate' + (displayCandidates.length === 1 ? '' : 's') + ' for this request'}
                      {selectedCount > 0 && <> · {selectedCount} selected</>}
                    </p>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex items-center rounded border border-gray-200 overflow-hidden text-xs" role="group" aria-label="Sort order">
                        <button
                          type="button"
                          onClick={() => onSortModeChange('relevance')}
                          aria-pressed={sortMode === 'relevance'}
                          className={`px-2 py-0.5 ${sortMode === 'relevance' ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                          title="Order by confidence / relevance rank (default)"
                        >
                          Rank
                        </button>
                        <button
                          type="button"
                          onClick={() => onSortModeChange('alpha')}
                          aria-pressed={sortMode === 'alpha'}
                          className={`px-2 py-0.5 border-l border-gray-200 ${sortMode === 'alpha' ? 'bg-gray-900 text-white' : 'bg-white text-gray-600 hover:bg-gray-50'}`}
                          title="Order alphabetically by name within each group"
                        >
                          A–Z
                        </button>
                      </span>
                      {(!comparison || selectable) && <button type="button" onClick={selectGroup} className="text-xs text-blue-600 underline">
                        {allSelected ? 'Clear all' : comparison ? 'Select all eligible' : 'Select all ready'}
                      </button>}
                    </div>
                  </div>
                  </>}
                  {evaluation && !comparison && (
                    <p className="mb-3 text-sm text-gray-700">
                      Save reviewers to this request’s shortlist. Choose recipients and review drafts in Invite. No email is sent here.
                    </p>
                  )}
                  <div data-testid="reviewer-candidate-list" className="space-y-4">
                    {comparison ? <FindTable applicantListedFor={applicantListedFor} comparison={comparison} filters={groups} filter={filter} changeFilter={changeFilter}
                      renderCard={renderCard} reloadFind={retryRosterLoad} selected={chosen} toggle={toggle} saveSelected={saveSelected}
                      busy={busy} canManage={canManage} errors={promotionNotice?.rowErrors}/> : readinessSections.map((section) => (
                      <div key={section.key}>
                        <p className="text-xs font-medium text-gray-500 uppercase tracking-wide mb-1.5">
                          {evaluation && section.key === 'ready_to_invite' ? 'Available to shortlist' : section.title} ({section.items.length})
                        </p>
                        {section.key === 'needs_review' && (
                          <p className="text-xs text-gray-600 mb-1.5">
                            These reviewers have an identity, address, eligibility, or record question. Each card shows what it is and the suggested next step.
                          </p>
                        )}
                        <div className="space-y-2">
                          {section.items.map(renderCard)}
                        </div>
                      </div>
                    ))}
                  </div>
                  {displayCandidates.length > 0 && (!comparison || selectedCount > 0 || phase === 'results' || phase === 'done') &&
                  <div className={(!comparison || selectedCount ? 'sticky bottom-0 z-10 ' : '') + 'flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white/95 p-3 shadow-sm backdrop-blur'}>
                    {(!comparison || selectedCount > 0) && <>
                    <button
                      type="button"
                      onClick={() => saveSelected(comparison ? chosen : undefined)}
                      disabled={selectedCount === 0 || phase === 'saving'}
                      aria-busy={phase === 'saving'}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-gray-900 text-white text-sm font-medium rounded-lg hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {phase === 'saving' ? (
                        <>
                          <span aria-hidden="true" className="h-4 w-4 rounded-full border-2 border-white/40 border-t-white animate-spin" />
                          {evaluation ? 'Saving…' : <>Adding {savingCount} reviewer{savingCount === 1 ? '' : 's'} to Invite…</>}
                        </>
                      ) : evaluation ? (
                        selectedCount ? `Save ${selectedCount} to shortlist` : 'Save to shortlist'
                      ) : (
                        <>Add {selectedCount > 0 ? selectedCount : ''} selected to Invite</>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => exportSelected(comparison ? chosen : undefined)}
                      disabled={selectedCount === 0 || exporting}
                      title={selectedCount === 0 ? 'Select candidates — or use Select all — to export' : undefined}
                      className="px-4 py-2 bg-white text-gray-900 text-sm font-medium rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      {exporting ? 'Exporting…' : `Export ${selectedCount > 0 ? selectedCount : ''} to Excel`}
                    </button>
                    </>}
                    <button
                      type="button"
                      onClick={rosterLoadFailed ? retryRosterLoad : runSearch}
                      disabled={rosterLoadFailed ? (busy || removingPrevious) : (!blobUrl || busy || removingPrevious || !rosterLoaded)}
                      className="text-sm text-gray-500 underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
                    >
                      {rosterLoadFailed ? 'Retry reviewer state' : 'Run another search'}
                    </button>
                  </div>}
                  {exportError && (
                    <p className="text-sm text-amber-700">Export failed: {exportError}</p>
                  )}
                  {!evaluation && <p className="text-xs text-gray-400">
                    Saved candidates join this request's pool and appear in the Invite tab once you invite and they accept. Excluded and already-surfaced candidates are skipped by the next search.
                  </p>}
                </>
              )}

              {rosterExcluded.length > 0 && (
                <details open={excludedOpen} onToggle={(e) => onExcludedToggle(e.currentTarget.open)} className="border border-gray-200 rounded-lg p-2">
                  <summary className="text-xs font-medium text-gray-500 cursor-pointer">
                    Excluded ({rosterExcluded.length}) — set aside for this request; not re-surfaced by a search. Use Reconsider to return one to the active list.
                  </summary>
                  <div className="space-y-2 mt-2">
                    {rosterExcluded.map((c) => (
                      <CandidateCard key={`exc-${candKey(c)}`} candidate={c} applicantListed={applicantListedFor(c)} readOnly onPromote={promoteCandidate} />
                    ))}
                  </div>
                </details>
              )}

              {rosterIneligible.length > 0 && (
                <details className="border border-red-200 bg-red-50 rounded-lg p-2">
                  <summary className="text-xs font-medium text-red-800 cursor-pointer">
                    Not eligible ({rosterIneligible.length}) — official institutional evidence reports these people are deceased
                  </summary>
                  <ul className="mt-2 space-y-1 text-xs text-red-800">
                    {rosterIneligible.map((candidate) => {
                      const evidence = candidate.eligibilityEvidence || candidate.contactEnrichment?.eligibilityEvidence;
                      return (
                        <li key={`ineligible-${candKey(candidate)}`}>
                          <span className="font-medium">{candidate.name}</span>
                          {evidence?.url && (
                            <>
                              {' · '}
                              <a href={evidence.url} target="_blank" rel="noopener noreferrer" className="underline">official source</a>
                            </>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </details>
              )}

              {rosterBlocked.length > 0 && (
                <details className="border border-amber-200 bg-amber-50 rounded-lg p-2">
                  <summary className="text-xs font-medium text-amber-900 cursor-pointer">
                    Cannot add to Invite ({rosterBlocked.length}) — applicant-excluded for this request
                  </summary>
                  <div className="space-y-2 mt-2">
                    {rosterBlocked.map((candidate) => (
                      <CandidateCard key={`blocked-${candKey(candidate)}`} candidate={candidate} applicantListed={applicantListedFor(candidate)} readOnly />
                    ))}
                  </div>
                </details>
              )}

              {unverifiedToShow.length > 0 && (
                <details className="border border-gray-200 rounded-lg p-2">
                  <summary className="text-xs font-medium text-gray-500 cursor-pointer">
                    Unverified suggestions ({unverifiedToShow.length}) — couldn't confirm these in the literature; not selectable until you confirm one
                  </summary>
                  <p className="text-xs text-gray-400 mt-1.5">
                    If you recognize one, use “Confirm identity” to confirm their
                    identity and correct the contact — that adds them to the candidate
                    list. Exclude sets one aside so searches stop suggesting the name.
                  </p>
                  <div className="space-y-2 mt-2">
                    {unverifiedToShow.map((c) => {
                      const canRescue = !c.hasInstitutionCOI
                        && (c.eligibilityStatus || c.contactEnrichment?.eligibilityStatus) !== 'deceased';
                      return <CandidateCard
                        key={`unv-${candKey(c)}`}
                        candidate={c}
                        applicantListed={applicantListedFor(c)}
                        readOnly
                        onExclude={excludeUnverifiedCandidate}
                        onConfirmIdentity={canRescue ? openIdentityConfirmation : undefined}
                        canManage={canManage}
                      />;
                    })}
                  </div>
                </details>
              )}
            </>
          )}
          {phase === 'results' && displayCandidates.length === 0 && (
            <button
              type="button"
              onClick={rosterLoadFailed ? retryRosterLoad : runSearch}
              disabled={rosterLoadFailed ? (busy || removingPrevious) : (!blobUrl || busy || removingPrevious || !rosterLoaded)}
              className="text-sm text-gray-500 underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed"
            >
              {rosterLoadFailed ? 'Retry reviewer state' : 'Run another search'}
            </button>
          )}
          <IdentityComparisonPanel comparison={identityComparison} />
          {(phase === 'saving' || promotionNotice) && (
            <div
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={`sticky bottom-3 z-20 flex items-center gap-2 rounded-lg border p-3 text-sm shadow-md ${
                phase === 'saving'
                  ? 'border-blue-200 bg-blue-50 text-blue-800'
                  : promotionNotice?.tone === 'success'
                    ? 'border-green-200 bg-green-50 text-green-800'
                    : promotionNotice?.tone === 'error'
                      ? 'border-red-200 bg-red-50 text-red-800'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              {phase === 'saving' && (
                <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full border-2 border-blue-300 border-t-blue-700 animate-spin" />
              )}
              <div>
                <p>
                  {phase === 'saving'
                    ? `Adding ${savingCount} reviewer${savingCount === 1 ? '' : 's'} to Invite…`
                    : promotionNotice?.message}
                </p>
                {phase === 'saving' && progress.length > 0 && (
                  <ul className="mt-1 space-y-0.5 text-xs text-blue-700">
                    {progress.map((message, index) => <li key={index}>{message}</li>)}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}


// A suggestion identifies the display row. Only a matching person may
// supply evidence or saved state, even when a cached card lacks an ID.
function comparisonGroups(comparison, candidates) {
  const { savedPool } = comparison;
  const links = new Map(comparison.candidates.map(c => [c.suggestionId.toLowerCase(), c]));
  const entries = candidates.map(candidate => {
    const id = candidate.suggestionId?.toLowerCase();
    const linked = links.get(id);
    if (!linked) return { candidate };
    links.delete(id);
    const known = candidate.applicantKnownReviewer?.potentialReviewerId;
    const person = candidate.potentialReviewerId || known;
    if (!person) return { candidate, unbound: linked, applicantOnly: !linked.savedOnly };
    if (known && known.toLowerCase() !== person.toLowerCase()) return { linked, changed: true };
    if (person.toLowerCase() !== linked.potentialReviewerId.toLowerCase()) {
      return { linked, changed: true };
    }
    return { candidate, linked };
  });
  for (const linked of links.values()) entries.push({ linked });
  const rows = entries.map(({ candidate, linked, changed, applicantOnly, unbound }) => {
    const current = linked || unbound;
    const record = current && savedPool.find(c => c.suggestionId?.toLowerCase() === current.suggestionId.toLowerCase());
    const conflict = record && record.potentialReviewerId?.toLowerCase() !== current.potentialReviewerId.toLowerCase();
    if (conflict && linked) changed = true;
    const snapshot = !changed && linked && comparison.rows.find(r => r.target.suggestionId === linked.suggestionId
      && r.target.reviewerId === linked.potentialReviewerId);
    const saved = !changed && !conflict && !!(snapshot?.evidence?.selected || record);
    const applicant = applicantOnly || (linked && !linked.savedOnly) || isApplicantOriginCandidate(candidate) || linked?.applicantRecommended;
    // `ready` classifies the row for the Needs review filter; `savable` decides
    // whether it gets a tick box and Save (advise-only: more rows than ready).
    const ready = !saved && candidate
      && (isCandidateSelectable(candidate) || getCandidateCardStatus(candidate).key === 'listed_by_applicant');
    const needsBinding = conflict || (unbound?.savedOnly && !saved);
    const savable = !changed && !saved && !needsBinding && candidate && isCandidateSavable(candidate);
    return { candidate: changed ? undefined : candidate, linked, changed, needsBinding, snapshot, saved, applicant, ready: !changed && ready, savable };
  });
  // Keep commands bound to one authoritative suggestion. A saved record
  // wins over a rediscovery, then the applicant route wins over search.
  const people = new Map();
  for (const row of rows) {
    const personId = row.linked?.potentialReviewerId || row.candidate?.potentialReviewerId
      || row.candidate?.applicantKnownReviewer?.potentialReviewerId;
    const id = !row.changed && !row.needsBinding && personId ? personId.toLowerCase() : row;
    const previous = people.get(id);
    if (!previous) {
      people.set(id, row);
      continue;
    }
    const primary = previous.saved !== row.saved ? (row.saved ? row : previous)
      : row.applicant && row.candidate ? row : previous.candidate ? previous : row;
    people.set(id, { ...primary, applicant: previous.applicant || row.applicant,
      sources: [...(previous.sources || [previous]), row] });
  }
  const all = [...people.values()];
  return { All: all, Applicant: all.filter(r => r.applicant), Search: all.filter(r => r.candidate && !r.applicant),
    Saved: all.filter(r => r.saved), 'Needs review': all.filter(r => !r.saved && (!r.ready || r.needsBinding)) };
}

function FindTable({ comparison, filters, filter, changeFilter, ...actions }) {

  return <>
    <div className="sticky top-0 z-10 flex flex-wrap gap-1 bg-white py-1" aria-label="Reviewer filters" role="group">
      {Object.entries(filters).map(([label, items]) => <button type="button" key={label} aria-pressed={filter === label}
        onClick={() => changeFilter(label)} className="rounded px-3 py-2 text-sm text-slate-700 aria-pressed:bg-slate-900 aria-pressed:text-white">
        {label} {items.length}</button>)}
    </div>
    <div className="overflow-x-auto">
      <table aria-label="Compare reviewers" className="block w-full text-left text-sm md:table">
        <thead className="hidden bg-slate-50 md:table-header-group"><tr>
          <th className="p-3">Reviewer</th>
          <th className="p-3 md:w-2/5">Why this reviewer</th>
          <th className="p-3 md:w-1/4">Contact</th>
          <th className="p-3">Shortlist</th>
        </tr></thead>
        <tbody className="block md:table-row-group">
          {filters[filter].map(row => <FindRow key={JSON.stringify([row.candidate && candKey(row.candidate),
            row.linked?.suggestionId, row.linked?.potentialReviewerId])} {...actions} {...row} comparison={comparison}/>)}
        </tbody>
      </table>
      {!filters[filter].length && <p className="p-3">No reviewers in this group.</p>}
    </div>
  </>;
}

// Legacy match reasons may also contain workflow notes and lookup errors.
function scientificReason(profile) {
  const reason = getCandidateReasonPresentation(profile);
  if (reason?.kind !== 'suggestion' || typeof reason.text !== 'string') return null;
  const text = splitReferredByReason(reason.text).rest.split(' [')[0].trim();
  if (/failed|unavailable|not available|could not|unable to|unconfirmed|mismatch|error|^referred by|^recommended by the applicant/i.test(text)) return null;
  const grounded = /assess|evaluat|reviews? |can judge|can address|can advise|research|expert|speciali|studies|investigat|method|published|experience|relevant|focuses|contribut|work on/i.test(text);
  if (!grounded || profile.aiFlaggedNotRelevant || profile.expertiseMismatch) return null;
  return text;
}

function findContact(profile, listed, unresolved, changed) {
  const enrichment = profile.contactEnrichment || {};
  const known = profile.applicantKnownReviewer;
  const manual = profile.manualContactFields?.includes('email');
  const ready = getCandidateEmailReadiness(profile);
  const conflict = profile.addressConflictPending || profile.conflictRecordUnavailable
    || enrichment.addressConflictPending || enrichment.conflictRecordUnavailable;
  if (changed || conflict || ready?.action === 'blocked' || getCandidatePromotionDecision(profile)?.decision === 'needs_record_repair') {
    return { label: changed ? 'Contact unavailable' : 'Check record', action: 'Resolve contact' };
  }
  const held = emailHoldMessage(profile);
  const applicant = listed?.email || profile.applicantListed?.email;
  if (held) return { label: 'Address withheld', action: 'Review contact' };
  if (unresolved) return {
    email: applicant, label: applicant ? 'Applicant supplied · unchecked' : 'Contact unconfirmed',
    action: 'Check identity',
  };
  const record = !manual && known?.status === 'known' && known.email;
  const email = record || profile.email || enrichment.email || applicant;
  if (!email) return { label: 'No email', action: 'Find or enter email' };
  const source = record ? known.emailSource : profile.emailSource || enrichment.emailSource;
  const verified = ready?.action === 'ready' && !profile.addressVerificationRequired && !enrichment.addressVerificationRequired
    && (record || profile.email || enrichment.email) === email;
  const origin = profile.contactOnlyVerification?.email === email ? 'Institutional page'
    : profile.addressTrustReceipt?.personConfirmed && profile.addressTrustReceipt.email === email ? 'Staff verification'
    : applicant === email && !verified ? 'Applicant supplied'
    : source ? emailSourceDisplayLabel(source) : 'Reviewer record';
  return { email, verified, label: verified ? '✓ Verified · ' + origin : origin + ' · unchecked', action: 'Review contact' };
}

function FindRow({ applicantListedFor, sources, candidate, linked, changed, needsBinding, applicant, ready, savable, saved, snapshot, comparison, renderCard, reloadFind,
  selected, toggle, saveSelected, canManage, busy, errors }) {
  const [open, setOpen] = useState(false);
  const shared = useRef(null);
  const person = candidate || linked.applicantKnownReviewer || linked;
  const name = (person.name || linked?.name || 'Reviewer').trim();
  const key = candidate && candKey(candidate);
  const status = candidate && getCandidateCardStatus(candidate);
  // Same rule as the full card: for an unresolved identity the retrieved
  // affiliation may be a namesake's, so show the record's or the listed one.
  const decision = candidate && getCandidatePromotionDecision(candidate);
  const institution = decision?.decision === 'needs_identity_confirmation'
    ? (candidate.applicantKnownReviewer?.affiliation || candidate.suggestedInstitution || linked?.affiliation || null)
    : (person.affiliation || person.suggestedInstitution || linked?.affiliation);
  const source = [...new Set((sources || [{ applicant, candidate, linked }]).map(item => {
    const referrer = item.candidate?.referredBy || item.linked?.referredBy;
    if (referrer) return 'Referred by ' + referrer;
    if (item.applicant) return 'Applicant suggestion';
    if (!item.candidate) return 'Saved reviewer';
    if (item.candidate.source === 'claude_suggestion') return 'Suggested by Claude';
    if (item.candidate.source === 'proposal_named') return 'Named in proposal';
    return provenanceLabelForCandidate(item.candidate);
  }))].join(' · ');
  const { renderScience } = comparison;
  const overlap = candidate?.coauthorCOIStrength || (candidate?.hasCoauthorCOI ? 'likely' : null);
  const unresolved = decision?.decision === 'needs_identity_confirmation' || candidate?.needsIdentification
    || candidate?.identityStatus === 'unresolved' || candidate?.verificationStatus === 'unresolved'
    || (!candidate && !linked?.savedOnly && linked?.applicantKnownReviewer?.status !== 'known');
  const profile = candidate || linked;
  // Preserve a proposed review question without attributing any work to a namesake.
  const rationale = changed || needsBinding ? null : scientificReason(profile);
  const question = unresolved && profile.source === 'claude_suggestion'
    && rationale?.match(/^(?:can )?(?:assess(?:es)?|evaluates?|reviews?) (whether|how|the) [^.!?]+[.?]?/i)?.[0];
  const reason = !unresolved ? rationale : question ? 'Suggested role (identity unconfirmed) · ' + question : null;
  const missingReason = candidate?.aiFlaggedNotRelevant || candidate?.expertiseMismatch ? 'Check scientific relevance.'
    : /fail|unavailable|not available/i.test(profile.reasoning || profile.generatedReasoning || '')
      ? 'Scientific explanation unavailable. Review the evidence.' : 'No scientific explanation available.';
  const summary = reason?.length > 225
    ? reason.match(/^.{24,224}?[.!?](?=\s|$)/)?.[0] || reason.slice(0, 222) + '…'
    : reason;
  const contact = findContact(profile, applicantListedFor(profile), unresolved, changed || needsBinding);
  const hasPapers = !unresolved && Array.isArray(candidate?.coauthorships)
    && candidate.coauthorships.some(co => Array.isArray(co.recentPapers) && co.recentPapers.some(p => /^https?:\/\//i.test(p.url)));
  const showStatus = status && !['ready', 'listed_by_applicant'].includes(status.key)
    && !(overlap && !candidate.hasInstitutionCOI && ['conflict', 'possible_conflict'].includes(status.key));
  return <>
    <tr className="block border-t align-top md:table-row">
      <th scope="row" className="block min-w-48 p-3 font-normal md:table-cell">
        <div className="flex items-start gap-2">
          {savable && canManage ? <input className="mt-1 w-4 shrink-0" type="checkbox" aria-label={'Select ' + name}
            checked={selected.has(key)} disabled={busy} onChange={() => toggle(key)}/> : <span className="w-4 shrink-0" aria-hidden="true"/>}
          <div>
            <button type="button" disabled={changed} aria-expanded={open} onClick={() => setOpen(!open)} className="text-left font-semibold text-blue-800 hover:underline">
              <span aria-hidden="true">{open ? '▾ ' : '▸ '}</span>{name}</button>
            <p>{institution}</p>
            <small className="text-slate-600">{source}</small>
            {overlap && <p className="text-amber-900">
              Possible coauthor overlap
              {unresolved ? ' · Identity unconfirmed' : hasPapers &&
                <button type="button" className="ml-2 underline" onClick={() => shared.current.showModal()}>View papers</button>}
            </p>}
            {hasPapers && overlap && <dialog ref={shared} aria-label="Shared publications"
              className="m-auto w-[min(34rem,94vw)] rounded-xl p-6 text-left text-slate-900 shadow-xl backdrop:bg-slate-900/30">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-semibold">Shared publications</h3>
                <button type="button" aria-label="Close shared publications" className="p-2 text-xl text-blue-800"
                  onClick={() => shared.current.close()}>×</button>
              </div>
              {candidate.coauthorships.map((co, index) => <div key={index}>
                {Array.isArray(co.recentPapers) && co.recentPapers.filter(p => /^https?:\/\//i.test(p.url)).map((p, i) =>
                  <div key={i} className="my-3">
                    <a href={p.url} target="_blank" rel="noopener noreferrer" aria-label={'Open paper ' + p.title}
                      className="text-blue-800 underline">{p.title || 'Publication'}</a>{p.year && ' · ' + p.year}
                    <p>{name} and {co.proposalAuthor}</p>
                  </div>)}
              </div>)}
              <p className="text-slate-600">Consider whether this work affects independence. Shared work alone does not prevent shortlisting.</p>
            </dialog>}
            {snapshot?.failed && snapshot.code !== 'roster_review_required' &&
              <p className="text-amber-900">Evidence unavailable</p>}
          </div>
        </div>
      </th>
      <td className="block px-3 py-2 text-slate-700 md:table-cell md:p-3">
        <strong className="block md:hidden">Why this reviewer</strong>
        {summary || <span className="text-slate-500">{unresolved ? 'Confirm identity to assess the research.' : missingReason}</span>}
      </td>
      <td className="block px-3 py-2 [overflow-wrap:anywhere] md:table-cell md:p-3">
        {contact.email && <div>{contact.email}</div>}
        <div className={contact.verified ? 'text-emerald-800' : 'text-slate-600'}>{contact.label}</div>
        {!changed && !needsBinding && !contact.verified && <button type="button" className="text-blue-800 underline"
          aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide details' : contact.action}</button>}
      </td>
      <td className="block p-3 md:table-cell">
        {changed || needsBinding ? <p>{changed ? 'Reviewer changed.' : 'Check reviewer identity.'}{' '}<button type="button" className="underline" onClick={reloadFind}>Reload Find</button></p> : saved ? <strong className="text-emerald-800">Saved</strong> : savable && canManage ?
          <button type="button" disabled={busy} onClick={() => saveSelected(new Set([key]))}
            className="rounded bg-blue-700 px-3 py-1.5 text-white disabled:opacity-50">Save to shortlist</button>
          : <button type="button" onClick={() => setOpen(true)} className={showStatus ? 'text-left text-amber-900 underline' : 'text-left text-blue-800 underline'}>
            {showStatus ? status.label : 'View details'}</button>}
        {showStatus && (savable || saved) && <p className="text-amber-900">{status.label}</p>}
        {key && errors?.[key] && <p role="alert" className="text-red-800">{errors[key]}</p>}
      </td>
    </tr>
    {open && <tr className="block md:table-row"><td className="block space-y-2 p-3 md:table-cell" colSpan={4}>
      {reason !== summary && <p>{reason}</p>}
      {candidate && renderCard(candidate)}
      {!canManage && <p>Ask a program director with edit access to correct this reviewer.</p>}
      {linked && !changed && !linked.noEvidence && renderScience(linked, true)}
      {!candidate && !changed && <p>{saved ? 'Review or edit this saved contact in Invite.' : 'Update applicant suggestions to check this reviewer.'}</p>}
    </td></tr>}
  </>;
}
