<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ReadWeather } from '#lib/hikes/weather.ts';
	import WeatherSection from '#lib/hikes/WeatherSection.svelte';
	import Download from '@lucide/svelte/icons/download';
	import PenLine from '@lucide/svelte/icons/pen-line';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import type { Coordinate } from '#lib/general/geodesy.ts';
	import HikeMeasurements from '#lib/hikes/HikeMeasurements.svelte';
	import type { RouteColoring } from '#lib/hikes/route-shading.ts';
	import type { ShadedRun } from '#lib/hikes/shaded-run.ts';
	import type { TrailDetail } from './trail-detail.svelte.ts';
	import Waymark from './Waymark.svelte';

	interface Props {
		photos: Snippet;
		photoMeters: number | undefined;
		places: Snippet;
		readWeather: ReadWeather;
		returning: boolean;
		detail: TrailDetail;
		valid: boolean;
		coloring: RouteColoring;
		shades: readonly ShadedRun[];
		back: () => void;
		retry: () => void;
		edit: () => void;
		onDownload: () => void;
		onColor: (coloring: RouteColoring) => void;
		onScrub: (coordinate: Coordinate | null) => void;
	}
	let {
		photos,
		photoMeters,
		places,
		readWeather,
		returning,
		detail,
		valid,
		coloring,
		shades,
		back,
		retry,
		edit,
		onDownload,
		onColor,
		onScrub
	}: Props = $props();
	const state = $derived(detail.state);
	const pending = $derived(detail.elevation === 'loading');
	const editId = $props.id();
	$effect(() => {
		if (returning) document.getElementById(editId)?.focus();
	});
	const titles = {
		loading: 'Opening Trail…',
		gone: 'Trail Not Found',
		unavailable: 'Trail Unavailable'
	};
	const title = $derived(
		!valid
			? 'Invalid Trail Link'
			: state.status === 'shown'
				? state.trail.name
				: titles[state.status]
	);
</script>

<Screen>
	<ScreenHeader focusBack={!returning} {title} back={{ label: 'Trails', onclick: back }} />
	{#if !valid}
		<p role="alert">This address doesn’t identify a trail. Check the link or browse the map.</p>
	{:else if state.status === 'gone'}
		<p role="status">
			This trail may have moved or been removed from OpenStreetMap. Browse the map to find another
			trail.
		</p>
	{:else if state.status === 'unavailable'}
		<p role="status">
			We couldn’t read the trails in this area. Check your connection and try again.
		</p>
		<ActionButton onclick={retry}>Try Again</ActionButton>
	{:else if state.status === 'shown' && detail.line}
		{@const facts = state.trail.facts}
		<HikeMeasurements
			{photoMeters}
			hike={detail.line}
			{coloring}
			{shades}
			trail={detail.measurement}
			readingHeights={detail.elevation === 'loading'}
			{onColor}
			{onScrub}
		/>
		<div role="status">
			{#if detail.elevation === 'loading' && coloring !== 'elevation'}<p>Reading elevations…</p>
			{:else if detail.elevation === 'unavailable'}<p>
					Elevations are unavailable. Walking time assumes level ground.
				</p>{/if}
			{#if detail.measurement.status === 'unavailable'}<p>
					Surface and difficulty couldn’t be read.
				</p>{/if}
		</div>
		{@render photos()}
		<section aria-labelledby="on-the-trail">
			<h2 id="on-the-trail">On the Trail</h2>
			<dl>
				{#if facts.waymark}<dt>Waymark</dt>
					<dd><Waymark mark={facts.waymark} /></dd>{/if}
				{#if facts.shape}<dt>Route</dt>
					<dd>{facts.shape === 'loop' ? 'Loop' : 'Point to point'}</dd>{/if}
				{#if facts.origin}<dt>From</dt>
					<dd>{facts.origin}</dd>{/if}
				{#if facts.via}<dt>Via</dt>
					<dd>{facts.via}</dd>{/if}
				{#if facts.destination}<dt>To</dt>
					<dd>{facts.destination}</dd>{/if}
				{#if facts.maintainer}<dt>Maintained by</dt>
					<dd>{facts.maintainer}</dd>{/if}
			</dl>
			<p>OpenStreetMap contributors mapped this route.</p>
			<a href="https://www.openstreetmap.org/relation/{state.trail.relationId}">
				View on OpenStreetMap
			</a>
		</section>
		{@render places()}
		<WeatherSection route={state.trail.route} {readWeather} />
		<ActionRow>
			<ActionButton icon={Download} unavailable={pending} onclick={onDownload}>
				Download GPX
			</ActionButton>
			<ActionButton icon={PenLine} id={editId} unavailable={pending} onclick={edit}>
				Edit Route
			</ActionButton>
		</ActionRow>
	{/if}
</Screen>

<style>
	section {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}

	dl {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-2) var(--space-3);
		font: var(--text-subheadline);
	}

	section p {
		font: var(--text-subheadline);
	}

	dt,
	section p,
	[role='status'] {
		color: var(--secondary-label);
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	a {
		display: flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--accent);
		text-decoration: underline;
		font: var(--text-subheadline-strong);
	}

	[role='status']:empty {
		display: none;
	}
</style>
