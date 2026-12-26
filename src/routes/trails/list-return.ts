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

// A drawing's fragment changes as stops are added or removed. Forward
// reopens the same planner, so keep the button from the original link.
export function plannerLauncher(target: URL, previous?: Visit) {
	if (previous?.planner === target.pathname) return previous.launcher;
	if (target.pathname === resolve('/edit')) return 'import-gpx';
	return target.hash ? 'start-here' : 'make-trail';
}

export function rememberRow(id: number) {
	const panel = document.getElementById('screen-panel');
	const top = panel?.scrollTop ?? 0;
	return () => {
		const row = document.getElementById('trail-' + String(id));
		if (!row || !panel) return;
		row.focus({ preventScroll: true });
		panel.scrollTop = top;
		// Resizing or choosing a different trail in the comparison column
		// can put the focused row outside the original viewport.
		row.scrollIntoView({ block: 'nearest' });
	};
}
