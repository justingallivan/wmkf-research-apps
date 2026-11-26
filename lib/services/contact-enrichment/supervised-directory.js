// Sandbox staff rehearsal: only an existing, unambiguous, held search lead is eligible.
const { createHash } = require('node:crypto');
const { recoverContact } = require('./find-source-directed-contact');
const { findOwnedProfileEmail } = require('./find-profile-ownership');
const { findDirectoryEntry } = require('./find-directory-entry');
const { SerpContactService } = require('../serp-contact-service');
const { mayPersistIdentity } = require('../reviewer-identity-resolver');
const { safeFetchInstitutionPage } = require('../../utils/safe-fetch');

const providers = {
  async registry(domain, signal) {
    const url = new URL('https://api.ror.org/v2/organizations');
    url.searchParams.set('query.advanced', 'domains:"' + domain + '"');
    const r = await fetch(url, {signal, headers: process.env.ROR_CLIENT_ID ? {'Client-Id': process.env.ROR_CLIENT_ID} : {}});
    if (!r.ok) throw Object.assign(Error('Institution registry unavailable'), {status:r.status});
    return (await r.json()).items;
  },
  async search(query, signal) {
    if (!process.env.SERP_API_KEY) throw Error('Directory search unavailable');
    return SerpContactService.searchOrganicResults(query, process.env.SERP_API_KEY, {limit: 6, signal});
  },
  async page(url, domain, signal) {
    let page;
    try { page = await safeFetchInstitutionPage(url, {allowedDomain: domain, timeoutMs: 4000, signal}); }
    catch (err) {
      if (signal.aborted) throw err;
      return {ok:false, status:'fetch_failed', finalUrl:url, observedAt:new Date().toISOString(), hash:null};
    }
    return {...page, observedAt: new Date().toISOString(),
      hash: page.ok ? createHash('sha256').update(page.text).digest('hex') : null};
  }
};

function rehearsalInputDigest(row) {
  const ce = row.contactEnrichment || {};
  return createHash('sha256').update(JSON.stringify([row.candidateKey,row.name,row.suggestedInstitution,
    row.identityStatus,ce.identity?.status,ce.orcidInstitutionRor || null,ce.facultyPageUrl || null,
    row.findProfileReview?.reason,row.findProfileReview?.disposition,ce.contactLeads?.map(l =>
      [l.type,l.value,l.source,l.sourceUrl,l.rejectedReason])])).digest('hex');
}

async function verifyHeldDirectoryContact(candidate, sources = providers) {
  const start = performance.now();
  const contact = candidate.contactEnrichment || {};
  const leadList = (contact.contactLeads || []).filter(l => l.type === 'email');
  const addresses = new Set(leadList.map(l => l.value?.trim().toLowerCase()).filter(Boolean));
  const lead = leadList.find(l => l.rejectedReason === 'ownership_unconfirmed');
  const held = candidate.findProfileReview;
  if (candidate.rosterStatus !== 'active' || candidate.email || contact.email || !lead ||
      addresses.size !== 1 || held?.disposition !== 'staff_review' || held.reason !== 'search_ownership' ||
      candidate.needsIdentification || candidate.identityStatus !== 'verified' ||
      candidate.suggestionId || candidate.potentialReviewerId || candidate.serverIdentityDecisionReceipt ||
      candidate.addressTrustReceipt || candidate.addressChoice || candidate.existingReviewerId ||
      candidate.serverIdentityReviewReason || candidate.serverRepairReason || contact.dataverseContactEvidence?.reason ||
      candidate.applicantContactMismatch || !['serp_search','claude_search'].includes(lead.source) ||
      leadList.some(l => l.source === 'search_contested') ||
      contact.identity?.institutionMismatch || contact.priorAffiliation && contact.priorAffiliation === candidate.suggestedInstitution)
    return {status: 'held', elapsedMs: 0};
  const row = {candidate, institution: candidate.suggestedInstitution,
    contact: {...contact, email: lead.value, emailSource: lead.source, emailEvidence: {sourceUrl: lead.sourceUrl}}};
  const signal = AbortSignal.timeout(18000);
  const currentRor = mayPersistIdentity(contact.identity?.status) && contact.orcidInstitutionRor;
  const registryId = id => String(id).replace(/^https?:\/\/ror\.org\//i,'').replace(/\/$/,'').toLowerCase();
  const trustedSources = currentRor ? {...sources, registry: async (domain, sig) =>
    (await sources.registry(domain, sig)).filter(r => registryId(r.id) === registryId(currentRor))} : sources;
  const result = await recoverContact(row, {pages: [], action:'missing', profile:held.profile}, [], trustedSources, signal,
    (...args) => findOwnedProfileEmail(...args) || findDirectoryEntry(...args));
  const elapsedMs = Math.ceil(performance.now() - start);
  if (signal.aborted || elapsedMs > 18000) return {status:'timeout', elapsedMs};
  if (!result.profile || result.profile.email !== lead.value.trim().toLowerCase()) return {status:result.status, elapsedMs, failedStage:result.failedStage, httpStatus:result.httpStatus, errorCode:result.errorCode};
  return {status:'found', elapsedMs, email:result.profile.email, sourceUrl:result.profile.sourceUrl,
    ownershipProof:result.profile.ownershipProof};
}
module.exports = { verifyHeldDirectoryContact, rehearsalInputDigest };
