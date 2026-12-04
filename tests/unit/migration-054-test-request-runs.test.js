import fs from 'node:fs';
import path from 'node:path';
import { bootstrapFreshDatabase, readMigrationManifest } from '../../scripts/lib/fresh-database-bootstrap';
import { stripOuterTxn } from '../../scripts/apply-migrations.js';
import {
  CAST_ROLES, LEDGER_RECIPES, LEDGER_REASON_CODES, LEDGER_RECEIPT_KEYS, LEDGER_RESOURCE_KINDS, LEDGER_STEPS,
} from '../../lib/services/test-requests/run-ledger.js';

/**
 * Migration 054 (lib/db/migrations/054_test_request_runs.sql) adds CHECK
 * constraints enforced by live Postgres, not application code. This repo has
 * no live/in-memory Postgres harness for exercising CHECK constraint
 * behavior directly (see
 * tests/unit/migration-053-pre-site-distribution-review-bundle.test.js for
 * the precedent this file mirrors). So this test is a pure-JS mirror of each
 * constraint's boolean logic, kept byte-for-byte equivalent to the SQL — if
 * the SQL and this mirror diverge, both must be re-checked together.
 */

const STATUSES = ['prepared', 'creating', 'ready', 'needs_attention', 'retiring', 'retired'];
const RESOURCE_OUTCOMES = [
  'planned', 'dispatched', 'verified', 'recovered', 'conflict', 'rejected', 'ambiguous', 'failed',
];

/** Mirrors the `status` CHECK on test_request_runs. */
function isValidStatus(status) {
  return STATUSES.includes(status);
}

/** Mirrors test_request_runs_needs_attention_reason_coherence. */
function satisfiesNeedsAttentionCoherence({ status, needsAttentionReason = null }) {
  if (status === 'needs_attention') return needsAttentionReason !== null;
  return needsAttentionReason === null;
}

/** Mirrors test_request_runs_ready_request_number. */
const REQUEST_NUMBER_SHAPE = /^[0-9]{1,10}$/;
/** Mirrors test_request_runs_request_number_shape. */
function satisfiesRequestNumberShape({ destinationRequestNumber = null }) {
  return destinationRequestNumber === null || REQUEST_NUMBER_SHAPE.test(destinationRequestNumber);
}
function satisfiesReadyRequestNumber({ status, destinationRequestNumber = null }) {
  return status !== 'ready' || (destinationRequestNumber !== null && REQUEST_NUMBER_SHAPE.test(destinationRequestNumber));
}

/** Mirrors test_request_runs_completed_at_coherence. */
function satisfiesCompletedAtCoherence({ status, completedAt = null }) {
  if (status === 'ready') return completedAt !== null;
  if (['prepared', 'creating', 'needs_attention'].includes(status)) return completedAt === null;
  // retiring/retired: reachable from ready (completed_at set) or from
  // needs_attention (completed_at null), so either is admitted.
  return status === 'retiring' || status === 'retired';
}

/** Mirrors the `resource_kind` CHECK on test_request_run_resources. */
function isValidResourceKind(kind) {
  return [
    'dataverse_request', 'dataverse_request_patch', 'sharepoint_folder',
    'dataverse_document_location', 'sharepoint_file', 'workflow_bypass',
    'dataverse_request_document', 'foundation_baseline',
    'dataverse_potential_reviewer', 'dataverse_reviewer_suggestion', 'dataverse_review_answer_set',
  ].includes(kind);
}

/** Mirrors the `system` CHECK on test_request_run_resources. */
function isValidResourceSystem(system) {
  return system === 'dataverse' || system === 'sharepoint';
}

/** Mirrors the `outcome` CHECK on test_request_run_resources. */
function isValidResourceOutcome(outcome) {
  return RESOURCE_OUTCOMES.includes(outcome);
}

/** Mirrors the `destination_environment` CHECK on test_request_runs. */
function isValidDestinationEnvironment(env) {
  return env === 'sandbox' || env === 'production';
}

