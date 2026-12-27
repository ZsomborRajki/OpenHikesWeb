-- A committed decision fences delayed writers even after takedown.
-- WAITING can be unreachable. Keep enough to retry its receipt, no content.
CREATE TABLE web_events (
    submission_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('publish','decline','withdraw','remove')),
    actor TEXT NOT NULL,
    decided_at INTEGER NOT NULL DEFAULT (unixepoch()),
    pending INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (submission_id, action)
) STRICT, WITHOUT ROWID;
CREATE INDEX pending_events ON web_events(pending) WHERE pending=1;
CREATE TRIGGER closed_review BEFORE INSERT ON web_events
WHEN new.action IN ('publish','decline') AND EXISTS (
    SELECT 1 FROM web_events WHERE submission_id=new.submission_id
) BEGIN
    SELECT raise(ABORT,'closed review');
END;

-- Share the generation fence, write deadline and owner-aware drainer.
ALTER TABLE mirror_stage ADD COLUMN web_id TEXT;
ALTER TABLE mirror_stage ADD COLUMN reviewer TEXT;

DROP TRIGGER guard_web_hike;
DROP TRIGGER guard_web_contribution;

CREATE TRIGGER guard_web_hike BEFORE INSERT ON hikes
WHEN new.source='web' AND EXISTS (SELECT 1 FROM mirror_stage WHERE generation=new.generation) BEGIN
    SELECT raise(ABORT,'reserved generation') WHERE NOT EXISTS (
        SELECT 1 FROM mirror_stage WHERE generation=new.generation AND web_id=new.submission_id
    );
    INSERT INTO web_events(submission_id,action,actor)
        SELECT web_id,'publish',reviewer FROM mirror_stage WHERE generation=new.generation;
END;

CREATE TRIGGER guard_web_contribution BEFORE INSERT ON contributions
WHEN new.source='web' AND EXISTS (SELECT 1 FROM mirror_stage WHERE generation=new.generation) BEGIN
    SELECT raise(ABORT,'reserved generation') WHERE NOT EXISTS (
        SELECT 1 FROM mirror_stage WHERE generation=new.generation AND web_id=new.submission_id
    );
    INSERT INTO web_events(submission_id,action,actor)
        SELECT web_id,'publish',reviewer FROM mirror_stage WHERE generation=new.generation;
END;

-- Capture the parent actor while its children still exist. A confirmed
-- CloudKit deletion can also remove web children without a review call.
CREATE TRIGGER close_publication AFTER INSERT ON web_events
WHEN new.action IN ('withdraw','remove') BEGIN
    INSERT INTO web_events(submission_id,action,actor)
        SELECT c.submission_id,'remove',new.actor FROM contributions c JOIN hikes h ON c.hike_id=h.id
        WHERE h.source='web' AND h.submission_id=new.submission_id AND c.source='web';
    DELETE FROM hikes WHERE source='web' AND submission_id=new.submission_id;
    DELETE FROM contributions WHERE source='web' AND submission_id=new.submission_id;
END;

CREATE TRIGGER record_removed_set AFTER DELETE ON contributions
WHEN old.source='web' AND NOT EXISTS (
    SELECT 1 FROM web_events WHERE submission_id=old.submission_id AND action IN ('remove','withdraw')
) BEGIN
    INSERT INTO web_events(submission_id,action,actor) VALUES(old.submission_id,'remove','mirror');
END;
