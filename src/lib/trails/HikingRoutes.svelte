<script lang="ts">
	import { onDestroy, onMount, tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import SegmentedControl from '#lib/design/SegmentedControl.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import type { MapScene } from '#lib/map/map-scene.svelte.ts';
	import type { MarkedRoute } from '#lib/map/routes/route-square.ts';
	import type { TrailAddress } from './trail-address.ts';
	import type { Answer } from './trail-cell-library.ts';

	interface Props {
		scene: MapScene;
		sheet: NonNullable<MapScene['routeSheet']>;
		inspect: (address: TrailAddress, signal: AbortSignal) => Promise<Answer>;
		open: (address: TrailAddress) => void;
		close: () => void;
	}
	let { scene, sheet, inspect, open, close }: Props = $props();
	const networks = ['Unclassified', 'Local', 'Regional', 'National', 'International'];
	let shown = $state(true);
	let enabled = $state(true);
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
		if (!('at' in sheet)) return;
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
		if ('layer' in sheet) enabled = sheet.layer?.enabled ?? false;
		else if (sheet.routes.length === 1 && sheet.routes[0]) void choose(sheet.routes[0]);
	});
	onDestroy(() => controller.abort());
	function toggle() {
		if ('layer' in sheet && sheet.layer) {
			enabled = !enabled;
			sheet.layer.setEnabled(enabled);
		}
	}
</script>

{#if 'layer' in sheet}
	<Dialog
		bind:open={shown}
		title="Map Modes"
		message="Automatic follows your browser’s appearance."
	>
		<SegmentedControl
			label="Map appearance"
			options={[
				{ value: 'automatic', label: 'Automatic' },
				{ value: 'light', label: 'Light' },
				{ value: 'dark', label: 'Dark' }
			] as const}
			chosen={scene.appearance}
			onChoose={(value) => scene.setAppearance(value)}
		/>
		{#if sheet.layer}
			<button class="toggle" type="button" role="switch" aria-checked={enabled} onclick={toggle}>
				Hiking Routes <span aria-hidden="true">{enabled ? 'On' : 'Off'}</span>
			</button>
			<p>
				Marked trails from OpenStreetMap drawn in the style of <a
					href="https://hiking.waymarkedtrails.org/"
					target="_blank"
					rel="noopener noreferrer"
				>
					Waymarked Trails
				</a>.
			</p>
			<p>
				Zoom in to see more routes. When you’re not drawing or editing, select a line to see its
				name. For a small pan, hold Shift and press an arrow key. Press Enter to select a line under
				the ring.
			</p>
		{/if}
		<ActionButton onclick={() => (shown = false)}>Done</ActionButton>
	</Dialog>
{:else}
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
{/if}

<style>
	button {
		min-height: var(--tap-target);
		border-radius: var(--radius-control);
		padding: var(--space-2);
		font: var(--text-headline);
		background: var(--fill);
		overflow-wrap: anywhere;
	}

	a {
		text-decoration: underline;
	}

	button:hover {
		background: var(--fill-pressed);
	}

	.toggle {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}

	.toggle[aria-checked='true'] span,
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
