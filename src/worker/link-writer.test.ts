import { describe, expect, it } from 'vitest';
import { WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { MAXIMUM_DOCUMENT_BYTES } from '#lib/hikes/share-document.ts';
import { writeLink } from './link-writer.ts';
import { CountingLimiter, LINK_ID, LINK_KEY, MemoryBucket, sha256 } from './worker.fixtures.ts';

function writer(limiter = new CountingLimiter()) {
	return { links: new MemoryBucket(), limiter, digest: sha256 };
}

interface Asked {
	readonly key?: string;
	readonly body?: string;
	readonly length?: number | null;
	readonly address?: string;
}

function put({ key = LINK_KEY, body = WALK_TEXT, length, address }: Asked = {}): Request {
	const headers = new Headers({ authorization: `Bearer ${key}` });
	const bytes = length === undefined ? new TextEncoder().encode(body).byteLength : length;
	if (bytes !== null) headers.set('content-length', String(bytes));
	if (address !== undefined) headers.set('cf-connecting-ip', address);
	return new Request(`https://openhikes.app/api/hikes/${LINK_ID}`, {
		method: 'PUT',
		headers,
		body
	});
}

function stop({ key = LINK_KEY, address = '203.0.113.7' }: Asked = {}): Request {
	return new Request(`https://openhikes.app/api/hikes/${LINK_ID}`, {
		method: 'DELETE',
		headers: { authorization: `Bearer ${key}`, 'cf-connecting-ip': address }
	});
}

/** 1e20 as JSON writes it, which takes 17 bytes more than it can be sent in. */
const LONG_NUMBER = '100000000000000000000';

/** A document of exactly `bytes` as JSON writes it, filled out with the notes of its places. */
function documentOf(bytes: number): string {
	const walk = JSON.parse(WALK_TEXT) as { figures: object };
	const figures = { ...walk.figures, distanceMeters: Number(LONG_NUMBER) };
	const place = { latitude: 47.7, longitude: 12.8, name: 'Hut', kind: 'shelter' };
	const written = (notes: readonly string[]) =>
		JSON.stringify({ ...walk, figures, places: notes.map((note) => ({ ...place, note })) });
	const notes = Array.from({ length: 480 }, () => 'n');
	const missing = bytes - written(notes).length;
	const each = Math.floor(missing / notes.length);
	return written(
		notes.map((note, index) => note + 'n'.repeat(each + (index < missing % notes.length ? 1 : 0)))
	);
}

describe('writeLink', () => {
	it.each([
		['PUT', 10],
		['DELETE', 60]
	] as const)(
		'charges the same network budget for a same-origin browser %s',
		async (method, limit) => {
			const worker = writer(new CountingLimiter(60));
			const request = () => {
				const next = method === 'PUT' ? put({ address: '203.0.113.7' }) : stop();
				next.headers.set('origin', 'https://openhikes.app');
				next.headers.set('sec-fetch-site', 'same-origin');
				return next;
			};
			for (let i = 0; i < limit; i++)
				expect((await writeLink(LINK_ID, request(), worker)).status).toBeLessThan(300);
			expect(await writeLink(LINK_ID, request(), worker)).toEqual({
				status: 429,
				problem: 'tooMany',
				retryAfterSeconds: 60
			});
		}
	);
	it('saves the document as it was checked, and nothing else the request carried', async () => {
		const worker = writer();
		const body = JSON.stringify({ phone: 'mine', ...(JSON.parse(WALK_TEXT) as object) });

		expect(await writeLink(LINK_ID, put({ body }), worker)).toEqual({ status: 201 });

		const saved = worker.links.objects.get(LINK_ID) ?? '';
		expect(JSON.parse(saved)).toMatchObject({ format: 'openhikes.share', title: 'Thumsee Loop' });
		expect(saved).not.toContain('phone');
	});

	it('answers a save sent again as saved', async () => {
		const worker = writer();
		await writeLink(LINK_ID, put(), worker);

		expect(await writeLink(LINK_ID, put(), worker)).toEqual({ status: 200 });
	});

	it('refuses another hike under a link that has one', async () => {
		const worker = writer();
		await writeLink(LINK_ID, put(), worker);
		const body = WALK_TEXT.replace('Thumsee Loop', 'Another Loop');

		expect(await writeLink(LINK_ID, put({ body }), worker)).toEqual({
			status: 409,
			problem: 'taken'
		});
	});

	it('stops a link for good', async () => {
		const worker = writer();
		await writeLink(LINK_ID, put(), worker);

		expect(await writeLink(LINK_ID, stop(), worker)).toEqual({ status: 204 });
		expect(await writeLink(LINK_ID, stop(), worker)).toEqual({ status: 204 });
		expect(await writeLink(LINK_ID, put(), worker)).toEqual({ status: 410, problem: 'stopped' });
	});

	it.each([
		['a key that opens another link', 'f'.repeat(64)],
		['no key', '']
	])('lets nobody save or stop a link with %s', async (_, key) => {
		const worker = writer();
		await writeLink(LINK_ID, put(), worker);
		const forbidden = { status: 403, problem: 'forbidden' };

		expect(await writeLink(LINK_ID, put({ key }), worker)).toEqual(forbidden);
		expect(await writeLink(LINK_ID, stop({ key }), worker)).toEqual(forbidden);
		expect(worker.links.objects.get(LINK_ID)).not.toBe('');
	});

	it.each<[string, Asked, number, string]>([
		['a body of no stated length', { length: null }, 411, 'lengthRequired'],
		['a body longer than a document', { length: MAXIMUM_DOCUMENT_BYTES + 1 }, 413, 'tooLarge'],
		['a body that is no document', { body: '{"format":"other"}' }, 422, 'unreadable']
	])('refuses %s, and saves nothing', async (_, asked, status, problem) => {
		const worker = writer();

		expect(await writeLink(LINK_ID, put(asked), worker)).toEqual({ status, problem });
		expect(worker.links.objects.size).toBe(0);
	});

	it('refuses a document that is one byte too long once written again', async () => {
		const worker = writer();
		const written = documentOf(MAXIMUM_DOCUMENT_BYTES + 1);
		const body = written.replace(LONG_NUMBER, '1e20');

		expect(body.length).toBeLessThan(MAXIMUM_DOCUMENT_BYTES);
		expect(await writeLink(LINK_ID, put({ body }), worker)).toEqual({
			status: 413,
			problem: 'tooLarge'
		});
		expect(worker.links.objects.size).toBe(0);
	});

	it('saves a document exactly as long as one may be', async () => {
		const body = documentOf(MAXIMUM_DOCUMENT_BYTES);

		expect(await writeLink(LINK_ID, put({ body }), writer())).toEqual({ status: 201 });
	});

	it('counts what a network writes, a save more than a stop', async () => {
		const worker = writer();

		await writeLink(LINK_ID, put({ address: '203.0.113.7' }), worker);
		await writeLink(LINK_ID, stop({ address: '203.0.113.7' }), worker);

		expect(worker.limiter.taken).toEqual(new Map([['203.0.113.7', 7]]));
	});

	it.each([
		['2001:db8:1:2:3:4:5:6', '2001:db8:1:2'],
		['2001:db8:1:2::9', '2001:db8:1:2'],
		['2001:db8::9', '2001:db8:0:0'],
		['::1', '0:0:0:0']
	])('counts the IPv6 address %s as its network', async (address, network) => {
		const worker = writer();

		await writeLink(LINK_ID, stop({ address }), worker);

		expect([...worker.limiter.taken.keys()]).toEqual([network]);
	});

	it('refuses a network that has written enough, and says when to try again', async () => {
		const worker = writer(new CountingLimiter(6));
		await writeLink(LINK_ID, put({ address: '203.0.113.7' }), worker);

		expect(await writeLink(LINK_ID, stop(), worker)).toEqual({
			status: 429,
			problem: 'tooMany',
			retryAfterSeconds: 60
		});
		expect(worker.links.objects.get(LINK_ID)).not.toBe('');
	});

	it('says to try again while the bucket is out of reach', async () => {
		const worker = writer();
		worker.links.isOutOfReach = true;
		const unavailable = { status: 503, problem: 'unavailable', retryAfterSeconds: 30 };

		expect(await writeLink(LINK_ID, put(), worker)).toEqual(unavailable);
		expect(await writeLink(LINK_ID, stop(), worker)).toEqual(unavailable);
	});
});
