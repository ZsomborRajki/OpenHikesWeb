<script lang="ts">
	import { formatDistance } from '#lib/general/formatting.ts';
	import { pathLengthMeters } from '#lib/general/geodesy.ts';
	import type { CuratedTrail } from './trail-cell-library.ts';
	import { sketch } from './trail-map.ts';

	let { trail, showName = true }: { trail: CuratedTrail; showName?: boolean } = $props();
	const mark = $derived(trail.facts.waymark);
</script>

<svg aria-hidden="true" viewBox="0 0 100 100">
	<polyline points={sketch(trail)} />
</svg>
<span class="text">
	{#if showName}<strong>{trail.name}</strong>{/if}
	<span class="facts">
		{formatDistance(pathLengthMeters(trail.route))}
		{#if mark}
			· {#if mark.color}<span class="paint" style:background="var(--waymark-{mark.color})"></span>
			{/if}{[mark.color, mark.reference].filter(Boolean).join(' ')}{/if}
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

	.paint {
		display: inline-block;
		width: var(--space-3);
		height: var(--space-3);
		margin-right: var(--space-1);
		border: var(--map-rule) solid var(--secondary-label);
		border-radius: 50%;
	}
</style>
