<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { onDestroy } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Dialog from '#lib/design/Dialog.svelte';
	import { isRepresentable, type Coordinate } from '#lib/general/geodesy.ts';
	import type { Locate } from '#lib/map/map-controls.ts';
	import NameField from '#lib/trails/NameField.svelte';
	import type { ReadNames } from '#lib/trails/name-search.ts';
	import { searchedStop, type StopChoice } from './stop-places.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		title: string;
		read: ReadNames;
		center: Coordinate | undefined;
		locate: Locate;
		onPick: (at: StopChoice) => void;
		onClose: () => void;
	}
	let { title, read, center, locate, onPick, onClose }: Props = $props();
	const disclosure = $props.id();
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

<Dialog bind:open {title} message={t.choosePlace}>
	<NameField {read} {center} show={(place) => pick(searchedStop(place))} />
	<ActionButton describedBy={disclosure} unavailable={finding} onclick={() => void here()}>
		{t.myLocation}
	</ActionButton>
	<p id={disclosure}>{t.locationPrivacy}</p>
	<div role="status">
		{#if finding}{t.findingLocation}
		{:else if problem === 'denied'}{t.locationDenied}
		{:else if problem === 'outside'}{t.outsideMap}
		{:else if problem === 'unavailable'}{t.locationServices}{/if}
	</div>
	<ActionButton onclick={() => (open = false)}>{t.cancel}</ActionButton>
</Dialog>

<style>
	p,
	[role='status'] {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}
</style>
