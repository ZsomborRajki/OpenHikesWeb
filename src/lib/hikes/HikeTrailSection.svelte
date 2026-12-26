<!--
	What the ground of a hike is like, in one card: what it runs on, and how
	hard it is. The iOS app's `HikeTrailSection`
	(OpenHikes/Hikes/Trail/HikeTrailSection.swift), with the names, notes and
	colors of its `TrailSurface` and `TrailDifficulty`.

	Absent until OpenStreetMap has answered for the hike, and drawn with
	whichever of the two it answered. A hike it cannot answer for has no card,
	rather than an empty one saying why, as in the app. The two blocks share a
	heading because they answer one question; each keeps its own footnote,
	which says how much of the route that measurement covers.
-->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
	import { SURFACES, DIFFICULTIES } from './trail-legend.ts';
	import TrailBreakdownSection from './TrailBreakdownSection.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	let { trail }: { trail: TrailAnalysis | null } = $props();

	const id = $props.id();
</script>

{#if trail !== null && (trail.surface !== null || trail.difficulty !== null)}
	<section class="trail" aria-labelledby="{id}-heading">
		<h2 id="{id}-heading">{t.trail}</h2>
		<div class="card">
			{#if trail.surface !== null}
				<div class="block">
					<TrailBreakdownSection
						title={t.surface}
						source={t.surfaceSource}
						partial={t.surfacePartial}
						label={t.surfaceBreakdown}
						breakdown={trail.surface}
						categories={SURFACES}
					/>
				</div>
			{/if}
			{#if trail.difficulty !== null}
				<div class="block">
					<TrailBreakdownSection
						title={t.difficulty}
						source={t.difficultySource}
						partial={t.difficultyPartial}
						label={t.difficultyBreakdown}
						breakdown={trail.difficulty}
						categories={DIFFICULTIES}
					/>
				</div>
			{/if}
		</div>
	</section>
{/if}

<style>
	.trail {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}

	.card {
		padding: 0 var(--space-4);
		border-radius: var(--radius-group);
		background: var(--group);
	}

	.block {
		padding: var(--space-4) 0;
	}

	.block + .block {
		border-top: 0.5px solid var(--separator);
	}
</style>
