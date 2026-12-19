const mockQueryAccounts = jest.fn(async () => ({ records: [] }));
jest.mock('../../lib/dataverse/adapters/account', () => ({ queryAccounts: (...a) => mockQueryAccounts(...a) }));

import {
  getSiteVisitLogistics,
  getSiteVisitLogisticsSnapshot,
  SITE_VISIT_LOGISTICS_DEPENDENCIES,
  saveSiteVisitLogistics,
} from '../../lib/services/site-visit/logistics-service';
import {
  REQUEST_DOCUMENT_ARTIFACT_TYPE,
  REQUEST_DOCUMENT_LIFECYCLE_STATE,
  REQUEST_DOCUMENT_OPERATION_STATUS,
} from '../../shared/config/requestDocument';
import { SITE_VISIT_FORMAT } from '../../shared/config/siteVisit';
import {
  presentationTranscriptGenerationKey, staffDiscussionTranscriptGenerationKey, staffDiscussionSummaryBindingFingerprint, transcriptSummaryBindingFingerprint,
} from '../../lib/services/post-presentation-materials/presentation-transcript-binding';
import { createHash } from 'node:crypto';
import { PARTY_NAVIGATION_PROPERTY } from '../../lib/dataverse/adapters/site-visit';
import { TRIAGE_STATUS } from '../../shared/config/triageStatus';
import { DynamicsService } from '../../lib/services/dynamics-service';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const ACTIVITY_ID = '22222222-2222-4222-8222-222222222222';
const ACTOR_ID = '33333333-3333-4333-8333-333333333333';
const PARTY_ID = '44444444-4444-4444-8444-444444444444';

test('adapter exposes the exact Site Visit ActivityParty navigation used by service projections', () => {
  expect(PARTY_NAVIGATION_PROPERTY).toBe('wmkf_SiteVisit_activity_parties');
});

const refs = {
  version: 1,
  organizer: { kind: 'staff', profileId: 7 },
  requiredAttendees: [{ kind: 'roster', rosterId: 12 }],
  optionalAttendees: [{ kind: 'manual', name: 'Guest', email: 'guest@example.org' }],
};

function savedRow(overrides = {}) {
  return {
    activityid: ACTIVITY_ID,
    _etag: 'W/"10"',
    _regardingobjectid_value: REQUEST_ID,
    subject: 'Site Visit',
    description: 'Discussion',
    scheduledstart: '2026-09-15T14:00:00.000Z',
    scheduledend: '2026-09-15T16:00:00.000Z',
    wmkf_visitformat: SITE_VISIT_FORMAT.HYBRID,
    wmkf_ianatimezone: 'America/Chicago',
    wmkf_locationorlink: 'Conference room / Teams',
    wmkf_attendeerefsjson: JSON.stringify(refs),
    wmkf_SiteVisit_activity_parties: [{ activitypartyid: PARTY_ID }],
    modifiedon: '2026-08-24T12:00:00Z',
    ...overrides,
  };
}

function dependencies(overrides = {}) {
  const directory = {
    staff: [{
      kind: 'staff', profileId: 7, name: 'Organizer', email: 'organizer@wmkeck.org',
      systemUserId: ACTOR_ID,
    }],
    external: [{
      kind: 'roster', rosterId: 12, name: 'Board Member', email: 'board@example.org',
    }],
  };
  return {
    schemaReady: jest.fn(() => true),
    getRequestIdentity: jest.fn(async () => ({
      akoya_requestid: REQUEST_ID, akoya_requestnum: '1003222', akoya_title: 'Quantum dots for imaging',
      _akoya_applicantid_value_formatted: 'Example University',
      wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
      _wmkf_grantprogram_value_formatted: 'Research Program',
    })),
    getRequest: jest.fn(async () => ({
      akoya_requestid: REQUEST_ID,
      akoya_requeststatus: 'Phase II Pending',
      wmkf_triagestatus: null,
      wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
    })),
    getArtifactStatus: jest.fn(async () => ({
      currentArtifact: {
        artifactId: '55555555-5555-4555-8555-555555555555',
        lifecycleState: REQUEST_DOCUMENT_LIFECYCLE_STATE.REVIEW,
      },
    })),
    findDocumentsByRequest: jest.fn(async () => ({ records: [] })),
    findActiveByRequest: jest.fn(async () => ({ records: [] })),
    resolveApplicantContacts: jest.fn(async () => ({ pi: { name: 'Franklin Cat', email: 'franklin@example.edu' }, liaison: { name: 'Franklin Cat', email: 'franklin@example.edu' } })),
    getSiteVisitById: jest.fn(async () => savedRow()),
    createSiteVisit: jest.fn(async () => ({ activityid: ACTIVITY_ID })),
    updateSiteVisit: jest.fn(async () => undefined),
    replaceSiteVisitWithParties: jest.fn(async () => ({ ok: true })),
    getRecipientDirectory: jest.fn(async () => directory),
    resolveRecipientRefs: jest.fn(async (inputRefs) => inputRefs.map((ref) => {
      if (ref.kind === 'staff') return directory.staff[0];
      if (ref.kind === 'roster') return directory.external[0];
      return { ...ref, systemUserId: null };
    })),
    ...overrides,
  };
}

