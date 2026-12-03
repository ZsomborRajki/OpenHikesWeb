import { describe, expect, it } from 'vitest';
import { distanceMeters, type Coordinate } from '#lib/general/geodesy.ts';
import type { TrailGraph } from '#lib/routing/trail-graph.ts';
import { TrailMaker } from './trail-maker.svelte.ts';
import {
	bentWay,
	ManualSchedule,
	ScriptedHeights,
	ScriptedRouter,
	spot
} from './trail-maker.fixtures.ts';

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

/** One alpine path through `points`, a node at each: what a router holds under a leg along it. */
function alpinePath(points: readonly Coordinate[]): TrailGraph {
	return {
		nodes: points.map((point, index) => ({ id: index + 1, ...point })),
		edges: points.slice(1).map((point, index) => ({
			wayId: 7,
			segmentIndex: index,
			fromNodeId: index + 1,
			toNodeId: index + 2,
			lengthMeters: distanceMeters(points[index] ?? point, point),
			highway: 'path',
			tags: { sacScale: 'alpine_hiking' }
		}))
	};
}

/** A climb of 100 m, a drop of 50 m and a climb of 150 m along any line. */
function hills(_: Coordinate, index: number): number {
	return [500, 600, 550, 700][index % 4] ?? 0;
}

describe('the trail maker’s colors', () => {
	it('colors the line by how steep it is once its heights land, and not before', async () => {
		const { maker, router, heights, schedule } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));
		await router.answerAll();
		const before = maker.shadesFor('elevation');

		schedule.elapse();
		await heights.answer(hills);

		expect(before).toEqual([]);
		expect(maker.shadesFor('elevation').length).toBeGreaterThan(0);
		expect(maker.shadesFor('off')).toEqual([]);
	});

	it('colors the line by difficulty from the graph the router holds, once no leg waits', async () => {
		const { maker, router } = scripted();
		router.held = alpinePath(bentWay({ start: spot(0), end: spot(1) }, 0.001).coordinates);
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		const waiting = maker.shadesFor('difficulty');
		const asked = router.heldAround.length;

		await router.answerAll();

		expect(waiting).toEqual([]);
		expect(asked).toBe(0);
		expect(maker.shadesFor('difficulty').map((run) => run.shade)).toEqual(['hard']);
		expect(router.heldAround.at(-1)).toEqual(maker.routeCoordinates);
	});

	it('colors no leg by difficulty that no path joins', async () => {
		const { maker, router } = scripted();
		router.held = alpinePath([spot(0), spot(1)]);
		maker.addStop(spot(0));
		maker.addStop(spot(1));

		await router.answerAll({ status: 'unmapped', gap: 'noPathBetween' });

		expect(maker.shadesFor('difficulty')).toEqual([]);
	});

	it('colors nothing by difficulty where the router does not hold the ground', () => {
		const { maker } = scripted();
		maker.setFollowsPaths(false);
		maker.addStop(spot(0));
		maker.addStop(spot(1));

		expect(maker.shadesFor('difficulty')).toEqual([]);
	});

	it('awaits the heights while a leg is routed, the drawing settles and the question is out', async () => {
		const { maker, router, heights, schedule } = scripted();
		maker.addStop(spot(0));
		const lone = maker.awaitsHeights;
		maker.addStop(spot(1));
		const routing = maker.awaitsHeights;
		await router.answerAll();
		const settling = maker.awaitsHeights;
		schedule.elapse();
		const asking = maker.awaitsHeights;

		await heights.answer(hills);

		expect([lone, routing, settling, asking]).toEqual([false, true, true, true]);
		expect(maker.awaitsHeights).toBe(false);
	});

	it('awaits no heights that could not be read', async () => {
		const { maker, router, heights, schedule } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		await router.answerAll();
		schedule.elapse();

		await heights.fail();

		expect(maker.awaitsHeights).toBe(false);
	});
});
