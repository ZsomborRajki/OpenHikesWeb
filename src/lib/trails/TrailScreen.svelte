<script lang="ts">
	import { tick } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import Search from '@lucide/svelte/icons/search';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import type { TrailBrowser } from './trail-browser.svelte.ts';
	import type { CuratedTrail } from './trail-cell-library.ts';
	import TrailSummary from './TrailSummary.svelte';

	interface Props {
		browser: TrailBrowser;
		selected: CuratedTrail | undefined;
		open: (id: number) => void;
		point: (id: number | undefined) => void;
		back: () => void;
		home: string;
	}
	let { browser, selected, open, point, back, home }: Props = $props();
	let last: number | undefined;
	let close = $state<HTMLButtonElement>();
	let status = $state<HTMLDivElement>();
	let hovered = $state<number>();
	let focused = $state<number>();
	$effect(() => {
		point(selected ? undefined : (hovered ?? focused));
	});
	$effect(() => {
		if (selected) {
			last = selected.relationId;
			hovered = undefined;
			focused = undefined;
			close?.focus();
		} else if (last !== undefined) {
			document.getElementById('trail-' + String(last))?.focus();
			last = undefined;
		}
	});

	async function search(): Promise<void> {
		hovered = undefined;
		void browser.search();
		await tick();
		status?.focus();
	}
</script>

<Screen>
	{#if selected}
		<button type="button" class="back" bind:this={close} onclick={back}>
			<ChevronLeft size={20} aria-hidden="true" />Trails
		</button>
		<ScreenHeader title={selected.name} />
		<div class="summary"><TrailSummary trail={selected} showName={false} /></div>
		{#if selected.facts.shape}<p>
				{selected.facts.shape === 'loop' ? 'Loop' : 'Point to point'}
			</p>{/if}
		{#if selected.facts.origin}<p>From {selected.facts.origin}</p>{/if}
		{#if selected.facts.destination}<p>To {selected.facts.destination}</p>{/if}
		{#if selected.facts.maintainer}<p>Maintained by {selected.facts.maintainer}</p>{/if}
		<a href="https://www.openstreetmap.org/relation/{selected.relationId}">View on OpenStreetMap</a>
	{:else}
		<ScreenHeader title="Trails" back={{ href: home, label: 'Shared Hikes' }} />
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
	{/if}
</Screen>

<style>
	.back,
	.row,
	.summary {
		display: flex;
		align-items: center;
	}

	.back,
	a {
		justify-self: start;
		color: var(--accent);
		min-height: var(--tap-target);
	}

	a {
		font: var(--text-subheadline-strong);
		text-decoration: underline;
	}

	.row,
	.summary {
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
