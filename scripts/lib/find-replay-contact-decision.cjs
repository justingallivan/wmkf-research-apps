const {
  getCandidateEmailReadiness,
  mergeEnrichment
} = require('../../shared/components/reviewers/reviewer-search-logic');
function project(candidate, contact) {
  const [c] = mergeEnrichment([candidate], [{
    ...candidate,
    contactEnrichment: contact
  }]);
  return {
    primary: c.email || null,
    action: getCandidateEmailReadiness(c).action,
    holds: Object.fromEntries(['manualContactFields', 'addressChoice', 'addressTrustReceipt', 'needsIdentification', 'verificationStatus', 'identityStatus', 'eligibilityStatus', 'hasCoauthorCOI', 'hasInstitutionCOI', 'institutionCOIDetails', 'addressConflictPending', 'addressVerificationRequired', 'conflictRecordUnavailable'].map(k => [k, c[k] ?? null]))
  };
}
module.exports = { project };
