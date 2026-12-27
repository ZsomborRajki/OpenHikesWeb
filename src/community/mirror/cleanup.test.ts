import { describe, expect, it, vi } from 'vitest';
import { drainQueue } from './files.ts';
import { setup } from './mirror.fixtures.ts';

async function backlog(count: number) {
	const fixture = await setup();
	const insert = fixture.db.prepare(
		"INSERT INTO removals(generation,publication_id,photos) VALUES (?,?,'[]')"
	);
	const keys = Array.from({ length: count }, (_, i) => i.toString(16).padStart(32, '0'));
	for (const key of keys) insert.run(key, key);
	return { ...fixture, keys };
}

async function fullHike() {
	const { env, clock, db, keys, objects, purged } = await backlog(1);
	const generation = keys[0] ?? '';
	const nonce = env.ownerNonce();
	db.prepare('INSERT INTO mirror_owners VALUES (?,?,0)').run(generation, nonce);
	for (let i = 0; i < 109; i++)
		await env.files.create(generation + '/' + String(i).padStart(3, '0'), new Uint8Array(1), nonce);
	return { env, clock, db, generation, objects, purged };
}

describe('Community cleanup capacity', () => {
	it('clears 420 purges in the time left after lease expiry and one missed minute', async () => {
		const { env, db } = await backlog(420);
		vi.useFakeTimers();
		try {
			let active = 0,
				peak = 0,
				calls = 0;
			env.files.purge = async () => {
				peak = Math.max(peak, ++active);
				calls++;
				await new Promise<void>((resolve) => setTimeout(resolve, 3000));
				active--;
			};
			const pending = drainQueue(env);
			await vi.advanceTimersByTimeAsync(240000);
			expect(db.prepare('SELECT * FROM removals').all()).toEqual([]);
			expect(await pending).toBe(0);
			expect(peak).toBe(6);
			expect(calls).toBe(420);
		} finally {
			vi.useRealTimers();
		}
	});

	it('fits a route and all 36 photos with both variants in a single slot', async () => {
		const { env, db, keys, objects } = await backlog(1);
		const generation = keys[0] ?? '';
		const nonce = env.ownerNonce();
		db.prepare('INSERT INTO mirror_owners VALUES (?,?,0)').run(generation, nonce);
		for (let i = 0; i < 109; i++)
			await env.files.create(generation + '/' + String(i), new Uint8Array(1), nonce);
		const erase = env.files.eraseOwned.bind(env.files);
		vi.useFakeTimers();
		try {
			let active = 0,
				peak = 0;
			env.files.eraseOwned = async (key, owner) => {
				peak = Math.max(peak, ++active);
				await new Promise<void>((resolve) => setTimeout(resolve, 100));
				active--;
				return erase(key, owner);
			};
			const pending = drainQueue(env);
			await vi.advanceTimersByTimeAsync(9900);
			expect(objects.size).toBe(0);
			expect(peak).toBe(2);
			expect(await pending).toBe(0);
		} finally {
			vi.useRealTimers();
		}
	});

	it('bounds unanswered calls and gives untouched jobs a turn on the next sweep', async () => {
		const { env, clock, db } = await backlog(30);
		const hung = Promise.withResolvers<undefined>();
		const calls = new Set<string>();
		env.files.purge = (key) => {
			calls.add(key);
			return hung.promise;
		};
		vi.useFakeTimers();
		try {
			const pending = drainQueue(env, () => {
				const slot = new AbortController();
				setTimeout(() => slot.abort(), 10000);
				return slot.signal;
			});
			await vi.advanceTimersByTimeAsync(21000);
			expect(calls.size).toBe(12);
			expect(await pending).toBe(30);
			expect(db.prepare('SELECT * FROM removals').all()).toHaveLength(30);
			clock.time += 60;
			env.files.purge = (key) =>
				calls.has(key) ? Promise.reject(new Error('offline')) : Promise.resolve();
			expect(await drainQueue(env)).toBe(12);
			expect(db.prepare('SELECT * FROM removals').all()).toHaveLength(12);
		} finally {
			hung.reject(new Error('offline'));
			vi.useRealTimers();
		}
	});

	it.each(['purge', 'sibling', 'both'])(
		'quarantines a foreign key before completion of %s',
		async (held) => {
			const { env, db, clock, keys, objects } = await backlog(1);
			const generation = keys[0] ?? '';
			const nonce = env.ownerNonce();
			db.prepare('INSERT INTO mirror_owners VALUES (?,?,0)').run(generation, nonce);
			const foreign = generation + '/foreign.jpg';
			objects.set(foreign, new Uint8Array([99]));
			await env.files.create(generation + '/owned.jpg', new Uint8Array(1), nonce);
			const sibling = Promise.withResolvers<undefined>();
			const purge = Promise.withResolvers<undefined>();
			if (held === 'purge') sibling.resolve(undefined);
			if (held === 'sibling') purge.resolve(undefined);
			const erase = env.files.eraseOwned.bind(env.files);
			const deleting = vi.fn(async (key: string, owner: string) => {
				if (key !== foreign) await sibling.promise;
				return erase(key, owner);
			});
			const purging = vi.fn(() => purge.promise);
			env.files.eraseOwned = deleting;
			env.files.purge = purging;
			const slot = new AbortController();
			vi.useFakeTimers();
			try {
				const pending = drainQueue(env, () => slot.signal);
				await vi.advanceTimersByTimeAsync(0);
				const before = db.prepare('SELECT quarantined FROM mirror_owners').get();
				slot.abort();
				expect(await pending).toBe(1);
				clock.time += 11;
				expect(before).toEqual({ quarantined: 1 });
				expect(await drainQueue(env)).toBe(0);
				expect(purging).toHaveBeenCalledTimes(1);
				expect(deleting).toHaveBeenCalledTimes(2);
			} finally {
				sibling.resolve(undefined);
				purge.resolve(undefined);
				await vi.advanceTimersByTimeAsync(0);
				vi.useRealTimers();
			}
			expect(objects.get(foreign)).toEqual(new Uint8Array([99]));
			expect(db.prepare('SELECT id FROM removals').all()).toHaveLength(1);
		}
	);
	it('retains the receipt when a late confirmation follows quarantine by a newer claim', async () => {
		const { env, db, clock, keys, objects } = await backlog(1);
		const generation = keys[0] ?? '';
		db.prepare('INSERT INTO mirror_owners VALUES (?,?,0)').run(generation, env.ownerNonce());
		const purge = Promise.withResolvers<undefined>();
		const listed = Promise.withResolvers<undefined>();
		const list = env.files.list.bind(env.files);
		env.files.list = async (root) => {
			const page = await list(root);
			listed.resolve(undefined);
			return page;
		};
		env.files.purge = () => purge.promise;
		const pending = drainQueue(env);
		await listed.promise;
		clock.time += 11;
		const foreign = generation + '/foreign.jpg';
		objects.set(foreign, new Uint8Array([99]));
		env.files.purge = () => Promise.resolve();
		expect(await drainQueue(env)).toBe(1);
		purge.resolve(undefined);
		expect(await pending).toBe(1);
		expect(db.prepare('SELECT id FROM removals').all()).toHaveLength(1);
		expect(objects.get(foreign)).toEqual(new Uint8Array([99]));
	});
	it.each([109, 2])(
		'continues past two unavailable keys with pages of %i and remembers the purge',
		async (size) => {
			const { env, clock, db, generation, objects, purged } = await fullHike();
			const list = env.files.list.bind(env.files);
			env.files.list = async (...args) => (await list(...args)).slice(0, size);
			const erase = env.files.eraseOwned.bind(env.files);
			const failed = [generation + '/000', generation + '/001'];
			env.files.eraseOwned = (key, owner) =>
				failed.includes(key) ? Promise.reject(new Error('offline')) : erase(key, owner);
			for (let i = 0; i < 16; i++) {
				expect(await drainQueue(env)).toBe(1);
				clock.time += 60;
			}
			expect(objects.size).toBe(2);
			expect([...objects.keys()]).toEqual(failed);
			expect(purged).toEqual([generation]);
			env.files.eraseOwned = erase;
			expect(await drainQueue(env)).toBe(0);
			expect(purged).toEqual([generation]);
			expect(objects.size).toBe(0);
			expect(db.prepare('SELECT * FROM removals').all()).toEqual([]);
		}
	);
	it.each([109, 2, 1])(
		'rotates beyond a stalled pair with pages of %i and still verifies the full prefix',
		async (size) => {
			const { env, clock, db, generation, objects, purged } = await fullHike();
			const list = env.files.list.bind(env.files);
			const pages: (string | undefined)[] = [];
			env.files.list = async (root, after) => {
				pages.push(after);
				return (await list(root, after)).slice(0, size);
			};
			const erase = env.files.eraseOwned.bind(env.files);
			const stalled = [generation + '/000', generation + '/001'];
			env.files.eraseOwned = async (key, owner) => {
				if (!stalled.includes(key)) return erase(key, owner);
				await new Promise<void>((resolve) => setTimeout(resolve, 11000));
				throw new Error('offline');
			};
			vi.useFakeTimers();
			try {
				for (let i = 0; i < 16; i++) {
					const controller = new AbortController();
					setTimeout(() => controller.abort(), 10000);
					const pending = drainQueue(env, () => controller.signal);
					await vi.advanceTimersByTimeAsync(60000);
					expect(await pending).toBe(1);
					if (i === 2) expect(objects.size).toBe(2);
					clock.time += 60;
				}
			} finally {
				vi.useRealTimers();
			}
			expect(objects.size).toBe(2);
			expect([...objects.keys()]).toEqual(stalled);
			expect(purged).toEqual([generation]);
			env.files.eraseOwned = erase;
			expect(await drainQueue(env)).toBe(0);
			expect(objects.size).toBe(0);
			expect(pages.at(-1)).toBeUndefined();
			expect(db.prepare('SELECT * FROM removals').all()).toEqual([]);
		}
	);
	it('fences a late purge while the successor quarantine is still in transit', async () => {
		const { env, db, clock, keys, objects } = await backlog(1);
		const generation = keys[0] ?? '';
		db.prepare('INSERT INTO mirror_owners VALUES (?,?,0)').run(generation, env.ownerNonce());
		const purge = Promise.withResolvers<undefined>();
		const seen = Promise.withResolvers<undefined>();
		const release = Promise.withResolvers<undefined>();
		const prepare = env.db.prepare.bind(env.db);
		env.db.prepare = (sql) => {
			const statement = prepare(sql);
			const all = statement.all.bind(statement);
			if (sql.startsWith('UPDATE mirror_owners SET quarantined'))
				statement.all = async () => {
					seen.resolve(undefined);
					await release.promise;
					return all();
				};
			return statement;
		};
		env.files.purge = () => purge.promise;
		const slot = new AbortController();
		vi.useFakeTimers();
		try {
			const old = drainQueue(env, () => slot.signal);
			await vi.advanceTimersByTimeAsync(0);
			slot.abort();
			expect(await old).toBe(1);
			clock.time += 11;
			const foreign = generation + '/foreign.jpg';
			objects.set(foreign, new Uint8Array([99]));
			env.files.purge = () => Promise.resolve();
			const newer = drainQueue(env);
			await seen.promise;
			purge.resolve(undefined);
			await vi.advanceTimersByTimeAsync(0);
			const outstanding = db.prepare('SELECT id FROM removals').all();
			release.resolve(undefined);
			expect(await newer).toBe(1);
			expect(outstanding).toHaveLength(1);
			expect(db.prepare('SELECT quarantined FROM mirror_owners').get()).toEqual({ quarantined: 1 });
			expect(objects.get(foreign)).toEqual(new Uint8Array([99]));
		} finally {
			vi.useRealTimers();
		}
	});
	it('keeps a crashed slot pending and fences its late failure from a newer claim', async () => {
		const { env, db, clock } = await backlog(1);
		const first = Promise.withResolvers<undefined>();
		const next = Promise.withResolvers<undefined>();
		const started = Promise.withResolvers<undefined>();
		const retry = Promise.withResolvers<undefined>();
		env.files.purge = () => {
			started.resolve(undefined);
			return first.promise;
		};
		const old = drainQueue(env);
		await started.promise;
		expect(await drainQueue(env)).toBe(1);
		clock.time += 11;
		env.files.purge = () => {
			retry.resolve(undefined);
			return next.promise;
		};
		const current = drainQueue(env);
		await retry.promise;
		first.reject(new Error('offline'));
		expect(await old).toBe(1);
		expect(db.prepare('SELECT busy_until FROM removals').get()).toEqual({
			busy_until: clock.time + 11
		});
		next.resolve(undefined);
		expect(await current).toBe(0);
		expect(db.prepare('SELECT * FROM removals').all()).toEqual([]);
	});
});
