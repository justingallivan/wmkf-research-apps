-- Keep triage recommendations apart per Dataverse environment (Codex review of
-- D83 slice 1, P1). Preview and Production can share this Postgres database, and
-- a sandbox copy can carry the Production request and PD ids, so the Dataverse
-- host (the hostname of DYNAMICS_URL, as j27_integrity_jobs.target_host) joins the
-- key. Migration 114 was applied 2026-12-02 before any code used the table, so it
-- holds no rows; SET NOT NULL fails loudly instead of guessing if one exists.

ALTER TABLE triage_recommendations ADD COLUMN IF NOT EXISTS target_host TEXT;
ALTER TABLE triage_recommendations ALTER COLUMN target_host SET NOT NULL;
ALTER TABLE triage_recommendations DROP CONSTRAINT IF EXISTS triage_recommendations_pkey;
ALTER TABLE triage_recommendations ADD PRIMARY KEY (target_host, request_id, pd_systemuser_id);
