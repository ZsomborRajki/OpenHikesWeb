import { describe, expect, it } from 'vitest';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import { plainPoint, type EditPoint } from './edit-point.ts';
import {
	addressedEdit,
	beginningStretch,
	canStartLoopAtCut,
	carriedEndAt,
	currentCuts,
	editedRoute,
	endingStretch,
	hasChanges,
	isTrimmed,
	keptEndsMeet,
	keptStretch,
	makingStep,
	MAXIMUM_STEPS,
	movingCut,
	openedSession,
	picksWholeLine,
	preservesUntimedWalk,
	pullBounds,
	redrawn,
	spotOf,
	startingLoopAtCut,
	startingOver,
	steppingCut,
	stepStretch,
	stretchOnKeptLine,
	takingOff,
	timeAtHandle,
	undoing,
	wholeMillimeters,
	type EditSession
} from './edit-session.ts';
import { made, some } from './route-edit.fixtures.ts';
import { applyingStep, routePath, type RouteStep } from './route-steps.ts';
import { distancesAlong } from './route-trim.ts';

const LATITUDE = 47.63;
const LONGITUDE = 12.86;
/** A thousandth of a degree of latitude between points, about 111 m (RouteEditStepsTests.swift:26-36). */
const SPACING = 0.001;

function north(step: number, seconds?: number, east = 0, resumed = false): EditPoint {
	return plainPoint({ latitude: LATITUDE + step * SPACING, longitude: LONGITUDE + east }, seconds, {
		startsSegment: resumed,
		inferred: false
	});
}

/** Eleven points north along a meridian, a minute apart. */
const ROUTE = Array.from({ length: 11 }, (_, step) => north(step, step * 60));
const D = distancesAlong(ROUTE);
const at = (index: number) => D[index] ?? 0;

/** A square about 440 m a side, walked round from its south-west corner. */
const SQUARE = [
	[0, 0],
	[0, 4],
	[4, 4],
	[4, 0],
	[0, 0]
].map(([east = 0, step = 0], index) => north(step, index * 300, east * SPACING * 1.48));

function opened(route: readonly EditPoint[] = ROUTE): EditSession {
	return some(openedSession(route));
}

function picked(session: EditSession, from: number, to: number): EditSession {
	return movingCut(movingCut(some(beginningStretch(session)), 'start', from), 'end', to);
}

