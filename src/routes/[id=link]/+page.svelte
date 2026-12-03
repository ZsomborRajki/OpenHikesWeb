<!-- A shared hike, opened from its link: on the map, with its figures in the panel. -->
<script lang="ts">
	import { useApp } from '#lib/app/app-context.ts';
	import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
	import { hikeMapContent } from '#lib/hikes/hike-map-content.ts';
	import HikeScreen from '#lib/hikes/HikeScreen.svelte';
	import HikeStatusScreen from '#lib/hikes/HikeStatusScreen.svelte';
	import { shadedRuns } from '#lib/hikes/route-shading.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();

	const { viewer, scene, files, routeColoring } = useApp();

	const shown = $derived(viewer.state.status === 'shown' ? viewer.state.hike : null);
	// Measured once, for the map and the chart to draw alike.
	const shades = $derived(shown === null ? [] : shadedRuns(shown.route, routeColoring.chosen));

	$effect(() => {
		void viewer.open(params.id);
	});

	$effect(() => {
		scene.show(shown === null ? EMPTY_MAP_CONTENT : hikeMapContent(shown, shades));
	});
</script>

{#if viewer.state.status === 'shown'}
	{@const hike = viewer.state.hike}
	<HikeScreen
		{hike}
		coloring={routeColoring.chosen}
		{shades}
		onColor={(coloring) => routeColoring.choose(coloring)}
		onDownload={() => files.save(gpxFile(hike))}
		onScrub={(coordinate) => scene.highlightAt(coordinate)}
	/>
{:else}
	<HikeStatusScreen
		status={viewer.state.status === 'loading' ? 'loading' : viewer.state.problem}
		onRetry={() => void viewer.open(params.id)}
	/>
{/if}
