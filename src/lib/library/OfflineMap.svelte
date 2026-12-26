<script lang="ts">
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
	let { maps, hike, version }: { maps: Maps; hike: LibraryHike; version: Version } = $props();
	let info = $state.raw<Info>();
	let problem = $state('');
	let notice = $state('');
	let progress = $state('');
	let running = $state.raw<AbortController>();
	let removing = $state(false);
	let request = 0;
	let message = $state<HTMLParagraphElement>();
	async function refresh() {
		const ticket = ++request;
		try {
			const result = await maps.status(version);
			if (ticket === request) info = result;
		} catch {
			if (ticket !== request) return;
			info = undefined;
			running?.abort();
			problem = 'Couldn’t check this map. Reopen the hike to try again.';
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
	function explain(error: unknown) {
		if (error instanceof Error) {
			if (error.name === 'QuotaExceededError' || error.message === 'full')
				return 'There’s too little room for this map. Free some space and try again.';
			if (error.message === 'size')
				return 'This route is too large for an offline map. Try a shorter hike.';
			if (error.message === 'conflict')
				return 'The hike or its map changed. Reopen the hike and try again.';
			if (error.message === 'worker')
				return 'Offline access isn’t ready. Reopen this site online and allow site storage.';
		}
		return 'Couldn’t update the offline map. Check the connection and try again.';
	}
	async function change(remove: boolean) {
		if (!info || running) return;
		const controller = new AbortController();
		running = controller;
		removing = remove;
		problem = '';
		notice = '';
		progress = remove ? 'Removing…' : 'Checking space…';
		try {
			await maps.change(
				version,
				info.stamp,
				remove ? null : hike,
				controller.signal,
				(done, total) => {
					progress = 'Downloading ' + String(done) + ' of ' + String(total) + '…';
				}
			);
			notice = remove ? 'Offline map removed.' : 'Map saved in this browser.';
		} catch (error) {
			if (controller.signal.aborted) notice = 'Download canceled.';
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
		return new Intl.NumberFormat(undefined, {
			style: 'unit',
			unit: 'kilobyte',
			maximumFractionDigits: 0
		}).format(Math.ceil(bytes / 1000));
	}
</script>

<section aria-labelledby="offline-heading">
	<h2 id="offline-heading">Offline Map</h2>
	<p>
		Keep the map along this route up to zoom {MAP_ZOOM}, where available. Changing the line or
		deleting the hike removes its map. Shared tiles stay until the last map using them is removed.
	</p>
	{#if info?.stamp}
		<p>
			This map uses {size(info.bytes)}. All saved maps use {size(info.total)} together. Refresh online
			for newer tiles.
		</p>
	{/if}
	<ActionRow>
		<ActionButton
			unavailable={!info || (removing && !!running)}
			onclick={() => (running ? running.abort() : void change(false))}
		>
			{running && !removing
				? 'Cancel Download'
				: info?.stamp
					? 'Refresh Map'
					: 'Keep Map for This Hike'}
		</ActionButton>
		{#if info?.stamp}
			<ActionButton unavailable={!!running} onclick={() => void change(true)}>
				Remove Offline Map
			</ActionButton>
		{/if}
	</ActionRow>
	<p bind:this={message} tabindex="-1" role="status">{running ? progress : notice}</p>
	{#if problem}<p role="alert">{problem}</p>{/if}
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
