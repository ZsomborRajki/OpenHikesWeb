-- Three anonymous slots, shared by every Wikimedia host and Worker location.
CREATE TABLE IF NOT EXISTS wikimedia_calls (
 slot INTEGER PRIMARY KEY CHECK (slot BETWEEN 1 AND 3),
 generation INTEGER NOT NULL DEFAULT 0,
 leased_until INTEGER NOT NULL DEFAULT 0,
 pause_until INTEGER NOT NULL DEFAULT 0,
 period INTEGER NOT NULL DEFAULT 0,
 calls INTEGER NOT NULL DEFAULT 0,
 previous INTEGER NOT NULL DEFAULT 0
);
INSERT OR IGNORE INTO wikimedia_calls (slot) VALUES (1), (2), (3);
