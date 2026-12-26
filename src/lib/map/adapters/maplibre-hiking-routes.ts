import type { LayerSpecification, Map as MapLibreMap } from 'maplibre-gl';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { ScreenPoint } from '../line-hit.ts';
import { ROUTES, routeLayers, signLayer } from '../style/hiking-routes.ts';
import type { MarkedRoute } from '../routes/route-square.ts';
import { LocalTiles } from './maplibre-local-tiles.ts';
import type { RouteLayer, RoutePress } from '../map-surface.ts';

function layersFor(dark: boolean) {
	return [...routeLayers(dark), signLayer] as unknown as LayerSpecification[];
}

export class MapLibreHikingRoutes implements RouteLayer {
	readonly #map: MapLibreMap;
	readonly #changed: () => void;
	readonly #tiles: LocalTiles;
	#layers = layersFor(false);
	#enabled = true;
	#listener?: RoutePress;
	#ready = false;

	constructor(map: MapLibreMap, start: () => Worker, changed: () => void) {
		this.#changed = changed;
		this.#map = map;
		this.#tiles = new LocalTiles(start);
		this.#tiles.attach(map, ROUTES);
	}

	get enabled() {
		return this.#enabled;
	}
	listen(listener: RoutePress) {
		this.#listener = listener;
	}

	setEnabled(enabled: boolean) {
		this.#enabled = enabled;
		this.#changed();
		if (!this.#ready) return;
		if (this.#map.getSource(ROUTES)) {
			for (const { id } of this.#layers) this.#map.removeLayer(id);
			this.#map.removeSource(ROUTES);
		}
		this.#installTiles();
	}

	install(dark: boolean) {
		this.#layers = layersFor(dark);
		this.#ready = true;
		this.#installTiles();
	}

	// A dark map needs casings behind the same strokes. Keep the source
	// and its loaded tiles when changing the stack of layers.
	repaint(dark: boolean) {
		if (!this.#enabled) {
			this.#layers = layersFor(dark);
			return;
		}
		for (const { id } of this.#layers) this.#map.removeLayer(id);
		this.#layers = layersFor(dark);
		for (const layer of this.#layers) this.#map.addLayer(layer, 'hike-alternative');
	}

	#installTiles() {
		this.#tiles.setEnabled(this.#enabled);
		if (!this.#enabled) return;
		this.#map.addSource(ROUTES, {
			type: 'vector',
			tiles: [this.#tiles.protocol + '://tiles/{z}/{x}/{y}'],
			minzoom: 6,
			maxzoom: 16
		});
		for (const layer of this.#layers) this.#map.addLayer(layer, 'hike-alternative');
	}

	changingStyle() {
		this.#ready = false;
	}

	destroy() {
		this.#tiles.destroy();
	}

	press({ x, y }: ScreenPoint, at: Coordinate) {
		if (!this.#enabled || !this.#ready) return;
		const features = this.#map.queryRenderedFeatures(
			[
				[x - 7, y - 7],
				[x + 7, y + 7]
			],
			{ layers: this.#layers.map((layer) => layer.id) }
		);
		const routes = new Map<number, MarkedRoute>();
		const groups = new Set(features.map((feature) => feature.properties.members as string));
		for (const members of groups) {
			for (const route of JSON.parse(members) as MarkedRoute[]) routes.set(route.id, route);
		}
		if (routes.size) {
			this.#map.getCanvas().focus({ preventScroll: true });
			this.#listener?.([...routes.values()], at);
		}
	}
}
