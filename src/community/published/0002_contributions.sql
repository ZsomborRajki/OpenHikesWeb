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
    generation TEXT NOT NULL CHECK (length(generation) > 0 AND generation NOT GLOB '*[^a-z0-9]*'),
    publication_revision TEXT CHECK (length(publication_revision) > 0),
    submission_revision TEXT CHECK (length(submission_revision) > 0),
    verified_until INTEGER,
    CHECK ((source = 'cloudkit') = (publication_revision IS NOT NULL)),
    CHECK ((source = 'cloudkit') = (submission_revision IS NOT NULL)),
    CHECK ((source = 'cloudkit') = (verified_until IS NOT NULL)),
    CHECK ((hike_id IS NULL) <> (osm_relation IS NULL))
) STRICT, WITHOUT ROWID;

-- iOS 1.8 could publish the same submission under several record names.
CREATE UNIQUE INDEX web_contributions ON contributions(submission_id) WHERE source = 'web';

-- REPLACE can silently delete a conflicting row without firing its triggers.
CREATE TRIGGER protect_contributions BEFORE INSERT ON contributions
WHEN EXISTS (SELECT 1 FROM contributions WHERE id = new.id)
  OR (new.source = 'web' AND EXISTS (
      SELECT 1 FROM contributions WHERE source = 'web' AND submission_id = new.submission_id
  )) BEGIN
    SELECT raise(ABORT, 'existing publication');
END;

CREATE TRIGGER keep_contributions_identity BEFORE UPDATE ON contributions
WHEN old.id <> new.id OR old.source <> new.source OR old.submission_id <> new.submission_id
  OR old.hike_id IS NOT new.hike_id OR old.osm_relation IS NOT new.osm_relation BEGIN
    SELECT raise(ABORT, 'immutable identity');
END;

-- Only the mirror may swap a manifest. Every key is relative to its generation.
CREATE TRIGGER guard_contributions_manifest BEFORE UPDATE OF
    generation, publication_revision, submission_revision, photos, taken_on,
    author_id, author_name, published_at ON contributions
WHEN old.source <> 'cloudkit' OR new.generation = old.generation BEGIN
    SELECT raise(ABORT, 'new mirror generation required');
END;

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
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    generation TEXT NOT NULL,
    publication_id TEXT NOT NULL,
    route_key TEXT,
    photos TEXT NOT NULL
) STRICT;

CREATE TRIGGER remove_hike AFTER DELETE ON hikes BEGIN
    DELETE FROM contributions WHERE hike_id = old.id AND (source = 'cloudkit' OR old.source = 'web');
    INSERT INTO removals(generation, publication_id, route_key, photos) VALUES (old.generation, old.id, old.route_key, old.photos);
END;

CREATE TRIGGER remove_contribution AFTER DELETE ON contributions BEGIN
    INSERT INTO removals(generation, publication_id, photos) VALUES (old.generation, old.id, old.photos);
END;

-- A swap retires only that generation. Its children keep their own leases.
CREATE TRIGGER retire_hike AFTER UPDATE OF generation ON hikes BEGIN
    INSERT INTO removals(generation, publication_id, route_key, photos)
    VALUES (old.generation, old.id, old.route_key, old.photos);
END;

CREATE TRIGGER retire_contribution AFTER UPDATE OF generation ON contributions BEGIN
    INSERT INTO removals(generation, publication_id, photos)
    VALUES (old.generation, old.id, old.photos);
END;

CREATE TRIGGER allocate_contributions AFTER INSERT ON contributions BEGIN
    INSERT INTO generations VALUES (new.generation);
END;

CREATE TRIGGER reallocate_contributions AFTER UPDATE OF generation ON contributions BEGIN
    INSERT INTO generations VALUES (new.generation);
END;
