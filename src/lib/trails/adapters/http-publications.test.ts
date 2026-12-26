import { describe, it, expect } from 'vitest';
import { httpPublications } from './http-publications.ts';
import { sample } from '../published/publication.fixtures.ts';

const signal = new AbortController().signal;
const query = { title: 'Hill' };
const allow = () => true;
describe('reading publications', () => {
	it('continues past blocked authors in server order with opaque cursors and no credentials', async () => {
		const bodies: string[] = [];
		const reader = httpPublications((path, options) => {
			expect(path).toBe('/api/community/v1/search');
			expect(options).toMatchObject({
				method: 'POST',
				cache: 'no-store',
				credentials: 'omit',
				referrerPolicy: 'no-referrer',
				redirect: 'error'
			});
			if (typeof options.body !== 'string') throw new Error('Missing body');
			bodies.push(options.body);
			const items =
				bodies.length === 1
					? [sample.listing]
					: ['z', 'a'].map((id) => ({ ...sample.listing, id }));
			return Promise.resolve(Response.json({ items, next: 'cursor' }));
		});
		const rows = await reader.find(query, 2, (row) => row.id !== 'old', signal);
		expect(rows.items.map((row) => row.id)).toEqual(['z', 'a']);
		expect(bodies).toEqual([
			'{"title":"Hill","limit":2}',
			'{"title":"Hill","limit":2,"cursor":"cursor"}'
		]);
		expect((await reader.find(query, 3, allow, signal)).partial).toBe(true);
	});
	it('uses the original photo index, a fixed origin and a single encoded segment for a hike', async () => {
		const reader = httpPublications((path) => {
			if (path.endsWith('/photos')) return Promise.resolve(Response.json(sample.photos));
			if (path.endsWith('/hikes/a%2Fb'))
				return Promise.resolve(
					Response.json({ ...sample, listing: { ...sample.listing, id: 'a/b' } })
				);
			expect(path).toBe('/api/community/v1/photos/set/2/320');
			return Promise.resolve(new Response('photo', { headers: { 'content-type': 'image/jpeg' } }));
		});
		expect((await reader.detail('a/b', signal))?.hike.notes).toBe('Note');
		expect((await reader.more('old', 'cursor', signal)).items.map((item) => item.takenOn)).toEqual([
			null,
			'2027-01-15'
		]);
		expect(await (await reader.photo('set', 2, signal)).text()).toBe('photo');
	});
	it.each([503, 200])(
		'retains the first page when a continuation fails with status %i',
		async (status) => {
			let count = 0;
			const reader = httpPublications(() =>
				Promise.resolve(
					count++ === 0
						? Response.json({ items: [sample.listing], next: 'next' })
						: Response.json({}, { status })
				)
			);
			expect(await reader.find(query, 5, allow, signal)).toEqual({
				items: [sample.listing],
				partial: true
			});
			await expect(reader.find(query, 5, allow, signal)).rejects.toThrow();
		}
	);
	it('propagates cancellation on the second page', async () => {
		const controller = new AbortController();
		let count = 0;
		const reader = httpPublications(() => {
			if (count++ === 0)
				return Promise.resolve(Response.json({ items: [sample.listing], next: 'next' }));
			controller.abort();
			return Promise.resolve(Response.json({}, { status: 503 }));
		});
		await expect(reader.find(query, 5, allow, controller.signal)).rejects.toMatchObject({
			name: 'AbortError'
		});
	});
	it('distinguishes withdrawal from failure and refuses a non-JPEG', async () => {
		const reader = httpPublications(() => Promise.resolve(new Response(null, { status: 404 })));
		expect(await reader.detail('old', signal)).toBeNull();
		await expect(reader.lines(['old'], signal)).rejects.toThrow();
		await expect(reader.photo('set', 0, signal)).rejects.toThrow();
		const failed = httpPublications(() => Promise.resolve(new Response(null, { status: 503 })));
		await expect(failed.detail('old', signal)).rejects.toThrow();
		const html = httpPublications(() => Promise.resolve(new Response('<script>')));
		await expect(html.photo('set', 0, signal)).rejects.toThrow();
	});
});
