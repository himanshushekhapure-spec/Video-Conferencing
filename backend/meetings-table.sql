-- Run this if you need the meetings table with SERIAL id and meeting_id.
-- Ensure users.id is INTEGER (SERIAL) for the foreign key, or change host_id type to match.

CREATE TABLE IF NOT EXISTS meetings (
  id SERIAL PRIMARY KEY,
  meeting_id VARCHAR(50) UNIQUE NOT NULL,
  host_id INTEGER REFERENCES users(id),
  title VARCHAR(255),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
