import { describe, it, expect } from 'vitest';
import { setup, start, bytes } from './mirror.fixtures.ts';
import { scheduled } from './schedule.ts';
import { list, fields, string } from './checks.ts';

async function expired(count: number) {
	const fixture = await setup();
	const { db, objects } = fixture;
	const hike =
		db.prepare(`INSERT INTO hikes(id,source,submission_id,title,author_id,author_name,published_at,distance_meters,latitude,longitude,route_key,photos,generation,publication_revision,submission_revision,verified_until)
 VALUES(?,'cloudkit','s','Trail','a','',1,1,1,1,'file','[]',?,'p','s',1)`);
	const set =
		db.prepare(`INSERT INTO contributions(id,source,submission_id,hike_id,author_id,author_name,published_at,photos,generation)
 VALUES(?,'web',?,?,'a','',1,'[{}]',?)`);
	for (let i = 0; i < count; i++) {
		const id = 'gone' + String(i);
		const generation = 'b' + i.toString(16).padStart(31, '0');
		hike.run(id, 'a' + i.toString(16).padStart(31, '0'));
		set.run('web-' + id, id, id, generation);
		objects.set(generation + '/0-320.jpg', bytes(i));
	}
	db.exec('DELETE FROM hikes; DELETE FROM removals');
	return fixture;
}

describe('Community removal checks', () => {
	it('starts 31 seconds late on four consecutive ticks without losing any phase', async () => {
		const { env, clock, db, queries, objects } = await expired(1);
		for (let i = 0; i < 4; i++) {
			clock.time = start + 300 * i + 31;
			const report = await scheduled(env);
			expect(report?.hikes[i ? 'renew' : 'copy']).toContain('old');
			expect(report?.contributions[i ? 'renew' : 'copy']).toContain('set');
			expect(db.prepare('SELECT verified_until FROM hikes').get()?.verified_until).toBe(
				start + 300 * i + 600
			);
		}
		expect(queries).toHaveLength(8);
		expect(db.prepare("SELECT id FROM contributions WHERE source='web'").all()).toEqual([]);
		expect(objects.size).toBe(7);
	});

	it('clears forty expired parents together ahead of file reads even at nine seconds per lookup', async () => {
		const { env, clock, source, objects, db } = await expired(40);
		const post = source.post.bind(source);
		const batches: number[] = [];
		source.post = (path, body) => {
			if (path === 'records/lookup') {
				clock.time += 9;
				batches.push(list(body.records).length);
			}
			return post(path, body);
		};
		let removedAt = 0;
		const erase = env.files.erase.bind(env.files);
		env.files.erase = (keys) => {
			removedAt = clock.time;
			return erase(keys);
		};
		await scheduled(env);
		expect(db.prepare("SELECT id FROM contributions WHERE source='web'").all()).toHaveLength(0);
		expect(batches[0]).toBe(40);
		expect(removedAt).toBe(start + 9);
		expect(objects.size).toBe(7);
	});

	it('keeps uncertain parents and rejects responses with duplicate or unrelated names', async () => {
		const { env, source, db, clock } = await expired(3);
		const post = source.post.bind(source);
		let mismatch = 'other';
		source.post = (path, body) => {
			if (path === 'records/query') return post(path, body);
			const names = list(body.records).map((r) => string(fields(r).recordName));
			if (!names[0]?.startsWith('gone')) return post(path, body);
			return Promise.resolve({
				records: names
					.map((recordName) => ({
						recordName: recordName === 'gone2' ? mismatch : recordName,
						serverErrorCode: recordName === 'gone1' ? 'TRY_AGAIN_LATER' : 'NOT_FOUND'
					}))
					.reverse()
			});
		};
		const remaining = () =>
			db.prepare("SELECT hike_id FROM contributions WHERE source='web'").all();
		for (const wrong of ['other', 'gone0']) {
			mismatch = wrong;
			await scheduled(env);
			expect(remaining()).toHaveLength(3);
			clock.time += 300;
		}
		mismatch = 'gone2';
		await scheduled(env);
		expect(remaining()).toEqual([{ hike_id: 'gone1' }]);
	});

	it('limits each exact check to 200 IDs and checks known sets before refreshing assets', async () => {
		const { env, source, db, clock } = await expired(401);
		const post = source.post.bind(source);
		const batches: number[] = [];
		source.post = (path, body) => {
			if (path === 'records/lookup') batches.push(list(body.records).length);
			return post(path, body);
		};
		await scheduled(env);
		expect(batches.slice(0, 3)).toEqual([200, 200, 1]);
		expect(db.prepare("SELECT id FROM contributions WHERE source='web'").all()).toEqual([]);
		clock.time += 300;
		const order: string[] = [];
		source.post = (path, body) => {
			if (path === 'records/lookup')
				order.push(...list(body.records).map((r) => string(fields(r).recordName)));
			return post(path, body);
		};
		await scheduled(env);
		expect(order.slice(0, 2)).toEqual(['old', 'set']);
	});
});