const input = {
  requestId: REQUEST_ID,
  subject: 'Site Visit',
  description: 'Discussion',
  startLocal: '2026-09-15T09:00',
  endLocal: '2026-09-15T11:00',
  timeZone: 'America/Chicago',
  format: SITE_VISIT_FORMAT.HYBRID,
  locationOrLink: 'Conference room / Teams',
  organizer: refs.organizer,
  requiredAttendees: refs.requiredAttendees,
  optionalAttendees: refs.optionalAttendees,
};

test('creates one request-bound Site Visit with resolved ActivityParty roles', async () => {
  const deps = dependencies();
  const result = await saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps);

  expect(result.siteVisit.activityId).toBe(ACTIVITY_ID);
  expect(deps.createSiteVisit).toHaveBeenCalledWith(
    expect.objectContaining({
      subject: 'Site Visit',
      scheduledstart: '2026-09-15T14:00:00.000Z',
      scheduledend: '2026-09-15T16:00:00.000Z',
      wmkf_attendeerefsjson: JSON.stringify(refs),
      'regardingobjectid_akoya_request_wmkf_sitevisit@odata.bind': `/akoya_requests(${REQUEST_ID})`,
    }),
    expect.arrayContaining([
      expect.objectContaining({ participationtypemask: 7, systemUserId: ACTOR_ID }),
      expect.objectContaining({ participationtypemask: 5, addressused: 'board@example.org' }),
      expect.objectContaining({ participationtypemask: 6, addressused: 'guest@example.org' }),
    ]),
    { actingUserSystemId: ACTOR_ID },
  );
});

test('PATCHes the exact active activity when attendee identities are unchanged', async () => {
  const current = savedRow();
  const deps = dependencies({ findActiveByRequest: jest.fn(async () => ({ records: [current] })) });
  await saveSiteVisitLogistics({
    ...input,
    activityId: ACTIVITY_ID,
    etag: 'W/"10"',
  }, { actingUserSystemId: ACTOR_ID }, deps);

  expect(deps.createSiteVisit).not.toHaveBeenCalled();
  expect(deps.updateSiteVisit).toHaveBeenCalledWith(
    ACTIVITY_ID,
    'W/"10"',
    expect.objectContaining({ subject: 'Site Visit' }),
    { actingUserSystemId: ACTOR_ID },
  );
  expect(deps.replaceSiteVisitWithParties).not.toHaveBeenCalled();
});

test('atomically replaces the same activity ID when attendee identities change', async () => {
  const current = savedRow();
  const deps = dependencies({ findActiveByRequest: jest.fn(async () => ({ records: [current] })) });
  await saveSiteVisitLogistics({
    ...input,
    activityId: ACTIVITY_ID,
    etag: 'W/"10"',
    optionalAttendees: [],
  }, { actingUserSystemId: ACTOR_ID }, deps);

  expect(deps.updateSiteVisit).not.toHaveBeenCalled();
  expect(deps.replaceSiteVisitWithParties).toHaveBeenCalledWith(expect.objectContaining({
    activityId: ACTIVITY_ID,
    etag: 'W/"10"',
    payload: expect.objectContaining({
      'regardingobjectid_akoya_request_wmkf_sitevisit@odata.bind': `/akoya_requests(${REQUEST_ID})`,
    }),
    actingUserSystemId: ACTOR_ID,
  }));
});

test('fails closed on duplicate active activities and stale ETags', async () => {
  await expect(getSiteVisitLogistics({ requestId: REQUEST_ID }, dependencies({
    findActiveByRequest: jest.fn(async () => ({ records: [savedRow(), savedRow({ activityid: ACTOR_ID })] })),
  }))).rejects.toMatchObject({ code: 'site_visit_duplicate_active' });

  await expect(saveSiteVisitLogistics({
    ...input,
    activityId: ACTIVITY_ID,
    etag: 'W/"9"',
  }, { actingUserSystemId: ACTOR_ID }, dependencies({
    findActiveByRequest: jest.fn(async () => ({ records: [savedRow()] })),
  }))).rejects.toMatchObject({ code: 'site_visit_write_conflict' });
});

test('returns only eligible ready non-superseded material links for the request', async () => {
  const eligible = {
    wmkf_requestdocumentid: '66666666-6666-4666-8666-666666666666',
    _wmkf_request_value: REQUEST_ID,
    wmkf_artifacttype: REQUEST_DOCUMENT_ARTIFACT_TYPE.APPLICANT_SLIDES,
    wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.READY,
    wmkf_lifecyclestate: REQUEST_DOCUMENT_LIFECYCLE_STATE.REVIEW,
    wmkf_filename: 'slides.pdf',
    wmkf_sharepointweburl: 'https://example.sharepoint.com/slides.pdf',
  };
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID, includeApplicantAttendees: true }, dependencies({
    findActiveByRequest: jest.fn(async () => ({ records: [savedRow()] })),
    findDocumentsByRequest: jest.fn(async () => ({ records: [
      eligible,
      { ...eligible, wmkf_requestdocumentid: ACTOR_ID, wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.FAILED },
      { ...eligible, wmkf_requestdocumentid: PARTY_ID, _wmkf_request_value: ACTOR_ID },
    ] })),
  }));

  expect(result.materials).toEqual([expect.objectContaining({
    artifactId: eligible.wmkf_requestdocumentid,
    filename: 'slides.pdf',
  })]);
  expect(result.siteVisit.startLocal).toBe('2026-09-15T09:00');
  expect(result.applicantAttendees).toEqual([{ kind: 'manual', name: 'Franklin Cat', email: 'franklin@example.edu' }]);
  expect(result.applicantAttendeesUnavailable).toBe(false);
});

