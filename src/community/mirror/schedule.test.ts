import sharp from 'sharp';
import { describe, it, expect } from 'vitest';
import { dryRun, scheduled } from './schedule.ts';
import { sweep } from './files.ts';
import { bytes, jpeg, setup, start } from './mirror.fixtures.ts';

describe('One-way community mirror', () => {
	it('queries only published types, rehearses without changes and copies distinct legacy names once', async () => {
		const { env, db, hike, add, queries, lookups, objects, clock } = await setup();
		add('CommunityHike', 'random', hike.values);
		add('CommunityHikeSubmission', 'waiting', {});
		const report = await dryRun(env);
		expect(report.hikes.copy).toEqual(['old', 'random']);
		expect(report.contributions.copy).toEqual(['set']);
		expect(queries).toEqual(['CommunityHike', 'CommunityHike', 'CommunityPhotoContribution']);
		expect(lookups).not.toContain('waiting');
		expect(objects.size).toBe(0);
		expect(db.prepare('SELECT * FROM generations').all()).toEqual([]);
		expect(await scheduled(env)).toEqual(report);
		expect(await scheduled(env)).toBeNull();
		expect(objects.size).toBe(11);
		const rows = db.prepare('SELECT * FROM hikes').all();
		expect(rows).toHaveLength(2);
		expect(rows[0]?.generation).not.toEqual(rows[1]?.generation);
		expect(JSON.stringify(rows)).not.toMatch(/creator|assets.invalid|capturedAt|discard/);
		expect(rows[0]).toMatchObject({
			photo_count: 1,
			submission_id: 'submission',
			verified_until: start + 600
		});
		for (const [key, data] of objects) {
			if (key.endsWith('.jpg')) {
				const info = await sharp(data).metadata();
				expect(key.endsWith('-' + String(info.width) + '.jpg')).toBe(true);
				expect(info.exif).toBeUndefined();
			} else
				expect(JSON.parse(new TextDecoder().decode(data))).toMatchObject({
					notes: 'Note',
					sharedBy: 'Test'
				});
		}
		clock.time += 300;
		const second = await scheduled(env);
		expect(second?.hikes.renew).toEqual(['old', 'random']);
		expect(second?.contributions.renew).toEqual(['set']);
		expect(db.prepare('SELECT * FROM generations').all()).toHaveLength(3);
		expect(db.prepare('SELECT verified_until FROM hikes LIMIT 1').get()?.verified_until).toBe(
			start + 900
		);
	});

	it('finds omitted publications directly, swaps pins, titles and photo revisions and drains only retired files', async () => {
		const { env, clock, hike, omitted, submission, contribution, asset, db, purged, objects } =
			await setup();
		await scheduled(env);
		omitted.add('old');
		clock.time += 300;
		expect((await scheduled(env))?.hikes.renew).toEqual(['old']);
		submission.values.photoPins = asset(
			'pins',
			bytes([{ capturedAt: 1, latitude: 40, longitude: -10 }])
		);
		clock.time += 300;
		expect((await scheduled(env))?.hikes.copy).toEqual(['old']);
		expect(db.prepare('SELECT photos FROM hikes').get()?.photos).toContain('"latitude":40');
		expect(purged).toHaveLength(1);
		hike.values.title = 'Corrected';
		contribution.recordChangeTag = 'two';
		clock.time += 300;
		const result = await scheduled(env);
		expect(result?.contributions.copy).toEqual(['set']);
		expect(result?.hikes.copy).toEqual(['old']);
		expect(db.prepare('SELECT title FROM hikes').get()?.title).toBe('Corrected');
		expect(purged).toHaveLength(3);
		expect(objects.size).toBe(7);
	});

	it('keeps OSM sets, hides an expired parent and retries a web child until exact removal is confirmed', async () => {
		const { env, clock, db, records, omitted, extra, contribution, assets, objects } =
			await setup();
		contribution.values.listing = extra.values.listing = 'osm:r/42';
		await scheduled(env);
		db.exec(`INSERT INTO contributions (id,source,submission_id,hike_id,author_id,author_name,published_at,photos,generation)
 VALUES ('web-set','web','web-sub','old','id','',1,'[{}]','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')`);
		omitted.add('old');
		assets.delete('https://assets.invalid/line');
		clock.time += 300;
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		clock.time += 300;
		expect(await sweep(env)).toBe(0);
		expect(db.prepare('SELECT id FROM hikes').all()).toEqual([]);
		expect(db.prepare('SELECT id FROM contributions ORDER BY id').all()).toEqual([
			{ id: 'set' },
			{ id: 'web-set' }
		]);
		records.delete('old');
		expect((await scheduled(env))?.hikes.remove).toEqual(['old']);
		expect(db.prepare('SELECT osm_relation FROM contributions').all()).toEqual([
			{ osm_relation: 42 }
		]);
		expect(objects.size).toBe(3);
	});

	it('fails closed on a malformed exact lookup, a missing submission and an upstream outage', async () => {
		const { env, clock, db, records, source, objects } = await setup();
		await scheduled(env);
		records.delete('submission');
		clock.time += 300;
		expect((await dryRun(env)).hikes.failed).toEqual(['old']);
		const post = source.post.bind(source);
		source.post = (path, body) =>
			path === 'records/query'
				? post(path, body)
				: Promise.resolve({ records: [{ recordName: 'other', serverErrorCode: 'UNKNOWN_ITEM' }] });
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		expect(db.prepare('SELECT verified_until FROM hikes').get()?.verified_until).toBe(start + 600);
		source.post = () => Promise.reject(new Error('offline'));
		clock.time += 300;
		expect((await scheduled(env))?.hikes.complete).toBe(false);
		expect(objects.size).toBe(0);
	});

	it('rejects inconsistent counts, invalid assets, bad dimensions and mismatched targets', async () => {
		const { env, hike, submission, asset, extra } = await setup();
		extra.values.listing = 'other';
		hike.values.photoCount = 37;
		expect((await dryRun(env)).contributions.failed).toEqual(['set']);
		expect((await dryRun(env)).hikes.failed).toEqual(['old']);
		hike.values.photoCount = 2;
		expect((await dryRun(env)).hikes.failed).toEqual(['old']);
		hike.values.photoCount = 1;
		for (const data of [bytes('not a jpeg'), await jpeg(1601)]) {
			submission.values.photos = [asset('bad', data)];
			expect((await dryRun(env)).hikes.failed).toEqual(['old']);
		}
		submission.values.photoPins = asset('pins', bytes([]));
		expect((await dryRun(env)).hikes.failed).toEqual(['old']);
	});

	it('rejects a stale pass, even with all files written, and purges failed staging on retry', async () => {
		const { env, clock, hike, objects, db } = await setup();
		const render = env.images.jpeg.bind(env.images);
		env.images.jpeg = async (bytes, width) => {
			const data = await render(bytes, width);
			if (width === 1280) hike.recordChangeTag = 'changed';
			return data;
		};
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		expect(objects.size).toBe(0);
		expect(db.prepare('SELECT * FROM mirror_stage').all()).toEqual([]);
		clock.time += 300;
		const create = env.files.create.bind(env.files);
		env.files.create = async (key, data, owner) => {
			clock.time += 360;
			await sweep(env);
			return create(key, data, owner);
		};
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		expect(objects.size).toBe(0);
	});

	it('keeps the original deadline when a scheduled invocation is delayed and restores a missing original', async () => {
		const { env, clock, objects, db } = await setup();
		clock.time += 31;
		await scheduled(env);
		expect(db.prepare('SELECT verified_until FROM hikes').get()?.verified_until).toBe(start + 600);
		for (const key of objects.keys()) if (key.endsWith('route.json')) objects.delete(key);
		clock.time = start + 300;
		expect((await scheduled(env))?.hikes.copy).toEqual(['old']);
		expect(objects.size).toBe(7);
	});

	it('ignores a cycle in page markers without letting an incomplete query stand in for deletion', async () => {
		const { env, source, clock } = await setup();
		await scheduled(env);
		const post = source.post.bind(source);
		source.post = (path, body) =>
			path === 'records/query'
				? Promise.resolve({ records: [], continuationMarker: 'repeated' })
				: post(path, body);
		clock.time += 300;
		expect((await scheduled(env))?.hikes).toMatchObject({
			complete: false,
			renew: ['old'],
			remove: []
		});
	});

	it('removes a set independently and keeps the author’s photo count at zero after a correction', async () => {
		const { env, records, db, hike, submission, objects, clock } = await setup();
		await scheduled(env);
		records.delete('set');
		hike.values.photoCount = 0;
		delete submission.values.photos;
		delete submission.values.photoPins;
		delete submission.values.routeOutline;
		delete hike.values.authorName;
		delete submission.values.trackDescription;
		clock.time += 300;
		const result = await scheduled(env);
		expect(result?.contributions.remove).toEqual(['set']);
		expect(db.prepare('SELECT photo_count,outline FROM hikes').get()).toEqual({
			photo_count: 0,
			outline: null
		});
		expect(objects.size).toBe(1);
	});

	it('only treats an exact REST item error as a deletion', async () => {
		const { env, source, db, clock } = await setup();
		await scheduled(env);
		const missing = { recordName: 'old', serverErrorCode: 'NOT_FOUND', reason: 'gone' };
		const post = source.post.bind(source);
		for (const error of [
			{ ...missing, records: [missing] },
			{ records: [{ ...missing, recordName: 'other' }] },
			{ records: [{ ...missing, serverErrorCode: 'UNKNOWN_ITEM' }] }
		]) {
			source.post = (path, body) =>
				path === 'records/query' ? post(path, body) : Promise.resolve(error);
			expect((await dryRun(env)).hikes.failed).toEqual(['old']);
		}
		source.post = (path, body) =>
			path === 'records/query' ? post(path, body) : Promise.resolve({ records: [missing] });
		clock.time += 300;
		expect((await scheduled(env))?.hikes.remove).toEqual(['old']);
		expect(db.prepare('SELECT * FROM hikes').all()).toEqual([]);
	});

	it('uses the creation time and approved assets for legacy records and normalizes blocking IDs', async () => {
		const { env, hike, contribution, db, objects } = await setup();
		for (const row of [hike, contribution]) {
			delete row.values.photoCount;
			delete row.values.publishedAt;
		}
		delete hike.values.hikeDate;
		hike.values.authorID = '\u0085creator\u0085';
		expect((await scheduled(env))?.contributions.copy).toEqual(['set']);
		const listing = db.prepare('SELECT * FROM hikes').get();
		expect(listing).toMatchObject({ photo_count: 1, published_at: start, hike_date: null });
		expect(
			JSON.parse(new TextDecoder().decode(objects.get(String(listing?.route_key))))
		).toMatchObject({ date: '0001-01-01' });
		expect(db.prepare('SELECT * FROM contributions').get()).toMatchObject({
			photo_count: 1,
			published_at: start,
			author_id: listing?.author_id
		});
	});

	it('refreshes both kinds and checks orphans before slow discovery while progressing across pages', async () => {
		const { env, source, db, clock, omitted, hike, add, records, objects, contribution } =
			await setup();
		add('CommunityHike', 'gone', hike.values);
		await scheduled(env);
		db.exec(`INSERT INTO contributions (id,source,submission_id,hike_id,author_id,author_name,published_at,photos,generation)
 VALUES ('web-set','web','web-sub','gone','id','',1,'[{}]','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'); DELETE FROM hikes WHERE id='gone';`);
		records.delete('gone');
		objects.set('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/0-320.jpg', bytes(1));
		omitted.add('old');
		omitted.add('set');
		for (let i = 0; i < 32; i++) add('CommunityHike', 'new' + String(i), hike.values);

		add('CommunityPhotoContribution', 'next', contribution.values);
		const post = source.post.bind(source);
		source.post = (path, body) => {
			if (path === 'records/query') clock.time += 25;
			return post(path, body);
		};
		for (let i = 1; i <= 5; i++) {
			clock.time = start + 300 * i;
			const report = await scheduled(env);
			expect(objects.has('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/0-320.jpg')).toBe(false);
			expect(report?.hikes.renew).toContain('old');
			expect(report?.contributions.renew).toContain('set');
		}
		expect(db.prepare("SELECT id FROM contributions WHERE id='next'").get()).toBeDefined();
		expect(db.prepare("SELECT id FROM hikes WHERE id='new31'").get()).toBeDefined();
	});

	it('checks asset proofs on renewal and gives the earliest lease priority during slow processing', async () => {
		const { env, source, db, clock, hike, add, lookups } = await setup();
		add('CommunityHike', 'aaa', hike.values);
		await scheduled(env);
		db.exec("UPDATE hikes SET verified_until=verified_until-60 WHERE id='old'");
		clock.time += 300;
		lookups.length = 0;
		const probe = source.probe.bind(source);
		source.probe = (file) => {
			if (file.downloadURL.endsWith('/line')) clock.time += 61;
			return probe(file);
		};
		const report = await scheduled(env);
		expect(lookups[0]).toBe('old');
		expect(report?.hikes.renew).toContain('old');
		expect(report?.contributions.renew).toContain('set');
		source.probe = () => Promise.resolve({ size: 1, fileChecksum: 'wrong' });
		clock.time = start + 600;
		expect((await scheduled(env))?.hikes.failed).toContain('old');
	});
});
