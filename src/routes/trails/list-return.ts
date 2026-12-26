import { page } from '$app/state';
import { goto, beforeNavigate } from '$app/navigation';
import type { Place } from '#lib/trails/name-search.ts';
import { resolve } from '$app/paths';
import { createContext } from 'svelte';
import type { Bounds } from '#lib/general/geodesy.ts';
import type { MapPosition } from '#lib/map/map-surface.ts';
import { MAP_FOCUS_ID } from '#lib/map/map-surface.ts';
import type { TrailBrowser } from '#lib/trails/trail-browser.svelte.ts';
import type { LibraryList } from '#lib/library/library-list.svelte.ts';

export function trailPath(front: boolean, preview: boolean) {
	return (front ? resolve('/') : resolve('/trails')) + (preview ? '?community' : '');
}
interface Visit {
	path: string;
	hash: string;
	listHash?: string;
	place: Place | undefined;
	launcher: string;
	restoreControl: () => void;
	frame: Bounds | null;
	position: MapPosition | undefined;
	bareView: object;
}
export const [useReturn, provideReturn] = createContext<{
	visit?: Visit;
	browser?: TrailBrowser;
	entries: Map<number, Visit>;
	nextEntry: number;
	library: LibraryList;
	launcher?: string;
	query?: string;
	publishedLauncher?: string;
	maker: 'make-trail' | 'start-here';
	restoreRow?: (complete: boolean) => boolean;
	restoreMap?: (complete: boolean) => boolean;
}>();

// A new tab follows a plain link. Only an in-page visit leaves a
// preceding list entry. Its private filter never goes in history.state.
export function rememberList(
	personal: boolean,
	remember: (id: string, url: URL) => void,
	active: () => boolean = () => true
) {
	const memory = useReturn();
	beforeNavigate((nav) => {
		const to = nav.to;
		if (!active() || !to || nav.willUnload) return;
		const id = launcher(to.url, nav.type === 'link');
		if (id) {
			if (nav.type === 'link') {
				nav.cancel();
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- preserve the resolved destination, including any drawing
				void goto(to.url, {
					state: personal ? { fromLibrary: true } : { fromTrails: true },
					persistState: true
				});
			}
			remember(id, to.url);
		} else if (to.url.pathname !== page.url.pathname) {
			if (personal && nav.type === 'link' && isTrails(to.url.pathname)) {
				// Separate visits can have identical URLs and different private previews.
				// Put only the sequence number in history. Keep one search result in memory.
				nav.cancel();
				const listEntry = ++memory.nextEntry;
				if (memory.visit) memory.entries.set(listEntry, memory.visit);
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- the list link already has its resolved path and fragment
				void goto(to.url, { state: { listEntry } });
				return;
			}
			remember('list-switch', to.url);
		}
	});

	function launcher(url: URL, link: boolean) {
		const path = url.pathname;
		if (path.startsWith('/community/'))
			return memory.publishedLauncher ?? path.slice(path.lastIndexOf('/') + 1);
		if (path === resolve('/make')) {
			// A drawing changes its fragment. Forward still belongs to the original button.
			if (link) memory.maker = url.hash ? 'start-here' : 'make-trail';
			return memory.maker;
		}
		if (path === resolve('/edit')) return 'import-gpx';
		if (!path.startsWith(resolve('/hikes') + '/')) return undefined;
		return personal ? 'saved-' + path.slice(path.lastIndexOf('/') + 1) : 'search';
	}
}

function isTrails(path: string) {
	return path === resolve('/') || path === resolve('/trails');
}

// The last mounted batch may not yet be tall enough to reach the old offset.
// With a resized panel or a reordered list the focused row takes precedence.
export function rememberRow(id: string) {
	const panel = document.getElementById('screen-panel');
	const top = panel?.scrollTop ?? 0;
	return (complete = true) => {
		const row =
			document.getElementById(id) ??
			(id === 'start-here' ? document.getElementById('make-trail') : null);
		if (!row || !panel) return complete;
		if (!complete && panel.scrollHeight - panel.clientHeight < top) return false;
		row.focus({ preventScroll: true });
		panel.scrollTop = top;
		if (panel.contains(row)) row.scrollIntoView({ block: 'nearest' });
		return true;
	};
}

export function listBack(personal = false, preview = false) {
	// Forward reopens the same detail after the original list has unmounted.
	// The entry carries only the origin, never the address or a private filter.
	if (personal && page.state.fromLibrary && page.state.fromMap) {
		const memory = useReturn();
		memory.launcher = MAP_FOCUS_ID;
		if (memory.restoreMap) memory.restoreRow = memory.restoreMap;
		else delete memory.restoreRow;
	}
	if (page.state.fromLibrary || page.state.fromTrails)
		return { label: page.state.fromLibrary ? 'My Hikes' : 'Trails', onclick: () => history.back() };
	return personal
		? { label: 'My Hikes', href: resolve('/hikes') }
		: { label: 'Trails', href: trailPath(true, preview) };
}
