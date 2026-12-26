import {
	addProtocol,
	removeProtocol,
	type LayerSpecification,
	type Map as MapLibreMap
} from 'maplibre-gl';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { ScreenPoint } from '../line-hit.ts';
import { ROUTES, routeLayers, signLayer } from '../style/hiking-routes.ts';
import type { MarkedRoute } from '../routes/route-square.ts';
import type { RouteReply } from '../routes/route-messages.ts';
import type { RouteLayer, RoutePress } from '../map-surface.ts';

const layers = [...routeLayers, signLayer] as unknown as LayerSpecification[];
const ids = layers.map((layer) => layer.id);

let serial = 0;

// MapLibre schedules the tiles, cancels those panned past and retains the
// rendered ones. A failed square leaves the rest of the tile usable. On
// the next settle, refresh just tiles that lacked part of their data.
export class MapLibreHikingRoutes implements RouteLayer {
	readonly #map: MapLibreMap;
	readonly #changed: () => void;
	readonly #start: () => Worker;
	readonly #protocol = 'openhikes' + String(++serial);
	readonly #pending = new Map<number, (reply: RouteReply) => void>();
	readonly #failed = new Map<string, { z: number; x: number; y: number }>();
	#worker: Worker | undefined;
	#serial = 0;
	#archive?: string;
	#enabled = true;
	#listener?: RoutePress;
	#ready = false;

	constructor(map: MapLibreMap, start: () => Worker, changed: () => void) {
		this.#changed = changed;
		this.#map = map;
		this.#start = start;
		addProtocol(this.#protocol, async ({ url }, { signal }) => {
			const [z = 0, x = 0, y = 0] = new URL(url).pathname.slice(1).split('/').map(Number);
			const reply = await this.#ask({ z, x, y }, signal);
			if (!signal.aborted && this.#enabled) {
				if (reply.partial) this.#failed.set(url, { z, x, y });
				else this.#failed.delete(url);
				if (reply.archive) {
					const changed = this.#archive && this.#archive !== reply.archive;
					this.#archive = reply.archive;
					if (changed) this.#reset();
				}
			}
			return { data: reply.data?.slice().buffer ?? new ArrayBuffer(0) };
		});
		map.on('moveend', () => {
			if (this.#ready && this.#enabled && this.#failed.size) {
				if (this.#failed.size > 128) this.#reset();
				else map.refreshTiles(ROUTES, [...this.#failed.values()]);
			}
		});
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
		if (this.#ready) this.#reset();
		if (!enabled) this.#stop();
	}

	#reset() {
		if (this.#map.getSource(ROUTES)) {
			for (const id of ids) this.#map.removeLayer(id);
			this.#map.removeSource(ROUTES);
		}
		this.#failed.clear();
		this.install();
	}

	install() {
		this.#ready = true;
		if (!this.#enabled) return;
		this.#map.addSource(ROUTES, {
			type: 'vector',
			tiles: [this.#protocol + '://tiles/{z}/{x}/{y}'],
			minzoom: 6,
			maxzoom: 16
		});
		for (const layer of layers) this.#map.addLayer(layer, 'hike-alternative');
	}

	changingStyle() {
		this.#ready = false;
		this.#stop();
	}

	destroy() {
		this.changingStyle();
		removeProtocol(this.#protocol);
	}

	#stop() {
		this.#worker?.terminate();
		this.#worker = undefined;
		for (const [id, finish] of this.#pending) finish({ id, partial: true });
		this.#failed.clear();
	}

	#ask(tile: { z: number; x: number; y: number }, signal: AbortSignal): Promise<RouteReply> {
		const id = ++this.#serial;
		if (!this.#enabled || !this.#ready || signal.aborted)
			return Promise.resolve({ id, partial: true });
		if (!this.#worker) {
			this.#worker = this.#start();
			this.#worker.onmessage = ({ data }: MessageEvent<RouteReply>) =>
				this.#pending.get(data.id)?.(data);
			this.#worker.onerror = () => this.#stop();
		}
		const worker = this.#worker;
		return new Promise((resolve) => {
			const cancel = () => {
				worker.postMessage({ id });
				finish({ id, partial: true });
			};
			const finish = (answer: RouteReply) => {
				signal.removeEventListener('abort', cancel);
				this.#pending.delete(id);
				resolve(answer);
			};
			this.#pending.set(id, finish);
			signal.addEventListener('abort', cancel, { once: true });
			worker.postMessage({ id, tile: { zoom: tile.z, x: tile.x, y: tile.y } });
		});
	}

	press({ x, y }: ScreenPoint, at: Coordinate) {
		if (!this.#enabled || !this.#ready) return;
		const features = this.#map.queryRenderedFeatures(
			[
				[x - 7, y - 7],
				[x + 7, y + 7]
			],
			{ layers: ids }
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
