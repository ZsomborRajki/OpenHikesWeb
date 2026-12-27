<script lang="ts">
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { CuratedTrail } from './trail-cell-library.ts';
	import Waymark from './Waymark.svelte';
	import { sketch } from './trail-map.ts';
	import { trailTint } from './trail-tint.ts';

	const units = useUnits();

	let { trail }: { trail: CuratedTrail } = $props();
	const mark = $derived(trail.facts.waymark);
	const points = $derived(sketch(trail));
</script>

<svg aria-hidden="true" viewBox="0 0 100 100">
	<polyline class="casing" {points} />
	<polyline {points} stroke={trailTint(trail.relationId)} />
</svg>
<span class="text">
	<strong>{trail.name}</strong>
	<span class="facts">
		{units.format.roadDistance(trail.lengthMeters)}
		{#if mark}
			· <Waymark {mark} />{/if}
	</span>
</span>

<style>
	svg {
		width: var(--tap-target);
		height: var(--tap-target);
		flex: none;
		fill: none;
		stroke-linejoin: round;
		stroke-linecap: round;
		stroke-width: var(--route-width);
	}

	.casing {
		stroke: var(--secondary-label);
		stroke-width: var(--route-casing-width);
	}

	.text {
		display: grid;
		gap: var(--space-1);
		overflow-wrap: anywhere;
		min-width: 0;
	}

	strong {
		font: var(--text-headline);
	}

	.facts {
		color: var(--secondary-label);
		font: var(--text-subheadline);
	}
</style>
