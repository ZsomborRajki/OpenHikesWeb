//
// MapLibre GL JS draws the OpenHikes maps with local fonts, icons and
// a worker for relief. Only OSM Carto asks OpenStreetMap for raster tiles.
//
// The lines are GeoJSON over the roads and under the names, as the iOS app
// draws a route (`maplibre-route-layers.ts`). The pins and the scrub's dot
// are DOM markers: each has a role and a name, as on the sketch map, and the
// dot moves by `setLngLat`, with nothing reactive in between.
//
// A screen that takes presses gets them from MapLibre's own events: a click
// that was not a pan, on a line within a few pixels (`line-hit.ts`) or on
// bare map, and Enter on the focused map, which presses the middle of what
// the panel leaves uncovered as a click there would, marked while the map
// has the focus. A click on a marker is the marker's.
//

import { MapDrawing } from './map-drawing.ts';
import {
	AJAXError,
	type AttributionControl,
	Map as MapLibreMap,
	Marker,
	setWorkerUrl,
	type LngLatLike,
	type MapMouseEvent
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
	distanceMeters,
	longitudeNear,
	type Bounds,
	type Coordinate
} from '#lib/general/geodesy.ts';
import { CARTO_SERVER, type TileArchives } from '#lib/tiles/tile-manifest.ts';
import { regionalUnits } from '#lib/general/units.ts';
import { MAP_STYLES, type MapStyle } from '../map-style.ts';
import { LocalTiles } from './maplibre-local-tiles.ts';
import { withBreathingRoom } from '../framing.ts';
import { linePointAt, type ScreenPoint } from '../line-hit.ts';
import { nudgeFor, pressesMap, uncoveredMiddle } from '../map-keys.ts';
import {
	NO_INSETS,
	NO_INTERACTION,
	MAXIMUM_ZOOM,
	MAP_FOCUS_ID,
	type Insets,
	type LinePoint,
	type MapInteraction,
	type MapCamera,
	type MapArea,
	type MapPosition,
	type MapLine,
	type MapMarker,
	type MapSurface
} from '../map-surface.ts';
import { shadePalette, type ShadePalette } from '../shade-blends.ts';
import { repaint, styleOf } from './maplibre-style.ts';
import { loadIcons, installIcons } from './maplibre-icons.ts';
import { MapLibreHikingRoutes } from './maplibre-hiking-routes.ts';
import type { MapPins } from './map-pins.ts';
import {
	coordinateOf,
	crosshairElement,
	dotElement,
	installCredits,
	isOnMarker,
	lngLatBounds,
	mapLibrePins,
	readArchives,
	styleLoaded
} from './maplibre-pins.ts';
import {
	addRouteLayers,
	drawRouteLines,
	lngLat,
	tokenReader,
	type TokenReader
} from './maplibre-route-layers.ts';
import { framePadding } from './maplibre-padding.ts';
import './maplibre-map-surface.css';

/** A phone's third pixel costs a third more tiles to draw, and nobody sees it on a map. */
const MAXIMUM_PIXEL_RATIO = 2;
const HIGHLIGHT_LABEL = 'Position on the hike';

interface MapOptions {
	mode: MapStyle;
	language: string;
	routes: () => Worker;
	relief: () => Worker;
}

/**
 * Starts the map in `container`, showing `opening`. Rejects when the browser
 * cannot draw it, which leaves `container` as it found it.
 */
export async function createMapLibreSurface(
	container: HTMLElement,
	opening: Bounds,
	options: MapOptions
): Promise<MapSurface> {
	setWorkerUrl(workerUrl);
	const [archives, icons] = await Promise.all([readArchives(), loadIcons()]);
	const relief = new LocalTiles(options.relief);
	let map: MapLibreMap;
	try {
		map = new MapLibreMap({
			container,
			style: styleOf(archives, options.language, options.mode, relief.protocol),
			// The Standard layer requires a Referer. Send only the origin,
			// even on a hike link. The site's no-referrer default holds elsewhere.
			transformRequest: (url) =>
				url.startsWith(CARTO_SERVER + '/') ? { url, referrerPolicy: 'strict-origin' } : { url },
			bounds: lngLatBounds(withBreathingRoom(opening)),
			pixelRatio: Math.min(window.devicePixelRatio, MAXIMUM_PIXEL_RATIO),
			maxZoom: MAXIMUM_ZOOM,
			attributionControl: false,
			dragRotate: false,
			pitchWithRotate: false,
			touchPitch: false
		});
	} catch (error) {
		container.replaceChildren();
		throw error;
	}
	// The visible rectangle has north at the top, even with Shift and an arrow.
	map.keyboard.disableRotation();
	map.touchZoomRotate.disableRotation();
	map.getCanvas().id = MAP_FOCUS_ID;
	const recolor = installIcons(map, icons, MAP_STYLES[options.mode].dark);
	// Listening before the first tile is asked for, so an archive retired already is noticed at once.
	const surface = new MapLibreMapSurface(map, archives, options, relief, recolor);
	// The style, not its tiles: `load` waits for the first tiles, and the hike is not to wait for them.
	await styleLoaded(map);
	surface.listenForStyles();
	return surface;
}

