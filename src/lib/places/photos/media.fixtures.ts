import type { Candidate } from './media.ts';
export function photo(id = 1, longitude = 8.267868, latitude = 49.349677): Candidate {
	const path =
		'/api/photos/2000000000000.fake' +
		String(id) +
		'.' +
		id.toString(16).padStart(64, 'a') +
		'.' +
		'b'.repeat(43);
	return {
		id,
		latitude,
		longitude,
		title: 'Lake ' + String(id) + '.jpg',
		author: 'Jo ' + String(id),
		page: 'https://commons.wikimedia.org/wiki/File:Lake_' + String(id) + '.jpg',
		license: 'CC BY 4.0',
		licenseURL: 'https://creativecommons.org/licenses/by/4.0/',
		thumbnail: path + '/250',
		image: path + '/960'
	};
}
export const article = {
	title: 'Kienberg',
	language: 'en',
	url: 'https://en.wikipedia.org/wiki/Kienberg',
	extract: 'Kienberg is a mountain.',
	credit: 'Wikipedia contributors',
	license: 'CC BY-SA 4.0',
	licenseURL: 'https://creativecommons.org/licenses/by-sa/4.0/'
};
