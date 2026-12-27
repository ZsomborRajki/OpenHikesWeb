<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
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

	const language = useLanguage();
	const t = $derived(language.text);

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
	const titles = $derived({
		loading: t.openingTrail,
		gone: t.trailNotFound,
		unavailable: t.trailUnavailable
	});
	const title = $derived(
		!valid ? t.invalidTrail : state.status === 'shown' ? state.trail.name : titles[state.status]
	);
</script>

<Screen>
	<ScreenHeader focusBack={!returning} {title} back={{ label: t.trails, onclick: back }} />
	{#if !valid}
		<p role="alert">{t.invalidAddress}</p>
	{:else if state.status === 'gone'}
		<p role="status">
			{t.missingTrail}
		</p>
	{:else if state.status === 'unavailable'}
		<p role="status">
			{t.unreadableArea}
		</p>
		<ActionButton onclick={retry}>{t.tryAgain}</ActionButton>
	{:else if state.status === 'shown' && detail.line}
		{const facts = $derived(state.trail.facts)}
		<HikeMeasurements
			{photoMeters}
			hike={detail.line}
			subject="trail"
			{coloring}
			{shades}
			trail={detail.measurement}
			readingHeights={detail.elevation === 'loading'}
			{onColor}
			{onScrub}
		/>
		<div role="status">
			{#if detail.elevation === 'loading' && coloring !== 'elevation'}<p>{t.readingElevations}</p>
			{:else if detail.elevation === 'unavailable'}<p>
					{t.noElevations}
				</p>{/if}
			{#if detail.measurement.status === 'unavailable'}<p>
					{t.noBreakdown}
				</p>{/if}
		</div>
		{@render photos()}
		<section aria-labelledby="on-the-trail">
			<h2 id="on-the-trail">{t.onTrail}</h2>
			<dl>
				{#if facts.waymark}<dt>{t.waymark}</dt>
					<dd><Waymark mark={facts.waymark} /></dd>{/if}
				{#if facts.shape}<dt>{t.route}</dt>
					<dd>{facts.shape === 'loop' ? t.loop : t.pointToPoint}</dd>{/if}
				{#if facts.origin}<dt>{t.from}</dt>
					<dd>{facts.origin}</dd>{/if}
				{#if facts.via}<dt>{t.via}</dt>
					<dd>{facts.via}</dd>{/if}
				{#if facts.destination}<dt>{t.to}</dt>
					<dd>{facts.destination}</dd>{/if}
				{#if facts.maintainer}<dt>{t.maintainedBy}</dt>
					<dd>{facts.maintainer}</dd>{/if}
			</dl>
			<p>{t.mappedBy}</p>
			<a href="https://www.openstreetmap.org/relation/{state.trail.relationId}">
				{t.viewOsm}
			</a>
		</section>
		{@render places()}
		<WeatherSection route={state.trail.route} {readWeather} />
		<ActionRow>
			<ActionButton icon={Download} unavailable={pending} onclick={onDownload}>
				{t.downloadGpx}
			</ActionButton>
			<ActionButton icon={PenLine} id={editId} unavailable={pending} onclick={edit}>
				{t.editRoute}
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