class MapLibreMapSurface implements MapSurface {
	readonly #map: MapLibreMap;
	readonly #ink: MapDrawing;
	readonly #dot: Marker;
	/** Where Enter puts a stop, shown while the map has the focus and takes presses. */
	readonly #crosshair = crosshairElement();
	readonly #pins: MapPins<Marker>;
	#hasPlaces = false;
	#interaction: MapInteraction = NO_INTERACTION;
	/** Whether a frame is already asked for the pointer's cursor over the lines. */
	#isHovering = false;
	#insets: Insets = NO_INSETS;
	/** What was last framed, framed again when the panel changes what it covers. */
	#framed: Bounds | null = null;
	/** Whether the reader has moved the map since it was framed, which a new frame must not undo. */
	#readerMoved = false;
	#reportCamera: (() => void) | null = null;
	/** The hike's line, kept to draw into a style set anew. */
	#lines: readonly MapLine[] = [];
	#archives: TileArchives;
	readonly #language: string;
	#hasReadManifestAgain = false;
	/** The scale's token colors, which a fade mixes, or `null` if the tokens cannot be read. */
	#palette: ShadePalette | null = null;
	readonly #relief: LocalTiles;
	readonly #recolor: (dark: boolean) => void;
	#mode: MapStyle;
	#credits: AttributionControl;
	#ready = false;
	#destroyed = false;
	readonly #token: TokenReader;

