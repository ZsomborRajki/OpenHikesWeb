<!-- A hike's figures as tiles: a caption over each value. -->
<script lang="ts">
	import type { StatisticTile } from './hike-figures.ts';

	let { tiles }: { tiles: readonly StatisticTile[] } = $props();
</script>

<dl class="tiles">
	{#each tiles as tile (tile.caption)}
		<div class="tile">
			<dt>{tile.caption}</dt>
			<dd>{tile.value}</dd>
		</div>
	{/each}
</dl>

<style>
	.tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
		margin: 0;
		overflow-wrap: anywhere;
	}

	.tile {
		display: grid;
		gap: 2px;
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-group);
		background: var(--group);
	}

	dt {
		color: var(--secondary-label);
		font: var(--text-caption);
	}

	dd {
		font: var(--text-headline);
		font-variant-numeric: tabular-nums;
	}
</style>
