<script lang="ts">
	import { tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import { formatDay } from '#lib/general/formatting.ts';
	import { report, type Listing, type PhotoPage } from './publication.ts';
	import type { Publications } from './nearby.svelte.ts';
	import Photo from './Photo.svelte';
	let { reader, listing, first }: { reader: Publications; listing: Listing; first: PhotoPage } =
		$props();
	let page = $derived(first);
	let active = $state<string>();
	let failed = $state(false);
	let busy = $state(false);
	let heading: HTMLElement;
	$effect(() => {
		const controller = new AbortController();
		request = controller;
		return () => controller.abort();
	});
	let request: AbortController;
	async function more() {
		if (!page.next || busy) return;
		busy = true;
		failed = false;
		const signal = request.signal;
		try {
			const next = await reader.more(listing.id, page.next, signal);
			if (signal.aborted) return;
			const ids = new Set(page.items.map((row) => row.id));
			if (next.next === page.next || next.items.some((row) => ids.has(row.id)))
				throw new Error('Invalid continuation');
			page = { items: [...page.items, ...next.items], next: next.next };
			if (!page.next) void tick().then(() => heading.focus());
		} catch {
			failed = true;
		} finally {
			busy = false;
		}
	}
	const visible = $derived(page.items.filter((person) => reader.blocks.allows(person)));
</script>

<section>
	<h2 tabindex="-1" bind:this={heading}>Published Hike</h2>
	<p>
		Report opens a draft in your email app. Describe the problem and send it there. Blocking hides
		this author’s hikes and photos in this browser.
	</p>
	<ActionRow>
		<ActionButton href={report(listing.id)}>Report Hike</ActionButton>
		<ActionButton onclick={() => reader.blocks.change(listing, true)}>Block Author</ActionButton>
	</ActionRow>
	{#if reader.blocks.failed}<p role="alert">We couldn’t save your change in this browser.</p>{/if}
	{#each visible as set (set.id)}
		<h3>
			Photos by <bdi>{set.authorName}</bdi>{#if set.takenOn}
				· {formatDay(set.takenOn)}{/if}
		</h3>
		{#if set.photos.length}
			<ActionButton onclick={() => (active = active === set.id ? undefined : set.id)}>
				{active === set.id ? 'Hide' : 'Show'} Photos by <bdi>{set.authorName}</bdi> ({set.photos
					.length})
			</ActionButton>
			{#if active === set.id}
				<Photo {reader} {set} />
			{/if}
		{/if}
		<ActionRow>
			<ActionButton href={report(listing.id, set.id)}>
				Report Photos by <bdi>{set.authorName}</bdi>
			</ActionButton>
			{#if set.authorID !== listing.authorID}
				<ActionButton
					onclick={() => {
						reader.blocks.change(set, true);
						heading.focus();
					}}
				>
					Block <bdi>{set.authorName}</bdi>
				</ActionButton>
			{/if}
		</ActionRow>
	{/each}
	{#if failed}<p role="status">We couldn’t open more photos. Try again.</p>{/if}
	{#if page.next}<ActionButton unavailable={busy} onclick={() => void more()}>
			More Photos
		</ActionButton>{/if}
</section>

<style>
	section {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-3);
		overflow-wrap: anywhere;
	}

	h2,
	h3 {
		font: var(--text-headline);
	}

	p {
		font: var(--text-subheadline);
	}
</style>
