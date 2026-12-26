<script lang="ts">
	import Waymark from './Waymark.svelte';
	import type { CuratedTrail } from './trail-cell-library.ts';
	let { facts, relationId }: Pick<CuratedTrail, 'facts' | 'relationId'> = $props();
</script>

<section aria-labelledby="on-the-trail">
	<h2 id="on-the-trail">On the Trail</h2>
	<dl>
		{#if facts.waymark}<dt>Waymark</dt>
			<dd><Waymark mark={facts.waymark} /></dd>{/if}
		{#if facts.shape}<dt>Route</dt>
			<dd>{facts.shape === 'loop' ? 'Loop' : 'Point to point'}</dd>{/if}
		{#if facts.origin}<dt>From</dt>
			<dd>{facts.origin}</dd>{/if}
		{#if facts.via}<dt>Via</dt>
			<dd>{facts.via}</dd>{/if}
		{#if facts.destination}<dt>To</dt>
			<dd>{facts.destination}</dd>{/if}
		{#if facts.maintainer}<dt>Maintained by</dt>
			<dd>{facts.maintainer}</dd>{/if}
	</dl>
	<p>OpenStreetMap contributors mapped this route.</p>
	<a href="https://www.openstreetmap.org/relation/{relationId}"> View on OpenStreetMap </a>
</section>

<style>
	section {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}

	dl {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr);
		gap: var(--space-2) var(--space-3);
		font: var(--text-subheadline);
	}

	section p {
		font: var(--text-subheadline);
	}

	dt,
	section p {
		color: var(--secondary-label);
	}

	dd {
		margin: 0;
		overflow-wrap: anywhere;
	}

	a {
		display: flex;
		align-items: center;
		min-height: var(--tap-target);
		color: var(--accent);
		text-decoration: underline;
		font: var(--text-subheadline-strong);
	}
</style>
