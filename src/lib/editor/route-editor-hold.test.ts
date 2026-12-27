import { describe, expect, it } from 'vitest';
import { MAXIMUM_GPX_BYTES } from '#lib/hikes/gpx/gpx-reader.ts';
import { aHike } from '#lib/hikes/hike.fixtures.ts';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import { startSpot } from './measured-line.ts';
import { gpxTree, ScriptedGraph, ScriptedRouter } from './route-editor.fixtures.ts';
import { RouteEditor, type GpxFileSource } from './route-editor.svelte.ts';

const HIKE = aHike();
const LENGTH = routeLengthMeters(HIKE.route);
/** Beside the walk, east of its middle, where a pull takes the line. */
const ASIDE = { latitude: 47.7205, longitude: 12.8712 };

function editorWith(parseXml = () => gpxTree([0, 1, 2].map((step) => spotAt(step)))) {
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

function spotAt(step: number) {
	return { latitude: 47.6 + step * 0.001, longitude: 13 };
}

function opened() {
	const parts = editorWith();
	parts.editor.openHike('thumseeWalkFixture0001', HIKE, '');
	return parts;
}

/** Where on the line `meters` along it is. */
function onLine(editor: RouteEditor, meters: number) {
	const line = editor.session?.line;
	if (line === undefined) throw new Error('The hike is open.');
	return startSpot(line, meters);
}

/** A file whose text is handed over when the suite says so. */
function fileOf(
	name: string,
	size = 100
): GpxFileSource & { readonly give: (text: string) => void } {
	const text = Promise.withResolvers<string>();
	return { name, size, text: () => text.promise, give: (given) => text.resolve(given) };
}

describe('the route editor’s hold on the line', () => {
	it('takes hold where the line is pressed, and keeps hold where it was pulled through', async () => {
		const { editor, router } = opened();
		const pressed = onLine(editor, LENGTH / 2);

		expect(editor.takeHold(pressed)).toBe(true);
		const grip = editor.grip;
		expect(grip?.via).toEqual(pressed);
		expect(grip?.stretch.from).toBeCloseTo(LENGTH / 2 - 250, 3);
		expect(grip?.stretch.to).toBeCloseTo(LENGTH / 2 + 250, 3);

		const pulling = editor.pullTo(ASIDE);
		expect(editor.grip?.via).toEqual(ASIDE);
		await router.answer();
		await router.answer();

		expect(await pulling).toBe(true);
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['replace']);
		expect(editor.grip?.via).toEqual(ASIDE);
		expect(editor.grip?.ground).toBe(editor.session);
	});

	it('bounds a hold by the junctions once they are read', async () => {
		const { editor, graph } = opened();
		editor.takeHold(onLine(editor, LENGTH / 2));
		const before = editor.grip?.stretch;

		await graph.answer({ nodes: [], edges: [] });

		expect(editor.grip?.stretch).toEqual(before);
		expect(editor.grip).not.toBeNull();
	});

	it('takes no hold past a cut, off the line, or with nothing open', () => {
		const { editor } = opened();
		editor.moveCut('end', LENGTH / 2);

		expect(editor.takeHold(onLine(editor, LENGTH * 0.75))).toBe(false);
		expect(editor.takeHold({ latitude: 47.8, longitude: 12.9 })).toBe(false);
		expect(editor.grip).toBeNull();
		expect(editorWith().editor.takeHold(ASIDE)).toBe(false);
	});

	it('lets go when anything else changes the edit, and when asked', () => {
		const { editor } = opened();
		editor.takeHold(onLine(editor, LENGTH / 2));

		editor.moveCut('start', 100);
		expect(editor.grip).toBeNull();

		editor.takeHold(onLine(editor, LENGTH / 2));
		editor.letGo();
		expect(editor.grip).toBeNull();
	});

	it('puts the spot back on the line when the pull is not made, and pulls nothing without a hold', async () => {
		const { editor, router } = opened();
		expect(await editor.pullTo(ASIDE)).toBe(false);
		const pressed = onLine(editor, LENGTH / 2);
		editor.takeHold(pressed);

		const pulling = editor.pullTo(ASIDE);
		expect(await editor.pullTo(ASIDE)).toBe(false);
		await router.answer({ status: 'snapped' }, 6001);
		await router.answer();

		expect(await pulling).toBe(false);
		expect(editor.refusal).toBe('tooMuchToKeep');
		expect(editor.grip?.via).toEqual(pressed);
	});

	it('lets go of a hold whose pull a moved handle gave up on', async () => {
		const { editor, router } = opened();
		editor.takeHold(onLine(editor, LENGTH / 2));

		const pulling = editor.pullTo(ASIDE);
		editor.moveCut('end', LENGTH - 200);
		await router.answer();

		expect(router.asked[0]?.signal?.aborted).toBe(true);
		expect(await pulling).toBe(false);
		expect(editor.grip).toBeNull();
	});

	it('gives up a pull still being found when it lets go, and takes no hold again once it lands', async () => {
		const { editor, router } = opened();
		editor.takeHold(onLine(editor, LENGTH / 2));

		const pulling = editor.pullTo(ASIDE);
		editor.letGo();
		await router.answer();

		expect(router.asked[0]?.signal?.aborted).toBe(true);
		expect(await pulling).toBe(false);
		expect(editor.grip).toBeNull();
		expect(editor.session?.steps).toEqual([]);
	});

	it('lets go of nothing still being found that is not a pull', async () => {
		const { editor, router } = opened();
		editor.moveCut('end', LENGTH / 2);
		editor.takeHold(onLine(editor, LENGTH / 4));

		const closing = editor.closeLoop();
		editor.letGo();
		await router.answer();
		await closing;

		expect(router.asked[0]?.signal?.aborted).toBe(false);
		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['trim', 'closeLoop']);
	});

	it('names the file it downloads as asked, or for the hike when the name is blank', () => {
		const { editor } = opened();

		const named = editor.download('  Round the Lake ');
		const blank = editor.download('   ');

		expect(named.ok && named.file.name).toBe('Round the Lake.gpx');
		expect(named.ok && named.file.contents).toContain('<name>Round the Lake</name>');
		expect(blank.ok && blank.file.name).toBe('Thumsee Loop.gpx');
	});
});

