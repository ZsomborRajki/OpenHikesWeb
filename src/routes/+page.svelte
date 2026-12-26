<!-- The front page: what opens at openhikes.app, over a map of the Alps. -->
<script lang="ts">
	import { resolve } from '$app/paths';
	import { useApp } from '#lib/app/app-context.ts';
	import WelcomeScreen from '#lib/hikes/WelcomeScreen.svelte';
	import { OPENING_BOUNDS } from '#lib/map/framing.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
	import type { Place } from '#lib/trails/name-search.ts';
	import { placeMap } from '#lib/trails/trail-map.ts';
	import Find from './Find.svelte';

	let place = $state.raw<Place>();
	const { scene } = useApp();

	$effect(() => {
		scene.show(place ? placeMap(place) : { ...EMPTY_MAP_CONTENT, frame: OPENING_BOUNDS });
	});
</script>

<WelcomeScreen
	libraryHref={resolve('/hikes')}
	trailsHref={resolve('/trails')}
	makeHref={resolve('/make')}
	editHref={resolve('/edit')}
	previewing={!!place}
>
	{#snippet find()}<Find bind:place />{/snippet}
</WelcomeScreen>
