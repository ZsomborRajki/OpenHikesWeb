<script lang="ts">
	import { formatDistance } from '#lib/general/formatting.ts';
	import { pathLengthMeters } from '#lib/general/geodesy.ts';
	import type { CuratedTrail } from './trail-cell-library.ts';
	import Waymark from './Waymark.svelte';
	import { sketch } from './trail-map.ts';

	let { trail }: { trail: CuratedTrail } = $props();
	const mark = $derived(trail.facts.waymark);
</script>

<svg aria-hidden="true" viewBox="0 0 100 100">
	<polyline points={sketch(trail)} />
</svg>
<span class="text">
	<strong>{trail.name}</strong>
	<span class="facts">
		{formatDistance(pathLengthMeters(trail.route))}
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
		stroke: var(--accent);
		stroke-linejoin: round;
		stroke-linecap: round;
		stroke-width: var(--route-width);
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
