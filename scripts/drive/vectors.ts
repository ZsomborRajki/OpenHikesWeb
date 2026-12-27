/**
 * Format 1 experiment limited to Golden.kt's synthetic records. No importer.
 * Android's LibraryArchiveCodec writes defaults for fingerprints, while
 * DriveHikeCodec omits them on the wire. Even a whole Double needs its .0.
 */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

interface Place {
	id: string;
	lat: number;
	lon: number;
	name?: string;
	note?: string;
}
interface Alternative {
	place: Place;
	writes: Clock;
}
interface Mark {
	writer: string;
	tick: number;
	others?: Clock;
	alternatives?: Alternative[];
}
type Marks = Record<string, Mark>;
interface Walk {
	endReason?: 'recorded';
	id: string;
	startedAtEpochMillis: number;
	endedAtEpochMillis: number;
	distanceMeters: number;
	durationSeconds: number;
	furthestDistanceMeters?: number;
	routeDistanceMeters?: number;
}
interface Hike {
	id: string;
	title: string;
	distanceMeters: number;
	dateEpochMillis: number;
	route: unknown[];
	customName?: string;
	style?: { widthDp: number };
	walks?: Walk[];
	autoFollowEnabled?: boolean;
	places?: Place[];
}
const parts = ['TRAIL', 'NAME', 'STYLE', 'FOLLOW', 'PLACES', 'WALKS'] as const;
type Part = (typeof parts)[number];
type Clock = Record<string, number>;
type Stamps = Partial<Record<Part, { order: number; digest: string }>>;
export interface Revision {
	format: number;
	id: string;
	version: { clock: Clock; parts: Stamps; places?: Marks };
	hike: Hike | null;
}

function archivedPlaces(places: Place[] = []) {
	return places.map(({ id, lat, lon, name, note }) => ({
		id,
		lat,
		lon,
		name: name ?? '',
		note: note ?? '',
		createdAtEpochMillis: 0
	}));
}

function digest(hike: Partial<Hike>) {
	const archive = {
		id: hike.id ?? 'route',
		title: hike.title ?? '',
		customName: hike.customName,
		distanceMeters: hike.distanceMeters ?? 0,
		dateEpochMillis: hike.dateEpochMillis ?? 0,
		style: {
			tintHex: '#1B7F3B',
			borderHex: '',
			widthDp: hike.style?.widthDp ?? 3,
			linePattern: 'directional'
		},
		autoFollowEnabled: hike.autoFollowEnabled ?? true,
		commonsPhotosAsked: false,
		surfaceMetersByCategory: {},
		difficultyMetersByGrade: {},
		route: hike.route ?? [],
		originalRoute: [],
		rawRoute: [],
		places: archivedPlaces(hike.places),
		walks:
			hike.walks?.map((walk) => ({
				id: walk.id,
				startedAtEpochMillis: walk.startedAtEpochMillis,
				endedAtEpochMillis: walk.endedAtEpochMillis,
				distanceMeters: walk.distanceMeters,
				durationSeconds: walk.durationSeconds,
				coveredIntervals: [],
				furthestDistanceMeters: walk.furthestDistanceMeters ?? walk.distanceMeters,
				routeDistanceMeters: walk.routeDistanceMeters ?? walk.distanceMeters,
				endReason: walk.endReason ?? 'ended'
			})) ?? [],
		photos: [],
		pendingCommunityPhotos: []
	};
	const text = JSON.stringify(archive, (key, value: unknown) => {
		if (typeof value === 'number' && Number.isInteger(value) && !key.endsWith('Millis'))
			return (JSON as JSON & { rawJSON: (s: string) => unknown }).rawJSON(String(value) + '.0');
		return value;
	});
	return createHash('sha256').update(text).digest('hex');
}

