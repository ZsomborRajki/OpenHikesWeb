//
// The figures of an edited line, worked out as the iOS app works them out
// when an edit is saved (RouteEditSave.swift:369, 516-522) and written into a
// link's document (HikeLinkDocument.swift:306-331): the same rules, so an
// edited hike adds up here as it would in the app.
//
// The distance is the hike's own less what the edit took off, not the edited
// line measured again: a recording's distance leaves out the wander of its
// stops, so the app subtracts what was removed. The climb is the 3 m
// accumulator's, each pause ending a run. The duration is the first timed
// point to the last, and the moving time leaves out every half minute the
// hiker stood within 15 m of one spot. A line with no clock left, turned
// round or begun elsewhere, is a trail, and has DIN 33466's walking time
// instead.
//

import { ElevationAccumulator } from '#lib/elevation/elevation-accumulator.ts';
import { distanceMeters } from '#lib/general/geodesy.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import type { SharedHike } from '#lib/hikes/share-document.ts';
import { walkingTimeSeconds } from '#lib/hikes/walking-time.ts';
import type { EditPoint } from './edit-point.ts';
import { timeAtHandle, type EditSession } from './edit-session.ts';

/** The figures a hike shows, as a share document carries them. */
export type HikeFigures = SharedHike['figures'];

/** What the edited line's distance is measured against. */
export interface DistanceBasis {
	/** The hike's own distance, before the edit. */
	readonly hikeDistanceMeters: number;
	/** The length of the line the editor opened. */
	readonly lineLengthMeters: number;
}

/** The figures the chart's strip shows as the handles move (RouteTrimDetails.swift:17-63). */
export interface CutFigures {
	/** Whether the handles pick a stretch out, so `keptMeters` is the stretch's length. */
	readonly isStretch: boolean;
	readonly keptMeters: number;
	/** The hike's distance with the cuts made: its own, less what they take off. */
	readonly distanceMeters: number;
	readonly removedMeters: number;
	/** The time between the cuts, or `null` where the line has no clock at either. */
	readonly durationSeconds: number | null;
}

/** How long a hiker stays within a small area before it is no longer walking (MovementThresholds.swift:24-26). */
const STATIONARY_SECONDS = 30;
const STATIONARY_METERS = 15;
/** The slowest a hiker goes and is still walking, in meters a second (Hike+Statistics.swift:51-53). */
const STILLNESS_RATE = STATIONARY_METERS / STATIONARY_SECONDS;
/** How many samples gone by the window keeps before it lets them go. */
const WINDOW_SLACK = 1024;

// Library records use the same heights before the document rounds them.
export function lineHeights(route: readonly EditPoint[]) {
	const climb = new ElevationAccumulator();
	for (const point of route) {
		if (point.startsSegment === true) climb.endRun();
		climb.record(point.elevation);
	}
	return climb;
}

/** The figures of `route`, the edited line, rounded as a document rounds them. */
export function editedFigures(route: readonly EditPoint[], basis: DistanceBasis): HikeFigures {
	const length = routeLengthMeters(route);
	const removed = basis.lineLengthMeters - length;
	const distance = Math.max(0, Math.min(length, basis.hikeDistanceMeters - removed));
	const climb = lineHeights(route);
	const ascent = climb.hasChange ? rounded(climb.gainMeters) : null;
	const descent = climb.hasChange ? rounded(climb.lossMeters) : null;
	const duration = durationSeconds(route);
	const moving = duration === null ? 0 : Math.min(movingSeconds(route), duration);
	const isTrail = duration === null;
	return {
		distanceMeters: Number.isFinite(distance) ? rounded(distance) : null,
		ascentMeters: ascent,
		descentMeters: descent,
		highestMeters: rounded(climb.maximumMeters),
		lowestMeters: rounded(climb.minimumMeters),
		durationSeconds: rounded(duration),
		movingSeconds: moving > 0 ? rounded(moving) : null,
		estimatedSeconds:
			isTrail && distance > 0 && ascent !== null && descent !== null
				? rounded(walkingTimeSeconds(distance, ascent, descent))
				: null
	};
}

