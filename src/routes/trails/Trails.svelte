<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { untrack, onDestroy, tick } from 'svelte';
	import { goto, afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { MAP_FOCUS_ID } from '#lib/map/map-surface.ts';
	import { useApp } from '#lib/app/app-context.ts';
	import { useCompanion } from '#lib/shell/companion.svelte.ts';
	import TrailRows from '#lib/trails/TrailRows.svelte';
	import TrailScreen from '#lib/trails/TrailScreen.svelte';
	import { placeMap, trailMap } from '#lib/trails/trail-map.ts';
	import { withinRadius } from '#lib/trails/trail-search.ts';
	import { nearbyFrame, readTrailAddress, trailFragment } from '#lib/trails/trail-address.ts';
	import { readList, listFragment } from '#lib/trails/list-link.ts';
	import ListHeader from '../ListHeader.svelte';
	import { rememberRow, rememberList, useEntry, useReturn } from './list-return.ts';

	import TrailPage from './TrailPage.svelte';
	import type { Place } from '#lib/trails/name-search.ts';
	import Find from '../Find.svelte';

	import { areaPhotos } from '#lib/places/photos/selection.ts';
	import PhotoStrip from '#lib/places/photos/PhotoStrip.svelte';

	const privacyId = $props.id();
	let asked = $state(false);
	const language = useLanguage();
	const t = $derived(language.text);
	let { front = false }: { front?: boolean } = $props();
	const path = untrack(() => (front ? resolve('/') : resolve('/trails')));
	const memory = useReturn();
	const visitKey = useEntry();
	const entry = untrack(() => page.state.listEntry ?? 0);

	async function navigate(fragment: string, id?: number): Promise<void> {
		fromLink = id !== undefined;
		restore = undefined;
		highlight = undefined;
		if (fragment === hash) {
			// Repeating a search deliberately replaces the panned camera.
			if (shared) {
				position = undefined;
				frame = { ...shared.area.bounds };
			}
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the checked search or relation to the resolved list
		await goto(path + fragment, {
			shallow: true,
			persistState: id !== undefined,
			state: id ? { trailId: id } : { listEntry: entry }
		});
	}
	const { scene, createTrailBrowser, createGallery, photoSearch, media } = useApp();
	const gallery = createGallery();
	function searchPhotos() {
		if (!media.saveData()) photoSearch.request(browser.fragment);
	}
	let hash = $derived((page.shallow?.url ?? page.url).hash);
	const prior = untrack(() => {
		const visit = visitKey.trails;
		return visit?.path === path && visit.hash === hash ? visit : undefined;
	});
	let place = $state.raw<Place | undefined>(prior?.place);
	const cached = prior && prior === memory.visit ? memory.browser : undefined;
	// An older visit may need to repeat its search. Keep only the active result.
	delete memory.browser;
	const browser = createTrailBrowser();
	if (cached) browser.resume(cached);
	const list = $derived(readList(hash));
	const shared = $derived(list?.shared);
	if (prior && !cached) {
		const link = untrack(() => shared);
		if (link) browser.restore(link.area, link.filters);
	}
	const detail = $derived(!list);
	const requested = $derived(!place && shared && photoSearch.requested(hash));
	$effect(() => {
		if (!requested || media.saveData()) return;
		const link = untrack(() => shared);
		if (link) untrack(() => void gallery.search(areaPhotos(link.area)));
		return () => gallery.clear();
	});
	const address = $derived(readTrailAddress(hash));
	// Keep a place the reader has already zoomed to. From the broad
	// opening map, begin with the walks around Haßloch.
	let fromLink = $state(untrack(() => detail));
	const initial = untrack(() => {
		if (address && !page.state.trailId) return nearbyFrame(address.coordinate);
		return !memory.library.ready && scene.area && withinRadius(scene.area)
			? null
			: { south: 49.22, north: 49.38, west: 8.21, east: 8.41 };
	});
	let frame = $state.raw(prior ? prior.frame : initial);
	let position = $state.raw(prior?.position);
	const bareView = prior?.bareView ?? {};
	rememberList(
		false,
		(launcher) => {
			const restoreControl = rememberRow(launcher);
			memory.visit = { path, hash, frame, position, bareView, place, launcher, restoreControl };
			memory.browser = browser;
			visitKey.trails = memory.visit;
		},
		() => !detail
	);
	let returning = $state(!!prior);
	afterNavigate(() => {
		if (!returning || !prior) return;
		returning = false;
		prior.restoreControl();
	});
	let returnToBare: (() => void) | undefined;
	let lastList = prior?.hash ?? '';
	let previousCamera: string | undefined;
	function write(): void {
		const fragment = front ? listFragment(browser.fragment, scene.area) : browser.fragment;
		if (!fragment || fragment === hash) return;
		lastList = fragment;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the search to the resolved list
		void goto(path + fragment, { shallow: true, replace: true, state: { listEntry: entry } });
	}
	$effect(() => {
		if (!detail && hash === lastList) return;
		place = undefined;
		if (detail) return;
		if (!lastList && !returnToBare) returnToBare = untrack(() => browser.remember());
		lastList = hash;
		previousCamera = undefined;
		const link = shared;
		position = list?.position;
		untrack(() => {
			restore = undefined;
			highlight = undefined;
			if (link) {
				frame = link.area.bounds;
				browser.restore(link.area, link.filters);
			} else {
				frame = initial;
				if (!position && returnToBare) returnToBare();
				else browser.begin();
			}
		});
	});
	// The route picker is gone by the time its detail closes. Return to
	// the map once the list has made its keyboard controls available again.
	let returnToMap = false;
	$effect(() => {
		if (detail) {
			returnToMap = page.state.fromMap === true;
			if (returnToMap) {
				restore = undefined;
				fromLink = false;
			}
		} else if (returnToMap && scene.area) {
			returnToMap = false;
			void tick().then(() => document.getElementById(MAP_FOCUS_ID)?.focus());
		}
	});
	let highlight = $state<number>();
	let restore = $state<() => boolean>();
	function open(id: number): void {
		const trail = browser.trails.find((t) => t.relationId === id);
		if (!trail || id === address?.relationId) return;
		restore = rememberRow('trail-' + String(id));
		highlight = undefined;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the relation's fragment to the resolved list
		void goto(path + trailFragment(trail), {
			shallow: true,
			// A reload can return to the search in the preceding history entry.
			replace: detail,
			persistState: true,
			state: { trailId: id }
		});
	}
	const companion = useCompanion();
	const comparing = $derived(!!address && browser.trails.length > 0);
	const listed = $derived(browser.trails.find((t) => t.relationId === address?.relationId));
	$effect(() => {
		if (!comparing || page.state.editingTrail) return;
		companion(results);
		return () => companion();
	});
	function back(): void {
		if (address && page.state.trailId === address.relationId) history.back();
		else {
			void goto(path, { shallow: true, replace: true, state: { listEntry: entry } });
		}
	}
	$effect(() => {
		if (detail || place) return;
		// On return the camera may still show the detail. Let syncScene
		// restore the list before choosing the first rectangle to search.
		const area = scene.area;
		let current = true;
		void tick().then(() => {
			if (!current || scene.area !== area) return;
			browser.settle(area);
			if (!front || !area) return;
			const camera = listFragment('', area);
			if (previousCamera !== undefined && previousCamera !== camera) write();
			previousCamera = camera;
		});
		return () => {
			current = false;
		};
	});
	const content = $derived(trailMap(browser.trails, highlight, frame, open));
	$effect(() => {
		if (!detail) {
			const map = place
				? placeMap(place)
				: gallery.withPins(t, { ...content, position, view: position ?? frame ?? bareView });
			scene.show({ ...map, visit: visitKey });
		}
	});
	onDestroy(() => {
		gallery.clear();
		browser.stop();
	});
</script>

<!-- A pasted fragment can change without replacing the last shallow URL. -->
<svelte:window
	onhashchange={({ newURL }) => {
		// A hash change received while leaving the list belongs to the new screen.
		if (newURL === window.location.href && window.location.pathname === path)
			hash = window.location.hash;
	}}
/>

{#snippet results()}
	{#if address}<TrailRows {browser} {open} current={address.relationId} />{/if}
{/snippet}

{#if detail}
	{#key hash}
		<TrailPage {comparing} {address} {listed} {frame} {back} />
	{/key}
{:else}
	<TrailScreen
		{searchPhotos}
		{browser}
		{write}
		{restore}
		{open}
		point={(id) => {
			highlight = id;
		}}
		previewing={!!place}
	>
		{#snippet photos()}<PhotoStrip {gallery} heading={t.areaPhotos} />{/snippet}
		{#snippet header()}<ListHeader>
				<Find
					{privacyId}
					bind:asked
					focus={fromLink && restore === undefined}
					search={prior?.launcher === 'search' && returning}
					bind:place
					{navigate}
				/>
			</ListHeader>
			{#if !asked}<p id={privacyId}>{t.searchPrivacy}</p>{/if}
		{/snippet}
	</TrailScreen>
{/if}

<style>
	p {
		font: var(--text-footnote);
		color: var(--secondary-label);
		overflow-wrap: anywhere;
	}
</style>
