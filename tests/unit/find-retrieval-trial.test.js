/** @jest-environment node */
const {
  recoverContact
} = require('../../scripts/lib/find-retrieval-trial.cjs');
const page = 'https://faculty.birch.edu/people/mary-smith';
const row = {
  name: 'Mary Smith',
  institution: 'Birch University School of Medicine',
  candidate: {
    name: 'Mary Smith',
    suggestedInstitution: 'Birch University School of Medicine',
    hasCoauthorCOI: true
  },
  contact: {
    email: 'mary.smith@birch.edu',
    emailSource: 'serp_search',
    emailEvidence: {
      sourceUrl: page
    },
    tierResults: {}
  }
};
const baseline = {
  action: 'missing',
  pages: []
};
function fixtures() {
  return {
    registry: jest.fn(async () => [{
      id: 'https://ror.org/test',
      status: 'active',
      names: [{
        value: 'Birch University'
      }],
      links: [{
        type: 'website',
        value: 'https://www.birch.edu'
      }]
    }]),
    page: jest.fn(async () => ({
      ok: true,
      status: 200,
      text: '<h1>Mary Smith</h1>Email mary.smith@birch.edu',
      finalUrl: page
    })),
    search: jest.fn(async () => [])
  };
}
test('reaches the attached page using an independently matched parent organization', async () => {
  const providers = fixtures(),
    before = JSON.stringify(row);
  const result = await recoverContact(row, baseline, [], providers, new AbortController().signal);
  expect(result.profile.email).toBe('mary.smith@birch.edu');
  expect(result.pages[0]).toMatchObject({
    url: page,
    domain: 'birch.edu',
    record: 'https://ror.org/test'
  });
  expect(providers.search).not.toHaveBeenCalled();
  expect(JSON.stringify(row)).toBe(before);
});
test('a new employer needs independent support for this reviewer', async () => {
  const r = {
    ...row,
    institution: 'Old Institute',
    candidate: {
      ...row.candidate,
      suggestedInstitution: 'Old Institute'
    }
  };
  const providers = fixtures();
  expect((await recoverContact(r, baseline, [], providers, new AbortController().signal)).profile).toBeUndefined();
  expect(providers.page).not.toHaveBeenCalled();
  const moved = {
    ...r,
    contact: {
      ...r.contact,
      identity: {
        status: 'confirmed'
      },
      tierResults: {
        orcid: {
          affiliations: [{
            current: true,
            organization: 'Birch University'
          }]
        }
      }
    }
  };
  expect((await recoverContact(moved, baseline, [], providers, new AbortController().signal)).profile.email).toBe('mary.smith@birch.edu');
});
test('a contested address, explicit identity flag or conflicting alternative stays held', async () => {
  for (const [r, b] of [[{
    ...row,
    contact: {
      ...row.contact,
      emailSource: 'search_contested'
    }
  }, baseline], [{
    ...row,
    candidate: {
      ...row.candidate,
      institutionMismatch: true
    }
  }, baseline], [row, {
    ...baseline,
    profile: {
      email: 'alias@birch.edu'
    }
  }]]) {
    const providers = fixtures();
    expect((await recoverContact(r, b, [], providers, new AbortController().signal)).profile).toBeUndefined();
    expect(providers.page).not.toHaveBeenCalled();
  }
});
test('a matching old-employer domain cannot override a confirmed current ORCID employment', async () => {
  const r = {...row, contact:{...row.contact,identity:{status:'confirmed'},tierResults:{orcid:{affiliations:[
    {current:true,organization:'New Institute'}, {current:false,organization:'Birch University'}
  ]}}}};
  const providers=fixtures();
  const record={domain:'birch.edu',homepageUrl:'https://birch.edu',openAlexId:'I1',displayName:'Birch University'};
  const result=await recoverContact(r,baseline,[record],providers,new AbortController().signal);
  expect(result.profile).toBeUndefined();
  expect(providers.page).not.toHaveBeenCalled();
});
test('provider interruption and staff records keep the previous decision',async()=>{
  const providers=fixtures();
  for(const [r,b] of [[row,{...baseline,status:'lookup_incomplete'}],
    [{...row,candidate:{...row.candidate,manualContactFields:['email']}},baseline]]) {
    expect((await recoverContact(r,b,[],providers,new AbortController().signal)).profile).toBeUndefined();
  }
  expect(providers.search).not.toHaveBeenCalled();
});
