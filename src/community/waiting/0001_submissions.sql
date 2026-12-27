-- One immutable manifest for either kind. Upload parts are keyed by this
-- submission and slot in private R2. Only a complete set earns a notice.
CREATE TABLE submissions (
    id TEXT PRIMARY KEY CHECK (length(id) > 0),
    kind TEXT NOT NULL CHECK (kind IN ('hike', 'photos')),
    created_at INTEGER NOT NULL,
    author_id TEXT NOT NULL CHECK (length(author_id) > 0),
    author_name TEXT NOT NULL,
    email TEXT,
    listing TEXT CHECK (length(listing) > 0),
    title TEXT CHECK (length(trim(title)) > 0),
    notes TEXT,
    day TEXT,
    route_digest TEXT CHECK (length(route_digest) > 0),
    photos TEXT NOT NULL CHECK (json_type(photos) = 'array' AND json_array_length(photos) <= 36),
    CHECK (
        (kind = 'hike' AND listing IS NULL AND title IS NOT NULL AND route_digest IS NOT NULL)
        OR (kind = 'photos' AND listing IS NOT NULL AND title IS NULL AND notes IS NULL
            AND route_digest IS NULL AND json_array_length(photos) > 0)
    )
) STRICT, WITHOUT ROWID;

-- INSERT OR REPLACE bypasses an update trigger. Retrying reads the original.
CREATE TRIGGER immutable_submission BEFORE UPDATE ON submissions BEGIN
    SELECT raise(ABORT, 'immutable submission');
END;

CREATE TRIGGER unique_submission BEFORE INSERT ON submissions
WHEN EXISTS (SELECT 1 FROM submissions WHERE id = new.id) BEGIN
    SELECT raise(ABORT, 'existing submission');
END;

-- Slot -1 is the route. Photo slots start at zero in the declared array.
CREATE TABLE receipts (
    submission_id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    slot INTEGER NOT NULL CHECK (slot BETWEEN -1 AND 35),
    raw_digest TEXT NOT NULL CHECK (length(raw_digest) > 0),
    stored_digest TEXT NOT NULL CHECK (length(stored_digest) > 0),
    PRIMARY KEY (submission_id, slot)
) STRICT, WITHOUT ROWID;

CREATE TRIGGER immutable_receipt BEFORE UPDATE ON receipts BEGIN
    SELECT raise(ABORT, 'immutable receipt');
END;

CREATE TRIGGER declared_part BEFORE INSERT ON receipts
WHEN EXISTS (SELECT 1 FROM receipts WHERE submission_id = new.submission_id AND slot = new.slot)
  OR NOT EXISTS (
    SELECT 1 FROM submissions WHERE id = new.submission_id
      AND new.raw_digest = CASE WHEN new.slot = -1 THEN route_digest
          ELSE json_extract(photos, '$[' || new.slot || '].rawDigest') END
  ) BEGIN
    SELECT raise(ABORT, 'undeclared or existing part');
END;
