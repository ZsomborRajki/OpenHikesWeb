<script lang="ts">
	import { placeName } from './place-square.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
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

	const language = useLanguage();
	const t = $derived(language.text);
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

<section aria-label={t.findPlaces}>
	<h2>{t.findPlaces}</h2>
	<ActionRow>
		{#if !stop}<ActionButton id={findId} onclick={() => void browser.search(route, true)}>
				{t.placesAroundTrail}
			</ActionButton>{/if}
		<ActionButton
			id={stop ? findId : findId + '-area'}
			unavailable={!area}
			onclick={() => {
				if (area) void browser.search(areaSearch(area), false);
			}}
		>
			{t.searchArea}
		</ActionButton>
	</ActionRow>
	{#if browser.status !== 'idle'}
		<details>
			<summary>{t.filterKind}</summary>
			<div class="filters">
				{#each KINDS as kind (kind.label)}
					<label>
						<input
							type="checkbox"
							checked={browser.kinds.includes(kind.label)}
							onchange={() => toggle(kind.label)}
						/>{t[kind.message]}
					</label>
				{/each}
			</div>
		</details>
		{#if browser.around}
			<SegmentedControl
				label={t.within}
				{options}
				chosen={String(browser.reach)}
				onChoose={(value) => browser.choose(browser.kinds, Number(value))}
			/>
		{/if}
		<div role="status">
			{#if browser.status === 'loading'}{t.findingPlaces}
			{:else if browser.status === 'tooWide'}{browser.around ? t.tooLarge : t.zoomForPlaces}
			{:else if browser.status === 'unavailable'}{t.placesFailed}
			{:else}
				{#if browser.status === 'partial'}{t.placesPartial}
				{/if}
				{#if !browser.kinds.length}{t.chooseKind}
				{:else if !browser.count}{t.noPlaces}
				{:else}{fill(browser.around ? t.walkingOrder : t.centerOrder, {
						first: browser.first,
						last,
						total: browser.count
					})}
				{/if}
			{/if}
		</div>
		{#if browser.count}
			<GroupedList>
				{#each browser.rows as row (row.place.id)}
					{const place = $derived(row.place)}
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
								{placeName(t, place)}{browser.has(place) ? ' · ' + t.inGpx : ''}
								<small>
									{#if placeName(t, place) !== t[place.kind.message]}{t[place.kind.message]} ·
									{/if}{fill(row.off === null ? t.fromCenter : t.along, {
										distance: units.format.distance(row.meters)
									})}{#if row.off !== null}
										· {fill(t.offTrail, { distance: units.format.distance(row.off) })}{/if}
								</small>
							</span>
						</button>
					</li>
				{/each}
			</GroupedList>
			{#if browser.first > 1 || last < browser.count}
				<ActionRow>
					<ActionButton unavailable={browser.first === 1} onclick={() => browser.page(-1)}>
						{t.previous}
					</ActionButton>
					<ActionButton unavailable={last === browser.count} onclick={() => browser.page(1)}>
						{t.next}
					</ActionButton>
				</ActionRow>
			{/if}
		{/if}
		<p>
			© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
				{t.osmContributors}
			</a>
		</p>
	{/if}
	{#if browser.added.length}
		<details>
			<summary>{fill(t.addedGpx, { count: browser.added.length })}</summary>
			<p>{t.downloadBeforeLeaving}</p>
			{#each browser.added as place (place.id)}
				<button
					type="button"
					aria-haspopup="dialog"
					onclick={(event) => {
						event.currentTarget.focus({ preventScroll: true });
						browser.open(place);
					}}
				>
					{placeName(t, place)}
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
