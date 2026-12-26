import { isCoordinate, type Coordinate } from '#lib/general/geodesy.ts';

export interface Photo {
	author: string;
	title: string;
	page: string;
	license: string;
	licenseURL: string;
	thumbnail: string;
	image: string;
}

export interface Candidate extends Photo, Coordinate {
	id: number;
}

export interface Article {
	title: string;
	language: string;
	url: string;
	extract: string;
	credit: string;
	license: string;
	licenseURL: string;
}

export interface Summary {
	article: Article | null;
	photo: Photo | null;
	photoIncomplete?: boolean;
	retryAfterSeconds?: number;
}

export interface Media {
	watch(path: string, remove: () => void): () => void;
	saveData(): boolean;
	wait(): number;
	photos(square: number, signal: AbortSignal): Promise<Candidate[]>;
	place(id: string, signal: AbortSignal): Promise<Summary>;
	image(path: string, signal: AbortSignal): Promise<Blob | 'changed'>;
}

export const imagePath =
	/^\/api\/photos\/\d{13}\.[\w-]{1,2400}\.[a-f0-9]{64}\.[\w-]{43}\/(250|960)$/;

function text(value: string) {
	return typeof value === 'string' && value.trim().length > 0 && value.length <= 1800;
}

function licensed({ license, licenseURL }: Photo) {
	if (license === 'Public domain')
		return licenseURL === 'https://creativecommons.org/publicdomain/mark/1.0/';
	if (license === 'CC0') return licenseURL === 'https://creativecommons.org/publicdomain/zero/1.0/';
	const version = /^CC BY (1\.0|2\.0|2\.5|3\.0|4\.0)$/.exec(license)?.[1];
	return version && licenseURL === 'https://creativecommons.org/licenses/by/' + version + '/';
}

function valid(photo: Photo) {
	const { author, title, page, thumbnail, image, license } = photo;
	return (
		[author, title, page, thumbnail, image, license].every(
			(v) => typeof v === 'string' && v.trim()
		) &&
		text(author) &&
		text(title) &&
		page ===
			'https://commons.wikimedia.org/wiki/File:' + encodeURIComponent(title.replaceAll(' ', '_')) &&
		imagePath.exec(thumbnail)?.[1] === '250' &&
		image === thumbnail.slice(0, -3) + '960' &&
		licensed(photo)
	);
}

export function checkedPhotos({ photos }: { photos: Candidate[] }) {
	if (
		!Array.isArray(photos) ||
		photos.length > 50 ||
		!photos.every(
			(p) =>
				Number.isSafeInteger(p.id) && p.id > 0 && isCoordinate(p.latitude, p.longitude) && valid(p)
		)
	)
		throw new Error('Invalid photos');
	return photos;
}

function validArticle({ language, title, url, extract, credit, license, licenseURL }: Article) {
	return (
		text(title) &&
		text(extract) &&
		text(language) &&
		/^[a-z-]+$/.test(language) &&
		url ===
			'https://' +
				language +
				'.wikipedia.org/wiki/' +
				encodeURIComponent(title.replaceAll(' ', '_')) &&
		credit === 'Wikipedia contributors' &&
		license === 'CC BY-SA 4.0' &&
		licenseURL === 'https://creativecommons.org/licenses/by-sa/4.0/'
	);
}

export function checkedPlace(answer: Summary) {
	if (
		(answer.article !== null && !validArticle(answer.article)) ||
		(answer.photo !== null && !valid(answer.photo))
	)
		throw new Error('Invalid place');
	return answer;
}
