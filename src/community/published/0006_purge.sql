-- Purge confirmation survives an independent origin failure.
ALTER TABLE removals ADD COLUMN purged INTEGER NOT NULL DEFAULT 0 CHECK (purged IN (0, 1));
