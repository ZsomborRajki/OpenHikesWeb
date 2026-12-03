<!--
	A shared hike: what it is, its figures and its elevation, what its line is
	colored by, what OpenStreetMap says of its trail, the hiker's notes and
	places, and what to do with it: download it, edit its route, as the app's
	closing actions offer (HikeRouteTrimLink.swift), or get the app.
-->
<script lang="ts">
	import Download from '@lucide/svelte/icons/download';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import Smartphone from '@lucide/svelte/icons/smartphone';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import type { Coordinate } from '#lib/general/geodesy.ts';
	import { APP_STORE_URL } from './app-store.ts';
	import ElevationChart from './ElevationChart.svelte';
	import { figureTiles, hikeSubtitle, placeKindName } from './hike-figures.ts';
	import type { TrailMeasurement } from './hike-trail.ts';
	import HikeStatistics from './HikeStatistics.svelte';
	import HikeTrailSection from './HikeTrailSection.svelte';
	import RouteColoringPicker from './RouteColoringPicker.svelte';
	import { routeProfile } from './route-profile.ts';
	import { coloringOutcome, type RouteColoring } from './route-shading.ts';
	import type { ShadedRun } from './shaded-run.ts';
	import type { SharedHike } from './share-document.ts';

	interface Props {
		hike: SharedHike;
		/** What the line is colored by. */
		coloring: RouteColoring;
		/** The stretches the map colors the line in, by `coloring`. */
		shades: readonly ShadedRun[];
		/** What OpenStreetMap says of the hike's trail, once it has been asked. */
		trail: TrailMeasurement;
		/** Where its route is edited. */
		editHref: string;
		onColor: (coloring: RouteColoring) => void;
		onDownload: () => void;
		onScrub: (coordinate: Coordinate | null) => void;
	}

	let { hike, coloring, shades, trail, editHref, onColor, onDownload, onScrub }: Props = $props();

	const profile = $derived(routeProfile(hike.route));
	const outcome = $derived(coloringOutcome(coloring, shades, trail));
</script>

<Screen>
	<ScreenHeader title={hike.title} subtitle={hikeSubtitle(hike)} />

	{#if hike.sharedBy !== null}
		<p class="shared-by">Shared by {hike.sharedBy}</p>
	{/if}

	<HikeStatistics tiles={figureTiles(hike)} />

	{#if profile !== null}
		<ElevationChart {profile} {shades} color={hike.tint} {onScrub} />
	{/if}
	<!-- Offered with no heights too: the difficulty needs none, and the control says what steepness lacks. -->
	<RouteColoringPicker {coloring} {outcome} hasHeights={profile !== null} onChoose={onColor} />

	<HikeTrailSection trail={trail.status === 'measured' ? trail.analysis : null} />

	{#if hike.notes !== null}
		<section class="section" aria-labelledby="notes-heading">
			<h2 id="notes-heading">Notes</h2>
			<p class="notes">{hike.notes}</p>
		</section>
	{/if}

	{#if hike.places.length > 0}
		<section class="section" aria-labelledby="places-heading">
			<h2 id="places-heading">Places</h2>
			<GroupedList>
				{#each hike.places as place, index (index)}
					<li class="place">
						<span class="name">{place.name}</span>
						<span class="detail">
							{placeKindName(place.kind)}{place.note === null ? '' : ` · ${place.note}`}
						</span>
					</li>
				{/each}
			</GroupedList>
		</section>
	{/if}

	<ActionRow>
		<ActionButton icon={Download} onclick={onDownload}>Download GPX</ActionButton>
		<ActionButton icon={PenLine} href={editHref}>Edit Route</ActionButton>
		<ActionButton variant="prominent" icon={Smartphone} href={APP_STORE_URL}>
			Get OpenHikes
		</ActionButton>
	</ActionRow>
</Screen>

<style>
	.shared-by {
		color: var(--secondary-label);
		font: var(--text-subheadline);
	}

	.section {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}

	.notes {
		font: var(--text-body);
		white-space: pre-line;
		overflow-wrap: anywhere;
	}

	.place {
		display: grid;
		gap: 2px;
		padding: var(--space-3) var(--space-4);
	}

	.name {
		font: var(--text-body);
		overflow-wrap: anywhere;
	}

	.detail {
		color: var(--secondary-label);
		font: var(--text-subheadline);
		overflow-wrap: anywhere;
	}
</style>
