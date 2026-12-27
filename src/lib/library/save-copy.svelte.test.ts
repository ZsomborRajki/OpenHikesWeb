import { describe, it, expect, vi } from 'vitest';
import de from '#lib/general/catalogs/de.json' with { type: 'json' };
import { RouteEditor } from '#lib/editor/route-editor.svelte.ts';
import { gpxTree, ScriptedGraph } from '#lib/editor/route-editor.fixtures.ts';
import { aHike, WALK_ID } from '#lib/hikes/hike.fixtures.ts';
import { HikeTrailAnalysis } from '#lib/hikes/hike-trail-analysis.svelte.ts';
import { TrailMaker } from '#lib/maker/trail-maker.svelte.ts';
import type { Trace } from '#lib/maker/trail-stroke-tracer.ts';
import {
	ManualSchedule,
	ScriptedRouter,
	ScriptedHeights,
	spot
} from '#lib/maker/trail-maker.fixtures.ts';
import { TrailDetail } from '#lib/trails/trail-detail.svelte.ts';
import { trailFacts } from '#lib/trails/curated-trail-facts.ts';
import { InMemoryHikeLibrary } from './adapters/in-memory-hike-library.ts';
import { value, walk } from './library.fixtures.ts';
import { shared, matchCopy, personalCopy, copyKey, type Candidate } from './new-hike.ts';
import { SaveCopy, drawing, edited, waymarked } from './save-copy.svelte.ts';
import type { LibraryHike } from './hike-library.ts';

const digest = (text: string) => Promise.resolve(text);
const key = (entry: Candidate) => copyKey(entry, digest, new AbortController().signal);
const now = () => new Date(2026, 11, 12);
const tint = () => aHike().tint;
const base = shared(WALK_ID, aHike(), walk().analysis);
function setup() {
	const storage = new InMemoryHikeLibrary();
	const create = vi.fn((hike: LibraryHike) => storage.save(hike, null));
	const services = {
		create,
		now,
		tint,
		digest,
		pending: new Map<string, ReturnType<typeof create>>()
	};
	return { storage, services };
}
function editorForFile(file?: ReturnType<typeof gpxTree>) {
	const track = [
		{ ...spot(0), time: '2026-03-08T09:00:00Z' },
		{ ...spot(1), time: '2026-03-08T09:15:00Z' },
		{ ...spot(2), time: '2026-03-08T09:30:00Z' }
	];
	return new RouteEditor({
		router: new ScriptedRouter(),
		trailGraph: new ScriptedGraph().read,
		parseXml: () => file ?? gpxTree(track, track),
		now,
		offsetMinutesAt: () => 0
	});
}

