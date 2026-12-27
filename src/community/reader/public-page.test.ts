import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { scheduled } from '../mirror/schedule.ts';
import { reader } from './reader.fixtures.ts';
import { publishedPage } from './public-page.ts';

const path = '/community/h-6f6c64';
function request(address = path, method = 'GET') {
	return new Request('https://example.invalid' + address, { method });
}
const shell = () =>
	Promise.resolve(readFileSync(new URL('../../app.html', import.meta.url), 'utf8'));

describe('published pages', () => {
	it('escapes stranger text and grants indexing only as long as a publication is live', async () => {
		const { edge, hike, env, clock } = await reader(false);
		hike.values.title = '</title><script>$&';
		hike.values.authorName = '"\' onload="a';
		await scheduled(env);
		const page = await publishedPage(request(), edge, shell);
		expect(page.status).toBe(200);
		expect(page.headers.get('x-robots-tag')).toBe('index, follow');
		expect(page.headers.get('cache-control')).toContain('no-store');
		const html = await page.text();
		expect(html).toContain('&lt;/title&gt;&lt;script&gt;$&amp;');
		expect(html).toContain('&quot;&#39; onload=&quot;a');
		expect(html).toContain('https://openhikes.app' + path);
		expect(html).not.toContain('example.invalid');
		expect(html.match(/name="description"/g)).toHaveLength(1);
		expect(await (await publishedPage(request(path, 'HEAD'), edge, shell)).text()).toBe('');
		clock.time += 901;
		const removed = await publishedPage(request(), edge, shell);
		expect(removed.status).toBe(404);
		expect(removed.headers.get('x-robots-tag')).toContain('noindex');
		expect(await removed.text()).toBe('');
	});
	it('keeps the English preview credit when the publication supplies no author name', async () => {
		const { edge, hike, env } = await reader(false);
		delete hike.values.authorName;
		await scheduled(env);
		const html = await (await publishedPage(request(), edge, shell)).text();
		expect(html).toContain('A hike by Anonymous');
	});
	it('never indexes private links, noncanonical requests, failed reads or a broken shell', async () => {
		const { edge } = await reader();
		const html = await (await publishedPage(request(), edge, shell)).text();
		expect(html).not.toContain('0001-01-01');
		for (const url of [
			'/thumseeWalkFixture0001',
			path + '?author=x',
			path + '/more',
			'/community/h-ff'
		]) {
			const page = await publishedPage(request(url), edge, shell);
			expect(page.status).toBe(404);
			expect(page.headers.get('x-robots-tag')).toContain('noindex');
		}
		expect((await publishedPage(request(path, 'POST'), edge, shell)).status).toBe(405);
		expect((await publishedPage(request(), edge, () => Promise.resolve('oops'))).status).toBe(503);
		edge.db = {
			prepare() {
				throw new Error('offline');
			}
		};
		const failure = await publishedPage(request(), edge, shell);
		expect(failure.status).toBe(503);
		expect(failure.headers.get('x-robots-tag')).toContain('noindex');
	});
});
