-- Older sends have no feedback credential. Their individual links remain valid.
ALTER TABLE advisor_email_sends
  ADD COLUMN IF NOT EXISTS feedback_digest TEXT,
  ADD COLUMN IF NOT EXISTS feedback_ciphertext TEXT;

ALTER TABLE advisor_email_send_items
  ADD COLUMN IF NOT EXISTS feedback_title TEXT,
  ADD COLUMN IF NOT EXISTS feedback_institution TEXT;
