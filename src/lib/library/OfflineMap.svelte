<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { onMount, tick, untrack } from 'svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import { MAP_ZOOM } from '#lib/tiles/tile-manifest.ts';
	import type { LibraryHike, Version } from './hike-library.ts';
	import { OfflineMapState, type Maps } from './offline-map.svelte.ts';
	const language = useLanguage();
	const t = $derived(language.text);
	let { maps, hike, version }: { maps: Maps; hike: LibraryHike; version: Version } = $props();
	// The route remounts this section for each revision.
	const model = untrack(() => new OfflineMapState(maps, version));
	const info = $derived(model.info);
	const notice = $derived(model.notice);
	const problem = $derived(model.problem);
	const progress = $derived(model.progress);
	const running = $derived(model.running);
	const removing = $derived(model.removing);
	let message = $state<HTMLParagraphElement>();
	onMount(() => {
		void model.refresh();
		const off = maps.watch(() => void model.refresh());
		return () => {
			off();
			model.close();
		};
	});
	async function remove() {
		await model.change(null);
		if (model.notice) {
			await tick();
			message?.focus();
		}
	}
	function size(bytes: number) {
		return new Intl.NumberFormat(language.locale, {
			style: 'unit',
			unit: 'kilobyte',
			maximumFractionDigits: 0
		}).format(Math.ceil(bytes / 1000));
	}
</script>

<section aria-labelledby="offline-heading">
	<h2 id="offline-heading">{t.offlineMap}</h2>
	<p>
		{fill(t.keepMapHint, { zoom: MAP_ZOOM.toLocaleString(language.locale) })}
	</p>
	{#if info?.stamp}
		<p>
			{fill(t.mapSizeHint, { size: size(info.bytes), total: size(info.total) })}
		</p>
	{/if}
	<ActionRow>
		<ActionButton
			unavailable={!info || (removing && running)}
			onclick={() => (running ? model.cancel() : void model.change(hike))}
		>
			{running && !removing ? t.mapCancel : info?.stamp ? t.mapRefresh : t.mapKeep}
		</ActionButton>
		{#if info?.stamp}
			<ActionButton unavailable={running} onclick={() => void remove()}>
				{t.removeMap}
			</ActionButton>
		{/if}
	</ActionRow>
	<p bind:this={message} tabindex="-1" role="status">
		{running
			? progress
				? fill(t.mapDownloading, {
						done: progress.done.toLocaleString(language.locale),
						total: progress.total.toLocaleString(language.locale)
					})
				: removing
					? t.mapRemoving
					: t.mapChecking
			: notice
				? t[notice]
				: ''}
	</p>
	{#if problem}<p role="alert">{t[problem]}</p>{/if}
</section>

<style>
	section {
		display: grid;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}

	p:empty {
		display: none;
	}
</style>
