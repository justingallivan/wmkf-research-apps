/** @jest-environment node */
jest.mock('../../lib/utils/safe-fetch.js', () => ({
  ...jest.requireActual('../../lib/utils/safe-fetch.js'),
  safeFetchInstitutionPage: jest.fn(),
}));
const { reviewFindMailbox, applyFindMailboxReview } = require('../../lib/services/contact-enrichment/find-mailbox');
const { OpenAlexService } = require('../../lib/services/openalex-service');
const { SerpContactService } = require('../../lib/services/serp-contact-service');
const { safeFetchInstitutionPage } = require('../../lib/utils/safe-fetch.js');
const { mergeEnrichment, isCandidateSelectable } = require('../../shared/components/reviewers/reviewer-search-logic');

const candidate = { name: 'Mary Smith', affiliation: 'Department of Medicine, Aster Hospital',
  suggestedInstitution: 'Mountain College', email: 'wrong@aster.example' };
function enrichment(source) {
  return { email: candidate.email, emailSource: source, emailIsRecent: true, emailPersistAllowed: true,
    identity: { status: 'unresolved' }, tierResults: { orcid: { institutionCorroborated: false } } };
}
afterEach(() => { jest.restoreAllMocks(); safeFetchInstitutionPage.mockReset(); });

test.each(['orcid', 'scholarly_multi'])('a contradictory %s result stays off the merged card', async source => {
  const ce = enrichment(source);
  await reviewFindMailbox(candidate, ce);
  expect(ce.email).toBeNull();
  expect(ce.emailPersistAllowed).toBe(false);
  expect(ce.contactLeads[0]).toMatchObject({ value: candidate.email, persistable: false });
  const [card] = mergeEnrichment([candidate], [{ name: candidate.name, contactEnrichment: ce }]);
  expect(card.email).toBeNull();
  expect(isCandidateSelectable(card)).toBe(false);
});
test('uses the suggested institution to fetch a corroborating profile and keeps the result for staff review', async () => {
  const ce = enrichment('scholarly_multi');
  jest.spyOn(OpenAlexService, 'searchInstitutions').mockResolvedValue([{ displayName: 'Mountain College', domain: 'mountain.edu' }]);
  jest.spyOn(SerpContactService, 'searchOrganicResults').mockResolvedValue([
    { link: 'https://other.example/namesake' }, { link: 'https://mountain.edu/people/smith' },
  ]);
  safeFetchInstitutionPage.mockResolvedValue({ ok: true, text: '<h1>Mary Smith</h1>Email mary.smith@mountain.edu' });
  await reviewFindMailbox(candidate, ce, { useSerpSearch: true, credentials: { serpApiKey: 'test' } });
  expect(OpenAlexService.searchInstitutions).toHaveBeenCalledWith('Mountain College', expect.anything());
  expect(safeFetchInstitutionPage).toHaveBeenCalledTimes(1);
  expect(ce.tierResults.find_mailbox.profile.email).toBe('mary.smith@mountain.edu');
  expect(ce.email).toBeNull();
});
test('applicant lane and institution-corroborated ORCID retain existing behavior', async () => {
  const ce = enrichment('orcid');
  await reviewFindMailbox({ ...candidate, isApplicantRecommended: true }, ce);
  expect(ce.email).toBe(candidate.email);
  ce.identity.status = 'confirmed';
  ce.tierResults.orcid.institutionCorroborated = true;
  await reviewFindMailbox(candidate, ce);
  expect(ce.email).toBe(candidate.email);
  expect(ce.tierResults.find_mailbox).toBeUndefined();
});

test.each([[false, 'mq7@mountain.edu'], [true, undefined]])('directory whitespace is normalized and ambiguous adjacent mailboxes stay held (adjacent=%s)', async (adjacent, expectedEmail) => {
  const ce = enrichment('orcid');
  jest.spyOn(OpenAlexService, 'searchInstitutions').mockResolvedValue([{ displayName: 'Mountain College', domain: 'mountain.edu' }]);
  jest.spyOn(SerpContactService, 'searchOrganicResults').mockResolvedValue([{ link: 'https://mountain.edu/staff' }]);
  safeFetchInstitutionPage.mockResolvedValue({ ok: true, text:
    '<h3>Mary Smith</h3>' + ' '.repeat(300) + '<p>Email: mq7@mountain.edu</p>' + (adjacent ? '<h3>Jane Jones</h3><p>Email: jj5@mountain.edu</p>' : '') });
  await reviewFindMailbox(candidate, ce, { useSerpSearch: true, credentials: { serpApiKey: 'test' } });
  expect(ce.tierResults.find_mailbox.previousEmail).toBe(candidate.email);
  expect(ce.tierResults.find_mailbox.profile?.email).toBe(expectedEmail);
  expect(ce.emailPersistAllowed).toBe(false);
});

