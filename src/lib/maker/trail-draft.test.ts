import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { legKey, type LegRoute, type SettledSnap } from '#lib/routing/trail-leg-router.ts';
import {
	abandoningRouting,
	appendingStop,
	applyingRoute,
	beginningRouting,
	canBeSaved,
	choosingAlternative,
	describingStop,
	distancesAlongLine,
	draftOf,
	EMPTY_DRAFT,
	fillingField,
	hasRetryableLegs,
	insertingStop,
	isRouting,
	isWarning,
	legsAwaitingRoutes,
	lineMeters,
	movingStop,
	noticeText,
	offersReturnToStart,
	removingStop,
	reorderingStop,
	roleOf,
	roleTitle,
	routeCoordinates,
	settingFollowsPaths,
	settingReturnsToStart,
	slotsOf,
	stoppingRouting,
	worstNotice,
	type TrailDraft
} from './trail-draft.ts';
import { answerFor, spot, stopNamed } from './trail-maker.fixtures.ts';

/** A draft of a stop at each of `steps`, named a, b, c… */
function drawn(...steps: number[]): TrailDraft {
	return steps.reduce(
		(draft, step, index) => appendingStop(draft, stopNamed(String.fromCharCode(97 + index), step)),
		EMPTY_DRAFT
	);
}

/** `draft` with every leg asked about and answered with `snap`. */
function answered(draft: TrailDraft, snap?: SettledSnap, others = 0): TrailDraft {
	const pending = legsAwaitingRoutes(draft, true);
	return pending.reduce(
		(each, ends) => applyingRoute(each, ends, answerFor(ends, snap, others)),
		beginningRouting(draft, new Set(pending.map(legKey)))
	);
}

function ids(draft: TrailDraft): string[] {
	return draft.stops.map((stop) => stop.id);
}

function titles(draft: TrailDraft): string[] {
	return draft.stops.map((_, index) => roleTitle(en, roleOf(draft, index)));
}