/** The strip's figures for where the handles of `session` stand: arithmetic on the cuts, cheap at a drag's rate. */
export function cutFigures(session: EditSession, basis: DistanceBasis): CutFigures {
	const kept = Math.max(session.endMeters - session.startMeters, 0);
	const [began, ended] = [timeAtHandle(session, 'start'), timeAtHandle(session, 'end')];
	const duration = began === undefined || ended === undefined ? 0 : ended - began;
	return {
		isStretch: session.isSelectingStretch,
		keptMeters: kept,
		distanceMeters: Math.max(
			0,
			Math.min(kept, basis.hikeDistanceMeters - (basis.lineLengthMeters - kept))
		),
		removedMeters: Math.max(session.line.totalMeters - kept, 0),
		durationSeconds: duration > 0 ? duration : null
	};
}

/** The time from the first timed point to the last, or `null` unless the clock ran forward (Hike+Statistics.swift:390-406). */
export function durationSeconds(route: readonly EditPoint[]): number | null {
	const first = route.find((point) => point.seconds !== undefined)?.seconds;
	const last = route.findLast((point) => point.seconds !== undefined)?.seconds;
	return first !== undefined && last !== undefined && last > first ? last - first : null;
}

interface Sample {
	readonly seconds: number;
	readonly point: EditPoint;
}

/**
 * The seconds `route` was walked: every gap between two timed points but
 * those in which the hiker had stood within 15 m of one spot for half a
 * minute. A pause is not judged, and a point that does not move the clock
 * on is passed over whole (Hike+Statistics.swift:48-148).
 */
export function movingSeconds(route: readonly EditPoint[]): number {
	const clock = new MovingClock();
	for (const point of route) clock.record(point);
	return clock.seconds;
}

/** The app's `MovingTimeAccumulator`: the half minute behind the latest sample, and the seconds counted. */
class MovingClock {
	seconds = 0;
	#window: Sample[] = [];
	/** Where the window begins in `#window`: samples before it are gone by. */
	#first = 0;
	#previous: Sample | null = null;

	record(point: EditPoint): void {
		if (point.startsSegment === true) {
			this.#window = [];
			this.#first = 0;
			this.#previous = null;
		}
		if (point.seconds === undefined) return;
		const elapsed = this.#previous === null ? null : point.seconds - this.#previous.seconds;
		if (elapsed !== null && !(elapsed > 0)) return;
		const sample = { seconds: point.seconds, point };
		this.#previous = sample;
		this.#window.push(sample);
		this.#trim(sample.seconds);
		if (elapsed !== null && isMoving(this.#window[this.#first], sample)) this.seconds += elapsed;
	}

	/** Lets go of the samples a full half minute behind `newest`, but one. */
	#trim(newest: number): void {
		const window = this.#window;
		while (
			window.length - this.#first > 1 &&
			newest - (window[this.#first + 1]?.seconds ?? 0) >= STATIONARY_SECONDS
		) {
			this.#first++;
		}
		// The window is a half minute long, not the route's length.
		if (this.#first > WINDOW_SLACK) [this.#window, this.#first] = [window.slice(this.#first), 0];
	}
}

/** Whether the hiker got anywhere between the oldest sample of the window and `sample`. */
function isMoving(anchor: Sample | undefined, sample: Sample): boolean {
	if (anchor === undefined) return true;
	const span = sample.seconds - anchor.seconds;
	if (span < STATIONARY_SECONDS) return true;
	return distanceMeters(anchor.point, sample.point) >= STILLNESS_RATE * span;
}

/** `value` to the nearest whole number, a half away from zero, as Swift's `rounded()`. */
function rounded<Value extends number | null>(value: Value): Value {
	// `|| 0`: a value that rounds to nothing is 0, never -0.
	return (value === null ? null : Math.sign(value) * Math.round(Math.abs(value)) || 0) as Value;
}