describe('migration 054 CHECK constraints (pure-JS mirror)', () => {
  describe('status enum', () => {
    it.each(STATUSES)('accepts %s', (status) => {
      expect(isValidStatus(status)).toBe(true);
    });

    it('rejects an unknown status', () => {
      expect(isValidStatus('archived')).toBe(false);
      expect(isValidStatus('')).toBe(false);
    });
  });

  describe('test_request_runs_needs_attention_reason_coherence', () => {
    it('requires a reason when status is needs_attention', () => {
      expect(satisfiesNeedsAttentionCoherence({ status: 'needs_attention', needsAttentionReason: 'stuck' })).toBe(true);
      expect(satisfiesNeedsAttentionCoherence({ status: 'needs_attention', needsAttentionReason: null })).toBe(false);
    });

    it('forbids a reason for every other status', () => {
      for (const status of STATUSES.filter((s) => s !== 'needs_attention')) {
        expect(satisfiesNeedsAttentionCoherence({ status, needsAttentionReason: null })).toBe(true);
        expect(satisfiesNeedsAttentionCoherence({ status, needsAttentionReason: 'stuck' })).toBe(false);
      }
    });
  });

  describe('test_request_runs_completed_at_coherence', () => {
    it('ready requires completed_at', () => {
      expect(satisfiesCompletedAtCoherence({ status: 'ready', completedAt: new Date() })).toBe(true);
      expect(satisfiesCompletedAtCoherence({ status: 'ready', completedAt: null })).toBe(false);
    });

    it('pre-terminal states forbid completed_at', () => {
      for (const status of ['prepared', 'creating', 'needs_attention']) {
        expect(satisfiesCompletedAtCoherence({ status, completedAt: new Date() })).toBe(false);
        expect(satisfiesCompletedAtCoherence({ status, completedAt: null })).toBe(true);
      }
    });

    it('retiring/retired admit either, so ready -> retiring and needs_attention -> retiring are both legal', () => {
      for (const status of ['retiring', 'retired']) {
        expect(satisfiesCompletedAtCoherence({ status, completedAt: new Date() })).toBe(true);
        expect(satisfiesCompletedAtCoherence({ status, completedAt: null })).toBe(true);
      }
    });
  });

  describe('test_request_runs_ready_request_number', () => {
    it('ready requires a destination request number; other states do not', () => {
      expect(satisfiesReadyRequestNumber({ status: 'ready', destinationRequestNumber: '1000340' })).toBe(true);
      expect(satisfiesReadyRequestNumber({ status: 'ready' })).toBe(false);
      expect(satisfiesReadyRequestNumber({ status: 'ready', destinationRequestNumber: '' })).toBe(false);
      expect(satisfiesReadyRequestNumber({ status: 'ready', destinationRequestNumber: 'abc' })).toBe(false);
      expect(satisfiesRequestNumberShape({ destinationRequestNumber: 'abc' })).toBe(false);
      expect(satisfiesRequestNumberShape({ destinationRequestNumber: '' })).toBe(false);
      expect(satisfiesRequestNumberShape({ destinationRequestNumber: null })).toBe(true);
      expect(satisfiesRequestNumberShape({ destinationRequestNumber: '1000340' })).toBe(true);
      for (const status of ['prepared', 'creating', 'needs_attention', 'retiring', 'retired']) {
        expect(satisfiesReadyRequestNumber({ status })).toBe(true);
      }
    });
  });

  describe('destination_environment enum', () => {
    it('accepts sandbox and production', () => {
      expect(isValidDestinationEnvironment('sandbox')).toBe(true);
      expect(isValidDestinationEnvironment('production')).toBe(true);
    });

    it('rejects anything else', () => {
      expect(isValidDestinationEnvironment('staging')).toBe(false);
    });
  });

  describe('resource_kind enum', () => {
    it.each([
      'dataverse_request', 'dataverse_request_patch', 'sharepoint_folder',
      'dataverse_document_location', 'sharepoint_file', 'workflow_bypass',
      'dataverse_request_document', 'foundation_baseline',
      'dataverse_potential_reviewer', 'dataverse_reviewer_suggestion', 'dataverse_review_answer_set',
    ])('accepts %s', (kind) => {
      expect(isValidResourceKind(kind)).toBe(true);
    });

    it('rejects an unknown kind', () => {
      expect(isValidResourceKind('dataverse_delete')).toBe(false);
    });
  });

  describe('resource system enum', () => {
    it('accepts dataverse and sharepoint', () => {
      expect(isValidResourceSystem('dataverse')).toBe(true);
      expect(isValidResourceSystem('sharepoint')).toBe(true);
    });

    it('rejects anything else', () => {
      expect(isValidResourceSystem('graph')).toBe(false);
    });
  });

  describe('resource outcome enum', () => {
    it.each(RESOURCE_OUTCOMES)('accepts %s', (outcome) => {
      expect(isValidResourceOutcome(outcome)).toBe(true);
    });

    it('rejects an unknown outcome', () => {
      expect(isValidResourceOutcome('succeeded')).toBe(false);
    });
  });
});