describe('a trail draft', () => {
	it('has nothing in it at first, two open fields, and cannot be saved', () => {
		expect(slotsOf(EMPTY_DRAFT)).toEqual([
			{ kind: 'open', role: 'start' },
			{ kind: 'open', role: 'end' }
		]);
		expect([canBeSaved(EMPTY_DRAFT), lineMeters(EMPTY_DRAFT)]).toEqual([false, 0]);
		expect(distancesAlongLine(EMPTY_DRAFT)).toEqual([]);
		expect(EMPTY_DRAFT.followsPaths).toBe(true);
	});

	it('is no trail yet with one stop, the start, the destination still open', () => {
		const one = drawn(0);

		expect(slotsOf(one)).toEqual([
			{ kind: 'stop', index: 0, id: 'a' },
			{ kind: 'open', role: 'end' }
		]);
		expect([canBeSaved(one), titles(one)]).toEqual([false, ['Start']]);
		expect(routeCoordinates(one)).toEqual([spot(0)]);
	});

	it('makes a line of two stops, one leg named after the stop it arrives at', () => {
		const two = drawn(0, 1);

		expect(canBeSaved(two)).toBe(true);
		expect(two.legs.map((leg) => leg.id)).toEqual(['b']);
		expect(two.legs[0]?.snap).toEqual({ status: 'freehand' });
		expect(titles(two)).toEqual(['Start', 'Destination']);
		expect(distancesAlongLine(two)).toEqual([0, two.legs[0]?.distanceMeters]);
		expect(lineMeters(two)).toBeCloseTo(748.36, 2);
	});

	it('numbers the stops between by their pins, the start counted', () => {
		expect(titles(drawn(0, 1, 2, 3))).toEqual(['Start', 'Stop 2', 'Stop 3', 'Destination']);
	});

	it('keeps two stops at one spot two stops', () => {
		const twice = drawn(0, 0);

		expect(ids(twice)).toEqual(['a', 'b']);
		expect(lineMeters(twice)).toBe(0);
	});

	it('fills the destination first and leaves the start open, until the start is filled', () => {
		const destination = fillingField(EMPTY_DRAFT, 'end', stopNamed('d', 1));
		const both = fillingField(destination, 'start', stopNamed('s', 0));

		expect(slotsOf(destination)).toEqual([
			{ kind: 'open', role: 'start' },
			{ kind: 'stop', index: 0, id: 'd' }
		]);
		expect(titles(destination)).toEqual(['Destination']);
		expect(ids(both)).toEqual(['s', 'd']);
		expect(fillingField(both, 'end', stopNamed('x', 2))).toBe(both);
	});

	it('keeps the stop left after a delete in the field it was in', () => {
		const two = drawn(0, 1);

		expect(slotsOf(removingStop(two, 0))[0]).toEqual({ kind: 'open', role: 'start' });
		expect(slotsOf(removingStop(two, 1))[1]).toEqual({ kind: 'open', role: 'end' });
		expect(removingStop(two, 5)).toBe(two);
	});

	it('rejoins what is left after a delete with one leg', () => {
		const left = removingStop(drawn(0, 1, 2), 1);

		expect(ids(left)).toEqual(['a', 'c']);
		expect(left.legs.map((leg) => leg.ends)).toEqual([{ start: spot(0), end: spot(2) }]);
	});

	it('keeps the legs before a stop added at the end as they were', () => {
		const three = answered(drawn(0, 1, 2));
		const four = appendingStop(three, stopNamed('d', 3));

		expect(four.legs.slice(0, 2)).toEqual(three.legs);
		expect(four.legs[2]?.snap).toEqual({ status: 'freehand' });
	});

	it('puts a stop into a leg between that leg’s two stops', () => {
		const three = drawn(0, 2, 4);

		expect(ids(insertingStop(three, stopNamed('x', 3), 1))).toEqual(['a', 'b', 'x', 'c']);
		expect(ids(insertingStop(three, stopNamed('x', 1), 0))).toEqual(['a', 'x', 'b', 'c']);
		expect(insertingStop(three, stopNamed('x', 5), 2)).toBe(three);
	});

	it('moves a stop, keeps its id, forgets its name and height, and measures again', () => {
		const named = describingStop(drawn(0, 1), 'b', spot(1), { name: 'Hut', heightMeters: 1200 });

		const moved = movingStop(named, 1, spot(2));

		expect(moved.stops[1]).toEqual({ ...spot(2), id: 'b', name: '', heightMeters: null });
		expect(lineMeters(moved)).toBeCloseTo(2 * lineMeters(named), 0);
		expect(movingStop(named, 1, spot(1))).toBe(named);
		expect(movingStop(named, 7, spot(1))).toBe(named);
	});

	it('moves a stop one row up or down, and asks again only for the legs whose ends changed', () => {
		const four = answered(drawn(0, 1, 2, 3));

		const swapped = reorderingStop(four, 1, 1);

		expect(ids(swapped)).toEqual(['a', 'c', 'b', 'd']);
		expect(swapped.legs.map((leg) => leg.snap.status)).toEqual([
			'freehand',
			'freehand',
			'freehand'
		]);
		expect(ids(reorderingStop(swapped, 2, -1))).toEqual(['a', 'b', 'c', 'd']);
		expect(reorderingStop(swapped, 2, -1).legs.map((leg) => leg.snap.status)).toEqual([
			'snapped',
			'snapped',
			'snapped'
		]);
		expect(reorderingStop(four, 0, -1)).toBe(four);
		expect(reorderingStop(four, 3, 1)).toBe(four);
	});

	it('remembers a stop’s legs, so one put back where it was asks for nothing', () => {
		const three = answered(drawn(0, 1, 2));
		const without = removingStop(three, 1);

		const back = insertingStop(without, stopNamed('b', 1), 0);

		expect(back.legs).toEqual(three.legs);
		expect(legsAwaitingRoutes(back, false)).toEqual([]);
	});

	it('does not draw a remembered leg along paths while Follow Paths is off', () => {
		const three = settingFollowsPaths(answered(drawn(0, 1, 2)), false);

		const back = insertingStop(removingStop(three, 1), stopNamed('b', 1), 0);

		expect(back.legs.map((leg) => leg.snap.status)).toEqual(['freehand', 'freehand']);
	});

	it('cannot loop two stops: the way back would be the way out', () => {
		const two = drawn(0, 1);

		expect(offersReturnToStart(two)).toBe(false);
		expect(settingReturnsToStart(two, true)).toBe(two);
	});

	it('closes a loop with one leg more, back to the first stop, and opens it again', () => {
		const three = answered(drawn(0, 1, 2));

		const loop = settingReturnsToStart(three, true);
		const open = settingReturnsToStart(loop, false);

		expect(offersReturnToStart(three)).toBe(true);
		expect(loop.legs.map((leg) => leg.id)).toEqual(['b', 'c', 'a']);
		expect(loop.legs[2]?.ends).toEqual({ start: spot(2), end: spot(0) });
		expect(titles(loop)).toEqual(['Start', 'Stop 2', 'Stop 3']);
		expect(routeCoordinates(loop).at(-1)).toEqual(spot(0));
		expect(offersReturnToStart(loop)).toBe(false);
		expect(open.legs).toEqual(three.legs);
	});

	it('adds a stop to a loop before the way back', () => {
		const loop = settingReturnsToStart(drawn(0, 1, 2), true);

		const four = appendingStop(loop, stopNamed('d', 3));

		expect(ids(four)).toEqual(['a', 'b', 'c', 'd']);
		expect(four.legs.at(-1)?.ends).toEqual({ start: spot(3), end: spot(0) });
	});

	it('opens a loop cut below three stops', () => {
		const loop = settingReturnsToStart(drawn(0, 1, 2), true);

		const two = removingStop(loop, 2);

		expect(two.returnsToStart).toBe(false);
		expect(two.legs).toHaveLength(1);
	});

	it('keeps a reordered loop closed, back to whichever stop is first', () => {
		const loop = reorderingStop(settingReturnsToStart(drawn(0, 1, 2), true), 0, 1);

		expect(loop.legs.at(-1)?.ends).toEqual({ start: spot(2), end: spot(1) });
		expect(loop.legs.at(-1)?.id).toBe('b');
	});

	it('straightens every leg when Follow Paths is turned off, and asks nothing while it is', () => {
		const three = answered(drawn(0, 1, 2), { status: 'snapped' }, 1);

		const straight = settingFollowsPaths(three, false);

		expect(straight.legs.map((leg) => [leg.coordinates.length, leg.alternatives.length])).toEqual([
			[2, 0],
			[2, 0]
		]);
		expect(ids(straight)).toEqual(ids(three));
		expect(legsAwaitingRoutes(straight, true)).toEqual([]);
		expect(settingFollowsPaths(straight, false)).toBe(straight);
		expect(legsAwaitingRoutes(settingFollowsPaths(straight, true), false)).toHaveLength(2);
	});

	it('lengthens the line by the way a snapped leg draws, and draws its points', () => {
		const two = answered(drawn(0, 1));

		expect(lineMeters(two)).toBeGreaterThan(748.36);
		expect(routeCoordinates(two)).toHaveLength(3);
		expect(distancesAlongLine(two).at(-1)).toBe(lineMeters(two));
	});

	it('joins the legs without repeating their ends', () => {
		const three = answered(drawn(0, 1, 2));

		expect(routeCoordinates(three)).toHaveLength(5);
	});

	it('takes an answer only for a leg still there and still waiting', () => {
		const two = drawn(0, 1);
		const ends = { start: spot(0), end: spot(1) };
		const waiting = beginningRouting(two, new Set([legKey(ends)]));

		expect(applyingRoute(two, ends, answerFor(ends))).toBe(two);
		expect(applyingRoute(waiting, { start: spot(5), end: spot(6) }, answerFor(ends))).toBe(waiting);
		expect(applyingRoute(waiting, ends, answerFor(ends)).legs[0]?.snap).toEqual({
			status: 'snapped'
		});
	});

	it('gives a leg given up on back as the straight line it was, to be asked again', () => {
		const ends = { start: spot(0), end: spot(1) };
		const waiting = beginningRouting(drawn(0, 1), new Set([legKey(ends)]));

		const given = abandoningRouting(waiting, ends);

		expect(given.legs[0]?.snap).toEqual({ status: 'freehand' });
		expect(abandoningRouting(given, ends)).toBe(given);
		expect(stoppingRouting(waiting).legs[0]?.snap).toEqual({ status: 'freehand' });
		expect(stoppingRouting(given)).toBe(given);
	});

	it('asks again about a refused leg only on Try Again', () => {
		const refused = answered(drawn(0, 1, 2), { status: 'refused' });

		expect(hasRetryableLegs(refused)).toBe(true);
		expect(legsAwaitingRoutes(refused, false)).toEqual([]);
		expect(legsAwaitingRoutes(refused, true)).toHaveLength(2);
		expect(
			hasRetryableLegs(answered(drawn(0, 1), { status: 'unmapped', gap: 'noPathBetween' }))
		).toBe(false);
	});

	it('says the worst a leg has to say: a refusal, then a gap, then a way being found', () => {
		const ends = (from: number) => ({ start: spot(from), end: spot(from + 1) });
		const four = drawn(0, 1, 2, 3);
		const waiting = beginningRouting(four, new Set([0, 1, 2].map((from) => legKey(ends(from)))));
		const gap = applyingRoute(
			waiting,
			ends(1),
			answerFor(ends(1), { status: 'unmapped', gap: 'tooFarApart' })
		);
		const refused = applyingRoute(gap, ends(2), answerFor(ends(2), { status: 'refused' }));

		expect(worstNotice(four)).toBeNull();
		expect(worstNotice(waiting)).toBe('routing');
		expect(worstNotice(gap)).toBe('tooFarApart');
		expect(worstNotice(refused)).toBe('unavailable');
		expect(isRouting(refused)).toBe(true);
	});

	it.each([
		['unavailable', 'OpenStreetMap trails unavailable', true],
		['noPathBetween', 'No mapped path here', false],
		['tooFarApart', 'Too far apart to follow a path', false],
		['routing', 'Finding a path…', false]
	] as const)('says %s as “%s”', (notice, text, warning) => {
		expect([noticeText(en, notice), isWarning(notice)]).toEqual([text, warning]);
	});

	it('swaps an alternative chosen with the way drawn, and lays the choice over the next answer', () => {
		const ends = { start: spot(0), end: spot(1) };
		const two = answered(drawn(0, 1), { status: 'snapped' }, 1);
		const offered = two.legs[0]?.alternatives[0];

		const chosen = choosingAlternative(two, 0, 0);
		const again = applyingRoute(
			beginningRouting(
				settingFollowsPaths(settingFollowsPaths(chosen, false), true),
				new Set([legKey(ends)])
			),
			ends,
			answerFor(ends, { status: 'snapped' }, 1)
		);

		expect(chosen.legs[0]?.coordinates).toBe(offered?.coordinates);
		expect(again.legs[0]?.coordinates).toEqual(offered?.coordinates);
		expect(choosingAlternative(two, 0, 3)).toBe(two);
		expect(choosingAlternative(two, 4, 0)).toBe(two);
	});

	it('keeps a choice waiting through a refusal, for the answer after it', () => {
		const ends = { start: spot(0), end: spot(1) };
		const chosen = choosingAlternative(answered(drawn(0, 1), { status: 'snapped' }, 1), 0, 0);
		const asked = (draft: TrailDraft, route: LegRoute) =>
			applyingRoute(beginningRouting(draft, new Set([legKey(ends)])), ends, route);

		const refused = asked(
			settingFollowsPaths(chosen, false),
			answerFor(ends, { status: 'refused' })
		);
		const later = asked(stoppingRouting(refused), answerFor(ends, { status: 'snapped' }, 1));

		expect(refused.legs[0]?.coordinates).toHaveLength(2);
		expect(later.legs[0]?.coordinates).toEqual(chosen.legs[0]?.coordinates);
	});

	it('writes a name and a height on a stop by its id, only where it still stands', () => {
		const two = drawn(0, 1);

		const named = describingStop(two, 'b', spot(1), { name: 'Watzmannhaus' });
		const measured = describingStop(named, 'b', spot(1), { heightMeters: 1930 });

		expect(measured.stops[1]).toEqual({
			...spot(1),
			id: 'b',
			name: 'Watzmannhaus',
			heightMeters: 1930
		});
		expect(measured.legs).toBe(two.legs);
		expect(describingStop(measured, 'b', spot(1), { name: 'Other' })).toBe(measured);
		expect(describingStop(two, 'b', spot(3), { name: 'Elsewhere' })).toBe(two);
		expect(describingStop(two, 'z', spot(1), { name: 'Nobody' })).toBe(two);
	});

	it('draws what a link holds, a lone stop as the destination where it says so', () => {
		const stops = [stopNamed('a', 0)];

		const destination = draftOf(stops, {
			startIsOpen: true,
			returnsToStart: false,
			followsPaths: false
		});
		const loop = draftOf([stopNamed('a', 0), stopNamed('b', 1), stopNamed('c', 2)], {
			startIsOpen: true,
			returnsToStart: true,
			followsPaths: true
		});

		expect([destination.startIsOpen, destination.followsPaths]).toEqual([true, false]);
		expect([loop.startIsOpen, loop.legs.length]).toEqual([false, 3]);
	});
});
