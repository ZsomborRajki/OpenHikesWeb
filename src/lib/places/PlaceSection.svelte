<script lang="ts">
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import SegmentedControl from '#lib/design/SegmentedControl.svelte';
	import GroupedList from '#lib/design/GroupedList.svelte';

	import type { RoutePoint } from '#lib/hikes/route.ts';
	import type { MapArea } from '#lib/map/map-surface.ts';
	import type { PlaceBrowser } from './place-browser.svelte.ts';
	import { areaSearch, REACHES } from './place-search.ts';
	import { KINDS } from './place-square.ts';
	import PlaceCard from './PlaceCard.svelte';
	import type { Media } from './photos/media.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	const units = useUnits();

	interface Props {
		media: Media;
		stop?: { message: string; add: (() => void) | null };
		browser: PlaceBrowser;
		route: readonly RoutePoint[];
		area: MapArea | undefined;
	}
	let { media, browser, route, area, stop }: Props = $props();
	const findId = $props.id();
	const options = $derived(
		REACHES.map((meters) => ({
			label: units.format.distance(meters),
			value: String(meters)
		}))
	);
	function toggle(kind: string) {
		const kinds = browser.kinds;
		browser.choose(
			kinds.includes(kind) ? kinds.filter((k) => k !== kind) : [...kinds, kind],
			browser.reach
		);
	}
	const last = $derived(browser.first + browser.rows.length - 1);
</script>

<section aria-label="Find Places">
	<h2>Find Places</h2>
	<ActionRow>
		{#if !stop}<ActionButton id={findId} onclick={() => void browser.search(route, true)}>
				Places Around Trail
			</ActionButton>{/if}
		<ActionButton
			id={stop ? findId : findId + '-area'}
			unavailable={!area}
			onclick={() => {
				if (area) void browser.search(areaSearch(area), false);
			}}
		>
			Search This Area
		</ActionButton>
	</ActionRow>
	{#if browser.status !== 'idle'}
		<details>
			<summary>Filter by kind</summary>
			<div class="filters">
				{#each KINDS as kind (kind.label)}
					<label>
						<input
							type="checkbox"
							checked={browser.kinds.includes(kind.label)}
							onchange={() => toggle(kind.label)}
						/>{kind.label}
					</label>
				{/each}
			</div>
		</details>
		{#if browser.around}
			<SegmentedControl
				label="Within"
				{options}
				chosen={String(browser.reach)}
				onChoose={(value) => browser.choose(browser.kinds, Number(value))}
			/>
		{/if}
		<div role="status">
			{#if browser.status === 'loading'}Finding places…
			{:else if browser.status === 'tooWide'}{browser.around
					? 'This trail is too large to search. Zoom in and choose Search This Area.'
					: 'Zoom in, then search this area again.'}
			{:else if browser.status === 'unavailable'}We couldn’t read places. Check your connection and
				search again.
			{:else}
				{#if browser.status === 'partial'}Some places couldn’t be read. Search again to retry.
				{/if}
				{#if !browser.kinds.length}Choose a kind of place.
				{:else if !browser.count}No matching places. Try another area or change the filters.
				{:else}Showing {browser.first}–{last} of {browser.count}
					{browser.around ? 'in walking order' : 'by distance from the search center'}.
				{/if}
			{/if}
		</div>
		{#if browser.count}
			<GroupedList>
				{#each browser.rows as row (row.place.id)}
					{@const place = row.place}
					<li>
						<button
							type="button"
							aria-haspopup="dialog"
							onclick={(event) => {
								event.currentTarget.focus({ preventScroll: true });
								browser.open(place);
							}}
						>
							<img alt="" src="/map/icons/carto-{place.kind.icon}.svg" />
							<span>
								{place.name}{browser.has(place) ? ' · In GPX' : ''}
								<small>
									{place.name === place.kind.label
										? ''
										: place.kind.label + ' · '}{units.format.distance(row.meters)}
									{row.off === null ? 'from center' : 'along'}{row.off === null
										? ''
										: ' · ' + units.format.distance(row.off) + ' off trail'}
								</small>
							</span>
						</button>
					</li>
				{/each}
			</GroupedList>
			{#if browser.first > 1 || last < browser.count}
				<ActionRow>
					<ActionButton unavailable={browser.first === 1} onclick={() => browser.page(-1)}>
						Previous
					</ActionButton>
					<ActionButton unavailable={last === browser.count} onclick={() => browser.page(1)}>
						Next
					</ActionButton>
				</ActionRow>
			{/if}
		{/if}
		<p>
			© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
				OpenStreetMap contributors
			</a>
		</p>
	{/if}
	{#if browser.added.length}
		<details>
			<summary>Added to GPX ({browser.added.length})</summary>
			<p>Download the GPX before leaving this hike to keep these waypoints.</p>
			{#each browser.added as place (place.id)}
				<button
					type="button"
					aria-haspopup="dialog"
					onclick={(event) => {
						event.currentTarget.focus({ preventScroll: true });
						browser.open(place);
					}}
				>
					{place.name}
				</button>
			{/each}
		</details>
	{/if}
	{#if browser.card}
		<PlaceCard {media} {stop} {browser} place={browser.card} {findId} />
	{/if}
</section>

<style>
	section {
		display: grid;
		gap: var(--space-2);
		min-width: 0;
	}

	h2 {
		font: var(--text-headline);
	}

	summary,
	label,
	button {
		cursor: pointer;
		min-height: var(--tap-target);
		font: var(--text-subheadline);
	}

	summary {
		padding-block: var(--space-3);
	}

	.filters {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	label,
	button {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		overflow-wrap: anywhere;
	}

	input {
		accent-color: var(--accent);
	}

	button {
		padding: var(--space-3);
		text-align: left;
		width: 100%;
		font: var(--text-subheadline-strong);
	}

	button:focus-visible {
		outline-offset: calc(-1 * var(--space-1));
	}

	img {
		width: var(--space-5);
		height: var(--space-5);
	}

	button:hover {
		background: var(--fill);
	}

	small,
	p,
	[role='status'] {
		display: block;
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	a {
		color: inherit;
		text-decoration: underline;
	}
</style>
