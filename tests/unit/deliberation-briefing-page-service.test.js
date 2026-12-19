/**
 * Briefing page read model and bounded member resolution
 * (docs/DELIBERATION_BRIEFING_PAGE_PLAN.md §2.1, §3, §4).
 *
 * @jest-environment node
 */
jest.mock('../../lib/services/post-presentation-materials/edition-store.js', () => ({ readPresentationVisibility: jest.fn(async () => null) }));

import {
  buildBriefingContext,
  resolveBriefingMediaMember,
  resolveBriefingMember,
  _internal,
} from '../../lib/services/deliberation-briefing/briefing-page-service';
import { PRE_SITE_DISTRIBUTION_CONTRACT } from '../../shared/config/requestDocument.js';
import { presentationTranscriptGenerationKey, staffDiscussionTranscriptGenerationKey, transcriptSummaryBindingFingerprint } from '../../lib/services/post-presentation-materials/presentation-transcript-binding.js';
import * as requestDocumentAdapter from '../../lib/dataverse/adapters/request-document.js';
import { REQUEST_DOCUMENT_ACTOR_POLICY } from '../../lib/services/request-document-actor-service.js';
import { reviewSetFingerprint } from '../../lib/services/pre-site-visit/review-bundle-service.js';
import { retainReviewBundle as realRetainReviewBundle } from '../../lib/services/pre-site-visit/distribution-service.js';
import { PDFDocument } from 'pdf-lib';

jest.mock('../../lib/dataverse/adapters/request-document.js', () => ({
  ...jest.requireActual('../../lib/dataverse/adapters/request-document.js'),
  findByRequest: jest.fn(async () => ({ records: [] })),
}));

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const RECEIVED_ID = '22222222-2222-4222-8222-222222222222';
const PENDING_ID = '33333333-3333-4333-8333-333333333333';
const FOREIGN_ID = '44444444-4444-4444-8444-444444444444';
const DOCX_REVIEW_ID = '99999999-9999-4999-8999-999999999999';
const SLIDES_ID = '55555555-5555-4555-8555-555555555555';
const RECORDING_ID = '66666666-6666-4666-8666-666666666666';
const WRITEUP_ROW_ID = '77777777-7777-4777-8777-777777777777';
const FOREIGN_MATERIAL_ID = '88888888-8888-4888-8888-888888888888';
const REVIEW_BUNDLE_ROW_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

// Registry rows: one servable deck, one oversize recording (listed, not
// served), the writeup row itself (never a material), a foreign request's
// slides (never in this request's set), and a review-bundle snapshot row
// that (defense-in-depth) shares a materials-eligible artifact type but
// must still be excluded by `isPreSiteDistributionSnapshot`.
function materialRows() {
  return [
    { wmkf_requestdocumentid: SLIDES_ID, _wmkf_request_value: REQUEST_ID, wmkf_artifacttype: 100000003, wmkf_operationstatus: 100000001, wmkf_lifecyclestate: 100000001, wmkf_filename: 'Applicant Slides.pdf', wmkf_filesize: 2048, wmkf_sharepointdriveid: 'mat-drive', wmkf_sharepointitemid: 'slides-item' },
    { wmkf_requestdocumentid: RECORDING_ID, _wmkf_request_value: REQUEST_ID, wmkf_artifacttype: 100000005, wmkf_operationstatus: 100000001, wmkf_lifecyclestate: 100000001, wmkf_filename: 'Visit.mp4', wmkf_filesize: 900 * 1024 * 1024, wmkf_sharepointdriveid: 'mat-drive', wmkf_sharepointitemid: 'recording-item' },
    { wmkf_requestdocumentid: WRITEUP_ROW_ID, _wmkf_request_value: REQUEST_ID, wmkf_artifacttype: 100000001, wmkf_operationstatus: 100000001, wmkf_lifecyclestate: 100000001, wmkf_filename: 'Writeup.docx', wmkf_filesize: 100, wmkf_sharepointdriveid: 'mat-drive', wmkf_sharepointitemid: 'writeup-item' },
    { wmkf_requestdocumentid: FOREIGN_MATERIAL_ID, _wmkf_request_value: FOREIGN_ID, wmkf_artifacttype: 100000003, wmkf_operationstatus: 100000001, wmkf_lifecyclestate: 100000001, wmkf_filename: 'Other.pdf', wmkf_filesize: 100, wmkf_sharepointdriveid: 'mat-drive', wmkf_sharepointitemid: 'other-item' },
    { wmkf_requestdocumentid: REVIEW_BUNDLE_ROW_ID, _wmkf_request_value: REQUEST_ID, wmkf_artifacttype: 100000003, wmkf_operationstatus: 100000001, wmkf_lifecyclestate: 100000001, wmkf_filename: 'Test Institution - Reviews - aaaaaaaa.pdf', wmkf_filesize: 4096, wmkf_sharepointdriveid: 'mat-drive', wmkf_sharepointitemid: 'bundle-item', wmkf_producer: `${PRE_SITE_DISTRIBUTION_CONTRACT.producerPrefix}-review-bundle` },
  ];
}

function suggestions() {
  return [
    {
      wmkf_appreviewersuggestionid: RECEIVED_ID,
      wmkf_reviewreceivedat: '2026-09-01T10:00:00Z',
      wmkf_reviewerfirstname: 'Ada',
      wmkf_reviewerlastname: 'Lovelace',
      wmkf_revieweraffiliation: 'Analytical Engines Ltd',
      wmkf_reviewsharepointfolder: 'Requests/1002379/Reviewer_Uploads/attempt_x',
      wmkf_reviewfilename: 'review.pdf',
      _wmkf_potentialreviewer_value: 'person-1',
    },
    {
      wmkf_appreviewersuggestionid: PENDING_ID,
      wmkf_reviewreceivedat: null,
      wmkf_reviewerfirstname: 'Not',
      wmkf_reviewerlastname: 'Yet',
      _wmkf_potentialreviewer_value: 'person-2',
    },
  ];
}

// The `getWriteupRoster` (reviewers-service.js) projection of `suggestions()`
// above — the SAME producer shape `loadLiveReviewsForBundle` now reads
// (Codex adversarial review round 2, Step C finding 2: one producer for
// both prepare and rebuild), so review-bundle tests mock this instead of
// `findSuggestions` directly.
function defaultRosterReviewers() {
  return [
    {
      suggestionId: RECEIVED_ID,
      name: 'Ada Lovelace',
      reviewerAffiliation: 'Analytical Engines Ltd',
      affiliation: null,
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_x',
      reviewFilename: 'review.pdf',
      reviewReceivedAt: '2026-09-01T10:00:00Z',
    },
    {
      suggestionId: PENDING_ID,
      name: 'Not Yet',
      reviewerAffiliation: null,
      affiliation: null,
      reviewSharePointFolder: null,
      reviewFilename: null,
      reviewReceivedAt: null,
    },
  ];
}

function deps(overrides = {}) {
  return {
    getRequest: jest.fn(async () => ({
      akoya_requestid: REQUEST_ID,
      akoya_requestnum: '1002379',
      akoya_title: 'Quantum Widgets',
      wmkf_meetingdate: '2026-12-01',
      _akoya_applicantid_value: 'acct-1',
      _akoya_applicantid_value_formatted: 'Annotation University',
      _wmkf_projectleader_value: 'pi-1',
      _wmkf_projectleader_value_formatted: 'Anthony Leung',
      _wmkf_programdirector_value: 'pd-1',
      _wmkf_programdirector_value_formatted: 'Justin Gallivan',
    })),
    getAccount: jest.fn(async () => ({ name: 'Example University' })),
    findSuggestions: jest.fn(async () => suggestions()),
    getPerson: jest.fn(async () => ({ wmkf_name: 'Ada Lovelace', wmkf_primaryaffiliation: 'Person Affiliation' })),
    // Plan §11 (Step C2 round 2, Codex finding 2): the review-bundle
    // rebuild's live-set producer — matches PINNED_SET_FINGERPRINT below
    // (same request id/name/affiliation/folder/filename/received-date as
    // the default `suggestions()` received row, in getWriteupRoster's own
    // output shape).
    getWriteupRoster: jest.fn(async () => ({ reviewers: defaultRosterReviewers(), blockers: [] })),
    fetchAnswers: jest.fn(async () => ({
      [RECEIVED_ID]: [
        { questionText: 'Strengths?', questionType: 'richtext', answerHtml: '<p>Strong</p>', answerText: 'Strong', answerValue: null },
      ],
    })),
    findActiveSiteVisit: jest.fn(async () => ({ scheduledstart: '2026-10-01T16:00:00Z', scheduledend: '2026-10-01T20:00:00Z' })),
    getSession: jest.fn(async () => null),
    getLatestAttempt: jest.fn(async () => null),
    findDocuments: jest.fn(async () => ({ records: materialRows() })),
    // Active bucket first, then an archive bucket: the proposal is looked up in
    // each bucket's Reviewer Materials folder by the reviewer portal's filename rule.
    getSharePointBuckets: jest.fn(async () => ([
      { library: 'akoya_request', folder: 'Requests/1002379', source: 'active' },
      { library: 'akoya_request_archive', folder: 'Archive/1002379', source: 'archive' },
    ])),
    getFileMetadataByPath: jest.fn(async (library, folder, filename) => (
      library === 'akoya_request' && folder === 'Requests/1002379/Reviewer Materials' && filename === 'Proposal_1002379.pdf'
        ? { id: 'proposal-item', driveId: 'drive-1', name: 'Proposal_1002379.pdf', size: 1234 }
        : null
    )),
    downloadFile: jest.fn(async () => ({ buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 })),
    downloadReview: jest.fn(async () => ({ buffer: Buffer.from('%PDF-review'), mimeType: 'application/pdf', filename: 'review.pdf', size: 11 })),
    loadConsultantFeedback: jest.fn(async () => ({ status: 'ok', items: [] })),
    isFeedbackAttachment: jest.fn(async () => false),
    findDocumentById: jest.fn(async () => ({ records: [] })),
    // Plan §11 (Step C2): review-bundle on-demand rebuild. Fail-closed
    // defaults (no rebuild, no persisted rebuild) — review-bundle tests
    // override both explicitly.
    retainReviewBundle: jest.fn(async () => { throw new Error('retainReviewBundle not mocked for this test'); }),
    recordReviewBundleRebuilt: jest.fn(async () => null),
    ...overrides,
  };
}

const LINK = { expires_at: new Date('2026-10-08T20:00:00Z') };

test('context carries only received reviews with authors, no URL-shaped fields, and a writeup placeholder before any send', async () => {
  const d = deps();
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.title).toBe('Example University');
  expect(context.projectLeader).toBe('Anthony Leung');
  expect(context.programDirector).toBe('Justin Gallivan');
  expect(context.proposalTitle).toBe('Quantum Widgets');
  expect(context.writeup).toBeNull();
  expect(context.session).toBeNull();
  expect(context.siteVisit.scheduledStart).toBe('2026-10-01T16:00:00.000Z');
  expect(context.reviews).toHaveLength(1);
  expect(context.reviews[0]).toMatchObject({
    id: RECEIVED_ID,
    reviewerName: 'Ada Lovelace',
    affiliation: 'Analytical Engines Ltd',
    file: { member: `review:${RECEIVED_ID}`, filename: 'review.pdf' },
  });
  expect(context.reviews[0].answers[0]).toEqual({ questionText: 'Strengths?', questionType: 'richtext', answerText: 'Strong', answerHtml: '<p>Strong</p>' });
  expect(context.proposal).toEqual({ member: 'proposal', filename: 'Proposal_1002379.pdf', size: 1234 });
  expect(context.expiresAt).toBe('2026-10-08T20:00:00.000Z');
  const serialized = JSON.stringify(context);
  expect(serialized).not.toMatch(/sharepoint|driveId|itemId|webUrl|folder/i);
  expect(d.fetchAnswers).toHaveBeenCalledWith([RECEIVED_ID]);
});

