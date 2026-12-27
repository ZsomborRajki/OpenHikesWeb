<!--
	A trail drawn on the map, stop by stop: the iOS app's New Trail screen
	(TrailDraftView.swift), with place search, map stops and a
	GPX file as the way out.

	In order: how to begin, while nothing is drawn; the stops, and under them
	the worst thing any leg has to say; what the line adds up to; its
	elevation, and what its line is colored by; Follow Paths; and what to do
	with it. Every gesture on the map has a way by the keyboard, and the words
	say both: a pointer's in the words of the reader's own, a click or a tap.
	Start Over leaves the focus on how to begin again.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import LinkedText from '#lib/design/LinkedText.svelte';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { Locate } from '#lib/map/map-controls.ts';
	import type { MapScene } from '#lib/map/map-scene.svelte.ts';
	import type { ReadNames } from '#lib/trails/name-search.ts';
	import type { PlaceBrowser } from '#lib/places/place-browser.svelte.ts';
	import type { SharedPlace } from '#lib/hikes/share-document.ts';
	import PlaceSection from '#lib/places/PlaceSection.svelte';
	import StopSearch from './StopSearch.svelte';
	import { legAtPlace } from './maker-map-content.ts';
	import { tick } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import HistoryControls from '#lib/design/HistoryControls.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import Switch from '#lib/design/Switch.svelte';
	import type { TextFile } from '#lib/general/file-saver.ts';
	import type { Coordinate } from '#lib/general/geodesy.ts';
	import ElevationChart from '#lib/hikes/ElevationChart.svelte';
	import RouteColoringPicker from '#lib/hikes/RouteColoringPicker.svelte';
	import type { RouteColoring } from '#lib/hikes/route-shading.ts';
	import type { ShadedRun } from '#lib/hikes/shaded-run.ts';
	import { MAXIMUM_STOPS, type DraftLinkProblem } from './draft-link.ts';
	import MakerActions from './MakerActions.svelte';
	import MakerFigures from './MakerFigures.svelte';
	import MakerStops from './MakerStops.svelte';
	import { isFull, placementOf, type StopPlacement } from './stop-placement.ts';
	import { canBeSaved } from './trail-draft.ts';
	import type { TrailMaker } from './trail-maker.svelte.ts';
	import { trailColoringState, type TrailColoringState } from './trail-shading.ts';

	import type { Media } from '#lib/places/photos/media.ts';

	const language = useLanguage();
	const t = $derived(language.text);
	interface Props {
		saveCopy?: Snippet;
		draw: boolean;
		onDraw: (on: boolean) => void;
		media: Media;
		places: PlaceBrowser;
		createPlaces: (count: number) => PlaceBrowser;
		scene: MapScene;
		locate: Locate;
		readNames: ReadNames;
		onSearch: () => void;
		maker: TrailMaker;
		/** What the line is colored by. */
		coloring: RouteColoring;
		/** The stretches the map colors the line in, by `coloring`. */
		shades: readonly ShadedRun[];
		/** Why the address's trail could not be drawn, or `null` when it could. */
		linkProblem: DraftLinkProblem | null;
		back: { href: string; label: string } | { onclick: () => void; label: string };
		onColor: (coloring: RouteColoring) => void;
		onSave: (file: TextFile) => void;
		onScrub: (coordinate: Coordinate | null) => void;
	}

	let {
		saveCopy,
		draw,
		onDraw,
		media,
		places,
		createPlaces,
		scene,
		locate,
		readNames,
		onSearch,
		maker,
		coloring,
		shades,
		linkProblem,
		back,
		onColor,
		onSave,
		onScrub
	}: Props = $props();

	/** A touch screen, whose reader taps the map, and has no keyboard to speak of. */
	const touch = new MediaQuery('pointer: coarse');

	let stops = $state<MakerStops>();
	let howTo = $state<HTMLElement>();

	const draft = $derived(maker.draft);
	const hasLine = $derived(canBeSaved(draft));
	const colorState = $derived(trailColoringState(coloring, shades, draft, maker.awaitsHeights));

	function captionFor(chosen: RouteColoring, shown: TrailColoringState): string {
		if (chosen === 'off') return t.oneColor;
		const steepness = chosen === 'elevation';
		switch (shown) {
			case 'colored':
				return steepness ? t.steepnessHint : t.gradeHint;
			case 'finding':
				return steepness ? t.measuringSteepness : t.findingGrades;
			case 'noLine':
				return t.twoStops;
			case 'straight':
				return steepness ? t.straightColor : t.straightGrades;
			case 'uncolored':
				return steepness ? t.noTrailHeights : t.noTrailGrades;
		}
	}

	function linkProblemText(problem: DraftLinkProblem): string {
		return problem === 'tooManyStops' ? t.tooManyStops : t.trailUnreadable;
	}

	function placementText(placement: StopPlacement) {
		switch (placement.kind) {
			case 'field':
				return placement.role === 'start' ? t.startHere : t.destinationHere;
			case 'end':
				return draft.returnsToStart ? t.beforeReturn : t.newDestinationHere;
			case 'leg':
				return fill(t.addBetween, {
					first: placement.index + 1,
					second: ((placement.index + 1) % draft.stops.length) + 1
				});
		}
	}
	const stop = $derived.by(() => {
		const place = places.card;
		if (!place || isFull(draft)) return { message: t.stopLimit, add: null };
		const placement = placementOf(
			draft,
			legAtPlace(draft, scene.content.lines, place, scene.camera)
		);
		return {
			message: placementText(placement),
			add: () => maker.chooseStop({ ...place, symbol: place.kind.symbol }, placement)
		};
	});

	function download(title: string, additional: readonly SharedPlace[]): void {
		const outcome = maker.download(title, additional);
		if (outcome.ok) onSave(outcome.file);
	}

	/** Throws the drawing away, and leaves the focus on how to begin again. */
	async function startOver(): Promise<void> {
		maker.clear();
		await tick();
		howTo?.focus();
	}
