-- Legacy observations have no recorded viewer. New holds record the session
-- that observed them separately from the PD who made the original decision.
ALTER TABLE reviewer_panel_invalidations ADD COLUMN observed_by uuid;
