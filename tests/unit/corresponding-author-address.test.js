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
      paper(1, 2026, [author('Smith', 'Jane', AFF), author('Lee', 'Robert', AFF)]),
      paper(2, 2024, [author('Smith', 'J', AFF)]),
    ]);
    const result = await findCorrespondingAuthorPapers(PERSON, { fetchImpl, now });
    expect(result).toEqual({ status: 'found', paperCount: 2, orMore: false, latestYear: 2026 });
    expect(decodeURIComponent(fetchImpl.mock.calls[0][0])).toContain('query="jsmith@chem.example.edu"');
  });

  test('an address copied onto a co-author\'s line is not evidence for the co-author', async () => {
    const fetchImpl = respond([paper(1, 2026, [author('Smith', 'Jane', AFF), author('Lee', 'Robert', AFF)])]);
    const result = await findCorrespondingAuthorPapers({ ...PERSON, firstName: 'Robert', lastName: 'Lee' }, { fetchImpl, now });
    expect(result).toEqual({ status: 'found', paperCount: 1, orMore: false, latestYear: 2026 });
    // The copy counts for Lee only because his own line carries it; a person
    // whose line does not carry the address gets nothing.
    const absent = respond([paper(1, 2026, [author('Smith', 'Jane', AFF), author('Lee', 'Robert', 'Department of Chemistry, Example University')])]);
    expect(await findCorrespondingAuthorPapers({ ...PERSON, firstName: 'Robert', lastName: 'Lee' }, { fetchImpl: absent, now }))
      .toEqual({ status: 'none' });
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
