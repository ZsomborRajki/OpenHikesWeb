//
// The composition root: where every port meets its adapter.
//
// This is the only module that names an adapter, which is what lets the rest
// of the app be tested against stand-ins, and it is the one place to look to
// see what the app is built from. The lint rules in `eslint.config.js` hold
// every other module to that.
//

import { offline } from './offline.ts';
import { linkCode } from '#lib/library/adapters/link-code.ts';
import type { Sharing } from '#lib/library/sharing.ts';
import { Backups } from '#lib/library/backup/backups.svelte.ts';
import { backup, importWorker } from './transfers.ts';
import { droppedFiles } from '#lib/library/adapters/dropped-files.ts';
import { ImportGpx } from '#lib/library/import-gpx.svelte.ts';

import { saveLocal } from './save-local.ts';
import { RouteEditor } from '#lib/editor/route-editor.svelte.ts';
import { readHeights, type HeightReader } from '#lib/elevation/elevation-loader.ts';
import { BrowserFileSaver } from '#lib/general/adapters/browser-file-saver.ts';
import type { FileSaver } from '#lib/general/file-saver.ts';
import { domXmlParser } from '#lib/hikes/adapters/dom-xml-parser.ts';
import { httpWeather } from '#lib/hikes/adapters/http-weather.ts';
import type { ReadWeather } from '#lib/hikes/weather.ts';
import { HttpSharedHikeSource } from '#lib/hikes/adapters/http-shared-hike-source.ts';
import { HikeTrailAnalysis } from '#lib/hikes/hike-trail-analysis.svelte.ts';
import { HikeViewer } from '#lib/hikes/hike-viewer.svelte.ts';
import { RouteColoringChoice } from '#lib/hikes/route-coloring.svelte.ts';
import { IndexedDBHikeLibrary } from '#lib/library/adapters/indexed-db-hike-library.ts';
import type { HikeLibrary } from '#lib/library/hike-library.ts';
import { LibraryActions } from '#lib/library/library-actions.svelte.ts';
import { traceStroke } from '#lib/maker/trail-stroke-tracer.ts';
import { TrailMaker } from '#lib/maker/trail-maker.svelte.ts';
import { browserLocation } from '#lib/map/adapters/browser-location.ts';
import type { Locate } from '#lib/map/map-controls.ts';
import { OPENING_BOUNDS } from '#lib/map/framing.ts';
import { MapScene } from '#lib/map/map-scene.svelte.ts';
import type { MapSurfaceFactory } from '#lib/map/map-surface.ts';
import { PhotoSearch } from '#lib/places/photos/photo-search.svelte.ts';
import { Gallery } from '#lib/places/photos/gallery.svelte.ts';
import { HttpMedia } from '#lib/places/adapters/http-media.ts';
import type { Media } from '#lib/places/photos/media.ts';
import { PlaceBrowser } from '#lib/places/place-browser.svelte.ts';
import { recoverStops } from '#lib/maker/recover-stops.ts';
import { readPlaces } from '#lib/places/place-library.ts';
import { loadTrailGraph } from '#lib/routing/trail-graph-loader.ts';
import { TrailLegRouter } from '#lib/routing/trail-leg-router.ts';
import { inflateRaw } from '#lib/tiles/adapters/deflate-raw.ts';
import { HttpSquareSource } from '#lib/tiles/adapters/http-square-source.ts';
import type { SquareSource } from '#lib/tiles/square-source.ts';
import { httpNames, httpNameSquare } from '#lib/trails/adapters/http-names.ts';
import type { ReadNames } from '#lib/trails/name-search.ts';
import { TrailDetail } from '#lib/trails/trail-detail.svelte.ts';
import { TrailBrowser } from '#lib/trails/trail-browser.svelte.ts';
import type { TrailAddress } from '#lib/trails/trail-address.ts';
import { readTrails, type Answer } from '#lib/trails/trail-cell-library.ts';
import { TILE_SERVER } from '#lib/tiles/tile-manifest.ts';

/**
 * How long the squares under a hike may take in all before the page stops
 * waiting and shows nothing of them: the app's limit for one call of the
 * routing archive (TrailGraphSquareLibrary.swift:105).
 */
const TRAIL_TIMEOUT_MS = 120_000;
/** How long the heights under a drawn trail may take in all: the app's limit on one answer of the elevation archive (ElevationSquareLibrary.swift:92). */
const HEIGHTS_TIMEOUT_MS = 60_000;

export interface AppConfiguration {
	/** The OpenHikes map, or the sketch map the browser suites run on. */
	readonly mapEngine: 'maplibre' | 'sketch';
	/** The reader's language, "de-AT", for the names on the map. */
	readonly language: string;
}

