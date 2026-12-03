import { describe, expect, it } from 'vitest';
import { goldenHeightReader } from '#lib/elevation/elevation-square.fixtures.ts';
import { sampleIndexes } from '#lib/elevation/line-elevation.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';
import { aHike, WALK_TEXT } from '#lib/hikes/hike.fixtures.ts';
import { walkingTimeSeconds } from '#lib/hikes/walking-time.ts';
import { goldenRouter } from '#lib/routing/trail-leg-router.fixtures.ts';
import type { TrailGraph } from '#lib/routing/trail-graph.ts';
import type { LegRoute, TrailLegEnds, TrailLegRouting } from '#lib/routing/trail-leg-router.ts';
import { TrailMaker } from './trail-maker.svelte.ts';
import { ManualSchedule, ScriptedHeights, ScriptedRouter, spot } from './trail-maker.fixtures.ts';

function scripted() {
	const router = new ScriptedRouter();
	const heights = new ScriptedHeights();
	const schedule = new ManualSchedule();
	let ids = 0;
	const maker = new TrailMaker({
		router,
		heights: heights.read,
		schedule: schedule.schedule,
		now: () => new Date(0),
		newId: () => `stop${String(++ids)}`
	});
	return { maker, router, heights, schedule };
}

/** A drawing of a snapped line through `steps`, every leg answered. */
async function drawn(...steps: number[]) {
	const parts = scripted();
	for (const step of steps) parts.maker.addStop(spot(step));
	await parts.router.answerAll();
	return parts;
}

/** A climb of 100 m, a drop of 50 m and a climb of 150 m along any line. */
function hills(_: Coordinate, index: number): number {
	return [500, 600, 550, 700][index % 4] ?? 0;
}

