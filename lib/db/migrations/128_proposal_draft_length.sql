-- Widen the private draft only. Existing rows and discussion references remain valid.
SET LOCAL lock_timeout = '5s';
ALTER TABLE proposal_discussions
  DROP CONSTRAINT proposal_discussions_draft_check,
  ADD CONSTRAINT proposal_discussions_draft_check CHECK (length(draft) BETWEEN 1 AND 32000);