test('probable person identity cannot clear an institution-uncorroborated ORCID mailbox', async () => {
  const ce = enrichment('orcid');
  ce.identity.status = 'probable';
  await reviewFindMailbox(candidate, ce);
  const [card] = mergeEnrichment([candidate], [{ ...candidate, contactEnrichment: ce }]);
  expect(card.email).toBeNull();
  expect(isCandidateSelectable(card)).toBe(false);
});

test.each([
  ['serp_search', 'Mary.Smith@mountain.edu', 'mary.smith@mountain.edu', true],
  ['search_contested', 'coordinator@mountain.edu', 'mary.smith@mountain.edu', false],
  ['claude_search', 'press@mountain.edu', undefined, false],
])('checks ownership of a %s primary even with confirmed reviewer identity', async (source, email, expected, retained) => {
  const ce = { ...enrichment(source), email, identity: { status: 'confirmed' }, emailPersistAllowed: false };
  const reviewer = { ...candidate, email, hasCoauthorCOI: true };
  jest.spyOn(OpenAlexService, 'searchInstitutions').mockResolvedValue([{ displayName: 'Mountain College', domain: 'mountain.edu' }]);
  jest.spyOn(SerpContactService, 'searchOrganicResults').mockResolvedValue([{ link: 'https://mountain.edu/mary' }]);
  const text = expected ? '<h1>Mary Smith</h1>Email mary.smith@mountain.edu' :
    '<h1>Mary Smith</h1>Media inquiries: press@mountain.edu';
  safeFetchInstitutionPage.mockResolvedValue({ ok: true, text });
  await reviewFindMailbox(reviewer, ce, { useSerpSearch: true, credentials: { serpApiKey: 'test' } });
  if (retained) {
    expect(ce.tierResults.find_primary_ownership.email).toBe(expected);
    expect(ce.tierResults.find_mailbox).toBeUndefined();
  } else {
    expect(ce.tierResults.find_mailbox.previousEmail).toBeUndefined();
    expect(ce.tierResults.find_mailbox.profile?.email).toBe(expected);
  }
  expect(ce.emailPersistAllowed).toBe(false);
  const [card] = mergeEnrichment([reviewer], [{ ...reviewer, contactEnrichment: ce }]);
  expect(card.hasCoauthorCOI).toBe(true);
  expect(card.email).toBe(retained ? email : null);
});

test.each([
  ['search_contested', false, 'm.smith@mountain.edu', 'contested_hold', false],
  ['serp_search', true, null, 'identity_conflict', false],
  ['serp_search', false, null, 'staff_review', true],
])('ownership disposition persists through projection (%s, conflict=%s)', (source, conflict, alternate, disposition, visible) => {
  const { collectContactLeads } = require('../../lib/services/contact-enrichment/email-adjudication');
  const { pruneCandidateForRoster } = require('../../shared/utils/reviewer-roster-projection');
  const email = 'm.smith@mountain.edu';
  const reviewer = { ...candidate, email, institutionMismatch: conflict, expertiseMismatch: conflict, hasCoauthorCOI: true };
  const ce = { ...enrichment(source), email };
  // A rejected search tier will try to re-add the same address under a different source.
  ce.tierResults.claude_search = { rejectedEmail: email.toUpperCase(), emailRejectedReason: 'name_mismatch' };
  applyFindMailboxReview(reviewer, ce, { reason: 'search_ownership', previousEmail: email,
    profile: alternate ? { email: alternate, sourceUrl: 'https://mountain.edu/smith' } : null });
  collectContactLeads(ce);
  expect(ce.tierResults.find_mailbox.disposition).toBe(disposition);
  expect(ce.tierResults.find_mailbox.profile).toBeFalsy();
  const [card] = mergeEnrichment([reviewer], [{ ...reviewer, contactEnrichment: ce }]);
  const stored = pruneCandidateForRoster(card);
  expect(stored.email).toBeNull();
  expect(stored.contactEnrichment.email).toBeNull();
  expect(stored.contactEnrichment.emailPersistAllowed).toBe(false);
  expect(stored.contactEnrichment.contactLeads.some(l => l.value.toLowerCase() === email)).toBe(visible);
  if (visible) expect(stored.contactEnrichment.contactLeads[0]).toMatchObject({
    value: email, rejectedReason: 'ownership_unconfirmed', persistable: false,
  });
  expect(card.hasCoauthorCOI).toBe(true);
  expect(isCandidateSelectable(card)).toBe(false);
});

