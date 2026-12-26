<!--
	What the hike's line is colored by: the Color By control, the key to the
	colors it draws, and a word on what it does. The iOS app's
	`RouteColoringPicker` (OpenHikes/Hikes/Detail/RouteStyleView.swift), for
	one hike rather than every hike.

	A key rather than a legend: the grade names are the Trail card's to read
	out. By elevation each step is labeled with the grade it starts at, which
	is short and is the whole meaning; otherwise the key reads from “Easier”
	to “Harder”, as the app's does. A screen reader hears the ends of the
	scale. Whenever the line shows none of the colors, at None or for a hike
	with nothing to color it by, the key stays, its colors faded, to say what
	the line would show, and the caption says why, and what else could color
	it. Its labels do not fade with the colors, as the app's do: faded, they
	fall far short of WCAG AA, which `--secondary-label` is held to here.

	The caption is a status: the difficulty grades arrive after the choice,
	or never, and a screen reader hears which, as anyone looking sees it. A
	screen with another line to color, such as a trail being drawn, says it
	in words of its own.

	By elevation the steps stand six in a row, under each its label, until the
	labels no longer fit: with the browser's text made large enough, three to
	a row. The swatches keep their colors in a forced-colors mode, because the
	map's line keeps its own.
-->
<script lang="ts">
	import SegmentedControl from '#lib/design/SegmentedControl.svelte';
	import { formatPercent } from '#lib/general/formatting.ts';
	import { ROUTE_SHADES } from '#lib/map/route-shade.ts';
	import type { ColoringOutcome, RouteColoring } from './route-shading.ts';
	import { lowerBoundPercent } from './route-steepness.ts';

	interface Props {
		coloring: RouteColoring;
		/** What the line shows of `coloring`. */
		outcome: ColoringOutcome;
		/** Whether the hike has the heights its steepness is measured from. */
		hasHeights: boolean;
		/** What to say under the key in place of what is said of a shared hike. */
		caption?: string;
		onChoose: (coloring: RouteColoring) => void;
	}

	let { coloring, outcome, hasHeights, caption: ownCaption, onChoose }: Props = $props();

	const OPTIONS: readonly { value: RouteColoring; label: string }[] = [
		{ value: 'difficulty', label: 'Difficulty' },
		{ value: 'elevation', label: 'Elevation' },
		{ value: 'off', label: 'None' }
	];

	const id = $props.id();

	const caption = $derived(ownCaption ?? captionFor(coloring, outcome, hasHeights));

	function captionFor(chosen: RouteColoring, shown: ColoringOutcome, heights: boolean): string {
		if (chosen === 'off') return 'The line is drawn in its own color.';
		if (chosen === 'elevation') {
			return shown === 'colored'
				? 'Colors the line by how steep it is, uphill or down.'
				: 'This hike has no heights, so its steepness can’t be shown. Choose Difficulty to color it by how hard its trails are.';
		}
		if (shown === 'finding') return 'Finding the difficulty grades…';
		if (shown === 'colored') return 'Colors the line by its OpenStreetMap difficulty grade.';
		const none = 'No OpenStreetMap difficulty grades were found along this hike.';
		return heights ? `${none} Choose Elevation to color it by how steep it is.` : none;
	}
</script>

<div class="coloring">
	<SegmentedControl label="Color By" options={OPTIONS} chosen={coloring} {onChoose} />
	{#if coloring === 'elevation'}
		<div
			class="key steps"
			class:faded={outcome !== 'colored'}
			role="img"
			aria-label="Steepness colors"
			aria-describedby="{id}-key"
		>
			{#each ROUTE_SHADES as shade (shade)}
				<span class="step">
					<span class="swatch" style:background-color="var(--route-shade-{shade})"></span>
					<span class="label">{formatPercent(lowerBoundPercent(shade) / 100)}</span>
				</span>
			{/each}
		</div>
		<p id="{id}-key" hidden>
			From green for level ground to black for grades of 40 percent or more
		</p>
	{:else}
		<div
			class="key ends"
			class:faded={outcome !== 'colored'}
			role="img"
			aria-label="Difficulty colors"
			aria-describedby="{id}-key"
		>
			<span class="bar">
				{#each ROUTE_SHADES as shade (shade)}
					<span class="swatch" style:background-color="var(--route-shade-{shade})"></span>
				{/each}
			</span>
			<span class="label">Easier</span>
			<span class="label">Harder</span>
		</div>
		<p id="{id}-key" hidden>From green for hiking to black for difficult alpine hiking</p>
	{/if}
	<p class="caption" role="status" aria-label="Color By">{caption}</p>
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

	.label {
		color: var(--secondary-label);
		font: var(--text-caption);
		font-variant-numeric: tabular-nums;
	}

	.steps {
		display: grid;
		grid-template-columns: repeat(6, 1fr);
		gap: var(--space-1) 2px;
	}

	.step {
		display: grid;
		gap: var(--space-1);
	}

	.ends {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--space-1) var(--space-3);
	}

	.ends .label:last-child {
		text-align: end;
	}

	.bar {
		display: grid;
		grid-column: 1 / -1;
		grid-template-columns: repeat(6, 1fr);
		gap: 2px;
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
	.step:first-child .swatch,
	.bar .swatch:first-child {
		border-start-start-radius: 999px;
		border-end-start-radius: 999px;
	}

	.step:last-child .swatch,
	.bar .swatch:last-child {
		border-start-end-radius: 999px;
		border-end-end-radius: 999px;
	}

	/* Too narrow for six labels at this text size: three steps to a row, in two bars. */
	@container (width < 13rem) {
		.steps {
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
