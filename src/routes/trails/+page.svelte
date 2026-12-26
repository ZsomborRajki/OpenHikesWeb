<script lang="ts">
	import { untrack, onDestroy, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { useApp } from '#lib/app/app-context.ts';
	import { useCompanion } from '#lib/shell/companion.svelte.ts';
	import TrailRows from '#lib/trails/TrailRows.svelte';
	import TrailScreen from '#lib/trails/TrailScreen.svelte';
	import { placeMap, trailMap } from '#lib/trails/trail-map.ts';
	import { withinRadius } from '#lib/trails/trail-search.ts';
	import { nearbyFrame, readTrailAddress, trailFragment } from '#lib/trails/trail-address.ts';
	import { readSearch } from '#lib/trails/trail-search-link.ts';
	import { ALL_TRAILS } from '#lib/trails/trail-filters.ts';
	import TrailPage from './TrailPage.svelte';
	import type { Place } from '#lib/trails/name-search.ts';
	import Find from '../Find.svelte';

	import { areaPhotos } from '#lib/places/photos/selection.ts';
	import PhotoStrip from '#lib/places/photos/PhotoStrip.svelte';
	let place = $state.raw<Place>();
	async function navigate(fragment: string, id?: number): Promise<void> {
		restore = undefined;
		highlight = undefined;
		if (fragment === hash) {
			// Repeating a search deliberately replaces the panned camera.
			if (shared) frame = { ...shared.area.bounds };
			return;
		}
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the checked search or relation to the resolved list
		await goto(resolve('/trails') + fragment, {
			shallow: true,
			persistState: id !== undefined && Boolean(shared),
			state: id ? { trailId: id } : {}
		});
	}
	const { scene, createTrailBrowser, createGallery, photoSearch, media } = useApp();
	const gallery = createGallery();
	function searchPhotos() {
		if (!media.saveData()) photoSearch.request(browser.fragment);
	}
	const browser = createTrailBrowser();
	let hash = $derived((page.shallow?.url ?? page.url).hash);
	const shared = $derived(readSearch(hash));
	const detail = $derived(Boolean(hash) && !shared);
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
	const fromLink = untrack(() => detail);
	const initial = untrack(() => {
		if (address) return nearbyFrame(address.coordinate);
		return scene.area && withinRadius(scene.area)
			? null
			: { south: 49.22, north: 49.38, west: 8.21, east: 8.41 };
	});
	let frame = $state.raw(initial);
	const bareView = {};
	let returnToBare: (() => void) | undefined;
	let lastList = '';
	function write(): void {
		const fragment = browser.fragment;
		if (!fragment || fragment === hash) return;
		lastList = fragment;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the search to the resolved list
		void goto(resolve('/trails') + fragment, { shallow: true, replace: true });
	}
	$effect(() => {
		place = undefined;
		if (detail || hash === lastList) return;
		if (!lastList && !returnToBare) returnToBare = untrack(() => browser.remember());
		lastList = hash;
		const link = shared;
		untrack(() => {
			restore = undefined;
			highlight = undefined;
			if (link) {
				frame = link.area.bounds;
				browser.restore(link.area, link.filters);
			} else {
				frame = initial;
				if (returnToBare) returnToBare();
				else browser.choose(ALL_TRAILS);
			}
		});
	});
	let highlight = $state<number>();
	let restore = $state<number>();
	function open(id: number): void {
		const trail = browser.trails.find((t) => t.relationId === id);
		if (!trail || id === address?.relationId) return;
		restore = id;
		highlight = undefined;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the relation's fragment to the resolved list
		void goto(resolve('/trails') + trailFragment(trail), {
			shallow: true,
			// A reload can return to the search in the preceding history entry.
			replace: detail,
			persistState: Boolean(shared) || (detail && !!lastList),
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
		else void goto(resolve('/trails'), { shallow: true, replace: true });
	}
	$effect(() => {
		if (detail || place) return;
		// On return the camera may still show the detail. Let syncScene
		// restore the list before choosing the first rectangle to search.
		const area = scene.area;
		let current = true;
		void tick().then(() => {
			if (current && scene.area === area) browser.settle(area);
		});
		return () => {
			current = false;
		};
	});
	const content = $derived(trailMap(browser.trails, highlight, frame, open));
	$effect(() => {
		if (!detail) {
			scene.show(
				place ? placeMap(place) : gallery.withPins({ ...content, view: frame ?? bareView })
			);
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
		// Back can deliver its event after the next shallow navigation.
		if (newURL === window.location.href) hash = window.location.hash;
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
		{fromLink}
		{open}
		home={resolve('/')}
		point={(id) => {
			highlight = id;
		}}
		previewing={!!place}
	>
		{#snippet photos()}<PhotoStrip {gallery} heading="Photos in This Area" />{/snippet}
		{#snippet find()}<Find bind:place {navigate} />{/snippet}
	</TrailScreen>
{/if}
