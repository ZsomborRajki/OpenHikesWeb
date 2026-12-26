import { describe, expect, it } from 'vitest';
import { legKey, type TrailLegRouting } from '#lib/routing/trail-leg-router.ts';
import { draftFragment } from './draft-link.ts';
import { worstNotice } from './trail-draft.ts';
import { TrailMaker } from './trail-maker.svelte.ts';
import {
	answerFor,
	ManualSchedule,
	nameKey,
	ScriptedHeights,
	ScriptedRouter,
	spot
} from './trail-maker.fixtures.ts';

const ENDS = (from: number, to: number) => ({ start: spot(from), end: spot(to) });

function makerWith(router: TrailLegRouting = new ScriptedRouter()) {
	const heights = new ScriptedHeights();
	const schedule = new ManualSchedule();
	let ids = 0;
	const maker = new TrailMaker({
		router,
		heights: heights.read,
		schedule: schedule.schedule,
		now: () => new Date(Date.UTC(2026, 11, 3, 15, 5)),
		newId: () => `stop${String(++ids)}`,
		locale: 'en-US',
		timeZone: 'UTC'
	});
	return { maker, heights, schedule };
}

function scripted() {
	const router = new ScriptedRouter();
	return { router, ...makerWith(router) };
}

function statuses(maker: TrailMaker): string[] {
	return maker.draft.legs.map((leg) => leg.snap.status);
}

