//
// The OpenHikes map in its light colors, drawn by MapLibre GL JS from the
// owner's own tile server, tiles.openhikes.app, and nothing else: the style
// is `style/openhikes-style.ts`, the text is set in the browser's fonts, and
// the icons are this site's own.
//
// The hike is a GeoJSON line over the roads and under the names, as the iOS
// app draws a route, and the stretches it is shaded in are drawn over it, in
// pieces of one color each (`shade-blends.ts`). Its pins and the scrub's dot
// are DOM markers: each has a role and a name, as on the sketch map, and the
// dot moves by `setLngLat`, with nothing reactive in between.
//

import {
	AJAXError,
	AttributionControl,
	LngLatBounds,
	Map as MapLibreMap,
	Marker,
	setWorkerUrl,
	type GeoJSONSource,
	type StyleSpecification
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import { withBreathingRoom } from '../framing.ts';
import {
	NO_INSETS,
	type Insets,
	type MapLine,
	type MapMarker,
	type MapSurface
} from '../map-surface.ts';
import { shadePalette, shadePieces, type ShadePalette } from '../shade-blends.ts';
import { openHikesStyle, type TileArchives } from '../style/openhikes-style.ts';
import { pointIconIds } from '../style/point-layers.ts';
import { archivesIn, DEFAULT_ARCHIVES } from '../tile-manifest.ts';
import './maplibre-map-surface.css';

const TILE_SERVER = 'https://tiles.openhikes.app';
/** A phone's third pixel costs a third more tiles to draw, and nobody sees it on a map. */
const MAXIMUM_PIXEL_RATIO = 2;
/** The icons are drawn at twice their size, so they stay sharp at the highest pixel ratio. */
const ICON_PIXEL_RATIO = 2;
const HIKE_SOURCE = 'hike';
/** Room between a framed hike and whatever covers the map, in pixels. */
const FRAME_MARGIN = 16;
/** Past the archives' zoom 15 the map enlarges what it has; deeper than this shows nothing new. */
const MAXIMUM_ZOOM = 18;
const HIGHLIGHT_LABEL = 'Position on the hike';

/**
 * Starts the map in `container`, showing `opening`. Rejects when the browser
 * cannot draw it, which leaves `container` as it found it.
 */
export async function createMapLibreSurface(
	container: HTMLElement,
	opening: Bounds,
	language: string
): Promise<MapSurface> {
	setWorkerUrl(workerUrl);
	const [archives, icons] = await Promise.all([readArchives(), loadIcons()]);
	let map: MapLibreMap;
	try {
		map = new MapLibreMap({
			container,
			style: styleOf(archives, language),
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
	map.touchZoomRotate.disableRotation();
	// The top right is bare map in either layout; the bottom is under the sheet on a phone.
	map.addControl(new AttributionControl({ compact: true }), 'top-right');
	// Every icon is drawn to pixels before the map starts, and handed over the moment a tile asks for it.
	map.setMissingStyleImageResolver((id) => {
		const icon = icons.get(id);
		if (icon !== undefined && !map.hasImage(id)) {
			map.addImage(id, icon, { pixelRatio: ICON_PIXEL_RATIO });
		}
	});
	// Listening before the first tile is asked for, so an archive retired already is noticed at once.
	const surface = new MapLibreMapSurface(map, archives, language);
	// The style, not its tiles: `load` waits for the first tiles, and the hike is not to wait for them.
	await styleLoaded(map);
	addHikeLayers(map);
	return surface;
}

function styleOf(archives: TileArchives, language: string): StyleSpecification {
	return openHikesStyle({
		tileServer: TILE_SERVER,
		archives,
		language
	}) as unknown as StyleSpecification;
}

function styleLoaded(map: MapLibreMap): Promise<void> {
	return new Promise((resolve) => {
		if (map.isStyleLoaded() === true) resolve();
		else map.once('style.load', () => resolve());
	});
}

/** What a stroke of the hike's source is drawn with: a line's own has a casing, a piece of a stretch none. */
interface StrokeProperties {
	readonly color: string;
	readonly casing?: 'plain' | 'shaded';
}

interface StrokeFeature {
	readonly type: 'Feature';
	/** `order`: where it is drawn, bottom first. */
	readonly properties: StrokeProperties & { readonly order: number };
	readonly geometry: {
		readonly type: 'MultiLineString';
		readonly coordinates: [number, number][][];
	};
}

class MapLibreMapSurface implements MapSurface {
	readonly #map: MapLibreMap;
	readonly #dot: Marker;
	#markers: Marker[] = [];
	#insets: Insets = NO_INSETS;
	/** What was last framed, framed again when the panel changes what it covers. */
	#framed: Bounds | null = null;
	/** Whether the reader has moved the map since it was framed, which a new frame must not undo. */
	#readerMoved = false;
	/** The hike's line, kept to draw into a style set anew. */
	#lines: readonly MapLine[] = [];
	#archives: TileArchives;
	readonly #language: string;
	#hasReadManifestAgain = false;
	/** The scale's token colors, which a fade mixes, or `null` if the tokens cannot be read. */
	readonly #palette: ShadePalette | null;

	constructor(map: MapLibreMap, archives: TileArchives, language: string) {
		this.#map = map;
		this.#archives = archives;
		this.#language = language;
		this.#palette = shadePalette(tokenReader(map));
		this.#dot = new Marker({ element: pinElement('maplibre-dot', HIGHLIGHT_LABEL) });
		map.on('error', ({ error }) => {
			if (error instanceof AJAXError && error.status === 410) void this.#readManifestAgain();
		});
		// A move with an input event behind it is the reader's; the camera's own carry none.
		map.on('movestart', ({ originalEvent }) => {
			if (originalEvent !== undefined) this.#readerMoved = true;
		});
	}

	setLines(lines: readonly MapLine[]): void {
		this.#lines = lines;
		this.#drawLines();
	}

	#drawLines(): void {
		const palette = this.#palette;
		const features: StrokeFeature[] = [];
		const stroke = (pieces: MapLine['pieces'], properties: StrokeProperties) => {
			features.push({
				type: 'Feature',
				properties: { ...properties, order: features.length },
				geometry: { type: 'MultiLineString', coordinates: pieces.map((piece) => piece.map(lngLat)) }
			});
		};
		// Each line and then its stretches, so a later line is drawn over the whole of an earlier one.
		for (const line of this.#lines) {
			const shades = palette === null ? [] : shadePieces(line.stretches, palette);
			stroke(line.pieces, { color: line.color, casing: shades.length > 0 ? 'shaded' : 'plain' });
			for (const shade of shades) stroke([shade.coordinates], { color: shade.color });
		}
		// It settles once the worker has the lines; nothing waits for that.
		void this.#map.getSource<GeoJSONSource>(HIKE_SOURCE)?.setData({
			type: 'FeatureCollection',
			features
		});
	}

	setMarkers(markers: readonly MapMarker[]): void {
		for (const marker of this.#markers) marker.remove();
		this.#markers = markers.map((marker) =>
			new Marker({ element: pinElement(`maplibre-pin maplibre-pin-${marker.role}`, marker.label) })
				.setLngLat(lngLat(marker.coordinate))
				.addTo(this.#map)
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
		this.#insets = insets;
		if (this.#framed === null || this.#readerMoved) return;
		// The window may have changed size with the layout, before MapLibre has looked.
		this.#map.resize();
		this.#fit(this.#framed);
	}

	frame(bounds: Bounds): void {
		this.#framed = bounds;
		this.#readerMoved = false;
		this.#fit(bounds);
	}

	#fit(bounds: Bounds): void {
		const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.#map.fitBounds(lngLatBounds(withBreathingRoom(bounds)), {
			padding: framePadding(this.#coveredInsets(), this.#map.getContainer()),
			animate: !reduceMotion,
			maxZoom: MAXIMUM_ZOOM - 2
		});
	}

	destroy(): void {
		for (const marker of this.#markers) marker.remove();
		this.#dot.remove();
		this.#map.remove();
	}

	/**
	 * What covers the map: the panel, and the attribution across the top. It
	 * opens with the map, as OpenStreetMap asks of a phone's map, and folds
	 * away on the first drag; on a phone, open, it is two lines deep.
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
		if (JSON.stringify(fresh) === JSON.stringify(this.#archives)) return;
		this.#archives = fresh;
		this.#map.once('style.load', () => {
			addHikeLayers(this.#map);
			this.#drawLines();
		});
		this.#map.setStyle(styleOf(fresh, this.#language), { diff: false });
	}
}

/**
 * The hike's line and its casing, over the roads and under the first name,
 * in the design tokens the sketch map draws with: MapLibre paints, so it is
 * handed their values rather than their names. The line's color is the
 * hike's own, from its document. Over it, the pieces of the stretches it is
 * shaded in, in route order, and under a shaded line a dark casing.
 *
 * One source, drawn unsimplified: at MapLibre's default tolerance a piece of
 * a fade shorter than half a pixel is dropped from the tile, and the line's
 * own color shows through where it was.
 */
function addHikeLayers(map: MapLibreMap): void {
	map.addSource(HIKE_SOURCE, {
		type: 'geojson',
		tolerance: 0,
		data: { type: 'FeatureCollection', features: [] }
	});
	const token = tokenReader(map);
	const firstNames = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id;
	const layout = { 'line-cap': 'round', 'line-join': 'round' } as const;
	map.addLayer(
		{
			type: 'line',
			source: HIKE_SOURCE,
			id: 'hike-casing',
			// A line's own stroke, never a piece of its stretches.
			filter: ['has', 'casing'],
			layout,
			paint: {
				'line-color': [
					'match',
					['get', 'casing'],
					'shaded',
					token('--map-route-shaded-casing-color'),
					token('--map-route-casing-color')
				],
				'line-width': Number.parseFloat(token('--route-casing-width'))
			}
		},
		firstNames
	);
	map.addLayer(
		{
			type: 'line',
			source: HIKE_SOURCE,
			id: 'hike-line',
			// In the order handed over: a later piece over an earlier one, so a trail that doubles back draws its way back on top.
			layout: { ...layout, 'line-sort-key': ['get', 'order'] },
			paint: {
				'line-color': ['get', 'color'],
				'line-width': Number.parseFloat(token('--route-width'))
			}
		},
		firstNames
	);
}

/** Reads a design token's value off the map's container, where the page's tokens apply. */
function tokenReader(map: MapLibreMap): (name: string) => string {
	const tokens = getComputedStyle(map.getContainer());
	return (name) => tokens.getPropertyValue(name).trim();
}

/** The archives the server's manifest names, or the ones the site was built with if it cannot be read. */
async function readArchives(): Promise<TileArchives> {
	try {
		const response = await fetch(`${TILE_SERVER}/manifest.json`);
		return (response.ok ? archivesIn(await response.json()) : null) ?? DEFAULT_ARCHIVES;
	} catch {
		return DEFAULT_ARCHIVES;
	}
}

/** Every point icon, drawn to pixels once. One that fails to load is left out, and its points drawn without it. */
async function loadIcons(): Promise<ReadonlyMap<string, ImageData>> {
	const loaded = await Promise.all(
		pointIconIds().map(async (id) => {
			try {
				return [id, await iconPixels(`/map/icons/${id}.svg`)] as const;
			} catch {
				return null;
			}
		})
	);
	return new Map(loaded.filter((entry) => entry !== null));
}

async function iconPixels(url: string): Promise<ImageData> {
	const image = new Image();
	image.src = url;
	await image.decode();
	const canvas = document.createElement('canvas');
	canvas.width = image.naturalWidth * ICON_PIXEL_RATIO;
	canvas.height = image.naturalHeight * ICON_PIXEL_RATIO;
	const context = canvas.getContext('2d');
	if (context === null) throw new Error('No canvas to draw an icon on.');
	context.drawImage(image, 0, 0, canvas.width, canvas.height);
	return context.getImageData(0, 0, canvas.width, canvas.height);
}

/** The share of the map, across and down, that framing keeps clear whatever covers the rest. */
const CLEAR_SHARE = 0.25;

/**
 * What covers the map, and a margin, given up only so far as to leave a
 * quarter of the map to frame in: MapLibre refuses padding that leaves none.
 */
function framePadding(insets: Insets, container: HTMLElement): Insets {
	const [top, bottom] = shrunk(insets.top, insets.bottom, container.clientHeight);
	const [left, right] = shrunk(insets.left, insets.right, container.clientWidth);
	return { top, bottom, left, right };
}

function shrunk(start: number, end: number, size: number): [number, number] {
	const [first, second] = [start + FRAME_MARGIN, end + FRAME_MARGIN];
	const scale = Math.min(1, (size * (1 - CLEAR_SHARE)) / (first + second));
	return [first * scale, second * scale];
}

function pinElement(className: string, label: string): HTMLElement {
	const pin = document.createElement('div');
	pin.className = className;
	pin.setAttribute('role', 'img');
	pin.setAttribute('aria-label', label);
	return pin;
}

function lngLat({ latitude, longitude }: Coordinate): [number, number] {
	return [longitude, latitude];
}

function lngLatBounds({ south, west, north, east }: Bounds): LngLatBounds {
	return new LngLatBounds([west, south], [east, north]);
}
