const {verifyHeldDirectoryContact, rehearsalInputDigest} = require('../../lib/services/contact-enrichment/supervised-directory');
const {pruneCandidateForRoster} = require('../../shared/utils/reviewer-roster-projection');
const email = 'jane.smith@school.edu';
const url = 'https://school.edu/people/jane-smith';
const candidate = {name:'Jane Smith', identityStatus:'verified', rosterStatus:'active', candidateKey:'candidate:jane',
  suggestedInstitution:'School University', findProfileReview:{reason:'search_ownership', disposition:'staff_review'},
  contactEnrichment:{ contactLeads:[{type:'email', value:email, source:'serp_search',sourceUrl:url,rejectedReason:'ownership_unconfirmed'}]}};
const providers = {registry:jest.fn(async()=>[{status:'active',id:'https://ror.org/01',names:[{value:'School University'}],links:[{type:'website',value:'https://school.edu'}]}]),
  page:jest.fn(async()=>({ok:true,text:'<h1>Jane Smith</h1>Jane Smith Email: <a href="mailto:'+email+'">'+email+'</a>',finalUrl:url})),
  search:jest.fn(async()=>[])};
beforeEach(()=>jest.clearAllMocks());
test('uses live institutional proof while preserving relationship holds', async()=>{
  const row = {...candidate,hasCoauthorCOI:true};
  const before = JSON.stringify(row);
  expect(await verifyHeldDirectoryContact(row,providers)).toMatchObject({status:'found',email,sourceUrl:url});
  expect(JSON.stringify(row)).toBe(before);
});
test.each([{suggestionId:'linked'}, {addressTrustReceipt:{personConfirmed:true}}, {addressChoice:{decision:'use_crm'}},
  {serverRepairReason:'unresolved'}, {identityStatus:'unresolved'}, {hasInstitutionCOI:true,rosterStatus:'excluded'},
  {serverIdentityReviewReason:'name_conflict'}, {addressConflictPending:true}])('preserves held or existing decisions %o', async flags=>{
  expect((await verifyHeldDirectoryContact({...candidate,...flags},providers)).status).not.toBe('found');
  expect(providers.page).not.toHaveBeenCalled();
});
test('retains the bounded review through both projections and binds the lead to its fixture',()=>{
  const projected=pruneCandidateForRoster(candidate);
  expect(pruneCandidateForRoster(projected).findProfileReview).toEqual(projected.findProfileReview);
  expect(rehearsalInputDigest({...candidate,name:'Changed'})).not.toBe(rehearsalInputDigest(candidate));
});
