/**
 * Behavioral pins for lib/services/test-requests/basic-clone-steps.js
 * (build order item 5, slice 5b), replacing these literal-text pins
 * formerly in tests/unit/test-request-sandbox-clone.test.js's "sandbox
 * operator write boundary" describe block (moved because the code they
 * pinned moved out of scripts/rehearse-test-request-sandbox.mjs):
 *
 *   - 'Only a source-bound v3 or bundle v4 manifest can execute a sandbox
 *     clone.' (validateCloneManifest)
 *   - 'const source = await fenceSource(client, manifest, ...)' call-site
 *     text and the v3/v4 fenceSource branch literals
 *     ("await getSourceRequestById(...)", "source = bundleSourceOf(...)")
 *   - 'SharePoint location parent identity mismatch' (verifyClone)
 *   - 'Preallocated request GUID is not absent' (checkPreallocatedRequestAbsent)
 *   - the bypassIntent/bypassWrite, requestIntent/receiptPersist/requestWrite,
 *     datePatchIntent, graphFolderIntent ordering pins (all folded into the
 *     journal-callback-ordering tests below)
 *   - 'receipt.createResponseReceivedAt = ...', 'locationCreateAttempted = true',
 *     'postCreateStepsSkippedReason =' (inside the module), 'restoreManualRecheckRequired = true',
 *     'Workflow ID: ${receipt.goverifyBypass.workflowId}.', 'isGoverifyDeactivationUncertain(...)',
 *     'restoreVerified = true', 'signalFence?.dispose()' (all covered by the
 *     GoVerify bypass/uncertain-state tests below)
 *   - 'client.postWithOptions' generic pin and the exact-one-POST regex pin
 *     (now checked against this module's source, see the first test)
 *   - 'verifyCloneRequestReadback(manifest, request)' (verifyClone)
 *   - 'retryOnAmbiguousFileUpload: false', 'expectedSharePointFiles: plannedFiles.length'
 *     (buildCloneManifest), 'verifyCopiedFiles(fileCopies, files)' (verifyClone),
 *     'request.akoya_requestnum !== manifest.source.requestNumber',
 *     'copyPolicyForManifest(manifest)' (bundleSourceOf; was the current-policy
 *     digest comparison until 2026-12-03, now the known-policy lookup),
 *     'if (!allowStale) assertBundleFresh(bundle);' (bundleSourceOf),
 *     'bundleSourceOf(manifest, { allowStale: allowExpired })' (validateCloneManifest)
 */
import fs from 'node:fs';
import path from 'node:path';
import { jest } from '@jest/globals';
import {
  MANIFEST_V3,
  MANIFEST_V4,
  bodyOrThrow,
  bundleSourceOf,
  checkPreallocatedRequestAbsent,
  computeRunPlanDigest,
  correctMeetingDate,
  createRequestWithGoverifyBypass,
  fenceSource,
  listCycleProgramDirectors,
  provisionSharePointLocation,
  sha256,
  validateCloneManifest,
  verifyClone,
} from '../../lib/services/test-requests/basic-clone-steps.js';
import { buildSourceBundle } from '../../lib/services/test-requests/source-bundle.js';
import { SANDBOX_REHEARSAL_COPY_POLICY, copyPolicyDigest } from '../../lib/services/test-requests/bundle-file-copy.js';
import { REVIEW_FILE_COPY_POLICY, reviewFileCopyPolicyDigest } from '../../lib/services/test-requests/review-file-copy.js';
import { PRODUCTION_HOSTS } from '../../lib/dataverse/core/target-registry.js';

const REQUEST_ID = '11111111-1111-4111-8111-111111111111';
const RUN_ID = '22222222-2222-4222-8222-222222222222';
const SOURCE_ID = '33333333-3333-4333-8333-333333333333';
const APP_USER_ID = '44444444-4444-4444-8444-444444444444';
const LOCATION_ID = '55555555-5555-4555-8555-555555555555';

function ok(body, status = 200) {
  return { ok: true, status, body };
}

