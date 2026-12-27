<script lang="ts">
	import { formatPercent } from '#lib/general/formatting.ts';
	import { fill } from '#lib/general/catalog.ts';
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { SvelteMap } from 'svelte/reactivity';
	import { onMount } from 'svelte';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import X from '@lucide/svelte/icons/x';
	import Minus from '@lucide/svelte/icons/minus';
	import Plus from '@lucide/svelte/icons/plus';
	import type { Gallery, Picture } from './gallery.svelte.ts';
	import Credit from './Credit.svelte';
	import MediaRetry from './MediaRetry.svelte';

	const language = useLanguage();
	const t = $derived(language.text);

	let { gallery, picture }: { gallery: Gallery; picture: Picture } = $props();
	let dialog: HTMLDialogElement;
	let stage: HTMLDivElement;
	let url = $state('');
	let failed = $state(false);
	let fallback = $state('');
	let attempt = $state(0);
	let scale = $state(1),
		x = $state(0),
		y = $state(0);
	const index = $derived(gallery.pictures.indexOf(picture));
	const count = $derived(gallery.pictures.length);
	const pointers = new SvelteMap<number, PointerEvent>();
	let swipe: PointerEvent | undefined;

	onMount(() => {
		dialog.showModal();
		stage.addEventListener('wheel', wheel, { passive: false });
		return () => {
			stage.removeEventListener('wheel', wheel);
			dialog.close();
		};
	});
	$effect(() => {
		const current = picture;
		const controller = new AbortController();
		const { signal } = controller;
		const small = URL.createObjectURL(current.preview);
		let large: string | undefined;
		url = small;
		fallback = small;
		failed = false;
		if (!attempt) zoom(1);
		void gallery.media.image(current.photo.image, signal).then(
			(file) => {
				if (signal.aborted) return;
				if (file === 'changed') {
					dialog.close();
					gallery.remove(current);
				} else {
					large = URL.createObjectURL(file);
					url = large;
				}
			},
			() => {
				if (!signal.aborted) failed = true;
			}
		);
		return () => {
			controller.abort();
			URL.revokeObjectURL(small);
			if (large) URL.revokeObjectURL(large);
		};
	});

	function close() {
		dialog.close();
		gallery.open();
	}
	function move(by: number) {
		const next = gallery.pictures[(index + by + count) % count];
		if (next && next !== picture) {
			attempt = 0;
			pointers.clear();
			swipe = undefined;
			gallery.open(next);
		}
	}
	function zoom(value: number) {
		scale = Math.max(1, Math.min(5, value));
		if (value <= 1) {
			x = 0;
			y = 0;
		} else pan(0, 0);
	}
	function pan(dx: number, dy: number) {
		const maxX = (stage.clientWidth * (scale - 1)) / 2;
		const maxY = (stage.clientHeight * (scale - 1)) / 2;
		x = Math.max(-maxX, Math.min(maxX, x + dx));
		y = Math.max(-maxY, Math.min(maxY, y + dy));
	}
	function wheel(event: WheelEvent) {
		event.preventDefault();
		zoom(scale * (event.deltaY < 0 ? 1.2 : 1 / 1.2));
	}
	function shift(key: string) {
		const step = 48;
		switch (key) {
			case 'ArrowLeft':
				pan(step, 0);
				break;
			case 'ArrowRight':
				pan(-step, 0);
				break;
			case 'ArrowUp':
				pan(0, step);
				break;
			case 'ArrowDown':
				pan(0, -step);
				break;
			default:
				return false;
		}
		return true;
	}
	function key(event: KeyboardEvent) {
		if (event.altKey || event.metaKey || event.ctrlKey) return;
		if (event.shiftKey && shift(event.key)) {
			event.preventDefault();
			return;
		}
		switch (event.key) {
			case 'ArrowRight':
				move(1);
				break;
			case 'ArrowLeft':
				move(-1);
				break;
			case '+':
			case '=':
				zoom(scale * 1.5);
				break;
			case '-':
				zoom(scale / 1.5);
				break;
			case '0':
				zoom(1);
				break;
			default:
				return;
		}
		event.preventDefault();
	}
	function down(event: PointerEvent) {
		stage.setPointerCapture(event.pointerId);
		pointers.set(event.pointerId, event);
		swipe = pointers.size === 1 && scale === 1 ? event : undefined;
	}
	function gap() {
		const [a, b] = pointers.values();
		return a && b ? Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) : 0;
	}
	function drag(event: PointerEvent) {
		const old = pointers.get(event.pointerId);
		if (!old) return;
		const before = gap();
		pointers.set(event.pointerId, event);
		if (before) zoom((scale * gap()) / before);
		else if (scale > 1) pan(event.clientX - old.clientX, event.clientY - old.clientY);
	}
	function up(event: PointerEvent) {
		pointers.delete(event.pointerId);
		if (!swipe) return;
		const dx = event.clientX - swipe.clientX,
			dy = event.clientY - swipe.clientY;
		swipe = undefined;
		if (Math.abs(dx) > Math.max(40, Math.abs(dy))) move(dx < 0 ? 1 : -1);
	}
