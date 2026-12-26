<script lang="ts">
	import type { CuratedTrail } from './trail-cell-library.ts';
	let { mark }: { mark: NonNullable<CuratedTrail['facts']['waymark']> } = $props();
</script>

{#if mark.color}<span class="paint" style:background="var(--waymark-{mark.color})"></span>
{/if}{[mark.color, mark.reference].filter(Boolean).join(' ')}

<style>
	.paint {
		display: inline-block;
		width: var(--space-3);
		height: var(--space-3);
		margin-right: var(--space-1);
		border: var(--map-rule) solid var(--secondary-label);
		border-radius: 50%;
	}
</style>
