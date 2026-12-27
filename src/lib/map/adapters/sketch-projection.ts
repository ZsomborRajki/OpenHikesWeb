//
// The arithmetic of the sketch map: a flat window onto the ground, true to
// scale at its own latitude. Good for a trail, wrong for a continent, and
// that is all the sketch is for.
//

import { longitudeNear, type Bounds, type Coordinate } from '#lib/general/geodesy.ts';
import type { Insets, MapLine } from '../map-surface.ts';

export interface Size {
	readonly width: number;
	readonly height: number;
}

export interface Point {
	readonly x: number;
	readonly y: number;
}

/** Which ground the sketch shows, and where on the page it puts it. */
export interface Viewport {
	/** The coordinate drawn at `origin`. */
	readonly center: Coordinate;
	/** Where `center` lands, in pixels from the sketch's top left corner. */
	readonly origin: Point;
	readonly degreesOfLatitudePerPixel: number;
	/** A degree of longitude is shorter than one of latitude by this factor. */
	readonly longitudeScale: number;
}

const RADIANS_PER_DEGREE = Math.PI / 180;

/** The viewport that fits `bounds` inside the part of `size` that `insets` leave clear. */
export function viewportShowing(bounds: Bounds, size: Size, insets: Insets): Viewport {
	const clearWidth = Math.max(size.width - insets.left - insets.right, 1);
	const clearHeight = Math.max(size.height - insets.top - insets.bottom, 1);
	const center = {
		latitude: (bounds.south + bounds.north) / 2,
		longitude: (bounds.west + bounds.east) / 2
	};
	const longitudeScale = Math.cos(center.latitude * RADIANS_PER_DEGREE);
	return {
		center,
		origin: { x: insets.left + clearWidth / 2, y: insets.top + clearHeight / 2 },
		degreesOfLatitudePerPixel: Math.max(
			(bounds.north - bounds.south) / clearHeight,
			((bounds.east - bounds.west) * longitudeScale) / clearWidth
		),
		longitudeScale
	};
}

export function project(coordinate: Coordinate, viewport: Viewport): Point {
	const { center, origin, degreesOfLatitudePerPixel, longitudeScale } = viewport;
	return {
		x:
			origin.x +
			((longitudeNear(coordinate.longitude, center.longitude) - center.longitude) *
				longitudeScale) /
				degreesOfLatitudePerPixel,
		y: origin.y - (coordinate.latitude - center.latitude) / degreesOfLatitudePerPixel
	};
}

/** The coordinate drawn at `point`: what `project` puts there. */
export function unproject(point: Point, viewport: Viewport): Coordinate {
	const { center, origin, degreesOfLatitudePerPixel, longitudeScale } = viewport;
	return {
		latitude: center.latitude - (point.y - origin.y) * degreesOfLatitudePerPixel,
		longitude:
			center.longitude + ((point.x - origin.x) * degreesOfLatitudePerPixel) / longitudeScale
	};
}

function pixel(value: number) {
	const rounded = value.toFixed(1);
	// Points on opposite sides of the edge can both land on zero.
	return rounded === '-0.0' ? '0.0' : rounded;
}

/** Each piece starts a new path. A single isolated point still needs a stroke. */
export function pathData(pieces: MapLine['pieces'], viewport: Viewport, dots?: Point[]): string {
	const paths: string[] = [];
	for (const piece of pieces) {
		const data: string[] = [];
		let first = '';
		let collapsed = true;
		for (const coordinate of piece) {
			const { x, y } = project(coordinate, viewport);
			const pair = pixel(x) + ',' + pixel(y);
			if (!first) first = pair;
			else if (pair !== first) collapsed = false;
			data.push((data.length ? 'L' : 'M') + pair);
		}
		// Canvas can discard a zero-length subpath. Check after rounding,
		// since several distinct fixes can land on the same tenth of a pixel.
		if (dots && collapsed && first) {
			const [x, y] = first.split(',');
			dots.push({ x: Number(x), y: Number(y) });
		} else paths.push(data.join(' ') + (piece.length === 1 ? 'h0' : ''));
	}
	return paths.join(' ');
}
