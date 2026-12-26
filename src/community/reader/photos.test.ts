import { describe, it, expect } from 'vitest';
import sharp from 'sharp';
import { sweep } from '../mirror/files.ts';
import { scheduled } from '../mirror/schedule.ts';
import { reader } from './reader.fixtures.ts';
import { decode, encode } from './page.ts';

async function gallery() {
	const fixture = await reader();
	const sets = async (body: Record<string, unknown> = {}) => {
		const response = await fixture.post('photos', { listing: 'old', ...body });
		expect(response.status).toBe(200);
		return (await response.json()) as {
			items: { id: string; authorName: string }[];
			next: string | null;
		};
	};
	const { items } = await sets();
	return { ...fixture, sets, owner: items[0]?.id ?? '', guest: items[1]?.id ?? '' };
}

describe('Community photographs', () => {
	it('serves exactly the two pre-rendered sizes without exposing a source or writing a file', async () => {
		const { send, owner, guest, objects, cache, clock } = await gallery();
		const count = objects.size;
		for (const set of [owner, guest]) {
			for (const width of [320, 1280]) {
				const url = 'photos/' + set + '/0/' + String(width);
				const response = await send(url);
				expect(response.headers.get('content-type')).toBe('image/jpeg');
				const metadata = await sharp(await response.arrayBuffer()).metadata();
				expect(metadata.width).toBe(width);
				expect(metadata.exif).toBeUndefined();
				expect((await send(url)).status).toBe(200);
			}
		}
		expect(cache.size).toBe(4);
		expect(objects.size).toBe(count);
		clock.time += 600;
		expect((await send('photos/' + guest + '/0/320')).status).toBe(404);
	});
	it('keeps publication types, generations and slots separate even with overlapping names', async () => {
		const { send, guest, owner } = await gallery();
		const [, id, generation] = decode(guest);
		for (const token of [
			encode(['hikes', id, generation]),
			encode(['contributions', id, decode(owner)[2]])
		])
			expect((await send('photos/' + token + '/0/320')).status).toBe(404);
		for (const token of [
			'abc',
			encode(['submissions', id, generation]),
			encode(['hikes', id, '../'])
		])
			expect((await send('photos/' + token + '/0/320')).status).toBe(400);
		for (const path of ['0/1600', '00/320', '36/320', '-1/320', '0/1281'])
			expect((await send('photos/' + guest + '/' + path)).status).toBe(400);
		expect((await send('photos/' + guest + '/1/320')).status).toBe(404);
	});
	it('pages from the owner through newer sets with tied times then independently through OSM', async () => {
		const { sets, db } = await gallery();
		db.exec(`INSERT INTO contributions(id,source,submission_id,hike_id,author_id,author_name,published_at,photos,generation)
 SELECT 'old','web','web-sub','old','id','Web',published_at,photos,printf('%032x',90) FROM contributions;
 INSERT INTO contributions(id,source,submission_id,osm_relation,author_id,author_name,published_at,photos,generation)
 SELECT 'web-id','web','osm-sub',123,'id','OSM',published_at,photos,printf('%032x',91) FROM contributions WHERE id='old'`);
		const first = await sets({ limit: 1 });
		expect(first.items.map((r) => r.authorName)).toEqual(['Test']);
		const second = await sets({ limit: 1, cursor: first.next });
		expect(second.items.map((r) => r.authorName)).toEqual(['Web']);
		const third = await sets({ cursor: second.next });
		expect(third.items.map((r) => r.authorName)).toEqual(['Guest']);
		expect(third.next).toBeNull();
		expect((await sets({ listing: 'osm:r/123' })).items.map((r) => r.authorName)).toEqual(['OSM']);
	});
	it('removes expired sets from the detail without hiding a renewed parent', async () => {
		const { db, send, guest } = await gallery();
		db.exec('UPDATE contributions SET verified_until=unixepoch()');
		expect((await send('photos/' + guest + '/0/320')).status).toBe(404);
		const response = await send('hikes/old');
		expect(await response.json()).toMatchObject({
			photos: { items: [{ authorName: 'Test' }], next: null }
		});
	});
	it('drops corrupted bytes before serving and purges the edge when a contributor leaves', async () => {
		const { send, sets, cache, guest, records, env, clock } = await gallery();
		const url = 'photos/' + guest + '/0/320';
		expect((await send(url)).status).toBe(200);
		for (const entry of cache.values()) entry.data = new Uint8Array([1]);
		expect((await send(url)).status).toBe(503);
		expect(cache.size).toBe(0);
		expect((await send(url)).status).toBe(200);
		records.delete('set');
		clock.time += 300;
		await scheduled(env);
		await sweep(env);
		expect((await send(url)).status).toBe(404);
		expect(cache.size).toBe(0);
		expect((await sets({ limit: 1 })).next).toBeNull();
	});
});
