import en from '#lib/general/catalogs/en.json' with { type: 'json' };
// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flushSync } from 'svelte';
import { describe, expect, it } from 'vitest';
import { routeLengthMeters } from '#lib/hikes/route-statistics.ts';
import { parseShareDocument } from '#lib/hikes/share-document.ts';
import { editorMap } from './editor-map-content.ts';
import { startSpot } from './measured-line.ts';
import { gpxTree, ScriptedGraph, ScriptedRouter } from './route-editor.fixtures.ts';
import { RouteEditor } from './route-editor.svelte.ts';

/** The golden walk, read from the repository's root: a browser suite has no module address to read from. */
const HIKE = (() => {
	const path = join(process.cwd(), 'src/lib/hikes/fixtures/thumsee-walk.share.json');
	const read = parseShareDocument(readFileSync(path, 'utf8'));
	if (!read.ok) throw new Error(read.reason);
	return read.hike;
})();
const LENGTH = routeLengthMeters(HIKE.route);
/** Beside the walk, east of its middle, where a pull takes the line. */
const ASIDE = { latitude: 47.7205, longitude: 12.8712 };

/** The editor on the golden walk, and the ids of the markers on its map each time the map is drawn. */
function drawn() {
	const router = new ScriptedRouter();
	const editor = new RouteEditor({
		router,
		trailGraph: new ScriptedGraph().read,
		parseXml: () => gpxTree(),
		now: () => new Date(Date.UTC(2026, 11, 3, 12)),
		offsetMinutesAt: () => 0
	});
	editor.openHike('thumseeWalkFixture0001', HIKE, '');
	const markers: string[][] = [];
	const stop = $effect.root(() => {
		$effect(() => {
			markers.push(editorMap(en, editor, null).markers.map(({ id }) => id));
		});
	});
	flushSync();
	return { editor, router, markers, stop };
}

describe('an edit on the map', () => {
	it('keeps the spot a pull goes through on the map while its pull lands, so the keyboard keeps it', async () => {
		const { editor, router, markers, stop } = drawn();
		const line = editor.session?.line;
		if (line === undefined) throw new Error('The hike is open.');
		editor.takeHold(startSpot(line, LENGTH / 2));
		flushSync();
		const held = markers.length - 1;

		const pulling = editor.pullTo(ASIDE);
		await router.answer();
		await router.answer();
		expect(await pulling).toBe(true);
		flushSync();

		expect(editor.session?.steps.map((step) => step.kind)).toEqual(['replace']);
		expect(markers.length).toBeGreaterThan(held + 1);
		expect(markers.slice(held).every((ids) => ids.includes('via'))).toBe(true);
		stop();
	});
});
