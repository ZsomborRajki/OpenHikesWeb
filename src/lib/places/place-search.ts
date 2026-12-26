// TrailPlaceCorridorSearch.swift. With degree squares there is no need
// to pack the route into Overpass circles. Read the one-degree squares
// touched by walked steps. A tree of boxes over consecutive stretches
// lets us skip a whole stretch once a nearer step is known.
import {
	EARTH_RADIUS_METERS,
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

// Bound the transfer and work even on an implausibly long or tangled line.
const MAX_SQUARES = 16;
const LEAF_SIZE = 16;
const radians = Math.PI / 180;
export interface Measure {
	meters: number;
	off: number | null;
}
export type Pause = () => Promise<void> | undefined;
export interface Search {
	readonly tiles: readonly SquareTile[];
	readonly measure: (place: Place) => Measure | null | Promise<Measure | null>;
}

function cells(box: Bounds, add: (x: number, y: number) => boolean): boolean {
	const columns = 360;
	const first = Math.floor(180 + box.west);
	const last = Math.floor(180 + box.east);
	if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last)) return false;
	const row = (lat: number) => Math.min(180 - 1, Math.floor(90 + lat));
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
	if (!cells(bounds, (x, y) => addSquare(tiles, x, y))) return null;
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

interface Branch extends Bounds {
	first: number;
	end: number;
	children?: readonly [Branch, Branch];
}

// Each leaf covers at most sixteen steps. Joining two equally deep
// trees as soon as possible keeps construction linear and interruptible.
function leaf(steps: Step[], first: number): Branch {
	let south = 90,
		north = -90,
		west = Infinity,
		east = -Infinity;
	for (const { from, to, dx } of steps.slice(first)) {
		south = Math.min(south, from.latitude, to.latitude);
		north = Math.max(north, from.latitude, to.latitude);
		west = Math.min(west, from.longitude, from.longitude + dx);
		east = Math.max(east, from.longitude, from.longitude + dx);
	}
	return { first, end: steps.length, south, north, west, east };
}
function join(a: Branch, b: Branch): Branch {
	return {
		first: a.first,
		end: b.end,
		south: Math.min(a.south, b.south),
		north: Math.max(a.north, b.north),
		west: Math.min(a.west, b.west),
		east: Math.max(a.east, b.east),
		children: [a, b]
	};
}
function append(trees: Branch[], branch: Branch) {
	let next = branch;
	for (
		let last = trees.at(-1);
		last && last.end - last.first === next.end - next.first;
		last = trees.at(-1)
	) {
		next = join(last, next);
		trees.pop();
	}
	trees.push(next);
}

// Lower bound on the haversine distance to any point inside this box.
// Minimize each term separately, using the poleward edge for cosine.
function bound(box: Bounds, place: Coordinate): number {
	const { north, south, east, west } = box;
	const x = longitudeNear(place.longitude, (west + east) / 2);
	const dx = Math.max(0, west - x, x - east);
	const dy = Math.max(0, south - place.latitude, place.latitude - north);
	const cosine = Math.cos(Math.max(Math.abs(south), Math.abs(north)) * radians);
	return (
		2 *
		EARTH_RADIUS_METERS *
		Math.sqrt(
			Math.sin((dy * radians) / 2) ** 2 +
				Math.cos(place.latitude * radians) * cosine * Math.sin((dx * radians) / 2) ** 2
		)
	);
}
function visit(
	place: Coordinate,
	steps: Step[],
	branch: Branch,
	best: { off: number; meters: number | null; pin: Coordinate }
) {
	const scale = Math.cos(place.latitude * radians);
	for (const { from, to, dx, dy, length, along } of steps.slice(branch.first, branch.end)) {
		const x = longitudeNear(place.longitude, from.longitude) - from.longitude;
		const y = place.latitude - from.latitude;
		const square = (dx * scale) ** 2 + dy ** 2;
		const ratio = square === 0 ? 0 : (x * dx * scale ** 2 + y * dy) / square;
		const fraction = Math.min(1, Math.max(0, ratio));
		const pin = interpolate(from, to, fraction);
		const distance = distanceMeters(place, pin);
		const meters = along + fraction * length;
		if (
			distance < best.off ||
			(distance === best.off && (best.meters === null || meters < best.meters))
		) {
			best.off = distance;
			best.meters = meters;
			best.pin = pin;
		}
	}
}