const DOCX_BYTES = Buffer.from('docx');
const DOCX_HASH = require('node:crypto').createHash('sha256').update(DOCX_BYTES).digest('hex');

function sentAttempt(overrides = {}) {
  return {
    docx_drive_id: 'd', docx_item_id: 'i', docx_filename: 'PreSite_1002379.docx', docx_size: '2048', docx_content_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', docx_byte_hash: DOCX_HASH,
    pdf_drive_id: 'd', pdf_item_id: 'p', pdf_filename: 'PreSite_1002379.pdf', pdf_size: '4096', pdf_content_type: 'application/pdf', pdf_byte_hash: 'f'.repeat(64),
    sent_at: '2026-09-09T01:00:00Z', send_requested_at: '2026-09-09T00:59:00Z',
    ...overrides,
  };
}

test('the staff brief exposes only a friendly DOCX descriptor and downloads verify the pinned bytes', async () => {
  const d = deps({
    getLatestAttempt: jest.fn(async () => sentAttempt()),
    downloadFile: jest.fn(async () => ({ buffer: DOCX_BYTES, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filename: 'PreSite_1002379.docx', size: DOCX_BYTES.length })),
  });
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.writeup).toEqual({
    docx: { member: 'writeup-docx', displayName: 'Staff Brief 1002379.docx', size: 2048 },
    sharedAt: '2026-09-09T01:00:00.000Z',
  });
  expect(JSON.stringify(context.writeup)).not.toContain('PreSite_1002379');
  const docx = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'writeup-docx' }, d);
  expect(d.downloadFile).toHaveBeenCalledWith('d', 'i');
  expect(docx).toMatchObject({ filename: 'PreSite_1002379.docx', inline: false });
});

test('staffAcknowledgedNewerInputs is null unless the send was prepared over acknowledged drift (B14)', async () => {
  const noDrift = deps({ getLatestAttempt: jest.fn(async () => sentAttempt()) });
  const contextNoDrift = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, noDrift);
  expect(contextNoDrift.staffAcknowledgedNewerInputs).toBeNull();

  const drifted = deps({
    getLatestAttempt: jest.fn(async () => sentAttempt({
      stale_inputs_acknowledged_at: '2026-09-10T18:30:00Z',
      stale_inputs_acknowledged_by: '33333333-3333-4333-8333-333333333333',
      stale_inputs_delta: { abstractChanged: true, changedRequestFields: ['abstract'] },
    })),
  });
  const contextDrifted = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, drifted);
  // Only the boolean-implied presence plus timestamp — never the delta,
  // changed field names, actor id, or abstract text.
  expect(contextDrifted.staffAcknowledgedNewerInputs).toEqual({ acknowledgedAt: '2026-09-10T18:30:00.000Z' });
  expect(JSON.stringify(contextDrifted.staffAcknowledgedNewerInputs)).not.toContain('abstract');
  expect(JSON.stringify(contextDrifted.staffAcknowledgedNewerInputs)).not.toContain('33333333');
});

test('a snapshot whose bytes no longer match the pinned hash is refused', async () => {
  const mutated = deps({
    getLatestAttempt: jest.fn(async () => sentAttempt()),
    downloadFile: jest.fn(async () => ({ buffer: Buffer.from('docx-edited'), mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filename: 'x.docx', size: 11 })),
  });
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'writeup-docx' }, mutated))
    .rejects.toMatchObject({ httpStatus: 409, body: { ok: false, reason: 'snapshot_mismatch' } });
  const noHash = deps({ getLatestAttempt: jest.fn(async () => sentAttempt({ docx_byte_hash: null })) });
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'writeup-docx' }, noHash))
    .rejects.toMatchObject({ httpStatus: 409 });
});

test('the retired PDF member is refused even when the sent attempt has a PDF pointer', async () => {
  const d = deps({ getLatestAttempt: jest.fn(async () => sentAttempt()) });
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'writeup-pdf' }, d))
    .rejects.toMatchObject({ httpStatus: 404 });
  expect(d.downloadFile).not.toHaveBeenCalled();
});

test('unknown members and reviews outside the request set are 404 before any Graph call', async () => {
  const d = deps();
  for (const member of ['../etc', 'writeup-docx', `review:${PENDING_ID}`, `review:${FOREIGN_ID}`, 'review:not-a-guid', 'x'.repeat(61)]) {
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member }, d)).rejects.toMatchObject({ httpStatus: 404 });
  }
  expect(d.downloadFile).not.toHaveBeenCalled();
  expect(d.downloadReview).not.toHaveBeenCalled();
});

test('every member branch 404s before any Graph read when the request no longer resolves', async () => {
  for (const member of ['writeup-docx', 'proposal', `review:${RECEIVED_ID}`]) {
    const gone = deps({
      getRequest: jest.fn(async () => { const e = new Error('Get record failed (404)'); e.status = 404; throw e; }),
      getLatestAttempt: jest.fn(async () => sentAttempt()),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member }, gone)).rejects.toMatchObject({ httpStatus: 404 });
    expect(gone.downloadFile).not.toHaveBeenCalled();
    expect(gone.downloadReview).not.toHaveBeenCalled();
  }
});

test('a review member in the received set streams through the existing review reader', async () => {
  const d = deps();
  const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: `review:${RECEIVED_ID}` }, d);
  expect(d.downloadReview).toHaveBeenCalledWith({ suggestionId: RECEIVED_ID });
  expect(file.filename).toBe('review.pdf');
  expect(file).toMatchObject({ mimeType: 'application/pdf', inline: true });
});

test('DOCX review files stay out of the context and are refused before download', async () => {
  const docxReview = {
    ...suggestions()[0],
    wmkf_appreviewersuggestionid: DOCX_REVIEW_ID,
    wmkf_reviewfilename: 'Review-1002379-Ada-Lovelace.docx',
  };
  const d = deps({
    findSuggestions: jest.fn(async () => [docxReview]),
    fetchAnswers: jest.fn(async () => ({
      [DOCX_REVIEW_ID]: [{ questionText: 'Strengths?', questionType: 'text', answerText: 'Strong', answerHtml: null }],
    })),
  });
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.reviews).toHaveLength(1);
  expect(context.reviews[0]).toMatchObject({ id: DOCX_REVIEW_ID, file: null });
  expect(context.reviews[0].answers).toHaveLength(1);
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `review:${DOCX_REVIEW_ID}` }, d))
    .rejects.toMatchObject({ httpStatus: 404 });
  expect(d.downloadReview).not.toHaveBeenCalled();
});

test('a PDF-named review with non-PDF bytes is refused after download', async () => {
  const d = deps({
    downloadReview: jest.fn(async () => ({ buffer: Buffer.from('not a pdf'), mimeType: 'application/pdf', filename: 'review.pdf', size: 9 })),
  });
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `review:${RECEIVED_ID}` }, d))
    .rejects.toMatchObject({ httpStatus: 404 });
  expect(d.downloadReview).toHaveBeenCalledWith({ suggestionId: RECEIVED_ID });
});

test('the proposal member resolves Reviewer Materials/Proposal_<num>.pdf by governed path (D20) and 404s when it is absent', async () => {
  const d = deps();
  const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'proposal' }, d);
  expect(d.getFileMetadataByPath).toHaveBeenCalledWith('akoya_request', 'Requests/1002379/Reviewer Materials', 'Proposal_1002379.pdf');
  expect(d.downloadFile).toHaveBeenCalledWith('drive-1', 'proposal-item');
  expect(file.filename).toBe('Proposal_1002379.pdf');
  expect(file.inline).toBe(true);

  // Found only in the archive bucket: still served; a bucket that throws is skipped.
  const archived = deps({
    getFileMetadataByPath: jest.fn(async (library) => {
      if (library === 'akoya_request') throw new Error('library unavailable');
      return { id: 'archive-item', driveId: 'drive-2', name: 'Proposal_1002379.pdf', size: 99 };
    }),
  });
  await resolveBriefingMember({ requestId: REQUEST_ID, member: 'proposal' }, archived);
  expect(archived.downloadFile).toHaveBeenCalledWith('drive-2', 'archive-item');

  const missing = deps({ getFileMetadataByPath: jest.fn(async () => null) });
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'proposal' }, missing)).rejects.toMatchObject({ httpStatus: 404 });
  expect(missing.downloadFile).not.toHaveBeenCalled();
});

test('materials: the context lists this request\'s Ready applicant/visit files by label, never the writeup row, and never lists a legacy recording', async () => {
  const d = deps();
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.materials).toEqual([
    { member: `material:${SLIDES_ID}`, label: 'Applicant Slides', filename: 'Applicant Slides.pdf', size: 2048, available: true, inline: true },
  ]);
  expect(JSON.stringify(context.materials)).not.toMatch(/drive|item|sharepoint|Writeup\.docx|Other\.pdf|Reviews - aaaaaaaa/i);
  // A registry failure leaves the section empty rather than failing the page.
  const broken = deps({ findDocuments: jest.fn(async () => { throw new Error('dataverse down'); }) });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, broken)).materials).toEqual([]);
});

test('materials: a review-bundle snapshot row is excluded even when its artifact type would otherwise be eligible', async () => {
  const d = deps();
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.materials.map((material) => material.member)).not.toContain(`material:${REVIEW_BUNDLE_ROW_ID}`);
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `material:${REVIEW_BUNDLE_ROW_ID}` }, deps()))
    .rejects.toMatchObject({ httpStatus: 404 });
});

test('materials: a member in the eligible set downloads the registry row\'s file; writeup, foreign, oversize, and unknown ids are 404 before any Graph call', async () => {
  const d = deps({ downloadFile: jest.fn(async () => ({ buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 2048 })) });
  const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: `material:${SLIDES_ID}` }, d);
  expect(d.downloadFile).toHaveBeenCalledWith('mat-drive', 'slides-item');
  expect(file.filename).toBe('Applicant Slides.pdf');
  expect(file.inline).toBe(true);

  for (const member of [`material:${WRITEUP_ROW_ID}`, `material:${FOREIGN_MATERIAL_ID}`, `material:${RECORDING_ID}`, 'material:not-a-guid', `material:${PENDING_ID}`]) {
    const fresh = deps();
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member }, fresh)).rejects.toMatchObject({ httpStatus: 404 });
    expect(fresh.downloadFile).not.toHaveBeenCalled();
  }
});

test('materials: a file whose actual bytes exceed the cap is refused even when the registry size was unknown', async () => {
  const rows = materialRows().map((row) => (row.wmkf_requestdocumentid === SLIDES_ID ? { ...row, wmkf_filesize: null } : row));
  const d = deps({
    findDocuments: jest.fn(async () => ({ records: rows })),
    downloadFile: jest.fn(async () => ({ buffer: Buffer.alloc(10), mimeType: 'video/mp4', filename: 'big.mp4', size: 900 * 1024 * 1024 })),
  });
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `material:${SLIDES_ID}` }, d)).rejects.toMatchObject({ httpStatus: 404 });
});

test.each([
  ['Zoom', { wmkf_externalurl: 'https://zoom.us/rec/share/current?pwd=x' }],
  ['MP4', { wmkf_externalurl: null, wmkf_sharepointdriveid: 'drive', wmkf_sharepointitemid: 'item' }],
])('post-presentation %s cannot use the buffering document resolver', async (_name, backing) => {
  const row = {
    wmkf_requestdocumentid: RECORDING_ID,
    _wmkf_request_value: REQUEST_ID,
    wmkf_artifacttype: 100000005,
    wmkf_operationstatus: 100000001,
    wmkf_lifecyclestate: 100000000,
    wmkf_producer: 'meeting-tracker-post-presentation',
    wmkf_filename: 'Visit.mp4',
    wmkf_filesize: 1024,
    wmkf_slotversion: 1,
    ...backing,
  };
  const d = deps({
    presentationSchemaReady: jest.fn(() => true),
    presentationRequestAllowed: jest.fn(() => true),
    findDocuments: jest.fn(async () => ({ records: [row] })),
    downloadFile: jest.fn(),
  });
  await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `material:${RECORDING_ID}` }, d))
    .rejects.toMatchObject({ httpStatus: 404 });
  expect(d.downloadFile).not.toHaveBeenCalled();
});

