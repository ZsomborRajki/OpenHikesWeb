import { describe, expect, it } from 'vitest';
import {
	closesLoop,
	placementHint,
	placementOf,
	placingStop,
	previewLine,
	returnPreviewLine
} from './stop-placement.ts';
import {
	appendingStop,
	EMPTY_DRAFT,
	fillingField,
	settingReturnsToStart,
	type TrailDraft
} from './trail-draft.ts';
import { spot, stopNamed } from './trail-maker.fixtures.ts';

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

const HERE = spot(5, 0.01);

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

	it('says where a stop will go, by the pins’ numbers', () => {
		const three = drawn(0, 2, 4);
		const loop = settingReturnsToStart(three, true);

		expect(placementHint(three, { kind: 'end' })).toBe('New end of the route');
		expect(placementHint(loop, { kind: 'end' })).toBe('Last stop before the way back');
		expect(placementHint(three, { kind: 'leg', index: 1 })).toBe('Between 2 and 3');
		expect(placementHint(loop, { kind: 'leg', index: 2 })).toBe('Between 3 and 1');
		expect(placementHint(EMPTY_DRAFT, { kind: 'field', role: 'start' })).toBeNull();
		expect(placementHint(EMPTY_DRAFT, { kind: 'leg', index: 0 })).toBeNull();
	});

	it('draws the line a stop would add: from the stop before, through the spot, to the stop after', () => {
		const three = drawn(0, 2, 4);
		const loop = settingReturnsToStart(three, true);

		expect(previewLine(EMPTY_DRAFT, { kind: 'field', role: 'start' }, HERE)).toEqual([]);
		expect(previewLine(drawn(0), { kind: 'field', role: 'end' }, HERE)).toEqual([spot(0), HERE]);
		expect(previewLine(drawn(0), { kind: 'field', role: 'start' }, HERE)).toEqual([HERE, spot(0)]);
		expect(previewLine(three, { kind: 'leg', index: 1 }, HERE)).toEqual([spot(2), HERE, spot(4)]);
		expect(previewLine(three, { kind: 'leg', index: 5 }, HERE)).toEqual([]);
		expect(previewLine(three, { kind: 'end' }, HERE)).toEqual([spot(4), HERE]);
		expect(previewLine(loop, { kind: 'end' }, HERE)).toEqual([spot(4), HERE, spot(0)]);
		expect(previewLine(EMPTY_DRAFT, { kind: 'end' }, HERE)).toEqual([]);
	});

	it('closes an open route of three stops or more at a spot within 150 m of its start', () => {
		const near = { latitude: spot(0).latitude + 0.0013, longitude: spot(0).longitude };
		const far = { latitude: spot(0).latitude + 0.0014, longitude: spot(0).longitude };

		expect(closesLoop(drawn(0, 2, 4), near)).toBe(true);
		expect(closesLoop(drawn(0, 2, 4), far)).toBe(false);
		expect(closesLoop(drawn(0, 2), near)).toBe(false);
		expect(closesLoop(settingReturnsToStart(drawn(0, 2, 4), true), near)).toBe(false);
	});

	it('draws the way back closing the loop would add', () => {
		expect(returnPreviewLine(drawn(0, 2, 4))).toEqual([spot(4), spot(0)]);
		expect(returnPreviewLine(drawn(0, 2))).toEqual([]);
	});
});
