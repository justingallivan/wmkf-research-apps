/** @jest-environment node */
/**
 * Factory clones of J27 intake requests (owner, 2026-12-03). Under the current
 * copy policy a clone into a J27-or-later cycle:
 *   - recognises a J27 source's files: the staff version at the root of the
 *     active request folder and the Submission-Documents files (narrative,
 *     bibliography, biosketches, other support, collaboration letters,
 *     graphical abstract);
 *   - copies the staff version to the destination root as
 *     TEST_Staff-Version_<n>.pdf, where the app finds it;
 *   - writes no pre-J27 Phase I description or budget files, and moves the
 *     biosketches to Submission-Documents;
 *   - builds Reviewer Materials/Proposal_<n>.pdf from the narrative and
 *     bibliography when the source has no reviewer copy;
 *   - journals only names the ledger accepts (migration 119).
 * The earlier policy's planning is pinned in test-request-narrative-bibliography.test.js.
 */
import crypto from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import {
  BUILT_REVIEWER_PROPOSAL_KIND,
  COPY_POLICY_2026_09_23,
  NARRATIVE_BIBLIOGRAPHY_KIND,
  SANDBOX_REHEARSAL_COPY_POLICY,
  bundleManifestFileCountOk,
  copyBundleFiles,
  planBundleFileCopies,
  verifyCopiedFiles,
} from '../../lib/services/test-requests/bundle-file-copy.js';
import { discoverTestRequestSourceDocuments } from '../../lib/services/test-requests/admin-preview-service.js';
import {
  REVIEWER_PROPOSAL_BUILT,
  computeRunPlanDigest,
  manifestBuildsReviewerProposal,
} from '../../lib/services/test-requests/basic-clone-steps.js';
import { assertLedgerReceipt } from '../../lib/services/test-requests/run-ledger.js';
import { listProposalDocuments } from '../../lib/services/workbench-proposal-documents.js';
import { isReviewerProposalFile } from '../../lib/external/reviewer-materials.js';
import { findPreSiteProposalNarrativeLocation, flattenFileCopyEntry } from '../../lib/services/test-requests/run-runner.js';
import { GraphService } from '../../lib/services/graph-service.js';
import { getRequestSharePointBuckets } from '../../lib/utils/sharepoint-buckets.js';

// Only the app reader's folder lookup is replaced; its matching runs for real.
jest.mock('../../lib/utils/sharepoint-buckets.js', () => ({ getRequestSharePointBuckets: jest.fn() }));

const SITE = { key: 'akoyago-shared', hostname: 'appriver3651007194.sharepoint.com', pathname: '/sites/akoyago' };
const SOURCE_NUMBER = '1003546';
const SOURCE_ROOT = `${SOURCE_NUMBER}_872C1CD5DF2D40BEBE447E7668F0B44F`;
const DEST_NUMBER = '1003600';
const DEST_ROOT = `${DEST_NUMBER}_AAAAAAAAAAAA4AAA8AAAAAAAAAAAAAAA`;
const J27 = 'single-submission';
const PDF = 'application/pdf';
const hash = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

let NARRATIVE;
let BIBLIOGRAPHY;
const STAFF = Buffer.from('%PDF-1.7 staff version');
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
beforeAll(async () => {
  const make = async (pages) => {
    const pdf = await PDFDocument.create();
    for (let i = 0; i < pages; i += 1) pdf.addPage([100 + i, 100]);
    return Buffer.from(await pdf.save());
  };
  NARRATIVE = await make(2);
  BIBLIOGRAPHY = await make(1);
});

// A Graph item id of the real shape (the ledger receipt grammar checks it)
// from a short fixture name.
const graphId = (short) => `01${short.toUpperCase().padEnd(32, 'Q')}`;
function bundleDoc(kind, itemId, folder, name, buffer, mimeType = PDF) {
  return {
    id: `inv-${itemId}`, kind, library: 'akoya_request', folder, name, driveId: 'snapshot-drive', graphItemId: graphId(itemId),
    sharePointSite: SITE, size: buffer.length, mimeType, eTag: `"etag-${itemId}"`, versionId: '1.0', contentHash: hash(buffer),
  };
}
const bundleOf = (documents) => ({ source: { request: { akoya_requestnum: SOURCE_NUMBER } }, documents });

