-- Scored proposals editions (docs/plans/SCORED_PROPOSALS_SHARING_PLAN_2026-12-17.md,
-- step B; owner decisions 30 and 40).
--
-- Migration 124 required every edition to hold at least one proposal. A
-- Scored edition ({environment}:{cycle}:scored, admitted by migration 131's
-- scope pattern) may be replaced by an empty one: approving an empty
-- replacement withdraws every Scored proposal from every live link at once.
-- Courtesy editions keep the non-empty rule, and every edition must still be
-- a JSON array. The service refuses an empty first approval; that rule is not
-- expressible here because the CHECK cannot tell an insert from a replacement.
--
-- No highlights column (decision 40).

-- Drop migration 124's unnamed items CHECK whatever name it was given
-- (Postgres normally calls it board_directory_editions_items_check), and any
-- earlier copy of the new rule, so a replay is safe. The scope CHECK from
-- migration 131 is left alone.
DO $$
DECLARE c record;
BEGIN
  FOR c IN
    SELECT conname FROM pg_constraint
     WHERE conrelid = 'board_directory_editions'::regclass AND contype = 'c'
       AND (conname = 'board_directory_editions_items_shape'
            OR (pg_get_constraintdef(oid) LIKE '%items%' AND pg_get_constraintdef(oid) NOT LIKE '%scope ~%'))
  LOOP
    EXECUTE format('ALTER TABLE board_directory_editions DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE board_directory_editions ADD CONSTRAINT board_directory_editions_items_shape
  CHECK (jsonb_typeof(items) = 'array' AND (jsonb_array_length(items) > 0 OR scope LIKE '%:scored'));
