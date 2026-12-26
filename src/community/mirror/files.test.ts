import { describe, it, expect } from 'vitest';
import { scheduled } from './schedule.ts';
import { sweep } from './files.ts';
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
		db.prepare('INSERT INTO mirror_stage(generation,started) VALUES (?,?)').run(
			generation,
			clock.time
		);
		objects.set(generation + '/route.json', new Uint8Array(1));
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
		const delayed = new Map<string, Uint8Array>();
		env.files.create = (key, data) => {
			delayed.set(key, data);
			return Promise.reject(new Error('timeout'));
		};
		expect((await scheduled(env))?.hikes.failed).toEqual(['old']);
		await sweep(env);
		expect(objects.size).toBe(0);
		clock.time += 59;
		for (const [key, data] of delayed) objects.set(key, data);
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
});
