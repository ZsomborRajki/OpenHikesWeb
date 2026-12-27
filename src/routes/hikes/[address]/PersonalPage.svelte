<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { onDestroy, untrack } from 'svelte';
	import { listBack, useReturn } from '../../trails/list-return.ts';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { useApp } from '#lib/app/app-context.ts';
	import { PersonalHike } from '#lib/library/personal-hike.svelte.ts';
	import { editedHike } from '#lib/library/route-change.ts';
	import TrailFacts from '#lib/trails/TrailFacts.svelte';
	import OfflineMap from '#lib/library/OfflineMap.svelte';
	import ShareLink from '#lib/library/ShareLink.svelte';
	import HikeTools from '#lib/library/HikeTools.svelte';
	import LibraryProblem from '#lib/library/LibraryProblem.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import PlaceSection from '#lib/places/PlaceSection.svelte';
	import HikeScreen from '#lib/hikes/HikeScreen.svelte';
	import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
	import { hikeMapContent } from '#lib/hikes/hike-map-content.ts';
	import { shadedRuns } from '#lib/hikes/route-shading.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
	import { preservesUntimedWalk } from '#lib/editor/edit-session.ts';
	import EditorScreen from '#lib/editor/EditorScreen.svelte';
	import { editorMap, openingFrame } from '#lib/editor/editor-map-content.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	let { address }: { address: string } = $props();
	const {
		sharing,
		maps,
		library,
		actions,
		editor,
		scene,
		routeColoring,
		files,
		media,
		createPlaces
	} = useApp();
	const model = new PersonalHike(
		library,
		untrack(() => address)
	);
	const list = listBack(true);
	const back = $derived.by(() => {
		const from = page.url.searchParams.get('from');
		if (from === 'history' || from === 'totals')
			return {
				href: resolve('/hikes') + '?view=' + from,
				label: t[from]
			};
		return list;
	});
	const memory = useReturn();
	const hike = $derived(model.hike);
	const shades = $derived(hike ? shadedRuns(hike.route, routeColoring.chosen, hike.analysis) : []);
	// Even with the same place count a different line invalidates the search and its GPX choices.
	const browser = $derived.by(() => {
		return createPlaces(hike?.places.length ?? 0);
	});
	$effect(() => {
		const current = browser;
		return () => current.stop();
	});
	const base = $derived(hike ? hikeMapContent(t, hike, shades) : EMPTY_MAP_CONTENT);
	const editing = $derived(editor.source?.kind === 'library');
	const frame = $derived(openingFrame(editor.line));
	let active = true;
	$effect(() => {
		void untrack(() => model.open());
	});
	$effect(() => {
		scene.show(
			editing && model.busy
				? { ...EMPTY_MAP_CONTENT, frame, lines: editorMap(t, editor, frame).lines }
				: editing
					? editorMap(t, editor, frame)
					: hike
						? browser.withPins(t, base)
						: EMPTY_MAP_CONTENT
		);
	});
	onDestroy(() => {
		active = false;
		if (editing) editor.close();
	});
	function deleted() {
		if (!active) return;
		memory.library.forget(address);
		// Reuse the list the hike came from. After a reload keep Undo in this page.
		if (page.state.fromLibrary && memory.personal && !page.url.searchParams.has('from'))
			history.back();
		else void goto(resolve('/hikes'), { replace: true, state: { listEntry: ++memory.next } });
	}
	async function save() {
		const session = editor.session;
		if (!hike || !editor.figures || !session) return;
		const updated = editedHike(
			hike,
			editor.editedRoute,
			editor.figures,
			preservesUntimedWalk(session)
		);
		if ((await model.save(updated)) && active && session === editor.session) editor.close();
	}
</script>

{#if hike && editing && model.busy}
	<Screen>
		<ScreenHeader title={t.savingRoute} subtitle={hike.title} />
		<p role="status">{t.savingChanges}</p>
	</Screen>
{:else if hike && editing}
	<EditorScreen
		{editor}
		back={{
			label: hike.title,
			onclick: () => {
				if (!model.busy) editor.close();
			}
		}}
		onSave={(file) => files.save(file)}
	>
		<ActionButton
			variant="prominent"
			unavailable={model.busy ||
				!editor.hasChanges ||
				!editor.canMakeSteps ||
				editor.session?.isSelectingStretch === true}
			onclick={() => void save()}
		>
			{t.saveRoute}
		</ActionButton>
		<LibraryProblem problem={model.problem} />
	</EditorScreen>
{:else if hike}
	<HikeScreen
		{hike}
		startsAt={hike.startsAt}
		{back}
		coloring={routeColoring.chosen}
		{shades}
		trail={hike.analysis
			? { status: 'measured', analysis: hike.analysis }
			: { status: 'unavailable' }}
		onColor={(coloring) => routeColoring.choose(coloring)}
		onScrub={(point) => scene.highlightAt(point)}
		onDownload={() => files.save(gpxFile({ ...hike, places: browser.waypoints(hike.places) }))}
	>
		{#snippet places()}<PlaceSection
				{media}
				{browser}
				route={hike.route}
				area={scene.area}
			/>{/snippet}
		{#if hike.source.kind === 'trail' && hike.source.facts}<TrailFacts
				facts={hike.source.facts}
				relationId={hike.source.relationId}
			/>{/if}
		{#if model.version}
			{#key model.version.revision}
				<ShareLink {sharing} {hike} version={model.version} disabled={model.busy || actions.busy} />
			{/key}
		{/if}
		<HikeTools
			{model}
			{hike}
			{actions}
			onEdit={() => editor.openLine(hike, 'library')}
			onDeleted={deleted}
		/>
		{#if model.version}
			{#key model.version.revision}
				<OfflineMap {hike} {maps} version={model.version} />
			{/key}
		{/if}
	</HikeScreen>
{:else}
	<Screen>
		<ScreenHeader title={model.problem ? t.personalUnavailable : t.openingPersonal} {back} />
		{#if model.problem}<LibraryProblem problem={model.problem} /><ActionButton
				unavailable={model.busy}
				onclick={() => void model.open()}
			>
				{t.tryAgain}
			</ActionButton>{/if}
	</Screen>
{/if}
