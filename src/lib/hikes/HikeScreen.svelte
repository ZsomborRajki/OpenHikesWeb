<!--
	A shared hike: what it is, its figures and its elevation, what its line is
	colored by, what OpenStreetMap says of its trail, the hiker's notes and
	places, and what to do with it: download it, edit its route, as the app's
	closing actions offer (HikeRouteTrimLink.swift), or get the app.
-->
<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { Snippet } from 'svelte';
	import type { ReadWeather } from './weather.ts';
	import WeatherSection from './WeatherSection.svelte';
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
	import { hikeTiming } from './hike-timing.ts';
	import { hikeSubtitle, placeKindName } from './hike-figures.ts';
	import type { TrailMeasurement } from './hike-trail.ts';
	import HikeMeasurements from './HikeMeasurements.svelte';
	import type { RouteColoring } from './route-shading.ts';
	import type { ShadedRun } from './shaded-run.ts';
	import type { SharedHike } from './share-document.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		hideDate?: boolean;
		saveCopy?: Snippet;
		places: Snippet;
		readWeather?: ReadWeather;
		hike: SharedHike;
		/** Epoch milliseconds for a GPX clock. Never supplied by a link. */
		startsAt?: number | null;
		/** What the line is colored by. */
		coloring: RouteColoring;
		/** The stretches the map colors the line in, by `coloring`. */
		shades: readonly ShadedRun[];
		/** What OpenStreetMap says of the hike's trail, once it has been asked. */
		trail: TrailMeasurement;
		/** Where its route is edited. */
		editHref?: string;
		back?: { href: string; label: string } | { onclick: () => void; label: string };
		children?: Snippet;
		onColor: (coloring: RouteColoring) => void;
		onDownload: () => void;
		onScrub: (coordinate: Coordinate | null) => void;
	}

	let {
		hideDate = false,
		saveCopy,
		startsAt = null,
		places,
		readWeather,
		hike,
		coloring,
		shades,
		trail,
		back,
		children,
		editHref,
		onColor,
		onDownload,
		onScrub
	}: Props = $props();
	const timing = $derived(hikeTiming(hike, startsAt));
</script>

<Screen>
	<ScreenHeader
		{...back && { back, focusBack: true }}
		title={hike.title}
		{...!hideDate && { subtitle: hikeSubtitle(hike, language.locale, t) }}
	/>

	{#if hike.sharedBy !== null}
		<p class="shared-by">{fill(t.sharedBy, { name: hike.sharedBy })}</p>
	{/if}

	<HikeMeasurements {timing} {hike} {coloring} {shades} {trail} {onColor} {onScrub} />

	{#if hike.notes !== null}
		<section class="section" aria-labelledby="notes-heading">
			<h2 id="notes-heading">{t.notes}</h2>
			<p class="notes">{hike.notes}</p>
		</section>
	{/if}

	{#if hike.places.length > 0}
		<section class="section" aria-labelledby="places-heading">
			<h2 id="places-heading">{t.places}</h2>
			<GroupedList>
				{#each hike.places as place, index (index)}
					<li class="place">
						<span class="name">{place.name}</span>
						<span class="detail">
							{placeKindName(place.kind, t)}{place.note === null ? '' : ` · ${place.note}`}
						</span>
					</li>
				{/each}
			</GroupedList>
		</section>
	{/if}

	{@render children?.()}
	{@render places()}
	{#if readWeather}<WeatherSection route={hike.route} {readWeather} />{/if}
	<ActionRow>
		<ActionButton icon={Download} onclick={onDownload}>{t.downloadGpx}</ActionButton>
		{#if editHref}<ActionButton icon={PenLine} href={editHref}>{t.editRoute}</ActionButton>
			<ActionButton variant="prominent" icon={Smartphone} href={APP_STORE_URL}>
				{t.getOpenHikes}
			</ActionButton>
		{/if}
	</ActionRow>
	{@render saveCopy?.()}
</Screen>

<style>
	.shared-by {
		overflow-wrap: anywhere;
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
