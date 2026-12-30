const { findCorrespondingAuthorPapers } = require('../../lib/services/contact-enrichment/corresponding-author-address');

const AFF = 'Department of Chemistry, Example University. Correspondence: jsmith@chem.example.edu';
const author = (lastName, firstName, affiliation) => ({
  lastName, firstName, authorAffiliationDetailsList: { authorAffiliation: affiliation ? [{ affiliation }] : [] },
});
const paper = (pmid, pubYear, authors) => ({ pmid: String(pmid), title: `Paper ${pmid}`, pubYear: String(pubYear), authorList: { author: authors } });
const respond = (results, hitCount = results.length) => jest.fn(async () => ({
  ok: true, json: async () => ({ hitCount, resultList: { result: results } }),
}));
const PERSON = { email: 'JSmith@chem.example.edu', firstName: 'Jane', lastName: 'Smith' };
const now = new Date('2026-12-29T12:00:00Z');

describe('findCorrespondingAuthorPapers', () => {
  test('searches for the exact address and counts papers where it sits on the person\'s own line', async () => {
    const fetchImpl = respond([
      paper(1, 2026, [author('Smith', 'Jane', AFF), author('Lee', 'Robert', 'Department of Chemistry, Example University')]),
      paper(2, 2024, [author('Smith', 'J', AFF)]),
    ]);
    const result = await findCorrespondingAuthorPapers(PERSON, { fetchImpl, now });
    expect(result).toEqual({ status: 'found', paperCount: 2, orMore: false, latestYear: 2026 });
    expect(decodeURIComponent(fetchImpl.mock.calls[0][0])).toContain('query="jsmith@chem.example.edu"');
  });

  test('a paper where another author\'s line also carries the address counts for nobody', async () => {
    // Europe PMC copies an affiliation line, address included, onto co-authors
    // in the same department. The record cannot say whose address it is.
    const fetchImpl = respond([paper(1, 2026, [author('Smith', 'Jane', AFF), author('Lee', 'Robert', AFF)])]);
    expect(await findCorrespondingAuthorPapers({ ...PERSON, firstName: 'Robert', lastName: 'Lee' }, { fetchImpl, now }))
      .toEqual({ status: 'none' });
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl, now })).toEqual({ status: 'none' });
  });

  test('two authors with the same surname and initial both carrying the address is ambiguous and counts for nobody', async () => {
    const fetchImpl = respond([paper(1, 2026, [author('Smith', 'Jane', AFF), author('Smith', 'John', AFF)])]);
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl, now })).toEqual({ status: 'none' });
  });

  test('one paper returned twice under overlapping identifiers counts once', async () => {
    const first = { ...paper(1, 2026, [author('Smith', 'Jane', AFF)]), doi: '10.1/x' };
    const second = { title: 'Paper 1', pubYear: '2026', doi: '10.1/X', authorList: { author: [author('Smith', 'Jane', AFF)] } };
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl: respond([first, second]), now }))
      .toEqual({ status: 'found', paperCount: 1, orMore: false, latestYear: 2026 });
  });

  test('a different surname or first initial at the same address does not match', async () => {
    const fetchImpl = respond([paper(1, 2026, [author('Smithson', 'Jane', AFF), author('Smith', 'Karl', AFF)])]);
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl, now })).toEqual({ status: 'none' });
  });

  test('a longer address ending in the same characters does not match', async () => {
    const fetchImpl = respond([paper(1, 2026, [author('Smith', 'Jane', 'Example University. ajsmith@chem.example.edu')])]);
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl, now })).toEqual({ status: 'none' });
  });

  test('a longer record is reported as a floor and a next-year issue date is capped', async () => {
    const fetchImpl = respond([paper(1, 2027, [author('Smith', 'Jane', AFF)]), paper(2, 2025, [author('Smith', 'Jane', AFF)])], 60);
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl, now }))
      .toEqual({ status: 'found', paperCount: 2, orMore: true, latestYear: 2026 });
  });

  test('a provider failure is unavailable, never none', async () => {
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl: jest.fn(async () => ({ ok: false, status: 429 })), now }))
      .toEqual({ status: 'unavailable' });
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl: jest.fn(async () => { throw new Error('timeout'); }), now }))
      .toEqual({ status: 'unavailable' });
    expect(await findCorrespondingAuthorPapers(PERSON, { fetchImpl: jest.fn(async () => ({ ok: true, json: async () => ({}) })), now }))
      .toEqual({ status: 'unavailable' });
  });

  test('no lookup without a usable address and both names', async () => {
    const fetchImpl = respond([]);
    expect(await findCorrespondingAuthorPapers({ ...PERSON, email: 'not an address' }, { fetchImpl, now })).toEqual({ status: 'none' });
    expect(await findCorrespondingAuthorPapers({ ...PERSON, firstName: '' }, { fetchImpl, now })).toEqual({ status: 'none' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
