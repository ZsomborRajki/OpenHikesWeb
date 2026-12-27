// CuratedTrailDecoding.swift. Grow a run at the tail first, then the
// head. Keep the head's additions backwards until the run is complete,
// so even a relation listed entirely backwards takes one pass.

import { isRepresentable, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import type { TrailRelation } from './trail-cell-file.ts';

// The app's route roles, endpoint precision and minimum connected share.
const MAIN_ROLES = new Set(['', 'main', 'forward', 'backward']);
const PRECISION = 1e7;
const MINIMUM_SHARE = 0.6;

function rounded(value: number): number {
	return Math.sign(value) * Math.round(Math.abs(value) * PRECISION);
}

function key(point: Coordinate): string {
	return `${String(rounded(point.latitude))}/${String(rounded(point.longitude))}`;
}

interface Part {
	readonly points: readonly Coordinate[];
	readonly first: string;
	readonly last: string;
	used: boolean;
}

function partsOf({ ways }: TrailRelation): Part[] {
	const main = ways.filter((way) => MAIN_ROLES.has(way.role));
	const parts: Part[] = [];
	for (const way of main.length > 0 ? main : ways) {
		const points = way.points.filter(isRepresentable);
		const first = points[0];
		const last = points.at(-1);
		if (first !== undefined && last !== undefined && points.length > 1)
			parts.push({ points, first: key(first), last: key(last), used: false });
	}
	return parts;
}

/** Each end lists the ways there in member order, the app's tie break. */
function indexEnds(parts: readonly Part[]): Map<string, Part[]> {
	const ends = new Map<string, Part[]>();
	for (const part of parts) {
		for (const end of [part.first, part.last]) {
			const candidates = ends.get(end) ?? [];
			candidates.push(part);
			ends.set(end, candidates);
		}
	}
	return ends;
}

function grow(ends: ReadonlyMap<string, Part[]>, start: string, head: boolean): Coordinate[] {
	const added: Coordinate[] = [];
	let end = start;
	for (;;) {
		const next = ends.get(end)?.find((part) => !part.used);
		if (next === undefined) return added;
		next.used = true;
		// A closed way can match at both ends. The app turns it over at
		// either end of the run, so the head walks it forward here.
		const backwards = head ? next.first !== end : next.last === end;
		const points = backwards ? [...next.points].reverse() : next.points;
		for (const point of points.slice(1)) added.push(point);
		end = backwards ? next.first : next.last;
	}
}

export function assemble(relation: TrailRelation) {
	const parts = partsOf(relation);
	const ends = indexEnds(parts);
	let best: Coordinate[] = [];
	let longest = 0;
	let total = 0;
	for (const seed of parts) {
		if (seed.used) continue;
		seed.used = true;
		const tail = grow(ends, seed.last, false);
		const head = grow(ends, seed.first, true);
		const run = head.reverse().concat(seed.points, tail);
		const length = pathLengthMeters(run);
		total += length;
		if (length > longest) {
			longest = length;
			best = run;
		}
	}
	return total > 0 && longest / total >= MINIMUM_SHARE
		? { route: best, lengthMeters: longest }
		: null;
}
