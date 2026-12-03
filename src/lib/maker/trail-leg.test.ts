import { describe, expect, it } from 'vitest';
import type { LegRoute } from '#lib/routing/trail-leg-router.ts';
import {
	answered,
	choiceOf,
	choosing,
	flattened,
	isDegraded,
	isRetryable,
	noticeOf,
	remembering,
	straightLeg,
	taking,
	type LegMemo,
	type LegSnap,
	type TrailLeg
} from './trail-leg.ts';
import { answerFor, bentWay, spot } from './trail-maker.fixtures.ts';

const ENDS = { start: spot(0), end: spot(1) };

function legAnswered(route: LegRoute, id = 'b'): TrailLeg {
	return answered({ ...straightLeg(id, ENDS), snap: { status: 'routing' } }, route);
}

function legsBetween(count: number, snap: LegSnap = { status: 'snapped' }): TrailLeg[] {
	return Array.from({ length: count }, (_, index) => ({
		...straightLeg(String(index), { start: spot(index), end: spot(index + 1) }),
		snap
	}));
}

describe('a trail leg', () => {
	it('is born straight and freehand, measured between its ends', () => {
		const leg = straightLeg('b', ENDS);

		expect(leg.coordinates).toEqual([ENDS.start, ENDS.end]);
		expect(leg.snap).toEqual({ status: 'freehand' });
		expect(leg.distanceMeters).toBeCloseTo(748.36, 2);
		expect(leg.key).toBe('47.7,12.8;47.7,12.81');
	});

	it('takes the shape, the length and the ways an answer gives it', () => {
		const route = answerFor(ENDS, { status: 'snapped' }, 1);
		const leg = legAnswered(route);

		expect(leg.coordinates).toBe(route.coordinates);
		expect(leg.distanceMeters).toBe(route.distanceMeters);
		expect(leg.alternatives).toBe(route.alternatives);
		expect(leg.snap).toEqual({ status: 'snapped' });
	});

	it.each([
		[{ status: 'freehand' }, null, false, false],
		[{ status: 'snapped' }, null, false, false],
		[{ status: 'routing' }, 'routing', false, false],
		[{ status: 'unmapped', gap: 'noPathBetween' }, 'noPathBetween', false, true],
		[{ status: 'unmapped', gap: 'tooFarApart' }, 'tooFarApart', false, true],
		[{ status: 'refused' }, 'unavailable', true, true]
	] as const)('in %j says %s', (snap, notice, retryable, degraded) => {
		expect([noticeOf(snap), isRetryable(snap), isDegraded(snap)]).toEqual([
			notice,
			retryable,
			degraded
		]);
	});

	it('swaps an alternative chosen with the way it drew', () => {
		const leg = legAnswered(answerFor(ENDS, { status: 'snapped' }, 2));

		const chosen = choosing(leg, 1);

		expect(chosen?.coordinates).toBe(leg.alternatives[1]?.coordinates);
		expect(chosen?.alternatives[1]).toEqual({
			coordinates: leg.coordinates,
			distanceMeters: leg.distanceMeters
		});
		expect(chosen?.alternatives[0]).toBe(leg.alternatives[0]);
		expect(choosing(leg, 2)).toBeNull();
	});

	it('takes a choice the router offered again as that alternative', () => {
		const leg = legAnswered(answerFor(ENDS, { status: 'snapped' }, 1));
		const choice = choiceOf(choosing(leg, 0) ?? leg);

		const taken = taking(legAnswered(answerFor(ENDS, { status: 'snapped' }, 1)), choice);

		expect(taken.coordinates).toEqual(choice.coordinates);
		expect(taken.alternatives).toEqual([
			{ coordinates: leg.coordinates, distanceMeters: leg.distanceMeters }
		]);
	});

	it('draws a choice the router no longer offers, with the router’s ways offered in its place', () => {
		const chosenWay = bentWay(ENDS, -0.003);
		const fresh = legAnswered(answerFor(ENDS, { status: 'snapped' }, 1));

		const taken = taking(fresh, { key: fresh.key, ...chosenWay });

		expect(taken.coordinates).toBe(chosenWay.coordinates);
		expect(taken.snap).toEqual({ status: 'snapped' });
		expect(taken.alternatives.map((way) => way.coordinates)).toEqual([
			fresh.coordinates,
			fresh.alternatives[0]?.coordinates
		]);
	});

	it('changes nothing for a choice the leg already draws', () => {
		const leg = legAnswered(answerFor(ENDS));

		expect(taking(leg, choiceOf(leg))).toBe(leg);
	});

	it('joins legs end to end, each joint once', () => {
		const first = legAnswered(answerFor(ENDS));
		const second = straightLeg('c', { start: spot(1), end: spot(2) });

		expect(flattened([first, second])).toEqual([...first.coordinates, spot(2)]);
		expect(flattened([])).toEqual([]);
	});

	it('remembers settled legs, a gap included, and no refusal or leg in waiting', () => {
		const settled = [
			...legsBetween(1),
			{ ...legsBetween(2, { status: 'unmapped', gap: 'noPathBetween' })[1] } as TrailLeg
		];
		const unsettled = [
			{ ...straightLeg('x', { start: spot(5), end: spot(6) }), snap: { status: 'refused' } },
			{ ...straightLeg('y', { start: spot(6), end: spot(7) }), snap: { status: 'routing' } },
			straightLeg('z', { start: spot(7), end: spot(8) })
		] as const;

		const memo = remembering(new Map(), [...settled, ...unsettled]);

		expect([...memo.values()]).toEqual(settled);
	});

	it('keeps one place for a leg remembered twice, and changes nothing it already holds', () => {
		const legs = legsBetween(1);
		const memo = remembering(new Map(), legs);
		const again: LegMemo = remembering(
			memo,
			legs.map((leg) => ({ ...leg, id: 'other' }))
		);

		expect(again.size).toBe(1);
		expect(remembering(again, [...again.values()])).toBe(again);
	});

	it('remembers the last 256 legs, the first written going first', () => {
		const memo = remembering(new Map(), legsBetween(257));

		expect(memo.size).toBe(256);
		expect(memo.has(legsBetween(1)[0]?.key ?? '')).toBe(false);
	});
});
