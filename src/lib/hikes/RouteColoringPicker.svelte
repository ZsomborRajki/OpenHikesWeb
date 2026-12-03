<!--
	What the hike's line is colored by: the Color By control, the key to the
	colors it draws, and a word on what it does. The iOS app's
	`RouteColoringPicker` (OpenHikes/Hikes/Detail/RouteStyleView.swift), for
	one hike rather than every hike.

	A key rather than a legend: each step is labeled with the grade it starts
	at, which is short and is the whole meaning. A screen reader hears the
	ends of the scale. At None the key stays, its colors faded, to say what
	the line would show. Its labels do not fade with them, as the app's do:
	faded, they fall far short of WCAG AA, which `--secondary-label` is held
	to here.

	The steps stand six in a row, under each its label, until the labels no
	longer fit: with the browser's text made large enough, three to a row.
	The swatches keep their colors in a forced-colors mode, because the map's
	line keeps its own.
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
		{#each ROUTE_SHADES as shade (shade)}
			<span class="step">
				<span class="swatch" style:background-color="var(--route-shade-{shade})"></span>
				<span class="grade">{formatPercent(lowerBoundPercent(shade) / 100)}</span>
			</span>
		{/each}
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

		/* The key's width, which decides how many steps stand in a row. */
		container-type: inline-size;
	}

	.key {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: var(--space-1) 2px;
	}

	.step {
		display: grid;
		gap: var(--space-1);
	}

	.swatch {
		height: 7px;
		transition: opacity var(--duration-quick) ease-out;
		forced-color-adjust: none;
	}

	/* Still there to say what the line would show, and plainly not what it shows. */
	.faded .swatch {
		opacity: 0.4;
	}

	/* The two ends of a row are rounded, so each row reads as one bar. */
	.step:first-child .swatch {
		border-start-start-radius: 999px;
		border-end-start-radius: 999px;
	}

	.step:last-child .swatch {
		border-start-end-radius: 999px;
		border-end-end-radius: 999px;
	}

	.grade {
		color: var(--secondary-label);
		font: var(--text-caption);
		font-variant-numeric: tabular-nums;
	}

	/* Too narrow for six labels at this text size: three steps to a row, in two bars. */
	@container (width < 13rem) {
		.key {
			grid-template-columns: repeat(3, 1fr);
			row-gap: var(--space-2);
		}

		.step:nth-child(3n + 1) .swatch {
			border-start-start-radius: 999px;
			border-end-start-radius: 999px;
		}

		.step:nth-child(3n) .swatch {
			border-start-end-radius: 999px;
			border-end-end-radius: 999px;
		}
	}

	.caption {
		color: var(--secondary-label);
		font: var(--text-caption);
	}
</style>
