import { objectAt, type Fields } from '#lib/hikes/document-fields.ts';
import { photoFile, ticket } from './photo-ticket.ts';
import type { Wikimedia } from './wikimedia.ts';

function field(fields: Fields, name: string) {
	if (fields[name] === undefined) return '';
	const { value } = objectAt(fields[name], name);
	if (typeof value !== 'string') throw new Error('Malformed field');
	return value.trim();
}

function license(fields: Fields) {
	const name = field(fields, 'LicenseShortName');
	const url = field(fields, 'LicenseUrl')
		.replace(/^(?:https?:)?\/\//, 'https://')
		.replace(/\/$/, '');
	const code = field(fields, 'License');
	if (field(fields, 'Restrictions')) return null;
	if (name === 'Public domain' && code === 'pd' && field(fields, 'Copyrighted') === 'False' && !url)
		return { license: name, licenseURL: 'https://creativecommons.org/publicdomain/mark/1.0/' };
	if (
		name === 'CC0' &&
		(!code || code === 'cc-zero') &&
		url === 'https://creativecommons.org/publicdomain/zero/1.0'
	)
		return { license: name, licenseURL: url + '/' };
	return attribution(name, code, url);
}

function attribution(name: string, code: string, url: string) {
	const version = /^CC BY (1\.0|2\.0|2\.5|3\.0|4\.0)$/.exec(name)?.[1];
	if (
		!version ||
		(code && code !== 'cc-by-' + version) ||
		url !== 'https://creativecommons.org/licenses/by/' + version
	)
		return null;
	return { license: name, licenseURL: url + '/' };
}

// CommonsPhotoText.swift, with a stricter rule for credit. Decline an
// unreadable name rather than cutting off part of a required attribution.
function plain(html: string) {
	if (html.length > 4096) return '';
	return html
		.replace(/<[^<>]*>/g, ' ')
		.replace(/&#(x?)([0-9a-f]+);/gi, (_, hex: string, digits: string) => {
			const n = Number.parseInt(digits, hex ? 16 : 10);
			return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
		})
		.replaceAll('&amp;', '&')
		.replaceAll('&quot;', '"')
		.replaceAll('&apos;', "'")
		.replaceAll('&nbsp;', ' ')
		.replace(/\s+/gu, ' ')
		.trim();
}

function credit(info: Fields) {
	const fields = objectAt(info.extmetadata, 'metadata');
	const author = plain(field(fields, 'Attribution') || field(fields, 'Artist'));
	const accepted = license(fields);
	if (!accepted || !author || author.length > 512 || /[<>\p{C}]|&(?:lt|gt);/u.test(author))
		return null;
	return { author, ...accepted };
}

function location(info: Fields, page: Fields) {
	if (info.mime !== 'image/jpeg' || typeof info.width !== 'number' || info.width < 640) return null;
	if (typeof info.thumburl !== 'string') throw new Error('Incomplete thumbnail');
	const [address = ''] = info.thumburl.split('?');
	const file = photoFile(address);
	if (info.width > 960 && !address.includes('/commons/thumb/')) return null;
	if (!file || page.title !== 'File:' + file.replaceAll('_', ' ')) return null;
	return { address, file };
}

export async function photograph(service: Wikimedia, page: Fields) {
	if (page.missing === true || page.invalid === true) return null;
	if (!Array.isArray(page.imageinfo)) throw new Error('Missing image information');
	const info = objectAt(page.imageinfo[0], 'image');
	if (info.thumberror !== undefined) throw new Error('No thumbnail');
	const source = location(info, page);
	if (!source) return null;
	const { address, file } = source;
	const by = credit(info);
	if (!by) return null;
	const base = await ticket(service, address);
	return {
		...by,
		title: file.replaceAll('_', ' '),
		page: 'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(file),
		thumbnail: base + '/250',
		image: base + '/960'
	};
}