	readonly routes: MapLibreHikingRoutes;
	constructor(
		map: MapLibreMap,
		archives: TileArchives,
		options: MapOptions,
		relief: LocalTiles,
		recolor: (dark: boolean) => void
	) {
		this.#recolor = recolor;
		this.routes = new MapLibreHikingRoutes(map, options.routes, () =>
			this.setInteraction(this.#interaction)
		);
		this.#map = map;
		const ground = ({ x, y }: ScreenPoint) => coordinateOf(map.unproject([x, y]));
		this.#ink = new MapDrawing(map.getCanvasContainer(), {
			ground,
			start: () => map.stop(),
			press: (p) => this.#pressAt(p, ground(p)),
			move: (a, b, scale) => {
				this.#readerMoved = true;
				map.zoomTo(map.getZoom() + Math.log2(scale), {
					around: map.unproject([a.x, a.y]),
					animate: false
				});
				map.panBy([a.x - b.x, a.y - b.y], { animate: false });
			}
		});
		this.#archives = archives;
		this.#mode = options.mode;
		this.#credits = installCredits(map, options.mode);
		this.#language = options.language;
		this.#relief = relief;
		relief.feet = regionalUnits(options.language).road !== 'metric';
		relief.attach(map, 'relief');
		relief.setEnabled(MAP_STYLES[this.#mode].relief);
		this.#token = tokenReader(map);
		this.#dot = new Marker({ element: dotElement(HIGHLIGHT_LABEL) });
		this.#pins = mapLibrePins(
			map,
			() => this.#interaction,
			() => this.#coveredInsets()
		);
		map.getContainer().append(this.#crosshair);
		this.#listen(map);
	}

	#listen(map: MapLibreMap): void {
		map.on('move', () => this.#limitFocus());
		map.on('resize', () => this.#limitFocus());
		map.on('error', ({ error }) => {
			if (error instanceof AJAXError && error.status === 410 && this.#mode !== 'carto')
				void this.#readManifestAgain();
		});
		// A move with an input event behind it is the reader's; the camera's own carry none.
		map.on('movestart', ({ originalEvent }) => {
			if (originalEvent !== undefined) this.#readerMoved = true;
		});
		map.on('click', (event) => {
			this.#press(event);
		});
		map.on('mousemove', ({ point }) => {
			this.#hover(point);
		});
		map.getCanvas().addEventListener('keydown', (event) => {
			this.#pressByKey(event);
		});
		map.getCanvas().addEventListener('focus', () => {
			this.#placeCrosshair();
		});
	}

	// Elevation labels use global state. Contours are part of the local
	// bitmap, so only those tiles have to be drawn again on a unit change.
	setElevationFeet(feet: boolean): void {
		const changed = this.#relief.feet !== feet;
		this.#relief.feet = feet;
		if (!this.#ready) return;
		this.#map.setGlobalStateProperty('elevationFeet', feet);
		if (changed && MAP_STYLES[this.#mode].relief) this.#map.refreshTiles('relief');
	}

	// Reinstall overlays once per loaded style, even through rapid switches.
	// Markers, the highlight and the current camera belong to the map itself.
	listenForStyles(): void {
		const install = () => {
			this.#ready = true;
			this.#recolor(MAP_STYLES[this.#mode].dark);
			this.#map.setGlobalStateProperty('elevationFeet', this.#relief.feet);
			this.#palette = shadePalette(this.#token);
			addRouteLayers(this.#map, this.#token);
			this.routes.install(MAP_STYLES[this.#mode].dark);
			this.#drawLines();
		};
		this.#map.on('style.load', install);
		install();
	}

	setStyle(mode: MapStyle): void {
		const previous = this.#mode;
		if (mode === previous) return;
		this.#mode = mode;
		this.#map.removeControl(this.#credits);
		this.#credits = installCredits(this.#map, mode);
		const { dark, relief } = MAP_STYLES[mode];
		this.#relief.setEnabled(relief);
		if (!this.#ready || previous === 'carto' || mode === 'carto') {
			this.#replaceStyle();
			return;
		}
		repaint(this.#map, this.#style());
		if (dark === MAP_STYLES[previous].dark) return;
		this.#recolor(dark);
		this.routes.repaint(dark);
		this.#palette = shadePalette(this.#token);
		this.#map.setPaintProperty('hike-casing', 'line-color', this.#token('--route-casing-color'));
		this.#drawLines();
	}

	#style() {
		return styleOf(this.#archives, this.#language, this.#mode, this.#relief.protocol);
	}

	#replaceStyle(): void {
		this.#ready = false;
		this.routes.changingStyle();
		this.#map.setStyle(this.#style(), { diff: false });
	}

	saveView(): () => void {
		const map = this.#map;
		const middle = this.#uncoveredMiddle();
		const center = map.unproject([middle.x, middle.y]);
		const zoom = map.getZoom();
		const frame = this.#framed;
		const moved = this.#readerMoved;
		return () => {
			this.#framed = frame;
			this.#readerMoved = moved;
			// Both the chart and the extra column can disappear on return.
			if (frame && !moved) {
				this.#fit(frame, false);
				return;
			}
			this.#position(center, zoom);
		};
	}
	moveTo(position: MapPosition): void {
		this.#framed = null;
		this.#readerMoved = true;
		this.#position(lngLat(position.center), position.zoom);
	}
	#position(center: LngLatLike, zoom: number): void {
		const { x, y } = this.#uncoveredMiddle();
		const { clientWidth, clientHeight } = this.#map.getContainer();
		this.#map.easeTo({
			center,
			zoom,
			offset: [x - clientWidth / 2, y - clientHeight / 2],
			animate: false
		});
	}

	zoomBy(step: 1 | -1): void {
		this.#readerMoved = true;
		const { x, y } = this.#uncoveredMiddle();
		const map = this.#map;
		map.zoomTo(map.getZoom() + step, { around: map.unproject([x, y]), animate: false });
	}

	#settled: (() => void) | null = null;
	observeArea(report: (area: MapArea | undefined) => void): () => void {
		const map = this.#map;
		const update = () => {
			if (map.isMoving()) return;
			const { clientWidth, clientHeight } = map.getContainer();
			const { left, top, right, bottom } = this.#coveredInsets();
			const { x, y } = this.#uncoveredMiddle();
			const nw = map.unproject([left, top]);
			const se = map.unproject([clientWidth - right, clientHeight - bottom]);
			const middle = map.unproject([x, y]);
			report({
				center: { latitude: middle.lat, longitude: middle.lng },
				zoom: map.getZoom(),
				bounds: { north: nw.lat, west: nw.lng, south: se.lat, east: se.lng }
			});
		};
		this.#settled = update;
		const moving = () => {
			report(undefined);
		};
		const start = map.on('movestart', moving);
		// The wheel handler can wait for another tick before starting a zoom.
		const wheel = map.on('wheel', ({ originalEvent: { deltaY } }) => {
			if (
				deltaY < 0
					? map.getZoom() < map.getMaxZoom()
					: deltaY > 0 && map.getZoom() > map.getMinZoom()
			)
				moving();
		});
		const subscription = map.on('moveend', update);
		update();
		return () => {
			this.#settled = null;
			start.unsubscribe();
			wheel.unsubscribe();
			subscription.unsubscribe();
		};
	}

	observeCamera(report: (camera: MapCamera) => void): () => void {
		const map = this.#map;
		const update = () => {
			const { x, y } = this.#uncoveredMiddle();
			const center = map.unproject([x, y]);
			report({
				metersPerPixel: distanceMeters(
					coordinateOf(center),
					coordinateOf(map.unproject([x + 1, y]))
				),
				project: ({ longitude, latitude }) =>
					map.project([longitudeNear(longitude, center.lng), latitude])
			});
		};
		update();
		this.#reportCamera = update;
		const subscription = map.on('move', update);
		return () => {
			this.#reportCamera = null;
			subscription.unsubscribe();
		};
	}

	setLines(lines: readonly MapLine[]): void {
		this.#lines = lines;
		this.#drawLines();
	}

	setInteraction(interaction: MapInteraction): void {
		this.#interaction = interaction;
		this.#ink.listen(interaction.onDraw);
		this.#crosshair.classList.toggle(
			'maplibre-crosshair-active',
			interaction.onMapPress !== null || interaction.onLinePress !== null || this.routes.enabled
		);
	}

	#drawLines(): void {
		if (this.#ready) drawRouteLines(this.#map, this.#lines, this.#palette, this.#token);
	}

	setMarkers(markers: readonly MapMarker[], dragOrigin?: object): void {
		this.#hasPlaces = markers.some((marker) => marker.action !== undefined);
		this.#pins.show(markers, dragOrigin);
		this.#limitFocus();
	}

	#limitFocus(): void {
		if (!this.#hasPlaces) return;
		const map = this.#map;
		const center = map.getCenter().lng;
		this.#pins.limitFocus(map.getContainer(), this.#coveredInsets(), ({ coordinate }) =>
			map.project([longitudeNear(coordinate.longitude, center), coordinate.latitude])
		);
	}
	setHighlight(coordinate: Coordinate | null): void {
		if (coordinate === null) this.#dot.remove();
		else this.#dot.setLngLat(lngLat(coordinate)).addTo(this.#map);
	}

	/**
	 * A panel that turns into a sheet, or a sheet that rises, covers another
	 * part of the map: the hike is framed again inside what is left, as the
	 * sketch map does, unless the reader has moved the map to look elsewhere.
	 */
	setInsets(insets: Insets): void {
		// A second column can arrive before the list camera is saved, or
		// disappear after it is restored. Keep the point the reader panned
		// to in the middle of the exposed map through either transition.
		// Changing only a phone sheet detent leaves the map stationary.
		const restore =
			this.#readerMoved && (insets.left > 0 || this.#insets.left > 0) ? this.saveView() : undefined;
		this.#insets = insets;
		restore?.();
		this.#limitFocus();
		this.#placeCrosshair();
		if (this.#framed === null || this.#readerMoved) {
			// The exposed center can change latitude without moving the camera.
			this.#reportCamera?.();
			this.#settled?.();
			return;
		}
		// The window may have changed size with the layout, before MapLibre has looked.
		this.#map.resize();
		this.#fit(this.#framed, false);
	}

	frame(bounds: Bounds): void {
		this.#framed = bounds;
		this.#readerMoved = false;
		this.#fit(bounds);
	}

	#fit(bounds: Bounds, animate = true): void {
		const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.#map.fitBounds(lngLatBounds(withBreathingRoom(bounds)), {
			padding: framePadding(this.#coveredInsets(), this.#map.getContainer()),
			animate: animate && !reduceMotion,
			maxZoom: MAXIMUM_ZOOM - 2
		});
	}

	destroy(): void {
		this.#ink.destroy();
		this.#destroyed = true;
		this.#relief.destroy();
		this.routes.destroy();
		this.#pins.clear();
		this.#dot.remove();
		this.#crosshair.remove();
		this.#map.remove();
	}

	/** A click that was not a pan. Never one on a marker. */
	#press({ point, lngLat, originalEvent }: MapMouseEvent): void {
		if (isOnMarker(originalEvent.target)) return;
		this.#pressAt(point, coordinateOf(lngLat));
	}

	/** Enter or Space on the map: a press in the middle of what is uncovered. */
	#pressByKey(event: KeyboardEvent): void {
		// MapLibre pans a hundred pixels. A short step lets a keyboard put a
		// thin trail under the ring without changing zoom.
		const step = event.shiftKey && this.routes.enabled ? nudgeFor(event.key, false) : null;
		if (step) {
			event.preventDefault();
			event.stopPropagation();
			this.#readerMoved = true;
			this.#map.panBy([step.x, step.y], { animate: false });
			return;
		}
		if (
			(!this.routes.enabled &&
				this.#interaction.onMapPress === null &&
				this.#interaction.onLinePress === null) ||
			!pressesMap(event.key)
		)
			return;
		event.preventDefault();
		const middle = this.#uncoveredMiddle();
		this.#pressAt(middle, coordinateOf(this.#map.unproject([middle.x, middle.y])));
	}

	/** A press at `point` on the screen, `at` on the ground, by a click or a key alike: on a line, or on bare map. */
	#pressAt(point: ScreenPoint, at: Coordinate): void {
		const onLine = this.#lineAt(point);
		if (onLine !== null) this.#interaction.onLinePress?.(onLine, at);
		else if (this.#interaction.onMapPress) this.#interaction.onMapPress(at);
		else this.routes.press(point, at);
	}

	#uncoveredMiddle(): ScreenPoint {
		const container = this.#map.getContainer();
		return uncoveredMiddle(container.clientWidth, container.clientHeight, this.#coveredInsets());
	}

	#placeCrosshair(): void {
		const { x, y } = this.#uncoveredMiddle();
		this.#crosshair.style.left = `${x.toFixed(1)}px`;
		this.#crosshair.style.top = `${y.toFixed(1)}px`;
	}