// A source shaped like 1003546 (Connor's intake), at its 2026-12-03 listing.
function intakeBundle({ withReviewer = false } = {}) {
  const sub = `${SOURCE_ROOT}/Submission-Documents`;
  return bundleOf([
    bundleDoc('staffVersion', 'staff', SOURCE_ROOT, `Test 1_Biochemistry_Staff-Version_${SOURCE_NUMBER}.pdf`, STAFF),
    bundleDoc('proposalNarrative', 'n', sub, `Project-Narrative_${SOURCE_NUMBER}.pdf`, Buffer.alloc(1)),
    bundleDoc('proposalBibliography', 'b', sub, `Bibliography_${SOURCE_NUMBER}.pdf`, Buffer.alloc(1)),
    bundleDoc('biosketches', 'bio', sub, `Biosketches_${SOURCE_NUMBER}.pdf`, Buffer.alloc(2)),
    bundleDoc('otherSupport', 'os', sub, `Other-Support_${SOURCE_NUMBER}.pdf`, Buffer.alloc(3)),
    bundleDoc('graphicalAbstract', 'ga', sub, `Graphical-Abstract_${SOURCE_NUMBER}.png`, PNG, 'image/png'),
    ...(withReviewer ? [bundleDoc('reviewerProposal', 'rp', `${SOURCE_ROOT}/Reviewer Materials`, `Proposal_${SOURCE_NUMBER}.pdf`, Buffer.alloc(4))] : []),
  ]);
}

