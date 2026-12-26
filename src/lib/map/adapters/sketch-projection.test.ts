import { describe, expect, it } from 'vitest';
import { NO_INSETS } from '../map-surface.ts';
import { pathData, project, unproject, viewportShowing } from './sketch-projection.ts';

const SIZE = { width: 1000, height: 600 };
/** A box on the equator, where a degree is as long east as it is north. */
const WIDE = { south: -1, west: -5, north: 1, east: 5 };
const TALL = { south: -5, west: -1, north: 5, east: 1 };

describe('sketch projection', () => {
	it('projects each piece separately and gives a single point a visible stroke', () => {
		const start = { latitude: 0, longitude: 0 };
		const viewport = {
			center: start,
			origin: { x: 10, y: 20 },
			degreesOfLatitudePerPixel: 0.1,
			longitudeScale: 1
		};
		expect(pathData([[start, { latitude: 1, longitude: 1 }], [start]], viewport)).toBe(
			'M10.0,20.0 L20.0,10.0 M10.0,20.0h0'
		);
	});

	it('puts the middle of the bounds in the middle of the sheet', () => {
		const viewport = viewportShowing(WIDE, SIZE, NO_INSETS);

		expect(project({ latitude: 0, longitude: 0 }, viewport)).toEqual({ x: 500, y: 300 });
	});

	it('fits wide bounds to the width', () => {
		const viewport = viewportShowing(WIDE, SIZE, NO_INSETS);

		expect(project({ latitude: 0, longitude: -5 }, viewport).x).toBeCloseTo(0, 6);
		expect(project({ latitude: 0, longitude: 5 }, viewport).x).toBeCloseTo(1000, 6);
	});

	it('fits tall bounds to the height, north at the top', () => {
		const viewport = viewportShowing(TALL, SIZE, NO_INSETS);

		expect(project({ latitude: 5, longitude: 0 }, viewport).y).toBeCloseTo(0, 6);
		expect(project({ latitude: -5, longitude: 0 }, viewport).y).toBeCloseTo(600, 6);
	});

	it('keeps the bounds clear of the insets', () => {
		const insets = { top: 0, right: 0, bottom: 200, left: 400 };

		const viewport = viewportShowing(WIDE, SIZE, insets);

		expect(project({ latitude: 0, longitude: -5 }, viewport).x).toBeCloseTo(400, 6);
		expect(project({ latitude: 0, longitude: 5 }, viewport).x).toBeCloseTo(1000, 6);
		expect(project({ latitude: 0, longitude: 0 }, viewport).y).toBeCloseTo(200, 6);
	});

	it('draws a degree of longitude shorter away from the equator', () => {
		const northern = { south: 59, west: -1, north: 61, east: 1 };

		const viewport = viewportShowing(northern, SIZE, NO_INSETS);
		const eastward = project({ latitude: 60, longitude: 1 }, viewport).x - viewport.origin.x;
		const northward = viewport.origin.y - project({ latitude: 61, longitude: 0 }, viewport).y;

		expect(eastward / northward).toBeCloseTo(0.5, 6);
	});

	it('draws a trail on the visible side of the date line', () => {
		const viewport = viewportShowing({ ...WIDE, west: 175, east: 185 }, SIZE, NO_INSETS);
		expect(project({ latitude: 0, longitude: -179 }, viewport).x).toBeCloseTo(600);
	});

	it('survives a sheet with no room left', () => {
		const viewport = viewportShowing(
			WIDE,
			{ width: 100, height: 100 },
			{
				top: 80,
				right: 80,
				bottom: 80,
				left: 80
			}
		);

		expect(Number.isFinite(viewport.degreesOfLatitudePerPixel)).toBe(true);
	});

	it('finds the coordinate drawn at a point, where the inset map puts it', () => {
		const northern = { south: 47.6, west: 12.8, north: 47.8, east: 13.1 };
		const viewport = viewportShowing(northern, SIZE, { ...NO_INSETS, left: 384 });
		const coordinate = { latitude: 47.74, longitude: 12.95 };

		const found = unproject(project(coordinate, viewport), viewport);

		expect(found.latitude).toBeCloseTo(coordinate.latitude, 10);
		expect(found.longitude).toBeCloseTo(coordinate.longitude, 10);
		expect(unproject(viewport.origin, viewport)).toEqual(viewport.center);
	});
});
