<script lang="ts">
	import { placeName } from '#lib/places/place-square.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { IOS_WAYPOINTS } from '#lib/hikes/gpx/gpx-reader.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { PlaceBrowser } from '#lib/places/place-browser.svelte.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	const units = useUnits();
	let { browser, included }: { browser: PlaceBrowser; included: number } = $props();
	const last = $derived(browser.first + browser.rows.length - 1);
</script>

<div class="waypoints">
	{#if included}<p>{fill(t.namedStops, { count: included })}</p>{/if}
	<div role="status">
		{#if browser.status === 'loading'}{t.findingNearby}
		{:else if browser.status === 'tooWide'}{t.tooWide}
		{:else if browser.status === 'unavailable'}{t.nearbyFailed}
		{:else if browser.status === 'partial'}{t.partialPlaces}
		{:else if browser.status === 'ready' && !browser.count}{fill(t.noOtherPlaces, {
				distance: units.format.distance(browser.reach)
			})}{/if}
	</div>
	{#if browser.full && included <= IOS_WAYPOINTS}<p>
			{fill(t.waypointLimit, { limit: IOS_WAYPOINTS })}
		</p>{/if}
	{#if browser.count && included < IOS_WAYPOINTS}
		<details>
			<summary>{language.count(t.selectedWaypoints, browser.added.length)}</summary>
			<p>{fill(t.chooseNearby, { distance: units.format.distance(browser.reach) })}</p>
			{#each browser.rows as row (row.place.id)}
				<label>
					<input
						type="checkbox"
						checked={browser.has(row.place)}
						disabled={browser.full && !browser.has(row.place)}
						onchange={() => browser.toggle(row.place)}
					/>
					<span>
						{placeName(t, row.place)} · {fill(t.along, {
							distance: units.format.distance(row.meters)
						})}
					</span>
				</label>
			{/each}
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
		</details>
	{/if}
</div>

<style>
	.waypoints {
		font: var(--text-footnote);
		text-align: left;
		overflow-wrap: anywhere;
	}

	summary,
	label {
		cursor: pointer;
		min-height: var(--tap-target);
		font: var(--text-subheadline);
	}

	summary {
		padding-block: var(--space-3);
	}

	label {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}

	input {
		accent-color: var(--accent);
	}
</style>
