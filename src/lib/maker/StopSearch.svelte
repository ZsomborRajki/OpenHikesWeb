<script lang="ts">
	import { onDestroy } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import { isRepresentable, type Coordinate } from '#lib/general/geodesy.ts';
	import type { Locate } from '#lib/map/map-controls.ts';
	import NameField from '#lib/trails/NameField.svelte';
	import type { ReadNames } from '#lib/trails/name-search.ts';
	import type { StopChoice } from './stop-places.ts';

	interface Props {
		title: string;
		read: ReadNames;
		center: Coordinate | undefined;
		locate: Locate;
		onPick: (at: StopChoice) => void;
		onClose: () => void;
	}
	let { title, read, center, locate, onPick, onClose }: Props = $props();
	let open = $state(true);
	let finding = $state(false);
	let problem = $state<'denied' | 'unavailable' | 'outside'>();
	let active = true;
	onDestroy(() => {
		active = false;
	});
	$effect(() => {
		if (!open) onClose();
	});
	function pick(at: StopChoice) {
		if (!open || !active) return;
		open = false;
		onPick(at);
	}
	async function here() {
		if (finding) return;
		finding = true;
		problem = undefined;
		const fix = await locate();
		if (!open || !active) return;
		finding = false;
		if (typeof fix === 'string') problem = fix;
		else if (!isRepresentable(fix)) problem = 'outside';
		else pick({ latitude: fix.latitude, longitude: fix.longitude });
	}
</script>

<Dialog bind:open {title} message="Choose a place or enter latitude and longitude.">
	<NameField
		{read}
		{center}
		show={(place) =>
			pick({
				...place,
				symbol:
					place.kind === 'hut'
						? 'shelter'
						: place.kind === 'peak' || place.kind === 'pass'
							? 'summit'
							: 'place'
			})}
	/>
	<ActionButton unavailable={finding} onclick={() => void here()}>My Location</ActionButton>
	<p>My Location adds your position to the trail link and GPX file.</p>
	<div role="status">
		{#if finding}Finding your location…
		{:else if problem === 'denied'}Allow location access in your browser’s site settings, then try
			again.
		{:else if problem === 'outside'}Your location is outside the map.
		{:else if problem === 'unavailable'}Check that location services are on, then try again.{/if}
	</div>
	<ActionButton onclick={() => (open = false)}>Cancel</ActionButton>
</Dialog>

<style>
	p,
	[role='status'] {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	[role='status']:empty {
		display: none;
	}
</style>
