-- Erasure and the obligation to drain private objects survive a crash together.
CREATE TABLE waiting_removals (
    id TEXT PRIMARY KEY,
    after_time INTEGER NOT NULL
) STRICT, WITHOUT ROWID;

CREATE TRIGGER drain_submission AFTER DELETE ON submissions BEGIN
    INSERT INTO waiting_removals VALUES (old.id, unixepoch()+60);
END;

CREATE INDEX drafts_by_age ON submissions(created_at);

CREATE TRIGGER erase_draft AFTER INSERT ON decisions WHEN new.action='expire' BEGIN
    DELETE FROM submissions WHERE id=new.submission_id;
END;