describe('the trail maker’s climb', () => {
	it('is asked once the drawing has stood still for two seconds', async () => {
		const { maker, heights, schedule } = await drawn(0, 1, 2);

		const waits = schedule.waiting;
		schedule.elapse();

		expect(waits).toEqual([2000]);
		expect(heights.asked).toHaveLength(1);
		expect(maker.isMeasuring).toBe(true);
	});

	it('reads the line at its own points, then each stop with no height, in one question', async () => {
		const { maker, heights, schedule } = await drawn(0, 1, 2);

		schedule.elapse();

		expect(heights.asked[0]?.coordinates).toEqual([
			...sampleIndexes(maker.routeCoordinates.length).map((index) => maker.routeCoordinates[index]),
			spot(0),
			spot(1),
			spot(2)
		]);
	});

	it('gives the figures, the profile and the stops’ heights once the heights land', async () => {
		const { maker, heights, schedule } = await drawn(0, 1);
		schedule.elapse();

		await heights.answer(hills);

		// The line's three points read 500, 600, 550; its two stops 700 and 500.
		const { distanceMeters, climb, walkingSeconds } = maker.figures;
		expect(climb).toEqual({
			ascentMeters: 100,
			descentMeters: 50,
			highestMeters: 600,
			lowestMeters: 500
		});
		expect(walkingSeconds).toBe(walkingTimeSeconds(distanceMeters, 100, 50));
		expect(maker.isMeasuring).toBe(false);
		expect(maker.profile?.samples.map((sample) => sample.elevationMeters)).toEqual([500, 600, 550]);
		expect(maker.draft.stops.map((stop) => stop.heightMeters)).toEqual([700, 500]);
	});

	it('times the line at the flat pace until its climb is known', async () => {
		const { maker } = await drawn(0, 1);

		expect(maker.figures.climb).toBeNull();
		expect(maker.figures.walkingSeconds).toBe(walkingTimeSeconds(maker.figures.distanceMeters));
		expect(maker.profile).toBeNull();
	});

	it('times a line too short to time as a minute, never as none', () => {
		const parts = scripted();
		parts.maker.addStop(spot(0));
		parts.maker.addStop({ latitude: spot(0).latitude + 0.0002, longitude: spot(0).longitude });

		expect(parts.maker.figures.distanceMeters).toBeLessThan(33);
		expect(parts.maker.figures.walkingSeconds).toBe(60);
	});

	it('forgets the climb of a refused leg’s straight line when Try Again asks about it', async () => {
		const parts = scripted();
		parts.maker.addStop(spot(0));
		parts.maker.addStop(spot(1));
		await parts.router.answerAll({ status: 'refused' });
		parts.schedule.elapse();
		await parts.heights.answer(hills);
		const known = parts.maker.figures.climb;

		parts.maker.retryRefusedLegs();

		expect(known).not.toBeNull();
		expect(parts.maker.figures.climb).toBeNull();
		expect(parts.maker.profile).toBeNull();
		expect(parts.maker.shadesFor('elevation')).toEqual([]);
	});

	it('asks one question for a run of changes', async () => {
		const { maker, router, heights, schedule } = await drawn(0, 1);

		maker.addStop(spot(2));
		maker.addStop(spot(3));
		await router.answerAll();
		schedule.elapse();

		expect(heights.asked).toHaveLength(1);
	});

	it('takes the figure away the moment the line changes, and gives up on the question out', async () => {
		const { maker, router, heights, schedule } = await drawn(0, 1);
		schedule.elapse();
		await heights.answer(hills);
		const known = maker.figures.climb;
		maker.addStop(spot(2));
		const changed = maker.figures.climb;
		await router.answerAll();
		schedule.elapse();

		maker.moveStop(2, spot(3));

		expect(known).not.toBeNull();
		expect(changed).toBeNull();
		expect(heights.asked[1]?.signal?.aborted).toBe(true);
		expect(maker.isMeasuring).toBe(false);
	});

	it('takes no answer about a line that has changed since', async () => {
		const { maker, heights, schedule } = await drawn(0, 1);
		schedule.elapse();

		maker.chooseAlternative(0, 0);
		maker.setReturnsToStart(true);
		maker.addStop(spot(4));
		await heights.answer(hills);

		expect(maker.figures.climb).toBeNull();
		expect(maker.draft.stops.map((stop) => stop.heightMeters)).toEqual([null, null, null]);
	});

	it('measures no line with a leg still waiting, only the stops, and the line once the leg lands', async () => {
		const { maker, router, heights, schedule } = await drawn(0, 1);
		maker.addStop(spot(2));
		schedule.elapse();
		const whileRouting = { asked: heights.asked[0]?.coordinates, measuring: maker.isMeasuring };
		await heights.answer();

		await router.answerAll();
		schedule.elapse();

		expect(whileRouting).toEqual({ asked: [spot(0), spot(1), spot(2)], measuring: false });
		expect(maker.figures.climb).toBeNull();
		expect(heights.asked[1]?.coordinates).toHaveLength(5);
	});

	it('asks only the height of a lone stop, and nothing at all once every stop has one', async () => {
		const { maker, heights, schedule } = scripted();
		maker.addStop(spot(0));
		schedule.elapse();
		await heights.answer();

		maker.setFollowsPaths(false);
		schedule.elapse();

		expect(heights.asked.map((asked) => asked.coordinates)).toEqual([[spot(0)]]);
		expect(maker.draft.stops[0]?.heightMeters).toBe(500);
	});

	it('leaves a length and no climb where no heights could be read', async () => {
		const { maker, heights, schedule } = await drawn(0, 1);
		schedule.elapse();

		await heights.fail();

		expect(maker.figures.climb).toBeNull();
		expect(maker.isMeasuring).toBe(false);
		expect(maker.figures.distanceMeters).toBeGreaterThan(0);
	});

	it('gives no climb to a line across ground with no heights, and no height to a stop on it', async () => {
		const { maker, heights, schedule } = await drawn(0, 1);
		schedule.elapse();

		await heights.answer(() => Number.NaN);

		expect(maker.figures.climb).toBeNull();
		expect(maker.draft.stops.map((stop) => stop.heightMeters)).toEqual([null, null]);
	});

	it('forgets the figure when the drawing is thrown away, and asks nothing about the next one', async () => {
		const { maker, heights, schedule } = await drawn(0, 1);

		maker.clear();
		schedule.elapse();

		expect(heights.asked).toEqual([]);
	});

	it('writes the heights into the file, once the line has them', async () => {
		const { maker, heights, schedule } = await drawn(0, 1);
		schedule.elapse();
		await heights.answer(hills);

		const file = maker.download('Hills');

		expect(file.ok && file.file.contents.match(/<ele>/g)).toHaveLength(3);
	});

	// Over the tile server's own squares: the golden walk's trails and heights.
	it('draws and measures a trail over the golden squares, as the pieces give it', async () => {
		const router = new AwaitedRouter(goldenRouter());
		const schedule = new ManualSchedule();
		const read = goldenHeightReader();
		const measuring: { answer?: ReturnType<typeof read> } = {};
		let ids = 0;
		const maker = new TrailMaker({
			router,
			heights: (coordinates, signal) => (measuring.answer = read(coordinates, signal)),
			schedule: schedule.schedule,
			now: () => new Date(0),
			newId: () => `stop${String(++ids)}`
		});
		const walk = aHike({}, WALK_TEXT).route;

		for (const index of [0, 12, 24]) {
			const point = walk[index];
			if (point !== undefined)
				maker.addStop({ latitude: point.latitude, longitude: point.longitude });
		}
		await router.settled();
		schedule.elapse();
		await measuring.answer;

		const { distanceMeters, climb } = maker.figures;
		expect(maker.draft.legs.map((leg) => [leg.snap.status, leg.coordinates.length])).toEqual([
			['snapped', 74],
			['snapped', 80]
		]);
		expect(distanceMeters).toBeCloseTo(3372.0, 1);
		expect(climb?.ascentMeters).toBeCloseTo(215.7, 1);
		expect(climb?.descentMeters).toBeCloseTo(166.4, 1);
		expect(maker.draft.stops.map((stop) => stop.name)).toEqual([
			'SalzAlpenSteig',
			'Rauchbichl',
			''
		]);
		expect(maker.draft.stops.map((stop) => stop.heightMeters !== null)).toEqual([true, true, true]);
	});
});

/** A real router whose answers a suite can wait on, each after the maker has taken it in. */
class AwaitedRouter implements TrailLegRouting {
	readonly #router: TrailLegRouting;
	readonly #answers: Promise<LegRoute | null>[] = [];

	constructor(router: TrailLegRouting) {
		this.#router = router;
	}

	route(ends: TrailLegEnds, signal?: AbortSignal): Promise<LegRoute | null> {
		const answer = this.#router.route(ends, signal);
		this.#answers.push(answer);
		return answer;
	}

	trailName(point: Coordinate): string | null {
		return this.#router.trailName(point);
	}

	graphAround(coordinates: readonly Coordinate[]): TrailGraph | null {
		return this.#router.graphAround(coordinates);
	}

	forgetFailures(): void {
		this.#router.forgetFailures();
	}

	/** Waits for every answer, and every one the answers lead to. */
	async settled(): Promise<void> {
		for (let answer = this.#answers.shift(); answer !== undefined; answer = this.#answers.shift()) {
			await answer;
		}
	}
}
