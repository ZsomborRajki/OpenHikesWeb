<script lang="ts">
	import { placeName } from './place-square.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { IOS_WAYPOINTS } from '#lib/hikes/gpx/gpx-reader.ts';
	import { tick } from 'svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';

	import { phone, website, placeElevation, placeFact } from './place-facts.ts';
	import type { PlaceBrowser } from './place-browser.svelte.ts';
	import type { Place } from './place-square.ts';
	import type { Media } from './photos/media.ts';
	import { useUnits } from '#lib/general/unit-settings.svelte.ts';
	const units = useUnits();

	import PlaceSummary from './photos/PlaceSummary.svelte';

	const language = useLanguage();
	const t = $derived(language.text);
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
	const facts = $derived([
		['ele', t.elevation],
		['opening_hours', t.openingHours],
		['capacity', t.capacity],
		['fee', t.fee],
		['drinking_water', t.drinkableWater],
		['access', t.access],
		['operator', t.operator],
		['description', t.description]
	] as const);
	function display(key: string, value: string) {
		const elevation = key === 'ele' ? placeElevation(value) : null;
		return elevation === null ? placeFact(t, key, value) : units.format.elevation(elevation);
	}
</script>

<Dialog
	bind:open
	title={placeName(t, place)}
	message="{t[place.kind.message]} · {place.latitude.toFixed(5)}, {place.longitude.toFixed(5)}"
>
	{#if q && /^Q[1-9]\d{0,9}$/.test(q)}<PlaceSummary {closeId} id={q} {media} />{/if}
	<dl>
		{#each facts as [key, label] (key)}
			{const value = $derived(place.tags.get(key)?.trim())}
			{#if value}<dt>{label}</dt>
				<dd>{display(key, value)}</dd>{/if}
		{/each}
		{#if url}
			<dt>{t.website}</dt>
			<dd>
				<a href={url.href} target="_blank" rel="external noopener noreferrer">{url.hostname}</a>
			</dd>
		{/if}
		{#if number}
			<dt>{t.phone}</dt>
			<dd><a href="tel:{number}">{number}</a></dd>
		{/if}
	</dl>
	{#if stop}<p>{stop.message}</p>{:else if !added && browser.full}<p>
			{fill(t.fileFull, { limit: IOS_WAYPOINTS })}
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
				{t.addStop}
			</ActionButton>
		{:else}
			<ActionButton
				variant="prominent"
				unavailable={!added && browser.full}
				onclick={() => browser.toggle(place)}
			>
				{added ? t.removeGpx : t.addGpx}
			</ActionButton>
		{/if}<ActionButton id={closeId} onclick={() => (open = false)}>{t.close}</ActionButton>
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
