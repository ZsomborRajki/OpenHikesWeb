//
// The privacy policy, the terms and the support page, held together in every
// language. Both apps link them: /privacy/, /terms/ and /support/ in English,
// and /<language>/privacy/ and the rest in each translation, which are the
// plain HTML files of the same paths under `static/`. The translations are
// the iOS app's eighteen languages, named here, so a language whose folder
// goes missing, or a folder of a language no app links, fails.
//
// The cost of publishing each document nineteen times is the copy nobody
// updates: the English page changes, and the German goes on promising what
// the apps no longer do. So a translation has its original's headings, in
// order and with the same anchors, and as many paragraphs and list items, a
// document that takes effect on a date states it in one `<time datetime>`,
// the same in every language, and shows that day in its words, and every
// page names and links every translation of itself. Ported from the iOS
// app's `Scripts/check-legal-pages.sh`, which held its copies to their
// language and date, and failed on a page the app links that is missing or
// that states a second `<time datetime>`, whatever else its tag carries; a
// suite here, because every pull request runs every suite.
//

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import disclosures from './community/mirror/disclosures.json' with { type: 'json' };

const STATIC = path.join(import.meta.dirname, '../static');
const SITE = 'https://openhikes.app';
const DOCUMENTS = ['privacy', 'terms', 'support'];
/** The documents that take effect on a date. */
const DATED = new Set(['privacy', 'terms']);
const ORIGINAL = 'en';

/** The languages both apps link a translation in: the iOS app's eighteen. */
const TRANSLATIONS = [
	'cs',
	'de',
	'el',
	'es',
	'fr',
	'hr',
	'hu',
	'it',
	'ja',
	'nl',
	'pl',
	'pt-BR',
	'pt-PT',
	'ro',
	'ru',
	'sv',
	'tr',
	'uk'
];
const LANGUAGES = [ORIGINAL, ...TRANSLATIONS];

/** The folders under `static/` that hold any of the documents. */
const DOCUMENT_FOLDERS = readdirSync(STATIC).filter((folder) =>
	DOCUMENTS.some((document) => existsSync(path.join(STATIC, folder, document, 'index.html')))
);

interface Page {
	readonly language: string;
	readonly document: string;
	/** Where the page is served, as both apps link it. */
	readonly address: string;
	readonly html: string;
}

function addressOf(language: string, document: string): string {
	return language === ORIGINAL ? `/${document}/` : `/${language}/${document}/`;
}

/** The file under `static/` a site path is served from, or `null` for none. */
function fileAt(sitePath: string): string | null {
	const file = path.join(STATIC, sitePath.endsWith('/') ? `${sitePath}index.html` : sitePath);
	return existsSync(file) ? file : null;
}

/** The page, with no HTML when it is missing. */
function read(language: string, document: string): Page {
	const address = addressOf(language, document);
	const file = fileAt(address);
	return { language, document, address, html: file === null ? '' : readFileSync(file, 'utf8') };
}

const PAGES = LANGUAGES.flatMap((language) =>
	DOCUMENTS.map((document) => read(language, document))
);

function original(page: Page): Page {
	return read(ORIGINAL, page.document);
}

const ID = /\sid="([^"]*)"/;
const DATETIME = /\sdatetime="([^"]*)"/;

/** The value `pattern` finds among a tag's attributes, or `undefined` when it finds none. */
function attribute(attributes: string, pattern: RegExp): string | undefined {
	return pattern.exec(attributes)?.[1];
}

/** Each heading's level, and its anchor where it has one: `h2#android`, whatever else the tag carries. */
function headings(html: string): string[] {
	return [...html.matchAll(/<(h[1-6])(\s[^>]*)?>/gi)].map(([, level = '', attributes = '']) => {
		const id = attribute(attributes, ID);
		return id === undefined ? level.toLowerCase() : `${level.toLowerCase()}#${id}`;
	});
}

/** The part of a policy under one heading, up to its next peer. */
function section(html: string, id: string): string {
	const headings = [...html.matchAll(/<h2(\s[^>]*)?>/gi)];
	const index = headings.findIndex(([, attributes = '']) => attribute(attributes, ID) === id);
	return index < 0 ? '' : html.slice(headings[index]?.index, headings[index + 1]?.index);
}

/** The `datetime` of every `<time>` element, `''` for one with none, whatever else it carries. */
function dates(html: string): string[] {
	return [...html.matchAll(/<time(\s[^>]*)?>/gi)].map(
		([, attributes = '']) => attribute(attributes, DATETIME) ?? ''
	);
}

