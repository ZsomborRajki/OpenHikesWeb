//
// Lines for the editor's suites, as the iOS app's own suites draw them
// (RouteTrimTests.swift, RouteStepsTests.swift): points a thousandth of a
// degree apart along the equator, so a step is a known length and every
// figure along the line is a whole number of steps.
//

import { distanceMeters } from '#lib/general/geodesy.ts';
import { plainPoint, type EditPoint } from './edit-point.ts';
import type { EditSession, StepOutcome } from './edit-session.ts';

/** One thousandth of a degree of longitude on the equator. */
export const STEP = distanceMeters(
	{ latitude: 0, longitude: 0 },
	{ latitude: 0, longitude: 0.001 }
);

interface PointOptions {
	/** Seconds since the start, for a point with a time. */
	readonly at?: number;
	readonly elevation?: number;
	/** Thousandths of a degree north of the equator. */
	readonly north?: number;
	/** The leg arriving here is a pause. */
	readonly resumed?: boolean;
	readonly inferred?: boolean;
}

/** A point `longitude` thousandths of a degree along the equator. */
export function point(longitude: number, options: PointOptions = {}): EditPoint {
	const { at, elevation, north = 0, resumed = false, inferred = false } = options;
	return plainPoint(
		{
			latitude: north / 1000,
			longitude: longitude / 1000,
			...(elevation === undefined ? {} : { elevation })
		},
		at,
		{ startsSegment: resumed, inferred }
	);
}

/** Eleven points a step apart, a minute between each (RouteStepsTests.swift:49). */
export const LINE: readonly EditPoint[] = Array.from({ length: 11 }, (_, index) =>
	point(index, { at: index * 60 })
);

/** A way round to the north of the line, between its fourth and seventh points. */
export const DETOUR = [
	{ latitude: 0.001, longitude: 0.004 },
	{ latitude: 0.001, longitude: 0.005 }
];

/** Each point's place, to compare lines by where they go. */
export function places(route: readonly EditPoint[]): number[][] {
	return route.map(({ latitude, longitude }) => [latitude, longitude]);
}

/** The line, with a pause of eleven minutes before its sixth point: nine minutes walked (RouteStepsTests+Clock.swift:23-26). */
export const PAUSED_LINE: readonly EditPoint[] = Array.from({ length: 11 }, (_, index) =>
	point(index, { at: index * 60 + (index >= 5 ? 600 : 0), resumed: index === 5 })
);

/** A square with a side of four steps, walked from its south-west corner and back, a minute a corner. */
export const LOOP: readonly EditPoint[] = [
	[0, 0],
	[2, 0],
	[4, 0],
	[4, 2],
	[4, 4],
	[2, 4],
	[0, 4],
	[0, 2],
	[0, 0]
].map(([longitude = 0, north = 0], index) => point(longitude, { north, at: index * 60 }));

/** The point at `index` of `route`, from the end for a negative one, which a suite knows is there. */
export function nth(route: readonly EditPoint[], index: number): EditPoint {
	const found = route.at(index);
	if (found === undefined) throw new Error(`The line has no point ${String(index)}.`);
	return found;
}

/** The session a change gave, which a suite knows it gave. */
export function some(session: EditSession | null): EditSession {
	if (session === null) throw new Error('The change changed nothing.');
	return session;
}

/** The session a step made, which a suite knows it made. */
export function made(outcome: StepOutcome): EditSession {
	if (outcome.status !== 'made') throw new Error(`The step was ${outcome.status}.`);
	return outcome.session;
}