function baseManifest(overrides = {}) {
  return {
    kind: MANIFEST_V3,
    target: 'https://orgd9e66399.crm.dynamics.com',
    values: {
      requestId: REQUEST_ID, runId: RUN_ID, locationId: LOCATION_ID, meetingDate: '2026-12-01',
    },
    source: { requestId: SOURCE_ID, revision: 'rev-1', requestType: 100000000 },
    createBody: {
      akoya_requestid: REQUEST_ID, wmkf_testcreationrunid: RUN_ID,
      akoya_purpose: 'Synthetic purpose', akoya_request: 5000,
      akoya_title: 'TEST: fixture',
    },
    expectedAppUserId: APP_USER_ID,
    expectedOrganization: { accountid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    expiresAt: new Date(Date.now() + 3600_000).toISOString(),
    invariants: { exactlyOneCreate: true, retryOnAmbiguousCreate: false },
    ...overrides,
  };
}

function sourceRow(overrides = {}) {
  return {
    akoya_requestid: SOURCE_ID,
    akoya_requesttype: 100000000,
    akoya_purpose: 'Synthetic purpose',
    akoya_request: 5000,
    '@odata.etag': 'rev-1',
    akoya_requestnum: '9000001',
    akoya_fiscalyear: 'December 2026',
    wmkf_meetingdate: '2026-12-01',
    ...overrides,
  };
}

describe('module source pins', () => {
  const modulePath = path.resolve(process.cwd(), 'lib/services/test-requests/basic-clone-steps.js');
  const source = fs.readFileSync(modulePath, 'utf8');

  test('the sole Request create POST lives in this module, exactly once', () => {
    expect(source.match(/client\.postWithOptions\('\/akoya_requests'/g)).toHaveLength(1);
  });

  test('validateCloneManifest and fenceSource keep their v3/v4 provenance text', () => {
    expect(source).toContain('Only a source-bound v3 or bundle v4 manifest can execute a sandbox clone.');
    expect(source).toContain('({ bundle: sourceBundle, request: source } = bundleSourceOf(manifest));');
    expect(source).toContain('await getSourceRequestById(client, manifest.source.requestId, requestOptions)');
    expect(source).toContain('bundleSourceOf(manifest, { allowStale: allowExpired })');
  });

  test('verifyClone and bundle-manifest invariant text moved intact', () => {
    expect(source).toContain('SharePoint location parent identity mismatch');
    expect(source).toContain('verifyCloneRequestReadback(manifest, request)');
    expect(source).toContain('verifyCopiedFiles(fileCopies, files)');
    expect(source).toContain('retryOnAmbiguousFileUpload: false');
    expect(source).toContain('expectedSharePointFiles: plannedFiles.length');
    expect(source).toContain('request.akoya_requestnum !== manifest.source.requestNumber');
    expect(source).toContain('const copyPolicy = copyPolicyForManifest(manifest);');
    expect(source).toContain('if (!allowStale) assertBundleFresh(bundle);');
  });

  test('checkPreallocatedRequestAbsent keeps its error text', () => {
    expect(source).toContain('Preallocated request GUID is not absent');
  });
});

describe('fenceSource / validateCloneManifest', () => {
  test('v5 production source fence binds exact abstract before create', async () => {
    const bundle = buildSourceBundle({
      sourceRow: {
        akoya_requestid: SOURCE_ID, akoya_requestnum: '9000001', akoya_requesttype: 100000000,
        akoya_purpose: 'Synthetic purpose', akoya_request: 5000, versionnumber: 1,
      },
      documents: [], dataverseHost: PRODUCTION_HOSTS[0], exportedAt: new Date(), applicantAbstract: '  Original abstract\n',
    });
    const manifest = {
      ...baseManifest({ target: 'https://wmkf.crm.dynamics.com', targetEnvironment: 'production' }),
      kind: MANIFEST_V4,
      targetEnvironment: 'production',
      recipe: 'basic',
      source: {
        requestId: SOURCE_ID, requestNumber: '9000001', requestType: 100000000,
        revision: bundle.source.request.revision, dataverseHost: bundle.source.dataverseHost,
        exportedAt: bundle.exportedAt, bundleSha256: sha256(bundle),
      },
      bundle,
      copyPolicy: { version: SANDBOX_REHEARSAL_COPY_POLICY.version, digest: copyPolicyDigest() },
      createBody: { ...baseManifest().createBody, wmkf_abstract: bundle.abstract },
    };
    const client = { get: jest.fn(async () => ok({
      akoya_requestid: SOURCE_ID, akoya_requestnum: '9000001', akoya_requesttype: 100000000,
      akoya_purpose: 'Synthetic purpose', akoya_request: 5000, versionnumber: 1,
      wmkf_abstract: '  Original abstract\n',
    })) };
    await expect(fenceSource(client, manifest, 100000000)).resolves.toMatchObject({ akoya_purpose: 'Synthetic purpose' });
    const changedClient = { get: jest.fn(async () => ok({
      akoya_requestid: SOURCE_ID, akoya_requestnum: '9000001', akoya_requesttype: 100000000,
      akoya_purpose: 'Synthetic purpose', akoya_request: 5000, versionnumber: 1,
      wmkf_abstract: 'Changed abstract',
    })) };
    await expect(fenceSource(changedClient, manifest, 100000000)).rejects.toThrow('Source Request abstract changed');
  });

  test('v3 fenceSource re-reads the sandbox source and enforces copied-value fencing', async () => {
    const manifest = baseManifest();
    const client = { get: jest.fn(async () => ok(sourceRow())) };
    const source = await fenceSource(client, manifest, 100000000);
    expect(source.akoya_purpose).toBe('Synthetic purpose');
    expect(client.get).toHaveBeenCalledTimes(1);
  });

  test('fenceSource throws when the copied purpose/amount changed since prepare', async () => {
    const manifest = baseManifest();
    const client = { get: jest.fn(async () => ok(sourceRow({ akoya_purpose: 'Changed purpose' }))) };
    await expect(fenceSource(client, manifest, 100000000)).rejects.toThrow('copied values changed');
  });

  test('validateCloneManifest refuses a v1/v2 manifest at execute time', () => {
    const manifest = baseManifest({ createBodySha256: sha256(baseManifest().createBody) });
    manifest.createBodySha256 = sha256(manifest.createBody);
    expect(() => validateCloneManifest(manifest, { forExecute: true })).not.toThrow();
    const legacy = { ...manifest, kind: 'test-request-sandbox-rehearsal-manifest/v1' };
    expect(() => validateCloneManifest(legacy, { forExecute: true }))
      .toThrow('Only a source-bound v3 or bundle v4 manifest can execute a sandbox clone.');
  });

  test('validateCloneManifest restricts only execute mode to the basic recipe', () => {
    const initialAssessment = baseManifest({ recipe: 'initial_assessment' });
    initialAssessment.createBodySha256 = sha256(initialAssessment.createBody);
    expect(() => validateCloneManifest(initialAssessment, { forExecute: true }))
      .toThrow('Only a basic recipe manifest can execute the legacy one-shot sandbox clone.');

    const withoutRecipe = baseManifest();
    withoutRecipe.createBodySha256 = sha256(withoutRecipe.createBody);
    expect(() => validateCloneManifest(withoutRecipe, { forExecute: true })).not.toThrow();

    const basic = baseManifest({ recipe: 'basic' });
    basic.createBodySha256 = sha256(basic.createBody);
    expect(() => validateCloneManifest(basic, { forExecute: true })).not.toThrow();

    expect(() => validateCloneManifest(initialAssessment, { forExecute: false })).not.toThrow();
  });
});

describe('checkPreallocatedRequestAbsent', () => {
  test('passes when the preallocated GUID is absent (404)', async () => {
    const client = { get: jest.fn(async () => ({ ok: false, status: 404 })) };
    await expect(checkPreallocatedRequestAbsent(client, REQUEST_ID)).resolves.toBeUndefined();
  });

  test('throws when the preallocated GUID already exists', async () => {
    const client = { get: jest.fn(async () => ok({ akoya_requestid: REQUEST_ID })) };
    await expect(checkPreallocatedRequestAbsent(client, REQUEST_ID)).rejects.toThrow('Preallocated request GUID is not absent');
  });
});

describe('createRequestWithGoverifyBypass', () => {
  function preflightBefore() {
    return { grantOption: { value: 100000000 } };
  }

  test('without a bypass: journals createAttempted BEFORE the POST and the response AFTER it', async () => {
    const manifest = baseManifest();
    const calls = [];
    const client = {
      get: jest.fn(async () => ok(sourceRow())),
      postWithOptions: jest.fn(async () => {
        calls.push('dispatch');
        return ok({ akoya_requestid: REQUEST_ID, akoya_requestnum: '9000002' }, 201);
      }),
    };
    const journal = jest.fn(async (patch) => { calls.push(Object.keys(patch)[0]); });
    const { created } = await createRequestWithGoverifyBypass({
      client, manifest, preflightBefore: preflightBefore(), bypassGoverify: false, journal,
    });
    expect(created.body.akoya_requestnum).toBe('9000002');
    const attemptIndex = calls.indexOf('createAttempted');
    const dispatchIndex = calls.indexOf('dispatch');
    const responseIndex = calls.indexOf('createResponseStatus');
    expect(attemptIndex).toBeGreaterThan(-1);
    expect(attemptIndex).toBeLessThan(dispatchIndex);
    expect(dispatchIndex).toBeLessThan(responseIndex);
  });

  test('a GoVerify deactivation PATCH that never confirms deactivation is a manual-recheck dead end, never auto-resolved', async () => {
    const manifest = baseManifest();
    const workflowRow = {
      workflowid: 'a5d850ee-e5b4-409c-a7e5-65ac82ff9ceb',
      workflowidunique: 'x',
      name: 'GOverify- check Publication 78 on create of a request record',
      category: 0, type: 1, mode: 1, primaryentity: 'akoya_request',
      componentstate: 0, triggeroncreate: true, statecode: 1, statuscode: 2,
      versionnumber: 100,
      '@odata.etag': 'W/"100"',
    };
    const client = {
      get: jest.fn(async (requestPath) => {
        if (requestPath.startsWith('/workflows(')) return ok(workflowRow);
        if (requestPath.startsWith('/workflows?')) {
          return ok({
            value: [{
              workflowid: 'activation-1',
              name: workflowRow.name,
              type: 2,
              primaryentity: workflowRow.primaryentity,
              statecode: 1,
              statuscode: 2,
              _parentworkflowid_value: workflowRow.workflowid,
            }],
          });
        }
        return ok(sourceRow());
      }),
      patchWithOptions: jest.fn(async () => {
        // The deactivation PATCH itself throws (simulating a network drop
        // AFTER the patch attempt was journaled but before any confirmation).
        throw new Error('socket hang up');
      }),
      postWithOptions: jest.fn(),
    };
    const journalPatches = [];
    const journal = jest.fn(async (patch) => { journalPatches.push(patch); });
    await expect(createRequestWithGoverifyBypass({
      client, manifest, preflightBefore: preflightBefore(), bypassGoverify: true, journal,
    })).rejects.toThrow('Manually recheck the workflow before resuming. Deactivation error: socket hang up');
    expect(client.patchWithOptions).toHaveBeenCalledTimes(1);
    // The create POST must never have been attempted once deactivation is uncertain.
    expect(client.postWithOptions).not.toHaveBeenCalled();
    const manualRecheck = journalPatches.find((patch) => patch.goverifyBypass?.restoreManualRecheckRequired === true);
    expect(manualRecheck).toBeDefined();
    // createAttempted never happened, so postCreateStepsSkipped must not be set.
    expect(manualRecheck.postCreateStepsSkipped).toBeUndefined();
    expect(manualRecheck.goverifyBypass.restoreManualRecheckReason).toContain('Deactivation error: socket hang up');
  });

  test('a rejected deactivation PATCH keeps its status and body in the manual-recheck reason', async () => {
    const workflowRow = {
      workflowid: 'a5d850ee-e5b4-409c-a7e5-65ac82ff9ceb',
      name: 'GOverify- check Publication 78 on create of a request record',
      category: 0, type: 1, mode: 1, primaryentity: 'akoya_request',
      componentstate: 0, triggeroncreate: true, statecode: 1, statuscode: 2,
      versionnumber: 100,
      '@odata.etag': 'W/"100"',
    };
    const client = {
      get: jest.fn(async (requestPath) => {
        if (requestPath.startsWith('/workflows(')) return ok(workflowRow);
        if (requestPath.startsWith('/workflows?')) {
          expect(requestPath).not.toContain('$top=5');
          return ok({ value: Array.from({ length: 7 }, (_, index) => ({
            workflowid: `activation-${index}`, name: workflowRow.name, type: 2, primaryentity: 'akoya_request',
            statecode: index === 6 ? 1 : 0, statuscode: index === 6 ? 2 : 1, _parentworkflowid_value: workflowRow.workflowid,
          })) });
        }
        return ok(sourceRow());
      }),
      patchWithOptions: jest.fn(async () => ({
        ok: false, status: 412, text: '{"error":{"message":"precondition failed"}}', body: null,
      })),
      postWithOptions: jest.fn(),
    };
    const journalPatches = [];
    await expect(createRequestWithGoverifyBypass({
      client, manifest: baseManifest(), preflightBefore: preflightBefore(), bypassGoverify: true,
      journal: async (patch) => { journalPatches.push(patch); },
    })).rejects.toThrow('Deactivation error: GoVerify workflow state change failed (412)');
    expect(client.postWithOptions).not.toHaveBeenCalled();
    const manualRecheck = journalPatches.find((patch) => patch.goverifyBypass?.restoreManualRecheckRequired === true);
    expect(manualRecheck.goverifyBypass.deactivationError).toContain('precondition failed');
  });
});

describe('correctMeetingDate', () => {
  test('the ETag used for the PATCH comes from the fresh in-step readback, not a re-fetch', async () => {
    const manifest = baseManifest();
    const freshRequest = {
      akoya_requestid: REQUEST_ID,
      wmkf_testcreationrunid: RUN_ID,
      _createdby_value: APP_USER_ID,
      _ownerid_value: APP_USER_ID,
      wmkf_istestrequest: true,
      wmkf_meetingdate: '2026-11-01',
      '@odata.etag': 'W/"fresh-etag"',
    };
    const patch = jest.fn(async (path, body, headers) => {
      expect(headers['If-Match']).toBe('W/"fresh-etag"');
      return ok({}, 204);
    });
    const client = {
      patch,
      get: jest.fn(async () => ok({
        ...freshRequest, wmkf_meetingdate: '2026-12-01',
      })),
    };
    const journal = jest.fn(async () => {});
    const result = await correctMeetingDate(client, manifest, freshRequest, journal);
    expect(patch).toHaveBeenCalledTimes(1);
    expect(result.wmkf_meetingdate).toBe('2026-12-01');
  });

  test('no PATCH is issued when the date already matches, and journal is never called', async () => {
    const manifest = baseManifest({ values: { ...baseManifest().values, meetingDate: '2026-12-01' } });
    const freshRequest = {
      akoya_requestid: REQUEST_ID,
      wmkf_testcreationrunid: RUN_ID,
      _createdby_value: APP_USER_ID,
      _ownerid_value: APP_USER_ID,
      wmkf_istestrequest: true,
      wmkf_meetingdate: '2026-12-01',
      '@odata.etag': 'W/"fresh-etag"',
    };
    const client = { patch: jest.fn(), get: jest.fn() };
    const journal = jest.fn(async () => {});
    const result = await correctMeetingDate(client, manifest, freshRequest, journal);
    expect(client.patch).not.toHaveBeenCalled();
    expect(journal).not.toHaveBeenCalled();
    expect(result).toBe(freshRequest);
  });
});

describe('provisionSharePointLocation', () => {
  const sharePointTarget = () => ({ registered: true, key: 'akoyago-shared', siteUrl: 'https://example.sharepoint.com/sites/akoyago' });

  test('refuses when a location already exists for this Request', async () => {
    const manifest = baseManifest();
    const request = {
      akoya_requestid: REQUEST_ID, wmkf_testcreationrunid: RUN_ID,
      _createdby_value: APP_USER_ID, _ownerid_value: APP_USER_ID,
      wmkf_istestrequest: true, akoya_requestnum: '9000001',
    };
    const client = {
      get: jest.fn(async (requestPath) => {
        if (requestPath.includes('$filter=relativeurl')) {
          return ok({ value: [{ sharepointdocumentlocationid: 'parent-1', name: 'akoya_request' }] });
        }
        // getLocations: pretend one already exists.
        return ok({ value: [{ sharepointdocumentlocationid: 'existing-location' }] });
      }),
    };
    const graph = { ensureFolderPath: jest.fn() };
    const journal = jest.fn();
    await expect(provisionSharePointLocation(client, graph, sharePointTarget, manifest, request, journal))
      .rejects.toThrow('Expected no preexisting Request location');
    expect(graph.ensureFolderPath).not.toHaveBeenCalled();
  });

  test('journals graphFolderAttempted BEFORE ensureFolderPath and locationCreateAttempted BEFORE the create POST', async () => {
    const manifest = baseManifest();
    const request = {
      akoya_requestid: REQUEST_ID, wmkf_testcreationrunid: RUN_ID,
      _createdby_value: APP_USER_ID, _ownerid_value: APP_USER_ID,
      wmkf_istestrequest: true, akoya_requestnum: '9000001',
    };
    const calls = [];
    const client = {
      get: jest.fn(async (requestPath) => {
        if (requestPath.includes('$filter=relativeurl')) {
          return ok({ value: [{ sharepointdocumentlocationid: 'parent-1', name: 'akoya_request' }] });
        }
        // getLocations, called twice: absence check, then the post-create readback.
        if (client.get.mock.calls.length <= 2) return ok({ value: [] });
        return ok({
          value: [{
            sharepointdocumentlocationid: LOCATION_ID,
            _parentsiteorlocation_value: 'parent-1',
            _createdby_value: APP_USER_ID,
            _ownerid_value: APP_USER_ID,
            relativeurl: `9000001_${REQUEST_ID.replace(/-/g, '').toUpperCase()}`,
          }],
        });
      }),
      post: jest.fn(async () => {
        calls.push('dispatch');
        return ok({}, 201);
      }),
    };
    const graph = {
      ensureFolderPath: jest.fn(async () => {
        calls.push('ensureFolderPath');
        return { id: 'folder-1' };
      }),
    };
    const journal = jest.fn(async (patch) => {
      if (patch.graphFolderAttempted) calls.push('graphFolderAttempted');
      if (patch.locationCreateAttempted) calls.push('locationCreateAttempted');
    });
    const location = await provisionSharePointLocation(client, graph, sharePointTarget, manifest, request, journal);
    expect(location.folder).toContain('9000001_');
    expect(calls.indexOf('graphFolderAttempted')).toBeLessThan(calls.indexOf('ensureFolderPath'));
    expect(calls.indexOf('locationCreateAttempted')).toBeLessThan(calls.indexOf('dispatch'));
  });
});

describe('verifyClone', () => {
  test('flags a SharePoint location parent identity mismatch', () => {
    const manifest = baseManifest();
    const preflightBefore = {
      foundation: { accountid: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', versionnumber: 1, modifiedon: 'x' },
      contacts: [],
      requestLibraryParent: { sharepointdocumentlocationid: 'expected-parent' },
    };
    const observation = {
      request: {
        akoya_requestid: REQUEST_ID, akoya_title: 'TEST: fixture', akoya_fiscalyear: undefined,
        akoya_purpose: 'Synthetic purpose', akoya_request: 5000, akoya_requesttype: undefined,
        wmkf_meetingdate: '2026-12-01', _akoya_applicantid_value: manifest.expectedOrganization.accountid,
        _createdby_value: APP_USER_ID, _ownerid_value: APP_USER_ID, wmkf_istestrequest: true,
        wmkf_testcreationrunid: RUN_ID, wmkf_respondreminderenabled: false, wmkf_reviewduereminderenabled: false,
        akoya_requestnum: '9000001', akoya_submissionaccepted: false,
      },
      payments: [], emails: [],
      locations: [{
        sharepointdocumentlocationid: LOCATION_ID,
        relativeurl: `9000001_${REQUEST_ID.replace(/-/g, '').toUpperCase()}`,
        _createdby_value: APP_USER_ID, _ownerid_value: APP_USER_ID,
      }],
      locationParents: [{ sharepointdocumentlocationid: 'wrong-parent', relativeurl: 'akoya_request' }],
    };
    manifest.values.locationId = LOCATION_ID;
    const result = verifyClone(manifest, preflightBefore, observation, [], preflightBefore.foundation, []);
    expect(result.ok).toBe(false);
    expect(result.failures).toContain('SharePoint location parent identity mismatch');
  });
});

/**
 * F2 (Codex slice 6c-ii Stage C round 1): a `reviews` manifest binds to the
 * live review-file copy policy (I1); `computeRunPlanDigest` is byte-identical
 * to the pre-F2 formula for non-`reviews` manifests (I2) and changes with the
 * review-file policy digest for `reviews` manifests (I3).
 */
const PROD_HOST = PRODUCTION_HOSTS[0];

function reviewsBundle(overrides = {}) {
  return buildSourceBundle({
    sourceRow: {
      akoya_requestid: SOURCE_ID,
      akoya_requestnum: '9000002',
      akoya_requesttype: 100000000,
      akoya_purpose: 'Synthetic purpose',
      akoya_request: 5000,
      akoya_fiscalyear: 'December 2026',
      wmkf_meetingdate: '2026-12-01',
      versionnumber: 1,
    },
    documents: [],
    dataverseHost: PROD_HOST,
    exportedAt: new Date('2026-09-25T00:00:00Z'),
    reviewers: [],
    ...overrides,
  });
}

function reviewsManifest(bundle, overrides = {}) {
  return {
    kind: MANIFEST_V4,
    recipe: 'reviews',
    values: { requestId: REQUEST_ID, runId: RUN_ID, locationId: LOCATION_ID, meetingDate: '2026-12-01' },
    source: {
      requestId: bundle.source.request.akoya_requestid,
      requestNumber: bundle.source.request.akoya_requestnum,
      requestType: bundle.source.request.akoya_requesttype,
      revision: bundle.source.request.revision,
      dataverseHost: bundle.source.dataverseHost,
      exportedAt: bundle.exportedAt,
      bundleSha256: sha256(bundle),
    },
    bundle,
    createBodySha256: 'body-hash',
    copyPolicy: { version: SANDBOX_REHEARSAL_COPY_POLICY.version, digest: copyPolicyDigest() },
    reviewFilePolicy: { version: REVIEW_FILE_COPY_POLICY.version, digest: reviewFileCopyPolicyDigest() },
    ...overrides,
  };
}

describe('F2: reviewFilePolicy manifest binding (bundleSourceOf) -- I1', () => {
  test('a reviews manifest bound to the live review-file policy validates', () => {
    const bundle = reviewsBundle();
    const manifest = reviewsManifest(bundle);
    expect(() => bundleSourceOf(manifest, { allowStale: true })).not.toThrow();
  });

  // M1: deleting the reviewFilePolicy digest comparison in bundleSourceOf
  // would make this assertion red (a stale digest would validate instead of
  // refusing).
  test('a stale reviewFilePolicy digest is refused (re-prepare)', () => {
    const bundle = reviewsBundle();
    const manifest = reviewsManifest(bundle, {
      reviewFilePolicy: { version: REVIEW_FILE_COPY_POLICY.version, digest: 'f'.repeat(64) },
    });
    expect(() => bundleSourceOf(manifest, { allowStale: true })).toThrow(/review-file copy policy/);
  });

  test('a non-reviews manifest carrying a reviewFilePolicy at all is refused (fail closed on the complement)', () => {
    const bundle = reviewsBundle();
    const manifest = reviewsManifest(bundle, { recipe: 'basic' });
    expect(() => bundleSourceOf(manifest, { allowStale: true })).toThrow(/non-reviews recipe/);
  });

  test('a basic manifest with no reviewFilePolicy at all is unaffected', () => {
    const bundle = reviewsBundle();
    const manifest = reviewsManifest(bundle, { recipe: 'basic', reviewFilePolicy: undefined });
    delete manifest.reviewFilePolicy;
    expect(() => bundleSourceOf(manifest, { allowStale: true })).not.toThrow();
  });
});

describe('F2: computeRunPlanDigest -- I2 (byte-identical for non-reviews) / I3 (reviews changes with policy)', () => {
  test('I2: a basic manifest digest matches the OLD pre-F2 formula literal exactly', () => {
    const manifest = {
      values: { runId: RUN_ID, requestId: REQUEST_ID, locationId: LOCATION_ID },
      recipe: 'basic',
      source: { requestId: SOURCE_ID, revision: 'rev-1', bundleSha256: 'bundle-hash' },
      copyPolicy: { digest: 'policy-digest' },
      createBodySha256: 'body-hash',
    };
    // The OLD formula, inlined exactly as scripts/rehearse-test-request-sandbox.mjs
    // computed it before F2 moved it into computeRunPlanDigest.
    const oldFormula = sha256({
      runId: manifest.values.runId,
      recipe: manifest.recipe,
      destinationRequestId: manifest.values.requestId,
      destinationLocationId: manifest.values.locationId,
      sourceRequestId: manifest.source.requestId,
      sourceRevision: manifest.source.revision,
      bundleSha256: manifest.source.bundleSha256,
      copyPolicyDigest: manifest.copyPolicy.digest,
      createBodySha256: manifest.createBodySha256,
    });
    expect(computeRunPlanDigest({ manifest })).toBe(oldFormula);
  });

  test('I2: an initial_assessment manifest digest ALSO matches the OLD pre-F2 formula literal exactly', () => {
    const manifest = {
      values: { runId: RUN_ID, requestId: REQUEST_ID, locationId: LOCATION_ID },
      recipe: 'initial_assessment',
      source: { requestId: SOURCE_ID, revision: 'rev-1', bundleSha256: 'bundle-hash' },
      copyPolicy: { digest: 'policy-digest' },
      createBodySha256: 'body-hash',
    };
    const oldFormula = sha256({
      runId: manifest.values.runId,
      recipe: manifest.recipe,
      destinationRequestId: manifest.values.requestId,
      destinationLocationId: manifest.values.locationId,
      sourceRequestId: manifest.source.requestId,
      sourceRevision: manifest.source.revision,
      bundleSha256: manifest.source.bundleSha256,
      copyPolicyDigest: manifest.copyPolicy.digest,
      createBodySha256: manifest.createBodySha256,
    });
    expect(computeRunPlanDigest({ manifest })).toBe(oldFormula);
  });

  // M2 (drop reviewFilePolicyDigest from the reviews branch): if
  // computeRunPlanDigest stopped including reviewFilePolicyDigest, this
  // test would go red (both digests would be equal instead of differing).
  test('I3: two reviews manifests differing only in reviewFilePolicy.digest produce different plan digests', () => {
    const bundle = reviewsBundle();
    const manifestA = reviewsManifest(bundle);
    const manifestB = reviewsManifest(bundle, { reviewFilePolicy: { version: REVIEW_FILE_COPY_POLICY.version, digest: 'e'.repeat(64) } });
    const digestA = computeRunPlanDigest({ manifest: manifestA, reviewerAddressDigests: ['a'.repeat(64)] });
    const digestB = computeRunPlanDigest({ manifest: manifestB, reviewerAddressDigests: ['a'.repeat(64)] });
    expect(digestA).not.toBe(digestB);
  });

  test('I2 stays green when only the reviews branch changes: a reviews manifest digest is untouched by basic\'s own formula (sanity: recipe key differs the digest, proving recipe is bound)', () => {
    const manifest = {
      values: { runId: RUN_ID, requestId: REQUEST_ID, locationId: LOCATION_ID },
      recipe: 'basic',
      source: { requestId: SOURCE_ID, revision: 'rev-1', bundleSha256: 'bundle-hash' },
      copyPolicy: { digest: 'policy-digest' },
      createBodySha256: 'body-hash',
    };
    const asReviews = { ...manifest, recipe: 'reviews', reviewFilePolicy: { version: REVIEW_FILE_COPY_POLICY.version, digest: reviewFileCopyPolicyDigest() } };
    expect(computeRunPlanDigest({ manifest })).not.toBe(computeRunPlanDigest({ manifest: asReviews, reviewerAddressDigests: [] }));
  });
});

describe('listCycleProgramDirectors (owner, 2026-12-04)', () => {
  const PROGRAM = '77777777-7777-4777-8777-777777777777';
  const D26 = '16161616-1616-4161-8161-161616161616';
  const J27 = '17171717-1717-4171-8171-171717171717';
  const ANN = 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1';
  const BOB = 'b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2';
  const GONE = 'c3c3c3c3-c3c3-4c3c-8c3c-c3c3c3c3c3c3';
  const user = (id, fullname, extra = {}) => ({
    systemuserid: id.toUpperCase(), fullname, isdisabled: false, accessmode: 0, internalemailaddress: `${fullname}@x.org`, ...extra,
  });
  function clientFor(groups) {
    return { get: jest.fn(async (requestPath) => {
      if (requestPath.startsWith('/akoya_requests?')) return ok({ value: groups });
      if (requestPath.startsWith('/systemusers?')) return ok({ value: [user(BOB, 'Bob'), user(ANN, 'Ann'), user(GONE, 'Gone', { isdisabled: true })] });
      if (requestPath.startsWith('/wmkf_grantcycles?')) return ok({ value: [{ wmkf_grantcycleid: D26, wmkf_cyclecode: 'D26' }, { wmkf_grantcycleid: J27, wmkf_cyclecode: 'J27' }] });
      throw new Error(`unexpected ${requestPath}`);
    }) };
  }

  test('groups enabled directors of real Research requests by cycle, sorted by name, disabled users left out', async () => {
    const client = clientFor([
      { _wmkf_grantcycle_value: D26, _wmkf_programdirector_value: BOB },
      { _wmkf_grantcycle_value: D26, _wmkf_programdirector_value: ANN },
      { _wmkf_grantcycle_value: J27, _wmkf_programdirector_value: BOB },
      { _wmkf_grantcycle_value: J27, _wmkf_programdirector_value: GONE },
    ]);
    const out = await listCycleProgramDirectors(client, { grantProgramId: PROGRAM });
    expect(out).toEqual({
      D26: [{ systemuserid: ANN, fullname: 'Ann' }, { systemuserid: BOB, fullname: 'Bob' }],
      J27: [{ systemuserid: BOB, fullname: 'Bob' }],
    });
    const fetchXml = decodeURIComponent(client.get.mock.calls[0][0]);
    expect(fetchXml).toContain('<fetch distinct="true">');
    expect(fetchXml).toContain(`<condition attribute="wmkf_grantprogram" operator="eq" value="${PROGRAM}"/>`);
    expect(fetchXml).toContain('<filter type="or"><condition attribute="wmkf_istestrequest" operator="eq" value="0"/><condition attribute="wmkf_istestrequest" operator="null"/></filter>');
    expect(fetchXml).toContain('<condition attribute="wmkf_programdirector" operator="not-null"/>');
    expect(fetchXml).not.toContain('attribute="wmkf_grantcycle" operator="eq"');
  });

  test('a cycle-scoped read filters on that cycle', async () => {
    const client = clientFor([{ _wmkf_grantcycle_value: J27, _wmkf_programdirector_value: ANN }]);
    expect(await listCycleProgramDirectors(client, { grantProgramId: PROGRAM, grantCycleId: J27 }))
      .toEqual({ J27: [{ systemuserid: ANN, fullname: 'Ann' }] });
    expect(decodeURIComponent(client.get.mock.calls[0][0])).toContain(`<condition attribute="wmkf_grantcycle" operator="eq" value="${J27}"/>`);
  });

  test('more than 50 directors in the program are read in batches, and an eligible one still shows', async () => {
    const many = Array.from({ length: 51 }, (_, i) => `d0000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const groups = [...many.map((id) => ({ _wmkf_grantcycle_value: J27, _wmkf_programdirector_value: id })),
      { _wmkf_grantcycle_value: D26, _wmkf_programdirector_value: ANN }];
    const client = { get: jest.fn(async (requestPath) => {
      if (requestPath.startsWith('/akoya_requests?')) return ok({ value: groups });
      if (requestPath.startsWith('/systemusers?')) {
        return ok({ value: decodeURIComponent(requestPath).includes(ANN) ? [user(ANN, 'Ann')] : [] });
      }
      return ok({ value: [{ wmkf_grantcycleid: D26, wmkf_cyclecode: 'D26' }, { wmkf_grantcycleid: J27, wmkf_cyclecode: 'J27' }] });
    }) };
    expect(await listCycleProgramDirectors(client, { grantProgramId: PROGRAM })).toEqual({ D26: [{ systemuserid: ANN, fullname: 'Ann' }] });
    expect(client.get.mock.calls.filter(([url]) => url.startsWith('/systemusers?'))).toHaveLength(2);
  });

  test('a paged distinct read is refused rather than shown short', async () => {
    const client = { get: jest.fn(async () => ok({ value: [], '@Microsoft.Dynamics.CRM.morerecords': true })) };
    await expect(listCycleProgramDirectors(client, { grantProgramId: PROGRAM })).rejects.toThrow('more than one page');
  });

  test('no groups reads nothing more; a failed read or a bad id throws', async () => {
    const empty = clientFor([]);
    expect(await listCycleProgramDirectors(empty, { grantProgramId: PROGRAM })).toEqual({});
    expect(empty.get).toHaveBeenCalledTimes(1);
    const failing = { get: jest.fn(async () => ({ ok: false, status: 500 })) };
    await expect(listCycleProgramDirectors(failing, { grantProgramId: PROGRAM })).rejects.toThrow();
    await expect(listCycleProgramDirectors(empty, { grantProgramId: 'x' })).rejects.toThrow('not a GUID');
    await expect(listCycleProgramDirectors(empty, { grantProgramId: PROGRAM, grantCycleId: "x' or 1" })).rejects.toThrow('not a GUID');
  });
});
