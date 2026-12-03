//
// The composition root: where every port meets its adapter.
//
// This is the only module that names an adapter, which is what lets the rest
// of the app be tested against stand-ins, and it is the one place to look to
// see what the app is built from. The lint rules in `eslint.config.js` hold
// every other module to that.
//

import { BrowserFileSaver } from '#lib/general/adapters/browser-file-saver.ts';
import type { FileSaver } from '#lib/general/file-saver.ts';
import { HttpSharedHikeSource } from '#lib/hikes/adapters/http-shared-hike-source.ts';
import { HikeViewer } from '#lib/hikes/hike-viewer.svelte.ts';
import { RouteColoringChoice } from '#lib/hikes/route-coloring.svelte.ts';
import { OPENING_BOUNDS } from '#lib/map/framing.ts';
import { MapScene } from '#lib/map/map-scene.svelte.ts';
import type { MapSurfaceFactory } from '#lib/map/map-surface.ts';

export interface AppConfiguration {
	/** The OpenHikes map, or the sketch map the browser suites run on. */
	readonly mapEngine: 'maplibre' | 'sketch';
	/** The reader's language, "de-AT", for the names on the map. */
	readonly language: string;
}

/** Everything the screens are given to work with. */
export interface App {
	readonly viewer: HikeViewer;
	/** What a hike's line is colored by, chosen once for every hike the page shows. */
	readonly routeColoring: RouteColoringChoice;
	readonly scene: MapScene;
	readonly files: FileSaver;
	readonly createMapSurface: MapSurfaceFactory;
}

export function composeApp(configuration: AppConfiguration): App {
	return {
		viewer: new HikeViewer(new HttpSharedHikeSource((url) => fetch(url))),
		routeColoring: new RouteColoringChoice(),
		scene: new MapScene(),
		files: new BrowserFileSaver(),
		createMapSurface: mapSurfaceFactory(configuration)
	};
}

/**
 * The OpenHikes map, or the sketch map where the build asks for it or the
 * browser cannot draw the real one: a hike to scale on a blank sheet is
 * still the hike. Each is imported when the map starts, so a visitor
 * downloads only the one in use.
 */
function mapSurfaceFactory({ mapEngine, language }: AppConfiguration): MapSurfaceFactory {
	const sketch: MapSurfaceFactory = async (container) => {
		const { createSketchSurface } = await import('#lib/map/adapters/sketch-map-surface.ts');
		return createSketchSurface(container, OPENING_BOUNDS);
	};
	if (mapEngine === 'sketch') return sketch;
	const primaryLanguage = language.split('-')[0]?.toLowerCase() ?? 'en';
	return async (container) => {
		try {
			const { createMapLibreSurface } = await import('#lib/map/adapters/maplibre-map-surface.ts');
			return await createMapLibreSurface(container, OPENING_BOUNDS, primaryLanguage);
		} catch {
			return sketch(container);
		}
	};
}
