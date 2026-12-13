/** @jest-environment node */
jest.mock('../../lib/services/meeting-coordination/invitation-service', () => ({ cleanupInvitations: jest.fn(async () => ({deleted:0,redacted:0})) }));
jest.mock('../../lib/services/meeting-tracker-recordings/manual-video-pair-runtime', () => ({ cleanupManualVideoAudio: jest.fn(async () => ({deleted:0,errors:0,pruned:0})) }));
/**
 * Integration-ish coverage for the daily maintenance cron handler's wiring of
 * the maintenance_runs retention step (eval #3 follow-up). The service method
 * is unit-tested in maintenance-cleanup-maintenance-runs.test.js; this asserts
 * the cron step is actually wired: its count contributes to totalDeleted, and
 * a failure surfaces via the failedSubtasks mechanism + marks the run failed.
 * (Codex flagged the wiring as otherwise untested.)
 *
 * @jest-environment node
 */

jest.mock('../../lib/services/workbench/discussion/store', () => ({
  purgeExpiredDiscussions: jest.fn(async () => 0),
}));
jest.mock('../../lib/utils/cron-auth', () => ({ verifyCronSecret: jest.fn(() => true) }));
jest.mock('../../lib/services/alert-service', () => ({
  __esModule: true,
  default: { cleanupOldAlerts: jest.fn(async () => 0) },
}));
jest.mock('../../lib/services/feedback-service', () => ({
  __esModule: true,
  default: { cleanupOldFeedback: jest.fn(async () => 0) },
}));
jest.mock('../../lib/services/notification-service', () => ({
  __esModule: true,
  default: { notify: jest.fn(async () => {}) },
}));
jest.mock('../../lib/services/review-draft-service', () => ({
  deleteExpired: jest.fn(async () => 0),
}));
jest.mock('../../lib/services/post-presentation-materials/summary-draft-store', () => ({
  expireSummaryDrafts: jest.fn(async () => 0),
}));
jest.mock('../../lib/services/meeting-tracker-transcription/service', () => ({
  reconcileMeetingTranscriptPublicationsBatch: jest.fn(async () => ({
    skipped: 'schema_not_ready', checked: 0, reconciled: 0, attention: 0,
  })),
}));
jest.mock('../../lib/services/maintenance-service', () => ({
  __esModule: true,
  default: {
    startRun: jest.fn(async () => 1),
    completeRun: jest.fn(async () => {}),
    getRetentionConfig: jest.fn(async () => ({
      usage_log_days: 90, query_log_days: 365, blob_days: 90,
      health_history_days: 30, alert_days: 90, intake_audit_days: 730,
      bill_webhook_events_days: 7, maintenance_runs_days: 90,
      reviewer_identity_shadow_log_days: 90,
      reviewer_institution_measurement_days: 90,
      scheduled_email_messages_days: 365,
    })),
    cleanupUsageLog: jest.fn(async () => 0),
    cleanupQueryLog: jest.fn(async () => 0),
    cleanupDynamicsExplorerRequests: jest.fn(async () => 0),
    cleanupReviewerIdentityShadowLog: jest.fn(async () => 0),
    cleanupReviewerInstitutionMeasurement: jest.fn(async () => 0),
    cleanupOperationalEvents: jest.fn(async () => 0),
    cleanupExpiredCache: jest.fn(async () => 0),
    cleanupHealthHistory: jest.fn(async () => 0),
    cleanupIntakeAudit: jest.fn(async () => 0),
    cleanupBillWebhookEvents: jest.fn(async () => 0),
    cleanupMaintenanceRuns: jest.fn(async () => 0),
    sweepBillOnboarding: jest.fn(async () => ({ resumed: 0, scanned: 0, errors: 0, failedClosed: 0 })),
    cleanupBillOnboardingState: jest.fn(async () => 0),
    sweepIntakePending: jest.fn(async () => ({ deleted: 0 })),
    cleanupBlobs: jest.fn(async () => ({ deleted: 0, skipped: 0, errors: 0, details: [] })),
    cleanupIntakePrivateBlobs: jest.fn(async () => ({ deleted: 0 })),
    cleanupPortalUploadStaging: jest.fn(async () => ({ deleted: 0, errors: 0, pruned: 0 })),
    cleanupPresentationMaterialUploads: jest.fn(async () => ({
      scanned: 0, bound: 0, deleted: 0, abandoned: 0, refreshed: 0, retained: 0,
    })),
    sweepFactoryArtifacts: jest.fn(async () => ({ skipped: 'unconfigured', deleted: 0 })),
    cleanupScheduledEmailMessages: jest.fn(async () => 0),
    closeExpiredSiteVisitMaterialCollections: jest.fn(async () => 0),
  },
}));

