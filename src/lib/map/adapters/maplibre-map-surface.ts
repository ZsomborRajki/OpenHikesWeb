//
// The OpenHikes map in its light colors, drawn by MapLibre GL JS from the
// owner's own tile server, tiles.openhikes.app, and nothing else: the style
// is `style/openhikes-style.ts`, the text is set in the browser's fonts, and
// the icons are this site's own.
//
// The hike is a GeoJSON line over the roads and under the names, as the iOS
// app draws a route. Its pins and the scrub's dot are DOM markers: each has a
// role and a name, as on the sketch map, and the dot moves by `setLngLat`,
// with nothing reactive in between.
//

import {
	AJAXError,
	AttributionControl,
	LngLatBounds,
	Map as MapLibreMap,
	Marker,
	setWorkerUrl,
	type GeoJSONSource,
	type StyleSpecification,
	type VectorTileSource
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
			style: openHikesStyle({
				tileServer: TILE_SERVER,
				archives,
				language
			}) as unknown as StyleSpecification,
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
	await new Promise((resolve) => map.once('load', resolve));
	return new MapLibreMapSurface(map, archives);
}

class MapLibreMapSurface implements MapSurface {
	readonly #map: MapLibreMap;
	readonly #dot: Marker;
	#markers: Marker[] = [];
	#insets: Insets = NO_INSETS;
	#archives: TileArchives;
	#hasReadManifestAgain = false;

	constructor(map: MapLibreMap, archives: TileArchives) {
		this.#map = map;
		this.#archives = archives;
		this.#dot = new Marker({ element: pinElement('maplibre-dot', HIGHLIGHT_LABEL) });
		addHikeLayers(map);
		map.on('error', ({ error }) => {
			if (error instanceof AJAXError && error.status === 410) void this.#readManifestAgain();
		});
	}

	setLines(lines: readonly MapLine[]): void {
		// Settles once the worker has the line; nothing waits for that.
		void this.#map.getSource<GeoJSONSource>(HIKE_SOURCE)?.setData({
			type: 'FeatureCollection',
			features: lines.map((line) => ({
				type: 'Feature',
				properties: { color: line.color },
				geometry: {
					type: 'MultiLineString',
					coordinates: line.pieces.map((piece) =>
						piece.map(({ latitude, longitude }) => [longitude, latitude])
					)
				}
			}))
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

	setInsets(insets: Insets): void {
		this.#insets = insets;
	}

	frame(bounds: Bounds): void {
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

	/** An archive the server has retired: the manifest names its successor. Asked once. */
	async #readManifestAgain(): Promise<void> {
		if (this.#hasReadManifestAgain) return;
		this.#hasReadManifestAgain = true;
		const archives = await readArchives();
		for (const source of ['basemap', 'extras'] as const) {
			if (archives[source] === this.#archives[source]) continue;
			this.#map
				.getSource<VectorTileSource>(source)
				?.setTiles([`${TILE_SERVER}/${archives[source]}/{z}/{x}/{y}.mvt`]);
		}
		this.#archives = archives;
	}
}

/** The hike's line and its casing, over the roads and under the first name. */
function addHikeLayers(map: MapLibreMap): void {
	map.addSource(HIKE_SOURCE, {
		type: 'geojson',
		data: { type: 'FeatureCollection', features: [] }
	});
	const firstNames = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id;
	const line = {
		type: 'line',
		source: HIKE_SOURCE,
		layout: { 'line-cap': 'round', 'line-join': 'round' }
	} as const;
	map.addLayer(
		{ ...line, id: 'hike-casing', paint: { 'line-color': '#FFFFFF', 'line-width': 8 } },
		firstNames
	);
	map.addLayer(
		{ ...line, id: 'hike-line', paint: { 'line-color': ['get', 'color'], 'line-width': 5 } },
		firstNames
	);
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
