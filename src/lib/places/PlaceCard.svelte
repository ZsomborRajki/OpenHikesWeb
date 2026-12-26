<script lang="ts">
	import { IOS_WAYPOINTS } from '#lib/hikes/gpx/gpx-reader.ts';
	import { tick } from 'svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';

	import { phone, website, placeElevation } from './place-facts.ts';
	import type { PlaceBrowser } from './place-browser.svelte.ts';
	import type { Place } from './place-square.ts';
	import type { Media } from './photos/media.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	const units = useUnits();

	import PlaceSummary from './photos/PlaceSummary.svelte';
	let {
		media,
		browser,
		place,
		findId,
		stop
	}: {
		media: Media;
		browser: PlaceBrowser;
		place: Place;
		findId: string;
		stop?: { message: string; add: (() => void) | null } | undefined;
	} = $props();
	const closeId = $props.id();
	const q = $derived(place.tags.get('wikidata')?.trim());
	let open = $state(true);
	$effect(() => {
		if (!open) {
			browser.open(null);
			// Removing a waypoint can remove the very button that opened the dialog.
			void tick().then(() => {
				if (document.activeElement === document.body) document.getElementById(findId)?.focus();
			});
		}
	});
	const url = $derived(website(place.tags));
	const number = $derived(phone(place.tags));
	const added = $derived(browser.has(place));
	const facts = [
		['ele', 'Elevation'],
		['opening_hours', 'Opening hours'],
		['capacity', 'Capacity'],
		['fee', 'Fee'],
		['drinking_water', 'Drinkable water'],
		['access', 'Access'],
		['operator', 'Operator'],
		['description', 'Description']
	] as const;
	function display(key: string, value: string) {
		const elevation = key === 'ele' ? placeElevation(value) : null;
		return elevation === null ? value : units.format.elevation(elevation);
	}
</script>

<Dialog
	bind:open
	title={place.name}
	message="{place.kind.label} · {place.latitude.toFixed(5)}, {place.longitude.toFixed(5)}"
>
	{#if q && /^Q[1-9]\d{0,9}$/.test(q)}<PlaceSummary {closeId} id={q} {media} />{/if}
	<dl>
		{#each facts as [key, label] (key)}
			{@const value = place.tags.get(key)?.trim()}
			{#if value}<dt>{label}</dt>
				<dd>{display(key, value)}</dd>{/if}
		{/each}
		{#if url}
			<dt>Website</dt>
			<dd>
				<a href={url.href} target="_blank" rel="external noopener noreferrer">{url.hostname}</a>
			</dd>
		{/if}
		{#if number}
			<dt>Phone</dt>
			<dd><a href="tel:{number}">{number}</a></dd>
		{/if}
	</dl>
	{#if stop}<p>{stop.message}</p>{:else if !added && browser.full}<p>
			OpenHikes on iOS reads only the first {IOS_WAYPOINTS} waypoints. This file already has that many
			or more.
		</p>{/if}
	<ActionRow>
		{#if stop}
			<ActionButton
				variant="prominent"
				unavailable={!stop.add}
				onclick={() => {
					stop.add?.();
					open = false;
				}}
			>
				Add Stop
			</ActionButton>
		{:else}
			<ActionButton
				variant="prominent"
				unavailable={!added && browser.full}
				onclick={() => browser.toggle(place)}
			>
				{added ? 'Remove from GPX' : 'Add to GPX'}
			</ActionButton>
		{/if}<ActionButton id={closeId} onclick={() => (open = false)}>Close</ActionButton>
	</ActionRow>
</Dialog>

<style>
	dl {
		display: grid;
		grid-template-columns: minmax(0, auto) minmax(0, 1fr);
		gap: var(--space-2);
		font: var(--text-subheadline);
		text-align: left;
		overflow-wrap: anywhere;
	}

	dl:empty {
		display: none;
	}

	dt {
		color: var(--secondary-label);
	}

	dd {
		margin: 0;
	}

	a {
		color: var(--accent);
		text-decoration: underline;
	}
</style>
