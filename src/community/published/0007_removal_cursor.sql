-- The next claim skips the last dispatched pair on its first walk.
-- This is a starting point only. It never certifies deletion.
ALTER TABLE removals ADD COLUMN last_key TEXT;
