import { describe, it, expect } from 'vitest';
import { distanceMeters } from '#lib/general/geodesy.ts';
import { reader, center } from './reader.fixtures.ts';

const insert = `INSERT INTO hikes(id,source,submission_id,title,author_id,author_name,
 published_at,distance_meters,latitude,longitude,route_key,photos,generation)
 VALUES(?1,'web',?1,?2,'author','Test',?3,1000,?4,?5,'route','[]',lower(hex(randomblob(16))))`;

async function places() {
	const fixture = await reader(false);
	const statement = fixture.db.prepare(insert);
	const add = (id: string, latitude: number, longitude: number, time = 1, title = 'Hill walk') =>
		statement.run({ '1': id, '2': title, '3': time, '4': latitude, '5': longitude });
	const page = async (path: string, body: unknown) => {
		const answer = await fixture.post(path, body);
		expect(answer.status).toBe(200);
		const { items, next } = (await answer.json()) as {
			items: { id: string }[];
			next: string | null;
		};
		return { ids: items.map((r) => r.id), next };
	};
	return { ...fixture, add, page };
}

describe('Community listings', () => {
	it('queries a busy area across multiple candidate batches and orders all matches before paging', async () => {
		const { db, page, edge } = await places();
		const size = Number(process.env.COMMUNITY_BENCH ?? 4100);
		db.prepare(
			`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<?)
 INSERT INTO hikes(id,source,submission_id,title,author_id,author_name,
 published_at,distance_meters,latitude,longitude,route_key,photos,generation)
 SELECT 'web-'||i,'web','sub-'||i,'Hill '||i,'author','Test',i,1000,
 45+((?-i)%500)/1000.0,10+CAST((?-i)/500 AS INTEGER)/1000.0,'route','[]',printf('%032x',i) FROM n`
		).run(size, size, size);
		let queries = 0;
		const catalog = edge.db;
		edge.db = {
			prepare(sql) {
				queries++;
				return catalog.prepare(sql);
			}
		};
		const times = { first: [] as number[], next: [] as number[], title: [] as number[] };
		const statements = { first: 0, next: 0, title: 0 };
		const time = async (key: keyof typeof times, path: string, body: unknown) => {
			queries = 0;
			const before = performance.now();
			const result = await page(path, body);
			times[key].push(Math.round(performance.now() - before));
			statements[key] = queries;
			return result;
		};
		const area = { ...center, radiusMeters: 100000, limit: 50 };
		for (let i = 0; i < (process.env.COMMUNITY_BENCH ? 5 : 1); i++) {
			const first = await time('first', 'near', area);
			expect(first.ids).toHaveLength(50);
			expect(first.ids[0]).toBe('web-' + String(size));
			expect(first.next).toBeTruthy();
			const next = await time('next', 'near', { ...area, cursor: first.next });
			expect(new Set([...first.ids, ...next.ids])).toHaveLength(100);
			const title = await time('title', 'search', { title: 'Hill', limit: 50 });
			expect(title.ids).toEqual(Array.from({ length: 50 }, (_, j) => 'web-' + String(size - j)));
		}
		if (process.env.COMMUNITY_BENCH)
			process.stdout.write(JSON.stringify({ size, statements, times }) + '\n');
	}, 30000);

	it('includes both sides of the date line and the exact boundary, excluding box corners', async () => {
		const { add, page } = await places();
		add('a', 0, 180);
		add('b', 0, -180);
		add('west', 0, 179.9);
		add('east', 0, -179.9);
		add('corner', 0.09, 179.91);
		const radiusMeters = distanceMeters(
			{ latitude: 0, longitude: 180 },
			{ latitude: 0, longitude: 179.9 }
		);
		for (const longitude of [-180, 180]) {
			const found = await page('near', { latitude: 0, longitude, radiusMeters });
			expect(found.ids.slice(0, 2)).toEqual(['a', 'b']);
			expect(found.ids.sort()).toEqual(['a', 'b', 'east', 'west']);
		}
	});
	it('preserves order for distinct live outline IDs, including absent outlines', async () => {
		const { post, add } = await places();
		add('a', 45, 10);
		add('b', 45, 10);
		expect(await (await post('outlines', { ids: ['b', 'missing', 'a', 'b'] })).json()).toEqual({
			items: [
				{ id: 'b', outline: null },
				{ id: 'a', outline: null }
			]
		});
	});
	it('takes all longitudes at a pole and can return an empty page', async () => {
		const { add, page } = await places();
		add('pole', 90, 175);
		add('other', 89.9, -180);
		expect((await page('near', { latitude: 89.9, longitude: 0, radiusMeters: 30000 })).ids).toEqual(
			['pole', 'other']
		);
		expect(await page('near', center)).toEqual({ ids: [], next: null });
	});
	it('binds the cursor to literal terms or a place and resumes ties after deletion', async () => {
		const { add, page, db, post } = await places();
		add('b', 45, 10, 3);
		add('a', 45, 10, 3);
		add('c', 45.01, 10, 5);
		add('d', 45.02, 10, 1, 'Walk OR Hill');
		const near = await page('near', { ...center, limit: 1 });
		expect(near.ids).toEqual(['a']);
		db.exec("DELETE FROM hikes WHERE id='a'");
		expect((await page('near', { ...center, cursor: near.next })).ids).toEqual(['b', 'c', 'd']);
		expect((await post('near', { ...center, longitude: 11, cursor: near.next })).status).toBe(400);
		add('a', 45, 10, 3);
		const search = await page('search', { title: 'walk Hill', limit: 2 });
		expect(search.ids).toEqual(['c', 'a']);
		expect((await page('search', { title: 'walk Hill', cursor: search.next })).ids).toEqual([
			'b',
			'd'
		]);
		expect((await page('search', { title: '"walk" OR Hill' })).ids).toEqual(['d']);
		expect((await post('search', { title: 'Hill', cursor: search.next })).status).toBe(400);
		expect((await post('search', { title: 'walk Hill', cursor: near.next })).status).toBe(400);
	});
});
