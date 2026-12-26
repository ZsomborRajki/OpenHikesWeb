<!-- A shared hike, opened from its link: on the map, with its figures in the panel. -->
<script lang="ts">
	import SavedLink from './SavedLink.svelte';
	import SaveHike from '../SaveHike.svelte';
	import { shared } from '#lib/library/new-hike.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { resolve } from '$app/paths';
	import PlaceSection from '#lib/places/PlaceSection.svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
	import { hikeMapContent } from '#lib/hikes/hike-map-content.ts';
	import HikeScreen from '#lib/hikes/HikeScreen.svelte';
	import HikeStatusScreen from '#lib/hikes/HikeStatusScreen.svelte';
	import { shadedRuns } from '#lib/hikes/route-shading.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
	import type { PageProps } from './$types';

	const language = useLanguage();
	const t = $derived(language.text);

	let { params }: PageProps = $props();

	const { media, createPlaces, createViewer, trail, scene, files, routeColoring, readWeather } =
		useApp();
	const viewer = createViewer();

	const shown = $derived(viewer.state.status === 'shown' ? viewer.state.hike : null);
	const browser = $derived(createPlaces(shown?.places.length ?? 0));
	$effect(() => {
		const active = browser;
		return () => active.stop();
	});
	const analysis = $derived(
		trail.measurement.status === 'measured' ? trail.measurement.analysis : null
	);
	// Measured once, for the map and the chart to draw alike. Only Difficulty
	// reads the trail, so its arrival redraws no other coloring.
	const shades = $derived.by(() => {
		if (shown === null) return [];
		const coloring = routeColoring.chosen;
		return shadedRuns(shown.route, coloring, coloring === 'difficulty' ? analysis : null);
	});

	$effect(() => {
		void viewer.open(params.id);
		return () => viewer.leave();
	});

	// What OpenStreetMap says of the hike, measured once each time one is shown.
	$effect(() => {
		if (shown !== null) void trail.measure(shown.route);
	});

	const base = $derived(shown === null ? EMPTY_MAP_CONTENT : hikeMapContent(t, shown, shades));
	// The hike is the subject: its line recolored keeps the place a scrub marks on it.
	$effect(() => {
		scene.show(shown === null ? EMPTY_MAP_CONTENT : browser.withPins(t, base), shown);
	});
</script>

<svelte:window
	onpagehide={() => viewer.leave()}
	onpageshow={(event) => {
		if (event.persisted) void viewer.open(params.id);
	}}
/>

{#if viewer.state.status === 'shown'}
	{@const hike = viewer.state.hike}
	<HikeScreen
		back={{ href: resolve('/'), label: t.trails }}
		{readWeather}
		{hike}
		coloring={routeColoring.chosen}
		{shades}
		trail={trail.measurement}
		editHref={resolve('/[id=link]/edit', { id: params.id })}
		onColor={(coloring) => routeColoring.choose(coloring)}
		onDownload={() => files.save(gpxFile({ ...hike, places: browser.waypoints(hike.places) }))}
		onScrub={(coordinate) => scene.highlightAt(coordinate)}
	>
		{#snippet saveCopy()}<SaveHike
				candidate={trail.measurement.status === 'measuring'
					? null
					: shared(params.id, { ...hike, places: browser.waypoints(hike.places) }, analysis)}
				waiting={trail.measurement.status === 'measuring' ? t.waitingTrail : ''}
			/>{/snippet}
		{#snippet places()}<PlaceSection
				{media}
				{browser}
				route={hike.route}
				area={scene.area}
			/>{/snippet}
	</HikeScreen>
{:else}
	<HikeStatusScreen
		homeHref={resolve('/')}
		status={viewer.state.status === 'loading' ? 'loading' : viewer.state.problem}
		onRetry={() => void viewer.open(params.id)}
	>
		<SavedLink linkId={params.id} />
	</HikeStatusScreen>
{/if}
