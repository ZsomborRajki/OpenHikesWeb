<!--
	What to do with the trail drawn: download it as a GPX file, the one way a
	trail made here reaches the app, or throw it away and start over.

	Download asks for a name first, as the app's Save does ("Name Your
	Trail"), its field showing the name the file gets if it is left blank.
	-->
<script lang="ts">
	import { trimmedAsTheAppTrims } from '#lib/general/bounded-text.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { untrack } from 'svelte';
	import type { PlaceBrowser } from '#lib/places/place-browser.svelte.ts';
	import type { SharedPlace } from '#lib/hikes/share-document.ts';
	import { IOS_WAYPOINTS } from '#lib/hikes/gpx/gpx-reader.ts';
	import { isRouting } from './trail-draft.ts';
	import type { TrailMaker } from './trail-maker.svelte.ts';
	import { REACHES } from '#lib/places/place-search.ts';
	import WaypointChoices from './WaypointChoices.svelte';
	import Download from '@lucide/svelte/icons/download';
	import Eraser from '@lucide/svelte/icons/eraser';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import Dialog from '#lib/design/Dialog.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		maker: TrailMaker;
		createPlaces: (count: number) => PlaceBrowser;
		/** Whether there is a line to download: two stops at least. */
		canDownload: boolean;
		/** Whether there is anything to throw away. */
		canStartOver: boolean;
		/** The name the file gets when it is given none, worked out as the dialog opens. */
		defaultTitle: () => string;
		onDownload: (title: string, places: readonly SharedPlace[]) => void;
		onStartOver: () => void;
	}

	let {
		maker,
		createPlaces,
		canDownload,
		canStartOver,
		defaultTitle,
		onDownload,
		onStartOver
	}: Props = $props();

	let naming = $state(false);
	let browser = $state.raw<PlaceBrowser>();
	let acceptPartial = $state(false);
	let acceptLimit = $state(false);
	const pending = $derived(maker.recovery === 'pending');
	const partial = $derived(maker.recovery === 'partial');
	const limited = $derived(maker.waypoints.length > IOS_WAYPOINTS);
	const blocked = $derived(pending || (partial && !acceptPartial) || (limited && !acceptLimit));
	const routing = $derived(isRouting(maker.draft) || !!maker.tracing.pending);
	// A routing answer can replace the temporary straight line while the
	// dialog is open. Never offer stale places from that line.
	$effect(() => {
		if (!naming || routing || pending) return;
		const current = createPlaces(0);
		browser = current;
		untrack(() => {
			current.choose(current.kinds, REACHES[0]);
			void current.search(maker.routeCoordinates, true);
		});
		return () => current.stop();
	});
	$effect(() => {
		const current = browser;
		if (!current || !naming) return;
		const stops = maker.waypoints;
		untrack(() => current.reserve(stops));
	});

	let title = $state('');
	let placeholder = $state('');

	function askForName(): void {
		title = '';
		acceptPartial = false;
		acceptLimit = false;
		placeholder = defaultTitle();
		browser = undefined;
		naming = true;
	}

	function download(event: SubmitEvent): void {
		event.preventDefault();
		if (blocked) return;
		naming = false;
		onDownload(trimmedAsTheAppTrims(title) || placeholder, browser?.waypoints([]) ?? []);
	}
</script>

<div class="actions">
	<ActionRow>
		<ActionButton variant="prominent" icon={Download} disabled={!canDownload} onclick={askForName}>
			{t.downloadGpx}
		</ActionButton>
		<ActionButton
			variant="destructive"
			icon={Eraser}
			disabled={!canStartOver}
			onclick={onStartOver}
		>
			{t.startOver}
		</ActionButton>
	</ActionRow>
	<p class="footnote">{t.openOnIphone}</p>
</div>

<Dialog bind:open={naming} title={t.nameTrail} message={t.nameTrailHint}>
	<form onsubmit={download}>
		<input type="text" aria-label={t.name} maxlength={128} {placeholder} bind:value={title} />
		{#if pending}<p role="status">{t.checkingStops}</p>
		{:else if partial}
			<label>
				<input type="checkbox" bind:checked={acceptPartial} />{t.stopNamesFailed}
			</label>
		{/if}
		{#if limited}
			<label>
				<input type="checkbox" bind:checked={acceptLimit} />{fill(t.downloadWaypoints, {
					count: maker.waypoints.length,
					limit: IOS_WAYPOINTS
				})}
			</label>
		{/if}
		{#if naming && routing}
			<p role="status">{t.waitForWaypoints}</p>
		{:else if naming && browser}
			<WaypointChoices {browser} included={maker.waypoints.length} />
		{/if}
		<div class="choices">
			<ActionButton onclick={() => (naming = false)}>{t.cancel}</ActionButton>
			<ActionButton variant="prominent" disabled={blocked} submit>{t.download}</ActionButton>
		</div>
	</form>
</Dialog>

<style>
	.actions {
		display: grid;
		gap: var(--space-2);
	}

	.footnote {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	form {
		display: grid;
		gap: var(--space-3);
	}

	label {
		font: var(--text-subheadline);
		text-align: left;
	}

	input[type='text'] {
		min-width: 0;
		min-height: var(--tap-target);
		padding: 0 var(--space-3);
		border: 0.5px solid var(--separator);
		border-radius: var(--radius-control);
		background: var(--group);
		font: var(--text-body);
	}

	input::placeholder {
		color: var(--secondary-label);
	}

	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}
</style>
