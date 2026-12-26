<script lang="ts">
	import { resolve } from '$app/paths';
	import { tick, onMount } from 'svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import { draftFragment } from '#lib/maker/draft-link.ts';
	import NameField from '#lib/trails/NameField.svelte';
	import type { Place } from '#lib/trails/name-search.ts';
	import { nearbyFrame, trailFragment } from '#lib/trails/trail-address.ts';
	import { searchArea, searchFragment } from '#lib/trails/trail-search-link.ts';
	import { ALL_TRAILS } from '#lib/trails/trail-filters.ts';

	let {
		focus,
		place = $bindable(),
		navigate
	}: {
		focus: boolean;
		place: Place | undefined;
		navigate: (fragment: string, id?: number) => Promise<void>;
	} = $props();
	const { scene, photoSearch, media, readNames } = useApp();
	const id = $props.id();
	let field: ReturnType<typeof NameField>;

	onMount(() => {
		if (focus) field.focus();
	});
	async function go(fragment: string, relation?: number) {
		place = undefined;
		await navigate(fragment, relation);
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
		<ActionButton id="start-here" href={resolve('/make') + '#' + draft}>
			Start a Trail Here
		</ActionButton>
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
