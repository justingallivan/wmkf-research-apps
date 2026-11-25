/** @jest-environment node */
const { findDeceasedEvidence } = require('../../lib/services/contact-enrichment/find-deceased');
const candidate = { name: 'Dr. Maria A. Cruz', suggestedInstitution: 'Lake University' };
const record = {
  link: 'https://www.nasonline.org/directory-entry/maria-a-cruz/',
  acf: { member_directory_first_name: 'Maria', member_directory_middle_name: 'A.',
    member_directory_last_name: 'Cruz', member_directory_primary_institution: 'Lake University',
    member_directory_deceased_date: '20231017' },
};
const opts = () => ({ useSerpSearch: true, credentials: { serpApiKey: 'test' },
  academy: jest.fn(async () => [record]), registry: jest.fn(async () => []),
  search: jest.fn(), fetchPage: jest.fn() });

test('independent academy death date and exact institution work without a prior identity or mailbox', async () => {
  const o = opts();
  expect(await findDeceasedEvidence(candidate, o)).toMatchObject({ status: 'deceased', evidence: { url: record.link } });
  expect(o.search).not.toHaveBeenCalled();
});

test.each([
  { member_directory_middle_name: 'B.' },
  { member_directory_primary_institution: 'Lakeside University' },
  { member_directory_deceased_date: '' },
  { member_directory_deceased_date: '20230231' },
  { member_directory_deceased_date: '20991017' },
])('withholds a hard decision on a mismatched or undated academy record', async change => {
  const o = opts();
  o.academy.mockResolvedValue([{ ...record, acf: { ...record.acf, ...change } }]);
  expect(await findDeceasedEvidence(candidate, o)).toBeNull();
});

test.each([
  ['https://lake.edu/memorial/obituary-maria-cruz', 'Maria A. Cruz, who passed away in 2023.', true],
  ['https://lake.edu/memorial/obituary-john-cruz', 'Maria A. Cruz, who passed away in 2023.', false],
  ['https://lake.edu/memorial/obituary-maria-cruz', 'Maria Cruz remembers John Adams, who passed away in 2023.', false],
  ['https://lake.edu.fake.example/obituary-maria-cruz', 'Maria A. Cruz, who passed away in 2023.', false],
])('partner memorial requires an independently registered university, named backlink and death statement', async (link, bio, expected) => {
  const o = opts();
  o.academy.mockResolvedValue([]);
  o.registry.mockImplementation(async params => params.query ? [{ status: 'active', names: [{ value: 'Lake University' }], domains: ['lake.edu'] }]
    : [{ status: 'active', types: ['education'], domains: ['example.edu'] }]);
  o.search.mockResolvedValue([{ title: 'In deep mourning', link: 'https://dept.example.edu/memorial', snippet: 'Obituary for Maria Cruz' }]);
  o.fetchPage.mockResolvedValue({ ok: true, text: '<title>In deep mourning</title><p>' + bio + '</p><a href="' + link + '">Employer memorial</a>' });
  const out = await findDeceasedEvidence(candidate, o);
  expect(out?.status === 'deceased').toBe(expected);
});
