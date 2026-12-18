-- Review state belongs to the owner's temporary discussion, like the draft.
SET LOCAL lock_timeout = '5s';
ALTER TABLE proposal_discussions ADD COLUMN reviewed boolean NOT NULL DEFAULT false;
