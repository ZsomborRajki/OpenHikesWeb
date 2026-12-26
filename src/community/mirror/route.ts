// CommunityRoutePayload and HikeLinkLine (OpenHikes 655b33a). Only the
// projection to share v1 survives. In particular no absolute point times,
// place IDs, OSM tags, provenance or motion flags go into the bucket.
import { editedFigures } from '#lib/editor/edited-figures.ts';
import { boundedText, boundedTitle } from '#lib/general/bounded-text.ts';
import { isRepresentable } from '#lib/general/geodesy.ts';
import { withoutSpikes, type GpxPoint } from '#lib/hikes/gpx/gpx-points.ts';
import { routePieceRanges, type RoutePoint } from '#lib/hikes/route.ts';
import { legMeters, routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import {
	MAXIMUM_DOCUMENT_BYTES,
	parseShareDocument,
	type SharedPlace
} from '#lib/hikes/share-document.ts';
import { encodeLine, MAXIMUM_POINTS } from '#lib/hikes/share-line.ts';
import { check, fields, json, list, number, position, string } from './checks.ts';

export const routeBytes = 64 * 1024 * 1024;
const encoder = new TextEncoder();

function at<T>(values: T[], index: number): T {
	const value = values[index];
	check(value !== undefined);
	return value;
}

function point(item: unknown) {
	const p = fields(item);
	check(
		(p.motion ?? 'nonPedestrian') === 'nonPedestrian' && (p.provenance ?? 'inferred') === 'inferred'
	);
	check((p.boundary ?? 'paused') === 'paused');
	return p;
}

function clean(raw: readonly unknown[], now: number) {
	check(raw.length <= 500_000);
	const points: RoutePoint[] = [];
	let run: GpxPoint[] = [];
	function flush() {
		for (const [i, p] of withoutSpikes(run).entries()) {
			points.push({
				latitude: p.latitude,
				longitude: p.longitude,
				...(p.time === null ? {} : { seconds: p.time }),
				...(p.elevation === null ? {} : { elevation: p.elevation }),
				...(i === 0 && points.length ? { startsSegment: true } : {})
			});
		}
		run = [];
	}
	for (const item of raw) {
		const p = point(item);
		if (p.boundary === 'paused') flush();
		const fix = position(p);
		const elevation = number(p.elevation ?? -9999);
		// Swift JSON dates count from 2001. PlausibleTimestamp accepts 1990 through tomorrow.
		const seconds = number(p.timestamp ?? -978307200) + 978307200;
		if (isRepresentable(fix))
			run.push({
				...fix,
				elevation: elevation >= -500 && elevation <= 9000 ? elevation : null,
				time: seconds >= 631152000 && seconds <= now + 86400 ? seconds : null
			});
	}
	flush();
	check(points.length >= 2);
	return points;
}

function readPlaces(raw: unknown): SharedPlace[] {
	const seen = new Set<string>();
	const result: SharedPlace[] = [];
	try {
		// GPXImport.maximumPlaces is spent before filtering.
		for (const item of list(raw).slice(0, 200)) {
			const p = fields(item);
			const id = string(p.id).toLowerCase();
			check(/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(id));
			const fix = position(p);
			if (!isRepresentable(fix) || seen.has(id)) continue;
			seen.add(id);
			const symbol = string(p.symbol ?? '').toLowerCase();
			const kind = [
				'camp',
				'caution',
				'junction',
				'parking',
				'shelter',
				'summit',
				'viewpoint',
				'water'
			].includes(symbol)
				? symbol
				: 'pin';
			result.push({
				...fix,
				name: boundedTitle(string(p.name)) ?? 'Place',
				kind,
				note: boundedText(string(p.note ?? ''), 1024)
			});
		}
	} catch {
		return [];
	}
	for (const length of [1024, 256, 64, 0]) {
		const cut = result.map((p) => ({ ...p, note: boundedText(p.note, length) }));
		if (encoder.encode(JSON.stringify(cut)).length <= MAXIMUM_DOCUMENT_BYTES / 2) return cut;
	}
	return [];
}

// Retain each run and the point furthest from its start. A stride alone
// can collapse an out-and-back into two identical endpoints.
function anchors(route: RoutePoint[]) {
	const keep = new Set<number>();
	for (const { start, end } of routePieceRanges(route)) {
		keep.add(start);
		keep.add(end - 1);
		const first = at(route, start);
		let furthest = start;
		let distance = 0;
		for (let i = start + 1; i < end; i++) {
			const meters = legMeters(first, at(route, i));
			if (meters > distance) {
				distance = meters;
				furthest = i;
			}
		}
		keep.add(furthest);
	}
	return keep;
}

function sample(route: RoutePoint[], keep: Set<number>, budget: number) {
	if (budget >= route.length) return route;
	const remaining = route.length - keep.size;
	let balance = 0;
	return route.filter((_, i) => {
		if (keep.has(i)) return true;
		balance += budget - keep.size;
		if (balance < remaining) return false;
		balance -= remaining;
		return true;
	});
}

function fill(points: RoutePoint[], key: 'elevation' | 'seconds', distances: number[]) {
	const values: number[] = [];
	let last = -1;
	for (const [index, p] of points.entries()) {
		const next = p[key];
		if (next === undefined) continue;
		const previous = values[last] ?? next;
		const from = distances[last] ?? 0;
		const span = at(distances, index) - from;
		for (let i = last + 1; i < index; i++) {
			const fraction = span > 0 ? (at(distances, i) - from) / span : 0;
			values.push(previous + (next - previous) * fraction);
		}
		values.push(next);
		last = index;
	}
	if (last >= 0) while (values.length < points.length) values.push(at(values, last));
	return values;
}

function aligned(points: RoutePoint[], walk: boolean) {
	let distance = 0;
	const distances = points.map((p, i) => {
		if (i > 0) distance += legMeters(at(points, i - 1), p);
		return distance;
	});
	const heights = fill(points, 'elevation', distances);
	const times = fill(points, 'seconds', distances);
	const start = times[0] ?? 0;
	const timed = walk && (times.at(-1) ?? 0) > start;
	let seconds = 0;
	return points.map(({ latitude, longitude, startsSegment }, i) => {
		seconds = Math.max(seconds, Math.round((times[i] ?? start) - start));
		const h = heights[i];
		return {
			latitude,
			longitude,
			...(startsSegment ? { startsSegment } : {}),
			...(h === undefined ? {} : { elevation: (Math.sign(h) * Math.round(Math.abs(h) * 10)) / 10 }),
			...(timed ? { seconds } : {})
		};
	});
}

interface Description {
	title: string;
	date: string;
	sharedBy: string | null;
	notes: string | null;
}

export function publicRoute(
	bytes: Uint8Array,
	description: Description,
	now: number,
	titleReserve = 0
) {
	check(bytes.length <= routeBytes);
	const budgetBytes = MAXIMUM_DOCUMENT_BYTES - titleReserve;
	const raw = fields(json(bytes));
	const route = clean(list(raw.route), now);
	const keep = anchors(route);
	check(keep.size <= MAXIMUM_POINTS);
	const distance = routeLengthMeters(route);
	const figures = editedFigures(route, {
		lineLengthMeters: distance,
		hikeDistanceMeters: distance
	});
	const kind = figures.durationSeconds === null ? 'trail' : 'walk';
	const header = {
		format: 'openhikes.share',
		version: 1,
		...description,
		kind,
		recorded: false,
		tint: '#297A53',
		figures,
		places: readPlaces(raw.places ?? [])
	};
	// Only the omitted points may have clocks or heights. Interpolate once
	// along the complete geometry before taking any stride.
	const full = aligned(route, kind === 'walk');
	let budget = Math.min(route.length, MAXIMUM_POINTS);
	for (;;) {
		const text = JSON.stringify({
			...header,
			line: encodeLine(sample(full, keep, budget))
		});
		const data = encoder.encode(text);
		if (data.length <= budgetBytes) {
			check(parseShareDocument(text).ok);
			return { data, distance };
		}
		check(budget > keep.size);
		budget = Math.max(keep.size, Math.floor((budget * budgetBytes) / (data.length * 1.05)));
	}
}
