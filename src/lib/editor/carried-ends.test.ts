import { describe, expect, it } from 'vitest';
import { distanceMeters } from '#lib/general/geodesy.ts';
import { carriedEnds, NO_CARRIED_ENDS, type CarriedEnds } from './carried-ends.ts';
import { plainPoint, type EditPoint } from './edit-point.ts';
import { distancesAlong } from './route-trim.ts';

const METERS_PER_DEGREE = distanceMeters(
	{ latitude: 0, longitude: 0 },
	{ latitude: 0, longitude: 1 }
);

/** A line eastward along the equator, a fix every ten seconds (RouteCarriedEndsTests.swift:28-66). */
class Line {
	readonly route: EditPoint[] = [];
	#meters = 0;
	#seconds = 0;

	constructor() {
		this.#append(false);
	}

	/** `distance` meters on foot, at a hiker's pace. */
	walk(distance: number, stamped = true): this {
		return this.#move(distance, 12, stamped);
	}

	/** `distance` meters at a car's speed. */
	drive(distance: number): this {
		return this.#move(distance, 150, true);
	}

	/** A pause that ends `distance` meters further on, an hour later. */
	pause(distance: number): this {
		this.#meters += distance;
		this.#seconds += 3600;
		this.#append(true);
		return this;
	}

	#move(distance: number, metersPerFix: number, stamped: boolean): this {
		const fixes = Math.ceil(distance / metersPerFix);
		for (let fix = 0; fix < fixes; fix++) {
			this.#meters += distance / fixes;
			this.#seconds += 10;
			this.#append(false, stamped);
		}
		return this;
	}

	#append(resumed: boolean, stamped = true): void {
		this.route.push(
			plainPoint(
				{ latitude: 0, longitude: this.#meters / METERS_PER_DEGREE },
				stamped ? this.#seconds : undefined,
				{ startsSegment: resumed, inferred: false }
			)
		);
	}
}

function endsOf(line: Line): { ends: CarriedEnds; total: number } {
	const distances = distancesAlong(line.route);
	return { ends: carriedEnds(line.route, distances), total: distances.at(-1) ?? 0 };
}

describe('the carried ends of a line', () => {
	it('end a hike with the drive home recorded after it', () => {
		const { ends, total } = endsOf(new Line().walk(4000).drive(9000));

		expect(ends.leading).toBeNull();
		expect(ends.trailing?.stretch.from).toBeCloseTo(4000, 0);
		expect(ends.trailing?.stretch.to).toBe(total);
		expect(ends.trailing?.carriedMeters).toBeCloseTo(9000, 0);
	});

	it('begin a hike with the drive to the trailhead', () => {
		const { ends } = endsOf(new Line().drive(6000).walk(5000));

		expect(ends.trailing).toBeNull();
		expect(ends.leading?.stretch.from).toBe(0);
		expect(ends.leading?.stretch.to).toBeCloseTo(6000, 0);
	});

	it('take in a stop on the drive and the steps from the car', () => {
		const { ends, total } = endsOf(new Line().walk(4000).drive(3000).walk(80).drive(5000).walk(60));

		expect(ends.trailing?.stretch.from).toBeCloseTo(4000, 0);
		expect(ends.trailing?.stretch.to).toBe(total);
		expect(ends.trailing?.carriedMeters).toBeCloseTo(8000, 0);
	});

	it('are none where a real walk follows the drive', () => {
		expect(endsOf(new Line().walk(4000).drive(5000).walk(900)).ends).toBe(NO_CARRIED_ENDS);
	});

	it('end a recording paused through the drive with the pause', () => {
		const { ends, total } = endsOf(new Line().walk(4000).pause(12_000).walk(50));

		expect(ends.trailing?.stretch.from).toBeCloseTo(4000, 0);
		expect(ends.trailing?.stretch.to).toBe(total);
		expect(ends.trailing?.carriedMeters).toBeCloseTo(12_000, 0);
	});

	it('are none where the hiker stayed put through a pause, or a few fixes were fast', () => {
		expect(endsOf(new Line().walk(4000).pause(20).walk(50)).ends).toBe(NO_CARRIED_ENDS);
		expect(endsOf(new Line().walk(4000).drive(300)).ends).toBe(NO_CARRIED_ENDS);
	});

	it('are none on a line carried from end to end, or with too short a walk between its ends', () => {
		expect(endsOf(new Line().drive(20_000)).ends).toBe(NO_CARRIED_ENDS);
		expect(endsOf(new Line().drive(6000).walk(250).drive(6000)).ends).toBe(NO_CARRIED_ENDS);
	});

	it('are none on a walked line, a line with no times, or one too short to read', () => {
		expect(endsOf(new Line().walk(8000)).ends).toBe(NO_CARRIED_ENDS);
		expect(endsOf(new Line().walk(3000, false).walk(1500, false)).ends).toBe(NO_CARRIED_ENDS);
		expect(carriedEnds([], [])).toBe(NO_CARRIED_ENDS);
		expect(carriedEnds(new Line().route, [0])).toBe(NO_CARRIED_ENDS);
	});
});