function fingerprints(hike: Hike) {
	const { title, distanceMeters, dateEpochMillis, route, customName, style, walks } = hike;
	return {
		TRAIL: digest({
			title,
			distanceMeters,
			dateEpochMillis,
			route,
			walks: walks?.filter(isRecording) ?? []
		}),
		NAME: digest(customName === undefined ? {} : { customName }),
		STYLE: digest(style ? { style } : {}),
		FOLLOW: digest({ autoFollowEnabled: hike.autoFollowEnabled ?? true }),
		PLACES: digest({ places: hike.places ?? [] }),
		WALKS: digest(walks ? { walks } : {})
	};
}

function placeDigest(place: Place) {
	return digest({ id: place.id, places: [place] });
}

function withMarks(places: Marks) {
	return Object.keys(places).length ? { places } : {};
}

export function changed(base: Revision | null, hike: Hike | null, writer: string): Revision {
	if (!base && !hike) throw Error('Deletion without a checkpoint');
	const clock = { ...base?.version.clock };
	const tick = (clock[writer] ?? 0) + 1;
	clock[writer] = tick;
	const order = Object.values(clock).reduce((a, b) => a + b);
	const stamps: Stamps = {};
	if (hike) {
		const hashes = fingerprints(hike);
		for (const part of parts) {
			const digest = hashes[part];
			const old = base?.version.parts[part];
			stamps[part] = old?.digest === digest ? old : { order, digest };
		}
	}
	if (base && isDeepStrictEqual(stamps, base.version.parts)) return base;
	const marks = changedMarks(base, hike, writer, tick);
	return { format: 1, id: 'route', version: { clock, parts: stamps, ...withMarks(marks) }, hike };
}

function changedMarks(base: Revision | null, hike: Hike | null, writer: string, tick: number) {
	const marks: Marks = {};
	for (const place of hike?.places ?? []) {
		const key = placeDigest(place);
		marks[key] = base?.version.places?.[key] ?? { writer, tick };
	}
	return marks;
}

function newer(a: Clock, b: Clock) {
	return (
		!isDeepStrictEqual(a, b) && Object.entries(b).every(([writer, n]) => (a[writer] ?? 0) >= n)
	);
}

function stamp(record: Revision, part: Part) {
	const value = record.version.parts[part];
	if (!value) throw Error('Missing stamp');
	return value;
}

function placeValues(record: Revision) {
	const values = new Map<string, Alternative>();
	for (const place of record.hike?.places ?? []) {
		const key = placeDigest(place);
		const mark = record.version.places?.[key];
		if (!mark) throw Error('Missing place mark');
		values.set(key, { place, writes: { ...mark.others, [mark.writer]: mark.tick } });
		for (const other of mark.alternatives ?? []) values.set(placeDigest(other.place), other);
	}
	return { clock: record.version.clock, values };
}

// An absent write counts as removed only on a branch that had already seen it.
function survivingValues(live: Revision[]) {
	const versions = live.map(placeValues);
	const surviving = new Map<string, Alternative>();
	for (const { values } of versions) {
		for (const [key, { place, writes }] of values) {
			for (const [writer, tick] of Object.entries(writes)) {
				const removed = versions.some(
					({ clock, values: seen }) =>
						(clock[writer] ?? 0) >= tick && seen.get(key)?.writes[writer] !== tick
				);
				if (!removed) {
					const edit: Alternative = surviving.get(key) ?? { place, writes: {} };
					edit.writes[writer] = tick;
					surviving.set(key, edit);
				}
			}
		}
	}
	return surviving;
}

function markValue({ writes }: Alternative, alternatives: Alternative[]): Mark {
	const [writer] = Object.keys(writes).sort();
	if (!writer) throw Error('Missing writer');
	const { [writer]: tick, ...others } = writes;
	if (!tick) throw Error('Missing tick');
	return {
		writer,
		tick,
		...(Object.keys(others).length ? { others } : {}),
		...(alternatives.length ? { alternatives } : {})
	};
}

