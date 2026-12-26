// TrailPlaceCorridorSearch.swift. With degree squares there is no need
// to pack the route into Overpass circles. Index each walked step under
// the twentieths of a degree within reach of it and read their parent
// squares once. Both grids wrap at the date line.
import {
	distanceMeters,
	interpolate,
	longitudeNear,
	type Bounds,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import type { RoutePoint } from '#lib/hikes/route.ts';
import type { MapArea } from '#lib/map/map-surface.ts';
import type { SquareTile } from '#lib/tiles/tile-manifest.ts';
import type { Place } from './place-square.ts';

// TrailPlaceReach and TrailPointQuery.maximumRadiusMeters.
export const REACHES = [50, 500, 1000] as const;
const REACH = REACHES[2];
const AREA_RADIUS = 10_000;
const PAD = REACH / 110_000;
const SCALE = 20;
// Bound the transfer and work even on an implausibly long or tangled line.
const MAX_SQUARES = 16;
const MAX_ENTRIES = 1_000_000;
const MAX_CHECKS = 5_000_000;
const radians = Math.PI / 180;
export interface Measure {
	meters: number;
	off: number | null;
}
export interface Search {
	readonly tiles: readonly SquareTile[];
	readonly measure: (place: Place) => Measure | null;
}

function cells(box: Bounds, scale: number, add: (x: number, y: number) => boolean): boolean {
	const columns = 360 * scale;
	const first = Math.floor((180 + box.west) * scale);
	const last = Math.floor((180 + box.east) * scale);
	if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return false;
	const row = (lat: number) => Math.min(180 * scale - 1, Math.floor((90 + lat) * scale));
	for (let y = row(Math.max(-90, box.south)); y <= row(box.north); y++) {
		for (let x = first; x <= last; x++)
			if (!add(((x % columns) + columns) % columns, y)) return false;
	}
	return true;
}

function addSquare(tiles: Map<number, SquareTile>, x: number, y: number) {
	tiles.set(y * 360 + x, { zoom: 9, x, y });
	return tiles.size <= MAX_SQUARES;
}

export function areaSearch({ bounds, center }: MapArea): Search | null {
	const { north, south, east, west } = bounds;
	const width = (east - west) * Math.cos(center.latitude * radians);
	if (!(north > south && width > 0 && Math.max(north - south, width) * 111_320 <= 2 * AREA_RADIUS))
		return null;
	const tiles = new Map<number, SquareTile>();
	if (!cells(bounds, 1, (x, y) => addSquare(tiles, x, y))) return null;
	return {
		tiles: [...tiles.values()],
		measure: (place) => {
			const b = place.box;
			const turn = longitudeNear(place.longitude, center.longitude) - place.longitude;
			return b.south <= north && b.north >= south && b.west + turn <= east && b.east + turn >= west
				? { meters: distanceMeters(center, place), off: null }
				: null;
		}
	};
}

interface Step {
	from: Coordinate;
	to: Coordinate;
	dx: number;
	dy: number;
	length: number;
	along: number;
}
function padded(step: Step): Bounds {
	const south = Math.min(step.from.latitude, step.to.latitude) - PAD;
	const north = Math.max(step.from.latitude, step.to.latitude) + PAD;
	const cosine = Math.cos(Math.max(Math.abs(south), Math.abs(north)) * radians);
	const pad = PAD / Math.max(0.000001, cosine);
	const start = step.from.longitude;
	return {
		south,
		north,
		west: start + Math.min(0, step.dx) - pad,
		east: start + Math.max(0, step.dx) + pad
	};
}

function nearest(place: Place, steps: readonly Step[]): Measure | null {
	const scale = Math.cos(place.latitude * radians);
	let best: number = REACH;
	let meters = null;
	for (const { from, to, dx, dy, length, along } of steps) {
		const x = longitudeNear(place.longitude, from.longitude) - from.longitude;
		const y = place.latitude - from.latitude;
		const square = (dx * scale) ** 2 + dy ** 2;
		const ratio = square === 0 ? 0 : (x * dx * scale ** 2 + y * dy) / square;
		const fraction = Math.min(1, Math.max(0, ratio));
		const distance = distanceMeters(place, interpolate(from, to, fraction));
		if (distance < best || (meters === null && distance === best)) {
			best = distance;
			meters = along + fraction * length;
		}
	}
	return meters === null ? null : { meters, off: best };
}

export function corridor(route: readonly RoutePoint[]): Search | null {
	const tiles = new Map<number, SquareTile>();
	const index = new Map<number, Step[]>();
	let along = 0;
	let remaining = MAX_ENTRIES;
	for (const [from, to] of adjacentPairs(route)) {
		if (to.startsSegment) continue;
		const length = distanceMeters(from, to);
		const step = {
			from,
			to,
			along,
			length,
			dx: longitudeNear(to.longitude, from.longitude) - from.longitude,
			dy: to.latitude - from.latitude
		};
		along += length;
		const box = padded(step);
		if (!cells(box, 1, (x, y) => addSquare(tiles, x, y))) return null;
		if (
			!cells(box, SCALE, (x, y) => {
				const key = y * 360 * SCALE + x;
				const bucket = index.get(key) ?? [];
				bucket.push(step);
				index.set(key, bucket);
				remaining--;
				return remaining >= 0;
			})
		)
			return null;
	}
	let checks = MAX_CHECKS;
	return {
		tiles: [...tiles.values()],
		measure: (place) => {
			const x = Math.floor((place.longitude + 180) * SCALE) % (360 * SCALE);
			const y = Math.min(180 * SCALE - 1, Math.floor((place.latitude + 90) * SCALE));
			const steps = index.get(y * 360 * SCALE + x) ?? [];
			checks -= steps.length;
			if (checks < 0) throw new RangeError('Too many overlapping steps');
			return nearest(place, steps);
		}
	};
}
