<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import Waymark from './Waymark.svelte';
	import type { CuratedTrail } from './trail-cell-library.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	let { facts, relationId }: Pick<CuratedTrail, 'facts' | 'relationId'> = $props();
</script>

<section aria-labelledby="on-the-trail">
	<h2 id="on-the-trail">{t.onTrail}</h2>
	<dl>
		{#if facts.waymark}<dt>{t.waymark}</dt>
			<dd><Waymark mark={facts.waymark} /></dd>{/if}
		{#if facts.shape}<dt>{t.route}</dt>
			<dd>{facts.shape === 'loop' ? t.loop : t.pointToPoint}</dd>{/if}
		{#if facts.origin}<dt>{t.from}</dt>
			<dd>{facts.origin}</dd>{/if}
		{#if facts.via}<dt>{t.via}</dt>
			<dd>{facts.via}</dd>{/if}
		{#if facts.destination}<dt>{t.to}</dt>
			<dd>{facts.destination}</dd>{/if}
		{#if facts.maintainer}<dt>{t.maintainedBy}</dt>
			<dd>{facts.maintainer}</dd>{/if}
	</dl>
	<p>{t.mappedBy}</p>
	<a href="https://www.openstreetmap.org/relation/{relationId}">
		{t.viewOsm}
	</a>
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
