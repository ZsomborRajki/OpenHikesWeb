<!-- A shared hike, opened from its link: on the map, with its figures in the panel. -->
<script lang="ts">
	import { useApp } from '#lib/app/app-context.ts';
	import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
	import { hikeMapContent } from '#lib/hikes/hike-map-content.ts';
	import HikeScreen from '#lib/hikes/HikeScreen.svelte';
	import HikeStatusScreen from '#lib/hikes/HikeStatusScreen.svelte';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();

	const { viewer, scene, files } = useApp();

	$effect(() => {
		void viewer.open(params.id);
	});

	$effect(() => {
		const { state } = viewer;
		scene.show(state.status === 'shown' ? hikeMapContent(state.hike) : EMPTY_MAP_CONTENT);
	});
</script>

{#if viewer.state.status === 'shown'}
	{@const hike = viewer.state.hike}
	<HikeScreen
		{hike}
		onDownload={() => files.save(gpxFile(hike))}
		onScrub={(coordinate) => scene.highlightAt(coordinate)}
	/>
{:else}
	<HikeStatusScreen
		status={viewer.state.status === 'loading' ? 'loading' : viewer.state.problem}
		onRetry={() => void viewer.open(params.id)}
	/>
{/if}
