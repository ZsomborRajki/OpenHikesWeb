<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { useApp } from '#lib/app/app-context.ts';
	import { listBack } from '../../trails/list-return.ts';
	import SaveHike from '../../SaveHike.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import Screen from '#lib/design/Screen.svelte';
	import ScreenHeader from '#lib/design/ScreenHeader.svelte';
	import HikeScreen from '#lib/hikes/HikeScreen.svelte';
	import { hikeMapContent } from '#lib/hikes/hike-map-content.ts';
	import { gpxFile } from '#lib/hikes/gpx/gpx-writer.ts';
	import { shadedRuns } from '#lib/hikes/route-shading.ts';
	import { EMPTY_MAP_CONTENT } from '#lib/map/map-content.ts';
	import Blocked from '#lib/trails/published/Blocked.svelte';
	import Review from '#lib/trails/published/Review.svelte';
	import { publicID, type publication } from '#lib/trails/published/publication.ts';
	import type { PageProps } from './$types';
	const language = useLanguage();
	const t = $derived(language.text);
	let { params }: PageProps = $props();
	const { publications: reader, scene, trail, routeColoring, files } = useApp();
	let result = $state.raw<ReturnType<typeof publication> | 'loading' | 'gone' | 'failed'>(
		'loading'
	);
	let attempt = $state(0);
	const back = listBack(false, !!reader);
	$effect(() => {
		const current = attempt;
		const id = publicID(params.key);
		if (!reader || !id || reader.blocks.unreadable) {
			result = 'gone';
			return;
		}
		result = 'loading';
		const request = new AbortController();
		void reader
			.detail(id, request.signal)
			.then((value) => {
				if (current === attempt && !request.signal.aborted) result = value ?? 'gone';
			})
			.catch(() => {
				if (!request.signal.aborted) result = 'failed';
			});
		return () => request.abort();
	});
	const shown = $derived(
		typeof result === 'object' && reader?.blocks.allows(result.listing) ? result : null
	);
	$effect(() => {
		if (!shown) return;
		void trail.measure(shown.hike.route);
		return () => trail.stop();
	});
	const analysis = $derived(
		trail.measurement.status === 'measured' ? trail.measurement.analysis : null
	);
	const shades = $derived(
		shown
			? shadedRuns(
					shown.hike.route,
					routeColoring.chosen,
					routeColoring.chosen === 'difficulty' ? analysis : null
				)
			: []
	);
	$effect(() =>
		scene.show(shown ? hikeMapContent(t, shown.hike, shades) : EMPTY_MAP_CONTENT, shown)
	);
</script>

{#if shown && reader}
	{@const data = shown}
	<HikeScreen
		{back}
		hike={data.hike.sharedBy === null ? { ...data.hike, sharedBy: t.anonymousAuthor } : data.hike}
		hideDate={!data.listing.hikeDate}
		coloring={routeColoring.chosen}
		{shades}
		trail={trail.measurement}
		onColor={(coloring) => routeColoring.choose(coloring)}
		onScrub={(coordinate) => scene.highlightAt(coordinate)}
		onDownload={() => files.save(gpxFile(data.hike))}
	>
		{#snippet places()}
			{#key data}<Review {reader} listing={data.listing} first={data.photos} />{/key}
		{/snippet}
		{#snippet saveCopy()}
			{#if !data.listing.hikeDate}<p>
					{t.missingHikeDate}
				</p>{/if}
			<SaveHike
				candidate={{
					changed: false,
					hike: {
						...data.hike,
						date: data.listing.hikeDate,
						source: { kind: 'published', key: params.key },
						startsAt: null,
						analysis
					}
				}}
			/>
		{/snippet}
	</HikeScreen>
{:else}
	<Screen>
		<ScreenHeader
			{back}
			focusBack
			title={result === 'loading'
				? t.openingPersonal
				: result === 'gone'
					? t.hikeNotFound
					: result === 'failed'
						? t.personalUnavailable
						: t.authorBlocked}
		/>
		{#if result === 'failed'}
			<p role="status">{t.openPublishedFailed}</p>
			<ActionButton onclick={() => attempt++}>{t.tryAgain}</ActionButton>
		{:else if result === 'gone'}<p>
				{t.publishedRemoved}
			</p>{/if}
		{#if reader && result !== 'loading'}<Blocked blocks={reader.blocks} />{/if}
	</Screen>
{/if}