test('post-presentation briefing member is omitted and unresolvable when readiness or request access is off', async () => {
  const row = {
    wmkf_requestdocumentid: RECORDING_ID,
    _wmkf_request_value: REQUEST_ID,
    wmkf_artifacttype: 100000005,
    wmkf_operationstatus: 100000001,
    wmkf_lifecyclestate: 100000000,
    wmkf_producer: 'meeting-tracker-post-presentation',
    wmkf_externalurl: 'https://zoom.us/rec/share/current?pwd=x',
    wmkf_slotversion: 1,
  };
  const d = deps({ findDocuments: jest.fn(async () => ({ records: [row] })) });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d)).materials).toEqual([]);
  await expect(resolveBriefingMediaMember({
    requestId: REQUEST_ID,
    member: `material:${RECORDING_ID}`,
  }, d)).rejects.toMatchObject({ httpStatus: 404 });
});

test('consultant feedback: the context carries the loader\'s status and items verbatim', async () => {
  const items = [{ name: 'Jane Doe', affiliation: 'Acme', receivedOn: '2026-09-01', bodyHtml: '<p>Great work.</p>' }];
  const d = deps({ loadConsultantFeedback: jest.fn(async () => ({ status: 'ok', items })) });
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.consultantFeedback).toEqual({ status: 'ok', items });
  expect(d.loadConsultantFeedback).toHaveBeenCalledWith(REQUEST_ID);
});

test('consultant feedback: a throwing loader yields unavailable rather than failing the whole context (§3.3, Codex AR-1 finding 4)', async () => {
  const d = deps({ loadConsultantFeedback: jest.fn(async () => { throw new Error('table unavailable'); }) });
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.ok).toBe(true);
  expect(context.consultantFeedback).toEqual({ status: 'unavailable', items: [] });
});

