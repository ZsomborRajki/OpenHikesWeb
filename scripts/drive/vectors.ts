/**
 * Format 1 experiment limited to Golden.kt's synthetic records. No importer.
 * Android's LibraryArchiveCodec writes defaults for fingerprints, while
 * DriveHikeCodec omits them on the wire. Even a whole Double needs its .0.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { gunzipSync } from 'node:zlib';

interface Walk {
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
}
const parts = ['TRAIL', 'NAME', 'STYLE', 'FOLLOW', 'PLACES', 'WALKS'] as const;
type Part = (typeof parts)[number];
type Clock = Record<string, number>;
type Stamps = Partial<Record<Part, { order: number; digest: string }>>;
interface Revision {
	format: number;
	id: string;
	version: { clock: Clock; parts: Stamps };
	hike: Hike | null;
}

function digest(hike: Partial<Hike>) {
	const archive = {
		id: 'route',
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
		autoFollowEnabled: true,
		commonsPhotosAsked: false,
		surfaceMetersByCategory: {},
		difficultyMetersByGrade: {},
		route: hike.route ?? [],
		originalRoute: [],
		rawRoute: [],
		places: [],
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
				endReason: 'ended'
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
		TRAIL: digest({ title, distanceMeters, dateEpochMillis, route }),
		NAME: digest(customName === undefined ? {} : { customName }),
		STYLE: digest(style ? { style } : {}),
		FOLLOW: digest({}),
		PLACES: digest({}),
		WALKS: digest(walks ? { walks } : {})
	};
}

export function changed(base: Revision | null, hike: Hike | null, writer: string): Revision {
	if (!base && !hike) throw Error('Deletion without a checkpoint');
	const clock = { ...base?.version.clock };
	clock[writer] = (clock[writer] ?? 0) + 1;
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
	return { format: 1, id: 'route', version: { clock, parts: stamps }, hike };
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

function liveHike(live: Revision[]) {
	function newest(part: Part) {
		const winner = live.reduce((a, b) => {
			const x = stamp(a, part),
				y = stamp(b, part);
			return x.order > y.order || (x.order === y.order && x.digest > y.digest) ? a : b;
		});
		if (!winner.hike) throw Error('Missing hike');
		return winner.hike;
	}
	const walks = new Map<string, Walk>();
	for (const record of live)
		for (const walk of record.hike?.walks ?? []) {
			if (walks.has(walk.id) && !isDeepStrictEqual(walks.get(walk.id), walk))
				throw Error('Conflicting walk IDs');
			walks.set(walk.id, walk);
		}
	const { id, title, distanceMeters, dateEpochMillis, route } = newest('TRAIL');
	const { customName } = newest('NAME');
	const { style } = newest('STYLE');
	const ordered = [...walks.values()].sort(
		(a, b) => a.startedAtEpochMillis - b.startedAtEpochMillis || (a.id < b.id ? -1 : 1)
	);
	return {
		id,
		title,
		distanceMeters,
		dateEpochMillis,
		route,
		...(customName !== undefined ? { customName } : {}),
		...(style ? { style } : {}),
		...(ordered.length ? { walks: ordered } : {})
	};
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
	const hike = live.length ? liveHike(live) : null;
	const stamps: Stamps = {};
	if (hike) {
		const hashes = fingerprints(hike);
		for (const part of parts)
			stamps[part] = {
				digest: hashes[part],
				order: Math.max(...live.map((item) => stamp(item, part).order))
			};
	}
	return { format: 1, id: 'route', version: { clock, parts: stamps }, hike };
}

function read(name: string) {
	const bytes = readFileSync(new URL(`./fixtures/${name}.json.gz`, import.meta.url));
	return JSON.parse(gunzipSync(bytes, { maxOutputLength: 4096 }).toString()) as Revision;
}
export const golden = {
	initial: read('initial'),
	name: read('name'),
	style: read('style'),
	otherName: read('otherName'),
	delete: read('delete'),
	collision: read('collision'),
	joined: read('joined'),
	survivor: read('survivor'),
	sameField: read('sameField'),
	finalDelete: read('finalDelete')
};

export function replay() {
	const initial = changed(null, golden.initial.hike, 'phone');
	const name = changed(initial, golden.name.hike, 'phone');
	const style = changed(initial, golden.style.hike, 'web');
	const otherName = changed(initial, golden.otherName.hike, 'web');
	const removed = changed(initial, null, 'laptop');
	const collision = changed(initial, golden.collision.hike, 'other');
	const survivor = merge(removed, name, initial);
	return {
		initial,
		name,
		style,
		otherName,
		delete: removed,
		collision,
		joined: merge(name, style, initial),
		survivor,
		sameField: merge(otherName, name),
		finalDelete: changed(survivor, null, 'web')
	};
}
