// @vitest-environment jsdom
import { domXmlParser } from '#lib/hikes/adapters/dom-xml-parser.ts';
import type { Catalog } from '#lib/general/catalog.ts';
import { describe, it, expect } from 'vitest';
import de from '#lib/general/catalogs/de.json' with { type: 'json' };
import en from '#lib/general/catalogs/en.json' with { type: 'json' };
import { streamXmlParser } from '#lib/hikes/adapters/stream-xml-parser.ts';
import { readGpx } from '#lib/hikes/gpx/gpx-reader.ts';
import { importFile } from './import-file.ts';
import { RouteEditor } from '#lib/editor/route-editor.svelte.ts';
import { ScriptedRouter, ScriptedGraph } from '#lib/editor/route-editor.fixtures.ts';
import { InMemoryHikeLibrary } from './adapters/in-memory-hike-library.ts';
import { copyKey, type Candidate } from './new-hike.ts';
import { edited } from './save-copy.svelte.ts';
const now = () => new Date(2026, 1, 1);
const tint = () => '#abcdef';
const digest = (text: string) => Promise.resolve(text);
const key = (entry: Candidate) => copyKey(entry, digest, new AbortController().signal);
describe('GPX copy identity', () => {
	it('imports unnamed GPX places with the editor’s pre-translation key and keeps explicit names', async () => {
		const body =
			'<gpx><wpt lat="47" lon="11"/><wpt lat="47" lon="11.01"><name>Place</name></wpt><trk/><trk><trkseg><trkpt lat="47" lon="11"/><trkpt lat="47" lon="11.01"/></trkseg></trk></gpx>';
		const storage = new InMemoryHikeLibrary();
		const parse = (xml: string) =>
			readGpx(xml, streamXmlParser, { now: now().getTime(), offsetMinutesAt: () => 0 });
		const controller = new AbortController();
		const run = (text: Catalog) =>
			importFile(
				new File([body], '.gpx'),
				{ library: storage, parse, digest, now: now(), tint: tint(), text },
				controller.signal
			);
		expect(await run(de)).toMatchObject({ added: 1, refused: [{ track: 0, problem: 'noTrack' }] });
		const editor = new RouteEditor({
			router: new ScriptedRouter(),
			trailGraph: new ScriptedGraph().read,
			parseXml: domXmlParser(DOMParser),
			now,
			offsetMinutesAt: () => 0
		});
		editor.openFile(body, 'new.gpx');
		const candidate = edited(editor, null, en);
		if (!candidate) throw new Error();
		const legacyPlaces = [
			{ latitude: 47, longitude: 11, name: 'Place', kind: 'place', note: null },
			{ latitude: 47, longitude: 11.01, name: 'Place', kind: 'place', note: null }
		];
		const legacy = await key({ ...candidate, trackPlaces: legacyPlaces });
		expect(await key(candidate)).toBe(legacy);
		const result = await storage.load(legacy);
		if (!result.ok) throw new Error(result.problem);
		const saved = result.value.hike;
		expect(saved.places).toEqual([{ ...legacyPlaces[0], name: de.place }, legacyPlaces[1]]);
		expect(saved.title).toBe(de.hike);
		expect(await run(en)).toMatchObject({
			added: 0,
			refused: [{ track: 0 }, { track: 1, problem: 'conflict' }]
		});
	});
});