/** What each `<time>` shows, `datetime` and words: `2026-12-18 18. Dezember 2026`. */
function shownDates(html: string): string[] {
	return [...html.matchAll(/<time(\s[^>]*)?>([^<]*)<\/time>/gi)].map(
		([, attributes = '', shown = '']) => `${attribute(attributes, DATETIME) ?? ''} ${shown.trim()}`
	);
}

/**
 * Whether the words a `<time>` shows are the day its `datetime` names: the
 * same date where they are written as one, else its year and its day of the
 * month among their numbers, whatever the language calls the month.
 */
function showsItsDate(shownDate: string): boolean {
	const [datetime = '', ...words] = shownDate.split(' ');
	const shown = words.join(' ');
	if (/^\d{4}-\d{2}-\d{2}$/.test(shown)) return shown === datetime;
	const [year = '', , day = ''] = datetime.split('-');
	const numbers: string[] = shown.match(/\d+/g) ?? [];
	return numbers.includes(year) && numbers.some((number) => Number(number) === Number(day));
}

/** How many paragraphs and list items a page's text is in: `p 66 li 42`. */
function blocks(html: string): string {
	const count = (tag: string): number => html.match(new RegExp(`<${tag}[\\s>]`, 'gi'))?.length ?? 0;
	return `p ${String(count('p'))} li ${String(count('li'))}`;
}

/** What the folders holding a document get wrong against the languages the apps link. */
function languageProblems(folders: readonly string[]): string[] {
	const missing = TRANSLATIONS.filter((language) => !folders.includes(language));
	const strays = folders.filter((folder) => !TRANSLATIONS.includes(folder));
	return [
		...missing.map((language) => `static/${language}/ is missing`),
		...strays.map((folder) => `static/${folder}/ is no language the apps link`)
	];
}

function ids(html: string): Set<string> {
	return new Set([...html.matchAll(/ id="([^"]*)"/g)].map(([, id = '']) => id));
}

/** Every link on the page that stays on the site: a path or an anchor. */
function siteLinks(html: string): string[] {
	return [...html.matchAll(/ href="([/#][^"]*)"/g)].map(([, href = '']) => href);
}

/** Why `href`, on the page at `from`, leads nowhere, or `null` when it leads somewhere. */
function deadEnd(from: Page, href: string): string | null {
	const [target = '', anchor] = href.split('#');
	const file = target === '' ? fileAt(from.address) : fileAt(target);
	if (file === null) return `${from.address} links ${href}, which is no file`;
	if (anchor === undefined || ids(readFileSync(file, 'utf8')).has(anchor)) return null;
	return `${from.address} links ${href}, and that page has no #${anchor}`;
}

/** The languages a page's switcher leads to, by the addresses it links. */
function switcher(page: Page): string[] {
	const nav = /<nav [^>]*>(.*?)<\/nav>/s.exec(page.html)?.[1] ?? '';
	return [...nav.matchAll(/ hreflang="([^"]*)"/g)].map(([, language = '']) => language);
}

function alternates(page: Page): string[] {
	return [...page.html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)">/g)].map(
		([, language = '', href = '']) => `${language} ${href}`
	);
}

describe('the checks on the documents', () => {
	it('finds a heading and its anchor whatever else the tag carries', () => {
		expect(headings('<h2 class="part" id="android"><h3 lang="de"><H4>')).toEqual([
			'h2#android',
			'h3',
			'h4'
		]);
	});

	it('reads only the website section even when its headings have other attributes', () => {
		const part = '<h2 id="web" class="part">Web</h2><p>Here</p>';
		const html = `<h2 id="ios">App</h2>${part}<H2 lang="en">Next</H2>`;
		expect(section(html, 'web')).toBe(part);
		expect(section(html, 'android')).toBe('');
		expect(section(part, 'web')).toBe(part);
	});

	it('finds every date, whatever else its tag carries', () => {
		expect(
			dates('<time datetime="2026-12-18"><time title="x" datetime="2027-01-01"><time>soon</time>')
		).toEqual(['2026-12-18', '2027-01-01', '']);
	});

	it('takes a date for the one its datetime names, in any language’s words', () => {
		expect(showsItsDate('2026-12-18 2026-12-18')).toBe(true);
		expect(showsItsDate('2026-12-18 18. Dezember 2026')).toBe(true);
		expect(showsItsDate('2026-12-08 2026. december 8.')).toBe(true);
		expect(showsItsDate('2026-12-18 2026-11-18')).toBe(false);
		expect(showsItsDate('2027-01-05 18. Dezember 2026')).toBe(false);
		expect(showsItsDate('2026-12-05 18 décembre 2026')).toBe(false);
	});

	it('counts paragraphs and list items, and nothing else that starts with their letter', () => {
		expect(blocks('<p>a</p><p class="x">b</p><pre>c</pre><ul><li>d</li><li>e</li></ul>')).toBe(
			'p 2 li 2'
		);
	});

	it('fails a language the apps link that has no folder, and a folder no app links', () => {
		const withoutSwedish = TRANSLATIONS.filter((language) => language !== 'sv');

		expect(languageProblems(TRANSLATIONS)).toEqual([]);
		expect(languageProblems(withoutSwedish)).toEqual(['static/sv/ is missing']);
		expect(languageProblems([...TRANSLATIONS, 'xx'])).toEqual([
			'static/xx/ is no language the apps link'
		]);
	});
});

