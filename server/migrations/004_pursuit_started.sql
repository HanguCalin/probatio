-- One pursuit stream per session (contracts §3): claimed by one atomic UPDATE, kept in the database
-- (not in memory) because the server restarts when the free Render plan wakes up.
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS pursuit_started_at timestamptz;
