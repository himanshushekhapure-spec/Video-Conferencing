-- Meeting transcripts table
-- Run: node apply-transcript-schema.js
--
-- If the table already exists WITHOUT user_id, run the migration below first:
--   ALTER TABLE meeting_transcripts ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;
--   CREATE INDEX IF NOT EXISTS idx_meeting_transcripts_user_id ON meeting_transcripts(user_id);
--   CREATE INDEX IF NOT EXISTS idx_meeting_transcripts_meeting_id ON meeting_transcripts(meeting_id);

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS meeting_transcripts (
  id           UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  meeting_id   VARCHAR(255) NOT NULL,
  meeting_name VARCHAR(255) NOT NULL,
  transcript   TEXT         NOT NULL,
  user_id      UUID         REFERENCES users(id) ON DELETE SET NULL,
  created_at   TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

-- Index for fast per-user lookups (getTranscriptsByUser runs WHERE user_id = $1)
CREATE INDEX IF NOT EXISTS idx_meeting_transcripts_user_id    ON meeting_transcripts(user_id);

-- Index for lookup by meeting (useful for dedup / admin queries)
CREATE INDEX IF NOT EXISTS idx_meeting_transcripts_meeting_id ON meeting_transcripts(meeting_id);
