import { describe, expect, it } from 'vitest';
import { aHike } from '#lib/hikes/hike.fixtures.ts';
import { ScriptedGraph, ScriptedRouter } from './route-editor.fixtures.ts';
import { RouteEditor } from './route-editor.svelte.ts';

const HIKE = aHike();

function opened() {
	const router = new ScriptedRouter();
	const graph = new ScriptedGraph();
	const editor = new RouteEditor({
		router,
		trailGraph: graph.read,
		parseXml: () => null,
		now: () => new Date(0),
		offsetMinutesAt: () => 0
	});
	editor.openHike('thumseeWalkFixture0001', HIKE, '');
	return { editor, router, graph };
}

describe('the history of an edited route', () => {
	it('steps through cuts on the same line without reading its junctions again', () => {
		const { editor, graph } = opened();
		const line = editor.session?.line;
		editor.moveCut('start', 100);
		editor.stepCut('end', -1, true);
		editor.undo();
		editor.undo();
		editor.redo();
		expect(editor.session?.line).toBe(line);
		expect(editor.session?.startMeters).toBe(100);
		expect(graph.asked).toHaveLength(1);
	});

	it('restores cuts, changes on the kept line and Start Over in either direction', async () => {
		const { editor, router } = opened();
		editor.stepCut('start', 1, false);
		const cut = editor.fragment;
		editor.beginStretch();
		editor.stepCut('end', -1, false);
		const following = editor.followTrails();
		await router.answer();
		await following;
		const followed = editor.fragment;
		editor.reverse();
		const reversed = editor.fragment;
		editor.startOver();
		for (const fragment of [reversed, followed, cut, '']) {
			editor.undo();
			expect(editor.fragment).toBe(fragment);
		}
		expect(editor.canUndo).toBe(false);
		for (const fragment of [cut, followed, reversed, '']) {
			editor.redo();
			expect(editor.fragment).toBe(fragment);
		}
		expect(editor.canRedo).toBe(false);
		expect(router.asked).toHaveLength(1);
		editor.undo();
		editor.beginStretch();
		editor.cancelStretch();
		expect(editor.canRedo).toBe(true);
		editor.moveCut('start', 0);
		expect(editor.canRedo).toBe(true);
		editor.stepCut('start', 1, false);
		expect(editor.canRedo).toBe(false);
	});

	it('still undoes and redoes the steps in a reopened link, including a final cut', () => {
		const { editor } = opened();
		editor.moveCut('start', 125);
		const trim = editor.fragment;
		editor.reverse();
		const reversed = editor.fragment;
		editor.stepCut('end', -1, false);
		const edited = editor.fragment;
		editor.openHike('thumseeWalkFixture0001', HIKE, edited ?? '');
		for (const fragment of [reversed, trim, '']) {
			editor.undo();
			expect(editor.fragment).toBe(fragment);
		}
		for (const fragment of [trim, reversed, edited]) {
			editor.redo();
			expect(editor.fragment).toBe(fragment);
		}
	});

	it('cancels a stretch with a way still out and preserves the redo branch', async () => {
		const { editor, router } = opened();
		editor.reverse();
		editor.undo();
		editor.beginStretch();
		const pending = editor.followTrails();
		editor.cancelStretch();
		expect(router.asked[0]?.signal?.aborted).toBe(true);
		editor.redo();
		await router.answer();
		await pending;
		expect(editor.session?.steps).toEqual([{ kind: 'reverse' }]);
	});
});
