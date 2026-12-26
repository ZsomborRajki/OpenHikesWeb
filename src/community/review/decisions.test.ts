import { describe, it, expect, vi } from 'vitest';
import { CleanupPending, recover } from './decisions.ts';
import { setup } from './worker.fixtures.ts';

describe('Review cleanup', () => {
	it('alerts on failed erasure and purge after commit and retries both queues independently', async () => {
		const { stage, env, add, post, api } = await setup();
		const s = await add();
		let alerts = 0;
		env.alert = () => {
			alerts++;
		};
		const erase = stage.env.files.erasePrefix.bind(stage.env.files);
		stage.env.files.erasePrefix = () => Promise.reject(new Error());
		expect(await (await s.publish()).text()).toContain('Cleanup is pending');
		expect(await s.status()).toEqual({ state: 'published' });
		expect(stage.objects.size).toBe(3);
		stage.env.files.erasePrefix = erase;
		const owned = env.files.eraseOwned.bind(env.files);
		const purge = env.files.purge.bind(env.files);
		env.files.eraseOwned = () => Promise.reject(new Error());
		env.files.purge = () => Promise.reject(new Error());
		const id = String(api.db.prepare('SELECT id FROM hikes').get()?.id);
		expect(await (await post('/remove/' + id, 'confirm=remove')).text()).toContain(
			'Decision recorded'
		);
		expect(await s.status()).toEqual({ state: 'notShared' });
		expect(alerts).toBe(2);
		expect(stage.objects.size).toBe(0);
		expect(api.objects.size).toBe(4);
		env.files.eraseOwned = owned;
		env.files.purge = purge;
		await recover(env);
		expect(api.objects.size).toBe(0);
		expect(api.db.prepare('SELECT * FROM removals').all()).toEqual([]);
	});

	it('erases private uploads during a stalled public purge and warns at the deadline', async () => {
		const { stage, env, add, post, api } = await setup();
		const s = await add();
		const erase = stage.env.files.erasePrefix.bind(stage.env.files);
		stage.env.files.erasePrefix = () => Promise.reject(new Error());
		await s.publish();
		const id = String(api.db.prepare('SELECT id FROM hikes').get()?.id);
		env.files.purge = () => Promise.reject(new Error());
		await post('/remove/' + id, 'confirm=remove');
		expect(stage.objects.size).toBe(3);
		const blocked = Promise.withResolvers<undefined>();
		env.files.purge = () => blocked.promise;
		const erased = Promise.withResolvers<undefined>();
		stage.env.files.erasePrefix = async (prefix) => {
			await erase(prefix);
			erased.resolve(undefined);
		};
		const time = new AbortController();
		const pending = recover(env, true, time.signal);
		try {
			await erased.promise;
			expect(stage.objects.size).toBe(0);
			expect(api.db.prepare('SELECT * FROM removals').all()).toHaveLength(1);
			time.abort();
			await expect(pending).rejects.toBeInstanceOf(CleanupPending);
		} finally {
			blocked.resolve(undefined);
		}
		// Wait for the original worker to record the late purge and retire
		// its claim. A simultaneous retry would still report pending work.
		await vi.waitFor(() => expect(api.db.prepare('SELECT * FROM removals').all()).toEqual([]));
		await recover(env);
		expect(api.db.prepare('SELECT * FROM removals').all()).toEqual([]);
	});

	it('purges and erases a new hike and its contributions while an older purge stalls', async () => {
		const { env, add, post, api, stage } = await setup();
		const older = 'a'.repeat(32);
		const newer = 'b'.repeat(32);
		const id = 'web-' + newer;
		const child = 'c'.repeat(32);
		for (const generation of [older, newer, child]) {
			env.generation = () => generation;
			const item = await add(generation === child ? id : null);
			expect((await item.publish()).status).toBe(303);
		}
		const detail = (await (await api.send('hikes/' + id)).json()) as {
			photos: { items: { id: string }[] };
		};
		const photos = detail.photos.items.map((row) => 'photos/' + row.id + '/0/320');
		for (const path of photos) expect((await api.send(path)).status).toBe(200);
		expect(api.cache.size).toBe(3);
		const purge = env.files.purge.bind(env.files);
		env.files.purge = () => Promise.reject(new Error());
		expect((await post('/remove/web-' + older, 'confirm=remove')).status).toBe(503);
		const blocked = Promise.withResolvers<undefined>();
		let retrying = false;
		env.files.purge = (generation) => {
			if (generation !== older) return purge(generation);
			retrying = true;
			return blocked.promise;
		};
		const pending = post('/remove/' + id, 'confirm=remove');
		try {
			await vi.waitFor(() => {
				expect(retrying).toBe(true);
				expect(api.cache.size).toBe(0);
				expect(api.objects.size).toBe(0);
				expect(api.db.prepare('SELECT generation FROM removals').all()).toEqual([
					{ generation: older }
				]);
			});
			stage.clock.time += 61;
			for (const path of [...photos, 'hikes/' + id])
				expect((await api.send(path)).status).toBe(404);
		} finally {
			blocked.reject(new Error());
			expect((await pending).status).toBe(503);
		}
		env.files.purge = purge;
		await recover(env, true);
		expect(api.db.prepare('SELECT * FROM removals').all()).toEqual([]);
	});
});
