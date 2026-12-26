import { useLanguage } from '#lib/general/language.svelte.ts';
import { page } from '$app/state';
import { goto, beforeNavigate } from '$app/navigation';
import type { Place } from '#lib/trails/name-search.ts';
import { resolve } from '$app/paths';
import { createContext, untrack } from 'svelte';
import { readList } from '#lib/trails/list-link.ts';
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
	searched?: string;
	place: Place | undefined;
	launcher: string;
	restoreControl: () => void;
	frame: Bounds | null;
	position: MapPosition | undefined;
	bareView: object;
}
type Restore = (complete: boolean) => boolean;
interface LibraryVisit {
	launcher: string;
	restoreRow: Restore;
	restoreMap: Restore;
}
interface Entry {
	publishedLauncher?: string;
	query?: string;
	trails?: Visit;
	personal?: LibraryVisit;
	maker?: 'make-trail' | 'start-here';
}
interface Memory {
	next: number;
	visit?: Visit;
	browser?: TrailBrowser;
	entries: Map<number, Entry>;
	library: LibraryList;
	personal?: LibraryVisit;
}
const [useReturn, provide] = createContext<Memory>();
export { useReturn };

// Identical URLs can carry different previews and scroll positions. Keep
// only a sequence number in history and share one heavy result in memory.
export function provideReturn(library: LibraryList) {
	const memory: Memory = { library, entries: new Map(), next: page.state.listEntry ?? 0 };
	provide(memory);
	beforeNavigate((nav) => {
		const to = nav.to;
		if (nav.type !== 'link' || !to || nav.willUnload) return;
		const path = to.url.pathname;
		const inherited: Entry = {};
		if (path === resolve('/hikes')) {
			if (memory.personal) inherited.personal = { ...memory.personal };
		} else if (isTrails(path) && readList(to.url.hash)) {
			if (memory.visit) inherited.trails = memory.visit;
		} else return;
		nav.cancel();
		const listEntry = ++memory.next;
		memory.entries.set(listEntry, inherited);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- use the list link's resolved path and checked fragment
		void goto(to.url, { state: { listEntry } });
	});
}

export function useEntry() {
	const memory = useReturn();
	const number = untrack(() => page.state.listEntry ?? 0);
	const entry = memory.entries.get(number) ?? {};
	memory.entries.set(number, entry);
	return entry;
}

// A new tab follows a plain link. Only an in-page visit leaves a
// preceding list entry. Its private filter never goes in history.state.
export function rememberList(
	personal: boolean,
	remember: (id: string, url: URL) => void,
	active: () => boolean = () => true
) {
	const entry = useEntry();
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
			remember('list-switch', to.url);
		}
	});

	function launcher(url: URL, link: boolean) {
		const path = url.pathname;
		if (path.startsWith('/community/'))
			return entry.publishedLauncher ?? path.slice(path.lastIndexOf('/') + 1);
		if (path === resolve('/make')) {
			// A drawing changes its fragment. Forward still belongs to the original button.
			if (link) entry.maker = url.hash ? 'start-here' : 'make-trail';
			return entry.maker ?? 'make-trail';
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
		// A partly visible switch can be the original pointer target.
		const bounds = row.getBoundingClientRect();
		const viewport = panel.getBoundingClientRect();
		if (
			panel.contains(row) &&
			(id !== 'list-switch' || bounds.bottom <= viewport.top || bounds.top >= viewport.bottom)
		)
			row.scrollIntoView({ block: 'nearest' });
		return document.activeElement === row;
	};
}

export function listBack(personal = false, preview = false) {
	// Forward reopens the same detail after the original list has unmounted.
	// The entry carries only the origin, never the address or a private filter.
	if (personal && page.state.fromLibrary && page.state.fromMap) {
		const personalVisit = useEntry().personal;
		if (personalVisit) {
			personalVisit.launcher = MAP_FOCUS_ID;
			personalVisit.restoreRow = personalVisit.restoreMap;
		}
	}
	const language = useLanguage();
	const returning = page.state.fromLibrary === true || page.state.fromTrails === true;
	const library = returning ? page.state.fromLibrary : personal;
	return {
		get label() {
			return library ? language.text.myHikes : language.text.trails;
		},
		...(returning
			? { onclick: () => history.back() }
			: { href: library ? resolve('/hikes') : trailPath(true, preview) })
	};
}