/** Everything the screens are given to work with. */
export interface App {
	readonly maps: ReturnType<typeof offline>;
	readonly importer: ImportGpx;
	readonly backups: Backups;
	readonly sharing: Sharing;
	readonly library: HikeLibrary;
	readonly makeCopy: ReturnType<typeof saveLocal>;
	readonly actions: LibraryActions;
	readonly photoSearch: PhotoSearch;
	readonly media: Media;
	readonly createGallery: () => Gallery;
	readonly inspectRoute: (address: TrailAddress, signal: AbortSignal) => Promise<Answer>;
	readonly createPlaces: (existing: number) => PlaceBrowser;
	readonly createTrailDetail: () => TrailDetail;
	readonly createTrailBrowser: () => TrailBrowser;
	readonly readNames: ReadNames;
	readonly readWeather: ReadWeather;
	/** Incoming routes can mount while the previous screen is still leaving. */
	readonly createViewer: () => HikeViewer;
	/** What OpenStreetMap says of the hike on show: its surfaces and its difficulty. */
	readonly trail: HikeTrailAnalysis;
	/** What a hike's line is colored by, chosen once for every hike the page shows, and every trail drawn. */
	readonly routeColoring: RouteColoringChoice;
	/** The trail being drawn at /make. */
	readonly maker: TrailMaker;
	/** The hike, or the file, being edited at /<id>/edit and /edit. */
	readonly editor: RouteEditor;
	readonly locate: Locate;
	readonly scene: MapScene;
	readonly files: FileSaver;
	readonly createMapSurface: MapSurfaceFactory;
}

function localLibrary() {
	const library = new IndexedDBHikeLibrary();
	const files = new BrowserFileSaver();
	const pause = trailTurns(new AbortController().signal);
	const makeCopy = saveLocal(library, pause);
	const sharing: Sharing = {
		subscribe: (listener) => library.subscribe(listener),
		links: (owner) => library.sharing.links(owner),
		publish: (version, body) => library.sharing.publish(version, body),
		confirm: (version, id) => library.sharing.confirm(version, id),
		stop: (owner, id) => library.sharing.stop(owner, id),
		code: linkCode,
		url: (id) => location.origin + '/' + id
	};

	return {
		files,
		sharing,
		library,
		makeCopy,
		maps: offline(library),
		backups: new Backups(backup, files),
		importer: new ImportGpx({ drop: droppedFiles, open: importWorker }),
		actions: new LibraryActions(
			library,
			files,
			() => crypto.randomUUID(),
			() => Date.now(),
			schedule
		)
	};
}

export function composeApp(configuration: AppConfiguration): App {
	// One source for every square: it holds the requests out to eight, and shares a tile asked twice.
	const squares = new HttpSquareSource({
		fetch: (url, init) => fetch(url, init),
		server: TILE_SERVER
	});
	// One router for the maker and the editor, so a region one read is the other's too.
	const router = new TrailLegRouter({
		squares,
		inflate: inflateRaw,
		now: () => Date.now(),
		deadline: () => AbortSignal.timeout(TRAIL_TIMEOUT_MS)
	});
	const media = new HttpMedia(
		(url, options) => fetch(url, options),
		() => Date.now()
	);
	return {
		...localLibrary(),
		media,
		photoSearch: new PhotoSearch(),
		createGallery: () => new Gallery(media, trailTurns),
		inspectRoute: (address, signal) =>
			readTrails(address, squares, inflateRaw, signal, {
				deadline: AbortSignal.timeout(30000),
				pause: trailTurns(signal)
			}),
		createPlaces: (existing) =>
			new PlaceBrowser((search, signal) => {
				const deadline = AbortSignal.any([signal, AbortSignal.timeout(TRAIL_TIMEOUT_MS)]);
				return readPlaces(search, squares, inflateRaw, deadline, trailTurns(deadline));
			}, existing),
		createTrailDetail: () =>
			new TrailDetail(
				(address, signal) =>
					readTrails(address, squares, inflateRaw, signal, {
						deadline: AbortSignal.timeout(TRAIL_TIMEOUT_MS)
					}),
				heightReader(squares),
				trailAnalysis(squares)
			),
		createTrailBrowser: () =>
			new TrailBrowser((search, signal) =>
				readTrails(search, squares, inflateRaw, signal, {
					deadline: AbortSignal.timeout(TRAIL_TIMEOUT_MS),
					pause: trailTurns(signal)
				})
			),
		readNames: httpNames((url, options) => fetch(url, options)),
		readWeather: httpWeather((url, options) => fetch(url, options)),
		createViewer: () =>
			new HikeViewer(new HttpSharedHikeSource((url) => fetch(url, { cache: 'no-store' }))),
		trail: trailAnalysis(squares),
		routeColoring: new RouteColoringChoice(),
		maker: trailMaker(squares, router),
		editor: routeEditor(squares, router),
		locate: browserLocation,
		scene: new MapScene(),
		createMapSurface: mapSurfaceFactory(configuration, squares)
	};
}

/**
 * The trail under a hike, read from the tile server's routing archive, as the
 * app reads it. The squares come from the same server the map does, and
 * nothing else is asked.
 */