</script>

<Screen>
	<ScreenHeader title={t.newTrail} {back} />

	{#if linkProblem !== null && draft.stops.length === 0}
		<p class="problem" role="alert">{linkProblemText(linkProblem)}</p>
	{/if}

	<div class="setting">
		<div class="group"><Switch label={t.draw} on={draw} onChange={onDraw} /></div>
		{#if draw}
			<p class="footnote">
				{t.drawHint}
			</p>
		{/if}
		<div role="status" class="footnote">
			{#if maker.tracing.problem === 'limit'}
				{t.lineTooLong}
			{:else if maker.tracing.problem === 'outside'}
				{t.beyondMap}
			{:else if maker.tracing.problem === 'short'}
				{t.dragFarther}
			{:else if maker.tracing.pending}
				{t.findingDrawnPaths}
			{:else if draft.legs.some((leg) => leg.drawing === 'unavailable')}
				{t.dashedUnreadable}
			{:else if draft.legs.some((leg) => leg.drawing === 'unchecked')}
				{t.dashedStop}
			{:else if draft.legs.some((leg) => leg.drawing === 'loose')}
				{t.dashedHint}
			{/if}
		</div>
	</div>

	{#if draft.stops.length === 0}
		<div class="how-to" tabindex="-1" bind:this={howTo}>
			<p>
				{touch.current ? t.tapAdd : t.clickAdd}
				{t.legsHint}
			</p>
			{#if !touch.current}
				<p class="keys">
					{t.keyboardStops}
				</p>
			{/if}
		</div>
	{:else if isFull(draft)}
		<p class="tip">
			{fill(t.fullTrail, { limit: MAXIMUM_STOPS })}
		</p>
	{:else}
		<p class="tip">
			{#if touch.current}{draw ? t.drawDragStop : t.dragStop} {t.tapBetween}{:else}{draw
					? t.drawDragStopKeys
					: t.dragStopKeys}
				{t.clickBetween}{/if}
		</p>
	{/if}

	<HistoryControls {t} model={maker} onRemove={(id) => stops?.removeStop(id)} />

	<MakerStops bind:this={stops} {maker} touch={touch.current} {onSearch}>
		{#snippet search(title, onPick, onClose)}
			<StopSearch
				{title}
				read={readNames}
				center={scene.area?.center}
				{locate}
				{onPick}
				{onClose}
			/>
		{/snippet}
	</MakerStops>
	<PlaceSection {media} browser={places} route={maker.routeCoordinates} area={scene.area} {stop} />

	{#if hasLine}
		<MakerFigures figures={maker.figures} isMeasuring={maker.isMeasuring} />
	{/if}

	{#if maker.profile !== null}
		<div class="elevation">
			<ElevationChart
				profile={maker.profile}
				{shades}
				color="var(--route-color)"
				subject="trail"
				{onScrub}
			/>
			<p class="credit">
				<LinkedText text={t.elevationCredit}>
					{#snippet source()}<a
							href="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM"
						>
							Copernicus DEM
						</a>{/snippet}
				</LinkedText>
			</p>
		</div>
	{/if}
	<RouteColoringPicker
		{coloring}
		outcome={colorState === 'colored' || colorState === 'finding' ? colorState : 'uncolored'}
		hasHeights={maker.profile !== null}
		caption={captionFor(coloring, colorState)}
		onChoose={onColor}
	/>

	<div class="setting">
		<div class="group">
			<Switch
				label={t.followPaths}
				on={draft.followsPaths}
				onChange={(on) => maker.setFollowsPaths(on)}
			/>
		</div>
		<p class="footnote">
			{t.followHint}
		</p>
	</div>

	<MakerActions
		{createPlaces}
		{maker}
		canDownload={hasLine}
		canStartOver={draft.stops.length > 0}
		defaultTitle={() => maker.defaultTitle(t.defaultTrail, language.locale)}
		onDownload={download}
		onStartOver={() => void startOver()}
	/>
	{@render saveCopy?.()}
</Screen>

<style>
	.problem {
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-control);
		background: var(--fill);
		color: var(--destructive);
		font: var(--text-subheadline);
	}

	.how-to {
		display: grid;
		gap: var(--space-2);
		font: var(--text-body);
	}

	.keys,
	.tip,
	.footnote,
	.credit {
		color: var(--secondary-label);
		font: var(--text-footnote);
	}

	.elevation {
		display: grid;
		gap: var(--space-1);
	}

	.credit a {
		text-decoration: underline;
	}

	.setting {
		display: grid;
		gap: var(--space-1);
	}

	.group {
		border-radius: var(--radius-group);
		background: var(--group);
	}

	.footnote {
		padding: 0 var(--space-4);
	}
</style>
