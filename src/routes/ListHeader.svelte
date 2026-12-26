<script lang="ts">
	import type { Snippet } from 'svelte';
	import { resolve } from '$app/paths';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import { useReturn } from './trails/list-return.ts';

	let { personal = false, children }: { personal?: boolean; children: Snippet } = $props();
	const { visit } = useReturn();
	const trails = visit ? visit.path + (visit.listHash ?? visit.hash) : resolve('/');
</script>

<svelte:head><title>{personal ? 'My Hikes' : 'Trails'} · OpenHikes</title></svelte:head>
<nav aria-label="Hike lists">
	{#if personal}
		<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the last trail list has its resolved path and checked fragment -->
		<a id="list-switch" href={trails}>Trails</a>
		<h1 aria-current="page">My Hikes</h1>
	{:else}
		<h1 aria-current="page">Trails</h1>
		<a id="list-switch" href={resolve('/hikes')}>My Hikes</a>
	{/if}
</nav>
{@render children()}
<div class="plans">
	<ActionButton id="make-trail" href={resolve('/make')}>Make a Trail</ActionButton>
	<ActionButton id="import-gpx" href={resolve('/edit')}>Import GPX</ActionButton>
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
