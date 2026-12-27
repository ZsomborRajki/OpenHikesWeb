-- An overlapping sweep can skip a generation already being cleared.
-- A stopped invocation holds it for at most one slot plus clock rounding.
ALTER TABLE removals ADD COLUMN busy_until INTEGER NOT NULL DEFAULT 0;
