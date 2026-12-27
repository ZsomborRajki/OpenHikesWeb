-- One namespace for both publication types. Even a delayed drainer that
-- already acknowledged a deletion can still hold an old prefix.
CREATE TABLE generations (
    generation TEXT PRIMARY KEY CHECK (length(generation) > 0 AND generation NOT GLOB '*[^a-z0-9]*')
) STRICT, WITHOUT ROWID;

-- A caller's OR REPLACE or OR IGNORE can override a trigger's INSERT.
CREATE TRIGGER fresh_generation BEFORE INSERT ON generations
WHEN EXISTS (SELECT 1 FROM generations WHERE generation = new.generation) BEGIN
    SELECT raise(ABORT, 'used generation');
END;

CREATE TRIGGER immutable_generation BEFORE UPDATE ON generations BEGIN
    SELECT raise(ABORT, 'permanent generation');
END;

CREATE TRIGGER permanent_generation BEFORE DELETE ON generations BEGIN
    SELECT raise(ABORT, 'permanent generation');
END;

-- A stable integer rowid joins the search index. Clients keep the record name.
CREATE TABLE hikes (
    search_id INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE CHECK (length(id) > 0 AND id NOT GLOB 'osm:r/*'),
    source TEXT NOT NULL CHECK (source IN ('cloudkit', 'web')),
    submission_id TEXT NOT NULL CHECK (length(submission_id) > 0),
    title TEXT NOT NULL CHECK (length(trim(title)) > 0),
    author_id TEXT NOT NULL CHECK (length(author_id) > 0),
    author_name TEXT NOT NULL,
    hike_date TEXT,
    published_at INTEGER NOT NULL,
    distance_meters REAL NOT NULL CHECK (distance_meters >= 0),
    latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    -- Half-degree cells, clamping the closed north and east boundaries.
    cell INTEGER GENERATED ALWAYS AS (
        min(359, CAST((latitude + 90) * 2 AS INTEGER)) * 720
        + min(719, CAST((longitude + 180) * 2 AS INTEGER))
    ) STORED,
    outline TEXT,
    route_key TEXT NOT NULL CHECK (length(route_key) > 0),
    photos TEXT NOT NULL CHECK (json_type(photos) = 'array'),
    photo_count INTEGER GENERATED ALWAYS AS (json_array_length(photos)) STORED
        CHECK (photo_count <= 36),
    generation TEXT NOT NULL CHECK (length(generation) > 0 AND generation NOT GLOB '*[^a-z0-9]*'),
    publication_revision TEXT CHECK (length(publication_revision) > 0),
    submission_revision TEXT CHECK (length(submission_revision) > 0),
    verified_until INTEGER,
    CHECK ((source = 'cloudkit') = (publication_revision IS NOT NULL)),
    CHECK ((source = 'cloudkit') = (submission_revision IS NOT NULL)),
    CHECK ((source = 'cloudkit') = (verified_until IS NOT NULL))
) STRICT;

-- iOS 1.8 could publish the same submission under several record names.
CREATE UNIQUE INDEX web_hikes ON hikes(submission_id) WHERE source = 'web';

-- REPLACE can silently delete a conflicting row without firing its triggers.
CREATE TRIGGER protect_hikes BEFORE INSERT ON hikes
WHEN EXISTS (SELECT 1 FROM hikes WHERE id = new.id OR search_id = new.search_id)
  OR (new.source = 'web' AND EXISTS (
      SELECT 1 FROM hikes WHERE source = 'web' AND submission_id = new.submission_id
  )) BEGIN
    SELECT raise(ABORT, 'existing publication');
END;

CREATE TRIGGER keep_hikes_identity BEFORE UPDATE ON hikes
WHEN old.id <> new.id OR old.source <> new.source OR old.submission_id <> new.submission_id
  OR old.search_id <> new.search_id BEGIN
    SELECT raise(ABORT, 'immutable identity');
END;

-- Only the mirror may swap a manifest. Every key is relative to its generation.
CREATE TRIGGER guard_hikes_manifest BEFORE UPDATE OF
    generation, publication_revision, submission_revision, photos, title, route_key, outline, distance_meters, hike_date, latitude, longitude,
    author_id, author_name, published_at ON hikes
WHEN old.source <> 'cloudkit' OR new.generation = old.generation BEGIN
    SELECT raise(ABORT, 'new mirror generation required');
END;

CREATE INDEX hikes_by_cell ON hikes(cell);
CREATE INDEX hikes_by_expiry ON hikes(verified_until) WHERE verified_until IS NOT NULL;

CREATE VIRTUAL TABLE hike_titles USING fts5(title, content='hikes', content_rowid='search_id');

CREATE TRIGGER index_title AFTER INSERT ON hikes BEGIN
    INSERT INTO hike_titles(rowid, title) VALUES (new.search_id, new.title);
END;

CREATE TRIGGER forget_title AFTER DELETE ON hikes BEGIN
    INSERT INTO hike_titles(hike_titles, rowid, title) VALUES ('delete', old.search_id, old.title);
END;

CREATE TRIGGER change_title AFTER UPDATE OF title, search_id ON hikes BEGIN
    INSERT INTO hike_titles(hike_titles, rowid, title) VALUES ('delete', old.search_id, old.title);
    INSERT INTO hike_titles(rowid, title) VALUES (new.search_id, new.title);
END;

CREATE TRIGGER allocate_hikes AFTER INSERT ON hikes BEGIN
    INSERT INTO generations VALUES (new.generation);
END;

CREATE TRIGGER reallocate_hikes AFTER UPDATE OF generation ON hikes BEGIN
    INSERT INTO generations VALUES (new.generation);
END;
