import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { publicRoute } from '../mirror/route.ts';
import { jpeg } from '../offline.fixtures.ts';
import { sweepWaiting } from './cleanup.ts';
import { rehearsal } from './intake.fixtures.ts';
import { intake } from './intake.ts';
import { digest, uploadID } from './keys.ts';
import { verified } from './parts.ts';

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));
const line = bytes({
	route: [
		{ latitude: 48, longitude: 10 },
		{ latitude: 48.01, longitude: 10.01 }
	],
	private: 'omit'
});
const bearer = 'a'.repeat(64);
const author = 'b'.repeat(64);
const pin = { latitude: 45, longitude: 10 };
const close: (() => void)[] = [];
afterEach(() => {
	for (const end of close.splice(0)) end();
});

async function setup() {
	const { db, objects, clock, env, issue } = await rehearsal();
	close.push(() => db.close());
	const photo = await jpeg();
	const id = await uploadID(bearer);
	const manifest = {
		kind: 'hike',
		authorName: 'Eva',
		email: 'test@example.invalid',
		day: '2024-02-29',
		title: 'Hill',
		notes: 'Easy',
		listing: null,
		routeDigest: await digest(line),
		photos: [{ rawDigest: await digest(photo), coordinate: pin }]
	};
	const endpoint = 'https://localhost/api/community/v1/uploads/' + id;
	function call(
		method = 'GET',
		path = '',
		data?: Uint8Array,
		headers: Record<string, string> = {},
		url = endpoint
	) {
		const req = new Request(url + path, {
			method,
			headers: {
				Authorization: 'Bearer ' + bearer,
				...(data ? { 'Content-Length': String(data.length) } : {}),
				...headers
			},
			...(data ? { body: new Uint8Array(data) } : {})
		});
		return intake(req, 'network', env);
	}
	const reserve = (override: object = {}, token: string = issue(), secret = author) =>
		call('PUT', '', bytes({ ...manifest, ...override }), {
			'Upload-Challenge': token,
			'Upload-Author': secret
		});
	const part = (slot: number, data: Uint8Array) => call('PUT', '/parts/' + String(slot), data);
	const finish = () => call('POST', '/finish');
	const sweep = () => sweepWaiting(env.db, env.files);
	const all = (table: string) => db.prepare('SELECT * FROM ' + table).all();
	return {
		db,
		env,
		manifest,
		objects,
		clock,
		issue,
		photo,
		id,
		endpoint,
		call,
		reserve,
		part,
		finish,
		sweep,
		all
	};
}