describe('staff feed binds the transcript derivatives to the current boundary', () => {
  const REVISION = '33333333-3333-4333-8333-3333333333bb';
  const VISIT = '22222222-2222-4222-8222-2222222222bb';
  const PRODUCER = 'meeting-tracker-post-presentation';
  const file = (role) => ({ siteId: 'site', driveId: 'drive', itemId: `item-${role}`, versionId: 'v1', eTag: 'e1',
    sha256: 'a'.repeat(64), size: 10, filename: `t.${role}`,
    contentType: { txt: 'text/plain; charset=utf-8', vtt: 'text/vtt; charset=utf-8', source: 'application/json' }[role] });
  const transcript = (endMs) => {
    const manifest = { schemaVersion: 4, requestId: REQUEST_ID, siteVisitActivityId: VISIT, revisionId: REVISION,
      operationId: REVISION, sourceRevisionId: null, formatterVersion: '4',
      files: { txt: file('txt'), vtt: file('vtt'), source: file('source') },
      presentationEnd: { endMs, confirmedBy: 5, confirmedAt: '2026-10-05T18:00:00.000Z' } };
    const txt = manifest.files.txt;
    return { wmkf_requestdocumentid: '11111111-aaaa-4aaa-8aaa-000000000001', _wmkf_request_value: REQUEST_ID,
      wmkf_artifacttype: REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT, wmkf_producer: PRODUCER,
      wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.READY, wmkf_lifecyclestate: REQUEST_DOCUMENT_LIFECYCLE_STATE.DRAFT,
      wmkf_transcriptbundlejson: JSON.stringify(manifest), wmkf_slotversion: 3, createdon: '2026-10-05T10:00:00Z',
      wmkf_sharepointsiteid: txt.siteId, wmkf_sharepointdriveid: txt.driveId, wmkf_sharepointitemid: txt.itemId,
      wmkf_sharepointversionid: txt.versionId, wmkf_sharepointetag: txt.eTag, wmkf_filename: txt.filename,
      wmkf_contenthash: txt.sha256, wmkf_contenttype: txt.contentType, wmkf_filesize: txt.size,
      wmkf_sharepointweburl: 'https://example.sharepoint.com/transcript.txt' };
  };
  const derivative = (id, artifactType, keyFn, endMs) => ({ wmkf_requestdocumentid: id, _wmkf_request_value: REQUEST_ID,
    wmkf_artifacttype: artifactType, wmkf_producer: PRODUCER,
    wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.READY, wmkf_lifecyclestate: REQUEST_DOCUMENT_LIFECYCLE_STATE.DRAFT,
    wmkf_generationkey: keyFn({ requestId: REQUEST_ID, sourceRevisionId: REVISION, presentationEndMs: endMs }),
    wmkf_sharepointdriveid: 'drive', wmkf_sharepointitemid: `item-${id}`, wmkf_filename: `${id}.txt`,
    wmkf_sharepointweburl: `https://example.sharepoint.com/${id}.txt`, wmkf_slotversion: 2, createdon: '2026-10-05T11:00:00Z' });
  const PRES_30 = '66666666-6666-4666-8666-666666666667';
  const DISC_30 = '66666666-6666-4666-8666-666666666668';
  const PRES_40 = '66666666-6666-4666-8666-666666666669';
  const feed = async (records) => getSiteVisitLogistics({ requestId: REQUEST_ID }, dependencies({
    findDocumentsByRequest: jest.fn(async () => ({ records })),
    presentationSchemaReady: () => true, presentationRequestAllowed: () => true,
  }));
  const ids = (list) => list.map((item) => item.artifactId).sort();

  test('both halves bound to the current boundary are shown, with the full transcript', async () => {
    const result = await feed([transcript(1_800_000),
      derivative(PRES_30, REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT, presentationTranscriptGenerationKey, 1_800_000),
      derivative(DISC_30, REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_TRANSCRIPT, staffDiscussionTranscriptGenerationKey, 1_800_000)]);
    expect(ids(result.presentationMaterials)).toEqual(ids([{ artifactId: '11111111-aaaa-4aaa-8aaa-000000000001' }, { artifactId: PRES_30 }, { artifactId: DISC_30 }]));
    expect(result.presentationMaterials.find((m) => m.artifactId === DISC_30)).toMatchObject({ artifactTypeLabel: 'Staff Discussion Transcript' });
    expect(ids(result.materials)).toEqual(ids(result.presentationMaterials));
  });

  test('boundary moved to 40 min, presentation regenerated, discussion write failed: the old 30 min discussion is hidden (Codex finding)', async () => {
    const result = await feed([transcript(2_400_000),
      derivative(PRES_30, REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT, presentationTranscriptGenerationKey, 1_800_000),
      derivative(DISC_30, REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_TRANSCRIPT, staffDiscussionTranscriptGenerationKey, 1_800_000),
      { ...derivative(PRES_40, REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT, presentationTranscriptGenerationKey, 2_400_000), wmkf_slotversion: 3 }]);
    const shown = [...ids(result.presentationMaterials), ...ids(result.materials)];
    expect(shown).toContain(PRES_40);
    expect(shown).not.toContain(DISC_30);
    expect(shown).not.toContain(PRES_30);
    expect(shown).toContain('11111111-aaaa-4aaa-8aaa-000000000001');
  });

  test('without bundle metadata (readiness off) both derivatives are hidden and the full transcript stays', async () => {
    const bare = { ...transcript(1_800_000), wmkf_transcriptbundlejson: undefined };
    const result = await feed([bare,
      derivative(PRES_30, REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT, presentationTranscriptGenerationKey, 1_800_000),
      derivative(DISC_30, REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_TRANSCRIPT, staffDiscussionTranscriptGenerationKey, 1_800_000)]);
    expect(ids(result.presentationMaterials)).toEqual(['11111111-aaaa-4aaa-8aaa-000000000001']);
  });

  describe('inline presentation summary', () => {
    const SUMMARY_ID = '66666666-6666-4666-8666-66666666666a';
    const TEXT = 'What was presented\nQuantum dots.';
    const BYTES = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(`${TEXT}\n`, 'utf8')]);
    const summary = (endMs, extra = {}) => ({ ...derivative(SUMMARY_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT_SUMMARY, () => 'unique', endMs),
      wmkf_inputfingerprint: transcriptSummaryBindingFingerprint({ requestId: REQUEST_ID, sourceRevisionId: REVISION, presentationEndMs: endMs }),
      wmkf_contenthash: createHash('sha256').update(BYTES).digest('hex'), createdon: '2026-10-05T15:00:00Z', ...extra });
    const summaryFeed = (records, { include = true, download = async () => ({ buffer: BYTES }), slidesChanged = async () => false } = {}) => {
      const downloadFile = jest.fn(download);
      const summarySlidesChanged = jest.fn(slidesChanged);
      return getSiteVisitLogistics({ requestId: REQUEST_ID, includePresentationSummaryText: include }, dependencies({
        findDocumentsByRequest: jest.fn(async () => ({ records })),
        presentationSchemaReady: () => true, presentationRequestAllowed: () => true, downloadFile, summarySlidesChanged,
      })).then((result) => ({ result, downloadFile, summarySlidesChanged }));
    };

    test('a bound summary is returned with its text, BOM stripped', async () => {
      const { result, downloadFile } = await summaryFeed([transcript(1_800_000), summary(1_800_000)]);
      expect(result.presentationSummary).toEqual({ text: TEXT, stale: false, publishedAt: '2026-10-05T15:00:00Z', slidesChanged: false });
      expect(downloadFile).toHaveBeenCalledWith('drive', `item-${SUMMARY_ID}`, { maxBytes: 256 * 1024 });
    });

    test('staff are told when the applicant slides changed after the summary; a failed check never breaks the feed (staff replacement plan §3.5)', async () => {
      const records = [transcript(1_800_000), summary(1_800_000)];
      const changed = await summaryFeed(records, { slidesChanged: async () => true });
      expect(changed.result.presentationSummary.slidesChanged).toBe(true);
      expect(changed.summarySlidesChanged).toHaveBeenCalledWith({ requestId: REQUEST_ID, rows: records, publishedArtifactId: SUMMARY_ID });
      const unknown = await summaryFeed(records, { slidesChanged: async () => null });
      expect(unknown.result.presentationSummary.slidesChanged).toBe(false);
      const broken = await summaryFeed(records, { slidesChanged: async () => { throw new Error('db down'); } });
      expect(broken.result.presentationSummary).toMatchObject({ text: TEXT, slidesChanged: false });
    });

    test('a summary from another boundary is still shown to staff, marked stale', async () => {
      const { result } = await summaryFeed([transcript(2_400_000), summary(1_800_000)]);
      expect(result.presentationSummary).toMatchObject({ text: TEXT, stale: true });
    });

    test('bytes that do not match the pinned hash, or a failed read, leave only the link', async () => {
      const replaced = await summaryFeed([transcript(1_800_000), summary(1_800_000)], { download: async () => ({ buffer: Buffer.from('other') }) });
      expect(replaced.result.presentationSummary).toMatchObject({ text: null, stale: false });
      const failed = await summaryFeed([transcript(1_800_000), summary(1_800_000)], { download: async () => { throw new Error('graph'); } });
      expect(failed.result.presentationSummary).toMatchObject({ text: null });
    });

    test('a published staff discussion summary is returned separately, never as the presentation summary (paired summaries plan D8)', async () => {
      const DISCUSSION_SUMMARY_ID = '66666666-6666-4666-8666-66666666666b';
      const discussionSummary = { ...derivative(DISCUSSION_SUMMARY_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_SUMMARY, () => 'unique-d', 1_800_000),
        wmkf_inputfingerprint: staffDiscussionSummaryBindingFingerprint({ requestId: REQUEST_ID, sourceRevisionId: REVISION, presentationEndMs: 1_800_000 }),
        wmkf_contenthash: createHash('sha256').update(BYTES).digest('hex'), createdon: '2026-10-06T15:00:00Z' };
      const { result, summarySlidesChanged } = await summaryFeed([transcript(1_800_000), discussionSummary]);
      expect(result.discussionSummary).toEqual({ text: TEXT, stale: false, publishedAt: '2026-10-06T15:00:00Z', slidesChanged: false });
      expect(result.presentationSummary).toBeNull();
      expect(summarySlidesChanged).not.toHaveBeenCalled();
      const both = await summaryFeed([transcript(1_800_000), summary(1_800_000), discussionSummary]);
      expect(both.result.presentationSummary).toMatchObject({ text: TEXT, publishedAt: '2026-10-05T15:00:00Z' });
      expect(both.result.discussionSummary).toMatchObject({ text: TEXT, publishedAt: '2026-10-06T15:00:00Z' });
    });

    test('nothing is read unless the caller asks, and null without a summary row', async () => {
      const off = await summaryFeed([transcript(1_800_000), summary(1_800_000)], { include: false });
      expect(off.result).not.toHaveProperty('presentationSummary');
      expect(off.downloadFile).not.toHaveBeenCalled();
      const none = await summaryFeed([transcript(1_800_000)]);
      expect(none.result.presentationSummary).toBeNull();
      expect(none.downloadFile).not.toHaveBeenCalled();
    });
  });

  test('the default reader opts into bundle metadata', () => {
    expect(String(SITE_VISIT_LOGISTICS_DEPENDENCIES.findDocumentsByRequest)).toContain('includeMeetingTranscriptBundle: true');
  });
});