// Migration 120 (J27 clone people, 2026-12-04) re-adds the step, resource-kind
// and cast-role CHECKs and the receipt function with the values it adds.
const CLONE_PEOPLE_MIGRATION = 'lib/db/migrations/120_test_request_clone_people.sql';
const ADDED_IN_120 = Object.freeze({ steps: ['attach_people'], kinds: ['dataverse_request_person'], receiptKeys: ['requestPersonId'] });

describe('migration 054 real SQL contains the load-bearing predicates the pure-JS mirror assumes', () => {
  const migration = fs.readFileSync(
    path.join(process.cwd(), 'lib/db/migrations/054_test_request_runs.sql'),
    'utf8',
  );
  const migration120 = fs.readFileSync(path.join(process.cwd(), CLONE_PEOPLE_MIGRATION), 'utf8');

  it('defines the status CHECK with all six states', () => {
    for (const status of STATUSES) {
      expect(migration).toContain(`'${status}'`);
    }
  });

  it('defines the needs_attention_reason coherence constraint', () => {
    expect(migration).toContain('test_request_runs_needs_attention_reason_coherence');
    expect(migration).toContain("status = 'needs_attention' AND needs_attention_reason IS NOT NULL");
    expect(migration).toContain("status <> 'needs_attention' AND needs_attention_reason IS NULL");
  });

  it('defines the ready-requires-request-number constraint', () => {
    expect(migration).toContain('test_request_runs_ready_request_number');
    // NULL ~ regex is NULL and a NULL CHECK passes, so the non-null test is explicit.
    expect(migration).toContain("status <> 'ready' OR (destination_request_number IS NOT NULL AND destination_request_number ~ '^[0-9]{1,10}$')");
    expect(migration).toContain('test_request_runs_request_number_shape');
    expect(migration).toContain("destination_request_number IS NULL OR destination_request_number ~ '^[0-9]{1,10}$'");
  });

  it('defines the completed_at coherence constraint', () => {
    expect(migration).toContain('test_request_runs_completed_at_coherence');
    expect(migration).toContain("(status = 'ready' AND completed_at IS NOT NULL)");
    expect(migration).toContain("(status IN ('prepared', 'creating', 'needs_attention') AND completed_at IS NULL)");
    expect(migration).toContain("OR status IN ('retiring', 'retired')");
  });

  it('defines the resource outcome CHECK with all eight outcomes', () => {
    for (const outcome of RESOURCE_OUTCOMES) {
      expect(migration).toContain(`'${outcome}'`);
    }
  });

  it('uses IF NOT EXISTS for every table and index', () => {
    expect((migration.match(/CREATE TABLE IF NOT EXISTS/g) || []).length).toBe(6);
    expect((migration.match(/CREATE UNIQUE INDEX IF NOT EXISTS/g) || []).length).toBe(2);
    expect((migration.match(/CREATE INDEX IF NOT EXISTS/g) || []).length).toBe(3);
  });

  it('never stores credentials, bodies, or bundle contents (no such columns declared)', () => {
    // Column declarations only: the receipt function and the credential CHECKs
    // legitimately NAME the shapes they reject.
    const columnNames = migration
      .split('\n')
      .map((line) => line.match(/^\s{2}([a-z_]+)\s+(?:UUID|TEXT|INTEGER|BIGSERIAL|TIMESTAMPTZ|DATE|JSONB)\b/))
      .filter(Boolean)
      .map((match) => match[1]);
    expect(columnNames.length).toBeGreaterThan(40);
    expect(columnNames.join('\n')).not.toMatch(/credential|bearer|body|bundle_bytes|document|access_token|purpose|narrative/i);
  });

  it('enforces the receipt grammar in PostgreSQL (Codex round twelve): a receipt function guards all three JSONB columns', () => {
    expect(migration).toContain('CREATE OR REPLACE FUNCTION test_request_receipt_ok(receipt JSONB)');
    expect(migration).toContain('planned_identity  JSONB NOT NULL CHECK (test_request_receipt_ok(planned_identity))');
    expect(migration).toContain('source_provenance JSONB NULL CHECK (test_request_receipt_ok(source_provenance))');
    expect(migration).toContain('readback          JSONB NULL CHECK (test_request_receipt_ok(readback))');
    for (const key of LEDGER_RECEIPT_KEYS) expect(ADDED_IN_120.receiptKeys.includes(key) ? migration120 : migration).toContain(`'${key}'`);
    // Credential prefixes are excluded at the run level too, inside the b! wrapper.
    expect(migration).toContain("expected_graph_drive_id !~ '(gh[pousr]_|github_pat_|sk-|xox[abprs]-|AKIA[0-9A-Z]{16}|eyJ[A-Za-z0-9_-]{8}|glpat-|AIza|Bearer_)'");
    // The fresh-install mirror carries the identical function body.
    const setupSql = fs.readFileSync(path.join(process.cwd(), 'scripts/setup-database.js'), 'utf8');
    const fnBody = (sql) => {
      const start = sql.indexOf('CREATE OR REPLACE FUNCTION test_request_receipt_ok');
      const end = sql.indexOf('$receipt$', sql.indexOf('$receipt$', start) + 9);
      expect(start).toBeGreaterThan(-1);
      expect(end).toBeGreaterThan(start);
      return sql.slice(start, end).replace(/\s+/g, ' ').trim();
    };
    const slotMigration = fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations/058_test_request_cast_slot_bindings.sql'), 'utf8');
    expect(fnBody(slotMigration)).toBe(fnBody(migration));
    expect(fnBody(migration)).not.toContain('\\');
    // 098 (J27 file destinations) is the latest definition: it differs from
    // 054 only by the Submission-Documents folder and the two J27 filenames,
    // and the fresh-install mirror carries that latest body.
    const j27Migration = fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations/098_test_request_j27_file_names.sql'), 'utf8');
    const widened = fnBody(migration)
      .replace('(/(Phase I|AI Materials|Reviewer Materials|', '(/(Phase I|AI Materials|Submission-Documents|Reviewer Materials|')
      .replace('|(Phase I|AI Materials|Reviewer Materials|', '|(Phase I|AI Materials|Submission-Documents|Reviewer Materials|')
      .replace('(Proposal|ProposalNarrative|ProposalBibliography)_', '(Proposal|ProposalNarrative|ProposalBibliography|Project-Narrative|Bibliography)_');
    expect(widened).not.toBe(fnBody(migration));
    expect(fnBody(j27Migration)).toBe(widened);
    // 099 (combined narrative and bibliography) differs from 098 only by the
    // Narrative-Bibliography filename.
    const combinedMigration = fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations/099_test_request_narrative_bibliography.sql'), 'utf8');
    const widenedAgain = fnBody(j27Migration)
      .replace('(Proposal|ProposalNarrative|ProposalBibliography|Project-Narrative|Bibliography)_', '(Proposal|ProposalNarrative|ProposalBibliography|Project-Narrative|Bibliography|Narrative-Bibliography)_');
    expect(widenedAgain).not.toBe(fnBody(j27Migration));
    expect(fnBody(combinedMigration)).toBe(widenedAgain);
    // 119 (J27 intake files, 2026-12-03) is now the latest definition: it
    // differs from 099 only by the staff version, Biosketches, Other-Support,
    // Collaboration-Letters and Graphical-Abstract names, and the fresh-install
    // mirror carries that latest body.
    const intakeMigration = fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations/119_test_request_j27_intake_files.sql'), 'utf8');
    const widenedForIntake = fnBody(combinedMigration)
      .replace('|Narrative-Bibliography)_[0-9]{1,10}[.]pdf|', '|Narrative-Bibliography|Biosketches|Other-Support|Collaboration-Letters|TEST_Staff-Version)_[0-9]{1,10}[.]pdf|Graphical-Abstract_[0-9]{1,10}[.](png|jpg|jpeg)|');
    expect(widenedForIntake).not.toBe(fnBody(combinedMigration));
    expect(fnBody(intakeMigration)).toBe(widenedForIntake);
    // 120 (J27 clone people, 2026-12-04) is now the latest definition: it
    // differs from 119 only by the requestPersonId GUID key, and the
    // fresh-install mirror carries that latest body.
    const withRequestPerson = fnBody(intakeMigration)
      .replace("'researchLeaderContactId') THEN", "'researchLeaderContactId', 'requestPersonId') THEN");
    expect(withRequestPerson).not.toBe(fnBody(intakeMigration));
    expect(fnBody(migration120)).toBe(withRequestPerson);
    expect(fnBody(setupSql)).toBe(fnBody(migration120));
  });

  it('enforces the JS text grammars in PostgreSQL (Codex round eleven): every grammar-bound column has a CHECK', () => {
    for (const name of [
      'test_request_runs_actor_id_shape', 'test_request_runs_idempotency_key_digest', 'test_request_runs_current_step_enum',
      'test_request_runs_recipe_enum', 'test_request_runs_host_shapes', 'test_request_runs_source_shapes',
      'test_request_runs_digest_shapes', 'test_request_runs_graph_identity_shapes', 'test_request_runs_fiscal_year_shape',
      'test_request_runs_test_label_derived', 'test_request_runs_reason_codes',
      'test_request_run_resources_step_enum', 'test_request_run_resources_error_code',
    ]) {
      expect(migration).toContain(`CONSTRAINT ${name}`);
    }
    expect(migration).toContain("expected_graph_drive_id ~ '^b![A-Za-z0-9_-]{16,120}$'");
    expect(migration).toContain("idempotency_key ~ '^[0-9a-f]{64}$'");
    // The SQL enum lists are generated from the JS exports; both step and reason sets must appear in full.
    for (const step of LEDGER_STEPS) expect(ADDED_IN_120.steps.includes(step) ? migration120 : migration).toContain(`'${step}'`);
    for (const code of LEDGER_REASON_CODES) expect(migration).toContain(`'${code}'`);
  });
});

