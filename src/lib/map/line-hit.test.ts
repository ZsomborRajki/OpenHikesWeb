import { describe, expect, it } from 'vitest';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { candidateLines, linePointAt, type ScreenPoint } from './line-hit.ts';
import type { MapLine } from './map-surface.ts';

/** A screen where a degree is 100 pixels, east to the right and north up. */
function project({ latitude, longitude }: Coordinate): ScreenPoint {
	return { x: longitude * 100, y: -latitude * 100 };
}

function line(id: string, pieces: Coordinate[][], overrides: Partial<MapLine> = {}): MapLine {
	return {
		id,
		pieces,
		color: null,
		role: 'route',
		pattern: 'solid',
		stretches: [],
		pressable: true,
		...overrides
	};
}

const at = (longitude: number, latitude = 0): Coordinate => ({ latitude, longitude });
const ACROSS = line('across', [[at(0), at(1), at(2)]]);

describe('line hit', () => {
	it('prunes distant outlines before projection, keeping order, seams, wraps and the ten pixel halo', () => {
		const far = Array.from({ length: 1000 }, (_, i) =>
			line(String(i), [Array.from({ length: 96 }, (_, j) => at(50 + j / 100))])
		);
		const later = line('later', [[at(0), at(1)]]);
		const seam = line('seam', [[at(179), at(181)]]);
		const wrap = line('wrap', [[at(360), at(361)]]);
		const candidates = candidateLines([...far, ACROSS, later, seam, wrap]);
		const unproject = (x: number, y: number) => at(x / 100, -y / 100);
		expect(candidates({ x: 50, y: 10 }, 0, unproject)).toEqual([ACROSS, later, seam, wrap]);
		expect(candidates({ x: 50, y: 100 }, 0, unproject)).toEqual([]);
		expect(candidates({ x: 18000, y: 0 }, 180, unproject)).toContain(seam);
		expect(candidates({ x: -18000, y: 0 }, -180, unproject)).toContain(seam);
		expect(candidateLines([ACROSS])({ x: 0, y: 0 }, 0, unproject)).toEqual([ACROSS]);
	});
	it('skips empty space inside overlapping route bounds and stops projecting after the first cursor hit', () => {
		const candidates = candidateLines(
			Array.from({ length: 1000 }, (_, i) => line(String(i), [[at(0), at(0, 1), at(1, 1)]]))
		);
		const unproject = (x: number, y: number) => at(x / 100, -y / 100);
		expect(candidates({ x: 50, y: -50 }, 0, unproject)).toEqual([]);
		const point = { x: 10, y: -50 };
		const lines = candidates(point, 0, unproject);
		let projections = 0;
		const hits = candidates(point, 0, unproject, (p) => {
			projections++;
			return project(p);
		});
		expect(hits).toHaveLength(1);
		expect(hits[0]?.id).toBe('0');
		expect(projections).toBe(2);
		expect(candidates({ ...point, x: 10.1 }, 0, unproject, project)).toEqual([]);
		expect(linePointAt(lines, point, project)?.lineId).toBe('999');
	});

	it('finds the point of a line nearest a press beside it, and the segment it is on', () => {
		const point = linePointAt([ACROSS], { x: 150, y: 6 }, project);

		expect(point).toEqual({
			lineId: 'across',
			pieceIndex: 0,
			segmentIndex: 1,
			coordinate: { latitude: 0, longitude: 1.5 }
		});
	});

	it('meets a line within ten pixels of a press, and no further', () => {
		expect(linePointAt([ACROSS], { x: 50, y: 10 }, project)).not.toBeNull();
		expect(linePointAt([ACROSS], { x: 50, y: 10.5 }, project)).toBeNull();
		expect(linePointAt([ACROSS], { x: 209, y: 0 }, project)?.coordinate).toEqual(at(2));
	});

	it('passes over a line nothing may press', () => {
		const quiet = { ...ACROSS, pressable: false };

		expect(linePointAt([quiet], { x: 50, y: 0 }, project)).toBeNull();
	});

	it('says which piece of a line was pressed', () => {
		const cut = line('cut', [
			[at(0), at(1)],
			[at(3), at(4)]
		]);

		expect(linePointAt([cut], { x: 350, y: 2 }, project)).toMatchObject({
			pieceIndex: 1,
			segmentIndex: 0
		});
	});

	it('takes the nearer of two lines', () => {
		const below = line('below', [[at(0, -0.05), at(2, -0.05)]]);

		expect(linePointAt([ACROSS, below], { x: 100, y: 3 }, project)?.lineId).toBe('below');
	});

	it('takes a route over a way it could take instead, where a press is as near both', () => {
		const instead = line('instead', [[at(0), at(2)]], { role: 'alternative' });

		expect(linePointAt([ACROSS, instead], { x: 100, y: 3 }, project)?.lineId).toBe('across');
		expect(linePointAt([instead, ACROSS], { x: 100, y: 3 }, project)?.lineId).toBe('across');
	});

	it('takes the later of two routes a press is as near', () => {
		const again = line('again', [[at(0), at(2)]]);

		expect(linePointAt([ACROSS, again], { x: 100, y: 3 }, project)?.lineId).toBe('again');
	});

	it('meets a piece of one point, and a segment of no length, at that point', () => {
		const dot = line('dot', [[at(1)], [at(3), at(3)], []]);

		expect(linePointAt([dot], { x: 104, y: 0 }, project)?.coordinate).toEqual(at(1));
		expect(linePointAt([dot], { x: 300, y: 4 }, project)?.pieceIndex).toBe(1);
	});
});