test('the schedulability and header request reads carry the Grant Cycle expand and no meeting date', async () => {
  const restriction = jest.spyOn(DynamicsService, 'checkRestriction').mockImplementation(() => {});
  const getRecord = jest.spyOn(DynamicsService, 'getRecord').mockResolvedValue({ akoya_requestid: REQUEST_ID });
  try {
    await SITE_VISIT_LOGISTICS_DEPENDENCIES.getRequest(REQUEST_ID);
    await SITE_VISIT_LOGISTICS_DEPENDENCIES.getRequestIdentity(REQUEST_ID);
    for (const [, id, options] of getRecord.mock.calls) {
      expect(id).toBe(REQUEST_ID);
      expect(options.expand).toBe('wmkf_GrantCycle($select=wmkf_cyclecode)');
      expect(options.select).not.toContain('wmkf_meetingdate');
    }
    expect(getRecord).toHaveBeenCalledTimes(2);
    expect(restriction).toHaveBeenCalledWith('wmkf_grantcycle', 'wmkf_grantcycleid,wmkf_cyclecode');
  } finally {
    jest.restoreAllMocks();
  }
});

test('a failed applicant-contact read leaves the tracker visit usable and reports unavailable suggestions', async () => {
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID, includeApplicantAttendees: true }, dependencies({
    resolveApplicantContacts: jest.fn(async () => { throw new Error('Dataverse unavailable'); }),
  }));
  expect(result.siteVisit).toBeNull();
  expect(result.applicantAttendees).toEqual([]);
  expect(result.applicantAttendeesUnavailable).toBe(true);
});

