-- The app's CommunityIdentity allows contributions to OSM relations too.
CREATE TABLE contributions (
    id TEXT PRIMARY KEY CHECK (length(id) > 0),
    source TEXT NOT NULL CHECK (source IN ('cloudkit', 'web')),
    submission_id TEXT NOT NULL CHECK (length(submission_id) > 0),
    hike_id TEXT,
    osm_relation INTEGER CHECK (osm_relation > 0),
    author_id TEXT NOT NULL CHECK (length(author_id) > 0),
    author_name TEXT NOT NULL,
    published_at INTEGER NOT NULL,
    taken_on TEXT,
    photos TEXT NOT NULL CHECK (json_type(photos) = 'array'),
    photo_count INTEGER GENERATED ALWAYS AS (json_array_length(photos)) STORED
        CHECK (photo_count BETWEEN 1 AND 36),
    verified_until INTEGER,
    CHECK ((source = 'cloudkit') = (verified_until IS NOT NULL)),
    CHECK ((hike_id IS NULL) <> (osm_relation IS NULL)),
    UNIQUE (source, submission_id)
) STRICT;

-- A temporary loss of verification must not destroy web authors' work.
-- Check the parent on admission and join it again on every read.
CREATE TRIGGER require_hike BEFORE INSERT ON contributions
WHEN new.hike_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM hikes WHERE id = new.hike_id) BEGIN
    SELECT raise(ABORT, 'missing hike');
END;

CREATE INDEX contributions_by_hike ON contributions(hike_id, published_at DESC, id);
CREATE INDEX contributions_by_relation ON contributions(osm_relation, published_at DESC, id);
CREATE INDEX contributions_by_expiry ON contributions(verified_until) WHERE verified_until IS NOT NULL;

-- Keep the deletion work even if a publisher stops between D1 and R2.
CREATE TABLE removals (
    id INTEGER PRIMARY KEY,
    publication_id TEXT NOT NULL,
    route_key TEXT,
    photos TEXT NOT NULL
) STRICT;

CREATE TRIGGER remove_hike AFTER DELETE ON hikes BEGIN
    DELETE FROM contributions WHERE hike_id = old.id AND (source = 'cloudkit' OR old.source = 'web');
    INSERT INTO removals(publication_id, route_key, photos) VALUES (old.id, old.route_key, old.photos);
END;

CREATE TRIGGER remove_contribution AFTER DELETE ON contributions BEGIN
    INSERT INTO removals(publication_id, photos) VALUES (old.id, old.photos);
END;
