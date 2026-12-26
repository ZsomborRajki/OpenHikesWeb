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
) STRICT;

-- INSERT OR REPLACE bypasses an update trigger. Retrying reads the original.
CREATE TRIGGER immutable_submission BEFORE UPDATE ON submissions BEGIN
    SELECT raise(ABORT, 'immutable submission');
END;

CREATE TRIGGER unique_submission BEFORE INSERT ON submissions
WHEN EXISTS (SELECT 1 FROM submissions WHERE id = new.id) BEGIN
    SELECT raise(ABORT, 'existing submission');
END;
