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
	const press = $derived(touch.current ? 'Tap' : 'Click');

	function captionFor(chosen: RouteColoring, shown: TrailColoringState): string {
		if (chosen === 'off') return 'The line is drawn in one color.';
		const steepness = chosen === 'elevation';
		switch (shown) {
			case 'colored':
				return steepness
					? 'Colors the line by how steep it is, uphill or down.'
					: 'Colors the line by its OpenStreetMap difficulty grade.';
			case 'finding':
				return steepness ? 'Measuring how steep the line is…' : 'Finding the difficulty grades…';
			case 'noLine':
				return 'Put down two stops, and their line is colored.';
			case 'straight':
				return steepness
					? 'Legs drawn straight aren’t colored: nobody walks them as they’re drawn.'
					: 'Legs drawn straight follow no mapped path, so they have no difficulty grade.';
			case 'uncolored':
				return steepness
					? 'The heights along this trail couldn’t be read, so its steepness can’t be shown.'
					: 'No OpenStreetMap difficulty grades were found along this trail.';
		}
	}

	function linkProblemText(problem: DraftLinkProblem): string {
		return problem === 'tooManyStops'
			? 'The trail in this link has more stops than a trail can hold, so the map starts empty.'
			: 'The trail in this link couldn’t be read, so the map starts empty.';
	}

	function placementText(placement: StopPlacement) {
		switch (placement.kind) {
			case 'field':
				return placement.role === 'start' ? 'Start the trail here.' : 'Make this your destination.';
			case 'end':
				return draft.returnsToStart
					? 'Add this stop before the way back.'
					: 'Make this your new destination.';
			case 'leg':
				return (
					'Add this stop between stops ' +
					String(placement.index + 1) +
					' and ' +
					String(((placement.index + 1) % draft.stops.length) + 1) +
					'.'
				);
		}
	}
	const stop = $derived.by(() => {
		const place = places.card;
		if (!place || isFull(draft))
			return { message: 'This trail has reached its stop limit.', add: null };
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
	<ScreenHeader title="New Trail" {back} />

	{#if linkProblem !== null && draft.stops.length === 0}
		<p class="problem" role="alert">{linkProblemText(linkProblem)}</p>
	{/if}

	<div class="setting">
		<div class="group"><Switch label="Draw" on={draw} onChange={onDraw} /></div>
		{#if draw}
			<p class="footnote">
				Drag to draw. Use two fingers to move the map, or the wheel to zoom. Turn Draw off to move a
				pin. You can still add stops with Enter.
			</p>
		{/if}
		<div role="status" class="footnote">
			{#if maker.tracing.problem === 'limit'}
				The line won’t fit in the link. Try a shorter line or remove stops.
			{:else if maker.tracing.problem === 'outside'}
				The line goes beyond the map. Draw closer to the equator.
			{:else if maker.tracing.problem === 'short'}
				Drag farther to draw a line.
			{:else if maker.tracing.pending}
				Finding paths under the line…
			{:else if draft.legs.some((leg) => leg.drawing === 'unavailable')}
				Some paths couldn’t be read. The dashed line stays as drawn.
			{:else if draft.legs.some((leg) => leg.drawing === 'unchecked')}
				The dashed line includes a connection to a stop that may have no path.
			{:else if draft.legs.some((leg) => leg.drawing === 'loose')}
				Dashed stretches stay as drawn. Check for a path before you walk.
			{/if}
		</div>
	</div>

	{#if draft.stops.length === 0}
		<div class="how-to" tabindex="-1" bind:this={howTo}>
			<p>
				Choose a stop below to search by name or coordinates. Zoom in to where you’ll walk, then {`${press.toLowerCase()} the map to add a stop.`}
				Each leg follows the paths mapped in OpenStreetMap.
			</p>
			{#if !touch.current}
				<p class="keys">
					With a keyboard, focus the map, move it with the arrow keys and zoom with + and −, then
					press Enter to put a stop at the ring in its middle.
				</p>
			{/if}
		</div>
	{:else if isFull(draft)}
		<p class="tip">
			This trail has {MAXIMUM_STOPS} stops, as many as its link can hold, so no more can be added.
		</p>
	{:else}
		<p class="tip">
			{draw ? 'Turn Draw off, then drag' : 'Drag'} a stop to move it{touch.current
				? ''
				: ', or focus it and use the arrow keys to move it or Delete to remove it'}.
			{press} the line to put a stop between two others. Where a fainter way runs beside a leg,
			{press.toLowerCase()} it, or its button under the stop, to take it instead.
		</p>
	{/if}

	<HistoryControls model={maker} onRemove={(id) => stops?.removeStop(id)} />

	<MakerStops bind:this={stops} {maker} {press} {onSearch}>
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
				Elevation from <a
					href="https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM"
				>
					Copernicus DEM
				</a>.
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
				label="Follow Paths"
				on={draft.followsPaths}
				onChange={(on) => maker.setFollowsPaths(on)}
			/>
		</div>
		<p class="footnote">
			Legs run along paths mapped in OpenStreetMap. Turn this off to connect stops with straight
			lines. Lines you’ve drawn stay in place.
		</p>
	</div>

	<MakerActions
		{createPlaces}
		{maker}
		canDownload={hasLine}
		canStartOver={draft.stops.length > 0}
		defaultTitle={() => maker.defaultTitle()}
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
