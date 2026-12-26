<script lang="ts">
	import { tick } from 'svelte';
	import Search from '@lucide/svelte/icons/search';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import type { TrailBrowser } from './trail-browser.svelte.ts';
	import TrailSummary from './TrailSummary.svelte';

	interface Props {
		browser: TrailBrowser;
		fromLink: boolean;
		restore: number | undefined;
		open: (id: number) => void;
		point: (id: number | undefined) => void;
		home: string;
	}
	let { fromLink, browser, restore, open, point, home }: Props = $props();
	let status = $state<HTMLDivElement>();
	let hovered = $state<number>();
	let focused = $state<number>();
	$effect(() => {
		point(hovered ?? focused);
	});
	$effect(() => {
		if (restore !== undefined) document.getElementById('trail-' + String(restore))?.focus();
	});

	async function search(): Promise<void> {
		hovered = undefined;
		void browser.search();
		await tick();
		status?.focus();
	}
</script>

<Screen>
	<ScreenHeader
		focusBack={fromLink && restore === undefined}
		title="Trails"
		back={{ href: home, label: 'Shared Hikes' }}
	/>
	<div class="search">
		{#if browser.tooWide}
			<p role="status">Zoom in to search a smaller area.</p>
		{:else if browser.moved}
			<ActionButton
				variant="prominent"
				icon={Search}
				unavailable={browser.moving}
				onclick={() => void search()}
			>
				Search This Area
			</ActionButton>
		{:else if browser.status === 'partial' || browser.status === 'unavailable'}
			<ActionButton unavailable={browser.moving} onclick={() => void search()}>
				Try Again
			</ActionButton>
		{/if}
	</div>
	<div role="status" tabindex="-1" bind:this={status}>
		{#if browser.status === 'looking'}
			{#if !browser.tooWide}Looking for waymarked trails…{/if}
		{:else if browser.status === 'unavailable'}
			We couldn’t search for trails. Check your connection and try again.
		{:else}
			{#if browser.status === 'partial'}<p>
					Some trails may be missing. We couldn’t read the whole area.
				</p>{/if}
			{#if browser.trails.length}
				<p>
					{browser.trails.length}
					{browser.trails.length === 1 ? 'trail' : 'trails'} nearest the center of {browser.moved
						? 'the last search'
						: 'the map'}.
				</p>
			{:else if browser.status === 'whole'}
				{#if browser.moved}
					No waymarked trails in the last search.
				{:else}
					No waymarked trails here. Move the map or zoom out to search another area.
				{/if}
			{/if}
		{/if}
	</div>
	{#if browser.trails.length}
		<GroupedList>
			{#each browser.trails as trail (trail.relationId)}
				<li>
					<button
						type="button"
						class="row"
						id="trail-{trail.relationId}"
						onpointerenter={() => {
							hovered = trail.relationId;
						}}
						onpointerleave={() => {
							hovered = undefined;
						}}
						onfocus={() => {
							hovered = undefined;
							focused = trail.relationId;
						}}
						onblur={() => {
							focused = undefined;
						}}
						onclick={() => open(trail.relationId)}
					>
						<TrailSummary {trail} />
					</button>
				</li>
			{/each}
		</GroupedList>
	{/if}
	<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
</Screen>

<style>
	a {
		justify-self: start;
		color: var(--accent);
		min-height: var(--tap-target);
		font: var(--text-subheadline-strong);
		text-decoration: underline;
	}

	.row {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		text-align: left;
		width: 100%;
		padding: var(--space-3);
	}

	.row:hover,
	.row:focus-visible {
		background: var(--fill);
		outline-offset: calc(-1 * var(--space-1));
	}

	[role='status'] {
		color: var(--secondary-label);
		font: var(--text-subheadline);
	}

	p {
		overflow-wrap: anywhere;
	}

	.search {
		position: sticky;
		top: 0;
		justify-self: center;
		z-index: 1;
	}

	.search:has(p) {
		background: var(--material);
		padding: var(--space-2);
		border-radius: var(--radius-control);
	}

	.search:empty,
	[role='status']:empty {
		display: none;
	}
</style>
