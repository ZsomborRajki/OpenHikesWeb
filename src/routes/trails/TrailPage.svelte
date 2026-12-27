<script lang="ts">
	import { originalKey } from '#lib/library/new-hike.ts';
	import SaveHike from '../SaveHike.svelte';
	import { edited, waymarked } from '#lib/library/save-copy.svelte.ts';

	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { untrack, onDestroy } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import PlaceSection from '#lib/places/PlaceSection.svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import { editorMap } from '#lib/editor/editor-map-content.ts';
	import EditorScreen from '#lib/editor/EditorScreen.svelte';
	import type { Bounds } from '#lib/general/geodesy.ts';
	import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
	import { hikeMapContent } from '#lib/hikes/hike-map-content.ts';
	import { shadedRuns } from '#lib/hikes/route-shading.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
	import type { TrailAddress } from '#lib/trails/trail-address.ts';
	import type { CuratedTrail } from '#lib/trails/trail-cell-library.ts';
	import TrailDetailScreen from '#lib/trails/TrailDetailScreen.svelte';

	import { trailPhotos } from '#lib/places/photos/selection.ts';
	import PhotoStrip from '#lib/places/photos/PhotoStrip.svelte';

	const language = useLanguage();
	const t = $derived(language.text);
	interface Props {
		address: TrailAddress | null;
		comparing: boolean;
		listed: CuratedTrail | undefined;
		frame: Bounds | null;
		back: () => void;
	}
	let { comparing, address, listed, frame, back }: Props = $props();
	const {
		media,
		createGallery,
		createPlaces,
		scene,
		createTrailDetail,
		editor,
		files,
		routeColoring,
		readWeather
	} = useApp();
	const browser = createPlaces(0);
	onDestroy(() => browser.stop());
	const detail = createTrailDetail();
	const gallery = createGallery();
	$effect(() => {
		const state = detail.state;
		if (state.status !== 'shown' || editing || media.saveData()) return;
		untrack(() => void gallery.search(trailPhotos(state.trail.route)));
		return () => gallery.clear();
	});
	const line = $derived(detail.line);
	const shades = $derived(
		line
			? shadedRuns(
					line.route,
					routeColoring.chosen,
					detail.measurement.status === 'measured' ? detail.measurement.analysis : null
				)
			: []
	);
	const candidate = $derived(waymarked(detail, browser.waypoints([])));
	const waiting = $derived(
		detail.elevationFailed ? t.elevationsFailed : !candidate ? t.waitingMeasurements : ''
	);

	const hike = $derived(line ? hikeMapContent(t, line, shades) : EMPTY_MAP_CONTENT);
	const editing = $derived(
		page.state.editingTrail === true && line !== null && detail.elevation !== 'loading'
	);

	let returning = $state(false);

	function open(): void {
		if (address) void detail.open(address, listed);
	}
	$effect(() => untrack(open));
	onDestroy(() => detail.stop());

	function edit(): void {
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the current address already names the trail
		void goto((page.shallow?.url ?? page.url).href, {
			shallow: true,
			state: { ...page.state, editingTrail: true }
		});
	}

	// An editor takes a snapshot. Later heights must never undo a cut.
	$effect(() => {
		if (!editing) return;
		returning = true;
		untrack(() => {
			if (line) editor.openLine(line, 'trail');
		});
		return () => editor.close();
	});

	$effect(() => {
		if (!line) {
			scene.show({ ...EMPTY_MAP_CONTENT, frame });
			return;
		}

		const content = editing
			? editorMap(t, editor, hike.frame)
			: gallery.withPins(t, browser.withPins(t, hike));
		// A direct address has no previous list camera to preserve.
		scene.show(
			comparing ? { ...content, frame, preview: hike.frame } : content,
			editing ? editor : line
		);
	});
</script>

{#if editing && line}
	<EditorScreen
		{editor}
		back={{ label: line.title, onclick: () => history.back() }}
		onSave={(file) => files.save(file)}
	>
		{#snippet saveCopy()}<SaveHike
				label="saveNew"
				candidate={edited(editor, candidate)}
				{waiting}
			/>{/snippet}
	</EditorScreen>
{:else}
	<TrailDetailScreen
		photoMeters={gallery.marked?.meters}
		{readWeather}
		{detail}
		valid={address !== null}
		{returning}
		back={{ label: page.state.fromLibrary ? t.myHikes : t.trails, onclick: back }}
		retry={open}
		{edit}
		coloring={routeColoring.chosen}
		{shades}
		onColor={(coloring) => routeColoring.choose(coloring)}
		onDownload={() => {
			if (line) files.save(gpxFile({ ...line, places: browser.waypoints(line.places) }));
		}}
		onScrub={(coordinate) => scene.highlightAt(coordinate)}
	>
		{#snippet saveCopy()}<SaveHike
				{candidate}
				{waiting}
				existingKey={address
					? originalKey({ kind: 'trail', relationId: address.relationId })
					: null}
			/>{/snippet}
		{#snippet photos()}<PhotoStrip {gallery} heading={t.trailPhotos} />{/snippet}
		{#snippet places()}{#if line}<PlaceSection
					{media}
					{browser}
					route={line.route}
					area={scene.area}
				/>{/if}{/snippet}
	</TrailDetailScreen>
{/if}
