//
// The privacy policy, the terms and the support page, held together in every
// language. Both apps link them: /privacy/, /terms/ and /support/ in English,
// and /<language>/privacy/ and the rest in each translation, which are the
// plain HTML files of the same paths under `static/`. A language is a folder
// there that holds the three.
//
// The cost of publishing each document eighteen times is the copy nobody
// updates: the English page changes, and the German goes on promising what
// the apps no longer do. So a translation has its original's headings, in
// order and with the same anchors, a document that takes effect on a date
// states it in one `<time datetime>`, the same in every language, and every
// page names and links every translation of itself. Ported from the iOS
// app's `Scripts/check-legal-pages.sh`, which held its copies to their
// language and date; a suite here, because every pull request runs every
// suite.
//

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const STATIC = path.join(import.meta.dirname, '../static');
const SITE = 'https://openhikes.app';
const DOCUMENTS = ['privacy', 'terms', 'support'];
/** The documents that take effect on a date. */
const DATED = new Set(['privacy', 'terms']);
const ORIGINAL = 'en';

const TRANSLATIONS = readdirSync(STATIC).filter((folder) =>
	DOCUMENTS.every((document) => existsSync(path.join(STATIC, folder, document, 'index.html')))
);
const LANGUAGES = [ORIGINAL, ...TRANSLATIONS];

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

function read(language: string, document: string): Page {
	const address = addressOf(language, document);
	return { language, document, address, html: readFileSync(fileAt(address) ?? address, 'utf8') };
}

const PAGES = LANGUAGES.flatMap((language) =>
	DOCUMENTS.map((document) => read(language, document))
);

function original(page: Page): Page {
	return read(ORIGINAL, page.document);
}

/** Each heading's level, and its anchor where it has one: `h2#android`. */
function headings(html: string): string[] {
	return [...html.matchAll(/<(h[1-6])(?: id="([^"]*)")?>/g)].map(([, level = '', id]) =>
		id === undefined ? level : `${level}#${id}`
	);
}

function dates(html: string): string[] {
	return [...html.matchAll(/<time datetime="([^"]*)">/g)].map(([, date = '']) => date);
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

describe('the documents both apps link', () => {
	it('publishes every document in every language, marked with its language', () => {
		expect(TRANSLATIONS.length).toBeGreaterThan(0);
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

	it('dates a policy once, and each translation as its original', () => {
		const misdated = PAGES.filter((page) => {
			const found = dates(page.html);
			if (!DATED.has(page.document)) return found.length > 0;
			return found.length !== 1 || found[0] !== dates(original(page).html)[0];
		}).map((page) => `${page.address} ${dates(page.html).join() || 'has no date'}`);

		expect(dates(read(ORIGINAL, 'privacy').html)).toHaveLength(1);
		expect(misdated).toEqual([]);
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