function mergePlaces(live: Revision[], preferred: Place[]) {
	const values = survivingValues(live);
	const groups = new Map<string, Alternative[]>();
	for (const key of [...values.keys()].sort().reverse()) {
		const edit = values.get(key);
		if (edit) groups.set(edit.place.id, [...(groups.get(edit.place.id) ?? []), edit]);
	}
	const places: Place[] = [];
	const marks: Marks = {};
	for (const [winner, ...alternatives] of groups.values()) {
		if (!winner) continue;
		places.push(winner.place);
		marks[placeDigest(winner.place)] = markValue(winner, alternatives);
	}
	const positions = new Map(preferred.map(({ id }, index) => [id, index]));
	const position = (id: string) => positions.get(id) ?? preferred.length;
	places.sort((a, b) => position(a.id) - position(b.id) || (a.id < b.id ? -1 : 1));
	return { places, marks };
}

function isRecording(walk: Walk) {
	return walk.endReason === 'recorded';
}

function mergeWalks(live: Revision[], trail: Hike) {
	const recorded = new Set(trail.walks?.filter(isRecording).map(({ id }) => id));
	const walks = new Map<string, Walk>();
	for (const record of live)
		for (const walk of record.hike?.walks ?? []) {
			if (record.hike !== trail && isRecording(walk) && recorded.has(walk.id)) continue;
			if (walks.has(walk.id) && !isDeepStrictEqual(walks.get(walk.id), walk))
				throw Error('Conflicting walk IDs');
			walks.set(walk.id, walk);
		}
	return [...walks.values()].sort(
		(a, b) => a.startedAtEpochMillis - b.startedAtEpochMillis || (a.id < b.id ? -1 : 1)
	);
}

function newest(live: Revision[], part: Part) {
	const winner = live.reduce((a, b) => {
		const x = stamp(a, part),
			y = stamp(b, part);
		return x.order > y.order || (x.order === y.order && x.digest > y.digest) ? a : b;
	});
	if (!winner.hike) throw Error('Missing hike');
	return winner.hike;
}

function liveHike(live: Revision[]) {
	const trail = newest(live, 'TRAIL');
	const { id, title, distanceMeters, dateEpochMillis, route } = trail;
	const { customName } = newest(live, 'NAME');
	const { style } = newest(live, 'STYLE');
	const { autoFollowEnabled } = newest(live, 'FOLLOW');
	const { places, marks } = mergePlaces(live, newest(live, 'PLACES').places ?? []);
	const walks = mergeWalks(live, trail);
	const hike = {
		id,
		title,
		distanceMeters,
		dateEpochMillis,
		route,
		...(customName !== undefined ? { customName } : {}),
		...(style ? { style } : {}),
		...(autoFollowEnabled === false ? { autoFollowEnabled } : {}),
		...(places.length ? { places } : {}),
		...(walks.length ? { walks } : {})
	};
	return { hike, marks };
}

export function merge(...records: Revision[]): Revision {
	if (!records.length) throw Error('No evidence of deletion');
	const current = records.filter(
		(b) => !records.some((a) => newer(a.version.clock, b.version.clock))
	);
	if (current.length === 1 && current[0]) return current[0];
	const clock: Clock = {};
	for (const item of current)
		for (const [writer, tick] of Object.entries(item.version.clock)) {
			clock[writer] = Math.max(clock[writer] ?? 0, tick);
		}
	const live = current.filter((item) => item.hike !== null);
	const { hike, marks } = live.length ? liveHike(live) : { hike: null, marks: {} };
	const stamps: Stamps = {};
	if (hike) {
		const hashes = fingerprints(hike);
		for (const part of parts)
			stamps[part] = {
				digest: hashes[part],
				order: Math.max(...live.map((item) => stamp(item, part).order))
			};
	}
	return { format: 1, id: 'route', version: { clock, parts: stamps, ...withMarks(marks) }, hike };
}
