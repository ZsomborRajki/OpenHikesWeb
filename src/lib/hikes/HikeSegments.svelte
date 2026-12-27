<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import { formatElapsed } from '#lib/general/formatting.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { HikeTiming } from './hike-timing.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	let { segments }: { segments: HikeTiming['segments'] } = $props();
	const units = useUnits();
</script>

<section aria-labelledby="segments-heading">
	<h2 id="segments-heading">{t.segments}</h2>
	<GroupedList ordered>
		{#each segments as segment, index (index)}
			<li>
				<h3>
					{fill(t.segment, { number: index + 1 })} · {units.format.roadDistance(segment.meters)}
				</h3>
				{#if segment.seconds !== null}
					<span>
						{t.duration + ' ' + formatElapsed(segment.seconds, units.locale)}
					</span>
				{/if}
				{#if segment.speed !== null}
					<span>
						{t.averageSpeed + ' ' + units.format.speed(segment.speed)}
					</span>
				{/if}
				{#if segment.ascent !== null}
					<span>
						{t.ascent + ' ' + units.format.elevation(segment.ascent)}
					</span>
				{/if}
				{#if segment.stop !== null}
					<span class="stop">
						{fill(t.stoppedFor, { time: formatElapsed(segment.stop, units.locale) })}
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
