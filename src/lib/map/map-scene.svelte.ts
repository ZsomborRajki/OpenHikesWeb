//
// What the map should be showing, as a value any screen can set.
//
// Screens describe; they never touch the map. The screen on show hands over
// one `MapContent`, and `scene-sync.svelte.ts` carries it to the engine.
//
// The highlight is separate state for the reason the iOS app keeps
// `RouteHighlight` apart: it moves on every pointer event of a scrub, and
// nothing that reads the content should run again for it.
//

import type { Bounds, Coordinate } from '#lib/general/geodesy.ts';
import { EMPTY_MAP_CONTENT, type MapContent } from './map-content.ts';
import type { MarkedRoute } from './routes/route-square.ts';
import type { MapArea, MapCamera, RouteLayer } from './map-surface.ts';

interface Stretch {
	readonly bounds: Bounds;
	readonly startMeters: number;
	readonly endMeters: number;
}
type RouteSheet = { layer: RouteLayer | undefined } | { routes: MarkedRoute[]; at: Coordinate };
type MapAppearance = 'automatic' | 'light' | 'dark';
export class MapScene {
	#appearance = $state<MapAppearance>('automatic');
	get appearance() {
		return this.#appearance;
	}
	setAppearance(value: MapAppearance) {
		this.#appearance = value;
	}

	#camera = $state.raw<MapCamera>();
	get camera() {
		return this.#camera;
	}
	setCamera(camera: MapCamera | undefined) {
		this.#camera = camera;
	}

	#sheet = $state.raw<RouteSheet>();
	get routeSheet() {
		return this.#sheet;
	}
	showRoutes(sheet?: RouteSheet) {
		this.#sheet = sheet;
	}

	#area = $state.raw<MapArea>();
	get area(): MapArea | undefined {
		return this.#area;
	}
	settled(area: MapArea | undefined): void {
		this.#area = area;
	}

	#stretch = $state.raw<Stretch>();
	get stretch() {
		return this.#stretch;
	}
	selectStretch(stretch?: Stretch) {
		this.#stretch = stretch;
		this.#highlight = null;
	}

	#content = $state.raw<MapContent>(EMPTY_MAP_CONTENT);
	#highlight = $state.raw<Coordinate | null>(null);
	/** What the content shows, which no effect reads: only `show` compares it. */
	#subject: unknown = null;

	get content(): MapContent {
		return this.#content;
	}

	get highlight(): Coordinate | null {
		return this.#highlight;
	}

	/**
	 * Puts `content` on the map. A highlight is a place on what was there: it
	 * stays while the content shows the same `subject`, such as one hike whose
	 * line changed color, and goes with it. Content handed over without a
	 * subject is a subject of its own.
	 */
	show(content: MapContent, subject: unknown = content): void {
		if (subject !== this.#subject) this.selectStretch();
		this.#subject = subject;
		this.#content = content;
	}

	highlightAt(coordinate: Coordinate | null): void {
		this.#highlight = coordinate;
	}
}
