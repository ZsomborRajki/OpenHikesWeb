<script lang="ts">
	import GroupedList from '#lib/design/GroupedList.svelte';
	import { formatDuration } from '#lib/general/formatting.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { HikeTiming } from './hike-timing.ts';

	let { segments }: { segments: HikeTiming['segments'] } = $props();
	const units = useUnits();
</script>

<section aria-labelledby="segments-heading">
	<h2 id="segments-heading">Segments</h2>
	<GroupedList ordered>
		{#each segments as segment, index (index)}
			<li>
				<h3>Segment {index + 1} · {units.format.roadDistance(segment.meters)}</h3>
				{#if segment.seconds !== null}
					<span>
						Duration {formatDuration(segment.seconds, units.locale)}
					</span>
				{/if}
				{#if segment.speed !== null}
					<span>
						Average Speed {units.format.speed(segment.speed)}
					</span>
				{/if}
				{#if segment.ascent !== null}
					<span>
						Ascent {units.format.elevation(segment.ascent)}
					</span>
				{/if}
				{#if segment.stop !== null}
					<span class="stop">
						Stopped for {formatDuration(segment.stop, units.locale)}
					</span>
				{/if}
			</li>
		{/each}
	</GroupedList>
</section>

<style>
	section,
	li {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}

	li {
		padding: var(--space-3) var(--space-4);
		font: var(--text-subheadline);
		font-variant-numeric: tabular-nums;
		overflow-wrap: anywhere;
		gap: var(--space-1);
	}

	h3 {
		font: var(--text-subheadline-strong);
	}

	.stop {
		color: var(--secondary-label);
		margin-top: var(--space-1);
	}
</style>
