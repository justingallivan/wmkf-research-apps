/**
 * @jest-environment jsdom
 */
/**
 * A server handled entry (an engagement stage or a staff removal) outranks an
 * in-memory copy of the same suggestion: a cached applicant enrichment card
 * must not stay selectable beside its "Already handled" entry. An unanchored
 * namesake is a different card and stays.
 */
import { renderHook } from '@testing-library/react';
import useReviewerSearchProjection from '../../shared/components/reviewers/search/useReviewerSearchProjection';

const SID = 'AAAAAAAA-1111-2222-3333-444444444444';

function applicantCard(over = {}) {
  return {
    name: 'Removed Applicant',
    candidateKey: `suggestion:${SID.toLowerCase()}`,
    suggestionId: SID,
    isApplicantRecommended: true,
    enrichedProposalKey: 'proposal',
    provenance: { kind: 'applicant_suggested' },
    email: 'removed@example.edu',
    ...over,
  };
}

function project({ rosterHandled = [], recCandidates = [applicantCard()], candidates = [] } = {}) {
  return renderHook(() => useReviewerSearchProjection({
    proposalKey: 'proposal',
    recommended: [],
    rosterActive: [],
    recCandidates,
    candidates,
    rosterExcluded: [],
    rosterIneligible: [],
    rosterHandled,
    recHandled: [],
    unverified: [],
    sortMode: 'rank',
    terminalApplicantKeys: new Set(),
    engagedSavedIndex: null,
  })).result.current;
}

test('without a handled entry the cached applicant card is displayed', () => {
  const out = project();
  expect(out.displayCandidates.map((c) => c.name)).toEqual(['Removed Applicant']);
});

test('a staff_removed handled entry suppresses the cached card by exact anchor, case-insensitively', () => {
  const out = project({
    rosterHandled: [{ suggestionId: SID.toLowerCase(), candidateKey: `suggestion:${SID.toLowerCase()}`, name: 'Removed Applicant', stage: 'staff_removed' }],
  });
  expect(out.displayCandidates).toEqual([]);
  expect(out.selectableCandidates).toEqual([]);
  expect(out.handledReviewers.map((r) => r.stage)).toEqual(['staff_removed']);
});

test('an unanchored namesake from a fresh search stays', () => {
  const out = project({
    recCandidates: [],
    candidates: [{ name: 'Removed Applicant', candidateKey: 'candidate:namesake', email: 'other@example.org' }],
    rosterHandled: [{ suggestionId: SID, candidateKey: `suggestion:${SID}`, name: 'Removed Applicant', stage: 'staff_removed' }],
  });
  expect(out.displayCandidates.map((c) => c.candidateKey)).toEqual(['candidate:namesake']);
});
