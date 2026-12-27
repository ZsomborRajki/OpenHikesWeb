import { encodeCoordinates } from '#lib/hikes/polyline.ts';
import { CountingLimiter } from '../../worker/worker.fixtures.ts';
import { bytes, setup } from '../mirror/mirror.fixtures.ts';
import { scheduled } from '../mirror/schedule.ts';
import { readCommunity } from './reader.ts';

export const center = { latitude: 45, longitude: 10, radiusMeters: 10000 };
const base = 'https://example.invalid/api/community/v1/';

export async function reader(publish = true) {
	const fixture = await setup();
	const { env, objects, submission, asset, contribution, hike } = fixture;
	const cache = new Map<string, { data: Uint8Array; expires: number }>();
	env.files.purge = (generation) => {
		for (const key of cache.keys()) if (key.startsWith(generation + '/')) cache.delete(key);
		return Promise.resolve();
	};
	if (publish) {
		delete hike.values.hikeDate;
		const route = [center, { latitude: 45.01, longitude: 10 }];
		submission.values.routeOutline = encodeCoordinates(route, 1e5);
		submission.values.route = asset(
			'test',
			bytes({
				route,
				places: [
					{
						id: '00000000-0000-0000-0000-000000000001',
						name: 'Spring',
						symbol: 'water',
						note: 'By the bend',
						...center
					}
				]
			})
		);
		contribution.values.authorID = 'other';
		contribution.values.authorName = 'Guest';
		await scheduled(env);
	}
	const edge = {
		db: env.db,
		limiter: new CountingLimiter(),
		now: env.now.bind(env),
		sign: env.digest.bind(env),
		digest: env.digest.bind(env),
		match: (key: string) => Promise.resolve(cache.get(key) ?? null),
		put: (key: string, data: Uint8Array, expires: number) => {
			cache.set(key, { data, expires });
			return Promise.resolve();
		},
		forget: (key: string) => {
			cache.delete(key);
			return Promise.resolve();
		},
		read: (key: string) => Promise.resolve(objects.get(key) ?? new Uint8Array())
	};
	const send = (path: string, init?: RequestInit) =>
		readCommunity(edge, new Request(base + path, init));
	const post = (path: string, body: unknown) =>
		send(path, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
	return { ...fixture, cache, edge, send, post };
}
