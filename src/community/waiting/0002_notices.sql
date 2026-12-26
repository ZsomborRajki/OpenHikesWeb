CREATE TABLE notices (
    submission_id TEXT PRIMARY KEY REFERENCES submissions(id) ON DELETE CASCADE,
    queued_at INTEGER NOT NULL,
    claimed_by TEXT,
    claimed_at INTEGER,
    CHECK ((claimed_by IS NULL) = (claimed_at IS NULL))
) STRICT;

CREATE INDEX notices_by_age ON notices(queued_at, submission_id);

-- Keep a decision after discarding all submission content. A terminal row
-- also prevents an old upload key from being used to submit again.
CREATE TABLE decisions (
    submission_id TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('publish', 'decline', 'withdraw', 'remove', 'expire')),
    actor TEXT NOT NULL,
    decided_at INTEGER NOT NULL,
    PRIMARY KEY (submission_id, action)
) STRICT;

CREATE UNIQUE INDEX one_review ON decisions(submission_id) WHERE action IN ('publish', 'decline');

CREATE TRIGGER closed_submission BEFORE INSERT ON submissions
WHEN EXISTS (SELECT 1 FROM decisions WHERE submission_id = new.id) BEGIN
    SELECT raise(ABORT, 'closed submission');
END;

CREATE TRIGGER complete_notice BEFORE INSERT ON notices
WHEN NOT EXISTS (
    SELECT 1 FROM submissions WHERE id = new.submission_id
      AND new.queued_at < created_at + 86400
      AND json_array_length(photos) + (kind = 'hike') =
          (SELECT count(*) FROM receipts WHERE submission_id = new.submission_id)
) OR EXISTS (SELECT 1 FROM notices WHERE submission_id = new.submission_id) BEGIN
    SELECT raise(ABORT, 'incomplete, expired or queued upload');
END;
