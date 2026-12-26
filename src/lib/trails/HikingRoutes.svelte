<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import type { RouteSelection } from '#lib/map/map-scene.svelte.ts';
	import type { MarkedRoute } from '#lib/map/routes/route-square.ts';
	import type { TrailAddress } from './trail-address.ts';
	import type { Answer } from './trail-cell-library.ts';

	interface Props {
		sheet: RouteSelection;
		inspect: (address: TrailAddress, signal: AbortSignal) => Promise<Answer>;
		open: (address: TrailAddress) => void;
		close: () => void;
	}
	let { sheet, inspect, open, close }: Props = $props();
	const networks = ['Unclassified', 'Local', 'Regional', 'National', 'International'];
	let shown = $state(true);
	let picked = $state.raw<MarkedRoute>();
	let status = $state<'loading' | 'missing' | 'failed'>('loading');
	const controller = new AbortController();
	async function others() {
		const id = picked?.id;
		picked = undefined;
		await tick();
		if (id) document.getElementById('route-choice-' + String(id))?.focus();
	}
	let done = $state<HTMLButtonElement>();
	$effect(() => {
		if (!shown) void tick().then(close);
	});
	function label(route: MarkedRoute) {
		return [route.name, route.ref].filter(Boolean).join(' · ') || 'Route ' + String(route.id);
	}
	function network(route: MarkedRoute) {
		return (networks[route.network] ?? 'Other') + ' hiking route';
	}
	async function choose(route: MarkedRoute) {
		picked = route;
		status = 'loading';
		const { signal } = controller;
		const coordinate = sheet.at;
		await tick();
		done?.focus();
		const answer = await inspect({ relationId: route.id, coordinate }, signal);
		if (signal.aborted || !shown) return;
		const trail = answer.status === 'unavailable' ? undefined : answer.trails[0];
		if (trail) open(trail);
		else status = answer.status === 'whole' ? 'missing' : 'failed';
	}
	onMount(() => {
		if (sheet.routes.length === 1 && sheet.routes[0]) void choose(sheet.routes[0]);
	});
	onDestroy(() => controller.abort());
</script>

<Dialog
	bind:open={shown}
	title={picked ? label(picked) : 'Hiking Routes'}
	message={picked ? network(picked) : 'Choose a route on this stretch.'}
>
	{#if picked}
		<p role="status">
			{status === 'failed'
				? 'Day hikes couldn’t be checked.'
				: status === 'loading'
					? 'Checking for a day hike…'
					: 'This route has no day hike page.'}
		</p>
		{#if status === 'failed'}
			<ActionButton
				onclick={() => {
					if (picked) void choose(picked);
				}}
			>
				Try Again
			</ActionButton>
		{/if}
		{#if sheet.routes.length > 1 && status !== 'loading'}
			<ActionButton onclick={() => void others()}>Other Routes</ActionButton>
		{/if}
	{:else}
		{#each sheet.routes as route (route.id)}
			<button id="route-choice-{route.id}" type="button" onclick={() => void choose(route)}>
				{label(route)}<small>{network(route)}</small>
			</button>
		{/each}
	{/if}
	<button type="button" class="done" bind:this={done} onclick={() => (shown = false)}>
		Done
	</button>
</Dialog>

<style>
	button {
		min-height: var(--tap-target);
		border-radius: var(--radius-control);
		padding: var(--space-2);
		font: var(--text-headline);
		background: var(--fill);
		overflow-wrap: anywhere;
	}

	button:hover {
		background: var(--fill-pressed);
	}

	.done {
		color: var(--accent);
	}

	p,
	small {
		display: block;
		font: var(--text-footnote);
		color: var(--secondary-label);
	}
</style>
