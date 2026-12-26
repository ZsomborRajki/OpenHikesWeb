<!--
	The glass surface every screen is drawn on: a panel beside the map, or a
	sheet over it that rests at detents and follows a drag on its grabber.

	One element in both layouts. A window resized across the breakpoint
	restyles the panel and leaves the screen inside mounted, with whatever it
	was in the middle of.

	The drag is state of this component alone. A sheet following a finger
	runs nothing but this component's own style.
-->
<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { untrack, type Snippet } from 'svelte';
	import PanelEdge from './PanelEdge.svelte';
	import { PANEL_WIDTH, type Layout } from './panel-layout.ts';
	import { detentHeight, nearestDetent, nextDetent, type Detent } from './sheet-detents.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	interface Props {
		layout: Layout;
		preferred: number;
		column: Snippet | undefined;
		detent: Detent;

		/** Names the screen inside. A new screen starts at its top. */
		contentKey: string;
		children: Snippet;
	}

	let {
		layout,
		detent = $bindable(),
		preferred = $bindable(),
		column,
		contentKey,
		children
	}: Props = $props();

	/** How far a pointer travels before a press on the grabber is a drag and not a tap. */
	const DRAG_THRESHOLD = 4;

	interface Drag {
		readonly startY: number;
		readonly startHeight: number;
		readonly height: number;
		readonly moved: boolean;
	}

	let drag = $state.raw<Drag | null>(null);
	/** A drag ends in a click event too. This is how that click is told from a tap. */
	let endedInDrag = false;
	let content = $state<HTMLDivElement>();
	let results = $state<HTMLElement>();
	// A keyboard reader in the extra column stays with the open detail when it folds away.
	$effect.pre(() => {
		if (!column && results?.contains(document.activeElement))
			content?.querySelector<HTMLButtonElement>('header button')?.focus();
	});
	/** The screen last shown, so a new screen can be told from the same one redrawn. */
	let shownKey = untrack(() => contentKey);

	const height = $derived(drag?.height ?? detentHeight(detent, layout.height));

	// Reset before the incoming screen restores its focused control and offset.
	$effect.pre(() => {
		if (contentKey === shownKey) return;
		shownKey = contentKey;
		content?.scrollTo({ top: 0 });
	});

	function beginDrag(event: PointerEvent & { currentTarget: HTMLButtonElement }): void {
		event.currentTarget.setPointerCapture(event.pointerId);
		endedInDrag = false;
		drag = { startY: event.clientY, startHeight: height, height, moved: false };
	}

	function continueDrag(event: PointerEvent): void {
		if (drag === null) return;
		const travel = drag.startY - event.clientY;
		const lowest = detentHeight('compact', layout.height);
		const highest = detentHeight('large', layout.height);
		drag = {
			...drag,
			height: Math.min(Math.max(drag.startHeight + travel, lowest), highest),
			moved: drag.moved || Math.abs(travel) > DRAG_THRESHOLD
		};
	}

	function endDrag(): void {
		if (drag === null) return;
		if (drag.moved) {
			detent = nearestDetent(drag.height, layout.height);
			endedInDrag = true;
		}
		drag = null;
	}

	/** A tap on the grabber, or Enter on it: the next detent up. */
	function stepDetent(): void {
		if (endedInDrag) {
			endedInDrag = false;
			return;
		}
		detent = nextDetent(detent);
	}

	function revealDescription({ target }: FocusEvent) {
		// A keyboard shortcut can focus a field while only its label fits on screen.
		if (
			detent === 'compact' &&
			layout.kind === 'bottomSheet' &&
			target instanceof HTMLInputElement &&
			target.hasAttribute('aria-describedby')
		)
			detent = 'medium';
	}
</script>

{#if column}
	<aside bind:this={results} class="glass" aria-label={t.trailResults}>
		{@render column()}
	</aside>
{/if}
<main
	class="panel glass"
	class:dragging={drag !== null}
	data-layout={layout.kind}
	style:height={layout.kind === 'bottomSheet' ? `${String(height)}px` : null}
>
	{#if layout.kind === 'bottomSheet'}
		<button
			type="button"
			class="grabber"
			aria-label={t.resizePanel}
			onpointerdown={beginDrag}
			onpointermove={continueDrag}
			onpointerup={endDrag}
			onpointercancel={endDrag}
			onclick={stepDetent}
		></button>
	{/if}
	{#if layout.kind === 'sidePanel' && layout.maximum > PANEL_WIDTH}
		<PanelEdge
			{layout}
			onResize={(width) => {
				preferred = width;
			}}
		/>
	{/if}
	<div id="screen-panel" class="content" bind:this={content} onfocusin={revealDescription}>
		{@render children()}
	</div>
</main>

<style>
	.glass {
		position: absolute;
		isolation: isolate;
		border-radius: var(--radius-panel);
		box-shadow: var(--shadow);
	}

	/* A filter on the panel itself would trap the fixed chart inside it. */
	.panel::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: var(--material);
		backdrop-filter: var(--material-blur);
	}

	aside {
		background: var(--material);
		backdrop-filter: var(--material-blur);
		inset: var(--panel-margin) auto var(--panel-margin) var(--panel-margin);
		width: var(--list-width);
		padding: var(--space-5) var(--space-4);
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.panel {
		display: flex;
		flex-direction: column;
		border: 0.5px solid var(--material-edge);
	}

	.panel[data-layout='sidePanel'] {
		top: var(--panel-margin);
		bottom: var(--panel-margin);
		left: var(--panel-left);
		width: var(--panel-width);
		border-radius: var(--radius-panel);
	}

	.panel[data-layout='bottomSheet'] {
		right: 0;
		bottom: 0;
		left: 0;
		border-bottom: 0;
		border-radius: var(--radius-panel) var(--radius-panel) 0 0;
		transition: height var(--duration-settle) var(--ease-spring);
	}

	/* A sheet under a finger keeps up with it; the spring is for letting go. */
	.panel.dragging {
		transition: none;
	}

	.grabber {
		display: grid;
		flex: none;
		place-items: center;
		width: 100%;
		height: 32px;
		border-radius: var(--radius-panel) var(--radius-panel) 0 0;
		cursor: grab;

		/* The drag is the sheet's, not the page's to scroll. */
		touch-action: none;
	}

	.grabber::before {
		width: 36px;
		height: 5px;
		border-radius: 3px;
		background: var(--secondary-label);
		content: '';
		opacity: 0.5;
	}

	.content {
		flex: 1;
		min-height: 0;
		padding: var(--space-5) var(--space-4) calc(var(--space-5) + env(safe-area-inset-bottom));
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.panel[data-layout='bottomSheet'] .content {
		padding-top: 0;
	}
</style>