async function nearest(place: Coordinate, steps: Step[], root: Branch, pause?: Pause) {
	const best: { off: number; meters: number | null; pin: Coordinate } = {
		off: REACH,
		meters: null,
		pin: place
	};
	const stack = [root];
	let checks = 0;
	while (stack.length) {
		if (checks++ % 128 === 0) {
			const turn = pause?.();
			if (turn) await turn;
		}
		const branch = stack.pop();
		if (!branch || bound(branch, place) > best.off + 1e-6) continue;
		if (branch.children) {
			const [a, b] = branch.children;
			if (bound(a, place) < bound(b, place)) stack.push(b, a);
			else stack.push(a, b);
		} else visit(place, steps, branch, best);
	}
	return best.meters === null ? null : { meters: best.meters, off: best.off, pin: best.pin };
}

export async function corridor(route: readonly RoutePoint[], pause?: Pause) {
	const tiles = new Map<number, SquareTile>();
	const steps: Step[] = [];
	const trees: Branch[] = [];
	let along = 0;
	let count = 0;
	for (const [from, to] of adjacentPairs(route)) {
		if (count++ % 128 === 0) {
			const turn = pause?.();
			if (turn) await turn;
		}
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
		if (!cells(padded(step), (x, y) => addSquare(tiles, x, y))) return null;
		steps.push(step);
		if (steps.length % LEAF_SIZE === 0) append(trees, leaf(steps, steps.length - LEAF_SIZE));
	}
	const remaining = steps.length % LEAF_SIZE;
	if (remaining) trees.push(leaf(steps, steps.length - remaining));
	const root = trees.length ? trees.reduce(join) : null;
	return {
		tiles: [...tiles.values()],
		measure: (place: Coordinate) => (root ? nearest(place, steps, root, pause) : null)
	};
}

// A link holds six decimal places. A square truncates the box center,
// so rounding the same center into a link can differ by one unit.
const UNIT = 0.000001;
export function stopSearch(stops: readonly Coordinate[]) {
	// Give each stop's own square priority over its rounding neighbors.
	const tiles = new Map<number, SquareTile>();
	const points = new Set<string>();
	for (const padding of [0, UNIT]) {
		for (const { latitude, longitude } of stops) {
			cells(
				{
					north: latitude + padding,
					south: latitude - padding,
					west: longitude - padding,
					east: longitude + padding
				},
				(x, y) => {
					tiles.set(y * 360 + x, { zoom: 9, x, y });
					return true;
				}
			);
			if (!padding) continue;
			for (const dy of [-1, 0, 1])
				for (const dx of [-1, 0, 1])
					points.add(positionKey(latitude + dy * UNIT, longitude + dx * UNIT));
		}
	}
	return {
		partial: tiles.size > MAX_SQUARES,
		tiles: [...tiles.values()].slice(0, MAX_SQUARES),
		measure: (place: Place) =>
			points.has(positionKey(place.latitude, place.longitude)) ? { meters: 0, off: null } : null
	};
}
function positionKey(latitude: number, longitude: number) {
	return (
		String(Math.round(latitude / UNIT)) +
		',' +
		String((Math.round(longitude / UNIT) + 540000000) % 360000000)
	);
}
export function samePosition(a: Coordinate, b: Coordinate) {
	return (
		Math.abs(a.latitude - b.latitude) <= UNIT + 1e-12 &&
		Math.abs(longitudeNear(a.longitude, b.longitude) - b.longitude) <= UNIT + 1e-12
	);
}
