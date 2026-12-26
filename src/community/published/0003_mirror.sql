-- Compare the normalized inputs too. A publication tag alone misses
-- corrections to the submitted assets. No signed URLs belong here.
ALTER TABLE hikes ADD COLUMN fingerprint TEXT;
ALTER TABLE contributions ADD COLUMN fingerprint TEXT;

CREATE TRIGGER protect_hike_fingerprint BEFORE UPDATE OF fingerprint ON hikes
WHEN new.generation = old.generation OR old.source <> 'cloudkit' BEGIN
    SELECT raise(ABORT, 'new generation required');
END;
CREATE TRIGGER protect_contribution_fingerprint BEFORE UPDATE OF fingerprint ON contributions
WHEN new.generation = old.generation OR old.source <> 'cloudkit' BEGIN
    SELECT raise(ABORT, 'new generation required');
END;

-- The pass start fences all writes, even after a process dies.
CREATE TABLE mirror_clock (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    started INTEGER NOT NULL
) STRICT;
INSERT INTO mirror_clock VALUES (1, 0);

-- A reservation predates the first R2 write. A successful allocation
-- consumes it in the manifest transaction. Abandonment burns the name
-- forever, but a conflicting prefix must never be handed to the drainer.
CREATE TABLE mirror_stage (
    generation TEXT PRIMARY KEY,
    started INTEGER NOT NULL,
    in_flight INTEGER NOT NULL DEFAULT 0,
    conflict INTEGER NOT NULL DEFAULT 0
) STRICT, WITHOUT ROWID;

CREATE TRIGGER guard_web_hike BEFORE INSERT ON hikes
WHEN new.source = 'web' AND EXISTS (SELECT 1 FROM mirror_stage WHERE generation = new.generation) BEGIN
    SELECT raise(ABORT, 'reserved generation');
END;

CREATE TRIGGER guard_web_contribution BEFORE INSERT ON contributions
WHEN new.source = 'web' AND EXISTS (SELECT 1 FROM mirror_stage WHERE generation = new.generation) BEGIN
    SELECT raise(ABORT, 'reserved generation');
END;

CREATE TRIGGER consume_reservation AFTER INSERT ON generations BEGIN
    DELETE FROM mirror_stage WHERE generation = new.generation;
END;

CREATE TRIGGER abandon_reservation AFTER DELETE ON mirror_stage
WHEN NOT EXISTS (SELECT 1 FROM generations WHERE generation = old.generation) BEGIN
    INSERT INTO generations VALUES (old.generation);
    INSERT INTO removals(generation, publication_id, photos)
        SELECT old.generation, '', '[]' WHERE old.conflict = 0;
END;

-- Discovery can span passes. These are private CloudKit query positions,
-- never client cursors. The orphan offset rotates direct checks on parents
-- for which the publication row and its lease have already been removed.
CREATE TABLE mirror_progress (
    kind TEXT PRIMARY KEY,
    marker TEXT,
    skipped INTEGER NOT NULL DEFAULT 0,
    orphan_offset INTEGER NOT NULL DEFAULT 0
) STRICT, WITHOUT ROWID;
INSERT INTO mirror_progress(kind) VALUES ('hikes'), ('contributions');