test('the Meeting Tracker opt-in adds the request identity for the page header (Site Visit redesign §9.2)', async () => {
  const deps = dependencies();
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID, includeRequestIdentity: true }, deps);
  expect(deps.getRequestIdentity).toHaveBeenCalledWith(REQUEST_ID);
  expect(result.request).toEqual({
    shareStatus: 'Review',
    requestNumber: '1003222', title: 'Quantum dots for imaging', institution: 'Example University',
    grantProgram: 'Research Program', cycleLabel: 'December 2026',
  });
});

test('the request identity shows the applicant AKA, and the formal name when accounts cannot be read', async () => {
  const APPLICANT = '66666666-6666-4666-8666-666666666666';
  const deps = dependencies();
  const row = await deps.getRequestIdentity();
  deps.getRequestIdentity.mockResolvedValue({ ...row, _akoya_applicantid_value: APPLICANT, _akoya_applicantid_value_formatted: 'California Institute of Technology' });
  mockQueryAccounts.mockResolvedValueOnce({ records: [{ accountid: APPLICANT, akoya_aka: 'Caltech' }] });
  expect((await getSiteVisitLogistics({ requestId: REQUEST_ID, includeRequestIdentity: true }, deps)).request.institution).toBe('Caltech');

  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
  mockQueryAccounts.mockRejectedValueOnce(new Error('unreadable'));
  expect((await getSiteVisitLogistics({ requestId: REQUEST_ID, includeRequestIdentity: true }, deps)).request.institution)
    .toBe('California Institute of Technology');
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

test('the request identity shows no cycle label for a December meeting date without a linked Grant Cycle', async () => {
  const deps = dependencies();
  const row = await deps.getRequestIdentity();
  deps.getRequestIdentity.mockResolvedValue({ ...row, wmkf_GrantCycle: null });
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID, includeRequestIdentity: true }, deps);
  expect(result.request.cycleLabel).toBeNull();
});

test.each([
  [null, 'No Draft writeup'],
  [{ lifecycleState: 999999999 }, 'Unknown'],
  [{ lifecycleState: REQUEST_DOCUMENT_LIFECYCLE_STATE.FINAL }, 'Final'],
])('detail share status labels missing and unrecognized artifacts without inventing readiness: %p', async (currentArtifact, expected) => {
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID, includeRequestIdentity: true }, dependencies({
    getArtifactStatus: jest.fn(async () => ({ currentArtifact })),
  }));
  expect(result.request.shareStatus).toBe(expected);
});

test('a failed identity read leaves the visit usable and returns a null request', async () => {
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID, includeRequestIdentity: true }, dependencies({
    getRequestIdentity: jest.fn(async () => { throw new Error('Dataverse unavailable'); }),
  }));
  expect(result.request).toBeNull();
  expect(result.siteVisit).toBeNull();
});

