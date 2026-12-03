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
	import type { TrailAnalysis } from '#lib/routing/trail-breakdown.ts';
	import type { SacGrade, TrailDifficulty, TrailSurface } from '#lib/routing/trail-categories.ts';
	import { gradeShade } from './route-shading.ts';
	import TrailBreakdownSection from './TrailBreakdownSection.svelte';

	let { trail }: { trail: TrailAnalysis | null } = $props();

	/** What a category is called, a note on what it means, and its color. */
	interface Presentation {
		readonly name: string;
		readonly summary: string;
		readonly color: string;
	}

	/** Gray is kept for the two ways of not knowing, faint where no trail is mapped at all. */
	const UNKNOWN = 'var(--trail-unknown)';
	const UNMAPPED = 'var(--trail-unmapped)';

	const SURFACES: Readonly<Record<TrailSurface, Presentation>> = {
		paved: {
			name: 'Paved',
			summary: 'Asphalt, concrete, paving stones',
			color: 'var(--trail-paved)'
		},
		gravel: {
			name: 'Gravel',
			summary: 'Gravel and compacted hardcore',
			color: 'var(--trail-gravel)'
		},
		ground: { name: 'Ground', summary: 'Dirt, grass, sand, mud', color: 'var(--trail-ground)' },
		rock: { name: 'Rock', summary: 'Bare rock and scree', color: 'var(--trail-rock)' },
		unknown: { name: 'Unknown', summary: 'Mapped trail, untagged surface', color: UNKNOWN },
		unmapped: { name: 'Not mapped', summary: 'No mapped trail nearby', color: UNMAPPED }
	};

	/** Each grade in its step of the scale the line is colored on, so a share reads as the line does. */
	function shadeOf(grade: SacGrade): string {
		return `var(--route-shade-${gradeShade(grade)})`;
	}

	const DIFFICULTIES: Readonly<Record<TrailDifficulty, Presentation>> = {
		hiking: { name: 'Hiking', summary: 'Marked path, gentle terrain', color: shadeOf('hiking') },
		mountain_hiking: {
			name: 'Mountain Hiking',
			summary: 'Steeper path, surefootedness helpful',
			color: shadeOf('mountain_hiking')
		},
		demanding_mountain_hiking: {
			name: 'Demanding Mountain Hiking',
			summary: 'Hands occasionally needed for balance',
			color: shadeOf('demanding_mountain_hiking')
		},
		alpine_hiking: {
			name: 'Alpine Hiking',
			summary: 'Broken terrain, hands used continuously',
			color: shadeOf('alpine_hiking')
		},
		demanding_alpine_hiking: {
			name: 'Demanding Alpine Hiking',
			summary: 'Exposed, technically demanding',
			color: shadeOf('demanding_alpine_hiking')
		},
		difficult_alpine_hiking: {
			name: 'Difficult Alpine Hiking',
			summary: 'Full mountaineering equipment required',
			color: shadeOf('difficult_alpine_hiking')
		},
		unknown: { name: 'Unknown', summary: 'Mapped trail, untagged difficulty', color: UNKNOWN },
		unmapped: { name: 'Not mapped', summary: 'No mapped trail nearby', color: UNMAPPED }
	};

	const id = $props.id();
</script>

{#if trail !== null && (trail.surface !== null || trail.difficulty !== null)}
	<section class="trail" aria-labelledby="{id}-heading">
		<h2 id="{id}-heading">Trail</h2>
		<div class="card">
			{#if trail.surface !== null}
				<div class="block">
					<TrailBreakdownSection
						title="Surface"
						source="Surfaces from OpenStreetMap"
						breakdown={trail.surface}
						categories={SURFACES}
					/>
				</div>
			{/if}
			{#if trail.difficulty !== null}
				<div class="block">
					<TrailBreakdownSection
						title="Difficulty"
						source="Difficulty grades from OpenStreetMap (SAC scale)"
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
