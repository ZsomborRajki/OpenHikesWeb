<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { fill, type Label } from '#lib/general/catalog.ts';
	import { onMount, tick } from 'svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import { MAP_ZOOM } from '#lib/tiles/tile-manifest.ts';
	import type { LibraryHike, Version } from './hike-library.ts';

	interface Info {
		bytes: number;
		stamp: string | null;
		total: number;
	}
	interface Maps {
		status: (version: Version) => Promise<Info>;
		change: (
			version: Version,
			stamp: string | null,
			hike: LibraryHike | null,
			signal: AbortSignal,
			report: (done: number, total: number) => void
		) => Promise<void>;
		watch: (refresh: () => void) => () => void;
	}
	const language = useLanguage();
	const t = $derived(language.text);
	let { maps, hike, version }: { maps: Maps; hike: LibraryHike; version: Version } = $props();
	let info = $state.raw<Info>();
	let problem = $state<Label>();
	let notice = $state<'mapRemoved' | 'mapSaved' | 'mapCanceled' | 'mapConflict'>();
	let progress = $state.raw<{ done: number; total: number }>();
	let running = $state.raw<AbortController>();
	let removing = $state(false);
	let request = 0;
	let message = $state<HTMLParagraphElement>();
	async function refresh() {
		const ticket = ++request;
		try {
			const result = await maps.status(version);
			if (ticket !== request) return;
			info = result;
			if (problem === 'mapCheckFailed') problem = undefined;
			if (notice === 'mapConflict') notice = undefined;
		} catch (error) {
			if (ticket !== request) return;
			info = undefined;
			running?.abort();
			// A tab changing the hike invalidates our map too. Announce it
			// quietly so it cannot interrupt the failed edit’s own alert.
			const changed = explain(error) === 'mapConflict';
			notice = changed ? 'mapConflict' : undefined;
			problem = changed ? undefined : 'mapCheckFailed';
		}
	}
	onMount(() => {
		void refresh();
		const off = maps.watch(() => void refresh());
		return () => {
			off();
			request++;
			running?.abort();
		};
	});
	function explain(error: unknown): Label {
		if (error instanceof Error) {
			if (error.name === 'QuotaExceededError' || error.message === 'full') return 'mapFull';
			if (error.message === 'size') return 'mapTooLarge';
			if (error.message === 'conflict') return 'mapConflict';
			if (error.message === 'worker') return 'mapOfflineUnavailable';
		}
		return 'mapChangeFailed';
	}
	async function change(remove: boolean) {
		if (!info || running) return;
		const controller = new AbortController();
		running = controller;
		removing = remove;
		problem = undefined;
		notice = undefined;
		progress = undefined;
		try {
			await maps.change(
				version,
				info.stamp,
				remove ? null : hike,
				controller.signal,
				(done, total) => {
					progress = { done, total };
				}
			);
			notice = remove ? 'mapRemoved' : 'mapSaved';
		} catch (error) {
			if (controller.signal.aborted) notice = 'mapCanceled';
			else problem = explain(error);
		} finally {
			await refresh();
			running = undefined;
			if (remove && notice) {
				await tick();
				message?.focus();
			}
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
			unavailable={!info || (removing && !!running)}
			onclick={() => (running ? running.abort() : void change(false))}
		>
			{running && !removing ? t.mapCancel : info?.stamp ? t.mapRefresh : t.mapKeep}
		</ActionButton>
		{#if info?.stamp}
			<ActionButton unavailable={!!running} onclick={() => void change(true)}>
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
