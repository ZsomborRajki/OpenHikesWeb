import { describe, it, expect } from 'vitest';
import { photoSquare } from '#lib/general/photo-square.ts';
import { route } from './router.ts';
import { attributes, file, pages, post, start, thumb, worker } from './wikimedia.fixtures.ts';
import { CountingLimiter } from './worker.fixtures.ts';
import { photoFile } from './photo-ticket.ts';

const square = photoSquare({ latitude: 47.71, longitude: 12.87 });
const query = () => post('photos', { square });
const hit = { pageid: 1, lat: 47.72, lon: 12.88 };
const found = { query: { geosearch: [hit] } };
const jpeg = new Uint8Array([255, 216, 255, 1, 255, 217]);
const image = (bytes = jpeg) =>
	new Response(bytes, {
		headers: { 'content-type': 'image/jpeg', 'last-modified': 'Thu, 03 Dec 2026 10:00:00 GMT' }
	});
const read = (path: string, method = 'GET') =>
	new Request('https://openhikes.app' + path, { method });

async function paths(page = file()) {
	const { runtime } = worker(found, pages(page));
	const answer = await route(query(), runtime);
	const { photos } = (await answer.json()) as { photos: { thumbnail: string; image: string }[] };
	return { small: photos[0]?.thumbnail ?? '', large: photos[0]?.image ?? '' };
}

