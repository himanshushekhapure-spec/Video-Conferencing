-- Scheduled meetings table (run after database.sql)
-- Run: psql -U postgres -h localhost -p 5432 -d Video_Conferencing -f scheduled_meetings_table.sql

CREATE TABLE IF NOT EXISTS scheduled_meetings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  code VARCHAR(50) UNIQUE NOT NULL,
  scheduled_at TIMESTAMP WITH TIME ZONE NOT NULL,
  created_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
