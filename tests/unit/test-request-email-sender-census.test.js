/** @jest-environment node */
/**
 * Mechanically derived census of every deployed email sender (Test Request
 * Factory Stage 1b). A file that reaches the Dynamics email delivery
 * functions, directly or through the email-activity adapter, must appear here
 * with a classification. Adding or removing a sender fails this test until the
 * record is updated deliberately; the schema proposal's per-route table is a
 * checklist, and this derived set is authoritative.
 *
 * All request-regarding email passes the delivery seam in
 * lib/services/dynamics/email.js (refused for test requests when
 * TEST_REQUEST_ISOLATION=on). Senders that mint links or write records before
 * the seam would see the email also refuse early.
 */

import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '../..');
const SCAN_DIRS = ['lib', 'pages', 'shared'];
const TRANSPORT_FILES = new Set([
  'lib/services/dynamics/email.js',
  'lib/services/dynamics-service.js',
  'lib/dataverse/adapters/email-activity.js',
]);
const SENDER_PATTERN = /\.createAndSendEmail\(|\.createEmailActivity\(|DynamicsService\.sendEmail\(|adapters\/email-activity|emailActivityAdapter/;

// file → { audience, early }. `early` lists the exported entry functions that
// must themselves call assertRequestEmailAllowed before minting links, writing
// records or sending (senders the delivery seam cannot see, or that act before
// it).
const RECORDED_SENDERS = {
  'lib/services/meeting-coordination/invitation-service.js': {audience:'materials',early:[],note:'assertCurrent checks resolved recipients with assertEmailAllowed before both creation and send; request-bound Dynamics transport rechecks test state'},
  // Cycle-level notices: release notices reject nonordinary roster rows before
  // journal/email writes; historical notices expose only revalidated labels.
  'lib/services/board-writeups/notifications.js': { audience: 'staff', early: [] },
  'lib/services/admin/test-email-service.js': { audience: 'staff', early: [] },
  // All proposals link email (plan step A): not regarding any request; the edition it links excludes test requests.
  'lib/services/board-directory/email-service.js': { audience: 'board', early: [] },
  // Group-review handoff (Stage 4): regarding the request, so the delivery seam refuses test requests.
  'lib/services/final-writeup/handoff-email-service.js': { audience: 'staff', early: [] },
  // Leadership digest (Stage 5): not regarding one request, so test requests are excluded in its request query.
  'lib/services/final-writeup/leadership-digest-service.js': { audience: 'staff', early: [] },
  'lib/services/meeting-tracker/agenda-service.js': { audience: 'staff', early: [] },
  'lib/services/notification-service.js': { audience: 'staff', early: [] },
  // Advisor emails (not regarding a request): an ordinary send lists only
  // ordinary requests (the snapshot classifies each); a test send needs
  // TEST_REQUEST_ISOLATION on, goes only to the sender, and passes
  // the test-request recipient allowlist at prepare and again before dispatch.
  'lib/services/proposal-lists/advisor-email-service.js': { audience: 'advisor', early: [] },
  'lib/services/pre-site-visit/distribution/dependencies.js': { audience: 'request-distribution', early: [] },
  'lib/services/pre-site-visit/distribution/send.js': { audience: 'request-distribution', early: [] },
  'lib/services/review-manager/send-emails-service.js': { audience: 'reviewer', early: [] },
  'lib/services/review-manager/withdraw-sufficient-service.js': { audience: 'reviewer', early: [] },
  'lib/services/reviewer-acceptance-email.js': { audience: 'reviewer', early: [] },
  'lib/services/reviewer-due-extension.js': { audience: 'reviewer', early: [] },
  'lib/services/reviewer-engagement/terminal-transition.js': { audience: 'reviewer', early: [] },
  'lib/services/reviewer-reminder-sweep.js': { audience: 'reviewer', early: [] },
  'lib/services/reviewer-thankyou-sweep.js': { audience: 'reviewer', early: [] },
  // deliverScheduledEmail checks the request before its claim (injected
  // resolveTestState); sendEmail's dispatch recheck is the backstop.
  'lib/services/scheduled-email-service.js': { audience: 'grantee', early: [] },
  'lib/services/site-visit-materials/collection-service.js': {
    audience: 'materials',
    early: ['createMaterialsCollection', 'inviteMaterialsContributors', 'remindMaterialsContributors'],
  },
  'lib/services/workbench/grantee-deliverables/send-invite-service.js': { audience: 'grantee', early: ['sendGranteeInvite'] },
};

// lib/ files that reach a sender through its exported send helpers rather than
// the transport, with where their test-request refusal lives.
const RECORDED_INDIRECT = {
  'lib/services/board-writeups/worker.js': 'deliverNotice refuses nonordinary release requests before journal/email writes and revalidates historical labels; the worker requires explicit Board activation',
  'lib/services/cron/grantee-deliverable-reminders-service.js': 'processRow skips test requests before recipient reads or ledger writes; deliverScheduledEmail checks before claim',
  'lib/services/pre-site-visit/artifact-service.js': 'group-review regeneration stages only a durable intent before activation; deliverGroupReviewHandoff creates a regarding-Request email and the shared Dynamics transport test-request check plus dispatch recheck refuse delivery',
  'lib/services/reviewer-manual-reminder.js': 'sendOneReminder sends with the request as regarding; delivery seam and dispatch recheck',
  'lib/services/site-visit-materials/reminder-sweep.js': 'per-row check before read, preparation or claim; sendReminderEmail uses shared Dynamics Request recheck after claim',
};

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') walk(full, out);
    } else if (/\.(m?js)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function derivedSenders() {
  const found = [];
  for (const dir of SCAN_DIRS) {
    for (const file of walk(path.join(ROOT, dir))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      if (TRANSPORT_FILES.has(rel)) continue;
      if (SENDER_PATTERN.test(fs.readFileSync(file, 'utf8'))) found.push(rel);
    }
  }
  return found.sort();
}

test('the recorded sender set matches the senders derived from source', () => {
  expect(derivedSenders()).toEqual(Object.keys(RECORDED_SENDERS).sort());
});

const SEND_HELPER = /^(send|deliver|invite|remind|notify|dispatch)|Email/i;

function exportedFunctionBodies(source) {
  const bodies = {};
  const starts = [...source.matchAll(/export (?:async )?function (\w+)\(/g)];
  starts.forEach((match, i) => {
    const end = i + 1 < starts.length ? starts[i + 1].index : source.length;
    bodies[match[1]] = source.slice(match.index, end);
  });
  return bodies;
}

test('the recorded indirect senders match those derived from source', () => {
  const helpers = {};
  for (const file of Object.keys(RECORDED_SENDERS)) {
    for (const name of Object.keys(exportedFunctionBodies(fs.readFileSync(path.join(ROOT, file), 'utf8')))) {
      if (SEND_HELPER.test(name)) helpers[name] = file;
    }
  }
  const indirect = new Set();
  for (const file of walk(path.join(ROOT, 'lib'))) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (RECORDED_SENDERS[rel] || TRANSPORT_FILES.has(rel)) continue;
    const source = fs.readFileSync(file, 'utf8');
    for (const [name, owner] of Object.entries(helpers)) {
      if (owner !== rel && new RegExp(`\\b${name}\\(`).test(source)) indirect.add(rel);
    }
  }
  expect([...indirect].sort()).toEqual(Object.keys(RECORDED_INDIRECT).sort());
});

test.each(Object.entries(RECORDED_SENDERS).flatMap(([file, v]) => v.early.map((fn) => [fn, file])))(
  '%s in %s refuses test requests early',
  (fn, file) => {
    const body = exportedFunctionBodies(fs.readFileSync(path.join(ROOT, file), 'utf8'))[fn];
    expect(body).toBeDefined();
    expect(body).toMatch(/assertRequestEmailAllowed\(/);
  },
);

test.each([
  ['lib/services/site-visit-materials/collection-service.js', 'createMaterialsCollection'],
  ['lib/services/site-visit-materials/collection-service.js', 'inviteMaterialsContributors'],
  ['lib/services/site-visit-materials/collection-service.js', 'remindMaterialsContributors'],
  ['lib/services/workbench/grantee-deliverables/send-invite-service.js', 'sendGranteeInvite'],
])('%s passes recipients to the early test-request check', (file, fn) => {
  const body = exportedFunctionBodies(fs.readFileSync(path.join(ROOT, file), 'utf8'))[fn];
  expect(body).toMatch(/assertRequestEmailAllowed\(requestId,\s*\{\s*recipients:/);
});

test('the delivery seam still guards both email creation and dispatch', () => {
  const seam = fs.readFileSync(path.join(ROOT, 'lib/services/dynamics/email.js'), 'utf8');
  // S546: both calls now pass a recipients loader for the test-Request allowlist;
  // one guards creation and one the dispatch recheck.
  expect(seam.match(/await assertEmailNotAboutTestRequest\(svc, regardingId, regardingType, async \(\) =>/g) || []).toHaveLength(2);
  expect(seam).toMatch(/await assertSendNotAboutTestRequest\(svc, emailId\);/);
});