import { purgeExpiredDiscussions } from '../../lib/services/workbench/discussion/store';
import handler from '../../pages/api/cron/maintenance';
import MaintenanceService from '../../lib/services/maintenance-service';
import FeedbackService from '../../lib/services/feedback-service';
import { reconcileMeetingTranscriptPublicationsBatch } from '../../lib/services/meeting-tracker-transcription/service';

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; },
  };
}

beforeEach(() => { jest.clearAllMocks(); });

it('counts expired proposal discussions in the maintenance total', async () => {
  purgeExpiredDiscussions.mockResolvedValueOnce(3);
  const res = makeRes();
  await handler({ method: 'POST', headers: {} }, res);
  expect(purgeExpiredDiscussions).toHaveBeenCalledTimes(1);
  expect(res.body.results.proposalDiscussions).toBe(3);
  expect(res.body.totalDeleted).toBe(3);
  expect(res.body.ok).toBe(true);
});

it('reports discussion purge failure without exposing details or skipping later tasks', async () => {
  purgeExpiredDiscussions.mockRejectedValueOnce(new Error('private database detail'));
  const res = makeRes();
  await handler({ method: 'POST', headers: {} }, res);
  expect(res.body.results.proposalDiscussions).toEqual({ error: 'Discussion cleanup failed' });
  expect(res.body.failedSubtasks).toContain('proposalDiscussions');
  expect(res.body.ok).toBe(false);
  expect(FeedbackService.cleanupOldFeedback).toHaveBeenCalled();
  expect(MaintenanceService.completeRun).toHaveBeenCalledWith(1, expect.objectContaining({ status: 'failed' }));
});

it('records the transcription publication reconciler schema-not-ready result without failing maintenance', async () => {
  const res = makeRes();
  await handler({ method: 'POST', headers: {} }, res);

  expect(reconcileMeetingTranscriptPublicationsBatch).toHaveBeenCalledWith({ limit: 20 });
  expect(res.body.results.meetingTranscriptPublications).toEqual({
    skipped: 'schema_not_ready', checked: 0, reconciled: 0, attention: 0,
  });
  expect(res.body.ok).toBe(true);
});

it('runs publication reconciliation and marks its failure', async () => {
  reconcileMeetingTranscriptPublicationsBatch.mockRejectedValueOnce(
    Object.assign(new Error('reconciliation failed'), { code: 'publication_read_failed' }),
  );
  const res = makeRes();
  await handler({ method: 'POST', headers: {} }, res);

  expect(reconcileMeetingTranscriptPublicationsBatch).toHaveBeenCalledWith({ limit: 20 });
  expect(res.body.results.meetingTranscriptPublications).toEqual({ error: 'publication_read_failed' });
  expect(res.body.failedSubtasks).toContain('meetingTranscriptPublications');
  expect(res.body.ok).toBe(false);
  expect(MaintenanceService.completeRun).toHaveBeenCalledWith(1, expect.objectContaining({ status: 'failed' }));
});