describe('the trail maker', () => {
	it('puts a hut into an empty destination and exports named stops once across Undo and Redo', () => {
		const { maker } = scripted();
		const village = { ...spot(0), name: 'A & B' };
		maker.chooseStop(
			{ ...spot(1), name: 'Hut', symbol: 'shelter' },
			{ kind: 'field', role: 'end' }
		);
		expect(maker.draft.startIsOpen).toBe(true);
		maker.chooseStop(village, { kind: 'field', role: 'start' });
		maker.chooseStop(village, { kind: 'end' });
		maker.undo();
		maker.redo();
		expect(maker.waypoints.map((place) => place.name)).toEqual(['A & B', 'Hut']);
		const file = maker.download();
		expect(file.ok && file.file.contents).toContain('<name>A &amp; B</name>');
		expect(file.ok && file.file.contents).toContain('<sym>Shelter</sym>');
		expect(maker.download('', Array.from({ length: 250 }, () => maker.waypoints).flat())).toEqual({
			ok: false,
			problem: 'tooManyPlaces'
		});
		maker.moveStop(1, spot(3));
		expect(maker.waypoints).toHaveLength(1);
		maker.undo();
		expect(maker.waypoints).toHaveLength(2);
	});
	it('asks about a leg as soon as its second stop goes down, and draws it waiting', () => {
		const { maker, router } = scripted();

		maker.addStop(spot(0));
		maker.addStop(spot(1));

		expect(router.asked).toEqual([ENDS(0, 1)]);
		expect(statuses(maker)).toEqual(['routing']);
		expect(worstNotice(maker.draft)).toBe('routing');
	});

	it('draws the answer, and leaves the stops alone', async () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		const stops = maker.draft.stops;
		const origin = maker.dragOrigin;

		await router.answer(ENDS(0, 1));
		expect(maker.dragOrigin).toBe(origin);

		expect(statuses(maker)).toEqual(['snapped']);
		expect(maker.draft.stops).toBe(stops);
		expect(maker.routeCoordinates).toHaveLength(3);
		expect(worstNotice(maker.draft)).toBeNull();
	});

	it('asks one leg at a time, oldest first, each once however many stops follow', async () => {
		const { maker, router } = scripted();

		for (const step of [0, 1, 2, 3]) maker.addStop(spot(step));
		const asked = router.asked.length;
		await router.answer(ENDS(0, 1));
		const next = router.asked.at(-1);
		await router.answerAll();

		expect(asked).toBe(1);
		expect(next).toEqual(ENDS(1, 2));
		expect(router.asked).toEqual([ENDS(0, 1), ENDS(1, 2), ENDS(2, 3)]);
		expect(statuses(maker)).toEqual(['snapped', 'snapped', 'snapped']);
	});

	it('lands a late answer on its leg, wherever the list has gone since', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2, 3]) maker.addStop(spot(step));
		maker.reorderStop(2, 1);

		await router.answer(ENDS(0, 1));

		expect(maker.draft.legs.map((leg) => leg.key)).toEqual([
			legKey(ENDS(0, 1)),
			legKey(ENDS(1, 3)),
			legKey(ENDS(3, 2))
		]);
		expect(statuses(maker)).toEqual(['snapped', 'routing', 'routing']);
		expect(router.asked).toEqual([ENDS(0, 1), ENDS(1, 3)]);
	});

	it('gives up on the question about a leg an edit took away, and asks the next', () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));

		maker.removeStop(1);

		expect(router.wasGivenUpOn(ENDS(0, 1))).toBe(true);
		expect(router.asked.at(-1)).toEqual(ENDS(0, 2));
		expect(statuses(maker)).toEqual(['routing']);
	});

	it('asks the next leg in line when an edit takes the one out away and makes none', () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));

		maker.removeStop(0);

		expect(router.wasGivenUpOn(ENDS(0, 1))).toBe(true);
		expect(router.asked.at(-1)).toEqual(ENDS(1, 2));
		expect(statuses(maker)).toEqual(['routing']);
	});

	// The router answers nothing for a question given up on, and that late
	// nothing must not free the maker to ask a second question at once.
	it('takes no answer to a question it gave up on, and keeps asking one leg at a time', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2, 3]) maker.addStop(spot(step));
		maker.removeStop(1);
		const asked = [...router.asked];

		await router.answer(ENDS(0, 1), null);

		expect(router.asked).toEqual(asked);
		expect(statuses(maker)).toEqual(['routing', 'routing']);
		await router.answer(ENDS(2, 3));
		expect(statuses(maker)).toEqual(['routing', 'snapped']);
		expect(router.asked.at(-1)).toEqual(ENDS(0, 2));
	});

	it('takes no answer for a leg that is gone, and asks nothing about one no longer waiting', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));
		maker.removeStop(2);

		await router.answer(ENDS(0, 1));

		expect(router.asked).toEqual([ENDS(0, 1)]);
		expect(statuses(maker)).toEqual(['snapped']);
	});

	it('draws a refused leg straight, reports it, and asks again only on Try Again', async () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		await router.answer(ENDS(0, 1), answerFor(ENDS(0, 1), { status: 'refused' }));

		maker.addStop(spot(2));
		await router.answerAll();
		const beforeRetry = router.asked.length;
		maker.retryRefusedLegs();
		await router.answerAll();

		expect(beforeRetry).toBe(2);
		expect(router.asked.at(-1)).toEqual(ENDS(0, 1));
		expect(router.failuresForgotten).toBe(1);
		expect(statuses(maker)).toEqual(['snapped', 'snapped']);
	});

	it('has nothing forgotten or asked by Try Again with no leg refused', () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));

		maker.retryRefusedLegs();

		expect(router.failuresForgotten).toBe(0);
		expect(router.asked).toEqual([ENDS(0, 1)]);
	});

	it('gives a leg the router gave up on back straight, to be asked again on the next edit', async () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));

		await router.answer(ENDS(0, 1), null);
		const given = statuses(maker);
		maker.addStop(spot(2));

		expect(given).toEqual(['freehand']);
		expect(router.asked.slice(1)).toEqual([ENDS(0, 1)]);
	});

	it('straightens the line and asks nothing with Follow Paths off, and asks again with it on', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));

		maker.setFollowsPaths(false);
		maker.addStop(spot(3));
		const off = { asked: router.asked.length, givenUp: router.wasGivenUpOn(ENDS(0, 1)) };
		maker.setFollowsPaths(false);
		maker.setFollowsPaths(true);

		expect(off).toEqual({ asked: 1, givenUp: true });
		expect(router.asked.at(-1)).toEqual(ENDS(0, 1));
		expect(statuses(maker)).toEqual(['routing', 'routing', 'routing']);
		await router.answerAll();
		expect(statuses(maker)).toEqual(['snapped', 'snapped', 'snapped']);
	});

	it('asks nothing for an edit that changes nothing', () => {
		const { maker, router, schedule } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		const waits = schedule.waiting;

		maker.moveStop(1, spot(1));
		maker.removeStop(5);
		maker.reorderStop(0, -1);
		maker.setReturnsToStart(true);
		maker.chooseAlternative(0, 0);

		expect(router.asked).toHaveLength(1);
		expect(schedule.waiting).toEqual(waits);
	});

	it('closes a loop and asks only about the way back', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));
		await router.answerAll();

		maker.setReturnsToStart(true);
		await router.answerAll();

		expect(router.asked.slice(2)).toEqual([ENDS(2, 0)]);
		expect(statuses(maker)).toEqual(['snapped', 'snapped', 'snapped']);
	});

	it('puts a stop into the leg the pointer was on, and asks about the two legs it made', async () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(2));
		await router.answerAll();

		maker.addStop(spot(1), 0);
		await router.answerAll();

		expect(maker.draft.stops.map((stop) => stop.longitude)).toEqual([12.8, 12.81, 12.82]);
		expect(router.asked.slice(1)).toEqual([ENDS(0, 1), ENDS(1, 2)]);
	});

	it('names an unnamed stop after the way under it when a leg there lands, and never renames one', async () => {
		const { maker, router } = scripted();
		router.names.set(nameKey(spot(0)), 'Ridge Path');
		router.names.set(nameKey(spot(1)), 'Salzalpensteig');
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		await router.answerAll();
		router.names.set(nameKey(spot(1)), 'Another Way');

		maker.addStop(spot(2));
		await router.answerAll();

		expect(maker.draft.stops.map((stop) => stop.name)).toEqual([
			'Ridge Path',
			'Salzalpensteig',
			''
		]);
	});

	it('forgets a moved stop’s name, and names it again for where it stands once a leg there lands', async () => {
		const { maker, router } = scripted();
		router.names.set(nameKey(spot(1)), 'Old Spot');
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		await router.answerAll();

		maker.moveStop(1, spot(3));
		const moved = maker.draft.stops[1]?.name;
		router.names.set(nameKey(spot(3)), 'New Spot');
		await router.answerAll();

		expect(moved).toBe('');
		expect(maker.draft.stops[1]?.name).toBe('New Spot');
	});

	it('names a stop from the ground the router holds as it goes down, with Follow Paths off too', () => {
		const { maker, router } = scripted();
		router.names.set(nameKey(spot(1)), 'Ridge Path');
		maker.setFollowsPaths(false);

		maker.addStop(spot(0));
		maker.addStop(spot(1));

		expect(maker.draft.stops.map((stop) => stop.name)).toEqual(['', 'Ridge Path']);
		expect(router.asked).toEqual([]);
	});

	it('draws an alternative chosen, and keeps it through Follow Paths off and on', async () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		await router.answer(ENDS(0, 1), answerFor(ENDS(0, 1), { status: 'snapped' }, 1));
		const offered = maker.draft.legs[0]?.alternatives[0]?.coordinates;

		maker.chooseAlternative(0, 0);
		const chosen = maker.draft.legs[0]?.coordinates;
		maker.setFollowsPaths(false);
		maker.setFollowsPaths(true);
		await router.answer(ENDS(0, 1), answerFor(ENDS(0, 1), { status: 'snapped' }, 1));

		expect(chosen).toBe(offered);
		expect(maker.draft.legs[0]?.coordinates).toEqual(offered);
	});

	it('keeps the drawing in its fragment, and opens a fragment as the drawing it holds', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));
		maker.setReturnsToStart(true);
		const fragment = maker.fragment;
		const other = scripted();

		const opened = other.maker.openLink(`#${fragment}`);
		await other.router.answerAll();

		expect(fragment).toBe(draftFragment({ ...maker.draft }));
		expect(fragment.startsWith('1.l.')).toBe(true);
		expect(opened).toEqual({ ok: true });
		expect(
			other.maker.draft.stops.map(({ latitude, longitude }) => ({ latitude, longitude }))
		).toEqual([spot(0), spot(1), spot(2)]);
		expect(other.maker.draft.returnsToStart).toBe(true);
		expect(other.router.asked).toHaveLength(3);
		expect(router.asked.length).toBeGreaterThan(0);
	});

	it('opens a fragment it cannot read as an empty drawing, and says why', () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));

		expect(maker.openLink('#2.x.nonsense')).toEqual({ ok: false, problem: 'unsupportedVersion' });
		expect(maker.draft.stops).toEqual([]);
		expect(maker.fragment).toBe('');
		expect(router.wasGivenUpOn(ENDS(0, 1))).toBe(true);
	});

	it('opens a fragment with Follow Paths off straight, asking nothing', () => {
		const { maker, router } = scripted();

		maker.openLink(
			draftFragment({
				stops: [spot(0), spot(1)],
				returnsToStart: false,
				followsPaths: false,
				startIsOpen: false
			})
		);

		expect(statuses(maker)).toEqual(['freehand']);
		expect(router.asked).toEqual([]);
	});

	it('throws the drawing away, keeping Follow Paths as it was', () => {
		const { maker, router, schedule } = scripted();
		maker.setFollowsPaths(false);
		maker.addStop(spot(0));
		maker.addStop(spot(1));

		maker.clear();

		expect(maker.draft.stops).toEqual([]);
		expect(maker.draft.followsPaths).toBe(false);
		expect(schedule.waiting).toEqual([]);
		expect(router.asked).toEqual([]);
	});

	it('stops asking when closed, and keeps the drawing', () => {
		const { maker, router, schedule } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));

		maker.close();

		expect(router.wasGivenUpOn(ENDS(0, 1))).toBe(true);
		expect(statuses(maker)).toEqual(['freehand']);
		expect(maker.draft.stops).toHaveLength(2);
		expect(schedule.waiting).toEqual([]);
	});

	it('makes no file of fewer than two stops', () => {
		const { maker } = scripted();
		maker.addStop(spot(0));

		expect(maker.download('Anything')).toEqual({ ok: false, problem: 'tooFewStops' });
	});

	it('makes a GPX file of the line as drawn, named as asked or after when it was made', async () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		maker.addStop(spot(2));
		await router.answer(ENDS(0, 1));

		const named = maker.download('  Königssee Loop  ');
		const unnamed = maker.download('   ');

		expect(maker.defaultTitle()).toMatch(/^Trail, Dec 3, 2026, 3:05\sPM$/);
		expect(named.ok && named.file.name).toBe('Königssee Loop.gpx');
		expect(unnamed.ok && unnamed.file.name).toMatch(/^Trail, Dec 3, 2026, 3-05\sPM\.gpx$/);
		// The snapped leg's three points and the waiting leg's straight line, joined once.
		expect(named.ok && named.file.contents.match(/<trkpt /g)).toHaveLength(4);
		expect(named.ok && named.file.contents).not.toContain('<ele>');
	});
	it('walks every drawing change both ways without asking about a settled leg', async () => {
		const { maker, router } = scripted();
		const edits = [
			() => maker.addStop(spot(0)),
			() => maker.addStop(spot(2)),
			() => maker.addStop(spot(1), 0),
			() => maker.setReturnsToStart(true),
			() => maker.reorderStop(2, -1),
			() => maker.moveStop(1, spot(3)),
			() => maker.removeStop(2),
			() => maker.setFollowsPaths(false),
			() => maker.clear()
		];
		const drafts = [maker.draft];
		for (const edit of edits) {
			edit();
			await router.answerAll();
			drafts.push(maker.draft);
		}
		const count = router.asked.length;
		for (const draft of drafts.slice(0, -1).reverse()) {
			expect(maker.canUndo).toBe(true);
			maker.undo();
			expect(maker.draft).toEqual(draft);
		}
		expect(maker.canUndo).toBe(false);
		maker.undo();
		for (const draft of drafts.slice(1)) {
			expect(maker.canRedo).toBe(true);
			maker.redo();
			expect(maker.draft).toEqual(draft);
		}
		expect(maker.canRedo).toBe(false);
		maker.redo();
		expect(router.asked).toHaveLength(count);
	});

	it('keeps answers and choices separate across edits made while the route was being found', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));
		maker.undo();
		expect(router.wasGivenUpOn(ENDS(0, 1))).toBe(false);
		const route = answerFor(ENDS(0, 1), { status: 'snapped' }, 1);
		await router.answer(ENDS(0, 1), route);
		maker.redo();
		await router.answerAll();
		maker.chooseAlternative(0, 0);
		const chosen = maker.routeCoordinates;
		maker.undo();
		maker.undo();
		expect(maker.routeCoordinates).toEqual(route.coordinates);
		maker.moveStop(0, spot(0));
		maker.removeStop(-1);
		expect(maker.canRedo).toBe(true);
		maker.redo();
		maker.redo();
		expect(maker.routeCoordinates).toEqual(chosen);
		expect(router.asked).toEqual([ENDS(0, 1), ENDS(1, 2)]);
		maker.undo();
		maker.setFollowsPaths(false);
		expect(maker.canRedo).toBe(false);
		maker.undo();
		expect(maker.draft.legs[0]?.coordinates).toEqual(route.coordinates);
	});

	it('restores a leg answered only after a later edit and keeps the result of a retry', async () => {
		const { maker, router } = scripted();
		for (const step of [0, 1, 2]) maker.addStop(spot(step));
		await router.answerAll({ status: 'refused' });
		maker.undo();
		expect(statuses(maker)).toEqual(['refused']);
		maker.retryRefusedLegs();
		maker.redo();
		expect(statuses(maker)).toEqual(['routing', 'refused']);
		expect(router.wasGivenUpOn(ENDS(0, 1))).toBe(false);
		maker.undo();
		await router.answerAll();
		maker.redo();
		expect(statuses(maker)).toEqual(['snapped', 'refused']);
		maker.undo();
		expect(statuses(maker)).toEqual(['snapped']);
		expect(router.asked).toHaveLength(3);
		maker.openLink(maker.fragment);
		expect([maker.canUndo, maker.canRedo]).toEqual([false, false]);
		expect(statuses(maker)).toEqual(['routing']);
	});

	it('ignores a cancelled route and restarts it only when its missing leg comes back', async () => {
		const { maker, router } = scripted();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		maker.undo();
		expect(router.wasGivenUpOn(ENDS(0, 1))).toBe(true);
		await router.answer(ENDS(0, 1));
		expect(statuses(maker)).toEqual([]);
		maker.redo();
		expect(statuses(maker)).toEqual(['routing']);
		await router.answerAll();
		maker.undo();
		maker.redo();
		expect(statuses(maker)).toEqual(['snapped']);
		expect(router.asked).toHaveLength(2);
		maker.close();
		expect(maker.canUndo).toBe(false);
	});
});
