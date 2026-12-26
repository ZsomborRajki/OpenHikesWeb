import { describe, expect, it } from 'vitest';
import { MAXIMUM_DOCUMENT_BYTES, parseShareDocument } from '#lib/hikes/share-document.ts';
import { publicRoute, routeBytes } from './route.ts';

const description = { title: 'Hill', date: '2026-01-02', sharedBy: null, notes: null };
const fix = { latitude: 45, longitude: 10 };
function encode(route: unknown[], places: unknown = []) {
	const bytes = new TextEncoder().encode(JSON.stringify({ route, places }));
	return publicRoute(bytes, description, 1800000000);
}
function decode(route: unknown[], places: unknown = []) {
	const { data } = encode(route, places);
	expect(data.length).toBeLessThanOrEqual(MAXIMUM_DOCUMENT_BYTES);
	const result = parseShareDocument(new TextDecoder().decode(data));
	if (!result.ok) throw new Error(result.reason);
	return result.hike;
}

describe('Community route conversion', () => {
	it('carries a rejected pause, cleans heights per run and publishes only relative times and approved place fields', () => {
		const place = {
			...fix,
			id: '00000000-0000-0000-0000-000000000001',
			name: ' ',
			note: ' hi ',
			symbol: 'Water',
			osmTags: { unused: 'private' }
		};
		const hike = decode(
			[
				{ ...fix, elevation: 400, timestamp: 10 },
				{ ...fix, elevation: 0, timestamp: 15 },
				{ ...fix, elevation: 400, timestamp: 13 },
				{ ...fix, boundary: 'paused', latitude: 87 },
				{ ...fix, longitude: 12, elevation: 0, timestamp: 20 },
				{ ...fix, longitude: 12, elevation: -9999, timestamp: 1e11 }
			],
			[
				{ ...place, latitude: 90 },
				place,
				place,
				{ id: '12345678-1234-1234-1234-1234567890ac', ...fix, name: 'Plain' }
			]
		);
		expect(hike.places).toEqual([
			{ ...fix, name: 'Place', note: 'hi', kind: 'water' },
			{ ...fix, name: 'Plain', note: null, kind: 'pin' }
		]);
		expect(hike.route.map((p) => p.elevation)).toEqual([400, 400, 400, 0, 0]);
		expect(hike.route.map((p) => p.seconds)).toEqual([0, 5, 5, 10, 10]);
		expect(hike.route[3]?.startsSegment).toBe(true);
		expect(hike.figures.distanceMeters).toBe(0);
	});
	it('measures before fitting a half-million-point recording and keeps the turn, lone fix and two-point run', () => {
		const points: unknown[] = Array.from({ length: 499997 }, (_, i) => ({
			latitude: 45,
			longitude: 10 + Math.min(i, 499996 - i) / 1e5,
			timestamp: i,
			elevation: 200 + (i % 10)
		}));
		points.push(
			{ ...fix, boundary: 'paused' },
			{ ...fix, latitude: 47, boundary: 'paused' },
			{ ...fix, latitude: 48 }
		);
		const hike = decode(points);
		expect(hike.route.length).toBeLessThan(150000);
		expect(
			hike.route.some(
				(p) => p.longitude === 12.49998 && p.seconds === 249998 && p.elevation === 208
			)
		).toBe(true);
		expect(hike.route.slice(-4).map((p) => [p.latitude, p.startsSegment])).toEqual([
			[45, undefined],
			[45, true],
			[47, true],
			[48, undefined]
		]);
		expect(hike.figures.durationSeconds).toBe(499996);
		expect(hike.figures.distanceMeters).toBeGreaterThan(500000);
	}, 30000);
	it('rejects budgets before cleaning and refuses a line when the anchor floor exceeds either limit', () => {
		expect(() => publicRoute(new Uint8Array(routeBytes + 1), description, 1)).toThrow();
		expect(() => encode(Array.from({ length: 500001 }, () => ({ latitude: 90 })))).toThrow();
		for (const length of [150001, 100000])
			expect(() =>
				encode(Array.from({ length }, () => ({ ...fix, boundary: 'paused' })))
			).toThrow();
		expect(() => encode([fix, { ...fix, latitude: 90 }])).toThrow();
		expect(() => encode([fix, { ...fix, boundary: 'unknown' }])).toThrow();
	}, 30000);
	it('fills between sparse heights and times by distance and drops malformed places independently', () => {
		const hike = decode(
			[
				{ ...fix, elevation: 5, timestamp: 100 },
				{ ...fix, latitude: 46 },
				{ ...fix, latitude: 48, elevation: 8, timestamp: 400 }
			],
			['bad']
		);
		expect(hike.route[1]).toMatchObject({ seconds: 100, elevation: 6 });
		expect(hike.places).toEqual([]);
		expect(decode([fix, fix]).kind).toBe('trail');
	});

	it('fills sparse streams on the original positions before either sample can be dropped', () => {
		const points = Array.from({ length: 200000 }, (_, i) => ({
			...fix,
			longitude: 10 + i / 1e6,
			...(i === 1 ? { timestamp: 100, elevation: 5 } : {}),
			...(i === 4 ? { timestamp: 400, elevation: 8 } : {})
		}));
		const hike = decode(points);
		expect(hike.figures.durationSeconds).toBe(300);
		expect(hike.route[0]).toMatchObject({ seconds: 0, elevation: 5 });
		expect(hike.route.at(-1)).toMatchObject({ seconds: 300, elevation: 8 });
		expect(hike.route.find((p) => p.longitude === 10.000002)).toMatchObject({
			seconds: 100,
			elevation: 6
		});
	}, 30000);
});
