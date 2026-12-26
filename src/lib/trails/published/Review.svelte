<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import AuthorText from './AuthorText.svelte';
	import { tick } from 'svelte';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import ActionRow from '#lib/design/ActionRow.svelte';
	import { formatDay } from '#lib/general/formatting.ts';
	import { report, type Listing, type PhotoPage } from './publication.ts';
	import type { Publications } from './nearby.svelte.ts';
	import Photo from './Photo.svelte';
	const language = useLanguage();
	const t = $derived(language.text);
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
	<h2 tabindex="-1" bind:this={heading}>{t.publishedHike}</h2>
	<p>
		{t.reportHint}
	</p>
	<ActionRow>
		<ActionButton href={report(t, listing.id)}>{t.reportHike}</ActionButton>
		<ActionButton onclick={() => reader.blocks.change(listing, true)}>{t.blockAuthor}</ActionButton>
	</ActionRow>
	{#if reader.blocks.failed}<p role="alert">{t.blocksFailed}</p>{/if}
	{#each visible as set (set.id)}
		<h3>
			<AuthorText text={t.photosBy} name={set.authorName} />{#if set.takenOn}
				· {formatDay(set.takenOn, language.locale)}{/if}
		</h3>
		{#if set.photos.length}
			<ActionButton onclick={() => (active = active === set.id ? undefined : set.id)}>
				<AuthorText
					text={(active === set.id ? t.hidePhotosBy : t.showPhotosBy).replace(
						'{count}',
						set.photos.length.toLocaleString(language.locale)
					)}
					name={set.authorName}
				/>
			</ActionButton>
			{#if active === set.id}
				<Photo {reader} {set} />
			{/if}
		{/if}
		<ActionRow>
			<ActionButton href={report(t, listing.id, set.id)}>
				<AuthorText text={t.reportPhotosBy} name={set.authorName} />
			</ActionButton>
			{#if set.authorID !== listing.authorID}
				<ActionButton
					onclick={() => {
						reader.blocks.change(set, true);
						heading.focus();
					}}
				>
					<AuthorText text={t.blockNamed} name={set.authorName} />
				</ActionButton>
			{/if}
		</ActionRow>
	{/each}
	{#if failed}<p role="status">{t.morePhotosFailed}</p>{/if}
	{#if page.next}<ActionButton unavailable={busy} onclick={() => void more()}>
			{t.morePhotos}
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