// An older-layout source (Phase I files, AI Materials narrative/bibliography, a reviewer copy).
function olderBundle() {
  return bundleOf([
    bundleDoc('projectDescription', 'pd', `${SOURCE_ROOT}/Phase I`, 'ProjectDescription.pdf', Buffer.alloc(1)),
    bundleDoc('biosketches', 'bio', `${SOURCE_ROOT}/Phase I`, 'Biosketches.pdf', Buffer.alloc(2)),
    bundleDoc('projectBudget', 'pb', `${SOURCE_ROOT}/Phase I`, 'ProjectBudget.pdf', Buffer.alloc(3)),
    bundleDoc('projectBudgetSpreadsheet', 'xl', `${SOURCE_ROOT}/Phase I`, 'Project Budget spreadsheet.xlsx', Buffer.alloc(4),
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'),
    bundleDoc('reviewerProposal', 'rp', `${SOURCE_ROOT}/Reviewer Materials`, `Proposal_${SOURCE_NUMBER}.pdf`, Buffer.alloc(5)),
    bundleDoc('proposalNarrative', 'n', `${SOURCE_ROOT}/AI Materials`, `ProposalNarrative_${SOURCE_NUMBER}.pdf`, Buffer.alloc(6)),
    bundleDoc('proposalBibliography', 'b', `${SOURCE_ROOT}/AI Materials`, `ProposalBibliography_${SOURCE_NUMBER}.pdf`, Buffer.alloc(7)),
  ]);
}

const destinations = (plan) => plan.map((file) => [file.kind, file.destination.folder, file.destination.filename]);

describe('the export recognises a J27 intake source', () => {
  function discover(files, buckets = [{ library: 'akoya_request', folder: SOURCE_ROOT, source: 'dynamics' }]) {
    return discoverTestRequestSourceDocuments({ akoya_requestid: 'req-1', akoya_requestnum: SOURCE_NUMBER }, {
      getRequestSharePointBuckets: jest.fn(async () => buckets),
      listFiles: jest.fn(async (library, root) => files
        .filter(([bucketRoot]) => bucketRoot === root)
        .map(([bucketRoot, folder, name, mimeType = PDF], index) => ({
          id: `item-${root}-${index}`, folder: folder ? `${bucketRoot}/${folder}` : bucketRoot, name, size: 10, mimeType,
        }))),
    });
  }

  test("1003546's folder yields the staff version and the Submission-Documents files, and nothing else", async () => {
    const { documents, errors } = await discover([
      [SOURCE_ROOT, '', `Test 1_Biochemistry_Staff-Version_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'AI Materials', `Narrative-Bibliography_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', `Bibliography_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', `Biosketches_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', `Cover-Page_${SOURCE_NUMBER}.docx`],
      [SOURCE_ROOT, 'Submission-Documents', `Front-Matter_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', `Graphical-Abstract_${SOURCE_NUMBER}.png`, 'image/png'],
      [SOURCE_ROOT, 'Submission-Documents', `Graphical-Abstract-Page_${SOURCE_NUMBER}.docx`],
      [SOURCE_ROOT, 'Submission-Documents', `Other-Support_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', `Project-Abstract-Page_${SOURCE_NUMBER}.docx`],
      [SOURCE_ROOT, 'Submission-Documents', `Project-Narrative_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', 'Research Proposal_2026-11-21T01-01-24Z.pdf'],
      [SOURCE_ROOT, 'Submission-Documents', `Summary_${SOURCE_NUMBER}.docx`],
    ]);
    expect(errors).toEqual([]);
    expect(documents.map((document) => [document.kind, document.name]).sort()).toEqual([
      ['biosketches', `Biosketches_${SOURCE_NUMBER}.pdf`],
      ['graphicalAbstract', `Graphical-Abstract_${SOURCE_NUMBER}.png`],
      ['otherSupport', `Other-Support_${SOURCE_NUMBER}.pdf`],
      ['proposalBibliography', `Bibliography_${SOURCE_NUMBER}.pdf`],
      ['proposalNarrative', `Project-Narrative_${SOURCE_NUMBER}.pdf`],
      ['staffVersion', `Test 1_Biochemistry_Staff-Version_${SOURCE_NUMBER}.pdf`],
    ]);
  });

  test('a staff-version name counts only at the root of the active request folder', async () => {
    const archive = { library: 'RequestArchive1', folder: SOURCE_ROOT, source: 'archive' };
    const { documents } = await discover([
      [SOURCE_ROOT, 'Submission-Documents', `X_Staff-Version_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, '', `X_Staff-Version_1000001.pdf`],
      [SOURCE_ROOT, '', `_Staff-Version_${SOURCE_NUMBER}.pdf`],
    ], [{ library: 'akoya_request', folder: SOURCE_ROOT, source: 'dynamics' }, archive]);
    expect(documents).toEqual([]);
  });

  test('the J27 biosketches are preferred over an older Phase I copy', async () => {
    const { documents } = await discover([
      [SOURCE_ROOT, 'Phase I', 'Biosketches.pdf'],
      [SOURCE_ROOT, 'Submission-Documents', `Biosketches_${SOURCE_NUMBER}.pdf`],
    ]);
    expect(documents.map((document) => document.name)).toEqual([`Biosketches_${SOURCE_NUMBER}.pdf`]);
  });

  // Codex review 2026-12-03: Phase II and Submission-Documents were both
  // "preferred", so the item id broke the tie. Both listing orders (and so
  // both item-id orders) must choose the J27 submission.
  test.each([['Phase II first', false], ['Submission-Documents first', true]])(
    'the J27 submission narrative and bibliography win over Phase II originals (%s)', async (_label, submissionFirst) => {
      const phaseTwo = [[SOURCE_ROOT, 'Phase II', 'Project Narrative.pdf'], [SOURCE_ROOT, 'Phase II', 'Bibliography.pdf']];
      const submission = [
        [SOURCE_ROOT, 'Submission-Documents', `Project-Narrative_${SOURCE_NUMBER}.pdf`],
        [SOURCE_ROOT, 'Submission-Documents', `Bibliography_${SOURCE_NUMBER}.pdf`],
      ];
      const { documents } = await discover(submissionFirst ? [...submission, ...phaseTwo] : [...phaseTwo, ...submission]);
      expect(documents.map((document) => [document.kind, document.name]).sort()).toEqual([
        ['proposalBibliography', `Bibliography_${SOURCE_NUMBER}.pdf`],
        ['proposalNarrative', `Project-Narrative_${SOURCE_NUMBER}.pdf`],
      ]);
    },
  );

  // Codex review 2026-12-03 (round 2): only what the app would read unambiguously.
  test('with two active request folders, neither root offers a staff version', async () => {
    const other = '1003546_BBBBBBBBBBBB4BBB8BBBBBBBBBBBBBBB';
    const { documents } = await discover([
      [other, '', `X_Staff-Version_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', `Other-Support_${SOURCE_NUMBER}.pdf`],
    ], [
      { library: 'akoya_request', folder: SOURCE_ROOT, source: 'dynamics' },
      { library: 'akoya_request', folder: other, source: 'dynamics' },
    ]);
    expect(documents.map((document) => document.kind)).toEqual(['otherSupport']);
  });

  test('a PNG and a JPEG graphical abstract together offer neither; two staff versions offer neither', async () => {
    const { documents } = await discover([
      [SOURCE_ROOT, 'Submission-Documents', `Graphical-Abstract_${SOURCE_NUMBER}.png`, 'image/png'],
      [SOURCE_ROOT, 'Submission-Documents', `Graphical-Abstract_${SOURCE_NUMBER}.jpg`, 'image/jpeg'],
      [SOURCE_ROOT, '', `A_Staff-Version_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, '', `B_Staff-Version_${SOURCE_NUMBER}.pdf`],
      [SOURCE_ROOT, 'Submission-Documents', `Other-Support_${SOURCE_NUMBER}.pdf`],
    ]);
    expect(documents.map((document) => document.kind)).toEqual(['otherSupport']);
  });

  test('a Submission-Documents file in a nested copy is not offered', async () => {
    const { documents } = await discover([[SOURCE_ROOT, 'backup/Submission-Documents', `Other-Support_${SOURCE_NUMBER}.pdf`]]);
    expect(documents).toEqual([]);
  });
});

describe('planning a clone of a J27 intake source (current policy, J27 layout)', () => {
  test('lands every file where the app reads it, builds the reviewer copy, and ends with Narrative-Bibliography', () => {
    const plan = planBundleFileCopies(intakeBundle(), { destinationRequestNumber: DEST_NUMBER, destinationLayout: J27 });
    const copied = destinations(plan.slice(0, -2)).sort();
    expect(copied).toEqual([
      ['biosketches', 'Submission-Documents', `Biosketches_${DEST_NUMBER}.pdf`],
      ['graphicalAbstract', 'Submission-Documents', `Graphical-Abstract_${DEST_NUMBER}.png`],
      ['otherSupport', 'Submission-Documents', `Other-Support_${DEST_NUMBER}.pdf`],
      ['proposalBibliography', 'Submission-Documents', `Bibliography_${DEST_NUMBER}.pdf`],
      ['proposalNarrative', 'Submission-Documents', `Project-Narrative_${DEST_NUMBER}.pdf`],
      ['staffVersion', '', `TEST_Staff-Version_${DEST_NUMBER}.pdf`],
    ]);
    expect(destinations(plan.slice(-2))).toEqual([
      [BUILT_REVIEWER_PROPOSAL_KIND, 'Reviewer Materials', `Proposal_${DEST_NUMBER}.pdf`],
      [NARRATIVE_BIBLIOGRAPHY_KIND, 'AI Materials', `Narrative-Bibliography_${DEST_NUMBER}.pdf`],
    ]);
    expect(plan.at(-2).derivedFrom).toMatchObject({ narrative: { graphItemId: graphId('n') }, bibliography: { graphItemId: graphId('b') } });
    // The reviewer portal serves the built copy: its own check accepts it.
    const built = plan.at(-2).destination;
    expect(isReviewerProposalFile(`${DEST_ROOT}/${built.folder}`, built.filename, DEST_NUMBER)).toBe(true);
  });

  test('a source with its own reviewer copy gets it copied, not built', () => {
    const plan = planBundleFileCopies(intakeBundle({ withReviewer: true }), { destinationRequestNumber: DEST_NUMBER, destinationLayout: J27 });
    expect(plan.filter((file) => file.kind === BUILT_REVIEWER_PROPOSAL_KIND)).toEqual([]);
    expect(destinations(plan.filter((file) => file.kind === 'reviewerProposal')))
      .toEqual([['reviewerProposal', 'Reviewer Materials', `Proposal_${DEST_NUMBER}.pdf`]]);
  });

  test('without a destination number every destination is a template', () => {
    const plan = planBundleFileCopies(intakeBundle(), { destinationLayout: J27 });
    expect(plan.every((file) => file.destination.filename === null && file.destination.filenameTemplate)).toBe(true);
    expect(plan.find((file) => file.kind === 'staffVersion').destination.filenameTemplate).toBe('TEST_Staff-Version_{new-request-number}.pdf');
    expect(plan.find((file) => file.kind === 'graphicalAbstract').destination.filenameTemplate).toBe('Graphical-Abstract_{new-request-number}.png');
  });

  test('a pre-J27 destination cycle uses its own layout and omits the J27-only files', () => {
    const plan = planBundleFileCopies(intakeBundle(), { destinationRequestNumber: DEST_NUMBER });
    expect(destinations(plan).sort()).toEqual([
      ['biosketches', 'Phase I', 'Biosketches.pdf'],
      ['proposalBibliography', 'AI Materials', `ProposalBibliography_${DEST_NUMBER}.pdf`],
      ['proposalNarrative', 'AI Materials', `ProposalNarrative_${DEST_NUMBER}.pdf`],
    ]);
  });
});

describe('planning a clone of an older-layout source (current policy, J27 layout)', () => {
  test('writes no Phase I description or budget files, moves the biosketches, and keeps the source reviewer copy', () => {
    const plan = planBundleFileCopies(olderBundle(), { destinationRequestNumber: DEST_NUMBER, destinationLayout: J27 });
    expect(destinations(plan).sort()).toEqual([
      ['biosketches', 'Submission-Documents', `Biosketches_${DEST_NUMBER}.pdf`],
      [NARRATIVE_BIBLIOGRAPHY_KIND, 'AI Materials', `Narrative-Bibliography_${DEST_NUMBER}.pdf`],
      ['proposalBibliography', 'Submission-Documents', `Bibliography_${DEST_NUMBER}.pdf`],
      ['proposalNarrative', 'Submission-Documents', `Project-Narrative_${DEST_NUMBER}.pdf`],
      ['reviewerProposal', 'Reviewer Materials', `Proposal_${DEST_NUMBER}.pdf`],
    ]);
    expect(plan.some((file) => file.kind === 'staffVersion')).toBe(false);
  });

  test('the earlier policy still plans every bundle document as before (runs reserved under it)', () => {
    const plan = planBundleFileCopies(olderBundle(), { destinationRequestNumber: DEST_NUMBER, destinationLayout: J27, policy: COPY_POLICY_2026_09_23 });
    expect(plan.map((file) => file.kind).sort()).toEqual([
      'biosketches', NARRATIVE_BIBLIOGRAPHY_KIND, 'projectBudget', 'projectBudgetSpreadsheet', 'projectDescription',
      'proposalBibliography', 'proposalNarrative', 'reviewerProposal',
    ]);
    expect(plan.find((file) => file.kind === 'biosketches').destination).toMatchObject({ folder: 'Phase I', filename: 'Biosketches.pdf' });
  });

  test('the earlier policy refuses a bundle holding J27 intake kinds', () => {
    expect(() => planBundleFileCopies(intakeBundle(), { destinationLayout: J27, policy: COPY_POLICY_2026_09_23 }))
      .toThrow(/SOURCE_DOCUMENT_KIND_UNSUPPORTED/);
  });
});

describe('file types are bound to their kind', () => {
  const sub = `${SOURCE_ROOT}/Submission-Documents`;
  test.each([
    ['a graphical abstract carrying a PDF type', bundleDoc('graphicalAbstract', 'ga', sub, `Graphical-Abstract_${SOURCE_NUMBER}.png`, PNG, PDF)],
    ['a .png graphical abstract carrying a JPEG type', bundleDoc('graphicalAbstract', 'ga', sub, `Graphical-Abstract_${SOURCE_NUMBER}.png`, PNG, 'image/jpeg')],
    ['a narrative carrying an image type', bundleDoc('proposalNarrative', 'n', sub, `Project-Narrative_${SOURCE_NUMBER}.pdf`, PNG, 'image/png')],
    ['a staff version carrying an image type', bundleDoc('staffVersion', 'staff', SOURCE_ROOT, `X_Staff-Version_${SOURCE_NUMBER}.pdf`, PNG, 'image/png')],
  ])('refuses %s', (_label, document) => {
    expect(() => planBundleFileCopies(bundleOf([document]), { destinationLayout: J27 })).toThrow(/FILE_TYPE_UNSUPPORTED/);
  });

  test('a .jpg graphical abstract keeps its extension', () => {
    const jpeg = bundleDoc('graphicalAbstract', 'ga', sub, `Graphical-Abstract_${SOURCE_NUMBER}.jpg`, Buffer.from([0xff, 0xd8, 0xff, 1]), 'image/jpeg');
    const [file] = planBundleFileCopies(bundleOf([jpeg]), { destinationRequestNumber: DEST_NUMBER, destinationLayout: J27 });
    expect(file.destination.filename).toBe(`Graphical-Abstract_${DEST_NUMBER}.jpg`);
  });

  test.each([
    ['a staff version under another request number', bundleDoc('staffVersion', 'staff', SOURCE_ROOT, 'X_Staff-Version_1000001.pdf', STAFF)],
    ['a staff version outside the request root', bundleDoc('staffVersion', 'staff', sub, `X_Staff-Version_${SOURCE_NUMBER}.pdf`, STAFF)],
    ['other support outside Submission-Documents', bundleDoc('otherSupport', 'os', `${SOURCE_ROOT}/Phase I`, `Other-Support_${SOURCE_NUMBER}.pdf`, STAFF)],
  ])('refuses %s', (_label, document) => {
    expect(() => planBundleFileCopies(bundleOf([document]), { destinationLayout: J27 })).toThrow(/SOURCE_DOCUMENT_MISMATCH/);
  });
});

describe('copying a J27 intake clone', () => {
  function fakeGraph() {
    const contents = Object.fromEntries(Object.entries({ staff: STAFF, n: NARRATIVE, b: BIBLIOGRAPHY, bio: Buffer.alloc(2), os: Buffer.alloc(3), ga: PNG })
      .map(([short, buffer]) => [graphId(short), buffer]));
    const sourceNames = {};
    for (const document of intakeBundle().documents) sourceNames[document.graphItemId] = document;
    const destination = new Map();
    const deps = {
      clearGraphCaches: jest.fn(),
      configuredSharePointTarget: jest.fn(() => ({ ...SITE, registered: true })),
      getSiteId: jest.fn(async () => 'site-1'),
      getDriveId: jest.fn(async () => 'drive-request'),
      getFileMetadataById: jest.fn(async (driveId, itemId) => {
        const source = sourceNames[itemId];
        if (source) return { id: itemId, name: source.name, size: contents[itemId].length, mimeType: source.mimeType, eTag: source.eTag, versionId: '1.0' };
        for (const item of destination.values()) if (item.id === itemId) return item;
        return null;
      }),
      downloadFile: jest.fn(async (driveId, itemId) => {
        if (contents[itemId]) return { buffer: contents[itemId] };
        for (const item of destination.values()) if (item.id === itemId) return { buffer: item.buffer };
        throw new Error('missing');
      }),
      getFileMetadataByPath: jest.fn(async (library, folder, filename) => destination.get(`${folder}/${filename}`) ?? null),
      ensureFolderPath: jest.fn(async (library, folder) => ({ id: `folder:${folder}` })),
      uploadFile: jest.fn(async (library, folder, filename, buffer, mimeType, options) => {
        const item = { id: `new-${filename}`, name: filename, folder, size: buffer.length, mimeType, eTag: '"new"', versionId: '1.0', buffer };
        destination.set(`${folder}/${filename}`, item);
        if (options?.onItemCreated) await options.onItemCreated({ id: item.id, name: filename, size: buffer.length, eTag: item.eTag });
        return { id: item.id, name: filename, size: buffer.length, eTag: item.eTag, versionId: '1.0' };
      }),
    };
    return { deps, destination };
  }

  function realBundle() {
    const bundle = intakeBundle();
    const bytes = Object.fromEntries(Object.entries({ staff: STAFF, n: NARRATIVE, b: BIBLIOGRAPHY, bio: Buffer.alloc(2), os: Buffer.alloc(3), ga: PNG })
      .map(([short, buffer]) => [graphId(short), buffer]));
    for (const document of bundle.documents) {
      document.size = bytes[document.graphItemId].length;
      document.contentHash = hash(bytes[document.graphItemId]);
    }
    return bundle;
  }

  test('the staff version lands at the root, the reviewer copy is built, and the census and ledger accept every file', async () => {
    const { deps, destination } = fakeGraph();
    const plan = planBundleFileCopies(realBundle(), { destinationRequestNumber: DEST_NUMBER, destinationLayout: J27 });
    const copies = await copyBundleFiles({
      plannedFiles: plan, requestFolder: DEST_ROOT, expectedSiteId: 'site-1', expectedDestinationDriveId: 'drive-request',
    }, deps, jest.fn(async () => {}));
    expect(copies.every((copy) => copy.status === 'verified')).toBe(true);
    expect(destination.get(`${DEST_ROOT}/TEST_Staff-Version_${DEST_NUMBER}.pdf`).buffer.equals(STAFF)).toBe(true);
    const reviewer = destination.get(`${DEST_ROOT}/Reviewer Materials/Proposal_${DEST_NUMBER}.pdf`);
    const combined = destination.get(`${DEST_ROOT}/AI Materials/Narrative-Bibliography_${DEST_NUMBER}.pdf`);
    expect((await PDFDocument.load(reviewer.buffer)).getPageCount()).toBe(3);
    expect(reviewer.buffer.equals(combined.buffer)).toBe(true);
    for (const copy of copies) {
      expect(() => assertLedgerReceipt({
        folder: copy.destination.folder, filename: copy.destination.filename, size: copy.source.size, contentHash: copy.source.contentHash,
      }, 'readback')).not.toThrow();
    }
    const listing = [...destination.values()].map((item) => ({ id: item.id, name: item.name, folder: item.folder, size: item.size }));
    expect(verifyCopiedFiles(copies, listing)).toEqual([]);

    // The pre-site recipe finds the copied narrative from these receipts as
    // the runner journals them (flattened, ledger-validated): the source item
    // id survives the receipt grammar and equals the bundle's.
    const rows = copies.map((copy, index) => ({
      step: 'copy_file', resourceKind: 'sharepoint_file', readback: flattenFileCopyEntry(copy, index),
    }));
    // (The fixture's drive and destination ids are not of the real shape, so
    // only the key the lookup relies on is put through the receipt grammar.)
    for (const row of rows.filter((r) => r.readback.sourceGraphItemId)) {
      expect(() => assertLedgerReceipt({ sourceGraphItemId: row.readback.sourceGraphItemId }, 'readback')).not.toThrow();
    }
    const bundle = realBundle();
    const location = await findPreSiteProposalNarrativeLocation({
      ledger: { listRunResources: async () => rows }, run: { runId: 'run-1', expectedGraphSiteId: 'site-1' }, bundle,
    });
    expect(location.itemId).toBe(`new-Project-Narrative_${DEST_NUMBER}.pdf`);

    // The app's own reader finds the staff version and the J27 files on the clone.
    getRequestSharePointBuckets.mockResolvedValue([{ library: 'akoya_request', folder: DEST_ROOT, source: 'dynamics' }]);
    const listSpy = jest.spyOn(GraphService, 'listFiles').mockResolvedValue(listing);
    try {
      const listed = await listProposalDocuments('dest-id', DEST_NUMBER, 'J27');
      expect(listed.staffVersion).toMatchObject({ found: true, name: `TEST_Staff-Version_${DEST_NUMBER}.pdf` });
      const found = Object.fromEntries((listed.aiMaterials || []).map((slot) => [slot.key, slot.found ? slot.name : null]));
      expect(found).toMatchObject({
        proposalNarrative: `Project-Narrative_${DEST_NUMBER}.pdf`,
        proposalBibliography: `Bibliography_${DEST_NUMBER}.pdf`,
        biosketches: `Biosketches_${DEST_NUMBER}.pdf`,
        otherSupport: `Other-Support_${DEST_NUMBER}.pdf`,
        graphicalAbstract: `Graphical-Abstract_${DEST_NUMBER}.png`,
      });
    } finally {
      listSpy.mockRestore();
    }
  });

  test('an existing staff version at the destination root is refused, never overwritten', async () => {
    const { deps, destination } = fakeGraph();
    destination.set(`${DEST_ROOT}/TEST_Staff-Version_${DEST_NUMBER}.pdf`, { id: 'old', size: 1, buffer: Buffer.from('x') });
    const plan = planBundleFileCopies(realBundle(), { destinationRequestNumber: DEST_NUMBER, destinationLayout: J27 });
    const staff = plan.filter((file) => file.kind === 'staffVersion');
    await expect(copyBundleFiles({
      plannedFiles: staff, requestFolder: DEST_ROOT, expectedSiteId: 'site-1', expectedDestinationDriveId: 'drive-request',
    }, deps, jest.fn(async () => {}))).rejects.toThrow(/already exists/);
    expect(deps.uploadFile).not.toHaveBeenCalled();
  });
});

describe('the ledger accepts exactly the new names (migration 119)', () => {
  test.each([
    `TEST_Staff-Version_${DEST_NUMBER}.pdf`, `Biosketches_${DEST_NUMBER}.pdf`, `Other-Support_${DEST_NUMBER}.pdf`,
    `Collaboration-Letters_${DEST_NUMBER}.pdf`, `Graphical-Abstract_${DEST_NUMBER}.png`, `Graphical-Abstract_${DEST_NUMBER}.jpg`,
    `Graphical-Abstract_${DEST_NUMBER}.jpeg`,
  ])('accepts %s', (filename) => {
    expect(() => assertLedgerReceipt({ folder: DEST_ROOT, filename }, 'readback')).not.toThrow();
  });

  test.each([
    `Staff-Version_${DEST_NUMBER}.pdf`, `Test 1_Biochemistry_Staff-Version_${DEST_NUMBER}.pdf`, `Graphical-Abstract_${DEST_NUMBER}.gif`,
    `Graphical-Abstract_${DEST_NUMBER}.pdf`, `Other-Support_${DEST_NUMBER}.docx`, `Front-Matter_${DEST_NUMBER}.pdf`,
  ])('refuses %s', (filename) => {
    expect(() => assertLedgerReceipt({ folder: DEST_ROOT, filename }, 'readback')).toThrow();
  });
});

describe('what a manifest promises', () => {
  const manifestFor = (plan) => ({ plannedFiles: plan.map((file) => ({ kind: file.kind })), invariants: { expectedSharePointFiles: plan.length } });
  const options = (over = {}) => ({ policy: SANDBOX_REHEARSAL_COPY_POLICY, buildsReviewerProposal: true, ...over });

  test('the plan must match the recomputed plan kind for kind, with each built file promised', () => {
    const bundle = intakeBundle();
    const plan = planBundleFileCopies(bundle, { destinationLayout: J27 });
    expect(bundleManifestFileCountOk(manifestFor(plan), bundle, J27, true, options())).toBe(true);
    expect(bundleManifestFileCountOk(manifestFor(plan), bundle, J27, true, options({ buildsReviewerProposal: false }))).toBe(false);
    expect(bundleManifestFileCountOk(manifestFor(plan), bundle, J27, false, options())).toBe(false);
    expect(bundleManifestFileCountOk(manifestFor(plan.slice(0, -1)), bundle, J27, true, options())).toBe(false);
    const swapped = [...plan];
    [swapped[0], swapped[1]] = [swapped[1], swapped[0]];
    expect(bundleManifestFileCountOk(manifestFor(swapped), bundle, J27, true, options())).toBe(false);
  });

  test('a manifest bound to the earlier policy can never claim a built reviewer copy', () => {
    const bundle = olderBundle();
    const plan = planBundleFileCopies(bundle, { destinationLayout: J27, policy: COPY_POLICY_2026_09_23 });
    expect(bundleManifestFileCountOk(manifestFor(plan), bundle, J27, true)).toBe(true);
    expect(bundleManifestFileCountOk(manifestFor(plan), bundle, J27, true, { buildsReviewerProposal: true })).toBe(false);
  });

  test('the built reviewer copy is bound into the plan digest, and only a J27 manifest may carry it', () => {
    const manifest = {
      values: { runId: 'r', requestId: 'q', locationId: 'l', cycleCode: 'J27', documentLayout: J27, reviewerProposal: REVIEWER_PROPOSAL_BUILT },
      recipe: 'basic', source: { requestId: 's', revision: '1', bundleSha256: 'b' }, copyPolicy: { digest: 'c' }, createBodySha256: 'h', target: 'x',
    };
    const without = { ...manifest, values: { ...manifest.values } };
    delete without.values.reviewerProposal;
    expect(manifestBuildsReviewerProposal(manifest)).toBe(true);
    expect(manifestBuildsReviewerProposal(without)).toBe(false);
    expect(computeRunPlanDigest({ manifest })).not.toBe(computeRunPlanDigest({ manifest: without }));
    expect(() => manifestBuildsReviewerProposal({ ...manifest, values: { ...manifest.values, reviewerProposal: 'yes' } })).toThrow(/reviewerProposal/);
    const d26 = { ...manifest, values: { ...manifest.values, cycleCode: 'D26' } };
    delete d26.values.documentLayout;
    expect(() => manifestBuildsReviewerProposal(d26)).toThrow(/reviewerProposal/);
  });
});

// Codex review 2026-12-03: the copy plan can omit documents, so a receipt's
// index need not be the document's bundle position. The pre-site recipe finds
// the copied narrative by its source item id instead.
describe('the pre-site recipe finds the copied narrative when an earlier document was omitted', () => {
  const bundle = { documents: [
    { kind: 'staffVersion', graphItemId: 'staff' },
    { kind: 'proposalNarrative', graphItemId: 'narrative' },
    { kind: 'proposalBibliography', graphItemId: 'bibliography' },
  ] };
  const receipt = (index, sourceGraphItemId, itemId) => ({
    step: 'copy_file', resourceKind: 'sharepoint_file',
    readback: { index, sourceGraphItemId, driveId: 'drive', itemId, filename: `${itemId}.pdf`, versionId: '1.0' },
  });
  const run = { runId: 'run-1', expectedGraphSiteId: 'site' };
  const ledgerWith = (rows) => ({ listRunResources: async () => rows });

  test('the narrative copied at receipt index 0 is found, not the bibliography at its bundle index', async () => {
    const location = await findPreSiteProposalNarrativeLocation({
      ledger: ledgerWith([receipt(0, 'narrative', 'copied-narrative'), receipt(1, 'bibliography', 'copied-bibliography')]), run, bundle,
    });
    expect(location).toMatchObject({ itemId: 'copied-narrative', driveId: 'drive', siteId: 'site' });
  });

  test('no receipt for the narrative, or two, finds nothing', async () => {
    expect(await findPreSiteProposalNarrativeLocation({ ledger: ledgerWith([receipt(1, 'bibliography', 'b')]), run, bundle })).toBeNull();
    expect(await findPreSiteProposalNarrativeLocation({
      ledger: ledgerWith([receipt(0, 'narrative', 'x'), receipt(2, 'narrative', 'y')]), run, bundle,
    })).toBeNull();
  });
});
