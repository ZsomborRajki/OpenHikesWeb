<script lang="ts">
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import type { Publications } from './nearby.svelte.ts';
	import ActionButton from '#lib/design/ActionButton.svelte';
	import type { PhotoPage } from './publication.ts';
	import ActionRow from '#lib/design/ActionRow.svelte';
	const language = useLanguage();
	const t = $derived(language.text);
	let { reader, set }: { reader: Publications; set: PhotoPage['items'][number] } = $props();
	let index = $state(0);
	let large = $state(false);
	let frame: HTMLDivElement;
	let visible = $state(false);
	const number = $derived((index + 1).toLocaleString(language.locale));
	const degrees = $derived(
		new Intl.NumberFormat(language.locale, { minimumFractionDigits: 5, maximumFractionDigits: 5 })
	);
	const coordinate = $derived(set.photos[index]?.coordinate);
	function move(step: number) {
		index += step;
		large = false;
	}
	$effect(() => {
		const observer = new IntersectionObserver((entries) => {
			visible = entries.at(-1)?.isIntersecting ?? false;
		});
		observer.observe(frame);
		frame.scrollIntoView({ block: 'nearest' });
		return () => observer.disconnect();
	});
	let url = $state<string>();
	let failed = $state(false);
	let attempt = $state(0);
	$effect(() => {
		url = undefined;
		if (!visible) return;
		const current = attempt;
		const controller = new AbortController();
		let object: string | undefined;
		failed = false;

		void reader
			.photo(set.id, index, controller.signal, large ? 1280 : 320)
			.then((blob) => {
				if (current !== attempt || controller.signal.aborted) return;
				object = URL.createObjectURL(blob);
				url = object;
			})
			.catch(() => {
				if (!controller.signal.aborted) failed = true;
			});
		return () => {
			controller.abort();
			if (object) URL.revokeObjectURL(object);
		};
	});
</script>

<div bind:this={frame} class:large>
	{#if failed}
		<p role="status">{t.photoFailed}</p>
		<ActionButton onclick={() => attempt++}>{t.retryPhoto}</ActionButton>
	{:else if url}
		<img
			src={url}
			alt={fill(t.photoBy, { number, name: set.authorName || t.anonymousAuthor })}
			onerror={() => (failed = true)}
		/>
	{/if}
</div>
<p role="status">
	{fill(t.photoPosition, { number, total: set.photos.length.toLocaleString(language.locale) })}
	{#if coordinate}
		· {degrees.format(coordinate.latitude)}, {degrees.format(coordinate.longitude)}{/if}
</p>
<ActionRow>
	{#if set.photos.length > 1}
		<ActionButton unavailable={index === 0} onclick={() => move(-1)}>
			{t.previousPhoto}
		</ActionButton>
		<ActionButton unavailable={index + 1 === set.photos.length} onclick={() => move(1)}>
			{t.nextPhoto}
		</ActionButton>
	{/if}
	<ActionButton onclick={() => (large = !large)}>
		{large ? t.thumbnail : t.largerPhoto}
	</ActionButton>
</ActionRow>

<style>
	div {
		display: grid;
		place-items: center;
		aspect-ratio: 4/3;
		width: 100%;
		background: var(--fill);
		border-radius: var(--radius-control);
	}

	.large {
		aspect-ratio: 1;
	}

	img {
		width: 100%;
		height: 100%;
		min-height: 0;
		object-fit: contain;
	}

	p {
		font: var(--text-subheadline);
	}
</style>
