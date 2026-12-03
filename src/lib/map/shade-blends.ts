//
// A shaded line as pieces of one color each, which is all a map can draw:
// where one stretch meets the next in another shade, the color slides from
// one into the other rather than changing at a hard edge, as in the iOS app
// (OpenHikes/Map/Rendering/RouteShadeBlend.swift).
//
// A fade reaches a quarter of the shorter of its two stretches into each of
// them from the point they share, so the color is half one and half the other
// exactly there, and every stretch keeps at least its middle half in its own
// color. A share of the stretches rather than a fixed distance, because a fade
// has to be longer than the line is wide to be seen: steepness stretches are
// hundreds of meters long and fade over a long climb's worth.
//
// MapLibre draws a gradient along a line only as one ramp for a whole layer,
// never one for each fade, so a fade is cut into short pieces, each in the
// color the fade has at its middle. They are measured along the line, which a
// hairpin cannot throw off as it threw off the app's straight gradients. Every
// piece is drawn once, in route order, so a trail that doubles back draws its
// way back over its way out.
//

import { distanceMeters, pathLengthMeters, type Coordinate } from '#lib/general/geodesy.ts';
import { adjacentPairs } from '#lib/general/sequences.ts';
import type { ShadedStretch } from './map-surface.ts';
import { ROUTE_SHADES, type RouteShade } from './route-shade.ts';

/** A color by its sRGB channels, each from 0 to 255. */
export interface Rgb {
	readonly red: number;
	readonly green: number;
	readonly blue: number;
}

/** The color each step of the route scale is drawn in. */
export type ShadePalette = Readonly<Record<RouteShade, Rgb>>;

/** One piece of a shaded line, drawn in one color. */
export interface ShadePiece {
	/** "#rrggbb" */
	readonly color: string;
	readonly coordinates: readonly Coordinate[];
}

/** How far a fade reaches into each of its stretches, as a share of the shorter: the app's `reachShare`. */
const REACH_SHARE = 0.25;
/** How many pieces each half of a fade is cut into: enough steps that the color slides. */
const FADE_STEPS = 8;

/**
 * The palette the design tokens `--route-shade-<step>` give, each read
 * through `token`, or `null` when one is not a color written in hex, as
 * `tokens.css` writes them.
 */
export function shadePalette(token: (name: string) => string): ShadePalette | null {
	const palette: Partial<Record<RouteShade, Rgb>> = {};
	for (const shade of ROUTE_SHADES) {
		const rgb = hexRgb(token(`--route-shade-${shade}`));
		if (rgb === null) return null;
		palette[shade] = rgb;
	}
	return palette as ShadePalette;
}

/** "#rgb" or "#rrggbb" as its channels, or `null` for anything else. */
export function hexRgb(text: string): Rgb | null {
	const digits = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1];
	if (digits === undefined) return null;
	const full = digits.length === 3 ? digits.replace(/./g, '$&$&') : digits;
	const channel = (index: number) => Number.parseInt(full.slice(index, index + 2), 16);
	return { red: channel(0), green: channel(2), blue: channel(4) };
}

/**
 * `stretches` as pieces of one color, in route order: each stretch in its
 * color from `palette`, and a fade wherever it meets the next in another
 * shade.
 */
export function shadePieces(
	stretches: readonly ShadedStretch[],
	palette: ShadePalette
): ShadePiece[] {
	const measured = stretches.map((stretch) => ({
		stretch,
		length: pathLengthMeters(stretch.coordinates)
	}));
	// How far the fade between each stretch and the next reaches into either: none where they do not meet.
	const reaches = Array.from(adjacentPairs(measured), ([previous, next]) =>
		meets(previous.stretch, next.stretch) ? REACH_SHARE * Math.min(previous.length, next.length) : 0
	);
	return measured.flatMap(({ stretch, length }, index) => {
		const color = palette[stretch.shade];
		const cuts: Cut[] = [];
		const previous = stretches[index - 1];
		const head = reaches[index - 1] ?? 0;
		// The second half of the fade from the stretch before, which is half its color at the start.
		if (previous !== undefined && head > 0) {
			cuts.push(...fade(0, head, { from: palette[previous.shade], to: color, first: 0.5 }));
		}
		cuts.push({ meters: head, color });
		const next = stretches[index + 1];
		const tail = reaches[index] ?? 0;
		if (next !== undefined && tail > 0) {
			cuts.push(...fade(length - tail, tail, { from: color, to: palette[next.shade], first: 0 }));
		}
		return cutAt(stretch.coordinates, cuts);
	});
}

