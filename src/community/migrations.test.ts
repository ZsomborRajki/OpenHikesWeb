import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';

const connections: DatabaseSync[] = [];

function migrate(database: 'published' | 'waiting') {
	const db = new DatabaseSync(':memory:');
	connections.push(db);
	const folder = new URL(`./${database}/`, import.meta.url);
	for (const migration of readdirSync(folder).sort()) {
		db.exec(readFileSync(new URL(migration, folder), 'utf8'));
	}
	return db;
}

afterEach(() => {
	for (const db of connections.splice(0)) db.close();
});

function catalog() {
	const db = migrate('published');
	db.exec(`INSERT INTO hikes
		(id, source, submission_id, title, author_id, author_name, published_at,
		 distance_meters, latitude, longitude, route_key, photos, verified_until, generation, publication_revision, submission_revision)
		VALUES ('legacy-id', 'cloudkit', 'original', 'Lake walk', 'a', 'Anna', 1,
			123, 90, 180, 'route', '[]', 901, 'g1','p1','s1'),
		('web-id', 'web', 'local', 'Forest walk', 'b', 'Ben', 2,
			234, -90, -180, 'trail', '[]', NULL, 'g2', NULL, NULL)`);
	return db;
}

const upload = `INSERT INTO submissions
	(id, kind, created_at, author_id, author_name, listing, title, route_digest, photos)
	VALUES ('one', 'hike', 1, 'a', 'Anna', NULL, 'Forest', 'digest', '[]')`;

