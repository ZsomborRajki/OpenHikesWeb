import type { Catalog } from '#lib/general/catalog.ts';
// Android LibraryArchiveFormat.kt v1. Project a hike onto the fields
// My Hikes can display. Never follow URLs or open the photo originals.
import { recordArray } from '../record-array.ts';
import { recordJson, smallJson } from './json.ts';
import * as z from 'zod/mini';
import { editedFigures } from '#lib/editor/edited-figures.ts';
import { placeKindName } from '#lib/hikes/hike-figures.ts';
import type { LibraryHike } from '../hike-library.ts';
import { localDay } from '../new-hike.ts';
import { requireValid, type Zip } from './zip.ts';

const id = z.string().check(z.regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/));
const time = z.int().check(z.gte(-62135596800000), z.lte(253402300799999));
const meters = z.number().check(z.nonnegative());
const coordinates = {
	lat: z.number().check(z.gte(-90), z.lte(90)),
	lon: z.number().check(z.gte(-180), z.lte(180)),
	ele: z.nullish(z.number())
};
const route = recordArray(
	z.object({
		...coordinates,
		time: z.nullish(time),
		boundary: z.nullish(z.literal('PAUSED')),
		provenance: z.nullish(z.literal('INFERRED'))
	})
).check(z.maxLength(500000));
const text = z.nullish(z.string());
const record = z.object({
	id,
	title: z.string(),
	customName: text,
	dateEpochMillis: time,
	distanceMeters: meters,
	durationSeconds: z.nullish(meters),
	style: z.optional(z.object({ tintHex: z.string() })),
	trackDescription: text,
	author: text,
	route,
	originalRoute: z.optional(route),
	rawRoute: z.optional(route),
	rawRoutePointCount: z.nullish(z.int()),
	places: z.optional(
		recordArray(z.object({ ...coordinates, id, name: text, symbol: text, note: text }))
	),
	walks: z.optional(
		recordArray(
			z.object({
				id,
				startedAtEpochMillis: time,
				endedAtEpochMillis: time,
				distanceMeters: meters,
				durationSeconds: meters
			})
		)
	),
	photos: z.optional(
		recordArray(
			z.object({ id, file: z.nullish(z.string().check(z.regex(/^photos\/[0-9]+\.[a-zA-Z0-9]+$/))) })
		)
	)
});
type AndroidHike = z.infer<typeof record>;

function line(points: AndroidHike['route']): NonNullable<LibraryHike['original']> {
	requireValid(points.length >= 2);
	const startsAt = points.find((p) => p.time !== null && p.time !== undefined)?.time ?? null;
	const route = points.map(({ lat, lon, ele, time, boundary, provenance }) => ({
		latitude: lat,
		longitude: lon,
		...(ele === null || ele === undefined ? {} : { elevation: ele }),
		...(time === null || time === undefined || startsAt === null
			? {}
			: { seconds: (time - startsAt) / 1000 }),
		...(boundary ? { startsSegment: true } : {}),
		...(provenance ? { inferred: true } : {})
	}));
	const figures = editedFigures(route, { lineLengthMeters: 0, hikeDistanceMeters: 0 });
	return {
		route,
		figures,
		startsAt,
		analysis: null,
		kind: startsAt === null ? 'trail' : 'walk',
		recorded: false
	};
}

function words(value: string | null | undefined) {
	const trimmed = value?.trim();
	if (!trimmed) return null;
	return trimmed;
}

function project(hike: AndroidHike, index: number, t?: Catalog): LibraryHike {
	const current = line(hike.route);
	const { originalRoute, distanceMeters, durationSeconds } = hike;
	return {
		...current,
		...(originalRoute?.length ? { original: line(originalRoute) } : {}),
		figures: {
			...current.figures,
			distanceMeters,
			durationSeconds: durationSeconds ?? current.figures.durationSeconds
		},
		id: 'android/' + hike.id,
		source: { kind: 'file', name: 'OpenHikes Android', track: index - 1 },
		title: words(hike.customName) ?? hike.title,
		notes: hike.trackDescription ?? null,
		sharedBy: words(hike.author),
		date: localDay(new Date(hike.dateEpochMillis)),
		tint: (hike.style?.tintHex ?? '#1B7F3B').replace(/^#[a-fA-F0-9]{2}([a-fA-F0-9]{6})$/, '#$1'),
		places: (hike.places ?? []).map(({ lat, lon, name, symbol, note }) => {
			const kind = words(symbol)?.toLowerCase() ?? 'place';
			return {
				latitude: lat,
				longitude: lon,
				kind,
				name: words(name) ?? placeKindName(kind, t),
				note: note ?? null
			};
		})
	};
}

// A failed Android photo read can leave a partial entry without a
// reference. It still counts in the completion record. Verify every byte.
async function photoEntries(zip: Zip, dir: string, next: number) {
	const found = new Set<string>();
	for (let i = next; i < zip.paths.length; i++) {
		const path = zip.paths[i] ?? '';
		if (!path.startsWith(dir + 'photos/')) break;
		const file = path.slice(dir.length);
		requireValid(/^photos\/[0-9]+\.[a-zA-Z0-9]+$/.test(file));
		await zip.take(path);
		found.add(file);
	}
	return found;
}

const completion = z.strictObject({
	hikeCount: z.int().check(z.nonnegative()),
	photoCount: z.int().check(z.nonnegative())
});
export async function androidHikes(zip: Zip, plannedCount: number, t?: Catalog) {
	// The Android exporter skips a hike deleted after it wrote the manifest.
	const end = 'library-complete.json';
	requireValid(zip.paths.at(-1) === end);
	const { hikeCount, photoCount } = completion.parse(smallJson(await zip.read(end)));
	requireValid(hikeCount <= plannedCount);
	const rows: LibraryHike[] = [];
	let photos = 0;
	let next = 1;
	for (let index = 1; index <= hikeCount; index++) {
		const dir = 'hikes/' + String(index) + '/';
		const path = dir + 'hike.json';
		const hike = record.parse(recordJson(await zip.read(path)));
		requireValid(
			hike.rawRoutePointCount === null ||
				hike.rawRoutePointCount === undefined ||
				hike.rawRoutePointCount === (hike.rawRoute?.length ?? 0)
		);
		const found = await photoEntries(zip, dir, next);
		next += found.size;
		photos += found.size;
		for (const { file } of hike.photos ?? []) if (file) requireValid(found.delete(file));
		requireValid(zip.paths[next++] === path);
		rows.push(project(hike, index, t));
	}
	requireValid(zip.paths[next] === end && zip.paths.length === next + 1 && photoCount === photos);
	return rows;
}