describe('saving source snapshots', () => {
	it('creates only once, finds old link IDs and refuses duplicates without replacing the first save', async () => {
		const { services, storage } = setup();
		const copy = new SaveCopy(base, services);
		const pending = copy.save();
		expect(copy.busy).toBe(true);
		await copy.save();
		await pending;
		expect(services.create).toHaveBeenCalledOnce();
		const id = await key(base);
		expect(copy.id).toBe(id);
		expect(copy.problem).toBeNull();
		expect(value(await storage.load(id)).hike).toEqual({ ...base.hike, id });
		await copy.save();
		expect(copy.problem).toBe('conflict');
		const rows = value(await storage.list());
		expect(matchCopy(rows, id)).toEqual(rows[0]);
		expect(
			matchCopy(
				rows.map((row) => ({ ...row, id: 'legacy' })),
				id
			)?.id
		).toBe('legacy');
	});
	it('opens the exact original when a recovered copy sorts before it', async () => {
		const { storage } = setup();
		const id = await key(base);
		const originalHike = personalCopy(base, id, now(), tint());
		const recovered = value(
			await storage.save(
				{ ...originalHike, id: '01234567-0000-4000-8000-0123456789ab', title: 'Recovered copy' },
				null
			)
		);
		const original = value(await storage.save(originalHike, null));
		const rows = value(await storage.list());
		expect(rows).toEqual([recovered, original]);
		expect(matchCopy(rows, id)).toEqual(original);
		expect(matchCopy([recovered], id)).toEqual(recovered);
	});
	it('joins the first write across reopened screens, allows another copy and retries after a failure', async () => {
		const { services } = setup();
		const first = new SaveCopy(base, services);
		const next = new SaveCopy(base, services);
		const held = Promise.withResolvers<Awaited<ReturnType<typeof services.create>>>();
		services.create.mockReturnValueOnce(held.promise);
		await first.identify(new AbortController().signal);
		const write = first.save();
		const join = next.save();
		await new SaveCopy({ ...base, changed: true }, services).save();
		expect(next.busy).toBe(true);
		expect(services.create).toHaveBeenCalledTimes(2);
		held.resolve({ ok: false, problem: 'full' });
		await Promise.all([join, write]);
		expect(next.problem).toBe('full');
		expect(next.busy).toBe(false);
		await next.save();
		expect(next.problem).toBeNull();
		expect(services.create).toHaveBeenCalledTimes(3);
	});
	it('keeps the recorded walk on a trim even when the sender omitted the clock', () => {
		const hike = aHike({ route: [spot(0), spot(1), spot(2)] });
		const candidate = shared(WALK_ID, hike, null);
		const editor = editorForFile();
		editor.openHike(WALK_ID, hike, '');
		editor.moveCut('start', 100);
		expect(edited(editor, candidate)?.hike).toMatchObject({
			recorded: true,
			kind: 'walk',
			startsAt: null
		});
		editor.reverse();
		expect(edited(editor, candidate)?.hike).toMatchObject({
			recorded: false,
			kind: 'trail',
			startsAt: null
		});
	});
	it('drops stale identities and reports failure during identification or storage', async () => {
		const { services } = setup();
		const candidate = { ...base, changed: true };
		const bad = new SaveCopy(candidate, { ...services, digest: () => Promise.reject(new Error()) });
		await bad.save();
		expect(bad.problem).toBe('unavailable');
		const copy = new SaveCopy(candidate, services);
		const signal = AbortSignal.abort();
		await copy.identify(signal);
		expect(copy.id).toBeUndefined();
		expect(copy.problem).toBeNull();
		const stale = new AbortController();
		const pending = copy.identify(stale.signal);
		stale.abort();
		await pending;
		expect(copy.id).toBeUndefined();
		services.create.mockRejectedValueOnce(new Error());
		await copy.save();
		expect(copy.problem).toBe('unavailable');
		await copy.save();
		expect(copy.problem).toBeNull();
	});
	it('saves an unnamed waypoint in the current language under the same file key', async () => {
		const point = { latitude: 47.63, longitude: 12.95 };
		const tree = gpxTree([point, { ...point, longitude: 12.96 }]);
		const waypoint = {
			...tree,
			localName: 'wpt',
			children: [],
			getAttribute: (name: string) => (name === 'lat' ? '47.63' : name === 'lon' ? '12.95' : null)
		};
		const editor = editorForFile({ ...tree, children: [waypoint, ...tree.children] });
		editor.openFile('', 'loop.gpx');
		const first = edited(editor);
		const translated = edited(editor, null, de);
		if (!first || !translated) throw new Error();
		const original = { ...point, name: 'Place', kind: 'place', note: null };
		expect(first.trackPlaces).toEqual([original]);
		const { storage, services } = setup();
		const copy = new SaveCopy(translated, services);
		await copy.save();
		expect(copy.problem).toBeNull();
		const id = await key(first);
		expect(copy.id).toBe(id);
		expect(value(await storage.load(id)).hike.places).toEqual([{ ...original, name: 'Ort' }]);
	});
	it('keeps only a local file name and separates identical tracks, cuts and untimed reversals', async () => {
		const editor = editorForFile();
		expect(edited(editor)).toBeNull();
		editor.openFile('', 'C:\\private\\loop.gpx');
		const first = edited(editor, null, de);
		if (!first) throw new Error();
		const saved = personalCopy(first, 'x', now(), tint());
		expect(saved).toMatchObject({
			title: 'Day 1',
			source: { kind: 'file', name: 'loop.gpx', track: 0 },
			kind: 'walk',
			recorded: false,
			startsAt: Date.UTC(2026, 2, 8, 9)
		});
		expect(saved.route[2]?.seconds).toBe(1800);
		editor.openFileLine(1);
		const second = edited(editor);
		if (!second) throw new Error();
		expect(await key(second)).not.toBe(await key(first));
		editor.moveCut('start', 100);
		const cut = edited(editor);
		if (!cut) throw new Error();
		expect(await key(cut)).not.toBe(await key(second));
		expect(cut.hike.startsAt).toBe(saved.startsAt);
		editor.reverse();
		expect(edited(editor)?.hike).toMatchObject({ startsAt: null, kind: 'trail', recorded: false });
		editor.openFile('', '');
		expect(edited(editor)?.hike.source).toMatchObject({ name: 'Hike.gpx' });
	});
	it('dates the copy by its first surviving timed point even across midnight', () => {
		const startsAt = new Date(2025, 9, 10, 23, 59).getTime();
		const candidate = {
			...base,
			hike: { ...base.hike, date: null, startsAt, route: [spot(0), { ...spot(1), seconds: 130 }] }
		};
		expect(personalCopy(candidate, 'id', now(), tint()).date).toBe('2025-10-11');
	});
	it('preserves a walk’s credit and clock provenance while timed and drops the stale analysis', async () => {
		const editor = editorForFile();
		editor.openHike(WALK_ID, aHike(), '');
		expect(edited(editor, base)).toBe(base);
		editor.moveCut('start', 30);
		const cut = edited(editor, base);
		if (!cut) throw new Error();
		expect(cut.hike).toMatchObject({
			sharedBy: 'Anna',
			recorded: true,
			kind: 'walk',
			startsAt: null,
			analysis: null,
			notes: aHike().notes
		});
		expect(await key(cut)).not.toBe(await key(base));
		editor.reverse();
		expect(edited(editor, base)?.hike).toMatchObject({ recorded: false, kind: 'trail' });
	});
	it('saves the settled path even when heights for a provisional stroke arrive first', async () => {
		const heights = new ScriptedHeights();
		const schedule = new ManualSchedule();
		const match = Promise.withResolvers<Trace>();
		let id = 0;
		const maker = new TrailMaker({
			router: new ScriptedRouter(),
			heights: heights.read,
			schedule: schedule.schedule,
			now,
			newId: () => String(++id),
			trace: () => match.promise
		});
		maker.draw([spot(0), spot(1)], 40);
		schedule.elapse();
		await heights.answer();
		expect(drawing(maker)).toBeNull();
		const coordinates = [spot(0), spot(0.5, 0.0001), spot(1)];
		match.resolve({ pieces: [{ matched: true, coordinates }], passed: [], incomplete: false });
		await match.promise;
		schedule.elapse();
		await heights.answer();
		expect(drawing(maker)?.hike.route).toMatchObject(coordinates);
	});

	it('waits for the maker line, preserves all stops beyond the iOS import limit and reuses the saved geometry', async () => {
		const router = new ScriptedRouter();
		const heights = new ScriptedHeights();
		const schedule = new ManualSchedule();
		let n = 0;
		const maker = new TrailMaker({
			router,
			heights: heights.read,
			schedule: schedule.schedule,
			now,
			newId: () => String(++n)
		});
		expect(drawing(maker)).toBeNull();
		maker.addStop(spot(0));
		maker.addStop(spot(1));
		expect(drawing(maker)).toBeNull();
		await router.answerAll();
		schedule.elapse();
		await heights.answer();
		const measured = drawing(maker);
		const localized = drawing(maker, 'Weg, {date}', 'de');
		if (!localized || !measured) throw new Error();
		expect(localized.hike.title).toMatch(/^Weg, /);
		expect(await key(localized)).toBe(await key(measured));
		expect(measured.hike.route[1]?.elevation).toBe(501);
		maker.clear();
		maker.setFollowsPaths(false);
		maker.addStop(spot(0));
		maker.addStop(spot(0));
		schedule.elapse();
		await heights.fail();
		expect(drawing(maker)).toBeNull();
		maker.clear();
		for (let i = 0; i < 201; i++)
			maker.chooseStop({ ...spot(i), name: 'Hill ' + String(i) }, { kind: 'end' });
		schedule.elapse();
		await heights.fail();
		const candidate = drawing(maker);
		if (!candidate) throw new Error();
		expect(candidate.hike.places).toHaveLength(201);
		expect(candidate.hike.figures.highestMeters).toBeNull();
		expect(await key({ ...candidate, hike: { ...candidate.hike, title: 'Later' } })).toBe(
			await key(candidate)
		);
	});
	it('keeps the relation, facts, places and elevations independent of a later visit', async () => {
		const route = [spot(0), spot(1), spot(2)];
		const trail = {
			relationId: 42,
			name: 'Lake',
			coordinate: spot(0),
			box: { south: 47, north: 48, west: 12, east: 13 },
			route,
			lengthMeters: 1000,
			facts: trailFacts(new Map([['ref', 'A1']]), route)
		};
		const heights = new ScriptedHeights();
		const detail = new TrailDetail(
			() => Promise.reject(new Error()),
			heights.read,
			new HikeTrailAnalysis(() => Promise.resolve({ status: 'unavailable' }))
		);
		const failed = detail.open(trail, trail);
		await heights.fail();
		await failed;
		expect(waymarked(detail, [])).toBeNull();
		const gap = detail.open(trail, trail);
		await heights.answer(() => NaN);
		await gap;
		expect(waymarked(detail, [])?.hike.route).toEqual(route);
		const pending = detail.open(trail, trail);
		expect(waymarked(detail, [])).toBeNull();
		await heights.answer();
		await pending;
		const candidate = waymarked(detail, aHike().places);
		if (!candidate) throw new Error();
		expect(await key(candidate)).toBe('trail/42');
		const { storage, services } = setup();
		await new SaveCopy(candidate, services).save();
		const saved = value(await storage.load('trail/42')).hike;
		expect(saved).toMatchObject({
			source: { kind: 'trail', relationId: 42, facts: trail.facts },
			kind: 'trail',
			places: aHike().places,
			date: '2026-12-12',
			tint: tint()
		});
		expect(saved.route[2]?.elevation).toBe(502);
	});
	it('normalizes wrapped coordinates, leaving invalid latitude for the store to reject', async () => {
		const route = [
			{ ...spot(0), longitude: 901 },
			{ ...spot(1), longitude: -901 },
			{ ...spot(2), longitude: 370 }
		];
		const candidate = { ...base, hike: { ...base.hike, route } };
		expect(personalCopy(candidate, 'a', now(), tint()).route.map((p) => p.longitude)).toEqual([
			-179, 179, 10
		]);
		const { services } = setup();
		const copy = new SaveCopy(
			{
				...candidate,
				hike: { ...candidate.hike, route: [...route, { latitude: 91, longitude: 10 }] }
			},
			services
		);
		await copy.save();
		expect(copy.problem).toBe('invalid');
	});
});
