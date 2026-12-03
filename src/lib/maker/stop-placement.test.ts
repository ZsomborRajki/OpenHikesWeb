import { describe, expect, it } from 'vitest';
import { MAXIMUM_STOPS } from './draft-link.ts';
import { isFull, placementOf, placingStop } from './stop-placement.ts';
import {
	appendingStop,
	draftOf,
	EMPTY_DRAFT,
	fillingField,
	settingReturnsToStart,
	type TrailDraft
} from './trail-draft.ts';
import { stopNamed } from './trail-maker.fixtures.ts';

function drawn(...steps: number[]): TrailDraft {
	return steps.reduce(
		(draft, step, index) => appendingStop(draft, stopNamed(String.fromCharCode(97 + index), step)),
		EMPTY_DRAFT
	);
}

function added(draft: TrailDraft, step: number, onLeg?: number): string[] {
	return placingStop(draft, stopNamed('x', step), placementOf(draft, onLeg)).stops.map(
		(stop) => stop.id
	);
}

describe('where a stop goes', () => {
	it('fills an open field before anything else, the start first', () => {
		const destination = fillingField(EMPTY_DRAFT, 'end', stopNamed('d', 1));

		expect(placementOf(EMPTY_DRAFT, 0)).toEqual({ kind: 'field', role: 'start' });
		expect(placementOf(drawn(0), 0)).toEqual({ kind: 'field', role: 'end' });
		expect(placementOf(destination)).toEqual({ kind: 'field', role: 'start' });
		expect(added(destination, 0)).toEqual(['x', 'd']);
	});

	it('goes into the leg the pointer was on', () => {
		expect(placementOf(drawn(0, 2, 4), 1)).toEqual({ kind: 'leg', index: 1 });
		expect(added(drawn(0, 2, 4), 3, 1)).toEqual(['a', 'b', 'x', 'c']);
	});

	it('goes on the end where the pointer was on no leg, or on a leg that has gone', () => {
		expect(placementOf(drawn(0, 2, 4))).toEqual({ kind: 'end' });
		expect(placementOf(drawn(0, 2, 4), 2)).toEqual({ kind: 'end' });
		expect(added(drawn(0, 2, 4), 9)).toEqual(['a', 'b', 'c', 'x']);
	});

	it('carries a loop on past its last stop, before the way back', () => {
		const loop = settingReturnsToStart(drawn(0, 2, 4), true);

		expect(added(loop, 3)).toEqual(['a', 'b', 'c', 'x']);
		expect(added(loop, 3, 2)).toEqual(['a', 'b', 'c', 'x']);
	});

	it('takes no stop past the most a link holds', () => {
		const full = draftOf(
			Array.from({ length: MAXIMUM_STOPS }, (_, index) => stopNamed(String(index), index / 100)),
			{ startIsOpen: false, returnsToStart: false, followsPaths: true }
		);

		expect(isFull(full)).toBe(true);
		expect(placingStop(full, stopNamed('x', 0), placementOf(full))).toBe(full);
		expect(placingStop(full, stopNamed('x', 0), placementOf(full, 0))).toBe(full);
		expect(isFull(draftOf(full.stops.slice(1), full))).toBe(false);
	});
});
