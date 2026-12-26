<script lang="ts">
	import Blocked from './published/Blocked.svelte';
	import { publicKey } from './published/publication.ts';
	import { tick } from 'svelte';

	import { APP_STORE_URL } from '#lib/hikes/app-store.ts';
	import Search from '@lucide/svelte/icons/search';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import TrailRows from './TrailRows.svelte';
	import Screen from '#lib/design/Screen.svelte';

	import type { TrailBrowser } from './trail-browser.svelte.ts';
	import TrailFilters from './TrailFilters.svelte';
	import { formatList } from '#lib/general/formatting.ts';

	interface Props {
		photos: import('svelte').Snippet;
		searchPhotos: () => void;
		header: import('svelte').Snippet;
		previewing: boolean;
		browser: TrailBrowser;
		publish: (id: string) => void;
		write: () => void;
		restore: (() => boolean) | undefined;
		open: (id: number) => void;
		point: (id: number | undefined) => void;
	}
	let {
		publish,
		photos,
		searchPhotos,
		header,
		previewing,
		browser,
		write,
		restore,
		open,
		point
	}: Props = $props();
	let status = $state<HTMLDivElement>();
	let awaitingRow = $state(false);
	// The status holds focus while the list loads. Leave a reader who
	// moved on during the request where they are.
	$effect(() => {
		if (!awaitingRow || browser.status === 'looking' || browser.nearby?.status === 'loading')
			return;
		awaitingRow = false;
		const hike = browser.nearby?.rows[0];
		if (hike && document.activeElement === status) {
			document.getElementById(publicKey(hike.id))?.focus();
			return;
		}
		const first = browser.trails[0];
		if (first && document.activeElement === status)
			document.getElementById('trail-' + String(first.relationId))?.focus();
	});
	$effect(() => {
		restore?.();
	});

	function suggestions() {
		const { minimum, maximum, loops, network, color } = browser.filters;
		const options = [];
		if (minimum !== null) options.push('lower the minimum length');
		if (maximum !== null) options.push('raise the maximum length');
		if (loops) options.push('turn off “Loops only”');
		if (network) options.push('choose all networks');
		if (color) options.push('choose all waymark colors');
		return formatList(options);
	}

	async function search(retry = false): Promise<void> {
		point(undefined);
		if (retry) void browser.retry();
		else {
			void browser.search();
			searchPhotos();
			write();
		}
		await tick();
		status?.focus();
	}
</script>

<Screen>
	{@render header()}
	{#if !previewing}
		<p class="intro">
			Explore trails or draw your own. The full address shares the area or drawing after #. My Hikes
			keeps only the copies you save in this browser. Save or download GPX edits before leaving or
			reloading.
			<a href={APP_STORE_URL}>Get OpenHikes</a>
		</p>
		{#if browser.nearby}<Blocked blocks={browser.nearby.reader.blocks} />
			{#if browser.nearby.status === 'failed' || browser.nearby.status === 'partial'}
				<p role="status">
					{browser.nearby.status === 'failed'
						? 'We couldn’t search published hikes.'
						: 'Some published hikes or routes may be missing.'}
				</p>
				<ActionButton onclick={() => browser.nearby?.retry()}>Retry Published Hikes</ActionButton>
			{:else if browser.nearby.status === 'loading'}<p role="status">
					Looking for published hikes…
				</p>
			{/if}{/if}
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
			{/if}
		</div>
		{#if browser.fragment}
			<TrailFilters
				filters={browser.filters}
				choose={(filters) => {
					point(undefined);
					browser.choose(filters);
					write();
				}}
			/>
		{/if}
		{#if browser.status === 'partial' || browser.status === 'unavailable'}
			<ActionButton onclick={() => void search(true)}>Try Again</ActionButton>
		{/if}
		<div
			id="trail-results"
			role="status"
			tabindex="-1"
			bind:this={status}
			onfocus={() => {
				awaitingRow = true;
			}}
			onblur={() => {
				awaitingRow = false;
			}}
		>
			{#if browser.status === 'looking'}
				{#if !browser.tooWide}Looking for waymarked trails…{/if}
			{:else if browser.status === 'unavailable'}
				{browser.nearby
					? 'We couldn’t search for waymarked trails.'
					: 'We couldn’t search for trails.'} Check your connection and try again.
			{:else}
				{#if browser.status === 'partial'}<p>
						Some trails may be missing. We couldn’t read the whole area.
					</p>{/if}
				{#if browser.trails.length}
					<p>
						{browser.count.toLocaleString()}
						{browser.count === 1 ? 'trail matches' : 'trails match'}. Showing {browser.trails
							.length}
						{#if browser.filters.sort === 'distance'}nearest the center of {browser.moved
								? 'the last search'
								: 'the map'}{:else if browser.filters.sort === 'length'}by length, shortest first{:else}by
							name{/if}.
					</p>
				{:else if browser.count}
					Published hikes fill this page. Zoom in to see waymarked trails.
				{:else if browser.hasTrails}
					No trails match. Try changing the filters. You can {suggestions()}.
				{:else if browser.status === 'whole'}
					{#if browser.moved}
						No waymarked trails in the last search.
					{:else}
						No waymarked trails here. Move the map or zoom out to search another area.
					{/if}
				{/if}
			{/if}
		</div>
		{@render photos()}
		{#if browser.trails.length || browser.nearby?.rows.length}
			<TrailRows {publish} {browser} {open} {point} />
		{/if}
	{/if}
	<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>
</Screen>

<style>
	.intro {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	a {
		justify-self: start;
		color: var(--accent);
		min-height: var(--tap-target);
		font: var(--text-subheadline-strong);
		text-decoration: underline;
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
