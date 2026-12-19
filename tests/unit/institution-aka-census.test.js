/**
 * Institution AKA census (plan docs/plans/INSTITUTION_AKA_DISPLAY_PLAN_2026-12-19.md).
 *
 * The apps show an applicant institution by its account AKA. Every file that
 * still reads the formal name (the formatted applicant lookup, or
 * `requestInstitution`) is listed here with the reason. A new reader fails
 * this test: show the AKA through lib/services/institution-names.js, or add
 * the file with its reason after deciding it is an identity use.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SCAN = ['lib', 'pages', 'shared'];
const PATTERN = /requestInstitution\(|_akoya_applicantid_value_formatted|_akoya_applicantid_value@OData\.Community\.Display\.V1\.FormattedValue/;

const ALLOWED = {
  // Fallbacks behind the AKA.
  'shared/utils/institution.js': 'defines requestInstitution',
  'lib/services/institution-names.js': 'formal-name fallback for displayInstitution',
  'lib/services/external-review/context-service.js': 'portal fallback when the account cannot be read',
  'lib/services/site-visit-materials/collection-service.js': 'fallback behind displayInstitution',
  'lib/services/site-visit-materials/contributor-service.js': 'fallback behind displayInstitution',
  'lib/services/deliberation-briefing/briefing-page-service.js': 'fallback behind the account AKA',
  'lib/services/post-presentation-materials/presentation-page-service.js': 'fallback behind the account AKA',
  'lib/services/grantee-document-assembly.js': 'fallback behind the account AKA',
  'lib/services/pre-site-visit/proposal-core-service.js': 'fallback behind fundingHistoryInstitutionName (AKA first)',
  'lib/services/reviewer-finder/my-candidates-service.js': 'fallback behind its own AKA read',
  'lib/services/review-manager/render-emails-service.js': 'fallback behind displayInstitution',
  'lib/services/review-manager/draft-fingerprint.js': 'fallback behind displayInstitution',
  'lib/services/review-manager/reviewers-service.js': 'formal `applicant` beside the AKA institution',
  'lib/services/reviewer-request-context.js': 'conflict-matching name union; prompts use authorInstitutionLabel',
  'lib/services/workbench/dashboard-service.js': 'formal `applicant` beside the AKA institution',
  'lib/services/workbench/resolve-request-service.js': 'formal `applicant` beside the AKA institution',
  'lib/services/workbench/export-candidates-service.js': 'formal `applicant` beside the AKA institution',
  'lib/dataverse/adapters/reviewer-suggestion.js': 'adapter returns the formal name; services add the AKA',
  // Identity uses that keep the formal name.
  'lib/services/board-directory/inventory.js': 'directory formalName for search and either-name matching',
  'lib/services/proposal-lists/list-snapshot-service.js': 'old Scored list snapshots',
  'lib/services/review-documents/individual-file-service.js': 'retained review DOCX semantic hash',
  'lib/services/review-documents/individual-review-builder.js': 'retained review DOCX semantic hash',
  'lib/services/test-requests/admin-preview-service.js': 'Production-bound Test Request source',
  'lib/services/test-requests/admin-run-service.js': 'Production-bound Test Request source',
  'lib/services/test-requests/run-runner.js': 'Production-bound Test Request source',
  'lib/services/initial-assessment/artifact-model.js': 'generationKey input',
  'lib/services/initial-assessment/artifact-service.js': 'generationKey input',
  'lib/services/pre-rp-brief/input-service.js': 'brief fingerprint and distribution stale gate',
  'lib/services/meeting-tracker/session-service.js': 'agenda snapshot comparison',
  'lib/services/workbench/integrity-service.js': 'integrity roster comparison',
  'lib/services/board-writeups/source.js': 'SharePoint writeup filename',
  // Not changed by decision.
  'lib/services/reviewer-finder/my-proposals-service.js': '`applicant` has no UI reader',
  'lib/services/dynamics-explorer/tools/get-related.js': 'Explorer shows CRM values as stored',
};

function walk(dir, out) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(js|jsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const readers = SCAN.flatMap((dir) => walk(path.join(ROOT, dir), []))
  .filter((file) => PATTERN.test(fs.readFileSync(file, 'utf8')))
  .map((file) => path.relative(ROOT, file).split(path.sep).join('/'))
  .sort();

test('every formal-name reader is listed with its reason', () => {
  expect(readers.filter((file) => !ALLOWED[file])).toEqual([]);
});

test('no listed file has stopped reading the formal name (keep the list exact)', () => {
  expect(Object.keys(ALLOWED).filter((file) => !readers.includes(file)).sort()).toEqual([]);
});