describe('migration 054 and the later migration manifest', () => {
  const manifest = JSON.parse(fs.readFileSync(
    path.join(process.cwd(), 'lib/db/migrations-manifest.json'),
    'utf8',
  ));

  it('tracks 054_test_request_runs.sql directly after 053 and before later numbered migrations', () => {
    const ledgerIndex = manifest.files.indexOf('054_test_request_runs.sql');
    expect(ledgerIndex).toBeGreaterThan(0);
    expect(manifest.files[ledgerIndex - 1]).toBe('053_pre_site_distribution_review_bundle.sql');
    expect(manifest.files.indexOf('055_post_presentation_materials.sql')).toBeGreaterThan(ledgerIndex);
    expect(manifest.files.indexOf('056_integrity_screenings_request_id.sql')).toBeGreaterThan(ledgerIndex);
    expect(manifest.files.indexOf('057_integrity_screening_reviews.sql')).toBeGreaterThan(ledgerIndex);
    expect(manifest.files.indexOf('058_test_request_cast_slot_bindings.sql')).toBeGreaterThan(ledgerIndex);
  });

  it('manifest-driven fresh install executes migrations 058 and 059 and records their filenames', async () => {
    const migrationName = '058_test_request_cast_slot_bindings.sql';
    const recipientMigrationName = '059_scheduled_email_recipient_generation.sql';
    expect(readMigrationManifest()).toContain(migrationName);
    expect(readMigrationManifest()).toContain(recipientMigrationName);
    const migration058 = fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations/058_test_request_cast_slot_bindings.sql'), 'utf8');
    const migration059 = fs.readFileSync(path.join(process.cwd(), 'lib/db/migrations', recipientMigrationName), 'utf8');
    const calls = [];
    const client = { query: jest.fn(async (sql, params) => {
      calls.push({ sql, params });
      if (sql.includes('FROM pg_catalog.pg_tables')) return { rows: [] };
      if (sql.includes('SELECT name FROM schema_migrations')) return { rows: [] };
      if (sql.includes('FROM information_schema.tables')) return { rows: [] };
      return { rows: [] };
    }) };
    await bootstrapFreshDatabase(client, { baseGroups: [], supplementalGroups: [] });
    expect(calls.some(({ sql }) => sql === stripOuterTxn(migration058))).toBe(true);
    expect(calls.some(({ sql }) => sql === stripOuterTxn(migration059))).toBe(true);
    expect(calls).toContainEqual(expect.objectContaining({
      params: [migrationName, 'setup-database.js (migration SQL executed)'],
    }));
    expect(calls).toContainEqual(expect.objectContaining({
      params: [recipientMigrationName, 'setup-database.js (migration SQL executed)'],
    }));
  });

  function normalize(sql) {
    return sql.replace(/\s+/g, ' ').trim();
  }

  function extractCreateTableBodies(sql) {
    const bodies = [];
    const regex = /CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(/g;
    let match;
    while ((match = regex.exec(sql)) !== null) {
      const tableName = match[1];
      const start = match.index + match[0].length;
      let depth = 1;
      let i = start;
      while (i < sql.length && depth > 0) {
        if (sql[i] === '(') depth += 1;
        else if (sql[i] === ')') depth -= 1;
        i += 1;
      }
      bodies.push({ tableName, body: normalize(sql.slice(start, i - 1)) });
    }
    return bodies;
  }

  it('setup-database.js V55 mirror has the same CREATE TABLE bodies as migration 054', () => {
    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), 'lib/db/migrations/054_test_request_runs.sql'),
      'utf8',
    );
    const setupSql = fs.readFileSync(
      path.join(process.cwd(), 'scripts/setup-database.js'),
      'utf8',
    );

    const migrationTables = extractCreateTableBodies(migrationSql);
    expect(migrationTables.map((t) => t.tableName)).toEqual([
      'test_request_runs',
      'test_request_run_resources',
      'test_request_run_reviewer_assignments',
      'test_request_status_changes',
      'test_request_cast_members',
      'test_request_cast_bindings',
    ]);

    // Isolate the v55Statements array text in setup-database.js so we don't
    // accidentally match some other migration's mirrored CREATE TABLE.
    const v55Start = setupSql.indexOf('const v55Statements = [');
    expect(v55Start).toBeGreaterThan(-1);
    const v55End = setupSql.indexOf('\n];', v55Start);
    const v55Text = setupSql.slice(v55Start, v55End);

    const setupTables = extractCreateTableBodies(v55Text);
    expect(setupTables.map((t) => t.tableName)).toEqual([
      'test_request_runs',
      'test_request_run_resources',
      'test_request_run_reviewer_assignments',
      'test_request_status_changes',
      'test_request_cast_members',
      'test_request_cast_bindings',
    ]);

    for (let i = 0; i < migrationTables.length; i++) {
      expect(setupTables[i].body).toBe(migrationTables[i].body);
    }
  });
});