describe('feedback: member (slice 2 attachment)', () => {
  const FEEDBACK_DOC_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const readyRow = (overrides = {}) => ({
    wmkf_requestdocumentid: FEEDBACK_DOC_ID,
    _wmkf_request_value: REQUEST_ID,
    wmkf_artifacttype: 100000008, // CONSULTANT_FEEDBACK
    wmkf_operationstatus: 100000001, // READY
    wmkf_lifecyclestate: 100000000, // Draft
    wmkf_filename: 'Consultant Feedback-1002379-J Doe-2026-09-01.pdf',
    wmkf_sharepointdriveid: 'fb-drive',
    wmkf_sharepointitemid: 'fb-item',
    ...overrides,
  });

  test('downloads when shared+active in Postgres AND Ready/not-Superseded in the registry, inline for PDF', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => true),
      findDocumentById: jest.fn(async () => ({ records: [readyRow()] })),
      downloadFile: jest.fn(async () => ({ buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 })),
    });
    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d);
    expect(d.downloadFile).toHaveBeenCalledWith('fb-drive', 'fb-item');
    expect(file.inline).toBe(true);
  });

  test('non-PDF attachment downloads, not inline', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => true),
      findDocumentById: jest.fn(async () => ({ records: [readyRow({ wmkf_filename: 'notes.docx' })] })),
      downloadFile: jest.fn(async () => ({ buffer: Buffer.from('PK'), mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filename: 'notes.docx', size: 5 })),
    });
    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d);
    expect(file.inline).toBe(false);
  });

  test('not shared / not active in Postgres: 404 with no Graph call', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => false),
      findDocumentById: jest.fn(async () => ({ records: [readyRow()] })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.findDocumentById).not.toHaveBeenCalled();
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('registry row belongs to another request: 404 with no Graph call', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => true),
      findDocumentById: jest.fn(async () => ({ records: [readyRow({ _wmkf_request_value: FOREIGN_ID })] })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('Superseded registry row: 404 with no Graph call', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => true),
      findDocumentById: jest.fn(async () => ({ records: [readyRow({ wmkf_lifecyclestate: 100000003 })] })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('a Ready, same-request row of ANOTHER artifact type referenced by the feedback row: 404 with no Graph call (typed registry boundary)', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => true),
      findDocumentById: jest.fn(async () => ({ records: [readyRow({ wmkf_artifacttype: 100000003 })] })), // Applicant Slides
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('a Ready row missing its SharePoint drive/item pointers: 404 with no Graph call', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => true),
      findDocumentById: jest.fn(async () => ({ records: [readyRow({ wmkf_sharepointdriveid: null, wmkf_sharepointitemid: null })] })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('non-Ready registry row: 404 with no Graph call', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => true),
      findDocumentById: jest.fn(async () => ({ records: [readyRow({ wmkf_operationstatus: 100000000 })] })), // Generating
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('a `deleting` row never proves membership (the Postgres check already excludes it): 404 with no Graph call', async () => {
    const d = deps({
      isFeedbackAttachment: jest.fn(async () => false), // deleting rows never satisfy status='active'
      findDocumentById: jest.fn(async () => ({ records: [readyRow()] })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: `feedback:${FEEDBACK_DOC_ID}` }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('a non-GUID id is 404 before any lookup', async () => {
    const d = deps();
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'feedback:not-a-guid' }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.isFeedbackAttachment).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// review-bundle member (plan §11, Step C2): pinned-identity serve, drift
// detection (fingerprint-only, no Graph reads), on-demand rebuild through
// the shared `retainReviewBundle` helper, and the context projection.
// ---------------------------------------------------------------------------

// Matches exactly what resolveBriefingMember computes from the default
// `suggestions()` fixture's received (RECEIVED_ID) row: reviewSetFingerprint
// filters on `reviewReceivedAt` truthiness and also covers the separator
// pages' rendered name/affiliation/received-date (Codex adversarial review,
// Step C finding 1), so all three must be present here too, matching
// `personName`/`personAffiliation`'s reduction of that row.
const PINNED_SET_FINGERPRINT = reviewSetFingerprint([{
  suggestionId: RECEIVED_ID,
  reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_x',
  reviewFilename: 'review.pdf',
  name: 'Ada Lovelace',
  affiliation: 'Analytical Engines Ltd',
  reviewReceivedAt: '2026-09-01T10:00:00.000Z',
}]);
const BUNDLE_BYTES = Buffer.from('%PDF-pinned-bundle-bytes');
const BUNDLE_BYTE_HASH = require('crypto').createHash('sha256').update(BUNDLE_BYTES).digest('hex');

const REVIEW_BUNDLE_ACTOR_ID = 'aaaaaaaa-1111-4111-8111-111111111111';

function bundleAttemptFixture(overrides = {}) {
  return {
    operation_id: 'op-bundle-1',
    state: 'sent',
    source_document_id: 'source-doc-1',
    acting_user_system_id: REVIEW_BUNDLE_ACTOR_ID,
    review_bundle_document_id: 'bundle-doc-1',
    review_bundle_drive_id: 'bundle-drive',
    review_bundle_item_id: 'bundle-item',
    review_bundle_version_id: '1.0',
    review_bundle_filename: 'Example University - Reviews - aaaaaaaa.pdf',
    review_bundle_size: BUNDLE_BYTES.length,
    review_bundle_byte_hash: BUNDLE_BYTE_HASH,
    review_bundle_set_fingerprint: PINNED_SET_FINGERPRINT,
    review_bundle_review_count: 1,
    review_bundle_rebuilt_at: null,
    ...overrides,
  };
}

function sourceRowFixture(overrides = {}) {
  return {
    wmkf_requestdocumentid: 'source-doc-1',
    wmkf_sharepointfolderpath: 'Requests/1002379',
    wmkf_cyclecode: 'D26',
    ...overrides,
  };
}

describe('resolveBriefingMember: review-bundle (plan §11, Step C2)', () => {
  test('rebuild consumer can execute the real retention helper with mocked external I/O and preserves actor plus snapshot ledger identity', async () => {
    const sourcePdf = await PDFDocument.create();
    sourcePdf.addPage([300, 200]);
    const reviewBytes = Buffer.from(await sourcePdf.save());
    let retainedBuffer = null;
    let retainedActor = null;
    let snapshotRow = null;
    const roster = [{
      suggestionId: RECEIVED_ID,
      name: 'Ada Lovelace',
      reviewerAffiliation: 'Analytical Engines Ltd',
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_real',
      reviewFilename: 'review.pdf',
      reviewReceivedAt: '2026-09-01T10:00:00Z',
    }];
    const d = deps({
      getWriteupRoster: jest.fn(async () => ({ reviewers: roster, blockers: [] })),
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      findDocumentById: jest.fn(async (id) => (id === 'source-doc-1' ? { records: [sourceRowFixture()] } : { records: [] })),
      retainReviewBundle: async (args, actor) => { retainedActor = actor; return realRetainReviewBundle(args, d, actor); },
      downloadFileByPath: jest.fn(async () => ({ buffer: reviewBytes, mimeType: 'application/pdf', filename: 'review.pdf', size: reviewBytes.length })),
      getFileMetadataByPath: jest.fn(async (_library, folder, filename) => (
        folder.includes('Distribution Snapshots') ? null : { id: 'review-item', driveId: 'review-drive', size: reviewBytes.length, name: filename }
      )),
      downloadFileAsPdf: jest.fn(),
      findDocumentByGenerationKey: jest.fn(async () => ({ records: snapshotRow ? [{ ...snapshotRow }] : [] })),
      createDocument: jest.fn(async (payload) => {
        snapshotRow = { ...payload, wmkf_requestdocumentid: 'bundle-real', _etag: 'etag-1', modifiedon: '2026-09-18T12:00:00Z' };
        return snapshotRow.wmkf_requestdocumentid;
      }),
      updateDocument: jest.fn(async (_id, patch) => { snapshotRow = { ...snapshotRow, ...patch, _etag: 'etag-2' }; }),
      randomUUID: jest.fn(() => 'claim-real'),
      now: jest.fn(() => new Date('2026-09-18T12:00:00Z')),
      ensureFolderPath: jest.fn(async () => undefined),
      uploadFile: jest.fn(async (_library, _folder, filename, buffer) => {
        retainedBuffer = buffer;
        return { siteId: 'bundle-site', driveId: 'bundle-drive', id: 'bundle-item', versionId: '1.0', eTag: 'bundle-etag', webUrl: 'https://sharepoint.test/bundle.pdf', size: buffer.length, name: filename };
      }),
      getFileMetadataById: jest.fn(async () => ({ siteId: 'bundle-site', driveId: 'bundle-drive', id: 'bundle-item', versionId: '1.0', eTag: 'bundle-etag', webUrl: 'https://sharepoint.test/bundle.pdf', size: retainedBuffer.length, name: 'Example University - Reviews - real.pdf' })),
      hashDocx: jest.fn(),
      recordReviewBundleRebuilt: jest.fn(async (_operationId, rebuilt) => ({
        operation_id: 'op-bundle-1', state: 'sent',
        review_bundle_document_id: rebuilt.documentId, review_bundle_drive_id: rebuilt.driveId,
        review_bundle_item_id: rebuilt.itemId, review_bundle_version_id: rebuilt.versionId,
        review_bundle_filename: rebuilt.filename, review_bundle_size: rebuilt.size,
        review_bundle_byte_hash: rebuilt.byteHash, review_bundle_set_fingerprint: rebuilt.setFingerprint,
        review_bundle_review_count: rebuilt.reviewCount, review_bundle_rebuilt_at: '2026-09-18T12:00:00Z',
      })),
      downloadFile: jest.fn(async () => ({ buffer: retainedBuffer, mimeType: 'application/pdf', filename: 'real.pdf', size: retainedBuffer.length })),
    });

    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d);
    expect(d.recordReviewBundleRebuilt).toHaveBeenCalledTimes(1);
    expect(retainedActor).toBe(REVIEW_BUNDLE_ACTOR_ID);
    const expectedByteHash = require('crypto').createHash('sha256').update(retainedBuffer).digest('hex');
    expect(d.recordReviewBundleRebuilt.mock.calls[0][1]).toMatchObject({ documentId: 'bundle-real', itemId: 'bundle-item', byteHash: expectedByteHash, size: retainedBuffer.length });
    expect(d.createDocument).toHaveBeenCalledWith(expect.objectContaining({ wmkf_producer: expect.stringContaining('review-bundle') }), expect.objectContaining({
      actingUserSystemId: REVIEW_BUNDLE_ACTOR_ID,
      actorPolicy: REQUEST_DOCUMENT_ACTOR_POLICY.REQUIRED,
      actorContext: expect.objectContaining({ operation: 'pre-site-distribution-snapshot' }),
    }));
    expect(file.buffer).toEqual(retainedBuffer);
  });

  test('serves the pinned bundle when the live review set is unchanged, without any retainReviewBundle call', async () => {
    const d = deps({
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      downloadFile: jest.fn(async (driveId, itemId) => (
        driveId === 'bundle-drive' && itemId === 'bundle-item'
          ? { buffer: BUNDLE_BYTES, mimeType: 'application/pdf', filename: 'bundle.pdf', size: BUNDLE_BYTES.length }
          : { buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 }
      )),
    });
    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d);
    expect(file.buffer).toEqual(BUNDLE_BYTES);
    expect(file.mimeType).toBe('application/pdf');
    expect(file.filename).toBe('Example University - Reviews - aaaaaaaa.pdf');
    expect(file.inline).toBe(true);
    expect(d.retainReviewBundle).not.toHaveBeenCalled();
    expect(d.recordReviewBundleRebuilt).not.toHaveBeenCalled();
    // Fingerprint-only comparison: no SharePoint/Graph metadata lookup for
    // review parts (only the one download of the pinned bundle itself).
    expect(d.getFileMetadataByPath).not.toHaveBeenCalled();
  });

  test('409 snapshot_mismatch when the set is unchanged but the pinned bytes no longer hash to review_bundle_byte_hash', async () => {
    const d = deps({
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      downloadFile: jest.fn(async () => ({ buffer: Buffer.from('%PDF-different-bytes'), mimeType: 'application/pdf', filename: 'bundle.pdf', size: 10 })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 409, body: { reason: 'snapshot_mismatch' } });
    expect(d.retainReviewBundle).not.toHaveBeenCalled();
  });

  test('rebuilds once through retainReviewBundle when the live set differs, attributed to the sent attempt\'s staff actor, persists the new identity, and serves the new bytes', async () => {
    const rebuiltBytes = Buffer.from('%PDF-rebuilt-bundle-bytes');
    const rebuiltHash = require('crypto').createHash('sha256').update(rebuiltBytes).digest('hex');
    const newRoster = () => ([
      {
        suggestionId: RECEIVED_ID,
        name: 'Ada Lovelace',
        reviewerAffiliation: 'Analytical Engines Ltd',
        // The live folder/filename differ from the pinned identity's
        // fingerprint source, so the fingerprints diverge.
        reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
        reviewFilename: 'review-v2.pdf',
        reviewReceivedAt: '2026-09-01T10:00:00Z',
      },
    ]);
    const d = deps({
      getWriteupRoster: jest.fn(async () => ({ reviewers: newRoster(), blockers: [] })),
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      findDocumentById: jest.fn(async (id) => (
        id === 'source-doc-1' ? { records: [sourceRowFixture()] } : { records: [] }
      )),
      retainReviewBundle: jest.fn(async () => ({
        snapshot: {
          documentId: 'bundle-doc-2', driveId: 'bundle-drive-2', itemId: 'bundle-item-2',
          versionId: '2.0', filename: 'Example University - Reviews - bbbbbbbb.pdf',
          size: rebuiltBytes.length, byteHash: rebuiltHash,
        },
        assembly: { reviewCount: 1 },
        setFingerprint: 'c'.repeat(64),
      })),
      recordReviewBundleRebuilt: jest.fn(async (operationId, rebuilt) => ({
        operation_id: operationId,
        state: 'sent',
        review_bundle_document_id: rebuilt.documentId,
        review_bundle_drive_id: rebuilt.driveId,
        review_bundle_item_id: rebuilt.itemId,
        review_bundle_version_id: rebuilt.versionId,
        review_bundle_filename: rebuilt.filename,
        review_bundle_size: rebuilt.size,
        review_bundle_byte_hash: rebuilt.byteHash,
        review_bundle_set_fingerprint: rebuilt.setFingerprint,
        review_bundle_review_count: rebuilt.reviewCount,
        review_bundle_rebuilt_at: '2026-09-17T12:00:00Z',
      })),
      downloadFile: jest.fn(async (driveId, itemId) => (
        driveId === 'bundle-drive-2' && itemId === 'bundle-item-2'
          ? { buffer: rebuiltBytes, mimeType: 'application/pdf', filename: 'rebuilt.pdf', size: rebuiltBytes.length }
          : { buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 }
      )),
    });

    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d);

    expect(d.retainReviewBundle).toHaveBeenCalledTimes(1);
    const [rebuildArgs, rebuildActorId] = d.retainReviewBundle.mock.calls[0];
    // Attributed to the staff member who shared — never unattributed.
    expect(rebuildActorId).toBe(REVIEW_BUNDLE_ACTOR_ID);
    expect(rebuildArgs.sourceDocumentId).toBe('source-doc-1');
    expect(rebuildArgs.folderPath).toBe('Requests/1002379/Distribution Snapshots');
    expect(rebuildArgs.cycleCode).toBe('D26');
    expect(rebuildArgs.reviews).toEqual([expect.objectContaining({
      suggestionId: RECEIVED_ID,
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
      reviewFilename: 'review-v2.pdf',
    })]);
    // One producer (Codex adversarial review round 2, finding 2): the exact
    // objects passed to `retainReviewBundle` are the SAME roster reviewer
    // objects `reviewSetFingerprint` computed the live fingerprint from —
    // not a re-derived or re-mapped copy — so the rebuild's identity input
    // and its fingerprint can never silently diverge.
    expect(reviewSetFingerprint(rebuildArgs.reviews)).toBe(reviewSetFingerprint(newRoster()));

    expect(d.recordReviewBundleRebuilt).toHaveBeenCalledTimes(1);
    const [operationIdArg, rebuiltArg, expectedPriorFingerprintArg] = d.recordReviewBundleRebuilt.mock.calls[0];
    expect(operationIdArg).toBe('op-bundle-1');
    expect(rebuiltArg).toMatchObject({
      documentId: 'bundle-doc-2',
      driveId: 'bundle-drive-2',
      itemId: 'bundle-item-2',
      byteHash: rebuiltHash,
      reviewCount: 1,
    });
    // Compare-and-swap (Codex adversarial review, Step C): the write is
    // pinned to the fingerprint the rebuild started from, so a concurrent
    // rebuild that lands first is never clobbered.
    expect(expectedPriorFingerprintArg).toBe(PINNED_SET_FINGERPRINT);

    expect(file.buffer).toEqual(rebuiltBytes);
    expect(file.filename).toBe('Example University - Reviews - bbbbbbbb.pdf');
  });

  test('a Potential Reviewer rename (name only — same file identity) changes the live fingerprint on rebuild, exactly as it would at prepare (one producer, Codex adversarial review round 2 finding 2)', async () => {
    // Same suggestionId/folder/filename/receivedAt as the pinned identity —
    // ONLY the roster-projected `name` differs, as it would after a
    // Potential Reviewer rename. Under the OLD rebuild-only mapping
    // (`personName(row, null)`, reading the SUGGESTION row's own
    // firstname/lastname snapshot fields, never the Potential Reviewer
    // entity), this exact change would have been invisible to the rebuild's
    // fingerprint — the two producers could disagree. Now both read the
    // SAME `getWriteupRoster` roster, so the rename is visible here too.
    const renamedRoster = () => ([{
      suggestionId: RECEIVED_ID,
      name: 'Ada Renamed',
      reviewerAffiliation: 'Analytical Engines Ltd',
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_x',
      reviewFilename: 'review.pdf',
      reviewReceivedAt: '2026-09-01T10:00:00Z',
    }]);
    const renamedFingerprint = reviewSetFingerprint([{
      suggestionId: RECEIVED_ID,
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_x',
      reviewFilename: 'review.pdf',
      name: 'Ada Renamed',
      affiliation: 'Analytical Engines Ltd',
      reviewReceivedAt: '2026-09-01T10:00:00.000Z',
    }]);
    expect(renamedFingerprint).not.toBe(PINNED_SET_FINGERPRINT);

    const rebuiltBytes = Buffer.from('%PDF-renamed-bundle-bytes');
    const rebuiltHash = require('crypto').createHash('sha256').update(rebuiltBytes).digest('hex');
    const d = deps({
      getWriteupRoster: jest.fn(async () => ({ reviewers: renamedRoster(), blockers: [] })),
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
      retainReviewBundle: jest.fn(async () => ({
        snapshot: {
          documentId: 'renamed-doc', driveId: 'renamed-drive', itemId: 'renamed-item',
          versionId: '1.0', filename: 'renamed.pdf', size: rebuiltBytes.length, byteHash: rebuiltHash,
        },
        assembly: { reviewCount: 1 },
        setFingerprint: renamedFingerprint,
      })),
      recordReviewBundleRebuilt: jest.fn(async (operationId, rebuilt) => ({
        operation_id: operationId,
        state: 'sent',
        review_bundle_document_id: rebuilt.documentId,
        review_bundle_drive_id: rebuilt.driveId,
        review_bundle_item_id: rebuilt.itemId,
        review_bundle_version_id: rebuilt.versionId,
        review_bundle_filename: rebuilt.filename,
        review_bundle_size: rebuilt.size,
        review_bundle_byte_hash: rebuilt.byteHash,
        review_bundle_set_fingerprint: rebuilt.setFingerprint,
        review_bundle_review_count: rebuilt.reviewCount,
        review_bundle_rebuilt_at: '2026-09-17T12:00:00Z',
      })),
      downloadFile: jest.fn(async (driveId, itemId) => (
        driveId === 'renamed-drive' && itemId === 'renamed-item'
          ? { buffer: rebuiltBytes, mimeType: 'application/pdf', filename: 'renamed.pdf', size: rebuiltBytes.length }
          : { buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 }
      )),
    });

    await resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d);

    expect(d.retainReviewBundle).toHaveBeenCalledTimes(1);
    const [, , expectedPriorFingerprintArg] = d.recordReviewBundleRebuilt.mock.calls[0];
    expect(expectedPriorFingerprintArg).toBe(PINNED_SET_FINGERPRINT);
  });

  test('a rebuild failure serves 503 review_bundle_unavailable and never writes the store', async () => {
    const d = deps({
      getWriteupRoster: jest.fn(async () => ({
        reviewers: [{
          suggestionId: RECEIVED_ID,
          name: 'Ada Lovelace',
          reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
          reviewFilename: 'review-v2.pdf',
          reviewReceivedAt: '2026-09-01T10:00:00Z',
        }],
        blockers: [],
      })),
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
      retainReviewBundle: jest.fn(async () => { throw new Error('Graph is down'); }),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 503, body: { reason: 'review_bundle_unavailable' } });
    expect(d.recordReviewBundleRebuilt).not.toHaveBeenCalled();
  });

  test('a legacy actor-less attempt (no acting_user_system_id) never rebuilds unattributed: changed set → 503 and no writes', async () => {
    const d = deps({
      getWriteupRoster: jest.fn(async () => ({
        reviewers: [{
          suggestionId: RECEIVED_ID,
          name: 'Ada Lovelace',
          // The live folder/filename differ from the pinned identity, so the
          // fingerprints diverge and a rebuild would otherwise be attempted.
          reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
          reviewFilename: 'review-v2.pdf',
          reviewReceivedAt: '2026-09-01T10:00:00Z',
        }],
        blockers: [],
      })),
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture({ acting_user_system_id: null })),
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 503, body: { reason: 'review_bundle_unavailable' } });
    expect(d.retainReviewBundle).not.toHaveBeenCalled();
    expect(d.recordReviewBundleRebuilt).not.toHaveBeenCalled();
    expect(d.findDocumentById).not.toHaveBeenCalled();
  });

  test('a legacy actor-less attempt still serves the pinned bundle when the live set is unchanged', async () => {
    const d = deps({
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture({ acting_user_system_id: null })),
      downloadFile: jest.fn(async (driveId, itemId) => (
        driveId === 'bundle-drive' && itemId === 'bundle-item'
          ? { buffer: BUNDLE_BYTES, mimeType: 'application/pdf', filename: 'bundle.pdf', size: BUNDLE_BYTES.length }
          : { buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 }
      )),
    });
    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d);
    expect(file.buffer).toEqual(BUNDLE_BYTES);
    expect(d.retainReviewBundle).not.toHaveBeenCalled();
    expect(d.recordReviewBundleRebuilt).not.toHaveBeenCalled();
  });

  test('a lost-write rebuild (recordReviewBundleRebuilt returns null, e.g. attempt no longer sent) also serves 503', async () => {
    const d = deps({
      getWriteupRoster: jest.fn(async () => ({
        reviewers: [{
          suggestionId: RECEIVED_ID,
          name: 'Ada Lovelace',
          reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
          reviewFilename: 'review-v2.pdf',
          reviewReceivedAt: '2026-09-01T10:00:00Z',
        }],
        blockers: [],
      })),
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
      retainReviewBundle: jest.fn(async () => ({
        snapshot: { documentId: 'd', driveId: 'dr', itemId: 'it', versionId: '1.0', filename: 'f.pdf', size: 1, byteHash: 'a'.repeat(64) },
        assembly: { reviewCount: 1 },
        setFingerprint: 'b'.repeat(64),
      })),
      recordReviewBundleRebuilt: jest.fn(async () => null),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 503, body: { reason: 'review_bundle_unavailable' } });
  });

  test('interleaved rebuilds: the slower writer loses the CAS and serves the winner\'s bytes instead of its own', async () => {
    // Both A (this call) and a concurrent B raced to rebuild the same live
    // set. B's write landed first (recordReviewBundleRebuilt returns null
    // for A's attempt), so A must re-read the current attempt and, because
    // the winner's pinned fingerprint matches the live set A also built for,
    // serve B's bytes rather than clobbering or discarding them.
    const changedRoster = () => ([{
      suggestionId: RECEIVED_ID,
      name: 'Ada Lovelace',
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
      reviewFilename: 'review-v2.pdf',
      reviewReceivedAt: '2026-09-01T10:00:00Z',
    }]);
    const changedSetFingerprint = reviewSetFingerprint([{
      suggestionId: RECEIVED_ID,
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
      reviewFilename: 'review-v2.pdf',
      name: 'Ada Lovelace',
      affiliation: null,
      reviewReceivedAt: '2026-09-01T10:00:00.000Z',
    }]);
    const winnerBytes = Buffer.from('%PDF-winner-b-bundle-bytes');
    const winnerHash = require('crypto').createHash('sha256').update(winnerBytes).digest('hex');

    const getLatestAttempt = jest.fn()
      .mockResolvedValueOnce(bundleAttemptFixture())
      .mockResolvedValueOnce(bundleAttemptFixture({
        review_bundle_set_fingerprint: changedSetFingerprint,
        review_bundle_drive_id: 'winner-drive',
        review_bundle_item_id: 'winner-item',
        review_bundle_byte_hash: winnerHash,
        review_bundle_filename: 'winner-b.pdf',
      }));

    const d = deps({
      getWriteupRoster: jest.fn(async () => ({ reviewers: changedRoster(), blockers: [] })),
      getLatestAttempt,
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
      retainReviewBundle: jest.fn(async () => ({
        snapshot: { documentId: 'a-doc', driveId: 'a-drive', itemId: 'a-item', versionId: '1.0', filename: 'a-loser.pdf', size: 1, byteHash: 'a'.repeat(64) },
        assembly: { reviewCount: 1 },
        setFingerprint: changedSetFingerprint,
      })),
      recordReviewBundleRebuilt: jest.fn(async () => null),
      downloadFile: jest.fn(async (driveId, itemId) => (
        driveId === 'winner-drive' && itemId === 'winner-item'
          ? { buffer: winnerBytes, mimeType: 'application/pdf', filename: 'winner-b.pdf', size: winnerBytes.length }
          : { buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 }
      )),
    });

    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d);

    expect(d.retainReviewBundle).toHaveBeenCalledTimes(1);
    expect(d.recordReviewBundleRebuilt).toHaveBeenCalledTimes(1);
    expect(getLatestAttempt).toHaveBeenCalledTimes(2);
    expect(file.buffer).toEqual(winnerBytes);
    expect(file.filename).toBe('winner-b.pdf');
  });

  test('post-assembly drift: the live set changes again while the (slow) rebuild was running, so the new bundle is never persisted', async () => {
    // First loadLiveReviewsForBundle read triggers the rebuild (differs from
    // the pinned set); by the time assembly finishes, a SECOND read (the
    // post-assembly recheck) shows the live set has drifted again — the
    // rebuild must not be persisted against a set it no longer represents.
    const firstRead = () => ([{
      suggestionId: RECEIVED_ID,
      name: 'Ada Lovelace',
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_y',
      reviewFilename: 'review-v2.pdf',
      reviewReceivedAt: '2026-09-01T10:00:00Z',
    }]);
    const secondRead = () => ([{
      suggestionId: RECEIVED_ID,
      name: 'Ada Lovelace',
      // Drifted again since the first read: yet another folder/filename.
      reviewSharePointFolder: 'Requests/1002379/Reviewer_Uploads/attempt_z',
      reviewFilename: 'review-v3.pdf',
      reviewReceivedAt: '2026-09-01T10:00:00Z',
    }]);
    const getWriteupRoster = jest.fn()
      .mockResolvedValueOnce({ reviewers: firstRead(), blockers: [] })
      .mockResolvedValueOnce({ reviewers: secondRead(), blockers: [] });

    const d = deps({
      getWriteupRoster,
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture()),
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
      retainReviewBundle: jest.fn(async () => ({
        snapshot: { documentId: 'd', driveId: 'dr', itemId: 'it', versionId: '1.0', filename: 'f.pdf', size: 1, byteHash: 'a'.repeat(64) },
        assembly: { reviewCount: 1 },
        setFingerprint: 'b'.repeat(64),
      })),
    });

    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 503, body: { reason: 'review_bundle_unavailable' } });

    expect(d.retainReviewBundle).toHaveBeenCalledTimes(1);
    expect(d.recordReviewBundleRebuilt).not.toHaveBeenCalled();
    expect(getWriteupRoster).toHaveBeenCalledTimes(2);
  });

  // -------------------------------------------------------------------------
  // Final post-download TOCTOU recheck (Codex adversarial review round 2,
  // Step C finding 3): even after the CAS above picks a bundle to serve
  // (unchanged-pinned OR freshly rebuilt/won), the live set can drift AGAIN
  // in the window between that selection and the moment bytes are served.
  // One bounded retry (attempt 2) covers that window; a second miss is 503.
  // -------------------------------------------------------------------------
  function rosterFor(folder, filename) {
    return [{
      suggestionId: RECEIVED_ID,
      name: 'Ada Lovelace',
      reviewSharePointFolder: folder,
      reviewFilename: filename,
      reviewReceivedAt: '2026-09-01T10:00:00Z',
    }];
  }
  function fingerprintFor(folder, filename) {
    return reviewSetFingerprint([{
      suggestionId: RECEIVED_ID,
      reviewSharePointFolder: folder,
      reviewFilename: filename,
      name: 'Ada Lovelace',
      affiliation: null,
      reviewReceivedAt: '2026-09-01T10:00:00.000Z',
    }]);
  }
  // A stateful `getLatestAttempt`/`recordReviewBundleRebuilt` pair: the CAS
  // write only succeeds while its `expectedPrior` still matches the row's
  // CURRENT pinned fingerprint, and a successful write mutates the row that
  // subsequent `getLatestAttempt` calls (including a second loop iteration)
  // see — the same durable-state contract distribution-store.js's real CAS
  // UPDATE has, just in memory.
  function statefulAttemptRow() {
    let row = bundleAttemptFixture();
    return {
      getLatestAttempt: jest.fn(async () => row),
      recordReviewBundleRebuilt: jest.fn(async (operationId, rebuilt, expectedPrior) => {
        if (expectedPrior !== row.review_bundle_set_fingerprint) return null;
        row = {
          ...row,
          review_bundle_document_id: rebuilt.documentId,
          review_bundle_drive_id: rebuilt.driveId,
          review_bundle_item_id: rebuilt.itemId,
          review_bundle_version_id: rebuilt.versionId,
          review_bundle_filename: rebuilt.filename,
          review_bundle_size: rebuilt.size,
          review_bundle_byte_hash: rebuilt.byteHash,
          review_bundle_set_fingerprint: rebuilt.setFingerprint,
          review_bundle_review_count: rebuilt.reviewCount,
        };
        return row;
      }),
    };
  }

  test('a drift discovered only on the final post-download recheck retries once and serves the fresh bundle, not stale pinned bytes (Codex adversarial review round 2, finding 3)', async () => {
    const X_FOLDER = 'Requests/1002379/Reviewer_Uploads/attempt_v1';
    const X_FILE = 'review-v1.pdf';
    const xFingerprint = fingerprintFor(X_FOLDER, X_FILE);
    const xBytes = Buffer.from('%PDF-x-bundle-bytes');
    const xHash = require('crypto').createHash('sha256').update(xBytes).digest('hex');

    const { getLatestAttempt, recordReviewBundleRebuilt } = statefulAttemptRow();
    // Iteration 1's initial read matches the pinned identity (no rebuild) —
    // then, after downloading the pinned bytes, the FINAL recheck sees a
    // drift to X. Every read after the first stays at X, so iteration 2's
    // rebuild (for X) matches on both its own mid-assembly recheck and the
    // final post-download recheck, and serves successfully.
    const getWriteupRoster = jest.fn()
      .mockResolvedValueOnce({ reviewers: defaultRosterReviewers(), blockers: [] })
      .mockResolvedValue({ reviewers: rosterFor(X_FOLDER, X_FILE), blockers: [] });

    const d = deps({
      getWriteupRoster,
      getLatestAttempt,
      recordReviewBundleRebuilt,
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
      retainReviewBundle: jest.fn(async () => ({
        snapshot: {
          documentId: 'x-doc', driveId: 'x-drive', itemId: 'x-item',
          versionId: '1.0', filename: 'x-bundle.pdf', size: xBytes.length, byteHash: xHash,
        },
        assembly: { reviewCount: 1 },
        setFingerprint: xFingerprint,
      })),
      downloadFile: jest.fn(async (driveId, itemId) => {
        if (driveId === 'x-drive' && itemId === 'x-item') {
          return { buffer: xBytes, mimeType: 'application/pdf', filename: 'x-bundle.pdf', size: xBytes.length };
        }
        if (driveId === 'bundle-drive' && itemId === 'bundle-item') {
          return { buffer: BUNDLE_BYTES, mimeType: 'application/pdf', filename: 'bundle.pdf', size: BUNDLE_BYTES.length };
        }
        return { buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 };
      }),
    });

    const file = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d);

    expect(d.retainReviewBundle).toHaveBeenCalledTimes(1);
    expect(recordReviewBundleRebuilt).toHaveBeenCalledTimes(1);
    expect(recordReviewBundleRebuilt.mock.calls[0][2]).toBe(PINNED_SET_FINGERPRINT);
    // The fresh (X) bytes, never the stale pinned BUNDLE_BYTES the first
    // (pre-drift) selection would have served without the final recheck.
    expect(file.buffer).toEqual(xBytes);
  });

  test('a live-set drift on BOTH attempts (every rebuild is stale by the time it is re-checked) serves 503 review_bundle_unavailable rather than stale bytes', async () => {
    const X_FOLDER = 'Requests/1002379/Reviewer_Uploads/attempt_v1';
    const X_FILE = 'review-v1.pdf';
    const Y_FOLDER = 'Requests/1002379/Reviewer_Uploads/attempt_v2';
    const Y_FILE = 'review-v2.pdf';
    const Z_FOLDER = 'Requests/1002379/Reviewer_Uploads/attempt_v3';
    const Z_FILE = 'review-v3.pdf';
    const xFingerprint = fingerprintFor(X_FOLDER, X_FILE);
    const yFingerprint = fingerprintFor(Y_FOLDER, Y_FILE);
    const xBytes = Buffer.from('%PDF-x-bundle-bytes');
    const yBytes = Buffer.from('%PDF-y-bundle-bytes');
    const xHash = require('crypto').createHash('sha256').update(xBytes).digest('hex');
    const yHash = require('crypto').createHash('sha256').update(yBytes).digest('hex');

    const { getLatestAttempt, recordReviewBundleRebuilt } = statefulAttemptRow();
    // Exactly 6 reads (bounded loop of 2, each iteration reading twice for
    // its own rebuild plus once for the final recheck): X, X, Y, Y, Y, Z —
    // iteration 1 rebuilds for X, but the final recheck already sees Y;
    // iteration 2 rebuilds for Y, but the final recheck already sees Z —
    // every rebuild is one step behind the live set by the time it would be
    // served, so the bounded retry is exhausted.
    const getWriteupRoster = jest.fn()
      .mockResolvedValueOnce({ reviewers: rosterFor(X_FOLDER, X_FILE), blockers: [] })
      .mockResolvedValueOnce({ reviewers: rosterFor(X_FOLDER, X_FILE), blockers: [] })
      .mockResolvedValueOnce({ reviewers: rosterFor(Y_FOLDER, Y_FILE), blockers: [] })
      .mockResolvedValueOnce({ reviewers: rosterFor(Y_FOLDER, Y_FILE), blockers: [] })
      .mockResolvedValueOnce({ reviewers: rosterFor(Y_FOLDER, Y_FILE), blockers: [] })
      .mockResolvedValueOnce({ reviewers: rosterFor(Z_FOLDER, Z_FILE), blockers: [] });

    const d = deps({
      getWriteupRoster,
      getLatestAttempt,
      recordReviewBundleRebuilt,
      findDocumentById: jest.fn(async () => ({ records: [sourceRowFixture()] })),
      retainReviewBundle: jest.fn()
        .mockResolvedValueOnce({
          snapshot: {
            documentId: 'x-doc', driveId: 'x-drive', itemId: 'x-item',
            versionId: '1.0', filename: 'x-bundle.pdf', size: xBytes.length, byteHash: xHash,
          },
          assembly: { reviewCount: 1 },
          setFingerprint: xFingerprint,
        })
        .mockResolvedValueOnce({
          snapshot: {
            documentId: 'y-doc', driveId: 'y-drive', itemId: 'y-item',
            versionId: '1.0', filename: 'y-bundle.pdf', size: yBytes.length, byteHash: yHash,
          },
          assembly: { reviewCount: 1 },
          setFingerprint: yFingerprint,
        }),
      downloadFile: jest.fn(async (driveId, itemId) => {
        if (driveId === 'x-drive' && itemId === 'x-item') {
          return { buffer: xBytes, mimeType: 'application/pdf', filename: 'x-bundle.pdf', size: xBytes.length };
        }
        if (driveId === 'y-drive' && itemId === 'y-item') {
          return { buffer: yBytes, mimeType: 'application/pdf', filename: 'y-bundle.pdf', size: yBytes.length };
        }
        return { buffer: Buffer.from('%PDF-'), mimeType: 'application/pdf', filename: 'x.pdf', size: 5 };
      }),
    });

    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 503, body: { reason: 'review_bundle_unavailable' } });

    expect(d.retainReviewBundle).toHaveBeenCalledTimes(2);
    expect(recordReviewBundleRebuilt).toHaveBeenCalledTimes(2);
    expect(recordReviewBundleRebuilt.mock.calls[0][2]).toBe(PINNED_SET_FINGERPRINT);
    expect(recordReviewBundleRebuilt.mock.calls[1][2]).toBe(xFingerprint);
  });

  test('404 for a pre-bundle (legacy) attempt', async () => {
    const d = deps({
      getLatestAttempt: jest.fn(async () => ({ ...bundleAttemptFixture(), review_bundle_drive_id: null, review_bundle_item_id: null })),
    });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
    expect(d.getWriteupRoster).not.toHaveBeenCalled();
  });

  test('404 when there is no sent attempt yet', async () => {
    const d = deps({ getLatestAttempt: jest.fn(async () => null) });
    await expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'review-bundle' }, d))
      .rejects.toMatchObject({ httpStatus: 404 });
  });
});

