<!--
	What the line drawn adds up to: how long it should take, how far it goes,
	and what it climbs and drops, once they have been measured. The iOS app's
	route header (TrailDraftFields.swift:149-272): the time first and heavier,
	as Apple Maps sets a route's, because a day is planned by it.

	While the climb is being measured the figures say so, in the slot it will
	land in, and a screen reader is told so too.
-->
<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { formatDuration } from '#lib/general/formatting.ts';
	import type { TrailFigures } from './trail-maker.svelte.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();

	interface Props {
		figures: TrailFigures;
		isMeasuring: boolean;
	}

	let { figures, isMeasuring }: Props = $props();
</script>

<div class="figures">
	<p class="time">
		{fill(t.aboutDuration, { time: formatDuration(figures.walkingSeconds, units.locale) })}
	</p>
	<dl>
		<div>
			<dt class="hidden">{t.distance}</dt>
			<dd>{units.format.roadDistance(figures.distanceMeters)}</dd>
		</div>
		{#if figures.climb !== null}
			<div>
				<dt><span aria-hidden="true">↑</span><span class="hidden">{t.ascent}</span></dt>
				<dd>{units.format.elevation(figures.climb.ascentMeters)}</dd>
			</div>
			<div>
				<dt><span aria-hidden="true">↓</span><span class="hidden">{t.descent}</span></dt>
				<dd>{units.format.elevation(figures.climb.descentMeters)}</dd>
			</div>
		{/if}
	</dl>
	<p class="measuring" role="status">{isMeasuring ? t.measuringClimb : ''}</p>
</div>

<style>
	.figures {
		display: grid;
		gap: 2px;
	}

	.time {
		font: var(--text-title3);
		font-variant-numeric: tabular-nums;
	}

	dl {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--space-3);
		margin: 0;
		color: var(--secondary-label);
		font: var(--text-subheadline);
		font-variant-numeric: tabular-nums;
	}

	dl > div {
		display: flex;
		gap: 2px;
	}

	.measuring {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	.hidden {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
</style>
