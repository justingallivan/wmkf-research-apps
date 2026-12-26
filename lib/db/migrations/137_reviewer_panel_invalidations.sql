-- A server-observed eligibility loss must outlive a transient hold.
-- Never update the PD's history on read. A fresh decision has a new digest.
CREATE TABLE reviewer_panel_invalidations (
  decision_hash text PRIMARY KEY CHECK (decision_hash ~ '^[0-9a-f]{64}$'),
  observed_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