describe('buildBriefingContext: reviewBundle projection (plan §11, Step C2)', () => {
  test('exposes filename/size/reviewCount/rebuiltAt for a bundled sent attempt', async () => {
    const d = deps({
      getLatestAttempt: jest.fn(async () => bundleAttemptFixture({ review_bundle_rebuilt_at: '2026-09-17T12:00:00Z' })),
    });
    const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
    expect(context.reviewBundle).toEqual({
      member: 'review-bundle',
      filename: 'Example University - Reviews - aaaaaaaa.pdf',
      size: BUNDLE_BYTES.length,
      reviewCount: 1,
      rebuiltAt: '2026-09-17T12:00:00.000Z',
    });
    // Never drive/item ids, byte hashes, or set fingerprints.
    const serialized = JSON.stringify(context.reviewBundle);
    expect(serialized).not.toMatch(/drive|item/i);
    expect(serialized).not.toContain(BUNDLE_BYTE_HASH);
    expect(serialized).not.toContain(PINNED_SET_FINGERPRINT);
  });

  test('is null for a legacy (pre-bundle) attempt and when there is no sent attempt yet', async () => {
    const legacy = deps({
      getLatestAttempt: jest.fn(async () => ({ ...bundleAttemptFixture(), review_bundle_drive_id: null, review_bundle_item_id: null })),
    });
    expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, legacy)).reviewBundle).toBeNull();

    const none = deps({ getLatestAttempt: jest.fn(async () => null) });
    expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, none)).reviewBundle).toBeNull();
  });
});

