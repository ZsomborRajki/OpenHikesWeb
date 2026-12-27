import en from '#lib/general/catalogs/en.json' with { type: 'json' };
//
// What a messenger shows for a link: the page's title and its Open Graph
// tags, written into the page the Worker serves, because the services that
// fetch a link to preview it run no JavaScript. iMessage makes its preview on
// the sender's phone, from what the app hands it; the rest come here.
//
// Every value is the hiker's own text, so every value is escaped.
//

import { formatDistance, formatElevation } from '#lib/general/formatting.ts';
import { hikeSubtitle } from '#lib/hikes/hike-figures.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';

/** The site writes English, and its figures as an English reader reads them. */
const LOCALE = 'en-US';
const SITE = 'OpenHikes';
/** The app's icon: square, for a summary card. */
const IMAGE_PATH = '/og-image.jpg';

/** `html`, the single-page app's shell, with the title and the preview tags of `hike`. */
export function withHikePreview(html: string, hike: SharedHike, url: URL): string {
	const description = previewDescription(hike);
	return withHead(
		html,
		`${hike.title} · ${SITE}`,
		{
			'og:type': 'website',
			'og:site_name': SITE,
			'og:title': hike.title,
			'og:description': description,
			'og:url': url.href,
			'og:image': new URL(IMAGE_PATH, url).href,
			'twitter:card': 'summary'
		},
		description
	);
}

/** `html` with the site's own preview, for a link that shows no hike. */
export function withSitePreview(html: string, url: URL): string {
	return withHead(html, SITE, {
		'og:type': 'website',
		'og:site_name': SITE,
		'og:title': SITE,
		'og:description': 'Hikes shared from the OpenHikes app.',
		'og:url': url.href,
		'og:image': new URL(IMAGE_PATH, url).href,
		'twitter:card': 'summary'
	});
}

/** "A walk recorded with OpenHikes · June 12, 2026 · 5.3 km · 202 m ascent" */
export function previewDescription(hike: SharedHike): string {
	const { distanceMeters, ascentMeters } = hike.figures;
	return [
		hikeSubtitle(hike, LOCALE, en),
		...(distanceMeters === null ? [] : [formatDistance(distanceMeters, LOCALE)]),
		...(ascentMeters === null ? [] : [`${formatElevation(ascentMeters, LOCALE)} ascent`])
	].join(' · ');
}

/**
 * `html` with its first `<title>` replaced, its description too when there is
 * a new one, and a meta tag for each entry before `</head>`.
 */
function withHead(
	html: string,
	title: string,
	tags: Readonly<Record<string, string>>,
	description?: string
): string {
	const meta = Object.entries(tags)
		.map(([key, value]) => {
			const attribute = key.startsWith('og:') ? 'property' : 'name';
			return `<meta ${attribute}="${escaped(key)}" content="${escaped(value)}">`;
		})
		.join('');
	const withTitle = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escaped(title)}</title>`);
	const withDescription =
		description === undefined
			? withTitle
			: withTitle.replace(
					/<meta\s+name="description"[^>]*>/,
					() => `<meta name="description" content="${escaped(description)}">`
				);
	return withDescription.replace('</head>', () => `${meta}</head>`);
}

/** Text made safe in an element or an attribute. */
export function escaped(text: string): string {
	return text.replace(/[&<>"']/g, (character) => ENTITIES[character] ?? character);
}

const ENTITIES: Readonly<Record<string, string>> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};
