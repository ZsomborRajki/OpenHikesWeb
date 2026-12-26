import { describe, it, expect, vi } from 'vitest';
import { walk } from './library.fixtures.ts';
import { split } from './records.ts';
import { libraryMap, sketch } from './library-map.ts';
describe('Library map', () => {
	it('shows both sides of the date line together and opens whichever line was pressed', () => {
		const { summary } = split(walk(), '1', crypto.randomUUID());
		const a = {
			...summary,
			outline: [
				{ latitude: 0, longitude: 179 },
				{ latitude: 0, longitude: -179 }
			]
		};
		const b = {
			...summary,
			address: 'other',
			outline: [
				{ latitude: 0, longitude: -179 },
				{ latitude: 0, longitude: -178 }
			]
		};
		const open = vi.fn();
		const map = libraryMap([a, b], open);
		expect(map.frame).toEqual({ west: 179, east: 182, south: 0, north: 0 });
		expect(map.lines.map((line) => line.pressable)).toEqual([true, true]);
		const coordinate = { latitude: 0, longitude: 182 };
		map.interaction.onLinePress?.(
			{ lineId: b.address, pieceIndex: 0, segmentIndex: 0, coordinate },
			coordinate
		);
		expect(open).toHaveBeenCalledWith(b.address);
		expect(libraryMap([], open).frame).toBeNull();
	});
	it('leaves pauses open in both the thumbnail and the map', () => {
		const { summary } = split(walk(), '1', crypto.randomUUID());
		expect(libraryMap([summary], vi.fn()).lines[0]?.pieces.length).toBeGreaterThan(1);
		expect(sketch(summary.outline).match(/M/g)?.length).toBeGreaterThan(1);
		expect(sketch([])).toBe('');
	});
});
