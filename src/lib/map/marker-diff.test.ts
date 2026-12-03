import { describe, expect, it } from 'vitest';
import type { MapMarker } from './map-surface.ts';
import { markerChanges } from './marker-diff.ts';

function stop(id: string, longitude: number, overrides: Partial<MapMarker> = {}): MapMarker {
	return {
		id,
		coordinate: { latitude: 47.7, longitude },
		role: 'stop',
		label: `Stop ${id}`,
		symbol: null,
		glyph: id,
		draggable: true,
		...overrides
	};
}

describe('marker diff', () => {
	it('adds the new, keeps the same and takes away the gone', () => {
		const [one, two, three] = [stop('1', 12.8), stop('2', 12.9), stop('3', 13)];

		expect(markerChanges([one, two], [two, three])).toEqual({
			added: [three],
			changed: [],
			removed: ['1']
		});
	});

	it('moves or relabels a marker it keeps', () => {
		const shown = [stop('1', 12.8), stop('2', 12.9), stop('3', 13)];
		const next = [
			stop('1', 12.85),
			stop('2', 12.9, { label: 'Start', glyph: '1' }),
			stop('3', 13, { role: 'finish', symbol: 'summit' })
		];

		expect(markerChanges(shown, next).changed).toEqual(next);
	});

	it('draws a marker again that became draggable, or stopped being', () => {
		const picture = stop('1', 12.8, { draggable: false });
		const button = stop('1', 12.8);

		expect(markerChanges([picture], [button])).toEqual({
			added: [button],
			changed: [],
			removed: ['1']
		});
	});

	it('changes nothing for the same markers handed over again', () => {
		expect(markerChanges([stop('1', 12.8)], [stop('1', 12.8)])).toEqual({
			added: [],
			changed: [],
			removed: []
		});
	});
});
