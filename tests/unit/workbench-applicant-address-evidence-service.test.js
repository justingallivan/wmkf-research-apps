jest.mock('../../lib/dataverse/adapters/reviewer-suggestion.js', () => ({
  __esModule: true,
  findApplicantRecommendedByRequest: jest.fn(),
}));

import * as reviewerSuggestionAdapter from '../../lib/dataverse/adapters/reviewer-suggestion.js';
import { getApplicantAddressEvidence } from '../../lib/services/workbench/applicant-address-evidence-service';
import { APPLICANT_DISPOSITION_MAP } from '../../shared/config/reviewerLifecycle';

const row = (id, extra = {}) => ({
  wmkf_appreviewersuggestionid: id,
  wmkf_applicantdisposition: APPLICANT_DISPOSITION_MAP.recommended,
  wmkf_reviewerfirstname: 'Jane',
  wmkf_reviewerlastname: 'Smith',
  wmkf_revieweremail: ' JSmith@chem.example.edu ',
  ...extra,
});

describe('getApplicantAddressEvidence', () => {
  test('looks up the address on the suggestion row and returns only what was found', async () => {
    reviewerSuggestionAdapter.findApplicantRecommendedByRequest.mockResolvedValue([
      row('AAA'),
      row('BBB', { wmkf_revieweremail: 'other@example.edu', wmkf_reviewerlastname: 'Other' }),
      row('CCC', { wmkf_revieweremail: 'down@example.edu' }),
      row('DDD', { wmkf_revieweremail: null }),
      row('FFF', { wmkf_revieweremail: 'single@example.edu' }),
      row('GGG', { wmkf_revieweremail: 'old@example.edu' }),
      row('EEE', { wmkf_reviewerfirstname: '' }),
    ]);
    const lookup = jest.fn(async ({ email }) => {
      if (email === 'jsmith@chem.example.edu') return { status: 'found', paperCount: 3, orMore: false, latestYear: new Date().getFullYear() - 1 };
      if (email === 'down@example.edu') return { status: 'unavailable' };
      // Below the hand-checked bar: one paper, or nothing recent.
      if (email === 'single@example.edu') return { status: 'found', paperCount: 1, orMore: false, latestYear: new Date().getFullYear() };
      if (email === 'old@example.edu') return { status: 'found', paperCount: 9, orMore: false, latestYear: 2015 };
      return { status: 'none' };
    });
    const body = await getApplicantAddressEvidence({ requestId: 'r' }, { lookup });
    expect(body).toEqual({
      success: true,
      evidence: { aaa: { email: 'jsmith@chem.example.edu', paperCount: 3, orMore: false, latestYear: new Date().getFullYear() - 1 } },
    });
    expect(lookup).toHaveBeenCalledTimes(5);
    expect(lookup).toHaveBeenCalledWith({ email: 'jsmith@chem.example.edu', firstName: 'Jane', lastName: 'Smith' }, expect.objectContaining({ signal: expect.anything() }));
  });

  test('does not look up a reviewer who has already responded, whose row may carry their own edits', async () => {
    reviewerSuggestionAdapter.findApplicantRecommendedByRequest.mockResolvedValue([
      row('AAA', { wmkf_responsetype: 100000000, wmkf_accepted: true, wmkf_invited: true, wmkf_selected: true }),
    ]);
    const lookup = jest.fn();
    const body = await getApplicantAddressEvidence({ requestId: 'r' }, { lookup });
    expect(body.evidence).toEqual({});
    expect(lookup).not.toHaveBeenCalled();
  });

  test('stops asking once the provider is unavailable and returns what it has', async () => {
    reviewerSuggestionAdapter.findApplicantRecommendedByRequest.mockResolvedValue(
      Array.from({ length: 12 }, (_, i) => row(`R${i}`, { wmkf_revieweremail: `r${i}@example.edu` })),
    );
    const lookup = jest.fn(async () => ({ status: 'unavailable' }));
    const body = await getApplicantAddressEvidence({ requestId: 'r' }, { lookup });
    expect(body).toEqual({ success: true, evidence: {} });
    // At most one call per worker, not one per reviewer.
    expect(lookup.mock.calls.length).toBeLessThanOrEqual(4);
  });
});