</script>

<dialog
	bind:this={dialog}
	aria-label={t.photos}
	onkeydown={key}
	oncancel={(event) => {
		event.preventDefault();
		close();
	}}
>
	<header>
		<button type="button" aria-label={t.close} onclick={close}><X /></button>
		<button type="button" aria-label={t.zoomOut} onclick={() => zoom(scale / 1.5)}>
			<Minus />
		</button>
		<button
			type="button"
			aria-label={fill(t.photoZoom, { percent: formatPercent(scale, language.locale) })}
			onclick={() => zoom(1)}
		>
			{formatPercent(scale, language.locale)}
		</button>
		<button type="button" aria-label={t.zoomIn} onclick={() => zoom(scale * 1.5)}><Plus /></button>
		<button
			type="button"
			onclick={() => {
				const selected = picture;
				close();
				gallery.show(selected);
			}}
		>
			{t.showPhoto}
		</button>
	</header>
	<div
		class="stage"
		role="presentation"
		bind:this={stage}
		onpointerdown={down}
		onpointermove={drag}
		onpointerup={up}
		onpointercancel={() => {
			swipe = undefined;
			pointers.clear();
		}}
	>
		{#if url}
			<img
				src={url}
				alt={picture.photo.title}
				draggable="false"
				style:transform="translate({x}px,{y}px) scale({scale})"
				onerror={() => {
					failed = true;
					url = fallback;
				}}
			/>
		{/if}
	</div>
	<footer>
		{#if count > 1}
			<button type="button" aria-label={t.previousPhoto} onclick={() => move(-1)}>
				<ChevronLeft />
			</button>
		{/if}
		<div aria-live="polite" aria-atomic="true">
			<p>
				{fill(t.photoIndex, { number: index + 1, total: count })} · <bdi>{picture.photo.title}</bdi>
			</p>
			<Credit photo={picture.photo} />
			{#if scale > 1}<small>{t.panKeys}</small>{/if}
			{#if failed}
				<MediaRetry
					media={gallery.media}
					retry={() => {
						dialog.querySelector('button')?.focus();
						attempt++;
					}}
					label={t.retryLarge}
				/>
			{/if}
		</div>
		{#if count > 1}
			<button type="button" aria-label={t.nextPhoto} onclick={() => move(1)}>
				<ChevronRight />
			</button>
		{/if}
	</footer>
</dialog>

<style>
	dialog {
		--accent: var(--viewer-label);

		position: fixed;
		inset: 0;
		width: 100%;
		height: 100%;
		max-width: none;
		max-height: none;
		margin: 0;
		padding: var(--space-2);
		background: var(--viewer-ground);
		color: var(--viewer-label);
		border: 0;
	}

	dialog[open] {
		display: grid;
		grid-template-rows: auto minmax(0, 1fr) auto;
		grid-template-columns: minmax(0, 1fr);
	}

	header,
	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		font: var(--text-subheadline-strong);
		text-align: center;
		gap: var(--space-1);
	}

	header {
		padding-top: env(safe-area-inset-top);
	}

	footer {
		padding-block: var(--space-2) max(env(safe-area-inset-bottom), var(--space-2));
		max-height: 35dvh;
		overflow: auto;
		align-items: start;
	}

	footer div {
		flex: 1;
		overflow-wrap: anywhere;
		display: grid;
		gap: var(--space-1);
	}

	button {
		display: grid;
		place-items: center;
		min-width: var(--tap-target);
		min-height: var(--tap-target);
		border-radius: var(--radius-control);
	}

	button:hover {
		background: var(--fill);
	}

	button:focus-visible {
		outline-color: var(--viewer-label);
	}

	.stage {
		touch-action: none;
		overflow: hidden;
		user-select: none;
	}

	img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		pointer-events: none;
	}
</style>
