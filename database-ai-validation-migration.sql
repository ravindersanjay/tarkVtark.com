-- Add persisted AI quality metadata for existing debate replies.
ALTER TABLE replies
    ADD COLUMN IF NOT EXISTS quality_score INTEGER,
    ADD COLUMN IF NOT EXISTS quality_feedback TEXT;