describe('writeup-docx verifies the governed content hash from the snapshot registry row (plan §12 Finding A)', () => {
  const SNAPSHOT_ID = '77777777-7777-4777-8777-777777777777';
  const SOURCE_DOCUMENT_ID = '88888888-8888-4888-8888-888888888888';
  const GOVERNED = 'gdc1:governed-content-hash';
  // Bytes SharePoint serves after its post-upload rewrite: NOT the pinned
  // docx_byte_hash, so the legacy byte comparison would refuse them.
  const SERVED = Buffer.from('docx+customXml+docProps-repacked');
  const snapshotRow = (overrides = {}) => ({
    wmkf_requestdocumentid: SNAPSHOT_ID,
    _wmkf_request_value: REQUEST_ID,
    wmkf_producer: 'request-workbench-distribution-docx',
    wmkf_operationstatus: 100000001, // READY
    wmkf_lifecyclestate: 100000002, // BOARD_READY
    wmkf_sharepointdriveid: 'd',
    wmkf_sharepointitemid: 'i',
    wmkf_contenthash: GOVERNED,
    _wmkf_sourcedocument_value: SOURCE_DOCUMENT_ID,
    ...overrides,
  });
  const pinned = (overrides = {}) => deps({
    getLatestAttempt: jest.fn(async () => sentAttempt({
      docx_snapshot_document_id: SNAPSHOT_ID,
      source_document_id: SOURCE_DOCUMENT_ID,
      source_content_hash: GOVERNED,
    })),
    downloadFile: jest.fn(async () => ({ buffer: SERVED, mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', filename: 'x.docx', size: SERVED.length })),
    findDocumentById: jest.fn(async () => ({ records: [snapshotRow()] })),
    hashDocx: jest.fn(async () => GOVERNED),
    ...overrides,
  });
  const refuse = (d) => expect(resolveBriefingMember({ requestId: REQUEST_ID, member: 'writeup-docx' }, d))
    .rejects.toMatchObject({ httpStatus: 409, body: { ok: false, reason: 'snapshot_mismatch' } });

  test('serves a rewritten package whose governed content matches the registry row, ignoring the stale byte hash', async () => {
    const d = pinned();
    const docx = await resolveBriefingMember({ requestId: REQUEST_ID, member: 'writeup-docx' }, d);
    expect(docx).toMatchObject({ filename: 'PreSite_1002379.docx', inline: false, size: SERVED.length });
    expect(d.findDocumentById).toHaveBeenCalledWith(SNAPSHOT_ID);
    expect(d.hashDocx).toHaveBeenCalledWith(SERVED);
  });

  test('refuses when the governed content differs from the registry row', async () => {
    await refuse(pinned({ hashDocx: jest.fn(async () => 'gdc1:someone-edited-it') }));
  });

  test('refuses when the registry and served file agree on hash B but the sent attempt is pinned to hash A', async () => {
    const d = pinned({
      getLatestAttempt: jest.fn(async () => sentAttempt({
        docx_snapshot_document_id: SNAPSHOT_ID,
        source_document_id: SOURCE_DOCUMENT_ID,
        source_content_hash: 'gdc1:pinned-hash-a',
      })),
      findDocumentById: jest.fn(async () => ({
        records: [snapshotRow({ wmkf_contenthash: 'gdc1:registry-and-file-hash-b' })],
      })),
      hashDocx: jest.fn(async () => 'gdc1:registry-and-file-hash-b'),
    });
    await refuse(d);
    expect(d.downloadFile).not.toHaveBeenCalled();
    expect(d.hashDocx).not.toHaveBeenCalled();
  });

  test('refuses a snapshot whose source document differs from the sent ledger before any Graph read', async () => {
    const d = pinned({
      findDocumentById: jest.fn(async () => ({
        records: [snapshotRow({
          _wmkf_sourcedocument_value: '99999999-9999-4999-8999-999999999999',
        })],
      })),
    });
    await refuse(d);
    expect(d.downloadFile).not.toHaveBeenCalled();
    expect(d.hashDocx).not.toHaveBeenCalled();
  });

  test('refuses an unparseable package as a mismatch, not a server error', async () => {
    await refuse(pinned({ hashDocx: jest.fn(async () => { throw new Error('not a zip'); }) }));
  });

  test('refuses, before any Graph read, a registry row that is missing, not Ready, superseded, another request\'s, another producer\'s, another drive/item, or has no content hash', async () => {
    const rows = [
      [],
      [snapshotRow({ wmkf_operationstatus: 100000000 })],
      [snapshotRow({ wmkf_lifecyclestate: 100000003 })],
      [snapshotRow({ _wmkf_request_value: '99999999-9999-4999-8999-999999999999' })],
      [snapshotRow({ wmkf_producer: 'request-workbench' })],
      [snapshotRow({ wmkf_producer: 'request-workbench-distribution-pdf' })],
      [snapshotRow({ wmkf_sharepointdriveid: 'other-drive' })],
      [snapshotRow({ wmkf_sharepointitemid: 'other-item' })],
      [snapshotRow({ wmkf_contenthash: null })],
      [snapshotRow(), snapshotRow()],
    ];
    for (const records of rows) {
      const d = pinned({ findDocumentById: jest.fn(async () => ({ records })) });
      await refuse(d);
      expect(d.downloadFile).not.toHaveBeenCalled();
      expect(d.hashDocx).not.toHaveBeenCalled();
    }
  });

  test('serves only when the row is the docx distribution snapshot bound to the pinned drive/item', async () => {
    const d = pinned();
    await resolveBriefingMember({ requestId: REQUEST_ID, member: 'writeup-docx' }, d);
    expect(d.downloadFile).toHaveBeenCalledWith('d', 'i');
  });

  test('an attempt with no registry pointer keeps the byte-hash identity (legacy rows)', async () => {
    const legacy = deps({
      getLatestAttempt: jest.fn(async () => sentAttempt()),
      downloadFile: jest.fn(async () => ({ buffer: SERVED, mimeType: 'application/octet-stream', filename: 'x.docx', size: SERVED.length })),
      hashDocx: jest.fn(async () => GOVERNED),
    });
    await refuse(legacy);
    expect(legacy.findDocumentById).not.toHaveBeenCalled();
    expect(legacy.hashDocx).not.toHaveBeenCalled();
  });
});

// ---- Stage 1 outside-page boundary: only the bound Presentation Transcript and the summary are served ----
const TRANSCRIPT_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
function fileRow(id, artifactType, producer, overrides = {}) {
  return {
    wmkf_requestdocumentid: id, _wmkf_request_value: REQUEST_ID, wmkf_artifacttype: artifactType,
    wmkf_operationstatus: 100000001, wmkf_lifecyclestate: 100000000, wmkf_producer: producer,
    wmkf_sharepointdriveid: `drive-${id}`, wmkf_sharepointitemid: `item-${id}`,
    wmkf_filename: 'material.pdf', wmkf_contenttype: 'application/pdf', wmkf_filesize: 500,
    wmkf_slotversion: 1, createdon: '2026-09-25T12:00:00Z', ...overrides,
  };
}
const REQUEST_DOCUMENT_ARTIFACT_TYPE = {
  RECORDING: 100000005, TRANSCRIPT: 100000006, TRANSCRIPT_SUMMARY: 100000007, PRESENTATION_TRANSCRIPT: 100000012,
  STAFF_DISCUSSION_TRANSCRIPT: 100000013,
};

const PRESENTATION_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SUMMARY_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const REVISION = '33333333-3333-4333-8333-3333333333aa';
const SHA = 'a'.repeat(64);
const PRODUCER = 'meeting-tracker-post-presentation';

function v4Manifest(overrides = {}) {
  const file = (role, contentType) => ({
    siteId: 'site', driveId: `drive-${TRANSCRIPT_ID}`, itemId: `item-${role}`, versionId: 'v1', eTag: 'e1', sha256: SHA,
    size: 10, filename: `t.${role}`, contentType,
  });
  return {
    schemaVersion: 4, requestId: REQUEST_ID, siteVisitActivityId: '22222222-2222-4222-8222-2222222222bb',
    revisionId: REVISION, operationId: REVISION, sourceRevisionId: null, formatterVersion: '4',
    files: { txt: file('txt', 'text/plain; charset=utf-8'), vtt: file('vtt', 'text/vtt; charset=utf-8'), source: file('source', 'application/json') },
    presentationEnd: { endMs: 70_000, confirmedBy: 5, confirmedAt: '2026-10-05T18:00:00.000Z' },
    ...overrides,
  };
}
function fullTranscript(manifest = v4Manifest()) {
  const txt = manifest.files.txt;
  return fileRow(TRANSCRIPT_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT, PRODUCER, {
    wmkf_transcriptbundlejson: JSON.stringify(manifest),
    wmkf_sharepointsiteid: txt.siteId, wmkf_sharepointdriveid: txt.driveId, wmkf_sharepointitemid: txt.itemId,
    wmkf_sharepointversionid: txt.versionId, wmkf_sharepointetag: txt.eTag, wmkf_filename: txt.filename,
    wmkf_contenthash: txt.sha256, wmkf_contenttype: txt.contentType, wmkf_filesize: txt.size,
  });
}
function derivative(endMs = 70_000, overrides = {}) {
  return fileRow(PRESENTATION_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.PRESENTATION_TRANSCRIPT, PRODUCER, {
    wmkf_filename: 'presentation.txt', wmkf_contenttype: 'text/plain', wmkf_filesize: 500, wmkf_sharepointetag: 'e1',
    wmkf_generationkey: presentationTranscriptGenerationKey({ requestId: REQUEST_ID, sourceRevisionId: REVISION, presentationEndMs: endMs }),
    ...overrides,
  });
}
function summaryRow(overrides = {}) {
  return fileRow(SUMMARY_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.TRANSCRIPT_SUMMARY, PRODUCER, {
    wmkf_filename: 'summary.pdf', wmkf_sharepointetag: 'e1',
    wmkf_inputfingerprint: transcriptSummaryBindingFingerprint({ requestId: REQUEST_ID, sourceRevisionId: REVISION, presentationEndMs: 70_000 }),
    ...overrides,
  });
}
function zoomRecording(overrides = {}) {
  return fileRow(RECORDING_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING, PRODUCER, {
    wmkf_sharepointdriveid: null, wmkf_sharepointitemid: null, wmkf_sharepointweburl: null, wmkf_filename: null,
    wmkf_contenttype: null, wmkf_filesize: null, wmkf_externalurl: 'https://zoom.us/rec/share/current?pwd=secret',
    ...overrides,
  });
}
function fileRecording() {
  return fileRow(RECORDING_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.RECORDING, PRODUCER, {
    wmkf_filename: 'recording.mp4', wmkf_contenttype: 'video/mp4',
  });
}
function textMedia(filename = 'presentation.txt', mimeType = 'text/plain', { eTag = 'e1' } = {}) {
  return jest.fn(async (driveId, itemId) => ({
    driveId, itemId, filename, mimeType, malware: null, eTag, downloadUrl: 'https://tenant.sharepoint.com/download?short=1',
  }));
}


function enabledDeps(rows, overrides = {}) {
  return deps({
    presentationSchemaReady: jest.fn(() => true),
    presentationRequestAllowed: jest.fn(() => true),
    findDocuments: jest.fn(async () => ({ records: rows })),
    resolveMediaDownloadUrl: jest.fn(),
    downloadFile: jest.fn(),
    ...overrides,
  });
}
const briefingMember = (id) => `material:${id}`;
async function expectBriefingNotFound(promise) {
  await expect(promise).rejects.toMatchObject({ httpStatus: 404 });
}

test('the default findDocuments opts into the transcript bundle', async () => {
  await _internal.DEFAULT_DEPENDENCIES.findDocuments(REQUEST_ID);
  expect(requestDocumentAdapter.findByRequest).toHaveBeenCalledWith(REQUEST_ID, { includeMeetingTranscriptBundle: true });
});

test('briefing lists only the bound Presentation Transcript and the summary from the post-presentation set, with no internals', async () => {
  const d = enabledDeps([fullTranscript(), derivative(), summaryRow(), fileRecording()]);
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d);
  expect(context.materials.map((m) => m.member).sort()).toEqual([briefingMember(PRESENTATION_ID), briefingMember(SUMMARY_ID)].sort());
  expect(context.materials.find((m) => m.member === briefingMember(PRESENTATION_ID))).toMatchObject({ label: 'Presentation Transcript', backing: 'file' });
  const json = JSON.stringify(context.materials);
  for (const leak of [REVISION, 'presentationEnd', 'generationkey', 'schemaVersion', 'drive-', 'item-']) expect(json).not.toContain(leak);
});

test.each([
  ['a READY full transcript', () => [fullTranscript()]],
  ['a READY SharePoint recording', () => [fileRecording()]],
  ['a READY Zoom recording', () => [zoomRecording()]],
])('briefing: %s is absent from context and 404s on every resolver', async (_label, makeRows) => {
  const d = enabledDeps(makeRows());
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d)).materials).toEqual([]);
  for (const id of [TRANSCRIPT_ID, RECORDING_ID]) {
    await expectBriefingNotFound(resolveBriefingMember({ requestId: REQUEST_ID, member: briefingMember(id) }, d));
    for (const mode of ['open', 'watch', 'download']) {
      await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(id), mode }, d));
    }
  }
  expect(d.resolveMediaDownloadUrl).not.toHaveBeenCalled();
  expect(d.downloadFile).not.toHaveBeenCalled();
});