describe('an edit', () => {
	it('keeps an untimed walk through cuts and repairs until it is reordered or extended', () => {
		const untimed = opened(ROUTE.map((_, index) => north(index)));
		const stretch = { from: at(1), to: at(5) };
		const steps: RouteStep[] = [
			{ kind: 'trim', stretch, endPauses: 0 },
			{ kind: 'pause', stretch },
			{ kind: 'replace', stretch, path: [] }
		];
		expect(preservesUntimedWalk(opened())).toBe(false);
		expect(preservesUntimedWalk(movingCut(untimed, 'start', at(1)))).toBe(true);
		expect(preservesUntimedWalk({ ...untimed, steps })).toBe(true);
		expect(preservesUntimedWalk({ ...untimed, steps: [...steps, { kind: 'reverse' }] })).toBe(
			false
		);
		expect(preservesUntimedWalk({ ...untimed, steps: [{ kind: 'outAndBack' }] })).toBe(false);
	});

	it('opens a line with both cuts at its ends, and no line of one point', () => {
		const session = opened();

		expect([session.startMeters, session.endMeters]).toEqual([0, session.line.totalMeters]);
		expect([isTrimmed(session), hasChanges(session)]).toEqual([false, false]);
		expect(editedRoute(session)).toBe(ROUTE);
		expect(openedSession(ROUTE.slice(0, 1))).toBeNull();
	});

	it('holds a cut inside the line and 50 m short of the other', () => {
		let session = opened();
		const total = session.line.totalMeters;

		session = movingCut(session, 'start', -40);
		expect(session.startMeters).toBe(0);
		session = movingCut(session, 'end', total + 40);
		expect(session.endMeters).toBe(total);
		session = movingCut(movingCut(session, 'end', at(4)), 'start', at(9));
		expect(session.startMeters).toBeCloseTo(session.endMeters - 50, 2);
		session = movingCut(session, 'end', 0);
		expect(session.endMeters).toBeCloseTo(session.startMeters + 50, 2);
		expect([isTrimmed(session), hasChanges(session)]).toEqual([true, true]);
		expect(movingCut(session, 'end', session.endMeters)).toBe(session);
		expect(movingCut(session, 'end', Number.NaN)).toBe(session);
	});

	describe('of a line that ends with the drive home, paused', () => {
		/** The walk, then the drive home with the recording paused through it, stopped on the first fix after it. */
		const DRIVEN_HOME = [...ROUTE, north(140, 3 * 3600, 0, true)];

		it('takes the drive off in one tap, and the walk keeps its length', () => {
			const session = opened(DRIVEN_HOME);
			expect(carriedEndAt(session, 'end')).not.toBeNull();

			const taken = movingCut(session, 'end', session.line.totalMeters);
			const off = takingOff(session, 'end');

			expect(taken).toBe(session);
			expect(isTrimmed(off)).toBe(true);
			expect(carriedEndAt(off, 'end')).toBeNull();
			expect(spotOf(off, 'end').latitude).toBe(ROUTE.at(-1)?.latitude);
			expect(timeAtHandle(off, 'end')).toBe(600);
			expect(editedRoute(off)).toEqual(ROUTE);
		});

		it('keeps the pause when the handle is dragged back to the end by hand', () => {
			const off = takingOff(opened(DRIVEN_HOME), 'end');
			const total = off.line.totalMeters;

			expect(movingCut(off, 'end', total)).toBe(off);
			const back = movingCut(movingCut(off, 'end', at(9)), 'end', total);

			expect(isTrimmed(back)).toBe(false);
			expect(carriedEndAt(back, 'end')).not.toBeNull();
			expect(spotOf(back, 'end').latitude).toBe(DRIVEN_HOME.at(-1)?.latitude);
			expect(timeAtHandle(back, 'end')).toBe(3 * 3600);
		});
	});

	it('picks a stretch out on the middle third, and makes a step of straightening it', () => {
		const picking = some(beginningStretch(opened()));
		const total = picking.line.totalMeters;
		expect(picking.isSelectingStretch).toBe(true);
		expect(picking.startMeters).toBeCloseTo(total / 3, 6);
		expect(picking.endMeters).toBeCloseTo((total * 2) / 3, 6);
		expect([hasChanges(picking), isTrimmed(picking)]).toEqual([false, false]);

		const stretch = stepStretch(picking, { from: at(3), to: at(6) });
		const session = made(
			makingStep(movingCut(movingCut(picking, 'start', at(3)), 'end', at(6)), {
				kind: 'replace',
				stretch,
				path: []
			})
		);

		expect(session.steps).toEqual([{ kind: 'replace', stretch, path: [] }]);
		expect(session.line.route).toEqual(applyingStep({ kind: 'replace', stretch, path: [] }, ROUTE));
		expect(session.isSelectingStretch).toBe(false);
		expect([session.startMeters, session.endMeters]).toEqual([0, session.line.totalMeters]);
		expect(hasChanges(session)).toBe(true);
	});

	it('takes a stretch out as a pause', () => {
		const picking = picked(opened(), at(3), at(6));
		const session = made(
			makingStep(picking, {
				kind: 'pause',
				stretch: stepStretch(picking, { from: at(3), to: at(6) })
			})
		);

		expect(session.line.route).toHaveLength(4 + 5);
		expect(session.line.route[4]?.startsSegment).toBe(true);
		expect(session.line.totalMeters).toBeCloseTo(at(10) - 3 * at(1), 1);
	});

	it('keeps cuts placed before a step as a step of their own, and gives them back as cuts on undo', () => {
		const cut = movingCut(opened(), 'end', at(8));

		const turned = made(makingStep(cut, { kind: 'reverse' }));

		expect(turned.steps).toEqual([
			{ kind: 'trim', stretch: { from: 0, to: wholeMillimeters(at(8)) }, endPauses: 0 },
			{ kind: 'reverse' }
		]);
		expect(isTrimmed(turned)).toBe(false);
		expect(turned.line.totalMeters).toBeCloseTo(at(8), 2);
		expect(turned.line.route[0]?.latitude).toBe(ROUTE[8]?.latitude);
		expect(turned.line.route.every((point) => point.seconds === undefined)).toBe(true);

		const undone = some(undoing(turned));

		expect(undone.steps).toEqual([]);
		expect(undone.line.route).toEqual(ROUTE);
		expect(undone.endMeters).toBeCloseTo(at(8), 3);
		expect([isTrimmed(undone), hasChanges(undone)]).toEqual([true, true]);
		expect(undoing(undone)).toBeNull();
	});

	it('gives the handles back to the cuts they were when a stretch is left alone', () => {
		const cut = movingCut(opened(), 'start', at(2));

		const picking = some(beginningStretch(cut));
		expect(picking.steps).toEqual([
			{ kind: 'trim', stretch: { from: wholeMillimeters(at(2)), to: Infinity }, endPauses: 0 }
		]);
		expect(picking.line.totalMeters).toBeCloseTo(at(10) - at(2), 2);
		expect(hasChanges(picking)).toBe(false);
		expect(beginningStretch(picking)).toBeNull();

		const left = some(endingStretch(picking));
		expect(left.isSelectingStretch).toBe(false);
		expect(left.steps).toEqual([]);
		expect(left.startMeters).toBeCloseTo(at(2), 3);
		expect(hasChanges(left)).toBe(true);
		expect(endingStretch(left)).toBeNull();

		const again = some(endingStretch(some(beginningStretch(left))));
		const straightened = made(
			makingStep(some(beginningStretch(again)), {
				kind: 'replace',
				stretch: { from: 100, to: 300 },
				path: []
			})
		);
		expect(straightened.steps).toHaveLength(2);
		const leftAgain = some(endingStretch(some(beginningStretch(straightened))));
		expect(leftAgain.steps).toHaveLength(2);
	});

	it('bounds a pull by the junctions either side, and by the map’s reach where none is known', () => {
		const session = opened();
		const pulled = at(5);

		expect(pullBounds(session, pulled, 150, [])).toEqual({ from: pulled - 150, to: pulled + 150 });
		const junctions = [at(1), at(4), at(7)];
		expect(pullBounds(session, pulled, 150, junctions)).toEqual({ from: at(4), to: at(7) });
		const cut = movingCut(session, 'end', at(6));
		expect(pullBounds(cut, pulled, 150, junctions)).toEqual({
			from: at(4),
			to: wholeMillimeters(at(6))
		});
		expect(pullBounds(cut, at(8), 150, junctions)).toBeNull();
		expect(pullBounds(session, pulled, 150, [pulled - 3001])).toEqual({
			from: pulled - 150,
			to: pulled + 150
		});
		expect(pullBounds(some(beginningStretch(session)), pulled, 150, [])).toBeNull();
	});

	it('measures a pull from the start cut, and to the end of what the cuts leave', () => {
		const cut = movingCut(movingCut(opened(), 'start', at(1)), 'end', at(9));

		expect(stretchOnKeptLine(cut, { from: at(3), to: at(6) })).toEqual({
			from: wholeMillimeters(at(3) - at(1)),
			to: wholeMillimeters(at(6) - at(1))
		});
		expect(stretchOnKeptLine(cut, keptStretch(cut))).toEqual({ from: 0, to: Infinity });
		expect(stretchOnKeptLine(opened(), { from: at(3), to: at(6) }).from).toBe(
			wholeMillimeters(at(3))
		);
	});

	it('draws a pull through the spot, the start cut a step first', () => {
		const cut = movingCut(opened(), 'start', at(1));
		const via = { latitude: LATITUDE + 4.5 * SPACING, longitude: LONGITUDE + 0.001 };

		const session = made(
			makingStep(cut, {
				kind: 'replace',
				stretch: stretchOnKeptLine(cut, { from: at(3), to: at(6) }),
				path: routePath([via])
			})
		);

		expect(session.steps[0]).toEqual({
			kind: 'trim',
			stretch: { from: wholeMillimeters(at(1)), to: Infinity },
			endPauses: 0
		});
		expect(session.line.route[0]?.latitude).toBe(ROUTE[1]?.latitude);
		expect(session.line.route.some((point) => point.latitude === via.latitude)).toBe(true);
	});

	it('does not take out the whole line picked out', () => {
		const picking = some(beginningStretch(opened()));
		expect(picksWholeLine(picking)).toBe(false);

		const whole = movingCut(movingCut(picking, 'start', 0), 'end', picking.line.totalMeters);

		expect(picksWholeLine(whole)).toBe(true);
		expect(
			makingStep(whole, {
				kind: 'pause',
				stretch: stepStretch(whole, { from: 0, to: whole.line.totalMeters })
			})
		).toEqual({
			status: 'unchanged'
		});
		expect(picksWholeLine(movingCut(whole, 'end', at(8)))).toBe(false);
	});

	it('offers no way back to a line that ends where it began, across a pause that carried it', () => {
		// Carried by a pause to the far side of a valley, and walked on from there.
		const across = north(10, 3600, SPACING * 10, true);
		const beyond = north(9, 3660, SPACING * 10);
		const carried = [...ROUTE, across, beyond];
		const session = opened(carried);
		expect(session.line.shape).toBeNull();
		expect(keptEndsMeet(session)).toBe(false);

		const doubled = made(makingStep(session, { kind: 'outAndBack' }));

		expect(doubled.steps).toEqual([{ kind: 'outAndBack' }]);
		expect(keptEndsMeet(doubled)).toBe(true);
		expect(makingStep(doubled, { kind: 'outAndBack' })).toEqual({ status: 'unchanged' });
		expect(doubled.line.route).toHaveLength(carried.length * 2 - 1);
		expect(
			redrawn(doubled, [...doubled.steps, { kind: 'outAndBack' }], { isNewStep: true })
		).toBeNull();
	});

	it('begins a pull from the very start where the walk did, not where the drive to it did', () => {
		const home = north(-50, -600);
		const trailhead = { ...north(0, 0), startsSegment: true };
		const driven = [home, trailhead, ...ROUTE.slice(1)];
		const session = opened(driven);
		const via = { latitude: LATITUDE + 1.5 * SPACING, longitude: LONGITUDE + 0.001 };

		const pulled = made(
			makingStep(session, {
				kind: 'replace',
				stretch: { from: 0, to: wholeMillimeters(at(3)) },
				path: routePath([via])
			})
		);

		expect(pulled.line.route.slice(0, 2)).toEqual([home, trailhead]);
		expect(routeLengthMeters(pulled.line.route)).toBeLessThan(at(10) + 2 * SPACING * 111_000);
	});

	it('begins a loop where its start handle stands, what the handle cut going on after the end', () => {
		const loop = opened(SQUARE);
		const length = loop.line.totalMeters;
		expect(loop.line.shape).toBe('loop');
		expect(canStartLoopAtCut(loop)).toBe(false);
		expect(startingLoopAtCut(loop)).toEqual({ status: 'unchanged' });

		const cut = movingCut(loop, 'start', length / 4);
		expect(canStartLoopAtCut(cut)).toBe(true);
		const begun = made(startingLoopAtCut(cut));

		expect(begun.steps).toEqual([{ kind: 'startAt', meters: wholeMillimeters(length / 4) }]);
		expect(begun.line.totalMeters).toBeCloseTo(length, 0);
		expect([isTrimmed(begun), canStartLoopAtCut(begun)]).toEqual([false, false]);
	});

	it('doubles a line back and closes it, and takes either back', () => {
		const session = opened();

		const doubled = made(makingStep(session, { kind: 'outAndBack' }));
		expect(doubled.line.totalMeters).toBeCloseTo(at(10) * 2, 1);
		const closed = made(makingStep(some(undoing(doubled)), { kind: 'closeLoop', path: [] }));
		expect(closed.line.route).toHaveLength(ROUTE.length + 1);
		expect(some(undoing(closed)).line.route).toEqual(ROUTE);
	});

	it('refuses a step past the paths and the steps an edit keeps', () => {
		const session = opened();
		const long = Array.from({ length: 6001 }, (_, index) => ({
			latitude: LATITUDE,
			longitude: LONGITUDE + index * 1e-5
		}));
		const crowded = {
			...session,
			steps: Array.from({ length: MAXIMUM_STEPS }, (): RouteStep => ({ kind: 'reverse' }))
		};

		expect(makingStep(session, { kind: 'closeLoop', path: routePath(long) })).toEqual({
			status: 'refused',
			problem: 'tooMuchToKeep'
		});
		expect(makingStep(crowded, { kind: 'reverse' })).toEqual({
			status: 'refused',
			problem: 'tooManySteps'
		});
	});

	it('steps a cut a fiftieth of the line on or back, or a tenth at a time', () => {
		const session = opened();
		const total = session.line.totalMeters;

		const stepped = steppingCut(session, 'start', 1, false);
		expect(stepped.startMeters).toBe(wholeMillimeters(total * 0.02));
		expect(steppingCut(stepped, 'start', -1, true).startMeters).toBe(0);
		expect(steppingCut(session, 'end', -1, true).endMeters).toBe(wholeMillimeters(total * 0.9));
		expect(steppingCut(session, 'end', 1, false)).toBe(session);
	});

	it('keeps its cuts in whole millimeters, and a cut on the end as the end', () => {
		const session = movingCut(opened(), 'start', 123.45678);

		expect(currentCuts(session)).toEqual({ stretch: { from: 123.457, to: Infinity }, pauses: 0 });
		expect(currentCuts(movingCut(session, 'end', 900.0004)).stretch.to).toBe(900);
		expect(openedSession(ROUTE, [], currentCuts(session))?.startMeters).toBe(123.457);
	});

	it('takes the drive to the trailhead off the start, and offers it no more', () => {
		const driven = [
			north(0, 0),
			...Array.from({ length: 11 }, (_, step) => north(10 + step, 60 + step * 60))
		];
		const session = opened(driven);
		const drive = carriedEndAt(session, 'start');

		const off = takingOff(session, 'start');

		expect(drive?.to).toBeCloseTo(session.line.distances[1] ?? 0, 6);
		expect(off.startMeters).toBe(wholeMillimeters(session.line.distances[1] ?? 0));
		expect(carriedEndAt(off, 'start')).toBeNull();
		expect(takingOff(off, 'start')).toBe(off);
		expect(carriedEndAt(some(beginningStretch(session)), 'start')).toBeNull();
	});

	it('reads whether the ends meet off the whole line while a stretch is picked out', () => {
		const loop = movingCut(opened(SQUARE), 'end', 500);
		expect(keptEndsMeet(loop)).toBe(false);

		const picking = some(beginningStretch(opened(SQUARE)));

		expect(keptEndsMeet(picking)).toBe(true);
		expect(canStartLoopAtCut(picking)).toBe(false);
	});

	it('begins no loop past the steps an edit keeps', () => {
		const cut = movingCut(opened(SQUARE), 'start', 100);
		const crowded = {
			...cut,
			steps: Array.from({ length: MAXIMUM_STEPS }, (): RouteStep => ({ kind: 'outAndBack' }))
		};

		expect(startingLoopAtCut(crowded)).toEqual({ status: 'refused', problem: 'tooManySteps' });
	});

	it('lets the handles picking a stretch out come within 10 m, and pick the whole line within half a meter of its ends', () => {
		const picking = some(beginningStretch(opened()));
		const total = picking.line.totalMeters;

		const close = movingCut(picking, 'end', picking.startMeters + 5);
		const nearlyWhole = movingCut(movingCut(picking, 'start', 0.4), 'end', total - 0.4);

		expect(close.endMeters - close.startMeters).toBeCloseTo(10, 2);
		expect(picksWholeLine(nearlyWhole)).toBe(true);
		expect(picksWholeLine(movingCut(nearlyWhole, 'start', 0.6))).toBe(false);
	});

	it('offers no loop begun at a cut that takes a pause off', () => {
		const cuts = { stretch: { from: 100, to: Infinity }, pauses: 1 };

		expect(canStartLoopAtCut(some(openedSession(SQUARE, [], { ...cuts, pauses: 0 })))).toBe(true);
		expect(canStartLoopAtCut(some(openedSession(SQUARE, [], cuts)))).toBe(false);
	});

	it('gives back a cut that is the last step as cuts on undo', () => {
		const trim: RouteStep = { kind: 'trim', stretch: { from: 150, to: Infinity }, endPauses: 2 };

		const undone = some(undoing(some(openedSession(ROUTE, [trim]))));

		expect(undone.steps).toEqual([]);
		expect([undone.startMeters, undone.endMeters, undone.pausesTakenOff]).toEqual([
			150,
			undone.line.totalMeters,
			2
		]);
	});

	it('keeps in its address, while a stretch is picked out, what leaving it alone would give back', () => {
		const cut = movingCut(opened(), 'start', at(2));
		const plain = some(beginningStretch(opened()));

		expect(addressedEdit(some(beginningStretch(cut)))).toEqual(addressedEdit(cut));
		expect(addressedEdit(plain)).toEqual({
			steps: [],
			cuts: { stretch: { from: 0, to: Infinity }, pauses: 0 }
		});
	});

	it('starts over on the line it opened, every step and cut left out', () => {
		const changed = made(makingStep(movingCut(opened(), 'end', at(8)), { kind: 'reverse' }));

		const over = startingOver(changed);

		expect(over.line.route).toBe(ROUTE);
		expect([over.steps, hasChanges(over)]).toEqual([[], false]);
	});
});
