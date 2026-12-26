<!--
	A trail drawn on the map, kept in the page's address until saved:
	opened from the address's fragment as the screen opens, and written back
	into it, in place, after every change, so a reload or a link sent on
	draws it again.

	The address is the one the browser shows. A fragment written in place is
	a shallow navigation, which SvelteKit keeps apart from the page's own
	URL, and it is the page's own URL that Back and Forward bring the page
	back with: read from there, a trail would come back as it was first
	opened, and its first edit would write the newer stops out of the address.

	Another trail's link opened in the same tab, by the address bar, a link
	or Back, changes only the fragment, and the screen stays. The browser
	says so with a hashchange, which a fragment written in place never fires:
	the trail the address holds then is opened, and framed, as on arrival.
-->
<script lang="ts">
	import SaveHike from '../SaveHike.svelte';
	import { drawing } from '#lib/library/save-copy.svelte.ts';

	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { MapInteraction } from '#lib/map/map-surface.ts';
	import { goto } from '$app/navigation';
	import { listBack } from '../trails/list-return.ts';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onDestroy, untrack } from 'svelte';
	import { useApp } from '#lib/app/app-context.ts';
	import { draftFrame, makerMapContent } from '#lib/maker/maker-map-content.ts';
	import MakerScreen from '#lib/maker/MakerScreen.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	const { media, maker, scene, files, routeColoring, createPlaces, locate, readNames } = useApp();

	// Read as the screen opens: what the address shows is drawn, or nothing.
	const shown = untrack(() => (page.shallow?.url ?? page.url).hash);
	let opened = $state.raw(maker.openLink(shown));
	let places = $state.raw(createPlaces(0));
	$effect(() => {
		const active = places;
		return () => active.stop();
	});
	const linkProblem = $derived(opened.ok ? null : opened.problem);
	// The stops as opened, framed once: the camera does not chase every stop put down.
	let frame = $state.raw(draftFrame(maker.draft));

	let draw = $state(false);
	const stroke: NonNullable<MapInteraction['onDraw']> = (points, reach) =>
		maker.draw(points, reach);
	const shades = $derived(maker.shadesFor(routeColoring.chosen));

	$effect(() => {
		scene.show(
			places.withPins(
				t,
				makerMapContent(t, maker.draft, shades, frame, {
					dragOrigin: maker.dragOrigin,
					onDraw: draw ? stroke : undefined,
					onAddStop: (at, onLeg) => {
						maker.addStop(at, onLeg);
					},
					onMoveStop: (index, to) => {
						maker.moveStop(index, to);
					},
					onChooseAlternative: (leg, alternative) => {
						maker.chooseAlternative(leg, alternative);
					}
				})
			)
		);
	});

	// The drawing in the address, replacing the entry: no history entry a stop.
	let written = shown.slice(1);
	$effect(() => {
		const fragment = maker.fragment;
		if (fragment === written) return;
		written = fragment;
		void goto(fragment === '' ? resolve('/make') : resolve(`/make#${fragment}`), {
			shallow: true,
			replace: true,
			persistState: page.state.fromLibrary === true || page.state.fromTrails === true,
			state: page.state.fromLibrary
				? { fromLibrary: true }
				: page.state.fromTrails
					? { fromTrails: true }
					: {}
		});
	});

	/** Another trail's link, opened in this tab: the address holds it now, and it is drawn. */
	function openAddress({ newURL }: HashChangeEvent): void {
		const { hash } = new URL(newURL);
		if (hash.slice(1) === written) return;
		written = hash.slice(1);
		opened = maker.openLink(hash);
		draw = false;
		places = createPlaces(0);
		frame = draftFrame(maker.draft);
	}

	onDestroy(() => {
		maker.close();
	});
	const back = listBack();
</script>

<svelte:window onhashchange={openAddress} />

{#key opened}
	<MakerScreen
		{draw}
		onDraw={(on) => (draw = on)}
		{media}
		{places}
		{scene}
		{createPlaces}
		{locate}
		{readNames}
		onSearch={() => (frame = draftFrame(maker.draft))}
		{maker}
		coloring={routeColoring.chosen}
		{shades}
		{linkProblem}
		{back}
		onColor={(coloring) => routeColoring.choose(coloring)}
		onSave={(file) => files.save(file)}
		onScrub={(coordinate) => scene.highlightAt(coordinate)}
	>
		{#snippet saveCopy()}<SaveHike
				label="save"
				candidate={drawing(maker, t.defaultTrail, language.locale)}
				waiting={maker.tracing.pending || maker.awaitsHeights
					? t.waitingPaths
					: maker.recovery === 'pending'
						? t.checkingStops
						: maker.recovery === 'partial'
							? t.saveStops
							: ''}
			/>{/snippet}
	</MakerScreen>
{/key}
