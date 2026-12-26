<script lang="ts">
	import { IOS_WAYPOINTS } from '#lib/hikes/gpx/gpx-reader.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	import type { PlaceBrowser } from '#lib/places/place-browser.svelte.ts';
	const units = useUnits();
	let { browser, included }: { browser: PlaceBrowser; included: number } = $props();
	const last = $derived(browser.first + browser.rows.length - 1);
</script>

<div class="waypoints">
	{#if included}<p>Named stops included as waypoints: {included}.</p>{/if}
	<div role="status">
		{#if browser.status === 'loading'}Finding places near the trail…
		{:else if browser.status === 'tooWide'}This trail is too large to search for more places.
		{:else if browser.status === 'unavailable'}We couldn’t read nearby places. You can still
			download the trail.
		{:else if browser.status === 'partial'}Some places couldn’t be read.
		{:else if browser.status === 'ready' && !browser.count}No other places within {units.format.distance(
				browser.reach
			)} of the trail.{/if}
	</div>
	{#if browser.full && included <= IOS_WAYPOINTS}<p>
			OpenHikes on iOS reads only the first {IOS_WAYPOINTS} waypoints. No more can be added.
		</p>{/if}
	{#if browser.count && included < IOS_WAYPOINTS}
		<details>
			<summary>Nearby waypoints ({browser.added.length} selected)</summary>
			<p>Choose places within {units.format.distance(browser.reach)} of the line.</p>
			{#each browser.rows as row (row.place.id)}
				<label>
					<input
						type="checkbox"
						checked={browser.has(row.place)}
						disabled={browser.full && !browser.has(row.place)}
						onchange={() => browser.toggle(row.place)}
					/>
					<span>{row.place.name} · {units.format.distance(row.meters)} along</span>
				</label>
			{/each}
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