describe('the route editor’s files', () => {
	it('reads a file chosen, and names its lines', async () => {
		const { editor } = editorWith(() => gpxTree([spotAt(0), spotAt(1)], [spotAt(2), spotAt(3)]));
		const file = fileOf('days.gpx');

		const opening = editor.openFileFrom(file);
		file.give('<gpx/>');

		expect(await opening).toEqual({ ok: true, lineCount: 2 });
		expect(editor.fileLines).toEqual(['Day 1', 'Day 2']);
	});

	it('keeps each track’s edit while its file is open, Undo and all, and none of another file', () => {
		const east = [0, 1, 2].map((step) => ({ latitude: 47.6 + step * 0.001, longitude: 13 }));
		const west = [0, 1, 2].map((step) => ({ latitude: 47.6 + step * 0.001, longitude: 12 }));
		const { editor } = editorWith(() => gpxTree(east, west));
		editor.openFile('<gpx/>', 'days.gpx');
		editor.moveCut('start', 60);
		editor.reverse();
		const edit = editor.session;

		editor.openFileLine(1);
		editor.moveCut('end', 100);
		editor.openFileLine(0);

		expect(editor.session).toBe(edit);
		expect(editor.canUndo).toBe(true);
		editor.undo();
		expect(editor.session?.startMeters).toBe(60);
		editor.openFileLine(1);
		expect(editor.canRedo).toBe(false);
		editor.openFileLine(0);
		editor.redo();
		expect(editor.session).toEqual(edit);
		editor.openFileLine(1);
		expect(editor.session?.endMeters).toBeCloseTo(100, 6);
		editor.openFile('<gpx/>', 'days.gpx');
		editor.openFileLine(1);
		expect(editor.hasChanges).toBe(false);
		editor.close();
		editor.openFile('<gpx/>', 'days.gpx');
		expect(editor.hasChanges).toBe(false);
	});

	it('turns a file past the app’s limit away before reading it', async () => {
		const { editor } = editorWith();
		let read = false;

		const opening = await editor.openFileFrom({
			name: 'huge.gpx',
			size: MAXIMUM_GPX_BYTES + 1,
			text: () => {
				read = true;
				return Promise.resolve('');
			}
		});

		expect(opening).toEqual({ ok: false, problem: 'tooLarge' });
		expect(read).toBe(false);
		expect(editor.fileLines).toEqual([]);
	});

	it('says a file that cannot be read is unreadable', async () => {
		const { editor } = editorWith();

		const opening = await editor.openFileFrom({
			name: 'gone.gpx',
			size: 10,
			text: () => Promise.reject(new Error('The file went away.'))
		});

		expect(opening).toEqual({ ok: false, problem: 'unreadable' });
	});

	it('opens the file chosen last, whichever is read first', async () => {
		const { editor } = editorWith();
		const [first, second] = [fileOf('first.gpx'), fileOf('second.gpx')];

		const opening = editor.openFileFrom(first);
		const reopening = editor.openFileFrom(second);
		second.give('<gpx/>');
		first.give('<gpx/>');

		expect(await reopening).toEqual({ ok: true, lineCount: 1 });
		expect(await opening).toBeNull();
		expect(editor.source).toMatchObject({ name: 'second.gpx' });
	});

	it('downloads an edit of a recorded file with the times its points had', () => {
		const minutes = [0, 1, 2, 3, 4];
		const recorded = minutes.map((minute) => ({
			...spotAt(minute),
			time: `2026-06-12T07:3${String(minute)}:00Z`
		}));
		const { editor } = editorWith(() => gpxTree(recorded));
		editor.openFile('<gpx/>', 'walk.gpx');
		const legMeters = editor.session?.line.distances[1] ?? 0;

		editor.moveCut('start', legMeters * 1.5);
		const download = editor.download();

		const contents = download.ok ? download.file.contents : '';
		const times = [...contents.matchAll(/<time>([^<]+)<\/time>/g)].map(([, time]) => time);
		expect(times).toHaveLength(contents.match(/<trkpt /g)?.length ?? 0);
		expect(times.slice(1)).toEqual([
			'2026-06-12T07:32:00.000Z',
			'2026-06-12T07:33:00.000Z',
			'2026-06-12T07:34:00.000Z'
		]);
		expect(Math.abs(Date.parse(times[0] ?? '') - Date.parse('2026-06-12T07:31:30Z'))).toBeLessThan(
			10
		);
	});

	it('opens no file read after the edit was put down', async () => {
		const { editor, graph } = editorWith();
		const file = fileOf('late.gpx');

		const opening = editor.openFileFrom(file);
		editor.close();
		file.give('<gpx/>');

		expect(await opening).toBeNull();
		expect(editor.source).toBeNull();
		expect(graph.asked).toHaveLength(0);
	});

	it('drops a file that failed to read after a later one was chosen', async () => {
		const { editor } = editorWith();
		const failing = Promise.withResolvers<string>();

		const opening = editor.openFileFrom({ name: 'a.gpx', size: 1, text: () => failing.promise });
		await editor.openFileFrom({ name: 'b.gpx', size: 1, text: () => Promise.resolve('<gpx/>') });
		failing.reject(new Error('gone'));

		expect(await opening).toBeNull();
		expect(editor.source).toMatchObject({ name: 'b.gpx' });
	});
});
