<script lang="ts">
	import { untrack, onDestroy, tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { useApp } from '#lib/app/app-context.ts';
	import TrailScreen from '#lib/trails/TrailScreen.svelte';
	import { trailMap } from '#lib/trails/trail-map.ts';
	import { withinRadius } from '#lib/trails/trail-search.ts';
	import { nearbyFrame, readTrailAddress, trailFragment } from '#lib/trails/trail-address.ts';
	import TrailPage from './TrailPage.svelte';

	const { scene, createTrailBrowser } = useApp();
	const browser = createTrailBrowser();
	const hash = $derived((page.shallow?.url ?? page.url).hash);
	const address = $derived(readTrailAddress(hash));
	// Keep a place the reader has already zoomed to. From the broad
	// opening map, begin with the walks around Haßloch.
	const fromLink = untrack(() => Boolean(hash));
	const frame = untrack(() => {
		if (address) return nearbyFrame(address);
		return scene.area && withinRadius(scene.area)
			? null
			: { south: 49.22, north: 49.38, west: 8.21, east: 8.41 };
	});
	let highlight = $state<number>();
	let restore = $state<number>();
	function open(id: number): void {
		const trail = browser.trails.find((t) => t.relationId === id);
		if (!trail || hash) return;
		restore = id;
		highlight = undefined;
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append the relation's fragment to the resolved list
		void goto(resolve('/trails') + trailFragment(trail), { shallow: true, state: { trailId: id } });
	}
	function back(): void {
		if (restore !== undefined && page.state.trailId === restore) history.back();
		else void goto(resolve('/trails'), { shallow: true, replace: true });
	}
	$effect(() => {
		if (hash) return;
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
	$effect(() => {
		if (!hash) scene.show(trailMap(browser.trails, highlight, frame, open));
	});
	onDestroy(() => {
		browser.stop();
	});
</script>

{#if hash}
	{#key hash}
		<TrailPage
			{address}
			listed={browser.trails.find((t) => t.relationId === address?.relationId)}
			{frame}
			{back}
		/>
	{/key}
{:else}
	<TrailScreen
		{browser}
		{restore}
		{fromLink}
		{open}
		home={resolve('/')}
		point={(id) => {
			highlight = id;
		}}
	/>
{/if}