	/** The pointer over a line that can be pressed shows a hand, looked at once a frame. */
	#hover(point: ScreenPoint): void {
		if (this.#isHovering) return;
		this.#isHovering = true;
		requestAnimationFrame(() => {
			this.#isHovering = false;
			this.#map.getCanvas().style.cursor = this.#lineAt(point) === null ? '' : 'pointer';
		});
	}

	#lineAt(point: ScreenPoint): LinePoint | null {
		if (this.#interaction.onLinePress === null) return null;
		const center = this.#map.getCenter().lng;
		return linePointAt(this.#lines, point, ({ longitude, latitude }) =>
			this.#map.project([longitudeNear(longitude, center), latitude])
		);
	}

	/**
	 * Keep a framed hike clear of the panel and the always-visible attribution.
	 */
	#coveredInsets(): Insets {
		const container = this.#map.getContainer();
		const attribution = container.querySelector('.maplibregl-ctrl-attrib');
		if (attribution === null) return this.#insets;
		const below =
			attribution.getBoundingClientRect().bottom - container.getBoundingClientRect().top;
		return { ...this.#insets, top: Math.max(this.#insets.top, below) };
	}

	/**
	 * An archive the server has retired: the manifest names its successor.
	 * Asked once. The style is set anew rather than its sources pointed
	 * elsewhere: MapLibre 6 never asks again for a tile that failed when its
	 * source's tiles change (VectorTileSource.loadTile waits on a load that is
	 * not running), so the map would stay blank where it stood. A new style
	 * also takes extras that came or went. The hike is drawn into it again;
	 * its pins and the dot are not the style's, and stay.
	 */
	async #readManifestAgain(): Promise<void> {
		if (this.#hasReadManifestAgain) return;
		this.#hasReadManifestAgain = true;
		const fresh = await readArchives();
		if (this.#destroyed || JSON.stringify(fresh) === JSON.stringify(this.#archives)) return;
		this.#archives = fresh;
		if (this.#mode !== 'carto') this.#replaceStyle();
	}
}
