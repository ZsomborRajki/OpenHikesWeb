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
    verified_until INTEGER,
    CHECK ((source = 'cloudkit') = (verified_until IS NOT NULL)),
    UNIQUE (source, submission_id)
) STRICT;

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
