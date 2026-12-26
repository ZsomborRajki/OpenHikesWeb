import { describe, it, expect, vi } from 'vitest';
import { scheduled } from './schedule.ts';
import { drainQueue, sweep } from './files.ts';
import { setup, start } from './mirror.fixtures.ts';

describe('Community file lifecycle', () => {
	it('cannot commit after takedown during a resize or renew a lost generation', async () => {
		const { env, clock, db, hike, objects, records } = await setup();
		await scheduled(env);
		clock.time += 300;
		hike.values.title = 'Correction';
		const resize = env.images.jpeg.bind(env.images);
		env.images.jpeg = async (bytes, width) => {
			if (width === 320) {
				db.exec('DELETE FROM hikes');
				await sweep(env);
				records.delete('old');
			}
			return resize(bytes, width);
		};
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		expect(objects.size).toBe(0);
		expect(db.prepare('SELECT * FROM hikes').all()).toEqual([]);
	});

	it('treats a zero-row conditional swap as failure and cleans only its own reservation', async () => {
		const { env, db, hike, objects, clock } = await setup();
		await scheduled(env);
		clock.time += 300;
		hike.values.title = 'Another correction';
		const render = env.images.jpeg.bind(env.images);
		env.images.jpeg = (data, width) => {
			if (width === 1280) db.exec('DELETE FROM hikes');
			return render(data, width);
		};
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		expect(objects.size).toBe(0);
	});

	it('retries failed purge and partial deletes safely across restoration', async () => {
		const { env, db, records, hike, objects, clock } = await setup();
		await scheduled(env);
		const purge = env.files.purge.bind(env.files);
		env.files.purge = () => Promise.reject(new Error('offline'));
		records.delete('old');
		clock.time += 300;
		await expect(scheduled(env)).rejects.toThrow();
		expect(db.prepare('SELECT * FROM removals').all()).toHaveLength(2);
		expect(objects.size).toBe(0);
		records.set('old', hike);
		env.files.purge = purge;
		const list = env.files.list.bind(env.files);
		env.files.list = async (root) => (await list(root)).slice(0, 1);
		clock.time += 300;
		expect((await scheduled(env))?.hikes.copy).toEqual(['old']);
		expect(objects.size).toBe(7);
		expect(db.prepare('SELECT * FROM removals').all()).toEqual([]);
	});

	it('frees every stalled slot, retains timed-out jobs and retries the oldest alongside new work', async () => {
		const { env, db, purged, clock } = await setup();
		const keys = Array.from({ length: 8 }, (_, i) => String(i).repeat(32));
		const queue = db.prepare(
			"INSERT INTO removals(generation,publication_id,photos) VALUES (?,?,'[]')"
		);
		for (const key of keys) queue.run(key, key);
		const purge = env.files.purge.bind(env.files);
		const stalled = Promise.withResolvers<undefined>();
		const full = Promise.withResolvers<undefined>();
		const attempted: string[] = [];
		env.files.purge = (key) => {
			attempted.push(key);
			if (attempted.length === 6) full.resolve(undefined);
			return attempted.length <= 6 ? stalled.promise : purge(key);
		};
		const timeout = new AbortController();
		const pending = drainQueue(env, () =>
			attempted.length < 6 ? timeout.signal : new AbortController().signal
		);
		await full.promise;
		expect(attempted).toContain(keys[0]);
		expect(attempted).toContain(keys.at(-1));
		timeout.abort();
		expect(await pending).toBe(6);
		expect(purged.sort()).toEqual(keys.slice(3, 5));
		expect(await drainQueue(env)).toBe(6);
		expect(attempted).toHaveLength(8);
		clock.time += 11;
		stalled.reject(new Error('No purge confirmation'));
		env.files.purge = purge;
		const remaining = db.prepare('SELECT generation FROM removals ORDER BY id');
		expect(remaining.all()).toEqual(
			attempted
				.slice(0, 6)
				.sort()
				.map((generation) => ({ generation }))
		);
		expect(await drainQueue(env)).toBe(0);
		expect(purged.sort()).toEqual(keys);
		expect(remaining.all()).toEqual([]);
	});

	it.each(['list', 'purge'])(
		'acknowledges a completed removal after a late %s confirmation',
		async (operation) => {
			const { env, db } = await setup();
			const generation = 'b'.repeat(32);
			db.prepare("INSERT INTO removals(generation,publication_id,photos) VALUES (?,?,'[]')").run(
				generation,
				generation
			);
			const started = Promise.withResolvers<undefined>();
			const confirmation = Promise.withResolvers<undefined>();
			async function slow() {
				started.resolve(undefined);
				await confirmation.promise;
			}
			if (operation === 'purge') env.files.purge = slow;
			else
				env.files.list = async () => {
					await slow();
					return [];
				};
			const slot = new AbortController();
			const pending = drainQueue(env, () => slot.signal);
			await started.promise;
			slot.abort();
			expect(await pending).toBe(1);
			const remaining = db.prepare('SELECT generation FROM removals');
			expect(remaining.all()).toEqual([{ generation }]);
			confirmation.resolve(undefined);
			await vi.waitFor(() => expect(remaining.all()).toEqual([]));
		}
	);

	it('never sweeps a conflicting object or writes into a used or malicious generation', async () => {
		const { env, records, db, clock, objects } = await setup();
		records.delete('set');
		const generation = 'a'.repeat(32);
		env.generation = () => generation;
		env.files.create = (key, data) => {
			objects.set(key, data);
			return Promise.resolve(false);
		};
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		expect(objects.size).toBe(1);
		expect(db.prepare('SELECT * FROM generations').all()).toEqual([{ generation }]);
		objects.clear();
		clock.time += 300;
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		expect(objects.size).toBe(0);
		env.generation = () => '../outside';
		clock.time += 300;
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
	});

	it('recovers abandoned stages and refuses foreign keys from a faulty bucket listing', async () => {
		const { env, db, objects, clock } = await setup();
		const generation = 'b'.repeat(32);
		const owner = env.ownerNonce();
		db.prepare('INSERT INTO mirror_stage(generation,started,nonce) VALUES (?,?,?)').run(
			generation,
			clock.time,
			owner
		);
		await env.files.create(generation + '/route.json', new Uint8Array(1), owner);
		clock.time += 360;
		const list = env.files.list.bind(env.files);
		for (const key of [generation + '/../outside', '/outside', 'other/route.json']) {
			env.files.list = () => Promise.resolve([key]);
			expect(await sweep(env)).toBe(1);
			expect(objects.size).toBe(1);
		}
		env.files.list = list;
		expect(await sweep(env)).toBe(0);
		expect(objects.size).toBe(0);
	});

	it('remembers a timed-out create until a late commit can no longer land', async () => {
		const { env, clock, objects, db } = await setup();
		const delayed = new Map<string, { data: Uint8Array; owner: string }>();
		const create = env.files.create.bind(env.files);
		env.files.create = (key, data, owner) => {
			delayed.set(key, { data, owner });
			return Promise.reject(new Error('timeout'));
		};
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		await sweep(env);
		expect(objects.size).toBe(0);
		clock.time += 59;
		for (const [key, { data, owner }] of delayed) await create(key, data, owner);
		expect(objects.size).toBe(1);
		clock.time += 301;
		expect(await sweep(env)).toBe(0);
		expect(objects.size).toBe(0);
		expect(db.prepare('SELECT * FROM mirror_stage').all()).toEqual([]);
	});

	it('never sends a create when the D1 preflight reply arrives after the staging cutoff', async () => {
		const { env, clock, objects } = await setup();
		const prepare = env.db.prepare.bind(env.db);
		env.db.prepare = (sql) => {
			const statement = prepare(sql);
			if (sql.startsWith('UPDATE mirror_stage SET in_flight')) {
				const all = statement.all.bind(statement);
				statement.all = async () => {
					clock.time = start + 299;
					const result = await all();
					clock.time = start + 310;
					return result;
				};
			}
			return statement;
		};
		const late = new Map<string, Uint8Array>();
		env.files.create = (key, data) => {
			late.set(key, data);
			return Promise.reject(new Error('timeout'));
		};
		await scheduled(env);
		expect(clock.time).toBe(start + 310);
		clock.time = start + 360;
		await sweep(env);
		clock.time = start + 365;
		for (const [key, data] of late) objects.set(key, data);
		expect(objects.size).toBe(0);
	});

	it('checks private ownership at deletion even after a successful publication', async () => {
		const { env, owners, db, objects, records } = await setup();
		records.delete('set');
		await scheduled(env);
		const erase = env.files.eraseOwned.bind(env.files);
		const attempts: string[] = [];
		env.files.eraseOwned = (key, nonce) => {
			attempts.push(key);
			// A concurrent transport failure must not mask a foreign object.
			if (attempts.length === 1) return Promise.reject(new Error('offline'));
			expect(owners.get(key)).toBe(nonce);
			expect(key).not.toContain(nonce);
			owners.set(key, 'd'.repeat(32));
			return erase(key, nonce);
		};
		db.exec('DELETE FROM hikes');
		expect(await sweep(env)).toBe(1);
		expect(await sweep(env)).toBe(0);
		expect(attempts).toHaveLength(2);
		for (const key of attempts) expect(objects.has(key)).toBe(true);
		expect(db.prepare('SELECT quarantined FROM mirror_owners').get()).toEqual({ quarantined: 1 });
	});

	it.each(['late', 'crash'])(
		'preserves a foreign object when the conflict update is %s',
		async (mode) => {
			const { env, clock, objects, db } = await setup();
			const prepare = env.db.prepare.bind(env.db);
			const foreign = new Uint8Array([99]);
			const events: number[] = [];
			env.db.prepare = (sql) => {
				const statement = prepare(sql);
				const all = statement.all.bind(statement);
				if (sql.startsWith('UPDATE mirror_stage SET in_flight'))
					statement.all = () => {
						clock.time = start + 299;
						return all();
					};
				if (sql.startsWith('UPDATE mirror_stage SET conflict'))
					statement.all = async () => {
						if (mode === 'crash') throw new Error('writer stopped');
						clock.time = start + 360;
						await sweep(env);
						clock.time = start + 361;
						return all();
					};
				return statement;
			};
			env.files.create = (key) => {
				events.push(clock.time - start);
				objects.set(key, foreign);
				clock.time = start + 358;
				return Promise.resolve(false);
			};
			await scheduled(env);
			clock.time = start + 420;
			await sweep(env);
			expect(events).toEqual([299]);
			expect([...objects.values()]).toEqual([foreign]);
			expect(db.prepare('SELECT quarantined FROM mirror_owners').get()).toEqual({ quarantined: 1 });
			expect(db.prepare('SELECT * FROM generations').all()).toHaveLength(1);
		}
	);
});