describe('Commons photographs', () => {
	it('asks once per square and returns a plain credit, a page, and only first-party images', async () => {
		const provider =
			thumb.replace('upload.', 'thumb.') +
			'?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail';
		const { runtime, asked, stored } = worker(
			found,
			pages(
				file(
					{ ...attributes, LicenseUrl: 'https://creativecommons.org/licenses/by/4.0' },
					{ thumburl: provider }
				)
			),
			image(),
			pages(file(attributes, { thumburl: provider }))
		);
		const response = await route(query(), runtime);
		expect(response.headers.get('cache-control')).toBe('no-store');
		const result = (await response.json()) as { photos: { thumbnail: string; image: string }[] };
		expect(result).toMatchObject({
			photos: [
				{
					id: 1,
					title: 'Blue lake.jpg',
					latitude: 47.72,
					longitude: 12.88,
					author: 'François & Jo',
					license: 'CC BY 4.0',
					licenseURL: 'https://creativecommons.org/licenses/by/4.0/',
					page: 'https://commons.wikimedia.org/wiki/File:Blue_lake.jpg'
				}
			]
		});
		expect(result.photos[0]?.thumbnail).toMatch(/^\/api\/photos\/[^/]+\/250$/);
		expect(result.photos[0]?.image).toMatch(/^\/api\/photos\/[^/]+\/960$/);
		expect(await (await route(query(), runtime)).json()).toEqual(result);
		expect(asked).toHaveLength(2);
		expect(asked[0]?.url).toContain('gscoord=47.725%7C12.875');
		expect(asked[1]?.url).toContain('pageids=1');
		expect([...stored.keys()][0]).toMatch(
			/^https:\/\/photos-v2-cache\.openhikes\.app\/[a-f0-9]{64}$/
		);
		expect((await route(read(result.photos[0]?.thumbnail ?? ''), runtime)).status).toBe(200);
		expect(asked[2]?.url).toBe(thumb.replace('upload.', 'thumb.').replace('960px', '250px'));
		for (const request of asked) {
			expect(request.redirect).toBe('manual');
			expect(request.headers.get('user-agent')).toContain('https://openhikes.app/support/');
			expect(request.headers.get('cf-connecting-ip')).toBe('0.0.0.0');
			expect(request.headers.has('cookie')).toBe(false);
			expect(request.headers.has('referer')).toBe(false);
		}
	});

	it('reads each credit entity once, leaving the author’s literal entity names intact', async () => {
		const Artist =
			'Fran&#xE7;ois &amp; Jo &amp;quot; &#38;nbsp; &quot;C&quot; &apos;D&apos;&nbsp;E';
		const { runtime } = worker(found, pages(file({ ...attributes, Artist })));
		expect(await (await route(query(), runtime)).json()).toMatchObject({
			photos: [{ author: `François & Jo &quot; &nbsp; "C" 'D' E` }]
		});
	});

	it('spreads at most 50 candidates before reading their credits', async () => {
		const cluster = Array.from({ length: 100 }, (_, i) => ({ ...hit, pageid: i + 1 }));
		const { runtime, asked } = worker(
			{
				query: {
					geosearch: [
						...cluster,
						{ ...hit, pageid: 101, lat: 47.743 },
						{ ...hit, pageid: 102, lat: 0 }
					]
				}
			},
			pages(
				...[...cluster.slice(0, 49), { pageid: 101 }].map(({ pageid }) => ({
					pageid,
					missing: true
				}))
			)
		);
		expect(await (await route(query(), runtime)).json()).toEqual({ photos: [] });
		const ids = new URL(asked[1]?.url ?? '').searchParams.get('pageids')?.split('|');
		expect(ids).toHaveLength(50);
		expect(ids?.slice(0, 3)).toEqual(['1', '101', '2']);
	});

	it('accepts credited CC0 and confirmed public domain photographs, including a small original', async () => {
		const originals = thumb.replace('/thumb', '').replace('/960px-Blue_lake.jpg', '');
		for (const fields of [
			{ License: 'pd', Copyrighted: 'False', LicenseShortName: 'Public domain', LicenseUrl: '' },
			{
				License: 'cc-zero',
				Copyrighted: 'False',
				LicenseShortName: 'CC0',
				LicenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/'
			}
		]) {
			const { runtime } = worker(
				found,
				pages(file({ ...fields, Artist: 'Jane' }, { thumburl: originals, width: 700 }))
			);
			expect(await (await route(query(), runtime)).json()).toMatchObject({
				photos: [{ author: 'Jane', license: fields.LicenseShortName }]
			});
		}
	});

	it.each([
		{ LicenseShortName: 'CC BY-SA 4.0' },
		{ LicenseShortName: 'CC BY-ND 2.0' },
		{ LicenseShortName: 'CC BY-NC 4.0' },
		{ LicenseShortName: 'Public domain' },
		{ License: 'cc-by-sa-4.0' },
		{ LicenseUrl: 'https://example.com/' },
		{ Artist: '' },
		{ Artist: '&lt;img&gt;' },
		{ Restrictions: 'personality' }
	])('omits a file with incompatible or missing credit %o', async (change) => {
		const { runtime } = worker(found, pages(file({ ...attributes, ...change })));
		expect(await (await route(query(), runtime)).json()).toEqual({ photos: [] });
	});

	it.each([
		{ mime: 'image/png' },
		{ width: 639 },
		{ thumburl: thumb.replace('upload.', 'evil.') },
		{ thumburl: thumb.replaceAll('Blue_lake', 'Other') }
	])('omits untrusted pictures %o', async (change) => {
		const { runtime } = worker(found, pages(file(attributes, change)));
		expect(await (await route(query(), runtime)).json()).toEqual({ photos: [] });
	});

	it('keeps a width-like prefix in the original name while choosing a smaller preview', async () => {
		const original = 'https://upload.wikimedia.org/wikipedia/commons/a/a1/960px-Lake.jpg';
		const page = {
			...file(attributes, {
				thumburl: original,
				width: 800,
				sha1: '9498fc4b748278f4866a6a3eda87a3add071ab1b'
			}),
			title: 'File:960px-Lake.jpg'
		};
		const { small, large } = await paths(page);
		const { runtime, asked } = worker(image(), pages(page), image(), pages(page));
		for (const path of [small, large]) expect((await route(read(path), runtime)).status).toBe(200);
		expect(
			asked.filter((r) => r.headers.get('accept') === 'image/jpeg').map((request) => request.url)
		).toEqual([
			'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a1/960px-Lake.jpg/250px-960px-Lake.jpg',
			original
		]);
	});

	it('refuses original bytes that disagree with the Commons checksum and undated derivatives', async () => {
		const page = file(attributes, {
			width: 800,
			thumburl: 'https://upload.wikimedia.org/wikipedia/commons/a/a1/Blue_lake.jpg'
		});
		const { small, large } = await paths(page);
		const undated = image();
		undated.headers.delete('last-modified');
		const { runtime, stored } = worker(image(), pages(page), undated, pages(page));
		expect((await route(read(large), runtime)).status).toBe(409);
		expect((await route(read(small), runtime)).status).toBe(503);
		expect(stored.size).toBe(0);
	});

	it('does not deliver a ticket which expires while saving its JPEG', async () => {
		const { small } = await paths();
		const { runtime, clock } = worker(image(), pages(file()));
		runtime.cache.put = () => {
			clock.time = start + 86400000;
			return Promise.resolve();
		};
		expect((await route(read(small), runtime)).status).toBe(404);
	});

	it('validates paths, repeated titles and percent encoding before signing', () => {
		for (const bad of ['%', '%2F', '%2E%2E%2F', '%00', '%252F'])
			expect(photoFile(thumb.replaceAll('Blue_lake', bad))).toBeNull();
		for (const bad of [
			thumb + '?x',
			thumb.replace('960px', '400px'),
			thumb.replace('Blue', 'Red'),
			thumb.replace('upload', 'user@upload')
		])
			expect(photoFile(bad)).toBeNull();
		expect(photoFile(thumb.replaceAll('Blue_lake', '%28Lac%29'))).toBe('(Lac).jpg');
	});

	it('checks a ticket even on hits, across locations and after expiry', async () => {
		const { small, large } = await paths();
		const { runtime, asked, clock, stored } = worker(
			image(),
			pages(file()),
			image(),
			pages(file())
		);
		for (let i = 0; i < 16; i++) {
			const response = await route(read(small), runtime);
			expect(response.headers.get('content-type')).toBe('image/jpeg');
			expect(new Uint8Array(await response.arrayBuffer())).toEqual(jpeg);
		}
		expect((await route(read(large, 'HEAD'), runtime)).body).toBeNull();
		expect(asked.filter((r) => r.headers.get('accept') === 'image/jpeg').map((r) => r.url)).toEqual(
			[thumb.replace('960px', '250px'), thumb]
		);
		expect(stored.size).toBe(2);
		for (const bad of [
			small.replace('/250', '/400'),
			small.replace(/\.\w/, '.X'),
			small.slice(0, -5) + '!' + small.slice(-4),
			'/api/photos/https://example.com/250'
		])
			expect((await route(read(bad), runtime)).status).toBe(404);
		clock.time = start + 86400000;
		expect((await route(read(small), runtime)).status).toBe(404);
		expect(asked).toHaveLength(4);
	});

	it('does not follow redirects or cache active content, truncation or huge files', async () => {
		const { large } = await paths();
		const { runtime, stored } = worker(
			new Response(null, { status: 302, headers: { location: 'https://example.com' } }),
			new Response('<svg>'),
			image(jpeg.slice(0, 4)),
			image(new Uint8Array(4194305))
		);
		for (let i = 0; i < 4; i++) expect((await route(read(large), runtime)).status).toBe(503);
		expect(stored.size).toBe(0);
	});

	it('refuses foreign, invalid, unconfigured and excessive requests before contacting Commons', async () => {
		const { runtime, asked } = worker();
		const foreign = query();
		foreign.headers.set('origin', 'https://example.com');
		const crossSite = read('/api/photos/file/960');
		crossSite.headers.set('sec-fetch-site', 'cross-site');
		for (const bad of [foreign, crossSite]) expect((await route(bad, runtime)).status).toBe(403);
		for (const bad of [
			post('photos', null),
			post('photos', { square: -1 }),
			post('photos?lat=1', { square }),
			post('photos/bad', { square })
		])
			expect((await route(bad, runtime)).status).toBe(400);
		runtime.bindings.PHOTO_READS = new CountingLimiter(0);
		expect((await route(query(), runtime)).status).toBe(429);
		runtime.bindings.CACHE_KEY = '';
		expect((await route(query(), runtime)).status).toBe(503);
		expect(asked).toHaveLength(0);
	});

	it('keeps an empty search but reports missing or incomplete answers as unavailable', async () => {
		const { runtime, stored, asked } = worker({ query: { geosearch: [] } });
		for (let i = 0; i < 2; i++)
			expect(await (await route(query(), runtime)).json()).toEqual({ photos: [] });
		expect(stored.size).toBe(1);
		expect(asked).toHaveLength(1);
		for (const answers of [
			[{}],
			[{ query: { geosearch: [{ ...hit, lon: 181 }] } }],
			[{ warnings: {} }],
			[{ error: { code: 'bad' } }],
			[found, pages()],
			[found, pages({ ...file(), pageid: 2 })],
			[found, pages({ pageid: 1 })],
			[found, pages(file(attributes, { thumberror: 'error' }))],
			[found, pages(file(attributes, { thumburl: null }))]
		]) {
			const test = worker(...answers);
			const result = await route(query(), test.runtime);
			expect(result.status).toBe(503);
			expect(result.headers.has('retry-after')).toBe(true);
			expect(test.stored.size).toBe(0);
		}
	});

	it.each([
		[new Response(null, { status: 429, headers: { 'retry-after': '42' } }), 429, 42],
		[
			new Response(null, {
				status: 503,
				headers: { 'retry-after': new Date(start + 91000).toUTCString() }
			}),
			503,
			91
		],
		[{ error: { code: 'maxlag' } }, 503, 5],
		[{ error: { code: 'ratelimited' } }, 429, 5],
		[{ error: { code: 'cirrussearch-too-busy-error' } }, 503, 5],
		[Response.json({ error: { code: 'maxlag' } }, { headers: { 'retry-after': '120' } }), 503, 120]
	] as const)(
		'shares provider backoff across endpoints for %o',
		async (answer, status, seconds) => {
			const { runtime, asked, stored, clock } = worker(answer, { query: { geosearch: [] } });
			const refusal = await route(query(), runtime);
			expect(refusal.status).toBe(status);
			expect(refusal.headers.get('retry-after')).toBe(String(seconds));
			expect((await route(post('places/Q1', { languages: [] }), runtime)).status).toBe(429);
			expect(asked).toHaveLength(1);
			expect(stored.size).toBe(0);
			clock.time += seconds * 1000;
			expect((await route(query(), runtime)).status).toBe(200);
		}
	);

	it('binds cached bytes and tickets to the source version and attribution independently of the address', async () => {
		const initial = await paths();
		for (const replacement of [
			file(attributes, { sha1: 'b'.repeat(40) }),
			file(attributes, { timestamp: '2026-12-02T00:00:00Z' }),
			file({ ...attributes, Artist: 'Jane' }),
			file({
				...attributes,
				LicenseShortName: 'CC BY 2.0',
				License: 'cc-by-2.0',
				LicenseUrl: 'https://creativecommons.org/licenses/by/2.0/'
			})
		]) {
			const updated = await paths(replacement);
			expect(updated.small).not.toEqual(initial.small);
			const { runtime, stored, asked, clock } = worker(
				image(),
				pages(file()),
				image(),
				pages(replacement),
				image(),
				pages(replacement)
			);
			expect((await route(read(initial.small), runtime)).status).toBe(200);
			clock.time += 21600000;
			expect((await route(read(updated.small), runtime)).status).toBe(200);
			expect((await route(read(initial.small), runtime)).status).toBe(200);
			expect((await route(read(initial.large), runtime)).status).toBe(409);
			expect(asked).toHaveLength(6);
			expect(asked[1]?.url).toContain('sha1');
			expect(stored.size).toBe(2);
		}
	});
	it('rejects stale bytes, missing files, unlicensed revisions and failed rechecks', async () => {
		const { small } = await paths();
		const stale = image();
		stale.headers.set('last-modified', 'Thu, 01 Jan 1970 00:00:00 GMT');
		const { runtime, stored } = worker(
			stale,
			pages(file()),
			image(),
			pages({ ...file(), missing: true }),
			image(),
			pages(file({ ...attributes, Restrictions: 'consent' })),
			image(),
			new Response(null, { status: 429 })
		);
		for (const status of [503, 409, 409, 429])
			expect((await route(read(small), runtime)).status).toBe(status);
		expect(stored.size).toBe(0);
	});

	it('finishes the edge write before a second opening of the square or JPEG', async () => {
		const { small } = await paths();
		for (const [request, answers] of [
			[query, [found, pages(file())]],
			[() => read(small), [image(), pages(file())]]
		] as const) {
			const { runtime, asked } = worker(...answers);
			const entered = Promise.withResolvers<undefined>();
			const release = Promise.withResolvers<undefined>();
			const put = runtime.cache.put.bind(runtime.cache);
			runtime.cache.put = async (key, value) => {
				entered.resolve(undefined);
				await release.promise;
				await put(key, value);
			};
			const first = route(request(), runtime);
			await entered.promise;
			const completed = first.then(() => true);
			// Race the pending response against the same validation on a separate request.
			const marker = route(post('photos', {}), runtime).then(() => false);
			const early = await Promise.race([completed, marker]);
			release.resolve(undefined);
			expect(early).toBe(false);
			expect((await first).status).toBe(200);
			expect((await route(request(), runtime)).status).toBe(200);
			expect(asked).toHaveLength(2);
		}
	});
	it('still returns a good answer if caching fails', async () => {
		const { runtime } = worker(found, pages(file()));
		runtime.cache.put = () => Promise.reject(new Error('cache offline'));
		expect((await route(query(), runtime)).status).toBe(200);
	});
	it('credits the CC0 deed only at its canonical domain and path', async () => {
		const cc0 = {
			Artist: 'Anne',
			LicenseShortName: 'CC0',
			License: 'cc0',
			Copyrighted: 'True',
			LicenseUrl: 'http://creativecommons.org/publicdomain/zero/1.0/deed.en'
		};
		const { runtime } = worker(found, pages(file(cc0)));
		expect(await (await route(query(), runtime)).json()).toMatchObject({
			photos: [{ license: 'CC0', licenseURL: 'https://creativecommons.org/publicdomain/zero/1.0/' }]
		});
		for (const change of [
			{ Restrictions: 'consent' },
			{ LicenseUrl: cc0.LicenseUrl + '.wrong' },
			{ LicenseUrl: cc0.LicenseUrl.replace('.org', '.org.example.com') },
			{ License: 'cc-by-sa-4.0' }
		]) {
			const other = worker(found, pages(file({ ...cc0, ...change })));
			expect(await (await route(query(), other.runtime)).json()).toEqual({ photos: [] });
		}
	});
	it('preserves the provider pause when canceling a refusal fails', async () => {
		const body = new ReadableStream({ cancel: () => Promise.reject(new Error('closed')) });
		const { runtime, asked } = worker(
			new Response(body, { status: 429, headers: { 'retry-after': '120' } })
		);
		for (let i = 0; i < 2; i++) {
			const response = await route(query(), runtime);
			expect(response.status).toBe(429);
			expect(response.headers.get('retry-after')).toBe('120');
		}
		expect(asked).toHaveLength(1);
	});
});
