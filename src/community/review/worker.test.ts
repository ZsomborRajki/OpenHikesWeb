import { scheduled } from '../mirror/schedule.ts';
import { afterEach, describe, it, expect } from 'vitest';
import { sweep } from '../mirror/files.ts';
import { reader } from '../reader/reader.fixtures.ts';
import { CleanupPending, recover, withdraw } from './decisions.ts';
import { demo, submit } from './review.fixtures.ts';
import { plot } from './plot.ts';
import { digest } from '../intake/keys.ts';
import { publicRoute } from '../mirror/route.ts';
import { upload, line } from './upload.ts';
import { review } from './worker.ts';

const origin = 'https://review.invalid';
const close: (() => void)[] = [];
afterEach(() => {
	for (const end of close.splice(0)) end();
});

async function setup() {
	const local = await demo(origin);
	close.push(() => {
		local.close();
	});
	const { env, stage } = local;
	env.alert = () => undefined;
	const api = await reader(false);
	env.db = api.env.db;
	env.files = api.env.files;
	api.db.function('unixepoch', () => stage.clock.time);
	api.edge.now = () => stage.clock.time;
	api.env.now = () => stage.clock.time;
	const get = (path: string) => local.handle(new Request(origin + path));
	async function post(path: string, body = '', sub = 'first', from = origin) {
		return review(
			new Request(origin + path, {
				method: 'POST',
				headers: {
					Origin: from,
					'Content-Type': 'application/x-www-form-urlencoded',
					'Content-Length': String(body.length),
					'Cf-Access-Jwt-Assertion': await local.sign({ sub })
				},
				...(body ? { body } : {})
			}),
			env
		);
	}
	async function add(listing: string | null = null) {
		const s = await submit(stage, listing);
		const { proof } = await upload(env, s.id);
		const data = 'proof=' + proof + '&photo=1' + (listing ? '' : '&title=New+ridge');
		const publish = (sub = 'first') => post(s.path + '/publish', data, sub);
		const decline = () => post(s.path + '/decline', 'proof=' + proof);
		const status = async (method = 'GET'): Promise<unknown> => (await s.call(method)).json();
		return { ...s, proof, data, publish, decline, status };
	}
	return { ...local, api, get, post, add };
}

