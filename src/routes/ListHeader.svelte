<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import { useReturn } from './trails/list-return.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	let { personal = false, children }: { personal?: boolean; children: Snippet } = $props();
	const { visit } = useReturn();
	const trails = visit ? visit.path + (visit.listHash ?? visit.hash) : resolve('/');
</script>

<svelte:head><title>{personal ? t.myHikes : t.trails} · OpenHikes</title></svelte:head>
<nav aria-label={t.hikeLists}>
	{#if personal}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the last trail list has its resolved path and checked fragment -->
		<a id="list-switch" href={trails}>{t.trails}</a>
		<h1 aria-current="page">{t.myHikes}</h1>
	{:else}
		<h1 aria-current="page">{t.trails}</h1>
		<a id="list-switch" href={resolve('/hikes')}>{t.myHikes}</a>
	{/if}
</nav>
{@render children()}
<div class="plans">
	<ActionButton id="make-trail" href={resolve('/make')}>{t.makeTrail}</ActionButton>
	<ActionButton id="import-gpx" href={resolve('/edit')}>{t.importGpx}</ActionButton>
</div>

<style>
	nav,
	.plans {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-2);
	}

	nav {
		background: var(--fill);
		border-radius: var(--radius-control);
	}

	a,
	h1 {
		display: grid;
		place-items: center;
		min-height: var(--tap-target);
		border-radius: var(--radius-control);
		font: var(--text-headline);
		text-align: center;
		overflow-wrap: anywhere;
	}

	a {
		color: var(--accent);
	}

	h1 {
		background: var(--accent);
		color: var(--on-accent);
	}
</style>