describe('maintenance cron — maintenance_runs retention step wiring', () => {
  it('runs Dynamics feedback cleanup with the fixed 20-day ACK retention', async () => {
    FeedbackService.cleanupOldFeedback.mockResolvedValueOnce(5);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(FeedbackService.cleanupOldFeedback).toHaveBeenCalledWith(20);
    expect(res.body.results.feedback).toBe(5);
    expect(res.body.totalDeleted).toBe(5);
  });

  it('cleans Explorer request telemetry with query-log retention', async () => {
    MaintenanceService.cleanupDynamicsExplorerRequests.mockResolvedValueOnce(8);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(MaintenanceService.cleanupDynamicsExplorerRequests).toHaveBeenCalledWith(365);
    expect(res.body.results.dynamicsExplorerRequests).toBe(8);
    expect(res.body.totalDeleted).toBe(8);
  });

  it('surfaces Explorer request cleanup failure without skipping later tasks', async () => {
    MaintenanceService.cleanupDynamicsExplorerRequests
      .mockRejectedValueOnce(new Error('request cleanup failed'));
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(res.body.ok).toBe(false);
    expect(res.body.results.dynamicsExplorerRequests)
      .toEqual({ error: 'request cleanup failed' });
    expect(res.body.failedSubtasks).toContain('dynamicsExplorerRequests');
    expect(MaintenanceService.cleanupExpiredCache).toHaveBeenCalled();
  });

  it('reports Dynamics feedback cleanup failure instead of false zero-deletion success', async () => {
    FeedbackService.cleanupOldFeedback.mockRejectedValueOnce(new Error('feedback delete failed'));
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(res.body.ok).toBe(false);
    expect(res.body.results.feedback).toEqual({ error: 'feedback delete failed' });
    expect(res.body.failedSubtasks).toContain('feedback');
    expect(MaintenanceService.completeRun).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ status: 'failed' }),
    );
  });

  it('runs reviewer identity shadow retention and folds its count into totalDeleted', async () => {
    MaintenanceService.cleanupReviewerIdentityShadowLog.mockResolvedValueOnce(6);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(MaintenanceService.cleanupReviewerIdentityShadowLog).toHaveBeenCalledWith(90);
    expect(res.statusCode).toBe(200);
    expect(res.body.results.reviewerIdentityShadowLog).toBe(6);
    expect(res.body.totalDeleted).toBe(6);
    expect(res.body.failedSubtasks).not.toContain('reviewerIdentityShadowLog');
  });

  it('runs institution measurement cleanup and counts actual deleted rows', async () => {
    MaintenanceService.cleanupReviewerInstitutionMeasurement.mockResolvedValueOnce(3);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(MaintenanceService.cleanupReviewerInstitutionMeasurement).toHaveBeenCalledWith(90);
    expect(res.body.results.reviewerInstitutionMeasurement).toBe(3);
    expect(res.body.totalDeleted).toBe(3);
  });

  it('surfaces reviewer identity shadow cleanup failure without skipping later steps', async () => {
    MaintenanceService.cleanupReviewerIdentityShadowLog
      .mockRejectedValueOnce(new Error('shadow cleanup failed'));
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(res.body.ok).toBe(false);
    expect(res.body.results.reviewerIdentityShadowLog)
      .toEqual({ error: 'shadow cleanup failed' });
    expect(res.body.failedSubtasks).toContain('reviewerIdentityShadowLog');
    expect(MaintenanceService.cleanupExpiredCache).toHaveBeenCalled();
  });

  it('passes the configured retention and folds the deleted count into totalDeleted', async () => {
    MaintenanceService.cleanupMaintenanceRuns.mockResolvedValueOnce(17);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(MaintenanceService.cleanupMaintenanceRuns).toHaveBeenCalledWith(90);
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    expect(res.body.results.maintenanceRuns).toBe(17);
    // All other steps return 0 here, so totalDeleted is exactly this step's count.
    expect(res.body.totalDeleted).toBe(17);
    expect(res.body.failedSubtasks).not.toContain('maintenanceRuns');
  });

  it('wires the reviewer review-draft GC step (90d) into the run and totalDeleted', async () => {
    const ReviewDraftService = require('../../lib/services/review-draft-service');
    ReviewDraftService.deleteExpired.mockResolvedValueOnce(4);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(ReviewDraftService.deleteExpired).toHaveBeenCalledWith({ olderThanDays: 90 });
    expect(res.body.ok).toBe(true);
    expect(res.body.results.reviewDrafts).toBe(4);
    // All other steps return 0 here, so the GC count is folded into totalDeleted.
    expect(res.body.totalDeleted).toBe(4);
    expect(res.body.failedSubtasks).not.toContain('reviewDrafts');
  });

  it('wires the Site Visit summary-draft expiry and folds the cleared count into totalDeleted', async () => {
    const { expireSummaryDrafts } = require('../../lib/services/post-presentation-materials/summary-draft-store');
    expireSummaryDrafts.mockResolvedValueOnce(2);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(expireSummaryDrafts).toHaveBeenCalledTimes(1);
    expect(res.body.ok).toBe(true);
    expect(res.body.results.summaryDrafts).toEqual({ expired: 2 });
    expect(res.body.totalDeleted).toBe(2);
  });

  it('wires exact-path portal staging cleanup and folds deleted blobs into totalDeleted', async () => {
    MaintenanceService.cleanupPortalUploadStaging.mockResolvedValueOnce({ deleted: 3, errors: 0, pruned: 2 });
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(MaintenanceService.cleanupPortalUploadStaging).toHaveBeenCalledWith({});
    expect(res.body.ok).toBe(true);
    expect(res.body.results.portalUploadStaging).toEqual({ deleted: 3, errors: 0, pruned: 2 });
    expect(res.body.totalDeleted).toBe(3);
  });

  it('wires durable presentation upload reconciliation through a trusted DAL context', async () => {
    MaintenanceService.cleanupPresentationMaterialUploads.mockResolvedValueOnce({
      scanned: 2, bound: 0, deleted: 1, abandoned: 0, refreshed: 0, retained: 1,
    });
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(MaintenanceService.cleanupPresentationMaterialUploads).toHaveBeenCalledWith({});
    expect(res.body.results.presentationMaterialUploads).toEqual(expect.objectContaining({ deleted: 1, retained: 1 }));
    expect(res.body.totalDeleted).toBe(1);
  });

  it('wires the Factory artifact sweep: an unconfigured skip is not a failure, deletions fold into totalDeleted', async () => {
    let res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(res.body.ok).toBe(true);
    expect(res.body.results.factoryArtifacts).toEqual({ skipped: 'unconfigured', deleted: 0 });

    MaintenanceService.sweepFactoryArtifacts.mockResolvedValueOnce({ deleted: 4, kept: 2, errors: 0 });
    res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(res.body.totalDeleted).toBe(4);
  });

  it('a thrown or error-counting Factory sweep is caught, surfaced and marks the run failed without skipping later tasks', async () => {
    MaintenanceService.sweepFactoryArtifacts.mockRejectedValueOnce(new Error('blob down'));
    let res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(res.body.ok).toBe(false);
    expect(res.body.results.factoryArtifacts).toEqual({ error: 'blob down' });
    expect(MaintenanceService.cleanupScheduledEmailMessages).toHaveBeenCalled();

    MaintenanceService.sweepFactoryArtifacts.mockResolvedValueOnce({ deleted: 0, errors: 1 });
    res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(res.body.ok).toBe(false);
  });

  it('prunes only terminal scheduled-email rows at the configured retention horizon', async () => {
    MaintenanceService.cleanupScheduledEmailMessages.mockResolvedValueOnce(4);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(MaintenanceService.cleanupScheduledEmailMessages).toHaveBeenCalledWith(365);
    expect(res.body.results.scheduledEmailMessages).toBe(4);
    expect(res.body.totalDeleted).toBe(4);
  });

  it('a thrown review-draft GC is caught, surfaced in failedSubtasks, and marks the run failed', async () => {
    const ReviewDraftService = require('../../lib/services/review-draft-service');
    ReviewDraftService.deleteExpired.mockRejectedValueOnce(new Error('pg down'));
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(res.body.ok).toBe(false);
    expect(res.body.results.reviewDrafts).toEqual({ error: 'pg down' });
    expect(res.body.failedSubtasks).toContain('reviewDrafts');
  });

  it('a thrown cleanup is caught, surfaced in failedSubtasks, and marks the run failed', async () => {
    MaintenanceService.cleanupMaintenanceRuns.mockRejectedValueOnce(new Error('pg down'));
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);

    expect(res.body.ok).toBe(false);
    expect(res.body.results.maintenanceRuns).toEqual({ error: 'pg down' });
    expect(res.body.failedSubtasks).toContain('maintenanceRuns');
    // The audit row is closed as failed.
    expect(MaintenanceService.completeRun).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ status: 'failed' }),
    );
  });
});

describe('maintenance cron — applicant materials auto-close step wiring (plan §16.3, PR 3)', () => {
  it('runs the close sweep and reports the count as closed, not deleted', async () => {
    MaintenanceService.closeExpiredSiteVisitMaterialCollections.mockResolvedValueOnce(3);
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(MaintenanceService.closeExpiredSiteVisitMaterialCollections).toHaveBeenCalledTimes(1);
    expect(res.body.results.siteVisitMaterialCollectionsClosed).toBe(3);
    expect(res.body.totalDeleted).toBe(0);
    expect(res.body.ok).toBe(true);
  });

  it('a failing close sweep marks the run failed without skipping later steps', async () => {
    MaintenanceService.closeExpiredSiteVisitMaterialCollections.mockRejectedValueOnce(new Error('pg down'));
    const res = makeRes();
    await handler({ method: 'POST', headers: {} }, res);
    expect(res.body.ok).toBe(false);
    expect(res.body.results.siteVisitMaterialCollectionsClosed).toEqual({ error: 'pg down' });
    expect(res.body.failedSubtasks).toContain('siteVisitMaterialCollectionsClosed');
    expect(FeedbackService.cleanupOldFeedback).toHaveBeenCalled();
  });
});