/** Where along a line a piece starts, and the color it is drawn in up to the next. */
interface Cut {
	readonly meters: number;
	readonly color: Rgb;
}

/** A half of a fade from one color to another, starting `first` of the way through it. */
interface Fade {
	readonly from: Rgb;
	readonly to: Rgb;
	readonly first: 0 | 0.5;
}

/** The cuts of half a fade over `meters` of line from `start`, each piece in the color at its middle. */
function fade(start: number, meters: number, { from, to, first }: Fade): Cut[] {
	return Array.from({ length: FADE_STEPS }, (_, step) => ({
		meters: start + (meters * step) / FADE_STEPS,
		color: mix(from, to, first + (step + 0.5) / (2 * FADE_STEPS))
	}));
}

/**
 * Whether `next` starts exactly where `previous` ends, in another shade. A
 * stretch after a gap or a pause starts apart from the one before it, and
 * one of the same shade has nothing to fade.
 */
function meets(previous: ShadedStretch, next: ShadedStretch): boolean {
	const end = previous.coordinates.at(-1);
	const start = next.coordinates.at(0);
	return (
		previous.shade !== next.shade &&
		end !== undefined &&
		end.latitude === start?.latitude &&
		end.longitude === start.longitude
	);
}

/**
 * `line` in pieces, one from each of `cuts`, in ascending order, to the next
 * or to the end of the line. A line with no length between two points has
 * no pieces.
 */
function cutAt(line: readonly Coordinate[], cuts: readonly Cut[]): ShadePiece[] {
	const pieces: ShadePiece[] = [];
	let piece: Coordinate[] = [];
	let color: Rgb | null = null;
	let index = 0;
	let traveled = 0;
	for (const [from, to] of adjacentPairs(line)) {
		const leg = distanceMeters(from, to);
		// Each cut on this leg ends the piece so far and starts the next where it falls.
		for (
			let cut = cuts[index];
			cut !== undefined && cut.meters <= traveled + leg;
			cut = cuts[index]
		) {
			const point = between(from, to, leg > 0 ? (cut.meters - traveled) / leg : 0);
			if (color !== null) pieces.push({ color: hex(color), coordinates: [...piece, point] });
			piece = [point];
			color = cut.color;
			index += 1;
		}
		traveled += leg;
		piece.push(to);
	}
	if (color !== null) pieces.push({ color: hex(color), coordinates: piece });
	return pieces;
}

/** The point `fraction` of the way from `from` to `to`. Short legs: a straight line is close enough. */
function between(from: Coordinate, to: Coordinate, fraction: number): Coordinate {
	return {
		latitude: from.latitude + (to.latitude - from.latitude) * fraction,
		longitude: from.longitude + (to.longitude - from.longitude) * fraction
	};
}

/** The color `fraction` of the way from `from` to `to`, in sRGB, as the app fades. */
function mix(from: Rgb, to: Rgb, fraction: number): Rgb {
	const channel = (start: number, end: number) => Math.round(start + (end - start) * fraction);
	return {
		red: channel(from.red, to.red),
		green: channel(from.green, to.green),
		blue: channel(from.blue, to.blue)
	};
}

function hex({ red, green, blue }: Rgb): string {
	return `#${[red, green, blue].map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}