test('briefing: a bound Presentation Transcript opens by redirect, is never buffered, and never watches', async () => {
  const d = enabledDeps([fullTranscript(), derivative()], { resolveMediaDownloadUrl: textMedia() });
  for (const mode of ['open', 'download']) {
    const result = await resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode }, d);
    expect(result).toMatchObject({ kind: 'file', redirectUrl: 'https://tenant.sharepoint.com/download?short=1' });
  }
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'watch' }, d));
  await expectBriefingNotFound(resolveBriefingMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID) }, d));
  expect(d.downloadFile).not.toHaveBeenCalled();
});

test('briefing: a replaced SharePoint file (live eTag differs from the pinned one) is never served, for the derivative or the summary (Codex finding)', async () => {
  const replaced = enabledDeps([fullTranscript(), derivative(), summaryRow()], { resolveMediaDownloadUrl: textMedia('presentation.txt', 'text/plain', { eTag: 'e2' }) });
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, replaced));
  const replacedSummary = enabledDeps([fullTranscript(), summaryRow()], { resolveMediaDownloadUrl: textMedia('summary.pdf', 'application/pdf', { eTag: 'e2' }) });
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(SUMMARY_ID), mode: 'open' }, replacedSummary));
  // A row that never pinned an eTag fails closed too.
  const unpinned = enabledDeps([fullTranscript(), derivative(70_000, { wmkf_sharepointetag: null })], { resolveMediaDownloadUrl: textMedia() });
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, unpinned));
  const noLiveTag = enabledDeps([fullTranscript(), derivative()], { resolveMediaDownloadUrl: textMedia('presentation.txt', 'text/plain', { eTag: null }) });
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, noLiveTag));
});

test('briefing: the summary opens only as text/pdf/docx', async () => {
  const ok = enabledDeps([fullTranscript(), summaryRow()], { resolveMediaDownloadUrl: textMedia('summary.pdf', 'application/pdf') });
  await expect(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(SUMMARY_ID), mode: 'open' }, ok))
    .resolves.toMatchObject({ kind: 'file' });
  const video = enabledDeps([fullTranscript(), summaryRow()], { resolveMediaDownloadUrl: textMedia('summary.mp4', 'video/mp4') });
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(SUMMARY_ID), mode: 'open' }, video));
});

test('briefing: a derivative whose boundary moved is omitted at context and 404s at open', async () => {
  const moved = v4Manifest({ presentationEnd: { endMs: 65_000, confirmedBy: 5, confirmedAt: '2026-10-05T18:30:00.000Z' } });
  const d = enabledDeps([fullTranscript(moved), derivative(70_000)], { resolveMediaDownloadUrl: textMedia() });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d)).materials).toEqual([]);
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, d));
  expect(d.resolveMediaDownloadUrl).not.toHaveBeenCalled();
});

