import type { Map as MapLibreMap } from 'maplibre-gl';
import { RELIEF_MIN_ZOOM, RELIEF_TILE_SIZE } from '#lib/tiles/relief-grid.ts';
import { GROUND } from './maplibre-local-tiles.ts';

// 3D is a camera option on either terrain style. The 2D layer owns
// attribution, shading and contour units. Both use the same local worker.
export class MapLibreGround {
	readonly #map: MapLibreMap;
	readonly #protocol: string;
	#active = false;
	#requested = false;
	#suspended: { pitch: number; bearing: number } | undefined;

	constructor(map: MapLibreMap, protocol: string, settled: () => void) {
		this.#map = map;
		this.#protocol = protocol;
		let changed = false;
		map.on('sourcedata', ({ sourceId, tile }) => {
			if (sourceId === GROUND && tile) changed = true;
		});
		map.on('idle', () => {
			if (!changed) return;
			changed = false;
			if (this.#active) settled();
		});
	}
	get active() {
		return this.#active;
	}
	choose(enabled: boolean, ready: boolean) {
		this.#requested = enabled;
		if (ready) this.restore();
	}
	restore() {
		if (this.#active === this.#requested) {
			if (!this.#requested && this.#suspended) {
				this.#map.jumpTo({ pitch: 0, bearing: 0 });
				this.#suspended = undefined;
			}
			return;
		}
		if (!this.#requested) {
			this.detach();
			return;
		}
		const map = this.#map;
		map.addSource(GROUND, {
			type: 'raster-dem',
			encoding: 'terrarium',
			tileSize: RELIEF_TILE_SIZE,
			minzoom: RELIEF_MIN_ZOOM,
			maxzoom: 14,
			tiles: [this.#protocol + '://ground/{z}/{x}/{y}']
		});
		map.setTerrain({ source: GROUND });
		map.dragRotate.enable();
		map.touchPitch.enable();
		map.touchZoomRotate.enableRotation();
		map.keyboard.enableRotation();
		this.#active = true;
		map.jumpTo(this.#suspended ?? { pitch: 45, bearing: 0 });
		this.#suspended = undefined;
	}
	// An archive change replaces the style but keeps the user's camera.
	suspend() {
		if (!this.#active) return;
		this.#suspended = { pitch: this.#map.getPitch(), bearing: this.#map.getBearing() };
		this.detach();
	}
	detach() {
		if (!this.#active) return;
		this.#active = false;
		const map = this.#map;
		map.setTerrain(null);
		map.removeSource(GROUND);
		map.dragRotate.disable();
		map.touchPitch.disable();
		map.touchZoomRotate.disableRotation();
		map.keyboard.disableRotation();
		if (!this.#suspended) map.jumpTo({ pitch: 0, bearing: 0 });
	}
}
