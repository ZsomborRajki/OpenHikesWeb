import { fill, type Catalog } from '#lib/general/catalog.ts';
import * as z from 'zod/mini';
import { parseShareDocument } from '#lib/hikes/share-document.ts';

const text = z.string().check(z.refine((value) => value.trim() !== '' && value.isWellFormed()));
const opaque = z.string().check(z.regex(/^[A-Za-z0-9_-]{1,4096}$/));
export const author = z.object({
	authorID: z.string().check(z.regex(/^(?:web-)?[a-f0-9]{64}$/)),
	authorName: z.pipe(
		z.string(),
		z.transform((value) => value.trim())
	)
});
export type Author = z.infer<typeof author>;
const point = z.object({
	latitude: z.number().check(z.gte(-90), z.lte(90)),
	longitude: z.number().check(z.gte(-180), z.lte(180))
});
const day = z.nullable(z.iso.date());
const listing = z.object({
	...author.shape,
	...point.shape,
	id: text.check(
		z.maxLength(255),
		z.refine((id) => !id.includes('\0') && id !== '.' && id !== '..')
	),
	title: text,
	hikeDate: day,
	distanceMeters: z.number().check(z.nonnegative()),
	photoCount: z.int().check(z.nonnegative()),
	publishedAt: z.number()
});
export type Listing = z.infer<typeof listing>;
const next = z.nullable(opaque);
export const listings = z.object({ items: z.array(listing).check(z.maxLength(50)), next });
export const outlines = z.object({
	items: z.array(z.object({ id: text, outline: z.nullable(z.array(point)) })).check(z.maxLength(50))
});
const set = z.object({
	...author.shape,
	id: opaque,
	takenOn: day,
	photos: z.array(z.object({ coordinate: z.nullable(point) }))
});
export const photos = z.object({ items: z.array(set).check(z.maxLength(50)), next });
export type PhotoPage = z.infer<typeof photos>;
const detail = z.object({ listing, document: z.unknown(), photos });
export function publication(id: string, value: unknown) {
	const data = detail.parse(value);
	const result = parseShareDocument(JSON.stringify(data.document));
	if (
		!result.ok ||
		id !== data.listing.id ||
		result.hike.title !== data.listing.title ||
		result.hike.date !== (data.listing.hikeDate ?? '0001-01-01')
	)
		throw new Error('Invalid publication');
	return {
		listing: data.listing,
		photos: data.photos,
		hike: { ...result.hike, sharedBy: data.listing.authorName || null }
	};
}

// A distinct, canonical segment even for names containing slashes, escapes or Unicode.
export function publicKey(id: string) {
	return (
		'h-' + Array.from(new TextEncoder().encode(id), (b) => b.toString(16).padStart(2, '0')).join('')
	);
}
export const publicSegment = /^h-(?:[a-f0-9]{2}){1,765}$/;
export function publicID(key: string) {
	if (!publicSegment.test(key)) return null;
	const id = new TextDecoder('utf-8', { ignoreBOM: true }).decode(
		Uint8Array.from(key.slice(2).match(/../g) ?? [], (pair) => parseInt(pair, 16))
	);
	return publicKey(id) === key && listing.shape.id.safeParse(id).success ? id : null;
}

export function report(t: Catalog, id: string, setID?: string) {
	const key = publicKey(id);
	const body = setID
		? fill(t.reportPhotosBody, { id: key, set: setID })
		: fill(t.reportBody, { id: key });
	return (
		'mailto:zsombor.rajki@gmail.com?subject=' +
		encodeURIComponent(t.reportSubject) +
		'&body=' +
		encodeURIComponent(body)
	);
}

export function previewAddress({ pathname, search }: Pick<URL, 'pathname' | 'search'>) {
	if (pathname === '/' || pathname === '/trails') return search === '?community';
	const key = /^\/community\/([^/]+)$/.exec(pathname)?.[1];
	return !search && !!key && publicID(key) !== null;
}