test('briefing: a derivative whose key matches but whose transcript has a v3 manifest, no manifest, or no boundary is omitted', async () => {
  const v3 = v4Manifest({ schemaVersion: 3, formatterVersion: '3' });
  delete v3.presentationEnd;
  const transcripts = [
    fullTranscript(v3),
    { ...fullTranscript(), wmkf_transcriptbundlejson: null },
    fullTranscript(v4Manifest({ presentationEnd: null })),
  ];
  for (const transcript of transcripts) {
    const d = enabledDeps([transcript, derivative()], { resolveMediaDownloadUrl: textMedia() });
    expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d)).materials).toEqual([]);
    await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, d));
  }
});

test('briefing: a derivative with no transcript winner, or from another producer, is omitted', async () => {
  const alone = enabledDeps([derivative()], { resolveMediaDownloadUrl: textMedia() });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, alone)).materials).toEqual([]);
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, alone));
  const foreign = enabledDeps([fullTranscript(), derivative(70_000, { wmkf_producer: 'someone-else' })], { resolveMediaDownloadUrl: textMedia() });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, foreign)).materials).toEqual([]);
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, foreign));
});

test('briefing: a Ready, file-backed Staff Discussion Transcript is never listed or served, on the enabled or the legacy path', async () => {
  const DISCUSSION_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  const discussion = fileRow(DISCUSSION_ID, REQUEST_DOCUMENT_ARTIFACT_TYPE.STAFF_DISCUSSION_TRANSCRIPT, PRODUCER, {
    wmkf_filename: 'discussion.txt', wmkf_contenttype: 'text/plain', wmkf_filesize: 500, wmkf_sharepointetag: 'e1',
    wmkf_generationkey: staffDiscussionTranscriptGenerationKey({ requestId: REQUEST_ID, sourceRevisionId: REVISION, presentationEndMs: 70_000 }),
  });
  const enabled = enabledDeps([fullTranscript(), derivative(), discussion], { resolveMediaDownloadUrl: textMedia('discussion.txt') });
  const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, enabled);
  expect(context.materials.map((item) => item.member)).not.toContain(briefingMember(DISCUSSION_ID));
  for (const mode of ['open', 'download', 'watch']) {
    await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(DISCUSSION_ID), mode }, enabled));
  }
  await expectBriefingNotFound(resolveBriefingMember({ requestId: REQUEST_ID, member: briefingMember(DISCUSSION_ID) }, enabled));
  const legacy = deps({ findDocuments: jest.fn(async () => ({ records: [discussion, { ...discussion, wmkf_producer: 'legacy-producer' }] })) });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, legacy)).materials).toEqual([]);
  await expectBriefingNotFound(resolveBriefingMember({ requestId: REQUEST_ID, member: briefingMember(DISCUSSION_ID) }, legacy));
  expect(legacy.downloadFile).not.toHaveBeenCalled();
  expect(enabled.downloadFile).not.toHaveBeenCalled();
});

test('briefing: an external (Zoom) backing on a Presentation Transcript is never served', async () => {
  const zoomish = derivative(70_000, {
    wmkf_sharepointdriveid: null, wmkf_sharepointitemid: null,
    wmkf_externalurl: 'https://zoom.us/rec/share/current?pwd=secret',
  });
  const d = enabledDeps([fullTranscript(), zoomish]);
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d)).materials).toEqual([]);
  await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, d));
});

test('briefing: post-presentation file resolver stays malware-fail-closed and drive/item-bound', async () => {
  const base = { driveId: `drive-${PRESENTATION_ID}`, itemId: `item-${PRESENTATION_ID}`, downloadUrl: 'https://microsoft.example/download', filename: 'presentation.txt', mimeType: 'text/plain', malware: null };
  for (const bad of [{ malware: {} }, { driveId: 'other-drive' }, { itemId: 'other-item' }, { mimeType: 'text/html' }, { filename: 'presentation.html' }]) {
    const d = enabledDeps([fullTranscript(), derivative()], { resolveMediaDownloadUrl: jest.fn(async () => ({ ...base, ...bad })) });
    await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, d));
  }
});

test('briefing: legacy (post-presentation disabled) path never serves a Presentation Transcript, full transcript, or recording', async () => {
  const legacyTranscript = { ...fullTranscript(), wmkf_producer: 'legacy-producer' };
  const legacyPresentation = { ...derivative(), wmkf_producer: 'legacy-producer' };
  const legacyRecording = { ...fileRecording(), wmkf_producer: 'legacy-producer' };
  const d = deps({ findDocuments: jest.fn(async () => ({ records: [legacyTranscript, legacyPresentation, legacyRecording] })) });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d)).materials).toEqual([]);
  for (const id of [TRANSCRIPT_ID, PRESENTATION_ID, RECORDING_ID]) {
    await expectBriefingNotFound(resolveBriefingMember({ requestId: REQUEST_ID, member: briefingMember(id) }, d));
  }
  expect(d.downloadFile).not.toHaveBeenCalled();
});

test.each([
  ['has no binding fingerprint', () => [fullTranscript(), summaryRow({ wmkf_inputfingerprint: null })]],
  ['was made from another revision', () => [fullTranscript(), summaryRow({ wmkf_inputfingerprint: transcriptSummaryBindingFingerprint({
    requestId: REQUEST_ID, sourceRevisionId: '33333333-3333-4333-8333-3333333333bb', presentationEndMs: 70_000 }) })]],
  ['was made at another boundary', () => [fullTranscript(), summaryRow({ wmkf_inputfingerprint: transcriptSummaryBindingFingerprint({
    requestId: REQUEST_ID, sourceRevisionId: REVISION, presentationEndMs: 65_000 }) })]],
  ['has no confirmed boundary to bind to', () => [fullTranscript(v4Manifest({ presentationEnd: null })), summaryRow()]],
  ['has no transcript at all', () => [summaryRow()]],
])('briefing: a summary that %s is omitted at context and 404s on open and download', async (_label, makeRows) => {
  const deps = enabledDeps(makeRows(), { resolveMediaDownloadUrl: textMedia('summary.pdf', 'application/pdf') });
  expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, deps)).materials.map((item) => item.member)).not.toContain(`material:${SUMMARY_ID}`);
  for (const mode of ['open', 'download']) {
    await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(SUMMARY_ID), mode }, deps));
  }
  expect(deps.resolveMediaDownloadUrl).not.toHaveBeenCalled();
});


// ---- Stage 4: Presentation Video (100000011) ------------------------------------------------------------------
describe('briefing presentation video', () => {
  const vf = require('../helpers/presentation-video-fixtures.js');
  const videoMedia = (over = {}) => jest.fn(async (driveId, itemId) => ({
    driveId, itemId, filename: 'presentation-video.mp4', mimeType: 'video/mp4', malware: null, eTag: 'video-etag-1',
    downloadUrl: 'https://tenant.sharepoint.com/download?short=1', ...over,
  }));
  const bound = () => [vf.transcriptRow(), vf.recordingRow(), vf.videoRow()];
  const open = (d, mode, id = vf.VIDEO_ID) => resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(id), mode }, d);

  test('REQUEST_ID matches the shared fixtures', () => { expect(REQUEST_ID).toBe(vf.REQUEST_ID); });

  test('only a bound video lists (media, canWatch); the full Recording and an unapproved cut never list', async () => {
    const context = await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, enabledDeps(bound()));
    expect(context.materials).toHaveLength(1);
    expect(context.materials[0]).toMatchObject({ member: briefingMember(vf.VIDEO_ID), label: 'Presentation Video', media: true, canWatch: true, backing: 'file' });
    const json = JSON.stringify(context.materials);
    for (const leak of ['full-recording', vf.RECORDING_ID, 'rec-item', 'video-item', 'video-etag-1', 'drive']) expect(json).not.toContain(leak);
    expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, enabledDeps([vf.transcriptRow(), vf.recordingRow()]))).materials).toEqual([]);
  });

  test('the full Recording never opens, with or without an approved video', async () => {
    for (const rows of [[vf.recordingRow()], bound()]) {
      const d = enabledDeps(rows, { resolveMediaDownloadUrl: videoMedia() });
      for (const mode of ['open', 'watch', 'download']) await expectBriefingNotFound(open(d, mode, vf.RECORDING_ID));
      await expectBriefingNotFound(resolveBriefingMember({ requestId: REQUEST_ID, member: briefingMember(vf.RECORDING_ID) }, d));
    }
  });

  test.each([
    ['transcript republished', () => [vf.transcriptRow(vf.manifest({ revisionId: vf.OTHER_REVISION, operationId: vf.OTHER_REVISION, sourceRevisionId: vf.REVISION })), vf.recordingRow(), vf.videoRow()]],
    ['boundary moved', () => [vf.transcriptRow(vf.manifest({ presentationEnd: { endMs: 1000, confirmedBy: 5, confirmedAt: '2026-10-05T19:00:00.000Z' } })), vf.recordingRow(), vf.videoRow()]],
    ['recording replaced', () => [vf.transcriptRow(), vf.recordingRow({ wmkf_requestdocumentid: vf.OTHER_RECORDING_ID }), vf.videoRow()]],
    ['no transcript row (Stage 5 fail-closed)', () => [vf.recordingRow(), vf.videoRow()]],
  ])('a stale video (%s) is omitted at listing and 404s at open, watch and download', async (_l, makeRows) => {
    const d = enabledDeps(makeRows(), { resolveMediaDownloadUrl: videoMedia() });
    expect((await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, d)).materials).toEqual([]);
    for (const mode of ['open', 'watch', 'download']) await expectBriefingNotFound(open(d, mode));
    expect(d.resolveMediaDownloadUrl).not.toHaveBeenCalled();
  });

  test('a bound video opens, watches and downloads by redirect (MP4, pinned eTag); the buffering document route still refuses it', async () => {
    for (const mode of ['open', 'watch', 'download']) {
      expect(await open(enabledDeps(bound(), { resolveMediaDownloadUrl: videoMedia() }), mode))
        .toMatchObject({ kind: 'file', mimeType: 'video/mp4', redirectUrl: 'https://tenant.sharepoint.com/download?short=1' });
    }
    await expectBriefingNotFound(open(enabledDeps(bound(), { resolveMediaDownloadUrl: videoMedia({ eTag: 'video-etag-2' }) }), 'watch'));
    for (const over of [{ mimeType: 'text/plain' }, { filename: 'presentation-video.txt' }, { malware: { x: 1 } }]) {
      await expectBriefingNotFound(open(enabledDeps(bound(), { resolveMediaDownloadUrl: videoMedia(over) }), 'open'));
    }
    const d = enabledDeps(bound(), { resolveMediaDownloadUrl: videoMedia() });
    await expectBriefingNotFound(resolveBriefingMember({ requestId: REQUEST_ID, member: briefingMember(vf.VIDEO_ID) }, d));
    expect(d.downloadFile).not.toHaveBeenCalled();
  });

  test('MP4 stays refused for transcripts, and watch stays refused for transcripts', async () => {
    const d = enabledDeps([fullTranscript(), derivative()], { resolveMediaDownloadUrl: textMedia('presentation.mp4', 'video/mp4') });
    await expectBriefingNotFound(resolveBriefingMediaMember({ requestId: REQUEST_ID, member: briefingMember(PRESENTATION_ID), mode: 'open' }, d));
  });
});

test('the page title is the institution AKA, then the account name, then the formatted applicant name (AKA rule, 2026-12-19)', async () => {
  const titled = async (getAccount) => (await buildBriefingContext({ requestId: REQUEST_ID, link: LINK }, deps({ getAccount }))).title;
  expect(await titled(jest.fn(async () => ({ name: 'Trustees of Example University', akoya_aka: ' Example U ' })))).toBe('Example U');
  expect(await titled(jest.fn(async () => ({ name: 'Trustees of Example University', akoya_aka: ' ' })))).toBe('Trustees of Example University');
});
