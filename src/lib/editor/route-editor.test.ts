import { describe, expect, it } from 'vitest';
import type { XmlElement } from '#lib/hikes/gpx/gpx-document.ts';
import { aHike } from '#lib/hikes/hike.fixtures.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import type { TrailGraph } from '#lib/routing/trail-graph.ts';
import { keptEndsMeet, spotOf } from './edit-session.ts';
import { startSpot } from './measured-line.ts';
import { gpxTree, ScriptedGraph, ScriptedRouter } from './route-editor.fixtures.ts';
import { RouteEditor } from './route-editor.svelte.ts';

const HIKE = aHike();
const LENGTH = routeLengthMeters(HIKE.route);
/** A loop round a square, some 450 m a side. */
const SQUARE = [
	{ latitude: 47.6, longitude: 12.98 },
	{ latitude: 47.604, longitude: 12.98 },
	{ latitude: 47.604, longitude: 12.986 },
	{ latitude: 47.6, longitude: 12.986 },
	{ latitude: 47.6, longitude: 12.98 }
];

function editorWith(parseXml: (text: string) => XmlElement | null = () => null) {
	const router = new ScriptedRouter();
	const graph = new ScriptedGraph();
	const editor = new RouteEditor({
		router,
		trailGraph: graph.read,
		parseXml,
		now: () => new Date(Date.UTC(2026, 11, 3, 12)),
		offsetMinutesAt: () => 0
	});
	return { editor, router, graph };
}

function opened() {
	const parts = editorWith();
	parts.editor.openHike('thumseeWalkFixture0001', HIKE, '');
	return parts;
}