describe('Private review', () => {
	it('authenticates every request including scripts, stylesheets and unlisted photos', async () => {
		const { env, get, add, handle } = await setup();
		const s = await add();
		const picture = '/photo/' + s.id + '/0/' + s.proof;
		for (const path of [
			'/',
			'/published',
			'/review.css',
			'/tokens.css',
			'/history.js',
			s.path,
			picture
		]) {
			const refused = await review(
				new Request(origin + path, {
					headers: { 'Cf-Access-Authenticated-User-Email': 'test@example.invalid' }
				}),
				env
			);
			expect(refused.status).toBe(403);
			expect(await refused.text()).toBe('');
			const ok = await get(path);
			expect(ok.status).toBe(200);
			expect(ok.headers.get('Cache-Control')).toContain('no-store');
			expect(ok.headers.get('Content-Security-Policy')).toContain("worker-src 'none'");
		}
		expect((await get(picture.replace('/0/', '/35/'))).status).toBe(404);
		expect((await get(picture.replace(s.proof, 'f'.repeat(64)))).status).toBe(409);
		expect((await get('/withdraw')).status).toBe(404);
		expect((await handle(new Request('https://other.invalid'))).status).toBe(403);
		expect((await handle(new Request(origin, { method: 'PUT' }))).status).toBe(405);
		const html = await (await get(s.path)).text();
		expect(html).toContain('Gate &lt;closed&gt; &amp; quiet');
		expect(html).not.toContain('local@example.invalid');
	});

	it('refuses cross-origin writes, forged fields and stale forms before taking the notice', async () => {
		const { post, add, handle, stage } = await setup();
		const s = await add();
		const path = s.path + '/publish';
		expect((await post(path, s.data, 'first', 'https://other.invalid')).status).toBe(403);
		expect(
			(await handle(new Request(origin + path, { method: 'POST', headers: { Origin: origin } })))
				.status
		).toBe(400);
		expect((await post('/withdraw')).status).toBe(404);
		expect((await post(path, 'proof=wrong')).status).toBe(409);
		for (const extra of [
			'notes=edited',
			'route=changed',
			'title=again',
			'photo=2',
			'photo=1',
			'photo=-1'
		])
			expect((await post(path, s.data + '&' + extra)).status).toBe(400);
		expect(stage.db.prepare('SELECT claimed_by FROM notices').get()).toEqual({ claimed_by: null });
		expect((await s.decline()).status).toBe(303);
		expect(await s.status()).toEqual({ state: 'notShared' });
		expect(stage.objects.size).toBe(0);
	});

	it('publishes the corrected document and only selected photos, then removes a warmed hike and children immediately', async () => {
		const { get, post, add, stage, api } = await setup();
		const hike = await add();
		expect((await hike.publish()).status).toBe(303);
		expect(await hike.status()).toEqual({ state: 'published' });
		const id = String(api.db.prepare('SELECT id FROM hikes').get()?.id);
		const child = await add(id);
		expect((await child.publish('second')).status).toBe(303);
		const detail = (await (await api.send('hikes/' + id)).json()) as {
			photos: { items: { id: string }[] };
		};
		expect(detail).toMatchObject({
			listing: { title: 'New ridge', photoCount: 1 },
			document: { title: 'New ridge', notes: 'Gate <closed> & quiet', places: [{ name: 'Spring' }] }
		});
		expect(detail.photos.items).toHaveLength(2);
		const paths = detail.photos.items.map((set) => 'photos/' + set.id + '/0/320');
		for (const path of paths) expect((await api.send(path)).status).toBe(200);
		expect(api.cache.size).toBe(3);
		expect(stage.objects.size).toBe(0);
		expect(stage.db.prepare('SELECT * FROM submissions').all()).toEqual([]);
		expect(await (await get('/published')).text()).toContain('New ridge');
		expect((await post('/remove/' + id, 'unconfirmed')).status).toBe(400);
		expect((await post('/remove/' + id, 'confirm=remove', 'second')).status).toBe(303);
		expect((await post('/remove/' + id, 'confirm=remove')).status).toBe(409);
		expect(api.cache.size).toBe(0);
		expect(api.objects.size).toBe(0);
		for (const path of [...paths, 'hikes/' + id]) expect((await api.send(path)).status).toBe(404);
		for (const item of [hike, child]) {
			expect(await item.status()).toEqual({ state: 'notShared' });
			expect(
				stage.db
					.prepare("SELECT * FROM decisions WHERE submission_id=? AND action='remove'")
					.get(item.id)
			).toEqual({
				action: 'remove',
				actor: 'reviewer/second',
				submission_id: item.id,
				decided_at: stage.clock.time
			});
		}
	});

	it('allows one winner across two reviewers and checks ownership again for live withdrawal', async () => {
		const { stage, api, add, env } = await setup();
		const s = await add();
		const replies = await Promise.all([s.publish(), s.publish('second')]);
		expect(replies.map((r) => r.status).sort()).toEqual([303, 409]);
		expect(stage.db.prepare('SELECT * FROM decisions').all()).toHaveLength(1);
		await expect(withdraw(env, s.id, '1'.repeat(64))).rejects.toThrow();
		expect(await s.status()).toEqual({ state: 'published' });
		expect(await s.status('DELETE')).toEqual({ state: 'notShared' });
		expect(await s.status('DELETE')).toEqual({ state: 'notShared' });
		expect(api.objects.size).toBe(0);
	});

	it('fences a writer across withdrawal even while variants are being prepared', async () => {
		const { env, add, api, stage } = await setup();
		const s = await add('osm:r/42');
		const jpeg = env.images.jpeg.bind(env.images);
		const paused = Promise.withResolvers<undefined>();
		const resume = Promise.withResolvers<undefined>();
		env.images.jpeg = async (bytes, width) => {
			paused.resolve(undefined);
			await resume.promise;
			return jpeg(bytes, width);
		};
		const pending = s.publish();
		await paused.promise;
		expect((await s.decline()).status).toBe(409);
		expect(await s.status('DELETE')).toEqual({ state: 'notShared' });
		resume.resolve(undefined);
		expect((await pending).status).toBe(409);
		expect(api.db.prepare('SELECT * FROM contributions').all()).toEqual([]);
		stage.clock.time += 360;
		await sweep(env);
		expect(api.objects.size).toBe(0);
	});

	it('refuses corrupt receipt bytes, then permits a fresh claim only after the staging deadline', async () => {
		const { env, stage, add, api } = await setup();
		const s = await add('osm:r/42');
		const part = stage.objects.get(s.id + '/1');
		if (!part) throw new Error();
		const bytes = part.bytes;
		part.bytes = new Uint8Array();
		expect((await s.publish()).status).toBe(424);
		part.bytes = bytes;
		const create = env.files.create.bind(env.files);
		env.files.create = async (key, data, nonce) => {
			await create(key, data, nonce);
			throw new Error();
		};
		expect((await s.publish()).status).toBe(503);
		expect(api.objects.size).toBe(1);
		env.files.create = create;
		stage.clock.time += 359;
		expect((await s.publish()).status).toBe(409);
		stage.clock.time++;
		await sweep(env);
		expect((await s.publish('second')).status).toBe(303);
		expect(api.db.prepare('SELECT osm_relation FROM contributions').get()).toEqual({
			osm_relation: 42
		});
	});

	it('recovers a committed publication when WAITING lost the decision receipt', async () => {
		const { stage, env, add, api } = await setup();
		const s = await add();
		stage.db.exec(
			"CREATE TRIGGER stop BEFORE INSERT ON decisions BEGIN SELECT raise(ABORT,'offline'); END"
		);
		expect((await s.publish()).status).toBe(503);
		expect(await s.status()).toEqual({ state: 'waiting' });
		stage.db.exec('DROP TRIGGER stop');
		stage.clock.time += 360;
		expect((await s.decline()).status).toBe(409);
		await recover(env);
		expect(await s.status()).toEqual({ state: 'published' });
		expect(api.db.prepare('SELECT id FROM hikes').all()).toHaveLength(1);
		expect(stage.db.prepare('SELECT actor,action FROM decisions').all()).toEqual([
			{ actor: 'reviewer/first', action: 'publish' }
		]);
	});

	it('orders both kinds together, publishes a subset in original order and clears an empty queue', async () => {
		const { stage, add, get, post, api } = await setup();
		const contributions = await add('osm:r/42');
		stage.clock.time++;
		const hike = await add();
		const queue = await (await get('/')).text();
		expect(queue.indexOf(contributions.path)).toBeGreaterThan(0);
		expect(queue.indexOf(hike.path)).toBeGreaterThan(queue.indexOf(contributions.path));
		expect(await (await get(contributions.path)).text()).not.toContain('name="title"');
		const path = contributions.path + '/publish';
		expect((await post(path, 'proof=' + contributions.proof)).status).toBe(400);
		expect((await post(path, contributions.data + '&title=Changed')).status).toBe(400);
		expect((await post(path, contributions.data + '&photo=0')).status).toBe(303);
		expect(await (await api.post('photos', { listing: 'osm:r/42' })).json()).toMatchObject({
			items: [{ photos: [{ coordinate: null }, { coordinate: { latitude: 45, longitude: 10 } }] }]
		});
		expect((await hike.decline()).status).toBe(303);
		expect(await (await get('/')).text()).toContain('No uploads');
	});

	it('refuses duplicate public generations and a missing parent without admitting any files to readers', async () => {
		const { env, api, add, stage } = await setup();
		const first = await add();
		const second = await add();
		env.generation = () => '1'.repeat(32);
		expect((await first.publish()).status).toBe(303);
		expect((await second.publish()).status).toBe(503);
		expect(api.objects.size).toBe(4);
		env.generation = () => '2'.repeat(32);
		const orphan = await add('missing');
		expect((await orphan.publish()).status).toBe(409);
		expect(api.db.prepare('SELECT * FROM contributions').all()).toEqual([]);
		stage.clock.time += 360;
		await sweep(env);
		expect(api.objects.size).toBe(4);
	});

	it('prevents a web decision from managing CloudKit and reconciles removal of a web child by the mirror', async () => {
		const { api, env, add, post, stage } = await setup();
		await scheduled(api.env);
		const child = await add('old');
		expect((await child.publish()).status).toBe(303);
		expect((await post('/remove/old', 'confirm=remove')).status).toBe(404);
		api.records.delete('old');
		stage.clock.time += 300;
		await scheduled(api.env);
		await recover(env);
		expect(await child.status()).toEqual({ state: 'notShared' });
		expect(api.db.prepare("SELECT * FROM contributions WHERE source='web'").all()).toEqual([]);
	});
	it('requires every receipt including a missing unchecked slot before claiming', async () => {
		const { stage, add, get, post, api } = await setup();
		const s = await add();
		stage.objects.delete(s.id + '/1');
		expect((await get('/photo/' + s.id + '/1/' + s.proof)).status).toBe(503);
		const r = await post(s.path + '/publish', s.data.replace('photo=1', 'photo=0'));
		expect(r.status).toBe(424);
		expect(await r.text()).toContain('missing or damaged');
		expect(stage.db.prepare('SELECT claimed_by FROM notices').get()).toEqual({ claimed_by: null });
		expect(api.objects.size).toBe(0);
	});

	it('fences private reads in flight and pending receipts across an interrupted decline', async () => {
		const { stage, env, add, get } = await setup();
		const s = await add();
		stage.db.exec(
			"CREATE TRIGGER stop BEFORE INSERT ON decisions BEGIN SELECT raise(ABORT,'offline'); END"
		);
		const read = env.waiting.files.get.bind(env.waiting.files);
		const barrier = Promise.withResolvers<undefined>();
		const release = Promise.withResolvers<undefined>();
		env.waiting.files.get = async (key) => {
			const part = await read(key);
			barrier.resolve(undefined);
			await release.promise;
			return part;
		};
		const pending = get('/photo/' + s.id + '/0/' + s.proof);
		await barrier.promise;
		const answer = await s.decline();
		expect(await answer.text()).toContain('Decision recorded');
		release.resolve(undefined);
		expect((await pending).status).toBe(409);
		expect((await get(s.path)).status).toBe(409);
		expect(await (await get('/')).text()).not.toContain(s.id);
	});

	it('closes detail and excluded photos even when the publication commit lost its reply', async () => {
		const { stage, env, add, get, api } = await setup();
		const s = await add();
		const prepare = env.db.prepare.bind(env.db);
		env.db.prepare = (sql) => {
			const statement = prepare(sql);
			if (sql.startsWith('INSERT INTO hikes(')) {
				const all = statement.all.bind(statement);
				statement.all = async () => {
					await all();
					throw new Error('lost');
				};
			}
			return statement;
		};
		expect((await s.publish()).status).toBe(503);
		expect(stage.objects.size).toBe(3);
		expect(api.objects.size).toBe(4);
		expect((await get(s.path)).status).toBe(409);
		expect((await get('/photo/' + s.id + '/0/' + s.proof)).status).toBe(409);
		expect(await (await get('/')).text()).not.toContain(s.id);
		expect((await s.publish('second')).status).toBe(409);
		await recover(env);
		expect(await s.status()).toEqual({ state: 'published' });
	});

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
		await recover(env);
		expect(api.db.prepare('SELECT * FROM removals').all()).toEqual([]);
	});
	it('reserves room for a maximum title and refuses an oversized legacy correction before claim', async () => {
		const { stage, env, post, api } = await setup();
		const bytes = Buffer.from(
			JSON.stringify({
				route: Array.from({ length: 104700 }, (_, i) => ({
					latitude: 11 + i / 5000,
					elevation: 5,
					longitude: 10 + i / 5000
				}))
			})
		);
		const title = '🌲'.repeat(128);
		const data = (proof: string) => new URLSearchParams({ proof, title }).toString();
		const s = await submit(stage, null, 0, bytes);
		const uploadDraft = await upload(env, s.id);
		const original = JSON.parse(new TextDecoder().decode(await uploadDraft.read(-1))) as Record<
			string,
			unknown
		>;
		expect((await post(s.path + '/publish', data(uploadDraft.proof))).status).toBe(303);
		expect(JSON.parse(new TextDecoder().decode(api.objects.values().next().value))).toEqual({
			...original,
			title
		});
		const legacy = await submit(stage, null, 0);
		const route = publicRoute(
			bytes,
			{ title: 'Ridge walk', notes: 'Gate <closed> & quiet', date: '0001-01-01', sharedBy: 'Eva' },
			stage.clock.time
		).data;
		const stored = await digest(route);
		const part = stage.objects.get(legacy.id + '/-1');
		if (!part) throw new Error();
		stage.objects.set(legacy.id + '/-1', { ...part, bytes: route, storedDigest: stored });
		stage.db.exec('DROP TRIGGER immutable_receipt');
		stage.db
			.prepare('UPDATE receipts SET stored_digest=? WHERE submission_id=?')
			.run(stored, legacy.id);
		const draft = await upload(env, legacy.id);
		expect((await post(legacy.path + '/publish', data(draft.proof))).status).toBe(400);
		expect(stage.db.prepare('SELECT claimed_by FROM notices').get()).toEqual({ claimed_by: null });
	});

	it('shows labeled pins and preserves the profile pause after an initial fix without heights', async () => {
		const { env, add, get } = await setup();
		const s = await add();
		const parsed = await line(await upload(env, s.id));
		if (!parsed) throw new Error();
		const route = [
			{ latitude: 45, longitude: 10 },
			...Array.from({ length: 4 }, (_, i) => ({
				latitude: 45 + i / 100,
				longitude: 10,
				elevation: 100 + i,
				startsSegment: i === 2
			}))
		];
		const profile = plot({ ...parsed.hike, route }, []).split('Elevation by distance')[1];
		expect(profile?.match(/[ML]/g)).toEqual(['M', 'L', 'M', 'L']);
		const page = await (await get(s.path)).text();
		expect(page).toContain('Start, P1, F2');
		expect(page).toContain('Finish');
		const photos = await add('osm:r/42');
		expect(await (await get(photos.path)).text()).toContain('Photo map');
	});
});
