<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { tick } from 'svelte';
	import type { Gallery, Picture } from './gallery.svelte.ts';
	import Credit from './Credit.svelte';
	import MediaRetry from './MediaRetry.svelte';
	import PhotoViewer from './PhotoViewer.svelte';

	const language = useLanguage();
	const t = $derived(language.text);
	let { gallery, heading }: { gallery: Gallery; heading: string } = $props();
	const id = $props.id();
	let section: HTMLElement | undefined = $state();
	function focusNext() {
		const next =
			section?.querySelector('button[aria-haspopup]') ?? document.querySelector('main button');
		if (next instanceof HTMLElement) next.focus();
	}
	function remove(picture: Picture, failed = false) {
		const active = document.activeElement;
		const affected =
			gallery.current === picture ||
			section?.contains(active) === true ||
			active?.getAttribute('aria-label')?.endsWith(picture.photo.title);
		gallery.remove(picture, failed);
		if (affected)
			void tick().then(() => {
				if (document.activeElement === document.body) focusNext();
			});
	}
	function preview(node: HTMLImageElement, picture: Picture) {
		const url = URL.createObjectURL(picture.preview);
		node.src = url;
		const stop = gallery.media.watch(picture.photo.thumbnail, () => remove(picture));
		return {
			destroy: () => {
				stop();
				URL.revokeObjectURL(url);
			}
		};
	}
	function retry() {
		const next =
			section?.querySelector('button[aria-haspopup]') ??
			document.querySelector('#trail-results, main h1');
		if (next instanceof HTMLElement) {
			if (next.tagName === 'H1') next.tabIndex = -1;
			next.focus({ preventScroll: true });
		}
		void gallery.retry();
	}
</script>

{#if gallery.pictures.length || gallery.failed}
	<section bind:this={section} aria-labelledby={id}>
		<h2 {id}>{heading}</h2>
		{#if gallery.pictures.length}
			<div class="strip">
				{#each gallery.pictures as picture, index (picture)}
					<figure>
						<button
							type="button"
							aria-haspopup="dialog"
							onpointerenter={() => gallery.point(picture)}
							onpointerleave={() => gallery.point()}
							onfocus={() => gallery.point(picture)}
							onblur={() => gallery.point()}
							onclick={(event) => {
								event.currentTarget.focus({ preventScroll: true });
								gallery.open(picture);
							}}
						>
							<img
								use:preview={picture}
								alt={picture.photo.title}
								onerror={() => remove(picture, true)}
							/>
							<span>{index + 1}</span>
						</button>
						<figcaption><Credit photo={picture.photo} /></figcaption>
					</figure>
				{/each}
			</div>
		{/if}
		{#if gallery.failed}
			<p role="status">{t.partialPhotos}</p>
			<MediaRetry media={gallery.media} {retry} label={t.retryPhotos} />
		{/if}
	</section>
{/if}
{#if gallery.current}
	<PhotoViewer {gallery} picture={gallery.current} />
{/if}

<style>
	section {
		display: grid;
		min-width: 0;
		gap: var(--space-2);
	}

	h2 {
		font: var(--text-headline);
	}

	p {
		font: var(--text-subheadline);
	}

	.strip {
		display: flex;
		gap: var(--space-3);
		overflow-x: auto;
		scroll-snap-type: x proximity;
		padding: var(--space-2);
	}

	figure {
		flex: 0 0 min(68%, var(--photo-width));
		margin: 0;
		scroll-snap-align: start;
	}

	button {
		width: 100%;
		position: relative;
		cursor: zoom-in;
		border-radius: var(--radius-control);
		overflow: hidden;
	}

	img {
		display: block;
		width: 100%;
		aspect-ratio: 4/3;
		object-fit: cover;
	}

	span {
		position: absolute;
		inset: var(--space-2) auto auto var(--space-2);
		background: var(--map-route-color);
		color: var(--map-on-route-color);
		width: var(--tap-target-compact);
		aspect-ratio: 1;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font: var(--text-subheadline-strong);
	}
</style>
