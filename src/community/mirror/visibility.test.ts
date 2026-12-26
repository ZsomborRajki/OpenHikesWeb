import { describe, it, expect } from 'vitest';
import { scheduled } from './schedule.ts';
import { sweep } from './files.ts';
import { setup, start } from './mirror.fixtures.ts';
import { visibleFile } from './visibility.ts';

async function prepared() {
	const fixture = await setup();
	const { env, db, objects } = fixture;
	const cache = new Map<string, { data: Uint8Array; expires: number }>();
	env.files.purge = (generation) => {
		for (const key of cache.keys()) if (key.startsWith(generation + '/')) cache.delete(key);
		return Promise.resolve();
	};
	await scheduled(env);
	const generation = String(db.prepare('SELECT generation FROM contributions').get()?.generation);
	const photo = {
		kind: 'contributions',
		id: 'set',
		generation,
		photo: { index: 0, width: 320 }
	} as const;
	const edge = {
		db: env.db,
		digest: env.digest.bind(env),
		now: env.now.bind(env),
		match: (key: string) => Promise.resolve(cache.get(key) ?? null),
		read: (key: string) => Promise.resolve(objects.get(key) ?? new Uint8Array()),
		put: (key: string, data: Uint8Array, expires: number) => {
			expect(expires).toBeLessThanOrEqual(env.now() + 60);
			cache.set(key, { data, expires });
			return Promise.resolve();
		},
		forget: (key: string) => {
			cache.delete(key);
			return Promise.resolve();
		}
	};
	return { ...fixture, cache, edge, photo };
}

describe('Community edge visibility', () => {
	it('permits only manifest slots and refuses a hit after parent expiry even before cleanup', async () => {
		const { edge, db, clock, photo, cache } = await prepared();
		expect((await visibleFile(edge, photo))?.headers.get('cache-control')).toContain('no-store');
		expect((await visibleFile(edge, photo))?.status).toBe(200);
		expect(await visibleFile(edge, { ...photo, photo: { width: 1280, index: 2 } })).toBeNull();
		expect(await visibleFile(edge, { ...photo, kind: 'hikes' })).toBeNull();
		expect(cache.size).toBe(1);
		db.exec('UPDATE hikes SET verified_until=0');
		expect(await visibleFile(edge, photo)).toBeNull();
		clock.time = start + 600;
		expect(await visibleFile(edge, photo)).toBeNull();
	});
	it('drains a takedown during a fill and erases the late entry before returning', async () => {
		const { edge, env, objects, db, cache, photo } = await prepared();
		const put = edge.put;
		edge.put = async (...args) => {
			db.exec('DELETE FROM hikes');
			await sweep(env);
			await put(...args);
		};
		expect(await visibleFile(edge, photo)).toBeNull();
		expect(objects.size).toBe(0);
		expect(cache.size).toBe(0);
	});
	it('limits even a delayed fill to the earlier of the lease and a minute from validation', async () => {
		const { edge, db, clock } = await prepared();
		const generation = String(db.prepare('SELECT generation FROM hikes').get()?.generation);
		const route = { kind: 'hikes', id: 'old', generation } as const;
		expect((await visibleFile(edge, route))?.headers.get('content-type')).toBe('application/json');
		edge.match = () => Promise.resolve(null);
		const deadlines: number[] = [];
		edge.put = (_key, _data, expires) => {
			deadlines.push(expires);
			clock.time = expires;
			return Promise.resolve();
		};
		expect(await visibleFile(edge, route)).toBeNull();
		clock.time = start + 590;
		expect(await visibleFile(edge, route)).toBeNull();
		expect(deadlines).toEqual([start + 60, start + 600]);
	});
	it('returns null instead of throwing when a concurrent takedown leaves an empty read', async () => {
		const { edge, db, objects, photo } = await prepared();
		edge.read = () => {
			db.exec('DELETE FROM hikes');
			objects.clear();
			return Promise.resolve(new Uint8Array());
		};
		expect(await visibleFile(edge, photo)).toBeNull();
	});
});
