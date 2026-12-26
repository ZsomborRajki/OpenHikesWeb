import { describe, it, expect } from 'vitest';
import { route } from './router.ts';
import { attributes, file, pages, post, worker } from './wikimedia.fixtures.ts';
import { languages } from './wikidata.ts';

const query = (codes = ['de-DE']) => post('places/Q42', { languages: codes });
const links = { dewiki: { title: 'Blauer See' }, enwiki: { title: 'Blue + lake' } };
const article = {
	ns: 0,
	title: 'Blauer See',
	extract: 'Ein See.',
	pageprops: { wikibase_item: 'Q42' }
};
const statement = (rank: string, value: string) => ({ rank, mainsnak: { datavalue: { value } } });
function entity(sitelinks: unknown = links, claims: unknown = []) {
	return { entities: { Q42: { id: 'Q42', sitelinks, claims } } };
}

describe('a place from Wikidata', () => {
	it('chooses two distinct preferred languages, resolves Wikimedia aliases and falls back to English', () => {
		expect(languages(['yue-HK', 'yue', 'nb-NO', 'de'])).toEqual(['zh-yue', 'no', 'en']);
		expect(languages(['zz', 'en-US', 'pt-PT', 'pt-BR'])).toEqual(['en', 'pt']);
		expect(languages(['zh-yue'])).toEqual(['zh-yue', 'en']);
		expect(languages([])).toEqual(['en']);
	});

	it('asks for one extract and the preferred photograph with independent credits, then reuses both', async () => {
		const claims = {
			P18: [
				statement('normal', 'Other.jpg'),
				statement('deprecated', 'Wrong.jpg'),
				{ rank: 'preferred', mainsnak: {} },
				statement('preferred', 'B'.repeat(240) + '.jpg'),
				statement('preferred', 'Blue lake.jpg')
			]
		};
		const { runtime, stored, asked } = worker(entity(links, claims), pages(article), pages(file()));
		const response = await route(query(), runtime);
		expect(response.headers.get('cache-control')).toBe('no-store');
		const body: unknown = await response.json();
		expect(body).toMatchObject({
			article: {
				credit: 'Wikipedia contributors',
				title: article.title,
				extract: article.extract,
				language: 'de',
				license: 'CC BY-SA 4.0',
				licenseURL: 'https://creativecommons.org/licenses/by-sa/4.0/',
				url: 'https://de.wikipedia.org/wiki/Blauer_See'
			},
			photo: { author: 'François & Jo', license: 'CC BY 4.0' }
		});
		expect(await (await route(query(['de-AT']), runtime)).json()).toEqual(body);
		expect(asked.map((r) => new URL(r.url).hostname)).toEqual([
			'www.wikidata.org',
			'de.wikipedia.org',
			'commons.wikimedia.org'
		]);
		expect(asked[0]?.url).toContain('sitefilter=dewiki%7Cenwiki');
		expect(asked[1]?.url).toContain('explaintext=1');
		expect(asked[2]?.url).toContain('titles=File%3ABlue+lake.jpg');
		expect([...stored.keys()][0]).toMatch(
			/^https:\/\/places-v2-cache\.openhikes\.app\/[a-f0-9]{64}$/
		);
	});

	it('uses the first available article, encodes syntax and excludes photographs with unaccepted licenses', async () => {
		const { runtime, asked } = worker(
			entity(links, { P18: [statement('normal', 'Blue lake.jpg')] }),
			pages({ ...article, title: 'Blue + lake', extract: 'a'.repeat(1000) }),
			pages(file({ ...attributes, LicenseShortName: 'CC BY-SA 4.0' }))
		);
		const body: unknown = await (await route(query(['yue', 'fr']), runtime)).json();
		expect(body).toMatchObject({
			article: {
				language: 'en',
				url: 'https://en.wikipedia.org/wiki/Blue_%2B_lake',
				extract: 'a'.repeat(800)
			},
			photo: null
		});
		expect(asked[0]?.url).toContain('zh_yuewiki%7Cfrwiki%7Cenwiki');
		expect(asked[1]?.url).toContain('titles=Blue+%2B+lake');
	});

	it('can show a credited photograph without an article', async () => {
		const { runtime } = worker(
			entity([], { P18: [statement('normal', 'Blue lake.jpg')] }),
			pages(file())
		);
		expect(await (await route(query(), runtime)).json()).toMatchObject({
			article: null,
			photo: { author: 'François & Jo' }
		});
	});

	it('distinguishes no article from a provider error', async () => {
		for (const answers of [
			[{ entities: { Q42: { missing: '' } } }],
			[{ error: { code: 'no-such-entity' } }],
			[entity({ dewiki: { title: 'x'.repeat(256) } })],
			[entity(), pages({ missing: true })],
			[entity(), pages({ ...article, pageprops: { disambiguation: '' } })],
			[entity(), pages({ ...article, extract: '<script>' })]
		]) {
			const { runtime } = worker(...answers);
			expect(await (await route(query(), runtime)).json()).toEqual({ article: null, photo: null });
		}
	});

	it('does not cache an identity mismatch, truncation or a refused lookup', async () => {
		for (const answers of [
			[{ entities: { Q42: { id: 'Q99' } } }],
			[{ entities: { Q1: { id: 'Q1' } } }],
			[entity(), pages({ ...article, pageprops: { wikibase_item: 'Q123' } })],
			[entity(), pages()],
			[entity(), new Response(null, { status: 502 })],
			[
				entity([], { P18: [statement('normal', 'Blue lake.jpg')] }),
				pages({ ...file(), title: 'File:Other.jpg' })
			]
		]) {
			const { runtime, stored } = worker(...answers);
			expect((await route(query(), runtime)).status).toBe(503);
			expect(stored.size).toBe(0);
		}
	});

	it('keeps preferences out of URLs and refuses unknown path shapes', async () => {
		const { runtime, asked } = worker();
		for (const request of [
			query(['bad.host']),
			post('places/Q42?languages=de', {}),
			post('places/Q42', {}),
			post('places/Q42', { languages: 'en' }),
			post('places/Q0', { languages: [] }),
			post('places/Q1/Q2', { languages: [] })
		])
			expect((await route(request, runtime)).status).toBe(400);
		expect(asked).toHaveLength(0);
	});

	it('accepts a changed filename only through a matching normalization pair', async () => {
		const item = entity([], { P18: [statement('preferred', 'blue_lake.jpg')] });
		const normalized = { from: 'File:blue_lake.jpg', to: 'File:Blue lake.jpg' };
		const answer = (pair: typeof normalized) => ({
			query: { pages: [file()], normalized: [pair] }
		});
		const { runtime } = worker(item, answer(normalized));
		expect(await (await route(query(), runtime)).json()).toMatchObject({
			photo: { title: 'Blue lake.jpg' }
		});
		for (const pair of [
			{ ...normalized, from: 'File:Other.jpg' },
			{ ...normalized, to: 'File:Other.jpg' }
		]) {
			const other = worker(item, answer(pair));
			expect((await route(query(), other.runtime)).status).toBe(503);
		}
	});
	it('keeps the credited article but does not cache it when Commons is unavailable', async () => {
		const item = entity(links, { P18: [statement('normal', 'Blue lake.jpg')] });
		for (const [status, seconds] of [
			[429, 120],
			[502, 30]
		] as const) {
			const refusal = new Response(null, {
				status,
				headers: status === 429 ? { 'retry-after': '120' } : {}
			});
			const { runtime, stored } = worker(item, pages(article), refusal);
			const response = await route(query(), runtime);
			expect(response.status).toBe(200);
			expect(await response.json()).toMatchObject({
				article: {
					credit: 'Wikipedia contributors',
					extract: article.extract,
					license: 'CC BY-SA 4.0'
				},
				photo: null,
				photoIncomplete: true,
				retryAfterSeconds: seconds
			});
			expect(stored.size).toBe(0);
		}
		const { runtime } = worker(
			entity([], { P18: [statement('normal', 'Blue lake.jpg')] }),
			new Response(null, { status: 503 })
		);
		expect((await route(query(), runtime)).status).toBe(503);
	});
});
