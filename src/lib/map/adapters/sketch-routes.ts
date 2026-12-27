import type { SquareSource } from '#lib/tiles/square-source.ts';
import type { Inflate } from '#lib/tiles/packed-bytes.ts';
import { readRouteSquare } from '../routes/route-square.ts';
import type { Coordinate } from '#lib/general/geodesy.ts';
import type { RoutePress } from '../map-surface.ts';
export interface SketchSource {
	squares: SquareSource;
	inflate: Inflate;
}
// Only the explicit sketch build reads the test server's stand-in for a
// MapLibre hit. The production fallback still draws on a blank sheet.
export class SketchRoutes {
	enabled = true;
	listener?: RoutePress;
	source: SketchSource;
	#asking?: AbortController;
	constructor(source: SketchSource) {
		this.source = source;
	}
	listen(listener: RoutePress) {
		this.listener = listener;
	}
	setEnabled(enabled: boolean) {
		this.enabled = enabled;
		this.#asking?.abort();
	}
	async press(at: Coordinate) {
		if (!this.enabled) return;
		this.#asking?.abort();
		this.#asking = new AbortController();
		const { signal } = this.#asking;
		const tile = {
			zoom: 11,
			x: Math.floor((at.longitude + 180) * 4),
			y: Math.floor((at.latitude + 90) * 4)
		};
		const answer = await this.source.squares.square('routes', tile, signal);
		if (answer.status !== 'found') return;
		const [way] = await readRouteSquare(answer.file, this.source.inflate).catch(() => []);
		if (way && !signal.aborted) this.listener?.(way.routes, at);
	}
}
