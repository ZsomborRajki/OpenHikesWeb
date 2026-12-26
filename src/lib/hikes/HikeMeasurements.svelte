<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { Coordinate } from '#lib/general/geodesy.ts';
	import ElevationChart from './ElevationChart.svelte';
	import { figureTiles } from './hike-figures.ts';
	import type { TrailMeasurement } from './hike-trail.ts';
	import type { HikeTiming } from './hike-timing.ts';
	import HikeSegments from './HikeSegments.svelte';
	import HikeStatistics from './HikeStatistics.svelte';
	import HikeTrailSection from './HikeTrailSection.svelte';
	import RouteColoringPicker from './RouteColoringPicker.svelte';
	import { routeProfile } from './route-profile.ts';
	import { coloringOutcome, type RouteColoring } from './route-shading.ts';
	import type { ShadedRun } from './shaded-run.ts';
	import type { SharedHike } from './share-document.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	const units = useUnits();

	interface Props {
		timing?: HikeTiming;
		photoMeters?: number | undefined;
		hike: Pick<SharedHike, 'route' | 'figures'> & { readonly tint: string | null };
		/** What the line is colored by. */
		coloring: RouteColoring;
		/** The stretches the map colors the line in, by `coloring`. */
		shades: readonly ShadedRun[];
		/** What OpenStreetMap says of the hike's trail, once it has been asked. */
		trail: TrailMeasurement;
		readingHeights?: boolean;
		onColor: (coloring: RouteColoring) => void;
		onScrub: (coordinate: Coordinate | null) => void;
	}

	let {
		timing,
		photoMeters,
		hike,
		coloring,
		shades,
		trail,
		readingHeights = false,
		onColor,
		onScrub
	}: Props = $props();

	const profile = $derived(routeProfile(hike.route));
	const outcome = $derived(coloringOutcome(coloring, shades, trail));
</script>

<HikeStatistics tiles={figureTiles(hike, units.format, t, timing)} />

{#if profile !== null}
	<ElevationChart
		route={hike.route}
		{trail}
		{photoMeters}
		{profile}
		{shades}
		color={hike.tint ?? 'var(--route-color)'}
		subject={hike.tint === null ? 'trail' : 'hike'}
		{onScrub}
	/>
{/if}
<!-- Offered with no heights too: the difficulty needs none, and the control says what steepness lacks. -->
<RouteColoringPicker
	{coloring}
	{outcome}
	hasHeights={profile !== null}
	{...readingHeights && coloring === 'elevation' ? { caption: t.readingElevations } : {}}
	onChoose={onColor}
/>

{#if timing && timing.segments.length > 0}
	<HikeSegments segments={timing.segments} />
{/if}

<HikeTrailSection trail={trail.status === 'measured' ? trail.analysis : null} />
