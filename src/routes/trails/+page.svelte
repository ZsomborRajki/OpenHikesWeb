<script lang="ts">
	import { untrack, onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { useApp } from '#lib/app/app-context.ts';
	import TrailScreen from '#lib/trails/TrailScreen.svelte';
	import { trailMap } from '#lib/trails/trail-map.ts';
	import { trailSearch } from '#lib/trails/trail-search.ts';

	const { scene, createTrailBrowser } = useApp();
	const browser = createTrailBrowser();
	// Keep a place the reader has already zoomed to. From the broad
	// opening map, begin with the walks around Haßloch.
	const frame = untrack(() =>
		scene.area && trailSearch(scene.area)
			? null
			: { south: 49.22, north: 49.38, west: 8.21, east: 8.41 }
	);
	let highlight = $state<number>();
	const selected = $derived(browser.trails.find((t) => t.relationId === page.state.trailId));
	function open(id: number): void {
		if (!selected) void goto(resolve('/trails'), { shallow: true, state: { trailId: id } });
	}
	$effect(() => {
		const area = scene.area;
		if (area)
			untrack(() => {
				browser.settle(area);
			});
	});
	$effect(() => {
		scene.show(
			trailMap(
				selected ? [selected] : browser.trails,
				selected?.relationId ?? highlight,
				frame,
				selected ? null : open
			)
		);
	});
	onDestroy(() => {
		browser.stop();
	});
</script>

<TrailScreen
	{browser}
	{selected}
	{open}
	back={() => history.back()}
	home={resolve('/')}
	point={(id) => {
		highlight = id;
	}}
/>
