-- User-scoped meetings: ensure meetings and scheduled_meetings are tied to users.
-- Run after database.sql and scheduled_meetings_table.sql if tables already exist.
-- meetings: host_id = userId (already in database.sql)
-- scheduled_meetings: created_by = userId (already in scheduled_meetings_table.sql)

-- Optional: add comment for clarity
COMMENT ON COLUMN meetings.host_id IS 'Owner user id (session user). Filter by this for user dashboard.';
COMMENT ON COLUMN scheduled_meetings.created_by IS 'Owner user id (session user). Filter by this for user dashboard.';