describe('the documents both apps link', () => {
	it('publishes only the screenshots the About page shows', () => {
		const about = path.join(STATIC, 'about');
		const page = readFileSync(path.join(about, 'index.html'), 'utf8');
		const shown = [...page.matchAll(/<img\s+src="\/about\/images\/([^"]+\.webp)"/g)].map(
			(match) => match[1]
		);
		const published = readdirSync(path.join(about, 'images')).filter((name) =>
			name.endsWith('.webp')
		);
		expect(new Set(shown)).toEqual(new Set(published));
	});

	it('publishes every document in every language the apps link, and in no other', () => {
		const missing = PAGES.filter((page) => fileAt(page.address) === null).map(
			(page) => page.address
		);

		expect(languageProblems(DOCUMENT_FOLDERS)).toEqual([]);
		expect(missing).toEqual([]);
	});

	it('marks every document with its language', () => {
		const unmarked = PAGES.filter(
			(page) => !page.html.startsWith(`<!doctype html>\n<html lang="${page.language}">`)
		).map((page) => page.address);

		expect(unmarked).toEqual([]);
	});

	it('gives each translation its original’s headings, in order and with its anchors', () => {
		const strays = PAGES.filter(
			(page) => headings(page.html).join() !== headings(original(page).html).join()
		).map((page) => page.address);

		expect(strays).toEqual([]);
	});

	it('keeps the mirror disclosure ready in every language and off the public site', () => {
		expect(Object.keys(disclosures).sort()).toEqual([...LANGUAGES].sort());
		for (const [language, draft] of Object.entries(disclosures)) {
			for (const reference of ['CloudKit', 'Cloudflare', '15'])
				expect(draft, language).toContain(reference);
			expect(read(language, 'privacy').html, language).not.toContain(draft);
		}
	});

	it('gives both apps and the website their own linked parts in each policy', () => {
		for (const page of PAGES.filter((page) => DATED.has(page.document))) {
			const parts = headings(page.html).filter((heading) => heading.startsWith('h2#'));
			expect(parts, page.address).toEqual(['h2#ios', 'h2#android', 'h2#web']);
			expect(siteLinks(page.html), page.address).toContain('#web');
			const web = section(page.html, 'web');
			const anchors = page.document === 'privacy' ? ['#links', '#android-links'] : ['#license'];
			for (const anchor of anchors) expect(siteLinks(web), page.address).toContain(anchor);
			const references =
				page.document === 'privacy'
					? [
							'tiles.openhikes.app',
							'tile.openstreetmap.org',
							'https://osmfoundation.org/wiki/Privacy_Policy',
							'OSM Carto',
							'GPX',
							'My Location',
							'IndexedDB',
							'Open-Meteo',
							'https://open-meteo.com/en/terms',
							'Wikimedia',
							'24',
							'90',
							'U.S. National Weather Service'
						]
					: [
							'openstreetmap.org/copyright',
							'https://open-meteo.com/',
							'https://www.weather.gov/',
							'href="https://hiking.waymarkedtrails.org/"',
							'https://commons.wikimedia.org/',
							'https://www.wikipedia.org/',
							'https://creativecommons.org/licenses/by-sa/4.0/',
							'ESA WorldCover',
							'creativecommons.org/licenses/by/4.0/',
							'OpenStreetMap Carto',
							'OSM Carto',
							'https://operations.osmfoundation.org/policies/tiles/',
							'Copernicus WorldDEM-30'
						];
			for (const reference of references) expect(web, page.address).toContain(reference);
		}
	});

	it('links the three ways a hike title can leave the phone from the same paragraph', () => {
		for (const language of LANGUAGES) {
			const privacy = read(language, 'privacy');
			const android = section(privacy.html, 'android');
			const paragraphs = android.split('</p>').map(siteLinks);
			expect(paragraphs, privacy.address).toContainEqual(
				expect.arrayContaining(['#android-links', '#android-drive', '#android-watch'])
			);
		}
	});

	it('links the Android Drive terms and support to the matching privacy controls in every language', () => {
		for (const language of LANGUAGES) {
			const privacy = read(language, 'privacy');
			const android = section(privacy.html, 'android');
			expect(ids(android), privacy.address).toContain('android-drive');
			expect(android, privacy.address).toContain('www.googleapis.com');
			expect(android, privacy.address).toContain('https://policies.google.com/privacy');
			expect(android, privacy.address).toContain('https://myaccount.google.com/connections');
			for (const name of ['terms', 'support']) {
				const page = read(language, name);
				const part = section(page.html, 'android');
				expect(siteLinks(part), page.address).toContain(privacy.address + '#android-drive');
				if (name === 'terms') {
					expect(part, page.address).toContain('https://www.google.com/drive/terms-of-service/');
				}
			}
		}
	});

	it('dates a policy once, and each translation as its original', () => {
		const misdated = PAGES.filter((page) => {
			const found = dates(page.html);
			if (!DATED.has(page.document)) return found.length > 0;
			return found.length !== 1 || found[0] !== dates(original(page).html)[0];
		}).map((page) => `${page.address} ${dates(page.html).join() || 'has no date'}`);

		expect(dates(read(ORIGINAL, 'privacy').html)).toHaveLength(1);
		expect(misdated).toEqual([]);
	});

	it('shows each date as the day its datetime names', () => {
		const misshown = PAGES.flatMap((page) =>
			shownDates(page.html)
				.filter((shownDate) => !showsItsDate(shownDate))
				.map((shownDate) => `${page.address} ${shownDate}`)
		);

		expect(shownDates(read(ORIGINAL, 'terms').html)).toHaveLength(1);
		expect(misshown).toEqual([]);
	});

	it('gives each translation its original’s paragraphs and list items, so none goes missing', () => {
		const strays = PAGES.filter((page) => blocks(page.html) !== blocks(original(page).html)).map(
			(page) => `${page.address} ${blocks(page.html)}`
		);

		expect(strays).toEqual([]);
	});

	it('leads from each page to every other language’s, and names them all to a search engine', () => {
		const strays = PAGES.filter((page) => {
			const others = LANGUAGES.filter((language) => language !== page.language);
			const everyAddress = LANGUAGES.map(
				(language) => `${language} ${SITE}${addressOf(language, page.document)}`
			);
			const toEveryOther = switcher(page).toSorted().join() === others.toSorted().join();
			return !toEveryOther || alternates(page).toSorted().join() !== everyAddress.toSorted().join();
		}).map((page) => page.address);

		expect(strays).toEqual([]);
	});

	it('links only pages, files and anchors that are there', () => {
		const deadEnds = PAGES.flatMap((page) =>
			siteLinks(page.html).map((href) => deadEnd(page, href))
		).filter((problem) => problem !== null);

		expect(siteLinks(read(ORIGINAL, 'support').html)).toContain('/privacy/#community');
		expect(deadEnds).toEqual([]);
	});

	// The licence of the heights both apps draw the relief and the elevation
	// from, the Copernicus DEM's GLO-30, asks for its notice word for word on
	// data adapted from it (Article 6(b)), untranslated in every language,
	// and for its liability sentence in any licence that covers it (Article
	// 6(c)), which a translation may carry in its own words. The iOS app's
	// `ElevationCredit` spells both; this held its copy of the terms to them.
	it('carries the elevation licence’s notice in every terms page, and its liability sentence', () => {
		const notice =
			'produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH ' +
			'2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved';
		const liability =
			'The organisations in charge of the Copernicus programme by law or by delegation do not incur any ' +
			'liability for any use of the Copernicus WorldDEM-30';
		const withoutNotice = PAGES.filter(
			(page) => page.document === 'terms' && !page.html.replaceAll('&copy;', '©').includes(notice)
		).map((page) => page.address);

		expect(read(ORIGINAL, 'terms').html).toContain(liability);
		expect(withoutNotice).toEqual([]);
	});

	it('links a document from another in the same language, outside the language switcher', () => {
		const strays = PAGES.flatMap((page) =>
			siteLinks(page.html.replace(/<nav .*?<\/nav>/s, ''))
				.map((href) => href.split('#')[0] ?? '')
				.filter((target) => DOCUMENTS.some((document) => target.endsWith(`/${document}/`)))
				.filter((target) =>
					DOCUMENTS.every((document) => target !== addressOf(page.language, document))
				)
				.map((target) => `${page.address} links ${target}`)
		);

		expect(strays).toEqual([]);
	});
});
