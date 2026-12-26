import { boundedText } from '#lib/general/bounded-text.ts';
import {
	arrayAt,
	numberAt,
	objectAt,
	rawStringAt,
	type Fields
} from '#lib/hikes/document-fields.ts';
import { Retry } from './wikimedia-budget.ts';
import { namedPhoto } from './commons.ts';
import { action, metadata, type Wikimedia } from './wikimedia.ts';

// WikidataQuery.swift. Two preferred languages, then English. Only
// known Wikipedia editions may supply a hostname. A site id uses '_'.
const editions = new Set(
	'ar bg ca cs da de el en es et eu fa fi fr he hi hr hu id it ja ko lt lv mk ms nl nn no pl pt ro ru sk sl sr sv th tr uk vi zh bh als zh-classical zh-min-nan roa-rup bat-smg fiu-vro zh-yue'.split(
		' '
	)
);
const aliases = new Map([
	['bho', 'bh'],
	['gsw', 'als'],
	['lzh', 'zh-classical'],
	['nan', 'zh-min-nan'],
	['nb', 'no'],
	['rup', 'roa-rup'],
	['sgs', 'bat-smg'],
	['vro', 'fiu-vro'],
	['yue', 'zh-yue']
]);

export function languages(input: unknown) {
	if (!Array.isArray(input) || input.length > 10) return null;
	const result = new Set<string>();
	for (const tag of input as unknown[]) {
		if (typeof tag !== 'string' || !/^[a-z]{2,3}(?:-[a-z0-9]{1,8}){0,3}$/i.test(tag)) return null;
		const lower = tag.toLowerCase();
		const [base = ''] = lower.split('-');
		const code = editions.has(lower) ? lower : (aliases.get(base) ?? base);
		if (result.size < 2 && editions.has(code)) result.add(code);
	}
	return [...result.add('en')];
}

function site(code: string) {
	return code.replaceAll('-', '_') + 'wiki';
}

function validTitle(title: string, max: number) {
	return (
		title.trim() !== '' &&
		!/[<>|#\p{C}]/u.test(title) &&
		title !== '.' &&
		title !== '..' &&
		new TextEncoder().encode(title).length <= max
	);
}

function imageName(claims: Fields) {
	if (!claims.P18) return null;
	const statements = arrayAt(claims, 'P18', 'claims').map((item) => objectAt(item, 'statement'));
	for (const rank of ['preferred', 'normal']) {
		for (const statement of statements) {
			if (statement.rank !== rank) continue;
			const snak = objectAt(statement.mainsnak, 'claim');
			if (!snak.datavalue) continue;
			const { value } = objectAt(snak.datavalue, 'file');
			if (typeof value === 'string' && validTitle(value, 240) && /^[^/\\]+\.jpe?g$/i.test(value))
				return value;
		}
	}
	return null;
}

function articleTitle(links: Fields, codes: string[]) {
	for (const code of codes) {
		const link = links[site(code)];
		if (link === undefined) continue;
		const title = rawStringAt(objectAt(link, 'link'), 'title', 'link');
		if (validTitle(title, 255)) return { code, title };
	}
	return null;
}

async function article(
	service: Wikimedia,
	id: string,
	{ code, title }: { code: string; title: string }
) {
	const url = action(code + '.wikipedia.org', {
		prop: 'pageprops|extracts',
		ppprop: 'wikibase_item|disambiguation',
		exintro: '1',
		explaintext: '1',
		exsentences: '3',
		redirects: '1',
		titles: title
	});
	const data = await metadata(service, url);
	const pages = arrayAt(objectAt(data.query, 'article'), 'pages', 'article');
	const page = objectAt(pages[0], 'page');
	if (page.missing === true || numberAt(page, 'ns', 'page', 0) !== 0) return null;
	const props = objectAt(page.pageprops, 'properties');
	if ('disambiguation' in props) return null;
	if (props.wikibase_item !== id) throw new Error('Article mismatch');
	const name = rawStringAt(page, 'title', 'page');
	const extract = boundedText(rawStringAt(page, 'extract', 'page'), 800);
	if (!extract || !validTitle(name, 255) || /[<>]/.test(extract)) return null;
	return {
		language: code,
		title: name,
		extract,
		url: url.origin + '/wiki/' + encodeURIComponent(name.replaceAll(' ', '_')),
		credit: 'Wikipedia contributors',
		license: 'CC BY-SA 4.0',
		licenseURL: 'https://creativecommons.org/licenses/by-sa/4.0/'
	};
}

// Empty MediaWiki dictionaries can arrive as [].
function dictionary(value: unknown) {
	if (Array.isArray(value) && value.length === 0) return {};
	return objectAt(value, 'dictionary');
}

export async function place(service: Wikimedia, id: string, codes: string[]) {
	const url = new URL('https://www.wikidata.org/w/api.php');
	url.search = new URLSearchParams({
		action: 'wbgetentities',
		format: 'json',
		ids: id,
		props: 'sitelinks|claims',
		sitefilter: codes.map(site).join('|')
	}).toString();
	const data = await metadata(service, url);
	const empty = { article: null, photo: null };
	if (data.missing === true) return empty;
	const entity = objectAt(objectAt(data.entities, 'entities')[id], 'entity');
	if ('missing' in entity || 'redirects' in entity) return empty;
	if (entity.id !== id) throw new Error('Entity mismatch');
	const link = articleTitle(dictionary(entity.sitelinks), codes);
	const name = imageName(dictionary(entity.claims));
	const text = link ? await article(service, id, link) : null;
	try {
		return { article: text, photo: name ? await namedPhoto(service, name) : null };
	} catch (error) {
		if (!text) throw error;
		return {
			article: text,
			photo: null,
			photoIncomplete: true,
			retryAfterSeconds: error instanceof Retry ? error.seconds : 30
		};
	}
}