describe('Community migrations', () => {
	it('keeps waiting content out of the reader and published content out of intake', () => {
		const reader = migrate('published');
		const intake = migrate('waiting');
		for (const table of ['submissions', 'notices', 'decisions', 'receipts']) {
			expect(() => reader.prepare(`SELECT * FROM ${table}`)).toThrow('no such table');
		}
		for (const table of ['hikes', 'hike_titles', 'contributions', 'removals', 'generations']) {
			expect(() => intake.prepare(`SELECT * FROM ${table}`)).toThrow('no such table');
		}
	});

	it('bounds the start grid even at the poles and requires expiry for every mirror row', () => {
		const db = catalog();
		expect(db.prepare('SELECT cell FROM hikes ORDER BY cell').all()).toEqual([
			{ cell: 0 },
			{ cell: 360 * 720 - 1 }
		]);
		expect(() => db.exec('UPDATE hikes SET latitude = 91')).toThrow();
		expect(() => db.exec('UPDATE hikes SET verified_until = NULL')).toThrow();
		expect(
			db.prepare('SELECT id FROM hikes WHERE verified_until IS NULL OR verified_until > ?').all(901)
		).toEqual([{ id: 'web-id' }]);
	});

	it('searches titles newest first and forgets corrected and removed titles', () => {
		const db = catalog();
		const search =
			db.prepare(`SELECT id FROM hike_titles JOIN hikes ON search_id = hike_titles.rowid
			WHERE hike_titles MATCH ? ORDER BY published_at DESC, id`);
		expect(search.all('walk')).toEqual([{ id: 'web-id' }, { id: 'legacy-id' }]);
		db.exec(
			"UPDATE hikes SET title = 'Hill', generation = 'g3', publication_revision = 'p2' WHERE id = 'legacy-id'"
		);
		expect(search.all('lake')).toEqual([]);
		expect(search.all('hill')).toEqual([{ id: 'legacy-id' }]);
		db.exec("DELETE FROM hikes WHERE id = 'legacy-id'");
		expect(search.all('hill')).toEqual([]);
		db.exec("INSERT INTO hike_titles(hike_titles, rank) VALUES('integrity-check', 1)");
	});

	it('queues the line and contributed files on removal and leaves OSM photographs alone', () => {
		const db = catalog();
		const add = db.prepare(`INSERT INTO contributions
			(id, source, submission_id, hike_id, osm_relation, author_id, author_name, published_at, photos, generation)
			VALUES (?, 'web', ?, ?, ?, 'c', 'Chris', 3, '["photo"]', ?)`);
		expect(() => add.run('p', 'p', 'missing', null, 'g3')).toThrow();
		expect(() => add.run('p', 'p', 'legacy-id', 42, 'g3')).toThrow();
		add.run('p', 'p', 'legacy-id', null, 'g3');
		add.run('q', 'q', null, 42, 'g4');
		db.exec("DELETE FROM hikes WHERE id = 'legacy-id'");
		expect(db.prepare('SELECT id FROM contributions ORDER BY id').all()).toEqual([
			{ id: 'p' },
			{ id: 'q' }
		]);
		expect(
			db
				.prepare('SELECT contributions.id FROM contributions JOIN hikes ON hikes.id = hike_id')
				.all()
		).toEqual([]);
		db.exec("DELETE FROM contributions WHERE hike_id = 'legacy-id'");
		expect(db.prepare('SELECT id FROM contributions').all()).toEqual([{ id: 'q' }]);
		expect(
			db
				.prepare('SELECT publication_id, route_key, photos FROM removals ORDER BY publication_id')
				.all()
		).toEqual([
			{ publication_id: 'legacy-id', route_key: 'route', photos: '[]' },
			{ publication_id: 'p', route_key: null, photos: '["photo"]' }
		]);
	});

	it('deletes CloudKit contributions immediately when the mirrored parent expires', () => {
		const db = catalog();
		db.exec(`INSERT INTO contributions
			(id, source, submission_id, hike_id, author_id, author_name, published_at, photos, verified_until, generation, publication_revision, submission_revision)
			VALUES ('p', 'cloudkit', 's', 'legacy-id', 'c', 'Chris', 3, '["photo"]', 1000,'g3','p1','s1')`);
		db.exec('DELETE FROM hikes WHERE verified_until <= 901');
		expect(db.prepare('SELECT * FROM contributions').all()).toEqual([]);
		expect(db.prepare('SELECT publication_id FROM removals ORDER BY publication_id').all()).toEqual(
			[{ publication_id: 'legacy-id' }, { publication_id: 'p' }]
		);
	});

	it('rejects a changed upload even through replacement and keeps only one queue entry', () => {
		const db = migrate('waiting');
		db.exec(upload);
		db.exec("INSERT INTO receipts VALUES ('one',-1,'digest','digest')");
		expect(() => db.exec("UPDATE submissions SET title = 'Other'")).toThrow('immutable');
		expect(() => db.exec(upload.replace('INSERT', 'INSERT OR REPLACE'))).toThrow('existing');
		const queue = db.prepare('INSERT INTO notices (submission_id, queued_at) VALUES (?, 2)');
		expect(() => queue.run('missing')).toThrow();
		queue.run('one');
		expect(() => queue.run('one')).toThrow();
	});

	it('allows only pictures on a contribution and caps either kind at the app’s 36', () => {
		const db = migrate('waiting');
		const send = db.prepare(`INSERT INTO submissions
			(id, kind, created_at, author_id, author_name, listing, photos)
			VALUES ('two', 'photos', 2, 'b', 'Ben', 'osm:r/42', ?) RETURNING id`);
		expect(() => send.run('[]')).toThrow();
		expect(() => send.run(JSON.stringify(Array.from({ length: 37 }, () => 'photo')))).toThrow();
		expect(send.all('["photo"]')).toEqual([{ id: 'two' }]);
	});

	it('gives the claim to one reviewer and prevents resubmission after cleanup', () => {
		const db = migrate('waiting');
		db.exec(upload);
		db.exec("INSERT INTO receipts VALUES ('one',-1,'digest','digest')");
		db.exec("INSERT INTO notices (submission_id, queued_at) VALUES ('one', 2)");
		const claim = db.prepare(`UPDATE notices SET claimed_by = ?, claimed_at = 3
			WHERE submission_id = 'one' AND claimed_by IS NULL RETURNING submission_id`);
		expect(claim.all('first')).toEqual([{ submission_id: 'one' }]);
		expect(claim.all('second')).toEqual([]);
		db.exec("INSERT INTO decisions VALUES ('one','decline','first',4)");
		expect(() => db.exec("INSERT INTO decisions VALUES ('one','publish','second',5)")).toThrow();
		db.exec("DELETE FROM submissions WHERE id = 'one'");
		expect(db.prepare('SELECT * FROM notices').all()).toEqual([]);
		expect(() => db.exec(upload)).toThrow('closed');
	});

	it('keeps independent iOS 1.8 publication names for one submission of either type', () => {
		const db = catalog();
		const duplicate = db.prepare(`INSERT OR REPLACE INTO hikes
			(id, source, submission_id, title, author_id, author_name, published_at,
			distance_meters, latitude, longitude, route_key, photos, verified_until,
			generation, publication_revision, submission_revision)
			SELECT ?, source, submission_id, title, author_id, author_name, published_at,
			distance_meters, latitude, longitude, route_key, photos, verified_until,
			'g3', publication_revision, submission_revision FROM hikes WHERE id = ? RETURNING id`);
		expect(() => duplicate.run('legacy-id', 'legacy-id')).toThrow('existing publication');
		expect(duplicate.all('other', 'legacy-id')).toEqual([{ id: 'other' }]);
		expect(() => duplicate.run('duplicate', 'web-id')).toThrow('existing publication');
		const contribute = db.prepare(`INSERT OR REPLACE INTO contributions
			(id, source, submission_id, hike_id, author_id, author_name, published_at,
			photos, verified_until, generation, publication_revision, submission_revision)
			VALUES (?, 'cloudkit', 's', 'other', 'c', 'Chris', 3, '["photo"]', 1000, ?, 'p1', 's1')`);
		contribute.run('other', 'g4');
		contribute.run('second', 'g5');
		expect(() => contribute.run('other', 'g6')).toThrow('existing publication');
		db.exec("DELETE FROM hikes WHERE id='legacy-id'");
		expect(db.prepare('SELECT id FROM contributions ORDER BY id').all()).toEqual([
			{ id: 'other' },
			{ id: 'second' }
		]);
	});

	it('rejects implicit replacement and identity changes with recursive triggers off', () => {
		const db = catalog();
		db.exec('PRAGMA recursive_triggers=OFF');
		expect(() =>
			db.exec(`REPLACE INTO hikes
			(search_id,id,source,submission_id,title,author_id,author_name,published_at,
			distance_meters,latitude,longitude,route_key,photos,generation)
			VALUES (1,'different','web','different','New','c','Chris',3,1,1,1,'file','[]','new')`)
		).toThrow('existing publication');
		expect(() => db.exec("UPDATE OR REPLACE hikes SET rowid = 2 WHERE id='legacy-id'")).toThrow(
			'immutable'
		);
		expect(() => db.exec("UPDATE hikes SET route_key = 'other'")).toThrow('generation');
		expect(() => db.exec("UPDATE hikes SET generation = 'other' WHERE source='web'")).toThrow(
			'generation'
		);
		expect(db.prepare('SELECT * FROM removals').all()).toEqual([]);
		db.exec("INSERT INTO hike_titles(hike_titles, rank) VALUES('integrity-check', 1)");
	});

	it('retires old generations atomically and prevents stale acknowledgments', () => {
		const db = catalog();
		db.exec(`INSERT INTO contributions
			(id, source, submission_id, hike_id, author_id, author_name, published_at,
			photos, verified_until, generation, publication_revision, submission_revision)
			VALUES ('p', 'cloudkit', 's', 'legacy-id', 'c', 'Chris', 3, '["photo"]', 1000, 'g3', 'p1', 's1')`);
		const renew = db.prepare(`UPDATE hikes SET verified_until = 1500
			WHERE id='legacy-id' AND generation=? AND publication_revision=? AND submission_revision=? RETURNING id`);
		expect(renew.all('g1', 'p1', 'wrong')).toEqual([]);
		expect(renew.all('g1', 'p1', 's1')).toEqual([{ id: 'legacy-id' }]);
		const swap = db.prepare(`UPDATE hikes SET generation=?, route_key='new', submission_revision=?
			WHERE id='legacy-id' AND generation=? AND publication_revision='p1' AND submission_revision=? RETURNING id`);
		expect(swap.all('g4', 's2', 'g1', 's1')).toEqual([{ id: 'legacy-id' }]);
		expect(swap.all('g4', 's2', 'g1', 's1')).toEqual([]);
		expect(() => swap.all('g1', 's3', 'g4', 's2')).toThrow('used generation');
		expect(renew.all('g1', 'p1', 's1')).toEqual([]);
		expect(db.prepare('SELECT generation FROM removals').all()).toEqual([{ generation: 'g1' }]);
		const ack = db.prepare('DELETE FROM removals WHERE id = ? RETURNING id');
		expect(ack.all(1)).toEqual([{ id: 1 }]);
		expect(() => db.exec('UPDATE contributions SET photos=\'["new"]\'')).toThrow('generation');
		expect(() => swap.all('g1', 's3', 'g4', 's2')).toThrow('used generation');
		const update =
			db.prepare(`UPDATE OR REPLACE contributions SET generation=?, photos='["new"]', submission_revision=?
			WHERE id='p' AND generation=? AND publication_revision='p1' AND submission_revision=? RETURNING id`);
		expect(update.all('g5', 's2', 'g3', 's1')).toEqual([{ id: 'p' }]);
		expect(() => update.all('g3', 's3', 'g5', 's2')).toThrow('used generation');
		expect(ack.all(1)).toEqual([]);
		expect(db.prepare('SELECT generation, photos FROM removals').all()).toEqual([
			{ generation: 'g3', photos: '["photo"]' }
		]);
	});

	it('resumes a sanitized part from its receipt and expires an unfinished reservation', () => {
		const db = migrate('waiting');
		db.exec(`INSERT INTO submissions (id,kind,created_at,author_id,author_name,email,listing,photos)
			VALUES ('two','photos',2,'b','Ben','b@example.test','osm:r/42','[{"rawDigest":"input"}]')`);
		const queue = db.prepare("INSERT INTO notices (submission_id,queued_at) VALUES ('two',?)");
		expect(() => queue.run(3)).toThrow('incomplete');
		const part = db.prepare("INSERT OR REPLACE INTO receipts VALUES ('two',0,?,?)");
		expect(() => part.run('wrong', 'clean')).toThrow('undeclared');
		part.run('input', 'clean');
		expect(() => part.run('input', 'changed')).toThrow('existing');
		expect(() => db.exec("UPDATE receipts SET stored_digest='changed'")).toThrow('immutable');
		expect(
			db
				.prepare(
					"SELECT stored_digest FROM receipts WHERE submission_id='two' AND slot=0 AND raw_digest='input'"
				)
				.get()
		).toEqual({ stored_digest: 'clean' });
		expect(() => queue.run(86402)).toThrow('expired');
		db.exec("INSERT INTO decisions VALUES ('two','expire','intake',86402)");
		db.exec("DELETE FROM submissions WHERE id='two'");
		expect(db.prepare('SELECT * FROM receipts').all()).toEqual([]);
		expect(db.prepare('SELECT email FROM submissions').all()).toEqual([]);
	});

	it('never reallocates a prefix after removal, even across publication types', () => {
		const db = migrate('published');
		const hike = db.prepare(`INSERT OR REPLACE INTO hikes
			(id,source,submission_id,title,author_id,author_name,published_at,
			distance_meters,latitude,longitude,route_key,photos,generation)
			VALUES ('h','web','s','New','c','Chris',3,1,1,1,'file','[]',?) RETURNING id`);
		const set = db.prepare(`INSERT OR IGNORE INTO contributions
			(id,source,submission_id,osm_relation,author_id,author_name,published_at,photos,generation)
			VALUES ('p','web','t',42,'c','Chris',3,'["photo"]',?) RETURNING id`);
		expect(hike.all('a')).toEqual([{ id: 'h' }]);
		expect(() => set.all('a')).toThrow('used generation');
		expect(set.all('b')).toEqual([{ id: 'p' }]);
		db.exec('DELETE FROM hikes; DELETE FROM contributions; DELETE FROM removals;');
		expect(() => db.exec("UPDATE generations SET generation = 'c'")).toThrow('permanent');
		expect(() => db.exec('DELETE FROM generations')).toThrow('permanent');
		for (const generation of ['a', 'b']) {
			expect(() => hike.all(generation)).toThrow('used generation');
			expect(() => set.all(generation)).toThrow('used generation');
		}
		expect(hike.all('c')).toEqual([{ id: 'h' }]);
		expect(set.all('d')).toEqual([{ id: 'p' }]);
	});
});
