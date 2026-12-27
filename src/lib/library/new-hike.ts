import type { Catalog } from '#lib/general/catalog.ts';
import type { EditableLine } from '#lib/editor/editable-line.ts';
import { placeKindName } from '#lib/hikes/hike-figures.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { COORDINATE_FACTOR } from '#lib/hikes/polyline.ts';
import type { SharedHike, SharedPlace } from '#lib/hikes/share-document.ts';
import type { LibraryHike, Summary } from './hike-library.ts';

type Snapshot = Omit<LibraryHike, 'id' | 'date' | 'tint'> & {
	date: string | null;
	tint: string | null;
};
export interface Candidate {
	readonly hike: Snapshot;
	/** Distinguish variants made by editing from the original behind the same link. */
	readonly changed: boolean;
	readonly fragment?: string;
	/** Keep the editor’s established key even when refused tracks precede this one. */
	readonly drawableIndex?: number;
	readonly trackName?: string | null;
	/** The file's original labels keep copy identity independent of the display language. */
	readonly trackPlaces?: LibraryHike['places'];
}

// Display-only flags cannot enter a stored record. The original property order
// and English fallback names are also part of older file keys.
export function fileLabels(line: EditableLine, t?: Catalog) {
	const trackPlaces: SharedPlace[] = [];
	const places = line.places.map(({ unnamed, ...place }) => {
		trackPlaces.push(place);
		return unnamed && t ? { ...place, name: placeKindName(place.kind, t) } : place;
	});
	return { trackPlaces, places, title: line.unnamed && t ? t.hike : line.title };
}

export function shared(
	linkId: string,
	hike: SharedHike,
	analysis: LibraryHike['analysis']
): Candidate {
	return {
		changed: false,
		hike: { ...hike, source: { kind: 'link', linkId }, startsAt: null, analysis }
	};
}

export function localDay(instant: Date) {
	const month = String(instant.getMonth() + 1).padStart(2, '0');
	const day = String(instant.getDate()).padStart(2, '0');
	return [String(instant.getFullYear()).padStart(4, '0'), month, day].join('-');
}

// Map gestures can land on any wrapped copy of the world. Keep in-range
// coordinates exactly as supplied, including both spellings of the dateline.
function onGlobe<T extends Coordinate>(point: T): T {
	if (Math.abs(point.longitude) <= 180) return point;
	const longitude = point.longitude % 360;
	return {
		...point,
		longitude: longitude > 180 ? longitude - 360 : longitude < -180 ? longitude + 360 : longitude
	};
}

export function personalCopy(
	{ hike }: Candidate,
	id: string,
	now: Date,
	tint: string
): LibraryHike {
	const { analysis, startsAt } = hike;
	const first =
		startsAt === null
			? undefined
			: hike.route.find((point) => point.seconds !== undefined)?.seconds;
	const date =
		hike.date ??
		localDay(startsAt !== null && first !== undefined ? new Date(startsAt + 1000 * first) : now);
	return {
		...hike,
		id,
		date,
		tint: hike.tint ?? tint,
		route: hike.route.map(onGlobe),
		places: hike.places.map(onGlobe),
		analysis: analysis && {
			...analysis,
			difficultyRuns: analysis.difficultyRuns.map((run) => ({
				...run,
				coordinates: run.coordinates.map(onGlobe)
			}))
		}
	};
}

export function originalKey(source: LibraryHike['source']) {
	switch (source.kind) {
		case 'link':
			return 'link/' + source.linkId;
		case 'trail':
			return 'trail/' + String(source.relationId);
		default:
			return null;
	}
}

const editedPrefix = 'edit/';

export function recoveryCopyId(id: string, fresh: string) {
	return id.startsWith(editedPrefix) ? editedPrefix + fresh : fresh;
}

export function matchCopy(rows: readonly Summary[], key: string) {
	// Before deterministic keys a saved link or relation could have any ID.
	return (
		rows.find((row) => row.id === key) ??
		rows.find((row) => !row.id.startsWith(editedPrefix) && originalKey(row.source) === key)
	);
}

type Digest = (text: string) => Promise<string>;
// Bound serialization work per turn, especially while dragging a cut on
// a large file. A file name alone neither identifies nor distinguishes tracks.
export async function copyKey(candidate: Candidate, digest: Digest, signal: AbortSignal) {
	const { source, route, places, notes, startsAt } = candidate.hike;
	const original = originalKey(source);
	if (original && !candidate.changed) return original;
	const maker = source.kind === 'maker';
	const parts: string[] = [];
	const batch = 2048;
	for (let i = 0; i < route.length; i += batch) {
		signal.throwIfAborted();
		const points = route.slice(i, i + batch).map((point) => {
			const { latitude, longitude, elevation, seconds, startsSegment, inferred } = onGlobe(point);
			// A drawing reopens at the precision of its address. Heights and
			// recovered names are handled separately from the shape.
			return maker
				? [Math.round(latitude * COORDINATE_FACTOR), Math.round(longitude * COORDINATE_FACTOR)]
				: [latitude, longitude, elevation, seconds, !!startsSegment, !!inferred];
		});
		parts.push(await digest(JSON.stringify(points)));
	}
	const identity =
		source.kind === 'file'
			? [
					candidate.drawableIndex ?? source.track,
					startsAt,
					candidate.trackName,
					notes,
					candidate.trackPlaces ?? places
				]
			: (original ?? [
					candidate.fragment,
					places.map(({ latitude, longitude, name, kind }) => [
						Math.round(latitude * COORDINATE_FACTOR),
						Math.round(longitude * COORDINATE_FACTOR),
						name,
						kind
					])
				]);
	return (maker ? 'maker/' : editedPrefix) + (await digest(JSON.stringify([identity, parts])));
}
