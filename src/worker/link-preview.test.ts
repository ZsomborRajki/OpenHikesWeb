import { describe, expect, it } from 'vitest';
import { aHike, TRAIL_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { escaped, previewDescription, withHikePreview, withSitePreview } from './link-preview.ts';
import { SHELL } from './worker.fixtures.ts';

const URL_OF_LINK = new URL('https://openhikes.app/thumseeWalkFixture0001');

describe('link preview', () => {
	it('names the page for the hike, and tells a messenger what it is', () => {
		const page = withHikePreview(SHELL, aHike(), URL_OF_LINK);

		expect(page).toContain('<title>Thumsee Loop · OpenHikes</title>');
		expect(page).toContain('<meta property="og:title" content="Thumsee Loop">');
		expect(page).toContain(
			'<meta property="og:description" content="A walk recorded with OpenHikes · June 12, 2026 · 5.3 km · 202 m ascent">'
		);
		expect(page).toContain(
			'<meta property="og:url" content="https://openhikes.app/thumseeWalkFixture0001">'
		);
		expect(page).toContain(
			'<meta property="og:image" content="https://openhikes.app/og-image.jpg">'
		);
		expect(page).toContain('<meta name="twitter:card" content="summary">');
		expect(page.match(/name="description"/g)).toHaveLength(1);
	});

	it('leaves out a figure the hike does not have', () => {
		const hike = aHike({}, TRAIL_TEXT);
		const figures = { ...hike.figures, ascentMeters: null, distanceMeters: null };

		expect(previewDescription({ ...hike, figures })).toBe('A trail · September 6, 2026');
	});

	it('escapes the hiker’s words wherever they go', () => {
		const page = withHikePreview(
			SHELL,
			aHike({ title: '"><script>alert(1)</script> & $\' Ridge' }),
			URL_OF_LINK
		);

		expect(page).not.toContain('<script>');
		expect(page).toContain(
			'<title>&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt; &amp; $&#39; Ridge · OpenHikes</title>'
		);
	});

	it('gives a link with no hike the site’s own preview', () => {
		const page = withSitePreview(SHELL, URL_OF_LINK);

		expect(page).toContain('<title>OpenHikes</title>');
		expect(page).toContain(
			'<meta property="og:description" content="Hikes shared from the OpenHikes app.">'
		);
	});

	it('escapes the five characters HTML reserves', () => {
		expect(escaped(`<a href="x">Tom & Jerry's</a>`)).toBe(
			'&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;'
		);
	});
});
