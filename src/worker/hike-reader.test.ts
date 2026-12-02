import { describe, expect, it } from 'vitest';
import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import type { Lookup } from './cloudkit-lookup.ts';
import { readHike, type ReaderDependencies } from './hike-reader.ts';
import { MemoryCache } from './worker.fixtures.ts';

const ID = 'thumseeWalkFixture0001';
const KEY = `https://hike-cache.openhikes.app/${ID}`;

/** A reader whose lookups all answer `lookup`, counting them, with the cache written at once. */
function readerAnswering(
	lookup: Lookup
): ReaderDependencies & { cache: MemoryCache; lookups: string[]; writes: Promise<unknown>[] } {
	const lookups: string[] = [];
	const writes: Promise<unknown>[] = [];
	return {
		cache: new MemoryCache(),
		lookups,
		writes,
		lookUp: (id) => {
			lookups.push(id);
			return Promise.resolve(lookup);
		},
		waitUntil: (promise) => writes.push(promise)
	};
}

describe('readHike', () => {
	it('reads a hike from CloudKit, and keeps it at the edge for five minutes', async () => {
		const reader = readerAnswering({ found: true, text: WALK_TEXT });

		const answer = await readHike(ID, reader);
		await Promise.all(reader.writes);

		expect(answer.status === 'found' && answer.hike.title).toBe('Thumsee Loop');
		expect(reader.cache.stored.get(KEY)).toMatchObject({
			status: 200,
			cacheControl: 'max-age=300'
		});
	});

	it('answers from the edge without asking CloudKit again', async () => {
		const reader = readerAnswering({ found: true, text: WALK_TEXT });
		await readHike(ID, reader);
		await Promise.all(reader.writes);

		const answer = await readHike(ID, reader);

		expect(answer.status).toBe('found');
		expect(reader.lookups).toEqual([ID]);
	});

	it('keeps a link with nothing behind it for a minute', async () => {
		const reader = readerAnswering({ found: false, problem: 'notFound' });

		expect(await readHike(ID, reader)).toEqual({ status: 'notFound' });
		await Promise.all(reader.writes);
		expect(reader.cache.stored.get(KEY)).toMatchObject({ status: 404, cacheControl: 'max-age=60' });
		expect(await readHike(ID, reader)).toEqual({ status: 'notFound' });
	});

	it.each<[string, Lookup]>([
		[
			'a document that breaks the rules',
			{ found: true, text: '{"format":"openhikes.share","version":1}' }
		],
		['a record with no document', { found: false, problem: 'unreadable' }]
	])('reads %s as unreadable, and keeps that for a minute', async (_, lookup) => {
		const reader = readerAnswering(lookup);

		expect(await readHike(ID, reader)).toEqual({ status: 'unreadable' });
		await Promise.all(reader.writes);
		expect(reader.cache.stored.get(KEY)?.cacheControl).toBe('max-age=60');
		expect(await readHike(ID, reader)).toEqual({ status: 'unreadable' });
	});

	it('keeps nothing when CloudKit could not be asked, so the next visit asks again', async () => {
		const reader = readerAnswering({ found: false, problem: 'unavailable', retryAfterSeconds: 30 });

		expect(await readHike(ID, reader)).toEqual({ status: 'unavailable', retryAfterSeconds: 30 });
		expect(reader.writes).toEqual([]);
	});
});
