import { page } from '$app/state';
import type { Place } from '#lib/trails/name-search.ts';
import { resolve } from '$app/paths';
import { createContext } from 'svelte';
import type { Bounds } from '#lib/general/geodesy.ts';
import type { MapPosition } from '#lib/map/map-surface.ts';
import type { TrailBrowser } from '#lib/trails/trail-browser.svelte.ts';

// One list can be left behind when going to a planner. Keep its exact
// camera key and completed answer in page memory, never in history.state.
interface Visit {
	path: string;
	hash: string;
	planner: string;
	place: Place | undefined;
	launcher: string;
	browser: TrailBrowser;
	frame: Bounds | null;
	position: MapPosition | undefined;
	bareView: object;
}
export const [useReturn, provideReturn] = createContext<{ visit?: Visit }>();

export function plannerBack(path: string) {
	return page.state.fromTrails || useReturn().visit?.planner === path
		? { label: 'Trails', onclick: () => history.back() }
		: { label: 'Trails', href: resolve('/') };
}