describe('P2-a (Opus round 1): each SQL CHECK is verified against its OWN parsed IN (...) list, not a hand-copied JS array', () => {
  function findBalanced(text, openIndex) {
    let depth = 0;
    for (let i = openIndex; i < text.length; i += 1) {
      if (text[i] === '(') depth += 1;
      else if (text[i] === ')') {
        depth -= 1;
        if (depth === 0) return text.slice(openIndex, i + 1);
      }
    }
    throw new Error(`unbalanced parens starting at ${openIndex}`);
  }

  /** Extract the string literals inside the Nth (default all) `IN (...)` list found after `marker` (which must itself end with the list's opening paren, e.g. "...CHECK (current_step IN ("). */
  function extractInLists(sql, marker, { count = 1 } = {}) {
    const markerIndex = sql.indexOf(marker);
    if (markerIndex === -1) throw new Error(`marker not found: ${JSON.stringify(marker)}`);
    // The CHECK's own outer parens bound the search so a constraint with two
    // IN (...) lists (test_request_runs_reason_codes) doesn't accidentally
    // pick up a later, unrelated constraint's list. Every marker used with
    // this function contains "CHECK (" literally, so its absolute position
    // in `sql` locates the CHECK's opening paren directly.
    const checkTextIndex = markerIndex + marker.indexOf('CHECK (');
    const outer = findBalanced(sql, sql.indexOf('(', checkTextIndex));
    const inOccurrences = [...outer.matchAll(/\bIN\s*\(/g)];
    if (inOccurrences.length < count) throw new Error(`expected at least ${count} IN(...) list(s) near ${JSON.stringify(marker)}, found ${inOccurrences.length}`);
    const lists = inOccurrences.slice(0, count).map((m) => {
      const openParenIndex = m.index + m[0].length - 1;
      const balanced = findBalanced(outer, openParenIndex);
      return [...balanced.matchAll(/'([^']*)'/g)].map((mm) => mm[1]);
    });
    return count === 1 ? lists[0] : lists;
  }

  /** resource_kind's CHECK is inline (no CONSTRAINT name), so it is anchored directly on the column+IN text rather than a constraint name. */
  function extractInlineInList(sql, marker) {
    const idx = sql.indexOf(marker);
    if (idx === -1) throw new Error(`marker not found: ${JSON.stringify(marker)}`);
    const openParenIndex = idx + marker.length - 1;
    const balanced = findBalanced(sql, openParenIndex);
    return [...balanced.matchAll(/'([^']*)'/g)].map((m) => m[1]);
  }

  function sorted(list) {
    return [...list].sort();
  }

  // 054 (and its CREATE TABLE mirror) holds every value except the ones 120
  // adds; 120 and the ALTERs the mirror appends hold exactly the JS sets.
  const before120 = (list, added) => list.filter((value) => !added.includes(value));
  describe('120 migration and its setup-database.js ALTER mirror', () => {
    const setupSql = fs.readFileSync(path.join(process.cwd(), 'scripts/setup-database.js'), 'utf8');
    const setupAlters = setupSql.slice(setupSql.indexOf('// Migration 120 (J27 clone people'));
    for (const [sqlLabel, sql] of [['120', fs.readFileSync(path.join(process.cwd(), CLONE_PEOPLE_MIGRATION), 'utf8')], ['setup ALTERs', setupAlters]]) {
      it(`${sqlLabel}: both step enums equal LEDGER_STEPS and the resource kinds equal LEDGER_RESOURCE_KINDS`, () => {
        expect(sorted(extractInLists(sql, 'CONSTRAINT test_request_runs_current_step_enum CHECK (current_step IN ('))).toEqual(sorted(LEDGER_STEPS));
        expect(sorted(extractInLists(sql, 'CONSTRAINT test_request_run_resources_step_enum CHECK (step IN ('))).toEqual(sorted(LEDGER_STEPS));
        expect(sorted(extractInLists(sql, 'CONSTRAINT test_request_run_resources_resource_kind_check CHECK (resource_kind IN ('))).toEqual(sorted(LEDGER_RESOURCE_KINDS));
        expect(sorted(extractInLists(sql, 'CONSTRAINT test_request_cast_members_role_check\n  CHECK (role IN ('))).toEqual(sorted(Object.keys(CAST_ROLES)));
      });
    }
  });

  for (const [label, filePath] of [
    ['054 migration', 'lib/db/migrations/054_test_request_runs.sql'],
    ['setup-database.js mirror', 'scripts/setup-database.js'],
  ]) {
    describe(label, () => {
      const sql = fs.readFileSync(path.join(process.cwd(), filePath), 'utf8');

      it('test_request_runs_current_step_enum equals LEDGER_STEPS before 120 exactly', () => {
        const list = extractInLists(sql, 'CONSTRAINT test_request_runs_current_step_enum CHECK (current_step IN (');
        expect(sorted(list)).toEqual(sorted(before120(LEDGER_STEPS, ADDED_IN_120.steps)));
      });

      it('test_request_run_resources_step_enum equals LEDGER_STEPS before 120 exactly', () => {
        const list = extractInLists(sql, 'CONSTRAINT test_request_run_resources_step_enum CHECK (step IN (');
        expect(sorted(list)).toEqual(sorted(before120(LEDGER_STEPS, ADDED_IN_120.steps)));
      });

      it('test_request_runs_recipe_enum equals LEDGER_RECIPES exactly', () => {
        const list = extractInLists(sql, 'CONSTRAINT test_request_runs_recipe_enum CHECK (recipe IN (');
        expect(sorted(list)).toEqual(sorted(LEDGER_RECIPES));
      });

      it('the inline resource_kind CHECK equals LEDGER_RESOURCE_KINDS before 120 exactly', () => {
        const list = extractInlineInList(sql, 'resource_kind IN (');
        expect(sorted(list)).toEqual(sorted(before120(LEDGER_RESOURCE_KINDS, ADDED_IN_120.kinds)));
      });

      it('test_request_runs_reason_codes (both needs_attention_reason and last_error lists) equal LEDGER_REASON_CODES exactly', () => {
        const [needsAttentionList, lastErrorList] = extractInLists(sql, 'CONSTRAINT test_request_runs_reason_codes CHECK (', { count: 2 });
        expect(sorted(needsAttentionList)).toEqual(sorted(LEDGER_REASON_CODES));
        expect(sorted(lastErrorList)).toEqual(sorted(LEDGER_REASON_CODES));
      });

      it('test_request_run_resources_error_code equals LEDGER_REASON_CODES exactly', () => {
        const list = extractInLists(sql, 'CONSTRAINT test_request_run_resources_error_code CHECK (');
        expect(sorted(list)).toEqual(sorted(LEDGER_REASON_CODES));
      });
    });
  }
});