describe('Moderated intake', () => {
	it('resumes across lost creates without resending and queues only one notice after checking every part', async () => {
		const { env, manifest, objects, photo, id, call, reserve, part, finish, all, sweep, clock } =
			await setup();
		expect(await (await reserve()).json()).toEqual({ state: 'notShared', missing: [-1, 0] });
		expect((await reserve({ title: 'Hill 2' })).status).toBe(409);
		expect((await reserve({}, undefined, 'c'.repeat(64))).status).toBe(409);
		expect((await part(1, photo)).status).toBe(409);
		expect((await part(-1, photo)).status).toBe(409);
		expect((await finish()).status).toBe(409);
		const create = env.files.create.bind(env.files);
		env.files.create = async (key, value) => {
			await create(key, value);
			throw new Error('lost');
		};
		expect((await part(-1, line)).status).toBe(503);
		expect(all('receipts')).toHaveLength(0);
		env.files.create = create;
		expect(await (await call()).json()).toEqual({ state: 'notShared', missing: [0] });
		expect(await (await reserve()).json()).toEqual({ state: 'notShared', missing: [0] });
		expect((await part(0, photo)).status).toBe(200);
		expect((await part(0, photo)).status).toBe(200);
		expect(all('receipts')).toHaveLength(2);
		expect(objects.size).toBe(2);
		expect(new TextDecoder().decode(objects.get(id + '/-1')?.bytes)).not.toContain('omit');
		const stored = objects.get(id + '/0');
		expect(stored?.rawDigest).toBe(manifest.photos[0]?.rawDigest);
		expect(stored?.storedDigest).not.toBe(stored?.rawDigest);
		expect((await sharp(photo).metadata()).exif?.includes('sample camera')).toBe(true);
		expect((await sharp(stored?.bytes).metadata()).exif).toBeUndefined();
		expect(all('submissions')[0]?.photos).toEqual(JSON.stringify(manifest.photos));
		await expect(verified(env.files, id, 0, 'incorrect')).rejects.toThrow();
		await expect(verified(env.files, '../', 0, '')).rejects.toThrow();
		if (!stored) throw new Error();
		objects.set(id + '/0', { ...stored, bytes: photo });
		expect((await finish()).status).toBe(503);
		expect(all('notices')).toHaveLength(0);
		objects.set(id + '/0', stored);
		const queue = await Promise.all([finish(), finish(), finish()]);
		for (const result of queue) expect(await result.json()).toEqual({ state: 'waiting' });
		expect(all('notices')).toHaveLength(1);
		expect((await part(0, photo)).status).toBe(409);
		expect(await (await reserve()).json()).toEqual({ state: 'waiting' });
		clock.time += 86400;
		expect(await sweep()).toBe(0);
		expect(await (await call()).json()).toEqual({ state: 'waiting' });
		expect((await call('DELETE')).status).toBe(200);
		expect(all('notices')).toHaveLength(0);
		expect(all('submissions')).toHaveLength(0);
		expect(all('receipts')).toHaveLength(0);
		expect(objects.size).toBe(0);
		expect((await reserve()).status).toBe(409);
		expect(await (await finish()).json()).toEqual({ state: 'notShared' });
	});
	it('restores a lost object only against the existing receipt and distinguishes a failed read', async () => {
		const { env, photo, reserve, part, objects, call, id, all, finish } = await setup();
		await reserve();
		await part(-1, line);
		await part(0, photo);
		const receipts = all('receipts');
		const get = env.files.get.bind(env.files);
		env.files.get = () => Promise.reject(new Error());
		expect((await call()).status).toBe(503);
		env.files.get = get;
		objects.delete(id + '/0');
		expect(await (await call()).json()).toEqual({ state: 'notShared', missing: [0] });
		expect(await (await reserve()).json()).toEqual({ state: 'notShared', missing: [0] });
		expect((await finish()).status).toBe(409);
		const clean = env.images.jpeg.bind(env.images);
		env.images.jpeg = () => jpeg(32);
		expect((await part(0, photo)).status).toBe(503);
		expect(objects.has(id + '/0')).toBe(false);
		env.images.jpeg = clean;
		expect((await part(0, photo)).status).toBe(200);
		expect(all('receipts')).toEqual(receipts);
		expect(await (await finish()).json()).toEqual({ state: 'waiting' });
	});
	it('restores a lost route fitted before the title reserve only with its original receipt', async () => {
		const { db, reserve, part, call, objects, id, clock } = await setup();
		const raw = bytes({
			route: Array.from({ length: 104700 }, (_, i) => ({
				latitude: 11 + i / 5000,
				longitude: 10 + i / 5000,
				elevation: 5
			}))
		});
		const data = publicRoute(
			raw,
			{ title: 'Hill', sharedBy: 'Eva', date: '2024-02-29', notes: 'Easy' },
			clock.time
		).data;
		expect(data.byteLength).toBeGreaterThan(512 * 1024 - 3072);
		const routeDigest = await digest(raw);
		expect((await reserve({ routeDigest, photos: [] })).status).toBe(200);
		const storedDigest = await digest(data);
		db.prepare(
			'INSERT INTO receipts(submission_id,slot,raw_digest,stored_digest) VALUES(?, -1, ?, ?)'
		).run(id, routeDigest, storedDigest);
		expect(await (await call()).json()).toEqual({ state: 'notShared', missing: [-1] });
		expect((await part(-1, line)).status).toBe(409);
		expect((await part(-1, raw)).status).toBe(200);
		expect(objects.get(id + '/-1')?.storedDigest).toBe(storedDigest);
		expect(await (await call()).json()).toEqual({ state: 'notShared', missing: [] });
	});
	it('never accepts a missing or mismatched create proof as a receipt', async () => {
		const { env, photo, reserve, part, objects, call, id, all } = await setup();
		expect((await reserve({ day: null, notes: null, email: null })).status).toBe(200);
		env.files.create = () => Promise.resolve(false);
		expect((await part(0, photo)).status).toBe(503);
		objects.set(id + '/0', { rawDigest: 'other', storedDigest: await digest(photo), bytes: photo });
		expect((await call()).status).toBe(503);
		expect(all('receipts')).toHaveLength(0);
	});
	it('requires a separate author credential, a fresh challenge and the exact bearer on every operation', async () => {
		const { env, id, call, reserve, issue, endpoint, all, manifest } = await setup();
		const token = issue();
		expect((await reserve({}, token, bearer)).status).toBe(403);
		expect((await reserve({}, token)).status).toBe(200);
		expect((await reserve({}, token)).status).toBe(403);
		expect((await call('PUT')).status).toBe(403);
		const another = 'e'.repeat(64);
		const other = await uploadID(another);
		expect(other).not.toBe(id);
		const url = endpoint.replace(id, other);
		for (const method of ['GET', 'PUT', 'DELETE', 'POST'])
			expect(
				(await call(method, method === 'POST' ? '/finish' : '', undefined, {}, url)).status
			).toBe(403);
		expect((await call('GET', '', undefined, { Authorization: 'invalid' })).status).toBe(403);
		expect(
			(
				await call(
					'PUT',
					'',
					bytes(manifest),
					{
						Authorization: 'Bearer ' + another,
						'Upload-Author': author,
						'Upload-Challenge': issue()
					},
					url
				)
			).status
		).toBe(200);
		const submitted = all('submissions');
		expect(submitted[0]?.author_id).toEqual(submitted[1]?.author_id);
		expect(JSON.stringify(submitted)).not.toContain(author);
		expect(JSON.stringify(submitted)).not.toContain(bearer);
		await expect(uploadID('oops')).rejects.toThrow();
		await expect(env.withdraw(id, another)).rejects.toThrow();
		expect((await call('POST')).status).toBe(405);
		expect((await call('GET', '/parts/0')).status).toBe(405);
		expect((await call('GET', '?data=none')).status).toBe(404);
		for (let i = 0; i < 120; i++) await env.allow('network');
		const limited = await call();
		expect(limited.status).toBe(429);
		expect(limited.headers.get('Retry-After')).toBe('60');
	});
	it('rejects malformed or extraneous fields including unchosen pins and impossible days', async () => {
		const { manifest, reserve, all } = await setup();
		const photo = manifest.photos[0];
		for (const invalid of [
			{ authorName: ' ' },
			{ title: 'a'.repeat(129) },
			{ notes: 'a'.repeat(4097) },
			{ day: '2023-02-29' },
			{ email: 'me@example.org\nBCC: joe' },
			{ email: 'me@example.org\u0000' },
			{ routeDigest: 'x' },
			{ photos: Array.from({ length: 37 }, () => photo) },
			{ photos: [{ ...photo, coordinate: { ...pin, latitude: 91 } }] },
			{ photos: [{ ...photo, camera: 'phone' }] },
			{ points: [] },
			{ listing: 'other' },
			{ kind: 'photos' },
			{ kind: 'photos', title: null, notes: null, routeDigest: null, listing: 'osm:r/0' }
		])
			expect((await reserve(invalid)).status).toBe(422);
		expect(all('submissions')).toHaveLength(0);
		expect((await reserve({ photos: Array.from({ length: 36 }, () => photo) })).status).toBe(200);
	});
	it('allows contributions only with photos and no hike fields', async () => {
		const { reserve, photo, part, finish } = await setup();
		const fields = {
			kind: 'photos',
			listing: 'osm:r/42',
			title: null,
			notes: null,
			routeDigest: null,
			day: null,
			email: null
		};
		expect((await reserve({ ...fields, photos: [] })).status).toBe(422);
		expect((await reserve({ ...fields, listing: 'bad id' })).status).toBe(422);
		expect((await reserve(fields)).status).toBe(200);
		expect((await part(-1, line)).status).toBe(409);
		expect((await part(0, photo)).status).toBe(200);
		expect((await finish()).status).toBe(200);
	});
	it('bounds actual bytes, rejects unreadable routes and decodes each JPEG under the pixel limit', async () => {
		const { reserve, call, part, objects, all } = await setup();
		const tooWide = await jpeg(1601);
		const photos = await Promise.all(
			[line, tooWide].map(async (raw) => ({ rawDigest: await digest(raw), coordinate: null }))
		);
		const bad = bytes({ route: [pin] });
		expect((await reserve({ routeDigest: await digest(bad), photos })).status).toBe(200);
		expect((await call('PUT', '/parts/0')).status).toBe(411);
		for (const [length, status] of [
			['1', 413],
			['0', 422],
			['10000', 422],
			['16777217', 413]
		] as const)
			expect((await call('PUT', '/parts/0', line, { 'Content-Length': length })).status).toBe(
				status
			);
		expect((await part(-1, bad)).status).toBe(422);
		expect((await part(0, line)).status).toBe(422);
		expect((await part(1, tooWide)).status).toBe(422);
		expect(objects.size).toBe(0);
		expect(all('receipts')).toHaveLength(0);
	});
	it('expires exactly at 24 hours, retries erasure and sweeps a late object after the write deadline', async () => {
		const { env, objects, clock, reserve, call, part, finish, sweep, all } = await setup();
		await reserve();
		await part(-1, line);
		const late = [...objects];
		clock.time += 86399;
		expect(await sweep()).toBe(0);
		expect(all('submissions')).toHaveLength(1);
		clock.time++;
		expect((await reserve()).status).toBe(409);
		expect(await (await finish()).json()).toEqual({ state: 'notShared' });
		const erase = env.files.erasePrefix.bind(env.files);
		env.files.erasePrefix = () => Promise.reject(new Error());
		expect(await sweep()).toBe(1);
		expect(all('decisions')[0]?.action).toBe('expire');
		expect(all('submissions')).toHaveLength(0);
		expect(all('receipts')).toHaveLength(0);
		expect((await reserve()).status).toBe(409);
		env.files.erasePrefix = erase;
		expect(await sweep()).toBe(0);
		expect(objects.size).toBe(0);
		for (const [key, value] of late) objects.set(key, value);
		clock.time += 60;
		expect(await sweep()).toBe(0);
		expect(objects.size).toBe(0);
		expect(all('waiting_removals')).toHaveLength(0);
		expect(await (await call()).json()).toEqual({ state: 'notShared' });
	});
	it('closes an unknown ID before a delayed reserve and hides a refusal behind the same state', async () => {
		const first = await setup();
		expect((await first.call('DELETE')).status).toBe(200);
		expect((await first.reserve()).status).toBe(409);
		const second = await setup();
		second.db
			.prepare("INSERT INTO decisions VALUES (?,'decline','reviewer',unixepoch())")
			.run(second.id);
		expect(await (await second.call()).json()).toEqual(await (await first.call()).json());
		expect((await second.reserve()).status).toBe(409);
	});
	it('refuses late writes and never acknowledges an unavailable withdrawal', async () => {
		const { env, call, reserve, clock, part, photo } = await setup();
		expect((await reserve()).status).toBe(200);
		env.images.jpeg = () => {
			clock.time += 86400;
			return Promise.resolve(photo);
		};
		expect((await part(0, photo)).status).toBe(410);
		expect((await call('DELETE')).status).toBe(200);
		expect((await call('DELETE')).status).toBe(200);
		expect((await reserve()).status).toBe(409);
		env.withdraw = () => Promise.reject(new Error());
		expect((await call('DELETE')).status).toBe(503);
	});
	it('reveals only the three hiker states and forwards a live withdrawal privately', async () => {
		const { db, id, call, env } = await setup();
		const decide = db.prepare('INSERT INTO decisions VALUES (?,?,?,unixepoch())');
		decide.run(id, 'publish', 'reviewer');
		expect(await (await call()).json()).toEqual({ state: 'published' });
		expect((await call('DELETE')).status).toBe(503);
		env.withdraw = async (submission, key) => {
			expect(submission).toBe(id);
			expect(await uploadID(key)).toBe(id);
			decide.run(id, 'withdraw', 'author');
		};
		const response = await call('DELETE');
		expect(response.headers.get('Cache-Control')).toContain('no-store');
		expect(await response.json()).toEqual({ state: 'notShared' });
		expect(await (await call()).json()).toEqual({ state: 'notShared' });
	});
});
