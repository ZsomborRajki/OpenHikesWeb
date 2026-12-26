<script lang="ts">
	import Blocked from './published/Blocked.svelte';
	import { publicKey } from './published/publication.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { tick } from 'svelte';

	import { APP_STORE_URL } from '#lib/hikes/app-store.ts';
	import Search from '@lucide/svelte/icons/search';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import TrailRows from './TrailRows.svelte';
	import Screen from '#lib/design/Screen.svelte';

	import type { TrailBrowser } from './trail-browser.svelte.ts';
	import TrailFilters from './TrailFilters.svelte';
	import { formatList } from '#lib/general/formatting.ts';

	const language = useLanguage();
	const t = $derived(language.text);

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
		if (minimum !== null) options.push(t.lowerMinimum);
		if (maximum !== null) options.push(t.raiseMaximum);
		if (loops) options.push(t.allShapes);
		if (network) options.push(t.allNetworks);
		if (color) options.push(t.allColors);
		return formatList(options, language.language);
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
			{t.exploreHint}
			<a href={APP_STORE_URL}>{t.getOpenHikes}</a>
		</p>
		{#if browser.nearby}<Blocked blocks={browser.nearby.reader.blocks} />
			{#if browser.nearby.status === 'failed' || browser.nearby.status === 'partial'}
				<p role="status">
					{browser.nearby.status === 'failed' ? t.publishedFailed : t.partialPublished}
				</p>
				<ActionButton onclick={() => browser.nearby?.retry()}>{t.retryPublished}</ActionButton>
			{:else if browser.nearby.status === 'loading'}<p role="status">
					{t.lookingPublished}
				</p>
			{/if}{/if}
		<div class="search">
			{#if browser.tooWide}
				<p role="status">{t.smallerArea}</p>
			{:else if browser.moved}
				<ActionButton
					variant="prominent"
					icon={Search}
					unavailable={browser.moving}
					onclick={() => void search()}
				>
					{t.searchArea}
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
			<ActionButton onclick={() => void search(true)}>{t.tryAgain}</ActionButton>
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
				{#if !browser.tooWide}{t.lookingTrails}{/if}
			{:else if browser.status === 'unavailable'}
				{browser.nearby ? t.waymarkedFailed : t.searchTrailsFailed}
			{:else}
				{#if browser.status === 'partial'}<p>
						{t.partialTrails}
					</p>{/if}
				{#if browser.trails.length}
					<p>
						{language.count(t.matchingTrails, browser.count)}
						{fill(t.showing, {
							count: browser.trails.length.toLocaleString(language.locale),
							order:
								browser.filters.sort === 'distance'
									? browser.moved
										? t.nearSearch
										: t.nearMap
									: browser.filters.sort === 'length'
										? t.shortestFirst
										: t.byName
						})}
					</p>
				{:else if browser.count}
					{t.publishedFull}
				{:else if browser.hasTrails}
					{fill(t.noFiltered, { suggestions: suggestions() })}
				{:else if browser.status === 'whole'}
					{#if browser.moved}
						{t.noLastResults}
					{:else}
						{t.noTrails}
					{/if}
				{/if}
			{/if}
		</div>
		{@render photos()}
		{#if browser.trails.length || browser.nearby?.rows.length}
			<TrailRows {publish} {browser} {open} {point} />
		{/if}
	{/if}
	<a href="https://www.openstreetmap.org/copyright">© {t.osmContributors}</a>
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
