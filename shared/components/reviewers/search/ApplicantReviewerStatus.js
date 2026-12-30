/**
 * Ownership: view module: renders applicant status; controller owns state/lifecycle and operation hooks own commands.
 */
import { isApplicantListedAddress } from '../../../../lib/utils/reviewer-invite';
import { useContext } from 'react';
import { FindComparisonContext } from '../FindScience';
import { Card } from '../../Layout';
import { Spinner } from './SearchPrimitives';
import { reviewerSuggestionCandidateKey } from '../../../../lib/utils/reviewer-candidate-key';
import { reviewerEngagementProjection } from '../../../utils/reviewer-engagement';
import { addressEvidenceFor, correspondingAuthorNote } from '../address-evidence';

// Plain words for the stored address's standing; never the internal code.
const ADDRESS_NOTES = { ready: 'checked', quick_check: 'not checked', research_only: 'search lead, not checked', blocked: 'address conflict' };
function addressNote(row, known, addressEvidenceBySuggestion) {
  if (!known?.email) return '';
  if (known.emailReadiness?.action === 'quick_check'
    && isApplicantListedAddress({ email: known.email, source: known.emailSource, applicantListedEmail: row?.applicantListed?.email })) {
    const note = correspondingAuthorNote(
      addressEvidenceFor(addressEvidenceBySuggestion, row?.suggestionId, row?.applicantListed?.email),
    );
    return note ? ` · listed by the applicant. ${note}` : ' · listed by the applicant, not independently checked';
  }
  const note = ADDRESS_NOTES[known.emailReadiness?.action];
  return note ? ` · ${note}` : '';
}

