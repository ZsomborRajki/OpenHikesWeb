<!--
	What the hike's line is colored by: the Color By control, the key to the
	colors it draws, and a word on what it does. The iOS app's
	`RouteColoringPicker` (OpenHikes/Hikes/Detail/RouteStyleView.swift), for
	one hike rather than every hike.

	A key rather than a legend: each step is labeled with the grade it starts
	at, which is short and is the whole meaning. A screen reader hears the
	ends of the scale. At None the key stays, faded, to say what the line
	would show.
-->
<script lang="ts">
	import SegmentedControl from '#lib/design/SegmentedControl.svelte';
	import { formatPercent } from '#lib/general/formatting.ts';
	import { ROUTE_SHADES } from '#lib/map/route-shade.ts';
	import type { RouteColoring } from './route-shading.ts';
	import { lowerBoundPercent } from './route-steepness.ts';

	interface Props {
		coloring: RouteColoring;
		onChoose: (coloring: RouteColoring) => void;
	}

	let { coloring, onChoose }: Props = $props();

	const OPTIONS: readonly { value: RouteColoring; label: string }[] = [
		{ value: 'elevation', label: 'Elevation' },
		{ value: 'off', label: 'None' }
	];
	const CAPTIONS: Record<RouteColoring, string> = {
		elevation: 'Colors the line by how steep it is, uphill or down.',
		off: 'The line is drawn in its own color.'
	};

	const id = $props.id();
</script>

<div class="coloring">
	<SegmentedControl label="Color By" options={OPTIONS} chosen={coloring} {onChoose} />
	<div
		class="key"
		class:faded={coloring === 'off'}
		role="img"
		aria-label="Steepness colors"
		aria-describedby="{id}-key"
	>
		<div class="swatches">
			{#each ROUTE_SHADES as shade (shade)}
				<span class="swatch" style:background-color="var(--route-shade-{shade})"></span>
			{/each}
		</div>
		<div class="grades">
			{#each ROUTE_SHADES as shade (shade)}
				<span>{formatPercent(lowerBoundPercent(shade) / 100)}</span>
			{/each}
		</div>
	</div>
	<p id="{id}-key" hidden>From green for level ground to black for grades of 40 percent or more</p>
	<p class="caption">{CAPTIONS[coloring]}</p>
</div>

<style>
	.coloring {
		display: grid;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-4) var(--space-4);
		border-radius: var(--radius-group);
		background: var(--group);
	}

	.key {
		display: grid;
		gap: var(--space-1);
		transition: opacity var(--duration-quick) ease-out;
	}

	/* Still there to say what the line would show, and plainly not what it shows. */
	.faded {
		opacity: 0.4;
	}

	.swatches,
	.grades {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: 2px;
	}

	.swatches {
		overflow: hidden;
		height: 7px;
		border-radius: 999px;
	}

	.grades {
		color: var(--secondary-label);
		font: var(--text-caption);
		font-variant-numeric: tabular-nums;
	}

	.caption {
		color: var(--secondary-label);
		font: var(--text-caption);
	}
</style>
