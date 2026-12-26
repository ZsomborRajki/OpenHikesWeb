<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import { draftFragment } from '#lib/maker/draft-link.ts';
	import { LibraryList } from '#lib/library/library-list.svelte.ts';
	import NameField from '#lib/trails/NameField.svelte';
	import type { Place } from '#lib/trails/name-search.ts';
	import { nearbyFrame, trailFragment } from '#lib/trails/trail-address.ts';
	import { searchArea, searchFragment } from '#lib/trails/trail-search-link.ts';
	import { ALL_TRAILS } from '#lib/trails/trail-filters.ts';

	let {
		place = $bindable(),
		navigate
	}: { place: Place | undefined; navigate?: (fragment: string, id?: number) => Promise<void> } =
		$props();
	const { scene, photoSearch, media, readNames, library } = useApp();
	// A visit that never uses search need not open or migrate the library.
	const list = new LibraryList(library);
	let asked = $state(false);
	$effect(() => (asked ? list.watch() : undefined));
	const hikes = $derived(
		list.rows.map((row) => ({
			id: row.address,
			name: row.title,
			notes: row.notes ?? '',
			places: row.placeNames
		}))
	);
	function saved(address: string) {
		void goto(resolve('/hikes/[address]', { address }));
	}
	const id = $props.id();
	let field: ReturnType<typeof NameField>;

	async function go(fragment: string, relation?: number) {
		place = undefined;
		if (navigate) await navigate(fragment, relation);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- append a checked fragment to the resolved list
		else await goto(resolve('/trails') + fragment);
		if (relation === undefined) {
			await tick();
			document.getElementById('trail-results')?.focus();
		}
	}

	function show(result: Place) {
		place = result;
		void tick().then(() => document.getElementById(id)?.focus());
	}

	function nearby(center: Place) {
		const area = searchArea({ center, bounds: nearbyFrame(center) });
		const fragment = searchFragment(area, ALL_TRAILS);
		if (!media.saveData()) photoSearch.request(fragment);
		void go(fragment);
	}
</script>

<NameField
	bind:this={field}
	local={{
		hikes,
		open: saved,
		start: () => {
			asked = true;
		}
	}}
	read={readNames}
	center={scene.area?.center}
	{show}
	open={(trail) => void go(trailFragment(trail), trail.relationId)}
/>
{#if place}
	{@const chosen = place}
	{@const draft = draftFragment({
		stops: [chosen],
		followsPaths: true,
		returnsToStart: false,
		startIsOpen: false
	})}
	<strong>{chosen.name}</strong>
	<ActionRow>
		<ActionButton {id} variant="prominent" onclick={() => nearby(chosen)}>
			Search This Area
		</ActionButton>
		<ActionButton href={resolve('/make') + '#' + draft}>Start a Trail Here</ActionButton>
		<ActionButton
			onclick={() => {
				place = undefined;
				field.focus();
			}}
		>
			Close
		</ActionButton>
	</ActionRow>
{/if}

<style>
	strong {
		overflow-wrap: anywhere;
	}
</style>
