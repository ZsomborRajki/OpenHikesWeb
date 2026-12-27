// Hike+Statistics.swift, TimedCoverage.swift and RouteSegments.swift.
// The document's totals survive thinning. A partial GPX clock only
// describes the stretch between the first and last timed points.

import { ElevationAccumulator } from '#lib/elevation/elevation-accumulator.ts';
import type { RoutePoint } from './route.ts';
import { legMeters } from './route-statistics.ts';
import type { SharedHike } from './share-document.ts';
import { SustainedSpeed } from './sustained-speed.ts';

// RouteSegments.maximumCount: some devices cut a file at every lost fix.
const MAXIMUM_SEGMENTS = 30;

class Coverage {
	meters = 0;
	first: number | undefined;
	last: number | undefined;
	#startMeters = 0;
	#endMeters = 0;

	record(seconds: number | undefined, leg: number) {
		this.meters += leg;
		if (seconds === undefined) return;
		if (this.first === undefined) {
			this.first = seconds;
			this.#startMeters = this.meters;
		}
		this.last = seconds;
		this.#endMeters = this.meters;
	}

	get duration() {
		return interval(this.first, this.last);
	}

	speed(distance: number, seconds: number | null) {
		if (seconds === null || seconds <= 0) return null;
		// A share can carry totals alone, with no individual timestamps.
		const fraction =
			this.first === undefined || this.meters === 0
				? 1
				: (this.#endMeters - this.#startMeters) / this.meters;
		const rate = (distance * fraction) / seconds;
		return Number.isFinite(rate) ? rate : null;
	}
}

function interval(from: number | undefined, to: number | undefined) {
	return from !== undefined && to !== undefined && to > from ? to - from : null;
}

class Run {
	coverage = new Coverage();
	climb = new ElevationAccumulator();
	count = 0;
}

function segments(runs: Run[], distance: number) {
	if (runs.length < 2 || runs.length > MAXIMUM_SEGMENTS) return [];
	const walked = runs.reduce((total, run) => total + run.coverage.meters, 0);
	const scale = walked > 0 && distance > 0 ? distance / walked : 1;
	return runs.map(({ coverage, climb }, index) => {
		const meters = coverage.meters * scale;
		return {
			meters,
			seconds: coverage.duration,
			speed: coverage.speed(meters, coverage.duration),
			ascent: climb.hasChange ? climb.gainMeters : null,
			stop: interval(coverage.last, runs[index + 1]?.coverage.first)
		};
	});
}

function moment(startsAt: number | null, seconds: number | undefined) {
	if (startsAt === null || seconds === undefined) return null;
	const date = new Date(startsAt + seconds * 1000);
	return Number.isFinite(date.getTime()) ? date : null;
}

export type HikeTiming = ReturnType<typeof hikeTiming>;

export function hikeTiming(
	{ route, figures }: Pick<SharedHike, 'route' | 'figures'>,
	startsAt: number | null = null
) {
	const coverage = new Coverage();
	const speed = new SustainedSpeed();
	const runs: Run[] = [];
	let current = new Run();
	let previous: RoutePoint | undefined;
	for (const point of route) {
		const meters = previous ? legMeters(previous, point) : 0;
		previous = point;
		coverage.record(point.seconds, meters);
		speed.record(point);
		if (runs.length > MAXIMUM_SEGMENTS) continue;
		if (point.startsSegment) current = new Run();
		current.coverage.record(point.seconds, meters);
		current.climb.record(point.elevation);
		// A lone fix between two pauses belongs to the stop between runs.
		if (++current.count === 2) runs.push(current);
	}
	const distance = figures.distanceMeters ?? coverage.meters;
	return {
		distance,
		overall: coverage.speed(distance, figures.durationSeconds),
		moving: coverage.speed(distance, figures.movingSeconds),
		maximum: speed.maximum,
		start: moment(startsAt, coverage.first),
		end: moment(startsAt, coverage.last),
		segments: coverage.first === undefined ? [] : segments(runs, distance)
	};
}