test('the default Workbench read omits applicant suggestions and their Dataverse lookup', async () => {
  const deps = dependencies();
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID }, deps);
  expect(deps.resolveApplicantContacts).not.toHaveBeenCalled();
  expect(deps.getRequestIdentity).not.toHaveBeenCalled();
  expect(result).toEqual({
    siteVisit: null,
    materials: [],
    presentationMaterialsStatus: 'disabled',
  });
});

test('Workbench exposes a distinct latest-only presentation projection only when both rollout controls allow the request', async () => {
  const zoom = {
    wmkf_requestdocumentid: '77777777-7777-4777-8777-777777777777',
    _wmkf_request_value: REQUEST_ID,
    wmkf_artifacttype: REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING,
    wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.READY,
    wmkf_lifecyclestate: REQUEST_DOCUMENT_LIFECYCLE_STATE.DRAFT,
    wmkf_externalurl: 'https://zoom.us/rec/share/current?pwd=x',
    wmkf_slotversion: 2,
    createdon: '2026-09-25T12:00:00Z',
  };
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID }, dependencies({
    presentationSchemaReady: jest.fn(() => true),
    presentationRequestAllowed: jest.fn(() => true),
    findDocumentsByRequest: jest.fn(async () => ({ records: [
      { ...zoom, wmkf_requestdocumentid: ACTOR_ID, wmkf_slotversion: 1 },
      zoom,
    ] })),
  }));
  expect(result.presentationMaterialsStatus).toBe('ready');
  expect(result.presentationMaterials).toEqual([expect.objectContaining({
    artifactId: zoom.wmkf_requestdocumentid,
    backing: 'external',
    externalUrl: zoom.wmkf_externalurl,
  })]);
  expect(result.presentationMaterialConflicts).toContainEqual(expect.objectContaining({
    artifactId: ACTOR_ID,
    reason: 'eligible_non_winner',
  }));
});

test('projects a Dynamics-scheduled visit without the app map via ActivityParty fallback', async () => {
  // Scheduled directly in Dynamics (S466): no wmkf_attendeerefsjson, real parties.
  const row = savedRow({
    wmkf_attendeerefsjson: null,
    wmkf_SiteVisit_activity_parties: [
      { activitypartyid: 'p1', participationtypemask: 7, addressused: 'Organizer@wmkeck.org' },
      { activitypartyid: 'p2', participationtypemask: 5, addressused: 'required@wmkeck.org' },
      { activitypartyid: 'p3', participationtypemask: 6, addressused: 'optional@example.org' },
      { activitypartyid: 'p4', participationtypemask: 5, addressused: null },
    ],
  });
  const result = await getSiteVisitLogistics({ requestId: REQUEST_ID }, dependencies({
    findActiveByRequest: jest.fn(async () => ({ records: [row] })),
  }));

  expect(result.siteVisit.organizer).toEqual({ kind: 'manual', email: 'organizer@wmkeck.org' });
  expect(result.siteVisit.requiredAttendees).toEqual([{ kind: 'manual', email: 'required@wmkeck.org' }]);
  expect(result.siteVisit.optionalAttendees).toEqual([{ kind: 'manual', email: 'optional@example.org' }]);
});

test('still fails closed when neither the app map nor usable parties exist', async () => {
  await expect(getSiteVisitLogistics({ requestId: REQUEST_ID }, dependencies({
    findActiveByRequest: jest.fn(async () => ({ records: [savedRow({
      wmkf_attendeerefsjson: null,
      wmkf_SiteVisit_activity_parties: [],
    })] })),
  }))).rejects.toMatchObject({ code: 'site_visit_attendee_map_invalid' });

  // A PRESENT-but-corrupt map keeps the strict contract even with parties.
  await expect(getSiteVisitLogistics({ requestId: REQUEST_ID }, dependencies({
    findActiveByRequest: jest.fn(async () => ({ records: [savedRow({
      wmkf_attendeerefsjson: '{"version":99}',
      wmkf_SiteVisit_activity_parties: [
        { activitypartyid: 'p1', participationtypemask: 7, addressused: 'organizer@wmkeck.org' },
      ],
    })] })),
  }))).rejects.toMatchObject({ code: 'site_visit_attendee_map_invalid' });
});

test('requires a mapped actor and non-duplicated recipient emails', async () => {
  await expect(saveSiteVisitLogistics(input, { actingUserSystemId: null }, dependencies()))
    .rejects.toMatchObject({ code: 'site_visit_actor_required' });

  const duplicateDirectory = dependencies({
    resolveRecipientRefs: jest.fn(async (inputRefs) => inputRefs.map((ref) => ({
      ...ref, name: 'Duplicate', email: 'same@example.org', systemUserId: ACTOR_ID,
    }))),
  });
  await expect(saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, duplicateDirectory))
    .rejects.toMatchObject({ code: 'site_visit_attendee_duplicate' });
});

