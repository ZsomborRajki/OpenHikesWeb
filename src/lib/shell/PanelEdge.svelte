<script lang="ts">
	import { useLanguage } from '#lib/general/language.svelte.ts';
	import { PANEL_WIDTH, type Layout } from './panel-layout.ts';

	const language = useLanguage();
	const t = $derived(language.text);

	let { layout, onResize }: { layout: Layout; onResize: (width: number) => void } = $props();
	let drag: { id: number; offset: number } | undefined;

	function start(event: PointerEvent & { currentTarget: HTMLElement }) {
		if (!event.isPrimary || event.button !== 0) return;
		event.currentTarget.setPointerCapture(event.pointerId);
		drag = { id: event.pointerId, offset: layout.panel - event.clientX };
	}
	function resize(width: number) {
		onResize(Math.min(layout.maximum, Math.max(PANEL_WIDTH, width)));
	}
	function step(event: KeyboardEvent) {
		const widths: Record<string, number> = {
			ArrowLeft: layout.panel - 16,
			ArrowRight: layout.panel + 16,
			Home: PANEL_WIDTH,
			End: layout.maximum
		};
		const width = widths[event.key];
		if (width === undefined) return;
		event.preventDefault();
		resize(width);
	}
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions (A focusable ARIA separator is a keyboard-operated window splitter.) -->
<div
	role="separator"
	aria-controls="screen-panel"
	aria-label={t.panelWidth}
	title={t.resizeHint}
	aria-orientation="vertical"
	tabindex="0"
	aria-valuemin={PANEL_WIDTH}
	aria-valuemax={layout.maximum}
	aria-valuenow={layout.panel}
	onpointerdown={start}
	onpointermove={(event) => {
		if (drag?.id === event.pointerId) resize(event.clientX + drag.offset);
	}}
	onlostpointercapture={() => {
		drag = undefined;
	}}
	onkeydown={step}
></div>

<style>
	div {
		position: fixed;
		top: calc(var(--panel-margin) + var(--radius-panel));
		bottom: calc(var(--panel-margin) + var(--radius-panel));
		left: calc(var(--panel-left) + var(--panel-width) - var(--panel-margin));
		width: calc(2 * var(--panel-margin));
		display: grid;
		place-items: center;
		touch-action: none;
		cursor: ew-resize;
		user-select: none;
		z-index: 1;
		border-radius: var(--radius-control);
	}

	div::after {
		content: '';
		width: var(--space-2);
		height: var(--tap-target);
		background: var(--secondary-label);
		border: var(--map-rule) solid var(--material);
		box-shadow: var(--control-thumb-shadow);
		border-radius: var(--radius-control);
	}

	div:hover::after,
	div:focus-visible::after,
	div:active::after {
		background: var(--accent);
	}
</style>
