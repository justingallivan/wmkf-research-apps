/** Prepared J27+ Basic fixtures. Pure, manifest-bound opt-in; never inferred on resume. */
import crypto from 'node:crypto';
export const PREPARED_FIXTURE_CONTRACT = 'j27-reviewer-fixture/v1';
export const PREPARED_REQUIRED_DOCUMENTS = Object.freeze(['reviewerProposal']);
export function isPreparedCycle(code) {
  return typeof code === 'string' && /^[JD]\d{2}$/.test(code) && Number(code.slice(1)) >= 27;
}
/** The Request Status digest the ledger keeps (free text is never a receipt value). Same as the status setter's. */
export function requestStatusSha256(value) {
  return crypto.createHash('sha256').update(String(value ?? '')).digest('hex');
}
export function hasPreparedFixtureContract(manifest) {
  return manifest?.values?.preparedFixture === PREPARED_FIXTURE_CONTRACT;
}
export function assertPreparedFixtureContract(manifest, run) {
  const hash = crypto.createHash('sha256').update(JSON.stringify(manifest?.createBody)).digest('hex');
  const body = manifest?.createBody;
  if (!hasPreparedFixtureContract(manifest) || manifest.targetEnvironment !== 'production'
      || manifest.recipe !== 'basic' || !isPreparedCycle(manifest.values.cycleCode)
      || !manifest.values.grantCycleId || body?.wmkf_readyforreview !== false
      || Object.hasOwn(body, 'akoya_requeststatus') || hash !== manifest.createBodySha256
      || run.createBodySha256 !== hash || run.recipe !== 'basic' || run.destinationEnvironment !== 'production'
      || run.status !== 'ready' || run.destinationRequestId?.toLowerCase() !== manifest.values.requestId?.toLowerCase()
      || run.runId?.toLowerCase() !== manifest.values.runId?.toLowerCase()) {
    throw new Error('This is not a completed, manifest-bound prepared reviewer fixture.');
  }
  assertPreparedPackage(manifest.bundle);
}
// A reviewer copy is either the source's own, or (current copy policy, owner
// 2026-12-03) built by the clone from exactly one narrative and one
// bibliography (bundle-file-copy.js planBuiltReviewerProposal), since real J27
// requests get theirs only at Recommended.
function hasReviewerCopy(docs) {
  const count = (kind) => docs.filter(d => d.kind === kind).length;
  return count('reviewerProposal') === 1
    || (count('reviewerProposal') === 0 && count('proposalNarrative') === 1 && count('proposalBibliography') === 1);
}
export function assertPreparedPackage(bundle) {
  const docs = bundle?.documents;
  if (!Array.isArray(docs) || !hasReviewerCopy(docs)
      || typeof bundle?.abstract !== 'string' || !bundle.abstract.trim()) {
    throw Object.assign(new Error('Prepared fixture requires an applicant abstract and a reviewer proposal, or a narrative and bibliography to build one from.'), { code: 'factory_prepared_package_incomplete' });
  }
}