// Owner decision 2026-09-09 (PC_MEETING_TRACKER_PLAN.md §4): a Program
// Coordinator schedules the visit weeks before the draft is shared, so
// logistics are gated on the REQUEST (advancing, in a cycle with a meeting
// date), not on the Pre-Site document's lifecycle stage.
describe('request-schedulable gate (tracker slice 0)', () => {
  test('saves successfully even when the current Pre-Site artifact is still Draft (not Review)', async () => {
    const deps = dependencies({
      getArtifactStatus: jest.fn(async () => ({
        currentArtifact: {
          artifactId: '55555555-5555-4555-8555-555555555555',
          lifecycleState: REQUEST_DOCUMENT_LIFECYCLE_STATE.DRAFT,
        },
      })),
    });
    const result = await saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps);

    expect(result.siteVisit.activityId).toBe(ACTIVITY_ID);
    expect(deps.createSiteVisit).toHaveBeenCalled();
  });

  test('getSiteVisitLogistics no longer rejects when there is no current artifact; materials still project', async () => {
    const eligible = {
      wmkf_requestdocumentid: '66666666-6666-4666-8666-666666666666',
      _wmkf_request_value: REQUEST_ID,
      wmkf_artifacttype: REQUEST_DOCUMENT_ARTIFACT_TYPE.APPLICANT_SLIDES,
      wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.READY,
      wmkf_lifecyclestate: REQUEST_DOCUMENT_LIFECYCLE_STATE.REVIEW,
      wmkf_filename: 'slides.pdf',
      wmkf_sharepointweburl: 'https://example.sharepoint.com/slides.pdf',
    };
    const deps = dependencies({
      getArtifactStatus: jest.fn(async () => ({ currentArtifact: null })),
      findDocumentsByRequest: jest.fn(async () => ({ records: [eligible] })),
    });
    const result = await getSiteVisitLogistics({ requestId: REQUEST_ID }, deps);

    expect(result.materials).toEqual([expect.objectContaining({
      artifactId: eligible.wmkf_requestdocumentid,
    })]);
  });

  test('a December meeting date with no Grant Cycle link is refused with no write', async () => {
    const deps = dependencies({
      getRequest: jest.fn(async () => ({
        akoya_requestid: REQUEST_ID,
        akoya_requeststatus: 'Phase II Pending',
        wmkf_triagestatus: null,
        wmkf_meetingdate: '2026-12-11T00:00:00Z',
        wmkf_GrantCycle: null,
      })),
    });
    await expect(saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps))
      .rejects.toMatchObject({ code: 'site_visit_request_not_schedulable' });
    expect(deps.createSiteVisit).not.toHaveBeenCalled();
    expect(deps.updateSiteVisit).not.toHaveBeenCalled();
    expect(deps.replaceSiteVisitWithParties).not.toHaveBeenCalled();
  });

  test('a set-aside request is refused with no write (Phase II Pending, so only the set-aside clause refuses it)', async () => {
    const deps = dependencies({
      getRequest: jest.fn(async () => ({
        akoya_requestid: REQUEST_ID,
        akoya_requeststatus: 'Phase II Pending',
        wmkf_triagestatus: TRIAGE_STATUS.SET_ASIDE,
        wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
      })),
    });
    await expect(saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps))
      .rejects.toMatchObject({ code: 'site_visit_request_not_schedulable' });
    expect(deps.createSiteVisit).not.toHaveBeenCalled();
    expect(deps.updateSiteVisit).not.toHaveBeenCalled();
    expect(deps.replaceSiteVisitWithParties).not.toHaveBeenCalled();
  });

  test('an Offramped request (D7) is refused with no write even though it is Phase II Pending and in a cycle', async () => {
    const deps = dependencies({
      getRequest: jest.fn(async () => ({
        akoya_requestid: REQUEST_ID,
        akoya_requeststatus: 'Phase II Pending',
        wmkf_triagestatus: null,
        wmkf_phaseiistatus: 682090001,
        wmkf_GrantCycle: { wmkf_cyclecode: 'J27' },
      })),
    });
    await expect(saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps))
      .rejects.toMatchObject({ code: 'site_visit_logistics_request_offramped' });
    expect(deps.createSiteVisit).not.toHaveBeenCalled();
    expect(deps.updateSiteVisit).not.toHaveBeenCalled();
  });

  test('a request that is neither Phase II Pending nor advancing is refused with no write', async () => {
    const deps = dependencies({
      getRequest: jest.fn(async () => ({
        akoya_requestid: REQUEST_ID,
        akoya_requeststatus: 'Phase I Pending',
        wmkf_triagestatus: null,
        wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
      })),
    });
    await expect(saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps))
      .rejects.toMatchObject({ code: 'site_visit_request_not_schedulable' });
    expect(deps.createSiteVisit).not.toHaveBeenCalled();
  });

  test('a Phase II Pending request with the triage field absent (unset picklist under $select) is allowed', async () => {
    const deps = dependencies({
      getRequest: jest.fn(async () => ({
        akoya_requestid: REQUEST_ID,
        akoya_requeststatus: 'Phase II Pending',
        wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
      })),
    });
    const result = await saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps);
    expect(result.siteVisit.activityId).toBe(ACTIVITY_ID);
    expect(deps.createSiteVisit).toHaveBeenCalled();
  });

  test('the read path is not gated on schedulability: a set-aside request with a visit still reads', async () => {
    const deps = dependencies({
      getRequest: jest.fn(async () => ({
        akoya_requestid: REQUEST_ID,
        akoya_requeststatus: 'Phase II Pending',
        wmkf_triagestatus: TRIAGE_STATUS.SET_ASIDE,
        wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
      })),
      getArtifactStatus: jest.fn(async () => undefined),
    });
    const result = await getSiteVisitLogistics({ requestId: REQUEST_ID }, deps);
    expect(result).toHaveProperty('siteVisit');
    expect(result).toHaveProperty('materials');
    expect(deps.getRequest).not.toHaveBeenCalled();
  });

  test('a non-Phase-II-Pending advancing request is allowed', async () => {
    const deps = dependencies({
      getRequest: jest.fn(async () => ({
        akoya_requestid: REQUEST_ID,
        akoya_requeststatus: 'Phase I Pending',
        wmkf_triagestatus: TRIAGE_STATUS.ADVANCING,
        wmkf_GrantCycle: { wmkf_cyclecode: 'D26' },
      })),
    });
    const result = await saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps);
    expect(result.siteVisit.activityId).toBe(ACTIVITY_ID);
    expect(deps.createSiteVisit).toHaveBeenCalled();
  });

  test('a missing request is 404 site_visit_logistics_request_not_found with no write', async () => {
    const deps = dependencies({ getRequest: jest.fn(async () => null) });
    await expect(saveSiteVisitLogistics(input, { actingUserSystemId: ACTOR_ID }, deps))
      .rejects.toMatchObject({ code: 'site_visit_logistics_request_not_found', httpStatus: 404 });
    expect(deps.createSiteVisit).not.toHaveBeenCalled();
    expect(deps.updateSiteVisit).not.toHaveBeenCalled();
    expect(deps.replaceSiteVisitWithParties).not.toHaveBeenCalled();
  });
});