describe('the route editor', () => {
	it('edits a waymarked trail in memory and leaves the original alone', () => {
		const { editor } = editorWith();
		const line = { ...HIKE, tint: null, startsAt: null };
		editor.openLine(line, 'trail');
		expect(editor.source).toEqual({ kind: 'trail' });
		editor.moveCut('start', 100);
		expect(editor.hasChanges).toBe(true);
		expect(editor.fragment).toBeNull();
		expect(editor.download('Walk')).toMatchObject({ ok: true, file: { name: 'Walk.gpx' } });
		editor.openLine({ ...line, route: [] }, 'trail');
		expect(editor.source).toBeNull();
	});
	it('opens a shared hike as it is, with the app’s own figures and no fragment', () => {
		const { editor } = opened();

		expect(editor.source).toEqual({ kind: 'link', id: 'thumseeWalkFixture0001' });
		expect(editor.line?.title).toBe('Thumsee Loop');
		expect(editor.session?.endMeters).toBe(editor.session?.line.totalMeters);
		expect(editor.hasChanges).toBe(false);
		expect(editor.figures).toBe(HIKE.figures);
		expect(editor.fragment).toBe('');
		expect(editor.editedRoute).toBe(editor.session?.line.route);
		expect(editor.profile?.samples).toHaveLength(HIKE.route.length);
	});

	it('measures what a cut leaves, and keeps the edit in a fragment that opens it again', () => {
		const { editor } = opened();

		editor.moveCut('end', LENGTH - 1000);

		const figures = editor.figures;
		const strip = editor.cutFigures;
		expect(editor.hasChanges).toBe(true);
		expect(figures?.distanceMeters).toBe(Math.round((HIKE.figures.distanceMeters ?? 0) - 1000));
		expect(strip?.removedMeters).toBeCloseTo(1000, 3);
		expect(strip?.distanceMeters).toBeCloseTo((HIKE.figures.distanceMeters ?? 0) - 1000, 3);
		expect(strip?.durationSeconds).toBeGreaterThan(0);
		const again = editorWith().editor;
		expect(again.openHike('thumseeWalkFixture0001', HIKE, `#${editor.fragment ?? ''}`)).toEqual({
			ok: true
		});
		expect(again.editedRoute).toEqual(editor.editedRoute);
	});

	it('opens a fragment it cannot read as no edit, and says why', () => {
		const { editor } = editorWith();

		expect(editor.openHike('thumseeWalkFixture0001', HIKE, '1.B.AAA')).toEqual({
			ok: false,
			problem: 'otherLine'
		});
		expect(editor.hasChanges).toBe(false);
		expect(editor.session?.line.route).toBe(HIKE.route);
	});

	it('draws a stretch along the trails the router finds, holding every other step while it asks', async () => {
		const { editor, router } = opened();
		editor.beginStretch();
		const session = editor.session;
		if (session === null) throw new Error('The hike is open.');

		const following = editor.followTrails();

		expect(router.asked.map(({ ends }) => ends)).toEqual([
			{ start: spotOf(session, 'start'), end: spotOf(session, 'end') }
		]);
		expect([editor.isRouting, editor.canMakeSteps]).toEqual([true, false]);
		editor.straighten();
		editor.endStretch();
		expect(editor.session).toBe(session);
		await router.answer({ status: 'snapped' }, 3);
		await following;

		expect(editor.isRouting).toBe(false);
		expect(editor.session?.steps).toHaveLength(1);
		expect(editor.session?.steps[0]?.kind).toBe('replace');
		expect(editor.session?.isSelectingStretch).toBe(false);
		expect(editor.canUndo).toBe(true);
	});

	it('says when no trail was found, and keeps the stretch picked out to straighten instead', async () => {
		const { editor, router } = opened();
		editor.beginStretch();

		const following = editor.followTrails();
		await router.answer({ status: 'unmapped', gap: 'noPathBetween' });
		await following;

		expect(editor.refusal).toBe('noMappedWay');
		expect(editor.session?.isSelectingStretch).toBe(true);
		editor.dismissRefusal();
		editor.straighten();
		expect(editor.refusal).toBeNull();
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['replace']);
	});

	it('tells trails it could not read from none found, and asks the server again on the next try', async () => {
		const { editor, router } = opened();
		editor.beginStretch();

		const following = editor.followTrails();
		await router.answer({ status: 'refused' });
		await following;

		expect(editor.refusal).toBe('trailsUnreachable');
		expect(editor.session?.steps).toEqual([]);
		expect(router.failuresForgotten).toBe(1);
		editor.dismissRefusal();
		const again = editor.followTrails();
		await router.answer({ status: 'snapped' }, 2);
		await again;
		expect(router.failuresForgotten).toBe(2);
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['replace']);
	});

	it('refuses a way with more points than an edit keeps', async () => {
		const { editor, router } = opened();
		editor.beginStretch();

		const following = editor.followTrails();
		await router.answer({ status: 'snapped' }, 6001);
		await following;

		expect(editor.refusal).toBe('tooMuchToKeep');
		expect(editor.session?.steps).toEqual([]);
	});

	it('drops a way home found after the end handle moved, and leaves the cut where it was moved', async () => {
		const { editor, router } = opened();
		editor.moveCut('end', LENGTH * 0.6);

		const closing = editor.closeLoop();
		editor.moveCut('end', LENGTH / 2);
		const moved = editor.session;
		await router.answer();
		await closing;

		expect(router.asked[0]?.signal?.aborted).toBe(true);
		expect(editor.session).toBe(moved);
		expect(editor.session?.steps).toEqual([]);
		expect(editor.isRouting).toBe(false);
	});

	it('closes a line along the trails found, or straight where there are none', async () => {
		const { editor, router } = opened();
		editor.moveCut('end', LENGTH / 2);

		const closing = editor.closeLoop();
		await router.answer({ status: 'snapped' }, 2);
		await closing;
		const routed = editor.session?.steps.at(-1);
		editor.undo();
		const straight = editor.closeLoop();
		await router.answer({ status: 'refused' });
		await straight;

		expect(routed?.kind === 'closeLoop' && routed.path.length).toBe(4);
		expect(editor.session?.steps.at(-1)).toEqual({ kind: 'closeLoop', path: [] });
		expect(editor.session === null ? null : keptEndsMeet(editor.session)).toBe(true);
		await editor.closeLoop();
		expect(router.asked).toHaveLength(2);
	});

	it('bounds a pull by the junctions it read, and draws it through the spot on the line it took hold of', async () => {
		const { editor, router, graph } = opened();
		expect(graph.asked).toHaveLength(1);
		await graph.answer({ nodes: [], edges: [] });
		expect(editor.pullBounds(LENGTH / 2, 100)).toEqual({
			from: LENGTH / 2 - 100,
			to: LENGTH / 2 + 100
		});
		const ground = editor.session;
		const stretch = editor.pullBounds(LENGTH / 2, 100);
		if (stretch === null) throw new Error('A pull in the middle of the line has bounds.');
		const via = { latitude: 47.72, longitude: 12.87 };

		const pulling = editor.pull(stretch, via, ground);
		expect(editor.pullBounds(LENGTH / 2, 100)).toBeNull();
		await router.answer();
		await router.answer();

		expect(await pulling).toBe(true);
		expect(router.asked.map(({ ends }) => ends.end)).toEqual([via, expect.anything()]);
		expect(router.asked[1]?.ends.start).toEqual(via);
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['replace']);
		const pulled = editor.session?.steps[0];
		expect(pulled?.kind === 'replace' && pulled.path.length).toBe(5);
		expect(graph.asked).toHaveLength(2);
		expect(await editor.pull(stretch, via, ground)).toBe(false);
	});

	it('reads the junctions of each new line, and drops what it read for an old one', async () => {
		const { editor, graph } = opened();
		const first = graph.asked[0];

		editor.reverse();
		await graph.answer({ nodes: [], edges: [] });

		expect(first?.signal.aborted).toBe(true);
		expect(graph.asked).toHaveLength(2);
		expect(editor.junctionMeters).toEqual([]);
		editor.moveCut('start', 100);
		expect(graph.asked).toHaveLength(2);
	});

	it('makes the whole-route steps, takes them back, and starts over', () => {
		const { editor } = opened();

		editor.outAndBack();
		expect(editor.session?.steps).toEqual([]);
		editor.moveCut('end', LENGTH / 2);
		editor.outAndBack();
		expect(editor.session?.line.totalMeters).toBeCloseTo(LENGTH, 0);
		editor.outAndBack();
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['trim', 'outAndBack']);
		editor.undo();
		editor.moveCut('end', LENGTH);
		editor.reverse();
		editor.moveCut('start', 500);
		editor.beginStretch();
		editor.takeOut();
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['reverse', 'trim', 'pause']);
		editor.startOver();
		expect(editor.session?.steps).toEqual([]);
		expect(editor.hasChanges).toBe(false);
	});

	it('measures a cut line while a stretch is picked out of it, and the hike as shared while none is cut', () => {
		const { editor } = opened();
		editor.beginStretch();
		expect(editor.figures).toBe(HIKE.figures);
		editor.endStretch();

		editor.moveCut('end', LENGTH / 2);
		editor.beginStretch();

		expect(editor.hasChanges).toBe(false);
		expect(editor.figures?.distanceMeters).toBeCloseTo(LENGTH / 2, -1);
	});

	it('keeps a stretch being picked out in its fragment as the cuts it gives back', () => {
		const { editor } = opened();
		editor.moveCut('start', 250);
		const cut = editor.fragment;

		editor.beginStretch();

		expect(editor.fragment).toBe(cut);
		editor.endStretch();
		editor.beginStretch();
		editor.straighten();
		editor.beginStretch();
		expect(editor.fragment).not.toBe(cut);
	});

	it('begins a loop where its start handle stands, and cuts off a drive at an end in one tap', () => {
		const { editor } = editorWith();
		editor.openHike('loop', { ...HIKE, route: SQUARE }, '');

		editor.moveCut('start', 300);
		editor.startLoopHere();
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['startAt']);
		editor.takeOff('end');
		editor.moveCutToward('end', { latitude: 47.5999, longitude: 12.983 });
		expect(editor.session?.endMeters).toBeLessThan(editor.session?.line.totalMeters ?? 0);
	});

	it('says an edit of a hundred changes keeps no more, by Start Loop Here as by any other step', () => {
		const { editor } = editorWith();
		editor.openHike('loop', { ...HIKE, route: SQUARE }, '');
		for (let change = 0; change < 100; change++) editor.reverse();

		editor.reverse();
		expect(editor.refusal).toBe('tooManySteps');
		editor.dismissRefusal();
		editor.moveCut('start', 300);
		editor.startLoopHere();

		expect(editor.refusal).toBe('tooManySteps');
		expect(editor.session?.steps).toHaveLength(100);
	});

	it('moves a cut to wherever along the line its handle is let go on the map, or a key steps it', () => {
		const { editor } = opened();
		const line = editor.session?.line;
		if (line === undefined) throw new Error('The hike is open.');

		editor.moveCutToward('start', startSpot(line, LENGTH * 0.6));
		expect(editor.session?.startMeters).toBeCloseTo(LENGTH * 0.6, 0);

		editor.stepCut('end', -1, false);
		expect(editor.session?.endMeters).toBeCloseTo(LENGTH * 0.98, 2);
		editor.stepCut('start', 1, true);
		expect(editor.session?.startMeters).toBeCloseTo(LENGTH * 0.7, 2);
	});

	it('gives up a way still being found once a handle is taken in hand', async () => {
		const { editor, router } = opened();
		editor.beginStretch();
		const asked = editor.session;

		const following = editor.followTrails();
		editor.beginDrag();
		expect([editor.isRouting, editor.canMakeSteps]).toEqual([false, true]);
		await router.answer();
		await following;

		expect(router.asked[0]?.signal?.aborted).toBe(true);
		expect(editor.session).toBe(asked);
		editor.beginDrag();
		expect(editor.session).toBe(asked);
	});

	it('edits a dropped GPX file’s first line, then another, and keeps no fragment of it', () => {
		const east = [0, 1, 2].map((step) => ({ latitude: 47.6 + step * 0.001, longitude: 13 }));
		const west = [0, 1, 2].map((step) => ({ latitude: 47.6 + step * 0.001, longitude: 12 }));
		const { editor } = editorWith(() => gpxTree(east, west));

		expect(editor.openFile('<gpx/>', 'days.gpx')).toEqual({ ok: true, lineCount: 2 });
		expect(editor.line?.title).toBe('Day 1');
		editor.moveCut('start', 60);
		expect(editor.fragment).toBeNull();
		expect(editor.figures?.distanceMeters).toBe(Math.round(routeLengthMeters(editor.editedRoute)));
		editor.openFileLine(1);

		expect(editor.source).toEqual({ kind: 'file', name: 'days.gpx', lineCount: 2, lineIndex: 1 });
		expect(editor.line?.route[0]?.longitude).toBe(12);
		expect(editor.hasChanges).toBe(false);
		expect(editorWith().editor.openFile('<gpx', 'broken.gpx')).toEqual({
			ok: false,
			problem: 'unreadable'
		});
	});

	it('downloads the edited line as a GPX file, and nothing when nothing is open', () => {
		const { editor } = opened();
		editor.moveCut('start', 1000);

		const download = editor.download();
		const points = editor.editedRoute.length;
		editor.close();

		expect(points).toBeLessThan(HIKE.route.length);
		expect(download.ok && download.file.name).toBe('Thumsee Loop.gpx');
		expect(download.ok && download.file.contents.split('<trkpt').length - 1).toBe(points);
		expect(editor.download()).toEqual({ ok: false, problem: 'nothingOpen' });
		expect([editor.session, editor.figures, editor.cutFigures, editor.fragment]).toEqual([
			null,
			null,
			null,
			null
		]);
	});

	it('does nothing, and answers nothing, with nothing open', async () => {
		const { editor, router } = editorWith();
		const via = { latitude: 47.72, longitude: 12.87 };

		editor.moveCut('start', 10);
		editor.moveCutToward('end', via);
		editor.takeOff('end');
		editor.beginStretch();
		editor.endStretch();
		editor.straighten();
		editor.takeOut();
		editor.reverse();
		editor.outAndBack();
		editor.startLoopHere();
		editor.undo();
		editor.startOver();
		editor.openFileLine(1);
		await editor.followTrails();
		await editor.closeLoop();

		expect(router.asked).toEqual([]);
		expect([editor.session, editor.line, editor.source, editor.profile, editor.figures]).toEqual([
			null,
			null,
			null,
			null,
			null
		]);
		expect(editor.editedRoute).toEqual([]);
		expect([editor.canMakeSteps, editor.canUndo, editor.hasChanges]).toEqual([false, false, false]);
		expect(editor.pullBounds(10, 10)).toBeNull();
		expect(await editor.pull({ from: 0, to: 10 }, via)).toBe(false);
	});

	it('holds every other step while it asks the router, and still moves the handles', async () => {
		const { editor, router } = opened();
		editor.moveCut('end', LENGTH / 2);
		editor.reverse();
		editor.moveCut('end', LENGTH / 4);

		const closing = editor.closeLoop();
		const asked = editor.session;
		editor.beginStretch();
		editor.startLoopHere();
		editor.undo();
		editor.startOver();
		editor.reverse();
		editor.outAndBack();
		await editor.followTrails();
		expect(editor.session).toBe(asked);
		expect(await editor.pull({ from: 100, to: 200 }, { latitude: 47.72, longitude: 12.87 })).toBe(
			false
		);
		await router.answer();
		await closing;

		expect(editor.session?.steps.map((step) => step.kind)).toEqual([
			'trim',
			'reverse',
			'trim',
			'closeLoop'
		]);
	});

	it('gives up on a way when the handles move or the edit is put down', async () => {
		const { editor, router } = opened();
		editor.beginStretch();

		const following = editor.followTrails();
		editor.moveCut('start', 100);
		await router.answer();
		await following;
		editor.endStretch();
		const bounds = editor.pullBounds(LENGTH / 2, 50);
		if (bounds === null) throw new Error('A pull in the middle has bounds.');
		const pulling = editor.pull(bounds, { latitude: 47.72, longitude: 12.87 });
		editor.moveCutToward('start', { latitude: 47.7166, longitude: 12.8661 });
		await router.answer();
		editor.moveCut('end', LENGTH * 0.6);
		const closing = editor.closeLoop();
		editor.close();
		await router.answer();
		await closing;

		expect(await pulling).toBe(false);
		expect(router.asked.map(({ signal }) => signal?.aborted)).toEqual([true, true, true]);
		expect([editor.session, editor.isRouting]).toEqual([null, false]);
	});

	it('takes the whole line picked out out of nothing, and turns no stretch being picked out', () => {
		const { editor } = opened();
		editor.beginStretch();

		editor.moveCut('start', 0);
		editor.moveCut('end', LENGTH);
		editor.takeOut();
		editor.reverse();

		expect(editor.session?.steps).toEqual([]);
		expect(editor.session?.isSelectingStretch).toBe(true);
	});

	it('opens no line of one point, and keeps to the lines a file has', () => {
		const { editor } = editorWith(() =>
			gpxTree([
				{ latitude: 47.6, longitude: 12 },
				{ latitude: 47.601, longitude: 12 }
			])
		);

		editor.openHike('one', { ...HIKE, route: HIKE.route.slice(0, 1) }, '');
		expect(editor.session).toBeNull();
		editor.openFile('<gpx/>', 'one.gpx');
		const session = editor.session;
		editor.openFileLine(0);
		editor.openFileLine(1);
		editor.openFileLine(-1);
		expect(editor.session).toBe(session);
		editor.openHike('thumseeWalkFixture0001', HIKE, '');
		editor.openFileLine(1);
		expect(editor.source?.kind).toBe('link');
	});

	it('reads the junctions of the line on show only, and none from a graph it could not read', async () => {
		const { editor, graph } = opened();
		// A fork on the hike's eleventh point, three paths leaving it.
		const fork = HIKE.route[10] ?? { latitude: 0, longitude: 0 };
		const arm = (north: number, east: number) => ({
			latitude: fork.latitude + north,
			longitude: fork.longitude + east
		});
		const nodes = [fork, arm(0.001, 0), arm(-0.001, 0), arm(0, 0.001)].map((at, id) => ({
			id,
			...at
		}));
		const forked: TrailGraph = {
			nodes,
			edges: [1, 2, 3].map((to) => ({
				wayId: to,
				segmentIndex: 0,
				fromNodeId: 0,
				toNodeId: to,
				lengthMeters: 100,
				highway: 'path',
				tags: {}
			}))
		};

		editor.reverse();
		await graph.answer(forked, 0);
		expect(graph.asked).toHaveLength(2);
		expect(editor.junctionMeters).toEqual([]);
		await graph.answer(null, 1);
		expect(editor.junctionMeters).toEqual([]);
		editor.undo();
		await graph.answer(forked, 2);
		expect(editor.junctionMeters).toHaveLength(1);
	});

	it('keeps the question out its own when one given up on answers late', async () => {
		const { editor, router } = opened();
		editor.moveCut('end', LENGTH * 0.6);
		void editor.closeLoop();
		editor.moveCut('end', LENGTH * 0.5);
		const closing = editor.closeLoop();

		await router.answer();

		expect(editor.isRouting).toBe(true);
		await router.answer();
		await closing;
		expect(editor.isRouting).toBe(false);
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['trim', 'closeLoop']);
	});

	it('forgets a refusal when another line is opened', async () => {
		const { editor, router } = opened();
		editor.beginStretch();
		const following = editor.followTrails();
		await router.answer({ status: 'unmapped', gap: 'noPathBetween' });
		await following;
		expect(editor.refusal).toBe('noMappedWay');

		editor.openHike('thumseeWalkFixture0001', HIKE, '');

		expect(editor.refusal).toBeNull();
	});
});