describe('contact ownership on a current institution page', () => {
  const { findOwnedProfileEmail, applyOwnedFindProfile } = require('../../lib/services/contact-enrichment/find-profile-ownership');
  const { getCandidateEmailReadiness } = require('../../shared/components/reviewers/reviewer-search-logic');
  const reviewer = { name: 'Mary Smith', hasCoauthorCOI: true };
  const url = 'https://mountain.edu/faculty/mary-smith';
  const check = (html, email) => findOwnedProfileEmail(reviewer, html, url, 'mountain.edu', email);

  test('a named faculty profile can clear contact while the coauthor hold survives merge', () => {
    const profile = check('<h1>Mary Smith</h1><p>Email: msmith@mountain.edu</p>');
    const ce = { tierResults: {} };
    expect(applyOwnedFindProfile(reviewer, ce, {profile})).toBe(true);
    const [card] = mergeEnrichment([reviewer], [{ ...reviewer, contactEnrichment: ce }]);
    expect(getCandidateEmailReadiness(card).action).toBe('ready');
    expect(card.hasCoauthorCOI).toBe(true);
    expect(isCandidateSelectable(card)).toBe(false);
    expect(applyOwnedFindProfile(reviewer, { ...ce, addressConflictPending: true }, {profile})).toBe(false);
  });

  test.each([
    '<h1>Mary Smith lab</h1><h2>Mike Smith</h2>Email msmith@mountain.edu',
    '<h3>Mary Smith</h3> ms1@mountain.edu <h3>Mary Smith</h3> ms2@mountain.edu',
    '<h3>Mary Smith</h3> helpdesk@mountain.edu',
    '<h1>Mary Smith</h1><a href="mailto:other@mountain.edu">mary.smith@mountain.edu</a>',
    '<h1>Mary Smith</h1>Mary Smith left Mountain College for Sunshine University in 2021. Email: mary.smith@mountain.edu',
  ])('ambiguous, shared, stale and conflicting page evidence abstain', html => {
    expect(check(html)).toBeNull();
  });

  test('a previously unconfirmed search address can be corroborated by the encoded directory mailbox', async () => {
    const email = 'msmith@mountain.edu';
    const key = 0x32;
    const encoded = Buffer.from([key, ...Array.from(email, c => c.charCodeAt(0) ^ key)]).toString('hex');
    const ce = {email, emailSource:'serp_search', tierResults:{}};
    jest.spyOn(OpenAlexService, 'searchInstitutions').mockResolvedValue([{displayName:'Mountain College', domain:'mountain.edu'}]);
    jest.spyOn(SerpContactService, 'searchOrganicResults').mockResolvedValue([{link:url}]);
    safeFetchInstitutionPage.mockResolvedValue({ok:true, text:'<h1>Mary Smith</h1>Email: <span data-cfemail="'+encoded+'">protected</span>'});
    await reviewFindMailbox({...reviewer, suggestedInstitution:'Mountain College'}, ce, {useSerpSearch:true, credentials:{serpApiKey:'test'}});
    expect(ce).toMatchObject({email, emailSource:'institution_page', emailPersistAllowed:true});
  });
});

test.each([
  ['staff_review', ['current@school.edu'], true],
  ['staff_review', ['current@school.edu', 'other@school.edu'], false],
  ['contested_hold', ['current@school.edu'], false],
])('renders the saved address only for the resolved lead set (%s, %j)', (disposition, addresses, resolved) => {
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const Review = require('../../shared/components/reviewers/FindMailboxReview').default;
  const markup = renderToStaticMarkup(React.createElement(Review, {
    name: 'Ordinary Find Reviewer', institution: 'School', verifiedEmail: 'current@school.edu',
    review: { reason: 'search_ownership', disposition },
    leads: addresses.map(value => ({ type: 'email', value })),
  }));
  expect(markup.includes('Staff verified')).toBe(resolved);
  expect(markup.includes('Verify the reviewer')).toBe(!resolved);
});