describe('draft writeup stays out of materials until group review', () => {
  const LEAD = '77777777-7777-4777-8777-777777777777';
  const writeupRow = (lifecycleState) => ({
    wmkf_requestdocumentid: '88888888-8888-4888-8888-888888888888',
    _wmkf_request_value: REQUEST_ID,
    wmkf_artifacttype: REQUEST_DOCUMENT_ARTIFACT_TYPE.PRE_SITE_VISIT,
    wmkf_operationstatus: REQUEST_DOCUMENT_OPERATION_STATUS.READY,
    wmkf_lifecyclestate: lifecycleState,
    wmkf_filename: 'writeup.docx',
    wmkf_sharepointweburl: 'https://example.sharepoint.com/writeup.docx',
  });
  const run = (lifecycleState, writeupViewer) => getSiteVisitLogistics({ requestId: REQUEST_ID, writeupViewer }, dependencies({
    getArtifactStatus: jest.fn(async () => ({ currentArtifact: null, leadProgramDirectorId: LEAD })),
    findDocumentsByRequest: jest.fn(async () => ({ records: [writeupRow(lifecycleState)] })),
  }));

  test.each([
    ['no viewer', REQUEST_DOCUMENT_LIFECYCLE_STATE.REVIEW, null, 0],
    ['another staff member', REQUEST_DOCUMENT_LIFECYCLE_STATE.DRAFT, { isSuperuser: false, actingUserSystemId: REQUEST_ID, isCoordinator: false }, 0],
    ['the lead PD', REQUEST_DOCUMENT_LIFECYCLE_STATE.REVIEW, { isSuperuser: false, actingUserSystemId: LEAD, isCoordinator: false }, 1],
    ['anyone once in group review', REQUEST_DOCUMENT_LIFECYCLE_STATE.FINAL, null, 1],
  ])('%s', async (_label, lifecycleState, writeupViewer, count) => {
    const result = await run(lifecycleState, writeupViewer);
    expect(result.materials).toHaveLength(count);
  });
});

describe('Workbench presentation video state (staff reader plan §1)', () => {
  const vf = require('../helpers/presentation-video-fixtures.js');
  const read = (records, options = {}) => getSiteVisitLogistics({ requestId: REQUEST_ID, ...options }, dependencies({
    findDocumentsByRequest: jest.fn(async () => ({ records })),
    presentationSchemaReady: () => true, presentationRequestAllowed: () => true,
  }));

  test('playable only when the video is bound to the current transcript, boundary and recording', async () => {
    const bound = [vf.transcriptRow(), vf.recordingRow(), vf.videoRow()];
    expect((await read(bound, { includePresentationVideoState: true })).presentationVideoPlayable).toBe(true);
    const replaced = [vf.transcriptRow(), vf.recordingRow({ wmkf_sharepointetag: 'rec-etag-2' }), vf.videoRow()];
    expect((await read(replaced, { includePresentationVideoState: true })).presentationVideoPlayable).toBe(false);
    expect((await read([vf.transcriptRow(), vf.recordingRow()], { includePresentationVideoState: true })).presentationVideoPlayable).toBe(false);
  });

  test('absent unless the caller asks (the Meeting Tracker read is unchanged)', async () => {
    const result = await read([vf.transcriptRow(), vf.recordingRow(), vf.videoRow()]);
    expect(result).not.toHaveProperty('presentationVideoPlayable');
  });
});


test('invitation snapshot uses the saved visit projection without loading artifacts or applicant/writeup context',async()=>{
 const d=dependencies({findActiveByRequest:jest.fn(async()=>({records:[savedRow()]}))});const result=await getSiteVisitLogisticsSnapshot({requestId:REQUEST_ID},d);expect(result.siteVisit).toMatchObject({activityId:ACTIVITY_ID,etag:'W/"10"'});
 for(const key of ['findDocumentsByRequest','getRequest','getRequestIdentity','resolveApplicantContacts','getArtifactStatus'])if(d[key]?.mock)expect(d[key]).not.toHaveBeenCalled();
});