function trailAnalysis(squares: SquareSource): HikeTrailAnalysis {
	return new HikeTrailAnalysis((coordinates, signal) => {
		const deadline = AbortSignal.timeout(TRAIL_TIMEOUT_MS);
		return loadTrailGraph(
			coordinates,
			{ squares, inflate: inflateRaw },
			signal === undefined ? deadline : AbortSignal.any([signal, deadline])
		);
	});
}

function heightReader(squares: SquareSource): HeightReader {
	return (coordinates, signal) => {
		const deadline = AbortSignal.timeout(HEIGHTS_TIMEOUT_MS);
		return readHeights(
			coordinates,
			{ squares, inflate: inflateRaw },
			signal === undefined ? deadline : AbortSignal.any([signal, deadline])
		);
	};
}

/**
 * The trail maker, routing over the routing archive's squares and measuring
 * over the elevation archive's, both from the tile server, with the
 * browser's clock, timers and ids. A leg's squares are waited on for as long
 * as a hike's, and a line's heights for as long as the app waits on them.
 */
function trailMaker(squares: SquareSource, router: TrailLegRouter): TrailMaker {
	return new TrailMaker({
		router,
		trace: (stroke, signal) =>
			traceStroke(
				stroke,
				{
					index: (corridor, abort) => router.strokeIndex(corridor, abort),
					pause: trailTurns(signal),
					places: (line, abort) => {
						const timeout = AbortSignal.any([abort, AbortSignal.timeout(6000)]);
						return readPlaces(line, squares, inflateRaw, timeout, trailTurns(timeout));
					}
				},
				signal
			),
		readStops: (points, signal) => {
			const deadline = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
			// A stalled places tile must leave time for the names index.
			const tiles = AbortSignal.any([deadline, AbortSignal.timeout(6000)]);
			const pause = trailTurns(deadline);
			const readSquare = httpNameSquare((url, options) => fetch(url, options));
			return recoverStops(points, {
				signal: deadline,
				pause,
				read: (search) => readPlaces(search, squares, inflateRaw, tiles, pause),
				names: (id) => readSquare(id, deadline)
			});
		},
		heights: heightReader(squares),
		schedule,
		now: () => new Date(),
		newId: () => crypto.randomUUID()
	});
}

/**
 * Edit Route, drawing a stretch along the trails with the maker's router,
 * finding the junctions a pull is bounded by in the trail graph read as a
 * hike's is, reading a file with the browser's own XML parser, and dating
 * its points by the browser's clock, in the browser's time zone.
 */
function routeEditor(squares: SquareSource, router: TrailLegRouter): RouteEditor {
	return new RouteEditor({
		router,
		trailGraph: (coordinates, signal) =>
			loadTrailGraph(
				coordinates,
				{ squares, inflate: inflateRaw },
				AbortSignal.any([signal, AbortSignal.timeout(TRAIL_TIMEOUT_MS)])
			),
		parseXml: domXmlParser(DOMParser),
		now: () => new Date(),
		offsetMinutesAt: (instant) => -new Date(instant).getTimezoneOffset()
	});
}

/**
 * The OpenHikes map, or the sketch map where the build asks for it or the
 * browser cannot draw the real one: a hike to scale on a blank sheet is
 * still the hike. Each is imported when the map starts, so a visitor
 * downloads only the one in use.
 */
function mapSurfaceFactory(
	{ mapEngine, language }: AppConfiguration,
	squares: SquareSource
): MapSurfaceFactory {
	const sketch: MapSurfaceFactory = async (container) => {
		const { createSketchSurface } = await import('#lib/map/adapters/sketch-map-surface.ts');
		return createSketchSurface(
			container,
			OPENING_BOUNDS,
			mapEngine === 'sketch' ? { squares, inflate: inflateRaw } : undefined
		);
	};
	if (mapEngine === 'sketch') return sketch;
	return async (container) => {
		try {
			const { createMapLibreSurface } = await import('#lib/map/adapters/maplibre-map-surface.ts');
			return await createMapLibreSurface(
				container,
				OPENING_BOUNDS,
				language,
				() => new Worker(new URL('./route-worker.ts', import.meta.url), { type: 'module' })
			);
		} catch {
			return sketch(container);
		}
	};
}

// Give input, painting and a replacement search a turn during a dense
// decode. MessageChannel schedules a new task without timer clamping.
function trailTurns(signal: AbortSignal) {
	const budget = 8;
	let until = 0;
	return () => {
		signal.throwIfAborted();
		if (performance.now() < until) return undefined;
		return new Promise<void>((resolve) => {
			const { port1, port2 } = new MessageChannel();
			port1.onmessage = () => {
				port1.close();
				port2.close();
				until = performance.now() + budget;
				resolve();
			};
			port2.postMessage(null);
		}).then(() => signal.throwIfAborted());
	};
}

function schedule(task: () => void, delay: number) {
	const timer = setTimeout(task, delay);
	return () => clearTimeout(timer);
}
