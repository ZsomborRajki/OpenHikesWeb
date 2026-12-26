import { describe, it, expect } from 'vitest';
import { routeSigns } from './route-signs.ts';

function line(rank: number, y = 1200) {
	return {
		type: 2 as const,
		geometry: [
			[
				[0, y],
				[4096, y]
			] as [number, number][]
		],
		tags: {
			marks: [{ rank, text: 'E4', icon: 'waymark:4:white', ink: 'black' }],
			members: '[]',
			mask: 8
		}
	};
}
describe('signs along a tiled way', () => {
	it('introduces each network at its map zoom, even on a short line', () => {
		expect(routeSigns([line(3)], 7)).toHaveLength(0);
		expect(routeSigns([line(4)], 7)).toHaveLength(1);
		expect(routeSigns([line(3)], 8)).toHaveLength(1);
		expect(routeSigns([line(2)], 9)).toHaveLength(3);
		expect(routeSigns([line(1)], 11)).toHaveLength(0);
		expect(routeSigns([line(1)], 12)).toHaveLength(1);
	});
	it('avoids repetitions on a shared way and leaves out positions beyond the tile', () => {
		const first = line(4);
		const duplicate = line(4, 1250);
		const placed = routeSigns([first, duplicate, line(4, -4)], 7);
		expect(placed[0]?.geometry).toEqual([[2048, 1200]]);
		expect(placed).toHaveLength(1);
		expect(first.tags).not.toHaveProperty('marks');
	});
});
