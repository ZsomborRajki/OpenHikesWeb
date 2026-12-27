-- Status, content erasure and its prefix drain are one transaction.
CREATE TRIGGER erase_reviewed AFTER INSERT ON decisions WHEN new.action<>'expire' BEGIN
    DELETE FROM submissions WHERE id=new.submission_id;
END;