export default function ApplicantReviewerStatus({
  pilot = false, handledReviewers = [],
  addressEvidenceBySuggestion = null,
  proposalLoading = false,
  canManage,
  terminalApplicantKeys,
  unavailableFactoryReviewers = [],
  busy,
  factoryPromotion,
  promoteFactoryReviewer,
  ingestLoading,
  recPhase,
  ingestError,
  onRetryIngestion,
  recommended,
  recommendedFailed,
  staffRemoved = [],
  slotsPopulated,
  applicantRowsReadFailed = false,
  knownLookupFailed = [],
  blobUrl,
  headingRef,
  recCount,
  recProgress,
  recVerifiedCount,
  recIdentityReviewCount,
  enrichRecommended,
  proposalKey,
  recError,
}) {
  // Only collapse exact suggestion matches. Keep unanchored names and errors visible.
  const listed = new Set(handledReviewers.map(r => r.suggestionId).filter(Boolean));
  const comparison = useContext(FindComparisonContext);
  const remaining = recommended.filter(row => !listed.has(row.suggestionId)
    && !(row.applicantKnownReviewer?.status === 'known' && comparison?.candidates.includes(row)));
  if (comparison && recPhase === 'done' && !remaining.length && !ingestLoading && !ingestError && !recError
    && !recommendedFailed.length && !applicantRowsReadFailed && !knownLookupFailed.length && !staffRemoved.length && recCount > 0) {
    return <button type="button" onClick={() => enrichRecommended()} disabled={busy || !blobUrl || !proposalKey}
      className="text-sm text-blue-800 underline disabled:opacity-50">Update applicant suggestions</button>;
  }
  return (
    <Card hover={false}>
      <div className="flex items-center justify-between mb-2">
        <p ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="scroll-mt-24 font-medium text-gray-900">
          {headingRef ? 'Applicant suggestions' : 'Applicant-referred reviewers'}
        </p>
        {(ingestLoading || recPhase === 'running') && <Spinner />}
      </div>

      {ingestError ? (
        <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
          Couldn't ingest applicant reviewers: {ingestError}{' '}
          <button type="button" onClick={onRetryIngestion} className="underline font-medium">Retry</button>
        </div>
      ) : ingestLoading ? (
        !proposalLoading && <p className="text-sm text-gray-500">{headingRef ? 'Loading applicant suggestions…' : "Materializing the applicant's recommended reviewers…"}</p>
      ) : (recommended.length === 0 && recommendedFailed.length === 0 && knownLookupFailed.length === 0
          && slotsPopulated === 0 && !applicantRowsReadFailed) ? (
        <p className="text-sm text-gray-600">The applicant did not list any recommended reviewers for this request.</p>
      ) : (recommended.length === 0 && recommendedFailed.length === 0 && knownLookupFailed.length === 0
          && staffRemoved.length === 0 && (slotsPopulated === null || applicantRowsReadFailed)) ? (
        <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
          Couldn't confirm the applicant's recommended reviewers.{' '}
          <button type="button" onClick={onRetryIngestion} className="underline font-medium">Retry</button>
        </div>
      ) : (
        <div className="space-y-3">
          {staffRemoved.length > 0 && (
            <p className="text-sm text-gray-600">
              The applicant named {staffRemoved.map((r) => r.name || 'a reviewer').join(', ')}, whom staff removed.
              {' '}{staffRemoved.length === 1 ? 'That reviewer is' : 'They are'} under Removed in Invite Reviewers.
            </p>
          )}
          {recommendedFailed.length > 0 && (
            <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
              {recommendedFailed.length} of {slotsPopulated ?? (recommended.length + recommendedFailed.length)}{' '}
              applicant-recommended reviewer{recommendedFailed.length === 1 ? '' : 's'} failed to ingest
              {recommendedFailed.some((f) => f.name) && (
                <> ({recommendedFailed.map((f) => f.name).filter(Boolean).join(', ')})</>
              )}
              . They are <span className="font-medium">not</span> saved as candidates.{' '}
              <button type="button" onClick={onRetryIngestion} className="underline font-medium">Retry</button>
            </div>
          )}
          {applicantRowsReadFailed && (
            <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
              Some applicant-recommended reviewers could not be loaded.{' '}
              <button type="button" onClick={onRetryIngestion} className="underline font-medium">Retry</button>
            </div>
          )}
          {knownLookupFailed.length > 0 && (
            <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">
              {knownLookupFailed.length} materialized reviewer record{knownLookupFailed.length === 1 ? '' : 's'} could not be safely hydrated from Dataverse.{' '}
              <button type="button" onClick={onRetryIngestion} className="underline font-medium">Retry</button>
            </div>
          )}
          {recommended.length > remaining.length && <p className="text-sm text-gray-600">
            {remaining.length ? 'Other applicant suggestions are listed above.' : 'All applicant suggestions are listed above.'}
          </p>}
          {remaining.length > 0 && (
            <ul className="space-y-2">
              {remaining.map((row) => {
                const known = row.applicantKnownReviewer;
                const factory = row.factoryTestReviewer === true;
                const key = reviewerSuggestionCandidateKey(row.suggestionId);
                const terminal = terminalApplicantKeys?.has(key)
                  || unavailableFactoryReviewers.some((candidate) => candidate.candidateKey === key);
                const outcome = factoryPromotion?.suggestionId === row.suggestionId ? factoryPromotion : null;
                const handled = reviewerEngagementProjection(row).handled || outcome?.saved;
                return (
                  <li key={row.suggestionId || row.potentialReviewerId} className="p-2 border border-gray-200 rounded text-xs text-gray-700">
                    <div className="font-medium">{known?.name || row.name || 'Applicant-recommended reviewer'}</div>
                    {factory && <div className="font-medium">Factory test reviewer · immutable test identity</div>}
                    {factory && handled && <div>{headingRef ? 'Already on this proposal' : 'Already added to Invite'}</div>}
                    {factory && terminal && !handled && <div>Unavailable in Find; check the current reviewer list.</div>}
                    {factory && !handled && !terminal && canManage && (
                      <button type="button" disabled={busy || known?.status !== 'known' || !known.email}
                        onClick={() => promoteFactoryReviewer(row.suggestionId)}
                        className="mt-2 px-3 py-1.5 border border-gray-300 rounded hover:bg-gray-50 disabled:opacity-40">
                        {outcome?.pending ? 'Adding…' : 'Add Factory reviewer to Invite'}
                      </button>
                    )}
                    {outcome?.error && <div role="alert" className="text-amber-700">{outcome.error}</div>}
                    {outcome?.warning && <div role="status" className="text-amber-700">{outcome.warning}</div>}
                    {known?.status === 'known' ? (
                      <>
                        <div className="text-emerald-700">✓ Existing linked reviewer record</div>
                        {known.affiliation && <div>{known.affiliation}</div>}
                        {known.orcid && <div>ORCID {known.orcid}</div>}
                        <div>
                          {known.email || 'No stored email'}
                          {addressNote(row, known, addressEvidenceBySuggestion)}
                        </div>
                      </>
                    ) : (
                      <div className="text-amber-700">
                        Existing linked record needs repair ({known?.code || 'person_unavailable'}).
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          {recPhase === 'idle' && !blobUrl && !proposalLoading && recCount > 0 && (
            <p className="text-sm text-gray-500">
              {recCount} applicant-referred reviewer{recCount === 1 ? '' : 's'} ingested — waiting for the proposal to load before verifying.
            </p>
          )}
          {recPhase === 'running' && (
            <div className="space-y-2">
              <p className="text-sm text-gray-600">Verifying applicant-referred reviewers — this can take a minute or two, please keep this tab open.</p>
              <ul className="text-xs text-gray-500 space-y-0.5">
                {recProgress.map((m, i) => <li key={i}>{m}</li>)}
              </ul>
            </div>
          )}
          {recPhase === 'done' && (
            <div className="space-y-2">
              <p className="text-sm text-gray-600">
                {recVerifiedCount === 0 && recIdentityReviewCount === 0
                  ? (pilot ? 'No applicant-referred reviewers to display.' : 'No applicant-referred reviewers could be verified.')
                  : <>
                      {recVerifiedCount > 0
                        ? `${recVerifiedCount} applicant-referred reviewer${recVerifiedCount === 1 ? '' : 's'} ${pilot ? 'listed above — check identity before relying on publications' : 'verified — see the Applicant-referred section above'}`
                        : 'No reviewers added to the Applicant-referred section'}
                      {recIdentityReviewCount > 0 && <>; {recIdentityReviewCount} could not be confirmed — see the Identity review section</>}.
                    </>}
              </p>
              {recCount > 0 && (
                <button
                  type="button"
                  onClick={() => enrichRecommended()}
                  disabled={!blobUrl || !proposalKey}
                  className="px-3 py-1.5 border border-gray-300 text-gray-700 text-sm rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Update applicant suggestions
                </button>
              )}
            </div>
          )}
          {recPhase === 'error' && (
            <div className="space-y-2">
              <div className="p-3 bg-amber-50 text-amber-700 rounded-lg text-sm">{recError}</div>
              <button
                type="button"
                onClick={() => enrichRecommended()}
                disabled={!blobUrl || !proposalKey}
                className="px-3 py-1.5 border border-gray-300 text-gray-700 text-sm rounded-lg hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Try again
              </button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
